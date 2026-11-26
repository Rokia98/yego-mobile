import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView as WebViewBrut, type WebViewMessageEvent } from 'react-native-webview';
import type { WebViewProps } from 'react-native-webview/lib/WebView';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS } from '../theme';
import { fondDeCarte } from '../maps';

// react-native-webview 14 type son export générique sans `ref` (alors que le
// composant natif la transmet) : on rétablit la seule méthode utilisée ici.
type PoigneeWebView = { injectJavaScript: (js: string) => void };
const WebView = WebViewBrut as unknown as React.ComponentType<
  WebViewProps & React.RefAttributes<PoigneeWebView>
>;

export type Coord = { latitude: number; longitude: number };

type Props = {
  vehicule: Coord | null;
  cap: number | null;
  fraiche: boolean;
  destination: Coord | null;
  /** nom de la ville d'arrivée, affiché sur l'épingle */
  nomDestination?: string | null;
  /** positions déjà parcourues, dans l'ordre chronologique */
  trace: Coord[];
  /** hauteur (px) réservée en bas de carte par la fiche d'info, pour le cadrage */
  paddingBas?: number;
};

// Ce que la carte reçoit à chaque mise à jour (sérialisé en JSON).
type Etat = {
  vehicule: [number, number] | null;
  cap: number | null;
  fraiche: boolean;
  destination: [number, number] | null;
  nomDestination: string | null;
  trace: [number, number][];
  paddingHaut: number;
  paddingBas: number;
};

const ll = (c: Coord): [number, number] => [c.latitude, c.longitude];

// Carte de suivi du véhicule, en Leaflet dans une WebView. Tracé :
// - trajet parcouru : ligne orange pleine (bordée de blanc pour rester lisible) ;
// - point de départ du tracé : pastille sombre ;
// - reste à parcourir : pointillés du car à la destination (à vol d'oiseau,
//   l'API ne fournit pas l'itinéraire routier) ;
// - car : pastille orange orientée selon le cap, grisée si le signal est perdu,
//   déplacée en douceur d'une position à la suivante ;
// - destination : drapeau + nom de la ville.
// La caméra cadre tout au premier affichage puis suit le car, jusqu'à ce que
// l'utilisateur déplace la carte (bouton « recentrer » pour revenir).
export default function CarteVehicule({
  vehicule,
  cap,
  fraiche,
  destination,
  nomDestination = null,
  trace,
  paddingBas = 240,
}: Props) {
  const ref = useRef<PoigneeWebView>(null);
  const [prete, setPrete] = useState(false);
  const insets = useSafeAreaInsets();
  const html = useMemo(() => pageCarte(), []);

  const etat: Etat = {
    vehicule: vehicule ? ll(vehicule) : null,
    cap,
    fraiche,
    destination: destination ? ll(destination) : null,
    nomDestination,
    trace: trace.map(ll),
    paddingHaut: insets.top + 70,
    paddingBas,
  };
  const json = JSON.stringify(etat);

  useEffect(() => {
    if (!prete) return;
    // `json` ne contient que des nombres, booléens et le nom de ville échappé
    // par JSON.stringify : il s'injecte tel quel comme littéral JavaScript.
    ref.current?.injectJavaScript(`window.majCarte && window.majCarte(${json}); true;`);
  }, [prete, json]);

  function surMessage(e: WebViewMessageEvent) {
    if (e.nativeEvent.data === 'prete') setPrete(true);
  }

  return (
    <View style={StyleSheet.absoluteFill}>
      <WebView
        ref={ref}
        source={{ html }}
        originWhitelist={['*']}
        onMessage={surMessage}
        // La page est entièrement locale : on n'autorise aucune navigation
        // (un lien d'attribution touché ne doit pas remplacer la carte).
        onShouldStartLoadWithRequest={(r: { url: string }) => r.url === 'about:blank' || r.url.startsWith('data:')}
        setSupportMultipleWindows={false}
        javaScriptEnabled
        domStorageEnabled={false}
        scrollEnabled={false}
        overScrollMode="never"
        style={styles.webview}
        containerStyle={styles.webview}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  webview: { flex: 1, backgroundColor: '#E9EEF2' },
});

