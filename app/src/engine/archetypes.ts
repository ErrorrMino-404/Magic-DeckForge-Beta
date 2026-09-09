import type { Card } from '../types';
import { creatureTypes, type TagIndex } from './tagindex';
import { tribeRegex, tribeOf } from './score';

/**
 * Che tipo di mazzo e' questo? Non "quali colori" o "quanto e' forte", ma
 * COME vince: veste una creatura sola, sacrifica pedine, riempie il campo di
 * Planeswalker. E' il modo in cui i giocatori scelgono davvero un mazzo, e
 * l'unico che il punteggio non sa esprimere.
 *
 * Il metodo e' stato ricavato confrontando due approcci indipendenti e
 * misurandoli sull'indice reale. Quello scartato pesava i tag a livelli fissi
 * e normalizzava sul numero di carte: su una carta sola satura, e infatti il
 * 79% dei comandanti leggendari usciva "100% di qualcosa". Quello adottato
 * pesa ogni tag per il suo IDF -- la stessa nozione di rarita' gia' usata
 * dalla sinergia -- e sulle stesse 3298 carte satura nel 26% dei casi,
 * lasciando un ordinamento vero fra i candidati.
 */

export type ArchetypeKey =
  | 'voltron' | 'aristocrats' | 'tokens' | 'stax' | 'spellslinger'
  | 'landfall' | 'reanimator' | 'blink' | 'superfriends' | 'counters'
  | 'artifacts' | 'enchantress' | 'grouphug' | 'mill' | 'burn'
  | 'lifegain' | 'bigmana' | 'tribal';

export interface ArchetypeDef {
  key: ArchetypeKey;
  /** Il nome con cui il resto del mondo lo chiama: si cerca cosi' online. */
  nameEn: string;
  /** L'etichetta in italiano, per chi non conosce il gergo. */
  label: string;
  /** Una frase: cosa fa il mazzo, non come e' fatto. */
  blurb: string;
  /**
   * Slug del Tagger con il loro peso: 1 = segnale univoco, 0.6-0.9 = forte ma
   * condiviso, 0.3-0.5 = solo contesto. Ogni slug e' stato verificato vivo
   * nell'indice; quelli assenti verrebbero semplicemente ignorati (idf 0).
   */
  tags: Record<string, number>;
  /**
   * Rete di sicurezza sul testo oracle. Serve davvero: il progetto Tagger e'
   * community-driven e su 3298 comandanti leggendari 468 (il 14%) non hanno
   * nessun tag utile -- Uril the Miststalker, il Voltron da manuale, ne ha
   * due in tutto l'indice. Pesa poco quando i tag gia' parlano.
   */
  regex?: RegExp[];
}

/**
 * I diciotto archetipi.
 *
 * Il Tribale non ha un vettore di tag: si ricava da `tribeOf()`, che legge il
 * testo del comandante ed e' deterministico invece che statistico. Sta in
 * questa lista perche' l'utente lo cerca insieme agli altri, ma viaggia su un
 * binario separato (vedi `scoreArchetypes`).
 */
