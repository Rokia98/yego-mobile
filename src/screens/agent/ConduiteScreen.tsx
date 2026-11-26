import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Linking,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, RADIUS } from '../../theme';
import HeroHeader from '../../components/HeroHeader';
import Card from '../../components/Card';
import Button from '../../components/Button';
import FadeIn from '../../components/FadeIn';
import PressableScale from '../../components/PressableScale';
import PulseDot from '../../components/PulseDot';
import BottomSheet from '../../components/BottomSheet';
import { departsCompagnie } from '../../api/departs';
import { extraireMessage } from '../../api/erreurs';
import { formatDateCourt, formatHeure, formatRelatif, versYmd, ajouterJours } from '../../format';
import { useLangue } from '../../i18n';
import { useProfil } from '../../auth/ProfilContext';
import { vibrer } from '../../haptics';
import {
  arriverConduite,
  conduiteEnCours,
  declarerRetard,
  demanderPermissions,
  demarrerConduite,
  gpsActif,
  onStatsConduite,
  permissionAccordee,
  reprendreConduite,
  reprendreSurCeTelephone,
  type ConduiteActive,
  type StatsConduite,
} from '../../conduite/conduite';
import type { DepartResultat } from '../../api/types';

const RETARDS = [15, 30, 45, 60, 90, 120];

