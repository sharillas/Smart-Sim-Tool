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
import { PHEAD, PROW, PowerNode, buildPowerGraph } from '../src/core/powerdiagram';
const artBlockOf = (n: PowerNode): number => (n.art ? n.art.h + 12 : 0);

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

test('os circuitos CE de um ecrã do LED Project saem com a corrente certa', () => {
  const s = screen('Ecrã 1', 8, 4), p = mk([s]);
  const an = analyzeScreen(s, cabinetList(p, cat), cat, p.settings);
  const cs = screenCircuits(p, cat);
  assert.equal(cs.length, an.power.filter((c) => c.pieces.length).length);
  assert.deepEqual(cs.map((c) => c.index), cs.map((_, i) => i));
  assert.equal(cs[0].wallName, 'Ecrã 1', 'o nome do utilizador mantém-se nos circuitos; as folhas dão-lhe o nome por posição');
  assert.equal(cs[0].key, `${s.id}:0`);
  assert.equal(cs.reduce((t, c) => t + c.watts, 0), an.power.reduce((t, c) => t + c.watts, 0));
});

test('árvore de power: Rede → Quadro → Socapex (polvo de 6 canais) → circuito', () => {
  const s = screen('Ecrã 1', 8, 4), p = mk([s]);
  const g = buildPowerGraph(p, cat, analyzeProject(p, cat));
  const mains = g.nodes.find((n) => n.kind === 'mains')!, board = g.nodes.find((n) => n.kind === 'board')!;
  const soca = g.nodes.find((n) => n.kind === 'soca')!, circ = g.nodes.filter((n) => n.kind === 'circuit');
  assert.ok(mains && board && soca && circ.length >= 2);
  assert.match(circ[0].title, /^Screen · CE1$/, 'com um só ecrã chama-se Screen, como nas outras folhas');
  assert.ok(g.links.some((l) => l.from === mains.id && l.to === board.id), 'rede liga ao quadro');
  assert.ok(g.links.some((l) => l.from === board.id && l.to === soca.id), 'quadro liga ao Socapex');
  assert.deepEqual(soca.channels!.map((c) => c.label), ['L1-CH1', 'L1-CH2', 'L2-CH3', 'L2-CH4', 'L3-CH5', 'L3-CH6']);
  for (const c of circ) {
    const l = g.links.find((x) => x.to === c.id)!;
    assert.equal(l.from, soca.id, 'o circuito sai do polvo');
    assert.equal(l.label, 'cabo CE');
  }
  assert.ok(soca.channels!.filter((c) => c.circuit).length >= 2, 'canais usados dizem o circuito');
  assert.ok(board.bars && board.bars.length === 3, 'uma barra por fase');
  assert.ok(mains.x < board.x && board.x < soca.x && soca.x < circ[0].x, 'colunas da esquerda para a direita');
});

test('árvore de power: as ligações do mesmo quadro não se sobrepõem e saem de canais diferentes', () => {
  const s = screen('Ecrã 1', 8, 4), p = mk([s]);
  const g = buildPowerGraph(p, cat, analyzeProject(p, cat));
  const soca = g.nodes.find((n) => n.kind === 'soca')!;
  const out = g.links.filter((l) => l.from === soca.id);
  assert.equal(new Set(out.map((l) => l.y1)).size, out.length, 'cada canal tem a sua linha');
  const board = g.nodes.find((n) => n.kind === 'board')!;
  const fromBoard = g.links.filter((l) => l.from === board.id);
  assert.equal(new Set(fromBoard.map((l) => l.mx)).size, fromBoard.length, 'troços verticais escalonados');
});

test('árvore de power: as ligações da mesma origem não se cruzam (o troço comum não se sobrepõe)', () => {
  const p = mk([screen('Ecrã 1', 16, 8), screen('Ecrã 2', 10, 6)], 2);
  const g = buildPowerGraph(p, cat, analyzeProject(p, cat));
  const bySrc = new Map<string, typeof g.links>();
  for (const l of g.links) bySrc.set(l.from, [...(bySrc.get(l.from) ?? []), l]);
  let checked = 0;
  for (const group of bySrc.values()) for (const A of group) for (const B of group) {
    if (A === B) continue;
    // O troço horizontal inicial de B (y1 de B, de x1 até mx) não pode atravessar o troço vertical de A.
    const lo = Math.min(A.y1, A.y2), hi = Math.max(A.y1, A.y2);
    const crosses = A.mx > B.x1 && A.mx < B.mx && B.y1 > lo && B.y1 < hi;
    assert.equal(crosses, false, `${A.id} cruza ${B.id}`);
    checked++;
  }
  assert.ok(checked > 20, 'há ligações a comparar');
});