export const ARCHETYPES: ArchetypeDef[] = [
  {
    key: 'voltron', nameEn: 'Voltron', label: 'Voltron',
    blurb: 'Vesti una creatura sola di equipaggiamenti e aure, e vinci col suo danno.',
    tags: {
      'synergy-equipment': 1, 'synergy-aura': 1, 'french-vanilla-equipment': 0.8,
      'french-vanilla-aura': 0.8, 'vanilla-equipment': 0.6, 'vanilla-aura': 0.6,
      'quick-equip': 0.9, 'auto-equip': 0.9, 'living-weapon': 0.7, 'quick-enchant': 0.7,
      'gives-unblockable': 0.8, unblockable: 0.6, 'gives-hexproof': 0.7,
      'gains-hexproof': 0.5, 'protects-creature': 0.6, 'gives-indestructible': 0.5,
      'attacking-matters-self': 0.8, 'hate-target': 0.5, exalted: 0.6,
      'gives-protection': 0.5,
    },
    regex: [/\bfor each (aura|equipment)\b/i, /\bequip\b/i, /can't be (?:the )?target/i],
  },
  {
    key: 'aristocrats', nameEn: 'Aristocrats', label: 'Sacrificio e rendita',
    blurb: 'Sacrifichi le tue creature con motori ripetibili per pescare e drenare vita.',
    tags: {
      'sacrifice-outlet-creature': 1, 'repeatable-sacrifice-outlet': 1,
      'free-sacrifice-outlet': 0.9, 'sacrifice-outlet-universal': 0.9,
      'blood-artist-ability': 1, 'soul-warden-ability': 0.6, 'your-sacrifice-matters': 1,
      'death-trigger-self': 0.7, 'death-trigger': 0.8, martyr: 0.6, 'splits-on-death': 0.6,
      'leaves-body-behind': 0.6, 'mutual-sacrifice': 0.5, 'hungry-demon': 0.6,
      abyss: 0.5, 'trigger-doubler': 0.4,
    },
    regex: [/sacrifice (a|another) creature/i, /whenever .* (dies|is put into a graveyard)/i],
  },
  {
    key: 'tokens', nameEn: 'Tokens / Go-Wide', label: 'Esercito di pedine',
    blurb: 'Riempi il campo di pedine e le ingrandisci tutte insieme.',
    tags: {
      'repeatable-creature-tokens': 1, 'multiple-bodies': 0.7, 'has-identical-token': 0.4,
      anthem: 0.9, 'keyword-anthem': 0.8, 'power-boost-to-all': 0.6,
      'toughness-boost-to-all': 0.4, 'gives-pp-counters-to-all': 0.7, overrun: 0.8,
      'synergy-token': 1, 'synergy-token-creature': 1, 'copy-token': 0.7,
      'repeatable-artifact-tokens': 0.7, 'repeatable-noncreature-tokens': 0.6,
      'repeatable-enchantment-tokens': 0.6, 'out-of-color-token': 0.5,
      battalion: 0.5, tokenlink: 0.5,
    },
    regex: [/create[s]? .*\btoken/i],
  },
  {
    key: 'stax', nameEn: 'Stax', label: 'Blocco e tasse',
    blurb: 'Rallenti e tassi tutto il tavolo finche il tuo piano non regge da solo.',
    // `upkeep-cost` e' escluso di proposito: e' un tag di forma, non di
    // strategia, e da solo faceva risultare Stax al massimo un comandante che
    // Stax non e' (The Gitrog Monster, verificato sull'indice).
    tags: {
      'mass-land-denial': 1, 'tax-attack': 1, stasis: 1, 'graveyard-seal': 0.7,
      silence: 0.7, 'prevent-mass-blockers': 0.6, 'restricted-mana': 0.8,
      pillowfort: 0.7, abyss: 0.6, 'doesn-t-untap': 0.6, 'freeze-creature': 0.5,
      'lockdown-creature': 0.7, 'hate-full-hand': 0.5, 'prevent-attack': 0.6,
      'prevent-activation': 0.6, symmetrical: 0.35,
      // Conta solo con una tassa continuativa confermata dal testo: il tag
      // comprende anche svantaggi personali e rimozioni con sovrapprezzo.
      'cost-increaser': 1,
    },
    regex: [/players can't/i, /opponents (can't|skip)/i],
  },
  {
    key: 'spellslinger', nameEn: 'Spellslinger', label: 'Pioggia di magie',
    blurb: 'Vinci lanciando istantanei e stregonerie a raffica, spesso copiandoli.',
    // `cast-trigger-you` sta a peso basso apposta: e' su 1116 carte, e pesarlo
    // come segnale forte faceva uscire "spellslinger" Edgar Markov e Sram.
    tags: {
      'synergy-instant': 1, 'synergy-sorcery': 1, 'copy-spell': 1, 'copy-instant': 0.8,
      'copy-sorcery': 0.8, magecraft: 1, 'young-pyromancer-ability': 0.9,
      'storm-count-matters': 0.9, 'second-spell-matters': 0.8,
      'cost-reducer-instant-sorcery': 0.7, 'delayed-cantrip': 0.4, surge: 0.4,
      'cast-trigger-you': 0.35,
    },
    regex: [/whenever you cast an? (instant|sorcery)( or sorcery)? spell/i],
  },
  {
    key: 'landfall', nameEn: 'Landfall / Lands Matter', label: 'Le terre come minacce',
    blurb: 'Ogni terra che entra in gioco fa scattare qualcosa a tuo favore.',
    tags: {
      landfall: 1, 'land-ramp': 0.5, 'multi-land-ramp': 0.6, 'lands-matter': 1,
      'land-count-matters': 0.9, 'extra-land': 0.8, 'sneak-land': 0.6,
      'animate-land': 0.6, landhome: 0.5, 'play-additional-land': 0.8,
      'landfall-other': 0.4, 'tutor-land-any': 0.4,
    },
    regex: [/\blandfall\b/i, /whenever a land .* enters/i],
  },
  {
    key: 'reanimator', nameEn: 'Reanimator', label: 'Rianimazione',
    blurb: 'Metti le bombe nel cimitero e le rimetti in campo senza pagarle.',
    tags: {
      'reanimate-creature': 1, 'reanimate-cast': 0.9, 'reanimate-from-any': 0.8,
      'mass-reanimation': 1, 'reanimate-permanent': 0.7, 'reanimate-artifact': 0.4,
      'reanimate-land': 0.3, 'reanimate-enchantment': 0.3, 'cards-in-graveyard-matter': 0.8,
      undergrowth: 0.6, threshold: 0.4, 'mill-self': 0.5, 'self-discard-matters': 0.6,
      'graveyard-fuel': 0.4, 'graveyard-fuel-creature': 0.4, 'demilich-effect': 0.5,
      'discard-outlet': 0.5, 'regrowth-creature': 0.5,
    },
    regex: [/return target creature card from (a|your|any) graveyard to the battlefield/i],
  },
  {
    key: 'blink', nameEn: 'Blink / Flicker', label: 'Entra, esci, ripeti',
    blurb: 'Fai rientrare le tue creature per riusare le abilita di quando entrano.',
    // Le varianti rare non sono un vezzo: senza `flicker-nonland` il Blink da
    // manuale (Brago, King Eternal) non veniva riconosciuto affatto.
    tags: {
      'flicker-creature': 1, 'flicker-slow': 0.9, 'flicker-self': 0.5, creaturefall: 0.7,
      'enters-in-company': 0.4, 'life-and-death-trigger-self': 0.4, 'titan-trigger': 0.5,
      'man-o-war': 0.4, 'flicker-nonland': 1, 'flicker-permanent': 0.9, flicker: 0.7,
    },
    regex: [/exile .*, then return (it|that card|those cards) to the battlefield/i],
  },
  {
    key: 'superfriends', nameEn: 'Superfriends', label: 'Squadra di Planeswalker',
    blurb: 'Riempi il campo di Planeswalker e li proteggi finche non vincono.',
    tags: {
      'protects-planeswalker': 1, 'synergy-planeswalker': 1, 'passive-ability': 0.6,
      'repeatable-proliferate': 0.8, 'pseudo-proliferate': 0.6,
      'eponymous-planeswalker': 0.5, 'pwdeck-sidekick': 0.4, 'pwdeck-tutor': 0.4,
      'counter-doubler': 0.5,
    },
    regex: [/planeswalker/i, /proliferate/i],
  },
  {
    key: 'counters', nameEn: '+1/+1 Counters', label: 'Segnalini che crescono',
    blurb: 'Accumuli e prolifichi segnalini +1/+1 finche le creature diventano enormi.',
    tags: {
      'gains-pp-counters': 0.6, 'repeatable-pp-counters': 1, 'gives-pp-counters': 0.9,
      'counters-matter': 0.35, 'pp-counters-matter': 1, 'move-counters': 0.6,
      'counter-doubler': 0.8, pridemate: 0.5, support: 0.6, 'repeatable-proliferate': 0.7,
      'pseudo-proliferate': 0.5, 'gives-pp-counters-to-all': 0.5,
    },
    regex: [/proliferate/i, /\+1\/\+1 counter/i],
  },
  {
    key: 'artifacts', nameEn: 'Artifacts Matter', label: 'Officina di artefatti',
    blurb: 'Il mazzo gira attorno agli artefatti, che si abilitano a vicenda.',
    tags: {
      'synergy-artifact': 1, 'synergy-artifact-creature': 0.9, metalcraft: 1,
      'affinity-for-artifacts': 0.9, 'cranial-plating': 0.6, improvise: 0.5,
      artifactfall: 0.9, artifactify: 0.5, 'repeatable-artifact-tokens': 0.5,
      egg: 0.4, 'tap-fuel-artifact': 0.4,
    },
  },
  {
    key: 'enchantress', nameEn: 'Enchantress', label: 'Incantesimi a catena',
    blurb: 'Ogni incantesimo che lanci ti fa pescare o ti frutta qualcosa.',
    tags: {
      'synergy-enchantment': 1, enchantmentfall: 1, enchantmentize: 0.6, harmonic: 0.5,
      'sleeping-enchantment': 0.4, 'protects-enchantment': 0.4,
      'reanimate-enchantment': 0.3, 'regrowth-enchantment': 0.4,
      'impulse-enchantment': 0.3, 'enchantment-engine': 1,
    },
  },
  {
    key: 'grouphug', nameEn: 'Group Hug / Politics', label: 'Amico di tutti',
    blurb: 'Regali risorse e manovri il tavolo invece di attaccarlo di petto.',
    tags: {
      'group-hug': 1, 'selective-group-hug': 0.8, donate: 0.6, 'donate-mana': 0.5,
      'monarch-matters': 0.7, voting: 0.7, minigame: 0.5, 'catch-up': 0.5,
    },
  },
  {
    key: 'mill', nameEn: 'Mill', label: 'Svuotare il grimorio',
    blurb: 'Macini le carte dal grimorio: per vincere, o per riempirti il cimitero.',
    tags: {
      'mill-self': 0.7, 'mill-any': 1, 'mill-opponent': 1, 'mill-each': 0.9,
      'sweeper-graveyard': 0.5, 'alternate-win-condition': 0.4, lhurgoyf: 0.4,
      undergrowth: 0.3,
    },
    regex: [/put the top .* cards? of .* library into .* graveyard/i],
  },
  {
    key: 'burn', nameEn: 'Burn / Group Slug', label: 'Fuoco su tutti',
    blurb: 'Danno diretto a ripetizione, addosso a ogni avversario insieme.',
    // Niente `voting`/`monarch-matters` qui: sono politica, e stanno in
    // "Amico di tutti". Tenerli in due archetipi opposti li rendeva rumore.
    tags: {
      'burn-any': 0.8, 'burn-player': 0.9, 'burn-player-each': 1, 'group-slug': 1,
      pinger: 0.7, 'burn-with-set-s-mechanic': 0.5, earthquake: 0.5, hurricane: 0.5,
      'damage-multiplier': 0.5, 'damage-increaser': 0.4,
    },
    regex: [/damage to (each|any target) player/i],
  },
  {
    key: 'lifegain', nameEn: 'Lifegain / Drain', label: 'Vita che drena',
    blurb: 'Guadagni vita di continuo e la trasformi in vita persa dagli altri.',
    tags: {
      lifegain: 0.6, 'repeatable-lifegain': 1, 'lifegain-matters': 1, 'drain-life': 0.9,
      'drain-creature': 0.7, infusion: 0.6, pridemate: 0.5, 'soul-warden-ability': 0.6,
      'set-life-total': 0.4, 'life-for-cards': 0.4, 'lifegain-to-damage': 1,
      'opponent-loses-life': 0.3,
    },
  },
  {
    key: 'bigmana', nameEn: 'Big Mana / Ramp', label: 'Mana a valanga',
    blurb: 'Acceleri molto oltre il normale e riversi il mana in effetti enormi.',
    tags: {
      ramp: 0.4, 'land-ramp': 0.4, 'multi-land-ramp': 0.5, 'mana-rock': 0.3,
      'mana-dork': 0.3, 'bottomless-mana-sink': 1, 'mana-sink': 0.8,
      'high-mana-value-matters': 0.7, enlarge: 0.5, 'giant-growth': 0.3,
      'creates-bigger-body': 0.5, warlord: 0.4, 'maro-sorcerer': 0.4,
    },
  },
  {
    key: 'tribal', nameEn: 'Tribal / Typal', label: 'Tribale',
    blurb: 'Un unico tipo di creatura fa funzionare tutto il resto del mazzo.',
    // Vettore vuoto: il tribale si legge dal testo del comandante, non dai
    // tag. Vedi `tribalScore`.
    tags: {},
  },
];

