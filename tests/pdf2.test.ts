import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { Catalog, EquipmentDb } from '../src/core/db';
import { defaultWiring, demoProject, newLedWall, newStage, newStructure, Project } from '../src/core/model';
import { analyzeProject } from '../src/core/report';
import { buildPdf } from '../src/pdf/sheet';
import { newPiece, newScreen } from '../src/core/ledproject';
import { partColor, segmentColor, trussRuns, trussType } from '../src/core/truss';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const pages = async (p: Project) => (await PDFDocument.load(await buildPdf(p, cat, analyzeProject(p, cat)))).getPageCount();
const base = (): Project => { const p = demoProject(); p.items = []; p.diagram = { nodes: [], links: [] } as Project['diagram']; return p; };
const wall = (n: number, cols: number, rows: number) => {
  const w = newLedWall(n, 'unilumin-upad4-26');
  return { ...w, cols, rows, wiring: { ...defaultWiring(), processor: 'novastar-mctrl4k' } };
};

test('PDF: os ledwalls do 3D já não têm folhas de cablagem; cada ecrã do LED Project traz uma de sinal e outra de corrente', async () => {
  const none = base(), n0 = await pages(none);
  const one = base(); one.items.push(wall(1, 8, 4));
  const three = base(); three.items.push(wall(1, 8, 4), wall(2, 32, 6), wall(3, 6, 6));
  // Os mapas (tabelas) podem ganhar uma folha de continuação, mas não há cablagem por ledwall.
  assert.ok((await pages(one)) <= n0 + 1);
  assert.ok((await pages(three)) <= n0 + 2);
  const lp = base();
  const sc = newScreen('Ecrã 1');
  for (let i = 0; i < 4; i++) sc.pieces.push(newPiece('yestech-mg10-19', i * 500, 0));
  sc.wiring = { processor: 'novastar-mctrl4k' };
  lp.ledProject = { screens: [sc] };
  assert.ok((await pages(lp)) >= n0 + 2, 'sinal e corrente do ecrã');
});

test('PDF: folha de estruturas quando há truss; cores estáveis por peça', async () => {
  const none = base();
  const p = base(); p.items.push(newStructure(1, 'prolyte-h30v'));
  assert.equal(await pages(p), (await pages(none)) + 1);
  assert.notEqual(segmentColor(3), segmentColor(2));
  assert.equal(partColor('c003-30v'), partColor('c003-40v'));
  assert.notEqual(partColor('base-30v'), partColor('base70-30v'));
  // Troços pela ordem de montagem, a cobrir a peça toda.
  const runs = trussRuns(trussType('prolyte-h30v'), 4.5);
  assert.deepEqual(runs.map((r) => r.len), [4, 0.5]);
  assert.ok(Math.abs(runs[0].s0 + 2.25) < 1e-9 && Math.abs(runs[1].s1 - 2.25) < 1e-9);
});

test('PDF: folha de estrados quando há palcos', async () => {
  const none = base();
  const p = base();
  const a = newStage(1, 'topline-20x10'), b = { ...newStage(2, 'topline-10x5'), pos: [8, 1, 4] as [number, number, number], stairs: 'left' as const, stair: { kind: 'deck' as const, width: 2 } };
  p.items.push(a, b);
  assert.equal(await pages(p), (await pages(none)) + 1);
});

test('PDF: vista 3D em traço sem cotas; a folha de apresentação só sai com imagem', async () => {
  const { buildView } = await import('../src/core/drawing');
  const p = base(); p.items.push(newStructure(1, 'prolyte-h30v'));
  const a = analyzeProject(p, cat);
  const iso = buildView(p, a, cat, 'iso'), plan = buildView(p, a, cat, 'plan');
  assert.ok(iso.prims.some((q) => q.k === 'poly'));
  assert.ok(!iso.prims.some((q) => q.k === 'dim'), 'a axonometria não leva cotas');
  void plan;
  // O exemplo (tela e dois projetores) tem cotas na planta e nenhuma na axonometria.
  const d = demoProject(), da = analyzeProject(d, cat);
  assert.ok(buildView(d, da, cat, 'plan').prims.some((q) => q.k === 'dim'));
  assert.ok(!buildView(d, da, cat, 'iso').prims.some((q) => q.k === 'dim'));
  // Projeto vazio: vista 3D, planta, alçado e corte em folhas próprias (4) antes dos mapas.
  assert.ok((await pages(base())) >= 5);
});
