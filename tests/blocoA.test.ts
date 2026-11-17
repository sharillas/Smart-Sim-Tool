import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, ProjectorItem, defaultWiring, demoProject, emptyProject } from '../src/core/model';
import { clampShift, shiftComboHigh } from '../src/core/optics';
import { ledSpacing, analyzeLedWall } from '../src/core/led';
import { analyzeWiring } from '../src/core/wiring';
import { controllerCsv, flavourOf } from '../src/core/ledexport';
import { projectorsCsv, sceneObj } from '../src/core/sceneexport';
import { analyzeProject } from '../src/core/report';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const S = { mainsVoltage: 230, ambientLux: 0 };
const proj = (over: Partial<ProjectorItem> = {}): ProjectorItem => ({
  id: 'p', type: 'projector', name: 'P1', model: 'pt-rq25k', lens: 'ET-D75LE20', zoom: 0.5, shiftV: 0, shiftH: 0, color: '#fff', on: true,
  pos: [0, 3, 12], rot: [0, 0, 0], ...over,
});
const wall = (id: string, x: number, y: number, over: Partial<LedWallItem> = {}): LedWallItem => ({
  id, type: 'ledwall', name: id, panel: 'traulux-trent-26-reto', cols: 4, rows: 3, curveDeg: 0, brightnessPct: 100, pos: [x, y, 0], rot: [0, 0, 0], ...over,
});

test('Lens shift trancado à gama da lente', () => {
  // ET-D75LE20: V ±66 %, H ±24 %.
  assert.deepEqual(clampShift(proj({ shiftV: 40, shiftH: -10 }), cat), { v: 40, h: -10, msg: null });
  const c = clampShift(proj({ shiftV: 90, shiftH: -30 }), cat);
  assert.equal(c.v, 66);
  assert.equal(c.h, -24);
  assert.match(c.msg!, /ET-D75LE20/);
  assert.deepEqual(clampShift(proj({ lens: 'nao-existe', shiftV: 500 }), cat).v, 500, 'sem lente não mexe');
  // Envolvente em losango: só avisa quando os dois eixos estão perto do máximo.
  const r = { v: [-66, 66] as [number, number], h: [-24, 24] as [number, number] };
  assert.equal(shiftComboHigh(r, 66, 0), false);
  assert.equal(shiftComboHigh(r, 33, 12), false);
  assert.equal(shiftComboHigh(r, 50, 12), true);
});

test('Paredes LED: altura ao chão e distância às vizinhas', () => {
  // Painel 0,5 × 0,5 m: parede 4×3 = 2 × 1,5 m.
  const ws = [wall('A', 0, 1.75), wall('B', 2.5, 1.75), wall('C', 0, 3.75), wall('D', 9, 1.75, { rot: [30, 0, 0] })];
  const res = ws.map((w) => analyzeLedWall(w, cat, S));
  const sp = ledSpacing(ws, res);
  const A = sp.find((x) => x.id === 'A')!;
  assert.ok(Math.abs(A.floorM - 1) < 1e-9);
  assert.equal(A.right!.name, 'B');
  assert.ok(Math.abs(A.right!.gapM - 0.5) < 1e-9, 'B começa 0,5 m depois de A');
  assert.equal(A.above!.name, 'C');
  assert.ok(Math.abs(A.above!.gapM - 0.5) < 1e-9);
  assert.equal(sp.find((x) => x.id === 'B')!.right, null, 'D está rodada: não conta');
  // Sobreposição dá distância negativa.
  const o = ledSpacing([wall('A', 0, 1.75), wall('B', 1.5, 1.75)], [wall('A', 0, 1.75), wall('B', 1.5, 1.75)].map((w) => analyzeLedWall(w, cat, S)));
  assert.ok(o[0].right!.gapM < 0);
});

test('CSV da controladora: uma linha por painel pela ordem do cabo', () => {
  const w = wall('Palco', 0, 1.75, { wiring: { ...defaultWiring(), processor: 'novastar-mctrl-r5' } });
  const r = analyzeWiring(w, cat, S)!;
  assert.equal(flavourOf(r.processor?.brand), 'novastar');
  assert.equal(flavourOf('Brompton'), 'brompton');
  const csv = controllerCsv(r, [192, 192], 'novastar');
  assert.ok(csv.startsWith('﻿#'), 'BOM para o Excel');
  const lines = csv.trim().split('\r\n');
  assert.equal(lines[1], 'Controladora;Porta Ethernet;Receiving card n.º;Cabinet (col,lin);X;Y;Largura;Altura;Backup');
  assert.equal(lines.length, 2 + 12);
  // Cablagem automática começa em baixo à esquerda: painel 1,3 em x 0, y 384.
  assert.equal(lines[2], 'NovaStar MCTRL R5;P1;1;1,3;0;384;192;192;');
  assert.match(controllerCsv(r, [192, 192], 'brompton').split('\r\n')[2], /;Output 1;1;/);
});

test('Exportações: OBJ da cena e CSV dos projetores', () => {
  const p = demoProject();
  const obj = sceneObj(p, cat);
  assert.match(obj, /^# Smart Sim Tool/);
  assert.equal((obj.match(/^o /gm) ?? []).length, 2, 'tela e parede LED');
  // Tela plana 10 × 3,5 m centrada em (0; 3,25; 0): primeiro vértice no canto inferior esquerdo.
  assert.match(obj, /^v -5 1\.5 0$/m);
  // Todas as faces apontam para vértices existentes.
  const nv = (obj.match(/^v /gm) ?? []).length;
  for (const m of obj.matchAll(/^f (.+)$/gm)) for (const r of m[1].split(' ')) assert.ok(+r.split('/')[0] <= nv);
  const a = analyzeProject(p, cat);
  const csv = projectorsCsv(p, cat, a).trim().split('\r\n');
  assert.equal(csv.length, 3);
  assert.match(csv[0], /^Nome,Marca,Modelo,Lente,Res_X/);
  assert.match(csv[1], /^P1,Panasonic,/);
  const empty = emptyProject();
  assert.equal(projectorsCsv(empty, cat, analyzeProject(empty, cat)).trim().split('\r\n').length, 1);
});
