import { ROLE_TAGS, type Role } from './engine/tagindex';
import { isLandCard } from './engine/commander';
import type { Card, TagDef } from './types';

interface Effect {
  query: RegExp;
  oracle: RegExp;
  role?: Role;
}

const ADD_MANA = /\badd\b.*(?:\{|\bmana\b)/;
const ANY_COLOR_MANA = /\badd\b[^.]*\bmana\b[^.]*\b(?:any (?:one )?color|any combination of colors)\b/;
const MANA_COLORS = new Set(['bianco', 'blu', 'nero', 'rosso', 'verde']);
const EFFECTS: Effect[] = [
  {
    query: /\b(?:ramp|mana extra)\b/,
    oracle: /\bsearch\b.*\blands?\b.*\bbattlefield\b|\bplay\b.*\badditional lands?\b|\badd\s+(?:\{[^}]+\}){2}|\badd (?:two|three|four|five|x) mana\b/,
    role: 'ramp',
  },
  { query: /\b(?:(?:aggiung\w*|gener\w*|produ(?:c|r|z)\w*) mana|add mana)\b/, oracle: ADD_MANA },
  {
    query: /\b(?:pesc(?:a(?:re|ta|te|no)?|hi|o)|draws?|card draw)\b/,
    oracle: /\bdraws?\b[^.]*\bcards?\b/,
    role: 'draw',
  },
  { query: /\b(?:guadagn\w* (?:punti )?vita|guadagno di vita|recuper\w* (?:punti )?vita|lifegain|life gain|gain life)\b/, oracle: /\bgains?\b[^.]*\blife\b|\blifelink\b/ },
  { query: /\b(?:infligg\w*(?: danni?)?|fa(?:re)? danni|danni? dirett[oi]|burn|deal damage)\b/, oracle: /\bdeals?\b[^.]*\bdamage\b/ },
  { query: /\b(?:cre[ai]\w*|gener\w*)\b(?=.*\b(?:pedin[ae]|tokens?|tesor[oi])\b)|\b(?:pedin[ae]|tokens?)\b/, oracle: /\bcreates?\b[^.]*\btokens?\b/ },
  { query: /\b(?:distrugg\w*|distruz\w*|destroys?)\b/, oracle: /\bdestroys?\b/ },
  { query: /\b(?:esili\w*|exiles?)\b/, oracle: /\bexiles?\s+(?!or\b|is\b|and\b)[^.]*/ },
  { query: /\b(?:pulizia (?:del )?campo|rimozione di massa|board ?wipes?|sweeper)\b/, oracle: /\b(?:destroy|exile|return)\b[^.]*\b(?:all|each)\b[^.]*\b(?:creatures?|permanents?)\b|\ball creatures get -\d+\/-\d+\b/, role: 'sweeper' },
  { query: /\b(?:rimozion[ei]|rimuov\w*|spot removal|removal)\b/, oracle: /\b(?:destroy|exile)\b[^.]*\b(?:targets?|all|each)\b|\bgets? -\d+\/-\d+\b/, role: 'removal' },
  { query: /\b(?:neutralizz\w*|counterspell|counterspells|counter)\b(?!\s+(?:on|from|of|type)\b)/, oracle: /\bcounter\b[^.]*\b(?:spell|ability)\b/, role: 'counter' },
  { query: /\b(?:cerc\w* nel (?:mazzo|grimorio)|ricerca carte|tutors?|search your library)\b/, oracle: /\bsearch\b[^.]*\blibrary\b/, role: 'tutor' },
  { query: /\b(?:rianim\w*|reanimat\w*|recuper\w*(?=.*\bcimitero\b)|riprend\w*(?=.*\bcimitero\b)|recursion)\b/, oracle: /\b(?:return|put|cast)\b[^.]*\bgraveyards?\b[^.]*\b(?:battlefield|hand)\b/, role: 'recursion' },
  { query: /\b(?:proteg\w*|protezione|protection)\b/, oracle: /\b(?:gains?|have|has)\b[^.]*\b(?:indestructible|hexproof|protection|ward)\b|\bprevent\b[^.]*\bdamage\b/, role: 'protection' },
  { query: /\b(?:sacrific\w*)\b/, oracle: /\bsacrifices?\b[^.]*\b(?:creatures?|permanents?|artifacts?|lands?|aura|enchantments?|tokens?)\b/ },
  { query: /\b(?:scart\w*|discards?)\b/, oracle: /\bdiscards?\b[^.]*\b(?:cards?|hand)\b/ },
  { query: /\b(?:macin\w*|mill|mills)\b/, oracle: /\bmills?\b[^.]*\bcards?\b|\btop\b[^.]*\blibrary\b[^.]*\bgraveyard\b/ },
  { query: /\b(?:blink|flicker)\b/, oracle: /\bexile\b.*\breturn\b.*\bbattlefield\b/ },
  { query: /\b(?:rimbalz\w*|bounce)\b/, oracle: /\breturn\b[^.]*\b(?:to|into)\b[^.]*\bhand\b/ },
];

