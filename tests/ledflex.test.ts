import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, defaultWiring } from '../src/core/model';
import { ledColumns } from '../src/core/led';
import { flexAngles, flexColumns, flexIssues, isFlex, snapHalf } from '../src/core/ledflex';

const cat = new Catalog(JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb);
const FLEX = cat.led('traulux-trent-26-flex')!, RETO = cat.led('traulux-trent-26-reto')!;
const near = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `esperado ${b}, obtido ${a}`);
const wall = (over: Partial<LedWallItem> = {}): LedWallItem => ({
  id: 'L', type: 'ledwall', name: 'LED', panel: FLEX.id, cols: 4, rows: 2, curveDeg: 0, brightnessPct: 100,
  pos: [0, 1, 0], rot: [0, 0, 0], wiring: defaultWiring(), ...over,
});

test('só o T-Rent Flex tem metades; o resto dos painéis não', () => {
  assert.ok(isFlex(FLEX));
  assert.deepEqual(FLEX.halfSteps, [5, 10, 15, 22.5]);
  assert.ok(!isFlex(RETO));
  assert.ok(!isFlex(cat.led('yestech-mu-26')));
});

test('sem `halves` (projeto antigo) ou num painel que não é Flex não há ângulos por metade', () => {
  assert.equal(flexAngles(wall(), FLEX), null);
  assert.equal(flexAngles(wall({ halves: [5, 5, 5, 5, 5, 5, 5, 5] }), RETO), null);
  assert.equal(flexColumns(wall(), FLEX), null);
});