// Onglet « Conduite » de l'agent / du chauffeur : démarrer un départ puis
// partager la position du car jusqu'à l'arrivée (voir src/conduite/conduite.ts).
export default function ConduiteScreen() {
  const { t, locale } = useLangue();
  const { profil } = useProfil();
  const [conduite, setConduite] = useState<ConduiteActive | null>(null);
  const [gps, setGps] = useState(false);
  const [stats, setStats] = useState<StatsConduite | null>(null);
  const [departs, setDeparts] = useState<DepartResultat[]>([]);
  const [chargement, setChargement] = useState(true);
  const [rafraichit, setRafraichit] = useState(false);
  const [action, setAction] = useState<number | 'arrivee' | 'retard' | 'gps' | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [feuilleRetard, setFeuilleRetard] = useState(false);
  const [, setTic] = useState(0);
  const dejaCharge = useRef(false);

  const notif = (route: string) => ({ titre: t.conduite.notifTitre(route), texte: t.conduite.notifTexte });

  const charger = useCallback(
    async (mode: 'initial' | 'refresh' | 'silencieux' = 'initial') => {
      if (mode === 'refresh') setRafraichit(true);
      else if (mode === 'initial') setChargement(true);
      setErreur(null);
      try {
        const enCours = await conduiteEnCours();
        if (enCours) {
          await reprendreConduite(notif(enCours.routeLabel));
          setConduite(enCours);
          setGps(await gpsActif());
        } else {
          setConduite(null);
          if (profil?.compagnieId) {
            const aujourdhui = versYmd(new Date());
            const liste = await departsCompagnie(profil.compagnieId, ajouterJours(aujourdhui, -1), aujourdhui);
            setDeparts(liste.filter((d) => d.statut === 'planifie' || d.statut === 'en_route'));
          }
        }
      } catch (e) {
        setErreur(extraireMessage(e));
      } finally {
        setChargement(false);
        setRafraichit(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profil?.compagnieId, t],
  );

  useFocusEffect(
    useCallback(() => {
      charger(dejaCharge.current ? 'silencieux' : 'initial');
      dejaCharge.current = true;
    }, [charger]),
  );

  useEffect(() => onStatsConduite(setStats), []);

  // La tâche GPS s'est arrêtée d'elle-même (départ terminé ailleurs, jeton expiré).
  useEffect(() => {
    if (stats?.erreur !== 'arrete' || !conduite) return;
    Alert.alert(t.conduite.titre, t.conduite.arreteAilleurs);
    setConduite(null);
    charger('silencieux');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats?.erreur]);

  // Rafraîchit « il y a N s » pendant la conduite.
  useEffect(() => {
    if (!conduite) return;
    const id = setInterval(() => setTic((n) => n + 1), 5000);
    return () => clearInterval(id);
  }, [conduite]);

  function confirmerDemarrage(d: DepartResultat) {
    vibrer.selection();
    const route = `${d.trajet.villeDepart.nom} → ${d.trajet.villeArrivee.nom}`;
    if (d.statut === 'en_route') {
      Alert.alert(t.conduite.reprendreTitre, t.conduite.reprendreTexte(route), [
        { text: t.commun.annuler, style: 'cancel' },
        { text: t.conduite.reprendre, onPress: () => avecDivulgation(() => demarrer(d.id, route, true)) },
      ]);
      return;
    }
    Alert.alert(t.conduite.confirmerTitre, t.conduite.confirmerTexte(route), [
      { text: t.commun.annuler, style: 'cancel' },
      { text: t.conduite.demarrer, onPress: () => avecDivulgation(() => demarrer(d.id, route)) },
    ]);
  }

  // Explique la collecte de position avant la demande d'autorisation système
  // (bonne pratique Google Play : la collecte continue écran éteint).
  async function avecDivulgation(suite: () => void) {
    if (await permissionAccordee()) {
      suite();
      return;
    }
    Alert.alert(t.conduite.divulgationTitre, t.conduite.divulgationTexte, [
      { text: t.commun.annuler, style: 'cancel' },
      { text: t.conduite.continuer, onPress: suite },
    ]);
  }

  function alerteReglages(titre: string, texte: string) {
    Alert.alert(titre, texte, [
      { text: t.commun.annuler, style: 'cancel' },
      { text: t.conduite.ouvrirReglages, onPress: () => Linking.openSettings() },
    ]);
  }

  async function demarrer(departId: number, route: string, reprise = false) {
    const perm = await demanderPermissions();
    if (perm === 'refusee') {
      alerteReglages(t.conduite.permissionRefuseeTitre, t.conduite.permissionRefuseeTexte);
      return;
    }
    setAction(departId);
    setErreur(null);
    try {
      const c = reprise
        ? await reprendreSurCeTelephone(departId, route, notif(route))
        : await demarrerConduite(departId, route, notif(route));
      vibrer.succes();
      setConduite(c);
      setGps(await gpsActif());
    } catch (e) {
      vibrer.erreur();
      // 404 sur /suivi-token : API antérieure à 0.31.0, reprise impossible.
      if (reprise && (e as { response?: { status?: number } }).response?.status === 404) {
        Alert.alert(t.conduite.autreTelephoneTitre, t.conduite.autreTelephoneTexte);
      } else {
        setErreur(extraireMessage(e));
      }
      charger('silencieux');
    } finally {
      setAction(null);
    }
  }

  async function relancerGps() {
    if (!conduite) return;
    setAction('gps');
    const perm = await demanderPermissions();
    if (perm !== 'ok') {
      alerteReglages(t.conduite.permissionRefuseeTitre, t.conduite.permissionRefuseeTexte);
    } else {
      await reprendreConduite(notif(conduite.routeLabel));
    }
    setGps(await gpsActif());
    setAction(null);
  }

  function confirmerArrivee() {
    Alert.alert(t.conduite.arriveTitre, t.conduite.arriveTexte, [
      { text: t.commun.annuler, style: 'cancel' },
      { text: t.conduite.arrive, onPress: arriver },
    ]);
  }

  async function arriver() {
    setAction('arrivee');
    setErreur(null);
    try {
      await arriverConduite();
      vibrer.succes();
      setConduite(null);
      Alert.alert(t.conduite.titre, t.conduite.arriveOk);
      charger('silencieux');
    } catch (e) {
      vibrer.erreur();
      setErreur(extraireMessage(e));
    } finally {
      setAction(null);
    }
  }

  async function retard(minutes: number) {
    if (!conduite) return;
    setFeuilleRetard(false);
    setAction('retard');
    setErreur(null);
    try {
      await declarerRetard(conduite.departId, minutes);
      vibrer.succes();
      Alert.alert(t.conduite.signalerRetard, t.conduite.retardEnvoye);
    } catch (e) {
      vibrer.erreur();
      setErreur(extraireMessage(e));
    } finally {
      setAction(null);
    }
  }

  // --- Conduite en cours ------------------------------------------------------
  if (conduite) {
    const derniere = stats?.derniere ?? null;
    const jetonInvalide = conduite.jetonInvalide || stats?.erreur === 'jeton';
    const statut = jetonInvalide
      ? { icone: 'key' as const, couleur: COLORS.danger, texte: t.conduite.jetonExpire(stats?.enAttente ?? 0) }
      : !gps
      ? { icone: 'alert-circle' as const, couleur: COLORS.danger, texte: t.conduite.gpsArrete }
      : stats?.erreur === 'reseau'
        ? { icone: 'cloud-offline' as const, couleur: COLORS.orangeSombre, texte: t.conduite.horsLigne(stats.enAttente) }
        : stats?.dernierEnvoi
          ? { icone: 'checkmark-circle' as const, couleur: COLORS.green, texte: t.conduite.derniereEnvoi(formatRelatif(stats.dernierEnvoi, locale)) }
          : { icone: 'locate' as const, couleur: COLORS.gray, texte: t.conduite.attenteGps };

    return (
      <SafeAreaView style={styles.container} edges={['bottom']}>
        <HeroHeader titre={t.conduite.titre} sousTitre={t.conduite.sousTitreActif} />
        <ScrollView contentContainerStyle={styles.contenu}>
          <Card style={styles.carteActive} ombre>
            <View style={styles.direct}>
              <PulseDot couleur={gps ? COLORS.green : COLORS.grayClair} />
              <Text style={[styles.directTexte, !gps && { color: COLORS.gray }]}>{t.conduite.enDirect}</Text>
            </View>
            <Text style={styles.routeActive}>{conduite.routeLabel}</Text>
            <Text style={styles.meta}>{t.conduite.demarreA(formatHeure(conduite.demarreA, locale))}</Text>

            <View style={[styles.statut, { borderColor: statut.couleur }]}>
              <Ionicons name={statut.icone} size={18} color={statut.couleur} />
              <Text style={[styles.statutTexte, { color: statut.couleur }]}>{statut.texte}</Text>
            </View>
            {jetonInvalide ? (
              <Button
                titre={t.conduite.reprendre}
                icone="refresh"
                taille="md"
                chargement={action === conduite.departId}
                onPress={() => demarrer(conduite.departId, conduite.routeLabel, true)}
              />
            ) : !gps && (
              <Button
                titre={t.conduite.relancerGps}
                icone="refresh"
                variante="secondaire"
                taille="md"
                chargement={action === 'gps'}
                onPress={relancerGps}
              />
            )}

            {gps && !jetonInvalide && (
              <View style={styles.astuce}>
                <Ionicons name="phone-portrait-outline" size={15} color={COLORS.gray} />
                <Text style={styles.astuceTexte}>{t.conduite.ecranAllume}</Text>
              </View>
            )}

            <View style={styles.chiffres}>
              <Chiffre valeur={String(stats?.envoyes ?? 0)} libelle={t.conduite.envoyees} />
              <Chiffre valeur={derniere?.precision != null ? `${derniere.precision} m` : '–'} libelle={t.conduite.precision} />
              <Chiffre valeur={derniere?.vitesse != null ? `${Math.round(derniere.vitesse)} km/h` : '–'} libelle={t.conduite.vitesse} />
            </View>
          </Card>

          {erreur && <Text style={styles.erreur}>{erreur}</Text>}

          <Button
            titre={t.conduite.signalerRetard}
            icone="time-outline"
            variante="secondaire"
            chargement={action === 'retard'}
            onPress={() => setFeuilleRetard(true)}
          />
          <Button
            titre={t.conduite.arrive}
            icone="flag"
            desactive={jetonInvalide}
            chargement={action === 'arrivee'}
            onPress={confirmerArrivee}
          />
        </ScrollView>

        <BottomSheet visible={feuilleRetard} titre={t.conduite.retardTitre} onClose={() => setFeuilleRetard(false)}>
          <View style={styles.retards}>
            {RETARDS.map((m) => (
              <PressableScale key={m} onPress={() => retard(m)} style={styles.retardChip}>
                <Text style={styles.retardTexte}>{m >= 60 ? `${m / 60} h${m % 60 ? ` ${m % 60}` : ''}` : `${m} min`}</Text>
              </PressableScale>
            ))}
          </View>
        </BottomSheet>
      </SafeAreaView>
    );
  }

  // --- Choix du départ ----------------------------------------------------------
  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <HeroHeader titre={t.conduite.titre} sousTitre={t.conduite.sousTitreLibre} />
      {chargement ? (
        <ActivityIndicator color={COLORS.orange} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={departs}
          keyExtractor={(d) => String(d.id)}
          contentContainerStyle={styles.liste}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={rafraichit} onRefresh={() => charger('refresh')} tintColor={COLORS.orange} />
          }
          ListHeaderComponent={<Text style={styles.intro}>{t.conduite.intro}</Text>}
          ListEmptyComponent={
            <View style={styles.vide}>
              <Ionicons name="bus-outline" size={40} color={COLORS.grayClair} />
              <Text style={styles.videTitre}>{t.agent.aucunDepart}</Text>
              <Text style={styles.videTexte}>{t.agent.aucunDepartTexte}</Text>
            </View>
          }
          renderItem={({ item, index }) => {
            const enRoute = item.statut === 'en_route';
            return (
              <FadeIn delai={Math.min(index * 50, 300)}>
                <Card style={styles.carte}>
                  <View style={styles.corps}>
                    <Text style={styles.route} numberOfLines={1}>
                      {item.trajet.villeDepart.nom} → {item.trajet.villeArrivee.nom}
                    </Text>
                    <Text style={styles.meta} numberOfLines={1}>
                      {formatDateCourt(item.dateDepart, locale)} · {formatHeure(item.trajet.heureDepart, locale)} ·{' '}
                      {enRoute ? t.conduite.dejaEnRoute : t.conduite.planifie}
                    </Text>
                  </View>
                  <Button
                    titre={enRoute ? t.conduite.reprendre : t.conduite.demarrer}
                    icone="navigate"
                    taille="md"
                    pleineLargeur={false}
                    variante={enRoute ? 'secondaire' : 'primaire'}
                    chargement={action === item.id}
                    desactive={action != null}
                    onPress={() => confirmerDemarrage(item)}
                  />
                </Card>
              </FadeIn>
            );
          }}
        />
      )}
      {erreur && <Text style={styles.erreur}>{erreur}</Text>}
    </SafeAreaView>
  );
}

