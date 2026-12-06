import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapBox } from '../src/core/ledsnap';

const O = { grid: 50, magnet: 100 };
const sq = (x: number, y: number, w = 500, h = 500) => ({ x, y, w, h });

test('snap: a 30 mm do vizinho a peça encosta (sem folga)', () => {
  const r = snapBox(sq(530, 0), [sq(0, 0)], O);
  assert.deepEqual([r.x, r.y], [500, 0]);
});

test('snap: peças de 337,5 mm encostam sem folga, mesmo fora da grelha de 50', () => {
  const a = sq(0, 0, 337.5, 337.5);
  const r = snapBox(sq(350, 5, 337.5, 337.5), [a], O);
  assert.equal(r.x, 337.5);
  assert.equal(r.y, 0);
});

test('snap: sem vizinhos usa a grelha', () => {
  const r = snapBox(sq(1234, 777), [sq(0, 0)], O);
  assert.deepEqual([r.x, r.y], [1250, 800]);
});

test('snap: sobreposição de 20 mm resolve-se para o contacto', () => {
  const r = snapBox(sq(480, 10), [sq(0, 0)], O);
  assert.equal(r.x, 500);
});

test('snap: um vizinho longe no outro eixo não puxa a peça', () => {
  // o vizinho está 3 m acima: a aresta dele não é um candidato para quem está em baixo
  const r = snapBox(sq(540, 3000), [sq(0, 0)], O);
  assert.equal(r.x, 550);
});

test('snap: encosta por cima e alinha com a aresta do vizinho', () => {
  const r = snapBox(sq(30, 520), [sq(0, 0)], O);
  assert.deepEqual([r.x, r.y], [0, 500]);
});

test('snap: devolve as arestas tocadas', () => {
  const r = snapBox(sq(530, 0), [sq(0, 0)], O);
  assert.ok(r.touches.some((t) => t.axis === 'x' && t.at === 500));
});

test('snap: íman 0 desliga os vizinhos mas mantém a grelha', () => {
  const r = snapBox(sq(530, 0), [sq(0, 0)], { grid: 50, magnet: 0 });
  assert.equal(r.x, 550);
});