export const ARCHETYPE_BY_KEY = new Map(ARCHETYPES.map((a) => [a.key, a]));

/**
 * Sotto questa confidenza non si dichiara niente: il segnale combinato di
 * tag e testo non basta a sostenere un'etichetta.
 */
export const MIN_CONFIDENCE = 0.15;
/** Il secondo e il terzo archetipo entrano solo se reggono il confronto col primo. */
const RELATIVE_GATE = 0.5;
/** Sotto questo scarto relativo i primi due non sono ordinabili: e' un ibrido. */
const HYBRID_MARGIN = 0.15;

/** Norme L2 dei vettori archetipo, calcolate una volta per indice dei tag. */
const normCache = new WeakMap<TagIndex, Map<ArchetypeKey, number>>();

function archetypeNorm(tags: TagIndex, def: ArchetypeDef): number {
  let byKey = normCache.get(tags);
  if (!byKey) { byKey = new Map(); normCache.set(tags, byKey); }
  const cached = byKey.get(def.key);
  if (cached !== undefined) return cached;

  let sum = 0;
  for (const [slug, weight] of Object.entries(def.tags)) {
    const v = weight * tags.idfOf(slug);
    sum += v * v;
  }
  const norm = Math.sqrt(sum) || 1;
  byKey.set(def.key, norm);
  return norm;
}

