import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CabinetDef, boxesOverlap, newPiece, newScreen, pieceBox, screenTotals } from '../src/core/ledproject';
import { fillGrid, gridForCabinets, gridForMetres, moveScreen, placeScreenAt, screenBox } from '../src/core/ledscreenedit';

const cab: CabinetDef = {
  id: 'c', brand: 'T', model: 'c', kind: 'rect', category: 'wall', w: 500, h: 500, d: 70, res: [128, 128], pitch: 3.9, kg: 6, power: { max: 100, avg: 40 },
};
const tall: CabinetDef = { ...cab, id: 'tall', w: 600, h: 337.5 };

test('gridForMetres: arredonda ao cabinet mais próximo e dá pelo menos 1×1', () => {
  assert.deepEqual(gridForMetres(cab, 4, 2), { cols: 8, rows: 4, widthMm: 4000, heightMm: 2000 });
  assert.deepEqual(gridForMetres(cab, 4.1, 2.2), { cols: 8, rows: 4, widthMm: 4000, heightMm: 2000 });
  assert.deepEqual(gridForMetres(cab, 0.1, 0.1), { cols: 1, rows: 1, widthMm: 500, heightMm: 500 });
  assert.deepEqual(gridForMetres(cab, 3.1, 1.76), { cols: 6, rows: 4, widthMm: 3000, heightMm: 2000 });
});

test('gridForMetres: com o cabinet rodado 90° troca largura e altura', () => {
  assert.deepEqual(gridForMetres(tall, 1.8, 1.35), { cols: 3, rows: 4, widthMm: 1800, heightMm: 1350 });
  assert.deepEqual(gridForMetres(tall, 1.35, 1.8, 90), { cols: 4, rows: 3, widthMm: 1350, heightMm: 1800 });
});

test('gridForMetres: valores inválidos dão 1×1', () => {
  assert.equal(gridForMetres(cab, NaN, -3).cols, 1);
  assert.equal(gridForMetres(cab, NaN, -3).rows, 1);
});

test('fillGrid: cols×rows cabinets encostados, sem sobreposição e com o tamanho esperado', () => {
  const s = newScreen('a');
  const added = fillGrid(s, tall, 4, 3, { x: 100, y: 200 });
  assert.equal(added.length, 12);
  assert.equal(s.pieces.length, 12);
  const boxes = s.pieces.map((p) => pieceBox(p, tall));
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.equal(boxesOverlap(boxes[i], boxes[j]), false);
  const t = screenTotals(s, [tall]);
  assert.equal(t.widthMm, 2400);
  assert.equal(t.heightMm, 1012.5);
  assert.deepEqual(screenBox(s, [tall]), { x: 100, y: 200, w: 2400, h: 1012.5 });
});

test('fillGrid: sem posição, num ecrã com peças, junta à direita pela base do que já existe', () => {
  const s = newScreen('a');
  fillGrid(s, cab, 2, 2, { x: 0, y: 300 });
  fillGrid(s, cab, 1, 1);
  const last = s.pieces.at(-1)!;
  assert.deepEqual([last.x, last.y], [1000, 300]);
});

test('fillGrid: num ecrã vazio começa na origem', () => {
  const s = newScreen('a');
  fillGrid(s, cab, 1, 1);
  assert.deepEqual([s.pieces[0].x, s.pieces[0].y], [0, 0]);
});

test('fillGrid: rotação e espelho vão para todas as peças e a caixa usa a rotação', () => {
  const s = newScreen('a');
  fillGrid(s, tall, 2, 1, { rot: 90, mirror: true });
  assert.ok(s.pieces.every((p) => p.rot === 90 && p.mirror));
  assert.deepEqual(screenBox(s, [tall]), { x: 0, y: 0, w: 675, h: 600 });
});

test('fillGrid: limita o tamanho para não bloquear a app', () => {
  const s = newScreen('a');
  assert.throws(() => fillGrid(s, cab, 200, 200), /demasiados/i);
  assert.equal(s.pieces.length, 0);
});

test('moveScreen: todas as peças andam o mesmo e ficam encostadas', () => {
  const s = newScreen('a');
  fillGrid(s, cab, 3, 2);
  moveScreen(s, 1234.5, -500);
  assert.deepEqual(screenBox(s, [cab]), { x: 1234.5, y: -500, w: 1500, h: 1000 });
  const boxes = s.pieces.map((p) => pieceBox(p, cab));
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.equal(boxesOverlap(boxes[i], boxes[j]), false);
  assert.equal(screenTotals(s, [cab]).widthMm, 1500);
});

test('moveScreen: não deixa erros de vírgula flutuante', () => {
  const s = newScreen('a');
  fillGrid(s, tall, 3, 3);
  moveScreen(s, 0.1, 0.2);
  moveScreen(s, 0.2, 0.1);
  assert.equal(s.pieces[0].x, 0.3);
  assert.equal(s.pieces[0].y, 0.3);
});

test('placeScreenAt: põe o canto inferior esquerdo da caixa na posição pedida', () => {
  const s = newScreen('a');
  fillGrid(s, cab, 2, 2, { x: 700, y: 300 });
  placeScreenAt(s, [cab], 0, 0);
  assert.deepEqual(screenBox(s, [cab]), { x: 0, y: 0, w: 1000, h: 1000 });
});

test('screenBox: ecrã sem peças reconhecidas é null', () => {
  const s = newScreen('a');
  assert.equal(screenBox(s, [cab]), null);
  s.pieces.push(newPiece('inexistente', 0, 0));
  assert.equal(screenBox(s, [cab]), null);
});

test('gridForCabinets: devolve as medidas de cols×rows e limita a pelo menos 1×1', () => {
  assert.deepEqual(gridForCabinets(tall, 4, 3), { cols: 4, rows: 3, widthMm: 2400, heightMm: 1012.5 });
  assert.deepEqual(gridForCabinets(tall, 4, 3, 90), { cols: 4, rows: 3, widthMm: 1350, heightMm: 1800 });
  assert.deepEqual(gridForCabinets(cab, 0, NaN), { cols: 1, rows: 1, widthMm: 500, heightMm: 500 });
  assert.deepEqual(gridForCabinets(cab, 2.6, 1.2), { cols: 3, rows: 1, widthMm: 1500, heightMm: 500 });
});
