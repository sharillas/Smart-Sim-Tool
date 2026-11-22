import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { Catalog, EquipmentDb } from '../src/core/db';
import { defaultWiring, demoProject, newLedWall, newStage, newStructure, Project } from '../src/core/model';
import { analyzeProject } from '../src/core/report';
import { buildPdf } from '../src/pdf/sheet';
import { partColor, segmentColor, trussRuns, trussType } from '../src/core/truss';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const pages = async (p: Project) => (await PDFDocument.load(await buildPdf(p, cat, analyzeProject(p, cat)))).getPageCount();
const base = (): Project => { const p = demoProject(); p.items = []; p.diagram = { nodes: [], links: [] } as Project['diagram']; return p; };
const wall = (n: number, cols: number, rows: number) => {
  const w = newLedWall(n, 'unilumin-upad4-26');
  return { ...w, cols, rows, wiring: { ...defaultWiring(), processor: 'novastar-mctrl4k' } };
};

test('PDF: sinal e corrente de todas as paredes numa folha, mais a folha do caminho do sinal', async () => {
  const none = base();
  const one = base(); one.items.push(wall(1, 8, 4));
  const three = base(); three.items.push(wall(1, 8, 4), wall(2, 32, 6), wall(3, 6, 6));
  const n0 = await pages(none);
  // Uma parede ou três: sempre duas folhas a mais (cablagem + caminho do sinal).
  assert.equal(await pages(one), n0 + 2, 'cablagem e caminho do sinal');
  assert.equal(await pages(three), await pages(one));
  // Muitas paredes: a cablagem passa a duas folhas (4 por folha).
  // (os mapas também podem ganhar uma folha de continuação com mais paredes, por isso «pelo menos».)
  const four = base(); for (let i = 1; i <= 4; i++) four.items.push(wall(i, 8, 4));
  const six = base(); for (let i = 1; i <= 6; i++) six.items.push(wall(i, 8, 4));
  assert.equal(await pages(four), await pages(one));
  assert.ok((await pages(six)) >= (await pages(four)) + 1);
  // Folhas de montagem só a pedido: duas por parede.
  three.settings.pdfAssembly = true;
  assert.equal(await pages(three), (await pages(one)) + 6);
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
