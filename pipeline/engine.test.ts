// Suite di test per il motore di costruzione mazzi Commander.
// Uso: node --experimental-strip-types pipeline/engine.test.ts   (dalla radice del progetto)
//
// Obiettivo del compito: TROVARE bug, non correggerli. Nessun file sotto
// app/src/engine/ viene toccato da questo script.

import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { Card } from '../app/src/types.ts';
import { COLORS } from '../app/src/types.ts';
import { TagIndex, ROLE_TAGS } from '../app/src/engine/tagindex.ts';
import { tribeOf, synergy, synergyCtx, type SynergyCtx } from '../app/src/engine/score.ts';
import {
  rankCommanders, poolFor, isCommander, type OwnedCard,
} from '../app/src/engine/commander.ts';
import {
  buildCommanderDeck, deckTotal, roleTargetFor, ROLE_TARGET, type BuiltDeck,
} from '../app/src/engine/build.ts';

/** Bit del blu nella maschera identita', come in COLOR_BIT di types.ts. */
const COLOR_BIT_U = 2;

// ---------------------------------------------------------------------------
// piccolo runner: niente framework, solo conteggio pass/fail e log leggibile.
// ---------------------------------------------------------------------------
let pass = 0, fail = 0;
const failures: string[] = [];

function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    pass++;
    console.log(`  OK   ${name}`);
  } else {
    fail++;
    const msg = `  FAIL ${name}${detail ? ' -- ' + detail : ''}`;
    console.log(msg);
    failures.push(`${name}${detail ? ' -- ' + detail : ''}`);
  }
}

function section(title: string) {
  console.log(`\n=== ${title} ===`);
}

// ---------------------------------------------------------------------------
// dati reali
// ---------------------------------------------------------------------------
const { cards }: { cards: Card[] } = JSON.parse(gunzipSync(readFileSync('data/build/cards.json.gz')).toString());
const { tags, byCard } = JSON.parse(gunzipSync(readFileSync('data/build/tags.json.gz')).toString());
const tagIndex = new TagIndex(tags, byCard);

console.log(`carte caricate: ${cards.length.toLocaleString()}, tag: ${tags.length.toLocaleString()}`);

const COMMANDER_BIT = 1;
const byId = new Map(cards.map((c) => [c.o, c]));

function toOwned(list: Card[]): OwnedCard[] {
  return list.map((c) => ({ card: c, qty: 1 }));
}

function sample<T>(arr: T[], n: number, rng: () => number): T[] {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.min(n, copy.length));
}

// PRNG deterministico (mulberry32) cosi' i test sono ripetibili fra esecuzioni.
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const legalCommanders = cards.filter(isCommander);
console.log(`comandanti legali nell'indice: ${legalCommanders.length.toLocaleString()}`);

// =============================================================================
// 1) Slug vivi in ROLE_TAGS (invariante 11)
// =============================================================================
section('1. Slug vivi in ROLE_TAGS');
{
  const slugToId = new Map<string, number>(tags.map((t: any, i: number) => [t.s, i]));
  const df = new Array(tags.length).fill(0);
  for (const list of Object.values(byCard) as number[][]) for (const i of list) df[i]++;

  const dead: string[] = [];
  const zeroUsage: string[] = [];
  for (const [role, slugs] of Object.entries(ROLE_TAGS)) {
    for (const s of slugs) {
      const id = slugToId.get(s);
      if (id === undefined) dead.push(`${role}:${s}`);
      else if (!df[id]) zeroUsage.push(`${role}:${s}`);
    }
  }
  check('nessuno slug assente dalla definizione dei tag', dead.length === 0,
    dead.length ? `mancanti: ${dead.join(', ')}` : undefined);
  check('nessuno slug con zero carte taggate', zeroUsage.length === 0,
    zeroUsage.length ? `mai usati: ${zeroUsage.join(', ')}` : undefined);
}

// =============================================================================
// 2) similarity() - proprieta' del coseno (invariante 12)
// =============================================================================
section('2. similarity()');
{
  const tagged = cards.filter((c) => (byCard[c.o]?.length || 0) > 0);
  const rng = mulberry32(1);
  const probe = sample(tagged, 200, rng);

  let selfOk = true, selfDetail = '';
  for (const c of probe) {
    const s = tagIndex.similarity(c.o, c.o);
    if (Math.abs(s - 1) > 1e-9) { selfOk = false; selfDetail = `${c.n}: similarity(x,x)=${s}`; break; }
  }
  check('similarity(x,x) ~= 1 per carte taggate', selfOk, selfDetail);

  // due carte senza tag in comune -> 0. Cerchiamo una coppia con insiemi di tag disgiunti.
  let disjointPair: [Card, Card] | null = null;
  outer:
  for (let i = 0; i < probe.length && !disjointPair; i++) {
    const A = new Set(byCard[probe[i].o] || []);
    for (let j = i + 1; j < probe.length; j++) {
      const B = byCard[probe[j].o] || [];
      if (B.length && !B.some((x: number) => A.has(x))) { disjointPair = [probe[i], probe[j]]; break outer; }
    }
  }
  if (disjointPair) {
    const s = tagIndex.similarity(disjointPair[0].o, disjointPair[1].o);
    check('similarity ~= 0 per carte senza tag in comune', Math.abs(s) < 1e-9,
      `${disjointPair[0].n} vs ${disjointPair[1].n}: similarity=${s}`);
  } else {
    check('similarity ~= 0 per carte senza tag in comune', true, '(nessuna coppia disgiunta trovata nel campione, salto)');
  }

  // range [0,1] e niente NaN su un campione ampio di coppie casuali.
  let outOfRange = 0, nanCount = 0;
  const pairs = sample(tagged, 400, mulberry32(2));
  for (let i = 0; i < pairs.length - 1; i++) {
    const s = tagIndex.similarity(pairs[i].o, pairs[i + 1].o);
    if (Number.isNaN(s)) nanCount++;
    else if (s < 0 || s > 1 + 1e-9) outOfRange++;
  }
  check('nessun NaN su 399 coppie casuali', nanCount === 0, `NaN trovati: ${nanCount}`);
  check('nessun valore fuori [0,1] su 399 coppie casuali', outOfRange === 0, `fuori range: ${outOfRange}`);
}

