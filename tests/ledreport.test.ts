import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, defaultWiring, emptyProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { LedScreen, newPiece, newScreen, setSpecialPieces } from '../src/core/ledproject';
import { newBoard } from '../src/core/power';
import { analyzeProject } from '../src/core/report';
import { sendScreen } from '../src/core/ledsend';
// Estes testes fixam números de corrente a cos φ = 1; o cos φ tem testes próprios em powerfactor.test.ts.
const plainProject = () => { const p = emptyProject(); p.settings.powerFactor = 1; return p; };

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
setSpecialPieces(piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8'))));

const screen = (wiring: LedScreen['wiring']): LedScreen => {
  const s = newScreen('Ecrã 1');
  for (let j = 0; j < 4; j++) for (let i = 0; i < 8; i++) s.pieces.push(newPiece('yestech-mg10-19', i * 500, j * 500));
  s.wiring = wiring;
  return s;
};
const withScreens = (screens: LedScreen[], boards: string[] = []) => {
  const p = { ...plainProject(), ledProject: { screens } };
  p.power = { boards: boards.map((t, i) => newBoard(t, i + 1)), pins: {} };
  return p;
};
const wall3d: LedWallItem = {
  id: 'W', type: 'ledwall', name: 'W', panel: 'traulux-trent-26-reto', cols: 8, rows: 6, curveDeg: 0, brightnessPct: 100, pos: [0, 1.5, 0], rot: [0, 0, 0],
  wiring: { ...defaultWiring(), processor: 'novastar-mctrl-r5', backup: 'processor' },
};

test('Material: controladoras principal e backup vêm dos ecrãs do LED Project', () => {
  const a = analyzeProject(withScreens([screen({ processor: 'novastar-mctrl4k', backup: 'processor' })]), cat);
  const ctrl = a.bom.find((b) => b.model === 'MCTRL4K');
  assert.ok(ctrl && ctrl.qty >= 2, 'principal + backup');
});

test('Material: os ledwalls da cena 3D já não pedem controladoras nem circuitos', () => {
  const p = { ...plainProject(), items: [wall3d] };
  const a = analyzeProject(p, cat);
  assert.ok(!a.bom.some((b) => b.model === 'MCTRL R5'));
  assert.equal(a.power.circuits.length, 0);
  assert.equal('wiring' in a, false);
});

test('Material: quadros do stock, cabos Socapex e CE vêm do plano de power dos ecrãs', () => {
  const a = analyzeProject(withScreens([screen({ processor: 'novastar-mctrl4k' })], ['b125']), cat);
  assert.ok(a.bom.some((l) => l.kind === 'Quadro elétrico' && /125 A/.test(l.model)));
  assert.ok(a.bom.some((l) => /Socapex/.test(l.model)));
  assert.ok(a.power.circuits.length >= 2 && a.power.circuits.every((c) => c.slot));
});

test('Avisos: mais quadros do que há em stock', () => {
  const a = analyzeProject(withScreens([screen({ processor: 'novastar-mctrl4k' })], ['b63', 'b63']), cat);
  assert.ok(a.warnings.some((w) => w.item === 'Stock' && /Quadro 63 A: 2 no projeto e 1 em stock/.test(w.text)));
  const ok = analyzeProject(withScreens([screen({ processor: 'novastar-mctrl4k' })], ['b63', 'b32']), cat);
  assert.ok(!ok.warnings.some((w) => /Quadro/.test(w.text) && w.item === 'Stock'));
});

test('Avisos: os avisos de sinal e de corrente de cada ecrã entram no relatório', () => {
  const s = screen({ processor: 'novastar-mctrl4k', dataMode: 'manual', data: [['inexistente']] });
  const a = analyzeProject(withScreens([s]), cat);
  assert.ok(a.warnings.some((w) => w.item === 'Ecrã 1'));
});

test('Material: os tiles dos ecrãs do LED Project entram na lista (Painel LED, por modelo)', () => {
  const a = analyzeProject(withScreens([screen({ processor: 'novastar-mctrl4k' }), screen({ processor: 'novastar-mctrl4k' })]), cat);
  const t = a.bom.find((b) => b.kind === 'Painel LED' && /MG10/.test(b.model));
  assert.ok(t, 'linha de tiles');
  assert.equal(t!.qty, 64);
});

test('Material: só os quadros em uso entram na lista de material', () => {
  const a = analyzeProject(withScreens([screen({ processor: 'novastar-mctrl4k' })], ['b32', 'b125', 'b63']), cat);
  const used = a.power.boards.filter((b) => b.used > 0).length;
  assert.ok(used >= 1 && used < 3, `quadros em uso ${used}`);
  assert.equal(a.bom.filter((l) => l.kind === 'Quadro elétrico').reduce((t, l) => t + l.qty, 0), used);
});

test('Resumo: potência, corrente, tiles, área e peso incluem os ecrãs do LED Project', () => {
  const a = analyzeProject(withScreens([screen({ processor: 'novastar-mctrl4k' })], ['b125']), cat);
  const w = a.power.circuits.reduce((t, c) => t + c.watts, 0);
  assert.ok(w > 0 && a.totals.powerMaxW >= w, `${a.totals.powerMaxW} vs ${w}`);
  assert.ok(Math.abs(a.totals.currentA - a.totals.powerMaxW / 230) < 1e-9);
  assert.equal(a.totals.ledPanels, 32);
  assert.ok(a.totals.ledAreaM2 > 7 && a.totals.weightKg > 100);
});

test('Enviado para o 3D: os tiles, a potência e o peso contam-se uma vez, pelo LED Project', () => {
  const p = withScreens([screen({ processor: 'novastar-mctrl4k' })], ['b125']);
  const antes = analyzeProject(p, cat);
  assert.ok(sendScreen(p, cat, p.ledProject!.screens[0].id).ok);
  const depois = analyzeProject(p, cat);
  assert.equal(depois.totals.ledPanels, 32);
  assert.equal(depois.bom.find((b) => b.kind === 'Painel LED')!.qty, 32);
  assert.equal(depois.totals.powerMaxW, antes.totals.powerMaxW);
  assert.equal(depois.totals.ledAreaM2, antes.totals.ledAreaM2);
  assert.equal(depois.totals.weightKg, antes.totals.weightKg);
});

test('Enviado para o 3D: a estrutura (stack) do ledwall entra na lista de material', () => {
  const p = withScreens([screen({ processor: 'novastar-mctrl4k' })], ['b125']);
  sendScreen(p, cat, p.ledProject!.screens[0].id);
  const w = p.items.find((i): i is LedWallItem => i.type === 'ledwall')!;
  w.rig = { mode: 'stack' };
  const a = analyzeProject(p, cat);
  assert.ok(a.bom.some((b) => b.kind === 'Estrutura LED'), 'linhas de estrutura');
  assert.equal(a.bom.find((b) => b.kind === 'Painel LED')!.qty, 32);
});

test('Enviado para o 3D: se o ecrã de origem foi apagado, o ledwall volta a contar pelos seus próprios totais', () => {
  const p = withScreens([screen({ processor: 'novastar-mctrl4k' })], ['b125']);
  sendScreen(p, cat, p.ledProject!.screens[0].id);
  p.ledProject = { screens: [] };
  const a = analyzeProject(p, cat);
  assert.equal(a.totals.ledPanels, 32);
  assert.ok(a.totals.powerMaxW > 0 && a.bom.some((b) => b.kind === 'Painel LED' && b.qty === 32));
});
