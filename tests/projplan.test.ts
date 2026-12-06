import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { defaultVenue, emptyProject, ProjectorItem, SurfaceItem } from '../src/core/model';
import { mpcdiData, surfaceBuffer } from '../src/core/mpcdi';
import { fitBuffer, gridModel, projectionSig, scalePlan, type GridOpts, type ProjectionPlan, projectionManifest, projectionPlan, projFileName, uniqueProjFiles, setThrowDistance, sliceProjector, type RgbaImage } from '../src/core/projplan';
import { overlaps } from '../src/core/measure';
import { defaultWarp } from '../src/core/warp';
import { analyzeProjector } from '../src/core/coverage';
import { resolveOptics, worldRay } from '../src/core/optics';
import type { MpcdiRegion } from '../src/core/mpcdi';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);

const screen = (over: Partial<SurfaceItem> = {}): SurfaceItem => ({
  id: 's', type: 'surface', name: 'Tela', shape: 'plane', width: 20, height: 12, radius: 0, arcDeg: 0,
  convex: false, twoSided: false, gain: 1, pos: [0, 0, 0], rot: [0, 0, 0], ...over,
});
const proj = (over: Partial<ProjectorItem> = {}): ProjectorItem => ({
  id: 'p', type: 'projector', name: 'P', model: 'pt-rq25k', lens: 'ET-D75LE20', zoom: 0, shiftV: 0, shiftH: 0,
  color: '#fff', on: true, pos: [0, 0, 10], rot: [0, 0, 0], ...over,
});
const projectOf = (...items: (SurfaceItem | ProjectorItem)[]) => ({ ...emptyProject(), items });

test('fitBuffer: dentro dos limites não mexe', () => {
  assert.deepEqual(fitBuffer([4000, 2000]), { res: [4000, 2000], scaled: false });
});

test('fitBuffer: limita o lado e a área', () => {
  const r = fitBuffer([30000, 15000]);
  assert.equal(r.scaled, true);
  assert.ok(Math.max(...r.res) <= 16384, `lado ${r.res}`);
  assert.ok(r.res[0] * r.res[1] <= 100e6, `área ${r.res[0] * r.res[1]}`);
  assert.ok(Math.abs(r.res[0] / r.res[1] - 2) / 2 < 0.001, `proporção ${r.res}`);
});

test('fitBuffer: nunca devolve zero', () => {
  const r = fitBuffer([100000, 1]);
  assert.ok(r.res[0] >= 1 && r.res[1] >= 1);
});

const twoSideBySide = (w = 20, h = 12, dx = 5) => projectOf(screen({ width: w, height: h }), proj({ id: 'a', name: 'A', pos: [-dx, 0, 10] }), proj({ id: 'b', name: 'B', pos: [dx, 0, 10] }));

test('surfaceBuffer: igual ao mpcdiData para essa superfície', () => {
  const p = twoSideBySide(10, 6, 2.5);
  const want = mpcdiData(p, cat).buffers[0];
  const { buffer, warnings } = surfaceBuffer(p, cat, 's');
  assert.ok(buffer && want);
  assert.ok(want.res[0] * want.res[1] <= 100e6, 'cenário abaixo do limite de área');
  assert.deepEqual(buffer!.res, want.res);
  assert.deepEqual(buffer!.regions.map((r) => [r.id, r.x, r.y, r.w, r.h]), want.regions.map((r) => [r.id, r.x, r.y, r.w, r.h]));
  assert.deepEqual(warnings.filter((w) => /reduzid/.test(w)), []);
});

test('surfaceBuffer: acima de 100 Mpx reduz o panorama (o MPCDI mantém o seu buffer) e avisa', () => {
  const p = twoSideBySide();
  const full = mpcdiData(p, cat).buffers[0];
  assert.ok(full.res[0] * full.res[1] > 100e6, 'cenário acima do limite de área');
  const { buffer, warnings } = surfaceBuffer(p, cat, 's');
  assert.ok(buffer!.res[0] * buffer!.res[1] <= 100e6);
  assert.ok(Math.abs(buffer!.res[0] / buffer!.res[1] - full.res[0] / full.res[1]) < 0.001);
  assert.ok(warnings.some((w) => /reduzid/.test(w)), warnings.join('|'));
});

test('surfaceBuffer: res manual', () => {
  const { buffer } = surfaceBuffer(twoSideBySide(), cat, 's', { res: [3840, 2304] });
  assert.deepEqual(buffer!.res, [3840, 2304]);
});

