import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, ProjectorItem, SurfaceItem, defaultWiring, emptyProject } from '../src/core/model';
import { generateDiagram, nodePorts } from '../src/core/diagram';
import { analyzeProject } from '../src/core/report';
import { buildPdf } from '../src/pdf/sheet';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const wall = (backup: 'none' | 'ports' | 'processor'): LedWallItem => ({
  id: 'L', type: 'ledwall', name: 'LED', panel: 'traulux-trent-26-reto', cols: 8, rows: 6, curveDeg: 0, brightnessPct: 100,
  pos: [0, 1.5, 0], rot: [0, 0, 0], wiring: { ...defaultWiring(), processor: 'novastar-mctrl-r5', backup },
});

test('Diagrama: controladora de backup (espelho) e portas de backup ligadas à parede', () => {
  for (const mode of ['processor', 'ports'] as const) {
    const p = { ...emptyProject(), items: [wall(mode)] };
    const d = generateDiagram(p, cat);
    const wn = d.nodes.find((n) => n.kind === 'ledwall')!;
    const bk = nodePorts(wn, p, cat).find((g) => g.id === 'in-led-b');
    assert.ok(bk && bk.count > 0, `${mode}: entrada de backup na parede`);
    const links = d.links.filter((l) => l.to.node === wn.id && l.to.port === 'in-led-b');
    assert.equal(links.length, bk!.count, `${mode}: uma ligação por cadeia`);
    const mirrors = d.nodes.filter((n) => n.label.includes('(backup)'));
    if (mode === 'processor') {
      assert.ok(mirrors.length >= 1, 'controladora espelho no diagrama');
      assert.ok(links.every((l) => mirrors.some((m) => m.id === l.from.node)));
    } else assert.equal(mirrors.length, 0, 'no anel as portas de backup são da mesma controladora');
  }
  const none = { ...emptyProject(), items: [wall('none')] };
  const wn = generateDiagram(none, cat).nodes.find((n) => n.kind === 'ledwall')!;
  assert.ok(!nodePorts(wn, none, cat).some((g) => g.id === 'in-led-b'));
});

test('Projeto só de LED e projeto só de projetores: análise e PDF completos', async () => {
  const led = { ...emptyProject(), items: [wall('none')] };
  const s: SurfaceItem = { id: 's', type: 'surface', name: 'Tela', shape: 'plane', width: 10, height: 3.5, radius: 0, arcDeg: 0, convex: false, twoSided: false, gain: 1, pos: [0, 3.25, 0], rot: [0, 0, 0] };
  const p: ProjectorItem = { id: 'p', type: 'projector', name: 'P1', model: 'pt-rq25k', lens: 'ET-D75LE20', zoom: 0.5, shiftV: 0, shiftH: 0, color: '#fff', on: true, pos: [0, 3.25, 14], rot: [0, 0, 0] };
  const proj = { ...emptyProject(), items: [s, p] };
  for (const [name, pr] of [['só LED', led], ['só projeção', proj]] as const) {
    const a = analyzeProject(pr, cat);
    const doc = await PDFDocument.load(await buildPdf(pr, cat, a));
    assert.ok(doc.getPageCount() >= 2, `${name}: PDF com folhas`);
  }
  assert.equal(analyzeProject(led, cat).projectors.length, 0);
  assert.equal(analyzeProject(proj, cat).ledWalls.length, 0);
});
