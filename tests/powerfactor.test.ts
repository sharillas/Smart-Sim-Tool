import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, defaultWiring, emptyProject } from '../src/core/model';
import { ampVoltage, powerFactor } from '../src/core/powerfactor';
import { analyzeLedWall, CIRCUIT_LOAD } from '../src/core/led';
import { analyzeWiring } from '../src/core/wiring';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const st = (powerFactor?: number) => ({ ...emptyProject().settings, powerFactor });
const wall = (): LedWallItem => ({
  id: 'L', type: 'ledwall', name: 'LED', panel: 'yestech-mu-26', cols: 8, rows: 4, curveDeg: 0, brightnessPct: 100,
  pos: [0, 1, 0], rot: [0, 0, 0], wiring: defaultWiring(),
});

test('projetos novos trazem cos φ 0,9; sem o campo vale 1 (os antigos não mudam ao abrir)', () => {
  assert.equal(emptyProject().settings.powerFactor, 0.9);
  assert.equal(powerFactor(st()), 1);
  assert.equal(ampVoltage(st()), 230);
});

test('valores absurdos de cos φ ficam entre 0,1 e 1', () => {
  assert.equal(powerFactor(st(3)), 1);
  assert.equal(powerFactor(st(0)), 0.1);
  assert.equal(powerFactor(st(NaN)), 1);
});

test('1 000 W a 230 V com cos φ 0,9 dão 4,83 A', () => {
  const v = ampVoltage(st(0.9));
  assert.ok(Math.abs(1000 / v - 4.831) < 0.001);
});

test('ledwall: a corrente sobe com cos φ < 1 e com cos φ 1 fica como antes', () => {
  const s1 = { ...emptyProject().settings, powerFactor: 1 }, s9 = { ...emptyProject().settings, powerFactor: 0.9 };
  const a = analyzeLedWall(wall(), cat, s1), b = analyzeLedWall(wall(), cat, s9);
  assert.equal(a.currentMaxA, a.powerMaxW / 230);
  assert.ok(Math.abs(b.currentMaxA - b.powerMaxW / 207) < 1e-9);
  assert.ok(b.circuits16A >= a.circuits16A);
});

test('cablagem: a capacidade do circuito é V · A · carga · cos φ', () => {
  const s = { ...emptyProject().settings, powerFactor: 0.9 };
  const r = analyzeWiring(wall(), cat, s)!;
  assert.ok(Math.abs(r.circuitW - 230 * defaultWiring().circuitA * CIRCUIT_LOAD * 0.9) < 1e-9);
});

import { voltageLabel } from '../src/core/powerfactor';
test('voltageLabel: tensão e, quando é menor que 1, o cos φ com vírgula', () => {
  assert.equal(voltageLabel(st()), '230 V');
  assert.equal(voltageLabel(st(1)), '230 V');
  assert.equal(voltageLabel(st(0.9)), '230 V · cos φ 0,9');
  assert.equal(voltageLabel(st(0.85)), '230 V · cos φ 0,85');
});
