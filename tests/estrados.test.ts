import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { defaultVenue, emptyProject, newStage, parseProject } from '../src/core/model';
import { DECKS, analyzeStage, deckType } from '../src/core/stagedex';
import { analyzeProject } from '../src/core/report';
import { buildPdf } from '../src/pdf/sheet';
import { PDFDocument } from 'pdf-lib';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);

test('StageDex: decks do site da Prolyte', () => {
  const t = deckType('topline-20x10');
  assert.equal(t.code, 'SM-D-T-200100');
  assert.equal(t.kg, 35.6);
  assert.equal(t.load, 750);
  const gm5 = DECKS.find((d) => d.line === 'GM5')!;
  assert.equal(gm5.kg, 28); assert.equal(gm5.load, 500); assert.equal(gm5.t, 0.05);
});

test('Estrado 4 × 3 decks de 2 × 1 a 0,6 m: pernas, guarda-corpos, escada, peso e material', () => {
  const s = newStage(1, 'topline-20x10');
  const r = analyzeStage(s);
  assert.equal(r.decks, 12);
  assert.equal(r.widthM, 8); assert.equal(r.depthM, 3);
  assert.equal(r.legs, 48);
  assert.equal(r.legStd, 0.5, 'perna standard de 50 cm (0,6 − 0,1 de deck)');
  assert.equal(r.railM, 8 + 3 + 3);
  assert.ok(r.stairs === 1 && r.steps >= 1);
  assert.equal(r.loadKg, 24 * 750);
  assert.ok(r.bom.some((l) => /Topline 2×1 m \(SM-D-T-200100\)/.test(l.name) && l.qty === 12));
  assert.ok(r.bom.some((l) => /Perna StageDex Ø48 50 cm/.test(l.name) && l.qty === 48));
  // Muito alto: pede pernas telescópicas; sem guarda-corpos acima de 0,5 m: avisa.
  const hi = analyzeStage({ ...s, pos: [0, 1.5, 0], rails: {} });
  assert.ok(hi.warnings.some((w) => /telescópicas/.test(w)));
  assert.ok(hi.warnings.some((w) => /guarda-corpos/.test(w)));
});

test('Projeto: estrado no material, no peso e no PDF; sala guardada com o projeto', async () => {
  const p = { ...emptyProject(), items: [newStage(1, 'gm5-20x10')], venue: defaultVenue() };
  const a = analyzeProject(p, cat);
  assert.equal(a.stages.length, 1);
  assert.ok(a.bom.some((l) => l.kind === 'Estrado' && /GM5/.test(l.model)));
  assert.ok(a.totals.weightKg >= a.stages[0].weightKg);
  const back = parseProject(JSON.stringify(p));
  assert.equal(back.venue?.w, 30);
  assert.equal(back.items[0].type, 'stage');
  const doc = await PDFDocument.load(await buildPdf(p, cat, a));
  assert.ok(doc.getPageCount() >= 1);
});
