/** Carta nell'indice compatto. Chiavi corte: l'indice viaggia gzippato. */
export interface Card {
  o: string;      // oracle_id
  n: string;      // nome
  s: string;      // id stampa (per l'immagine Scryfall)
  set?: string;   // codice espansione della stampa nel catalogo
  setName?: string; // nome espansione della stampa nel catalogo
  eurCents?: number; // prezzo non foil della stampa in catalogo
  m: string;      // costo di mana
  v: number;      // mana value
  t: string;      // type line
  x: string;      // testo oracle
  c: number;      // maschera colori del costo
  i: number;      // maschera identita' di colore
  l: number;      // maschera formati in cui e' legale
  r: number;      // rarita' 0=common .. 3=mythic
  e?: number;     // rank EDHREC (piu' basso = piu' giocata)
  k?: string[];   // keyword
  p?: number;     // maschera mana prodotto
  pw?: string;    // forza
  tg?: string;    // costituzione
  g?: 1;          // presente nella lista Game Changer
  it?: string;    // nome stampato in italiano, quando diverso dall'inglese
  itx?: string;   // testo di regole in italiano, quando disponibile
}

export interface TagDef { s: string; d: string }

export type FormatName =
  | 'commander' | 'modern' | 'pioneer' | 'legacy'
  | 'standard' | 'pauper' | 'vintage';

/** Una riga della collezione dell'utente. */
export interface Owned {
  profileId?: string;
  o: string;       // oracle_id
  qty: number;
  foil: number;
  addedAt: number;
}

export interface Profile { id: string; name: string; createdAt: number }
export interface Cube {
  id: string; name: string; profileIds: string[]; cards: string[];
  locked: string[]; excluded: string[]; sources: Record<string, string>;
  quotas: Record<string, number>; archetypes: Record<string, string>;
  createdAt: number; updatedAt: number;
}

export const COLORS = ['W', 'U', 'B', 'R', 'G'] as const;
export const COLOR_BIT: Record<string, number> = { W: 1, U: 2, B: 4, R: 8, G: 16 };

export const colorsOf = (m: number) => COLORS.filter((_, i) => m & (1 << i));

/** Ordine identico a pipeline/build-index.mjs: le maschere devono combaciare. */
export const FORMATS: FormatName[] = [
  'commander', 'modern', 'pioneer', 'legacy', 'standard', 'pauper', 'vintage',
];
export const formatBit = (f: FormatName) => 1 << FORMATS.indexOf(f);
export const isLegal = (c: Card, f: FormatName) => (c.l & formatBit(f)) !== 0;

/** 'art_crop' e' la sola illustrazione, senza cornice: serve per gli sfondi. */
export const imageUrl = (c: Card, size: 'small' | 'normal' | 'art_crop' = 'small') =>
  `https://cards.scryfall.io/${size}/front/${c.s[0]}/${c.s[1]}/${c.s}.jpg`;

/** Una terra base in un mazzo salvato: nome stampato, colore, quante copie. */
export interface SavedBasic { name: string; color: string; count: number }

/**
 * Mazzo salvato. Contiene solo identificatori, non le carte: l'indice puo'
 * cambiare fra una sessione e l'altra (nuovi set, legalita' aggiornate) e un
 * mazzo salvato deve rifletterlo, non congelare una fotografia stantia.
 */
export interface SavedDeck {
  themeId?: string;
  id: string;
  name: string;
  format: 'commander';
  /** oracle_id del comandante. */
  commander: string;
  spells: string[];
  lands: string[];
  basics: SavedBasic[];
  /**
   * Il bracket a cui il mazzo e' stato costruito, 1..5. Facoltativo: i mazzi
   * salvati prima che esistessero i bracket non ne hanno uno, e inventarglielo
   * sarebbe una dichiarazione che nessuno ha mai fatto. Il bracket *effettivo*
   * non si salva: si ricalcola dalle carte come tutto il resto.
   */
  bracket?: 1 | 2 | 3 | 4 | 5;
  createdAt: number;
  updatedAt: number;
}