const TERMS: Record<string, string> = {
  abilita: 'abilit(?:y|ies)', artefatto: 'artifacts?', artefatti: 'artifacts?', artifacts: 'artifacts?',
  avversario: 'opponents?|players?', avversari: 'opponents?|players?', bersaglio: 'targets?',
  bianco: 'white|w', blu: 'blue|u', incolore: 'colorless|c', nero: 'black|b', rosso: 'red|r', verde: 'green|g',
  carta: 'cards?', carte: 'cards?', card: 'cards?', cards: 'cards?', cimitero: 'graveyards?',
  creature: 'creatures?', creatures: 'creatures?', creatura: 'creatures?',
  danno: 'damage', danni: 'damage', giocatore: 'players?', giocatori: 'players?',
  grimorio: 'librar(?:y|ies)', incantesimo: 'enchantments?', incantesimi: 'enchantments?',
  istantaneo: 'instants?', istantanei: 'instants?', magia: 'spells?', magie: 'spells?',
  mano: 'hands?', mazzo: 'librar(?:y|ies)', permanente: 'permanents?', permanenti: 'permanents?',
  pedina: 'tokens?', pedine: 'tokens?', token: 'tokens?', tokens: 'tokens?',
  soldato: 'soldiers?', soldati: 'soldiers?',
  segnalino: 'counters?', segnalini: 'counters?',
  stregoneria: 'sorcery|sorceries', stregonerie: 'sorcery|sorceries',
  terra: 'lands?', terre: 'lands?', land: 'lands?', lands: 'lands?', tesoro: 'treasures?', tesori: 'treasures?',
  tutti: 'all|each|every', tutte: 'all|each|every', vita: 'life',
  uno: '1|one|a|an', due: '2|two', tre: '3|three', quattro: '4|four', cinque: '5|five',
  one: '1|one|a|an', two: '2|two', three: '3|three', four: '4|four', five: '5|five',
  1: '1|one|a|an', 2: '2|two', 3: '3|three', 4: '4|four', 5: '5|five',
};
const STOP_WORDS = new Set('a al alla alle che con da dal dalla dalle degli dei del della delle di e gli i il in la le lo nel nella nelle o per piu qualche su sul sulla un una the an of or and to with'.split(' '));

const KEYWORDS: Record<string, string> = {
  'anti-malocchio': 'hexproof', antimalocchio: 'hexproof', 'attacco improvviso': 'first strike',
  'difensore': 'defender', 'doppio attacco': 'double strike', 'indistruttibile': 'indestructible',
  'legame vitale': 'lifelink', 'minacciare': 'menace', 'prodezza': 'prowess', 'rapidita': 'haste',
  'raggiungere': 'reach', 'tocco letale': 'deathtouch', 'travolgere': 'trample',
  'vigilanza': 'vigilance', 'volare': 'flying',
};

