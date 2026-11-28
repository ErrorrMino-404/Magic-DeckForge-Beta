// node --experimental-transform-types --experimental-loader ./pipeline/ts-extension-loader.mjs --test pipeline/commander-themes.test.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import type { Card } from '../app/src/types.ts';
import { buildCommanderDeck, deckTotal } from '../app/src/engine/build.ts';
import { isLandCard, type OwnedCard } from '../app/src/engine/commander.ts';
import { TagIndex } from '../app/src/engine/tagindex.ts';

const { cards }: { cards: Card[] } = JSON.parse(gunzipSync(readFileSync('data/cards.json.gz')).toString());
const { tags, byCard } = JSON.parse(gunzipSync(readFileSync('data/tags.json.gz')).toString());
const tagIndex = new TagIndex(tags, byCard);
const cardsByName = new Map(cards.map(card => [card.n, card]));

function named(name: string): Card {
  const card = cardsByName.get(name);
  assert.ok(card, `Carta mancante dal catalogo: ${name}`);
  return card;
}

const commander = named('Kambal, Consul of Allocation');
const packages = {
  tokens: {
    enablers: ['Raise the Alarm', 'Spectral Procession', 'Lingering Souls', 'Midnight Haunting', 'Call the Coppercoats', 'Secure the Wastes', 'Battle Screech', 'Resolute Reinforcements'],
    payoffs: ['Intangible Virtue', 'Anointed Procession', 'Divine Visitation', 'Mondrak, Glory Dominus', 'Rootborn Defenses', 'Securitron Squadron', 'Tocasia\'s Welcome'],
  },
  sacrifice: {
    enablers: ['Viscera Seer', 'Carrion Feeder', 'Woe Strider', 'Yahenni, Undying Partisan', 'Bartolomé del Presidio', 'Nantuko Husk'],
    payoffs: ['Blood Artist', 'Zulaport Cutthroat', 'Cruel Celebrant', 'Elas il-Kor, Sadistic Pilgrim', 'Syr Konrad, the Grim', 'Grave Pact', 'Dictate of Erebos', 'Midnight Reaper'],
  },
  lifegain: {
    enablers: ['Soul Warden', 'Soul\'s Attendant', 'Auriok Champion', 'Impassioned Orator', 'Healer\'s Hawk', 'Lone Rider // It That Rides as One', 'Sunscorch Regent', 'Daxos, Blessed by the Sun'],
    payoffs: ['Ajani\'s Pridemate', 'Cleric Class', 'Voice of the Blessed', 'Heliod, Sun-Crowned', 'Vito, Thorn of the Dusk Rose', 'Well of Lost Dreams', 'Dina, Soul Steeper', 'Archangel of Thune'],
  },
};
const packageNames = new Set(Object.values(packages).flatMap(({ enablers, payoffs }) => [...enablers, ...payoffs]));
const staples = ['Sol Ring', 'Arcane Signet', 'Orzhov Signet', 'Swords to Plowshares', 'Path to Exile', 'Damn', 'Anguished Unmaking', 'Sign in Blood', 'Night\'s Whisper', 'Command Tower', 'Orzhov Basilica'];
const excluded = {
  outOfIdentity: named('Chatterfang, Squirrel General'),
  illegal: named('Iona, Shield of Emeria'),
  bracket: named('Smothering Tithe'),
  unowned: named('Ophiomancer'),
};
const pinned = [named('Sol Ring'), named('Orzhov Basilica')];
const curated = [...new Set([...packageNames, ...staples])].map(named);
const filler = cards.filter(card =>
  card.o !== commander.o && (card.l & 1) && !(card.i & ~commander.i) && !isLandCard(card) &&
  !curated.includes(card) && !Object.values(excluded).includes(card) && card.e && card.e >= 1_000 && card.e <= 15_000);
// Sample across the catalog without relying on network requests or Math.random.
const sample = filler.filter((_, i) => i % Math.floor(filler.length / 105) === 0).slice(0, 105);
const owned: OwnedCard[] = [
  ...[commander, ...curated, ...sample, excluded.outOfIdentity, excluded.illegal, excluded.bracket].map(card => ({ card, qty: 1 })),
  { card: excluded.unowned, qty: 0 },
  { card: named('Plains'), qty: 20 },
  { card: named('Swamp'), qty: 20 },
  { card: named('Sol Ring'), qty: 2 },
];
const options = {
  assumeBasics: false,
  bracket: 2,
  pinned: [...pinned, ...Object.values(excluded)].map(card => card.o),
} as const;