test('surfaceBuffer: res manual enorme é reduzido com aviso', () => {
  const { buffer, warnings } = surfaceBuffer(twoSideBySide(), cat, 's', { res: [40000, 20000] });
  assert.ok(Math.max(...buffer!.res) <= 16384 && buffer!.res[0] * buffer!.res[1] <= 100e6);
  assert.ok(warnings.some((w) => /limitad|reduzid/i.test(w)), warnings.join('|'));
});

test('surfaceBuffer: sem projetores nessa superfície devolve null', () => {
  const p = projectOf(screen(), screen({ id: 't', name: 'Outra', pos: [50, 0, 0] }), proj({ pos: [0, 0, 10] }));
  const r = surfaceBuffer(p, cat, 't');
  assert.equal(r.buffer, null);
});

test('surfaceBuffer: projetor que aponta para fora avisa «não atinge»', () => {
  const p = projectOf(screen(), proj({ rot: [0, 180, 0] }));
  const r = surfaceBuffer(p, cat, 's');
  assert.equal(r.buffer, null);
  assert.ok(r.warnings.some((w) => /não atinge/.test(w)), r.warnings.join('|'));
});

test('surfaceBuffer: projetor desligado sai do buffer', () => {
  const p = projectOf(screen(), proj({ id: 'a', name: 'A', pos: [-5, 0, 10] }), proj({ id: 'b', name: 'B', pos: [5, 0, 10], on: false }));
  const { buffer } = surfaceBuffer(p, cat, 's');
  assert.deepEqual(buffer!.regions.map((r) => r.name), ['A']);
});

// ── sliceProjector ──────────────────────────────────────────────────────────
const regionOf = (over: Partial<MpcdiRegion> = {}): MpcdiRegion => ({
  id: 'r', projector: 'p', name: 'R', surface: 's', res: [100, 50], x: 0, y: 0, w: 1, h: 1,
  // warp identidade: linha 0 em baixo (wy = 1), linha 1 em cima (wy = 0)
  gw: 2, gh: 2, warp: new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]),
  aw: 2, ah: 2, alpha: new Uint8Array([255, 255, 255, 255]), ...over,
});
const image = (w: number, h: number, f: (x: number, y: number) => [number, number, number]): RgbaImage => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = f(x, y); data.set([r, g, b, 255], (y * w + x) * 4); }
  return { w, h, data };
};
const px = (im: RgbaImage, x: number, y: number) => Array.from(im.data.subarray((y * im.w + x) * 4, (y * im.w + x) * 4 + 4));

test('slice: warp identidade copia a região', () => {
  const src = image(200, 100, (x, y) => [Math.round((x * 255) / 199), Math.round((y * 255) / 99), 0]);
  const out = sliceProjector(src, regionOf({ x: 0.25, y: 0.25, w: 0.5, h: 0.5 }), [100, 50], { blend: false });
  assert.equal(out.w, 100); assert.equal(out.h, 50);
  const a = px(out, 0, 0), b = px(src, 50, 25), c = px(out, 99, 49), d = px(src, 149, 74);
  for (let k = 0; k < 3; k++) { assert.ok(Math.abs(a[k] - b[k]) <= 1, `canto (0,0) canal ${k}: ${a[k]} vs ${b[k]}`); assert.ok(Math.abs(c[k] - d[k]) <= 1, `canto (99,49) canal ${k}: ${c[k]} vs ${d[k]}`); }
});

test('slice: blend multiplica pelo alpha', () => {
  const src = image(40, 40, () => [200, 100, 50]);
  const reg = regionOf({ alpha: new Uint8Array([128, 128, 128, 128]) });
  const withBlend = px(sliceProjector(src, reg, [20, 20], { blend: true }), 10, 10);
  const without = px(sliceProjector(src, reg, [20, 20], { blend: false }), 10, 10);
  assert.deepEqual(without, [200, 100, 50, 255]);
  assert.ok(Math.abs(withBlend[0] - 100.4) <= 1 && Math.abs(withBlend[1] - 50.2) <= 1 && Math.abs(withBlend[2] - 25.1) <= 1, withBlend.join(','));
  assert.equal(withBlend[3], 255);
});

