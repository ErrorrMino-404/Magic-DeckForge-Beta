# Repository di lavoro

Il repository corretto per questo progetto è:
https://github.com/ErrorrMino-404/Magic-DeckForge-Beta

- Il ramo di integrazione e pubblicazione è `main`.
- Non inviare modifiche a `ErrorrMino-404/mtg-deckforge`: è il vecchio repository, non la destinazione di questo progetto.
- Prima di pull o push verificare l'URL del remoto: il nome della cartella locale può ancora essere `mtg-deckforge`.
- In questo checkout il remoto `beta` punta al repository corretto. Usare `git pull --ff-only beta main` per aggiornarsi e, quando autorizzato, `git push beta HEAD:main` per pubblicare.
- GitHub Pages viene pubblicato dal workflow `.github/workflows/pages.yml`, che compila i sorgenti di `app/` e pubblica `app/dist`.
- Sito: https://errorrmino-404.github.io/Magic-DeckForge-Beta/
