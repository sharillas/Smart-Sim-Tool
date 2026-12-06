import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { LedScreen, newPiece, newScreen, setSpecialPieces, cabinetList } from '../src/core/ledproject';
import { gridOf, sendScreen } from '../src/core/ledsend';

const cat = new Catalog(JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb);
setSpecialPieces(piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8'))));
const MG = 'yestech-mg10-19';
const mk = (name: string, c: number, r: number, id = MG): LedScreen => {
  const s = newScreen(name);
  for (let j = 0; j < r; j++) for (let i = 0; i < c; i++) s.pieces.push(newPiece(id, i * 500, j * 500));
  return s;
};
const proj = (...s: LedScreen[]) => ({ ...emptyProject(), ledProject: { screens: s, customCabinets: [], canvas: { gap: 0 } } });
const cabs = (p: ReturnType<typeof proj>) => cabinetList(p, cat);

test('gridOf: grelha completa de um só modelo dá painel, colunas e linhas', () => {
  const p = proj(mk('A', 8, 4));
  assert.deepEqual(gridOf(p.ledProject.screens[0], cabs(p), cat), { ok: true, panel: MG, cols: 8, rows: 4 });
  const q = proj(mk('B', 1, 1));
  assert.deepEqual(gridOf(q.ledProject.screens[0], cabs(q), cat), { ok: true, panel: MG, cols: 1, rows: 1 });
});

test('gridOf: um cabinet quadrado rodado 90° continua a ser grelha', () => {
  const s = mk('Q', 2, 2); s.pieces[0].rot = 90;
  const p = proj(s);
  assert.equal(gridOf(s, cabs(p), cat).ok, true);
});

test('gridOf: recusa ecrã vazio, buraco, dois modelos, cabinet fora da BD de LED e peça rodada 90°', () => {
  const empty = newScreen('V');
  const hole = mk('H', 4, 2); hole.pieces.splice(1, 1);
  const two = mk('D', 4, 2); two.pieces[0].cabinet = cat.db.led.find((l) => l.id !== MG)!.id;
  const rot = newScreen('R'); for (let i = 0; i < 4; i++) rot.pieces.push({ ...newPiece('fabulux-galaxy-39-78', i * 1000, 0), rot: i === 0 ? 90 : 0 });
  const tri = mk('T', 2, 2, 'yestech-mg12-26'), floor = mk('F', 2, 2, 'yestech-dancefloor-29');
  for (const s of [empty, hole, two, rot, tri, floor]) {
    const p = proj(s), g = gridOf(s, cabs(p), cat);
    assert.equal(g.ok, false, s.name);
    assert.ok(!g.ok && g.reason.length > 5, s.name);
  }
});

test('sendScreen: cria o ledwall com nome, ligação ao ecrã e grelha', () => {
  const p = proj(mk('Esquerda', 8, 4));
  const r = sendScreen(p, cat, p.ledProject.screens[0].id);
  assert.ok(r.ok && r.created && r.item);
  const w = p.items.find((i) => i.type === 'ledwall')!;
  assert.equal(w.type === 'ledwall' && w.name, 'Esquerda');
  assert.ok(w.type === 'ledwall' && w.source?.screen === p.ledProject.screens[0].id && w.panel === MG && w.cols === 8 && w.rows === 4 && w.curveDeg === 0);
});

test('sendScreen: o segundo ecrã fica à direita do primeiro, sem sobrepor', () => {
  const p = proj(mk('A', 8, 4), mk('B', 4, 4));
  sendScreen(p, cat, p.ledProject.screens[0].id); sendScreen(p, cat, p.ledProject.screens[1].id);
  const [a, b] = p.items.filter((i) => i.type === 'ledwall') as { pos: [number, number, number] }[];
  assert.ok(b.pos[0] - 1 >= a.pos[0] + 2 + 0.5 - 1e-9, `${a.pos[0]} ${b.pos[0]}`);
  assert.ok(Math.abs(a.pos[1] - (4 * 0.5) / 2 - 0.5) < 1e-9);
});

test('sendScreen: reenviar atualiza a grelha e mantém posição, rotação e estrutura do 3D', () => {
  const p = proj(mk('A', 8, 4));
  sendScreen(p, cat, p.ledProject.screens[0].id);
  const w = p.items.find((i) => i.type === 'ledwall') as { pos: number[]; rot: number[]; rig?: unknown; cols: number; id: string };
  w.pos = [3, 2, 1]; w.rot = [30, 0, 0]; w.rig = { mode: 'stack' };
  for (let j = 0; j < 4; j++) p.ledProject.screens[0].pieces.push(newPiece(MG, 8 * 500, j * 500));
  const r = sendScreen(p, cat, p.ledProject.screens[0].id);
  assert.ok(r.ok && !r.created);
  assert.equal(p.items.filter((i) => i.type === 'ledwall').length, 1);
  assert.deepEqual([w.cols, w.pos, w.rot, w.rig], [9, [3, 2, 1], [30, 0, 0], { mode: 'stack' }]);
});

test('sendScreen: ledwall apagado no 3D, o reenvio cria outro; ecrã inválido não cria nada', () => {
  const p = proj(mk('A', 2, 2));
  sendScreen(p, cat, p.ledProject.screens[0].id);
  p.items = [];
  assert.equal(sendScreen(p, cat, p.ledProject.screens[0].id).created, true);
  const bad = proj(newScreen('V')), r = sendScreen(bad, cat, bad.ledProject.screens[0].id);
  assert.ok(!r.ok && r.reason && bad.items.length === 0);
});
