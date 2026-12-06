import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { LedScreen, cabinetList, ledProjectOf, newPiece, newScreen, setSpecialPieces } from '../src/core/ledproject';
import { screenCircuits } from '../src/core/ledpower';
import { analyzeScreen } from '../src/core/ledsignal';
import { newBoard, powerPlan, PHASE_COLORS } from '../src/core/power';
import { BACKUP_COLOR } from '../src/core/diagram';
import { Prim, SOURCE_COLORS, Scene, combineScenes, creativeScene, pixelScene, powerScene, screenRoles, signalScene } from '../src/core/ledview';

const cat = new Catalog(JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb);
setSpecialPieces(piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8'))));

const screen = (cols: number, rows: number, backup: 'none' | 'ports' | 'processor' = 'none'): LedScreen => {
  const s = newScreen('E1');
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) s.pieces.push(newPiece('yestech-mg10-19', i * 500, j * 500));
  s.wiring = { processor: 'novastar-mctrl4k', backup, ...(backup === 'processor' ? { backupProcessor: 'novastar-mctrl4k' } : {}) };
  return s;
};
const proj = (screens: LedScreen[]) => ({ ...emptyProject(), ledProject: { screens } });
const texts = (sc: Scene): string[] => sc.prims.flatMap((p: Prim) => (p.k === 'text' || p.k === 'tag' ? [p.text] : []));

test('signal: cada cabinet leva porta·posição e cada cadeia uma etiqueta de entrada', () => {
  const p = proj([screen(4, 3)]), cabs = cabinetList(p, cat), s = p.ledProject.screens[0];
  const an = analyzeScreen(s, cabs, cat, p.settings), chains = an.data.filter((c) => c.pieces.length).length;
  const sc = signalScene(s, cabs, cat, p.settings)!;
  assert.ok(texts(sc).includes('RV:1') && texts(sc).includes('RV:2'));
  assert.equal(sc.prims.filter((x) => x.k === 'tag' && /^S\d+ in$/.test(x.text)).length, chains);
  assert.equal(texts(sc).filter((t) => /^RV:\d+$/.test(t)).length, 12);
});

test('signal: cada cabinet leva cinco linhas — C:controladora, S:porta, RV:posição, A:ângulo, WH:píxeis', () => {
  const p = proj([screen(4, 3)]), cabs = cabinetList(p, cat), s = p.ledProject.screens[0];
  const [rw, rh] = cabs.find((c) => c.id === 'yestech-mg10-19')!.res;
  const t = texts(signalScene(s, cabs, cat, p.settings)!);
  assert.equal(t.filter((x) => x === 'C:1').length, 12);
  assert.equal(t.filter((x) => /^S:\d+$/.test(x)).length, 12);
  assert.equal(t.filter((x) => x === 'A:0°').length, 12);
  assert.equal(t.filter((x) => x === `WH:${rw}×${rh}`).length, 12);
  // as cinco linhas de um cabinet ficam empilhadas na mesma coluna, por esta ordem
  const sc = signalScene(s, cabs, cat, p.settings)!;
  const c1 = sc.prims.filter((x): x is Extract<Prim, { k: 'text' }> => x.k === 'text' && x.text === 'C:1')[0];
  const col = sc.prims.filter((x): x is Extract<Prim, { k: 'text' }> => x.k === 'text' && x.x === c1.x && Math.abs(x.y - c1.y) < c1.size * 8 && x.y >= c1.y).sort((a, b) => a.y - b.y).map((x) => x.text);
  assert.deepEqual(col.map((x) => x.split(':')[0]), ['C', 'S', 'RV', 'A', 'WH']);
});

test('signal: bola verde no início e vermelha no fim de cada cadeia', () => {
  const p = proj([screen(4, 3)]), cabs = cabinetList(p, cat), s = p.ledProject.screens[0];
  const chains = analyzeScreen(s, cabs, cat, p.settings).data.filter((c) => c.pieces.length).length, sc = signalScene(s, cabs, cat, p.settings)!;
  const dots = (c: string) => sc.prims.filter((x) => x.k === 'poly' && x.fill === c && x.pts.length >= 8).length;
  assert.equal(dots('#16a34a'), chains);
  assert.equal(dots('#dc2626'), chains);
});