// =============================================================================
// 3) BUG: tribeOf() / synergy() - i regex con \b dentro template literal
// =============================================================================
section('3. tribeOf() / synergy(): word-boundary rotto');
{
  // Riproduzione minima: comandante Goblin, testo "Other Goblins you control..."
  // (frase tipica di Magic: maiuscola a inizio frase, plurale).
  const cmd: Card = {
    o: 'TEST-CMD-GOBLIN', n: 'Test Goblin Lord', s: 'aaaaa',
    m: '{2}{R}{R}', v: 4, t: 'Legendary Creature — Goblin',
    x: 'Other Goblins you control get +1/+1.',
    c: 8, i: 8, l: 1, r: 3,
  };
  const tribe = tribeOf(cmd);
  check(
    'tribeOf riconosce "Other Goblins you control..." come tribu\' Goblin',
    tribe === 'Goblin',
    `atteso "Goblin", ottenuto ${JSON.stringify(tribe)} ` +
    `(score.ts: new RegExp(\`\\b\${t}s?\\b\`) dentro un template literal converte \\b in un carattere ` +
    `di backspace \\u0008 invece del metacarattere regex "confine di parola" - la regex non puo' mai ` +
    `matchare testo reale. La regex di fallback a riga 26 di score.ts non ha il flag 'i', quindi fallisce ` +
    `comunque su "Other" maiuscolo a inizio frase, e cattura il plurale "Goblins" invece di "Goblin" ` +
    `per via della "s?" opzionale dopo un [a-z]+ greedy).`,
  );

  // Variante con testo minuscolo e "creatures" per isolare il secondo problema
  // (manca il flag 'i'): anche qui il fallback regex a riga 26 usa /i solo se combinato
  // correttamente. Verifichiamo che l'unico modo in cui la libreria trova qualcosa
  // e' quando la frase non inizia con maiuscola.
  const cmd2: Card = { ...cmd, x: 'other Goblin creatures you control get +1/+1 and haste.' };
  const tribe2 = tribeOf(cmd2);
  check(
    'tribeOf funziona SOLO se la frase non comincia con maiuscola (dimostra il bug del flag mancante)',
    tribe2 === 'Goblin',
    `ottenuto ${JSON.stringify(tribe2)} con testo minuscolo, ma con maiuscola (caso reale delle carte) fallisce`,
  );

  // synergy(): bonus tribale per non-creature che nominano la tribu' (score.ts riga 52).
  const ctx: SynergyCtx = { tags: tagIndex, commander: cmd, tribe: 'Goblin', enablers: new Set(), artifactCreatureTokens: false, preparedSpellPayoff: false, equipmentPayoff: false };
  const nonCreatureTribal: Card = {
    o: 'TEST-ANTHEM', n: 'Test Goblin Anthem', s: 'bbbbb',
    m: '{1}{R}', v: 2, t: 'Enchantment',
    x: 'Other Goblins you control get +1/+1.',
    c: 8, i: 8, l: 1, r: 1,
  };
  const s = synergy(ctx, nonCreatureTribal);
  const withoutTags = tagIndex.similarity(cmd.o, nonCreatureTribal.o); // 0, nessuno dei due ha tag
  check(
    'synergy() aggiunge il bonus tribale (+0.35) a una non-creatura che nomina la tribu\'',
    s >= withoutTags + 0.35 - 1e-9,
    `atteso >= ${(withoutTags + 0.35).toFixed(3)}, ottenuto ${s.toFixed(3)} ` +
    `(score.ts riga 52: stessa causa, new RegExp(\`\\b...\\b\`) dentro template literal -> mai match)`,
  );
}

