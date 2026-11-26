import axios from 'axios';
import { Platform } from 'react-native';
import * as Location from 'expo-location';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as TaskManager from 'expo-task-manager';
import * as SecureStore from 'expo-secure-store';
import { api } from '../api/client';
import { API_BASE_URL } from '../config';

// Mode « Conduite » (app agent) : le téléphone du chauffeur démarre le départ,
// puis envoie sa position GPS à l'API jusqu'à l'arrivée.
// Android : suivi pendant que l'app est ouverte uniquement (watchPositionAsync),
// écran maintenu allumé — ni position en arrière-plan ni service de premier
// plan (ACCESS_BACKGROUND_LOCATION et FOREGROUND_SERVICE_LOCATION bloquées
// dans app.json), donc aucune déclaration spéciale sur Google Play.
// iOS : mode d'arrière-plan « location » avec l'indicateur bleu.
//
// Authentification : POST /departs/:id/demarrer (JWT agent, DEPART_OPERER)
// renvoie un « jeton de suivi » (24 h) propre au départ ; les positions et
// l'arrivée s'envoient avec ce jeton, pas avec la session de l'agent. Il est
// gardé dans le stockage sécurisé pour reprendre après un redémarrage.

export const TACHE_GPS = 'yego-conduite-gps';
const CLE_CONDUITE = 'yego.conduite';

// Une position toutes les 15 s au plus (Android), même à l'arrêt : l'API
// considère la position périmée au-delà de 120 s sans nouvelle mesure.
const INTERVALLE_MS = 15_000;
// Points gardés en mémoire quand le réseau manque, renvoyés dès qu'il revient.
const FILE_MAX = 400;

export type ConduiteActive = {
  departId: number;
  token: string;
  expireA: string;
  routeLabel: string;
  demarreA: string;
  /** jeton expiré (24 h) ou refusé (401) : GPS arrêté, points gardés, « Reprendre » requis */
  jetonInvalide?: boolean;
};

type Point = {
  latitude: number;
  longitude: number;
  vitesse?: number;
  cap?: number;
  precision?: number;
  mesureA: string;
};

export type StatsConduite = {
  envoyes: number;
  enAttente: number;
  dernierEnvoi: string | null; // ISO
  derniere: Point | null;
  erreur: string | null;
};

// --- Stockage de la conduite en cours ----------------------------------------

export async function conduiteEnCours(): Promise<ConduiteActive | null> {
  try {
    const brut = await SecureStore.getItemAsync(CLE_CONDUITE);
    if (!brut) return null;
    const c = JSON.parse(brut) as ConduiteActive;
    // Jeton expiré : le trajet n'est pas forcément fini, on garde la conduite
    // (et les points en attente) jusqu'à ce qu'un agent la reprenne.
    if (new Date(c.expireA).getTime() < Date.now()) c.jetonInvalide = true;
    return c;
  } catch {
    return null;
  }
}

async function enregistrerConduite(c: ConduiteActive) {
  await SecureStore.setItemAsync(CLE_CONDUITE, JSON.stringify(c));
}

async function effacerConduite() {
  try {
    await SecureStore.deleteItemAsync(CLE_CONDUITE);
  } catch {
    // rien à effacer
  }
}

// --- Statistiques pour l'écran (même runtime JS que la tâche quand l'app est ouverte)

let stats: StatsConduite = { envoyes: 0, enAttente: 0, dernierEnvoi: null, derniere: null, erreur: null };
const ecouteurs = new Set<(s: StatsConduite) => void>();

function majStats(partiel: Partial<StatsConduite>) {
  stats = { ...stats, ...partiel };
  ecouteurs.forEach((fn) => fn(stats));
}

export function onStatsConduite(fn: (s: StatsConduite) => void): () => void {
  ecouteurs.add(fn);
  fn(stats);
  return () => ecouteurs.delete(fn);
}

// --- Envoi des positions -------------------------------------------------------

let file: Point[] = [];
let envoiEnCours = false;

function versPoint(l: Location.LocationObject): Point {
  const c = l.coords;
  const p: Point = {
    latitude: c.latitude,
    longitude: c.longitude,
    mesureA: new Date(l.timestamp).toISOString(),
  };
  // L'API borne vitesse à 0..250 km/h et cap à 0..360 ; expo-location renvoie
  // -1 (ou null) quand la valeur est inconnue → on n'envoie rien dans ce cas.
  if (c.speed != null && c.speed >= 0) p.vitesse = Math.min(250, Math.round(c.speed * 3.6 * 10) / 10);
  if (c.heading != null && c.heading >= 0) p.cap = Math.round(c.heading) % 360;
  if (c.accuracy != null && c.accuracy >= 0) p.precision = Math.round(c.accuracy);
  return p;
}

const statutHttp = (e: unknown) => (e as { response?: { status?: number } }).response?.status;