// Leaflet 1.9.4 depuis unpkg, version figée + empreinte d'intégrité (SRI).
function pageCarte(): string {
  const f = fondDeCarte;
  const zoomOffset = f.tailleTuile === 512 ? -1 : 0;
  return `<!doctype html>
<html><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"
  integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"
  integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
<style>
  html, body, #carte { margin: 0; height: 100%; width: 100%; background: #E9EEF2; }
  .leaflet-control-attribution { font-size: 9px; }
  .bus { width: 38px; height: 38px; position: relative; }
  .bus .rond { position: absolute; inset: 0; border-radius: 50%; background: ${COLORS.orange};
    border: 3px solid #fff; box-shadow: 0 2px 6px rgba(0,0,0,.35); display: flex;
    align-items: center; justify-content: center; box-sizing: border-box; }
  .bus.perdu .rond { background: ${COLORS.grayClair}; }
  .bus .fleche { position: absolute; left: 50%; top: -9px; margin-left: -6px; width: 0; height: 0;
    border-left: 6px solid transparent; border-right: 6px solid transparent;
    border-bottom: 9px solid ${COLORS.orange}; }
  .bus.perdu .fleche { border-bottom-color: ${COLORS.grayClair}; }
  .bus .cap { position: absolute; inset: -9px; }
  .dest { width: 30px; height: 30px; border-radius: 50%; background: ${COLORS.dark};
    border: 2px solid #fff; box-shadow: 0 2px 6px rgba(0,0,0,.3); display: flex;
    align-items: center; justify-content: center; box-sizing: border-box; }
  .nom-dest { background: ${COLORS.dark}; color: #fff; border: 0; border-radius: 6px;
    font: 600 12px -apple-system, Roboto, sans-serif; padding: 3px 7px; box-shadow: none; }
  .nom-dest:before { display: none; }
  .depart { width: 14px; height: 14px; border-radius: 50%; background: ${COLORS.dark};
    border: 3px solid #fff; box-shadow: 0 1px 4px rgba(0,0,0,.3); box-sizing: border-box; }
  .recentrer { width: 40px; height: 40px; border-radius: 20px; background: #fff; border: 0;
    box-shadow: 0 2px 6px rgba(0,0,0,.25); display: none; align-items: center; justify-content: center; }
  .recentrer.visible { display: flex; }
</style>
</head><body>
<div id="carte"></div>
<script>
(function () {
  if (!window.L) return; // pas de réseau : la page reste sur le fond neutre
  var carte = L.map('carte', { zoomControl: false, attributionControl: false })
    .setView([7.54, -5.55], 6); // Côte d'Ivoire, en attendant les données
  // En haut à droite : le bas de la carte est couvert par la fiche d'info.
  var attribution = L.control.attribution({ position: 'topright', prefix: false }).addTo(carte);
  attribution.addAttribution(${JSON.stringify(f.attribution)});
  L.tileLayer(${JSON.stringify(f.url)}, {
    tileSize: ${f.tailleTuile}, zoomOffset: ${zoomOffset}, maxZoom: 19
  }).addTo(carte);

  var SVG_BUS = '<svg width="18" height="18" viewBox="0 0 24 24" fill="#fff"><path d="M4 16c0 .88.39 1.67 1 2.22V20a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-1h8v1a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-1.78c.61-.55 1-1.34 1-2.22V6c0-3.5-3.58-4-8-4s-8 .5-8 4v10zm3.5 1a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm9 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm1.5-6H6V6h12v5z"/></svg>';
  var SVG_DRAPEAU = '<svg width="14" height="14" viewBox="0 0 24 24" fill="#fff"><path d="M14.4 6 14 4H5v17h2v-7h5.6l.4 2h7V6z"/></svg>';

  var traceFond = L.polyline([], { color: '#fff', weight: 9, opacity: 0.9, lineCap: 'round', lineJoin: 'round' }).addTo(carte);
  var traceLigne = L.polyline([], { color: '${COLORS.orange}', weight: 5, lineCap: 'round', lineJoin: 'round' }).addTo(carte);
  var reste = L.polyline([], { color: '${COLORS.dark}', weight: 4, opacity: 0.75, dashArray: '6 9', lineCap: 'round' }).addTo(carte);
  var marqueDepart = null, marqueDest = null, marqueBus = null, iconeBusEtat = null;

  var suivre = true, premierCadrage = false, mouvementAuto = false, etat = null;
  var bouton = document.createElement('button');
  bouton.className = 'recentrer';
  bouton.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="${COLORS.dark}"><path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm8.94 3A8.99 8.99 0 0 0 13 3.06V1h-2v2.06A8.99 8.99 0 0 0 3.06 11H1v2h2.06A8.99 8.99 0 0 0 11 20.94V23h2v-2.06A8.99 8.99 0 0 0 20.94 13H23v-2h-2.06zM12 19a7 7 0 1 1 0-14 7 7 0 0 1 0 14z"/></svg>';
  var Controle = L.Control.extend({ onAdd: function () { L.DomEvent.disableClickPropagation(bouton); return bouton; } });
  new Controle({ position: 'bottomright' }).addTo(carte);
  bouton.addEventListener('click', function () { suivre = true; bouton.classList.remove('visible'); cadrer(true); });
  carte.on('dragstart zoomstart', function () {
    if (mouvementAuto) return;
    suivre = false; bouton.classList.add('visible');
  });

  function marges() {
    return { paddingTopLeft: [40, etat ? etat.paddingHaut : 80], paddingBottomRight: [40, etat ? etat.paddingBas + 20 : 260] };
  }
  function auto(fn) { mouvementAuto = true; fn(); setTimeout(function () { mouvementAuto = false; }, 700); }

  function cadrer(anime) {
    if (!etat) return;
    var pts = etat.trace.slice();
    if (etat.vehicule) pts.push(etat.vehicule);
    if (etat.destination) pts.push(etat.destination);
    if (pts.length === 0) return false;
    auto(function () {
      if (pts.length === 1) carte.setView(pts[0], 12, { animate: anime });
      else carte.fitBounds(L.latLngBounds(pts), Object.assign({ animate: anime, maxZoom: 15 }, marges()));
    });
    return true;
  }

  function iconeBus(fraiche, cap) {
    var fleche = cap == null ? '' : '<div class="cap" style="transform:rotate(' + cap + 'deg)"><div class="fleche"></div></div>';
    return L.divIcon({
      className: '', iconSize: [38, 38], iconAnchor: [19, 19],
      html: '<div class="bus' + (fraiche ? '' : ' perdu') + '">' + fleche + '<div class="rond">' + SVG_BUS + '</div></div>'
    });
  }

  // Glissement du marqueur entre deux positions (au lieu d'un saut).
  var animation = null;
  function deplacer(marque, cible) {
    if (animation) cancelAnimationFrame(animation);
    var depart = marque.getLatLng(), t0 = null, duree = 1200;
    function etape(t) {
      if (t0 == null) t0 = t;
      var k = Math.min(1, (t - t0) / duree), e = k * (2 - k);
      marque.setLatLng([depart.lat + (cible[0] - depart.lat) * e, depart.lng + (cible[1] - depart.lng) * e]);
      if (k < 1) animation = requestAnimationFrame(etape);
    }
    animation = requestAnimationFrame(etape);
  }

  window.majCarte = function (e) {
    etat = e;
    attribution.getContainer().style.marginTop = e.paddingHaut - 60 + 'px';
    bouton.style.marginBottom = e.paddingBas + 12 + 'px';
    traceFond.setLatLngs(e.trace);
    traceLigne.setLatLngs(e.trace);

    var origine = e.trace.length ? e.trace[0] : null;
    if (origine) {
      if (!marqueDepart) marqueDepart = L.marker(origine, { icon: L.divIcon({ className: '', html: '<div class="depart"></div>', iconSize: [14, 14], iconAnchor: [7, 7] }), interactive: false }).addTo(carte);
      else marqueDepart.setLatLng(origine);
    }

    if (e.destination) {
      if (!marqueDest) {
        marqueDest = L.marker(e.destination, { icon: L.divIcon({ className: '', html: '<div class="dest">' + SVG_DRAPEAU + '</div>', iconSize: [30, 30], iconAnchor: [15, 15] }), interactive: false }).addTo(carte);
      } else marqueDest.setLatLng(e.destination);
      if (e.nomDestination) {
        var nom = document.createElement('span');
        nom.textContent = e.nomDestination; // texte brut, jamais interprété en HTML
        marqueDest.unbindTooltip().bindTooltip(nom, { permanent: true, direction: 'top', offset: [0, -16], className: 'nom-dest' });
      }
    }

    if (e.vehicule) {
      var cle = (e.fraiche ? 'f' : 'p') + ':' + (e.cap == null ? '' : Math.round(e.cap));
      if (!marqueBus) {
        marqueBus = L.marker(e.vehicule, { icon: iconeBus(e.fraiche, e.cap), zIndexOffset: 1000, interactive: false }).addTo(carte);
      } else {
        if (cle !== iconeBusEtat) marqueBus.setIcon(iconeBus(e.fraiche, e.cap));
        deplacer(marqueBus, e.vehicule);
      }
      iconeBusEtat = cle;
    }

    reste.setLatLngs(e.vehicule && e.destination ? [e.vehicule, e.destination] : []);

    if (!premierCadrage) premierCadrage = cadrer(false);
    else if (suivre && e.vehicule) auto(function () { carte.panTo(e.vehicule, { animate: true, duration: 1 }); });
  };

  window.ReactNativeWebView && window.ReactNativeWebView.postMessage('prete');
})();
</script>
</body></html>`;
}
