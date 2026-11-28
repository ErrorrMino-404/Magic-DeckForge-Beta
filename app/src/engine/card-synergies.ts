import { frontFace, tribesOf } from '../card-facets';
import type { Card } from '../types';
import { isBasicLand, isCommander, playableUnder } from './commander';
import { hasPreparedSpell, quality } from './score';
import type { TagIndex } from './tagindex';

interface CardSignals {
  card: Card;
  rules: string;
  type: string;
  tribes: string[];
  typalPayoffs: string[];
  name: string;
  namedReferences: string[];
  has: (...slugs: string[]) => boolean;
}

type Signal = (s: CardSignals) => boolean;

interface Interaction {
  enables: Signal;
  rewards: Signal;
  reason: string;
}

const TYPAL_PAYOFF = /\b([A-Z][a-z]+) (?:spells you cast cost (?=[^.\n]* less\b)|(?:creatures? )?(?:you control )?(?:get \+|have )|you control enter\b)|\b[Ff]or each ([A-Z][a-z]+) you control\b|\b[Ww]henever you cast (?:an? )?([A-Z][a-z]+) spell\b/g;
const TYPAL_PLURALS: Record<string, string> = { Elves: 'Elf', Dwarves: 'Dwarf', Wolves: 'Wolf' };
// Explicit positive references, such as Partner with and named tutors.
const NAMED_CLAUSE = /^Partner with ([^\n]+)|\bSearch your library for [^.\n]*?\bnamed ([^\n]+)/gim;

function signals(card: Card, tags: TagIndex): CardSignals {
  const rules = card.x.includes('(') ? card.x.replace(/\([^\n]*?\)/g, '') : card.x;
  // A hyphen is a word boundary: "non-Human creatures" would otherwise match Human.
  const positiveTypes = rules.replace(/\bnon-[A-Za-z]+\b/gi, '');
  const typalPayoffs = Array.from(positiveTypes.matchAll(TYPAL_PAYOFF)).flatMap(([, staticType, countType, castType]) => {
    const type = staticType ?? countType ?? castType;
    const singular = TYPAL_PLURALS[type] ?? (type.endsWith('s') ? type.slice(0, -1) : type);
    return singular === type ? [type] : [type, singular];
  });
  return {
    card,
    rules,
    type: frontFace(card),
    tribes: tribesOf(card),
    typalPayoffs,
    name: card.n.toLowerCase(),
    namedReferences: Array.from(rules.matchAll(NAMED_CLAUSE), ([, partner, tutor]) => (partner ?? tutor).trim().toLowerCase()),
    has: (...slugs) => slugs.some(slug => tags.has(card.o, slug)),
  };
}

const createsTokens: Signal = ({ rules }) => /(?:^|[.:,•]\s*|\b(?:then|and) )(?:you may )?create\b[^.\n]*\btokens?\b(?![^.\n]*\binstead\b)/im.test(rules);
const createsCreatureTokens: Signal = ({ rules }) => /(?:^|[.:,•]\s*|\b(?:then|and) )(?:you may )?create\b[^.\n]*\bcreature tokens?\b(?![^.\n]*\binstead\b)/im.test(rules);
const sacrificeCreatures: Signal = ({ rules, has }) => has('sacrifice-outlet-creature', 'sacrifice-outlet-universal')
  || /\b[Ss]acrifice (?:a |another |two |three |an? [^:]*? and\/or )?(?:creatures?|[^:.\n]*?tokens?):/.test(rules);
const deathTrigger: Signal = ({ rules }) => /^(?:When|Whenever) [^.,\n]*\b(?:dies|die),/m.test(rules);
const drawsCards: Signal = ({ rules, has }) => {
  // A replacement such as Phial of Galadriel still needs an independent draw.
  const abilities = rules.split('\n').filter(line => !/\bwould draw\b.*\binstead\b/i.test(line));
  if (abilities.some(line => /(?:^|[.:,]\s*)[Dd]raw (?:a|one|two|three|four|X|that many|cards?)\b/.test(line))) return true;
  return abilities.join('\n') === rules && has('repeatable-pure-draw', 'curiosity', 'curiosity-like', 'pure-draw', 'draw-engine');
};
const entersTrigger: Signal = ({ rules }) => /^(?:When|Whenever) [^.,\n]*\benters\b[^.,\n]*,/m.test(rules);
const ownEntersTrigger: Signal = ({ card, rules }) => {
  if (/^(?:When|Whenever) this (?:creature|artifact|permanent) enters\b/m.test(rules)) return true;
  const name = card.n.split(/,| \/\/ /)[0];
  return rules.includes(`When ${name} enters`) || rules.includes(`Whenever ${name} enters`);
};

