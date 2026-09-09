# Verifica frontend e AI — 8 settembre 2026

Ambiente: C:/dev/mtg-deckforge, Vite locale su 127.0.0.1:5187, origine separata da quella abituale. Backup fornito: 813 carte distinte, 1.126 copie, nessun ID sconosciuto, 147 comandanti (145 costruibili assumendo terre base).

## Frontend verificato nel browser

- Apertura della collezione e classifica mazzi.
- Espansione delle tipologie; Stax: 3 candidati, Tribale: 44, Voltron: 7.
- Paginazione del Tribale da 12 a 24 schede e cambio filtro.
- Costruzione automatica Captain N'ghathrod: 100 carte, 62 magie e 37 terre.
- Apertura lista; rimozione Sol Ring: 99 carte e avviso di lista incompleta.
- Annullamento: ripristino di 100 carte.
- Salvataggio e riapertura: 100 carte e bracket 3 conservati.
- Importazione del risultato AI nell'archivio di prova e apertura nel frontend: Dáin, 63 magie, 36 terre, 100 carte, bracket 3; nessun errore console.
- Layout a 390×844: larghezza documento 390, nessun overflow orizzontale; controllo visivo eseguito.
- Nessun errore o warning nella console del tab durante i controlli.

## AI

`pipeline/ai.test.ts` passa senza rete. Eseguite esattamente due richieste reali, senza retry, tramite `buildDeckWithAi` e il modello configurato `gemini-3.6-flash`:

1. Captain N'ghathrod: 100 carte, 35/35 carte del nucleo mantenute.
2. Dáin, Lord of the Iron Hills: 100 carte, 28/28 carte del nucleo mantenute. Verificati possesso delle carte non-base, singleton, identità di colore, legalità nel catalogo locale e coerenza delle motivazioni con le carte incluse. Nessuna violazione dei vincoli numerici del bracket 3 (1 Game Changer, 0 mass land denial, 0 turni extra, 3 tutor).

La chiave è stata usata soltanto in memoria e nell'header verso il servizio Gemini; non è stata salvata nei file del progetto o nelle impostazioni del browser. Esiti senza chiave in `ai-live-audit-result.json`.

## Limiti

Le richieste AI sono state invocate dal modulo applicativo in Node, non dal pulsante AI del browser, per non memorizzare la chiave nelle impostazioni. La verifica non certifica la forza competitiva dei mazzi, la correttezza di tutte le motivazioni generate o l'assenza di combo infinite. Terre base considerate disponibili come previsto dall'app. Offline/PWA e fotocamera non fanno parte di questa prova.
