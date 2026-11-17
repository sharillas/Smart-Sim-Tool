import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, defaultWiring, emptyProject } from '../src/core/model';
import { analyzeWiring, backupLabel, portLabel } from '../src/core/wiring';
import { newBoard, powerPlan, slotsOf } from '../src/core/power';
import { analyzeProject } from '../src/core/report';
import { controllerCsv } from '../src/core/ledexport';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const S = { mainsVoltage: 230, ambientLux: 0 };
const wall = (id: string, over: Partial<LedWallItem> = {}): LedWallItem => ({
  id, type: 'ledwall', name: id, panel: 'traulux-trent-26-reto', cols: 8, rows: 6, curveDeg: 0, brightnessPct: 100, pos: [0, 1.5, 0], rot: [0, 0, 0],
  wiring: { ...defaultWiring(), processor: 'novastar-mctrl-r5' }, ...over,
});

test('Controladoras Brompton e Colorlight na base de dados', () => {
  for (const id of ['brompton-tessera-sx40', 'brompton-tessera-s8', 'brompton-tessera-s4', 'brompton-tessera-m2', 'colorlight-x20', 'colorlight-x16e']) {
    const d = cat.device(id);
    assert.ok(d?.led, id);
    assert.equal(d!.verified, 'secundario', `${id}: dados de revendedores`);
    for (const s of d!.src ?? []) assert.ok(db.sources[s], `${id}: fonte ${s}`);
  }
  assert.ok(cat.ledProcessors().some((d) => d.brand === 'Brompton'));
  const r = analyzeWiring(wall('A', { wiring: { ...defaultWiring(), processor: 'brompton-tessera-s8' } }), cat, S)!;
  assert.equal(r.pxPerPort, 525_000);
  assert.ok(r.warnings.some((w) => /fontes secundárias/.test(w)));
});

test('Backup: anel nas portas livres ou controladora espelho', () => {
  const none = analyzeWiring(wall('A'), cat, S)!;
  assert.equal(none.backup.mode, 'none');
  assert.equal(backupLabel(none, 0), null);
  const main = none.data.filter((c) => c.tiles.length).length;
  // Anel: a porta de backup da cadeia i vem a seguir às principais.
  const ring = analyzeWiring(wall('A', { wiring: { ...defaultWiring(), processor: 'novastar-mctrl-r5', backup: 'ports' } }), cat, S)!;
  assert.deepEqual(ring.backup.ports, [...Array(main).keys()].map((i) => main + i));
  assert.equal(backupLabel(ring, 0), `P${main + 1}`);
  assert.equal(ring.backup.processors, 0);
  // Espelho: mesmas portas na controladora de backup, que entra na lista de material.
  const mirror = analyzeWiring(wall('A', { wiring: { ...defaultWiring(), processor: 'novastar-mctrl-r5', backup: 'processor' } }), cat, S)!;
  assert.equal(mirror.backup.processors, 1);
  assert.equal(backupLabel(mirror, 1), 'P2 · backup');
  assert.equal(portLabel(mirror, 9), 'P2 #2');
  const p = emptyProject();
  p.items = [wall('A', { wiring: { ...defaultWiring(), processor: 'novastar-mctrl-r5', backup: 'processor' } })];
  const bom = analyzeProject(p, cat).bom.find((b) => b.model === 'MCTRL R5');
  assert.equal(bom?.qty, 2, 'principal + backup');
  // CSV: a porta de backup aparece no último painel de cada cadeia.
  const csv = controllerCsv(ring, [192, 192], 'novastar').trim().split('\r\n');
  const lastOfP1 = ring.data[0].tiles.length + 1;
  assert.match(csv[lastOfP1], new RegExp(`;P${main + 1}$`));
});

test('Quadros: Socapex dá 6 vias e as fases rodam', () => {
  const b = newBoard('b63', 1);
  const sl = slotsOf(b);
  assert.equal(sl.length, 2 * 6 + 3, '2 Socapex + 3 CEE 16 A');
  assert.deepEqual(sl.slice(0, 4).map((x) => x.phase), [1, 2, 3, 1]);
  assert.equal(sl[0].label, 'Q1 · Socapex 1 via 1 · L1');
  assert.ok(slotsOf({ ...newBoard('b16', 2) }).every((x) => x.phase === 1), 'monofásico: só L1');
});

test('Plano de corrente: equilibra as fases, respeita escolhas e avisa', () => {
  const p = emptyProject();
  p.items = [wall('A'), wall('B')];
  const board = newBoard('b63', 1);
  p.power = { boards: [board], pins: {} };
  let a = analyzeProject(p, cat);
  const n = a.power.circuits.length;
  assert.ok(n >= 4);
  assert.ok(a.power.circuits.every((c) => c.slot), 'todos ligados');
  const [l1, l2, l3] = a.power.boards[0].phaseA;
  assert.ok(Math.max(l1, l2, l3) - Math.min(l1, l2, l3) <= Math.max(...a.power.circuits.map((c) => c.amps)) + 1e-9, 'fases equilibradas');
  assert.equal(new Set(a.power.circuits.map((c) => c.slot!.id)).size, n, 'uma via por circuito');
  // Escolha à mão: o circuito fica na via pedida e mais nenhum a usa.
  const want = slotsOf(board)[14].id;
  p.power = { boards: [board], pins: { 'B:0': want } };
  a = analyzeProject(p, cat);
  const b0 = a.power.circuits.find((c) => c.key === 'B:0')!;
  assert.equal(b0.slot!.id, want);
  assert.ok(b0.pinned);
  assert.equal(a.power.circuits.filter((c) => c.slot?.id === want).length, 1);
  // Sem saída à mão.
  p.power = { boards: [board], pins: { 'A:0': '' } };
  a = analyzeProject(p, cat);
  assert.equal(a.power.circuits.find((c) => c.key === 'A:0')!.slot, null);
  assert.ok(a.power.warnings.some((w) => /sem saída/.test(w)));
  // Quadro pequeno demais: avisa acima de 80 % por fase.
  p.power = { boards: [{ ...newBoard('b16', 1) }], pins: {} };
  a = analyzeProject(p, cat);
  assert.ok(a.power.warnings.some((w) => /acima de 80 %/.test(w)) || a.power.warnings.some((w) => /sem saída/.test(w)));
  assert.ok(a.bom.some((l) => l.kind === 'Quadro elétrico'));
});
