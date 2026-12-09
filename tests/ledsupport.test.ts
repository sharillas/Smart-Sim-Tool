import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, defaultWiring } from '../src/core/model';
import { rowEdgesM } from '../src/core/ledrows';
import { SPIDER, spiderLayout } from '../src/core/traulux';
import { oxLayout } from '../src/core/prolightsox';

const cat = new Catalog(JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb);
const near = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `esperado ${b}, obtido ${a}`);
const wall = (over: Partial<LedWallItem> = {}): LedWallItem => ({
  id: 'L', type: 'ledwall', name: 'LED', panel: 'yestech-mu-26-1000', cols: 4, rows: 3, curveDeg: 0, brightnessPct: 100,
  pos: [0, 1.5, 0], rot: [0, 0, 0], wiring: defaultWiring(), ...over,
});

test('rowEdgesM: fronteiras das linhas, de baixo para cima', () => {
  assert.deepEqual(rowEdgesM(wall(), cat), [0, 1, 2, 3]);
  assert.deepEqual(rowEdgesM(wall({ rowPanels: ['yestech-mu-26-1000', 'yestech-mu-26-1000', 'unilumin-upad4-26'] }), cat), [0, 1, 2, 2.5]);
});

test('Spider com linhas mistas: braços e módulos pelas alturas reais', () => {
  const p = cat.led('traulux-trent-26-reto')!;
  const edges = [0, 1, 2, 2.5];
  const L = spiderLayout(wall({ panel: p.id }), p, 2, edges);
  assert.equal(L.arms, 3);
  assert.deepEqual(L.armHeights.map((x) => Math.round(x * 1000) / 1000), [1.013, 2.013, 2.513]);
  assert.ok(SPIDER.towerY + L.modules * SPIDER.module >= SPIDER.baseH + 2.5 + SPIDER.armDy + 0.02);
  const u = spiderLayout(wall({ panel: p.id, rows: 4 }), p);
  assert.deepEqual(u.armHeights.map((x) => Math.round(x * 1000) / 1000), [0.513, 1.013, 1.513, 2.013]);
});

test('OX com linhas mistas: um ligador por linha, ao centro da linha', () => {
  const p = cat.led('unilumin-upad3-26')!;
  const L = oxLayout(wall({ panel: p.id }), p, 2, [0, 1, 2, 2.5]);
  assert.deepEqual(L.rowMids, [0.5, 1.5, 2.25]);
  assert.equal(L.connectors, 3);
  assert.deepEqual(oxLayout(wall({ panel: p.id, rows: 2 }), p, 2).rowMids, [0.25, 0.75]);
});

import { curveExtent } from '../src/core/ledsupport';
import { analyzeRig, rigOf } from '../src/core/rigging';
import { rowSpecs } from '../src/core/ledrows';

test('curveExtent: parede reta tem corda = arco e flecha 0', () => {
  const p = cat.led('yestech-mu-26-1000')!;
  const e = curveExtent(wall({ cols: 4 }), p);
  const pw = p.panel.w / 1000;
  near(e.arcM, 4 * pw); near(e.chordM, 4 * pw); near(e.sagM, 0); near(e.fwdOffsetM, 0);
});

test('curveExtent: 2 colunas com junta a° → corda 2·w·cos(a/2), flecha w·sin(a/2)', () => {
  const p = cat.led('yestech-mu-26-1000')!;
  const w = p.panel.w / 1000, a = 10 * Math.PI / 180;
  const e = curveExtent(wall({ cols: 2, curveDeg: 10 }), p);
  near(e.chordM, 2 * w * Math.cos(a / 2), 1e-6); near(e.sagM, w * Math.sin(a / 2), 1e-6);
  assert.ok(e.chordM < e.arcM);
});

