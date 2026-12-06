// Folhas do PDF com as ligações do LED Project: por ecrã, uma folha de sinal (portas, controladoras, backup) e uma de corrente
// (circuitos CE, saída do quadro e fase). O desenho vem de `screenArt`, o mesmo do Diagrama.
import type { Catalog } from '../core/db';
import type { Project } from '../core/model';
import { LedScreen, cabinetList, ledProjectOf } from '../core/ledproject';
import { layoutCanvas } from '../core/ledprojectcanvas';
import { analyzeLedProject } from '../core/ledgroup';
import { analyzeScreen, ScreenAnalysis } from '../core/ledsignal';
import { Scene, combineScenes, creativeScene, pixelScene, powerScene, screenRoles, signalScene, sourceLetter } from '../core/ledview';
import { drawLegend, drawScene } from './scenepdf';
import { CHAIN_COLORS, portLabel } from '../core/wiring';
import { BACKUP_COLOR } from '../core/diagram';
import { BOARD_TYPES, OUTLETS, PHASE_COLORS, PowerPlan, SOCA_CHANNELS } from '../core/power';
import { circuitNumbers, outletIds } from '../core/powernumbering';
import { projectPortNumbers } from '../core/portnumbering';
import { BLACK, FRAME, GREY, LIGHT, Sheet, TB, hex, int, num } from './sheet';
import { rgb } from 'pdf-lib';

const WHITE = rgb(1, 1, 1), RED = rgb(0.75, 0.1, 0.1);
/** Zona do desenho (mm) e topo da zona das tabelas. Calcula-se à chamada: `sheet.ts` importa este ficheiro e ainda não definiu `FRAME` ao carregá-lo. */
const art = () => ({ x: FRAME.x0 + 8, w: FRAME.x1 - FRAME.x0 - 16, top: FRAME.y1 - 14, bottom: 150 });
/** Coluna da direita (controladoras e notas), à direita das tabelas. */
const RIGHT_X = 246;
const tablesTop = () => art().bottom - 5;
const ROW = 4.4;


/** Desenha a cena na zona do desenho e a legenda ao lado do título. */
function drawView(s: Sheet, sc: Scene): void {
  const A = art();
  drawScene(s, sc, { x: A.x, y: A.bottom, w: A.w, h: A.top - A.bottom });
  drawLegend(s, sc.legend, FRAME.x1 - 8, FRAME.y1 - 10.3);
}

interface Col { h: string; w: number; right?: boolean }

/** Tabela simples; `swatch` pinta um quadrado com a cor da cadeia à esquerda de cada linha. Devolve as linhas que não coube. */
function table(s: Sheet, x: number, top: number, cols: Col[], rows: { swatch?: string; cells: string[]; bad?: boolean }[], maxRows: number): number {
  const W = cols.reduce((t, c) => t + c.w, 0) + 5;
  s.rect(x, top - ROW, W, ROW, 0.3, LIGHT);
  let cx = x + 5;
  cols.forEach((c) => { s.text(c.h, c.right ? cx + c.w - 1.5 : cx + 1, top - ROW + 1.2, 6, { bold: true, anchor: c.right ? 'r' : 'l' }); cx += c.w; });
  const shown = rows.slice(0, maxRows);
  shown.forEach((r, i) => {
    const y = top - ROW * (i + 2);
    s.line(x, y, x + W, y, 0.08, GREY);
    if (r.swatch) s.rect(x + 0.8, y + 0.8, 3, ROW - 1.6, 0.15, hex(r.swatch));
    let px = x + 5;
    cols.forEach((c, k) => {
      s.text(s.fit(r.cells[k] ?? '', 6.3, c.w - 2), c.right ? px + c.w - 1.5 : px + 1, y + 1.2, 6.3, { anchor: c.right ? 'r' : 'l', color: r.bad ? RED : BLACK });
      px += c.w;
    });
  });
  return rows.length - shown.length;
}