test('signal: contorno tracejado por controladora com a cor da source e entrada «C:n» na legenda', () => {
  const p = proj([screen(4, 3)]), cabs = cabinetList(p, cat), s = p.ledProject.screens[0];
  const an = analyzeScreen(s, cabs, cat, p.settings), sc = signalScene(s, cabs, cat, p.settings)!;
  const box = sc.prims.filter((x) => x.k === 'line' && x.color === SOURCE_COLORS[0] && x.dash && x.pts.length === 5);
  assert.equal(box.length, an.units.length);
  assert.ok(sc.legend.some((l) => l.text === 'C:1' && l.color === SOURCE_COLORS[0] && l.dashed));
});

test('signal: sem backup não há tracejado a rosa; com backup há um por cadeia e a etiqueta B·S… in', () => {
  const none = proj([screen(4, 3)]), bk = proj([screen(4, 3, 'ports')]);
  const pink = (sc: Scene) => sc.prims.filter((x) => x.k === 'line' && x.color === BACKUP_COLOR && x.dash);
  assert.equal(pink(signalScene(none.ledProject.screens[0], cabinetList(none, cat), cat, none.settings)!).length, 0);
  const s = signalScene(bk.ledProject.screens[0], cabinetList(bk, cat), cat, bk.settings)!;
  const chains = analyzeScreen(bk.ledProject.screens[0], cabinetList(bk, cat), cat, bk.settings).data.filter((c) => c.pieces.length).length;
  assert.equal(chains, 2);
  // 12 peças em 2 cadeias: 10 troços de cabo a tracejado + 2 linhas pontilhadas até às etiquetas B·S… in
  assert.equal(pink(s).length, 12);
  assert.equal(s.prims.filter((x) => x.k === 'tag' && /^B·S\d+(\/\d+)? in$/.test(x.text)).length, chains);
});

test('signal: peça que não é retângulo leva o tipo por baixo do número', () => {
  const s = screen(2, 1);
  s.pieces.push(newPiece('yestech-mg12-26', 1000, 0));
  const p = proj([s]);
  assert.ok(texts(signalScene(s, cabinetList(p, cat), cat, p.settings)!).some((t) => /^TR\d+$/.test(t)));
});

test('power: etiqueta C#·L# com a cor da fase quando há plano; sem plano só C#', () => {
  const p = proj([screen(8, 4)]);
  p.power = { boards: [newBoard('b63', 1)], pins: {} };
  const s = p.ledProject.screens[0], cabs = cabinetList(p, cat), plan = powerPlan(p, screenCircuits(p, cat));
  const w = powerScene(s, cabs, cat, p.settings, plan)!;
  const tags = w.prims.filter((x): x is Extract<Prim, { k: 'tag' }> => x.k === 'tag' && /^C/.test(x.text));
  assert.ok(tags.length > 0 && tags.every((t) => /^C\d+ · L[123]$/.test(t.text)));
  assert.ok(tags.every((t) => PHASE_COLORS.includes(t.fill)));
  assert.ok(texts(w).includes('C1·01'));
  assert.ok(texts(powerScene(s, cabs, cat, p.settings)!).includes('C1'));
});

test('pixel map: caixa do canvas tracejada, réguas em px e uma etiqueta por cabinet', () => {
  const p = proj([screen(4, 2), screen(3, 2)]);
  const sc = pixelScene(ledProjectOf(p), cabinetList(p, cat), cat, p.settings)!;
  assert.equal(sc.unit, 'px');
  assert.ok(sc.prims.some((x) => x.k === 'line' && x.dash));
  assert.ok(texts(sc).includes('0'));
  assert.equal(texts(sc).filter((t) => /^S\d+·\d+$/.test(t)).length, 14);
});

test('pixel map: uma borda e a legenda «Source A - modelo #n - W × H px» por controladora', () => {
  const p = proj([screen(20, 4)]);
  const sc = pixelScene(ledProjectOf(p), cabinetList(p, cat), cat, p.settings)!;
  assert.ok(texts(sc).includes('Source A - MCTRL4K #1 - 2560 × 1024 px'));
  assert.ok(texts(sc).includes('Source B - MCTRL4K #2 - 2560 × 1024 px'));
  const borders = sc.prims.filter((x) => x.k === 'line' && !x.dash && x.color !== 'ink' && x.color !== 'mute' && x.pts.length === 5);
  assert.equal(borders.length, 2);
});

