import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { StructureItem, TrussItem, emptyProject, newProjector, newStructure } from '../src/core/model';
import { SERIES, attachAt, boxKg, findJoints, freePorts, piecePorts, portSnap, seriesOf, trussPart } from '../src/core/trussparts';
import { allPieces, explodeStructure, structureDims, structureLocalPieces, structurePieces } from '../src/core/structure';
import { analyzeProject } from '../src/core/report';
import { buildView } from '../src/core/drawing';

const cat = new Catalog(JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb);
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const truss = (id: string, length: number, pos: [number, number, number], model = 'prolyte-h30v'): TrussItem =>
  ({ id, type: 'truss', name: id, model, length, radius: 0, pos, rot: [0, 0, 0] });
const box = (over: Partial<StructureItem> = {}): StructureItem => ({ ...newStructure(1, 'prolyte-h30v'), width: 4, depth: 3, height: 3.5, ...over });
const qty = (a: ReturnType<typeof analyzeProject>, text: string) => a.bom.filter((l) => l.model.includes(text)).reduce((s, l) => s + l.qty, 0);

test('Peças: portas de uma truss reta e de um canto C003', () => {
  const p = piecePorts(truss('a', 2, [0, 3, 0]));
  assert.deepEqual(p.map((x) => x.p), [[-1, 3, 0], [1, 3, 0]]);
  assert.deepEqual(p.map((x) => x.dir[0]), [-1, 1]);
  assert.equal(seriesOf('prolyte-x30v'), '30V');
  assert.equal(seriesOf('prolyte-x30d'), null);
  const c = piecePorts({ id: 'c', type: 'trusspart', name: 'c', part: 'c003-30v', pos: [0, 3, 0], rot: [0, 0, 0] });
  assert.equal(c.length, 2);
  near(c[0].p[0], 0.3565); near(c[1].p[2], 0.3565);
  assert.equal(boxKg('30V', 3), 13.5);
  assert.equal(boxKg('40V', 0), 11.5);
});

test('Encaixe: junta portas próximas da mesma série e em sentidos opostos', () => {
  const a = truss('a', 2, [0, 3, 0]);
  const at = (x: number, z = 0, model = 'prolyte-h30v') => piecePorts(truss('b', 2, [x, 3, z], model));
  const d = portSnap(at(2.1), piecePorts(a))!;
  near(d[0], -0.1); near(d[1], 0); near(d[2], 0);
  assert.equal(portSnap(at(2.3), piecePorts(a)), null, 'longe demais');
  assert.equal(portSnap(at(2.1, 0, 'prolyte-h40v'), piecePorts(a)), null, 'séries diferentes');
  assert.equal(portSnap(at(2.1, 0, 'prolyte-x30d'), piecePorts(a)), null, 'sem série');
  // Duas pontas viradas para o mesmo lado não encaixam: truss perpendicular com a ponta ao lado.
  const perp: TrussItem = { ...truss('p', 2, [1.05, 3, 1]), rot: [90, 0, 0] };
  assert.equal(portSnap(piecePorts(perp), piecePorts(a)), null, 'sentidos não opostos');
});

test('Acrescentar numa ponta: troço e canto nascem encaixados', () => {
  const a = truss('a', 2, [0, 3, 0]);
  const end = piecePorts(a)[1];
  const t = attachAt(end, { length: 1, model: 'prolyte-h30v' }, 'novo')!;
  assert.deepEqual(t.pos, [1.5, 3, 0]);
  assert.equal(findJoints([a, t]).length, 1);
  const c = attachAt(end, { part: 'c012-30v' }, 'canto')!;
  assert.equal(findJoints([a, c]).length, 1);
  // A porta de descida do C012 fica virada para baixo.
  assert.ok(piecePorts(c).some((p) => p.dir[1] < -0.99));
  assert.equal(freePorts(c, [a, c]).length, 2);
  // Base por baixo de uma perna (truss vertical): a chapa fica no chão.
  const leg: TrussItem = { ...truss('l', 2, [5, 1.045, 0]), rot: [0, 0, 90] };
  const b = attachAt(piecePorts(leg)[0], { part: 'base-30v' }, 'base')!;
  near(b.pos[1], 0); near(b.pos[0], 5);
  assert.equal(findJoints([leg, b]).length, 1);
  // Troço para cima a partir do topo de uma perna.
  const up = attachAt(piecePorts(leg)[1], { length: 1, model: 'prolyte-h30v' }, 'cima')!;
  near(up.pos[1], 2.545); assert.equal(findJoints([leg, up]).length, 1);
});

