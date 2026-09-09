// Tipi e tribu': prima su casi costruiti a mano, poi su tutto l'indice reale,
// perche' le type line di Magic sono piene di eccezioni che nessuno inventa.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import {
  primaryType, tribesOf, countByType, countByTribe, frontFace, TYPE_LABEL,
} from '../app/src/card-facets.ts';
import type { Card } from '../app/src/types.ts';

let pass = 0, fail = 0;
const check = (name: string, cond: boolean, detail = '') => {
  if (cond) { pass++; console.log(`  OK   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ' -- ' + detail : ''}`); }
};

const c = (t: string, n = 'X'): Card =>
  ({ o: n, n, s: 'x', m: '', v: 0, t, x: '', c: 0, i: 0, l: 1, r: 0 });

console.log('=== tipo principale ===');
check('creatura', primaryType(c('Creature — Goblin')) === 'creature');
check('istantaneo', primaryType(c('Instant')) === 'instant');
check('stregoneria', primaryType(c('Sorcery')) === 'sorcery');
check('incantesimo', primaryType(c('Enchantment — Aura')) === 'enchantment');
check('artefatto', primaryType(c('Artifact')) === 'artifact');
check('planeswalker', primaryType(c('Legendary Planeswalker — Jace')) === 'planeswalker');
check('terra', primaryType(c('Land')) === 'land');
check('battaglia', primaryType(c('Battle — Siege')) === 'battle');

console.log('\n=== tipi combinati: vince il piu specifico ===');
check('Artifact Creature e una creatura', primaryType(c('Artifact Creature — Golem')) === 'creature');
check('Enchantment Creature e una creatura', primaryType(c('Enchantment Creature — God')) === 'creature');
// Si gioca come terra e nelle liste conta fra le terre, come fa il motore.
check('Land Creature e una terra', primaryType(c('Land Creature — Forest Dryad')) === 'land');
check('Artifact Land e una terra', primaryType(c('Artifact Land')) === 'land');
check('Enchantment Artifact e un incantesimo', primaryType(c('Enchantment Artifact')) === 'enchantment');

console.log('\n=== doppia faccia: conta la faccia anteriore ===');
check('faccia anteriore estratta',
  frontFace(c('Creature — Human // Creature — Werewolf')) === 'Creature — Human');
check('DFC creatura // terra resta creatura',
  primaryType(c('Creature — Human // Land')) === 'creature');
check('DFC stregoneria // terra resta stregoneria',
  primaryType(c('Sorcery // Land')) === 'sorcery');

console.log('\n=== tribu ===');
check('sottotipo singolo', JSON.stringify(tribesOf(c('Creature — Goblin'))) === '["Goblin"]');
check('due sottotipi contano entrambi',
  JSON.stringify(tribesOf(c('Legendary Creature — Goblin Warrior'))) === '["Goblin","Warrior"]');
check('le non-creature non hanno tribu', tribesOf(c('Enchantment — Aura')).length === 0,
  'un Aura non e una tribu');
check('le terre non hanno tribu', tribesOf(c('Land — Forest')).length === 0);
check('una Land Creature conserva la tribu',
  JSON.stringify(tribesOf(c('Land Creature — Forest Dryad'))) === '["Forest","Dryad"]');
check('creatura senza sottotipi', tribesOf(c('Creature')).length === 0);

console.log('\n=== conteggi ===');
const collezione = [
  { card: c('Creature — Goblin Warrior', 'g1'), qty: 2 },
  { card: c('Creature — Goblin', 'g2'), qty: 1 },
  { card: c('Creature — Elf Druid', 'e1'), qty: 4 },
  { card: c('Instant', 'i1'), qty: 3 },
  { card: c('Enchantment', 'en1'), qty: 1 },
];
const perTipo = countByType(collezione);
check('le creature sommano le quantita',
  perTipo.find((x) => x.key === 'creature')?.count === 7,
  JSON.stringify(perTipo));
check('gli istantanei sono contati', perTipo.find((x) => x.key === 'instant')?.count === 3);
check('le creature vengono prima degli istantanei',
  perTipo.findIndex((x) => x.key === 'creature') < perTipo.findIndex((x) => x.key === 'instant'));
check('nessuna voce a zero', perTipo.every((x) => x.count > 0));

const perTribu = countByTribe(collezione, { min: 1 });
// Elf e Druid arrivano entrambe a 4: a parita' l'ordine e' alfabetico, quindi
// si controlla il conteggio, non la posizione.
check('Elf conta 4 ed e in testa a pari merito',
  perTribu.find((x) => x.key === 'Elf')?.count === 4 && perTribu[0].count === 4,
  JSON.stringify(perTribu));
check('Goblin somma le due carte (3)', perTribu.find((x) => x.key === 'Goblin')?.count === 3);
check('Warrior conta a parte (2)', perTribu.find((x) => x.key === 'Warrior')?.count === 2);
check('la soglia minima esclude le tribu rare',
  !countByTribe(collezione, { min: 3 }).some((x) => x.key === 'Warrior'));

console.log('\n=== sull indice reale ===');
const { cards }: { cards: Card[] } = JSON.parse(
  gunzipSync(readFileSync('data/build/cards.json.gz')).toString());

const tutte = cards.map((card) => ({ card, qty: 1 }));
const tipi = countByType(tutte);
console.log('  ' + tipi.map((t) => `${t.label} ${t.count.toLocaleString()}`).join(' · '));
const somma = tipi.reduce((a, t) => a + t.count, 0);
check('ogni carta riceve esattamente un tipo', somma === cards.length,
  `${somma} contro ${cards.length}`);
check('la voce "Altro" e trascurabile',
  (tipi.find((t) => t.key === 'other')?.count ?? 0) < cards.length * 0.01,
  `Altro: ${tipi.find((t) => t.key === 'other')?.count ?? 0}`);

const tribu = countByTribe(tutte, { min: 50, limit: 12 });
console.log('  tribu piu numerose: ' + tribu.map((t) => `${t.label} ${t.count}`).join(' · '));
for (const attesa of ['Goblin', 'Elf', 'Dwarf', 'Sliver', 'Zombie', 'Human']) {
  check(`${attesa} presente fra le tribu`, countByTribe(tutte, { min: 1 }).some((t) => t.key === attesa));
}
check('nessuna tribu assurda in testa',
  !tribu.some((t) => ['Aura', 'Equipment', 'Saga', 'Forest', 'Island'].includes(t.key)),
  JSON.stringify(tribu.map((t) => t.key)));
check('tutte le etichette di tipo sono tradotte',
  tipi.every((t) => TYPE_LABEL[t.key as keyof typeof TYPE_LABEL] === t.label));

console.log(`\ntotale: ${pass + fail}   passati: ${pass}   falliti: ${fail}`);
if (fail) process.exitCode = 1;