test('pixel map: ecrãs encostados partilham a região de uma controladora, desenhada uma só vez com o tamanho inteiro', () => {
  const mk = (id: string, cols: number): LedScreen => { const s = screen(cols, 4); s.id = id; s.name = id; s.wiring = { processor: 'novastar-mctrl-r5' }; return s; };
  const p = proj([mk('A', 6), mk('B', 14)]);
  const sc = pixelScene(ledProjectOf(p), cabinetList(p, cat), cat, p.settings)!;
  assert.equal(texts(sc).filter((t) => t === 'Source A - MCTRL R5 #1 - 2560 × 1024 px').length, 1);
  assert.equal(texts(sc).filter((t) => t === 'Source B - MCTRL R5 #2 - 2560 × 1024 px').length, 1);
  assert.equal(sc.prims.filter((x) => x.k === 'line' && !x.dash && x.pts.length === 5 && x.sw > 0.1).length >= 2, true);
});

test('pixel map: cada source (A, B…) tem a sua cor na borda e na etiqueta, e a etiqueta fica fora dos cabinets, por baixo dos ecrãs', () => {
  const mk = (id: string, cols: number): LedScreen => { const s = screen(cols, 4); s.id = id; s.name = id; s.wiring = { processor: 'novastar-mctrl-r5' }; return s; };
  const p = proj([mk('A', 6), mk('B', 14)]);
  const sc = pixelScene(ledProjectOf(p), cabinetList(p, cat), cat, p.settings)!;
  const tags = sc.prims.filter((x) => x.k === 'tag' && x.text.startsWith('Source')) as Extract<Prim, { k: 'tag' }>[];
  assert.equal(tags.length, 2);
  assert.notEqual(tags[0].color, tags[1].color);
  assert.ok(tags.every((x) => x.y - x.h / 2 > 1024), 'etiqueta abaixo do canvas (y > 1024)');
  const borders = sc.prims.filter((x) => x.k === 'line' && !x.dash && x.pts.length === 5 && x.color !== 'ink' && x.color !== 'mute');
  assert.deepEqual(new Set(borders.map((x) => (x as { color: string }).color)), new Set(tags.map((x) => x.color)));
});

test('canvas: cotas em px do ecrã e, com vários ecrãs, também do conjunto; sem etiquetas de porta', () => {
  const one = proj([screen(8, 4)]);
  const c1 = pixelScene(ledProjectOf(one), cabinetList(one, cat), cat, one.settings, 'canvas')!;
  assert.ok(texts(c1).includes('2048 px') && texts(c1).includes('1024 px'));
  assert.equal(texts(c1).filter((t) => /^S\d+·\d+$/.test(t)).length, 0);
  assert.ok(!texts(c1).some((t) => t.startsWith('Sinal')));
  const two = proj([screen(4, 2), screen(3, 2)]);
  const c2 = pixelScene(ledProjectOf(two), cabinetList(two, cat), cat, two.settings, 'canvas')!;
  assert.ok(texts(c2).some((t) => t.startsWith('Canvas ')));
});

test('canvas: sem divisão por source; cada ecrã com borda de cor própria e o tipo de cabinet na etiqueta (Screen Left / Center / Right)', () => {
  const mk = (id: string, cols: number, cab = 'yestech-mg10-19'): LedScreen => { const s = newScreen(id); s.id = id; for (let j = 0; j < 4; j++) for (let i = 0; i < cols; i++) s.pieces.push(newPiece(cab, i * 500, j * 500)); s.wiring = { processor: 'novastar-mctrl-r5' }; return s; };
  const p = proj([mk('A', 6), mk('B', 14, 'yestech-mg10-26'), mk('C', 8)]);
  const sc = pixelScene(ledProjectOf(p), cabinetList(p, cat), cat, p.settings, 'canvas')!;
  const t = texts(sc);
  assert.ok(!t.some((x) => x.startsWith('Source')), 'sem cotas nem etiquetas de source');
  for (const x of ['Screen Left', '24 cabinets', '(YES TECH MG10 1.9)', '1536 × 1024 px', 'Screen Center', '56 cabinets', '(YES TECH MG10 2.6)', '2688 × 768 px', 'Screen Right', '32 cabinets', '2048 × 1024 px']) assert.ok(t.includes(x), `${x} em ${t.join(' | ')}`);
  const borders = sc.prims.filter((x): x is Extract<Prim, { k: 'line' }> => x.k === 'line' && x.pts.length === 5 && x.color !== 'ink' && x.color !== 'mute');
  assert.equal(borders.length, 3);
  assert.equal(new Set(borders.map((b) => b.color)).size, 3, 'uma cor por ecrã');
  assert.equal(t.filter((x) => x === '1024 px').length, 1);
});

