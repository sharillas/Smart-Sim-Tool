import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import type { LedWallItem, ProjectorItem, TrussItem } from '../src/core/model';
import { inspectorCard } from '../src/core/inspector';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const PANEL = 'unilumin-upad3-26'; // 192 × 192 px por painel

const wall = (over: Partial<LedWallItem> = {}): LedWallItem => ({
  id: 'L', type: 'ledwall', name: 'Parede', panel: PANEL, cols: 24, rows: 8, curveDeg: 0, brightnessPct: 80, pos: [0, 0, 0], rot: [0, 0, 0], ...over,
});
const stat = (c: NonNullable<ReturnType<typeof inspectorCard>>, label: string) => c.stats.find((s) => s.label === label)?.value;

test('cartão de ledwall: nome, resolução, painéis e brilho', () => {
  const c = inspectorCard(wall(), cat)!;
  assert.equal(c.title, 'Parede');
  assert.equal(stat(c, 'Resolução'), `${(24 * 192).toLocaleString('pt-PT')} × ${(8 * 192).toLocaleString('pt-PT')} px`);
  assert.equal(stat(c, 'Painéis'), '24 × 8');
  assert.equal(stat(c, 'Brilho'), '80 %');
  assert.ok(c.subtitle.includes(db.led.find((x) => x.id === PANEL)!.model));
});

test('cartão de projetor: marca e modelo no subtítulo, resolução e lúmenes', () => {
  const p = db.projectors.find((x) => x.id === 'pt-rq25k')!;
  const item: ProjectorItem = {
    id: 'P', type: 'projector', name: 'Frente', model: p.id, lens: '', zoom: 0.5, shiftV: 0, shiftH: 0, color: '#fff', on: true, pos: [0, 0, 0], rot: [0, 0, 0],
  };
  const c = inspectorCard(item, cat)!;
  assert.equal(c.title, 'Frente');
  assert.equal(c.subtitle, `${p.brand} ${p.model}`);
  assert.equal(stat(c, 'Resolução'), `${p.res[0]} × ${p.res[1]}`);
  assert.equal(stat(c, 'Lúmenes'), `${p.lumens.toLocaleString('pt-PT')} lm`);
});

test('tipos sem resumo dão null', () => {
  const truss = { id: 'T', type: 'truss', name: 'Truss', pos: [0, 0, 0], rot: [0, 0, 0] } as unknown as TrussItem;
  assert.equal(inspectorCard(truss, cat), null);
});

test('painel desconhecido: cartão sem resolução e sem erro', () => {
  const c = inspectorCard(wall({ panel: 'nao-existe' }), cat)!;
  assert.equal(stat(c, 'Resolução'), undefined);
  assert.equal(stat(c, 'Brilho'), '80 %');
});

test('modelo de projetor desconhecido: cartão só com o nome', () => {
  const item = { id: 'P', type: 'projector', name: 'X', model: 'nao-existe', lens: '', zoom: 0, shiftV: 0, shiftH: 0, color: '#fff', on: true, pos: [0, 0, 0], rot: [0, 0, 0] } as ProjectorItem;
  const c = inspectorCard(item, cat)!;
  assert.equal(c.title, 'X');
  assert.deepEqual(c.stats, []);
});
