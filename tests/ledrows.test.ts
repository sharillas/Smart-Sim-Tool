import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, defaultWiring } from '../src/core/model';
import { rowCompatible, rowIssues, rowSpecs } from '../src/core/ledrows';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const M5 = 'yestech-mu-26', M10 = 'yestech-mu-26-1000';
const wall = (over: Partial<LedWallItem> = {}): LedWallItem => ({
  id: 'L', type: 'ledwall', name: 'LED', panel: M5, cols: 4, rows: 4, curveDeg: 0, brightnessPct: 100,
  pos: [0, 1, 0], rot: [0, 0, 0], wiring: defaultWiring(), ...over,
});

test('sem rowPanels todas as linhas são o painel do ledwall', () => {
  const r = rowSpecs(wall(), cat);
  assert.equal(r.length, 4);
  assert.deepEqual(r.map((x) => x.y0), [0, 0.5, 1, 1.5]);
  assert.ok(r.every((x) => x.panel.id === M5 && x.h === 0.5));
});

test('3 linhas de 1 m e uma de 0,5 m: y0 e h por linha', () => {
  const r = rowSpecs(wall({ rows: 4, rowPanels: [M10, M10, M10, M5] }), cat);
  assert.deepEqual(r.map((x) => x.y0), [0, 1, 2, 3]);
  assert.deepEqual(r.map((x) => x.h), [1, 1, 1, 0.5]);
});

test('rowPanels mais curto ou mais comprido do que rows normaliza', () => {
  assert.deepEqual(rowSpecs(wall({ rows: 3, rowPanels: [M10] }), cat).map((x) => x.panel.id), [M10, M5, M5]);
  assert.deepEqual(rowSpecs(wall({ rows: 2, rowPanels: [M10, M5, M10, M10] }), cat).map((x) => x.panel.id), [M10, M5]);
});

test('painel de outra largura ou pitch gera aviso «Linha N» e usa o painel base', () => {
  const other = db.led.find((l) => l.panel.w !== 500 && l.id !== M5)!.id;
  const it = wall({ rows: 3, rowPanels: [M5, M5, other] });
  assert.equal(rowSpecs(it, cat)[2].panel.id, M5);
  const w = rowIssues(it, cat);
  assert.equal(w.length, 1);
  assert.match(w[0], /^Linha 3:/);
});

test('id desconhecido: aviso e painel base', () => {
  const it = wall({ rows: 2, rowPanels: ['nao-existe', M5] });
  assert.equal(rowSpecs(it, cat)[0].panel.id, M5);
  assert.match(rowIssues(it, cat)[0], /^Linha 1: .*nao-existe/);
});

test('rowCompatible: mesma largura, mesma resolução horizontal e mesmo pitch', () => {
  const a = cat.led(M5)!, b = cat.led(M10)!;
  assert.equal(rowCompatible(a, b), true);
  assert.equal(rowCompatible(a, { ...b, pitch: 3.9 }), false);
  assert.equal(rowCompatible(a, { ...b, res: [200, 384] }), false);
});

test('cabinets de canto ignoram as linhas mistas com aviso', () => {
  const it = wall({ panel: 'traulux-trent-26-canto', rows: 2, rowPanels: ['traulux-trent-26-canto', M5] });
  assert.ok(rowSpecs(it, cat).every((x) => x.panel.id === 'traulux-trent-26-canto'));
  assert.ok(rowIssues(it, cat).some((x) => /canto/.test(x)));
});

test('sem rowPanels não há avisos', () => assert.deepEqual(rowIssues(wall(), cat), []));

import { wallHeightM } from '../src/core/ledrows';
import { tileRectRows } from '../src/core/ledpattern';
test('wallHeightM soma as alturas das linhas', () => {
  assert.equal(wallHeightM(wall({ rows: 4, rowPanels: [M10, M10, M10, M5] }), cat), 3.5);
  assert.equal(wallHeightM(wall(), cat), 2);
});
test('tileRectRows: retângulos em píxeis com linhas de alturas diferentes (linha 0 em baixo)', () => {
  const px = [384, 384, 384, 192]; // de baixo para cima
  const t = (i: number) => tileRectRows(i, 4, px, 192);
  assert.deepEqual(t(0), { x: 0, y: 960, w: 192, h: 384, col: 0, row: 0 });
  assert.deepEqual(t(15), { x: 576, y: 0, w: 192, h: 192, col: 3, row: 3 });
  assert.deepEqual(t(5), { x: 192, y: 576, w: 192, h: 384, col: 1, row: 1 });
});

import { setRowPanel } from '../src/core/ledrows';
test('setRowPanel: grava a linha, preenche o resto com o cabinet do ledwall e apaga o campo quando fica tudo igual', () => {
  const it = wall({ rows: 3 });
  setRowPanel(it, 1, M10);
  assert.deepEqual(it.rowPanels, [M5, M10, M5]);
  setRowPanel(it, 1, M5);
  assert.equal(it.rowPanels, undefined);
  setRowPanel(it, 7, M10); // fora do intervalo: ignora
  assert.equal(it.rowPanels, undefined);
});
