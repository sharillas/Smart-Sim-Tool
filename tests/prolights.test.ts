import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, defaultWiring, emptyProject } from '../src/core/model';
import { DISC, HOLDER, analyzeRig, discRule } from '../src/core/rigging';
import { OX, OX_BASE_H, frameStack, oxLayout, supportJoints } from '../src/core/prolightsox';
import { analyzeProject } from '../src/core/report';
import { buildPdf } from '../src/pdf/sheet';
import { PDFDocument } from 'pdf-lib';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const near = (a: number, b: number, tol: number, msg?: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} esperado ${b} ± ${tol}, obtido ${a}`);
const wall = (over: Partial<LedWallItem> = {}): LedWallItem => ({
  id: 'L', type: 'ledwall', name: 'LED', panel: 'prolights-omegapix-26be', cols: 8, rows: 6, curveDeg: 0, brightnessPct: 100,
  pos: [0, OX_BASE_H + 1.5, 0], rot: [0, 0, 0], wiring: defaultWiring(), rig: { mode: 'stack' }, ...over,
});

test('Base de dados: OmegaPix 26BE/39T e Upad III com as ferragens Prolights OX', () => {
  for (const id of ['prolights-omegapix-26be', 'prolights-omegapix-39t', 'unilumin-upad3-26']) {
    const p = cat.led(id)!;
    assert.equal(p.stack, 'prolights-ox', id);
    assert.equal(p.maxStack, 20, id);
    assert.deepEqual(p.panel, { w: 500, h: 500, d: 90.6 }, id);
    assert.equal(p.kg, 9, id);
  }
  const up = cat.led('unilumin-upad3-26')!;
  assert.deepEqual(up.power, { max: 120, avg: 40 });
  assert.deepEqual(up.curve, { min: -3, max: 10 });
});

test('Desenhos: barras OXHGB, ground bar a 163 mm e quadros OXBS empilhados até ao topo', () => {
  near(OX_BASE_H, 0.163, 1e-9);
  near(OX.feet1[1] - OX.feet1[0], 0.35, 1e-9, 'OXHGB01: pés a 350 mm');
  near(OX.feet2[2] - OX.feet2[0], 0.85, 1e-9, 'OXHGB02: pés extremos a 850 mm');
  near(OX.cjbFeet[1] - OX.cjbFeet[0], 0.596, 1e-9, 'OXCJB: pés a 596 mm');
  assert.deepEqual(frameStack(1), [21]);
  assert.deepEqual(frameStack(2), [41]);
  assert.deepEqual(frameStack(3), [41, 21]);
  assert.deepEqual(frameStack(4), [41, 41]);
  // 8 colunas retas: 4 OXHGB02; 7 colunas: 3 × 02 + 1 × 01; parede curva: só 01.
  const p = cat.led('prolights-omegapix-26be')!;
  assert.deepEqual(oxLayout(wall(), p, 1.5).bars.map((b) => b.n), [2, 2, 2, 2]);
  assert.deepEqual(oxLayout(wall({ cols: 7 }), p, 1.5).bars.map((b) => b.n), [2, 2, 2, 1]);
  assert.ok(oxLayout(wall({ curveDeg: 5 }), p, 1.5).bars.every((b) => b.n === 1));
});

test('Apoios traseiros: por defeito a 1,5 m, editável', () => {
  assert.deepEqual(supportJoints(8, 0.5, 1.5), [1, 4, 7]);
  assert.deepEqual(supportJoints(8, 0.5, 2), [1, 4, 7], 'distribuídos por igual');
  assert.deepEqual(supportJoints(12, 0.5, 2), [1, 4, 8, 11]);
  assert.deepEqual(supportJoints(8, 0.5, 1), [1, 3, 5, 7]);
  assert.deepEqual(supportJoints(2, 0.5, 1.5), [1]);
  assert.deepEqual(supportJoints(1, 0.5, 1.5), [0.5]);
  const p = cat.led('prolights-omegapix-26be')!;
  const r = analyzeRig(wall(), p, emptyProject());
  assert.equal(r.system, 'ox');
  assert.equal(r.stacks, 3);
  near(r.spanM, 1.5, 1e-9);
  const r2 = analyzeRig(wall({ rig: { mode: 'stack', supportM: 2 } }), p, emptyProject());
  assert.ok(r2.spanM <= 2 + 1e-9);
});

test('Lastro em discos de 10 kg: regra da casa (1 m = 2, 2 m = 3, 3 m = 4) e material', () => {
  assert.equal(discRule(1), 2);
  assert.equal(discRule(2), 3);
  assert.equal(discRule(3), 4);
  assert.equal(discRule(2.5), 4);
  const p = cat.led('prolights-omegapix-26be')!;
  const r = analyzeRig(wall(), p, emptyProject()); // 6 linhas = 3 m
  assert.equal(r.discs, 4);
  near(r.ballastKg, 3 * (4 * DISC.kg + HOLDER.kg), 1e-9);
  const qty = (re: RegExp) => r.bom.find((l) => re.test(l.name))?.qty ?? 0;
  assert.equal(qty(/Disco de ferro/), 12);
  assert.equal(qty(/Suporte de pesos/), 3);
  assert.equal(qty(/OXHGB02/), 4);
  assert.equal(qty(/OXCJB/), 3);
  assert.equal(qty(/OXBS41/), 3);
  assert.equal(qty(/OXBS21/), 3);
  assert.equal(qty(/OXBSC/), 18);
  // Discos manuais e lastro em kg.
  assert.equal(analyzeRig(wall({ rig: { mode: 'stack', discs: 6 } }), p, emptyProject()).discs, 6);
  const kg = analyzeRig(wall({ rig: { mode: 'stack', ballastMode: 'kg', ballastKg: 50 } }), p, emptyProject());
  assert.equal(kg.discs, 0);
  near(kg.ballastKg, 150, 1e-9);
  // Traulux também leva discos por pé.
  const t = analyzeRig(wall({ panel: 'traulux-trent-26-reto', pos: [0, 0.12 + 1.5, 0] }), cat.led('traulux-trent-26-reto'), emptyProject());
  assert.equal(t.system, 'spider');
  assert.equal(t.discs, 4);
  assert.ok(t.bom.some((l) => /Disco de ferro/.test(l.name) && l.qty === 3 * 4), '3 stacks (de 2 em 2 m) × 4 discos');
});

test('Derrube: com os discos sugeridos passa; Upad III usa o mesmo sistema', () => {
  const p = cat.led('prolights-omegapix-26be')!;
  const r0 = analyzeRig(wall({ rig: { mode: 'stack', hLoadKgM2: 12, discs: 1 } }), p, emptyProject());
  assert.equal(r0.verdict, 'unsafe');
  const need = Math.ceil(Math.max(0, r0.ballastNeedKg - HOLDER.kg) / DISC.kg);
  const r1 = analyzeRig(wall({ rig: { mode: 'stack', hLoadKgM2: 12, discs: need } }), p, emptyProject());
  assert.ok(r1.restoreKgm >= r1.overturnKgm, `${r1.restoreKgm} >= ${r1.overturnKgm}`);
  const u = analyzeRig(wall({ panel: 'unilumin-upad3-26' }), cat.led('unilumin-upad3-26'), emptyProject());
  assert.equal(u.system, 'ox');
  assert.ok(!u.warnings.some((x) => /mm acima do chão/.test(x)), 'pousada na ground bar');
});

test('Suspensa com OXHGB: um ponto por coluna e máximo de 20 suspensos', () => {
  const p = cat.led('prolights-omegapix-26be')!;
  const r = analyzeRig(wall({ rig: { mode: 'flown', attach: 'clamp' } }), p, emptyProject());
  assert.equal(r.points, 8);
  assert.ok(r.bom.some((l) => /OXHGB02/.test(l.name) && l.qty === 4));
  near(r.pointKg, 6 * 9 + (4 * 8) / 8 + 0.6 * 2 + 1.2 + 0.7, 1e-6);
  assert.equal(analyzeRig(wall({ rows: 21, rig: { mode: 'flown' } }), p, emptyProject()).verdict, 'unsafe');
  // Genérico à escolha.
  assert.equal(analyzeRig(wall({ rig: { mode: 'flown', system: 'generic' } }), p, emptyProject()).points, 4);
});

test('PDF: folha de estrutura Prolights', async () => {
  const project = { ...emptyProject(), items: [wall()] };
  const a = analyzeProject(project, cat);
  assert.equal(a.rigs[0].system, 'ox');
  const doc = await PDFDocument.load(await buildPdf(project, cat, a));
  const p0 = { ...emptyProject(), items: [wall({ rig: { mode: 'none' } })] };
  const none = await PDFDocument.load(await buildPdf(p0, cat, analyzeProject(p0, cat)));
  assert.equal(doc.getPageCount(), none.getPageCount() + 1);
});
