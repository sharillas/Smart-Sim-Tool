import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { CabinetDef, LedProject, LedScreen, cabinetList, newScreen } from '../src/core/ledproject';
import { layoutCanvas } from '../src/core/ledprojectcanvas';
import type { ScreenWiring } from '../src/core/ledwiring';
import { analyzeLedProject, analyzeScreenIn, signalGroups } from '../src/core/ledgroup';
import { ledDevices } from '../src/core/ledpower';
import { analyzeScreen, usedChains } from '../src/core/ledsignal';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const special = piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8')));
const cabs: CabinetDef[] = cabinetList(emptyProject(), cat, special);
const settings = emptyProject().settings;
const MG = 'yestech-mg10-19';
const R5 = 'novastar-mctrl-r5';

const screen = (id: string, cols: number, rows: number, wiring: Partial<ScreenWiring> = { processor: R5 }, gapMm?: number): LedScreen => {
  const s = newScreen(id);
  s.id = id;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) s.pieces.push({ id: `${id}${r * cols + c}`, cabinet: MG, x: c * 500, y: r * 500, rot: 0, mirror: false });
  s.wiring = wiring;
  if (gapMm !== undefined) s.gapMm = gapMm;
  return s;
};
const project = (screens: LedScreen[], gap = 0): LedProject => ({ screens, customCabinets: [], canvas: { gap } });

test('canvas: o espaço em mm de um ecrã converte-se em px ao passo do cabinet (500 mm = 256 px)', () => {
  const L = layoutCanvas([screen('a', 2, 1), screen('b', 2, 1, { processor: R5 }, 500)], cabs, 0);
  assert.deepEqual([L.screens[0].x, L.screens[1].x, L.w], [0, 512 + 256, 1280]);
});

test('canvas: sem espaço próprio o ecrã usa o espaço global em px', () => {
  const L = layoutCanvas([screen('a', 2, 1), screen('b', 2, 1)], cabs, 100);
  assert.deepEqual([L.screens[1].x, L.w], [612, 1124]);
});

test('grupos: ecrãs com o mesmo sinal formam um grupo, encostados ou com um espaço (o canvas inteiro, com os No Content, é o sinal)', () => {
  const together = signalGroups(project([screen('a', 6, 4), screen('b', 14, 4)]), cabs);
  assert.deepEqual(together.map((g) => g.map((s) => s.id)), [['a', 'b']]);
  const apart = signalGroups(project([screen('a', 6, 4), screen('b', 14, 4, { processor: R5 }, 500)]), cabs);
  assert.deepEqual(apart.map((g) => g.map((s) => s.id)), [['a', 'b']]);
});

test('grupos: controladoras diferentes ou ligação manual não se juntam', () => {
  const diff = signalGroups(project([screen('a', 4, 4), screen('b', 4, 4, { processor: 'novastar-mctrl4k' })]), cabs);
  assert.equal(diff.length, 2);
  const manual = signalGroups(project([screen('a', 4, 4), screen('b', 4, 4, { processor: R5, dataMode: 'manual' })]), cabs);
  assert.equal(manual.length, 2);
});

test('grupos: um ecrã vazio no meio não separa os vizinhos', () => {
  const g = signalGroups(project([screen('a', 4, 4), screen('v', 0, 0), screen('b', 4, 4)]), cabs);
  assert.deepEqual(g.map((x) => x.map((s) => s.id)), [['a', 'b']]);
});

test('sinal sobre o canvas: 6 + 14 colunas (5120 px) numa R5 dividem-se em 2 regiões de 2560 que atravessam os dois ecrãs', () => {
  const lp = project([screen('a', 6, 4), screen('b', 14, 4)]);
  const m = analyzeLedProject(lp, cabs, cat, settings);
  const a = m.get('a')!, b = m.get('b')!;
  assert.deepEqual(a.units.map((u) => [u.gw, u.gh]), [[2560, 1024], [2560, 1024]]);
  assert.deepEqual(a.units.map((u) => u.pieces), [24, 0]);
  assert.deepEqual(b.units.map((u) => u.pieces), [16, 40]);
  // o recorte da região 1 dentro do ecrã b: 4 colunas (1024 px) coladas ao ecrã a
  assert.deepEqual([b.units[0].x, b.units[0].w], [0, 1024]);
  assert.deepEqual([b.units[1].x, b.units[1].w], [1024, 2560]);
  assert.equal(a.units[0].gx, 0);
  assert.equal(b.units[0].gx, 0);
  assert.equal(b.units[1].gx, 2560);
});

