import { Linking } from 'react-native';
import { emitRetourPaiement } from './api/events';
import { verifierPaiement } from './api/paiements';
import { reservation } from './api/reservations';
import { navigationRef } from './navigation/ref';

// Retour depuis la page de paiement Jèko : `yego://paiement?statut=succes|echec
// &reservationId=123&reference=YEGO-P..`. On ne fait QUE déclencher une
// vérification (jamais confiance en `statut` pour afficher un succès : seule
// l'API (POST .../verifier) fait foi), puis on amène le voyageur au bon écran.
//
// Ne fonctionne pas dans Expo Go (schéma personnalisé non routé) — dégrade
// sans erreur : le polling déjà en place dans PaiementScreen prend le relais.

// Réservation dont le retour reste à traiter. Le lien peut arriver avant que
// l'app soit prête (démarrage à froid : Android a tué l'app pendant que le
// voyageur payait dans l'appli de l'opérateur) — on le garde jusqu'à ce que
// la navigation voyageur soit montée, voir `consommerRetourPaiement`.
let retourEnAttente: number | null = null;

function traiterUrl(url: string | null | undefined): void {
  if (!url) return;
  // `url` peut venir de n'importe où (une autre appli, un lien SMS/QR code) —
  // jamais fiable. `decodeURIComponent` lève sur un `%` mal formé : tout le
  // bloc est protégé pour qu'une URL corrompue ne fasse jamais planter l'appli.
  try {
    // Analyse manuelle plutôt que `URL` (support incertain selon le moteur JS
    // embarqué) : "yego://paiement?reservationId=123&..." → chemin + requête.
    const [avantQuery, query = ''] = url.split('?');
    const chemin = avantQuery.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^\/+|\/+$/g, '');
    if (chemin !== 'paiement') return;

    const params = new Map<string, string>();
    for (const paire of query.split('&')) {
      if (!paire) continue;
      const [cle, valeur = ''] = paire.split('=');
      params.set(decodeURIComponent(cle), decodeURIComponent(valeur));
    }

    const reservationId = Number(params.get('reservationId'));
    if (Number.isInteger(reservationId) && reservationId > 0) {
      retourEnAttente = reservationId;
      consommerRetourPaiement();
    }
  } catch {
    // URL mal formée : on l'ignore, le polling dans PaiementScreen reste le
    // mécanisme fiable de toute façon.
  }
}

// Amène le voyageur là où il doit être après le retour de l'opérateur. Appelé
// à la réception du lien, puis à chaque fois que la navigation devient prête
// (AppNavigator) tant qu'un retour est en attente.
export function consommerRetourPaiement(): void {
  if (retourEnAttente == null || !navigationRef.isReady()) return;
  // Pile voyageur pas encore montée (session en cours de restauration, écran
  // de connexion, compte agent…) : on réessaiera quand elle le sera.
  if (!navigationRef.getRootState()?.routeNames.includes('Ticket')) return;

  const reservationId = retourEnAttente;
  retourEnAttente = null;

  // L'écran Paiement de cette réservation est ouvert : il vérifie lui-même et
  // passe au billet (il connaît déjà le nombre de places).
  const courante = navigationRef.getCurrentRoute();
  const params = courante?.params as { reservationId?: number } | undefined;
  if (courante?.name === 'Paiement' && params?.reservationId === reservationId) {
    emitRetourPaiement(reservationId);
    return;
  }

  // Sinon (app relancée à froid, ou voyageur parti sur un autre écran) :
  // payé → billet ; pas encore/échoué → Mes trajets, qui porte « Payer ».
  // Erreur (réseau, réservation d'un autre compte) : on ne bouge pas.
  verifierPaiement(reservationId)
    .then(async (p) => {
      if (!navigationRef.isReady()) return;
      if (p.statut !== 'paye') {
        navigationRef.navigate('Main', { screen: 'MesTrajets' });
        return;
      }
      const nombrePlaces = await reservation(reservationId)
        .then((r) => r.nombrePlaces)
        .catch(() => 1);
      if (navigationRef.isReady()) {
        navigationRef.navigate('Ticket', { reservationId, nombrePlaces });
      }
    })
    .catch(() => {});
}

export function installerEcouteurRetourPaiement(): () => void {
  Linking.getInitialURL().then(traiterUrl);
  const abonnement = Linking.addEventListener('url', ({ url }) => traiterUrl(url));
  return () => abonnement.remove();
}
