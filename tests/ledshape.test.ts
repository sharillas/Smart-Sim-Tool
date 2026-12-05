import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CabinetDef, Piece, pieceBox } from '../src/core/ledproject';
import { localPolygon, piecePolygon, polygonsOverlap } from '../src/core/ledshape';

const cab = (kind: CabinetDef['kind'], w = 500, h = 500): CabinetDef => ({
  id: kind, brand: 'T', model: kind, kind, category: 'wall', w, h, d: 70, res: [100, 100], pitch: 5, kg: 1, power: { max: 2, avg: 1 },
});
const pc = (x: number, y: number, rot: Piece['rot'] = 0, mirror = false): Piece => ({ id: 'p', cabinet: 'c', x, y, rot, mirror });
const bboxOf = (poly: [number, number][]) => {
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
};

test('Forma: triângulo com o ângulo recto em baixo à esquerda e as quatro rotações', () => {
  const t = cab('triangle');
  assert.deepEqual(piecePolygon(pc(0, 0), t), [[0, 0], [500, 0], [0, 500]]);
  assert.deepEqual(piecePolygon(pc(0, 0, 90), t), [[500, 0], [500, 500], [0, 0]]);
  assert.deepEqual(piecePolygon(pc(0, 0, 180), t), [[500, 500], [0, 500], [500, 0]]);
  assert.deepEqual(piecePolygon(pc(0, 0, 270), t), [[0, 500], [0, 0], [500, 500]]);
});

test('Forma: espelho troca o lado do ângulo recto e a posição desloca o polígono', () => {
  const t = cab('triangle');
  assert.deepEqual(piecePolygon(pc(0, 0, 0, true), t), [[500, 0], [0, 0], [500, 500]]);
  assert.deepEqual(piecePolygon(pc(1000, 250), t), [[1000, 250], [1500, 250], [1000, 750]]);
});

test('Forma: a caixa do polígono coincide com a caixa da peça, mesmo rodada (250 × 500 a 90° → 500 × 250)', () => {
  for (const kind of ['rect', 'strip', 'triangle', 'quarter'] as const) {
    const c = cab(kind, 250, 500);
    for (const rot of [0, 90, 180, 270] as const) for (const mirror of [false, true]) {
      const p = pc(300, 700, rot, mirror), b = bboxOf(piecePolygon(p, c)), pb = pieceBox(p, c);
      for (const k of ['x', 'y', 'w', 'h'] as const) assert.ok(Math.abs(b[k] - pb[k]) < 1e-6, `${kind} ${rot} ${mirror} ${k}: ${b[k]} ≠ ${pb[k]}`);
    }
  }
  assert.deepEqual(pieceBox(pc(0, 0, 90), cab('triangle', 250, 500)), { x: 0, y: 0, w: 500, h: 250 });
});

test('Forma: quarto de círculo com 18 pontos dentro do raio, e quarto de elipse se w ≠ h', () => {
  const q = localPolygon(cab('quarter'));
  assert.equal(q.length, 18);
  assert.deepEqual(q[0], [0, 0]);
  assert.deepEqual(q[1], [500, 0]);
  assert.deepEqual(q[17], [0, 500]);
  for (const [x, y] of q) assert.ok(x * x + y * y <= 500 * 500 + 1e-6);
  const e = localPolygon(cab('quarter', 500, 250));
  assert.equal(e.length, 18);
  assert.deepEqual(e[17], [0, 250]);
});

test('Sobreposição: meios quadrados complementares só encostam; iguais sobrepõem-se', () => {
  const t = cab('triangle');
  const a = piecePolygon(pc(0, 0, 0), t), b = piecePolygon(pc(0, 0, 180), t);
  assert.equal(polygonsOverlap(a, b), false, 'as caixas sobrepõem-se mas as formas só encostam');
  assert.equal(polygonsOverlap(a, piecePolygon(pc(0, 0, 0), t)), true);
});

test('Sobreposição: retângulo sobre metade do triângulo sobrepõe; encostado não', () => {
  const t = cab('triangle'), r = cab('rect');
  const tri = piecePolygon(pc(0, 0, 180), t);
  assert.equal(polygonsOverlap(piecePolygon(pc(0, 0), r), tri), true);
  assert.equal(polygonsOverlap(piecePolygon(pc(500, 0), r), piecePolygon(pc(0, 0), t)), false);
  assert.equal(polygonsOverlap(piecePolygon(pc(0, 0), r), piecePolygon(pc(500, 0), r)), false);
  assert.equal(polygonsOverlap(piecePolygon(pc(0, 0), r), piecePolygon(pc(250, 0), r)), true);
});