test('Estrutura: box de 4 pernas 4 × 3 × 3,5 m em H30V', () => {
  const s = box();
  const pieces = structurePieces(s), kinds = (k: string) => pieces.filter((p) => p.id.includes(`:${k}`));
  assert.equal(kinds('perna').length, 4);
  assert.equal(kinds('viga').length, 4);
  assert.equal(kinds('canto').length, 4);
  assert.equal(kinds('base').length, 4);
  assert.ok(kinds('canto').every((c) => c.type === 'trusspart' && c.part === 'c012-30v'));
  const j = findJoints(pieces);
  assert.equal(j.filter((x) => !x.half).length, 12, '8 viga–canto + 4 perna–canto');
  assert.equal(j.filter((x) => x.half).length, 4, '4 perna–base');
  assert.ok(pieces.every((p) => freePorts(p, pieces).length === 0), 'sem pontas soltas');
  const d = structureDims(s);
  near(d.beamW, 3); near(d.beamD, 2); near(d.leg, 3);
  near(d.width, 4); near(d.depth, 3);
  near(d.height, 3 + 0.045 + 0.3565 + 0.1435);
  near(d.clearHeight, d.height - 0.287);
  assert.equal(d.adjusted, true, 'a altura pedida (3,5) não se monta: fica 3,545');
  assert.equal(structureDims(box({ height: 3.545 })).adjusted, false);
  // Bases de aço de 70 e 100 cm: mesma estrutura, base diferente.
  const big = structurePieces(box({ basePart: 'base100-30v' }));
  assert.equal(big.filter((p) => p.type === 'trusspart' && p.part === 'base100-30v').length, 4);
  assert.equal(findJoints(big).length, 16);
  assert.equal(structurePieces(box({ basePart: 'base100-40v' })).filter((p) => p.type === 'trusspart' && p.part === 'base-30v').length, 4, 'base de outra série é ignorada');
});

test('Estrutura: box corner, pórtico, rotação e medidas impossíveis', () => {
  const b = structurePieces(box({ corner: 'box' }));
  assert.ok(b.filter((p) => p.id.includes(':canto')).every((c) => c.type === 'trusspart' && c.part === 'box-30v'));
  assert.equal(findJoints(b).length, 16);
  assert.equal(findJoints(b).filter((x) => x.half).length, 16, 'todas as juntas tocam num box corner ou numa base');

  const g = structurePieces(box({ kind: 'goalpost' }));
  assert.equal(g.filter((p) => p.type === 'truss').length, 3);
  assert.equal(g.filter((p) => p.type === 'trusspart' && p.part === 'c003-30v').length, 2);
  assert.equal(g.filter((p) => p.type === 'trusspart' && p.part === 'base-30v').length, 2);
  assert.equal(findJoints(g).length, 6);
  assert.ok(g.every((p) => freePorts(p, g).length === 0));

  // Rodada e deslocada: as mesmas juntas.
  const r = structurePieces(box({ pos: [7, 0.5, -3], rot: [37, 0, 0] }));
  assert.equal(findJoints(r).length, 16);
  assert.equal(structureLocalPieces(box()).length, r.length);

  // H40V: passo de 0,5 m e cantos de 0,6 m.
  const h40 = box({ model: 'prolyte-h40v', width: 5, depth: 5, height: 4 });
  assert.equal(findJoints(structurePieces(h40)).length, 16);
  near(structureDims(h40).beamW % 0.5, 0);

  // Medidas impossíveis e modelo sem peças: estrutura mínima, sem NaN.
  for (const bad of [box({ width: 0, depth: -2, height: 0 }), box({ width: NaN, height: Infinity }), box({ model: 'prolyte-x30d' }), box({ model: 'nao-existe' })]) {
    const p = structurePieces(bad), d = structureDims(bad);
    assert.ok(p.every((x) => x.pos.every(Number.isFinite) && x.rot.every(Number.isFinite)));
    assert.ok(p.filter((x): x is TrussItem => x.type === 'truss').every((t) => t.length >= SERIES[d.series].step));
    assert.equal(findJoints(p).length, 16);
  }
});

test('Material e pesos: cantos, bases, ligações e conversão em peças soltas', () => {
  const project = emptyProject();
  const s = box();
  project.items.push(s);
  const a = analyzeProject(project, cat);
  assert.equal(qty(a, 'C012'), 4);
  assert.equal(qty(a, 'BASE 30V'), 4);
  assert.equal(qty(a, 'CCS6-600'), 48);
  assert.equal(qty(a, 'CCS6-603'), 112);
  assert.equal(qty(a, 'CCS6-605'), 112);
  assert.equal(a.structures.length, 1);
  const st = a.structures[0];
  // 4 pernas de 3 m + 2 vigas de 3 m + 2 de 2 m a 5,3 kg/m, 4 C012 e 4 bases.
  near(st.selfKg, (12 + 6 + 4) * 5.3 + 4 * 7.0 + 4 * 1.86, 1e-6);
  near(st.legKg.reduce((x, y) => x + y, 0), st.totalKg, 1e-6);
  near(a.totals.weightKg, st.selfKg, 1e-6);
  assert.ok(a.warnings.some((w) => w.text.includes('rigger')), 'aviso de truss sempre presente');

  // Peças soltas: o mesmo material e o mesmo peso.
  const loose = emptyProject();
  loose.items.push(...explodeStructure(s));
  assert.equal(loose.items.length, 16);
  const b = analyzeProject(loose, cat);
  const norm = (x: typeof a) => x.bom.map((l) => `${l.qty}×${l.model}`).sort();
  assert.deepEqual(norm(b), norm(a));
  near(b.totals.weightKg, a.totals.weightKg, 1e-6);
  assert.equal(b.structures.length, 0);
  assert.equal(b.trussParts.length, 8);

  // Box corner: 4 box corners com 3 vias cada.
  const pb = emptyProject();
  pb.items.push(box({ corner: 'box' }));
  const ab = analyzeProject(pb, cat);
  assert.equal(qty(ab, 'BOX-30V'), 4);
  assert.equal(qty(ab, 'Attachment'), 12);
  assert.equal(qty(ab, 'CCS6-600'), 0);
  near(ab.structures[0].selfKg, 22 * 5.3 + 4 * 13.5 + 4 * 1.86, 1e-6);
});

