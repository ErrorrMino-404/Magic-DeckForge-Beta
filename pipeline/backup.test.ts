import assert from 'node:assert/strict';
import type { Owned } from '../app/src/types.ts';
import {
  BACKUP_VERSION,
  MAX_BACKUP_BYTES,
  parseBackupText,
  validateBackup,
  serializeBackup,
} from '../app/src/collection-backup.ts';

const row = (o: string, qty = 2, foil = 1): Owned => ({ o, qty, foil, addedAt: 123 });
const valid = { version: BACKUP_VERSION, exportedAt: 456, owned: [row('known'), row('unknown', 3, 0)] };
// Dalla versione 2 il backup porta anche i mazzi. Un payload senza la chiave
// resta valido - i backup vecchi devono restare importabili - ma il risultato
// normalizzato la contiene sempre, vuota.
const normalized = { ...valid, decks: [] };

function expectInvalid(name: string, value: unknown) {
  const result = validateBackup(value);
  assert.equal(result.ok, false, name);
}

assert.deepEqual(validateBackup(valid), { ok: true, backup: normalized });
assert.deepEqual(parseBackupText(JSON.stringify(valid)), { ok: true, backup: normalized });
expectInvalid('rejects malformed payload', { version: BACKUP_VERSION, owned: [{}] });
expectInvalid('rejects duplicate IDs', { ...valid, owned: [row('same'), row('same')] });
expectInvalid('rejects negative quantity', { ...valid, owned: [{ ...row('x'), qty: -1 }] });
expectInvalid('rejects fractional quantity', { ...valid, owned: [{ ...row('x'), qty: 1.5 }] });
expectInvalid('rejects negative foil', { ...valid, owned: [{ ...row('x'), foil: -1 }] });
expectInvalid('rejects foil above quantity', { ...valid, owned: [{ ...row('x'), qty: 1, foil: 2 }] });
expectInvalid('rejects fractional addedAt', { ...valid, owned: [{ ...row('x'), addedAt: 1.5 }] });
assert.equal(parseBackupText('{not json').ok, false);
assert.equal(parseBackupText('x'.repeat(MAX_BACKUP_BYTES + 1)).ok, false);

console.log('backup.test.ts: all regression tests passed');

assert.deepEqual(parseBackupText(serializeBackup(valid)), { ok: true, backup: normalized });
const oversized = { ...valid, owned: Array.from({ length: 30000 }, (_, i) => row(String(i).padEnd(200, "x"))) };
assert.equal(validateBackup(oversized).ok, true);
assert.throws(() => serializeBackup(oversized), /troppo grande/);