test('slice: soma de alphas linearizados dá 1 na zona partilhada', () => {
  const src = image(1000, 20, () => [255, 255, 255]);
  const enc = (wgt: number) => Math.round(255 * Math.pow(Math.max(0, Math.min(1, wgt)), 1 / 2.2));
  const ramp = (f: (x: number) => number): Uint8Array => {
    const a = new Uint8Array(600 * 2);
    for (let y = 0; y < 2; y++) for (let x = 0; x < 600; x++) a[y * 600 + x] = enc(f(0.6 * ((x + 0.5) / 600)));
    return a;
  };
  // Zona partilhada: 0,4 a 0,6 do buffer. A desce de 1 a 0 nela, B sobe de 0 a 1.
  const A = regionOf({ x: 0, w: 0.6, aw: 600, ah: 2, alpha: ramp((X) => (0.6 - X) / 0.2) });
  const B = regionOf({ x: 0.4, w: 0.6, aw: 600, ah: 2, alpha: new Uint8Array(1200).map((_, i) => enc(((0.6 * ((i % 600) + 0.5)) / 600) / 0.2)) });
  const a = sliceProjector(src, A, [600, 10], { blend: true }), b = sliceProjector(src, B, [600, 10], { blend: true });
  for (let X = 400; X < 600; X += 7) {
    const sum = Math.pow(px(a, X, 5)[0] / 255, 2.2) + Math.pow(px(b, X - 400, 5)[0] / 255, 2.2);
    assert.ok(Math.abs(sum - 1) <= 0.02, `X=${X}: soma ${sum}`);
  }
});

test('slice: sem NaN e tamanho certo, com uma região real', () => {
  const { buffer } = surfaceBuffer(twoSideBySide(10, 6, 2.5), cat, 's');
  const src = image(64, 36, () => [255, 255, 255]);
  const out = sliceProjector(src, buffer!.regions[0], [96, 54], { blend: false });
  assert.equal(out.data.length, 96 * 54 * 4);
  for (let i = 0; i < out.data.length; i += 4) assert.deepEqual(Array.from(out.data.subarray(i, i + 4)), [255, 255, 255, 255], `píxel ${i / 4}`);
});

// ── projectionPlan ──────────────────────────────────────────────────────────
// Dois projetores lado a lado com 20 % de sobreposição: a 10 m a imagem tem 5 m de largura, logo 4 m entre eixos.
const overlapScene = () => projectOf(screen(), proj({ id: 'a', name: 'A', pos: [-2, 0, 10] }), proj({ id: 'b', name: 'B', pos: [2, 0, 10] }));

test('plano: dois projetores 20 % — overlaps coincidem', () => {
  const p = overlapScene();
  const want = overlaps(p, cat);
  assert.ok(want.length >= 1, 'o cenário tem sobreposição');
  const plan = projectionPlan(p, cat, 's')!;
  assert.equal(plan.projectors.length, 2);
  assert.equal(plan.overlaps[0].pxA[0], want[0].pxA[0]);
  assert.equal(plan.overlaps[0].m[0], want[0].m[0]);
  assert.deepEqual(plan.surface, { w: 20, h: 12 });
});

test('plano: zona por cobrir', () => {
  const p = projectOf(screen(), proj({ pos: [0, 0, 10] }));
  const plan = projectionPlan(p, cat, 's')!;
  const r = analyzeProjector(p.items[1] as ProjectorItem, p, cat);
  const want = 1 - (r.imageWidth! * r.imageHeight!) / (20 * 12);
  assert.ok(want > 0.05 && want < 0.95, `cenário com zona por cobrir (${want})`);
  assert.ok(Math.abs(plan.uncovered - want) <= 0.02, `uncovered ${plan.uncovered} vs ${want}`);
  assert.equal(plan.cover.count.length, plan.cover.nu * plan.cover.nv);
});

test('plano: projetor que não atinge a superfície', () => {
  const p = projectOf(screen(), proj({ id: 'a', name: 'A', pos: [-4, 0, 10] }), proj({ id: 'z', name: 'Z', rot: [0, 180, 0] }));
  const plan = projectionPlan(p, cat, 's')!;
  assert.deepEqual(plan.projectors.map((r) => r.id), ['a']);
  assert.ok(plan.warnings.some((w) => /Z.*não atinge/.test(w)), plan.warnings.join('|'));
  assert.equal(projectionPlan(p, cat, 'inexistente'), null);
});

test('plano: superfície sem projetores devolve plano vazio com aviso', () => {
  const plan = projectionPlan(projectOf(screen()), cat, 's')!;
  assert.deepEqual(plan.projectors, []);
  assert.deepEqual(plan.overlaps, []);
  assert.equal(plan.uncovered, 1);
  assert.ok(plan.warnings.length >= 1);
});