/** Quanto il testo della carta somiglia all'archetipo, 0..1. */
function regexScore(card: Card, def: ArchetypeDef): number {
  if (!def.regex?.length) return 0;
  let hits = 0;
  for (const re of def.regex) if (re.test(card.x)) hits++;
  return hits / def.regex.length;
}

/** Conferma prudente delle tasse statiche, non dei semplici costi aggiuntivi. */
function hasPersistentTax(card: Card): boolean {
  if (!/\b(?:Creature|Artifact|Enchantment|Planeswalker)\b/.test(card.t)) return false;
  return card.x.split('\n').some((line) =>
    /\b(?:spells?|abilities|costs)\b.*\bcosts?\b.*\bmore\b/i.test(line)
    && !/\b(?:you cast|you pay|until|this way|that target|when|whenever|beginning)\b/i.test(line),
  );
}

/**
 * Quanto una singola carta parla di questo archetipo, 0..1.
 * Il testo pesa molto solo quando i tag tacciono: serve a recuperare le carte
 * che il Tagger non ha coperto, non a scavalcare un segnale gia' solido.
 */
export function cardArchetypeScore(tags: TagIndex, card: Card, def: ArchetypeDef): number {
  if (def.key === 'tribal') return 0;   // binario separato, vedi tribalScore
  // I tag della carta si leggono una volta sola: `has()` scandirebbe la lista
  // da capo per ogni slug, e qui si classificano centinaia di comandanti
  // contro diciotto vettori a ogni render.
  const owned = tags.tagSet(card.o);
  let dot = 0;
  for (const [slug, weight] of Object.entries(def.tags)) {
    const id = tags.idOf(slug);
    if (id !== undefined && owned.has(id)) {
      if (def.key === 'stax' && slug === 'cost-increaser' && !hasPersistentTax(card)) continue;
      dot += weight * tags.idfOf(slug);
    }
  }
  const fromTags = Math.min(1, dot / archetypeNorm(tags, def));
  const fromText = regexScore(card, def);
  // Il testo garantisce un minimo quando i tag mancano. Il contributo non
  // deve cadere attraversando una soglia: nuovi tag non possono penalizzare.
  return Math.min(1, Math.max(0.4 * fromText, fromTags + 0.1 * fromText));
}

