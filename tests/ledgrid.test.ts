import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cabinetLinePositions, gridOpacity, pixelGridRepeat } from '../src/core/ledgrid';

test('linhas internas entre cabinets', () => {
  assert.deepEqual(cabinetLinePositions(4, 2, 400, 200), { xs: [100, 200, 300], ys: [100] });
});

test('uma coluna ou uma linha não têm linhas internas nesse eixo', () => {
  assert.deepEqual(cabinetLinePositions(1, 1, 400, 200), { xs: [], ys: [] });
  assert.deepEqual(cabinetLinePositions(1, 3, 300, 300), { xs: [], ys: [100, 200] });
});

test('entradas inválidas dão vazio e nunca NaN', () => {
  for (const [c, r, w, h] of [[0, 2, 100, 100], [3, 0, 100, 100], [3, 3, 0, 100], [-1, -1, 10, 10], [3, 3, NaN, 100]] as const) {
    const g = cabinetLinePositions(c, r, w, h);
    assert.deepEqual(g, { xs: [], ys: [] });
  }
});

test('repetição da grelha é o total de píxeis', () => {
  assert.deepEqual(pixelGridRepeat(24, 8, [200, 200]), [4800, 1600]);
});

test('opacidade da grelha com pitch 2,5 mm: 0 além de 5 m, 1 a 2 m ou menos, decrescente no meio', () => {
  assert.equal(gridOpacity(5, 2.5), 0);
  assert.equal(gridOpacity(20, 2.5), 0);
  assert.equal(gridOpacity(2, 2.5), 1);
  assert.equal(gridOpacity(0.5, 2.5), 1);
  const mid = gridOpacity(3.5, 2.5);
  assert.ok(mid > 0 && mid < 1);
  assert.ok(gridOpacity(3, 2.5) > gridOpacity(4, 2.5));
});

test('pitch inválido: sem grelha', () => {
  assert.equal(gridOpacity(1, 0), 0);
  assert.equal(gridOpacity(1, -3), 0);
  assert.equal(gridOpacity(NaN, 2.5), 0);
});

import { rowLinePositions } from '../src/core/ledgrid';
test('rowLinePositions: cortes entre linhas de alturas diferentes (de cima para baixo)', () => {
  assert.deepEqual(rowLinePositions([1, 1, 1, 0.5], 700), [200, 400, 600]);
  assert.deepEqual(rowLinePositions([0.5], 700), []);
  assert.deepEqual(rowLinePositions([], 700), []);
  assert.deepEqual(rowLinePositions([1, 1], 0), []);
});
