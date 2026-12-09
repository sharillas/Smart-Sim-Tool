import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, defaultWiring, emptyProject } from '../src/core/model';
import { analyzeLedWall, ledColumns } from '../src/core/led';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const settings = emptyProject().settings;
const wall = (over: Partial<LedWallItem> = {}): LedWallItem => ({
  id: 'L', type: 'ledwall', name: 'LED', panel: 'traulux-trent-26-flex', cols: 4, rows: 2, curveDeg: 0, brightnessPct: 100,
  pos: [0, 1, 0], rot: [0, 0, 0], wiring: defaultWiring(), ...over,
});
const yaws = (it: LedWallItem) => ledColumns(it, cat.led(it.panel)!).map((f) => Math.round(f.yawDeg * 1000) / 1000);

test('modo fixo: as colunas giram como antes (rumos de ±2,5° e ±7,5° para 5° por junta)', () => {
  assert.deepEqual(yaws(wall({ curveDeg: 5 })), [7.5, 2.5, -2.5, -7.5]);
});

test('modo por junta: o rumo de cada coluna soma as juntas e fica centrado', () => {
  assert.deepEqual(yaws(wall({ curveMode: 'joint', joints: [10, 0, -10], curveDeg: 0 })), [5, -5, -5, 5]);
});

test('modo por junta com simetria: a metade direita repete a esquerda', () => {
  const a = yaws(wall({ curveMode: 'joint', mirror: true, joints: [10, 5, 99], curveDeg: 0 }));
  const b = yaws(wall({ curveMode: 'joint', joints: [10, 5, 10], curveDeg: 0 }));
  assert.notDeepEqual(a, [0, 0, 0, 0]);
  assert.deepEqual(a, b);
});

test('análise por junta: avisa pela junta (J02) e não pela curvatura fixa', () => {
  const w = analyzeLedWall(wall({ curveMode: 'joint', joints: [5, 7, 10], curveDeg: 0 }), cat, settings).warnings;
  assert.ok(w.some((x) => /J02/.test(x) && /degraus/.test(x)), w.join(' | '));
  assert.ok(!w.some((x) => /J01|J03/.test(x)));
});

test('análise por junta: a corda encurta com a curvatura', () => {
  const flat = analyzeLedWall(wall(), cat, settings);
  const bent = analyzeLedWall(wall({ curveMode: 'joint', joints: [15, 15, 15] }), cat, settings);
  assert.ok(bent.chordM < flat.chordM);
});

test('cabinets de canto ignoram o modo por junta e avisam', () => {
  const corner = { panel: 'traulux-trent-26-canto', cols: 3, curveDeg: 0 } as const;
  const fixed = yaws(wall({ ...corner }));
  const joint = yaws(wall({ ...corner, curveMode: 'joint', joints: [10, 20] }));
  assert.deepEqual(joint, fixed);
  const w = analyzeLedWall(wall({ ...corner, curveMode: 'joint', joints: [10, 20] }), cat, settings).warnings;
  assert.ok(w.some((x) => /canto/.test(x) && /junta/.test(x)), w.join(' | '));
});
