import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, Ellipse, G, Line, Path, Rect } from 'react-native-svg';
import { COLORS } from '../theme';

// Illustrations animées de l'onboarding. viewBox commun : 260 × 200.
//
// Chaque élément qui bouge est un calque SVG à part, posé en absolu dans une
// `Animated.View` : on n'anime que des transformations/opacités de vues, donc
// tout tourne sur le thread natif (`useNativeDriver`), sans re-rendu React.
// Les déplacements sont exprimés en unités du viewBox puis multipliés par `u`
// (taille réelle / 260).

type Props = { size?: number };

const PEAU = '#8D5A3B';
const PHARE = '#F9D56E';

// Démarre une animation en boucle au montage, l'arrête au démontage — sauf si
// l'utilisateur a activé « Réduire les animations » sur son téléphone.
function useBoucle(creer: (v: Animated.Value) => Animated.CompositeAnimation): Animated.Value {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let anim: Animated.CompositeAnimation | null = null;
    let actif = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduit) => {
        if (!actif || reduit) return;
        anim = creer(v);
        anim.start();
      });
    return () => {
      actif = false;
      anim?.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return v;
}

// 0 → 1 en continu (défilement, rotation).
const continu = (duree: number) => (v: Animated.Value) =>
  Animated.loop(
    Animated.timing(v, { toValue: 1, duration: duree, easing: Easing.linear, useNativeDriver: true }),
  );

// 0 → 1 → 0 en douceur (flottement, rebond), avec une pause optionnelle.
const vaEtVient =
  (duree: number, pause = 0) =>
  (v: Animated.Value) =>
    Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: duree / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: duree / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.delay(pause),
      ]),
    );

function dimensions(size: number) {
  return { width: size, height: (size * 200) / 260 };
}

// Un calque SVG qui couvre toute l'illustration (même viewBox), à animer.
function Calque({ children, largeur = 260 }: { children: React.ReactNode; largeur?: number }) {
  return (
    <Svg style={StyleSheet.absoluteFill} viewBox={`0 0 ${largeur} 200`} preserveAspectRatio="xMinYMin meet">
      {children}
    </Svg>
  );
}

// --- 1. Recherche : l'autocar roule vers sa destination -----------------------

function Roue({ cx, cy, u, rotation }: { cx: number; cy: number; u: number; rotation: Animated.AnimatedInterpolation<string> }) {
  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: (cx - 15) * u,
        top: (cy - 15) * u,
        width: 30 * u,
        height: 30 * u,
        transform: [{ rotate: rotation }],
      }}
    >
      <Svg width="100%" height="100%" viewBox="0 0 30 30">
        <Circle cx={15} cy={15} r={15} fill={COLORS.dark} />
        <Circle cx={15} cy={15} r={7} fill={COLORS.white} />
        <Line x1={15} y1={8} x2={15} y2={22} stroke={COLORS.dark} strokeWidth={2.5} />
        <Line x1={8} y1={15} x2={22} y2={15} stroke={COLORS.dark} strokeWidth={2.5} />
      </Svg>
    </Animated.View>
  );
}

// Voyageur assis derrière une vitre : tête + épaules.
function Bonhomme({ x, couleur }: { x: number; couleur: string }) {
  return (
    <G>
      <Rect x={x - 9} y={111} width={18} height={11} rx={6} fill={couleur} />
      <Circle cx={x} cy={103} r={6.5} fill={PEAU} />
    </G>
  );
}

function Arbre({ x }: { x: number }) {
  return (
    <G>
      <Rect x={x - 2} y={138} width={4} height={30} rx={2} fill="#B9A58C" />
      <Circle cx={x} cy={130} r={13} fill="#CDEBD7" />
    </G>
  );
}

