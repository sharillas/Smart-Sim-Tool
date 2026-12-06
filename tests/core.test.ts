import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { aimAngles, mulMV, rotYXZ } from '../src/core/math';
import { demoProject, emptyProject, parseProject, ProjectorItem, SurfaceItem, LedWallItem } from '../src/core/model';
import { resolveOptics, pointToRaster, worldRay } from '../src/core/optics';
import { intersectSurface, surfaceArea, surfaceWorld } from '../src/core/surface';
import { analyzeProjector, autoLens, surfaceLuxMap } from '../src/core/coverage';
import { analyzeLedWall, ledColumns } from '../src/core/led';
import { analyzeProject } from '../src/core/report';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const near = (a: number, b: number, tol: number, msg?: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} esperado ${b} ± ${tol}, obtido ${a}`);

const screen = (over: Partial<SurfaceItem> = {}): SurfaceItem => ({
  id: 's', type: 'surface', name: 'Tela', shape: 'plane', width: 20, height: 12, radius: 0, arcDeg: 0,
  convex: false, twoSided: false, gain: 1, pos: [0, 0, 0], rot: [0, 0, 0], ...over,
});
const proj = (over: Partial<ProjectorItem> = {}): ProjectorItem => ({
  id: 'p', type: 'projector', name: 'P', model: 'pt-rq25k', lens: 'ET-D75LE20', zoom: 0, shiftV: 0, shiftH: 0,
  color: '#fff', on: true, pos: [0, 0, 10], rot: [0, 0, 0], ...over,
});
const projectOf = (...items: (SurfaceItem | ProjectorItem | LedWallItem)[]) => ({ ...emptyProject(), items });

test('base de dados: integridade', () => {
  assert.ok(db.projectors.length >= 26 && db.lenses.length >= 40 && db.led.length >= 8);
  for (const p of db.projectors) {
    assert.ok(cat.lensesFor(p).length > 0, `${p.model} sem lentes compatíveis`);
    assert.ok(p.res[0] > 0 && p.lumens > 0 && p.body.w > 0);
  }
  for (const l of db.led) {
    // O passo é o nominal do fabricante: P2.9 de 500 mm com 168 px dá 2,976 mm, por isso a tolerância é de 0,08 mm.
    near(l.panel.w / l.res[0], l.pitch, 0.08, `${l.model}: pitch horizontal`);
    assert.ok(l.power.max >= l.power.avg && l.kg > 0);
    for (const s of l.src ?? []) assert.ok(db.sources[s], `fonte em falta: ${s}`);
  }
});

test('rotação: yaw de 90° roda −Z para −X; apontar devolve os mesmos ângulos', () => {
  const f = mulMV(rotYXZ(90, 0, 0), [0, 0, -1]);
  near(f[0], -1, 1e-9); near(f[2], 0, 1e-9);
  const a = aimAngles([0, 0, 0], mulMV(rotYXZ(33, -12, 0), [0, 0, -5]));
  near(a.yaw, 33, 1e-6); near(a.pitch, -12, 1e-6);
});

test('throw ratio: largura da imagem = distância / TR', () => {
  const item = proj();
  const r = analyzeProjector(item, projectOf(screen(), item), cat);
  near(r.tr, 2.0, 1e-9);
  near(r.throwDistance!, 10, 1e-6);
  near(r.imageWidth!, 5, 1e-6);
  near(r.imageHeight!, 5 / 1.6, 1e-6);
  near(r.hitFraction, 1, 1e-9);
});

test('iluminância: lux médio = lúmenes / área numa tela perpendicular', () => {
  const item = proj();
  const r = analyzeProjector(item, projectOf(screen(), item), cat);
  const area = 5 * (5 / 1.6);
  near(r.area, area, area * 0.001);
  near(r.luxAvg, 20000 / area, 2);
  // Com a vinheta (por omissão) a média mantém-se e as bordas ficam mais escuras; sem ela é uniforme.
  assert.ok(r.luxMin < r.luxMax * 0.95 && r.uniformity > 0.8 && r.uniformity < 1);
  const flat = projectOf(screen(), item);
  flat.settings.vignette = false;
  const r0 = analyzeProjector(item, flat, cat);
  near(r0.luxMin, r0.luxMax, 0.01, 'uniforme numa tela perpendicular sem vinheta');
  near(r.nitsAvg, 20000 / area / Math.PI, 1);
  near(r.pixelMm!.avg, 5000 / 3840, 0.01);
});

test('conservação do fluxo: o mapa da superfície soma os lúmenes do projetor', () => {
  const item = proj({ rot: [18, -7, 0], shiftV: 20 });
  const s = screen();
  const map = surfaceLuxMap(s, projectOf(s, item), cat, 200, 120);
  const cell = surfaceArea(s) / (200 * 120);
  const lumens = map.lux.reduce((a, e) => a + e * cell, 0);
  near(lumens, 20000, 20000 * 0.01);
});

test('lens shift Panasonic (imagem inteira): +50 % põe a base da imagem no eixo', () => {
  const item = proj({ shiftV: 50 });
  const r = analyzeProjector(item, projectOf(screen(), item), cat);
  near(r.corners[0]![1], 0, 1e-6, 'canto inferior');
  near(r.corners[2]![1], 5 / 1.6, 1e-6, 'canto superior');
});

test('lens shift Barco (meia imagem): +100 % põe a base da imagem no eixo', () => {
  const item = proj({ model: 'udx-4k32', lens: 'R9862010', shiftV: 100 });
  const o = resolveOptics(item, cat)!;
  near(o.shiftV, 0.5, 1e-9);
  const r = analyzeProjector(item, projectOf(screen(), item), cat);
  near(r.corners[0]![1], 0, 1e-6);
});

test('raster ↔ mundo são inversos', () => {
  const item = proj({ rot: [25, -10, 3], shiftH: 12, shiftV: -20 });
  const o = resolveOptics(item, cat)!;
  const ray = worldRay(item, o, 0.37, -0.81);
  const p: [number, number, number] = [ray.o[0] + ray.d[0] * 7, ray.o[1] + ray.d[1] * 7, ray.o[2] + ray.d[2] * 7];
  const r = pointToRaster(item, o, p)!;
  near(r.u, 0.37, 1e-9); near(r.v, -0.81, 1e-9);
});

test('avisos: shift fora da gama e lente incompatível', () => {
  const a = resolveOptics(proj({ shiftV: 90 }), cat)!;
  assert.ok(a.warnings.some((w) => w.includes('Shift vertical')));
  const b = resolveOptics(proj({ lens: 'R9862010' }), cat)!;
  assert.ok(b.warnings.some((w) => w.includes('throw ratio')));
});

test('cilindro côncavo: raio do centro acerta a meio, normal virada ao projetor', () => {
  const s = screen({ shape: 'cylinder', radius: 6, arcDeg: 180, height: 4 });
  const h = intersectSurface(s, { o: [0, 0, 6], d: [0, 0, -1] })!;
  near(h.t, 6, 1e-9); near(h.u, 0.5, 1e-9); near(h.n[2], 1, 1e-9);
  const side = intersectSurface(s, { o: [0, 0, 6], d: [1, 0, 0] })!;
  near(side.t, 6, 1e-9); near(side.u, 1, 1e-9);
  const w = surfaceWorld(s, 1, 0.5);
  near(w.p[0], 6, 1e-9); near(w.p[2], 6, 1e-9);
});

test('cúpula: do centro, qualquer raio para cima acerta a R; para baixo falha', () => {
  const s = screen({ shape: 'dome', radius: 5, arcDeg: 180 });
  near(intersectSurface(s, { o: [0, 0, 0], d: [0, 1, 0] })!.t, 5, 1e-9);
  near(intersectSurface(s, { o: [0, 0, 0], d: [0.6, 0.8, 0] })!.t, 5, 1e-9);
  assert.equal(intersectSurface(s, { o: [0, 0, 0], d: [0, -1, 0] }), null);
  near(surfaceArea(s), 2 * Math.PI * 25, 1e-9);
});

test('tela só aceita luz pela frente, salvo retroprojeção', () => {
  const back = { o: [0, 0, -5] as [number, number, number], d: [0, 0, 1] as [number, number, number] };
  assert.equal(intersectSurface(screen(), back), null);
  assert.ok(intersectSurface(screen({ twoSided: true }), back));
});

test('auto-lente: escolhe lente e zoom para encher a largura da tela', () => {
  const s = screen({ width: 6, height: 3.75 });
  const item = proj({ pos: [0, 0, 15] });
  const c = autoLens(item, projectOf(s, item), cat)!;
  assert.ok(c.exact);
  near(c.tr, 2.5, 1e-9);
  const r = analyzeProjector({ ...item, lens: c.lens, zoom: c.zoom }, projectOf(s, item), cat);
  near(r.imageWidth!, 6, 1e-6);
});

test('ledwall plano: dimensões, resolução, peso e consumos', () => {
  const item: LedWallItem = { id: 'l', type: 'ledwall', name: 'L', panel: 'prolights-omegapix-26be', cols: 10, rows: 6,
    curveDeg: 0, brightnessPct: 100, pos: [0, 0, 0], rot: [0, 0, 0] };
  const r = analyzeLedWall(item, cat, { mainsVoltage: 230, ambientLux: 0 });
  near(r.widthM, 5, 1e-9); near(r.chordM, 5, 1e-9); near(r.heightM, 3, 1e-9);
  assert.deepEqual([r.resX, r.resY, r.panels], [1920, 1152, 60]);
  near(r.weightKg, 540, 1e-9);
  near(r.powerMaxW, 9600, 1e-6); near(r.powerAvgW, 3180, 1e-6);
  near(r.currentMaxA, 9600 / 230, 1e-9);
  assert.equal(r.circuits16A, 4);
  assert.equal(r.ports, 4);
  near(r.retinaViewM, 8.94, 0.01);
  assert.equal(r.warnings.length, 0);
});

test('ledwall curvo: corda menor que a largura e aviso fora da gama', () => {
  const item: LedWallItem = { id: 'l', type: 'ledwall', name: 'L', panel: 'prolights-omegapix-26be', cols: 12, rows: 4,
    curveDeg: 10, brightnessPct: 100, pos: [0, 0, 0], rot: [0, 0, 0] };
  const r = analyzeLedWall(item, cat, { mainsVoltage: 230, ambientLux: 0 });
  assert.ok(r.chordM < r.widthM);
  // 12 colunas a 10° = arco de 110° entre a primeira e a última coluna; corda teórica de um polígono regular.
  const R = 0.25 / Math.tan((5 * Math.PI) / 180);
  near(r.chordM, 2 * Math.hypot(R, 0.25) * Math.sin((60 * Math.PI) / 180), 1e-6);
  const frames = ledColumns(item, cat.led(item.panel)!);
  near(frames[0].center[0], -frames[11].center[0], 1e-9, 'simetria');
  assert.equal(r.warnings.length, 0);
  assert.ok(analyzeLedWall({ ...item, curveDeg: 15 }, cat, { mainsVoltage: 230, ambientLux: 0 }).warnings.length > 0);
});

test('projeto demo: blend cobre a tela e os totais batem certo', () => {
  const p = demoProject();
  const a = analyzeProject(p, cat);
  assert.equal(a.projectors.length, 2);
  assert.equal(a.warnings.filter((w) => !w.text.includes('não confirmados')).length, 0, JSON.stringify(a.warnings));
  const tela = a.surfaces[0];
  assert.ok(tela.map.coverage > 0.99, `cobertura ${tela.map.coverage}`);
  assert.ok(tela.map.overlap > 0.05 && tela.map.overlap < 0.3, `blend ${tela.map.overlap}`);
  near(a.totals.powerMaxW, 2 * 1490 + 48 * 120, 1e-6); // as controladoras dos ecrãs LED vêm do LED Project, não do 3D
  assert.equal(a.bom.find((b) => b.kind === 'Painel LED')!.qty, 48);
  const again = parseProject(JSON.stringify(p));
  assert.deepEqual(again.items, p.items);
});