test('canvas: dois ecrãs são Left e Right; muitos ecrãs (tiras) são Screen 01, Screen 02…; um só é Screen', () => {
  const two = proj([screen(2, 2), screen(2, 2)]); two.ledProject.screens[1].id = 'b';
  const t2 = texts(pixelScene(ledProjectOf(two), cabinetList(two, cat), cat, two.settings, 'canvas')!);
  assert.ok(t2.includes('Screen Left') && t2.includes('Screen Right'));
  const t4 = texts(pixelScene(ledProjectOf(narrow()), cabinetList(narrow(), cat), cat, narrow().settings, 'canvas')!);
  for (const n of ['01', '02', '03', '04']) assert.ok(t4.includes(`Screen ${n}`), `Screen ${n}`);
  const t1 = texts(pixelScene(ledProjectOf(proj([screen(2, 2)])), cabinetList(proj([screen(2, 2)]), cat), cat, emptyProject().settings, 'canvas')!);
  assert.ok(t1.includes('Screen'));
});

test('canvas: ecrã com dois tipos de cabinet lista as quantidades de cada um', () => {
  const s = newScreen('M'); s.id = 'm';
  for (let i = 0; i < 3; i++) s.pieces.push(newPiece('yestech-mg10-19', i * 500, 0));
  s.pieces.push(newPiece('yestech-mg10-26', 1500, 0));
  const p = proj([s]);
  const sc = pixelScene(ledProjectOf(p), cabinetList(p, cat), cat, p.settings, 'canvas')!;
  const label = sc.prims.filter((x): x is Extract<Prim, { k: 'text' }> => x.k === 'text' && x.y < 0).map((x) => x.text).join(' ');
  assert.ok(label.includes('(3 × YES TECH MG10 1.9, 1 × YES TECH MG10 2.6)'), label);
});

type TextPrim = Extract<Prim, { k: 'text' }>;
/** Pares de textos cujas caixas (largura estimada a 0,62 × tamanho por letra) se sobrepõem. */
const textClashes = (sc: Scene, pick: (t: TextPrim) => boolean): string[] => {
  const ts = sc.prims.filter((x): x is TextPrim => x.k === 'text' && pick(x));
  const box = (x: TextPrim) => { const w = x.text.length * x.size * 0.62, x0 = x.anchor === 'c' ? x.x - w / 2 : x.anchor === 'r' ? x.x - w : x.x; return { x0, x1: x0 + w, y0: x.y - x.size, y1: x.y }; };
  const out: string[] = [];
  ts.forEach((a, i) => ts.slice(i + 1).forEach((b) => {
    const A = box(a), B = box(b);
    if (A.x0 < B.x1 && B.x0 < A.x1 && A.y0 < B.y1 && B.y0 < A.y1) out.push(`${a.text} × ${b.text}`);
  }));
  return out;
};
const narrow = () => {
  const names = ['Palco lateral esquerdo', 'Ecrã central grande', 'Ecrã direito baixo', 'Regie'];
  const screens = names.map((n, i) => { const s = screen(1, 2); s.id = `n${i}`; s.name = n; return s; });
  return proj(screens);
};

test('canvas: o nome do ecrã sai do centro do topo, em várias linhas (nome, cabinets, tipo, resolução)', () => {
  const p = proj([screen(8, 4)]), sc = pixelScene(ledProjectOf(p), cabinetList(p, cat), cat, p.settings, 'canvas')!;
  const lines = sc.prims.filter((x): x is Extract<Prim, { k: 'text' }> => x.k === 'text' && x.y < 0);
  assert.deepEqual(lines.map((l) => l.text), ['Screen', '32 cabinets', '(YES TECH MG10 1.9)', '2048 × 1024 px']);
  assert.ok(lines.every((l) => l.anchor === 'c' && l.x === 1024), 'centrado no ecrã (2048 / 2)');
  assert.ok(lines[0].y < lines[1].y && lines[1].y < lines[2].y && lines[2].y < lines[3].y, 'de cima para baixo');
});

test('canvas: o texto de ecrãs estreitos quebra em mais linhas e não toca nos vizinhos', () => {
  const p = narrow(), sc = pixelScene(ledProjectOf(p), cabinetList(p, cat), cat, p.settings, 'canvas')!;
  const lines = sc.prims.filter((x): x is Extract<Prim, { k: 'text' }> => x.k === 'text' && x.y < 0);
  assert.ok(lines.length > 4 * 4, 'quebrou em linhas');
  assert.deepEqual(textClashes(sc, (x) => x.y < 0), []);
  for (const l of lines) assert.ok(l.text.length * l.size * 0.62 <= 256 + 1, `${l.text} cabe na largura do ecrã`);
});