export function IllustrationRecherche({ size = 240 }: Props) {
  const u = size / 260;
  const route = useBoucle(continu(420));
  const decor = useBoucle(continu(5200));
  const nuages = useBoucle(continu(16000));
  const roues = useBoucle(continu(700));
  const suspension = useBoucle(vaEtVient(380));
  const tetes = useBoucle(vaEtVient(900));
  const epingle = useBoucle(vaEtVient(1400));

  const tx = (v: Animated.Value, distance: number) =>
    v.interpolate({ inputRange: [0, 1], outputRange: [0, -distance * u] });
  const rotation = roues.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });

  return (
    <View style={[dimensions(size), styles.cadre]}>
      {/* Nuages (deux copies côte à côte → défilement sans couture) */}
      <Animated.View style={[styles.bande, { width: 520 * u, transform: [{ translateX: tx(nuages, 260) }] }]}>
        <Calque largeur={520}>
          {[0, 260].map((d) => (
            <G key={d} fill="#E1E7ED">
              <Ellipse cx={d + 60} cy={34} rx={22} ry={9} />
              <Ellipse cx={d + 74} cy={28} rx={14} ry={9} />
              <Ellipse cx={d + 190} cy={48} rx={18} ry={7} />
            </G>
          ))}
        </Calque>
      </Animated.View>

      {/* Décor qui défile derrière le car */}
      <Animated.View style={[styles.bande, { width: 520 * u, transform: [{ translateX: tx(decor, 260) }] }]}>
        <Calque largeur={520}>
          {[0, 260].map((d) => (
            <G key={d}>
              <Arbre x={d + 20} />
              <Arbre x={d + 110} />
              <Arbre x={d + 205} />
            </G>
          ))}
        </Calque>
      </Animated.View>

      {/* Route + marquage au sol (période de 40 unités) */}
      <Calque>
        <Line x1={0} y1={170} x2={260} y2={170} stroke={COLORS.border} strokeWidth={4} />
      </Calque>
      <Animated.View style={[styles.bande, { width: 300 * u, transform: [{ translateX: tx(route, 40) }] }]}>
        <Calque largeur={300}>
          {Array.from({ length: 8 }, (_, i) => (
            <Line key={i} x1={i * 40} y1={186} x2={i * 40 + 20} y2={186} stroke={COLORS.border} strokeWidth={4} strokeLinecap="round" />
          ))}
        </Calque>
      </Animated.View>

      {/* Épingle de destination qui sautille */}
      <Calque>
        <Ellipse cx={206} cy={92} rx={12} ry={3} fill={COLORS.border} />
      </Calque>
      <Animated.View
        style={[StyleSheet.absoluteFill, { transform: [{ translateY: epingle.interpolate({ inputRange: [0, 1], outputRange: [0, -8 * u] }) }] }]}
      >
        <Calque>
          <G transform="translate(178, 26)">
            <Path
              d="M28 0 C 12 0, 0 12, 0 28 C 0 48, 28 60, 28 60 C 28 60, 56 48, 56 28 C 56 12, 44 0, 28 0 Z"
              fill={COLORS.dark}
            />
            <Circle cx={28} cy={26} r={13} fill={COLORS.white} />
          </G>
        </Calque>
      </Animated.View>

      {/* Caisse de l'autocar (suspension) + voyageurs (hochent la tête) */}
      <Animated.View
        style={[StyleSheet.absoluteFill, { transform: [{ translateY: suspension.interpolate({ inputRange: [0, 1], outputRange: [0, -2 * u] }) }] }]}
      >
        <Calque>
          <Rect x={26} y={78} width={150} height={78} rx={16} fill={COLORS.orange} />
          <Rect x={38} y={92} width={36} height={30} rx={6} fill={COLORS.white} />
          <Rect x={84} y={92} width={30} height={30} rx={6} fill={COLORS.white} />
          <Rect x={124} y={92} width={30} height={30} rx={6} fill={COLORS.white} />
          <Rect x={30} y={132} width={142} height={8} rx={4} fill={COLORS.orangeSombre} />
          {/* Phare avant (le car roule vers la droite) */}
          <Rect x={168} y={140} width={8} height={7} rx={2} fill={PHARE} />
        </Calque>
        <Animated.View
          style={[StyleSheet.absoluteFill, { transform: [{ translateY: tetes.interpolate({ inputRange: [0, 1], outputRange: [0, -1.5 * u] }) }] }]}
        >
          <Calque>
            <Bonhomme x={56} couleur={COLORS.green} />
            <Bonhomme x={99} couleur={COLORS.orangeSombre} />
            {/* Chauffeur, à l'avant */}
            <Bonhomme x={139} couleur={COLORS.dark} />
          </Calque>
        </Animated.View>
      </Animated.View>

      <Roue cx={64} cy={158} u={u} rotation={rotation} />
      <Roue cx={140} cy={158} u={u} rotation={rotation} />
    </View>
  );
}

