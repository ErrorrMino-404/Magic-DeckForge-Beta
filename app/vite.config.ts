import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { VitePWA } from 'vite-plugin-pwa';

// La fotocamera richiede un contesto sicuro. localhost lo e' gia', un IP di
// rete locale no: per provare dal telefono serve HTTPS -> `npm run dev:https`.
const https = process.env.VITE_HTTPS === '1';

// Identificativo della build, mostrato in Impostazioni. Serve a sapere quale
// versione sta girando su un telefono senza doverlo indovinare.
const BUILD_ID = new Date().toISOString().slice(0, 16).replace('T', ' ');

// Il sito e' pubblicato come *project site* su GitHub Pages, cioe' sotto
// https://errorrmino-404.github.io/Magic-DeckForge-Beta/ e non sulla root del
// dominio. Con base '/' la pagina si apre bianca: index.html cercherebbe i
// bundle in /assets invece che nel sottopercorso. Per lo stesso motivo i path
// assoluti scritti nel codice (/tesseract/, /mana/, i cataloghi) passano da
// import.meta.env.BASE_URL, che Vite sostituisce con questo valore.
// VITE_BASE serve a ricompilare per un'altra destinazione senza toccare il file.
const BASE = process.env.VITE_BASE ?? '/Magic-DeckForge-Beta/';

export default defineConfig({
  base: BASE,
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  plugins: [
    react(),
    ...(https ? [basicSsl()] : []),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'favicon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png'],
      manifest: false,          // il manifest e scritto a mano in public/
      workbox: {
        // Il codice dell app va precaricato, altrimenti senza rete si apre
        // una pagina bianca. Insieme ai dati e al motore OCR: circa 12 MB
        // una volta sola, e poi l app funziona in aereo.
        globPatterns: ['**/*.{js,css,html,png,svg,webmanifest}', 'data/*.gz', 'tesseract/**/*'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        // Le immagini delle carte vengono da Scryfall: si tengono se gia
        // viste, ma la loro assenza non deve rompere nulla.
        runtimeCaching: [{
          urlPattern: /^https:\/\/cards\.scryfall\.io\/.*/,
          handler: 'CacheFirst',
          options: {
            cacheName: 'scryfall-immagini',
            expiration: { maxEntries: 600, maxAgeSeconds: 60 * 60 * 24 * 60 },
            cacheableResponse: { statuses: [0, 200] },
          },
        }],
      },
    }),
  ],
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173, ...(https ? { https: {} } : {}) },
  assetsInclude: ['**/*.gz'],
});