/** Il testo Oracle copre anche le carte più recenti, ancora prive di tag. */
const INTERACTIONS: Interaction[] = [
  {
    enables: ({ card, rules }) => card.k?.some(k => ['Flashback', 'Escape', 'Foretell', 'Plot', 'Rebound', 'Suspend'].includes(k)) === true
      || /\byou may (?:play|cast) [^.\n]*?from (?:your graveyard|exile|the top of your library)\b/i.test(rules)
      || /\bexile the top [^.\n]*?of your library\b[^.\n]*[.,] [^.\n]*?you may (?:play|cast) (?:it|them|that card|those cards)\b/i.test(rules),
    rewards: ({ rules }) => /\bif you've played a land or cast a spell this turn from anywhere other than your hand\b/i.test(rules),
    reason: 'Giocare una terra o lanciare una magia da fuori della mano soddisfa la condizione dell’altra carta a fine turno.',
  },
  {
    enables: createsTokens,
    rewards: ({ rules, has }) => has('token-doubler') || /\btokens?\b[^.\n]*\b(?:twice|double)\b[^.\n]*\binstead\b/i.test(rules),
    reason: 'Le pedine create da una carta possono essere raddoppiate dall’altra.',
  },
  {
    enables: createsCreatureTokens,
    rewards: ({ rules }) => /\b(?:creature )?tokens? you control (?:get|have)\b|\bwhenever (?:a |another )?(?:creature )?tokens? (?:you control )?enter/i.test(rules),
    reason: 'Una carta crea pedine creatura e l’altra le potenzia o si innesca quando entrano.',
  },
  {
    enables: createsCreatureTokens,
    rewards: sacrificeCreatures,
    reason: 'Le pedine creatura forniscono creature da sacrificare per attivare l’altra carta.',
  },
  {
    enables: createsCreatureTokens,
    rewards: ({ rules }) => /\bwhenever equipped creature dies\b/i.test(rules),
    reason: 'Le pedine possono essere equipaggiate per sfruttare l’abilità che si innesca quando muoiono.',
  },
  {
    enables: sacrificeCreatures,
    rewards: deathTrigger,
    reason: 'Sacrificare una creatura può innescare l’abilità legata alla sua morte.',
  },
  {
    enables: deathTrigger,
    rewards: ({ rules }) => /\bcreature dying causes? a triggered ability\b/i.test(rules),
    reason: 'L’abilità che si innesca quando muore una creatura può innescarsi una volta in più.',
  },
  {
    enables: s => /\bCreature\b/.test(s.type) && ownEntersTrigger(s),
    rewards: ({ rules, has }) => has('flicker-creature', 'flicker-nonland', 'flicker-permanent')
      || /\b[Ee]xile target (?:nonland permanent|creature) you control[^.\n]*[.,][^.\n]*\breturn it to the battlefield\b/.test(rules),
    reason: 'Far rientrare la creatura può riattivare la sua abilità di ingresso.',
  },
  {
    enables: s => /\b(?:Artifact|Creature)\b/.test(s.type) && entersTrigger(s),
    rewards: ({ rules }) => /\b(?:artifact or creature|creature or artifact) entering causes? a triggered ability\b/i.test(rules),
    reason: 'L’abilità di ingresso di una creatura o di un artefatto può innescarsi una volta in più.',
  },
  {
    enables: ({ rules }) => /\byou may play (?:an additional|up to [^.\n]*? additional) lands?\b|\b(?:land|Plains|Island|Swamp|Mountain|Forest) cards?\b[^.\n]*\b(?:put|onto)\b[^.\n]*\bbattlefield\b/i.test(rules),
    rewards: ({ rules }) => /^Landfall\s+—|\bwhenever (?:one or more lands|a land) (?:you control enters?|enters? (?:the battlefield )?under your control)\b/im.test(rules),
    reason: 'Le terre aggiuntive sul campo possono far scattare Terraferma più volte.',
  },
  {
    enables: drawsCards,
    rewards: ({ rules, has }) => has('second-draw-matters') || /\bwhenever you draw your second card\b/i.test(rules),
    reason: 'La pescata extra aiuta a soddisfare la condizione di pescare almeno due carte nello stesso turno.',
  },
  {
    enables: drawsCards,
    rewards: ({ rules }) => /\bwhenever you draw (?:a|one or more) cards?\b/i.test(rules),
    reason: 'La pescata extra alimenta l’abilità dell’altra carta quando peschi.',
  },
  {
    enables: drawsCards,
    rewards: ({ rules }) => /if you would draw a card while you have no cards in hand, draw two cards instead/i.test(rules),
    reason: 'Se hai la mano vuota al momento della pescata, peschi due carte al posto di una.',
  },
  {
    enables: ({ rules, card, has }) => has('lifegain', 'repeatable-lifegain', 'soul-warden-ability')
      || card.k?.includes('Lifelink') === true || /(?:^|[.:,]\s*)[Yy]ou gain [^.\n]*?\blife\b/m.test(rules),
    rewards: ({ rules }) => /\bwhenever you gain life\b/i.test(rules),
    reason: 'Il guadagno di punti vita fa scattare l’abilità dell’altra carta.',
  },
  {
    enables: ({ rules }) => /\bput\b[^.\n]*\+1\/\+1 counters?\b(?![^.\n]*\binstead\b)/i.test(rules),
    rewards: ({ rules }) => /\+1\/\+1 counters? would be put\b[^.\n]*\binstead\b/i.test(rules),
    reason: 'Una carta mette segnalini +1/+1 e l’altra ne aumenta il numero.',
  },
  {
    enables: ({ type }) => /\bInstant\b/.test(type),
    rewards: ({ rules }) => /\bwhenever you cast (?:an? )?(?:instant(?: or sorcery)?|sorcery or instant) spell\b(?!\s*(?:with|that)\b)/i.test(rules),
    reason: 'Lanciare l’istantaneo può innescare l’abilità dell’altra carta.',
  },
  {
    enables: ({ type }) => /\bSorcery\b/.test(type),
    rewards: ({ rules }) => /\bwhenever you cast (?:an? )?(?:sorcery(?: or instant)?|instant or sorcery) spell\b(?!\s*(?:with|that)\b)/i.test(rules),
    reason: 'Lanciare la stregoneria può innescare l’abilità dell’altra carta.',
  },
  {
    enables: ({ type }) => /\b(?:Aura|Equipment|Vehicle)\b/.test(type),
    rewards: ({ rules }) => /\bwhenever you cast an? Aura, Equipment, or Vehicle spell\b/i.test(rules),
    reason: 'L’abilità si innesca quando lanci l’Aura, l’Equipaggiamento o il Veicolo.',
  },
  {
    enables: ({ type }) => /\bEnchantment\b/.test(type),
    rewards: ({ rules }) => /\bwhenever you cast an enchantment spell\b/i.test(rules),
    reason: 'Lanciare l’incantesimo fa scattare l’abilità dell’altra carta.',
  },
  {
    enables: ({ card }) => hasPreparedSpell(card),
    rewards: ({ rules }) => /\bwhenever you cast a prepared spell\b/i.test(rules),
    reason: 'Lanciare la magia preparata fa scattare l’abilità dell’altra carta.',
  },
];

