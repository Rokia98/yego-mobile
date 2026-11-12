// Fond de carte du suivi GPS (carte Leaflet, voir src/components/CarteVehicule.tsx).
//
// Tuiles raster MapTiler si la clé cliente `EXPO_PUBLIC_MAPTILER_KEY` est fournie
// (voir .env — pour les builds EAS, la déclarer dans les variables d'environnement
// EAS, le .env local n'y est pas envoyé). Sans clé : tuiles OpenStreetMap
// standard, à n'utiliser qu'en dépannage (leur politique d'usage interdit un
// trafic d'application important).

export const MAPTILER_KEY = process.env.EXPO_PUBLIC_MAPTILER_KEY ?? '';

// Styles MapTiler possibles : streets-v2, basic-v2, outdoor-v2, dataviz…
const STYLE_CARTE = 'streets-v2';

export const carteConfiguree = MAPTILER_KEY.length > 0;

export const fondDeCarte = carteConfiguree
  ? {
      // Endpoint raster MapTiler = tuiles 512 px (→ tileSize 512, zoomOffset -1 dans Leaflet).
      url: `https://api.maptiler.com/maps/${STYLE_CARTE}/{z}/{x}/{y}.png?key=${MAPTILER_KEY}`,
      tailleTuile: 512,
      attribution: '© MapTiler © OpenStreetMap',
    }
  : {
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      tailleTuile: 256,
      attribution: '© OpenStreetMap',
    };
