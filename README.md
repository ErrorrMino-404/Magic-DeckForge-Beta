# DeckForge

**Scansiona le tue carte Magic con la fotocamera, tienile in una collezione sul telefono,
e fatti costruire un mazzo Commander che usa solo quelle che possiedi davvero.**

Funziona offline, in italiano e in inglese, senza account e senza server.

### → [errorrmino-404.github.io/Magic-DeckForge-Beta](https://errorrmino-404.github.io/Magic-DeckForge-Beta/)

| Collezione su telefono | Scheda della carta |
|---|---|
| <img src="docs/collezione.png" alt="Ricerca «pescare carte» nella collezione, con sei risultati ordinati per mana crescente" width="320"> | <img src="docs/sinergie.png" alt="Sinergie di Artista Sanguinario, con tre carte possedute e due suggerimenti dal catalogo" width="320"> |

---

## Cosa fa

- **Riconosce il titolo delle carte dalla fotocamera.** OCR in italiano e in inglese, sul
  telefono. Delle 31.089 carte dell'indice, 28.994 hanno anche il nome italiano stampato.
- **Tiene la collezione in locale**, con ricerca per nome o effetto, filtri combinabili,
  statistiche e backup esportabile in JSON.
- **Costruisce mazzi Commander da 100 carte** usando solo le carte possedute: sceglie il
  comandante, copre i ruoli (mana extra, pescata, rimozioni, protezione…), sistema la curva e
  calcola la base di terre. Si può anche partire da una carta e farsi dire chi la comanda.
- **Costruisce per bracket.** I bracket sono la scala con cui Wizards ha reso dicibile "quanto
  tira" un mazzo. Si sceglie prima di costruire e il motore rispetta i limiti: Game Changer,
  distruzione di massa delle terre, turni extra, densità di ricerca carte.
- **Spiega le sue scelte**: copertura dei ruoli, curva, fonti di mana per colore, e cosa manca
  alla collezione per fare meglio.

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

