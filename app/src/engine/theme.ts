import type { Card } from '../types';
import { isLandCard } from './commander';
import type { Theme } from './cube';

export interface ThemeSignal {
  enable: boolean;
  payoff: boolean;
}

const createsToken = /\b(?:create|creates)\b[^.\n]*\b(?:tokens?|treasures?|clues?|foods?|blood|maps?|powerstones?|incubat(?:e|es))\b/i;
const createsCreatureToken = /\b(?:create|creates)\b[^.\n]*\bcreature tokens?\b/i;

/** Oracle evidence for Commander. A card may play either or both roles. */
export function commanderThemeEvidence(card: Card, theme: Theme): ThemeSignal {
  const text = card.x.replace(/\([^()]*\)/g, '');
  const creature = /\bCreature\b/.test(card.t);
  const keyword = (name: string) => card.k?.some(k => k.toLowerCase() === name) ?? false;
  const test = (enable: RegExp, payoff: RegExp) => ({ enable: enable.test(text), payoff: payoff.test(text) });
  switch (theme.id) {
    case 'blink': {
      const enable = /\bexile\b[^.\n]*\b(?:creatures?|permanents?)\b[^.\n]*(?:\.[^.\n]*)?\breturn\b[^.\n]*\b(?:it|them|that card|those cards)\b[^.\n]*\bto the battlefield\b/i.test(text)
        || /\bexile\b[^.\n]*\bthen return (?:it|them|that card|those cards) to the battlefield\b/i.test(text);
      const payoff = creature && /\bwhen (?!you\b|an?\b|another\b|one\b|each\b|any\b|opponents?\b)[^.,\n]+ enters(?: the battlefield)?(?=,| or |\.)/i.test(text);
      return { enable, payoff };
    }
    case 'sacrifice': {
      const outlet = /\bsacrifice (?:an?other|a|one or more|any number of)\b[^.:\n]*\b(?:creatures?|permanents?)\b/i.test(text);
      const trigger = /\bwhenever\b[^.,\n]*\b(?:creatures?|permanents?)\b[^.,\n]*\b(?:dies|die|is sacrificed|are sacrificed)\b|\bwhenever you sacrifice\b/i;
      return { enable: outlet || createsCreatureToken.test(text), payoff: trigger.test(text) || (outlet && /\bsacrifice\b[^.:\n]*:\s*(?:draw|add|put|create|scry|[^.\n]*deals? damage)/i.test(text)) };
    }
    case 'tokens':
      return {
        enable: createsToken.test(text) || keyword('investigate') || keyword('incubate'),
        payoff: /\b(?:creatures|tokens) you control (?:get|have)|\b(?:double|twice)[^.\n]*\btokens?\b|\b(?:whenever|if|for each)\b[^.,\n]*\b(?:tokens? you control|you (?:create|created)[^.,\n]*\btokens?)\b/i.test(text),
      };
    case 'spells':
      return {
        enable: card.v <= 3 && /\b(?:Instant|Sorcery)\b/.test(card.t),
        payoff: keyword('prowess') || keyword('magecraft') || /\b(?:magecraft|prowess)\b|\b(?:whenever|the first time) you cast(?: or copy)?[^.,\n]*\b(?:instants?|sorcer(?:y|ies)|noncreature)\b|\b(?:instant and sorcery|noncreature) spells you cast cost\b/i.test(text),
      };
    case 'graveyard':
      return {
        enable: /\byou mill\b|\bmill \w+ cards?\b|\bsurveil \d|\bdiscard (?:an?|one|two|three|up to|[x\d])\b|\bput\b[^.\n]*\b(?:your library|your hand)\b[^.\n]*\binto your graveyard\b/i.test(text)
          && !/\b(?:each opponent|target opponent) (?:mills|discards)\b/i.test(text),
        payoff: keyword('delve') || keyword('escape') || keyword('flashback') || /\b(?:delve|escape|flashback)\b|\b(?:return|cast|play)\b[^.\n]*\bfrom (?:your|a) graveyard\b|\bexile\b[^.:\n]*\bfrom your graveyard\b|\b(?:if|whenever|for each)\b[^.\n]*\b(?:cards? (?:are|is) put into|cards? in) your graveyard\b/i.test(text),
      };
    case 'counters':
      return {
        enable: keyword('proliferate') || /\bproliferate\b|\b(?:put|puts|with)\b[^.\n]*\+1\/\+1 counters?\b/i.test(text),
        payoff: keyword('proliferate') || /\bproliferate\b|\bmodified (?:creatures|permanents)\b|\b(?:for each|double|remove)\b[^.\n]*\+1\/\+1 counters?\b|\b(?:if|whenever)\b[^.,\n]*\+1\/\+1 counters?\b|\b(?:creatures?|permanents?) (?:you control )?with\b[^.,\n]*\+1\/\+1 counters?\b/i.test(text),
      };
    case 'ramp':
      return {
        enable: !isLandCard(card) && (/\badd\s+(?:\{|(?:one|two|three|an amount of) mana)|\bsearch your library\b[^.\n]*\b(?:lands?|forests?|swamps?|plains|islands?|mountains?)\b[^.\n]*\bonto the battlefield\b/i.test(text)
          || /\bcreate\b[^.\n]*\btreasures?\b/i.test(text)),
        payoff: creature && card.v >= 5,
      };
    case 'artifacts':
      return {
        enable: /\bArtifact\b/.test(card.t) || keyword('investigate') || keyword('incubate')
          || /\bcreate\b[^.\n]*\b(?:treasures?|clues?|foods?|blood|maps?|powerstones?|artifact tokens?)\b/i.test(text),
        payoff: /\b(?:affinity for artifacts|metalcraft)\b|\b(?:whenever|for each|if you control|sacrifice)\b[^.,\n]*\bartifacts?\b|\bartifacts? you control (?:get|have)\b/i.test(text),
      };
    case 'lifegain': {
      const payoff = /\b(?:whenever you gain|if you (?:gained|would gain)|for each)[^.,\n]*\blife\b/i;
      return {
        enable: keyword('lifelink') || /\blifelink\b/i.test(text) || text.split(/[.,\n]/).some(clause => /\b(?:you gain|gain)\b[^.\n]*\blife\b/i.test(clause) && !payoff.test(clause) && !/\bopponents? (?:may )?gain\b/i.test(clause)),
        payoff: payoff.test(text),
      };
    }
    case 'attack':
      return {
        enable: creature && (card.v <= 2 || /\b(?:haste|menace|first strike)\b/i.test(text)),
        payoff: /\bwhenever\b[^.,\n]*\battacks?\b|\battacking creatures\b|\bcreatures you control get\b|\bdeals? \d+ damage to (?:any target|target (?:player|opponent))\b/i.test(text),
      };
    case 'lands':
      return test(/\bsearch your library\b[^.\n]*\b(?:lands?|forests?|swamps?|plains|islands?|mountains?)\b|\bplay (?:an|one) additional land\b|\b(?:return|put)\b[^.\n]*\blands?\b[^.\n]*\bonto the battlefield\b/i,
        /\blandfall\b|\bwhenever\b[^.,\n]*\bland\b[^.,\n]*\benters\b/i);
    case 'evasion':
      return {
        enable: creature && (keyword('flying') || /\b(?:flying|can[’']t be blocked|flash)\b/i.test(text)),
        payoff: /\bcounter target\b|\breturn target\b[^.\n]*\b(?:hand|owner)\b|\bwhenever\b[^.,\n]*\bdeals? combat damage\b/i.test(text),
      };
    default:
      return { enable: false, payoff: false };
  }
}

export function countThemeSignals(
  cards: readonly Card[],
  signalOf: (card: Card) => ThemeSignal | undefined,
  initial = { enablers: 0, payoffs: 0, both: 0 },
) {
  let { enablers, payoffs, both } = initial;
  for (const card of cards) {
    const signal = signalOf(card);
    if (signal?.enable) enablers++;
    if (signal?.payoff) payoffs++;
    if (signal?.enable && signal.payoff) both++;
  }
  return { enablers, payoffs, both, pairs: enablers * payoffs - both };
}

export function themeSupportBonus(pool: readonly Card[], signalOf: (card: Card) => ThemeSignal | undefined) {
  const { enablers, payoffs } = countThemeSignals(pool, signalOf);
  return (card: Card) => {
    const signal = signalOf(card);
    // A card with both roles needs a different card to support either role.
    return (signal?.enable && payoffs > Number(signal.payoff) ? 0.32 : 0)
      + (signal?.payoff && enablers > Number(signal.enable) ? 0.38 : 0);
  };
}

export function commanderThemeNotes(
  theme: Theme,
  cards: readonly Card[],
  pool?: readonly Card[],
  signalOf: (card: Card) => ThemeSignal | undefined = card => commanderThemeEvidence(card, theme),
): string[] {
  const deck = countThemeSignals(cards, signalOf);
  const available = pool && countThemeSignals(pool, signalOf);
  const notes = [`Tema ${theme.label} · Carte che attivano il piano: ${deck.enablers}. Carte che ne traggono vantaggio: ${deck.payoffs}.`];
  if (available?.pairs === 0) {
    notes.push('Nel pool legale disponibile mancano due carte distinte che attivino e ricompensino il tema.');
  } else if (available && Math.min(available.enablers, available.payoffs) < 3) {
    notes.push(`Supporto limitato nel pool legale disponibile (${available.enablers} carte di attivazione e ${available.payoffs} carte di ricompensa).`);
  } else if (!deck.pairs) {
    notes.push('Nel mazzo manca una coppia di carte distinte che attivi e ricompensi il tema.');
  }
  return notes;
}