// --- 2. Paiement : les pièces tombent dans le téléphone, paiement validé ------

function Piece({ x, u, chute, delai }: { x: number; u: number; chute: Animated.Value; delai: number }) {
  // `delai` décale la pièce dans le cycle (0..1) pour qu'elles ne tombent pas ensemble.
  const phase = (a: number) => Math.min(1, Math.max(0, a + delai));
  const entree = [0, phase(0.1), phase(0.55), phase(0.65), 1];
  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: (x - 9) * u,
        top: 0,
        width: 18 * u,
        height: 18 * u,
        opacity: chute.interpolate({ inputRange: entree, outputRange: [0, 1, 1, 0, 0], extrapolate: 'clamp' }),
        transform: [
          { translateY: chute.interpolate({ inputRange: entree, outputRange: [-4 * u, 4 * u, 62 * u, 70 * u, 70 * u], extrapolate: 'clamp' }) },
        ],
      }}
    >
      <Svg width="100%" height="100%" viewBox="0 0 18 18">
        <Circle cx={9} cy={9} r={9} fill={COLORS.orange} />
        <Circle cx={9} cy={9} r={5} fill={COLORS.orangeWash} />
      </Svg>
    </Animated.View>
  );
}

export function IllustrationPaiement({ size = 240 }: Props) {
  const u = size / 260;
  const flottement = useBoucle(vaEtVient(2600));
  const chute = useBoucle(continu(2200));
  const validation = useBoucle((v) =>
    Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 260, easing: Easing.out(Easing.back(2)), useNativeDriver: true }),
        Animated.delay(1800),
        Animated.timing(v, { toValue: 0, duration: 200, useNativeDriver: true }),
        Animated.delay(300),
      ]),
    ),
  );
  const flotte = (amplitude: number) =>
    flottement.interpolate({ inputRange: [0, 1], outputRange: [0, -amplitude * u] });

  return (
    <View style={[dimensions(size), styles.cadre]}>
      <Calque>
        <Line x1={20} y1={172} x2={240} y2={172} stroke={COLORS.border} strokeWidth={4} strokeLinecap="round" />
      </Calque>

      {/* Pièces décoratives qui flottent */}
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateY: flotte(6) }] }]}>
        <Calque>
          <Circle cx={54} cy={70} r={14} fill={COLORS.orangeWash} />
          <Circle cx={54} cy={70} r={6} fill={COLORS.orange} />
          <Circle cx={40} cy={116} r={10} fill={COLORS.orangeWash} />
          <Circle cx={222} cy={52} r={8} fill={COLORS.orangeWash} />
        </Calque>
      </Animated.View>

      {/* Téléphone */}
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateY: flotte(3) }] }]}>
        <Calque>
          <Rect x={86} y={20} width={104} height={158} rx={18} fill={COLORS.dark} />
          <Rect x={96} y={34} width={84} height={118} rx={8} fill={COLORS.white} />
          <Rect x={124} y={162} width={28} height={6} rx={3} fill={COLORS.white} opacity={0.5} />
          <Circle cx={138} cy={74} r={22} fill={COLORS.orange} />
          <Circle cx={138} cy={74} r={12} fill={COLORS.white} opacity={0.35} />
          <Rect x={108} y={108} width={60} height={8} rx={4} fill={COLORS.border} />
          <Rect x={108} y={124} width={40} height={8} rx={4} fill={COLORS.border} />
        </Calque>
        <Piece x={126} u={u} chute={chute} delai={0} />
        <Piece x={150} u={u} chute={chute} delai={0.3} />
      </Animated.View>

      {/* Pastille « validé » qui apparaît en rebondissant */}
      <Animated.View
        style={{
          position: 'absolute',
          left: 154 * u,
          top: 126 * u,
          width: 48 * u,
          height: 48 * u,
          opacity: validation,
          transform: [{ scale: validation.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }],
        }}
      >
        <Svg width="100%" height="100%" viewBox="154 126 48 48">
          <Circle cx={178} cy={150} r={24} fill={COLORS.green} />
          <Path d="M167 150 l7 7 l14 -15" stroke={COLORS.white} strokeWidth={6} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Animated.View>
    </View>
  );
}

