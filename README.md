# DeckForge

**Scansiona le tue carte Magic con la fotocamera, tienile in una collezione sul telefono,
e fatti costruire un mazzo Commander che usa solo quelle che possiedi davvero.**

Funziona offline, in italiano e in inglese, senza account e senza server.

### → [errorrmino-404.github.io](https://errorrmino-404.github.io/)

| | | |
|---|---|---|
| ![Schermata di scansione](docs/scansione.png) | ![La collezione](docs/collezione.png) | ![Il mazzo costruito](docs/mazzo-bracket.png) |
| Inquadra il titolo, l'OCR lo riconosce | La collezione resta sul dispositivo | Il mazzo, con il referto del bracket |

---

## Cosa fa

- **Riconosce il titolo delle carte dalla fotocamera.** OCR in italiano e in inglese, sul
  telefono. Delle 30.803 carte dell'indice, 28.671 hanno anche il nome italiano stampato.
- **Tiene la collezione in locale**, con filtri componibili per tipo e tribù, statistiche e
  backup esportabile in JSON.
- **Costruisce mazzi Commander da 100 carte** usando solo le carte possedute: sceglie il
  comandante, copre i ruoli (mana extra, pescata, rimozioni, protezione…), sistema la curva e
  calcola la base di terre. Si può anche partire da una carta e farsi dire chi la comanda.
- **Costruisce per bracket.** I bracket sono la scala con cui Wizards ha reso dicibile "quanto
  tira" un mazzo. Si sceglie prima di costruire e il motore rispetta i limiti: Game Changer,
  distruzione di massa delle terre, turni extra, densità di ricerca carte.
- **Spiega le sue scelte**: copertura dei ruoli, curva, fonti di mana per colore, e cosa manca
  alla collezione per fare meglio.

<p align="center">
  <img src="docs/bracket.png" alt="Il selettore dei bracket" width="380">
</p>

I limiti di ogni bracket, quelli che il motore applica davvero:

| | | Game Changer | terre rase | turni extra | ricerca carte |
|---|---|---|---|---|---|
| 1 | Esibizione | 0 | 0 | 0 | 0 |
| 2 | Base | 0 | 0 | 1 | 2 |
| 3 | Potenziato | 3 | 0 | 2 | 5 |
| 4 | Ottimizzato | — | — | — | 8 |
| 5 | cEDH | — | — | — | 12 |

Il vincolo agisce sul pool prima della selezione, non come controllo finale: se una carta non è
ammessa non entra nemmeno per caso. L'unica regola dei bracket che **non** viene verificata sono
le combo infinite da due carte — nessun dato dell'indice dice quali coppie chiudono un loop, e
l'app lo dichiara invece di far finta.

## Come si usa