test('plano: projetor noutra superfície', () => {
  const s1 = screen({ id: 's1', name: 'Esq', pos: [-30, 0, 0] }), s2 = screen({ id: 's2', name: 'Dir', pos: [30, 0, 0] });
  const p = projectOf(s1, s2, proj({ id: 'p1', name: 'P1', pos: [-30, 0, 10] }), proj({ id: 'p2', name: 'P2', pos: [30, 0, 10] }));
  const a = projectionPlan(p, cat, 's1')!, b = projectionPlan(p, cat, 's2')!;
  assert.deepEqual(a.projectors.map((r) => r.id), ['p1']);
  assert.deepEqual(a.elsewhere, [{ id: 'p2', name: 'P2', surface: 's2' }]);
  assert.deepEqual(b.projectors.map((r) => r.id), ['p2']);
  assert.deepEqual(b.elsewhere.map((e) => e.id), ['p1']);
});

test('plano: desligado não entra', () => {
  const p = projectOf(screen(), proj({ id: 'a', name: 'A', pos: [-4, 0, 10] }), proj({ id: 'b', name: 'B', pos: [4, 0, 10], on: false }));
  const plan = projectionPlan(p, cat, 's')!;
  assert.deepEqual(plan.projectors.map((r) => r.id), ['a']);
  assert.deepEqual(plan.overlaps, []);
});

test('plano: retrato — o raster mantém o tamanho nativo e a fatia gira com a imagem', () => {
  // Imagem em retrato a 10 m: 3,1 × 5 m, a cobrir uma tela de 3×4.
  const p = projectOf(screen({ width: 3, height: 4 }), proj({ rot: [0, 0, 90] }));
  const plan = projectionPlan(p, cat, 's')!;
  const row = plan.projectors[0];
  const native = resolveOptics(p.items[1] as ProjectorItem, cat)!.projector.res;
  assert.deepEqual(row.res, native);
  const grad = image(200, 100, (x) => [Math.round((x * 255) / 199), 0, 0]);
  const out = sliceProjector(grad, row.region, [64, 36], { blend: false });
  const R = (x: number, y: number) => px(out, x, y)[0];
  assert.ok(Math.abs(R(32, 0) - R(32, 35)) > 100, `vertical: ${R(32, 0)} vs ${R(32, 35)}`);
  assert.ok(Math.abs(R(0, 18) - R(63, 18)) < 5, `horizontal: ${R(0, 18)} vs ${R(63, 18)}`);
});

test('plano: warp interno gera aviso', () => {
  const p = projectOf(screen(), proj({ warp: { ...defaultWarp(), on: true, kV: 10 } }));
  const plan = projectionPlan(p, cat, 's')!;
  assert.ok(plan.warnings.some((w) => /warp/i.test(w)), plan.warnings.join('|'));
});

test('plano: cilindro — o warp da região bate com o cálculo analítico', () => {
  const R = 5, ARC = 90;
  const cyl = screen({ id: 'c', name: 'Cil', shape: 'cylinder', radius: R, arcDeg: ARC, height: 4, width: 0 });
  const item = proj({ id: 'q', name: 'Q', pos: [0, 0, R], lens: 'ET-D75LE20' });
  const p = projectOf(cyl, item);
  const plan = projectionPlan(p, cat, 'c')!;
  const reg = plan.projectors[0].region;
  const o = resolveOptics(item, cat)!;
  let checked = 0;
  for (const [i, j] of [[0, 0], [31, 0], [15, 16], [0, reg.gh - 1], [31, reg.gh - 1]] as const) {
    const ru = -1 + (2 * i) / (reg.gw - 1), rv = -1 + (2 * j) / (reg.gh - 1);
    const d = worldRay(item, o, ru, rv).d;
    const dxz = Math.hypot(d[0], d[2]), t = R / dxz;
    const theta = Math.atan2(d[0], -d[2]), y = item.pos[1] + t * d[1];
    const U = theta / ((ARC * Math.PI) / 180) + 0.5, V = y / 4 + 0.5;
    if (U < 0 || U > 1 || V < 0 || V > 1) continue;
    const k = (j * reg.gw + i) * 2;
    const bx = reg.x + reg.warp[k] * reg.w, by = reg.y + reg.warp[k + 1] * reg.h;
    assert.ok(Math.abs(bx - U) <= 0.005, `ponto ${i},${j}: x ${bx} vs ${U}`);
    assert.ok(Math.abs(by - (1 - V)) <= 0.005, `ponto ${i},${j}: y ${by} vs ${1 - V}`);
    checked++;
  }
  assert.ok(checked >= 3, `pontos verificados: ${checked}`);
});

