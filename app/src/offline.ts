import { registerSW } from 'virtual:pwa-register';

export type OfflineState = 'loading' | 'ready' | 'error' | 'development';

let state: OfflineState = import.meta.env.PROD ? 'loading' : 'development';
let updateFn: ((reload?: boolean) => Promise<void>) | null = null;
let swReg: ServiceWorkerRegistration | null = null;
const listeners = new Set<() => void>();

export const getOfflineState = () => state;
export const buildId = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'sviluppo';

export const subscribeOffline = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

function setState(next: OfflineState) {
  state = next;
  listeners.forEach(fn => fn());
}

/**
 * Chiede al browser se esiste una versione nuova.
 *
 * Serve perche' il controllo automatico avviene solo alla registrazione, cioe'
 * al caricamento della pagina. Su iOS una web app della schermata Home puo'
 * restare in memoria per giorni: si riapre senza navigare, il controllo non
 * parte, e resta ferma su una versione vecchia senza che nulla lo segnali.
 */
export async function checkForUpdate(): Promise<void> {
  try { await swReg?.update(); } catch { /* offline: si riprova dopo */ }
}

/** Forza il passaggio alla versione nuova e ricarica. */
export async function applyUpdate(): Promise<void> {
  if (updateFn) await updateFn(true);
  else location.reload();
}

export function installOffline() {
  if (!import.meta.env.PROD) return;
  if (!('serviceWorker' in navigator)) { setState('error'); return; }

  updateFn = registerSW({
    immediate: true,
    onOfflineReady() { setState('ready'); },
    onRegisterError() { setState('error'); },
    onRegisteredSW(_url, registration) {
      swReg = registration ?? null;
      // An already installed worker is usable after a cold offline launch.
      if (registration?.active && navigator.serviceWorker.controller) setState('ready');
    },
  });

  // Al ritorno in primo piano: e' il momento in cui l'utente si aspetta di
  // vedere le novita', ed e' proprio quello in cui iOS non controlla nulla.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void checkForUpdate();
  });
  // E comunque ogni tanto, per le sessioni lunghe lasciate aperte.
  setInterval(() => { if (!document.hidden) void checkForUpdate(); }, 15 * 60 * 1000);
}