test('sinal sobre o canvas: 7680 px de canvas (com um espaço No Content de 512 px) dão duas controladoras de 3840 × 1024', () => {
  const lp = project([screen('a', 6, 4), screen('b', 14, 4), screen('c', 8, 4, { processor: R5 }, 1000)]);
  const m = analyzeLedProject(lp, cabs, cat, settings);
  for (const id of ['a', 'b', 'c']) assert.deepEqual(m.get(id)!.units.map((u) => [u.gw, u.gh]), [[3840, 1024], [3840, 1024]]);
  assert.deepEqual(m.get('a')!.units.map((u) => u.pieces), [24, 0]);
  assert.deepEqual(m.get('b')!.units.map((u) => u.pieces), [36, 20]);
  assert.deepEqual(m.get('c')!.units.map((u) => u.pieces), [0, 32]);
  assert.equal(m.get('a')!.processorsNeeded + m.get('b')!.processorsNeeded + m.get('c')!.processorsNeeded, 2);
});

test('sinal sobre o canvas: as portas ficam na região certa e cada ecrã só leva as suas peças', () => {
  const lp = project([screen('a', 6, 4), screen('b', 14, 4)]);
  const m = analyzeLedProject(lp, cabs, cat, settings);
  const a = m.get('a')!, b = m.get('b')!;
  assert.equal(a.data.length, b.data.length);
  const own = (id: string) => new Set(lp.screens.find((s) => s.id === id)!.pieces.map((p) => p.id));
  for (const c of a.data) assert.ok(c.pieces.every((id) => own('a').has(id)));
  for (const c of b.data) assert.ok(c.pieces.every((id) => own('b').has(id)));
  const all = [...a.data, ...b.data].flatMap((c) => c.pieces);
  assert.equal(new Set(all).size, 80);
  // a região 2 (portas 8 em diante) é só do ecrã b
  assert.ok(usedChains(a).every((i) => i < 8));
  assert.ok(usedChains(b).some((i) => i >= 8));
});

test('sinal sobre o canvas: cada controladora conta uma vez no projeto (dona = primeiro ecrã com peças nela)', () => {
  const lp = project([screen('a', 6, 4), screen('b', 14, 4)]);
  const m = analyzeLedProject(lp, cabs, cat, settings);
  assert.equal(m.get('a')!.processorsNeeded + m.get('b')!.processorsNeeded, 2);
  assert.equal(m.get('a')!.group.base, 0);
});

test('sinal sobre o canvas: a numeração das controladoras continua de grupo para grupo', () => {
  const lp = project([screen('a', 6, 4), screen('b', 14, 4), screen('c', 4, 4, { processor: 'novastar-mctrl4k' })]);
  const m = analyzeLedProject(lp, cabs, cat, settings);
  assert.equal(m.get('c')!.group.base, 2);
});

test('sinal sobre o canvas: a corrente continua por ecrã, nunca atravessa ecrãs', () => {
  const lp = project([screen('a', 6, 4), screen('b', 14, 4)]);
  const m = analyzeLedProject(lp, cabs, cat, settings);
  const idsA = new Set(lp.screens[0].pieces.map((p) => p.id));
  assert.ok(m.get('a')!.power.every((c) => c.pieces.every((id) => idsA.has(id))));
  assert.equal(m.get('a')!.power.flatMap((c) => c.pieces).length, 24);
});

test('sinal sobre o canvas: um ecrã sozinho dá o mesmo que analyzeScreen, com a região completa', () => {
  const s = screen('a', 20, 4);
  const lp = project([s]);
  const mine = analyzeScreenIn(lp, s, cabs, cat, settings), plain = analyzeScreen(s, cabs, cat, settings);
  assert.deepEqual(mine.data, plain.data);
  assert.deepEqual(mine.units.map((u) => [u.x, u.y, u.w, u.h]), plain.units.map((u) => [u.x, u.y, u.w, u.h]));
  assert.deepEqual(mine.units.map((u) => [u.gx, u.gy, u.gw, u.gh]), plain.units.map((u) => [u.x, u.y, u.w, u.h]));
  assert.equal(mine.group.size, 1);
});

test('sinal sobre o canvas: alturas diferentes alinham ao topo (o ecrã baixo fica em cima, a região cobre os dois)', () => {
  const lp = project([screen('a', 4, 4), screen('b', 4, 2)]);
  const m = analyzeLedProject(lp, cabs, cat, settings);
  const u = m.get('b')!.units.find((x) => x.pieces)!;
  assert.equal(u.y, 0);
  const g = m.get('a')!.units.find((x) => x.pieces)!;
  assert.equal(g.gh, 1024);
});

test('material: as controladoras de ecrãs que partilham o sinal contam uma vez cada (2, não 3)', () => {
  const p = { ...emptyProject(), ledProject: project([screen('a', 6, 4), screen('b', 14, 4)]) };
  assert.equal(ledDevices(p, cat).get(R5), 2);
});
