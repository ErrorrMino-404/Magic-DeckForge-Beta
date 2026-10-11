import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { installOffline } from './offline';
import './styles.css';
// Il restyling sta in un file a parte, caricato dopo: sovrascrive le regole
// vecchie senza doverle cercare una per una dentro styles.css.
import './redesign.css';

// Precarica app, dati e motore OCR: da qui in poi funziona senza rete.
// autoUpdate: alla prossima apertura la versione nuova sostituisce la vecchia.
installOffline();

createRoot(document.getElementById('root')!).render(
  <StrictMode><App /></StrictMode>,
);
