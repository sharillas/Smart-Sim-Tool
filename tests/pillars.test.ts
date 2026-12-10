import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, defaultWiring, emptyProject } from '../src/core/model';
import { rigOf } from '../src/core/rigging';
import { rowEdgesM } from '../src/core/ledrows';
import { stackColumns } from '../src/core/traulux';
import { PILLAR, pillarLayout } from '../src/core/pillars';

const cat = new Catalog(JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb);
const P = cat.led('unilumin-upad4-26')!;
const near = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `esperado ${b}, obtido ${a}`);
const wall = (over: Partial<LedWallItem> = {}): LedWallItem => ({
  id: 'L', type: 'ledwall', name: 'LED', panel: P.id, cols: 12, rows: 6, curveDeg: 0, brightnessPct: 100,
  pos: [0, 1.5, 0], rot: [0, 0, 0], wiring: defaultWiring(), rig: { mode: 'stack', system: 'pillars' } as never, ...over,
});
const layout = (w: LedWallItem) => pillarLayout(w, P, rigOf(w), rowEdgesM(w, cat));

test('pilares: colunas por stackColumns e posição atrás das costas do cabinet', () => {
  const w = wall(), L = layout(w), pd = P.panel.d / 1000;
  assert.deepEqual(L.cols, stackColumns(12, 0.5, 2));
  assert.equal(L.frames.length, L.cols.length);
  for (const f of L.frames) { near(f.z, -(pd / 2 + 0.8)); near(f.yawDeg, 0); }
  assert.equal(L.truss, 'prolyte-h30v');
});

test('pilares: ledwall côncavo de 24 colunas segue a curva (yaw e z diferentes por pilar)', () => {
  const L = layout(wall({ cols: 24, curveDeg: 7.5 }));
  const yaws = new Set(L.frames.map((f) => Math.round(f.yawDeg * 100)));
  assert.ok(yaws.size > 3, 'cada pilar com a rotação da sua coluna');
  assert.ok(Math.abs(L.frames[0].z - L.frames[Math.floor(L.frames.length / 2)].z) > 0.05, 'pontas e meio a profundidades diferentes');
  assert.ok(L.bumperRuns.length === L.frames.length - 1);
});

test('pilares: braços a 0,25 m e depois ≤ 1 m, o último ≤ H − 0,15 (mínimo 2)', () => {
  const a = PILLAR.armHeights(3);
  near(a[0], 0.25); assert.deepEqual(a.map((x) => Math.round(x * 100) / 100), [0.25, 1.25, 2.25, 2.85]);
  for (let i = 1; i < a.length; i++) assert.ok(a[i] - a[i - 1] <= 1 + 1e-9);
  assert.ok(PILLAR.armHeights(0.5).length >= 2);
  assert.ok(PILLAR.armHeights(1).length >= 2);
});

test('pilares: altura do truss cobre o topo menos 0,1 m e os segmentos somam a altura', () => {
  const L = layout(wall());
  const top = 6 * 0.5;
  assert.ok(L.heightM >= top - 0.1 - 1e-6);
  near(L.segments.reduce((s, x) => s + x.len * x.qty, 0), L.heightM);
  assert.ok(L.armHeights.every((h) => h < L.heightM));
});

test('pilares: 1 coluna → 1 pilar, sem bumper; bumper desligado → 0 m', () => {
  const one = layout(wall({ cols: 1 }));
  assert.equal(one.frames.length, 1); assert.equal(one.bumperM, 0); assert.equal(one.bumperRuns.length, 0);
  const off = layout(wall({ rig: { mode: 'stack', system: 'pillars', bumper: false } as never }));
  assert.equal(off.bumperM, 0);
  const on = layout(wall());
  assert.ok(on.bumperM > 0);
});

import { analyzeRig, DISC, HOLDER } from '../src/core/rigging';
import { rowSpecs } from '../src/core/ledrows';
import { trussType } from '../src/core/truss';

const proj = { items: [] } as never;
const run = (w: LedWallItem) => analyzeRig(w, P, proj, () => 0, rowSpecs(w, cat));
const qty = (r: ReturnType<typeof run>, re: RegExp) => r.bom.filter((l) => re.test(l.name)).reduce((s, l) => s + l.qty, 0);

test('analyzeRig com pilares: sistema, material e peso', () => {
  const w = wall(), r = run(w), L = layout(w), t = trussType('prolyte-h30v');
  assert.equal(r.system, 'pillars');
  assert.equal(r.stacks, L.frames.length);
  for (const s of L.segments) {
    const line = r.bom.find((l) => /Prolyte H30V/.test(l.name) && l.name.includes(`${s.len}`.replace('.', ',')));
    assert.ok(line, `segmento ${s.len} m em falta`);
    assert.equal(line!.qty, s.qty * L.frames.length);
  }
  assert.equal(qty(r, /Base plate do pilar/), L.frames.length);
  assert.ok(r.bom.some((l) => /Tubo Ø50/.test(l.name)));
  assert.ok(r.bom.some((l) => /bumper/i.test(l.name)));
  const arms = L.frames.length * L.armHeights.length * L.armM, trussKg = L.frames.length * L.heightM * t.kgPerM;
  assert.ok(r.hardwareKg >= trussKg + L.frames.length * PILLAR.baseKg + arms * PILLAR.armKgPerM + L.bumperM * PILLAR.bumperKgPerM - 1e-6);
  assert.ok(r.ballastKg > 0, 'lastro por pilar em discos (regra da casa)');
  assert.ok(r.discs > 0);
});

