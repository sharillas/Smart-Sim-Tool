import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyProject } from '../src/core/model';
import { PHASE_LIMIT, BOARD_TYPES, CircuitLoad, newBoard, powerPlan, slotsOf } from '../src/core/power';
// Estes testes fixam números de corrente a cos φ = 1; o cos φ tem testes próprios em powerfactor.test.ts.
const plainProject = () => { const p = emptyProject(); p.settings.powerFactor = 1; return p; };

const circuit = (i: number, watts = 2900): CircuitLoad => ({ key: `S:${i}`, wall: 'S', wallName: 'Ecrã', index: i, watts });
const proj = (types: string[], pins: Record<string, string> = {}) => {
  const p = plainProject();
  p.power = { boards: types.map((t, i) => newBoard(t, i + 1)), pins };
  return p;
};

test('Quadros do stock: 125, 63, 32 e 16 A, sempre trifásicos, com as saídas do stock', () => {
  assert.deepEqual(Object.keys(BOARD_TYPES).sort(), ['b125', 'b16', 'b32', 'b63']);
  for (const t of Object.values(BOARD_TYPES)) assert.equal(t.phases, 3);
  assert.deepEqual(BOARD_TYPES.b125.outs, { cee16: 6, soca: 4, schuko: 3, cee32: 2, cee63: 1 });
  assert.deepEqual(BOARD_TYPES.b63.outs, { cee16: 6, soca: 3, schuko: 2, cee32: 2 });
  assert.deepEqual(BOARD_TYPES.b32.outs, { cee16: 12 });
  assert.deepEqual([BOARD_TYPES.b125.stock, BOARD_TYPES.b63.stock, BOARD_TYPES.b32.stock], [1, 1, 1]);
  assert.equal(BOARD_TYPES.b125.feed, 'CEE 125 A 5P');
});

test('Socapex: 6 canais, 2 por fase, no polvo L1-CH1 … L3-CH6', () => {
  const sl = slotsOf(newBoard('b125', 1)).filter((s) => s.kind === 'soca' && s.outlet === 1);
  assert.deepEqual(sl.map((s) => s.phase), [1, 1, 2, 2, 3, 3]);
  assert.deepEqual(sl.map((s) => s.channel), ['L1-CH1', 'L1-CH2', 'L2-CH3', 'L2-CH4', 'L3-CH5', 'L3-CH6']);
  assert.equal(sl[2].label, 'Q1 · Socapex 1 · L2-CH3');
});

test('CE e Schuko: 125/63 A com 2 CE por fase, 32 A com 4 por fase, uma via de 16 A por saída; 32 e 63 A não contam', () => {
  const ces = (t: string) => slotsOf(newBoard(t, 1)).filter((s) => s.kind === 'cee16').map((s) => s.phase);
  assert.deepEqual(ces('b125'), [1, 1, 2, 2, 3, 3]);
  assert.deepEqual(ces('b32'), [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3]);
  assert.deepEqual(slotsOf(newBoard('b125', 1)).filter((s) => s.kind === 'schuko').map((s) => s.phase), [1, 2, 3]);
  assert.equal(slotsOf(newBoard('b125', 1)).length, 4 * 6 + 6 + 3);
  assert.equal(slotsOf(newBoard('b63', 1)).length, 3 * 6 + 6 + 2);
  assert.equal(slotsOf(newBoard('b16', 1)).length, 3);
  assert.equal(slotsOf(newBoard('b125', 1)).find((s) => s.kind === 'cee16' && s.outlet === 3)!.label, 'Q1 · CE 3 · L2');
});

test('Plano: os circuitos vão para as saídas livres, equilibrando as fases', () => {
  const p = proj(['b63']);
  const plan = powerPlan(p, [0, 1, 2, 3, 4, 5].map((i) => circuit(i)));
  assert.ok(plan.circuits.every((c) => c.slot));
  assert.equal(new Set(plan.circuits.map((c) => c.slot!.id)).size, 6);
  const [l1, l2, l3] = plan.boards[0].phaseA;
  assert.ok(Math.abs(l1 - l2) < 1e-9 && Math.abs(l2 - l3) < 1e-9, 'duas por fase');
  assert.equal(plan.circuits[0].amps, 2900 / p.settings.mainsVoltage);
});