/**
 * Il tribale non passa dai tag: `tribeOf()` legge il testo del comandante ed
 * e' deterministico. Su un mazzo si controlla anche che le creature la
 * rispettino davvero, altrimenti e' un tema dichiarato e mai giocato.
 */
function tribalScore(commander: Card, deckCreatures?: Card[]): number {
  const tribe = tribeOf(commander);
  if (!tribe) return 0;
  // Senza mazzo si valuta solo il comandante. Una lista fornita, anche
  // vuota o col solo comandante, deve invece dimostrare il supporto tribale.
  if (deckCreatures === undefined) return 0.9;
  const re = tribeRegex(tribe);
  const onTribe = deckCreatures.filter(
    (c) => creatureTypes(c).includes(tribe) || re.test(c.x),
  ).length;
  return 0.9 * Math.min(1, onTribe / 8);
}

export type Strength = 'forte' | 'medio' | 'debole';

export interface ArchetypeMatch {
  key: ArchetypeKey;
  def: ArchetypeDef;
  /**
   * 0..1. Serve a ORDINARE i candidati, non a essere mostrata come
   * percentuale: su una carta sola i dati non reggono quella precisione.
   */
  score: number;
  strength: Strength;
}

export interface ArchetypeVerdict {
  /** Al massimo tre, dal piu' probabile. Vuoto = non determinabile. */
  matches: ArchetypeMatch[];
  /**
   * La tribu' del comandante, quando ne chiede una. Viaggia a parte e non
   * compete con gli altri archetipi: e' letta dal testo, quindi piu' sicura
   * di un punteggio statistico, e messa nella stessa classifica li coprirebbe
   * tutti. Omnath resta Landfall ED Elementali, non "tribale e basta".
   */
  tribe: string | null;
  /**
   * I primi due sono troppo vicini per ordinarli: il mazzo e' davvero
   * entrambe le cose. Capita spesso e non e' un errore -- Teysa Karlov e'
   * Pedine e Sacrificio insieme, e dirne una sola sarebbe la risposta
   * sbagliata.
   */
  hybrid: boolean;
}