const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[‘’]/g, "'");
const flatten = (value: string) => value.replace(/[\r\n\t]+/g, ' ');
interface SearchFields {
  names: string[];
  rules?: string[];
  effects?: string[];
}
const searchFields = new WeakMap<Card, SearchFields>();

function fieldsFor(card: Card): SearchFields {
  const cached = searchFields.get(card);
  if (cached) return cached;
  const fields = { names: [normalize(card.n), normalize(card.it ?? '')] };
  searchFields.set(card, fields);
  return fields;
}

/** Restituisce 2 per un nome, 1 per un testo/effetto, 0 per nessuna corrispondenza. */
export function createCardSearch(query: string, tagsOf?: (id: string) => TagDef[]) {
  const phrase = normalize(query.trim()).replace(/\s+/g, ' ');
  if (!phrase) return () => 1;

  const intent = EFFECTS.find(effect => effect.query.test(phrase));
  const action = intent?.query.exec(phrase);
  const details = action
    ? (phrase.slice(action.index + action[0].length).match(/[a-z0-9]+/g) ?? [])
      .filter(word => !STOP_WORDS.has(word))
      .map(word => ({
        pattern: new RegExp(`\\b(?:${Object.hasOwn(TERMS, word) ? TERMS[word] : word})\\b`),
        manaColor: intent?.oracle === ADD_MANA && MANA_COLORS.has(word),
      }))
    : [];
  const drawCount = intent?.role === 'draw' && action
    ? phrase.slice(action.index + action[0].length).trim().match(/^(\d+|un[ao]?|due|tre|quattro|cinque|one|two|three|four|five|a)\s+(?:cart[ae]|cards?)\b/)?.[1]
    : undefined;
  const countedDraw = drawCount
    ? new RegExp(`\\bdraws?\\s+(?:${/^(?:un[ao]?|one|a)$/.test(drawCount) ? TERMS.uno : TERMS[drawCount] ?? drawCount})\\s+cards?\\b`)
    : undefined;
  const roleTags = intent?.role ? new Set(ROLE_TAGS[intent.role]) : undefined;
  const keyword = Object.entries(KEYWORDS).find(([alias, oracle]) => [alias, oracle]
    .some(term => phrase === term || phrase.endsWith(` ${term}`)))?.[1];
  const creatureKeyword = keyword && /\b(?:creatur[ae] con|creatures? with)\b/.test(phrase);

  return (card: Card) => {
    const fields = fieldsFor(card);
    if (fields.names.some(name => name.includes(phrase))) return 2;
    if (phrase.length < 3) return 0;
    if (creatureKeyword) return /\bCreature\b/.test(card.t) && card.k?.some(term => normalize(term) === keyword) ? 1 : 0;
    const rules = fields.rules ??= [flatten(normalize(card.x)), flatten(normalize(card.itx ?? '')), ...(card.k?.map(normalize) ?? [])];
    if (!countedDraw && (!intent || phrase.includes(' ')) && rules.some(text => text.includes(phrase))) return 1;
    if (keyword && rules.some(text => text.includes(keyword))) return 1;
    if (!intent) return 0;

    // Esclude il promemoria e la condizione d'innesco quando si cerca cosa fa l'abilità.
    const effects = fields.effects ??= normalize(card.x)
      .replace(/\((?!\{t\}: add\b)[^)]*\)/g, '')
      .split(/\n|\.\s+(?!return\b)/)
      .map(ability => ability.replace(/^\s*(?:when(?:ever)?|if|at)\b[^,]*,\s*/, ''));
    const nonlandRamp = intent.role === 'ramp' && !isLandCard(card);
    for (const effect of effects) {
      if (countedDraw && !countedDraw.test(effect)) continue;
      if ((intent.oracle.test(effect) || (nonlandRamp && ADD_MANA.test(effect)))
        && details.every(({ pattern, manaColor }) => pattern.test(effect) || (manaColor && ANY_COLOR_MANA.test(effect)))) return 1;
    }
    return roleTags && !details.length && tagsOf?.(card.o).some(tag => roleTags.has(tag.s)) ? 1 : 0;
  };
}