test('analyzeRig: ledwall curvo usa a corda na carga e dá crédito de flecha ao derrube frontal', () => {
  const p = cat.led('yestech-mu-26-1000')!;
  const proj = { items: [] } as never;
  const straight = wall({ cols: 6, rows: 2, rig: { mode: 'stack', system: 'generic' } as never }), curved = wall({ cols: 6, rows: 2, curveDeg: 12, rig: { mode: 'stack', system: 'generic' } as never });
  const rs = analyzeRig(straight, p, proj, () => 0, rowSpecs(straight, cat));
  const rc = analyzeRig(curved, p, proj, () => 0, rowSpecs(curved, cat));
  assert.ok(rigOf(curved).mode !== 'none');
  assert.ok(rc.overturnKgm < rs.overturnKgm, 'menor área projetada → menor derrubador');
  assert.ok(rc.restoreKgm >= rs.restoreKgm, 'a flecha nunca reduz o estabilizador');
});

import { deckBelow } from '../src/core/ledsupport';
import { emptyProject, newStage } from '../src/core/model';
import { analyzeStage } from '../src/core/stagedex';

test('estrado: deckBelow acha o estrado por baixo da base do ledwall', () => {
  const st = newStage(1, 'topline-20x10');
  st.pos = [0, 0.6, 0];
  const w = wall({ cols: 4, rows: 2, pos: [0, 1.1, 0], panel: 'unilumin-upad4-26', rig: { mode: 'stack', system: 'deck' } as never });
  const pr = emptyProject(); pr.items.push(st, w);
  const d = deckBelow(pr, w, 1, 0.07);
  assert.ok(d);
  assert.equal(d!.stage.id, st.id);
  near(d!.topY, 0.6);
  assert.ok(d!.rearM > 0 && d!.frontM > 0);
  near(d!.rearM, 1.5 + 0.035, 1e-6);
  near(d!.frontM, 1.5 - 0.035, 1e-6);
  // fora da área do estrado, ou a outra cota → nenhum
  assert.equal(deckBelow(pr, { ...w, pos: [20, 1.1, 0] }, 1), null);
  assert.equal(deckBelow(pr, { ...w, pos: [0, 2.1, 0] }, 1), null);
});

test('estrado: analyzeRig com system deck usa o estrado e dispensa lastro', () => {
  const st = newStage(1, 'topline-20x10');
  st.pos = [0, 0.6, 0];
  const p = cat.led('unilumin-upad4-26')!;
  const w = wall({ cols: 4, rows: 2, pos: [0, 1.1, 0], panel: p.id, rig: { mode: 'stack', system: 'deck' } as never });
  const pr = emptyProject(); pr.items.push(st, w);
  const r = analyzeRig(w, p, pr, () => 0, rowSpecs(w, cat));
  assert.equal(r.system, 'deck');
  assert.equal(r.ballastKg, 0); assert.equal(r.discs, 0);
  assert.ok(r.bom.some((l) => /Tubo Ø50/.test(l.name)) && r.bom.some((l) => /diagonal/i.test(l.name)));
  assert.ok(r.restoreKgm > 0);
  assert.ok(analyzeStage(st).weightKg > 0);
  assert.ok(!r.warnings.some((x) => /Sem estrado por baixo/.test(x)));
});

test('estrado: sem estrado por baixo → aviso exato e veredicto «por confirmar», sem exceção', () => {
  const p = cat.led('unilumin-upad4-26')!;
  const w = wall({ cols: 4, rows: 2, pos: [0, 1.1, 0], panel: p.id, rig: { mode: 'stack', system: 'deck' } as never });
  const pr = emptyProject(); pr.items.push(w);
  const r = analyzeRig(w, p, pr, () => 0, rowSpecs(w, cat));
  assert.equal(r.system, 'deck');
  assert.ok(r.warnings.includes('Sem estrado por baixo do ledwall: o suporte em estrado precisa de um estrado.'));
  assert.equal(r.verdict, 'unknown');
  assert.equal(r.problems.length, 0);
});