const SHARED_THEMES: Readonly<Record<string, string>> = {
  'repeatable-creature-tokens': 'Entrambe aiutano a costruire un esercito di pedine nel corso della partita.',
  'blood-artist-ability': 'Entrambe sfruttano la morte delle creature per far perdere punti vita.',
  'pp-counters-matter': 'Entrambe premiano un piano basato sui segnalini +1/+1.',
  'synergy-equipment': 'Entrambe premiano l’uso di Equipaggiamenti.',
  'synergy-artifact': 'Entrambe premiano l’uso di artefatti.',
  'synergy-enchantment': 'Entrambe premiano l’uso di incantesimi.',
  'synergy-graveyard-cast': 'Entrambe premiano l’uso di magie dal cimitero.',
};

const namesCard = (references: string[], name: string) => references.some(ref => ref.startsWith(name)
  && /^(?:$|[.,;:]| (?:from|into|onto|and then)\b)/.test(ref.slice(name.length)));

export interface CardSuggestion {
  card: Card;
  qty: number;
  reason: string;
}

interface RankedMatch extends Omit<CardSuggestion, 'qty'> {
  direct: number;
  score: number;
}

interface CatalogSignals {
  tags: TagIndex;
  signals: CardSignals[];
  matches: Map<Card, Promise<RankedMatch[]>>;
}

