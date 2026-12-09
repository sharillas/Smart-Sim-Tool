import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, defaultWiring, emptyProject } from '../src/core/model';
import { analyzeWiring, autoChains } from '../src/core/wiring';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const settings = emptyProject().settings;
const M5 = 'yestech-mu-26', M10 = 'yestech-mu-26-1000';
const wall = (over: Partial<LedWallItem> = {}): LedWallItem => ({
  id: 'L', type: 'ledwall', name: 'LED', panel: M5, cols: 4, rows: 4, curveDeg: 0, brightnessPct: 100,
  pos: [0, 1, 0], rot: [0, 0, 0], wiring: defaultWiring(), ...over,
});

test('autoChains com pesos: a capacidade conta a carga de cada tile', () => {
  const w = [4, 4, 4, 4, 2, 2]; // 2 colunas × 3 linhas, a linha 2 pesa metade
  assert.deepEqual(autoChains(2, 3, 'bl', 'h', 12, w), [[0, 1], [2, 3, 5, 4]]);
  // sem pesos continua a contar tiles
  assert.deepEqual(autoChains(2, 3, 'bl', 'h', 4), [[0, 1, 3, 2], [4, 5]]);
});

test('ledwall misto: píxeis e watts somam os de cada linha', () => {
  const r = analyzeWiring(wall({ rowPanels: [M10, M10, M10, M5] }), cat, settings)!;
  assert.equal(r.totalPixels, 4 * (3 * 192 * 384 + 192 * 192));
  assert.equal(r.resY, 3 * 384 + 192);
  assert.equal(r.data.reduce((a, c) => a + c.load, 0), r.totalPixels);
  assert.equal(r.power.reduce((a, c) => a + c.load, 0), 4 * (3 * 225 + 140));
  assert.equal(r.unassignedData.length + r.unassignedPower.length, 0);
});

test('ledwall misto: o recorte da controladora tem a altura em píxeis de cada linha', () => {
  const wiring = { ...defaultWiring(), processor: 'novastar-mx40-pro' };
  const r = analyzeWiring(wall({ wiring, rowPanels: [M10, M10, M10, M5] }), cat, settings)!;
  const u = r.units[0];
  assert.ok(u, 'a controladora devia ter recorte');
  assert.equal(u.h, 3 * 384 + 192);
  assert.equal(u.y, 0);
  assert.equal(u.pixels, r.totalPixels);
});

test('sem rowPanels o resultado é o de sempre', () => {
  const r = analyzeWiring(wall(), cat, settings)!;
  assert.equal(r.totalPixels, 16 * 192 * 192);
  assert.equal(r.tilePixels, 192 * 192);
  assert.equal(r.resY, 4 * 192);
});
