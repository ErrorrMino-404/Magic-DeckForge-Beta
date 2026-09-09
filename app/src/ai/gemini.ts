import { RESPONSE_SCHEMA } from './prompt';
import type { AiSettings } from './config';

/**
 * L'unico punto di DeckForge che manda dati fuori dal telefono.
 *
 * Tutto quanto riguarda il servizio esterno sta qui: se un giorno cambia
 * fornitore, o se il modello gira in casa, si riscrive questo file e basta.
 * Il resto dell'app non sa che esiste una rete.
 *
 * Cosa esce: il nome e il testo del comandante e delle carte scelte dal pool,
 * cioe' dati pubblici di Scryfall. Non escono la collezione completa, i mazzi
 * salvati, le foto della fotocamera, ne' altro che identifichi il giocatore.
 */

export class AiNonConfigurata extends Error {}
export class AiNonRaggiungibile extends Error {}

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

/** Oltre questo tempo la risposta non serve piu': meglio dirlo che restare appesi. */
const TIMEOUT_MS = 90_000;

export interface GenerateOpts {
  system: string;
  user: string;
  signal?: AbortSignal;
}

/**
 * Una chiamata, una risposta JSON gia' validata dallo schema dal lato Google.
 * Restituisce l'oggetto grezzo: interpretarlo tocca a `parseCore`, che non sa
 * niente di rete e si puo' provare da solo.
 */
export async function generateCore(
  settings: AiSettings,
  { system, user, signal }: GenerateOpts,
): Promise<unknown> {
  if (!settings.key) throw new AiNonConfigurata('Manca la chiave: aprire Impostazioni e inserirla.');

  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), TIMEOUT_MS);
  const onAbort = () => timeout.abort();
  signal?.addEventListener('abort', onAbort);

  let res: Response;
  try {
    res = await fetch(`${ENDPOINT}/${encodeURIComponent(settings.model)}:generateContent`, {
      method: 'POST',
      // La chiave va nell'header, mai nell'URL: gli URL finiscono nei log
      // dei proxy e nella cronologia, gli header no.
      headers: { 'content-type': 'application/json', 'x-goog-api-key': settings.key },
      signal: timeout.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
          temperature: 0.6,
        },
      }),
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new AiNonRaggiungibile(
      timeout.signal.aborted
        ? 'Il modello non ha risposto in tempo. Riprova, oppure costruisci senza AI.'
        : 'Non riesco a raggiungere il servizio. Serve la rete: senza, resta la costruzione automatica.',
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }

  if (!res.ok) {
    // Il corpo dell'errore di Google e' spesso l'unica cosa che dice davvero
    // cosa non va (chiave scaduta, modello inesistente, quota finita).
    const detail = await res.text().catch(() => '');
    const message = readError(detail) || `errore ${res.status}`;
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      throw new AiNonConfigurata(`Chiave o modello non validi: ${message}`);
    }
    if (res.status === 429) {
      throw new AiNonRaggiungibile(`Hai finito la quota del modello: ${message}`);
    }
    throw new AiNonRaggiungibile(`Il servizio ha risposto male: ${message}`);
  }

  const body = await res.json().catch(() => null) as {
    candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  } | null;

  const candidate = body?.candidates?.[0];
  const text = candidate?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  if (!text.trim()) {
    throw new AiNonRaggiungibile(
      candidate?.finishReason
        ? `Risposta vuota (${candidate.finishReason}).`
        : 'Risposta vuota dal modello.',
    );
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new AiNonRaggiungibile('Il modello ha risposto in un formato che non so leggere.');
  }
}

function readError(body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } };
    return parsed.error?.message?.slice(0, 200) ?? '';
  } catch {
    return body.slice(0, 200);
  }
}

/**
 * Prova chiave e modello senza spendere un prompt intero: se questa passa,
 * "Costruisci con l'AI" non fallira' per configurazione.
 */
export async function testConnection(settings: AiSettings): Promise<string> {
  const raw = await generateCore(settings, {
    system: 'Rispondi con un nucleo vuoto.',
    user: 'CARTE DISPONIBILI (0):\n(nessuna)',
  }) as { strategia?: string };
  return typeof raw?.strategia === 'string' ? 'Chiave e modello funzionano.' : 'Risposta ricevuta.';
}