1. Aprire [errorrmino-404.github.io](https://errorrmino-404.github.io/) dal telefono
   (Safari su iPhone, Chrome su Android).
2. Aggiungerlo alla schermata Home: è una PWA, si installa come un'app.
3. Al primo avvio restare online finché non compare **"Disponibile offline"**: da lì cataloghi e
   motore OCR sono in cache e l'app funziona anche in modalità aereo.
4. "Avvia fotocamera", inquadrare il titolo, "Scansiona", toccare il candidato per salvarlo.

Serve un iPhone con **iOS 16.4 o successivo** per la via veloce di decompressione; sotto quella
versione l'app usa un ripiego in JavaScript e funziona lo stesso (vedi la nota tecnica in fondo).

## Cosa contiene questo repository

Soltanto il **sito compilato**, cioè il contenuto di `<progetto>/app/dist`. Non ci sono
sorgenti, non c'è il codice TypeScript/React, non c'è la pipeline che prepara i cataloghi da
Scryfall: quel progetto vive in locale e non è pubblicato. Chi volesse modificare l'app deve
partire da lì, non da qui.

| Percorso | Cosa contiene |
|---|---|
| `index.html` | pagina d'ingresso, riferimenti a bundle e manifest |
| `assets/` | bundle JS e CSS compilati da Vite (React, motore mazzi, UI) |
| `data/` | indice carte e tag compressi: `cards.json.gz` (~5,4 MB) e `tags.json.gz` (~1 MB) |
| `mana/` | simboli SVG dei costi di mana (84 file) |
| `tesseract/` | motore OCR (`worker.min.js`, i due `.wasm.js` con e senza SIMD) e i modelli lingua `eng.traineddata.gz` / `ita.traineddata.gz` |
| `sw.js`, `workbox-*.js` | service worker e runtime Workbox per la cache offline |
| `icon-*.png`, `manifest.webmanifest` | icone e manifest della PWA |
| `docs/` | le schermate di questo README |
| `.github/workflows/pages.yml` | workflow che pubblica il sito su GitHub Pages a ogni push su `main` |
| `.nojekyll` | disattiva Jekyll su GitHub Pages: senza, alcune cartelle verrebbero ignorate |

Circa **18 MB** in 104 file: `tesseract/` ~11 MB, `data/` ~6,4 MB, `assets/` ~408 KB,
`mana/` ~340 KB.

## Privacy

- Collezione, mazzi salvati e fotogrammi della fotocamera **restano sul dispositivo**, in
  IndexedDB. Non esiste un database sul server: il sito è fatto di soli file statici.
- Le immagini delle carte arrivano da [Scryfall](https://scryfall.com/).
- L'unica chiamata di rete facoltativa è l'**assistente AI**: solo se l'utente inserisce una
  propria chiave Google AI Studio, l'app manda a Gemini il comandante e un elenco di carte
  candidate (nome e testo, dati pubblici) per farsi suggerire il nucleo del mazzo. Senza chiave
  la funzione non esiste e non parte nessuna chiamata. Non escono mai la collezione intera, i
  mazzi salvati o le immagini della fotocamera. La chiave resta in IndexedDB su quel
  dispositivo.

## Come si aggiorna il sito

Si ricompila il progetto sorgente in locale e si ricopia qui il risultato:

```powershell
cd <progetto>\app
npm ci
npm run build
```

Il progetto sorgente deve avere `base: '/Magic-DeckForge-Beta/'` in `vite.config.ts`: questo
repository è un *project site*, servito da un sottopercorso e non dalla root del dominio. Con
`base: '/'` il sito si pubblica ma resta bianco, perché `index.html` cerca i bundle in
`errorrmino-404.github.io/assets/` invece che sotto `/Magic-DeckForge-Beta/`. Per lo stesso
motivo i path assoluti scritti a mano nel codice (`/tesseract/`, `/mana/`) vanno costruiti con
`import.meta.env.BASE_URL`, che Vite sostituisce con il `base` giusto.

Poi, in questa cartella:

1. Copiare il contenuto di `<progetto>/app/dist` sopra i file esistenti.
2. **Togliere l'eventuale `CNAME`**: è un residuo di una pubblicazione su Surge e su GitHub
   Pages, con un dominio non configurato, può rendere il sito irraggiungibile.
3. Lasciare al loro posto `.nojekyll`, `.github/`, `docs/` e questo README.
4. Commit e push:

```powershell
git add -A
git commit -m "Aggiorna sito compilato"
git push
```

Il workflow `.github/workflows/pages.yml` pubblica da solo a ogni push su `main`, di norma entro
un minuto. Lo stato della pubblicazione si vede nel tab Actions.

Il repository deve essere **pubblico**: GitHub Pages gratuito non serve siti da repository
privati. Pages va inoltre attivato **una volta sola a mano**, in Settings → Pages → Source →
*GitHub Actions*: il `GITHUB_TOKEN` del workflow puo' pubblicare su un sito Pages esistente, ma
non crearlo.

## Come si spegne la pubblicazione

Dal più leggero al più definitivo:

1. **Togliere Pages, tenendo il repository.** Settings → Pages → Unpublish site (oppure sorgente
   "None"). Da riga di comando, con `gh` autenticato:

   ```bash
   gh api -X DELETE repos/ErrorrMino-404/Magic-DeckForge-Beta/pages
   ```

2. **Rendere privato il repository.** Settings → General → Danger Zone → Change visibility.
   GitHub Pages gratuito non serve siti da repository privati: il link smette di rispondere
   finché resta così, e il codice sparisce dalla vista.
3. **Cancellare il repository.** Settings → General → Danger Zone → Delete this repository.
   Rimuove sito e storico, definitivamente.

Chi ha già installato la PWA sulla schermata Home continua a vedere la versione in cache finché
non svuota i dati del sito: spegnere la pubblicazione non disinstalla le copie già scaricate.

## Nota tecnica: come vengono letti i cataloghi

GitHub Pages serve `cards.json.gz` e `tags.json.gz` **grezzi**, senza `Content-Encoding: gzip`:
il browser non li scompatta da solo e tocca all'app. (I `.traineddata.gz` sotto `tesseract/` non
passano da qui: se li sbriga Tesseract.js.) Il codice riconosce tre casi:

- il server ha impostato `Content-Encoding` e il browser ha già scompattato: è JSON;
- il `.gz` arriva grezzo e il browser ha `DecompressionStream`: via nativa, veloce;
- il `.gz` arriva grezzo e `DecompressionStream` non esiste — **Safari iOS prima della 16.4**:
  si carica un decompressore JavaScript (`fflate`) con un import dinamico, così quei 4 KB li
  scarica soltanto chi ne ha bisogno.

Senza il terzo caso il sito pubblicato risultava inservibile proprio sui telefoni meno recenti,
pur funzionando in locale: il server di sviluppo imposta l'intestazione, GitHub Pages no.

## Crediti

- Dati e immagini delle carte: [Scryfall](https://scryfall.com/).
- Riconoscimento ottico: [Tesseract.js](https://tesseract.projectnaptha.com/).
- I bracket sono la scala ufficiale di Wizards of the Coast per il formato Commander.

Le schermate di questo README mostrano una collezione di prova generata a caso, non una
collezione reale.