/** Linhas de texto soltas na coluna da direita, por cima do carimbo. */
function notes(s: Sheet, x: number, top: number, w: number, lines: { text: string; bold?: boolean; bad?: boolean }[], max: number): void {
  lines.slice(0, max).forEach((l, i) => s.text(s.fit(l.text, 6.8, w), x, top - 3 - i * 4.2, 6.8, { bold: l.bold, color: l.bad ? RED : BLACK }));
}

const span = (a: number[]): string => (a.length ? (a.length === 1 || a[a.length - 1] - a[0] !== a.length - 1 ? a.map((x) => x + 1).join(', ') : `${a[0] + 1}–${a[a.length - 1] + 1}`) : '—');
const px = (n: number): string => `${int(n)} px`;

type PortArg = Parameters<typeof portLabel>[0];

/** Quadro de uma controladora com as suas portas: cada porta pintada com a cadeia que leva, as de backup a rosa. */
function unitCard(s: Sheet, x: number, top: number, title: string, ports: number, cell: (p: number) => { color: string; text: string; backup?: boolean } | null, perRow: number): { w: number; h: number } {
  const C = 4.6, rows = Math.ceil(ports / perRow), w = Math.min(ports, perRow) * C + 2, h = 4.8 + rows * C + 1.4;
  s.rect(x, top - h, w, h, 0.25);
  s.text(s.fit(title, 6.2, w + 40, true), x + 1, top - 3.8, 6.2, { bold: true });
  for (let p = 0; p < ports; p++) {
    const cx = x + 1 + (p % perRow) * C, cy = top - 4.8 - (Math.floor(p / perRow) + 1) * C;
    const c = cell(p);
    s.rect(cx, cy, C - 0.6, C - 0.6, 0.12, c ? hex(c.color) : WHITE);
    s.text(c?.text ?? String(p + 1), cx + (C - 0.6) / 2, cy + 1.1, 5.2, { anchor: 'c', color: c ? WHITE : GREY, bold: !!c?.backup });
  }
  return { w, h };
}

interface Card { title: string; ports: number; cell: (p: number) => { color: string; text: string; backup?: boolean } | null; perRow: number }

