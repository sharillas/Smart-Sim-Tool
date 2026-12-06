import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { CabinetDef, Piece, cabinetList, pieceBox } from '../src/core/ledproject';
import type { SigItem } from '../src/core/ledsignal';
import { colorIndexes, gridPositions, pieceLabel } from '../src/core/ledscreenpattern';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const special = piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8')));
const cabs: CabinetDef[] = cabinetList(emptyProject(), cat, special);
const byId = new Map(cabs.map((c) => [c.id, c]));
const MG = 'yestech-mg10-19';
const items = (list: [string, number, number][]): SigItem[] => list.map(([id, x, y]) => {
  const pc: Piece = { id, cabinet: MG, x, y, rot: 0, mirror: false }, cab = byId.get(MG)!;
  return { pc, cab, box: pieceBox(pc, cab) };
});
const grid = (cols: number, rows: number): SigItem[] => {
  const l: [string, number, number][] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) l.push([`p${j * cols + i}`, i * 500, j * 500]);
  return items(l);
};

test('padrão do ecrã: xadrez de 2 cores numa grelha 3 × 3 (vizinhas diferem, canto inferior esquerdo é 0)', () => {
  const it = grid(3, 3), c = colorIndexes(it, 2);
  assert.equal(c.get('p0'), 0);
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
    const me = c.get(`p${j * 3 + i}`);
    if (i < 2) assert.notEqual(me, c.get(`p${j * 3 + i + 1}`));
    if (j < 2) assert.notEqual(me, c.get(`p${(j + 1) * 3 + i}`));
  }
});

test('padrão do ecrã: com 4 cores as vizinhas continuam diferentes e uma peça sozinha é 0', () => {
  const it = grid(2, 2), c = colorIndexes(it, 4);
  assert.notEqual(c.get('p0'), c.get('p1'));
  assert.notEqual(c.get('p0'), c.get('p2'));
  assert.notEqual(c.get('p1'), c.get('p3'));
  assert.notEqual(c.get('p2'), c.get('p3'));
  assert.equal(colorIndexes(items([['a', 0, 0]]), 3).get('a'), 0);
});

test('padrão do ecrã: peças não adjacentes não obrigam a cores diferentes', () => {
  const c = colorIndexes(items([['a', 0, 0], ['b', 2000, 0]]), 2);
  assert.equal(c.get('a'), 0);
  assert.equal(c.get('b'), 0);
});

test('padrão do ecrã: gridPositions conta colunas e linhas pelos valores distintos (linha 0 em baixo)', () => {
  const g = gridPositions(grid(4, 2));
  assert.deepEqual(g.get('p0'), { col: 0, row: 0 });
  assert.deepEqual(g.get('p7'), { col: 3, row: 1 });
  const g2 = gridPositions(items([['a', 0, 0], ['b', 500, 250]]));
  assert.equal(g2.get('b')!.row, 1, 'desalinhadas em y dão 2 linhas');
  assert.equal(g2.get('b')!.col, 1);
});

test('padrão do ecrã: etiquetas de peça', () => {
  const g = { col: 1, row: 0 };
  assert.equal(pieceLabel('colrow', g, 2), '2,2');
  assert.equal(pieceLabel('colrowUp', g, 2), '2.1');
  assert.equal(pieceLabel('none', g, 2), '');
  assert.equal(pieceLabel('port', g, 2, { chain: 0, index: 2 }), 'S1·3');
  assert.equal(pieceLabel('port', g, 2, { chain: 1, index: 0 }, 'circuit'), 'CE2·1');
  assert.equal(pieceLabel('port', g, 2, { chain: -1, index: -1 }), '—');
  assert.equal(pieceLabel('port', g, 2), '—');
});
