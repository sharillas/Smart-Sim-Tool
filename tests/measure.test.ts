import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject, parseProject, ProjectorItem, SurfaceItem } from '../src/core/model';
import { analyzeProjector } from '../src/core/coverage';
import { fmtLen, overlaps, pointInfo } from '../src/core/measure';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const near = (a: number, b: number, tol: number, msg?: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} esperado ${b} ± ${tol}, obtido ${a}`);

const screen: SurfaceItem = {
  id: 's', type: 'surface', name: 'Tela', shape: 'plane', width: 20, height: 12, radius: 0, arcDeg: 0,
  convex: false, twoSided: false, gain: 1, pos: [0, 6, 0], rot: [0, 0, 0],
};
const proj = (id: string, x: number, over: Partial<ProjectorItem> = {}): ProjectorItem => ({
  id, type: 'projector', name: id.toUpperCase(), model: 'pt-rq25k', lens: 'ET-D75LE20', zoom: 0, shiftV: 0, shiftH: 0,
  color: '#fff', on: true, pos: [x, 6, 10], rot: [0, 0, 0], ...over,
});

test('overlap de dois projetores lado a lado: píxeis e metros', () => {
  const p1 = proj('p1', -2), p2 = proj('p2', 2);
  const project = { ...emptyProject(), items: [screen, p1, p2] };
  const r = analyzeProjector(p1, project, cat);
  const w = r.imageWidth!, ov = w - 4; // centros a 4 m um do outro
  assert.ok(ov > 0.5, 'tem de haver overlap');
  const list = overlaps(project, cat, 120, 40);
  assert.equal(list.length, 1);
  const o = list[0];
  assert.equal(o.dir, 'H');
  near(o.m[0], ov, w / 60, 'largura (m)');
  near(o.m[1], r.imageHeight!, r.imageHeight! / 15, 'altura (m)');
  near(o.pxA[0], (ov / w) * r.res[0], r.res[0] / 60, 'largura (px)');
  assert.equal(o.pxA[1], r.res[1]);
  assert.deepEqual(o.pxA, o.pxB, 'simétrico');
  near(o.center[0], 0, 0.1, 'centro da zona');
});

test('sem overlap quando as imagens não se tocam, e o projetor desligado não conta', () => {
  const far = { ...emptyProject(), items: [screen, proj('p1', -6), proj('p2', 6)] };
  assert.equal(overlaps(far, cat).length, 0);
  const off = { ...emptyProject(), items: [screen, proj('p1', -2), proj('p2', 2, { on: false })] };
  assert.equal(overlaps(off, cat).length, 0);
});

test('medir ponto: píxel de cada projetor e iluminância somada', () => {
  const p1 = proj('p1', -2), p2 = proj('p2', 2);
  const project = { ...emptyProject(), items: [screen, p1, p2] };
  const info = pointInfo(project, cat, [0, 6, 0], [0, 0, 1], 's');
  assert.equal(info.surface, 'Tela');
  assert.equal(info.projectors.length, 2);
  const a = info.projectors.find((x) => x.id === 'p1')!, b = info.projectors.find((x) => x.id === 'p2')!;
  assert.ok(a.px[0] > b.px[0], 'o ponto está à direita na imagem de P1 e à esquerda na de P2');
  near(a.px[1], cat.projector('pt-rq25k')!.res[1] / 2, 2, 'a meia altura');
  near(info.lux, a.lux + b.lux, 1e-6);
  const w = analyzeProjector(p1, project, cat).imageWidth!;
  const single = pointInfo(project, cat, [-2 - w / 2 + 0.1, 6, 0], [0, 0, 1], 's');
  assert.equal(single.projectors.length, 1);
  const none = pointInfo(project, cat, [0, 6, 0], null, null);
  assert.equal(none.projectors.length, 0, 'fora de superfície não há luz');
});

test('medidas guardadas no projeto e formatação', () => {
  const p = { ...emptyProject(), measures: [{ id: 'm1', a: [0, 0, 0] as [number, number, number], b: [3, 4, 0] as [number, number, number] }] };
  const back = parseProject(JSON.stringify(p));
  assert.equal(back.measures!.length, 1);
  assert.equal(parseProject(JSON.stringify(emptyProject())).measures!.length, 0);
  assert.equal(fmtLen(0.5), '50,0 cm');
  assert.equal(fmtLen(5), '5,00 m');
  assert.equal(fmtLen(1.234, 'mm'), '1234 mm');
});

test('projetores em retrato (roll 90°): overlap e píxeis na orientação do conteúdo', async () => {
  const { contentTurn, contentRes, rasterToContentPx, contentToRasterMatrix } = await import('../src/core/orient');
  const p1 = proj('p1', -1.5, { rot: [0, 0, 90] }), p2 = proj('p2', 1.5, { rot: [0, 0, 90] });
  assert.equal(contentTurn(p1), 1);
  assert.equal(contentTurn({ rot: [0, 0, -90] }), 3);
  assert.equal(contentTurn({ rot: [0, 0, 178] }), 2);
  assert.equal(contentTurn({ rot: [0, 0, 90], orient: 0 }), 0, 'a opção manual manda');
  const project = { ...emptyProject(), items: [screen, p1, p2] };
  const r = analyzeProjector(p1, project, cat);
  const res = cat.projector('pt-rq25k')!.res, cr = contentRes(res, 1);
  assert.deepEqual(r.contentRes, cr);
  assert.ok(r.imageHeight! > r.imageWidth!, 'em retrato a imagem é mais alta do que larga');
  const w = r.imageWidth!, ov = w - 3;
  const o = overlaps(project, cat, 50, 120)[0];
  assert.equal(o.dir, 'H', 'lado a lado continua a ser overlap lateral');
  near(o.m[0], ov, w / 40, 'largura (m)');
  near(o.pxA[0], (ov / w) * cr[0], cr[0] / 40, 'largura em píxeis do conteúdo (base = altura do raster)');
  assert.equal(o.pxA[1], cr[1]);
  // Ponto no alto da tela: perto do topo do conteúdo (y pequeno), a meio em x de P1 = à direita.
  const info = pointInfo(project, cat, [-1.5, 6 + r.imageHeight! * 0.4, 0], [0, 0, 1], 's');
  const a = info.projectors.find((x) => x.id === 'p1')!;
  near(a.px[0], cr[0] / 2, 3, 'centro em x');
  assert.ok(a.px[1] < cr[1] * 0.2, `perto do topo do conteúdo (y=${a.px[1]})`);
  // Matriz e inversa batem certo.
  for (const t of [0, 1, 2, 3] as const) {
    const [W, H] = [400, 250], m = contentToRasterMatrix(t, W, H);
    const [CW] = t % 2 ? [H, W] : [W, H];
    const q: [number, number] = [CW * 0.3, 17];
    const rx = m[0] * q[0] + m[2] * q[1] + m[4], ry = m[1] * q[0] + m[3] * q[1] + m[5];
    const back = rasterToContentPx(t, W, H, rx, ry);
    near(back[0], q[0], 1e-9); near(back[1], q[1], 1e-9);
  }
});
