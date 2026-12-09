import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { EquipmentDb, DbProjector } from '../src/core/db';
import { chassisOf, lensOptics } from '../src/core/projectoroptics';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;

test('lensOptics lê o tipo da lente', () => {
  assert.equal(lensOptics('Fixa (UST espelho)'), 'mirror');
  assert.equal(lensOptics('Fixa (UST 90°)'), 'ust90');
  assert.equal(lensOptics('Zoom (UST 90°)'), 'ust90');
  assert.equal(lensOptics('Fixa (UST)'), 'ust');
  for (const t of ['Zoom', 'Fixa', 'Zoom (longa)', '']) assert.equal(lensOptics(t), 'standard');
});

test('todos os projetores da base de dados têm chassis', () => {
  assert.equal(db.projectors.length, 57);
  for (const p of db.projectors) assert.ok(chassisOf(p), `${p.brand} ${p.model}`);
});

test('o chassis já definido mantém-se', () => {
  const withOwn = db.projectors.filter((p) => p.chassis);
  assert.ok(withOwn.length > 0);
  for (const p of withOwn) assert.equal(chassisOf(p), p.chassis);
});

test('chassis por família quando o modelo não define o seu', () => {
  const fake = (family: string): DbProjector => ({ ...db.projectors[0], chassis: undefined, family });
  assert.equal(chassisOf(fake('christie')), 'griffyn');
  assert.equal(chassisOf(fake('epson')), 'epsonpu');
  assert.equal(chassisOf(fake('pana')), 'panrq');
  assert.equal(chassisOf(fake('sony')), 'sonyl');
  assert.equal(chassisOf(fake('sonyf')), 'sonyl');
  assert.equal(chassisOf(fake('sonyp')), 'sonyp');
  assert.equal(chassisOf(fake('sonyfix')), 'sonyp');
});
