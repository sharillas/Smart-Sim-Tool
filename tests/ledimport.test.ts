import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject, newLedWall, LedWallItem } from '../src/core/model';
import { cabinetList, ledProjectOf, pieceBox } from '../src/core/ledproject';
import { detectLedwalls, importLedwalls } from '../src/core/ledimport';
import { sendScreen } from '../src/core/ledsend';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const panel = db.led[0];
const withWalls = (n: number) => {
  const p = emptyProject();
  for (let i = 0; i < n; i++) { const w = newLedWall(i + 1, panel.id); w.cols = 4; w.rows = 3; p.items.push(w); }
  return p;
};

test('detetar: lista os ledwalls da cena que ainda não estão ligados ao LED Project', () => {
  const p = withWalls(2);
  assert.equal(detectLedwalls(p).length, 2);
  (p.items[0] as LedWallItem).source = { screen: 'x' };
  assert.deepEqual(detectLedwalls(p).map((w) => w.id), [p.items[1].id]);
});

test('importar: cada ledwall dá um ecrã com cols × rows cabinets em grelha, de baixo para cima, com o mesmo nome', () => {
  const p = withWalls(1);
  const r = importLedwalls(p, cat);
  assert.deepEqual([r.added, r.skipped.length], [1, 0]);
  const scr = ledProjectOf(p).screens[0], wall = p.items[0] as LedWallItem;
  assert.equal(scr.name, wall.name);
  assert.equal(scr.pieces.length, 12);
  const cab = cabinetList(p, cat).find((c) => c.id === panel.id)!;
  const boxes = scr.pieces.map((pc) => pieceBox(pc, cab));
  assert.equal(Math.min(...boxes.map((b) => b.x)), 0);
  assert.equal(Math.min(...boxes.map((b) => b.y)), 0);
  assert.equal(Math.max(...boxes.map((b) => b.x + b.w)), 4 * cab.w);
  assert.equal(Math.max(...boxes.map((b) => b.y + b.h)), 3 * cab.h);
});

test('importar: o ledwall fica ligado ao ecrã (conta-se pelo LED Project) e importar de novo não duplica', () => {
  const p = withWalls(2);
  importLedwalls(p, cat);
  const ids = ledProjectOf(p).screens.map((s) => s.id);
  assert.deepEqual((p.items as LedWallItem[]).map((w) => w.source?.screen), ids);
  assert.equal(importLedwalls(p, cat).added, 0);
  assert.equal(ledProjectOf(p).screens.length, 2);
});

test('importar: o ecrã importado pode voltar ao 3D com sendScreen, atualizando o mesmo ledwall', () => {
  const p = withWalls(1);
  importLedwalls(p, cat);
  const id = ledProjectOf(p).screens[0].id;
  const r = sendScreen(p, cat, id);
  assert.equal(r.ok, true);
  assert.equal(r.created, false);
});

test('importar: painel que não existe no catálogo é saltado com a razão', () => {
  const p = withWalls(1);
  (p.items[0] as LedWallItem).panel = 'nao-existe';
  const r = importLedwalls(p, cat);
  assert.equal(r.added, 0);
  assert.match(r.skipped[0], /nao-existe|painel/);
  assert.equal(ledProjectOf(p).screens.length, 0);
});

test('importar: a curvatura do ledwall não se perde sem aviso', () => {
  const p = withWalls(1);
  (p.items[0] as LedWallItem).curveDeg = 5;
  const r = importLedwalls(p, cat);
  assert.equal(r.added, 1);
  assert.ok(r.notes.some((n) => n.includes('curv')));
});

test('detetar com catálogo: um ledwall de painel desconhecido não conta (o botão não fica aceso para sempre)', () => {
  const p = withWalls(2);
  (p.items[1] as LedWallItem).panel = 'painel-que-nao-existe';
  assert.equal(detectLedwalls(p).length, 2);
  assert.equal(detectLedwalls(p, cat).length, 1);
});

test('importar: a controladora e as opções automáticas do ledwall passam para o ecrã; cadeias manuais não', () => {
  const p = withWalls(1);
  const w = p.items[0] as LedWallItem;
  w.wiring = { processor: 'novastar-mctrl-r5', fps: 50, bitDepth: 10, dataMode: 'manual', dataStart: 'tr', dataDir: 'h', data: [[0, 1]], backup: 'ports', spares: 1, circuitA: 20, powerMode: 'auto', powerStart: 'bl', powerDir: 'v', power: [] };
  const r = importLedwalls(p, cat);
  const sw = ledProjectOf(p).screens[0].wiring!;
  assert.deepEqual([sw.processor, sw.fps, sw.bitDepth, sw.dataStart, sw.dataDir, sw.backup, sw.spares, sw.circuitA], ['novastar-mctrl-r5', 50, 10, 'tr', 'h', 'ports', 1, 20]);
  assert.notEqual(sw.dataMode, 'manual');
  assert.ok(r.notes.some((n) => /manua/i.test(n)));
});
