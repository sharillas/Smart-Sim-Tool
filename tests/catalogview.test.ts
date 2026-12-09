import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalogCamera, catalogLabel, catalogLayout } from '../src/core/catalogview';

const P = (id: string, brand: string, w: number, frameW?: number) => ({ id, brand, body: { w, d: 0.8 }, frame: frameW ? { w: frameW, d: 1 } : undefined });

test('lista vazia: sem posições e câmara finita', () => {
  assert.deepEqual(catalogLayout([]), []);
  const c = catalogCamera(0.5, []);
  for (const v of [...c.pos, ...c.target]) assert.ok(Number.isFinite(v));
});

test('uma fila por marca, pela ordem de aparição', () => {
  const s = catalogLayout([P('a', 'Barco', 0.6), P('b', 'Epson', 0.5), P('c', 'Barco', 0.7)]);
  assert.equal(new Set(s.map((x) => x.row)).size, 2);
  const barco = s.filter((x) => x.brand === 'Barco');
  assert.equal(barco.length, 2);
  assert.equal(barco[0].row, barco[1].row);
  assert.equal(s.find((x) => x.brand === 'Epson')!.row, 1);
});

test('peças lado a lado sem sobreposição e fila centrada', () => {
  const s = catalogLayout([P('a', 'Barco', 0.6, 0.85), P('b', 'Barco', 0.5), P('c', 'Barco', 0.7)], 0.25);
  const row = [...s].sort((x, y) => x.x - y.x);
  for (let i = 0; i < row.length - 1; i++) assert.ok(row[i + 1].x - row[i].x >= (row[i].w + row[i + 1].w) / 2 + 0.25 - 1e-9);
  assert.equal(row[0].w, 0.85); // usa a largura do frame quando existe
  const mean = row.reduce((a, b) => a + b.x, 0) / row.length;
  assert.ok(Math.abs(mean) < 0.5, `centro ${mean}`);
});

test('as filas afastam-se em z', () => {
  const s = catalogLayout([P('a', 'Barco', 0.6), P('b', 'Epson', 0.5), P('c', 'Sony', 0.5)]);
  const z = [...new Set(s.map((x) => x.z))].sort((a, b) => a - b);
  assert.equal(z.length, 3);
  assert.ok(z[1] - z[0] > 0.5 && z[2] - z[1] > 0.5);
});

test('etiqueta «Marca Modelo» e lente', () => {
  assert.deepEqual(catalogLabel('Panasonic', 'PT-RQ45K', 'ET-D3LEF70'), { title: 'Panasonic PT-RQ45K', sub: 'ET-D3LEF70' });
  assert.deepEqual(catalogLabel('Epson', 'EB-PU2220B'), { title: 'Epson EB-PU2220B', sub: '' });
});

test('câmara percorre a fila da frente e limita t a [0, 1]', () => {
  const s = catalogLayout([P('a', 'Barco', 0.6), P('b', 'Barco', 0.6), P('c', 'Barco', 0.6)]);
  const a = catalogCamera(0, s), b = catalogCamera(1, s);
  assert.ok(b.target[0] > a.target[0]);
  assert.deepEqual(catalogCamera(-3, s), a);
  assert.deepEqual(catalogCamera(9, s), b);
  assert.ok(a.pos[2] > a.target[2]); // câmara à frente do alvo (z positivo para o espectador)
  assert.ok(a.pos[1] > a.target[1]);
});