test('flexAngles: 2 metades por cabinet; o que falta vale 0; a simetria espelha a metade da esquerda', () => {
  assert.deepEqual(flexAngles(wall({ halves: [5, 10] }), FLEX), [5, 10, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(flexAngles(wall({ halves: [5, 10, 15, 22.5, 1, 1, 1, 1], mirror: true }), FLEX), [5, 10, 15, 22.5, 22.5, 15, 10, 5]);
});

test('snapHalf leva o ângulo ao degrau mais perto, com o sinal', () => {
  assert.equal(snapHalf(12, FLEX.halfSteps!), 10);
  assert.equal(snapHalf(-20, FLEX.halfSteps!), -22.5);
  assert.equal(snapHalf(2, FLEX.halfSteps!), 0);
  assert.equal(snapHalf(0, FLEX.halfSteps!), 0);
});

test('todas as metades a zero: parede reta, cabinets de 0,5 m lado a lado, rumo 0', () => {
  const w = wall({ halves: new Array(8).fill(0) });
  const f = ledColumns(w, FLEX);
  assert.equal(f.length, 4);
  f.forEach((c, i) => { near(c.center[0], (i - 1.5) * 0.5); near(c.center[2], 0); near(c.yawDeg, 0); });
});

test('16 metades a 22,5° (8 cabinets, 45° por cabinet) fecham o círculo com ~1,27 m de diâmetro', () => {
  const w = wall({ cols: 8, halves: new Array(16).fill(22.5) });
  const cols = flexColumns(w, FLEX)!;
  const first = cols[0].ends[0], last = cols[7].ends[1];
  near(Math.hypot(last[0] - first[0], last[1] - first[1]), 0, 1e-9);
  const cx = cols.reduce((a, x) => a + x.center[0], 0) / 8, cz = cols.reduce((a, x) => a + x.center[1], 0) / 8;
  const radii = cols.map((c) => Math.hypot(c.center[0] - cx, c.center[1] - cz));
  radii.forEach((r) => near(r, radii[0], 1e-9));
  const R = 0.25 / (22.5 * Math.PI / 180);
  near(2 * radii[0], 2 * R, 0.05);
  const xs = cols.flatMap((c) => c.pieces.map((p) => p.center[0]));
  near(Math.max(...xs) - Math.min(...xs), 2 * R, 0.1);
});

test('o rumo do cabinet muda pela soma das duas metades (5° + 10° = 15°) e o seguinte continua daí', () => {
  const c = flexColumns(wall({ cols: 2, halves: [5, 10, 0, 0] }), FLEX)!;
  near(c[0].headEndDeg - c[0].headStartDeg, 15, 1e-9);
  near(c[1].headStartDeg, c[0].headEndDeg, 1e-9);
  near(c[1].headEndDeg - c[1].headStartDeg, 0, 1e-9);
});

test('convexo (negativo) e côncavo (positivo) viram para lados contrários', () => {
  const conc = ledColumns(wall({ cols: 2, halves: [22.5, 22.5, 22.5, 22.5] }), FLEX);
  const conv = ledColumns(wall({ cols: 2, halves: [-22.5, -22.5, -22.5, -22.5] }), FLEX);
  assert.ok(conc[0].yawDeg * conv[0].yawDeg < 0);
  near(conc[0].center[2], -conv[0].center[2], 1e-9);
});

test('ledColumns do Flex SEM metades continua igual ao modelo por junta (projetos antigos)', () => {
  const old = ledColumns(wall({ curveDeg: 5 }), FLEX).map((f) => Math.round(f.yawDeg * 1000) / 1000);
  assert.deepEqual(old, [7.5, 2.5, -2.5, -7.5]);
});

test('ledColumns com metades dá uma peça por cabinet com as pontas e as fatias', () => {
  const f = ledColumns(wall({ halves: [5, 10, 0, 0, 22.5, 22.5, -5, -5] }), FLEX);
  assert.equal(f.length, 4);
  for (const c of f) { assert.ok(c.ends && c.slices); assert.ok(c.slices!.length >= 2); }
  // as fatias cobrem a largura do cabinet de 0 a 1, sem falhas
  const s = f[1].slices!;
  near(s[0].u0, 0); near(s[s.length - 1].u1, 1);
  for (let i = 1; i < s.length; i++) near(s[i].u0, s[i - 1].u1);
});

test('avisos: ângulo que não existe nos degraus, e metade com mais de 22,5°', () => {
  assert.deepEqual(flexIssues(wall({ halves: [5, 10, 0, 0, 0, 0, 0, 0] }), FLEX), []);
  const a = flexIssues(wall({ halves: [7, 0, 0, 0, 0, 0, 0, 0] }), FLEX);
  assert.ok(a.some((x) => /C01/.test(x) && /esq/.test(x) && /7/.test(x)), a.join(' | '));
  const b = flexIssues(wall({ halves: [0, 30, 0, 0, 0, 0, 0, 0] }), FLEX);
  assert.ok(b.some((x) => /C01/.test(x) && /dir/.test(x) && /22,5/.test(x)), b.join(' | '));
  assert.deepEqual(flexIssues(wall({ halves: [-22.5, 22.5, 0, 0, 0, 0, 0, 0] }), FLEX), []);
});

test('avisos: curvatura total acima de 360°', () => {
  const w = wall({ cols: 10, halves: new Array(20).fill(22.5) });
  assert.ok(flexIssues(w, FLEX).some((x) => /360/.test(x)));
});

test('resumo e isCurved reconhecem as metades', async () => {
  const { curveSummary, isCurved } = await import('../src/core/ledcurve');
  assert.equal(curveSummary(wall({ halves: [0, 0, 0, 0, 0, 0, 0, 0] })), 'plano');
  assert.ok(!isCurved(wall({ halves: [0, 0, 0, 0, 0, 0, 0, 0] })));
  assert.ok(isCurved(wall({ halves: [0, 0, 5, 0, 0, 0, 0, 0] })));
  assert.match(curveSummary(wall({ halves: [-5, 0, 10, 0, 0, 0, 0, 0] })), /por metade/);
});

test('analyzeLedWall: o círculo fechado tem corda 0 e os avisos dos degraus aparecem', async () => {
  const { analyzeLedWall } = await import('../src/core/led');
  const { emptyProject } = await import('../src/core/model');
  const st = emptyProject().settings;
  const a = analyzeLedWall(wall({ cols: 8, rows: 1, halves: new Array(16).fill(22.5) }), cat, st);
  assert.ok(a.ok && Math.abs(a.chordM) < 1e-6 && Math.abs(a.widthM - 4) < 1e-9);
  const b = analyzeLedWall(wall({ halves: [7, 0, 0, 0, 0, 0, 0, 0] }), cat, st);
  assert.ok(b.ok && b.warnings.some((x) => /C01 esq/.test(x)));
});

test('curveExtent e OBJ aceitam o Flex com metades', async () => {
  const { curveExtent } = await import('../src/core/ledsupport');
  const e = curveExtent(wall({ cols: 4, halves: [10, 10, 10, 10, 10, 10, 10, 10] }), FLEX);
  assert.ok(e.sagM > 0.1 && e.chordM < e.arcM);
});
