import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject, ProjectorItem, SurfaceItem } from '../src/core/model';
import { resolveOptics, worldRay } from '../src/core/optics';
import { analyzeProjector, autoKeystone, blendGrid, castRay, imageToRaster, rasterToImage, surfaceLuxMap } from '../src/core/coverage';
import { applyH, homography, UNIT, warpQuad, warpStats, defaultWarp } from '../src/core/warp';
import { parseObj, meshArea } from '../src/core/mesh';
import { intersectSurface, surfaceArea } from '../src/core/surface';
import { analyzeProject } from '../src/core/report';
import { crc32, zip } from '../src/core/zip';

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
const projectOf = (...items: (SurfaceItem | ProjectorItem)[]) => ({ ...emptyProject(), items });

test('Sony VPL-F e VPL-P com lentes', () => {
  for (const id of ['vpl-fhz85', 'vpl-fhz80', 'vpl-phz61', 'vpl-phz51', 'vpl-fhz131l', 'vpl-gtz380']) {
    const p = cat.projector(id);
    assert.ok(p, id);
    assert.ok(cat.lensesFor(p!).length >= 1, `${id} sem lentes`);
    assert.equal(cat.shiftUnit(p!), 'full');
  }
  const o = resolveOptics(proj({ model: 'vpl-fhz85', lens: 'VPLL-Z3024', zoom: 0 }), cat)!;
  near(o.tr, 2.34, 1e-9);
  assert.deepEqual(o.warnings, []);
  assert.equal(cat.lensesFor(cat.projector('vpl-fhz85')!).length, 7);
});

test('homografia: cantos e ida e volta', () => {
  const q: [number, number][] = [[0.1, 0.05], [0.95, 0.1], [0.9, 0.9], [0.05, 0.95]];
  const H = homography(UNIT, q)!, G = homography(q, UNIT)!;
  UNIT.forEach((c, i) => { const r = applyH(H, c[0], c[1])!; near(r[0], q[i][0], 1e-9); near(r[1], q[i][1], 1e-9); });
  const a = applyH(H, 0.3, 0.7)!, b = applyH(G, a[0], a[1])!;
  near(b[0], 0.3, 1e-9); near(b[1], 0.7, 1e-9);
});

test('keystone vertical estreita o topo e reduz o raster útil', () => {
  const w = { ...defaultWarp(), on: true, kV: 20 };
  const q = warpQuad(w)!;
  near(q[3][0], 0.1, 1e-9); near(q[2][0], 0.9, 1e-9); near(q[0][0], 0, 1e-9);
  const st = warpStats(w, [1920, 1200]);
  near(st.used, 0.9, 1e-9);
  assert.equal(st.w, 1536);
  assert.equal(warpQuad(defaultWarp()), null);
});

test('warp limita a luz ao quadrilátero da imagem', () => {
  const s = screen(), p = proj();
  const full = surfaceLuxMap(s, projectOf(s, p), cat);
  p.warp = { ...defaultWarp(), on: true, kV: 30 };
  const warped = surfaceLuxMap(s, projectOf(s, p), cat);
  assert.ok(warped.coverage < full.coverage * 0.9, `${warped.coverage} vs ${full.coverage}`);
  const toR = imageToRaster(p), toI = rasterToImage(p);
  const r = toR(0.5, 0.8), back = toI(r[0], r[1])!;
  near(back[0], 0.5, 1e-9); near(back[1], 0.8, 1e-9);
  assert.equal(toI(-0.95, 0.95), null, 'canto superior fica preto');
});

