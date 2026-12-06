import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ViewDrawing } from '../src/core/drawing';
import { dxfAscii, viewDxf } from '../src/core/dxf';

const view: ViewDrawing = {
  kind: 'plan', title: 'PLANTA', min: [0, 0], max: [4, 3],
  prims: [
    { k: 'poly', pts: [[0, 0], [4, 0], [4, 3], [0, 3]], closed: true, layer: 'surface', color: '#1f77b4' },
    { k: 'poly', pts: [[1, 1], [2, 2]], closed: false, layer: 'beam' },
    { k: 'text', at: [1, 1], s: 'Ecrã 1', dyMm: 0 },
    { k: 'dim', a: [0, 0], b: [4, 0], offsetMm: 8, s: '4,00 m' },
  ],
};

test('dxfAscii tira acentos e tudo o que não é ASCII', () => {
  assert.equal(dxfAscii('Ecrã — Projeção ½'), 'Ecra - Projecao ?');
});

test('DXF: cabeçalho R12, tabela de camadas e fim de ficheiro', () => {
  const d = viewDxf(view);
  assert.ok(d.startsWith('  0\nSECTION\n  2\nHEADER\n'));
  assert.ok(d.includes('AC1009'));
  assert.ok(d.endsWith('  0\nEOF\n'));
  for (const l of ['SURFACE', 'BEAM', 'TEXT', 'DIM']) assert.ok(d.includes(`  2\n${l}\n`) || d.includes(`  8\n${l}\n`), l);
});

test('DXF: cada polilinha é POLYLINE + VERTEX + SEQEND; a fechada leva a flag 70 = 1', () => {
  const d = viewDxf(view);
  assert.equal(d.split('POLYLINE\n').length - 1, 2);
  assert.equal(d.split('VERTEX\n').length - 1, 6);
  assert.equal(d.split('SEQEND\n').length - 1, 2);
  assert.ok(/POLYLINE\n {2}8\nSURFACE\n {1}66\n1\n {1}10\n0.0\n {1}20\n0.0\n {1}30\n0.0\n {1}70\n1\n/.test(d));
  assert.ok(/POLYLINE\n {2}8\nBEAM\n {1}66\n1\n {1}10\n0.0\n {1}20\n0.0\n {1}30\n0.0\n {1}70\n0\n/.test(d));
});

test('DXF: as coordenadas vão em metros com 4 casas e o texto sem acentos', () => {
  const d = viewDxf(view);
  assert.ok(d.includes(' 10\n4.0000\n 20\n3.0000\n'));
  assert.ok(d.includes('Ecra 1'));
  assert.ok(d.includes('4,00 m'));
});

test('DXF: a cota gera linhas e o texto da medida na camada DIM', () => {
  const d = viewDxf(view);
  assert.ok(/ {2}0\nLINE\n {2}8\nDIM\n/.test(d));
  assert.ok(/ {2}0\nTEXT\n {2}8\nDIM\n[\s\S]*?4,00 m/.test(d));
});
