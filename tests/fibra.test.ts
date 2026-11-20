import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, defaultVenue, defaultWiring, emptyProject } from '../src/core/model';
import { analyzeWiring, fiberFeedLabel, fiberText } from '../src/core/wiring';
import { generateDiagram } from '../src/core/diagram';
import { analyzeProject } from '../src/core/report';
import { ledColumns } from '../src/core/led';
import { analyzeRig } from '../src/core/rigging';
import { surfacesOf } from '../src/core/coverage';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const near = (a: number, b: number, tol: number, msg?: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} esperado ${b} ± ${tol}, obtido ${a}`);
const wall = (w: Partial<ReturnType<typeof defaultWiring>> = {}, over: Partial<LedWallItem> = {}): LedWallItem => ({
  id: 'L', type: 'ledwall', name: 'LED', panel: 'traulux-trent-26-reto', cols: 24, rows: 8, curveDeg: 0, brightnessPct: 100,
  pos: [0, 2, 0], rot: [0, 0, 0], wiring: { ...defaultWiring(), processor: 'novastar-mctrl4k', ...w }, ...over,
});
const set = emptyProject().settings;

test('Fibra MCTRL4K → CVT4K-S: OPT1 = portas 1–8, OPT2 = 9–16, backup nas OPT3/4', () => {
  const r = analyzeWiring(wall({ fiber: { on: true, converter: 'novastar-cvt4k-s', lengthM: 500, backup: true } }), cat, set)!;
  const used = r.data.filter((c) => c.tiles.length).length;
  assert.ok(used > 8 && used <= 16, `${used} cadeias`);
  const f = r.fiber!;
  assert.equal(f.mode, 'SM');
  assert.equal(f.units, 1);
  const main = f.links.filter((l) => !l.backup);
  assert.deepEqual(main.map((l) => [l.procOpt, l.cvtOpt]), [[1, 1], [2, 2]]);
  assert.deepEqual(f.links.filter((l) => l.backup).map((l) => [l.procOpt, l.cvtOpt]), [[3, 3], [4, 4]]);
  assert.deepEqual(f.feed[0], { cvt: 0, port: 1 });
  assert.deepEqual(f.feed[9], { cvt: 0, port: 10 });
  assert.equal(fiberFeedLabel(r, 9), 'CVT4K-S · P10');
  assert.match(fiberText(r)!, /1 × CVT4K-S · 2 fibra\(s\) \+ 2 de backup LC duplex single mode/);
  // Multimode a 500 m: avisa.
  const mm = analyzeWiring(wall({ fiber: { on: true, converter: 'novastar-cvt4k-m', lengthM: 500, backup: false } }), cat, set)!;
  assert.ok(mm.warnings.some((x) => /multimode de 500 m/.test(x)));
});

test('Fibra: MCTRL R5 usa só a OPT1 (8 portas); MX40 Pro com 10 portas por fibra avisa', () => {
  const r5 = analyzeWiring(wall({ processor: 'novastar-mctrl-r5', fiber: { on: true, converter: 'novastar-cvt4k-s', lengthM: 100, backup: true } }, { cols: 8, rows: 6 }), cat, set)!;
  assert.deepEqual(r5.fiber!.links.map((l) => [l.procOpt, l.cvtOpt, l.backup]), [[1, 1, false], [2, 3, true]]);
  const mx = analyzeWiring(wall({ processor: 'novastar-mx40-pro', dataMode: 'manual', data: Array.from({ length: 10 }, (_, i) => [i]), fiber: { on: true, converter: 'novastar-cvt4k-s', lengthM: 100, backup: false } }), cat, set)!;
  assert.ok(mx.warnings.some((x) => /só tem 8 saídas por fibra/.test(x)));
});

test('Fibra no material e no diagrama (controladora → conversor → parede)', () => {
  const p = { ...emptyProject(), items: [wall({ fiber: { on: true, converter: 'novastar-cvt4k-s', lengthM: 300, backup: true } })] };
  const a = analyzeProject(p, cat);
  assert.ok(a.bom.some((l) => l.model === 'CVT4K-S' && l.qty === 1));
  assert.ok(a.bom.some((l) => /Fibra LC duplex single mode OS2 300 m/.test(l.model) && l.qty === 4));
  const d = generateDiagram(p, cat);
  const cvt = d.nodes.find((n) => n.device === 'novastar-cvt4k-s')!;
  assert.ok(cvt);
  assert.equal(d.links.filter((l) => l.to.node === cvt.id).length, 4, '4 fibras ao conversor');
  assert.ok(d.links.filter((l) => l.from.node === cvt.id).length > 8, 'Ethernet do conversor à parede');
});

test('Cabinet de canto Traulux: arco real de 90° com 96 × 192 px', () => {
  const p = cat.led('traulux-trent-26-canto')!;
  assert.deepEqual(p.res, [96, 192]);
  assert.equal(p.cornerDeg, 90);
  const w = wall({}, { panel: 'traulux-trent-26-canto', cols: 1, rows: 4 });
  const [f] = ledColumns(w, p);
  near(f.radius!, 0.25 / (Math.PI / 2), 1e-9, 'raio = 250 mm / 90°');
  near(2 * f.radius! * Math.sin(Math.PI / 4), 0.2258, 0.001, 'corda do desenho: 225,78 mm');
  assert.equal(f.arcDeg, -90, 'convexo (LED por fora) por omissão');
  assert.equal(ledColumns({ ...w, cornerIn: true }, p)[0].arcDeg, 90);
  // Dois cantos seguidos viram 180°: as cordas ficam perpendiculares.
  const two = ledColumns({ ...w, cols: 2 }, p);
  near(Math.abs(two[0].yawDeg - two[1].yawDeg), 90, 1e-6);
});

test('Traulux suspensa: barra Spider em cima de cada coluna, um ponto por coluna', () => {
  const p = cat.led('traulux-trent-26-reto')!;
  const r = analyzeRig(wall({}, { cols: 8, rows: 6, rig: { mode: 'flown', attach: 'wire' } }), p, emptyProject());
  assert.equal(r.points, 8);
  assert.ok(r.bom.some((l) => /barra 500 mm \(base \/ flybar\)/.test(l.name) && l.qty === 8));
  assert.ok(r.bom.some((l) => /Cabo de aço/.test(l.name)));
  assert.equal(analyzeRig(wall({}, { cols: 8, rig: { mode: 'flown', system: 'generic' } }), p, emptyProject()).points, 4);
});

test('Sala / pavilhão recebe projeção: chão e paredes são superfícies', () => {
  const p = { ...emptyProject(), venue: { ...defaultVenue(), x: 2, z: -3 } };
  const s = surfacesOf(p);
  assert.deepEqual(s.map((x) => x.id).sort(), ['venue-floor', 'venue-front', 'venue-left', 'venue-right']);
  const floor = s.find((x) => x.id === 'venue-floor')!;
  assert.deepEqual([floor.pos[0], floor.pos[2]], [2, -3]);
  assert.equal(surfacesOf({ ...p, venue: { ...p.venue, receive: false } }).length, 0);
  const a = analyzeProject(p, cat);
  assert.ok(a.surfaces.some((x) => x.name === 'Sala — chão'));
});