1. Aprire [errorrmino-404.github.io/Magic-DeckForge-Beta](https://errorrmino-404.github.io/Magic-DeckForge-Beta/) dal telefono
   (Safari su iPhone, Chrome su Android).
2. Aggiungerlo alla schermata Home: è una PWA, si installa come un'app.
3. Al primo avvio restare online finché non compare **"Disponibile offline"**: da lì cataloghi e
   motore OCR sono in cache e l'app funziona anche in modalità aereo.
4. "Avvia fotocamera", inquadrare il titolo, "Scansiona", toccare il candidato per salvarlo.

Serve un iPhone con **iOS 16.4 o successivo** per la via veloce di decompressione; sotto quella
versione l'app usa un ripiego in JavaScript e funziona lo stesso (vedi la nota tecnica in fondo).

### Sfogliare la collezione

La barra in basso dà accesso a **Collezione**, **Mazzi**, **Scansiona**, **Cubo** e
**Impostazioni**. In **Collezione**, la barra di ricerca accetta il nome della carta o
un effetto, per esempio `pescare carte` o `creare pedine`. Puoi combinare la ricerca
con i pulsanti di colore e tipo e aprire **Altri filtri** per scegliere espansione,
valore di mana, formato o tribù. Tocca **Statistiche** per espandere il riepilogo.

I tre pulsanti di vista alternano **Griglia fitta**, **Carte grandi** e **Lista con quantità**.
In **Altri filtri → Carte leggendarie e comandanti** puoi scegliere **Leggendarie**, **Non leggendarie** o **Possibili comandanti**. Quest’ultima voce mostra le carte possedute che possono guidare un mazzo da sole.
Da **Ordina per** puoi ordinare per aggiunta recente, valore di mana o prezzo in euro. Mana e prezzo sono disponibili in entrambi i versi anche nel catalogo del mazzo manuale.
Il prezzo è quello della stampa non foil alla data di aggiornamento del catalogo. Le carte senza quotazione compaiono in fondo in entrambi i versi.
L'ordinamento per mana usa il valore di mana della carta, con il nome a parità di valore.

### Cercare carte per un mazzo

Per generare una lista, apri **Mazzi → Nuovo mazzo dalla collezione**. Con **Identità di colore esatta**
puoi chiedere, per esempio, un comandante nero-rosso. Con **Strategia del mazzo** scegli il piano
di gioco oppure lascia **Automatica**. Per **Sacrificio**, il motore cerca sia modi per sacrificare
creature sia carte che ne premiano la morte. Scegli il comandante, premi **Avanti**, imposta il
bracket e costruisci il mazzo. Nelle note trovi quanto la tua collezione sostiene il piano scelto.

In **Mazzi**, **Parti da una carta** cerca per nome o effetto nella collezione selezionata.
Se vuoi costruire a mano, **Crea a mano dal catalogo** apre la scelta del comandante.
Nell'editor, **+ Aggiungi carte** apre la ricerca delle carte compatibili con quel
comandante. In entrambi i cataloghi puoi cercare per **Nome o effetto**, filtrare per
**Valore di mana** o **Solo carte possedute**, e ordinare per **Nome**, **Mana crescente**
o **Mana decrescente**.

### Consultare le sinergie di una carta

Tocca una carta per aprire la scheda e scorri fino a **Carte in sinergia**, dopo il
testo delle regole. L'app propone fino a cinque abbinamenti, con una breve spiegazione
per ciascuno. Mostra prima le carte del profilo attivo, con il numero di copie, e indica
con **Nel catalogo** quelle che non possiedi. Tocca un suggerimento per aprirne la
scheda. Gli abbinamenti sono calcolati sul dispositivo a partire dal testo e dai tag
strategici delle carte. Nell'esempio, **Veggente di Visceri** permette di sacrificare
una creatura e innescare l'abilità di **Artista Sanguinario**.

## Cosa contiene questo repository

Il **progetto completo**: i sorgenti TypeScript/React dell'app, la pipeline che prepara i
cataloghi da Scryfall, e il **sito compilato** che GitHub Pages pubblica. Il sito sta nella
radice perche' il workflow lo carica da li'; i sorgenti vivono in `app/`, `pipeline/` e
`design/` e non finiscono nel sito pubblicato.

| Percorso | Cosa contiene |
|---|---|
| `app/` | l'applicazione: `src/` (React + motore mazzi), `public/`, `vite.config.ts`, `package.json` |
| `app/src/engine/` | il motore: `build.ts` (costruzione), `score.ts` (qualita e sinergia), `archetypes.ts` (tipologie), `bracket.ts`, `commander.ts`, `tagindex.ts` |
| `pipeline/` | preparazione dei cataloghi Scryfall, bundling dell'OCR, e i test (`*.test.ts`) |
| `design/` | i mockup delle schermate |
| `index.html` | pagina d'ingresso del sito compilato, riferimenti a bundle e manifest |
| `assets/` | bundle JS e CSS compilati da Vite (React, motore mazzi, UI) |
| `data/` | indice carte e tag compressi: `cards.json.gz` (~6,1 MB) e `tags.json.gz` (~1 MB) |
| `mana/` | simboli SVG dei costi di mana (84 file) |
| `tesseract/` | motore OCR (`worker.min.js`, i due `.wasm.js` con e senza SIMD) e i modelli lingua `eng.traineddata.gz` / `ita.traineddata.gz` |
| `sw.js`, `workbox-*.js` | service worker e runtime Workbox per la cache offline |
| `icon-*.png`, `manifest.webmanifest` | icone e manifest della PWA |
| `docs/` | le schermate di questo README |
| `.github/workflows/pages.yml` | workflow che pubblica il sito su GitHub Pages a ogni push su `main` |
| `.nojekyll` | disattiva Jekyll su GitHub Pages: senza, alcune cartelle verrebbero ignorate |

`data/` e `tesseract/` alla radice sono gli stessi file che l'app scarica: la pipeline li
riusa invece di ricostruirli, quindi ricompilare non richiede rete (vedi **Build**).

## Privacy

- Collezione, mazzi salvati e fotogrammi della fotocamera **restano sul dispositivo**, in
  IndexedDB. Non esiste un database sul server: il sito è fatto di soli file statici.
- Le immagini delle carte arrivano da [Scryfall](https://scryfall.com/).
- L'**assistente AI** invia dati pubblici delle carte a Gemini solo se l'utente inserisce una
  propria chiave Google AI Studio. In quel caso manda il comandante e un elenco di carte
  candidate (nome e testo, dati pubblici) per farsi suggerire il nucleo del mazzo. Senza chiave
  la funzione non esiste e non parte nessuna chiamata. Non escono mai la collezione intera, i
  mazzi salvati o le immagini della fotocamera. La chiave resta in IndexedDB su quel
  dispositivo.

## Prezzi per edizione

La scheda di ogni carta mostra le edizioni cartacee con prezzi EUR normale/foil
da Scryfall e collegamenti Cardmarket. I prezzi vengono caricati all'apertura,
con tutte le pagine di risultati, e conservati localmente per 24 ore; dopo tale
intervallo si tenta un aggiornamento. Senza rete restano consultabili gli ultimi
dati salvati. La data mostrata indica la consultazione, non l'ultima vendita.
Le quotazioni mancanti sono N/D, mai zero; spedizione e finiture speciali etched
non sono incluse. Nessuna edizione viene attribuita automaticamente alla collezione.

### Andamento del prezzo

Scryfall restituisce solo la quotazione del giorno: lo storico lo costruisce l'app.
Ogni volta che la scheda di una carta scarica i prezzi (al massimo una volta al
giorno, come sopra) salva un punto con la **stampa piu' economica**, normale e foil,
in `localStorage` (`card-price-history-v1:<oracle_id>`, massimo 120 giorni).
Il grafico mostra 7, 30 o 90 giorni su un asse dei tempi vero: i giorni in cui la
carta non e' stata aperta restano buchi, non vengono inventati. Con meno di due
punti nel periodo il grafico non compare e la scheda lo dice. Lo storico e' per
dispositivo e non entra nei backup.

## Collezioni personali e cubi condivisi

Il selettore **Collezione di** distingue le persone sul dispositivo. Scanner,
quantità, annullamenti e generazione Commander usano la persona selezionata;
i mazzi salvati restano comuni. Al primo aggiornamento la collezione precedente
viene trasferita al profilo **La mia collezione**, preservando quantità e foil.
La migrazione Dexie v4 copia i dati nella tabella `collection`, con chiave
`[profileId+o]`; v5 rimuove la vecchia tabella solo dopo il trasferimento.

In **Collezione → Importa collezione**, il pulsante in alto apre la selezione
del file senza mostrare un campo file permanente. Un file JSON DeckForge v1/v2 può
essere assegnato a una persona esistente o a una nuova con **Crea e importa**.
Per un profilo esistente si sceglie tra sommare le quantità e sostituire la sua
collezione. L'anteprima precede ogni scrittura; creazione e importazione sono
atomiche. Le carte sconosciute restano conservate. L'importazione della singola
collezione non importa i mazzi eventualmente presenti nel vecchio backup.

**Impostazioni → Backup completo** esporta e ripristina persone, collezioni,
mazzi e cubi; accetta anche i backup precedenti. Il ripristino sostituisce le
collezioni dei profili inclusi e aggiorna mazzi/cubi con ID coincidenti,
preservando gli altri dati. Le chiavi API non sono esportate.
I profili sono locali: lo scambio tra dispositivi avviene tramite file.

In **Collezione → Altri filtri → Espansione** puoi selezionare un set presente nella
collezione, con il conteggio delle copie, e combinarlo con gli altri filtri.
Nome e codice dell'espansione compaiono anche nella scheda della carta, sotto il tipo.
Il set mostrato si riferisce alla stampa nel catalogo: le quantità possedute
sono aggregate per `oracle_id` e non distinguono le ristampe effettive.

In **Cubo**:

1. Seleziona le persone e le quote: il preset è 50 per colore, 40 multicolore,
   40 terre e 30 incolori, per 360 carte. Le terre base sono esterne al cubo.
2. Confronta le proposte per le dieci coppie di colori e scegli gli archetipi.
3. Genera una bozza, blocca le carte da conservare, escludi quelle indesiderate
   e modifica la lista usando le carte disponibili. Cerca per nome o effetto e
   filtra per sezione per trovare una carta nella bozza o tra quelle disponibili.
   Salva il progetto.
4. Esporta la lista generale o **Chi porta cosa**, con assegnazione della copia
   a una persona disponibile. Le carte mancanti sono elencate come da reperire.

Il singleton usa `oracle_id`, quindi stampe diverse e copie di più persone
occupano un solo posto. Terre artefatto e artefatti colorati contano rispettivamente
nelle terre e nel loro colore. Quote, curva, copertura e disponibilità vengono
ricalcolate dalla lista; una carta può sostenere più strategie ma occupa un
solo slot. Carte bloccate non più disponibili rimangono visibili con un avviso.

Il motore Cube è una euristica offline dedicata, eseguita in un Web Worker.
Riconosce supporti e ricompense dal testo Oracle, favorisce strategie sostenute
da entrambi i colori e varietà fra le coppie. Lo schema 10 carte per coppia più
10 versatili per colore è un obiettivo flessibile, non una partizione rigida.
Le quote sono rispettate quando la disponibilità e i blocchi lo permettono;
le carenze vengono segnalate senza inventare carte. Il riconoscimento delle
sinergie e la valutazione del bilanciamento richiedono comunque revisione e
prove di draft. Non ci sono sincronizzazione Cube Cobra o draft multiplayer.

Verifiche per queste funzionalità, dalla radice:

```powershell
node pipeline/test-profiles-cube.mjs
cd app
npm run build
```

La suite include migrazione del database precedente, isolamento dei profili,
somma/sostituzione, rollback atomico, singleton, quote, blocchi, esclusioni,
disponibilità, archetipi, backup completo e regressioni sui backup precedenti
e sui filtri. Screenshot e file di esempio sono in `design/qa-cube/`:
le collezioni dimostrative non rappresentano carte realmente possedute.

## Build

Richiede Node.js 22 o successivo (Node 24 consigliato per i test TypeScript).

```bash
cd app
npm ci
npm run build
```

Il prebuild prepara cataloghi e OCR in `app/public/`, che non sono versionati. Li prende dalle
copie gia' presenti nella radice (`data/*.gz`, `tesseract/*.traineddata.gz`): sono gli stessi
file che il sito serve, quindi la prima build non deve scaricare nulla. Solo se mancano anche
quelle parte la pipeline Scryfall, che richiede rete e circa 100 MB di download.

La build pronta da pubblicare e' in `app/dist`.

La versione dei cataloghi precaricati e' gestita dal service worker insieme alla build: non c'e'
una seconda cache permanente che nasconde gli aggiornamenti.

## Come si aggiorna il sito pubblicato

Il sito nella radice e' l'output di `app/dist`: si ricompila e si ricopia sopra.

```bash
cd app
npm ci
npm run build          # prebuild + tsc + vite build
cd ..
rm -rf assets mana
cp -a app/dist/assets app/dist/mana .
cp -a app/dist/index.html app/dist/sw.js app/dist/workbox-*.js app/dist/manifest.webmanifest .
cp -a app/dist/icon-*.png .
git add -A && git commit -m "Aggiorna sito compilato" && git push
```

`data/` e `tesseract/` cambiano solo quando si rigenerano i cataloghi: `app/dist` li contiene
identici, quindi di norma non c'e' nulla da ricopiare.

`vite.config.ts` ha `base: '/Magic-DeckForge-Beta/'`: questo repository e' un *project site*,
servito da un sottopercorso e non dalla radice del dominio. Con `base: '/'` il sito si pubblica
ma resta bianco, perche' `index.html` cerca i bundle in `errorrmino-404.github.io/assets/`
invece che sotto `/Magic-DeckForge-Beta/`. Per lo stesso motivo i path assoluti scritti nel
codice (`/tesseract/`, `/mana/`, i cataloghi) sono costruiti con `import.meta.env.BASE_URL`,
che Vite sostituisce con il `base` giusto, e il manifest usa path relativi. Per pubblicare
altrove basta `VITE_BASE=/altro/ npm run build`, senza toccare il file.

Da non fare: lasciare un `CNAME` nella radice. E' un residuo di una pubblicazione su Surge e,
con un dominio non configurato, puo' rendere il sito irraggiungibile.

Il workflow `.github/workflows/pages.yml` pubblica da solo a ogni push su `main`, di norma
entro un minuto. Carica solo il sito: `app/`, `pipeline/` e `design/` restano fuori
dall'artefatto. Lo stato della pubblicazione si vede nel tab Actions.

Il repository deve essere **pubblico**: GitHub Pages gratuito non serve siti da repository
privati. Pages va inoltre attivato **una volta sola a mano**, in Settings -> Pages -> Source ->
*GitHub Actions*: il `GITHUB_TOKEN` del workflow puo' pubblicare su un sito Pages esistente, ma
non crearlo.

### Aggiornare le carte dalla PWA

In **Impostazioni → Aggiorna le carte**, scegli una delle espansioni recenti oppure
inserisci il codice Scryfall del set e premi **Scarica espansione**. La PWA scarica
le carte inglesi e italiane, le salva sul dispositivo e aggiorna subito ricerca e
scansione. Le carte restano disponibili offline e le collezioni non cambiano. Un
download interrotto lascia intatto il catalogo precedente. Le ristampe usano lo
stesso `oracle_id`; i tag strategici delle carte nuove arrivano con una successiva
rigenerazione del catalogo completo.

Per rigenerare il catalogo completo, inclusi nomi e testi italiani, dalla radice:

```bash
node pipeline/update-catalog.mjs
```

Il comando crea una nuova `app/dist`. Per aggiornare il catalogo incluso nella
pubblicazione GitHub Pages, copia anche `data/build/cards.json.gz` e
`data/build/tags.json.gz` in `data/`, poi registra e invia questi file nel
repository Beta: il workflow ricompila e pubblica il sito. **Cerca aggiornamenti**
nella PWA installa una nuova build già pubblicata; non interroga Scryfall.

## Usarla sull'iPhone

1. Aprire il sito pubblicato (https://errorrmino-404.github.io/Magic-DeckForge-Beta/), oppure
   pubblicare il contenuto di `app/dist` su un sito HTTPS con certificato valido, al percorso
   che corrisponde al `base` con cui e' stato compilato.
2. Aprire il sito in Safari e aggiungerlo alla schermata Home.
3. Aprire DeckForge dall'icona e mantenere la connessione fino a “Disponibile offline”.
4. Premere “Avvia fotocamera”, consentire l'accesso e inquadrare il titolo.
5. Premere “Scansiona”, verificare il candidato e toccarlo per salvarlo.
6. Provare la modalita aereo: chiudere e riaprire l'app, poi scansionare di nuovo.

Occupazione misurata (18 file precaricati):

| | su disco | in cache |
|---|---|---|
| Codice dell'app | ~300 KB | ~300 KB |
| Indice carte + tag | 4,5 MB | 13,7 MB |
| Motore OCR (SIMD e non) | 7,5 MB | 7,5 MB |
| Modello lingua inglese | 1,9 MB | 3,9 MB |
| **Totale** | **14,7 MB** | **~25 MB** |

I due valori divergono per i file `.gz`: se l'host li serve con `Content-Encoding: gzip`
il browser li scompatta e mette in cache la versione espansa; servendoli come file opachi
restano compressi. Il codice gestisce entrambi i casi annusando i magic byte del gzip.

Quando il `.gz` arriva opaco tocca all'app scompattarlo, e li' c'e' un terzo caso che
si vede solo pubblicando: **`DecompressionStream` non esiste su Safari iOS prima della
16.4**. In locale non si manifesta -- il server di sviluppo imposta `Content-Encoding` e
il browser fa da solo -- mentre GitHub Pages e Surge servono il file grezzo, e su quei
telefoni l'indice non si caricava affatto. `decodeCatalog` prova nell'ordine: JSON gia'
in chiaro, `DecompressionStream` nativo, e infine un decompressore in JavaScript
(`fflate`) caricato con un import dinamico, cosi' quei 4 KB li scarica soltanto chi ne
ha bisogno. I tre rami sono coperti da `pipeline/catalog-load.test.ts`.

Il caricamento legge il corpo a pezzi e mostra i MB scaricati: 5,4 MB su rete mobile
sono decine di secondi, e una schermata ferma su "Carico l'indice carte..." non si
distingue da un blocco.

Del motore OCR bastano i `.wasm.js`: sono gli unici nomi che `worker.min.js` richiede e
incorporano il binario in base64. Copiare anche i `.wasm` nudi aggiungeva 5,5 MB inutili.

Offline verificato spegnendo il server e ricaricando: l'app si avvia, costruisce un mazzo
da 100 carte e tutte le risorse rispondono, mentre un URL mai visitato fallisce.

Il PC non deve rimanere acceso dopo il download. La rete serve per installazione, aggiornamenti e miniature mai caricate.
I nomi, il testo, il riconoscimento e la generazione mazzi restano locali.
L'OCR carica i modelli inglese e italiano insieme e il matcher cerca in entrambe le lingue. I frame molto vecchi restano da verificare su carte fisiche.

L'hosting serve solo file statici: non richiede container, Mac o Apple Developer Program.
Se si usa un server proprio basta un server statico con HTTPS, eventualmente un singolo container.
Non usare vite preview come server pubblico di produzione.
Per hosting in sottocartella occorre adattare base, manifest e percorsi: la configurazione attuale usa la radice.

## Prove locali

```powershell
cd app
npm run dev:https
# Build di produzione (service worker attivo)
npm run build
npm run preview:https
```

Lo script funziona anche su Windows. Il certificato generato e autofirmato: non basta ignorare l'avviso per considerare affidabile una prova PWA su iPhone.
Per la prova reale usare HTTPS con certificato attendibile. La modalita dev non installa il service worker.

## Tipi e tribu

`app/src/card-facets.ts` ricava tipo e tribu' dalla riga di tipo, che l'indice
tiene in inglese: e' l'unica forma che Scryfall garantisce su ogni stampa,
mentre quella tradotta esiste solo per le carte davvero stampate in italiano.
Le etichette le traduciamo noi, sono una manciata e non cambiano mai.

Due regole che vale la pena conoscere perche' non sono ovvie:

- **La terra vince su tutto.** Una "Artifact Land" si gioca come terra e nelle
  liste conta fra le terre, non fra gli artefatti. Deve concordare con
  `isLandCard` del motore, altrimenti il riepilogo per tipo contraddirebbe il
  conteggio terre mostrato nello stesso schermo.
- **La tribu' non dipende dal tipo principale.** Una "Land Creature - Dryad"
  conta fra le terre per la composizione, ma resta una Driade per le tribu':
  chi costruisce tribale la vuole vedere.

Nella Collezione i tipi e le tribu' sono filtri componibili, e i conteggi
restano quelli dell'intera collezione anche a filtro attivo: altrimenti
scegliendo "Creature" sparirebbero le altre voci e non si tornerebbe indietro.

Nel dettaglio del mazzo compare la composizione, comandante incluso, cosi'
somma alle 100 carte mostrate accanto.

## Interfaccia

- **Barra in basso sospesa**, con Scansiona al centro: e' il modo principale di far
  entrare carte nell'app.
- **Collezione a griglia di immagini** (fitta a 3 colonne, grande a 2) oppure a
  lista con le quantita'. Copie, foil e presenza nei mazzi stanno sulla carta; i
  colori e i tipi si filtrano a un tocco, il resto da "Altri filtri".
- **Nuovo mazzo in due passaggi**: prima il comandante (dalla classifica, come carte
  grandi, oppure partendo da una carta), poi il bracket con i suoi limiti, poi si
  costruisce. "Crea a mano dal catalogo" resta per i mazzi fatti carta per carta.
- **Editor a pile**: le carte di ogni gruppo sono sovrapposte e se ne legge il nome
  italiano; toccandone una si apre "Sostituisci", con la carta che esce, le
  alternative della collezione e cosa cambia nel mazzo prima di confermare. La vista
  a lista resta con i tasti sostituisci/togli. Il salvataggio sta in un riquadro
  sopra la barra finche' ci sono modifiche.

## Scheda carta

Toccare una carta - nella collezione o nella lista di un mazzo - apre una scheda
con immagine grande, costo, tipo, **testo delle regole**, ruoli coperti, tribu',
legalita' formato per formato, rank EDHREC, andamento del prezzo e copie possedute
(anche foil), modificabili direttamente dalla scheda.

Il testo compare nella lingua stampata sulla carta quando c'e', con l'originale
inglese a un tocco: e' l'inglese che fa fede quando si discute una regola.
26.361 carte su 31.089 hanno il testo italiano, ricavato dal campo `printed_text` di Scryfall.

Nota: l'immagine mostrata e' quella della stampa inglese, perche' l'indice tiene
un solo id di stampa per carta. L'illustrazione e' identica, cambia solo il nome
stampato sopra.

`pipeline/fetch-it-names.mjs` preferisce le stampe che *hanno* il testo: quelle
vecchie spesso non lo riportano, e prendendo la prima che capita migliaia di
carte restavano mute solo per l'ordine del file.

## Mazzi salvati

Un mazzo salvato contiene **solo oracle_id**, mai copie delle carte: l'indice si
aggiorna (set nuovi, legalita' che cambiano) e un mazzo deve riflettere l'indice
corrente, non una fotografia del giorno in cui fu costruito. Curva, ruoli e
medie si ricalcolano all'apertura.

Il prezzo e' che una carta puo' sparire dall'indice. `rehydrate()` lo dice
invece di far finta di niente: le carte assenti finiscono nelle note del mazzo.

Tabella `decks` in IndexedDB (schema v3), indicizzata per `updatedAt` cosi'
l'elenco esce ordinato senza riordinare in memoria. Massimo 500 mazzi.

## Collezione e backup

I dati dell'utente sono in IndexedDB sul singolo dispositivo e sul singolo indirizzo del sito.
Cambiare dominio non trasferisce automaticamente la collezione.
Il backup e' in **versione 2** e contiene collezione **e mazzi**; i backup in versione 1, che avevano solo la collezione, restano importabili e vengono normalizzati con zero mazzi.
Esportare periodicamente un backup JSON: cancellazione dei dati del browser, disinstallazione o pressione di spazio possono comportare perdita dei dati locali.
La richiesta di storage persistente non garantisce un backup.

## Scansione automatica

L'app puo' scattare da sola quando la carta e' inquadrata bene. Far girare l'OCR
su ogni fotogramma sarebbe insostenibile: una passata costa quasi un secondo e
scalderebbe il telefono. Al suo posto `probeTitle()` ridisegna la sola fascia
del titolo a 64x8 pixel e ne ricava tre numeri in frazioni di millisecondo:
luminosita' media, contrasto ed energia dei bordi, piu' un'impronta a bassa
risoluzione.

L'OCR parte solo quando, per tre sonde consecutive (circa mezzo secondo):

- l'inquadratura e' **ferma** — l'impronta cambia di poco fra una sonda e l'altra
- e' **esposta** — ne' buia ne' bruciata, con contrasto sufficiente
- contiene **testo** — l'energia dei bordi e' alta, cosa che un muro vuoto o
  un'immagine mossa non producono mai
- ed e' **cambiata** rispetto all'ultimo tentativo, altrimenti l'app riproverebbe
  all'infinito sullo stesso fotogramma andato a vuoto

Le soglie stanno tutte in `AUTO` dentro `app/src/scanner.ts` e sono coperte da
`pipeline/autoscan.test.ts`. Sono tarate per fallire "chiuso": se sono troppo
severe l'automatico non scatta e resta l'otturatore manuale, che e' un fastidio;
se fossero troppo larghe brucerebbero un secondo di CPU ogni mezzo secondo.

Il bordo del riquadro guida cambia colore e spessore man mano che le condizioni
reggono, cosi' si capisce a colpo d'occhio se manca poco allo scatto o se
qualcosa non va. L'automatico si disattiva col tasto tondo a destra
dell'otturatore.

## Carte in italiano

Le carte stampate in italiano portano il nome tradotto, ed e' quello che l'OCR legge:
*Fulmine* per Lightning Bolt, *Ira di Dio* per Wrath of God.

`pipeline/fetch-it-names.mjs` attraversa in streaming il bulk `all_cards` di Scryfall
(374 MB, l'unico con tutte le lingue) senza salvarlo su disco, e ne estrae la mappa
oracle_id -> nome italiano. `build-index.mjs` la usa per aggiungere il campo `it` alle
carte: costa 380 KB sull'indice del telefono.

Il matcher indicizza entrambi i nomi e restituisce la carta una volta sola, con la lingua
che ha combaciato meglio; l'interfaccia mostra il nome stampato e sotto quello inglese,
che resta l'identita' con cui la carta viene salvata.

```powershell
node pipeline/fetch-it-names.mjs   # una tantum, poi si aggiorna da solo
node pipeline/build-index.mjs
```

Senza quel file l'indice si costruisce lo stesso, solo in inglese.

## Partire da una carta

Il campo **"Parti da una carta"** cerca in tutta la collezione, non fra i soli
comandanti: si sceglie la carta da cui si vuole partire -- una combo, una bomba,
qualsiasi cosa -- e l'app risponde con i comandanti che possono giocarla.

`commandersForCard` filtra con le stesse due regole del pool (legale in
Commander, identita' di colore contenuta in quella del comandante) e ordina
mettendo la **sinergia con la carta scelta** davanti alla qualita' generale del
comandante. Al contrario si otterrebbero i soliti comandanti forti, che e'
esattamente cio' che non si sta chiedendo: chi parte da una carta vuole chi la
sfrutta.

La carta scelta viene **fissata nel mazzo** (`pinned` di `buildCommanderDeck`),
con o senza AI. Chi la sceglie vuole quella carta, non un consiglio su di essa:
il motore la mette e costruisce il resto attorno, e la ricerca locale non puo'
scambiarla via. Vale anche per le terre, che si tagliano per qualita' e
sparirebbero in silenzio.

Con l'assistente acceso la carta viene anche annunciata al modello per indice,
con l'istruzione di costruirci attorno. Resta fissata comunque: se il modello si
distrae, la carta e' in mazzo lo stesso.

Se la carta scelta e' essa stessa una creatura leggendaria, compaiono entrambe
le strade -- "come comandante" e "oppure in un mazzo di". La classifica dei
dodici comandanti migliori resta quella di prima, quando non si sta cercando
niente.

## Assistente AI (opzionale, spento di default)

Con una chiave Google AI Studio, DeckForge puo' chiedere a Gemini quale **nucleo
sinergico** sfrutta meglio un comandante: combo, catene di effetti, carte che
quel comandante rende molto piu' forti di quanto sembrino. Senza chiave la
funzione non esiste, non parte nessuna chiamata e l'app resta quella di sempre.

La chiave si inserisce in **Impostazioni** e vive in IndexedDB su quel
dispositivo. DeckForge non ha un backend dove nasconderla: la chiave e' di chi
usa l'app, e cancellare i dati del sito la cancella. `app/src/ai/gemini.ts` e'
l'unico file che parla con la rete; il resto dell'app non sa che esista.

Cosa esce dal telefono: il comandante e le carte candidate, nome e testo, cioe'
dati pubblici di Scryfall. Non escono la collezione intera, i mazzi salvati ne'
le immagini della fotocamera.

### Perche' il modello non costruisce tutto il mazzo

Curva, quote di ruolo, base di terre e le 100 carte esatte sono vincoli
aritmetici con una risposta giusta: darli a un modello vuol dire ricevere ogni
tanto un mazzo di 97 carte con quattro rimozioni. Combo e sinergie non lo sono,
ed e' li' che il punteggio numerico non arriva. Quindi:

1. si mandano al modello le migliori ~260 carte del pool, numerate;
2. il modello risponde con **indici**, mai con nomi — un nome inventato somiglia
   a un nome vero e passerebbe inosservato, un indice fuori intervallo si scarta
   in una riga;
3. gli indici diventano `pinned` per `buildCommanderDeck`, che riempie i restanti
   ~60 slot con le sue regole e chiude la base di terre.

Il mazzo che ne esce e' un `BuiltDeck` come tutti gli altri: si salva, si
modifica e si esporta allo stesso modo. Se la chiamata fallisce non si perde
niente, resta il pulsante "Costruisci il mazzo" accanto.

Quante carte inviare e quante puo' sceglierne il modello si regolano in
Impostazioni. Anche il nome del modello: cambiano piu' in fretta di questa app.

## Modificare un mazzo

Nella lista, ogni carta ha due tasti: **sostituisci** apre le alternative dello
stesso ruolo prese dalla collezione, **togli** la rimuove e lascia lo slot
libero, dichiarato in cima alla lista con un tasto "Riempi".

Le alternative sono sempre e solo carte possedute e legali nell'identita' di
colore del comandante: la schermata non puo' proporre carte che non hai. Sono
ordinate per punteggio ma con quelle che coprono gli stessi ruoli davanti —
sostituire una rimozione con una bomba da otto mana alza il punteggio e peggiora
il mazzo.

Curva, ruoli, media di mana e totale si ricalcolano a ogni scambio
(`app/src/deck-edit.ts`): mostrare la curva di un mazzo che non esiste piu'
sarebbe peggio che non mostrarla. Le fonti di mana no, e spariscono: le sa
calcolare solo il costruttore, che conosce il pool intero, e un numero stantio
e' peggio di nessun numero. "Annulla modifiche" riporta al mazzo di partenza.

## Bracket

I bracket sono la scala con cui Wizards ha reso dicibile "quanto tira" un mazzo
prima di sedersi al tavolo. Nella schermata Mazzi si sceglie prima di costruire,
e il motore costruisce **dentro** quel bracket.

| | | Game Changer | terre rase | turni extra | ricerca carte |
|---|---|---|---|---|---|
| 1 | Esibizione | 0 | 0 | 0 | 0 |
| 2 | Base | 0 | 0 | 1 | 2 |
| 3 | Potenziato | 3 | 0 | 2 | 5 |
| 4 | Ottimizzato | -- | -- | -- | 8 |
| 5 | cEDH | -- | -- | -- | 12 |

I limiti su Game Changer e distruzione di massa delle terre sono quelli
ufficiali. "Pochi tutor", "niente catene di turni extra" nel testo di Wizards
sono parole: le soglie che le traducono in numeri stanno in
`app/src/engine/bracket.ts`, in chiaro, per poterle discutere senza rileggere il
costruttore.

**Il filtro agisce sul pool, non sul mazzo finito.** `filterForBracket` toglie le
carte proibite prima che la selezione cominci: la ricerca locale scambia carte a
ogni giro, e un controllo finale saprebbe solo bocciare il risultato senza saperlo
riparare. Se nel pool non c'e' nulla di proibito, non c'e' scambio che possa
introdurlo. Per i limiti a quota -- tre Game Changer, non zero -- si tengono le
migliori per punteggio: il mazzo avra' i tre che gli servono davvero, non i primi
tre incontrati.

**Il comandante consuma quota come tutte le altre carte.** Se il comandante e' lui
stesso un Game Changer, il bracket 1 e il 2 sono irraggiungibili: nessun filtro sul
pool lo puo' togliere. Il mazzo si costruisce lo stesso e la violazione finisce
nelle note, invece di stampare un'etichetta che il mazzo non merita.

**Quello che non controlliamo, lo diciamo.** La quinta regola dei bracket bassi --
niente combo infinite da due carte -- non e' verificabile: nell'indice non esiste
un campo che dica quali coppie chiudono un loop, e dedurlo dal testo darebbe
soprattutto falsi positivi. Ogni mazzo costruito per un bracket lo dichiara nelle
note e nella scheda.

Il bracket mostrato nel dettaglio e' quello **calcolato sulle carte**, non quello
chiesto: si ricalcola a ogni modifica a mano e a ogni riapertura di un mazzo
salvato, come la curva e i ruoli. Il bracket richiesto e' l'unica cosa che si
salva insieme al mazzo. Un mazzo che finisce piu' in basso di quanto si chiedeva
non e' un errore -- al tavolo passa lo stesso -- e non viene segnalato in rosso;
solo superare il bracket chiesto lo e'.

Contare le carte non distingue il 4 dal 5: hanno gli stessi limiti di lista, e la
differenza sta nel piano di gioco. La classificazione quindi si ferma a 4, e con
l'assistente AI acceso il bracket richiesto entra anche nel prompt, dove decide
combo e velocita' del nucleo -- l'unica parte che un filtro non sa applicare.

## Quote di ruolo, e perche' le contromagie sono un caso a parte

`ROLE_TARGET` in `app/src/engine/build.ts` dice quante carte di ogni ruolo
vorrebbe un mazzo sano: 10 ramp, 10 pescata, 8 rimozioni, 2 sweeper, 3
protezioni, 2 tutor, 2 recuperi, 2 contromagie. Non sono vincoli, sono
obiettivi: la selezione insegue le quote scoperte prima di riempire per
punteggio, e cio' che manca diventa una penalita' nella funzione obiettivo.

Le contromagie sono l'unica quota che dipende dal comandante. Chiederne due a
un mazzo che non gioca blu significa dichiarare scoperto un ruolo che quel
mazzo non potra' mai coprire: nella scheda comparirebbe per sempre
"contromagie 0/2", e la penalita' diventerebbe una costante che sposta i
punteggi fra mazzi di colori diversi senza dire niente su nessuno dei due.
`roleTargetFor` azzera quindi la quota quando l'identita' del comandante non
contiene il blu. Il nero qualche contromagia ce l'ha, ma e' il blu l'unico
colore in cui contarci e' un piano invece di un incidente.

La quota valeva zero fino alla revisione di settembre 2026, e non per una
scelta: era il valore di partenza, mai discusso. Su un mazzo Dimir reale
accenderla ha sostituito una carta di riempimento (Chameleon, Master of
Disguise) con Drown in the Loch, e ha fatto **scendere** `deck.score` da 16,61
a 16,44 -- il che dice piu' sul punteggio che sul mazzo: vedi la nota sotto.

## Che cosa misura davvero il punteggio

Due numeri diversi portano lo stesso nome e conviene non confonderli.

Quello **visibile** e' il punteggio del comandante nella schermata Mazzi, 0-100,
prodotto da `rankCommanders`: quattro voci pesate (qualita' media del pool 40%,
sinergia 35%, copertura 15%, qualita' del comandante 10%). E' un giudizio sulla
collezione, non sul mazzo.

La frase accanto al numero -- "molto a tema", "carte forti, tema annacquato" --
non viene dal numero: legge la sinergia e la qualita' media, cioe' le due voci
che nomina. Ricavarla dal totale le confondeva, e il caso che lo ha reso
evidente e' Faramir, Field Commander: terza sinergia di tutta la collezione di
prova (0,29) e nonostante questo etichettato "costruibile, poco a tema", perche'
il totale cadeva a 37. Le soglie (`A_TEMA`, `CARTE_FORTI` in `DecksView.tsx`)
sono assolute e non percentili della collezione: una collezione povera non deve
vedersi promuovere il suo comandante meno peggio.

Quello **interno** e' `deck.score`, la funzione obiettivo che la ricerca locale
massimizza. Non compare da nessuna parte nell'interfaccia, e `restat` lo azzera
dopo una modifica a mano. E' bene che resti nascosto: somma i punteggi delle
singole carte, e il punteggio di una carta e' per il 55% il suo rank EDHREC,
cioe' quanto la carta e' giocata *nel formato in generale*, non quanto serve a
*questo* mazzo. Un mazzo piu' coerente col suo comandante ma fatto di carte di
nicchia prende meno punti di uno che infila piu' carte popolari: fra i due mazzi
costruiti in revisione, quello con il nucleo scelto dall'assistente segnava 15,85
contro 16,61 ed era il migliore da portare al tavolo.

## Anche il troppo pesa

Le quote di ruolo avevano solo un pavimento: `rolePenalty` contava i ruoli
**scoperti** e ignorava quelli gonfiati. Finche' un ruolo restava sotto quota
la selezione lo inseguiva; una volta raggiunta, riempirlo ancora non costava
niente, e una carta che prende un bonus di sinergia vinceva ogni scambio della
ricerca locale finche' ce n'erano in panchina.

Su Principe Imrahil il Bello, che premia la seconda carta pescata, il mazzo
usciva con **24 carte di pescata su una quota di 10**, e gli slot mangiati erano
quelli di rimozione. Con il tetto (`ROLE_SURPLUS_SLACK`, una volta e mezza la
quota) la pescata scende a 15 e la rimozione risale da 8 a 11 senza che nessuno
gliel'abbia chiesto: erano gli slot che le erano stati portati via.

Il tetto agisce in due punti diversi, e serve in entrambi:

- nella **funzione obiettivo**, dove ogni carta oltre la soglia costa come una
  mancante, cosi' la ricerca locale smette di accumulare;
- nel **riempimento a punteggio**, che ora fa due passate -- la prima salta le
  carte che sfonderebbero un ruolo gia' servito, la seconda riempie senza
  vincoli, perche' cento carte vanno trovate e un ruolo gonfiato e' comunque
  meglio di un mazzo incompleto.

Resta un **freno, non un divieto**: se il guadagno di punteggio batte la
penalita' la ricerca locale supera ancora la soglia, e questo e' voluto. Se le
carte migliori di una collezione pescano tutte, un mazzo che pesca e' la
risposta giusta e non un difetto. Il test in `pipeline/engine.test.ts` fissa
percio' il limite che il codice garantisce davvero, il doppio della quota, che
e' quanto il motore sfondava prima del freno.

## Che cosa il motore riconosce come tribu'

Una pedina non fa una tribu'. Principe Imrahil il Bello crea "1/1 white Human
Soldier" ed e' lui stesso un Human Noble: `tribeOf` trovava il proprio tipo nel
proprio testo e lo dichiarava tribale Umani. Siccome il bonus tribale vale +0,45
su ogni carta di quel tipo, il mazzo usciva con **38 Umani su 63 magie**, e fra
questi carte che col suo piano non c'entrano niente -- Vigilant Martyr prendeva
0,45 di sinergia per il solo fatto di essere umana.

Ora le clausole "create ... token" vengono tolte dal testo prima di cercare la
tribu'. Il taglio si ferma al primo "token", cosi' Krenko, Mob Boss perde la
creazione delle pedine e conserva "the number of Goblins you control", che e'
un pagamento tribale vero: resta Goblin. Sul catalogo intero sparivano 128 tribu'
inventate su 721, e ne restano 593.

## Quando il comandante e la carta dicono la stessa cosa con parole diverse

La sinergia e' un coseno sui tag: premia i tag **condivisi**. Funziona finche' due
carte usano lo stesso vocabolario, e smette di funzionare proprio sui comandanti
piu' interessanti. Imrahil ha il tag `second-draw-matters`; le carte che pescano
davvero una seconda carta hanno `curiosity` e `repeatable-pure-draw`. Nessun tag
in comune, sinergia 0,03: SP//dr, Piloted by Peni finiva 71esima nel pool e
Biorganic Carapace 93esima, cioe' fuori dal mazzo, pur essendo esattamente le due
carte che accendono l'abilita' del comandante a ogni colpo andato a segno.

`PAYOFF_ENABLERS` in `app/src/engine/score.ts` e' il ponte: dice quali tag
*fanno accadere* quello che un tag del comandante *aspetta*. Con il ponte le due
carte salgono al 19esimo e 24esimo posto ed entrano entrambe in mazzo, e anche
l'assistente AI le sceglie nel nucleo -- prima descriveva il mazzo come "un
esercito di Umani potenziato da lord", ora come "pescare la seconda carta in ogni
turno".

La tabella e' corta e verificata a mano di proposito: una riga sbagliata gonfia
un mazzo intero, e allungarla e' aggiungere righe, non cambiare codice.

## Il mazzo parte? (goldfish)

Il punteggio dice quanto la collezione e' compatibile con un comandante. Non dice
se il mazzo che ne esce **funziona**, che e' un'altra domanda: si tengono le mani
che pesca, arriva il mana giusto, esce qualcosa da fare nei primi turni.

`engine/goldfish.ts` risponde giocando il mazzo da solo qualche migliaio di volte
e contando cosa succede. Mescola, pesca sette, applica il mulligan, e per ogni
turno posa una terra, lancia il comandante appena puo', poi la rampa nei primi
turni e la magia piu' cara che il mana consente.

Non e' un motore di regole e non prova a esserlo: le magie si lanciano ma non
fanno effetto, non c'e' avversario, non c'e' bersaglio. Si simulano il mana e la
mano -- le due cose che l'indice sa davvero -- e il resto e' dichiarato nel
referto, invece di essere finto. E' anche il difetto che conta: un mazzo
costruito da una collezione fallisce quasi sempre sul mana o sulla curva, non su
una sequenza di gioco sbagliata.

Il mana colorato non si conta a occhio. Se il costo e' `{W}{U}` e in gioco ci
sono una terra WU e una Pianura, un controllo ingenuo assegna la Pianura al pip
bianco, lascia la terra WU al pip blu e conclude che si paga -- ma se assegna
male l'ordine conclude di no. Il simulatore risolve un accoppiamento fra pip e
fonti, cosi' la risposta non dipende dall'ordine in cui guarda le terre. Il
generico si paga poi con la fonte meno versatile rimasta: spendere la bicolore e
tenersi la base e' il modo di giocare male, e falserebbe in peggio i turni dopo.

La voce piu' utile del referto e' la ripartizione dei turni fermi. Se in mano
c'era qualcosa che con un paio di fonti in piu' si sarebbe lanciato, il difetto
e' la base di terre -- quasi sempre il colore. Se invece tutto quel che restava
costava molto piu' del mana disponibile, il difetto e' la curva: quelle carte non
sarebbero uscite comunque. Sono due problemi diversi e si correggono in modi
diversi, e distinguerli e' l'unica ragione per cui vale la pena simulare invece
di contare le terre.

Il referto porta anche il turno in cui il comandante scende, quante partite lo
lasciano in zona di comando, la posa di terra per turno, il mana disponibile e il
mana speso -- da confrontare con la curva -- e per ciascun ruolo il turno in cui
la prima copia entra in gioco. Quest'ultima e' la copertura dei ruoli vista dal
lato giusto: dieci rimozioni in lista non servono se la prima esce al settimo
turno.

Nella scheda del mazzo tutto questo diventa una frase piu' il numero che la
regge, come per il punteggio: *scende puntuale*, *scende quasi sempre*, *tarda
spesso*, *resta in zona di comando*. Le soglie non sono a occhio e non dividono
la scala in quattro parti uguali: vengono dai quartili misurati da
`pipeline/goldfish-calibrate.ts` su centocinquanta comandanti costruibili da una
stessa collezione, e cadono a 10, 20 e 40. Quello che le muove di piu' e' quanti
colori chiede il comandante -- mediana 8,5% su un colore, 14,3% su due, 40% su
tre -- che non e' un difetto della misura ma il prezzo vero di un mazzo
multicolore costruito con le terre che si possiedono.

Non tutte le voci hanno una fascia, e non e' una dimenticanza. Il mulligan, per
esempio, resta fra il 18 e il 22% su qualunque mazzo, perche' il motore chiude
sempre fra 33 e 39 terre: una fascia su un numero che non varia sarebbe
un'etichetta finta. Resta un numero, accanto agli altri.

## Terre base: possedute o assunte?

`buildCommanderDeck` e `rankCommanders` accettano `assumeBasics`.

Con `true`, che e' quello che usa l'app, le terre base contano come illimitate: nessuno
scansiona le proprie Pianure, e pretenderle in collezione farebbe risultare "non
costruibile" quasi ogni comandante.

Con `false` si usano solo quelle davvero possedute, comprese le Innevate e Wastes; il
mazzo puo' allora restare sotto le 100 carte e lo dichiara nelle note.

Le 100 carte sono una regola del formato, "33-39 terre" solo una buona pratica: quando il
pool di magie non basta, il builder chiude con terre base e lo segnala.

## Limiti

- Solo Commander; Modern/Pioneer/Legacy non implementati.
- L'assistente AI richiede rete e una chiave propria: e' l'unica parte non offline.
- Le proposte del modello non sono verificate: le combo che descrive vanno lette,
  non date per buone.
- I mazzi salvati non si aggiornano da soli se la collezione cambia: vanno ricostruiti.
- La generazione e euristica: il punteggio non misura la forza competitiva.
- Dei bracket non si controllano le combo infinite da due carte: quel vincolo va verificato a mano.
- Servono verifiche fisiche su iPhone, carte foil, riflessi e frame differenti.
- Il catalogo e una fotografia delle legalita al momento della sua generazione.
- Il test con testo sintetico misura la pipeline tecnica, non l'accuratezza su una collezione reale.

## Test

Dalla radice:

```powershell
node --experimental-strip-types pipeline/camera-geometry.test.ts
node --experimental-strip-types pipeline/test-matcher.ts
node --experimental-transform-types --experimental-loader ./pipeline/ts-extension-loader.mjs pipeline/engine.test.ts
node --experimental-transform-types --experimental-loader ./pipeline/ts-extension-loader.mjs pipeline/owned-engine.test.ts
node --experimental-transform-types --experimental-loader ./pipeline/ts-extension-loader.mjs pipeline/backup.test.ts
node --experimental-transform-types --experimental-loader ./pipeline/ts-extension-loader.mjs pipeline/autoscan.test.ts
node --experimental-transform-types --experimental-loader ./pipeline/ts-extension-loader.mjs pipeline/decks-store.test.ts
node --experimental-transform-types --experimental-loader ./pipeline/ts-extension-loader.mjs pipeline/card-facets.test.ts
node --experimental-transform-types --experimental-loader ./pipeline/ts-extension-loader.mjs pipeline/ai.test.ts
node --experimental-transform-types --experimental-loader ./pipeline/ts-extension-loader.mjs pipeline/bracket.test.ts
node --experimental-transform-types --experimental-loader ./pipeline/ts-extension-loader.mjs pipeline/catalog-load.test.ts
node --experimental-transform-types --experimental-loader ./pipeline/ts-extension-loader.mjs pipeline/archetypes.test.ts
node --experimental-transform-types --experimental-loader ./pipeline/ts-extension-loader.mjs pipeline/collection-filters.test.ts
node --experimental-transform-types --experimental-loader ./pipeline/ts-extension-loader.mjs pipeline/goldfish.test.ts
node pipeline/goldfish-ui.cjs        # con `npm run preview` gia' avviato
```

`ai.test.ts` prova l'assistente senza rete e senza chiave: cosa mandiamo al
modello e cosa accettiamo di ritorno. La chiamata HTTP non si prova; che una
risposta inventata non possa mettere in mazzo una carta non posseduta, si'.
Il giro completo con il bracket usa una `fetch` finta: si legge il prompt che
sarebbe partito davvero e si controlla che il bracket sia annunciato e che le
carte proibite non siano nemmeno nell'elenco inviato.

`catalog-load.test.ts` prova il caricamento dell'indice nei tre modi in cui i dati
possono arrivare al browser, togliendo `DecompressionStream` dal globale per simulare
un Safari vecchio, e controlla che un `.gz` troncato sollevi un errore invece di
restituire mezzo catalogo.

`bracket.test.ts` prova i bracket su dati reali: che i riconoscitori non
confondano una rimozione mirata con una distruzione di massa, che un mazzo
costruito per un bracket ne rispetti i limiti sulla lista finita, che il filtro
tenga le carte migliori dentro la quota, e che il bracket si ricalcoli dopo una
modifica a mano e dopo la riapertura di un mazzo salvato.

`goldfish.test.ts` prova il simulatore in tre modi. Il primo e' contro l'indice
vero: il costo scomposto deve combaciare col mana value di tutte le
ventinovemila carte a faccia singola. Il secondo e' il controllo che conta
davvero -- si peggiora il mazzo in un modo solo per volta (meno terre, piu'
terre e meno magie, curva tutta alta, terre del colore sbagliato) e si verifica
che si muova la voce giusta del referto, e non le altre: un simulatore che
restituisce sempre gli stessi numeri non misura niente. Il terzo e' l'accordo
con il motore: il conteggio delle fonti per colore e la simulazione sono scritti
in file diversi e non si conoscono, quindi quando concordano si sostengono a
vicenda.

`goldfish-ui.cjs` guarda il pannello nel browser vero, che e' l'unica cosa che
typecheck e test del motore non vedono: un referto che stampa `NaN%` passerebbe
tutto il resto e si romperebbe solo sotto gli occhi di chi lo usa. Il mazzo di
prova -- una magia sola e novantotto Montagne sotto un comandante monorosso --
e' scelto perche' separa le due voci: la base di terre e' perfetta, quindi il
comandante deve scendere puntuale, ma in mano non c'e' niente da lanciare,
quindi i turni fermi devono finire tutti sul costo e nessuno sul colore. Se le
due meta' fossero scambiate, a occhio non si vedrebbe e questo mazzo lo grida.

`goldfish-calibrate.ts` non e' un test: e' la misura da cui vengono le soglie
delle fasce. Si rilancia quando si vogliono rivedere.

La suite browser, se disponibile, usa un profilo isolato e Playwright. Non modifica la collezione dell'utente.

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

Le schermate di questo README usano una collezione dimostrativa.
