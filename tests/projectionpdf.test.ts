import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { Catalog, EquipmentDb } from '../src/core/db';
import { demoProject, Project } from '../src/core/model';
import { analyzeProject } from '../src/core/report';
import { buildPdf, FRAME } from '../src/pdf/sheet';
import { projectionPlan } from '../src/core/projplan';
import { projectionBox, projectionSheetTitle } from '../src/pdf/projection';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const pages = async (p: Project) => (await PDFDocument.load(await buildPdf(p, cat, analyzeProject(p, cat)))).getPageCount();
const scene = (): Project => { const p = demoProject(); p.diagram = { nodes: [], links: [] } as Project['diagram']; return p; };

test('pdf: uma folha de projeção por superfície com projetores', async () => {
  const withP = scene();
  // Os mesmos projetores desligados: o resto do PDF (mapas, BOM) é igual, só falta a folha de projeção.
  const off = scene(); for (const i of off.items) if (i.type === 'projector') i.on = false;
  assert.equal(await pages(withP), (await pages(off)) + 1, 'mais uma folha: Projeção');
  assert.equal(projectionPlan(off, cat, 's-tela')!.projectors.length, 0, 'desligados: o plano não tem projetores, logo não há folha');
});

test('pdf: título da folha de projeção traz o nome da superfície', () => {
  assert.equal(projectionSheetTitle('Tela principal'), 'Projeção — Tela principal');
});

test('pdf: duas superfícies com projetores dão duas folhas de projeção', async () => {
  const p = scene();
  const s0 = p.items.find((i) => i.type === 'surface')!;
  const s1 = { ...s0, id: 's-2', name: 'Tela 2', pos: [0, 3.25, -30] } as typeof s0;
  const q = p.items.filter((i) => i.type === 'projector').map((i) => ({ ...i, id: `${i.id}b`, name: `${i.name}b`, pos: [i.pos[0], i.pos[1], i.pos[2] - 30] }) as typeof i);
  const two = scene(); two.items.push(s1, ...q);
  const one = scene();
  assert.ok((await pages(two)) >= (await pages(one)) + 1);
});

test('revisão #12: a caixa do desenho deixa uma faixa livre por baixo do título, da legenda e dos avisos', () => {
  const plan = projectionPlan(scene(), cat, 's-tela')!;
  const box = projectionBox(plan);
  assert.ok(box.y + box.h <= FRAME.y1 - 18, `topo da caixa a ${box.y + box.h}, moldura em ${FRAME.y1}`);
});

test('revisão #11: com mais de 18 projetores a caixa deixa uma linha livre para o «+ N não listados»', () => {
  const plan = projectionPlan(scene(), cat, 's-tela')!;
  const many = (n: number) => ({ ...plan, projectors: Array.from({ length: n }, () => plan.projectors[0]) });
  assert.ok(projectionBox(many(20)).y > projectionBox(many(18)).y);
});
