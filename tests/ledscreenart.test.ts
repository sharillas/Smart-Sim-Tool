import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { LedScreen, cabinetList, newPiece, newScreen } from '../src/core/ledproject';
import { analyzeScreen } from '../src/core/ledsignal';
import { screenArt } from '../src/core/ledscreenart';
import { CHAIN_COLORS } from '../src/core/wiring';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const special = piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8')));
const cabs = cabinetList(emptyProject(), cat, special);
const settings = emptyProject().settings;
const MG = 'yestech-mg10-19';
const screen = (cols: number, rows: number, wiring: LedScreen['wiring'] = { processor: 'novastar-mctrl4k' }): LedScreen => {
  const s = newScreen('A');
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) s.pieces.push(newPiece(MG, i * 500, j * 500));
  s.wiring = wiring;
  return s;
};
const art = (s: LedScreen, w = 184, maxH = 150) => screenArt(s, cabs, analyzeScreen(s, cabs, cat, settings), w, maxH);

test('desenho do ecrã no diagrama: 8 × 4 cabe à largura, 2 : 1, uma forma por peça e cores por cadeia', () => {
  const s = screen(8, 4), a = art(s)!;
  assert.equal(a.w, 184);
  assert.ok(Math.abs(a.h - 92) < 1e-6);
  assert.equal(a.pieces.length, 32);
  const an = analyzeScreen(s, cabs, cat, settings);
  assert.equal(an.data.length, 4);
  an.data.forEach((c, ci) => c.pieces.forEach((id) => assert.equal(a.pieces.find((p) => p.id === id)!.color, CHAIN_COLORS[ci])));
});

test('desenho do ecrã no diagrama: uma etiqueta S1…Sn na primeira peça de cada cadeia', () => {
  const s = screen(8, 4), a = art(s)!, an = analyzeScreen(s, cabs, cat, settings);
  assert.deepEqual(a.tags.map((t) => t.text), ['S1', 'S2', 'S3', 'S4']);
  assert.deepEqual(a.tags.map((t) => t.color), CHAIN_COLORS.slice(0, 4));
  // Início em baixo à esquerda: a primeira peça da cadeia 1 está em baixo (y do desenho grande), à esquerda.
  const first = a.pieces.find((p) => p.id === an.data[0].pieces[0])!;
  const cy = first.points.reduce((t, p) => t + p[1], 0) / first.points.length;
  assert.ok(cy > a.h / 2, 'o eixo Y do modelo sobe, o do desenho desce');
  assert.ok(Math.abs(a.tags[0].y - cy) < 1e-6);
});

test('desenho do ecrã no diagrama: ecrã alto limita-se à altura máxima e fica centrado', () => {
  const a = art(screen(2, 16), 184, 150)!;
  assert.ok(a.h <= 150 + 1e-6);
  const xs = a.pieces.flatMap((p) => p.points.map((q) => q[0]));
  assert.ok(Math.min(...xs) > 1 && Math.max(...xs) < 183, 'mais estreito do que a largura pedida');
  assert.ok(Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - 92) < 1e-6, 'centrado');
});

test('desenho do ecrã no diagrama: peças sem cadeia a cinzento, sem peças dá null, triângulos mantêm a forma', () => {
  const s = screen(2, 1, { processor: 'novastar-mctrl4k', dataMode: 'manual', data: [['x']] });
  const a = art(s)!;
  assert.ok(a.pieces.every((p) => p.color === '#4a4f59'));
  assert.equal(art(newScreen('v')), null);
  const t = newScreen('T');
  t.pieces.push(newPiece('yestech-mg12-26', 0, 0));
  assert.equal(art(t)!.pieces[0].points.length, 3, 'triângulo com 3 vértices');
});
