import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, defaultWiring, emptyProject } from '../src/core/model';
import { isCurved } from '../src/core/ledcurve';
import { analyzeRig } from '../src/core/rigging';
import { oxLayout } from '../src/core/prolightsox';
import { importLedwalls } from '../src/core/ledimport';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const wall = (over: Partial<LedWallItem> = {}): LedWallItem => ({
  id: 'L', type: 'ledwall', name: 'LED', panel: 'traulux-trent-26-flex', cols: 4, rows: 2, curveDeg: 0, brightnessPct: 100,
  pos: [0, 1, 0], rot: [0, 0, 0], wiring: defaultWiring(), rig: { mode: 'stack' }, ...over,
});

test('isCurved: só conta quando alguma junta é diferente de zero', () => {
  assert.equal(isCurved(wall()), false);
  assert.equal(isCurved(wall({ curveDeg: 5 })), true);
  assert.equal(isCurved(wall({ curveMode: 'joint', joints: [0, 0, 0], curveDeg: 5 })), false);
});

test('rigging avisa do ledwall curvo também no modo por junta', () => {
  const panel = cat.led('traulux-trent-26-flex')!;
  const r = analyzeRig(wall({ curveMode: 'joint', joints: [0, 5, 0] }), panel, emptyProject());
  assert.ok(r.warnings.some((x) => /curvo/.test(x)), r.warnings.join(' | '));
});

test('barras OX: ledwall com uma só junta torta usa uma barra por coluna', () => {
  const panel = cat.led('traulux-trent-26-flex')!;
  const bars = oxLayout(wall({ curveMode: 'joint', joints: [0, 5, 0] }), panel, 1).bars;
  assert.ok(bars.every((b) => b.n === 1));
});

test('importação para o LED Project avisa que a curvatura por junta fica só no 3D', () => {
  const p = emptyProject();
  p.items.push(wall({ curveMode: 'joint', joints: [0, 5, 0] }));
  const r = importLedwalls(p, cat);
  assert.ok(r.notes.some((x) => /curvatura/.test(x)), r.notes.join(' | '));
});