test('distância: move até ao valor pedido', () => {
  const p = projectOf(screen(), proj({ pos: [0, 0, 10], rot: [0, 0, 0] }));
  const item = p.items[1] as ProjectorItem, rot0 = [...item.rot];
  assert.equal(setThrowDistance(item, p, cat, 12), true);
  assert.ok(Math.abs(analyzeProjector(item, p, cat).throwDistance! - 12) <= 0.001);
  assert.deepEqual(item.rot, rot0);
  const before = [...item.pos];
  assert.equal(setThrowDistance(item, p, cat, 0), false);
  assert.deepEqual(item.pos, before);
});

test('distância: projetor inclinado e deslocado, aproximando-se da tela', () => {
  const p = projectOf(screen(), proj({ pos: [3, 2, 14], rot: [-10, 5, 0], shiftV: 0.2 }));
  const item = p.items[1] as ProjectorItem;
  assert.equal(setThrowDistance(item, p, cat, 8), true);
  assert.ok(Math.abs(analyzeProjector(item, p, cat).throwDistance! - 8) <= 0.001);
});

test('distância: com lens shift forte (demo) também chega ao valor pedido', () => {
  const p = projectOf(screen({ width: 10, height: 3.5, pos: [0, 3.25, 0] }), proj({ pos: [-2.2, 5, 14], shiftV: -50 }));
  const item = p.items[1] as ProjectorItem;
  const t0 = analyzeProjector(item, p, cat).throwDistance!;
  assert.equal(setThrowDistance(item, p, cat, t0 - 5), true);
  assert.ok(Math.abs(analyzeProjector(item, p, cat).throwDistance! - (t0 - 5)) <= 0.001);
});

test('ficheiros: nomes seguros', () => {
  const n = projFileName('Proj/1: "A"?', 'png');
  assert.match(n, /^[\p{L}\p{N} ._-]+$/u);
  assert.ok(n.endsWith('.png'));
  const m = projFileName('///???', 'png');
  assert.ok(m.length > '.png'.length && m.endsWith('.png'), m);
});

test('manifesto: JSON válido com uma entrada por projetor', () => {
  const plan = projectionPlan(overlapScene(), cat, 's')!;
  const json = JSON.parse(projectionManifest(plan, { surface: 'Tela.png', projectors: plan.projectors.map((r) => ({ id: r.id, file: `${r.name}.png` })) }));
  assert.equal(json.projectors.length, 2);
  for (const e of json.projectors) for (const k of ['file', 'rectPx', 'res', 'tr', 'throwDistance']) assert.ok(k in e, k);
  assert.deepEqual(json.panorama.res, plan.res);
  assert.equal(json.overlaps.length, plan.overlaps.length);
});

// ── gridModel ───────────────────────────────────────────────────────────────
const emptyPlan = (w: number, h: number, res: [number, number]): ProjectionPlan => ({
  surfaceId: 's', surface: { w, h }, res, projectors: [], overlaps: [], uncovered: 1, cover: { nu: 1, nv: 1, count: new Uint8Array(1) }, elsewhere: [], warnings: [],
});
const gridOpts = (over: Partial<GridOpts> = {}): GridOpts => ({ stepM: 1, labels: true, names: true, outlines: true, overlaps: true, blendRamp: false, colorBars: false, ...over });

test('grelha: linhas a cada 1 m numa tela de 20×12 m', () => {
  const g = gridModel(emptyPlan(20, 12, [2000, 1200]), gridOpts());
  const v = g.lines.filter((l) => l.x0 === l.x1), h = g.lines.filter((l) => l.y0 === l.y1);
  assert.equal(v.length, 21);
  assert.equal(h.length, 13);
  assert.deepEqual(v.filter((l) => l.major).map((l) => l.x0), [0, 500, 1000, 1500, 2000]);
  assert.deepEqual(h.filter((l) => l.major).map((l) => l.y0), [0, 500, 1000]);
});

test('grelha: passo em px', () => {
  const g = gridModel(emptyPlan(20, 12, [1000, 600]), gridOpts({ stepPx: 100 }));
  assert.equal(g.lines.filter((l) => l.x0 === l.x1).length, 11);
  assert.equal(g.lines.filter((l) => l.y0 === l.y1).length, 7);
});

