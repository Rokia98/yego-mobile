import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, RADIUS } from '../theme';
import PressableScale from './PressableScale';
import { useLangue } from '../i18n';
import { vibrer } from '../haptics';
import { formatCodeRetrait } from '../retrait';

type Props = {
  code: string;
  /** « Abidjan → Yamoussoukro », repris dans le message partagé */
  route: string;
  /** date et heure du départ, reprises dans le message partagé */
  quand: string;
  /** « grand » : écran de confirmation ; « compact » : carte de Mes trajets */
  taille?: 'grand' | 'compact';
};

// Code de retrait d'une compagnie non digitalisée, lisible de loin au guichet,
// avec copie et partage (SMS, WhatsApp… pour un proche qui retire le billet).
export default function CodeRetrait({ code, route, quand, taille = 'grand' }: Props) {
  const { t } = useLangue();
  const [copie, setCopie] = useState(false);
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);
  const grand = taille === 'grand';

  useEffect(() => () => {
    if (minuteur.current) clearTimeout(minuteur.current);
  }, []);

  async function copier() {
    await Clipboard.setStringAsync(code);
    vibrer.succes();
    setCopie(true);
    if (minuteur.current) clearTimeout(minuteur.current);
    minuteur.current = setTimeout(() => setCopie(false), 2000);
  }

  function partager() {
    vibrer.selection();
    Share.share({ message: t.retrait.partageMessage(code, route, quand) }).catch(() => {});
  }

  return (
    <View style={[styles.cadre, grand ? styles.cadreGrand : styles.cadreCompact]}>
      {!grand && <Text style={styles.libelle}>{t.retrait.codeCourt}</Text>}
      <Text
        style={[styles.code, grand ? styles.codeGrand : styles.codeCompact]}
        selectable
        numberOfLines={1}
        adjustsFontSizeToFit
        accessibilityLabel={`${t.retrait.codeCourt} : ${code.split('').join(' ')}`}
      >
        {formatCodeRetrait(code)}
      </Text>
      <View style={styles.actions}>
        <PressableScale onPress={copier} style={styles.action} accessibilityRole="button">
          <Ionicons name={copie ? 'checkmark' : 'copy-outline'} size={16} color={COLORS.orangeSombre} />
          <Text style={styles.actionTexte}>{copie ? t.retrait.copie : t.retrait.copier}</Text>
        </PressableScale>
        <PressableScale onPress={partager} style={styles.action} accessibilityRole="button">
          <Ionicons name="share-social-outline" size={16} color={COLORS.orangeSombre} />
          <Text style={styles.actionTexte}>{t.retrait.partager}</Text>
        </PressableScale>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cadre: {
    alignItems: 'center',
    alignSelf: 'stretch',
    backgroundColor: COLORS.orangeWash,
    borderRadius: RADIUS.lg,
    borderWidth: 1.5,
    borderColor: COLORS.orange,
    borderStyle: 'dashed',
  },
  cadreGrand: { paddingVertical: 22, paddingHorizontal: 16, gap: 14 },
  cadreCompact: { paddingVertical: 12, paddingHorizontal: 12, gap: 8, marginTop: 4 },
  libelle: {
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    color: COLORS.orangeSombre,
    fontWeight: '700',
  },
  code: {
    color: COLORS.dark,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  codeGrand: { fontSize: 52, letterSpacing: 6, lineHeight: 60 },
  codeCompact: { fontSize: 28, letterSpacing: 4, lineHeight: 34 },
  actions: { flexDirection: 'row', gap: 10 },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  actionTexte: { fontSize: 13, fontWeight: '700', color: COLORS.orangeSombre },
});