// =============================================================================
// 4) BUG: arrotondamento delle terre base con comandanti multicolore sbilanciati
// =============================================================================
section('4. BUG: basics - arrotondamento con pip sbilanciati (3+ colori)');
{
  // Comandante a 5 colori, nessun tag (TagIndex vuoto: i ruoli/sinergie non
  // influenzano questo test, solo la logica di costruzione delle terre base).
  const emptyTags = new TagIndex([], {});
  const commander: Card = {
    o: 'TEST-CMD-5C', n: 'Test 5-Color Commander', s: 'ccccc',
    m: '{W}{U}{B}{R}{G}', v: 5, t: 'Legendary Creature — Human',
    x: '', c: 31, i: 31, l: 1, r: 3,
  };

  // 60 magie, tutte v=5 (cosi' avgMv resta fissa a 5 -> landTarget(5) = 39,
  // il massimo consentito), 15 per ciascuno dei colori W/U/B/R e G=0 pip:
  // il rapporto di need e' esattamente 1/4 per W,U,B,R.
  const spells: Card[] = [];
  const colorGroups: [string, string][] = [['W', 'Plains-ish'], ['U', 'Island-ish'], ['B', 'Swamp-ish'], ['R', 'Mountain-ish']];
  let idx = 0;
  for (const [col] of colorGroups) {
    for (let k = 0; k < 15; k++) {
      spells.push({
        o: `TEST-SPELL-${idx}`, n: `Test Spell ${idx}`, s: 'ddddd',
        m: `{4}{${col}}`, v: 5, t: 'Sorcery', x: '',
        c: 1, i: 1 << COLORS.indexOf(col as any), l: 1, r: 0,
      });
      idx++;
    }
  }
  // 29 terre non base (colorless nella maschera, cosi' passano il filtro identita').
  const lands: Card[] = [];
  for (let k = 0; k < 29; k++) {
    lands.push({
      o: `TEST-LAND-${k}`, n: `Test Land ${k}`, s: 'eeeee',
      m: '', v: 0, t: 'Land', x: '', c: 0, i: 0, l: 1, r: 0,
    });
  }

  const owned = toOwned([commander, ...spells, ...lands]);
  const deck = buildCommanderDeck(owned, commander, emptyTags, { assumeBasics: true });

  const landTotal = deck.lands.length + deck.basics.reduce((a, b) => a + b.count, 0);
  const total = deckTotal(deck);

  console.log(`    spells scelti: ${deck.spells.length}, lands: ${deck.lands.length}, ` +
    `basics: ${JSON.stringify(deck.basics)}, landTotal: ${landTotal}, deckTotal: ${total}`);

  check(
    'deckTotal === 100 anche con pip sbilanciati su 5 colori',
    total === 100,
    `atteso 100, ottenuto ${total}. build.ts righe 203-214: quando i colori "non ultimi" nell'ordine ` +
    `W,U,B,R,G arrotondano ciascuno per eccesso, la loro somma puo' superare basicSlots; il colore ` +
    `restante ("l'ultimo assorbe gli arrotondamenti") finisce negativo e viene scartato (if (n > 0)) ` +
    `invece di essere sottratto agli altri, quindi il totale delle basics supera basicSlots invece di ` +
    `eguagliarlo esattamente.`,
  );
  check(
    'conteggio terre tra 33 e 39 anche con pip sbilanciati',
    landTotal >= 33 && landTotal <= 39,
    `atteso in [33,39], ottenuto ${landTotal} (lands=${deck.lands.length} + basics=${landTotal - deck.lands.length})`,
  );
  check(
    'nessun conteggio di basics negativo o assurdo',
    deck.basics.every((b) => b.count > 0 && b.count < 39),
    `basics: ${JSON.stringify(deck.basics)}`,
  );
}

// =============================================================================
// 4b) BUG: landSlots/spellSlots ricalcolati dopo la ricerca locale ma "chosen"
//     non viene mai riempito di nuovo se il nuovo target e' piu' alto.
// =============================================================================
section('4b. BUG: landSlots ricalcolato dopo la ricerca locale, "chosen" mai riempito di nuovo');
{
  // Un solo ruolo popolato (ramp) con 10 carte costose (mv 7) che soddisfano
  // esattamente ROLE_TARGET.ramp = 10: sono le uniche scelte nella prima fase
  // di riempimento per ruolo, quindi "provisional" (build.ts riga 133-135) e'
  // calcolato SOLO su queste 10 carte costose -> avgMv provvisorio = 7 ->
  // landTarget(7) satura al massimo 39 -> spellSlots provvisorio = 60.
  // Il resto del mazzo si riempie con 50 carte da {R}, mv 1: la media finale
  // vera e' molto piu' bassa (2.0) -> landTarget(2.0) = 34 -> spellSlots finale
  // dovrebbe essere 65, ma "chosen" e' rimasto fermo a 60 (build.ts riga 189
  // fa solo `while (chosen.length > spellSlots) pop()`, non aggiunge mai carte
  // se il nuovo target e' PIU' ALTO del vecchio).
  const tagsDef = [{ s: 'ramp', d: 'ramp' }];
  const byCardSynth: Record<string, number[]> = {};
  const commander: Card = {
    o: 'TEST-CMD-RECONCILE', n: 'Test Reconcile Commander', s: 'zzzzz',
    m: '{3}{R}', v: 4, t: 'Legendary Creature — Human', x: '',
    c: 8, i: 8, l: 1, r: 3,
  };
  const rampCards: Card[] = [];
  for (let i = 0; i < 10; i++) {
    const o = `TEST-RAMP-${i}`;
    rampCards.push({ o, n: `Test Ramp ${i}`, s: 'aaaaa', m: '{6}{R}', v: 7, t: 'Sorcery', x: '', c: 8, i: 8, l: 1, r: 0 });
    byCardSynth[o] = [0]; // tag "ramp"
  }
  const filler: Card[] = [];
  for (let i = 0; i < 80; i++) {
    filler.push({ o: `TEST-FILL-${i}`, n: `Test Filler ${i}`, s: 'bbbbb', m: '{R}', v: 1, t: 'Creature — Human', x: '', c: 8, i: 8, l: 1, r: 0 });
  }
  const lands: Card[] = [];
  for (let i = 0; i < 40; i++) {
    lands.push({ o: `TEST-LAND-${i}`, n: `Test Land ${i}`, s: 'ccccc', m: '', v: 0, t: 'Land', x: '', c: 0, i: 0, l: 1, r: 0 });
  }
  const localTags = new TagIndex(tagsDef, byCardSynth);
  const owned = toOwned([commander, ...rampCards, ...filler, ...lands]);
  const deck = buildCommanderDeck(owned, commander, localTags, { assumeBasics: true });
  const total = deckTotal(deck);
  const landTargetFn = (avgMv: number) => Math.round(Math.max(33, Math.min(39, 30 + avgMv * 1.9)));
  const finalLandSlots = landTargetFn(deck.avgMv);
  const expectedSpellSlots = 100 - 1 - finalLandSlots;

  console.log(`    spells=${deck.spells.length} (atteso ${expectedSpellSlots}), lands=${deck.lands.length}, ` +
    `avgMv finale=${deck.avgMv}, landSlots finale inferito=${finalLandSlots}, deckTotal=${total}`);

  check(
    'deckTotal === 100 quando l\'avgMv finale scende molto rispetto alla stima provvisoria',
    total === 100,
    `atteso 100, ottenuto ${total}. build.ts righe 131-137: "provisional" e landSlots/spellSlots sono ` +
    `stimati SOLO sulle carte scelte per ruolo (qui 10 carte a mv 7, prima che vengano aggiunte le carte ` +
    `di riempimento economiche); a riga 186-189 landSlots/spellSlots vengono ricalcolati con l'avgMv reale ` +
    `del mazzo finale (qui 2.0, molto piu' basso), ma il codice fa solo ` +
    `\`while (chosen.length > spellSlots) chosen.pop()\`: se il NUOVO spellSlots e' piu' alto del vecchio ` +
    `(qui 65 contro 60) non viene mai aggiunta la carta mancante, e il mazzo resta corto (qui di 5 carte, ` +
    `spells=${deck.spells.length} invece di ${expectedSpellSlots}).`,
  );
}

