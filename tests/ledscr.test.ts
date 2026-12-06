import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { LedScreen, newPiece, newScreen, setSpecialPieces } from '../src/core/ledproject';
import { ledScr } from '../src/core/ledscr';
import { scrParse } from '../src/core/scr';

const cat = new Catalog(JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb);
setSpecialPieces(piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8'))));
const MG = 'yestech-mg10-19';
const mk = (name: string, c: number, r: number): LedScreen => {
  const s = newScreen(name);
  for (let j = 0; j < r; j++) for (let i = 0; i < c; i++) s.pieces.push(newPiece(MG, i * 500, j * 500));
  s.wiring = { processor: 'novastar-mctrl4k' };
  return s;
};
const proj = (...s: LedScreen[]) => ({ ...emptyProject(), ledProject: { screens: s } });

test('scr do projeto: um ecrã que cabe numa controladora dá um .scr com todos os cabinets nas posições do pixel map', () => {
  const files = ledScr(proj(mk('A', 8, 4)), cat);
  assert.equal(files.length, 1);
  const r = scrParse(files[0].data);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.checksumsOk, true);
  assert.equal(r.cabinets.length, 32);
  assert.ok(r.cabinets.every((c) => c.w === 256 && c.h === 256));
  const at = new Set(r.cabinets.map((c) => `${c.x},${c.y}`));
  for (let j = 0; j < 4; j++) for (let i = 0; i < 8; i++) assert.ok(at.has(`${i * 256},${j * 256}`), `falta ${i},${j}`);
  assert.equal(new Set(r.cabinets.map((c) => `${c.port}/${c.idx}`)).size, 32, 'porta e índice não se repetem');
  assert.ok(r.cabinets.every((c) => c.port >= 0 && c.idx >= 0));
});

test('scr do projeto: o nome do ficheiro leva o número da controladora e só carateres seguros', () => {
  const [f] = ledScr(proj(mk('A', 8, 4)), cat);
  assert.match(f.name, /^Controladora 1[ A-Za-z0-9._-]*\.scr$/);
});

test('scr do projeto: cada controladora tem o seu .scr, com posições relativas à sua região', () => {
  const files = ledScr(proj(mk('A', 10, 4), mk('B', 10, 4)), cat);
  assert.ok(files.length >= 2, `${files.length}`);
  let total = 0;
  for (const f of files) {
    const r = scrParse(f.data);
    assert.ok(r.ok);
    if (!r.ok) continue;
    total += r.cabinets.length;
    assert.ok(Math.min(...r.cabinets.map((c) => c.x)) === 0 || Math.min(...r.cabinets.map((c) => c.y)) === 0, 'região começa em 0');
    assert.equal(f.cabinets, r.cabinets.length);
  }
  assert.equal(total, 80, 'todos os cabinets ficam num .scr');
});

test('scr do projeto: sem peças não há ficheiros', () => {
  assert.deepEqual(ledScr(proj(newScreen('V')), cat), []);
});

test('scr do projeto: em cada porta a ligação 0, 1, 2… segue o cabo — cabinets seguidos são vizinhos', () => {
  const [f] = ledScr(proj(mk('A', 8, 4)), cat);
  const r = scrParse(f.data);
  assert.ok(r.ok);
  if (!r.ok) return;
  const ports = new Map<number, typeof r.cabinets>();
  for (const c of r.cabinets) ports.set(c.port, [...(ports.get(c.port) ?? []), c]);
  for (const [p, list] of ports) {
    const chain = [...list].sort((a, b) => a.idx - b.idx);
    assert.deepEqual(chain.map((c) => c.idx), chain.map((_, i) => i), `porta ${p}: ligações sem buracos`);
    for (let i = 1; i < chain.length; i++) assert.equal(Math.abs(chain[i].x - chain[i - 1].x) + Math.abs(chain[i].y - chain[i - 1].y), 256, `porta ${p}, ligação ${i}`);
  }
});

test('scr do projeto: já não há avisos de lanes estimadas', () => {
  const [f] = ledScr(proj(mk('A', 8, 4)), cat);
  assert.deepEqual(f.warnings, []);
});