/** Controladoras de um ecrã (ou de um grupo de ecrãs fundido): principais, de backup e reservas. Com `base`, os títulos levam a source e o n.º no projeto. */
function cardsOf(an: ScreenAnalysis, base?: number): Card[] {
  const eth = an.processor?.led?.ethPorts ?? 0;
  if (!eth) return [];
  const bkChain = new Map<number, number>(); // porta de backup → cadeia
  if (an.backup.mode !== 'none') an.backup.ports.forEach((gi, c) => { if (gi >= 0 && an.data[c]?.pieces.length) bkChain.set(gi, c); });
  const cards: Card[] = [];
  for (let u = 0; u < an.processorsNeeded; u++) {
    const name = `${an.processor!.brand} ${an.processor!.model}`;
    cards.push({ title: base === undefined ? `${name}${an.processorsNeeded > 1 ? ` #${u + 1}` : ''}` : `Source ${sourceLetter(base + u)} · ${name} #${base + u + 1}`, ports: eth, perRow: Math.min(eth, 16), cell: (p) => {
      const gi = u * eth + p, chain = an.data[gi];
      if (chain?.pieces.length) return { color: CHAIN_COLORS[gi % CHAIN_COLORS.length], text: String(p + 1) };
      return an.backup.mode === 'ports' && bkChain.has(gi) ? { color: BACKUP_COLOR, text: String(p + 1), backup: true } : null;
    } });
  }
  if (an.backup.mode === 'processor' && an.backup.processor?.led) {
    const be = an.backup.processor.led.ethPorts;
    for (let u = 0; u < an.backup.processors; u++)
      cards.push({ title: `Backup — ${an.backup.processor.brand} ${an.backup.processor.model}${an.backup.processors > 1 ? ` #${u + 1}` : ''}`, ports: be, perRow: Math.min(be, 16), cell: (p) => (bkChain.has(u * be + p) ? { color: BACKUP_COLOR, text: String(p + 1), backup: true } : null) });
  }
  const spare = an.spares.processor ?? an.processor;
  for (let u = 0; u < an.spares.count; u++) cards.push({ title: `Reserva — ${spare!.brand} ${spare!.model}`, ports: eth, perRow: Math.min(eth, 16), cell: () => null });
  return cards;
}

/** Desenha as controladoras em linhas que quebram à largura da coluna da direita; devolve as que não couberam. */
function drawCards(s: Sheet, cards: Card[], top: number, bottom: number): number {
  const colW = FRAME.x1 - RIGHT_X - 6;
  let x = RIGHT_X, y = top, rowH = 0, drawn = 0;
  for (const c of cards) {
    const w = Math.min(c.ports, c.perRow) * 4.6 + 2;
    if (x > RIGHT_X && x + w > RIGHT_X + colW) { x = RIGHT_X; y -= rowH + 2; rowH = 0; }
    const h = 4.8 + Math.ceil(c.ports / c.perRow) * 4.6 + 1.4;
    if (y - h < bottom) break;
    unitCard(s, x, y, c.title, c.ports, c.cell, c.perRow);
    x += w + 3; rowH = Math.max(rowH, h); drawn++;
  }
  return cards.length - drawn;
}

/** Análise de um grupo de ecrãs que partilham controladoras como se fosse uma só: as portas levam as peças de todos. */
function merged(list: ScreenAnalysis[]): ScreenAnalysis {
  if (list.length === 1) return list[0];
  const f = list[0];
  return { ...f, data: f.data.map((c, i) => ({ ...c, pieces: list.flatMap((a) => a.data[i]?.pieces ?? []) })), processorsNeeded: list.reduce((n, a) => n + a.processorsNeeded, 0), spares: { ...f.spares, count: list.reduce((n, a) => n + a.spares.count, 0) } };
}

interface ScreenScenes { scr: LedScreen; an: ScreenAnalysis; sig: Scene; pow: Scene }

/** Uma folha com o sinal de todos os ecrãs: desenho, tabela das cadeias, controladoras (por source) e avisos. */
function signalSheetAll(s: Sheet, items: ScreenScenes[], roles: Map<string, string>): void {
  const role = (scr: LedScreen): string => roles.get(scr.id) ?? scr.name;
  const A = art(), TOP = tablesTop();
  s.text(s.fit('LED Project — sinal (todos os ecrãs)', 11, A.w, true), A.x, FRAME.y1 - 9, 11, { bold: true });
  const groups: ScreenAnalysis[][] = [];
  for (const it of items) { const g = groups.find((x) => x[0].group.base === it.an.group.base && x[0].group.size === it.an.group.size); if (g) g.push(it.an); else groups.push([it.an]); }
  const cards = groups.flatMap((g) => cardsOf(merged(g), g[0].group.base));
  const chains = items.reduce((n, i) => n + i.an.data.filter((c) => c.pieces.length).length, 0);
  s.text(`${items.length} ecrã(s) · ${items.reduce((n, i) => n + i.an.processorsNeeded, 0)} controladora(s) · ${chains} cadeia(s) de sinal`, A.x, FRAME.y1 - 13.5, 7, { color: GREY });
  const all = combineScenes(items.map((i) => ({ title: `${role(i.scr)} (${i.an.resX} × ${i.an.resY} px)`, scene: i.sig })), A.w / (A.top - A.bottom));
  if (all) { drawScene(s, all, { x: A.x, y: A.bottom, w: A.w, h: A.top - A.bottom }); drawLegend(s, all.legend, FRAME.x1 - 8, FRAME.y1 - 10.3); }
  const rows = items.flatMap(({ scr, an }) => an.data.flatMap((c, i) => !c.pieces.length ? [] : [{
    swatch: CHAIN_COLORS[i % CHAIN_COLORS.length], bad: c.usage > 1,
    cells: [role(scr), `S${i + 1}`, portLabel(an as unknown as PortArg, i), an.backup.mode !== 'none' ? portLabel(an as unknown as PortArg, an.backup.ports[i] ?? i, an.backup.mode === 'processor') : '—', String(c.pieces.length), px(c.load), `${Math.round(c.usage * 100)} %`],
  }]));
  const cols: Col[] = [{ h: 'Ecrã', w: 30 }, { h: 'Cadeia', w: 12 }, { h: 'Porta', w: 16 }, { h: 'Backup', w: 22 }, { h: 'Peças', w: 11, right: true }, { h: 'Carga', w: 22, right: true }, { h: 'Uso', w: 11, right: true }];
  const tw = cols.reduce((n, c) => n + c.w, 0) + 6;
  const perTable = Math.floor((TOP - FRAME.y0 - 8) / ROW) - 1, half = Math.ceil(rows.length / 2), split = rows.length > perTable;
  const lost = table(s, A.x, TOP, cols, split ? rows.slice(0, half) : rows, perTable) + (split ? table(s, A.x + tw, TOP, cols, rows.slice(half), perTable) : 0);
  const names = new Map<number, string[]>(), recorte = new Map<number, string>();
  for (const { scr, an } of items) for (const u of an.units) if (u.pieces) {
    const k = an.group.base + u.index;
    names.set(k, [...(names.get(k) ?? []), role(scr)]);
    recorte.set(k, `${int(u.gw)} × ${int(u.gh)} px`);
  }
  const first = items[0].an, backup = new Set(items.map((i) => i.an.backup.mode));
  const info: { text: string; bold?: boolean; bad?: boolean }[] = [
    { text: `Controladora: ${first.processor ? `${first.processor.brand} ${first.processor.model}` : 'por escolher'}`, bold: true },
    ...[...names.entries()].sort((a, b) => a[0] - b[0]).map(([k, n]) => ({ text: `Source ${sourceLetter(k)} · #${k + 1}: ${recorte.get(k)} · ${[...new Set(n)].join(', ')}` })),
    { text: backup.has('ports') ? 'Backup: nas portas livres de cada controladora' : backup.has('processor') ? 'Backup: controladoras em espelho' : 'Backup: desligado (só sinal principal)' },
    ...(lost ? [{ text: `+ ${lost} porta(s) que não cabem nesta folha`, bad: true }] : []),
    ...[...new Set(items.flatMap((i) => i.an.warnings))].map((w) => ({ text: `! ${w}`, bad: true })),
  ];
  const shown = Math.min(info.length, 8);
  notes(s, RIGHT_X, TOP, FRAME.x1 - RIGHT_X - 6, info, shown);
  const left = drawCards(s, cards, TOP - 4.2 * shown - 6, TB.y + TB.h + 3);
  if (left) s.text(`+ ${left} controladora(s) que não cabem nesta folha`, RIGHT_X, TB.y + TB.h + 1, 6.5, { color: RED });
}

const BOX_W = 56, BOX_ROW = 4.2, BOX_HEAD = 4.6;

/** Uma saída de um quadro (Socapex com o polvo de 6 canais, CE ou Schuko) com os circuitos que leva. */
function outletBox(s: Sheet, x: number, top: number, title: string, rows: { label: string; text: string; phase: number; free: boolean }[]): number {
  const h = BOX_HEAD + rows.length * BOX_ROW + 0.8;
  s.rect(x, top - h, BOX_W, h, 0.25);
  s.text(s.fit(title, 6.4, BOX_W - 2), x + 1, top - 3.5, 6.4, { bold: true });
  rows.forEach((r, i) => {
    const y = top - BOX_HEAD - (i + 1) * BOX_ROW;
    s.line(x, y + BOX_ROW, x + BOX_W, y + BOX_ROW, 0.08, GREY);
    s.rect(x + 0.8, y + 0.7, 2.6, BOX_ROW - 1.4, 0.1, hex(PHASE_COLORS[r.phase - 1]));
    s.text(r.label, x + 4.4, y + 1.1, 5.4, { color: GREY });
    s.text(s.fit(r.text, 5.8, BOX_W - 20), x + 17, y + 1.1, 5.8, { color: r.free ? GREY : BLACK });
  });
  return h;
}

/** Uma folha com a corrente de todos os ecrãs: desenho dos circuitos e, por quadro elétrico, as saídas usadas (Socapex com polvo, CE, Schuko). */
function powerSheetAll(s: Sheet, items: ScreenScenes[], plan: PowerPlan, roles: Map<string, string>, numbers: Map<string, number>): void {
  const wall = (c: { wall: string; wallName: string }): string => roles.get(c.wall) ?? c.wallName, ce = (c: { key: string; index: number }): string => `CE${numbers.get(c.key) ?? c.index + 1}`, ids = outletIds(plan);
  const A = art(), TOP = tablesTop(), BOTTOM = TB.y + TB.h + 3, W = FRAME.x1 - FRAME.x0 - 16;
  s.text(s.fit('LED Project — corrente (todos os ecrãs)', 11, A.w, true), A.x, FRAME.y1 - 9, 11, { bold: true });
  // só os quadros que levam circuitos (o plano usa o menor número que chega); sem circuitos nenhum, mostram-se todos
  const inUse = plan.boards.filter((bl) => bl.used > 0), shownBoards = inUse.length ? inUse : plan.boards;
  const totalW = items.reduce((n, i) => n + i.an.power.reduce((m, c) => m + c.watts, 0), 0), circuits = items.reduce((n, i) => n + i.an.power.filter((c) => c.pieces.length).length, 0);
  s.text(`${items.length} ecrã(s) · ${circuits} circuito(s) · ${int(totalW)} W · L1 ${num(plan.totalA[0], 1)} A · L2 ${num(plan.totalA[1], 1)} A · L3 ${num(plan.totalA[2], 1)} A${plan.boards.length ? ` · ${shownBoards.length} de ${plan.boards.length} quadro(s) em uso` : ''}`, A.x, FRAME.y1 - 13.5, 7, { color: GREY });
  const all = combineScenes(items.map((i) => ({ title: `${roles.get(i.scr.id) ?? i.scr.name} · ${int(i.an.power.reduce((n, c) => n + c.watts, 0))} W`, scene: i.pow })), A.w / (A.top - A.bottom));
  if (all) { drawScene(s, all, { x: A.x, y: A.bottom, w: A.w, h: A.top - A.bottom }); drawLegend(s, all.legend, FRAME.x1 - 8, FRAME.y1 - 10.3); }
  const warn = [...new Set([...plan.warnings, ...items.flatMap((i) => i.an.powerWarnings)])].slice(0, 3);
  notes(s, A.x, TOP, W, warn.map((w) => ({ text: `! ${w}`, bad: true })), warn.length);
  type Box = { title: string; rows: { label: string; text: string; phase: number; free: boolean }[] };
  const blocks = shownBoards.map((bl) => {
    const b = bl.board, used = plan.circuits.filter((c) => c.slot?.board === b.id), type = BOARD_TYPES[b.type];
    const byOut = new Map<string, typeof used>();
    for (const c of used) { const k = `${c.slot!.kind}${c.slot!.outlet}`; byOut.set(k, [...(byOut.get(k) ?? []), c]); }
    const tall: Box[] = [], small: Box[] = [];
    for (const cs of byOut.values()) {
      const sl = cs[0].slot!, name = `${OUTLETS[sl.kind].label} ${sl.outlet}`, id = ids.get(`${sl.board}:${sl.kind}${sl.outlet}`);
      if (sl.kind === 'soca') {
        const rows = SOCA_CHANNELS.map((ch, v) => { const c = cs.find((q) => q.slot!.via === v + 1); return { label: ch, text: c ? `${ce(c)} · ${wall(c)} · ${num(c.amps, 1)} A` : 'livre', phase: Math.ceil((v + 1) / 2), free: !c }; });
        tall.push({ title: `${id?.id ?? ''} · ${id?.title ?? name}`, rows });
      } else small.push({ title: `${id?.id ?? ''} · ${name}`, rows: cs.map((c) => ({ label: `L${c.slot!.phase}`, text: `${ce(c)} · ${wall(c)} · ${num(c.amps, 1)} A`, phase: c.slot!.phase, free: false })) });
    }
    // colunas: as saídas Socapex ocupam uma coluna cada; as CE/Schuko empilham-se até à altura de um polvo
    const colH = BOX_HEAD + 6 * BOX_ROW + 0.8, cols: Box[][] = tall.map((x) => [x]);
    let cur: Box[] = [], hh = 0;
    for (const x of small) {
      const h = BOX_HEAD + x.rows.length * BOX_ROW + 0.8 + 1.5;
      if (cur.length && hh + h > colH + 1.5) { cols.push(cur); cur = []; hh = 0; }
      cur.push(x); hh += h;
    }
    if (cur.length) cols.push(cur);
    const height = 10 + Math.max(0, ...cols.map((c) => c.reduce((n, x) => n + BOX_HEAD + x.rows.length * BOX_ROW + 0.8 + 1.5, 0))) ;
    const head = `QUADRO ${b.amps} A — ${b.name} · ${type?.feed ?? ''}`, sub = `L1 ${num(bl.phaseA[0], 1)} A · L2 ${num(bl.phaseA[1], 1)} A · L3 ${num(bl.phaseA[2], 1)} A · ${bl.used}/${bl.slots} vias${used.length ? '' : ' · sem circuitos'}`;
    return { head, sub, cols, w: Math.max(cols.length, 1) * (BOX_W + 3), h: height };
  });
  // os quadros dispõem-se em filas, lado a lado; por baixo do carimbo só se desce até à sua borda superior
  const floor = (x1: number): number => (x1 < TB.x - 2 ? FRAME.y0 + 6 : BOTTOM);
  let x = A.x, y = TOP - (warn.length ? warn.length * 4.2 + 2 : 0), shelf = 0, lost = 0;
  for (const bk of blocks) {
    if (x > A.x && x + bk.w > A.x + W) { x = A.x; y -= shelf + 3; shelf = 0; }
    if (y - bk.h < floor(x + bk.w)) { lost++; continue; }
    s.text(s.fit(bk.head, 7, bk.w - 3, true), x, y - 3, 7, { bold: true });
    s.text(s.fit(bk.sub, 6, bk.w - 3), x, y - 6.8, 6, { color: GREY });
    bk.cols.forEach((col, ci) => { let cy = y - 10; for (const bx of col) cy -= outletBox(s, x + ci * (BOX_W + 3), cy, bx.title, bx.rows) + 1.5; });
    x += bk.w + 4; shelf = Math.max(shelf, bk.h);
  }
  if (lost) s.text(`+ ${lost} quadro(s) que não cabem nesta folha`, A.x, TB.y + TB.h + 1, 6.5, { color: RED });
}

/** Folhas de sinal e de corrente de cada ecrã do LED Project que tem peças. */
/**
 * Folha do canvas em píxeis (`mode = 'canvas'`: cotas em px de cada ecrã e do conjunto) ou do pixel map
 * (`mode = 'dist'`: cada cabinet com porta·posição e uma borda à volta do sinal de cada controladora).
 */
export function pixelSheet(s: Sheet, project: Project, cat: Catalog, mode: 'dist' | 'canvas' = 'dist'): void {
  const lp = ledProjectOf(project), cabs = cabinetList(project, cat), sc = pixelScene(lp, cabs, cat, project.settings, mode);
  const A = art();
  s.text(s.fit(mode === 'canvas' ? 'LED Project — canvas em píxeis (cotas)' : 'LED Project — pixel map e distribuição de sinal', 11, A.w, true), A.x, FRAME.y1 - 9, 11, { bold: true });
  if (!sc) return;
  const lay = layoutCanvas(lp.screens, cabs, lp.canvas.gap), live = lp.screens.filter((x) => x.pieces.length);
  const lim = live.length ? analyzeScreen(live[0], cabs, cat, project.settings).limit : null;
  const limit = mode === 'dist' && lim && Number.isFinite(lim.w) ? ` · sinal máximo por controladora ${int(lim.w)} × ${Number.isFinite(lim.h) ? int(lim.h) : '—'} px` : '';
  s.text(`${int(lay.w)} × ${int(lay.h)} px de canvas · ${live.length} ecrã(s) · intervalo ${lp.canvas.gap} px${limit}`, A.x, FRAME.y1 - 13.5, 7, { color: GREY });
  drawScene(s, sc, { x: A.x, y: TB.y + TB.h + 14, w: A.w, h: A.top - (TB.y + TB.h + 14) });
}

/** Canvas para os criativos de GFX: «offsets» com os blocos No Content, ou «final» com os ecrãs encostados. */
export function creativeSheet(s: Sheet, project: Project, cat: Catalog, mode: 'offsets' | 'final'): void {
  const lp = ledProjectOf(project), cabs = cabinetList(project, cat), sc = creativeScene(lp, cabs, mode);
  const A = art();
  s.text(s.fit(mode === 'offsets' ? 'LED Project — canvas para criativos (com offsets)' : 'LED Project — canvas para criativos (formato final)', 11, A.w, true), A.x, FRAME.y1 - 9, 11, { bold: true });
  if (!sc) return;
  const lay = layoutCanvas(mode === 'final' ? lp.screens.map((x) => ({ ...x, gapMm: undefined })) : lp.screens, cabs, mode === 'final' ? 0 : lp.canvas.gap);
  s.text(`${int(lay.w)} × ${int(lay.h)} px · ${mode === 'offsets' ? 'os blocos No Content são espaço sem LED: o criativo leva-os, o ecrã não' : 'só o conteúdo dos ecrãs, sem os intervalos'}`, A.x, FRAME.y1 - 13.5, 7, { color: GREY });
  drawScene(s, sc, { x: A.x, y: TB.y + TB.h + 14, w: A.w, h: A.top - (TB.y + TB.h + 14) });
}

export function drawLedProjectSheets(newSheet: (title: string) => Sheet, project: Project, cat: Catalog, plan: PowerPlan): void {
  const cabs = cabinetList(project, cat);
  if (ledProjectOf(project).screens.some((x) => x.pieces.length)) {
    pixelSheet(newSheet('LED Project — canvas em píxeis'), project, cat, 'canvas');
    const lpc = ledProjectOf(project), live = lpc.screens.filter((x) => x.pieces.length), off = layoutCanvas(lpc.screens, cabs, lpc.canvas.gap);
    const shown = off.screens.filter((x) => x.w), apart = shown.some((x, i) => i > 0 && x.x > shown[i - 1].x + shown[i - 1].w);
    if (apart) creativeSheet(newSheet('LED Project — canvas para criativos (com offsets)'), project, cat, 'offsets');
    if (apart || live.length > 1) creativeSheet(newSheet('LED Project — canvas para criativos (formato final)'), project, cat, 'final');
    pixelSheet(newSheet('LED Project — pixel map'), project, cat, 'dist');
  }
  const lpAll = ledProjectOf(project), all = analyzeLedProject(lpAll, cabs, cat, project.settings);
  const pn = projectPortNumbers(lpAll, cabs, all), cn = circuitNumbers(lpAll, all), scenes: ScreenScenes[] = [];
  for (const scr of lpAll.screens) {
    if (!scr.pieces.length) continue;
    const an = all.get(scr.id)!, sig = signalScene(scr, cabs, cat, project.settings, an, { main: pn.main.get(scr.id) ?? new Map(), backup: pn.backup.get(scr.id) ?? new Map() }), pow = powerScene(scr, cabs, cat, project.settings, plan, { numbers: cn });
    if (sig && pow) scenes.push({ scr, an, sig, pow });
  }
  if (!scenes.length) return;
  // uma folha com o sinal de todos os ecrãs e outra com a corrente de todos
  const roles = screenRoles(lpAll, cabs);
  signalSheetAll(newSheet('LED Project — sinal'), scenes, roles);
  powerSheetAll(newSheet('LED Project — corrente'), scenes, plan, roles, cn);
}