test('canvas: cotas em px e em metros com cores diferentes; as linhas de chamada a tracejado fino', () => {
  const a = screen(4, 2); a.id = 'a'; const b = screen(3, 2); b.id = 'b'; b.gapMm = 1000;
  const p = proj([a, b]), sc = pixelScene(ledProjectOf(p), cabinetList(p, cat), cat, p.settings, 'canvas')!;
  const col = (text: string) => (sc.prims.find((x) => x.k === 'text' && x.text === text) as TextPrim).color;
  const m = new Set(['2,00 m', '1,50 m', 'Canvas 4,50 m'].map(col));
  assert.equal(m.size, 1);
  const pxText = sc.prims.filter((x): x is TextPrim => x.k === 'text' && / px$/.test(x.text) && x.y > 0);
  assert.ok(pxText.length >= 3 && new Set(pxText.map((x) => x.color)).size === 1, 'todas as cotas em px com a mesma cor');
  assert.ok(![...m].some((c) => pxText.some((x) => x.color === c)), 'cor dos metros diferente da dos px');
  assert.ok(!m.has('ink'));
  const calls = sc.prims.filter((x): x is Extract<Prim, { k: 'line' }> => x.k === 'line' && x.color === 'mute' && x.pts.length === 2);
  assert.ok(calls.length > 6 && calls.every((l) => l.dash), 'linhas de chamada tracejadas');
});

test('canvas: as cotas em metros de ecrãs estreitos não se sobrepõem', () => {
  const p = narrow(); p.ledProject.screens.forEach((s, i) => { if (i) s.gapMm = 250; });
  const sc = pixelScene(ledProjectOf(p), cabinetList(p, cat), cat, p.settings, 'canvas')!;
  assert.ok(sc.prims.filter((x) => x.k === 'text' && / m$/.test(x.text)).length >= 8, 'ecrãs e espaços com cota em metros');
  assert.deepEqual(textClashes(sc, (x) => / m$/.test(x.text)), []);
});

test('etiquetas dos ecrãs estreitos não se sobrepõem: canvas e pixel map (por cima) e criativos', () => {
  const p = narrow(), lp = ledProjectOf(p), cabs = cabinetList(p, cat);
  const cv = pixelScene(lp, cabs, cat, p.settings, 'canvas')!, px = pixelScene(lp, cabs, cat, p.settings)!, cr = creativeScene(lp, cabs, 'final')!;
  assert.deepEqual(textClashes(cv, (x) => x.text.includes(' cabinets · ')), []);
  assert.ok(px.prims.filter((x) => x.k === 'text' && x.bold && x.y < 0).length >= 5, 'nomes por cima');
  assert.deepEqual(textClashes(px, (x) => !!x.bold && x.y < 0), []);
  const tg = px.prims.filter((x): x is Extract<Prim, { k: 'tag' }> => x.k === 'tag');
  for (let i = 0; i < tg.length; i++) for (let j = i + 1; j < tg.length; j++) assert.ok(Math.abs(tg[i].x - tg[j].x) * 2 >= tg[i].w / 2 + tg[j].w / 2 || Math.abs(tg[i].y - tg[j].y) >= (tg[i].h + tg[j].h) / 2, 'legendas das sources não se sobrepõem');
  assert.deepEqual(textClashes(cr, (x) => x.text.includes('Screen')), []);
});

test('pixel map: a legenda da source fica ao centro, por baixo da região, e as bordas afastam-se do ecrã em cima e em baixo', () => {
  const p = proj([screen(20, 4)]), sc = pixelScene(ledProjectOf(p), cabinetList(p, cat), cat, p.settings)!;
  const tags = sc.prims.filter((x): x is Extract<Prim, { k: 'tag' }> => x.k === 'tag' && x.text.startsWith('Source')).sort((a, b) => a.x - b.x);
  assert.equal(tags.length, 2);
  assert.ok(Math.abs(tags[0].x - 1280) < 1 && Math.abs(tags[1].x - 3840) < 1, `centros ${tags.map((x) => x.x)}`);
  assert.ok(tags.every((x) => x.y - x.h / 2 > 1024), 'por baixo do ecrã');
  const borders = sc.prims.filter((x): x is Extract<Prim, { k: 'line' }> => x.k === 'line' && !x.dash && x.pts.length === 5 && x.color !== 'ink' && x.color !== 'mute');
  assert.equal(borders.length, 2);
  for (const b of borders) {
    const ys = b.pts.map((q) => q[1]);
    assert.ok(Math.min(...ys) < 0 && Math.max(...ys) > 1024, 'borda um pouco para fora do ecrã (topo e fundo)');
    assert.equal(Math.min(...b.pts.map((q) => q[0])) % 2560, 0, 'lados sem folga');
  }
});

