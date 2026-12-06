import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { LedScreen, newPiece, newScreen, setSpecialPieces } from '../src/core/ledproject';
import { analyzeProject } from '../src/core/report';
import { newBoard } from '../src/core/power';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { Sheet, buildPdf } from '../src/pdf/sheet';
import { drawLedProjectSheets } from '../src/pdf/ledsheets';

const cat = new Catalog(JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb);
setSpecialPieces(piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8'))));

const screen = (name: string, backup: 'none' | 'ports' | 'processor'): LedScreen => {
  const s = newScreen(name);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) s.pieces.push(newPiece('yestech-mg10-19', i * 500, j * 500));
  s.wiring = { processor: 'novastar-mctrl4k', backup, ...(backup === 'processor' ? { backupProcessor: 'novastar-mctrl4k' } : {}) };
  return s;
};
const pages = async (screens: LedScreen[], diagram = false) => {
  const p = { ...emptyProject(), ledProject: { screens } };
  p.power = { boards: [newBoard('b63', 1)], pins: {} };
  void diagram;
  return (await PDFDocument.load(await buildPdf(p, cat, analyzeProject(p, cat)))).getPageCount();
};

test('PDF: sem ecrãs LED não há folhas de canvas nem de sinal', async () => {
  const none = await pages([]);
  const one = await pages([screen('E1', 'none')]);
  // canvas + sinal + corrente + diagrama de sinal (gerado sozinho) + diagrama de power
  assert.ok(one >= none + 5, `${none} → ${one}`);
});

test('PDF: o ecrã com backup acrescenta o mesmo número de folhas que sem backup (as caixas vão na folha de sinal)', async () => {
  assert.equal(await pages([screen('E1', 'ports')]), await pages([screen('E1', 'none')]));
  assert.equal(await pages([screen('E1', 'processor')]), await pages([screen('E1', 'none')]));
});

test('PDF: um ecrã a mais só traz a folha de canvas para criativos (formato final); o sinal e a corrente ficam numa folha cada', async () => {
  assert.equal(await pages([screen('E1', 'none'), screen('E2', 'none')]), (await pages([screen('E1', 'none')])) + 1);
});

test('PDF: peças triangulares, um ecrã de uma só peça e um ecrã vazio não rebentam', async () => {
  const tri = screen('T', 'ports');
  tri.pieces.push(newPiece('yestech-mg12-26', 3000, 0));
  const one = newScreen('Um');
  one.pieces.push(newPiece('yestech-mg10-19', 0, 0));
  one.wiring = { processor: 'novastar-mctrl4k' };
  assert.ok((await pages([tri, one, newScreen('vazio')])) > 6);
});

test('PDF: o espaço entre ecrãs acrescenta a folha do canvas para criativos com offsets', async () => {
  const a = screen('A', 'none'), b = screen('B', 'none'), c = screen('C', 'none');
  c.gapMm = 1000;
  assert.equal(await pages([a, c]), (await pages([a, b])) + 1);
});

test('PDF: uma só folha de sinal e uma só de corrente para todos os ecrãs, o sinal primeiro', async () => {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const titles: string[] = [];
  const p = { ...emptyProject(), ledProject: { screens: [screen('Esq', 'none'), screen('Cen', 'none'), screen('Dir', 'none')] } };
  p.power = { boards: [newBoard('b63', 1)], pins: {} };
  drawLedProjectSheets((t) => { titles.push(t); return new Sheet(doc.addPage([1190, 842]), font, bold, t, '—'); }, p, cat, analyzeProject(p, cat).power);
  const sig = titles.flatMap((t, i) => (t.endsWith('— sinal') ? [i] : [])), cur = titles.flatMap((t, i) => (t.endsWith('— corrente') ? [i] : []));
  assert.equal(sig.length, 1, titles.join(' | '));
  assert.equal(cur.length, 1, titles.join(' | '));
  assert.ok(sig[0] < cur[0], titles.join(' | '));
});
