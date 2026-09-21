# Profili e Laboratorio Cubo — verifica

Verifica effettuata il 20 settembre 2026. Le schermate usano dati dimostrativi
importati dal catalogo locale: non rappresentano le collezioni reali degli utenti.

## Risultati

- `npm run build`: riuscita, incluso il Web Worker e il precache PWA.
- `node pipeline/test-profiles-cube.mjs`: riuscita. Migrazione da Dexie v3,
  conservazione delle quantità, isolamento dei profili, importazione additiva,
  sostituzione, rollback su errore, singleton, quote, blocchi, esclusioni,
  disponibilità, archetipi e validazione del backup completo.
- Incluse nella stessa esecuzione le regressioni sui backup v1/v2 e le 16
  asserzioni dei filtri/annullamento della collezione.
- Browser: importazione con creazione di due persone, cambio profilo,
  selezione dei partecipanti, salvataggio, generazione e riapertura dopo reload.
- 355 + 370 carte importate diventano 710 carte uniche nel pool condiviso.
- Il cubo generato contiene 360 carte: 50 per colore, 40 multicolore,
  40 terre, 30 incolori.
- Una carta bloccata è conservata dopo la rigenerazione.
- Controllato viewport mobile 390 × 844: nessun overflow orizzontale
  (`scrollWidth === clientWidth === 390`).
- Nessun errore console nell'ultima verifica dopo il reload.

La PWA è stata compilata; questa sessione browser è avvenuta in modalità
sviluppo, senza simulare una nuova installazione offline su un telefono fisico.
Le proposte degli archetipi sono euristiche e richiedono una revisione di gioco.

## Screenshot

1. [Importazione e creazione persona](01-importazione.png)
2. [Selezione dei partecipanti](02-cubo-partecipanti.png)
3. [Archetipi e supporto disponibile](03-archetipi.png)
4. [Cubo generato e quote](04-cubo-generato.png)
5. [Curva e copertura degli archetipi](05-analisi-cubo.png)
6. [Cubo su schermo mobile](06-cubo-mobile.png)
7. [Collezione del profilo selezionato](07-collezione-profilo.png)

`demo-mino.json` e `demo-giulia.json` permettono di ripetere la prova tramite
**Collezione → Scambia le collezioni → Crea nuova persona**. Usare nomi con
prefisso Demo per distinguerli dai profili reali.