test('pixel map: «Screen Left (resolução)» ao centro do topo de cada ecrã, por cima das réguas', () => {
  const a = screen(2, 4); a.name = 'Esq'; const b = screen(4, 2); b.id = 'b'; b.name = 'Dir';
  const p = proj([a, b]), sc = pixelScene(ledProjectOf(p), cabinetList(p, cat), cat, p.settings)!;
  const lines = (cx: number): string => sc.prims.filter((x): x is Extract<Prim, { k: 'text' }> => x.k === 'text' && !!x.bold && x.x === cx && x.y < 0).sort((u, v) => u.y - v.y).map((x) => x.text).join(' ');
  assert.equal(lines(256), 'Screen Left (512 × 1024 px)', 'centro do ecrã da esquerda (512 / 2)');
  assert.equal(lines(1024), 'Screen Right (1024 × 512 px)', 'centro do segundo ecrã (512 + 1024 / 2)');
  assert.ok(sc.prims.filter((x) => x.k === 'text' && x.bold && x.anchor === 'c' && x.y < 0).length >= 2);
  assert.ok(!texts(sc).some((x) => x === 'Esq' || x === 'Dir'), 'o nome dado pelo utilizador não aparece no pixel map');
});

test('pixel map: três ecrãs são Screen Left / Center / Right e muitos são Screen 01, 02…', () => {
  const mk = (id: string): LedScreen => { const s = screen(2, 2); s.id = id; return s; };
  const p3 = proj([mk('a'), mk('b'), mk('c')]), s3 = pixelScene(ledProjectOf(p3), cabinetList(p3, cat), cat, p3.settings)!;
  const all = (sc: Scene): string => sc.prims.filter((x) => x.k === 'text' && x.bold && x.y < 0).map((x) => (x as { text: string }).text).join(' ');
  for (const w of ['Screen Left', 'Screen Center', 'Screen Right']) assert.ok(all(s3).includes(w), w);
  const p4 = proj([mk('a'), mk('b'), mk('c'), mk('d')]), s4 = pixelScene(ledProjectOf(p4), cabinetList(p4, cat), cat, p4.settings)!;
  assert.ok(all(s4).includes('Screen 01') && all(s4).includes('Screen 04'));
});

test('o texto dentro de cada cabinet fica centrado no cabinet', () => {
  const p = proj([screen(1, 1)]), cabs = cabinetList(p, cat), sc = pixelScene(ledProjectOf(p), cabs, cat, p.settings)!;
  const lab = sc.prims.find((x): x is Extract<Prim, { k: 'text' }> => x.k === 'text' && /^S\d+·\d+$/.test(x.text))!;
  assert.equal(lab.x, 128);
  assert.ok(Math.abs(lab.y - lab.size * 0.35 - 128) < 1, `linha de base ${lab.y} para texto de ${lab.size} centrado em 128`);
});

test('combineScenes: várias cenas na mesma folha, cada uma com o título e sem se sobreporem', () => {
  const p = narrow(), cabs = cabinetList(p, cat), screens = p.ledProject.screens;
  const items = screens.map((s) => ({ title: s.name, scene: signalScene(s, cabs, cat, p.settings)! }));
  const all = combineScenes(items, 3)!;
  assert.equal(all.unit, 'mm');
  for (const s of screens) assert.ok(texts(all).includes(s.name), s.name);
  const per = items.reduce((n, i) => n + i.scene.prims.length, 0);
  assert.equal(all.prims.length, per + screens.length);
  const box = (sc: Scene) => ({ x0: sc.x, x1: sc.x + sc.w, y0: sc.y, y1: sc.y + sc.h });
  assert.ok(all.w >= Math.max(...items.map((i) => i.scene.w)) && all.h >= Math.max(...items.map((i) => i.scene.h)));
  assert.ok(box(all).x1 - box(all).x0 > 0);
  assert.equal(combineScenes([], 3), null);
});

test('combineScenes: escolhe a grelha que melhor enche a folha (muito larga → fila; quase quadrada → colunas)', () => {
  const p = narrow(), cabs = cabinetList(p, cat), items = p.ledProject.screens.map((s) => ({ title: s.name, scene: signalScene(s, cabs, cat, p.settings)! }));
  const wide = combineScenes(items, 8)!, tall = combineScenes(items, 0.3)!;
  assert.ok(wide.w / wide.h > tall.w / tall.h);
});