test('analyzeRig com pilares: sem lastro cai no derrube frontal; com discos suficientes passa', () => {
  const tall = wall({ rig: { mode: 'stack', system: 'pillars', ballastMode: 'kg', ballastKg: 0 } as never });
  const bad = run(tall);
  assert.equal(bad.verdict, 'unsafe');
  assert.ok(bad.problems.some((x) => /Derrube/.test(x)));
  const good = run(wall({ rig: { mode: 'stack', system: 'pillars', ballastMode: 'discs', discs: 10 } as never }));
  assert.ok(!good.problems.some((x) => /Derrube/.test(x)), good.problems.join(' | '));
  assert.ok(good.restoreKgm >= good.overturnKgm);
  near(good.ballastKg, good.stacks * (10 * DISC.kg + HOLDER.kg));
});

test('analyzeRig com pilares: bumper desligado tira o tubo; painel sem máximo avisa', () => {
  const r = run(wall({ rig: { mode: 'stack', system: 'pillars', bumper: false } as never }));
  assert.ok(!r.bom.some((l) => /bumper/i.test(l.name)));
  if (!P.maxStack) assert.ok(r.warnings.some((x) => /Sem máximo/.test(x)));
});

test('projeto antigo (sistema auto/genérico): material e peso iguais aos de antes', () => {
  const r = run(wall({ rig: { mode: 'stack' } as never }));
  assert.equal(r.system, 'generic');
  assert.equal(r.hardwareKg, 120);
  assert.equal(r.stacks, 4); assert.equal(r.bases, 6);
  assert.deepEqual(r.bom, [{ qty: 6, name: 'Base plate 1 m' }, { qty: 4, name: 'Stack / escora traseira 1.5 m' }]);
});

test('pilares num painel de fabricante: system pillars ganha ao sistema do fabricante', () => {
  const spider = cat.led('traulux-trent-26-reto')!, ox = cat.led('unilumin-upad3-26')!;
  for (const p of [spider, ox]) {
    const w = wall({ panel: p.id, rows: 3, rig: { mode: 'stack', system: 'pillars' } as never });
    const r = analyzeRig(w, p, proj, () => 0, rowSpecs(w, cat));
    assert.equal(r.system, 'pillars');
  }
});

import { analyzeProject } from '../src/core/report';

test('relatório: os segmentos de truss dos pilares entram em «Truss», o resto em «Estrutura LED»', () => {
  const w = wall();
  const pr = emptyProject(); pr.items.push(w);
  const r = analyzeProject(pr, cat);
  const truss = r.bom.filter((l) => l.kind === 'Truss' && /\(pilar\)/.test(l.model));
  assert.ok(truss.length > 0);
  assert.ok(r.bom.some((l) => l.kind === 'Estrutura LED' && /Base plate do pilar/.test(l.model)));
  assert.ok(!r.bom.some((l) => l.kind === 'Estrutura LED' && /^Truss /.test(l.model)));
});

import { PDFDocument } from 'pdf-lib';
import { buildPdf } from '../src/pdf/sheet';
import { newStage } from '../src/core/model';

test('PDF: folha de estrutura por ledwall com pilares (curvo) e com estrado, sem exceção', async () => {
  const pages = async (pr: ReturnType<typeof emptyProject>) => (await PDFDocument.load(await buildPdf(pr, cat, analyzeProject(pr, cat)))).getPageCount();
  const mk = (rig: object, extra: LedWallItem['pos'] = [0, 1.1, 0]) => wall({ cols: 12, rows: 2, curveDeg: 7.5, pos: extra, rig: rig as never });
  const none = emptyProject(); none.items.push(mk({ mode: 'none' }));
  const pil = emptyProject(); pil.items.push(mk({ mode: 'stack', system: 'pillars' }));
  const deck = emptyProject(); const st = newStage(1, 'topline-20x10'); st.pos = [0, 0.6, 0]; deck.items.push(st, mk({ mode: 'stack', system: 'deck' }));
  const base = await pages(none);
  assert.equal(await pages(pil), base + 1);
  assert.ok((await pages(deck)) >= base + 1);
});

test('pilares: o lastro sugerido (ballastNeedKg) basta mesmo quando o derrube para trás é o que manda', () => {
  // 12 linhas com braço de 0,8 m: sem lastro o limite é o derrube para trás (o lastro tem de pesar também aí).
  const base = { mode: 'stack', system: 'pillars', ballastMode: 'kg', ballastKg: 0 };
  const w0 = wall({ rows: 12, pos: [0, 3, 0], rig: base as never });
  const r0 = run(w0);
  assert.ok(r0.ballastNeedKg > 0);
  const r1 = run(wall({ rows: 12, pos: [0, 3, 0], rig: { ...base, ballastKg: r0.ballastNeedKg } as never }));
  assert.ok(r1.restoreKgm >= r1.overturnKgm - 1e-6, `lastro sugerido ${r0.ballastNeedKg} kg por pilar ainda dá restore ${r1.restoreKgm} < ${r1.overturnKgm}`);
  assert.ok(!r1.problems.some((x) => /Derrube/.test(x)), r1.problems.join(' | '));
});
