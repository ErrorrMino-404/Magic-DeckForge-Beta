import assert from 'node:assert/strict';
import { createCardSearch } from '../app/src/card-search.ts';
import type { Card } from '../app/src/types.ts';

function card(n: string, x: string, localized: Partial<Card> = {}): Card {
  return { o: n, n, x, s: 'abc', m: '', v: 2, t: 'Instant', c: 2, i: 2, l: 1, r: 0, ...localized };
}

const drawTwo = card('Divination', 'Draw two cards.');
const drawOne = card('Opt', 'Scry 1.\nDraw a card.', { it: 'Optare', itx: 'Profetizza 1.\nPesca una carta.' });
const drawTrigger = card('The Locust God', 'Whenever you draw a card, create a 1/1 blue and red Insect creature token with flying and haste.');
const artifactRemoval = card('Abrade', 'Choose one —\n• Abrade deals 3 damage to target creature.\n• Destroy target artifact.');
const creatureRemoval = card('Doom Blade', 'Destroy target nonblack creature.');
const goblins = card('Dragon Fodder', 'Create two 1/1 red Goblin creature tokens.');
const forest = card('Forest', '({T}: Add {G}.)', { t: 'Basic Land — Forest' });
const birds = card('Birds of Paradise', 'Flying\n{T}: Add one mana of any color.', { t: 'Creature — Bird', k: ['Flying'] });

assert.equal(createCardSearch('OPTARE')(drawOne), 2);
assert.equal(createCardSearch('divina')(drawTwo), 2);
assert.equal(createCardSearch('  ')(drawTwo), 1);
assert.equal(createCardSearch('Profetizza 1')(drawOne), 1);
assert.equal(createCardSearch('scry 1')(drawOne), 1);
assert.deepEqual([drawOne, drawTwo, drawTrigger].filter(createCardSearch('mi serve pescare carte')), [drawOne, drawTwo]);
assert.deepEqual([drawOne, drawTwo].filter(createCardSearch('pesca 2 carte')), [drawTwo]);
assert.deepEqual([drawOne, drawTwo].filter(createCardSearch('draw cards')), [drawOne, drawTwo]);
assert.deepEqual([artifactRemoval, creatureRemoval].filter(createCardSearch('distruggere artefatti')), [artifactRemoval]);
assert.deepEqual([artifactRemoval, creatureRemoval].filter(createCardSearch('distruggere creature')), [creatureRemoval]);
assert.deepEqual([goblins, drawTrigger].filter(createCardSearch('creare pedine Goblin')), [goblins]);
assert.deepEqual([birds, drawTrigger].filter(createCardSearch('creature con volare')), [birds]);
assert.equal(createCardSearch('produrre mana verde')(forest), 1);
assert.deepEqual([forest, birds].filter(createCardSearch('ramp')), [birds]);
assert.equal(createCardSearch('pesca constructor')(drawOne), 0);
const tagged = card('Tagged Card', '');
assert.equal(createCardSearch('ramp', () => [{ s: 'mana-rock', d: '' }])(tagged), 1);

console.log('PASS: card search by name, localized rules, Italian effects, qualifiers and catalog roles.');