// =============================================================================
// 4c) BUG: comandante incolore non ha un basic "Wastes" di riserva
// =============================================================================
section('4c. BUG: nessuna terra base di riserva per comandanti incolori (manca Wastes)');
{
  const emptyTags = new TagIndex([], {});
  const commander: Card = {
    o: 'TEST-CMD-COLORLESS', n: 'Test Colorless Commander', s: 'zzzzz',
    m: '{5}', v: 5, t: 'Legendary Creature — Eldrazi', x: '',
    c: 0, i: 0, l: 1, r: 3,
  };
  // Solo 8 terre non base nella collezione, ma 70 magie incolori disponibili:
  // il pool di MAGIE non e' il collo di bottiglia, lo e' solo quello delle terre.
  // Per un comandante colorato, in questa stessa situazione, le terre base
  // (Plains/Island/...) coprirebbero il buco. Per un comandante incolore non
  // esiste alcuna base equivalente (niente "Wastes" in BASIC_FOR).
  const lands: Card[] = [];
  for (let i = 0; i < 8; i++) {
    lands.push({ o: `TEST-CLAND-${i}`, n: `Test Colorless Land ${i}`, s: 'ccccc', m: '', v: 0, t: 'Land', x: '', c: 0, i: 0, l: 1, r: 0 });
  }
  const spells: Card[] = [];
  for (let i = 0; i < 70; i++) {
    spells.push({ o: `TEST-CART-${i}`, n: `Test Artifact ${i}`, s: 'dddddd', m: '{3}', v: 3, t: 'Artifact', x: '', c: 0, i: 0, l: 1, r: 0 });
  }
  const owned = toOwned([commander, ...lands, ...spells]);
  const deck = buildCommanderDeck(owned, commander, emptyTags, { assumeBasics: true });
  const landTotal = deck.lands.length + deck.basics.reduce((a, b) => a + b.count, 0);
  const total = deckTotal(deck);

  console.log(`    spells=${deck.spells.length} (70 disponibili), lands=${deck.lands.length} (8 disponibili), ` +
    `basics=${JSON.stringify(deck.basics)}, landTotal=${landTotal}, deckTotal=${total}`);

  check(
    'un comandante incolore con poche terre non-base ma tante magie disponibili arriva comunque a 100',
    total === 100,
    `atteso 100, ottenuto ${total}. build.ts riga 23-25: BASIC_FOR non ha una voce per l'incolore ` +
    `("Wastes" esiste come terra base in Magic ma non e' mai generata); riga 200, \`identity\` per un ` +
    `comandante con i=0 e' un array vuoto, quindi il forEach di riga 206 non produce mai alcuna basic. ` +
    `Un comandante colorato nella stessa situazione (poche terre non-base, tante magie) raggiungerebbe 100 ` +
    `grazie alle basi Plains/Island/...; un comandante incolore resta bloccato a landTotal=${landTotal} ` +
    `anche se il pool di magie non e' affatto il collo di bottiglia.`,
  );
}

// =============================================================================
// 5) BUG potenziale: dedup delle terre in poolFor/lands (righe di scelta lands)
// =============================================================================
section('5. Singleton: righe duplicate nella collezione per la stessa terra');
{
  const emptyTags = new TagIndex([], {});
  const commander: Card = {
    o: 'TEST-CMD-MONOR', n: 'Test Mono Red Commander', s: 'fffff',
    m: '{2}{R}{R}', v: 4, t: 'Legendary Creature — Human', x: '',
    c: 8, i: 8, l: 1, r: 3,
  };
  const dupLand: Card = {
    o: 'TEST-DUP-LAND', n: 'Test Duplicated Land', s: 'ggggg',
    m: '', v: 0, t: 'Land', x: '', c: 0, i: 0, l: 1, r: 0,
  };
  // owned contiene DUE righe per la stessa terra (o=='TEST-DUP-LAND'), come puo'
  // capitare se il chiamante passa dati non pre-deduplicati per oracle_id
  // (l'engine accetta OwnedCard[] generico e non lo garantisce da solo).
  const filler: Card[] = [];
  for (let k = 0; k < 40; k++) {
    filler.push({
      o: `TEST-FILLER-${k}`, n: `Test Filler ${k}`, s: 'hhhhh',
      m: '{1}{R}', v: 2, t: 'Creature — Human', x: '',
      c: 8, i: 8, l: 1, r: 0,
    });
  }
  const owned: OwnedCard[] = [
    { card: commander, qty: 1 },
    { card: dupLand, qty: 1 },
    { card: dupLand, qty: 1 }, // stessa oracle_id, seconda riga
    ...toOwned(filler),
  ];
  const deck = buildCommanderDeck(owned, commander, emptyTags, { assumeBasics: true });
  const landIds = deck.lands.map((l) => l.o);
  const dupCount = landIds.filter((o) => o === 'TEST-DUP-LAND').length;
  check(
    'nessuna terra non-base ripetuta in lands anche se la collezione ha righe duplicate',
    dupCount <= 1,
    `"TEST-DUP-LAND" compare ${dupCount} volte in deck.lands ` +
    `(commander.ts poolFor() a righe 36-45 non deduplica per oracle_id, e build.ts riga 191 ` +
    `\`poolLands.slice(0, ...)\` copia quella lista cosi' com'e'; le magie sono protette dal Set ` +
    `\`taken\` in build.ts ma le terre no)`,
  );
}