test('Plano: escolha à mão, sem saída e aviso acima de 95 % por fase', () => {
  const p = proj(['b63']);
  const board = p.power!.boards![0]!;
  const want = slotsOf(board)[14]!.id;
  p.power!.pins = { 'S:1': want, 'S:0': '' };
  const plan = powerPlan(p, [circuit(0), circuit(1)]);
  assert.equal(plan.circuits[1].slot!.id, want);
  assert.ok(plan.circuits[1].pinned);
  assert.equal(plan.circuits[0].slot, null);
  assert.ok(plan.warnings.some((w) => /sem saída/.test(w)));
  const big = powerPlan(proj(['b16']), [circuit(0, 3700), circuit(1, 3700), circuit(2, 3700)]);
  assert.ok(big.warnings.some((w) => /acima de 95 %/.test(w)), '16 A por fase a 95 % = 15,2 A: 16,1 A não passa');
});

test('Plano sem circuitos nem quadros não avisa nada', () => {
  const plan = powerPlan(plainProject(), []);
  assert.deepEqual(plan.warnings, []);
  assert.equal(plan.circuits.length, 0);
});

test('Plano: usa o menor número de quadros que chega; os outros ficam sem circuitos', () => {
  // 7 circuitos, 15 680 W (~68 A): cabem num só quadro, por isso o 125 A e o 32 A (ou o 63 A) não se usam sem necessidade
  const watts = [2806, 552, 2806, 2806, 2231, 2806, 1679];
  const p = proj(['b125', 'b63', 'b32']);
  const plan = powerPlan(p, watts.map((w, i) => circuit(i, w)));
  assert.ok(plan.circuits.every((c) => c.slot), 'todos os circuitos têm saída');
  assert.equal(new Set(plan.circuits.map((c) => c.slot!.board)).size, 1, 'um só quadro');
  assert.deepEqual(plan.warnings, []);
  assert.equal(plan.boards.filter((b) => b.used > 0).length, 1);
  assert.equal(plan.boards.find((b) => b.used > 0)!.board.type, 'b32', 'o mais pequeno que respeita os 95 % por fase');
});

test('Plano: se um quadro não chega usa o seguinte, e o quadro com circuitos fixados à mão conta sempre', () => {
  const two = powerPlan(proj(['b32', 'b32']), [0, 1, 2, 3, 4, 5, 6, 7].map((i) => circuit(i)));
  assert.ok(two.circuits.every((c) => c.slot));
  assert.deepEqual(two.boards.map((b) => b.used > 0), [true, true], '8 circuitos de 12,6 A: 33,6 A por fase não cabem em 25,6 A');
  assert.deepEqual(two.warnings, []);
  const p = proj(['b32', 'b63']);
  p.power!.pins = { 'S:0': slotsOf(p.power!.boards![1]!)[0]!.id };
  const pinned = powerPlan(p, [circuit(0), circuit(1)]);
  assert.equal(pinned.circuits[0].slot!.board, p.power!.boards![1]!.id);
  assert.equal(pinned.circuits[1].slot!.board, p.power!.boards![1]!.id, 'o outro circuito vai para o mesmo quadro já ligado');
});

test('Folga de 5 % por fase: 89 % de um quadro cabe sem aviso, 98 % já avisa', () => {
  assert.equal(PHASE_LIMIT, 0.95);
  const ok = powerPlan(proj(['b16']), [circuit(0, 3300)]);
  assert.deepEqual(ok.warnings, [], '14,3 A em 16 A (89 %) está dentro do limite de 95 %');
  assert.ok(ok.circuits[0].slot, 'o circuito fica ligado ao quadro');
  const over = powerPlan(proj(['b16']), [circuit(0, 3600)]);
  assert.ok(over.warnings.some((w) => /acima de 95 %/.test(w)), '15,7 A em 16 A (98 %) avisa');
});
