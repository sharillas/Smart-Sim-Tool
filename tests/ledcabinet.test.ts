import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CABINET_FILE, cabinetsFromJson, cabinetsToJson, deriveRes, newCustomCabinet, validateCabinet } from '../src/core/ledcabinet';

const ok = () => newCustomCabinet({ brand: 'Marca', model: 'X1', w: 500, h: 500, d: 70, pitch: 1.953, res: [256, 256], kg: 6, power: { max: 100, avg: 40 } });

test('Cabinet genérico: resolução pelo passo real (500 ÷ 1,953 = 256; 250 ÷ 2,604 = 96)', () => {
  assert.deepEqual(deriveRes(500, 500, 1.953), [256, 256]);
  assert.deepEqual(deriveRes(500, 250, 2.604), [192, 96]);
  assert.deepEqual(deriveRes(1, 1, 5), [1, 1], 'mínimo de 1 px');
});

test('Cabinet genérico: validação em português, com aviso de passo incoerente', () => {
  assert.deepEqual(validateCabinet(ok()), []);
  const bad = { ...ok(), res: [263, 263] as [number, number] };
  assert.ok(validateCabinet(bad).some((m) => m.includes('passo')));
  assert.ok(validateCabinet({ ...ok(), model: ' ' }).length > 0);
  assert.ok(validateCabinet({ ...ok(), power: { max: 10, avg: 20 } }).length > 0);
  assert.ok(validateCabinet({ ...ok(), w: 0 }).length > 0);
});

test('Cabinet genérico: ida e volta por JSON, ids repetidos e entradas inválidas', () => {
  const a = ok(), b = { ...ok(), model: 'X2' };
  const back = cabinetsFromJson(cabinetsToJson([a, b]));
  assert.deepEqual(back.cabinets, [a, b]);
  assert.deepEqual(back.errors, []);
  assert.equal(JSON.parse(cabinetsToJson([a])).format, CABINET_FILE);
  const twin = cabinetsFromJson(JSON.stringify({ format: CABINET_FILE, cabinets: [{ ...a, id: 'k' }, { ...a, id: 'k' }] }));
  assert.equal(new Set(twin.cabinets.map((c) => c.id)).size, 2);
  const mixed = cabinetsFromJson(JSON.stringify({ format: CABINET_FILE, cabinets: [a, { id: 'lixo' }, b] }));
  assert.equal(mixed.cabinets.length, 2);
  assert.equal(mixed.errors.length, 1);
  const broken = cabinetsFromJson('{');
  assert.equal(broken.cabinets.length, 0);
  assert.equal(broken.errors.length, 1);
});
