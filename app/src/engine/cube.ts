import type { Card, Cube, Owned } from '../types';

export const SECTIONS = ['W', 'U', 'B', 'R', 'G', 'M', 'L', 'C'] as const;
export const SECTION_NAMES: Record<string, string> = { W: 'Bianco', U: 'Blu', B: 'Nero', R: 'Rosso', G: 'Verde', M: 'Multicolore', L: 'Terre', C: 'Incolori' };
export const DEFAULT_QUOTAS: Record<string, number> = { W: 50, U: 50, B: 50, R: 50, G: 50, M: 40, L: 40, C: 30 };
export const PAIRS = [{ id: 'WU', mask: 3 }, { id: 'WB', mask: 5 }, { id: 'WR', mask: 9 }, { id: 'WG', mask: 17 }, { id: 'UB', mask: 6 }, { id: 'UR', mask: 10 }, { id: 'UG', mask: 18 }, { id: 'BR', mask: 12 }, { id: 'BG', mask: 20 }, { id: 'RG', mask: 24 }];
export interface Theme { id: string; label: string; enable: RegExp; payoff: RegExp; description: string }
export const THEMES: Theme[] = [
  { id: 'blink', label: 'Blink e ingressi', enable: /exile.*(?:return|battlefield)/i, payoff: /when.*enters(?: the battlefield)?/i, description: 'Riutilizza le abilità di ingresso delle creature.' },
  { id: 'sacrifice', label: 'Sacrificio', enable: /sacrifice (?:a|another|one or more).*creature|create.*token/i, payoff: /whenever.*(?:dies|sacrifice)|sacrifice.*(?:draw|damage|loses)/i, description: 'Combina pedine, sacrifici e ricompense per le morti.' },
  { id: 'tokens', label: 'Pedine', enable: /create.*(?:creature token|tokens)/i, payoff: /(?:creatures|tokens) you control (?:get|have)|whenever.*token/i, description: 'Crea un esercito e potenzialo insieme.' },
  { id: 'spells', label: 'Magie', enable: /instant|sorcery/i, payoff: /whenever you cast.*(?:instant|sorcery|noncreature)|magecraft|prowess/i, description: 'Magie economiche alimentano creature e motori.' },
  { id: 'graveyard', label: 'Cimitero', enable: /mill|discard|surveil/i, payoff: /(?:return|cast|exile).*graveyard|delve|escape|flashback/i, description: 'Riempi il cimitero e trasformalo in risorse.' },
  { id: 'counters', label: 'Segnalini +1/+1', enable: /(?:put|with|enters).*\+1\/\+1 counter|proliferate/i, payoff: /(?:for each|with|have|has).*counter|modified|proliferate/i, description: 'Fai crescere le creature e premia i segnalini.' },
  { id: 'ramp', label: 'Ramp e grandi creature', enable: /add \{|search your library.*(?:land|forest)/i, payoff: /__big_creature__/i, description: 'Accelera il mana per lanciare minacce grandi.' },
  { id: 'artifacts', label: 'Artefatti', enable: /artifact/i, payoff: /(?:whenever|for each|affinity|metalcraft|sacrifice).*artifact/i, description: 'Artefatti e pedine alimentano ricompense dedicate.' },
  { id: 'lifegain', label: 'Guadagno vita', enable: /gain.*life|lifelink/i, payoff: /whenever you gain|if you gained|for each.*life.*gained/i, description: 'Guadagna vita e convertila in pressione.' },
  { id: 'attack', label: 'Aggro', enable: /haste|first strike|menace|__cheap_creature__/i, payoff: /whenever.*attacks|attacking creatures|creatures you control get|deals? \d damage to (?:any target|target (?:player|opponent))/i, description: 'Creature economiche, attacchi e danni diretti.' },
  { id: 'lands', label: 'Terre e landfall', enable: /search your library.*land|play an additional land|return.*land/i, payoff: /landfall|whenever a land.*enters/i, description: 'Più ingressi di terre per attivare ricompense.' },
  { id: 'evasion', label: 'Tempo e volanti', enable: /flying|can't be blocked|flash/i, payoff: /counter target|return target.*(?:hand|owner)|whenever.*combat damage/i, description: 'Minacce evasive sostenute da interazione.' },
];
export function section(card: Card): string {
  if (/\bLand\b/.test(card.t)) return 'L';
  const colors = ['W', 'U', 'B', 'R', 'G'].filter((_, i) => card.c & (1 << i));
  return colors.length > 1 ? 'M' : colors[0] ?? 'C';
}
export function eligible(card: Card) { return !/\bBasic\b.*\bLand\b/.test(card.t); }
export function evidence(card: Card, theme: Theme) {
  const creature = /Creature/.test(card.t);
  const text = `${card.t} ${card.x} ${creature && card.v >= 5 ? '__big_creature__' : ''} ${creature && card.v <= 2 ? '__cheap_creature__' : ''}`;
  return { enable: theme.enable.test(text), payoff: theme.payoff.test(text) };
}
export function poolFrom(rows: Owned[], cards: Map<string, Card>, profiles: string[]) {
  const pool = new Map<string, { card: Card; owners: string[] }>();
  for (const row of rows) {
    if (!row.profileId || !profiles.includes(row.profileId) || row.qty <= 0) continue;
    const card = cards.get(row.o); if (!card || !eligible(card)) continue;
    const entry = pool.get(row.o) ?? { card, owners: [] };
    if (!entry.owners.includes(row.profileId)) entry.owners.push(row.profileId);
    pool.set(row.o, entry);
  }
  return pool;
}
export function analyzePair(cards: Card[], mask: number) {
  const available = cards.filter(c => section(c) !== 'L' && (c.c & ~mask) === 0);
  return THEMES.map(theme => {
    const supporters = available.filter(c => { const e = evidence(c, theme); return e.enable || e.payoff; });
    const enablers = supporters.filter(c => evidence(c, theme).enable).length;
    const payoffs = supporters.filter(c => evidence(c, theme).payoff).length;
    // A large pile of enablers alone must not win over a coherent plan.
    const colorCounts = [1, 2, 4, 8, 16].filter(bit => mask & bit).map(bit => supporters.filter(c => c.c & bit).length);
    const coloredPayoffs = supporters.filter(c => c.c !== 0 && evidence(c, theme).payoff).length;
    const score = Math.min(enablers, 12) + 2 * Math.min(coloredPayoffs, 8) + Math.min(...colorCounts, 12) + Math.log2(1 + supporters.length);
    return { theme, supporters, enablers, payoffs, score };
  }).sort((a, b) => b.score - a.score || a.theme.id.localeCompare(b.theme.id));
}

/** Prefer variety when similarly supported plans compete; never require ten distinct themes. */
export function suggestArchetypes(analyses: Record<string, ReturnType<typeof analyzePair>>) {
  const selected: Record<string, string> = {};
  const uses = new Map<string, number>();
  for (const pair of PAIRS) {
    const choices = [...analyses[pair.id]].sort((a, b) => (b.score - (uses.get(b.theme.id) ?? 0) * 7) - (a.score - (uses.get(a.theme.id) ?? 0) * 7));
    const theme = choices[0].theme.id;
    selected[pair.id] = theme; uses.set(theme, (uses.get(theme) ?? 0) + 1);
  }
  return selected;
}
export function counts(cards: Card[]) { return Object.fromEntries(SECTIONS.map(s => [s, cards.filter(c => section(c) === s).length])); }

export function generateCube(cube: Cube, cards: Card[]): string[] {
  const byId = new Map(cards.map(c => [c.o, c]));
  const chosen = new Set(cube.locked.filter(id => cube.cards.includes(id)));
  const available = cards.filter(c => eligible(c) && !cube.excluded.includes(c.o));
  const themes = PAIRS.map(p => ({ ...p, theme: THEMES.find(t => t.id === cube.archetypes[p.id]) }));
  const support = (c: Card, theme: Theme) => { const e = evidence(c, theme); return Number(e.enable) + Number(e.payoff) * 1.4; };
  const quality = (c: Card) => {
    const utility = /destroy target|exile target|counter target|draw (?:a|two|three|\d) cards?|add \{/.test(c.x.toLowerCase());
    return Number(utility) * 2 + Number(/Creature/.test(c.t)) + (c.v <= 3 ? 1.5 : c.v <= 5 ? .5 : -.5);
  };
  for (const s of SECTIONS) {
    const quota = cube.quotas[s] ?? 0;
    let used = [...chosen].filter(id => byId.has(id) && section(byId.get(id)!) === s).length;
    const candidates = available.filter(c => section(c) === s);
    while (used < quota) {
      const remaining = candidates.filter(c => !chosen.has(c.o));
      if (!remaining.length) break;
      const current = [...chosen].map(id => byId.get(id)).filter((c): c is Card => !!c);
      const coverage = themes.map(p => ({ ...p, covered: p.theme ? current.filter(x => section(x) === s && (x.c & ~p.mask) === 0 && support(x, p.theme!) > 0).length : 0 }));
      const curveCounts = Array.from({ length: 7 }, (_, n) => current.filter(x => section(x) === s && Math.min(6, Math.floor(x.v)) === n).length);
      const goldCounts = new Map<number, number>();
      for (const x of current) if (section(x) === 'M') goldCounts.set(x.c, (goldCounts.get(x.c) ?? 0) + 1);
      const score = (c: Card) => {
        let value = quality(c);
        for (const p of coverage) {
          if (!p.theme || (c.c & ~p.mask) !== 0 || s === 'L') continue;
          const target = s === 'M' ? quota / 10 : s === 'C' ? 4 : quota / 5;
          value += support(c, p.theme) * Math.max(0, 1 - p.covered / Math.max(1, target)) * 5;
        }
        const sameCurve = curveCounts[Math.min(6, Math.floor(c.v))] ?? 0;
        if (s !== 'L') value -= sameCurve * .18;
        if (s === 'L') value += Number((c.p ?? 0).toString(2).replace(/0/g, '').length >= 2) * 3;
        if (s === 'M') value -= (goldCounts.get(c.c) ?? 0) * 2;
        return value;
      };
      const ranked = remaining.map(card => ({ card, score: score(card) })).sort((a, b) => b.score - a.score || a.card.n.localeCompare(b.card.n));
      chosen.add(ranked[0].card.o); used++;
    }
  }
  return [...chosen];
}
