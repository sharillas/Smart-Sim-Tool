import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, defaultWiring, emptyProject } from '../src/core/model';
import { analyzeLedWall } from '../src/core/led';
import { analyzeProject } from '../src/core/report';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const settings = emptyProject().settings;
const M5 = 'yestech-mu-26', M10 = 'yestech-mu-26-1000';
const wall = (over: Partial<LedWallItem> = {}): LedWallItem => ({
  id: 'L', type: 'ledwall', name: 'LED', panel: M5, cols: 4, rows: 4, curveDeg: 0, brightnessPct: 100,
  pos: [0, 1, 0], rot: [0, 0, 0], wiring: defaultWiring(), ...over,
});

test('sem rowPanels os números são os de sempre', () => {
  const r = analyzeLedWall(wall(), cat, settings);
  assert.equal(r.heightM, 2);
  assert.equal(r.resY, 4 * 192);
  assert.equal(r.panels, 16);
  assert.equal(r.weightKg, 16 * 7.6);
  assert.equal(r.powerMaxW, 16 * 140);
});

test('3 linhas de 1 m e uma de 0,5 m somam por linha', () => {
  const r = analyzeLedWall(wall({ rowPanels: [M10, M10, M10, M5] }), cat, settings);
  assert.equal(r.panels, 16);
  assert.equal(r.heightM, 3.5);
  assert.equal(r.resY, 3 * 384 + 192);
  assert.ok(Math.abs(r.weightKg - 4 * (3 * 12.6 + 7.6)) < 1e-9);
  assert.equal(r.powerMaxW, 4 * (3 * 225 + 140));
  assert.equal(r.areaM2, 2 * 3.5);
});

test('os avisos das linhas aparecem na análise', () => {
  const r = analyzeLedWall(wall({ rowPanels: ['nao-existe'] }), cat, settings);
  assert.ok(r.warnings.some((x) => /^Linha 1:/.test(x)), r.warnings.join(' | '));
});

test('a lista de material separa os modelos de cabinet', () => {
  const p = emptyProject();
  p.items.push(wall({ rowPanels: [M10, M10, M10, M5] }));
  const bom = analyzeProject(p, cat).bom.filter((b) => b.kind === 'Painel LED');
  const qty = (m: string) => bom.find((b) => b.model === cat.led(m)!.model)?.qty;
  assert.equal(qty(M10), 12);
  assert.equal(qty(M5), 4);
});

import { importLedwalls } from '../src/core/ledimport';
test('importação para o LED Project: cada linha vira peças do seu cabinet, empilhadas em altura', () => {
  const p = emptyProject();
  p.items.push(wall({ cols: 2, rows: 4, rowPanels: [M10, M10, M10, M5] }));
  importLedwalls(p, cat);
  const pieces = p.ledProject!.screens![0]!.pieces;
  assert.equal(pieces.length, 8);
  assert.deepEqual([...new Set(pieces.map((q) => `${q.cabinet}@${q.y}`))].sort(), [`${M10}@0`, `${M10}@1000`, `${M10}@2000`, `${M5}@3000`].sort());
});
test('importação sem linhas mistas é igual à de sempre', () => {
  const p = emptyProject();
  p.items.push(wall({ cols: 2, rows: 2 }));
  importLedwalls(p, cat);
  assert.deepEqual(p.ledProject!.screens![0]!.pieces.map((q) => [q.cabinet, q.x, q.y]), [[M5, 0, 0], [M5, 500, 0], [M5, 0, 500], [M5, 500, 500]]);
});

import { analyzeRig } from '../src/core/rigging';
import { rowSpecs } from '../src/core/ledrows';
test('rigging: peso e altura do ledwall misto somam as linhas', () => {
  const w = wall({ cols: 2, rows: 4, rowPanels: [M10, M10, M10, M5], rig: { mode: 'stack' } });
  const r = analyzeRig(w, cat.led(M5), emptyProject(), () => 0, rowSpecs(w, cat));
  assert.ok(Math.abs(r.ledKg - 2 * (3 * 12.6 + 7.6)) < 1e-9);
  assert.ok(Math.abs(r.columnKg - (3 * 12.6 + 7.6)) < 1e-9);
});
