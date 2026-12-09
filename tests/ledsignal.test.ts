import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { Corner, emptyProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { CabinetDef, LedScreen, Piece, cabinetList, newScreen, pieceBox } from '../src/core/ledproject';
import type { ScreenWiring } from '../src/core/ledwiring';
import { SigItem, analyzeScreen, autoPieceChains, boxesAdjacent, chainPath } from '../src/core/ledsignal';
import { autoChains } from '../src/core/wiring';
// Estes testes fixam números de corrente a cos φ = 1; o cos φ tem testes próprios em powerfactor.test.ts.
const plainProject = () => { const p = emptyProject(); p.settings.powerFactor = 1; return p; };

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const special = piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8')));
const cabs: CabinetDef[] = cabinetList(plainProject(), cat, special);
const byId = new Map(cabs.map((c) => [c.id, c]));
const settings = plainProject().settings;

const MG = 'yestech-mg10-19';
const piece = (id: string, cabinet: string, x: number, y: number, rot: Piece['rot'] = 0): Piece => ({ id, cabinet, x, y, rot, mirror: false });
const item = (pc: Piece): SigItem => { const cab = byId.get(pc.cabinet)!; return { pc, cab, box: pieceBox(pc, cab) }; };
/** Grelha cols × rows de MG10 1.9 com ids = índice do tile (linha × cols + coluna, linha 0 em baixo). */
const gridItems = (cols: number, rows: number): SigItem[] => {
  const out: SigItem[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push(item(piece(String(r * cols + c), MG, c * 500, r * 500)));
  return out;
};

test('cadeias automáticas: em grelha regular são iguais às do 3D (autoChains), nos 4 cantos e nas 2 direções', () => {
  for (const start of ['bl', 'br', 'tl', 'tr'] as Corner[])
    for (const dir of ['v', 'h'] as const)
      for (const cap of [5, 12]) {
        const mine = autoPieceChains(gridItems(4, 3), start, dir, (c) => c.length <= cap);
        const theirs = autoChains(4, 3, start, dir, cap).map((c) => c.map(String));
        assert.deepEqual(mine, theirs, `${start} ${dir} ${cap}`);
      }
});

test('cadeias automáticas: triângulos complementares ficam na mesma faixa e a segunda faixa vem invertida', () => {
  const tri = 'yestech-mg12-26';
  const items = [
    item(piece('a', tri, 0, 0)), item(piece('b', tri, 0, 0, 180)),
    item(piece('c', tri, 500, 0)), item(piece('d', tri, 500, 0, 180)),
  ];
  assert.deepEqual(autoPieceChains(items, 'bl', 'v', (c) => c.length <= 4), [['a', 'b', 'd', 'c']]);
});

test('cadeias automáticas: uma peça desalinhada que sobrepõe o intervalo da faixa junta-se a ela', () => {
  const items = [item(piece('a', MG, 0, 0)), item(piece('b', MG, 400, 600))];
  assert.deepEqual(autoPieceChains(items, 'bl', 'v', (c) => c.length <= 4), [['a', 'b']]);
});

test('cadeias automáticas: uma coluna que nunca cabe parte-se em troços sem inverter', () => {
  const col = Array.from({ length: 6 }, (_, i) => item(piece(String(i), MG, 0, i * 500)));
  assert.deepEqual(autoPieceChains(col, 'bl', 'v', (c) => c.length <= 4), [['0', '1', '2', '3'], ['4', '5']]);
});

test('cadeias automáticas: sem peças não há cadeias', () => {
  assert.deepEqual(autoPieceChains([], 'bl', 'v', () => true), []);
});

const CTRL = 'novastar-mctrl4k';
const screenOf = (cols: number, rows: number, cabinet = MG, wiring: Partial<ScreenWiring> = { processor: CTRL }): LedScreen => {
  const s = newScreen('t');
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) s.pieces.push(piece(`p${r * cols + c}`, cabinet, c * 500, r * 500));
  s.wiring = wiring;
  return s;
};
const analyse = (s: LedScreen) => analyzeScreen(s, cabs, cat, settings);

test('sinal: 8 × 4 MG10 1.9 numa MCTRL4K → 4 portas de 8 peças, 524 288 px cada, uma controladora', () => {
  const a = analyse(screenOf(8, 4));
  assert.equal(a.data.length, 4);
  assert.ok(a.data.every((c) => c.pieces.length === 8 && c.load === 524_288 && c.sumPx === 524_288 && c.jumps === 0));
  assert.equal(a.pxPerPort, 650_000);
  assert.equal(a.processorsNeeded, 1);
  assert.deepEqual([a.units[0].w, a.units[0].h, a.totalPixels], [2048, 1024, 2_097_152]);
  assert.deepEqual(a.warnings, []);
});

test('sinal: com 10 bit a capacidade desce para 320 000 px e as cadeias passam a 8', () => {
  const a = analyse(screenOf(8, 4, MG, { processor: CTRL, bitDepth: 10 }));
  assert.equal(a.pxPerPort, 320_000);
  assert.equal(a.data.length, 8);
});

test('sinal: sem controladora usa 650 000 px por porta e avisa', () => {
  const a = analyse(screenOf(8, 4, MG, {}));
  assert.equal(a.pxPerPort, 650_000);
  assert.ok(a.warnings.some((w) => w.includes('Sem controladora')));
});

test('sinal: cadeia manual com tudo numa porta passa a capacidade e avisa a porta 1', () => {
  const s = screenOf(8, 4, MG, { processor: CTRL, dataMode: 'manual' });
  s.wiring!.data = [s.pieces.map((p) => p.id)];
  const a = analyse(s);
  assert.equal(a.data.length, 1);
  assert.ok(a.data[0].usage > 1);
  assert.ok(a.warnings.some((w) => w.includes('Porta 1')));
});

test('sinal: dois triângulos complementares pesam o retângulo (36 864 px), não a soma (73 728)', () => {
  const s = newScreen('t');
  s.pieces = [piece('a', 'yestech-mg12-26', 0, 0), piece('b', 'yestech-mg12-26', 0, 0, 180)];
  s.wiring = { processor: CTRL };
  const a = analyse(s);
  assert.equal(a.data.length, 1);
  assert.deepEqual([a.data[0].load, a.data[0].sumPx], [36_864, 73_728]);
});

test('sinal: 20 × 4 numa MCTRL R5 (8 portas) parte-se em 2 regiões iguais de 2560 × 1024, uma por controladora', () => {
  const a = analyse(screenOf(20, 4, MG, { processor: 'novastar-mctrl-r5' }));
  assert.equal(a.processorsNeeded, 2);
  assert.deepEqual(a.units.map((u) => [u.x, u.y, u.w, u.h, u.pieces]), [[0, 0, 2560, 1024, 40], [2560, 0, 2560, 1024, 40]]);
  assert.deepEqual(a.units.map((u) => u.chains), [[0, 1, 2, 3, 4], [8, 9, 10, 11, 12]]);
  assert.equal(a.data.length, 13, 'a 2.ª controladora começa na porta 9');
  assert.ok(a.data.slice(5, 8).every((c) => !c.pieces.length));
  assert.ok(!a.warnings.some((w) => w.toLowerCase().includes('largura')));
  assert.ok(a.warnings.some((w) => w.includes('2 controladoras')));
});

test('sinal: nenhuma região passa 4096 × 2160 (40 × 4 → 3 regiões; 4 × 20 → 3 regiões ≤ 2160 de altura)', () => {
  const wide = analyse(screenOf(40, 4));
  assert.equal(wide.units.length, 3);
  assert.ok(wide.units.every((u) => u.w <= 4096 && u.h <= 2160));
  assert.equal(wide.units.reduce((n, u) => n + u.pieces, 0), 160);
  const tall = analyse(screenOf(4, 20));
  assert.ok(tall.units.every((u) => u.w <= 4096 && u.h <= 2160));
  assert.equal(tall.units.length, 3);
});

test('sinal: primeiro o mínimo de portas à capacidade máxima, depois a carga reequilibra — 12 × 1 dá 6 + 6, não 9 + 3', () => {
  const a = analyse(screenOf(12, 1));
  assert.deepEqual(a.data.map((c) => c.pieces.length), [6, 6]);
  assert.ok(a.data.every((c) => c.usage <= 1));
});

test('sinal: colunas inteiras não se partem — 5 × 4 dá 8 + 8 + 4 peças', () => {
  const a = analyse(screenOf(5, 4));
  assert.deepEqual(a.data.map((c) => c.pieces.length), [8, 8, 4]);
});

const usedChains = (a: { data: { pieces: string[] }[] }): number => a.data.filter((c) => c.pieces.length).length;

test('sinal: direção automática — 8 × 4 fica vertical; 3 × 12 passa a horizontal porque gasta menos portas', () => {
  const v = analyse(screenOf(8, 4));
  assert.equal(v.dataDir, 'v');
  const tall = analyse(screenOf(3, 12));
  assert.equal(tall.dataDir, 'h');
  assert.equal(usedChains(tall), 4);
  assert.equal(usedChains(analyse(screenOf(3, 12, MG, { processor: CTRL, dataDir: 'v' }))), 6);
  assert.equal(analyse(screenOf(3, 12, MG, { processor: CTRL, dataDir: 'v' })).dataDir, 'v');
});

test('sinal: em empate a direção fica vertical, de baixo para cima (primeira peça na linha de baixo)', () => {
  const a = analyse(screenOf(8, 4));
  assert.equal(a.dataDir, 'v');
  assert.deepEqual(a.data[0].pieces.slice(0, 4), ['p0', 'p8', 'p16', 'p24']);
});

test('sinal: a fonte omissa é 4096 × 2160; uma fonte personalizada de 1920 × 1080 parte o ecrã mais vezes', () => {
  assert.deepEqual([analyse(screenOf(8, 4)).limit.w, analyse(screenOf(8, 4)).limit.h], [4096, 2160]);
  const a = analyse(screenOf(8, 4, MG, { processor: CTRL, srcW: 1024, srcH: 1024 }));
  assert.deepEqual([a.limit.w, a.limit.h], [1024, 1024]);
  assert.equal(a.units.length, 2);
  assert.ok(a.units.every((u) => u.w <= 1024 && u.h <= 1024));
});

test('sinal: pedir 2 controladoras parte o ecrã em 2 regiões iguais', () => {
  const a = analyse(screenOf(8, 4, MG, { processor: CTRL, controllers: 2 }));
  assert.deepEqual(a.units.map((u) => [u.w, u.h]), [[1024, 1024], [1024, 1024]]);
  assert.equal(a.processorsNeeded, 2);
});

test('sinal: sem controladora também há regiões (limite da fonte), sem preencher portas', () => {
  const a = analyse(screenOf(20, 4, MG, {}));
  assert.equal(a.units.length, 2);
  assert.equal(a.data.length, 10);
  assert.equal(a.processorsNeeded, 0);
});

test('sinal: backup nas portas livres de cada controladora; o que sobra vai para uma controladora a mais', () => {
  const a = analyse(screenOf(20, 4, MG, { processor: 'novastar-mctrl-r5', backup: 'ports' }));
  assert.deepEqual(a.backup.ports, [5, 6, 7, 16, 17, -1, -1, -1, 13, 14, 15, 18, 19]);
  assert.equal(a.processorsNeeded, 3);
  assert.ok(a.warnings.some((w) => w.includes('backup')));
});

test('sinal: backup nas portas livres põe o backup da cadeia i na porta (nº de portas + i)', () => {
  assert.deepEqual(analyse(screenOf(8, 4, MG, { processor: CTRL, backup: 'ports' })).backup.ports, [4, 5, 6, 7]);
  const b = analyse(screenOf(8, 4, MG, { processor: CTRL, backup: 'processor' })).backup;
  assert.equal(b.mode, 'processor');
  assert.equal(b.processors, 1);
});

test('sinal: cabinet em falta fica fora das cadeias e avisa', () => {
  const s = screenOf(2, 1);
  s.pieces.push(piece('x', 'nao-existe', 1000, 0));
  const a = analyse(s);
  assert.equal(a.data.flatMap((c) => c.pieces).includes('x'), false);
  assert.ok(a.warnings.some((w) => w.includes('cabinet em falta')));
});

test('sinal: ecrã vazio e ecrã de uma peça não rebentam', () => {
  const e = analyse(screenOf(0, 0));
  assert.deepEqual([e.data, e.units, e.processorsNeeded, e.warnings], [[], [], 0, []]);
  const one = analyse(screenOf(1, 1));
  assert.equal(one.data.length, 1);
  assert.equal(one.data[0].load, 65_536);
});

test('sinal: passos diferentes no mesmo ecrã usam a soma, não o retângulo, e avisam', () => {
  const s = newScreen('t');
  s.pieces = [piece('a', MG, 0, 0), piece('b', 'yestech-mg10-26', 500, 0)];
  s.wiring = { processor: CTRL };
  const a = analyse(s);
  assert.equal(a.data[0].load, a.data[0].sumPx);
  assert.equal(a.data[0].sumPx, 65_536 + 36_864);
  assert.ok(a.warnings.some((w) => w.includes('Passos diferentes')));
});

test('sinal: cadeia manual ignora ids inexistentes e repetidos', () => {
  const s = screenOf(2, 1, MG, { processor: CTRL, dataMode: 'manual' });
  s.wiring!.data = [['p0', 'p0', 'fantasma', 'p1']];
  const a = analyse(s);
  assert.deepEqual(a.data[0].pieces, ['p0', 'p1']);
  assert.deepEqual(a.unassignedData, []);
});

test('sinal: peça rodada 90° conta a resolução rodada e a faixa respeita a forma', () => {
  const s = newScreen('t');
  s.pieces = [piece('a', 'yestech-mg14-26', 0, 0, 90), piece('b', 'yestech-mg14-26', 0, 250, 90)];
  s.wiring = { processor: CTRL };
  const a = analyse(s);
  assert.equal(a.data.length, 1);
  assert.deepEqual([a.resX, a.resY], [192, 192]);
});

test('power: 8 × 4 MG10 (140 W) a 230 V e 16 A (2944 W) → por colunas, 20 + 12 peças', () => {
  const a = analyse(screenOf(8, 4));
  assert.equal(a.circuitW, 2944);
  assert.deepEqual(a.power.map((c) => [c.pieces.length, c.watts]), [[20, 2800], [12, 1680]]);
  assert.ok(Math.abs(a.power[0].amps - 2800 / 230) < 1e-9);
  assert.ok(Math.abs(a.power[0].usage - 2800 / 2944) < 1e-9);
});

test('power: por linhas, 2 linhas de 8 por circuito → 16 + 16 peças, 2240 W, 9,74 A', () => {
  const a = analyse(screenOf(8, 4, MG, { processor: CTRL, powerDir: 'h' }));
  assert.deepEqual(a.power.map((c) => [c.pieces.length, c.watts]), [[16, 2240], [16, 2240]]);
  assert.ok(Math.abs(a.power[0].amps - 9.739) < 0.001);
});

test('power: disjuntor de 10 A (1840 W) → 3 circuitos', () => {
  const a = analyse(screenOf(8, 4, MG, { processor: CTRL, circuitA: 10 }));
  assert.equal(a.circuitW, 1840);
  assert.equal(a.power.length, 3);
});

test('power: cadeia manual com tudo num circuito passa a capacidade e avisa o circuito 1', () => {
  const s = screenOf(8, 4, MG, { processor: CTRL, powerMode: 'manual' });
  s.wiring!.power = [s.pieces.map((p) => p.id)];
  const a = analyse(s);
  assert.ok(a.power[0].usage > 1);
  assert.ok(a.powerWarnings.some((w) => w.includes('Circuito 1')));
  assert.equal(a.warnings.some((w) => w.includes('Circuito')), false, 'os avisos de corrente não se misturam com os de sinal');
});

test('power: começar em cima à direita e correr por linhas muda a ordem (a primeira peça é a de cima à direita)', () => {
  const a = analyse(screenOf(8, 4, MG, { processor: CTRL, powerStart: 'tr', powerDir: 'h' }));
  assert.equal(a.power[0].pieces[0], 'p31');
  assert.equal(a.power[0].pieces[1], 'p30');
});

test('power: peças fora das cadeias manuais ficam sem corrente e avisam', () => {
  const s = screenOf(2, 1, MG, { processor: CTRL, powerMode: 'manual' });
  s.wiring!.power = [['p0']];
  const a = analyse(s);
  assert.deepEqual(a.unassignedPower, ['p1']);
  assert.ok(a.powerWarnings.some((w) => w.includes('sem corrente')));
});

test('percurso: centros das caixas na ordem da cadeia, ignorando ids desconhecidos', () => {
  const s = newScreen('t');
  s.pieces = [piece('a', MG, 0, 0), piece('b', MG, 500, 0)];
  assert.deepEqual(chainPath(['b', 'fantasma', 'a'], s, cabs), [{ x: 750, y: 250 }, { x: 250, y: 250 }]);
});

test('percurso: a peça rodada 90° usa a caixa rodada', () => {
  const s = newScreen('t');
  s.pieces = [piece('a', 'yestech-mg14-26', 0, 0, 90)];
  assert.deepEqual(chainPath(['a'], s, cabs), [{ x: 250, y: 125 }]);
});

test('vizinhança: caixas que partilham uma aresta tocam-se; na diagonal ou afastadas, não', () => {
  const a = { x: 0, y: 0, w: 500, h: 500 };
  assert.equal(boxesAdjacent(a, { x: 500, y: 0, w: 500, h: 500 }), true);
  assert.equal(boxesAdjacent(a, { x: 0, y: 500, w: 500, h: 500 }), true);
  assert.equal(boxesAdjacent(a, { x: 500, y: 500, w: 500, h: 500 }), false);
  assert.equal(boxesAdjacent(a, { x: 1000, y: 0, w: 500, h: 500 }), false);
});
