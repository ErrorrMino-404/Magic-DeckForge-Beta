// Mazzi salvati: conversione, reidratazione e compatibilita' dei backup.
// Tutto quello che si prova qui e' logica pura: nessun IndexedDB, nessuna UI.
import { toSaved, rehydrate, defaultDeckName, MAX_DECK_CARDS } from '../app/src/decks-store.ts';
import {
  BACKUP_VERSION, SUPPORTED_BACKUP_VERSIONS, validateBackup,
} from '../app/src/collection-backup.ts';
import type { BuiltDeck } from '../app/src/engine/build.ts';
import type { Card, SavedDeck } from '../app/src/types.ts';

let pass = 0, fail = 0;
const check = (name: string, cond: boolean, detail = '') => {
  if (cond) { pass++; console.log(`  OK   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ' -- ' + detail : ''}`); }
};

const card = (o: string, n = o): Card => ({
  o, n, s: 'xxxxx', m: '{1}{R}', v: 2, t: 'Creature', x: '', c: 8, i: 8, l: 1, r: 1,
});

const commander = card('CMD', 'Krenko, Mob Boss');
const spells = Array.from({ length: 62 }, (_, i) => card('S' + i, 'Magia ' + i));
const lands = Array.from({ length: 20 }, (_, i) => card('L' + i, 'Terra ' + i));

const built = {
  commander,
  spells,
  lands,
  basics: [{ name: 'Mountain', color: 'R', count: 17 }],
  roles: {} as BuiltDeck['roles'],
  bracket: {
    bracket: 3, target: 3, reasons: [], violations: [],
    counts: { gameChangers: [], massLandDenial: [], extraTurns: [], tutors: [] },
  },
  curve: [0, 0, 62, 0, 0, 0, 0, 0],
  avgMv: 2,
  sources: {},
  score: 1,
  poolSize: 500,
  notes: [],
} as unknown as BuiltDeck;

console.log('=== conversione in mazzo salvato ===');
const saved = toSaved(built, '  Krenko Goblin  ', 1000, 'deck-1');
check('il nome viene ripulito dagli spazi', saved.name === 'Krenko Goblin', `ottenuto "${saved.name}"`);
check('salva solo identificatori, non carte',
  typeof saved.spells[0] === 'string' && saved.spells.length === 62);
check('il comandante e un oracle_id', saved.commander === 'CMD');
check('le terre base restano con nome e quantita',
  saved.basics.length === 1 && saved.basics[0].count === 17);
// Il bracket salvato e' quello *richiesto*: il bracket effettivo si ricalcola
// dalle carte a ogni apertura, come la curva e i ruoli.
check('il bracket richiesto viene salvato', saved.bracket === 3, `ottenuto ${saved.bracket}`);
check('createdAt e updatedAt coincidono alla creazione', saved.createdAt === saved.updatedAt);

const senzaNome = toSaved(built, '   ', 1000, 'deck-2');
check('nome vuoto ricade sul comandante',
  senzaNome.name === defaultDeckName(built), `ottenuto "${senzaNome.name}"`);
const lungo = toSaved(built, 'x'.repeat(400), 1000, 'deck-3');
check('nome troppo lungo viene troncato', lungo.name.length === 120);

console.log('\n=== reidratazione contro l indice ===');
const index = new Map<string, Card>([[commander.o, commander], ...spells.map(c => [c.o, c] as const), ...lands.map(c => [c.o, c] as const)]);
const full = rehydrate(saved, index);
check('ritrova tutte le carte', full.missing.length === 0, `mancanti: ${full.missing.length}`);
check('il totale torna a 100', full.total === 100, `ottenuto ${full.total}`);
check('il comandante e risolto', full.commander?.n === 'Krenko, Mob Boss');

// Una carta sparisce dall'indice: deve essere segnalata, non ignorata.
const ridotto = new Map(index);
ridotto.delete('S0');
ridotto.delete('L0');
const parziale = rehydrate(saved, ridotto);
check('le carte assenti vengono elencate',
  parziale.missing.length === 2 && parziale.missing.includes('S0'),
  `mancanti: ${JSON.stringify(parziale.missing)}`);
check('il totale scende di conseguenza', parziale.total === 98, `ottenuto ${parziale.total}`);

const senzaComandante = rehydrate(saved, new Map());
check('indice vuoto non manda in errore',
  senzaComandante.commander === undefined && senzaComandante.total === 17);

console.log('\n=== backup: versione 2 ===');
const v2 = validateBackup({
  version: 2, exportedAt: 1, owned: [{ o: 'A', qty: 1, foil: 0, addedAt: 1 }], decks: [saved],
});
check('un backup v2 con mazzi passa', v2.ok, v2.ok ? '' : v2.error);
check('i mazzi sopravvivono alla validazione', v2.ok && v2.backup.decks.length === 1);

console.log('\n=== backup: i vecchi restano leggibili ===');
check('la versione corrente e 2', BACKUP_VERSION === 2);
check('accettiamo ancora la versione 1', SUPPORTED_BACKUP_VERSIONS.includes(1));
const v1 = validateBackup({ version: 1, exportedAt: 1, owned: [{ o: 'A', qty: 2, foil: 0, addedAt: 1 }] });
check('un backup v1 senza mazzi passa', v1.ok, v1.ok ? '' : v1.error);
check('e viene normalizzato con zero mazzi', v1.ok && Array.isArray(v1.backup.decks) && v1.backup.decks.length === 0);
check('le righe del v1 sono conservate', v1.ok && v1.backup.owned[0].qty === 2);

console.log('\n=== backup: mazzi malformati vengono respinti ===');
const bad = (patch: Partial<SavedDeck> | Record<string, unknown>, why: string) => {
  const r = validateBackup({ version: 2, exportedAt: 1, owned: [], decks: [{ ...saved, ...patch }] });
  check(why, !r.ok, r.ok ? 'accettato per sbaglio' : '');
};
bad({ id: '' }, 'ID vuoto');
bad({ name: '   ' }, 'nome di soli spazi');
bad({ format: 'modern' }, 'formato non supportato');
bad({ commander: 42 as unknown as string }, 'comandante non stringa');
bad({ spells: 'nope' as unknown as string[] }, 'magie non lista');
bad({ spells: Array.from({ length: MAX_DECK_CARDS + 1 }, (_, i) => 'S' + i) }, 'troppe magie');
bad({ basics: [{ name: 'Mountain', color: 'R', count: 0 }] }, 'terra base con quantita zero');
bad({ basics: [{ name: '', color: 'R', count: 3 }] }, 'terra base senza nome');
bad({ createdAt: -1 }, 'data negativa');

const dup = validateBackup({ version: 2, exportedAt: 1, owned: [], decks: [saved, saved] });
check('due mazzi con lo stesso ID vengono respinti', !dup.ok, dup.ok ? 'accettati' : '');

const versioneIgnota = validateBackup({ version: 99, exportedAt: 1, owned: [] });
check('una versione futura viene respinta', !versioneIgnota.ok);

console.log(`\ntotale: ${pass + fail}   passati: ${pass}   falliti: ${fail}`);
if (fail) process.exitCode = 1;
