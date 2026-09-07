# DeckForge — sito pubblicato

Questo repository ospita il sito su **https://errorrmino-404.github.io/** tramite GitHub Pages.

DeckForge è una PWA offline-first per scansionare con la fotocamera i titoli delle carte
Magic: The Gathering in italiano e in inglese (OCR con Tesseract.js), tenere una collezione
locale e generare mazzi per il formato Commander.

## Cosa NON è questo repository

Contiene **soltanto il sito compilato** — l'equivalente del contenuto di `<progetto>/app/dist`
del progetto sorgente. Non ci sono sorgenti, non c'è codice TypeScript/React, non c'è la
pipeline di preparazione dei cataloghi. Il progetto vero vive in locale sul PC del proprietario
e non è pubblicato da nessuna parte. Chi vuole modificare l'app deve partire da quel progetto,
non da questo repository.

## Come si usa il sito

1. Aprire https://errorrmino-404.github.io/ da telefono (Safari su iPhone, Chrome su Android).
2. Aggiungerlo alla schermata Home: è una PWA, si installa come un'app.
3. Al primo avvio restare online finché l'app non segnala **"Disponibile offline"**: da quel
   momento i cataloghi delle carte e il motore OCR sono in cache e l'app funziona anche in
   modalità aereo.
4. Da quel punto in poi non serve rete se non per aggiornamenti del sito o per l'assistente AI
   opzionale (vedi sotto).

Non è necessario un account Apple Developer né un backend: è tutto file statico servito da
GitHub Pages.

## Contenuto della cartella

| Percorso | Cosa contiene |
|---|---|
| `index.html` | pagina d'ingresso, riferimenti a bundle e manifest |
| `assets/` | bundle JS e CSS compilati da Vite (React, motore mazzi, UI) |
| `data/` | indice carte e tag, compressi: `cards.json.gz` (~5,4 MB) e `tags.json.gz` (~1 MB) |
| `mana/` | simboli SVG dei costi di mana (84 file) |
| `tesseract/` | motore OCR (`worker.min.js`, i due `.wasm.js` con SIMD e senza) e i modelli lingua `eng.traineddata.gz` / `ita.traineddata.gz` |
| `sw.js`, `workbox-*.js` | service worker e runtime Workbox che gestiscono la cache offline |
| `icon-180.png`, `icon-192.png`, `icon-512.png` | icone per schermata Home e manifest |
| `manifest.webmanifest` | manifest PWA (nome, icone, colori, `display: standalone`) |
| `.nojekyll` | disattiva l'elaborazione Jekyll di GitHub Pages: senza questo file le cartelle che iniziano con `_` verrebbero ignorate e alcuni file serviti male |

Dimensione totale della cartella (esclusa `.git`): **~18 MB**, per 104 file. La cartella `data/`
pesa circa 6,4 MB, `tesseract/` circa 11 MB, `mana/` circa 340 KB, `assets/` circa 408 KB.

## Privacy

- La collezione, i mazzi salvati e le foto scattate con la fotocamera restano sul dispositivo
  dell'utente, in IndexedDB del browser. Non c'è alcun database sul server.
- Le immagini delle carte mostrate nell'app arrivano da **Scryfall**.
- L'unica chiamata di rete facoltativa è l'**assistente AI**: solo se l'utente inserisce una
  propria chiave Google AI Studio nelle Impostazioni, l'app manda a Gemini il comandante scelto
  e un elenco di carte candidate (nome e testo, dati pubblici di Scryfall) per farsi suggerire
  il nucleo sinergico del mazzo. Senza chiave la funzione non esiste e non parte nessuna
  chiamata. Non escono mai la collezione intera, i mazzi salvati o le immagini della fotocamera.
- La chiave AI, se inserita, vive solo in IndexedDB su quel dispositivo: non c'è un backend che
  la custodisce.

## Come si aggiorna il sito

Il sito si ricompila nel progetto sorgente in locale e si ricopia qui:

```powershell
cd <progetto>\app
npm ci
npm run build
```

La build pronta da pubblicare finisce in `<progetto>/app/dist`. Poi:

1. Copiare il contenuto di `<progetto>/app/dist` sopra questa cartella (sostituendo i file).
2. **Rimuovere l'eventuale file `CNAME`**: se presente in `dist` è un residuo di una
   pubblicazione fatta su Surge e su GitHub Pages non serve — anzi, con un dominio non
   configurato può rompere l'accesso al sito.
3. Assicurarsi che `.nojekyll` resti presente (deve restare vuoto, nella radice).
4. Aggiungere, fare commit e push.

```powershell
git add -A
git commit -m "Aggiorna sito compilato"
git push
```

GitHub Pages ripubblica da solo, di norma entro un minuto dal push.

## Come si spegne la pubblicazione

Dal più leggero al più radicale:

1. **Disattivare Pages senza toccare il repository**: Settings > Pages > Unpublish site (o
   scegliere "None" come sorgente). Il codice resta su GitHub ma non viene più servito.
   Da riga di comando, con `gh` autenticato:

   ```powershell
   gh api -X DELETE repos/ErrorrMino-404/ErrorrMino-404.github.io/pages
   ```

2. **Rendere il repository privato**: Settings > General > Danger Zone > Change visibility.
   GitHub Pages gratuito non serve siti da repository privati, quindi il sito smette di
   rispondere finché resta privato.
3. **Cancellare il repository**: Settings > General > Danger Zone > Delete this repository.
   Rimuove sito e storico in modo definitivo.

## Nota tecnica: i cataloghi `.json.gz`

GitHub Pages serve `cards.json.gz` e `tags.json.gz` come file grezzi, senza impostare
`Content-Encoding: gzip`: il browser non li scompatta da solo, arriva un blob compresso e tocca
all'app farlo. (I `.traineddata.gz` sotto `tesseract/` non passano da qui: se li sbriga
Tesseract.js per conto suo.) Il codice gestisce tre casi:

- il server ha impostato `Content-Encoding: gzip` e il browser ha già scompattato: il payload è
  già JSON;
- il `.gz` arriva grezzo e il browser sa scompattarlo da solo con `DecompressionStream`: via
  nativa, veloce;
- il `.gz` arriva grezzo e `DecompressionStream` non esiste — il caso di Safari iOS prima della
  16.4: si usa un decompressore JavaScript (`fflate`) come ripiego.

Senza questo ripiego il sito pubblicato risultava inutilizzabile su iPhone con iOS meno recente,
pur funzionando in locale durante lo sviluppo (dove il server dev imposta l'intestazione gzip).

## Crediti

- Dati e immagini delle carte: [Scryfall](https://scryfall.com/).
- Riconoscimento ottico dei titoli: [Tesseract.js](https://tesseract.projectnaptha.com/).
