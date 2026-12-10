import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import { Catalog, EquipmentDb } from '../src/core/db';
import { dist } from '../src/core/math';
import { Project, ProjectorItem, SurfaceItem, TrussItem, emptyProject } from '../src/core/model';
import { analyzeProjector, surfaceLuxMap } from '../src/core/coverage';
import { blurPx, depthOfField, resolveOptics } from '../src/core/optics';
import { surfaceWorld } from '../src/core/surface';
import { analyzeProject } from '../src/core/report';
import { analyzeTruss, projectorsOnTruss, trussSegments, trussType, trussWorld } from '../src/core/truss';
import { ArrayOpts, applyFit, fitProjector, fitTruss, planArray } from '../src/core/arrays';
import { crc32, mpcdiData, mpcdiFile, mpcdiXml, pngGray } from '../src/core/mpcdi';
import { matchByName, projectorCalls, rpcFrame, splitFrames } from '../src/core/pixera';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const near = (a: number, b: number, tol: number, msg?: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} esperado ${b} ± ${tol}, obtido ${a}`);
const screen = (over: Partial<SurfaceItem> = {}): SurfaceItem => ({
  id: 's', type: 'surface', name: 'Tela', shape: 'plane', width: 20, height: 6, radius: 0, arcDeg: 0,
  convex: false, twoSided: false, gain: 1, pos: [0, 4, 0], rot: [0, 0, 0], ...over,
});
const proj = (over: Partial<ProjectorItem> = {}): ProjectorItem => ({
  id: 'p', type: 'projector', name: 'P1', model: 'pt-rq25k', lens: 'ET-D75LE20', zoom: 0.5, shiftV: 0, shiftH: 0,
  color: '#fff', on: true, pos: [0, 4, 15], rot: [0, 0, 0], ...over,
});
const projectOf = (...items: Project['items']): Project => ({ ...emptyProject(), items });
const opts = (over: Partial<ArrayOpts> = {}): ArrayOpts => ({
  surface: 's', model: 'pt-rq25k', lens: '', cols: 0, rows: 1, overlap: 0.15, distance: 0, maxDist: 0,
  mount: 'height', height: 6, stack: 1, truss: '', prefix: 'P', ...over,
});

test('Truss: segmentos de catálogo, peso e geometria curva', () => {
  const T = trussType('prolyte-h30v');
  assert.deepEqual(trussSegments(T, 9.5), [{ len: 4, qty: 2 }, { len: 1.5, qty: 1 }]);
  assert.deepEqual(trussSegments(T, 0.1), [{ len: 0.25, qty: 1 }], 'resto arredonda para o menor');
  const arc: TrussItem = { id: 't', type: 'truss', name: 'T', model: T.id, length: Math.PI * 5, radius: 10, pos: [0, 6, 0], rot: [0, 0, 0] };
  // Meio arco de 90° com R = 10: as pontas ficam a 10·(1 − cos 45°) para +Z e todas a 10 m do centro.
  for (const s of [-arc.length / 2, 0, arc.length / 2]) near(dist(trussWorld(arc, s).p, [0, 6, 10]), 10, 1e-9);
  near(trussWorld(arc, arc.length / 2).p[2], 10 * (1 - Math.cos(Math.PI / 4)), 1e-9);
  const p = projectOf(arc, proj({ pos: [0, 5.6, 0] }), proj({ id: 'q', name: 'longe', pos: [0, 2, 0] }));
  assert.deepEqual(projectorsOnTruss(p, arc).map((x) => x.item.name), ['P1']);
  const r = analyzeTruss(arc, p, () => 41);
  near(r.weightKg, T.kgPerM * r.built, 1e-9);
  near(r.loadKg, 41, 1e-9);
  const a = analyzeProject(p, cat);
  assert.ok(a.bom.some((l) => l.kind === 'Truss' && /H30V curva R 10 m/.test(l.model)));
  assert.ok(a.warnings.some((w) => /rigger/.test(w.text)));
});

test('Ajuste de um projetor: centro no alvo, largura pedida, shift antes de inclinar', () => {
  const s = screen();
  const item = proj({ pos: [3, 5, 16], rot: [20, 10, 0] });
  const target = surfaceWorld(s, 0.4, 0.45).p;
  const f = fitProjector(item, cat, target, 6, undefined, [0, 0, 1])!;
  assert.ok(f.exact);
  applyFit(item, f);
  const r = analyzeProjector(item, projectOf(s, item), cat);
  near(dist(r.centerHit!.p, target), 0, 0.02, 'centro da imagem');
  near(r.imageWidth!, 6, 0.2, 'largura (aproximação de 1.ª ordem para a tela vista de lado)');
  near(f.tiltDeg, 0, 1e-9, 'o shift chega: sem inclinação');
  // Muito acima do alvo: o shift não chega e inclina o resto, mas o centro continua no alvo.
  const high = proj({ pos: [0, 16, 12] });
  const g = fitProjector(high, cat, target, 6, undefined, [0, 0, 1])!;
  applyFit(high, g);
  assert.ok(g.tiltDeg < -1, 'inclina para baixo');
  const r2 = analyzeProjector(high, projectOf(s, high), cat);
  near(dist(r2.centerHit!.p, target), 0, 0.05, 'centro da imagem com inclinação');
});

test('Array: colunas automáticas, overlap, altura fixa, stacking e truss', () => {
  const s = screen({ width: 25 });
  const p = projectOf(s);
  const plan = planArray(p, cat, opts({ truss: 'prolyte-h30v' }));
  assert.ok(typeof plan !== 'string', String(plan));
  if (typeof plan === 'string') return;
  // 25 × 6 m com 16:10: a altura pede 9,6 m por imagem → 3 colunas, com overlap ≥ 15 % (19,8 %).
  assert.equal(plan.cols, 3);
  near(plan.imgW, 9.6, 1e-9);
  near(plan.imgW * (3 - 2 * plan.overlap), 25, 1e-9, 'cobre a largura exata');
  assert.ok(plan.overlap >= 0.15);
  assert.ok(plan.projectors.every((x) => Math.abs(x.pos[1] - 6) < 1e-9), 'todos à mesma altura');
  assert.ok(plan.truss && plan.truss.length >= 2 * plan.imgW * 0.85);
  // A imagem de cada projetor cobre a sua faixa e os vizinhos sobrepõem-se.
  const all = projectOf(s, ...plan.projectors);
  const map = surfaceLuxMap(s, all, cat, 120, 36);
  near(map.coverage, 1, 0.02, 'cobertura');
  near(map.overlap, (2 * plan.overlap * plan.imgW) / 25, 0.03, 'faixas de overlap');
  // Stacking: 2 por posição, empilhados para baixo da truss.
  const st = planArray(p, cat, opts({ stack: 2, truss: 'prolyte-h30v' }));
  if (typeof st === 'string') return assert.fail(st);
  assert.equal(st.projectors.length, 6);
  assert.ok(st.projectors[1].pos[1] < st.projectors[0].pos[1]);
  // Distância máxima: escolhe uma lente que cabe.
  const lim = planArray(p, cat, opts({ maxDist: 8 }));
  if (typeof lim === 'string') return assert.fail(lim);
  assert.ok(lim.distance <= 8 + 1e-9);
  // Cúpula: anel de projetores dentro.
  const dome = screen({ id: 'd', shape: 'dome', radius: 8, arcDeg: 180, pos: [0, 0, 0] });
  const dp = planArray(projectOf(dome), cat, opts({ surface: 'd', cols: 6, rows: 2, mount: 'axis' }));
  if (typeof dp === 'string') return assert.fail(dp);
  assert.equal(dp.projectors.length, 12);
  assert.ok(dp.projectors.every((x) => Math.hypot(x.pos[0], x.pos[1], x.pos[2]) < 8));
});

test('Ajuste automático na truss: divide a superfície pelos projetores pendurados', () => {
  const s = screen();
  const truss: TrussItem = { id: 't', type: 'truss', name: 'T', model: 'prolyte-h30v', length: 12, radius: 0, pos: [0, 6.5, 14], rot: [0, 0, 0] };
  const ps = [-4, 0, 4].map((x, i) => proj({ id: `p${i}`, name: `P${i + 1}`, pos: [x, 6, 14], lens: '', zoom: 0 }));
  const p = projectOf(s, truss, ...ps);
  const r = fitTruss(p, cat, truss, 's', 0.15);
  if (typeof r === 'string') return assert.fail(r);
  assert.equal(r.fits.size, 3);
  for (const it of ps) applyFit(it, r.fits.get(it.id)!);
  const map = surfaceLuxMap(s, p, cat, 120, 36);
  near(map.coverage, 1, 0.02);
  assert.ok(ps.every((x) => Math.abs(x.rot[1]) < 1e-9), 'só shift, sem inclinar');
});

test('Vinheta e uniformidade; foco e profundidade de campo', () => {
  const s = screen({ width: 30, height: 20 });
  const item = proj({ pos: [0, 4, 12] });
  const p = projectOf(s, item);
  const map = surfaceLuxMap(s, p, cat, 160, 100);
  assert.ok(map.uniformity > 0.75 && map.uniformity < 0.95, `uniformidade ${map.uniformity}`);
  p.settings.vignette = false;
  assert.ok(surfaceLuxMap(s, p, cat, 160, 100).uniformity > 0.97);
  const o = resolveOptics(item, cat)!;
  near(blurPx(o, 12, 12), 0, 1e-12, 'no plano de foco');
  const dof = depthOfField(o, 12);
  assert.ok(dof.near < 12 && dof.far > 12);
  near(blurPx(o, dof.near, 12), 1, 1e-6);
  if (Number.isFinite(dof.far)) near(blurPx(o, dof.far, 12), 1, 1e-6);
  // Tela muito inclinada: parte sai da profundidade de campo e aparece aviso.
  const tilt = screen({ rot: [80, 0, 0], width: 30 });
  const it2 = proj({ pos: [0, 4, 6], zoom: 0, lens: '' });
  const r = analyzeProjector(it2, projectOf(tilt, it2), cat);
  assert.ok(r.focus && r.focus.auto);
  const r0 = analyzeProjector(item, projectOf(s, item), cat);
  near(r0.focus!.sharp, 1, 1e-9, 'tela perpendicular toda nítida');
  // Foco manual longe do ecrã: tudo desfocado.
  const off = analyzeProjector({ ...item, focusM: 4 }, projectOf(s, item), cat);
  assert.ok(off.focus!.sharp < 0.1 && off.warnings.some((w) => /nítida/.test(w)));
});

test('MPCDI: ZIP com mpcdi.xml, warp .pfm e alpha .png por projetor', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const png = pngGray(3, 2, new Uint8Array([0, 128, 255, 1, 2, 3]));
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const s = screen();
  const plan = planArray(projectOf(s), cat, opts());
  if (typeof plan === 'string') return assert.fail(plan);
  const p = projectOf(s, ...plan.projectors);
  const { buffers, warnings } = mpcdiData(p, cat);
  assert.equal(buffers.length, 1);
  const b = buffers[0];
  assert.equal(b.regions.length, 3);
  near(b.res[0] / b.res[1], 20 / 6, 0.01);
  // As regiões cobrem o buffer da esquerda para a direita e sobrepõem-se.
  const xs = b.regions.map((r) => [r.x, r.x + r.w]).sort((a, c) => a[0] - c[0]);
  near(xs[0][0], 0, 0.02); near(xs[2][1], 1, 0.02);
  assert.ok(xs[0][1] > xs[1][0] && xs[1][1] > xs[2][0]);
  for (const r of b.regions) {
    assert.ok(r.gw <= 32 && r.gh <= 32);
    assert.ok([...r.warp].every((v) => Number.isFinite(v) && v >= -1e-6 && v <= 1 + 1e-6));
    // Blend: 255 no meio da imagem, menos nas zonas partilhadas.
    assert.equal(r.alpha[Math.floor(r.ah / 2) * r.aw + Math.floor(r.aw / 2)], 255);
  }
  assert.ok(Array.isArray(warnings));
  const xml = mpcdiXml(buffers);
  assert.match(xml, /<MPCDI profile="2d"[^>]*version="2.0"/);
  assert.match(xml, /<geometryWarpFile><path>P1_geometry\.pfm<\/path>/);
  const f = mpcdiFile(p, cat);
  const txt = new TextDecoder('latin1').decode(f.data);
  for (const name of ['mpcdi.xml', 'P1_geometry.pfm', 'P2_alpha.png']) assert.ok(txt.includes(name), name);
  assert.ok(txt.includes('PF\n32 '), 'cabeçalho PFM');
});

test('PIXERA: mensagens JSON-RPC com 0xPX e envio a um servidor de teste', async () => {
  assert.equal(rpcFrame(7, { method: 'Pixera.Projectors.getProjectorNames' }), '{"jsonrpc":"2.0","id":7,"method":"Pixera.Projectors.getProjectorNames"}0xPX');
  assert.deepEqual(splitFrames('{"a":1}0xPX{"b"'), { frames: ['{"a":1}'], rest: '{"b"' });
  const item = proj({ pos: [1, 2, 3], rot: [10, -5, 0], shiftV: 20 });
  const calls = projectorCalls(item, cat, 42);
  const pos = calls.find((c) => c.method.endsWith('setPosition'))!;
  assert.deepEqual(pos.params, { handle: 42, xPos: 1, yPos: 2, zPos: 3 });
  assert.equal(calls.find((c) => c.method.endsWith('setVerticalLensShift'))!.params!.value, 0.2);
  assert.deepEqual(matchByName([item], [' p1 ', 'X']).map((x) => x.name), [' p1 ']);

  // Servidor falso: responde aos pedidos, partindo as respostas em pedaços como o TCP pode fazer.
  const got: { method: string; params?: Record<string, unknown> }[] = [];
  const server = net.createServer((sock) => {
    let buf = '';
    sock.setEncoding('utf8');
    sock.on('data', (d) => {
      buf += d;
      const { frames, rest } = splitFrames(buf);
      buf = rest;
      for (const f of frames) {
        const m = JSON.parse(f);
        got.push({ method: m.method, params: m.params });
        const result = m.method === 'Pixera.Projectors.getProjectorNames' ? ['P1', 'P2'] : m.method.endsWith('getProjectorWithName') ? 1234 : true;
        const out = JSON.stringify({ jsonrpc: '2.0', id: m.id, result }) + '0xPX';
        sock.write(out.slice(0, 10));
        setTimeout(() => sock.write(out.slice(10)), 5);
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as net.AddressInfo).port;
  // O servidor fecha sempre: se uma asserção falhar, um servidor aberto deixava o processo de testes pendurado.
  try {
    const { call } = createRequire(import.meta.url)('../electron/pixera.cjs');
    const a = await call('127.0.0.1', port, [{ method: 'Pixera.Projectors.getProjectorNames' }, { method: 'Pixera.Projectors.getProjectorWithName', params: { name: 'P1' } }, ...projectorCalls(item, cat, 1234)]);
    assert.ok(a.ok, a.error);
    assert.deepEqual(a.results[0].result, ['P1', 'P2']);
    assert.equal(a.results[1].result, 1234);
    assert.equal(got.length, 2 + calls.length);
    assert.equal(got[2].params!.handle, 1234);
    const bad = await call('127.0.0.1', 1, [{ method: 'Pixera.Projectors.getProjectorNames' }], 500);
    assert.equal(bad.ok, false);
    assert.match(bad.error, /ligar|ligação/);
  } finally {
    server.close();
  }
});
