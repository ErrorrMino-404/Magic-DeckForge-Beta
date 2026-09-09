import type { Card } from './types';

/**
 * Match tollerante di un nome carta letto dall'OCR.
 * L'OCR sbaglia quasi sempre 1-3 caratteri, quindi il match esatto e' inutile.
 * Strategia in due fasi: i trigrammi restringono 30k nomi a ~40 candidati,
 * poi Levenshtein li ordina. La fase 1 e' O(lunghezza query), non O(30k).
 */

/** Toglie accenti, punteggiatura e doppi spazi: "Ætherize" -> "aetherize". */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/æ/g, 'ae').replace(/œ/g, 'oe')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const trigrams = (s: string): string[] => {
  const p = `  ${s} `;
  const out: string[] = [];
  for (let i = 0; i < p.length - 2; i++) out.push(p.slice(i, i + 3));
  return out;
};

export interface Candidate {
  card: Card;
  score: number;
  /** Su quale nome ha combaciato: serve alla UI per mostrare quello giusto. */
  lang: 'en' | 'it';
  /** Il nome effettivamente riconosciuto, nella lingua che ha combaciato. */
  matched: string;
}

export class NameMatcher {
  private cards: Card[] = [];
  /**
   * Una voce per NOME, non per carta: una carta con nome italiano ne occupa
   * due. Non sappiamo in che lingua sia stampata la carta inquadrata, quindi
   * si cerca in entrambe e vince la piu' somigliante.
   */
  private norms: string[] = [];
  private owner: number[] = [];        // voce -> indice della carta
  private langs: ('en' | 'it')[] = [];
  private index = new Map<string, number[]>();

  build(cards: Card[]) {
    this.cards = cards;
    this.norms = [];
    this.owner = [];
    this.langs = [];
    this.index.clear();

    const addName = (raw: string, cardIdx: number, lang: 'en' | 'it') => {
      const n = normalize(raw);
      if (!n) return;
      const entry = this.norms.length;
      this.norms.push(n);
      this.owner.push(cardIdx);
      this.langs.push(lang);
      // Set: un trigramma ripetuto non deve contare due volte per la stessa voce.
      for (const t of new Set(trigrams(n))) {
        const bucket = this.index.get(t);
        if (bucket) bucket.push(entry);
        else this.index.set(t, [entry]);
      }
    };

    /**
     * Oltre al nome intero, ogni faccia per conto suo.
     *
     * Una doppia-faccia si chiama "Erede della Tempesta Purificatore //
     * Assorbire l'Essenza", ma la carta che si ha in mano mostra soltanto la
     * faccia anteriore: e' quella che l'OCR legge e quella che si digita nella
     * ricerca. Cercarla contro il nome composto la penalizzerebbe come se
     * fosse un nome troncato a meta'.
     */
    const addAllForms = (raw: string, i: number, lang: 'en' | 'it') => {
      addName(raw, i, lang);
      if (raw.includes(' // ')) for (const face of raw.split(' // ')) addName(face, i, lang);
    };

    cards.forEach((c, i) => {
      addAllForms(c.n, i, 'en');
      if (c.it) addAllForms(c.it, i, 'it');
    });
  }

  /** Carte indicizzate. Le voci di nome sono di piu': vedi `nameCount`. */
  get size() { return this.cards.length }
  get nameCount() { return this.norms.length }

  /**
   * Levenshtein che restituisce DUE distanze: quella dal nome intero e quella
   * dal miglior prefisso del nome. La seconda serve perche' l'OCR tronca spesso
   * i nomi lunghi, e in quel caso la distanza totale e' fuorviante.
   */
  private static lev(a: string, b: string, max: number): { full: number; prefix: number } | null {
    const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    const cur = new Array<number>(b.length + 1);

    for (let i = 1; i <= a.length; i++) {
      cur[0] = i;
      let best = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(
          prev[j] + 1,
          cur[j - 1] + 1,
          prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
        );
        if (cur[j] < best) best = cur[j];
      }
      // best e' la distanza dal miglior prefisso finora: se e' gia' oltre
      // la soglia, nessun prefisso potra' salvare questo candidato.
      if (best > max) return null;
      for (let j = 0; j <= b.length; j++) prev[j] = cur[j];
    }

    let prefix = prev[0];
    for (let j = 1; j <= b.length; j++) if (prev[j] < prefix) prefix = prev[j];
    return { full: prev[b.length], prefix };
  }

  /** Restituisce i migliori candidati, ordinati per somiglianza (1 = identico). */
  search(raw: string, limit = 5): Candidate[] {
    const q = normalize(raw);
    if (q.length < 3) return [];

    // Fase 1: voto per trigrammi condivisi.
    const votes = new Map<number, number>();
    const qt = new Set(trigrams(q));
    for (const t of qt) {
      const bucket = this.index.get(t);
      if (!bucket) continue;
      for (const i of bucket) votes.set(i, (votes.get(i) || 0) + 1);
    }
    if (!votes.size) return [];

    // La rosa e' piu' ampia dell'originale perche' ora ogni carta puo'
    // occupare due voci: senza allargarla, i nomi italiani spingerebbero
    // fuori quelli inglesi (e viceversa) prima di essere valutati.
    const shortlist = [...votes.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 100);

    // Fase 2: Levenshtein sui candidati sopravvissuti.
    const maxDist = Math.max(3, Math.ceil(q.length * 0.34));
    const best = new Map<number, Candidate>();   // indice carta -> miglior voce

    for (const [i] of shortlist) {
      const n = this.norms[i];
      const d = NameMatcher.lev(q, n, maxDist);
      if (d === null) continue;

      // La parte alta della scala e' riservata alle corrispondenze complete.
      // Senza questo, "Mirkwood" e "Mirkwood Elk" arrivavano entrambe a 1.0 su
      // una ricerca di "Mirkwood" — la prima perche' identica, la seconda per
      // il bonus di prefisso — e il pareggio si decideva con l'ordine
      // dell'indice, cioe' a caso.
      const PARTIAL_CAP = 0.95;
      let score: number;
      if (d.full <= maxDist) {
        score = 1 - d.full / Math.max(q.length, n.length);
        if (n.startsWith(q) || q.startsWith(n)) score += 0.15;
        score = Math.min(1, score);
      } else {
        // Il nome intero e' troppo lontano ma un suo prefisso no: l'OCR ha
        // troncato. Accetto, ma scalo per quanto poco nome ho letto — una
        // query corta e' compatibile con troppi nomi per fidarsi.
        const coverage = Math.min(1, q.length / n.length);
        score = (1 - d.prefix / q.length) * (0.55 + 0.45 * coverage);
        if (n.startsWith(q) || q.startsWith(n)) score += 0.15;
        // Comprimere, non tagliare: un tetto secco appiattirebbe sullo stesso
        // valore tutti i candidati che lo superano, creando pareggi decisi
        // dall'ordine dell'indice. Scalare conserva la graduatoria.
        score = Math.min(1, score) * PARTIAL_CAP;
      }

      // Una carta compare una volta sola, con la lingua che ha combaciato
      // meglio: proporre "Fulmine" e "Lightning Bolt" come due scelte
      // distinte sarebbe solo confusione.
      const cardIdx = this.owner[i];
      const prev = best.get(cardIdx);
      if (prev && prev.score >= score) continue;
      const lang = this.langs[i];
      const card = this.cards[cardIdx];
      best.set(cardIdx, { card, score, lang, matched: lang === 'it' ? (card.it ?? card.n) : card.n });
    }

    return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit);
  }
}

export const matcher = new NameMatcher();
