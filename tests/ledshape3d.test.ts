import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject } from '../src/core/model';
import type { LedShapeItem } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { cabinetList, ledProjectOf, newPiece, newScreen } from '../src/core/ledproject';
import { sendShape, shapeGeometry } from '../src/core/ledshape3d';
import { sendScreen } from '../src/core/ledsend';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const special = piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8')));
const TRI = 'yestech-mg12-26', MG = 'yestech-mg10-19';

function withScreen() {
  const p = emptyProject();
  const s = newScreen('Forma');
  // Retângulo 500 × 500 em (1000, 500) e o triângulo ao lado, em (1500, 500).
  s.pieces.push(newPiece(MG, 1000, 500), newPiece(TRI, 1500, 500));
  p.ledProject = { screens: [s], customCabinets: [], canvas: { gap: 0 } };
  return { p, s };
}

test('geometria: polígonos em metros, centrados em X e pousados em y = 0', () => {
  const { p, s } = withScreen();
  const g = shapeGeometry(p, cat, s.id, special)!;
  assert.equal(g.polys.length, 2);
  assert.deepEqual([g.widthM, g.heightM], [1, 0.5]);
  const xs = g.polys.flat().map((q) => q[0]), ys = g.polys.flat().map((q) => q[1]);
  assert.equal(Math.min(...xs), -0.5);
  assert.equal(Math.max(...xs), 0.5);
  assert.equal(Math.min(...ys), 0);
  assert.equal(g.polys[1].length, 3, 'o triângulo tem 3 vértices');
});

test('geometria: ecrã vazio ou inexistente dá null', () => {
  const p = emptyProject();
  assert.equal(shapeGeometry(p, cat, 'nao-existe', special), null);
  p.ledProject = { screens: [newScreen('v')], customCabinets: [], canvas: { gap: 0 } };
  assert.equal(shapeGeometry(p, cat, ledProjectOf(p).screens[0].id, special), null);
});

test('enviar forma: cria um item ligado ao ecrã e reenviar atualiza o mesmo, mantendo a posição', () => {
  const { p, s } = withScreen();
  const r = sendShape(p, cat, s.id, special);
  assert.deepEqual([r.ok, r.created], [true, true]);
  const it = r.item!;
  assert.equal(it.type, 'ledshape');
  assert.equal(it.screen, s.id);
  assert.equal(it.name, 'Forma');
  it.pos = [3, 1, 2];
  s.pieces.push(newPiece(MG, 0, 0));
  const r2 = sendShape(p, cat, s.id, special);
  assert.equal(r2.created, false);
  assert.deepEqual((r2.item as LedShapeItem).pos, [3, 1, 2]);
  assert.equal(p.items.filter((i) => i.type === 'ledshape').length, 1);
  void cabinetList;
});

test('enviar forma: ecrã vazio não cria nada', () => {
  const p = emptyProject();
  p.ledProject = { screens: [newScreen('v')], customCabinets: [], canvas: { gap: 0 } };
  const r = sendShape(p, cat, ledProjectOf(p).screens[0].id, special);
  assert.equal(r.ok, false);
  assert.equal(p.items.length, 0);
});

test('um ecrã nunca fica no 3D como ledwall e como forma ao mesmo tempo', () => {
  const p = emptyProject();
  const s = newScreen('Grelha');
  s.pieces.push(newPiece(MG, 0, 0), newPiece(MG, 500, 0));
  p.ledProject = { screens: [s], customCabinets: [], canvas: { gap: 0 } };
  const sent = sendScreen(p, cat, s.id, special);
  assert.ok(sent.ok && sent.item);
  sent.item!.pos = [3, sent.item!.pos[1], 2]; sent.item!.rot = [0, 90, 0];
  const bottom = sent.item!.pos[1] - 0.25;
  const shape = sendShape(p, cat, s.id, special);
  assert.ok(shape.ok && shape.item);
  const mine = (type: string) => p.items.filter((i) => i.type === type && ((i as LedShapeItem).screen === s.id || (i as { source?: { screen: string } }).source?.screen === s.id));
  assert.equal(mine('ledwall').length, 0, 'o ledwall antigo sai');
  assert.equal(mine('ledshape').length, 1);
  assert.deepEqual([shape.item!.pos[0], shape.item!.pos[2], shape.item!.rot[1]], [3, 2, 90], 'herda posição e rotação');
  assert.ok(Math.abs(shape.item!.pos[1] - bottom) < 1e-9, 'a forma assenta onde estava a base do ledwall');
  const back = sendScreen(p, cat, s.id, special);
  assert.ok(back.ok);
  assert.equal(mine('ledshape').length, 0, 'a forma antiga sai');
  assert.equal(mine('ledwall').length, 1);
  assert.deepEqual([back.item!.pos[0], back.item!.pos[2], back.item!.rot[1]], [3, 2, 90]);
});
