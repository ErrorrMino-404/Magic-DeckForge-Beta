import type { Card, TagDef } from '../types';

/**
 * I ruoli che un mazzo Commander deve coprire. Le liste sono slug reali del
 * progetto Scryfall Tagger, verificati sull'indice: se cambiano a monte i
 * test se ne accorgono (vedi engine.test.ts, controllo "slug vivi").
 */
export type Role =
  | 'ramp' | 'draw' | 'removal' | 'sweeper'
  | 'tutor' | 'counter' | 'protection' | 'recursion';

export const ROLE_TAGS: Record<Role, string[]> = {
  ramp: ['ramp', 'land-ramp', 'multi-land-ramp', 'mana-rock', 'utility-mana-rock',
         'mana-dork', 'mana-rock-with-set-s-mechanic', 'ramp-with-set-s-mechanic', 'ritual'],
  draw: ['draw-engine', 'repeatable-pure-draw', 'pure-draw', 'repeatable-card-advantage',
         'wheel-one-sided', 'wheel-symmetrical'],
  removal: ['spot-removal', 'removal-creature', 'repeatable-removal', 'removal-destroy',
            'removal-exile', 'burn-any'],
  sweeper: ['sweeper', 'sweeper-one-sided', 'sweeper-graveyard'],
  tutor: ['tutor-to-hand', 'tutor-to-battlefield', 'tutor-to-top'],
  counter: ['counterspell', 'counterspell-soft', 'counterspell-reusable',
            'counterspell-with-set-mechanic', 'counterspell-creature'],
  protection: ['protects-creature', 'protects-all', 'gives-indestructible',
               'gives-hexproof', 'gives-protection', 'gives-ward'],
  recursion: ['reanimate-creature', 'regrowth-creature', 'reanimate-cast',
              'reanimate-from-any', 'regrowth-permanent'],
};

export const ROLES = Object.keys(ROLE_TAGS) as Role[];

/**
 * Vettori di tag pesati IDF.
 *
 * Un tag condiviso dice qualcosa solo se e' raro: "activated-ability" ce l'hanno
 * 9.000 carte e non significa nulla, "lifegain-matters" ne ha 123 ed e' un tema.
 * L'IDF (log N/df) e' esattamente questa intuizione, e rende la similarita' fra
 * due carte confrontabile senza soglie tarate a mano.
 */
export class TagIndex {
  private slugToId = new Map<string, number>();
  private idfById: Float64Array;
  private roleTagIds: Record<Role, Set<number>>;
  /** Norma L2 del vettore IDF di ogni carta: precalcolata, serve al coseno. */
  private normByCard = new Map<string, number>();

  constructor(
    private tags: TagDef[],
    private byCard: Record<string, number[]>,
  ) {
    tags.forEach((t, i) => this.slugToId.set(t.s, i));

    const df = new Float64Array(tags.length);
    let cards = 0;
    for (const list of Object.values(byCard)) {
      cards++;
      for (const i of list) df[i]++;
    }

    this.idfById = new Float64Array(tags.length);
    for (let i = 0; i < tags.length; i++) {
      // +1 ovunque: nessun tag deve valere 0, nemmeno quello su ogni carta.
      this.idfById[i] = Math.log((cards + 1) / (df[i] + 1)) + 1;
    }

    this.roleTagIds = Object.fromEntries(
      ROLES.map((r) => [
        r,
        new Set(ROLE_TAGS[r].map((s) => this.slugToId.get(s)).filter((x): x is number => x !== undefined)),
      ]),
    ) as Record<Role, Set<number>>;

    for (const [o, list] of Object.entries(byCard)) {
      let sum = 0;
      for (const i of list) sum += this.idfById[i] ** 2;
      this.normByCard.set(o, Math.sqrt(sum) || 1);
    }
  }

  tagIds(o: string): number[] { return this.byCard[o] || [] }
  slugs(o: string): string[] { return this.tagIds(o).map((i) => this.tags[i]?.s).filter(Boolean) }
  has(o: string, slug: string): boolean {
    const id = this.slugToId.get(slug);
    return id !== undefined && this.tagIds(o).includes(id);
  }
  knowsSlug(slug: string): boolean { return this.slugToId.has(slug) }

  /** Id interno di uno slug, o undefined se il tag non esiste nell'indice. */
  idOf(slug: string): number | undefined { return this.slugToId.get(slug) }

  /**
   * Peso IDF di un tag: quanto e' raro, quindi quanto vale come segnale.
   * Esposto perche' la classificazione per archetipo pesa i suoi tag con la
   * stessa nozione di rarita' usata dalla sinergia: due misure diverse di
   * "questo tag conta poco" si contraddirebbero a vicenda.
   */
  idfOf(slug: string): number {
    const id = this.slugToId.get(slug);
    return id === undefined ? 0 : this.idfById[id];
  }

  /** I tag di una carta come insieme, per interrogazioni ripetute. */
  tagSet(o: string): Set<number> { return new Set(this.tagIds(o)) }

  /** Ruoli che questa carta sa coprire. Una carta puo' coprirne piu' di uno. */
  rolesOf(o: string): Set<Role> {
    const ids = this.tagIds(o);
    const out = new Set<Role>();
    for (const r of ROLES) {
      const want = this.roleTagIds[r];
      if (ids.some((i) => want.has(i))) out.add(r);
    }
    return out;
  }

  /**
   * Somiglianza tematica fra due carte: coseno sui vettori di tag pesati IDF.
   * 0 = nessun tema in comune, 1 = stessi tag esattamente.
   */
  similarity(a: string, b: string): number {
    const A = this.tagIds(a);
    if (!A.length) return 0;
    const B = new Set(this.tagIds(b));
    if (!B.size) return 0;

    let dot = 0;
    for (const i of A) if (B.has(i)) dot += this.idfById[i] ** 2;
    if (!dot) return 0;
    return dot / ((this.normByCard.get(a) || 1) * (this.normByCard.get(b) || 1));
  }
}

/** I tipi di creatura nominati da una carta: base della sinergia tribale. */
export function creatureTypes(c: Card): string[] {
  const m = /—\s*([^/\n]+)/.exec(c.t);
  if (!m) return [];
  return m[1].trim().split(/\s+/).filter((w) => /^[A-Z]/.test(w));
}