// =============================================================================
// helper di validazione generico per un mazzo costruito
// =============================================================================
function validateDeck(deck: BuiltDeck, label: string) {
  const total = deckTotal(deck);
  check(`[${label}] deckTotal === 100`, total === 100, `ottenuto ${total}`);

  const allNonBasic = [...deck.spells, ...deck.lands];
  const ids = allNonBasic.map((c) => c.o);
  const dupSet = new Set<string>();
  const seen = new Set<string>();
  for (const o of ids) { if (seen.has(o)) dupSet.add(o); seen.add(o); }
  check(`[${label}] nessun oracle_id duplicato fra spells+lands`, dupSet.size === 0,
    `duplicati: ${[...dupSet].join(', ')}`);

  const commanderInMain = allNonBasic.some((c) => c.o === deck.commander.o);
  check(`[${label}] il comandante non compare fra le 99`, !commanderInMain);

  const badIdentity = allNonBasic.filter((c) => (c.i & ~deck.commander.i) !== 0);
  check(`[${label}] identita' di colore rispettata da tutte le carte`, badIdentity.length === 0,
    badIdentity.length ? `fuori identita': ${badIdentity.map((c) => c.n).join(', ')}` : undefined);

  const illegal = allNonBasic.filter((c) => (c.l & COMMANDER_BIT) === 0);
  check(`[${label}] tutte le carte sono legali in Commander`, illegal.length === 0,
    illegal.length ? `illegali: ${illegal.map((c) => c.n).join(', ')}` : undefined);

  const basicLandRe = (c: Card) => /Basic/.test(c.t) && /Land/.test(c.t);
  const basicsInMain = allNonBasic.filter(basicLandRe);
  check(`[${label}] nessuna terra base in spells/lands`, basicsInMain.length === 0,
    basicsInMain.length ? `trovate: ${basicsInMain.map((c) => c.n).join(', ')}` : undefined);

  const landTotal = deck.lands.length + deck.basics.reduce((a, b) => a + b.count, 0);
  // Le 100 carte sono una regola del formato, [33,39] terre solo una buona
  // pratica. Quando la collezione non ha abbastanza magie legali il builder
  // completa con basi e lo dichiara: in quel caso il limite alto non si applica.
  const shortOnSpells = deck.notes.some((n) => n.startsWith('magie insufficienti'));
  check(`[${label}] conteggio terre in [33,39]`,
    landTotal >= 33 && (landTotal <= 39 || shortOnSpells),
    `ottenuto ${landTotal}${shortOnSpells ? ' (pool di magie insufficiente, dichiarato nelle note)' : ''}`);

  const badBasics = deck.basics.filter((b) => b.count <= 0 || !Number.isFinite(b.count));
  check(`[${label}] nessun basic con count <= 0 o non finito`, badBasics.length === 0,
    badBasics.length ? JSON.stringify(badBasics) : undefined);
}

// =============================================================================
// 6) Invarianti su collezioni reali campionate, per identita' di colore diverse
// =============================================================================
section('6. Invarianti su collezioni reali (mono / bi / tri / 5 colori / incolore)');

function findCommanderWithIdentityShape(pred: (i: number) => boolean, excludeIds: Set<string>): Card | null {
  return legalCommanders.find((c) => pred(c.i) && !excludeIds.has(c.o)) || null;
}
function popcount(n: number) { let c = 0; while (n) { c += n & 1; n >>>= 1; } return c; }

const usedCommanderIds = new Set<string>();
const shapeCases: { label: string; pred: (i: number) => boolean }[] = [
  { label: 'mono-colore', pred: (i) => popcount(i) === 1 },
  { label: 'bicolore', pred: (i) => popcount(i) === 2 },
  { label: 'tricolore', pred: (i) => popcount(i) === 3 },
  { label: '5 colori', pred: (i) => popcount(i) === 5 },
  { label: 'incolore', pred: (i) => i === 0 },
];

for (const { label, pred } of shapeCases) {
  const cmd = findCommanderWithIdentityShape(pred, usedCommanderIds);
  if (!cmd) { check(`[${label}] trovato un comandante di esempio`, false, 'nessun candidato nell\'indice'); continue; }
  usedCommanderIds.add(cmd.o);

  // Collezione ricca: 900 carte campionate a caso + il comandante stesso,
  // cosi' il pool nei suoi colori e' quasi certamente ampio.
  const rng = mulberry32(42 + popcount(cmd.i) * 7);
  const owned = toOwned([cmd, ...sample(cards, 900, rng)]);

  let deck: BuiltDeck;
  try {
    deck = buildCommanderDeck(owned, cmd, tagIndex, { assumeBasics: true });
  } catch (e: any) {
    check(`[${label}] buildCommanderDeck non va in crash (${cmd.n})`, false, String(e?.stack || e));
    continue;
  }
  check(`[${label}] buildCommanderDeck non va in crash (${cmd.n})`, true);
  validateDeck(deck, `${label}: ${cmd.n}`);

  if (label === 'incolore') {
    // L'attesa originale era `basics.length === 0`: codificava il bug come
    // comportamento corretto. Wastes e' una terra base legittima e un
    // comandante incolore deve poterla usare, altrimenti non arriva a 100.
    check(`[${label}] genera Wastes come terra base`,
      deck.basics.length > 0 && deck.basics.every((b) => b.name === 'Wastes'),
      `basics: ${JSON.stringify(deck.basics)}`);
  }
}

