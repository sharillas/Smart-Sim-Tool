import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { cabinetList, newPiece, newScreen } from '../src/core/ledproject';
import { layoutCanvas, pieceBoxPx } from '../src/core/ledprojectcanvas';

const special = piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8')));
const cabs = cabinetList(emptyProject(), new Catalog(JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb), special);
const MG = 'yestech-mg10-19';
const screen = (...at: [number, number][]) => { const s = newScreen('t'); for (const [x, y] of at) s.pieces.push(newPiece(MG, x, y)); return s; };

test('Canvas do LED Project: cresce com cada peça acrescentada', () => {
  let L = layoutCanvas([screen([0, 0])], cabs, 0);
  assert.deepEqual([L.w, L.h], [256, 256]);
  assert.deepEqual(L.screens[0].pieces[0].rect, { x: 0, y: 0, w: 256, h: 256 });
  L = layoutCanvas([screen([0, 0], [500, 0])], cabs, 0);
  assert.deepEqual([L.w, L.h], [512, 256]);
  L = layoutCanvas([screen([0, 0], [0, 500])], cabs, 0);
  assert.deepEqual([L.w, L.h], [256, 512]);
  const r = L.screens[0].pieces.map((p) => p.rect);
  assert.deepEqual(r[0], { x: 0, y: 256, w: 256, h: 256 }, 'a peça em y = 0 mm fica em baixo (o eixo Y do modelo sobe)');
  assert.deepEqual(r[1], { x: 0, y: 0, w: 256, h: 256 }, '… e a de y = 500 mm fica no topo');
});

test('Canvas do LED Project: ecrãs lado a lado com intervalo, ecrã vazio não ocupa nada', () => {
  const a = screen([0, 0]), b = screen([1000, 700]);
  const L = layoutCanvas([a, newScreen('vazio'), b], cabs, 64);
  assert.deepEqual([L.w, L.h], [576, 256]);
  assert.deepEqual(L.screens.map((s) => [s.x, s.w, s.h]), [[0, 256, 256], [256, 0, 0], [320, 256, 256]]);
  assert.deepEqual(L.screens[2].pieces[0].rect, { x: 0, y: 0, w: 256, h: 256 }, 'relativo ao ecrã, não à posição em mm');
  const only = layoutCanvas([newScreen('v')], cabs, 64);
  assert.deepEqual([only.w, only.h, only.screens.length], [0, 0, 1]);
});

test('Canvas do LED Project: caixa de uma peça em píxeis (origem em cima à esquerda)', () => {
  const cab = cabs.find((c) => c.id === MG)!;
  assert.deepEqual(pieceBoxPx(newPiece(MG, 500, 0), cab, 256), { x: 256, y: 0, w: 256, h: 256 });
  assert.deepEqual(pieceBoxPx(newPiece(MG, 0, 500), cab, 512), { x: 0, y: 0, w: 256, h: 256 });
});

test('Canvas do LED Project: o triângulo guarda a forma em píxeis (ângulo recto em baixo à esquerda) e roda com a peça', () => {
  const t = newScreen('t');
  t.pieces.push(newPiece('yestech-mg12-26', 0, 0));
  const piece = layoutCanvas([t], cabs, 0).screens[0].pieces[0];
  assert.deepEqual(piece.rect, { x: 0, y: 0, w: 192, h: 192 });
  assert.deepEqual(piece.poly, [[0, 192], [192, 192], [0, 0]]);
  const r = newScreen('r');
  r.pieces.push({ ...newPiece('yestech-mg12-26', 0, 0), rot: 180 });
  assert.deepEqual(layoutCanvas([r], cabs, 0).screens[0].pieces[0].poly, [[192, 0], [0, 0], [192, 192]]);
  const one = layoutCanvas([screen([0, 0])], cabs, 0).screens[0].pieces[0].poly;
  assert.deepEqual(one, [[0, 256], [256, 256], [256, 0], [0, 0]], 'a fase 1 continua: retângulo com 4 vértices');
});
