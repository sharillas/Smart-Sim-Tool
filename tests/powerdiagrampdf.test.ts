import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { LedScreen, newPiece, newScreen, setSpecialPieces } from '../src/core/ledproject';
import { screenCircuits } from '../src/core/ledpower';
import { analyzeProject } from '../src/core/report';
import { analyzeScreen } from '../src/core/ledsignal';
import { cabinetList } from '../src/core/ledproject';
import { newBoard, powerPlan } from '../src/core/power';
import { PDFDocument } from 'pdf-lib';
import { buildPdf } from '../src/pdf/sheet';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
setSpecialPieces(piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8'))));
const MG = 'yestech-mg10-19', CTRL = 'novastar-mctrl4k';

const screen = (name: string, cols: number, rows: number): LedScreen => {
  const s = newScreen(name);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) s.pieces.push(newPiece(MG, i * 500, j * 500));
  s.wiring = { processor: CTRL };
  return s;
};
const mk = (screens: LedScreen[], boards = 1) => {
  const p = { ...emptyProject(), ledProject: { screens } };
  p.power = { boards: Array.from({ length: boards }, (_, i) => newBoard('b63', i + 1)), pins: {} };
  return p;
};

test('PDF: com ecrãs e quadros o PDF gera-se (incluindo a folha do diagrama de power)', async () => {
  const doc = async (q: ReturnType<typeof mk>) => PDFDocument.load(await buildPdf(q, cat, analyzeProject(q, cat)));
  const a = await doc(mk([screen('Ecrã 1', 8, 4)], 2));
  assert.ok(a.getPageCount() > 1);
});