// =============================================================================
// 7) Campione ampio di collezioni casuali (invarianti 1-9 su tante istanze)
// =============================================================================
section('7. Campione ampio: molte collezioni casuali, molti comandanti');
{
  const N_TRIALS = 15;
  const rng = mulberry32(777);
  let ok = 0;
  for (let t = 0; t < N_TRIALS; t++) {
    const cmd = sample(legalCommanders, 1, rng)[0];
    if (!cmd) continue;
    const collSize = 150 + Math.floor(rng() * 700);
    const owned = toOwned([cmd, ...sample(cards, collSize, rng)]);
    let deck: BuiltDeck;
    try {
      deck = buildCommanderDeck(owned, cmd, tagIndex, { assumeBasics: true });
    } catch (e: any) {
      check(`trial ${t} (${cmd.n}, coll=${collSize}) non va in crash`, false, String(e?.stack || e));
      continue;
    }
    const total = deckTotal(deck);
    const allNonBasic = [...deck.spells, ...deck.lands];
    const dupSet = new Set<string>();
    const seen = new Set<string>();
    for (const c of allNonBasic) { if (seen.has(c.o)) dupSet.add(c.o); seen.add(c.o); }
    const badIdentity = allNonBasic.some((c) => (c.i & ~cmd.i) !== 0);
    const badBasics = deck.basics.some((b) => b.count <= 0);
    const landTotal = deck.lands.length + deck.basics.reduce((a, b) => a + b.count, 0);
    // Come in validateDeck: se il builder dichiara di aver completato con basi
    // per mancanza di magie legali, il limite alto sulle terre non si applica.
    const landsOk = landTotal >= 33
      && (landTotal <= 39 || deck.notes.some((n) => n.startsWith('magie insufficienti')));
    const good = total === 100 && dupSet.size === 0 && !badIdentity && !badBasics && landsOk;
    if (good) ok++;
    else {
      console.log(`    trial ${t}: cmd=${cmd.n} (i=${cmd.i}) coll=${collSize} total=${total} ` +
        `dup=${dupSet.size} badIdentity=${badIdentity} badBasics=${badBasics} landTotal=${landTotal}`);
    }
  }
  check(`tutte le ${N_TRIALS} collezioni campionate rispettano le invarianti 1/2/3/7/8`, ok === N_TRIALS,
    `${ok}/${N_TRIALS} passate (dettagli sopra)`);
}

// =============================================================================
// 8) Casi limite
// =============================================================================
section('8. Casi limite');
{
  // Collezione vuota.
  try {
    const opts = rankCommanders([], tagIndex, { assumeBasics: true });
    check('rankCommanders su collezione vuota non va in crash e ritorna []', Array.isArray(opts) && opts.length === 0,
      `ritornato: ${JSON.stringify(opts)}`);
  } catch (e: any) {
    check('rankCommanders su collezione vuota non va in crash', false, String(e?.stack || e));
  }

  // Collezione senza nessun comandante legale (solo terre e magie non leggendarie).
  const noCommanderPool = toOwned(cards.filter((c) => !isCommander(c)).slice(0, 200));
  try {
    const opts = rankCommanders(noCommanderPool, tagIndex, { assumeBasics: true });
    check('rankCommanders senza comandanti legali ritorna []', opts.length === 0,
      `ritornato ${opts.length} opzioni`);
  } catch (e: any) {
    check('rankCommanders senza comandanti legali non va in crash', false, String(e?.stack || e));
  }

  // Un solo comandante e 5 carte: pool insufficiente, non deve crashare.
  const rng = mulberry32(99);
  const cmd = sample(legalCommanders, 1, rng)[0];
  const tiny = toOwned([cmd, ...sample(cards.filter((c) => c.o !== cmd.o), 5, rng)]);
  try {
    const deck = buildCommanderDeck(tiny, cmd, tagIndex, { assumeBasics: true });
    check('buildCommanderDeck con pool insufficiente (5 carte) non va in crash', true);
    const total = deckTotal(deck);
    console.log(`    pool insufficiente: spells=${deck.spells.length} lands=${deck.lands.length} ` +
      `basics=${JSON.stringify(deck.basics)} total=${total}`);
    // Con pool cosi' piccolo NON e' possibile raggiungere 100 carte distinte:
    // verifichiamo solo che degradi in modo sensato (nessun negativo, nessun duplicato,
    // nessuna carta fuori identita'), non che il totale sia 100.
    const allNonBasic = [...deck.spells, ...deck.lands];
    const dupSet = new Set<string>();
    const seen = new Set<string>();
    for (const c of allNonBasic) { if (seen.has(c.o)) dupSet.add(c.o); seen.add(c.o); }
    check('pool insufficiente: nessun duplicato', dupSet.size === 0, `duplicati: ${[...dupSet]}`);
    check('pool insufficiente: nessuna carta fuori identita\'', allNonBasic.every((c) => (c.i & ~cmd.i) === 0));
    check('pool insufficiente: nessun basic negativo', deck.basics.every((b) => b.count > 0));
    if (total !== 100) {
      console.log(`    NOTA: total=${total} != 100, atteso perche' la collezione non ha 99 carte distinte nei ` +
        `colori del comandante (comportamento previsto per pool insufficiente, non un bug).`);
    }
  } catch (e: any) {
    check('buildCommanderDeck con pool insufficiente (5 carte) non va in crash', false, String(e?.stack || e));
  }
}

