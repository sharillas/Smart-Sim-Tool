import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject, parseProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import {
  CabinetDef, LedScreen, boxesOverlap, cabinetList, duplicateScreen, ledProjectOf, newPiece, newScreen, pieceBox, screenSummary,
  screenTotals, setSpecialPieces, snapMm,
} from '../src/core/ledproject';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const special = piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8')));
const cabs = cabinetList(emptyProject(), cat, special);
const MG = 'yestech-mg10-19';
const grid = (id: string, cols: number, rows: number, w = 500, h = 500): LedScreen => {
  const s = newScreen('t');
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) s.pieces.push(newPiece(id, i * w, j * h));
  return s;
};
const floorCab: CabinetDef = {
  id: 'chao', brand: 'T', model: 'chão', kind: 'rect', category: 'floor', w: 500, h: 500, d: 70, res: [128, 128], pitch: 3.9, kg: 6, power: { max: 100, avg: 40 },
};

test('LED Project: projeto antigo (sem ledProject) abre e o campo sobrevive a guardar e abrir', () => {
  const p = emptyProject();
  assert.deepEqual(ledProjectOf(p), { screens: [], customCabinets: [], canvas: { gap: 0 } });
  const old = parseProject(JSON.stringify(p));
  assert.equal(old.ledProject, undefined);
  p.ledProject = { screens: [grid(MG, 2, 1)] };
  const back = ledProjectOf(parseProject(JSON.stringify(p)));
  assert.equal(back.screens[0].pieces.length, 2);
  assert.notEqual(back.screens[0], p.ledProject.screens![0], 'devolve uma cópia');
});

test('LED Project: cabinet da BD vira CabinetDef (MG10 1.9: 500 × 500, 256 px, 6,6 kg, 140 / 47,5 W)', () => {
  const c = cabs.find((x) => x.id === MG)!;
  assert.equal(c.kind, 'rect');
  assert.equal(c.category, 'wall');
  assert.deepEqual([c.w, c.h, c.res, c.kg, c.power], [500, 500, [256, 256], 6.6, { max: 140, avg: 47.5 }]);
});

test('LED Project: totais de 4 × 2 cabinets MG10 1.9', () => {
  const t = screenTotals(grid(MG, 4, 2), cabs);
  assert.deepEqual(
    [t.pieces, t.missing, t.widthMm, t.heightMm, t.resX, t.resY, t.areaM2, t.kg, t.powerMaxW, t.powerAvgW],
    [8, 0, 2000, 1000, 1024, 512, 2, 52.8, 1120, 380],
  );
  assert.deepEqual(t.byCabinet, [{ id: MG, count: 8 }]);
  assert.deepEqual(t.overlaps, []);
  assert.deepEqual(t.warnings, []);
  assert.equal(t.mixedPitch, false);
});

test('LED Project: caixa da peça roda com 90° e só a sobreposição estrita conta', () => {
  const rect = cabs.find((x) => x.id === 'yestech-mu-19-1000') ?? { ...cabs.find((x) => x.id === MG)!, w: 250, h: 500 };
  const pc = newPiece(rect.id, 0, 0);
  const wide = { ...rect, w: 250, h: 500 };
  assert.deepEqual(pieceBox({ ...pc, rot: 90 }, wide), { x: 0, y: 0, w: 500, h: 250 });
  assert.equal(boxesOverlap({ x: 0, y: 0, w: 500, h: 500 }, { x: 250, y: 0, w: 500, h: 500 }), true);
  assert.equal(boxesOverlap({ x: 0, y: 0, w: 500, h: 500 }, { x: 500, y: 0, w: 500, h: 500 }), false, 'encostar é permitido');
  const s = newScreen('t');
  s.pieces.push(newPiece(MG, 0, 0), newPiece(MG, 250, 0));
  const t = screenTotals(s, cabs);
  assert.deepEqual(t.overlaps, [[s.pieces[0].id, s.pieces[1].id]]);
  assert.ok(t.warnings.some((w) => w.includes('sobrepost')));
});

test('LED Project: cabinet em falta não entra nos totais, não lança e avisa', () => {
  const s = grid(MG, 1, 1);
  s.pieces.push(newPiece('nao-existe', 500, 0));
  const t = screenTotals(s, cabs);
  assert.equal(t.missing, 1);
  assert.equal(t.pieces, 1);
  assert.equal(t.widthMm, 500);
  assert.ok(t.warnings.some((w) => w.includes('em falta')));
});

test('LED Project: ecrã vazio dá zeros, sem NaN', () => {
  const t = screenTotals(newScreen('vazio'), cabs);
  for (const v of [t.pieces, t.missing, t.widthMm, t.heightMm, t.resX, t.resY, t.areaM2, t.kg, t.powerMaxW, t.powerAvgW]) {
    assert.equal(v, 0);
    assert.ok(Number.isFinite(v));
  }
  assert.deepEqual(t.warnings, []);
});

