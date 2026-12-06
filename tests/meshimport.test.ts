import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_TRIANGLES, meshBounds, meshFromTriangles, modelFormat, parseObj } from '../src/core/mesh';

// Quadrado de 2 × 2 no plano XY, a partir de y = 5 e centrado em x = 10, com a face da frente em z = 3.
const POS = [9, 5, 3, 11, 5, 3, 11, 7, 3, 9, 7, 3];
const IDX = [0, 1, 2, 0, 2, 3];

test('malha: triângulos soltos ficam pousados no chão, centrados em X e com a frente em z = 0', () => {
  const m = meshFromTriangles('q.stl', POS, IDX, 1);
  const b = meshBounds(m);
  assert.deepEqual(b.min, [-1, 0, 0]);
  assert.deepEqual(b.max, [1, 2, 0]);
  assert.equal(m.f.length, 6);
  assert.equal(m.file, 'q.stl');
});

test('malha: a unidade converte para metros', () => {
  const b = meshBounds(meshFromTriangles('q.stl', POS, IDX, 0.01));
  assert.deepEqual(b.max, [0.01, 0.02, 0]);
});

test('malha: sem índices cada três vértices são um triângulo', () => {
  const m = meshFromTriangles('q.ply', [0, 0, 0, 1, 0, 0, 0, 1, 0], null, 1);
  assert.deepEqual(m.f, [0, 1, 2]);
});

test('malha: índices fora do intervalo são ignorados e sem triângulos dá erro claro', () => {
  assert.throws(() => meshFromTriangles('x.glb', POS, [0, 1, 99], 1), /triângulos/);
});

test('malha: mais de 150 000 triângulos dá erro', () => {
  const idx = Array.from({ length: (MAX_TRIANGLES + 1) * 3 }, (_, i) => i % 4);
  assert.throws(() => meshFromTriangles('x.fbx', POS, idx, 1), /150/);
});

test('malha: o OBJ continua a dar o mesmo resultado depois da refatoração', () => {
  const m = parseObj('v 9 5 3\nv 11 5 3\nv 11 7 3\nf 1 2 3\n', 'a.obj');
  assert.deepEqual(meshBounds(m).max, [1, 2, 0]);
});

test('formatos: reconhece a extensão e diz qual a leitura', () => {
  assert.equal(modelFormat('Palco.GLB'), 'gltf');
  assert.equal(modelFormat('a.gltf'), 'gltf');
  assert.equal(modelFormat('a.obj'), 'obj');
  assert.equal(modelFormat('a.fbx'), 'fbx');
  assert.equal(modelFormat('a.stl'), 'stl');
  assert.equal(modelFormat('a.ply'), 'ply');
  assert.equal(modelFormat('a.dae'), 'dae');
  assert.equal(modelFormat('a.txt'), null);
});