test('árvore de power: CE e Schuko ligam direto do quadro ao circuito', () => {
  const s = screen('Ecrã 1', 8, 4), p = mk([s], 0);
  p.power = { boards: [newBoard('b32', 1)], pins: {} };
  const g = buildPowerGraph(p, cat, analyzeProject(p, cat));
  const board = g.nodes.find((n) => n.kind === 'board')!;
  assert.equal(g.nodes.some((n) => n.kind === 'soca'), false);
  for (const c of g.nodes.filter((n) => n.kind === 'circuit')) {
    const l = g.links.find((x) => x.to === c.id)!;
    assert.equal(l.from, board.id);
    assert.match(l.label, /^CE \d+ · L[123]$/);
  }
});

test('árvore de power: sem quadros os circuitos ligam à Rede com aviso', () => {
  const s = screen('Ecrã 1', 8, 4), p = mk([s], 0);
  const g = buildPowerGraph(p, cat, analyzeProject(p, cat));
  const mains = g.nodes.find((n) => n.kind === 'mains')!;
  const circ = g.nodes.filter((n) => n.kind === 'circuit');
  assert.ok(circ.length >= 2);
  assert.ok(circ.every((c) => g.links.some((l) => l.from === mains.id && l.to === c.id)));
  assert.equal(g.nodes.some((n) => n.kind === 'board'), false);
  assert.ok(g.warnings.some((w) => /sem quadro/i.test(w)));
  assert.ok(!mains.lines.some((l) => /por fase/.test(l)));
});

test('árvore de power: o equipamento (controladoras) aparece com W e A e soma na Rede', () => {
  const s = screen('Ecrã 1', 8, 4), p = mk([s]);
  const g = buildPowerGraph(p, cat, analyzeProject(p, cat));
  const eq = g.nodes.find((n) => n.kind === 'equip')!;
  assert.ok(eq, 'nó de equipamento');
  assert.ok(eq.rows!.some((r) => /MCTRL4K/i.test(r.label) && r.watts > 0));
  const mains = g.nodes.find((n) => n.kind === 'mains')!;
  const ledW = g.nodes.filter((n) => n.kind === 'circuit').reduce((t, n) => t + (n.watts ?? 0), 0);
  const eqW = eq.rows!.reduce((t, r) => t + r.watts, 0);
  assert.ok(Math.abs(g.totalW - (ledW + eqW)) < 1e-6);
  assert.equal(mains.watts, g.totalW);
  assert.ok(g.links.some((l) => l.from === mains.id && l.to === eq.id));
});

test('árvore de power: projeto vazio dá só a Rede a zero, sem nós soltos nem erros', () => {
  const p = emptyProject();
  const g = buildPowerGraph(p, cat, analyzeProject(p, cat));
  assert.equal(g.nodes.length, 1);
  assert.equal(g.nodes[0].kind, 'mains');
  assert.equal(g.totalW, 0);
});

test('árvore de power: cada ecrã aparece construído (cabinets pintados por circuito CE) e cada circuito liga à sua linha', () => {
  const a = screen('Esquerda', 6, 4), b = screen('Direita', 8, 4), p = mk([a, b], 1);
  const g = buildPowerGraph(p, cat, analyzeProject(p, cat));
  const scr = g.nodes.filter((n) => n.kind === 'screen').sort((u, v) => u.y - v.y), circ = g.nodes.filter((n) => n.kind === 'circuit');
  assert.deepEqual(scr.map((n) => n.title), ['Screen Left', 'Screen Right']);
  assert.deepEqual(scr.map((n) => n.art!.pieces.length), [24, 32], 'uma quadrícula por cabinet');
  assert.deepEqual(circ.map((n) => n.title).slice(0, 1), ['Screen Left · CE1']);
  for (const n of scr) {
    const mine = circ.filter((c) => c.title.startsWith(n.title + ' ·')).sort((u, v) => parseInt(u.title.split('CE')[1], 10) - parseInt(v.title.split('CE')[1], 10));
    assert.equal(n.circuits!.length, mine.length, 'uma linha por circuito');
    assert.deepEqual(n.art!.tags.map((t) => t.text), n.circuits!.map((c) => c.label), 'a etiqueta do desenho é a da linha');
    assert.deepEqual(n.art!.tags.map((t) => t.color), n.circuits!.map((c) => c.color));
    mine.forEach((c, i) => {
      const l = g.links.find((x) => x.from === c.id && x.to === n.id)!;
      assert.ok(l, `${c.title} liga ao ecrã`);
      assert.ok(Math.abs(l.y2 - (n.y + PHEAD + artBlockOf(n) + i * PROW + PROW / 2)) < 1e-6, 'chega à linha do seu circuito');
      assert.ok(c.x + c.w <= n.x, 'o ecrã fica à direita dos circuitos');
    });
  }
  for (let i = 0; i + 1 < scr.length; i++) assert.ok(scr[i + 1].y >= scr[i].y + scr[i].h, 'os ecrãs não se sobrepõem');
  assert.ok(g.width >= scr[0].x + scr[0].w, 'a largura da folha inclui os ecrãs');
});