const strengthOf = (score: number): Strength =>
  score >= 0.5 ? 'forte' : score >= 0.25 ? 'medio' : 'debole';

/**
 * Punteggio grezzo di ogni archetipo su un insieme di carte.
 * Un comandante da solo passa `[commander]`; un mazzo passa tutte le sue
 * carte, e il comandante pesa piu' del resto perche' e' l'unica carta che si
 * ha sempre in mano.
 */
function scoreArchetypes(
  tags: TagIndex,
  commander: Card,
  rest: Card[],
): Map<ArchetypeKey, number> {
  const out = new Map<ArchetypeKey, number>();
  for (const def of ARCHETYPES) {
    if (def.key === 'tribal') continue;
    const cmd = cardArchetypeScore(tags, commander, def);
    if (!rest.length) { out.set(def.key, cmd); continue; }

    let sum = 0, wide = 0;
    for (const c of rest) {
      const s = cardArchetypeScore(tags, c, def);
      sum += s;
      // Quante carte partecipano davvero: dieci carte a tema valgono piu' di
      // una singola carta perfetta persa in mezzo a novantotto estranee.
      if (s >= 0.25) wide++;
    }
    const mean = sum / rest.length;
    const breadth = Math.min(1, wide / 15);
    out.set(def.key, 0.5 * cmd + 0.3 * mean + 0.2 * breadth);
  }
  return out;
}

function verdictFrom(raw: Map<ArchetypeKey, number>, tribe: string | null): ArchetypeVerdict {
  const sorted = [...raw.entries()]
    .map(([key, score]) => ({ key, score, def: ARCHETYPE_BY_KEY.get(key)! }))
    .filter((x) => x.score >= MIN_CONFIDENCE)
    .sort((a, b) => b.score - a.score);

  if (!sorted.length) return { matches: [], hybrid: false, tribe };

  const top = sorted[0].score;
  const matches = sorted
    .filter((x, i) => i === 0 || x.score >= top * RELATIVE_GATE)
    .slice(0, 3)
    .map(({ key, def, score }) => ({ key, def, score, strength: strengthOf(score) }));

  const second = matches[1]?.score ?? 0;
  return { matches, hybrid: second > 0 && (top - second) / top < HYBRID_MARGIN, tribe };
}

/**
 * Archetipi di un comandante, prima che il mazzo esista.
 *
 * Va preso per quello che e': una carta sola non puo' portare il peso di un
 * tema che nei mazzi veri si distribuisce su decine di carte. Su 3298
 * comandanti leggendari, 468 non hanno alcun segnale e qui tornano una lista
 * vuota -- che e' la risposta onesta, non un buco da riempire a caso.
 */
export function classifyCommander(tags: TagIndex, commander: Card): ArchetypeVerdict {
  return verdictFrom(scoreArchetypes(tags, commander, []), tribeOf(commander));
}

/** Archetipi di un mazzo completo: molto piu' affidabile del solo comandante. */
export function classifyDeck(
  tags: TagIndex,
  commander: Card,
  cards: Card[],
): ArchetypeVerdict {
  const creatures = cards.filter((c) => /\bCreature\b/.test(c.t));
  // Sul mazzo la tribu' si dichiara solo se le creature la rispettano davvero.
  const tribe = tribalScore(commander, [commander, ...creatures]) >= 0.45 ? tribeOf(commander) : null;
  return verdictFrom(scoreArchetypes(tags, commander, cards), tribe);
}

/**
 * Quanto un comandante e' adatto a un archetipo scelto dall'utente. Serve a
 * ordinare la lista quando il filtro e' attivo: chi filtra "Voltron" vuole i
 * comandanti piu' Voltron in cima, non i piu' forti in assoluto.
 */
export function commanderFitFor(
  tags: TagIndex,
  commander: Card,
  key: ArchetypeKey,
): number {
  if (key === 'tribal') return tribalScore(commander);
  const def = ARCHETYPE_BY_KEY.get(key);
  return def ? cardArchetypeScore(tags, commander, def) : 0;
}