test('cenas vazias devolvem null', () => {
  const p = proj([newScreen('vazio')]);
  assert.equal(signalScene(p.ledProject.screens[0], cabinetList(p, cat), cat, p.settings), null);
  assert.equal(pixelScene(ledProjectOf(p), cabinetList(p, cat), cat, p.settings), null);
});

test('ecrã de uma só peça desenha-se sem falhar', () => {
  const p = proj([screen(1, 1)]);
  const sc = signalScene(p.ledProject.screens[0], cabinetList(p, cat), cat, p.settings)!;
  assert.ok(sc.w > 0 && sc.h > 0 && texts(sc).includes('RV:1'));
});

const twoApart = () => {
  const a = screen(4, 4), b = screen(2, 2);
  a.id = 'A'; a.name = 'Palco'; b.id = 'B'; b.name = 'Lateral'; b.gapMm = 500;
  return proj([a, b]);
};

test('canvas para criativos «com offsets»: blocos por ecrã, bloco No Content no intervalo e cotas encadeadas com o total', () => {
  const p = twoApart();
  const sc = creativeScene(ledProjectOf(p), cabinetList(p, cat), 'offsets')!;
  const t = texts(sc);
  for (const s of ['Screen Left', 'Screen Right', '1024 × 1024 px', '512 × 512 px', 'No Content', '256 px', 'Canvas 1792 px']) assert.ok(t.includes(s), s);
  assert.ok(t.includes('1024 px') && t.includes('512 px'));
  assert.equal(sc.prims.filter((x) => x.k === 'poly').length, 3);
});

test('canvas para criativos «formato final»: sem o intervalo, só os ecrãs encostados e o total', () => {
  const p = twoApart();
  const sc = creativeScene(ledProjectOf(p), cabinetList(p, cat), 'final')!;
  const t = texts(sc);
  assert.ok(!t.includes('No Content') && t.includes('Canvas 1536 px'));
  assert.equal(sc.prims.filter((x) => x.k === 'poly').length, 2);
});

test('canvas para criativos: sem ecrãs com peças não há cena', () => {
  const p = proj([newScreen('vazio')]);
  assert.equal(creativeScene(ledProjectOf(p), cabinetList(p, cat), 'final'), null);
});

test('screenRoles: o papel de cada ecrã pela posição (Screen Left / Center / Right), igual em todas as folhas', () => {
  const mk = (id: string): LedScreen => { const s = screen(2, 2); s.id = id; s.name = `nome ${id}`; return s; };
  const roles = (n: number) => { const p = proj(Array.from({ length: n }, (_, i) => mk(`s${i}`))); return [...screenRoles(ledProjectOf(p), cabinetList(p, cat)).values()]; };
  assert.deepEqual(roles(1), ['Screen']);
  assert.deepEqual(roles(2), ['Screen Left', 'Screen Right']);
  assert.deepEqual(roles(3), ['Screen Left', 'Screen Center', 'Screen Right']);
  assert.deepEqual(roles(4), ['Screen 01', 'Screen 02', 'Screen 03', 'Screen 04']);
  const empty = mk('vazio'); empty.pieces = [];
  const p = proj([mk('a'), empty, mk('b')]);
  const m = screenRoles(ledProjectOf(p), cabinetList(p, cat));
  assert.equal(m.get('a'), 'Screen Left'); assert.equal(m.get('b'), 'Screen Right'); assert.equal(m.has('vazio'), false, 'ecrã sem peças não conta');
});

test('combineScenes: o título fica ao centro do topo do desenho do ecrã (não à esquerda da cena)', () => {
  const p = narrow(), cabs = cabinetList(p, cat), s = p.ledProject.screens[0], scene = signalScene(s, cabs, cat, p.settings)!;
  const all = combineScenes([{ title: 'Screen 01 (256 × 512 px)', scene }], 3)!;
  const title = all.prims.find((x): x is Extract<Prim, { k: 'text' }> => x.k === 'text' && x.text === 'Screen 01 (256 × 512 px)')!;
  const xs = scene.prims.flatMap((q) => (q.k === 'poly' ? q.pts.map((pt) => pt[0]) : []));
  assert.equal(title.anchor, 'c');
  assert.ok(Math.abs(title.x - ((Math.min(...xs) + Math.max(...xs)) / 2 - scene.x)) < 1e-6, `centro ${title.x}`);
});

