import { test } from 'node:test';
import assert from 'node:assert/strict';
import { curveSummary, editableJoints, headings, jointAngles, jointIssues } from '../src/core/ledcurve';
import type { DbLed } from '../src/core/db';
import type { LedWallItem } from '../src/core/model';

const wall = (over: Partial<LedWallItem> = {}): LedWallItem => ({
  id: 'w', type: 'ledwall', name: 'w', panel: 'p', cols: 8, rows: 2, curveDeg: 0, brightnessPct: 100, pos: [0, 0, 0], rot: [0, 0, 0], ...over,
});
const panel = (over: Partial<DbLed> = {}): DbLed => ({ model: 'M', curve: { min: -7.5, max: 7.5 }, curveSteps: [0, 5, 7.5], ...over } as DbLed);
const DEG = Math.PI / 180;

test('modo fixo: cols − 1 juntas com o ângulo fixo', () => {
  assert.deepEqual(jointAngles(wall({ cols: 4, curveDeg: 5 })), [5, 5, 5]);
});

test('modo junta usa a lista e o ângulo fixo onde falta', () => {
  assert.deepEqual(jointAngles(wall({ cols: 5, curveMode: 'joint', curveDeg: 2, joints: [7.5, -5] })), [7.5, -5, 2, 2]);
});

test('uma coluna não tem juntas; colunas fracionárias arredondam', () => {
  assert.deepEqual(jointAngles(wall({ cols: 1, curveDeg: 5 })), []);
  assert.equal(jointAngles(wall({ cols: 4.4, curveDeg: 5 })).length, 3);
});

test('simetria com 7 juntas: a do meio é editável e as da direita copiam as da esquerda', () => {
  const j = jointAngles(wall({ cols: 8, curveMode: 'joint', mirror: true, joints: [1, 2, 3, 4, 99, 99, 99] }));
  assert.deepEqual(j, [1, 2, 3, 4, 3, 2, 1]);
});

test('simetria com 6 juntas copia 3 a 3', () => {
  const j = jointAngles(wall({ cols: 7, curveMode: 'joint', mirror: true, joints: [5, -5, 7.5, 0, 0, 0] }));
  assert.deepEqual(j, [5, -5, 7.5, 7.5, -5, 5]);
});

test('a simetria só vale no modo junta', () => {
  assert.deepEqual(jointAngles(wall({ cols: 4, curveDeg: 5, mirror: true })), [5, 5, 5]);
});

test('editableJoints', () => {
  assert.equal(editableJoints(24, true), 12);
  assert.equal(editableJoints(24, false), 23);
  assert.equal(editableJoints(8, true), 4);
  assert.equal(editableJoints(1, true), 0);
  assert.equal(editableJoints(0, false), 0);
});

test('rumos: em modo fixo igual à fórmula antiga e com média zero', () => {
  const h = headings(wall({ cols: 6, curveDeg: 5 }));
  h.forEach((v, i) => assert.ok(Math.abs(v - (-(6 - 1) / 2 + i) * 5 * DEG) < 1e-12));
  assert.ok(Math.abs(h.reduce((a, b) => a + b, 0)) < 1e-12);
});

test('rumos por junta: cada coluna soma a junta anterior e a média é zero', () => {
  const h = headings(wall({ cols: 4, curveMode: 'joint', joints: [5, 5, -5] }));
  assert.equal(h.length, 4);
  assert.ok(Math.abs(h[1] - h[0] - 5 * DEG) < 1e-12);
  assert.ok(Math.abs(h[2] - h[1] - 5 * DEG) < 1e-12);
  assert.ok(Math.abs(h[3] - h[2] + 5 * DEG) < 1e-12);
  assert.ok(Math.abs(h.reduce((a, b) => a + b, 0)) < 1e-12);
});

test('uma coluna tem rumo 0', () => {
  assert.deepEqual(headings(wall({ cols: 1, curveDeg: 5 })), [0]);
});

test('avisos por junta: fora da gama, fora dos degraus e total acima de 360°', () => {
  const w = wall({ cols: 6, curveMode: 'joint', joints: [5, 9, 3, 0, -7.5] });
  const issues = jointIssues(w, panel());
  assert.ok(issues.some((m) => m.includes('J02') && m.includes('gama')), issues.join('|'));
  assert.ok(issues.some((m) => m.includes('J03') && m.includes('degraus')), issues.join('|'));
  assert.ok(!issues.some((m) => m.includes('J01') || m.includes('J04') || m.includes('J05')));
  const big = jointIssues(wall({ cols: 100, curveDeg: 5 }), panel({ curve: { min: -10, max: 10 }, curveSteps: undefined }));
  assert.ok(big.some((m) => m.includes('360')));
});

test('sem curvatura publicada avisa uma vez', () => {
  const issues = jointIssues(wall({ cols: 4, curveDeg: 5 }), panel({ curve: null }));
  assert.equal(issues.length, 1);
  assert.ok(issues[0].includes('curvatura'));
  assert.deepEqual(jointIssues(wall({ cols: 4 }), panel({ curve: null })), []);
});

test('resumo da curva', () => {
  assert.equal(curveSummary(wall({ cols: 4, curveDeg: 5 })), '5° por junta');
  assert.equal(curveSummary(wall({ cols: 4, curveMode: 'joint', joints: [5, -7.5, 0] })), 'por junta (−7,5° a +5°)');
  assert.equal(curveSummary(wall({ cols: 4, curveDeg: 0 })), 'plano');
  assert.equal(curveSummary(wall({ cols: 4, curveMode: 'joint', joints: [0, 0, 0] })), 'plano');
});

import { setJoint } from '../src/core/ledcurve';
test('setJoint: preenche as juntas em falta com a curvatura fixa e grava a escolhida', () => {
  const it: LedWallItem = { id: 'L', type: 'ledwall', name: 'L', panel: 'x', cols: 5, rows: 1, curveDeg: 3, brightnessPct: 100, pos: [0, 0, 0], rot: [0, 0, 0], curveMode: 'joint' };
  setJoint(it, 2, -7.5);
  assert.deepEqual(it.joints, [3, 3, -7.5, 3]);
  setJoint(it, 0, 1);
  assert.deepEqual(it.joints, [1, 3, -7.5, 3]);
  setJoint(it, 9, 5); // fora do intervalo: ignora
  assert.equal(it.joints!.length, 4);
});