test('LED Project: avisos de passos diferentes e de chão misturado com parede', () => {
  const s = newScreen('t');
  s.pieces.push(newPiece(MG, 0, 0), newPiece('yestech-mg10-26', 500, 0));
  const mixed = screenTotals(s, cabs);
  assert.ok(mixed.warnings.some((w) => w.includes('passos')));
  assert.equal(mixed.mixedPitch, true, 'a resolução em píxeis não faz sentido com passos diferentes');
  const m = newScreen('t');
  m.pieces.push(newPiece('yestech-mg9-39', 0, 0), newPiece('chao', 500, 0));
  assert.ok(screenTotals(m, [...cabs, floorCab]).warnings.some((w) => w.includes('chão')));
});

test('LED Project: cabinets genéricos entram na lista e o último id ganha; snap em mm', () => {
  const p = emptyProject();
  p.ledProject = { customCabinets: [{ ...floorCab, id: MG, model: 'meu' }] };
  assert.equal(cabinetList(p, cat).find((c) => c.id === MG)!.model, 'meu');
  assert.equal(snapMm(124, 50), 100);
  assert.equal(snapMm(126, 50), 150);
});

test('LED Project: ledProjectOf descarta lixo sem lançar', () => {
  const p = emptyProject();
  p.ledProject = { screens: [{ id: 'a', name: 'A', pieces: [{ id: 'p', cabinet: MG, x: 0, y: 0, rot: 0, mirror: false }, { id: 'q' } as never] }, 7 as never], canvas: { gap: -3 } };
  const lp = ledProjectOf(p);
  assert.equal(lp.screens.length, 1);
  assert.equal(lp.screens[0].pieces.length, 1);
  assert.equal(lp.canvas.gap, 0);
});

test('LED Project: dois triângulos complementares formam um quadrado sem aviso de sobreposição', () => {
  const s = newScreen('t');
  s.pieces.push(newPiece('yestech-mg12-26', 0, 0), { ...newPiece('yestech-mg12-26', 0, 0), rot: 180 });
  const t = screenTotals(s, cabs);
  assert.deepEqual(t.overlaps, []);
  assert.deepEqual([t.pieces, t.areaM2, t.widthMm, t.heightMm, t.resX, t.resY, t.kg, t.powerMaxW, t.powerAvgW], [2, 0.25, 500, 500, 192, 192, 8.4, 130, 45]);
  assert.deepEqual(t.warnings.filter((w) => w.includes('sobrepost')), []);
});

test('LED Project: um cabinet retangular por cima de um triângulo sobrepõe; o quarto de círculo cabe na caixa', () => {
  const s = newScreen('t');
  s.pieces.push(newPiece('yestech-mg12-26', 0, 0), newPiece('yestech-mg10-26', 0, 0));
  assert.equal(screenTotals(s, cabs).overlaps.length, 1);
  const q = newScreen('q');
  q.pieces.push(newPiece('yestech-mg13-39', 0, 0));
  const tq = screenTotals(q, cabs);
  assert.deepEqual([tq.widthMm, tq.heightMm, tq.resX, tq.resY], [500, 500, 128, 128]);
  assert.equal(tq.areaM2, 0.1963);
});

test('LED Project: pattern e patternOn do ecrã são normalizados, copiados e opcionais', () => {
  const p = emptyProject();
  const s = grid(MG, 2, 1);
  p.ledProject = { screens: [s] };
  assert.equal('pattern' in ledProjectOf(p).screens[0], false, 'sem pattern não ganha o campo');
  assert.equal('patternOn' in ledProjectOf(p).screens[0], false);
  s.pattern = { mode: 'bars', colors: ['#fff'] };
  s.patternOn = true;
  const o = ledProjectOf(p).screens[0];
  assert.equal(o.pattern!.mode, 'bars');
  assert.equal(o.pattern!.colors!.length, 2, 'cores a menos voltam às de omissão');
  assert.equal(o.pattern!.guides!.border, true, 'guias completadas');
  assert.equal(o.patternOn, true);
  s.patternOn = false;
  assert.equal('patternOn' in ledProjectOf(p).screens[0], false, 'só fica quando é true');
  s.patternOn = true;
  const d = duplicateScreen(s, 'cópia');
  assert.equal(d.patternOn, true);
  assert.equal(d.pattern!.mode, 'bars');
  assert.notEqual(d.pattern, s.pattern);
});

test('LED Project: peças especiais registadas entram em cabinetList sem 3.º argumento', () => {
  setSpecialPieces([]);
  assert.equal(cabinetList(emptyProject(), cat).some((c) => c.id === 'yestech-mg12-26'), false);
  setSpecialPieces(special);
  try {
    assert.equal(cabinetList(emptyProject(), cat).some((c) => c.id === 'yestech-mg12-26'), true);
  } finally { setSpecialPieces([]); }
});

test('LED Project: screenSummary conta os cabinets por ordem e diz «sem peças» no vazio', () => {
  const s = newScreen('x');
  s.pieces.push(newPiece(MG, 0, 0), newPiece(MG, 500, 0), newPiece('yestech-mg12-26', 1000, 0));
  assert.equal(screenSummary(s, cabs), 'MG10 1.9 × 2 · MG12 2.6 (triângulo) × 1');
  assert.equal(screenSummary(newScreen('v'), cabs), 'sem peças');
  s.pieces.push(newPiece('nao-existe', 0, 500));
  assert.match(screenSummary(s, cabs), /nao-existe × 1$/);
});
