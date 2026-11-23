import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, defaultWiring, emptyProject } from '../src/core/model';
import { analyzeRig } from '../src/core/rigging';
import { SPIDER, SPIDER_HW, spiderLayout } from '../src/core/traulux';
import { analyzeLedWall } from '../src/core/led';
import { analyzeProject } from '../src/core/report';
import { buildPdf } from '../src/pdf/sheet';
import { PDFDocument } from 'pdf-lib';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const near = (a: number, b: number, tol: number, msg?: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} esperado ${b} ± ${tol}, obtido ${a}`);
const wall = (over: Partial<LedWallItem> = {}): LedWallItem => ({
  id: 'L', type: 'ledwall', name: 'LED', panel: 'traulux-trent-26-reto', cols: 2, rows: 4, curveDeg: 0, brightnessPct: 100,
  pos: [0, SPIDER.baseH + 1, 0], rot: [0, 0, 0], wiring: defaultWiring(), rig: { mode: 'stack' }, ...over,
});

test('Base de dados: Flex com a ficha da Charmex e os Traulux reto/Flex com o sistema Spider', () => {
  const flex = cat.led('traulux-trent-26-flex')!;
  assert.deepEqual(flex.panel, { w: 500, h: 500, d: 80 });
  assert.equal(flex.kg, 7.8);
  assert.equal(flex.nits, 1300);
  assert.deepEqual(flex.power, { max: 135, avg: 40.5 });
  assert.deepEqual(flex.curveSteps, [0, 5, 10, 15, 30, 45]);
  assert.equal(flex.stack, 'traulux-spider');
  assert.equal(cat.led('traulux-trent-26-reto')!.stack, 'traulux-spider');
  assert.equal(cat.led('traulux-trent-26-canto')!.stack, 'traulux-spider');
  assert.equal(cat.led('traulux-trent-26-canto')!.cornerDeg, 90);
});

test('Fecho de curva: só os ângulos do visor do fabricante', () => {
  const p = emptyProject().settings;
  const warn = (deg: number) => analyzeLedWall(wall({ panel: 'traulux-trent-26-flex', cols: 4, curveDeg: deg }), cat, p).warnings.some((x) => /só trava/.test(x));
  assert.equal(warn(30), false);
  assert.equal(warn(-15), false);
  assert.equal(warn(20), true);
  assert.equal(analyzeLedWall(wall({ cols: 4, curveDeg: 4 }), cat, p).warnings.some((x) => /só trava em ±3°, ±6°/.test(x)), true);
});

test('Spider: o exemplo do desenho (2 × 4 cabinets) dá 2 pés, 2 módulos de torre por coluna e 4 braços', () => {
  const L = spiderLayout(wall(), cat.led('traulux-trent-26-reto')!);
  assert.equal(L.modules, 2);
  assert.equal(L.arms, 4);
  assert.equal(L.braces, 2);
  near(L.braceLen[0], 0.5, 1e-9, 'torres a 500 mm (uma por coluna)');
  // No desenho a torre vai de 0,108 m a 2,188 m e a parede de 0,12 m a 2,12 m.
  near(L.towerTop, 0.108 + 2 * 1.04, 1e-9);
  assert.ok(L.towerTop >= SPIDER.baseH + 2);
  near(L.depth, 0.075 + 0.85, 1e-9);
  // Mais uma linha (2,5 m) ainda cabe em 2 módulos? 0,12 + 2,5 > 2,188 → 3 módulos.
  assert.equal(spiderLayout(wall({ rows: 5 }), cat.led('traulux-trent-26-reto')!).modules, 3);
});

test('Spider numa parede curva: o travamento acompanha a curva', () => {
  const p = cat.led('traulux-trent-26-flex')!;
  // Stacks em todas as colunas (0,5 m) para comparar com o reto.
  const a = spiderLayout(wall({ panel: 'traulux-trent-26-flex', cols: 4, curveDeg: 30 }), p, 0.5);
  const b = spiderLayout(wall({ panel: 'traulux-trent-26-flex', cols: 4, curveDeg: -30 }), p, 0.5);
  assert.equal(a.braceLen.length, 3);
  assert.ok((a.braceLen[0] - 0.5) * (b.braceLen[0] - 0.5) < 0, 'côncavo e convexo afastam/aproximam as torres');
});

test('Spider: stacks de 2 em 2 m, material, pesos, derrube e aviso de altura', () => {
  const panel = cat.led('traulux-trent-26-reto')!;
  // 4 colunas = 2 m: stacks nas duas pontas (colunas 1 e 4), a 1,5 m.
  const r = analyzeRig(wall({ cols: 4 }), panel, emptyProject());
  assert.equal(r.system, 'spider');
  assert.equal(r.stacks, 2);
  assert.deepEqual(r.supports, [0, 3]);
  near(r.spanM, 1.5, 1e-9);
  const qty = (re: RegExp) => r.bom.find((l) => re.test(l.name))?.qty ?? 0;
  assert.equal(qty(/pé traseiro/), 2);
  assert.equal(qty(/módulo de torre/), 4);
  assert.equal(qty(/braço/), 8);
  assert.equal(qty(/base de chão/), 4);
  assert.equal(qty(/Tubo Ø50/), 2);
  assert.equal(qty(/giratória/), 4);
  const hw = 4 * SPIDER_HW.base.kg + 2 * (SPIDER_HW.leg.kg + 2 * SPIDER_HW.module.kg + 4 * SPIDER_HW.arm.kg) + 2 * 1.5 * SPIDER_HW.brace.kgPerM + 4 * SPIDER_HW.swivel.kg;
  // 8 colunas (4 m): 3 stacks, nunca a mais de 2 m.
  const r8 = analyzeRig(wall({ cols: 8 }), panel, emptyProject());
  assert.deepEqual(r8.supports, [0, 4, 7]);
  assert.ok(r8.spanM <= 2 + 1e-9);
  near(r.hardwareKg, hw, 1e-6);
  assert.ok(!r.warnings.some((x) => /acima do chão/.test(x)), 'pousada na base');
  assert.ok(r.warnings.some((x) => /Spider/.test(x)));
  // Com 15 kg/m² e sem lastro não passa (para a frente); com o lastro mínimo sugerido, o derrube para a frente passa.
  const big = analyzeRig(wall({ cols: 4, rig: { mode: 'stack', ballastMode: 'kg', hLoadKgM2: 15, maxStack: 10 } }), panel, emptyProject());
  assert.equal(big.verdict, 'unsafe');
  assert.ok(big.ballastNeedKg > 0);
  const ok = analyzeRig(wall({ cols: 4, rig: { mode: 'stack', ballastMode: 'kg', hLoadKgM2: 15, maxStack: 10, ballastKg: big.ballastNeedKg } }), panel, emptyProject());
  assert.ok(ok.restoreKgm >= ok.overturnKgm, `${ok.restoreKgm} >= ${ok.overturnKgm}`);
  // Parede no chão em vez de em cima da base: avisa.
  const low = analyzeRig(wall({ pos: [0, 1, 0] }), panel, emptyProject());
  assert.ok(low.warnings.some((x) => /12 cm acima do chão/.test(x)));
  // Sistema genérico à escolha.
  assert.equal(analyzeRig(wall({ rig: { mode: 'stack', system: 'generic' } }), panel, emptyProject()).system, 'generic');
  // Painéis de outras marcas continuam no genérico.
  assert.equal(analyzeRig(wall({ panel: 'unilumin-upad4-26' }), cat.led('unilumin-upad4-26'), emptyProject()).system, 'generic');
});

test('Spider: a folha de estrutura entra no PDF', async () => {
  const project = { ...emptyProject(), items: [wall({ cols: 6, rows: 6, pos: [0, SPIDER.baseH + 1.5, 0] })] };
  const analysis = analyzeProject(project, cat);
  assert.equal(analysis.rigs[0].system, 'spider');
  const bytes = await buildPdf(project, cat, analysis);
  const doc = await PDFDocument.load(bytes);
  const none = await PDFDocument.load(await buildPdf({ ...project, items: [wall({ cols: 6, rows: 6, rig: { mode: 'none' } })] }, cat, analyzeProject({ ...project, items: [wall({ cols: 6, rows: 6, rig: { mode: 'none' } })] }, cat)));
  // Mais a folha de estrutura; os mapas (material por categorias) podem ganhar uma de continuação.
  const extra = doc.getPageCount() - none.getPageCount();
  assert.ok(extra >= 1 && extra <= 2, `folhas a mais: ${extra}`);
});