function Chiffre({ valeur, libelle }: { valeur: string; libelle: string }) {
  return (
    <View style={styles.chiffre}>
      <Text style={styles.chiffreValeur} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {valeur}
      </Text>
      <Text style={styles.chiffreLibelle} numberOfLines={2}>
        {libelle}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  contenu: { padding: 16, gap: 12 },
  liste: { padding: 16, gap: 10, flexGrow: 1 },
  intro: { fontSize: 13, color: COLORS.gray, lineHeight: 19, marginBottom: 4 },
  vide: { alignItems: 'center', gap: 8, marginTop: 40, paddingHorizontal: 30 },
  videTitre: { fontSize: 16, fontWeight: '800', color: COLORS.dark, marginTop: 6 },
  videTexte: { fontSize: 13, color: COLORS.gray, textAlign: 'center', lineHeight: 19 },
  carte: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  corps: { flex: 1, gap: 2 },
  route: { fontSize: 15, fontWeight: '800', color: COLORS.dark },
  meta: { fontSize: 12, color: COLORS.gray },
  erreur: { color: COLORS.danger, fontSize: 13, textAlign: 'center', padding: 12 },

  carteActive: { padding: 18, gap: 10 },
  direct: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  directTexte: { fontSize: 11, fontWeight: '800', color: COLORS.green, letterSpacing: 0.6 },
  routeActive: { fontSize: 20, fontWeight: '800', color: COLORS.dark },
  statut: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 4,
  },
  statutTexte: { fontSize: 13, fontWeight: '700', flex: 1 },
  astuce: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  astuceTexte: { fontSize: 12, color: COLORS.gray, flex: 1, lineHeight: 17 },
  chiffres: { flexDirection: 'row', gap: 8, marginTop: 4 },
  chiffre: { flex: 1, backgroundColor: COLORS.background, borderRadius: RADIUS.md, padding: 10, gap: 2 },
  chiffreValeur: { fontSize: 17, fontWeight: '800', color: COLORS.dark },
  chiffreLibelle: { fontSize: 11, color: COLORS.gray },

  retards: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingBottom: 8 },
  retardChip: {
    flexBasis: '30%',
    flexGrow: 1,
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  retardTexte: { fontSize: 15, fontWeight: '700', color: COLORS.dark },
});