test('grelha: etiquetas desligadas', () => {
  const plan = emptyPlan(20, 12, [2000, 1200]);
  assert.deepEqual(gridModel(plan, gridOpts({ labels: false })).labels, []);
  assert.ok(gridModel(plan, gridOpts()).labels.some((l) => l.text === '5 m'));
});

test('grelha: passo que daria linhas a mais é alargado', () => {
  const g = gridModel(emptyPlan(20, 12, [2000, 1200]), gridOpts({ stepM: 0.001 }));
  assert.ok(g.lines.length <= 1000, `${g.lines.length} linhas`);
});

// ── Ronda de correções da revisão final ─────────────────────────────────────
test('revisão #1: a assinatura do plano muda quando a sala (venue) ou o catálogo de superfícies muda', () => {
  const base = { ...projectOf(screen(), proj()), venue: defaultVenue() };
  const a = projectionSig(base, 'venue-front', 'auto', 3840);
  const wider = { ...base, venue: { ...defaultVenue(), w: 40 } };
  assert.notEqual(projectionSig(wider, 'venue-front', 'auto', 3840), a, 'sala mais larga');
  assert.notEqual(projectionSig(base, 'venue-front', 'manual', 3840), a, 'resolução manual');
  assert.equal(projectionSig(base, 'venue-front', 'auto', 3840), a, 'estável sem alterações');
});

test('revisão #3: alphaW pequeno dá regiões com alpha pequeno (custo do ecrã), o padrão mantém 480', () => {
  const p = projectOf(screen({ width: 10, height: 6 }), proj());
  const small = projectionPlan(p, cat, 's', { alphaW: 16 })!;
  assert.equal(small.projectors[0].region.aw, 16);
  assert.ok(projectionPlan(p, cat, 's')!.projectors[0].region.aw > 16);
  // As medidas que a página mostra não dependem do alpha.
  const full = projectionPlan(p, cat, 's')!;
  assert.deepEqual(small.projectors[0].rectPx, full.projectors[0].rectPx);
  assert.equal(small.uncovered, full.uncovered);
});

test('revisão #4: resolução manual enorme sem projetores também é limitada, com aviso', () => {
  const plan = projectionPlan(projectOf(screen({ width: 10, height: 10 })), cat, 's', { res: [40000, 40000] })!;
  assert.ok(Math.max(...plan.res) <= 16384, `lado ${plan.res}`);
  assert.ok(plan.res[0] * plan.res[1] <= 100e6, `área ${plan.res}`);
  assert.ok(plan.warnings.some((w) => /reduzida/.test(w)), plan.warnings.join(' | '));
});

test('revisão #5: a pré-visualização reduzida etiqueta e espaça a grelha em píxeis do panorama real', () => {
  const full = emptyPlan(20, 12, [10000, 6000]);
  const prev = scalePlan(full, 1000);
  assert.equal(prev.res[0], 1000);
  const g = gridModel(prev, gridOpts({ stepPx: 100 }));
  const xs = g.lines.filter((l) => l.x0 === l.x1).map((l) => l.x0);
  assert.equal(xs[1] - xs[0], 10, 'passo de 100 px reais = 10 px na pré-visualização');
  assert.ok(g.labels.some((l) => l.text === '500'), g.labels.map((l) => l.text).join(','));
});

test('ficheiros: nomes que só diferem nas maiúsculas ou que colidem com os reservados ficam distintos (Windows não distingue)', () => {
  const out = uniqueProjFiles(['Proj A', 'proj a', 'PROJ A', 'Panorama'], 'png', ['panorama.png', 'projecao.json']);
  assert.equal(new Set(out.map((x) => x.toLowerCase())).size, 4);
  assert.ok(!out.some((x) => x.toLowerCase() === 'panorama.png'));
});

test('ficheiros: o nome de um projetor muito comprido é cortado', () => {
  assert.ok(projFileName('x'.repeat(500), 'png').length <= 90);
});

test('grelha: as etiquetas em metros usam vírgula decimal, como o resto da interface e o PDF', () => {
  const plan = emptyPlan(20, 12, [2000, 1200]);
  const g = gridModel(plan, gridOpts({ stepM: 0.5 }));
  assert.ok(g.labels.some((l) => l.text === '2,5 m'), g.labels.map((l) => l.text).join(','));
  assert.ok(!g.labels.some((l) => /\d\.\d/.test(l.text)));
});