// --- 3. Billet : le QR code est scanné ----------------------------------------

export function IllustrationTicket({ size = 240 }: Props) {
  const u = size / 260;
  const flottement = useBoucle(vaEtVient(2800));
  const scan = useBoucle(vaEtVient(1800, 250));
  const modules = [
    [0, 0], [1, 0], [2, 0], [4, 0],
    [0, 1], [2, 1], [3, 1],
    [0, 2], [1, 2], [4, 2],
    [2, 3], [3, 3],
    [0, 4], [1, 4], [3, 4], [4, 4],
  ];
  return (
    <View style={[dimensions(size), styles.cadre]}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            transform: [
              { translateY: flottement.interpolate({ inputRange: [0, 1], outputRange: [0, -6 * u] }) },
              { rotate: flottement.interpolate({ inputRange: [0, 1], outputRange: ['-1.5deg', '1.5deg'] }) },
            ],
          },
        ]}
      >
        <Calque>
          <Rect x={34} y={46} width={192} height={108} rx={16} fill={COLORS.white} stroke={COLORS.border} strokeWidth={2} />
          <Line x1={158} y1={58} x2={158} y2={142} stroke={COLORS.border} strokeWidth={3} strokeDasharray="6 7" strokeLinecap="round" />
          <Circle cx={158} cy={46} r={9} fill={COLORS.background} />
          <Circle cx={158} cy={154} r={9} fill={COLORS.background} />
          <G transform="translate(54, 62)">
            {modules.map(([c, r], i) => (
              <Rect key={i} x={c * 15} y={r * 15} width={12} height={12} rx={2} fill={COLORS.dark} />
            ))}
          </G>
          <Rect x={176} y={72} width={38} height={8} rx={4} fill={COLORS.dark} />
          <Rect x={176} y={92} width={30} height={7} rx={3.5} fill={COLORS.border} />
          <Rect x={176} y={108} width={34} height={7} rx={3.5} fill={COLORS.border} />
          <Rect x={176} y={124} width={22} height={7} rx={3.5} fill={COLORS.orange} />
        </Calque>

        {/* Faisceau de scan qui balaie le QR code */}
        <Animated.View
          style={{
            position: 'absolute',
            left: 48 * u,
            top: 58 * u,
            width: 84 * u,
            height: 4 * u,
            borderRadius: 2 * u,
            backgroundColor: COLORS.orange,
            opacity: 0.85,
            shadowColor: COLORS.orange,
            shadowOpacity: 0.6,
            shadowRadius: 6,
            elevation: 3,
            transform: [{ translateY: scan.interpolate({ inputRange: [0, 1], outputRange: [0, 76 * u] }) }],
          }}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  cadre: { overflow: 'hidden' },
  bande: { position: 'absolute', top: 0, bottom: 0, left: 0 },
});