// =============================================================================
// 9) Determinismo
// =============================================================================
section('9. Determinismo (5 esecuzioni identiche)');
{
  const rng = mulberry32(2024);
  const cmd = sample(legalCommanders, 1, rng)[0];
  const owned = toOwned([cmd, ...sample(cards, 700, rng)]);

  const runs: string[] = [];
  for (let i = 0; i < 5; i++) {
    const deck = buildCommanderDeck(owned, cmd, tagIndex, { assumeBasics: true });
    const fingerprint = JSON.stringify({
      spells: deck.spells.map((c) => c.o).sort(),
      lands: deck.lands.map((c) => c.o).sort(),
      basics: deck.basics,
      score: deck.score,
    });
    runs.push(fingerprint);
  }
  const allSame = runs.every((r) => r === runs[0]);
  check(`5 esecuzioni identiche per lo stesso input (${cmd.n})`, allSame,
    allSame ? undefined : 'output diverso fra esecuzioni identiche');

  // stesso identico per rankCommanders
  const runs2: string[] = [];
  for (let i = 0; i < 5; i++) {
    const opts = rankCommanders(owned, tagIndex, { assumeBasics: true });
    runs2.push(JSON.stringify(opts.map((o) => ({ o: o.commander.o, score: o.score }))));
  }
  check('rankCommanders deterministico su 5 esecuzioni', runs2.every((r) => r === runs2[0]));
}

// =============================================================================
// 10) Prestazioni
// =============================================================================
section('10. Prestazioni su pool grande (800-1500 carte)');
{
  const rng = mulberry32(555);
  const cmd = legalCommanders.find((c) => popcount(c.i) >= 3) || legalCommanders[0];
  for (const size of [800, 1200, 1500]) {
    const owned = toOwned([cmd, ...sample(cards, size, rng)]);
    const t0 = Date.now();
    const deck = buildCommanderDeck(owned, cmd, tagIndex, { assumeBasics: true });
    const ms = Date.now() - t0;
    console.log(`    pool=${size}: buildCommanderDeck in ${ms} ms (spells=${deck.spells.length}, lands=${deck.lands.length})`);
    check(`buildCommanderDeck su pool=${size} completa in < 5000 ms`, ms < 5000, `impiegati ${ms} ms`);
  }

  const t0 = Date.now();
  rankCommanders(toOwned(sample(cards, 1500, rng)), tagIndex, { assumeBasics: true });
  const ms = Date.now() - t0;
  console.log(`    rankCommanders su 1500 carte: ${ms} ms`);
  check('rankCommanders su 1500 carte completa in < 5000 ms', ms < 5000, `impiegati ${ms} ms`);
}

// =============================================================================
// 11) Sanita' qualitativa del risultato (invariante 13)
// =============================================================================
section('11. Sanita\' qualitativa del mazzo (ispezione umana)');
{
  // Prendiamo un comandante forte e ben supportato e una collezione ricca:
  // Atraxa se presente, altrimenti il primo comandante 4-5 colori con buon EDHREC rank.
  const rng = mulberry32(31337);
  const goodCmd = legalCommanders
    .filter((c) => popcount(c.i) >= 2)
    .sort((a, b) => (a.e ?? 99999) - (b.e ?? 99999))[0];
  const owned = toOwned([goodCmd, ...sample(cards, 1200, rng)]);
  const deck = buildCommanderDeck(owned, goodCmd, tagIndex, { assumeBasics: true });

  console.log(`\n    Comandante: ${goodCmd.n}  (identita' i=${goodCmd.i})`);
  console.log(`    Terre: ${deck.lands.length} nonbase + ${deck.basics.map((b) => `${b.count} ${b.name}`).join(', ')}`);
  console.log(`    Curva (mv 0..7+): ${deck.curve.join(' / ')}`);
  console.log(`    Ruoli: ${Object.entries(deck.roles).map(([r, v]) => `${r}=${v.got}/${v.target}`).join(', ')}`);
  console.log(`    Note del builder: ${deck.notes.length ? deck.notes.join(' | ') : '(nessuna)'}`);
  console.log('    Prime 20 magie per punteggio:');
  const ctx = synergyCtx(tagIndex, goodCmd);
  const top = [...deck.spells].sort((a, b) => (b.v - a.v)).slice(0, 20);
  for (const c of deck.spells.slice(0, 20)) {
    console.log(`      - ${c.n} (mv ${c.v}) [${tagIndex.slugs(c.o).slice(0, 4).join(',')}]`);
  }

  const removalCount = deck.roles.removal.got;
  const sweeperCount = deck.roles.sweeper.got;
  const rampCount = deck.roles.ramp.got;
  const drawCount = deck.roles.draw.got;
  check('almeno una carta di rimozione nel mazzo', removalCount > 0, `removal got=${removalCount}`);
  check('almeno una fonte di ramp', rampCount > 0, `ramp got=${rampCount}`);
  check('almeno una fonte di pescata', drawCount > 0, `draw got=${drawCount}`);

  const highEnd = deck.curve[7]; // mv >= 7
  const fracHighEnd = highEnd / deck.spells.length;
  check('la curva non e\' tutta concentrata a mv 7+', fracHighEnd < 0.5,
    `${(fracHighEnd * 100).toFixed(0)}% delle magie ha mv 7+`);

  const landTotal = deck.lands.length + deck.basics.reduce((a, b) => a + b.count, 0);
  check('le terre non superano meta\' mazzo', landTotal < 50, `landTotal=${landTotal}`);
}

