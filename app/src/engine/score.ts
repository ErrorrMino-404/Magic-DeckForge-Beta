import type { Card } from '../types';
import { creatureTypes, type TagIndex } from './tagindex';

/**
 * Qualita' assoluta di una carta, 0..1, dal rank EDHREC (1 = la piu' giocata).
 * Scala logaritmica: la differenza fra rank 10 e 100 conta molto piu' di quella
 * fra 10.000 e 10.090. Le carte senza rank prendono un valore basso ma non nullo:
 * sono per lo piu' carte marginali, non carte sconosciute.
 */
export function quality(c: Card): number {
  if (c.e == null) return 0.2;
  const q = 1 - Math.log10(c.e) / Math.log10(40000);
  return Math.max(0, Math.min(1, q));
}

/**
 * Regex che cerca un tipo di creatura come parola intera, singolare o plurale.
 * Il doppio backslash e' obbligatorio: dentro un template literal `\b` sarebbe
 * il carattere backspace, non il confine di parola, e non troverebbe mai nulla.
 */
export function tribeRegex(tribe: string): RegExp {
  const safe = tribe.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${safe}s?\\b`, 'i');
}

/**
 * Le clausole che creano pedine, tolte dal testo prima di cercare la tribu'.
 *
 * Il tipo di una pedina non fa una tribu'. Principe Imrahil il Bello crea
 * "1/1 white Human Soldier" ed e' lui stesso un Human Noble: bastava questo
 * per dichiararlo tribale Umani, e siccome il bonus tribale vale +0,45 su
 * ogni carta di quel tipo, il mazzo usciva con 38 Umani su 63 magie -- fra cui
 * carte senza alcun rapporto col suo piano -- mentre quelle che accendono
 * davvero la sua abilita' (pescare la seconda carta ogni turno) restavano a
 * 0,03 di sinergia, fuori dalle prime cento del pool.
 *
 * Il taglio e' pigro apposta: si ferma al primo "token". "Create X 1/1 Goblin
 * tokens, where X is the number of Goblins you control" perde la creazione
 * della pedina e conserva "the number of Goblins you control", che e' un vero
 * pagamento tribale. Sparisce solo la tribu' che non aveva altra prova.
 */
const TOKEN_CLAUSE = /\bcreates?\b[^.;]*?\btokens?\b/gi;

/** Tema tribale del comandante: il tipo di creatura che il suo testo richiede. */
export function tribeOf(cmd: Card): string | null {
  const own = creatureTypes(cmd);
  // Il nome della carta nel suo stesso testo non dichiara un tema tribale.
  // "When Spiders-Man enters" faceva scattare il bonus Spider perche'
  // tribeRegex accetta correttamente anche il plurale "Spiders".
  const selfName = cmd.n.split(' // ')[0].split(',')[0].trim();
  const escapedName = selfName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const text = selfName ? cmd.x.replace(new RegExp(escapedName, 'gi'), ' ') : cmd.x;
  const senzaPedine = text.replace(TOKEN_CLAUSE, ' ');
  // "altri Goblin che controlli", "Elfi che controlli": il tipo compare nel testo.
  for (const t of own) {
    if (tribeRegex(t).test(senzaPedine)) return t;
  }
  // Comandanti che nominano una tribu' diversa dalla propria.
  //
  // La parola chiave va accettata con o senza maiuscola (a inizio frase e'
  // "Other Goblins...", altrove "other Goblins..."), ma il tipo catturato NO:
  // in Magic i tipi di creatura sono sempre capitalizzati nel testo, mentre i
  // sostantivi generici no. E' quella maiuscola a distinguere "other Goblins"
  // da "all of" o "each creature" - senza il vincolo la funzione restituiva
  // tribu' inesistenti come "Of" o "Creature".
  const m = /\b(?:[Ee]ach|[Oo]ther|[Aa]nother|[Aa]ll)\s+([A-Z][a-z]+)\b/.exec(text);
  if (!m) return null;

  // creatureTypes() restituisce il singolare: i due devono combaciare.
  const word = m[1];
  const singular = word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word;
  return NOT_A_TRIBE.has(singular) ? null : singular;
}

/**
 * Parole capitalizzate a inizio frase che non sono tipi di creatura. Senza
 * questa lista "Creature", "Player" e simili passerebbero il filtro.
 */
const NOT_A_TRIBE = new Set([
  'Creature', 'Permanent', 'Player', 'Opponent', 'Card', 'Spell', 'Land',
  'Token', 'Artifact', 'Enchantment', 'Instant', 'Sorcery', 'Planeswalker',
  'Battle', 'Counter', 'Turn', 'Combat', 'Attacking', 'Blocking', 'Other',
  'Time', 'Damage', 'Color', 'Type', 'Copy', 'Target',
  // Sottotipi di NON creatura. Sono capitalizzati come i tipi di creatura e
  // passavano il filtro: "Uril gets +2/+2 for each Aura attached to it"
  // dichiarava una tribu' "Aura", che non esiste. L'effetto non era teorico
  // -- il comandante Voltron per antonomasia veniva presentato come tribale.
  'Aura', 'Equipment', 'Vehicle', 'Saga', 'Curse', 'Shrine', 'Rune', 'Class',
  'Room', 'Attraction', 'Contraption', 'Fortification', 'Background', 'Case',
  'Food', 'Treasure', 'Clue', 'Blood', 'Map', 'Powerstone', 'Gate', 'Lair',
  'Desert', 'Sphere', 'Mine', 'Tower', 'Trap', 'Arcane', 'Adventure', 'Omen',
  // Sostantivi generici che compaiono capitalizzati a inizio frase.
  'Ability', 'Effect', 'Game', 'Life', 'Mana', 'Step', 'Phase', 'Upkeep',
  'Attack', 'Block', 'Draw', 'Hand', 'Library', 'Graveyard', 'Exile',
]);

/**
 * Ponte fra quello che il comandante aspetta e le carte che lo fanno accadere.
 *
 * Il coseno sui tag premia i tag *condivisi*, e questo basta finche' due carte
 * parlano della stessa cosa con le stesse parole. Non basta per un comandante
 * che dice "quando peschi la seconda carta ogni turno": il suo tag e'
 * `second-draw-matters`, quello delle carte che pescano e' `curiosity` o
 * `repeatable-pure-draw`, e fra i due l'indice non vede alcun rapporto.
 * Su Principe Imrahil il Bello questo lasciava SP//dr al 71esimo posto del pool
 * e Biorganic Carapace al 93esimo: due carte che accendono la sua abilita' a
 * ogni colpo andato a segno.
 *
 * La tabella e' volutamente corta e verificata a mano: ogni voce sbagliata
 * gonfia un mazzo intero. Si allunga aggiungendo righe, non cambiando codice.
 */
const PAYOFF_ENABLERS: Record<string, string[]> = {
  'second-draw-matters': ['repeatable-pure-draw', 'curiosity', 'curiosity-like', 'draw-engine'],
  'draw-matters': ['repeatable-pure-draw', 'curiosity', 'curiosity-like', 'draw-engine'],
};

/**
 * Quanto vale accendere l'abilita' del comandante.
 *
 * Sotto al bonus tribale (0,45) perche' la tribu' e' una dichiarazione
 * esplicita e questo un rapporto dedotto, e sotto anche a quanto valeva nella
 * prima stesura (0,35): con quel valore il bonus dominava la selezione e il
 * mazzo di Imrahil usciva con 24 carte di pescata su una quota di 10. Deve
 * bastare a far salire una carta di nicchia sopra la sinergia coseno tipica
 * (0,03-0,15), non a farle vincere ogni confronto.
 *
 * Vale la pena ricordare *perche'* il troppo qui e' sbagliato e non solo
 * eccessivo: Imrahil paga sulla **seconda** carta pescata ogni turno, una volta
 * sola. Assicurarsi quella seconda pescata vale molto; la quinta dello stesso
 * turno non vale niente.
 *
 * Il freno vero non e' questo numero ma `ROLE_SURPLUS_SLACK` in `build.ts`, che
 * fa pagare il ruolo gonfiato: con quel tetto in funzione il bonus puo' restare
 * abbastanza alto da portare una carta di nicchia in zona mazzo (0,28 mette
 * SP//dr 24esima e Biorganic Carapace 29esima su 405) senza rigonfiare la
 * pescata, che resta a 16 carte contro le 24 di prima.
 */
const ENABLER_BONUS = 0.28;
// Abbastanza per includere un nucleo preparato senza riempire tutti gli slot:
// sul backup reale di Codie 0,55 ne prendeva 23/23, 0,37 ne prende 10/23.
const PREPARED_SPELL_BONUS = 0.37;

/** Una carta con un lato magia che la sua creatura puo' lanciare da preparata. */
export function hasPreparedSpell(c: Card): boolean {
  const [front, back] = c.t.split(' // ');
  return !!back && /\bCreature\b/.test(front)
    && /\b(?:Instant|Sorcery)\b/.test(back)
    && /\bprepared\b/i.test(c.x);
}

export interface SynergyCtx {
  tags: TagIndex;
  commander: Card;
  tribe: string | null;
  /** Tag che accendono l'abilita' del comandante. Vuoto per la maggior parte. */
  enablers: Set<string>;
  /** Il comandante produce pedine creatura artefatto: conta anche chi le rimpiazza o ne crea altre. */
  artifactCreatureTokens: boolean;
  /** Il comandante ricompensa il lancio di magie preparate. */
  preparedSpellPayoff: boolean;
  /** Il comandante premia esplicitamente creature equipaggiate o abilita' di equipaggiare. */
  equipmentPayoff: boolean;
}

export function synergyCtx(tags: TagIndex, commander: Card): SynergyCtx {
  const enablers = new Set<string>();
  for (const slug of tags.slugs(commander.o)) {
    for (const e of PAYOFF_ENABLERS[slug] ?? []) enablers.add(e);
  }
  const artifactCreatureTokens = /\bcreat(?:e|es)\b[^.;]*\bartifact creature tokens?\b/i.test(commander.x);
  const preparedSpellPayoff = /\b(?:cast|copy) (?:a |the |that )?prepared spell\b/i.test(commander.x);
  const equipmentPayoff = /\b(?:equipped|equip abilities|Equipment)\b/i.test(commander.x);
  return { tags, commander, tribe: tribeOf(commander), enablers, artifactCreatureTokens, preparedSpellPayoff, equipmentPayoff };
}

/**
 * Quanto una carta "vuole stare" con questo comandante, 0..1 circa.
 * Due segnali indipendenti: temi condivisi (coseno sui tag IDF) e appartenenza
 * alla tribu' del comandante, che i tag da soli spesso non catturano.
 */
export function synergy(ctx: SynergyCtx, c: Card): number {
  let s = ctx.tags.similarity(ctx.commander.o, c.o);

  if (ctx.tribe) {
    const types = creatureTypes(c);
    if (types.includes(ctx.tribe)) s += 0.45;
    // Anche le non-creature che nominano la tribu' (lord, terre tribali...).
    else if (tribeRegex(ctx.tribe).test(c.x)) s += 0.35;
  }

  if (ctx.enablers.size && ctx.tags.slugs(c.o).some((slug) => ctx.enablers.has(slug))) {
    s += ENABLER_BONUS;
  }
  // I tag delle creature con un lato magia preparata descrivono spesso il
  // loro effetto (surveil, pedine, danni), non il fatto che quel lato possa
  // essere lanciato. Codie altrimenti sceglieva zero magie preparate su 23
  // possedute e premiava invece chi le prepara senza averne bersagli.
  if (ctx.preparedSpellPayoff && hasPreparedSpell(c)) s += PREPARED_SPELL_BONUS;
  if (ctx.equipmentPayoff && /\bEquipment\b/.test(c.t.split(' // ')[0])) s += 0.10;
  if (ctx.artifactCreatureTokens) {
    // Un effetto di sostituzione come quello di Visitatore Draconico non
    // condivide tag con il generatore: il coseno da solo gli assegna zero.
    // Richiediamo il testo effettivo, per non premiare ogni generico "token-replacer".
    if (/\bartifact tokens? would be created under your control\b/i.test(c.x)
      && /\bcreat(?:e|ed)\b[^.;]*\bDragon creature tokens?\b[^.;]*\binstead\b/i.test(c.x)) {
      s += 0.65;
    } else if (ctx.tags.has(c.o, 'repeatable-artifact-tokens')
      && /\bThopter artifact creature tokens?\b/i.test(c.x)) {
      s += 0.35;
    } else if (/\bcreat(?:e|es)\b[^.;]*\bThopter artifact creature tokens?\b/i.test(c.x)) {
      s += 0.25;
    }
  }
  return Math.min(1, s);
}

/** Punteggio di una carta per questo mazzo, senza tener conto dei ruoli. */
export function cardScore(ctx: SynergyCtx, c: Card): number {
  return 0.55 * quality(c) + 0.45 * synergy(ctx, c);
}