// POST /positions (envoi groupé, API 0.31.0) : `false` une fois qu'on sait que
// l'API en place ne le connaît pas (404) → envoi point par point.
let groupeDisponible = true;
const TAILLE_LOT = 500;

function envoyes(n: number) {
  majStats({ envoyes: stats.envoyes + n, enAttente: file.length, dernierEnvoi: new Date().toISOString(), erreur: null });
}

// Départ terminé (409), jeton d'un autre départ (403) ou départ introuvable
// (404) : continuer ne servirait à rien, on vide la file et on s'arrête.
async function arretDefinitif() {
  majStats({ erreur: 'arrete' });
  await arreterLocalement();
}

// 401 : jeton expiré ou invalide, mais le trajet continue. On arrête le GPS en
// gardant la file ; « Reprendre » (POST /suivi-token) la renverra.
async function jetonRefuse(c: ConduiteActive) {
  await arreterGps();
  await enregistrerConduite({ ...c, jetonInvalide: true }).catch(() => {});
  majStats({ enAttente: file.length, erreur: 'jeton' });
}

// Réponse d'erreur commune aux deux envois. `true` = arrêter de vider.
async function traiterRefus(c: ConduiteActive, statut: number | undefined): Promise<boolean> {
  if (statut === 401) {
    await jetonRefuse(c);
    return true;
  }
  if (statut === 403 || statut === 404 || statut === 409) {
    await arretDefinitif();
    return true;
  }
  return false;
}

async function vider(c: ConduiteActive) {
  if (envoiEnCours) return;
  envoiEnCours = true;
  const entetes = { headers: { Authorization: `Bearer ${c.token}` }, timeout: 20_000 };
  try {
    // Rattrapage après une coupure : un seul appel pour tout le lot.
    while (groupeDisponible && file.length > 1) {
      const lot = file.slice(0, TAILLE_LOT);
      try {
        await axios.post(`${API_BASE_URL}/departs/${c.departId}/positions`, { positions: lot }, entetes);
        file.splice(0, lot.length);
        envoyes(lot.length);
      } catch (e) {
        const statut = statutHttp(e);
        // 404 : route absente (API antérieure à 0.31.0) OU départ introuvable.
        // Le point par point tranche : s'il répond 404 aussi, le départ n'existe plus.
        if (statut === 404) groupeDisponible = false;
        else if (statut === 400) break; // un point invalide fait refuser le lot : on trie point par point
        else if (await traiterRefus(c, statut)) return;
        else {
          majStats({ enAttente: file.length, erreur: 'reseau' }); // réseau ou 429 : prochain point = nouvel essai
          return;
        }
      }
    }

    while (file.length > 0) {
      try {
        await axios.post(`${API_BASE_URL}/departs/${c.departId}/position`, file[0], entetes);
        file.shift();
        envoyes(1);
      } catch (e) {
        const statut = statutHttp(e);
        if (statut === 400) {
          file.shift(); // point refusé (hors bornes) : on l'abandonne, pas la suite
          continue;
        }
        if (await traiterRefus(c, statut)) return;
        majStats({ enAttente: file.length, erreur: 'reseau' });
        return;
      }
    }
  } finally {
    envoiEnCours = false;
  }
}

// La tâche doit être définie au chargement du bundle (y compris quand Android
// relance l'app en arrière-plan) : ce module est importé depuis App.tsx.
async function recevoir(locations: Location.LocationObject[]) {
  if (!locations.length) return;
  const c = await conduiteEnCours();
  if (!c || c.jetonInvalide) {
    await arreterGps();
    if (c) majStats({ erreur: 'jeton' });
    return;
  }
  const points = locations.map(versPoint);
  file = [...file, ...points].slice(-FILE_MAX);
  majStats({ derniere: points[points.length - 1], enAttente: file.length });
  await vider(c);
}

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TACHE_GPS, async ({ data, error }) => {
  if (error || !data?.locations?.length) return;
  await recevoir(data.locations);
});

// --- Démarrer / reprendre / arriver -------------------------------------------

export type ResultatPermissions = 'ok' | 'refusee';

// Autorisation « pendant l'utilisation de l'appli » uniquement (voir en tête).
export async function demanderPermissions(): Promise<ResultatPermissions> {
  const perm = await Location.requestForegroundPermissionsAsync();
  return perm.status === 'granted' ? 'ok' : 'refusee';
}

export async function permissionAccordee(): Promise<boolean> {
  const perm = await Location.getForegroundPermissionsAsync().catch(() => null);
  return perm?.status === 'granted';
}

// Android : abonnement actif tant que l'app tourne (pas de service de premier plan).
const ANDROID = Platform.OS === 'android';
const TAG_ECRAN = 'yego-conduite';
let abonnement: Location.LocationSubscription | null = null;

async function arreterGps() {
  if (ANDROID) {
    abonnement?.remove();
    abonnement = null;
    deactivateKeepAwake(TAG_ECRAN).catch(() => {});
    return;
  }
  await Location.stopLocationUpdatesAsync(TACHE_GPS).catch(() => {});
}