// =============================================================================
// un ruolo gonfiato costa: il ponte non deve riempire il mazzo di pescata
// =============================================================================
section('surplus di ruolo');
{
  const imrahil = cards.find((c) => c.n === 'Prince Imrahil the Fair');
  if (imrahil) {
    // Un pool realistico: le 260 magie piu' giocate fra quelle legali nella sua
    // identita' di colore. Il comandante ha il tag `second-draw-matters`, quindi
    // il ponte di sinergia premia le carte che pescano -- ed e' proprio in questa
    // situazione che il mazzo usciva con 24 carte di pescata su una quota di 10.
    //
    // Il pool NON e' truccato a favore della pescata di proposito: se le carte
    // migliori di una collezione pescano tutte, un mazzo che pesca e' la risposta
    // giusta e non un difetto. Il tetto serve quando esistono alternative.
    const pool = cards
      .filter((c) => (c.l & COMMANDER_BIT) !== 0 && (c.i & ~imrahil.i) === 0
        && !/Land/.test(c.t) && c.e != null)
      .sort((a, b) => (a.e ?? 1e9) - (b.e ?? 1e9))
      .slice(0, 260);
    const terre = cards.filter((c) => /Basic Land/.test(c.t) && (c.i & ~imrahil.i) === 0);
    const owned = toOwned([imrahil, ...pool, ...terre]);
    const deck = buildCommanderDeck(owned, imrahil, tagIndex, { assumeBasics: true });
    // La penalita' sul surplus e' un freno, non un divieto: la ricerca locale
    // puo' ancora superare il tetto quando il guadagno di punteggio batte la
    // penalita'. Il controllo fissa il limite che il codice garantisce davvero
    // -- il doppio della quota -- che e' esattamente quello che il motore
    // sfondava prima del freno (24 su 10 sulla collezione reale, 35 su 10 con
    // un pool tutto di pescata).
    const { got, target } = deck.roles.draw;
    check('il ruolo pescata non arriva al doppio della quota',
      got <= target * 2,
      `draw=${got}/${target} (limite ${target * 2})`);
    check('gli altri ruoli restano coperti mentre la pescata e frenata',
      deck.roles.removal.got > 0 && deck.roles.ramp.got > 0,
      `removal=${deck.roles.removal.got} ramp=${deck.roles.ramp.got}`);
  }
}

// =============================================================================
// la pedina non fa la tribu', e il ponte fra pagamento e abilitanti
// =============================================================================
section('tribu e ponte di sinergia');
{
  const imrahil = cards.find((c) => c.n === 'Prince Imrahil the Fair');
  const krenko = cards.find((c) => c.n === 'Krenko, Mob Boss');
  const spidersMan = cards.find((c) => c.n === 'Spiders-Man, Heroic Horde');

  // Crea pedine "1/1 white Human Soldier" ed e' lui stesso Human: non basta.
  check('un comandante che crea pedine del proprio tipo non e tribale',
    imrahil !== undefined && tribeOf(imrahil) === null,
    imrahil ? `tribu=${tribeOf(imrahil)}` : 'comandante non nel catalogo');

  // Krenko conta i Goblin che controlli: quella e' una tribu' vera, e il
  // taglio della clausola-pedina non deve portarsela via.
  check('la tribu vera sopravvive al taglio della clausola pedina',
    krenko !== undefined && tribeOf(krenko) === 'Goblin',
    krenko ? `tribu=${tribeOf(krenko)}` : 'comandante non nel catalogo');

  check('il nome del comandante nel testo non crea una falsa tribu',
    spidersMan !== undefined && tribeOf(spidersMan) === null,
    spidersMan ? `tribu=${tribeOf(spidersMan)}` : 'comandante non nel catalogo');

  if (imrahil) {
    const ctx = synergyCtx(tagIndex, imrahil);
    check('il comandante dichiara gli abilitanti della sua abilita',
      ctx.enablers.size > 0, `enablers=${[...ctx.enablers].join(',')}`);

    const spdr = cards.find((c) => c.n === 'SP//dr, Piloted by Peni');
    const neutra = cards.find((c) => c.n === 'Wrath of God');
    if (spdr && neutra) {
      check('chi accende il comandante batte una carta neutra',
        synergy(ctx, spdr) > synergy(ctx, neutra),
        `spdr=${synergy(ctx, spdr).toFixed(3)} neutra=${synergy(ctx, neutra).toFixed(3)}`);
    }
  }
}

// =============================================================================
// quote di ruolo: le contromagie valgono solo per chi puo' giocarle
// =============================================================================
section('quota contromagie');
{
  const bluCmd = cards.find((c) => c.n === "Captain N'ghathrod");
  const senzaBlu = cards.find((c) => c.n === 'Dain, Lord of the Iron Hills')
    ?? cards.find((c) => isCommander(c) && !(c.i & COLOR_BIT_U) && c.i !== 0);

  check('per un comandante blu il target contromagie e acceso',
    roleTargetFor(3, bluCmd).counter > 0,
    `counter=${roleTargetFor(3, bluCmd).counter}`);
  check('per un comandante senza blu e spento',
    senzaBlu !== undefined && roleTargetFor(3, senzaBlu).counter === 0,
    `counter=${senzaBlu ? roleTargetFor(3, senzaBlu).counter : 'comandante non trovato'}`);
  // Senza comandante il target resta quello nominale: e' il caso di chi legge
  // le quote in astratto, non di un mazzo costruito.
  check('senza comandante resta la quota nominale',
    roleTargetFor(3).counter === ROLE_TARGET.counter);
  check('il bracket continua a tagliare i tutor',
    roleTargetFor(1, bluCmd).tutor === 0,
    `tutor=${roleTargetFor(1, bluCmd).tutor}`);
}

// =============================================================================
// riepilogo
// =============================================================================
console.log('\n' + '='.repeat(70));
console.log('RIEPILOGO');
console.log('='.repeat(70));
console.log(`totale: ${pass + fail}   passati: ${pass}   falliti: ${fail}`);
if (failures.length) {
  console.log('\nTest falliti:');
  for (const f of failures) console.log(`  - ${f}`);
}
process.exit(fail > 0 ? 1 : 0);