test('Commander seleziona pacchetti distinti di carte reali a parità di collezione e comandante', () => {
  const build = (themeId?: string) =>
    buildCommanderDeck(owned, commander, tagIndex, { ...options, pinned: [...options.pinned], themeId });
  const normal = build();
  assert.deepEqual(build('tema-sconosciuto'), normal);
  const decks = Object.fromEntries(Object.keys(packages).map(id => [id, build(id)]));
  const lists = Object.fromEntries(Object.entries(decks).map(([id, deck]) => [id, new Set(deck.spells.map(card => card.n))]));
  for (const [id, deck] of Object.entries(decks)) {
    const selected = [deck.commander, ...deck.spells, ...deck.lands];
    assert.equal(deck.commander.o, commander.o);
    assert.equal(deckTotal(deck), 100);
    assert.equal(new Set(selected.map(card => card.o)).size, selected.length);
    assert.ok(selected.every(card => (card.l & 1) && !(card.i & ~commander.i)));
    assert.ok(selected.every(card => owned.some(row => row.card.o === card.o && row.qty > 0)));
    assert.ok(deck.basics.every(basic => basic.count <= 20 && ['Plains', 'Swamp'].includes(basic.name)));
    assert.deepEqual(deck.bracket.violations, []);
    for (const card of pinned) assert.ok(selected.some(pick => pick.o === card.o), card.n);
    for (const card of Object.values(excluded)) assert.ok(!selected.some(pick => pick.o === card.o), card.n);

    const { enablers, payoffs } = packages[id as keyof typeof packages];
    const picks = (names: string[], list: Set<string>) => names.filter(name => list.has(name)).length;
    assert.ok(picks(enablers, lists[id]) >= 3, `${id}: servono più attivatori`);
    assert.ok(picks(payoffs, lists[id]) >= 3, `${id}: servono più ricompense`);
    const matched = [...enablers, ...payoffs];
    for (const [otherId, otherList] of Object.entries(lists)) {
      if (id === otherId) continue;
      assert.ok(picks(matched, lists[id]) > picks(matched, otherList), `${id} rispetto a ${otherId}`);
      assert.ok([...lists[id]].filter(name => !otherList.has(name)).length >= 5, `${id} rispetto a ${otherId}`);
    }
  }
});

test('Un tema senza supporto conserva la lista adattata al comandante', () => {
  const vanilla: Card[] = Array.from({ length: 72 }, (_, i) => ({
    o: `vanilla-${i}`, n: `Creatura ${i}`, s: `vanilla-${i}`,
    m: '{2}{W}', v: 3, t: 'Creature — Human Soldier', x: '', c: 1, i: 1, l: 1, r: 0,
  }));
  const both: Card = {
    ...vanilla[71],
    x: 'When this creature enters, create a 1/1 white Soldier creature token.\nCreature tokens you control get +1/+1.',
  };
  for (const spells of [vanilla, [...vanilla.slice(0, -1), both]]) {
    const pool = [commander, ...spells].map(card => ({ card, qty: 1 }));
    const normal = buildCommanderDeck(pool, commander, tagIndex, { assumeBasics: true });
    const themed = buildCommanderDeck(pool, commander, tagIndex, { assumeBasics: true, themeId: 'tokens' });
    assert.equal(deckTotal(themed), 100);
    assert.deepEqual(themed.spells, normal.spells);
    assert.deepEqual(themed.basics, normal.basics);
    assert.ok(themed.notes.some(note => /mancano due carte distinte/i.test(note)));
  }
});

test('Una carta fissata che crea pedine rende competitiva una ricompensa complementare', () => {
  const card = (id: string, text = '', edhrec?: number): Card => ({
    o: id, n: id, s: id, m: '{4}{W}', v: 5, t: 'Enchantment', x: text,
    c: 1, i: 1, l: 1, r: 0, e: edhrec,
  });
  const fixed = Array.from({ length: 58 }, (_, i) => card(`Fissa ${i}`));
  const producer = card('Produttore', 'Create two 1/1 white Soldier creature tokens.');
  const neutral = card('Carta fissata neutra');
  const payoff = card('Ricompensa', 'Creature tokens you control get +1/+1.');
  const standalone = card('Alternativa generica', '', 41);
  const emptyTags = new TagIndex([], {});
  const build = (lastPinned: Card, themeId?: string) => buildCommanderDeck(
    [commander, ...fixed, lastPinned, payoff, standalone].map(entry => ({ card: entry, qty: 1 })),
    commander,
    emptyTags,
    { assumeBasics: true, themeId, pinned: [...fixed, lastPinned].map(entry => entry.o) },
  );
  assert.equal(build(neutral, 'tokens').spells.at(-1)?.o, standalone.o);
  assert.equal(build(producer).spells.at(-1)?.o, standalone.o);
  assert.equal(build(producer, 'tokens').spells.at(-1)?.o, payoff.o);
});