async function lancerSuiviGps(notif: { titre: string; texte: string }) {
  if (ANDROID) {
    if (abonnement) return;
    // L'écran ne doit pas se mettre en veille : sans service de premier plan,
    // Android suspend la collecte quand l'app n'est plus affichée.
    await activateKeepAwakeAsync(TAG_ECRAN).catch(() => {});
    abonnement = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.High, timeInterval: INTERVALLE_MS, distanceInterval: 0 },
      (l) => {
        recevoir([l]).catch(() => {});
      },
    );
    return;
  }
  if (await Location.hasStartedLocationUpdatesAsync(TACHE_GPS).catch(() => false)) return;
  await Location.startLocationUpdatesAsync(TACHE_GPS, {
    accuracy: Location.Accuracy.High,
    timeInterval: INTERVALLE_MS,
    distanceInterval: 0,
    activityType: Location.ActivityType.AutomotiveNavigation,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
  });
  void notif; // notification de service : Android seulement, plus utilisée
}

export async function demarrerConduite(
  departId: number,
  routeLabel: string,
  notif: { titre: string; texte: string },
): Promise<ConduiteActive> {
  const { data } = await api.post<{ suiviToken: string; expireA: string }>(`/departs/${departId}/demarrer`);
  const c: ConduiteActive = {
    departId,
    token: data.suiviToken,
    expireA: data.expireA,
    routeLabel,
    demarreA: new Date().toISOString(),
  };
  await enregistrerConduite(c);
  file = [];
  stats = { envoyes: 0, enAttente: 0, dernierEnvoi: null, derniere: null, erreur: null };
  majStats({});
  await lancerSuiviGps(notif);
  return c;
}

// Départ déjà « en route » sans jeton sur ce téléphone (réinstallation,
// changement de téléphone) : POST /departs/:id/suivi-token (API 0.31.0) en
// réémet un, sans changer le statut ni notifier les voyageurs.
export async function reprendreSurCeTelephone(
  departId: number,
  routeLabel: string,
  notif: { titre: string; texte: string },
): Promise<ConduiteActive> {
  const { data } = await api.post<{ suiviToken: string; expireA: string }>(`/departs/${departId}/suivi-token`);
  const ancienne = await conduiteEnCours();
  const memeDepart = ancienne?.departId === departId;
  const c: ConduiteActive = {
    departId,
    token: data.suiviToken,
    expireA: data.expireA,
    routeLabel,
    demarreA: memeDepart ? ancienne.demarreA : new Date().toISOString(),
  };
  await enregistrerConduite(c);
  if (memeDepart) {
    majStats({ erreur: null }); // jeton renouvelé : la file en attente part avec lui
  } else {
    file = [];
    stats = { envoyes: 0, enAttente: 0, dernierEnvoi: null, derniere: null, erreur: null };
    majStats({});
  }
  await lancerSuiviGps(notif);
  vider(c).catch(() => {});
  return c;
}

// Au retour dans l'écran (ou après un redémarrage du téléphone) : relance
// l'envoi si une conduite est en cours mais que le GPS s'est arrêté.
export async function reprendreConduite(notif: { titre: string; texte: string }): Promise<ConduiteActive | null> {
  const c = await conduiteEnCours();
  if (!c || c.jetonInvalide) return c;
  // Le service ne peut démarrer que l'app au premier plan : appelé à
  // l'ouverture de l'onglet Conduite, c'est le cas.
  if (await permissionAccordee()) await lancerSuiviGps(notif).catch(() => {});
  return c;
}

export async function gpsActif(): Promise<boolean> {
  if (ANDROID) return abonnement != null;
  return Location.hasStartedLocationUpdatesAsync(TACHE_GPS).catch(() => false);
}

async function arreterLocalement() {
  await arreterGps();
  await effacerConduite();
  file = [];
}

// « Arrivé » : envoie les derniers points en attente, termine le départ côté
// API (notifie les voyageurs), puis coupe le GPS.
export async function arriverConduite(): Promise<void> {
  const c = await conduiteEnCours();
  if (!c) {
    await arreterLocalement();
    return;
  }
  await vider(c).catch(() => {});
  try {
    await axios.post(`${API_BASE_URL}/departs/${c.departId}/arriver`, undefined, {
      headers: { Authorization: `Bearer ${c.token}` },
      timeout: 15_000,
    });
  } catch (e) {
    const statut = (e as { response?: { status?: number } }).response?.status;
    // 400 = déjà marqué arrivé (ou plus en route) : on peut s'arrêter quand même.
    if (statut !== 400) throw e;
  }
  await arreterLocalement();
  majStats({ erreur: null });
}

// Retard déclaré par l'agent (session JWT, pas le jeton de suivi). Notifie les voyageurs.
export async function declarerRetard(departId: number, minutesRetard: number): Promise<void> {
  await api.post(`/departs/${departId}/retard`, { minutesRetard });
}
