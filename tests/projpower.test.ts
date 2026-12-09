import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject, newProjector } from '../src/core/model';
import { projectorPower, STECK_LIMIT } from '../src/core/projpower';
// Estes testes fixam números de corrente a cos φ = 1; o cos φ tem testes próprios em powerfactor.test.ts.
const plainProject = () => { const p = emptyProject(); p.settings.powerFactor = 1; return p; };

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const withPower = db.projectors.filter((p) => (p.power?.max ?? 0) > 0);
const mk = (n: number, model = withPower[0].id) => {
  const p = plainProject();
  for (let i = 0; i < n; i++) { const it = newProjector(i + 1, model, ''); p.items.push(it); }
  return p;
};

test('stecks: sem projetores não há circuitos', () => {
  const r = projectorPower(plainProject(), cat);
  assert.deepEqual([r.circuits.length, r.totalA, r.feedA], [0, [0, 0, 0], 0]);
});

test('stecks: cada projetor ligado tem o seu circuito, com a corrente = potência máx / tensão', () => {
  const p = mk(1), pw = withPower[0].power?.max ?? 0;
  const r = projectorPower(p, cat);
  assert.equal(r.circuits.length, 1);
  assert.ok(Math.abs(r.circuits[0].amps - pw / p.settings.mainsVoltage) < 1e-9);
  assert.equal(r.circuits[0].steck, r.circuits[0].amps <= STECK_LIMIT[16] ? 16 : 32);
});

test('stecks: projetores desligados ficam de fora', () => {
  const p = mk(2);
  (p.items[0] as { on: boolean }).on = false;
  assert.equal(projectorPower(p, cat).circuits.length, 1);
});

test('fases: a carga reparte-se por L1/L2/L3 e a diferença entre fases é no máximo a corrente do maior projetor', () => {
  const r = projectorPower(mk(7), cat);
  const [a, b, c] = r.totalA, big = Math.max(...r.circuits.map((x) => x.amps));
  assert.ok(Math.max(a, b, c) - Math.min(a, b, c) <= big + 1e-9);
  assert.ok(r.circuits.every((x) => [1, 2, 3].includes(x.phase)));
  assert.ok(Math.abs(a + b + c - r.circuits.reduce((t, x) => t + x.amps, 0)) < 1e-9);
});

test('alimentação: escolhe o menor quadro (16/32/63/125 A) cuja fase mais carregada fica a ≤ 95 %', () => {
  const r = projectorPower(mk(7), cat);
  assert.ok([16, 32, 63, 125].includes(r.feedA));
  assert.ok(Math.max(...r.totalA) <= r.feedA * 0.95 + 1e-9);
  const idx = [16, 32, 63, 125].indexOf(r.feedA);
  if (idx > 0) assert.ok(Math.max(...r.totalA) > [16, 32, 63, 125][idx - 1] * 0.95);
});

test('stecks: um projetor acima de 32 A avisa que não cabe num steck', () => {
  const p = mk(1);
  p.settings.mainsVoltage = 5; // força corrente enorme
  const r = projectorPower(p, cat);
  assert.ok(r.warnings.some((w) => w.includes('32 A')));
});

test('stecks: acima de 95 % de 16 A (a regra das fases) já pede o steck de 32 A', () => {
  const p = mk(1), watts = withPower[0].power?.max ?? 0;
  p.settings.mainsVoltage = watts / 15.6; // 15,6 A: > 15,2 A (95 % de 16 A) mas ≤ 16 A
  assert.equal(projectorPower(p, cat).circuits[0].steck, 32);
  p.settings.mainsVoltage = watts / 15.0;
  assert.equal(projectorPower(p, cat).circuits[0].steck, 16);
});

test('alimentação: com a tensão de rede a 0 não inventa circuitos nem um quadro de 16 A, e avisa', () => {
  const p = mk(1);
  p.settings.mainsVoltage = 0;
  const r = projectorPower(p, cat);
  assert.deepEqual([r.circuits.length, r.feedA], [0, 0]);
  assert.ok(r.warnings.some((w) => /tensão/i.test(w)));
});
