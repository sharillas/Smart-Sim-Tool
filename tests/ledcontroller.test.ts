import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, defaultWiring, emptyProject } from '../src/core/model';
import { analyzeWiring } from '../src/core/wiring';
import { controllerLabel, tileChains } from '../src/core/ledpattern';
import { pieceLabel } from '../src/core/ledscreenpattern';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const settings = emptyProject().settings;
const wall = (over: Partial<NonNullable<LedWallItem['wiring']>> = {}): LedWallItem => ({
  id: 'L', type: 'ledwall', name: 'LED', panel: 'yestech-mu-26', cols: 8, rows: 4, curveDeg: 0, brightnessPct: 100,
  pos: [0, 1, 0], rot: [0, 0, 0], wiring: { ...defaultWiring(), processor: 'novastar-mx40-pro', ...over },
});

test('tileChains por controladora: as colunas da 1.ª fatia vão para a controladora 0 e as da 2.ª para a 1', () => {
  const wr = analyzeWiring(wall({ controllers: 2 }), cat, settings)!;
  assert.equal(wr.units.length, 2);
  const c = tileChains(wr, 'controller');
  assert.equal(c.length, 32);
  assert.equal(c[0].chain, 0);          // coluna 0, linha 0
  assert.equal(c[7].chain, 1);          // coluna 7, linha 0
  assert.ok(c.every((x) => x.chain >= 0));
  assert.deepEqual([...new Set(c.map((x) => x.chain))].sort(), [0, 1]);
});

test('tileChains por controladora: uma só controladora pinta tudo com a 0', () => {
  const wr = analyzeWiring(wall(), cat, settings)!;
  assert.deepEqual([...new Set(tileChains(wr, 'controller').map((x) => x.chain))], [0]);
});

test('sem controladora escolhida não há mapa (tudo sem ligação)', () => {
  const wr = analyzeWiring(wall({ processor: '' }), cat, settings)!;
  assert.ok(tileChains(wr, 'controller').every((x) => x.chain === -1));
});

test('etiqueta «MCTRL 01»', () => {
  assert.equal(controllerLabel(0), 'MCTRL 01');
  assert.equal(controllerLabel(11), 'MCTRL 12');
  assert.equal(pieceLabel('port', { col: 0, row: 0 } as never, 4, { chain: 1, index: 3 }, 'controller'), 'MCTRL 02');
});

import { controllerLegend } from '../src/core/ledpattern';
import { CHAIN_COLORS } from '../src/core/wiring';

test('legenda do mapa por controladora: uma entrada por controladora, com a cor do mapa', () => {
  const wr = analyzeWiring(wall({ controllers: 2 }), cat, settings)!;
  const lg = controllerLegend(wr);
  const model = wr.processor!.model;
  assert.ok(model);
  assert.deepEqual(lg.map((x) => x.label), [`MCTRL 01 · ${model}`, `MCTRL 02 · ${model}`]);
  assert.deepEqual(lg.map((x) => x.color), [CHAIN_COLORS[0], CHAIN_COLORS[1]]);
  assert.equal(new Set(lg.map((x) => x.color)).size, 2);
  assert.deepEqual(controllerLegend(analyzeWiring(wall(), cat, settings)!).map((x) => x.label), [`MCTRL 01 · ${model}`]);
  assert.deepEqual(controllerLegend({ units: [{ index: 0 }] }).map((x) => x.label), ['MCTRL 01']); // sem modelo: só o nome do mapa
});