test('keystone automático endireita a imagem de um projetor inclinado', () => {
  const s = screen({ width: 40, height: 30 });
  const p = proj({ pos: [0, -3, 10], rot: [8, 18, 0] });
  const project = projectOf(s, p);
  const r = autoKeystone(p, project, cat);
  assert.ok(typeof r !== 'string', String(r));
  if (typeof r === 'string') return;
  p.warp = { ...defaultWarp(), on: true, mode: 'corners', c: r.c };
  const o = resolveOptics(p, cat)!, toR = imageToRaster(p);
  const hit = (u: number, v: number) => { const q = toR(u, v); return castRay(worldRay(p, o, q[0], q[1]), [s])!.p; };
  const [bl, br, tr, tl] = [hit(-1, -1), hit(1, -1), hit(1, 1), hit(-1, 1)];
  near(bl[1], br[1], 0.01, 'base horizontal'); near(tl[1], tr[1], 0.01, 'topo horizontal');
  near(bl[0], tl[0], 0.01, 'lado esquerdo vertical'); near(br[0], tr[0], 0.01, 'lado direito vertical');
  near((br[0] - bl[0]) / (tl[1] - bl[1]), 1920 / 1200, 0.01, 'formato');
  const res = analyzeProjector(p, project, cat);
  assert.ok(res.warp.on && res.warp.used < 1);
});

const CUBE = `# cubo 2 m
v -1 0 -1\nv 1 0 -1\nv 1 2 -1\nv -1 2 -1\nv -1 0 1\nv 1 0 1\nv 1 2 1\nv -1 2 1
f 5/1/1 6/1/1 7/1/1 8/1/1
f 1 4 3 2
f 1 2 6 5
f 4 8 7 3
f 1 5 8 4
f -7 -6 -2 -3`;

test('OBJ: leitura, medidas e interseção', () => {
  const m = parseObj(CUBE, 'cubo.obj');
  assert.equal(m.f.length / 3, 12);
  near(meshArea(m), 24, 1e-9);
  const s = screen({ shape: 'mesh', mesh: m, scale: 1, pos: [0, 0, 0], twoSided: true });
  near(surfaceArea(s), 24, 1e-9);
  // A malha fica pousada no chão e com a frente em z = 0: o raio de frente bate em z = 0.
  const h = intersectSurface(s, { o: [0, 1, 10], d: [0, 0, -1] })!;
  near(h.t, 10, 1e-9);
  near(h.n[2], 1, 1e-9);
  assert.equal(intersectSurface(s, { o: [5, 1, 10], d: [0, 0, -1] }), null);
  assert.throws(() => parseObj('v 0 0 0', 'x.obj'));
});

test('OBJ: projetor ilumina o modelo e entra na análise', () => {
  const m = parseObj(CUBE, 'cubo.obj', 2);
  const s = screen({ id: 'm', shape: 'mesh', mesh: m, scale: 1, twoSided: true });
  const p = proj({ pos: [0, 2, 12] });
  const a = analyzeProject(projectOf(s, p), cat);
  const map = a.surfaces[0].map;
  assert.ok(map.nu > 12, 'triângulos grandes são subdivididos');
  near(map.coverage, 1 / 6, 0.01, 'só a face da frente');
  assert.ok(a.projectors[0].hitFraction > 0);
});

test('blend: zona partilhada entre dois projetores', () => {
  const s = screen({ width: 16, height: 6 });
  const a = proj({ id: 'a', pos: [-3, 0, 14] }), b = proj({ id: 'b', pos: [3, 0, 14] });
  const g = blendGrid(a, projectOf(s, a, b), cat, 40, 10);
  const row = [...g.slice(5 * 40, 6 * 40)];
  near(row[0], 1, 1e-9, 'esquerda só de A');
  assert.ok(row[39] < 0.5, `direita partilhada: ${row[39]}`);
  const solo = blendGrid(a, projectOf(s, a), cat, 40, 10);
  assert.ok([...solo].every((x) => x === 1 || x === -1));
});

test('zip: CRC e estrutura', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const z = zip([{ name: 'a.txt', data: new TextEncoder().encode('ola') }]);
  assert.equal(new DataView(z.buffer).getUint32(0, true), 0x04034b50);
  assert.equal(new DataView(z.buffer).getUint32(z.length - 22, true), 0x06054b50);
});