test('combineScenes: título mais largo do que o ecrã quebra em duas linhas, centradas', () => {
  const p = narrow(), cabs = cabinetList(p, cat), scene = signalScene(p.ledProject.screens[0], cabs, cat, p.settings)!;
  const title = 'Screen Center (3584 × 1024 px) com um nome muito comprido mesmo';
  const all = combineScenes([{ title, scene }], 3)!;
  const lines = all.prims.filter((x): x is Extract<Prim, { k: 'text' }> => x.k === 'text' && x.bold === true && x.anchor === 'c' && title.includes(x.text));
  assert.ok(lines.length >= 2 && new Set(lines.map((l) => l.x)).size === 1, `${lines.length} linhas`);
});

test('criativos: o nome dentro de cada ecrã não tem fundo branco (sem halo)', () => {
  const p = twoApart(), sc = creativeScene(ledProjectOf(p), cabinetList(p, cat), 'offsets')!;
  const names = sc.prims.filter((x): x is Extract<Prim, { k: 'text' }> => x.k === 'text' && /^Screen (Left|Right)$/.test(x.text));
  assert.equal(names.length, 2);
  assert.ok(names.every((n) => !n.halo));
});


test('power: marcador quadrado com o número do circuito no projeto (numeração recebida) no início de cada circuito', () => {
  const p = proj([screen(8, 4)]);
  p.power = { boards: [newBoard('b63', 1)], pins: {} };
  const s = p.ledProject.screens[0], cabs = cabinetList(p, cat), plan = powerPlan(p, screenCircuits(p, cat));
  const circuits = analyzeScreen(s, cabs, cat, p.settings).power.map((c, i) => ({ c, i })).filter((x) => x.c.pieces.length);
  const numbers = new Map(circuits.map((x, k) => [`${s.id}:${x.i}`, 10 + k]));
  const w = powerScene(s, cabs, cat, p.settings, plan, { numbers })!;
  const sq = w.prims.filter((x): x is Extract<Prim, { k: 'tag' }> => x.k === 'tag' && x.fill === '#111111' && /^\d+$/.test(x.text));
  assert.deepEqual(sq.map((x) => x.text).sort(), circuits.map((_, k) => String(10 + k)).sort());
  assert.ok(sq.every((x) => x.fill === '#111111' && x.color === '#ffffff'), 'número a branco sobre preto');
  assert.ok(texts(w).includes('C10·01') && texts(w).some((t) => /^C10 · L[123]$/.test(t)), 'as etiquetas usam o número do projeto');
});

test('power: contorno tracejado por saída do quadro (polvo) com a etiqueta ID.nn', () => {
  const p = proj([screen(8, 4)]);
  p.power = { boards: [newBoard('b63', 1)], pins: {} };
  const s = p.ledProject.screens[0], cabs = cabinetList(p, cat), plan = powerPlan(p, screenCircuits(p, cat));
  const w = powerScene(s, cabs, cat, p.settings, plan)!;
  const outlets = new Set(plan.circuits.filter((c) => c.slot && c.wall === s.id).map((c) => `${c.slot!.kind}${c.slot!.outlet}`));
  const ids = w.prims.filter((x): x is Extract<Prim, { k: 'tag' }> => x.k === 'tag' && /^ID\.\d{2}$/.test(x.text));
  assert.equal(ids.length, outlets.size);
  assert.equal(w.prims.filter((x) => x.k === 'line' && x.dash && x.pts.length === 5 && x.sw > 0 && ids.some((t) => t.fill === x.color)).length, outlets.size);
});

test('signal: marcador quadrado com o número do projeto no início de cada cadeia e a letra a branco sobre vermelho no fim do backup', () => {
  const p = proj([screen(4, 3, 'ports')]), cabs = cabinetList(p, cat), s = p.ledProject.screens[0], an = analyzeScreen(s, cabs, cat, p.settings);
  const live = an.data.map((c, i) => ({ c, i })).filter((x) => x.c.pieces.length);
  const nums = { main: new Map(live.map((x, k) => [x.i, 20 + k])), backup: new Map(live.map((x, k) => [x.i, String.fromCharCode(65 + k)])) };
  const sc = signalScene(s, cabs, cat, p.settings, an, nums)!;
  const sq = sc.prims.filter((x): x is Extract<Prim, { k: 'tag' }> => x.k === 'tag' && (x.fill === '#111111' || x.fill === '#dc2626'));
  assert.deepEqual(sq.filter((x) => x.fill === '#111111').map((x) => x.text).sort(), live.map((_, k) => String(20 + k)).sort());
  assert.deepEqual(sq.filter((x) => x.fill === '#dc2626').map((x) => x.text).sort(), live.map((_, k) => String.fromCharCode(65 + k)).sort());
  assert.ok(sq.every((x) => x.color === '#ffffff'));
});