const catalogSignals = new WeakMap<readonly Card[], { tags: TagIndex; ready: Promise<CatalogSignals> }>();
const RECENT_CARDS_LIMIT = 8;
const FRAME_BUDGET_MS = 10;
const yieldToBrowser = () => new Promise<void>(resolve => setTimeout(resolve, 0));

function readCatalog(catalog: readonly Card[], tags: TagIndex): Promise<CatalogSignals> {
  const cached = catalogSignals.get(catalog);
  if (cached?.tags === tags) return cached.ready;
  const ready = prepareCatalog(catalog, tags);
  catalogSignals.set(catalog, { tags, ready });
  return ready;
}

async function prepareCatalog(catalog: readonly Card[], tags: TagIndex): Promise<CatalogSignals> {
  const entries: CardSignals[] = [];
  let deadline = performance.now() + FRAME_BUDGET_MS;
  for (const [index, card] of catalog.entries()) {
    if (index % 128 === 0 && performance.now() >= deadline) {
      await yieldToBrowser();
      deadline = performance.now() + FRAME_BUDGET_MS;
    }
    if (!isBasicLand(card)) entries.push(signals(card, tags));
  }
  return { tags, signals: entries, matches: new Map() };
}

async function findMatches(card: Card, catalog: CatalogSignals): Promise<RankedMatch[]> {
  const { tags } = catalog;
  const selected = signals(card, tags);
  const asCommander = isCommander(card);
  const pairs = INTERACTIONS.flatMap(({ enables, rewards, reason }) => [
    ...(enables(selected) ? [{ matches: rewards, reason }] : []),
    ...(rewards(selected) ? [{ matches: enables, reason }] : []),
  ]);
  const themes = tags.slugs(card.o).filter(slug => Object.hasOwn(SHARED_THEMES, slug));

  const matches: RankedMatch[] = [];
  let deadline = performance.now() + FRAME_BUDGET_MS;
  for (const [index, other] of catalog.signals.entries()) {
    if (index % 128 === 0 && performance.now() >= deadline) {
      await yieldToBrowser();
      deadline = performance.now() + FRAME_BUDGET_MS;
    }
    const candidate = other.card;
    if (candidate.o === card.o || !(card.l & candidate.l)) continue;
    if (asCommander && !playableUnder(candidate, card)) continue;
    const sharedTheme = themes.find(slug => other.has(slug));
    const listedByName = namesCard(other.namedReferences, selected.name) || namesCard(selected.namedReferences, other.name);
    const matchedTribe = other.tribes.find(tribe => selected.typalPayoffs.includes(tribe))
      ?? selected.tribes.find(tribe => other.typalPayoffs.includes(tribe));
    const pair = pairs.find(({ matches }) => matches(other));
    const reason = listedByName ? 'Il testo delle regole di una carta cita l’altra per nome.'
      : pair?.reason ?? (matchedTribe ? `Una carta premia le creature di tipo ${matchedTribe} e l’altra appartiene a quel tipo.`
        : sharedTheme ? SHARED_THEMES[sharedTheme] : null);
    if (!reason) continue;

    matches.push({
      card: candidate,
      reason,
      direct: listedByName ? 3 : pair ? 2 : matchedTribe ? 1 : 0,
      score: 0.45 * tags.similarity(card.o, candidate.o) + 0.55 * quality(candidate),
    });
  }

  return matches.sort((a, b) => b.direct - a.direct || b.score - a.score || a.card.n.localeCompare(b.card.n));
}

export async function suggestCardSynergies(
  card: Card,
  catalog: readonly Card[],
  tags: TagIndex,
  owned: ReadonlyMap<string, number>,
  limit = 5,
): Promise<CardSuggestion[]> {
  const indexed = await readCatalog(catalog, tags);
  const pending = indexed.matches.get(card) ?? findMatches(card, indexed);
  indexed.matches.delete(card);
  indexed.matches.set(card, pending);
  if (indexed.matches.size > RECENT_CARDS_LIMIT) indexed.matches.delete(indexed.matches.keys().next().value!);

  const matches = await pending;
  const inCollection: CardSuggestion[] = [];
  const inCatalog: CardSuggestion[] = [];
  for (const match of matches) {
    const qty = owned.get(match.card.o) ?? 0;
    const group = qty > 0 ? inCollection : inCatalog;
    if (group.length < limit) group.push({ card: match.card, reason: match.reason, qty });
    if (inCollection.length >= limit) break;
  }
  return [...inCollection, ...inCatalog].slice(0, limit);
}
