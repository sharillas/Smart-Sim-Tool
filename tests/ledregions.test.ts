import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PxRect, axisCuts, signalRegions, splitAxis } from '../src/core/ledregions';

const grid = (cols: number, rows: number, s = 256): PxRect[] => {
  const out: PxRect[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push({ x: c * s, y: r * s, w: s, h: s });
  return out;
};
const spansX = (rs: PxRect[]): [number, number][] => rs.map((r) => [r.x, r.x + r.w]);

test('cortes: só existem onde nenhuma peça atravessa', () => {
  assert.deepEqual(axisCuts([[0, 2000], [2000, 4000], [1000, 3000]]), [0, 4000]);
  assert.deepEqual(axisCuts([[0, 100], [100, 200]]), [0, 100, 200]);
});

test('bandas: 5120 px com máximo 4096 e 2 bandas partem-se em 2560 + 2560', () => {
  assert.deepEqual(splitAxis(spansX(grid(20, 1)), 4096, 2), [0, 2560, 5120]);
});

test('bandas: com 3 bandas as larguras diferem no máximo uma coluna', () => {
  const b = splitAxis(spansX(grid(40, 1)), 4096, 3)!;
  const w = b.slice(1).map((x, i) => x - b[i]);
  assert.equal(w.reduce((t, x) => t + x, 0), 10240);
  assert.ok(Math.max(...w) - Math.min(...w) <= 256 + 1e-9, w.join(','));
  assert.ok(Math.max(...w) <= 4096);
});

test('bandas: não cabe em 1 banda → null; peça mais larga que o máximo → null', () => {
  assert.equal(splitAxis(spansX(grid(20, 1)), 4096, 1), null);
  assert.equal(splitAxis([[0, 3000]], 2000, 4), null);
  assert.deepEqual(splitAxis([[0, 3000]], 4096, 1), [0, 3000]);
});

test('regiões: 8 × 4 cabe numa só região de 2048 × 1024', () => {
  const r = signalRegions(grid(8, 4), 4096, 2160, 1, 1);
  assert.ok(Array.isArray(r));
  assert.deepEqual(r.map((g) => [g.x, g.y, g.w, g.h, g.idx.length]), [[0, 0, 2048, 1024, 32]]);
});

test('regiões: 20 × 4 em 2 colunas dá duas regiões de 2560 × 1024, à esquerda primeiro', () => {
  const r = signalRegions(grid(20, 4), 4096, 2160, 2, 1) as Exclude<ReturnType<typeof signalRegions>, string>;
  assert.deepEqual(r.map((g) => [g.ix, g.iy, g.x, g.w, g.h]), [[0, 0, 0, 2560, 1024], [1, 0, 2560, 2560, 1024]]);
});

test('regiões: 4 × 10 (2560 de altura) parte-se em duas regiões de 1280', () => {
  const r = signalRegions(grid(4, 10), 4096, 2160, 1, 2) as Exclude<ReturnType<typeof signalRegions>, string>;
  assert.deepEqual(r.map((g) => [g.iy, g.y, g.h]), [[0, 0, 1280], [1, 1280, 1280]]);
});

test('regiões: devolve o eixo que não consegue cumprir o máximo', () => {
  assert.equal(signalRegions(grid(20, 4), 4096, 2160, 1, 1), 'x');
  assert.equal(signalRegions(grid(4, 20), 4096, 2160, 1, 1), 'y');
});

test('regiões: zonas vazias (ecrã em L) não geram região', () => {
  const l = [...grid(2, 1), { x: 0, y: 256, w: 256, h: 256 }];
  const r = signalRegions(l, 256, 256, 2, 2) as Exclude<ReturnType<typeof signalRegions>, string>;
  assert.equal(r.length, 3);
});
