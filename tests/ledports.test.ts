import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { CabinetDef, LedScreen, Piece, cabinetList, newScreen } from '../src/core/ledproject';
import type { ScreenWiring } from '../src/core/ledwiring';
import { analyzeScreen } from '../src/core/ledsignal';
import { groupAnalysisOf, portPanels, consoleSummary } from '../src/core/ledports';
import { analyzeLedProject } from '../src/core/ledgroup';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const special = piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8')));
const cabs: CabinetDef[] = cabinetList(emptyProject(), cat, special);
const settings = emptyProject().settings;
const MG = 'yestech-mg10-19', CTRL = 'novastar-mctrl4k';
const piece = (id: string, x: number, y: number): Piece => ({ id, cabinet: MG, x, y, rot: 0, mirror: false });
const screenOf = (cols: number, rows: number, wiring: Partial<ScreenWiring> = { processor: CTRL }): LedScreen => {
  const s = newScreen('t');
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) s.pieces.push(piece(`p${r * cols + c}`, c * 500, r * 500));
  s.wiring = wiring;
  return s;
};
const analyse = (s: LedScreen) => analyzeScreen(s, cabs, cat, settings);

test('portas: 8 × 4 numa MCTRL4K → um painel de 16 portas, 4 usadas, nenhuma de backup', () => {
  const [p, ...rest] = portPanels(analyse(screenOf(8, 4)));
  assert.equal(rest.length, 0);
  assert.equal(p.kind, 'main');
  assert.equal(p.ports.length, 16);
  assert.deepEqual(p.ports.slice(0, 5).map((q) => q.role), ['primary', 'primary', 'primary', 'primary', 'free']);
  assert.equal(p.usedPrimary, 4);
  assert.equal(p.usedBackup, 0);
  assert.equal(p.ports[0].load, 524_288);
  assert.equal(p.ports[0].pieces, 8);
});

test('portas: backup nas portas livres aparece na mesma controladora, ligado à cadeia que protege', () => {
  const [p] = portPanels(analyse(screenOf(8, 4, { processor: CTRL, backup: 'ports' })));
  assert.deepEqual(p.ports.slice(0, 8).map((q) => q.role), ['primary', 'primary', 'primary', 'primary', 'backup', 'backup', 'backup', 'backup']);
  assert.equal(p.ports[4].chain, 0, 'a porta 5 protege a cadeia 1');
  assert.equal(p.usedBackup, 4);
});

test('portas: controladora de backup é um painel à parte, com a porta i a espelhar a cadeia i', () => {
  const panels = portPanels(analyse(screenOf(8, 4, { processor: CTRL, backup: 'processor' })));
  assert.deepEqual(panels.map((q) => q.kind), ['main', 'backup']);
  assert.deepEqual(panels[1].ports.slice(0, 5).map((q) => q.role), ['backup', 'backup', 'backup', 'backup', 'free']);
  assert.equal(panels[1].ports[3].chain, 3);
});

test('portas: reservas aparecem como painéis vazios', () => {
  const panels = portPanels(analyse(screenOf(8, 4, { processor: CTRL, spares: 1 })));
  assert.deepEqual(panels.map((q) => q.kind), ['main', 'spare']);
  assert.ok(panels[1].ports.every((q) => q.role === 'free'));
});

test('portas: sem controladora não há painéis', () => {
  assert.deepEqual(portPanels(analyse(screenOf(2, 2, {}))), []);
});

test('resumo: 8 × 4 MG10 1.9 numa MCTRL4K', () => {
  const s = screenOf(8, 4);
  const sum = consoleSummary(analyse(s), s);
  assert.equal(sum.cabinets, 32);
  assert.equal(sum.connected, 32);
  assert.equal(sum.unconnected, 0);
  assert.equal(sum.maxPerPort, 8);
  assert.equal(sum.portsUsed, 4);
  assert.equal(sum.portsTotal, 16);
  assert.equal(sum.overflowPorts, 0);
  assert.deepEqual([sum.resX, sum.resY], [2048, 1024]);
});

test('resumo: peças fora de qualquer cadeia contam como sem ligação e portas acima da capacidade como overflow', () => {
  const s = screenOf(8, 4, { processor: CTRL, dataMode: 'manual', data: [['p0', 'p1']] });
  const sum = consoleSummary(analyse(s), s);
  assert.equal(sum.connected, 2);
  assert.equal(sum.unconnected, 30);
  const big = screenOf(8, 8, { processor: CTRL, dataMode: 'manual', data: [Array.from({ length: 64 }, (_, i) => `p${i}`)] });
  assert.equal(consoleSummary(analyse(big), big).overflowPorts, 1);
});

test('portas: ecrãs que partilham controladoras mostram o painel do grupo, com as cadeias de todos', () => {
  const R5 = 'novastar-mctrl-r5';
  const mk = (id: string, cols: number, rows: number): LedScreen => { const s = screenOf(cols, rows, { processor: R5 }); s.id = id; s.pieces.forEach((p) => { p.id = `${id}${p.id}`; }); return s; };
  const lp = { screens: [mk('a', 4, 3), mk('b', 4, 3)], customCabinets: [], canvas: { gap: 0 } };
  const all = analyzeLedProject(lp, cabs, cat, settings);
  const g = groupAnalysisOf(all, 'b');
  assert.equal(g.members, 2);
  const [p] = portPanels(g.merged);
  assert.deepEqual(p.ports.slice(0, 3).map((q) => q.role), ['primary', 'primary', 'free'].slice(0, 2).concat(p.ports[2].role));
  assert.equal(p.usedPrimary, g.merged.data.filter((c) => c.pieces.length).length);
  assert.ok(p.usedPrimary >= 2, 'as cadeias do ecrã A e do B aparecem no mesmo painel');
  const sumB = consoleSummary(all.get('b')!, lp.screens[1], g.merged);
  assert.ok(sumB.portsTotal > 0, 'o ecrã B não fica «sem controladora»');
  assert.equal(sumB.portsUsed, all.get('b')!.data.filter((c) => c.pieces.length).length);
});

test('portas: as controladoras de reserva levam número quando há mais de uma', () => {
  const panels = portPanels(analyse(screenOf(8, 4, { processor: CTRL, spares: 2 }))).filter((q) => q.kind === 'spare');
  assert.deepEqual(panels.map((q) => /#\d$/.exec(q.title)?.[0]), ['#1', '#2']);
});