test('Cargas: projetor a meio da viga, junto a um canto, e projeto sem truss', () => {
  const project = emptyProject();
  const s = box();
  project.items.push(s);
  const d = structureDims(s), hy = d.height - 0.1435;
  const p = newProjector(1, 'udm-4k22', 'R9862010');   // 48 + 23 kg de frame
  p.pos = [0, hy - 0.5, d.beamD / 2 + 0.3565 + 6];       // pos da estrutura: z = 6
  p.pos[2] = 6 + d.beamD / 2 + 0.3565;
  project.items.push(p);
  const empty = analyzeProject({ ...project, items: [s] }, cat).structures[0];
  let st = analyzeProject(project, cat).structures[0];
  near(st.loadKg, 71);
  near(st.totalKg, empty.totalKg + 71);
  // Nós: 1 (−x, +z), 2 (+x, +z), 3 (+x, −z), 4 (−x, −z). A viga da frente apoia nas pernas 1 e 2.
  near(st.legKg[0] - empty.legKg[0], 35.5); near(st.legKg[1] - empty.legKg[1], 35.5);
  near(st.legKg[2] - empty.legKg[2], 0); near(st.legKg[3] - empty.legKg[3], 0);
  // Junto ao canto 2: conta uma só vez, quase tudo na perna 2.
  p.pos[0] = d.beamW / 2 + 0.2;
  st = analyzeProject(project, cat).structures[0];
  near(st.loadKg, 71);
  near(st.legKg.reduce((x, y) => x + y, 0), st.totalKg, 1e-6);
  assert.ok(st.legKg[1] - empty.legKg[1] > 60);

  // Projeto sem truss: nada de novo.
  const none = emptyProject();
  none.items.push(newProjector(1, 'udm-4k22', 'R9862010'));
  const an = analyzeProject(none, cat);
  assert.deepEqual([an.structures.length, an.trussParts.length, an.trusses.length], [0, 0, 0]);
  assert.equal(an.bom.some((l) => l.kind === 'Truss'), false);
});

test('Avisos: séries misturadas, estrutura sem bases e medidas ajustadas', () => {
  const project = emptyProject();
  project.items.push(truss('a', 2, [0, 3, 0]), truss('b', 2, [2, 3, 0], 'prolyte-h40v'), box({ base: false, height: 3.6, pos: [20, 0, 0] }));
  const a = analyzeProject(project, cat);
  assert.ok(a.warnings.some((w) => w.text.includes('séries diferentes')));
  assert.ok(a.warnings.some((w) => w.text.includes('sem bases')));
  assert.ok(a.warnings.some((w) => w.text.includes('ajustadas')));
  assert.equal(allPieces(project).length, 2 + 12);
});

test('Desenho: a planta inclui a estrutura e não tem coordenadas inválidas', () => {
  const project = emptyProject();
  const before = buildView(project, analyzeProject(project, cat), cat, 'plan').prims.length;
  project.items.push(box(), { id: 'c', type: 'trusspart', name: 'c', part: 'c016-30v', pos: [10, 3, 0], rot: [0, 0, 0] });
  for (const kind of ['plan', 'front', 'side'] as const) {
    const v = buildView(project, analyzeProject(project, cat), cat, kind);
    assert.ok(v.prims.length > before + 40, kind);
    assert.ok(JSON.stringify(v.prims).includes('NaN') === false && JSON.stringify(v.prims).includes('null') === false, kind);
  }
});

test('Catálogo de peças: códigos Prolyte e portas unitárias', () => {
  assert.equal(trussPart('c003-30v').code, 'X/H30V-C003');
  assert.equal(trussPart('box-40v').code, 'BOX-40V');
  assert.equal(trussPart('box-30v').ports.length, 6);
  assert.equal(trussPart('base-40v').kg, 2.82);
});
