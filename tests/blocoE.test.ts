import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, TrussItem, defaultWiring, emptyProject } from '../src/core/model';
import { DYNAMIC, HW, OVERTURN_SF, analyzeRig } from '../src/core/rigging';
import { analyzeProject } from '../src/core/report';
import { buildPdf } from '../src/pdf/sheet';
import { PDFDocument } from 'pdf-lib';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const near = (a: number, b: number, tol: number, msg?: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} esperado ${b} ± ${tol}, obtido ${a}`);
// OmegaPix 2.6: 500×500 mm, com máximo de suspensão na base de dados.
const PANEL = 'prolights-omegapix-26be';
const wall = (over: Partial<LedWallItem> = {}): LedWallItem => ({
  id: 'L', type: 'ledwall', name: 'LED', panel: PANEL, cols: 8, rows: 6, curveDeg: 0, brightnessPct: 100,
  pos: [0, 1.5, 0], rot: [0, 0, 0], wiring: defaultWiring(), ...over,
  // Estes testes são do sistema genérico (o OmegaPix tem as ferragens Prolights, testadas em prolights.test.ts).
  rig: { system: 'generic', ...over.rig },
});

test('Suspensa: pontos por fly bar, peso por ponto, máximo de suspensos e WLL', () => {
  const p = cat.led(PANEL)!;
  const w = wall({ rig: { mode: 'flown', barM: 1, attach: 'clamp' } });
  const r = analyzeRig(w, p, { ...emptyProject(), items: [w] });
  assert.equal(r.points, 4, '8 colunas / 2 por fly bar de 1 m');
  const hw = HW.bar1.kg + HW.shackle.kg * 2 + HW.sling.kg + HW.clamp.kg;
  near(r.pointKg, 2 * 6 * p.kg + hw, 1e-9);
  assert.equal(r.pointWLL, HW.clamp.wll);
  assert.equal(r.motors, 4, 'pontos livres: um motor por ponto');
  near(r.motorKg, ((r.ledKg + r.hardwareKg) * DYNAMIC) / 4, 1e-9);
  assert.equal(r.verdict, 'ok');
  // Mais painéis na vertical do que o fabricante permite.
  const tall = wall({ rows: p.maxHang! + 1, rig: { mode: 'flown' } });
  const rt = analyzeRig(tall, p, { ...emptyProject(), items: [tall] });
  assert.equal(rt.verdict, 'unsafe');
  assert.ok(rt.problems.some((x) => /máximo é/.test(x)));
});

test('Suspensa numa truss: motores automáticos e a carga soma-se à truss', () => {
  const t: TrussItem = { id: 't', type: 'truss', name: 'T1', model: 'prolyte-h30v', length: 8, radius: 0, pos: [0, 5.5, 0], rot: [0, 0, 0] };
  const w = wall({ rig: { mode: 'flown', truss: 't', attach: 'clamp', motorWLL: 500 } });
  const proj = { ...emptyProject(), items: [t, w] };
  const r = analyzeRig(w, cat.led(PANEL), proj);
  assert.equal(r.trussName, 'T1');
  assert.ok(r.motors >= 3, 'truss de 8 m: no máximo 4 m entre motores');
  assert.ok(r.motorKg <= 500);
  const a = analyzeProject(proj, cat);
  near(a.trusses[0].loadKg, r.ledKg + r.hardwareKg, 1e-6);
  assert.ok(a.bom.some((l) => l.kind === 'Estrutura LED' && /Motor de corrente 500 kg/.test(l.model)));
  // Ledwall mais largo do que a truss.
  const wide = wall({ cols: 20, rig: { mode: 'flown', truss: 't', attach: 'clamp' } });
  assert.ok(analyzeRig(wide, cat.led(PANEL), { ...emptyProject(), items: [t, wide] }).problems.some((x) => /mais largo/.test(x)));
});

test('No chão: stacks a cada 2 m, derrube × 1,5 e lastro ≥ peso do LED', () => {
  const p = cat.led(PANEL)!;
  const base = { mode: 'stack' as const, baseM: 1 as const, stackM: 1.5, hLoadKgM2: 10, maxStack: 10 };
  // 8 × 0,5 m = 4 m → 3 stacks (troço de 2 m).
  const w0 = wall({ rig: { ...base, ballastKg: 0 } });
  const r0 = analyzeRig(w0, p, { ...emptyProject(), items: [w0] });
  assert.equal(r0.stacks, 3);
  near(r0.spanM, 2, 1e-9);
  const W = 4, H = 3;
  near(r0.overturnKgm, OVERTURN_SF * 10 * W * H * (H / 2), 1e-6, 'carga a meia altura, parede no chão');
  assert.equal(r0.verdict, 'unsafe', 'sem lastro');
  assert.ok(r0.problems.some((x) => /Lastro total/.test(x)));
  // Com o lastro sugerido passa.
  const w1 = wall({ rig: { ...base, ballastKg: r0.ballastNeedKg } });
  const r1 = analyzeRig(w1, p, { ...emptyProject(), items: [w1] });
  assert.ok(r1.ballastKg >= r1.ledKg);
  assert.ok(r1.restoreKgm >= r1.overturnKgm);
  assert.equal(r1.verdict, 'ok');
  // Vento forte: a mesma parede deixa de passar.
  const w2 = wall({ rig: { ...base, ballastKg: r0.ballastNeedKg, hLoadKgM2: 200 } });
  assert.equal(analyzeRig(w2, p, { ...emptyProject(), items: [w2] }).verdict, 'unsafe');
  // Sem máximo manual, vale o da base de dados (o OmegaPix empilha até 20); um painel sem máximo fica por confirmar.
  const w3 = wall({ rig: { ...base, ballastKg: r0.ballastNeedKg, maxStack: 0 } });
  assert.equal(analyzeRig(w3, p, { ...emptyProject(), items: [w3] }).verdict, 'ok');
  const w4 = wall({ panel: 'unilumin-upad4-26', rig: { ...base, ballastKg: 500, maxStack: 0 } });
  assert.equal(analyzeRig(w4, cat.led('unilumin-upad4-26'), { ...emptyProject(), items: [w4] }).verdict, 'unknown');
});

test('PDF: folha de estrutura por parede com estrutura', async () => {
  const w = wall({ rig: { mode: 'stack', ballastKg: 100, maxStack: 10 } });
  const proj = { ...emptyProject(), items: [w] };
  const pages = async (pr: typeof proj) => (await PDFDocument.load(await buildPdf(pr, cat, analyzeProject(pr, cat)))).getPageCount();
  const none = { ...emptyProject(), items: [wall()] };
  assert.equal(await pages(proj), (await pages(none)) + 1, 'mais uma folha: Estrutura');
});
