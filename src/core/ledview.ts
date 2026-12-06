// LED Project: desenho das vistas Signal, Power e Pixel map como uma «cena» neutra (polígonos, linhas, textos, etiquetas).
// A app desenha-a em SVG (tema escuro) e o PDF com pdf-lib (tema claro): sai igual nos dois por construção.
import type { Catalog } from './db';
import { BACKUP_COLOR } from './diagram';
import { CabinetDef, LedProject, LedScreen, PieceKind, screenTotals } from './ledproject';
import { layoutCanvas } from './ledprojectcanvas';
import { analyzeLedProject } from './ledgroup';
import { SOURCE_COLORS, screenRoleName, screenRoles } from './ledroles';
import { ScreenAnalysis, analyzeScreen, chainPath } from './ledsignal';
import { piecePolygon } from './ledshape';
import { PHASE_COLORS, PowerPlan } from './power';
import { OutletId, outletIds } from './powernumbering';
import { CHAIN_COLORS } from './wiring';

export type Pt = [number, number];
/** Cores simbólicas que cada desenhador resolve pelo seu tema: 'ink' (traço e texto), 'bg' (fundo), 'grid' (grelha suave), 'mute' (texto secundário). */
export type Prim =
  | { k: 'poly'; pts: Pt[]; fill: string; op: number; stroke: string; sw: number }
  | { k: 'line'; pts: Pt[]; color: string; sw: number; dash?: [number, number] }
  | { k: 'text'; x: number; y: number; text: string; size: number; color: string; bold?: boolean; anchor: 'l' | 'c' | 'r'; halo?: boolean }
  | { k: 'tag'; x: number; y: number; w: number; h: number; text: string; size: number; fill: string; color: string; border?: string; dashed?: boolean };
export interface LegendItem { text: string; color: string; dashed?: boolean }
/** Coordenadas com o eixo Y para baixo, em mm (Signal, Power) ou em píxeis (Pixel map); `x y w h` é a caixa de vista, já com margens. */
export interface Scene { unit: 'mm' | 'px'; x: number; y: number; w: number; h: number; prims: Prim[]; legend: LegendItem[] }

export const UNASSIGNED = '#6b7480';
type Settings = Parameters<typeof analyzeScreen>[3];
interface Shape { id: string; poly: Pt[]; cx: number; cy: number; tag: string }
interface Rect { x: number; y: number; w: number; h: number }

export const kindTag = (c: CabinetDef): string => {
  const n = Math.round(Math.max(c.w, c.h) / 10), k: PieceKind = c.kind;
  return k === 'triangle' ? `TR${n}` : k === 'quarter' ? `QT${n}` : k === 'strip' ? `ST${n}` : '';
};
const pad2 = (n: number): string => String(n).padStart(2, '0');
const bboxOf = (pts: Pt[]): Rect => {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};
const centreOf = (poly: Pt[], rect: boolean): Pt => {
  if (rect) { const b = bboxOf(poly); return [b.x + b.w / 2, b.y + b.h / 2]; }
  return [poly.reduce((t, p) => t + p[0], 0) / poly.length, poly.reduce((t, p) => t + p[1], 0) / poly.length];
};
const median = (a: number[]): number => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 1; };
const lum = (hex: string): number => { const v = parseInt(hex.slice(1), 16); return 0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255); };
/** Cor do texto sobre um fundo: branco, ou escuro quando o fundo é claro (o amarelo da fase L2). */
export const textOn = (bg: string): string => (bg.startsWith('#') && lum(bg) > 150 ? '#111111' : '#ffffff');

/** Etiqueta de uma porta: `S1`; só leva a unidade (`S1/2`) quando as portas passam de uma controladora para outra. */
export function portTag(an: ScreenAnalysis, gi: number, backup = false): string {
  const proc = backup ? an.backup.processor ?? an.processor : an.processor, eth = proc?.led?.ethPorts ?? 0;
  if (!eth) return `S${gi + 1}`;
  const unit = Math.floor(gi / eth), lastUsed = an.data.reduce((m, c, i) => (c.pieces.length ? i : m), -1);
  const units = backup ? (an.backup.mode === 'processor' ? an.backup.processors : Math.floor(Math.max(lastUsed, ...an.backup.ports) / eth) + 1) : Math.floor(lastUsed / eth) + 1;
  return `S${(gi % eth) + 1}${units > 1 || unit > 0 ? `/${unit + 1}` : ''}`;
}

function shapesOf(s: LedScreen, cabs: CabinetDef[]): Shape[] {
  const byCab = new Map(cabs.map((c) => [c.id, c])), out: Shape[] = [];
  for (const pc of s.pieces) {
    const cab = byCab.get(pc.cabinet);
    if (!cab) continue;
    const poly = piecePolygon(pc, cab).map(([x, y]): Pt => [x, -y]), c = centreOf(poly, cab.kind === 'rect' || cab.kind === 'strip');
    out.push({ id: pc.id, poly, cx: c[0], cy: c[1], tag: kindTag(cab) });
  }
  return out;
}

export { SOURCE_COLORS };
/** 0 → A, 25 → Z, 26 → AA… */
export const sourceLetter = (k: number): string => (k >= 26 ? sourceLetter(Math.floor(k / 26) - 1) : '') + String.fromCharCode(65 + (k % 26));
const tagSize = (text: string, size: number): { w: number; h: number } => ({ w: text.length * size * 0.62 + size * 0.9, h: size * 1.6 });

/** Cabinet: contorno, preenchimento, `texto` (porta·posição) e, nas peças especiais, o tipo por baixo. */
function pieceDraw(prims: Prim[], sh: Shape, o: { fill: string; op: number; stroke: string; u: number; label?: string; labelColor: string; halo?: boolean }, texts: Prim[] = prims): void {
  const u = o.u;
  prims.push({ k: 'poly', pts: sh.poly, fill: o.fill, op: o.op, stroke: o.stroke, sw: u * 0.014 });
  // Texto centrado no cabinet (a linha de base fica meia altura de letra abaixo do centro); com o tipo da peça por baixo, as duas linhas centram-se em conjunto.
  if (o.label) texts.push({ k: 'text', x: sh.cx, y: sh.tag ? sh.cy - u * 0.01 : sh.cy + u * 0.07, text: o.label, size: u * 0.2, color: o.labelColor, anchor: 'c', bold: true, halo: o.halo ?? true });
  if (sh.tag) texts.push({ k: 'text', x: sh.cx, y: sh.cy + (o.label ? u * 0.15 : u * 0.05), text: sh.tag, size: u * 0.14, color: 'mute', anchor: 'c' });
}

/** Posição de uma etiqueta junto ao contorno do ecrã (do lado mais perto de `from`); se tapar outra já posta, recua uma fila para fora. */
function outside(from: Pt, bb: Rect, taken: Rect[], w: number, h: number, gap: number): Pt {
  const d = [from[0] - bb.x, bb.x + bb.w - from[0], from[1] - bb.y, bb.y + bb.h - from[1]], side = d.indexOf(Math.min(...d));
  for (let i = 0; i < 80; i++) {
    const off = gap + i * (side < 2 ? w * 1.08 : h * 1.15);
    const c: Pt = side === 0 ? [bb.x - off - w / 2, from[1]] : side === 1 ? [bb.x + bb.w + off + w / 2, from[1]] : side === 2 ? [from[0], bb.y - off - h / 2] : [from[0], bb.y + bb.h + off + h / 2];
    const r = { x: c[0] - w / 2, y: c[1] - h / 2, w, h };
    if (!taken.some((q) => r.x < q.x + q.w && r.x + r.w > q.x && r.y < q.y + q.h && r.y + r.h > q.y)) { taken.push(r); return c; }
  }
  return [from[0], from[1]];
}

/** Etiqueta de entrada (`S1 in`) fora do ecrã, ligada ao ponto por uma linha pontilhada. */
function entryTag(prims: Prim[], taken: Rect[], bb: Rect, from: Pt, text: string, u: number, o: { fill: string; color: string; border?: string; dashed?: boolean }): void {
  const size = u * 0.17, { w, h } = tagSize(text, size), c = outside(from, bb, taken, w, h, u * 0.5);
  prims.push({ k: 'line', pts: [from, c], color: o.border ?? o.fill, sw: u * 0.02, dash: [u * 0.06, u * 0.08] });
  prims.push({ k: 'tag', x: c[0], y: c[1], w, h, text, size, fill: o.fill, color: o.color, border: o.border, dashed: o.dashed });
}

/** Percurso de uma cadeia com uma seta a meio de cada troço; saltos entre peças afastadas a tracejado. */
function pathDraw(prims: Prim[], pts: Pt[], color: string, u: number, dash?: [number, number], arrows = true): void {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], z = pts[i], dx = z[0] - a[0], dy = z[1] - a[1], len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
    const jump = len > u * 1.6;
    prims.push({ k: 'line', pts: [a, z], color, sw: u * 0.05, dash: dash ?? (jump ? [u * 0.18, u * 0.1] : undefined) });
    if (!arrows) continue;
    const mx = (a[0] + z[0]) / 2, my = (a[1] + z[1]) / 2, l = u * 0.17, wd = u * 0.1;
    prims.push({ k: 'poly', pts: [[mx + ux * l, my + uy * l], [mx - ux * l * 0.4 - uy * wd, my - uy * l * 0.4 + ux * wd], [mx - ux * l * 0.4 + uy * wd, my - uy * l * 0.4 - ux * wd]], fill: color, op: 1, stroke: color, sw: 0 });
  }
}

/** Caixa de vista: tudo o que foi desenhado (etiquetas incluídas) mais uma margem. */
function frame(prims: Prim[], unit: 'mm' | 'px', u: number, legend: LegendItem[], margin = 0.5): Scene {
  const pts: Pt[] = [];
  for (const p of prims) {
    if (p.k === 'poly' || p.k === 'line') pts.push(...p.pts);
    else if (p.k === 'tag') pts.push([p.x - p.w / 2, p.y - p.h / 2], [p.x + p.w / 2, p.y + p.h / 2]);
    else { const w = p.text.length * p.size * 0.6; pts.push([p.anchor === 'l' ? p.x : p.anchor === 'c' ? p.x - w / 2 : p.x - w, p.y - p.size], [p.anchor === 'l' ? p.x + w : p.anchor === 'c' ? p.x + w / 2 : p.x, p.y + p.size * 0.3]); }
  }
  const b = bboxOf(pts), m = u * margin;
  return { unit, x: b.x - m, y: b.y - m, w: b.w + 2 * m, h: b.h + 2 * m, prims, legend };
}

/** Grelha suave de 500 mm por baixo do desenho. */
function gridDraw(prims: Prim[], bb: Rect, u: number): void {
  const m = 500, x0 = Math.floor((bb.x - u) / m) * m, x1 = bb.x + bb.w + u, y0 = Math.floor((bb.y - u) / m) * m, y1 = bb.y + bb.h + u;
  const g: Prim[] = [];
  for (let x = x0; x <= x1; x += m) g.push({ k: 'line', pts: [[x, y0], [x, y1]], color: 'grid', sw: u * 0.008 });
  for (let y = y0; y <= y1; y += m) g.push({ k: 'line', pts: [[x0, y], [x1, y]], color: 'grid', sw: u * 0.008 });
  prims.unshift(...g);
}

interface ChainView { pieces: string[] }
interface Layer {
  chains: ChainView[]; name: (ci: number) => string; color: (ci: number) => string; tag?: (ci: number) => { text: string; fill: string }; legend: LegendItem[];
  /** Linhas de dados dentro de cada cabinet retangular (Signal): `C:1`, `S:1`, `RV:5`… Só as que cabem; com menos de duas fica a etiqueta simples. */
  block?: (pieceId: string, ci: number, pos: number) => string[];
}

/** Marcador quadrado com o número (ou letra) numa peça: legível à distância e igual na app e no PDF; encolhe com o cabinet. */
export const MARK_BLACK = '#111111', MARK_RED = '#dc2626';
function marker(prims: Prim[], sh: Shape, text: string, u: number, fill: string, at: 'tl' | 'br' = 'tl'): void {
  const b = bboxOf(sh.poly), h = Math.min(u * 0.3, Math.min(b.w, b.h) * 0.4), size = h * 0.64, w = Math.max(h, text.length * size * 0.62 + size * 0.6), m = u * 0.04;
  prims.push({ k: 'tag', x: at === 'tl' ? b.x + w / 2 + m : b.x + b.w - w / 2 - m, y: at === 'tl' ? b.y + h / 2 + m : b.y + b.h - h / 2 - m, w, h, text, size, fill, color: '#ffffff', border: '#ffffff' });
}

/** Linhas de dados empilhadas e centradas num cabinet retangular, com a letra a encolher para a mais larga caber; devolve falso se não cabem pelo menos duas. */
function blockDraw(texts: Prim[], sh: Shape, lines: string[], u: number): boolean {
  const b = bboxOf(sh.poly), longest = Math.max(...lines.map((l) => l.length));
  const size = Math.min(u * 0.13, (b.w * 0.92) / (longest * 0.62)), step = size * 1.3, fit = Math.min(lines.length, Math.floor((b.h * 0.92) / step));
  if (fit < 2) return false;
  const top = sh.cy - ((fit - 1) * step) / 2 + size * 0.35;
  lines.slice(0, fit).forEach((text, i) => texts.push({ k: 'text', x: sh.cx, y: top + i * step, text, size, color: 'ink', anchor: 'c', halo: false }));
  return true;
}

/** Desenho comum a Signal e Power: peças com etiqueta, percursos e etiquetas de entrada. */
function wiringScene(scr: LedScreen, cabs: CabinetDef[], an: ScreenAnalysis, L: Layer, extra?: (prims: Prim[], taken: Rect[], bb: Rect, u: number) => void): Scene | null {
  const shapes = shapesOf(scr, cabs);
  if (!shapes.length) return null;
  const u = median(shapes.map((s) => { const b = bboxOf(s.poly); return Math.min(b.w, b.h); })) || 100;
  const owner = new Map<string, { ci: number; pos: number }>();
  L.chains.forEach((c, ci) => c.pieces.forEach((id, i) => owner.set(id, { ci, pos: i + 1 })));
  const prims: Prim[] = [], labels: Prim[] = [], bb = bboxOf(shapes.flatMap((s) => s.poly));
  for (const sh of shapes) {
    const o = owner.get(sh.id);
    if (!o) { pieceDraw(prims, sh, { fill: UNASSIGNED, op: 0.3, stroke: UNASSIGNED, u, labelColor: 'mute' }, labels); continue; }
    const lines = L.block && !sh.tag ? L.block(sh.id, o.ci, o.pos) : null;
    pieceDraw(prims, sh, { fill: L.color(o.ci), op: 0.16, stroke: L.color(o.ci), u, label: lines ? undefined : `${L.name(o.ci)}·${pad2(o.pos)}`, labelColor: 'ink' }, labels);
    if (lines && !blockDraw(labels, sh, lines, u)) labels.push({ k: 'text', x: sh.cx, y: sh.cy + u * 0.07, text: `${L.name(o.ci)}·${pad2(o.pos)}`, size: u * 0.2, color: 'ink', anchor: 'c', bold: true, halo: true });
  }
  const byId = new Map(shapes.map((s) => [s.id, s]));
  const taken: Rect[] = [];
  L.chains.forEach((c, ci) => {
    if (!c.pieces.length) return;
    const pts = chainPath(c.pieces, scr, cabs).map((p): Pt => [p.x, -p.y]);
    pathDraw(prims, pts, L.color(ci), u);
    const first = byId.get(c.pieces[0]);
    if (!first) return;
    const t = L.tag?.(ci) ?? { text: L.name(ci), fill: L.color(ci) };
    entryTag(prims, taken, bb, pts[0] ?? [first.cx, first.cy], t.text, u, { fill: t.fill, color: textOn(t.fill) });
  });
  extra?.(prims, taken, bb, u);
  prims.push(...labels);
  gridDraw(prims, bb, u);
  return frame(prims, 'mm', u, L.legend);
}

/** Início (verde) e fim (vermelho) de cada cadeia, como no SmartLCT. */
export const START_COLOR = '#16a34a', END_COLOR = '#dc2626';
const dot = (c: Pt, r: number, fill: string): Prim => ({ k: 'poly', pts: Array.from({ length: 12 }, (_, i): Pt => [c[0] + r * Math.cos((i * Math.PI) / 6), c[1] + r * Math.sin((i * Math.PI) / 6)]), fill, op: 1, stroke: '#ffffff', sw: r * 0.3 });

/** Vista Signal de um ecrã: uma cadeia por porta de START (verde) a STOP (vermelho), cinco linhas de dados por cabinet, contorno tracejado por controladora e o backup planeado. */
export function signalScene(scr: LedScreen, cabs: CabinetDef[], cat: Catalog, settings: Settings, analysis?: ScreenAnalysis, nums?: { main: Map<number, number>; backup: Map<number, string> }): Scene | null {
  const an = analysis ?? analyzeScreen(scr, cabs, cat, settings);
  const used = an.data.map((c, i) => ({ c, i })).filter((x) => x.c.pieces.length);
  const unitOf = (ci: number) => an.units.find((q) => q.chains.includes(ci)), ctl = (ci: number): number => an.group.base + (unitOf(ci)?.index ?? 0) + 1;
  const legend: LegendItem[] = used.map((x) => ({ text: portTag(an, x.i), color: CHAIN_COLORS[x.i % CHAIN_COLORS.length] }));
  for (const q of an.units) if (q.pieces) legend.push({ text: `C:${an.group.base + q.index + 1}`, color: SOURCE_COLORS[(an.group.base + q.index) % SOURCE_COLORS.length], dashed: true });
  if (an.backup.mode !== 'none') legend.push({ text: 'Backup', color: BACKUP_COLOR, dashed: true });
  const byCab = new Map(cabs.map((c) => [c.id, c])), pieceOf = new Map(scr.pieces.map((q) => [q.id, q]));
  return wiringScene(scr, cabs, an, {
    chains: an.data, name: (ci) => portTag(an, ci), color: (ci) => CHAIN_COLORS[ci % CHAIN_COLORS.length],
    tag: (ci) => ({ text: `${portTag(an, ci)} in`, fill: CHAIN_COLORS[ci % CHAIN_COLORS.length] }), legend,
    block: (id, ci, pos) => {
      const pc = pieceOf.get(id), cab = pc && byCab.get(pc.cabinet);
      if (!pc || !cab) return [];
      const [rw, rh] = pc.rot === 90 || pc.rot === 270 ? [cab.res[1], cab.res[0]] : cab.res;
      return [`C:${ctl(ci)}`, portTag(an, ci).replace(/\/.*/, '').replace(/^S/, 'S:'), `RV:${pos}`, `A:${pc.rot}°`, `WH:${rw}×${rh}`];
    },
  }, (prims, taken, bb, u) => {
    const shapes = shapesOf(scr, cabs), byId = new Map(shapes.map((s) => [s.id, s]));
    // contorno tracejado à volta das peças de cada controladora
    for (const q of an.units) {
      const polys = q.chains.flatMap((ci) => an.data[ci]?.pieces ?? []).flatMap((id) => byId.get(id)?.poly ?? []);
      if (!polys.length) continue;
      const b = bboxOf(polys), m = u * 0.03, col = SOURCE_COLORS[(an.group.base + q.index) % SOURCE_COLORS.length];
      prims.push({ k: 'line', pts: [[b.x - m, b.y - m], [b.x + b.w + m, b.y - m], [b.x + b.w + m, b.y + b.h + m], [b.x - m, b.y + b.h + m], [b.x - m, b.y - m]], color: col, sw: u * 0.035, dash: [u * 0.2, u * 0.12] });
    }
    // início e fim de cada cadeia
    const markers: (() => void)[] = [];
    for (const { c, i } of used) {
      const pts = chainPath(c.pieces, scr, cabs).map((p): Pt => [p.x, -p.y]);
      if (!pts.length) continue;
      prims.push(dot(pts[0], u * 0.09, START_COLOR), dot(pts[pts.length - 1], u * 0.09, END_COLOR));
      // número da cadeia no projeto no primeiro cabinet e, com backup, a letra da porta de backup no último
      const first = byId.get(c.pieces[0]), last = byId.get(c.pieces[c.pieces.length - 1]), bkLetter = nums ? nums.backup.get(i) : an.backup.mode !== 'none' && (an.backup.ports[i] ?? -1) >= 0 ? sourceLetter(i) : undefined;
      if (first) markers.push(() => marker(prims, first, String(nums?.main.get(i) ?? i + 1), u, MARK_BLACK));
      if (last && bkLetter) markers.push(() => marker(prims, last, bkLetter, u, MARK_RED, 'br'));
    }
    markers.forEach((m) => m());
    if (an.backup.mode === 'none') return;
    an.data.forEach((c, ci) => {
      if (!c.pieces.length || an.backup.ports[ci] === undefined || an.backup.ports[ci] < 0) return;
      const pts = chainPath(c.pieces, scr, cabs).map((p): Pt => [p.x + u * 0.09, -p.y + u * 0.09]);
      pathDraw(prims, pts, BACKUP_COLOR, u, [u * 0.12, u * 0.1], false);
      const last = byId.get(c.pieces[c.pieces.length - 1]);
      if (last) entryTag(prims, taken, bb, [last.cx, last.cy], `B·${portTag(an, an.backup.ports[ci], an.backup.mode === 'processor')} in`, u, { fill: 'bg', color: BACKUP_COLOR, border: BACKUP_COLOR, dashed: true });
    });
  });
}

/** Vista Power de um ecrã: um circuito por cor de fase (com o plano de quadros), marcador com o número da CE no início, etiqueta `C7 · L1` e, por cada saída do quadro (polvo), um contorno tracejado com a etiqueta `ID.nn`. */
export function powerScene(scr: LedScreen, cabs: CabinetDef[], cat: Catalog, settings: Settings, plan?: PowerPlan, opts?: { numbers?: Map<string, number> }): Scene | null {
  const an = analyzeScreen(scr, cabs, cat, settings);
  const slotOf = (ci: number) => plan?.circuits.find((q) => q.key === `${scr.id}:${ci}`)?.slot ?? null;
  const no = (ci: number): number => opts?.numbers?.get(`${scr.id}:${ci}`) ?? ci + 1;
  const color = (ci: number): string => { const sl = slotOf(ci); return sl ? PHASE_COLORS[sl.phase - 1] : CHAIN_COLORS[ci % CHAIN_COLORS.length]; };
  const legend: LegendItem[] = plan ? PHASE_COLORS.map((c, i) => ({ text: `L${i + 1}`, color: c })) : [];
  const ids = plan ? outletIds(plan) : new Map<string, OutletId>();
  return wiringScene(scr, cabs, an, {
    chains: an.power, name: (ci) => `C${no(ci)}`, color,
    tag: (ci) => { const sl = slotOf(ci); return { text: sl ? `C${no(ci)} · L${sl.phase}` : `C${no(ci)}`, fill: color(ci) }; }, legend,
  }, (prims, _taken, _bb, u) => {
    const byId = new Map(shapesOf(scr, cabs).map((x) => [x.id, x]));
    an.power.forEach((c, ci) => { const first = byId.get(c.pieces[0]); if (first) marker(prims, first, String(no(ci)), u, MARK_BLACK); });
    // contorno por saída do quadro (polvo Socapex, CE…) à volta dos cabinets que ela alimenta neste ecrã
    const byOutlet = new Map<string, string[]>();
    an.power.forEach((c, ci) => { const sl = slotOf(ci); if (sl) { const k = `${sl.board}:${sl.kind}${sl.outlet}`; byOutlet.set(k, [...(byOutlet.get(k) ?? []), ...c.pieces]); } });
    for (const [k, pieces] of byOutlet) {
      const polys = pieces.flatMap((id) => byId.get(id)?.poly ?? []), info = ids.get(k);
      if (!polys.length || !info) continue;
      const b = bboxOf(polys), m = u * 0.05, n = Number(info.id.slice(3)), col = SOURCE_COLORS[(n - 1) % SOURCE_COLORS.length];
      prims.push({ k: 'line', pts: [[b.x - m, b.y - m], [b.x + b.w + m, b.y - m], [b.x + b.w + m, b.y + b.h + m], [b.x - m, b.y + b.h + m], [b.x - m, b.y - m]], color: col, sw: u * 0.035, dash: [u * 0.2, u * 0.12] });
      const size = u * 0.2, tw = info.id.length * size * 0.62 + size * 0.9, th = size * 1.6;
      prims.push({ k: 'tag', x: b.x - m + tw / 2, y: b.y - m - th / 2 - u * 0.02, w: tw, h: th, text: info.id, size, fill: col, color: '#ffffff' });
    }
  });
}

const niceStep = (span: number): number => [64, 128, 256, 512, 1024, 2048, 4096].find((s) => span / s <= 10) ?? 8192;

const bold = (x: number, y: number, text: string, size: number, anchor: 'l' | 'c' | 'r', color = 'ink'): Prim => ({ k: 'text', x, y, text, size, color, anchor, bold: true, halo: true });

/**
 * Fila de cada etiqueta (alinhada à esquerda em `x`, por ordem crescente de x) para que não se sobreponham: a fila 0 é a mais
 * próxima do ecrã; uma etiqueta que tape o início de outras sobe acima delas, assim as linhas de chamada nunca atravessam texto.
 */
function stagger(items: { x: number; text: string }[], size: number): number[] {
  const rows: number[] = [], wide = (s: string): number => s.length * size * 0.66 + size * 0.5;
  for (let i = items.length - 1; i >= 0; i--) {
    let r = 0;
    for (let j = i + 1; j < items.length; j++) if (items[j].x < items[i].x + wide(items[i].text)) r = Math.max(r, rows[j] + 1);
    rows[i] = r;
  }
  return rows;
}

/**
 * Texto de um ecrã centrado em `cx`, em várias linhas quebradas à largura `w` do ecrã; a letra encolhe (até 55 %) até a palavra mais comprida caber,
 * por isso nunca toca nos vizinhos. Por cima, a última linha assenta em `y`; por baixo, a primeira.
 */
function caption(prims: Prim[], cx: number, w: number, segs: string[], fs: number, y: number, below: boolean): void {
  const cw = Math.max(w - fs * 0.4, fs), longestOf = (ss: string[]): number => Math.max(...ss.flatMap((s) => s.split(' ')).map((x) => x.length));
  // «\u2009» é um espaço que só quebra quando o grupo não cabe nem com a letra no tamanho mínimo (ecrãs muito estreitos)
  const keep = segs.map((s) => s.replace(/\u2009/g, '\u00a0'));
  segs = cw / (longestOf(keep) * 0.66) < fs * 0.55 ? segs.map((s) => s.replace(/\u2009/g, ' ')) : keep;
  const longest = longestOf(segs);
  const ls = Math.max(fs * 0.55, Math.min(fs, cw / (longest * 0.66))), lines = segs.flatMap((s) => wrapWords(s, cw, ls));
  lines.forEach((text, i) => prims.push(bold(cx, below ? y + i * ls * 1.25 : y - (lines.length - 1 - i) * ls * 1.25, text.replace(/\u00a0/g, ' '), ls, 'c')));
}

/** Quebra `text` em linhas de no máximo `width` (largura estimada a 0,66 × tamanho por letra), só nos espaços. */
function wrapWords(text: string, width: number, size: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const w of text.split(' ')) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && next.length * size * 0.66 > width) { out.push(cur); cur = w; } else cur = next;
  }
  if (cur) out.push(cur);
  return out;
}

/** Cota horizontal: linha entre `x0` e `x1` à altura `y`, traços nas pontas, linhas de chamada desde `edge` e o valor por cima. */
function dimH(prims: Prim[], x0: number, x1: number, y: number, edge: number, text: string, fs: number, color = 'ink'): void {
  const t = fs * 0.35, sw = fs * 0.06;
  const dash: [number, number] = [fs * 0.3, fs * 0.3];
  prims.push({ k: 'line', pts: [[x0, edge], [x0, y + t]], color: 'mute', sw: sw * 0.5, dash }, { k: 'line', pts: [[x1, edge], [x1, y + t]], color: 'mute', sw: sw * 0.5, dash },
    { k: 'line', pts: [[x0, y], [x1, y]], color, sw }, { k: 'line', pts: [[x0, y - t], [x0, y + t]], color, sw }, { k: 'line', pts: [[x1, y - t], [x1, y + t]], color, sw });
  if (text) prims.push(bold((x0 + x1) / 2, y - fs * 0.35, text, fs, 'c', color));
}
/** Cotas em píxeis e em metros do canvas, em cores diferentes para se distinguirem. */
const PX_COLOR = '#1d4ed8', M_COLOR = '#b45309';
const metres = (mm: number): string => `${(mm / 1000).toFixed(2).replace('.', ',')} m`;

/**
 * Cotas em metros do canvas: uma fila com os ecrãs e os espaços entre eles, o conjunto e, à direita, a altura. O valor fica por cima da
 * cota; se não cabe no segmento passa para baixo, em filas escalonadas.
 */
function metreDims(prims: Prim[], lp: LedProject, cabs: CabinetDef[], Lay: ReturnType<typeof layoutCanvas>, fs: number, row: number): void {
  const live = Lay.screens.map((s, i) => ({ s, scr: lp.screens[i], t: screenTotals(lp.screens[i], cabs) })).filter((x) => x.s.w);
  const segs: { x0: number; x1: number; mm: number; gap: boolean }[] = [];
  let end = 0, totalMm = 0;
  for (const { s, scr, t } of live) {
    if (s.x > end) { const mm = scr.gapMm ?? (s.x - end) * (t.widthMm / s.w); segs.push({ x0: end, x1: s.x, mm, gap: true }); totalMm += mm; }
    segs.push({ x0: s.x, x1: s.x + s.w, mm: t.widthMm, gap: false }); totalMm += t.widthMm; end = s.x + s.w;
  }
  const lw = (text: string): number => text.length * fs * 0.66 + fs * 0.5;
  const y = Lay.h + fs * (2.6 + 2.4 * row), low: { x: number; text: string; gap: boolean }[] = [];
  for (const g of segs) {
    const text = metres(g.mm), col = M_COLOR;
    if (g.x1 - g.x0 >= lw(text)) dimH(prims, g.x0, g.x1, y, Lay.h, text, fs, col);
    else { dimH(prims, g.x0, g.x1, y, Lay.h, '', fs, col); low.push({ x: (g.x0 + g.x1) / 2 - lw(text) / 2, text, gap: g.gap }); }
  }
  const rows = stagger(low, fs);
  low.forEach((l, i) => {
    const ty = y + fs * (1.6 + rows[i] * 1.5);
    prims.push(bold(l.x + lw(l.text) / 2, ty, l.text, fs, 'c', M_COLOR));
    if (rows[i] > 0) prims.push({ k: 'line', pts: [[l.x + lw(l.text) / 2, y + fs * 0.4], [l.x + lw(l.text) / 2, ty - fs * 1.1]], color: 'mute', sw: fs * 0.05, dash: [fs * 0.3, fs * 0.3] });
  });
  const extra = low.length ? Math.max(...rows) + 1 : 0, ny = row + 1 + extra * 0.65;
  if (live.length > 1) dimH(prims, 0, Lay.w, Lay.h + fs * (2.6 + 2.4 * ny), Lay.h, `Canvas ${metres(totalMm)}`, fs, M_COLOR);
}
/** Cota vertical: o valor fica à direita da linha. */
function dimV(prims: Prim[], y0: number, y1: number, x: number, edge: number, text: string, fs: number, color = 'ink', left = false): void {
  const t = fs * 0.35, sw = fs * 0.06;
  const dash: [number, number] = [fs * 0.3, fs * 0.3];
  prims.push({ k: 'line', pts: [[edge, y0], [x + t, y0]], color: 'mute', sw: sw * 0.5, dash }, { k: 'line', pts: [[edge, y1], [x + t, y1]], color: 'mute', sw: sw * 0.5, dash },
    { k: 'line', pts: [[x, y0], [x, y1]], color, sw }, { k: 'line', pts: [[x - t, y0], [x + t, y0]], color, sw }, { k: 'line', pts: [[x - t, y1], [x + t, y1]], color, sw },
    bold(left ? x - fs * 0.7 : x + fs * 0.7, (y0 + y1) / 2 + fs * 0.35, text, fs, left ? 'r' : 'l', color));
}

export { screenRoleName, screenRoles } from './ledroles';

/** Tipos de cabinet de um ecrã: «Marca Modelo» (sem o código entre parênteses), ou «3 × A, 1 × B» se houver mais de um. */
function cabinetKinds(scr: LedScreen, cabs: CabinetDef[]): string {
  const byId = new Map(cabs.map((c) => [c.id, c])), counts = new Map<string, number>();
  for (const p of scr.pieces) if (byId.has(p.cabinet)) counts.set(p.cabinet, (counts.get(p.cabinet) ?? 0) + 1);
  const list = [...counts].map(([id, n]) => { const c = byId.get(id)!; return { n, name: `${c.brand} ${c.model}`.replace(/\s*\([^)]*\)\s*$/, '') }; });
  return list.length === 1 ? list[0].name : list.map((x) => `${x.n} × ${x.name}`).join(', ');
}

/**
 * Canvas em píxeis (`mode = 'canvas'`): ecrãs com cotas em px (cada ecrã e o conjunto), sem a ligação aos cabos.
 * Pixel map (`mode = 'dist'`): cada cabinet pintado pela porta, com porta·posição, réguas em px e uma borda à volta do
 * sinal de cada controladora (`Source A · Controladora #1 · 4096 × 2160 px`). Em ambos, a caixa do canvas a tracejado.
 */
export function pixelScene(lp: LedProject, cabs: CabinetDef[], cat: Catalog, settings: Settings, mode: 'dist' | 'canvas' = 'dist'): Scene | null {
  const Lay = layoutCanvas(lp.screens, cabs, lp.canvas.gap);
  if (!Lay.w) return null;
  const mins: number[] = [];
  for (const sc of Lay.screens) for (const p of sc.pieces) mins.push(Math.min(p.rect.w, p.rect.h));
  const u = median(mins) || 100, prims: Prim[] = [], big = Math.max(Lay.w, Lay.h), fs = Math.max(u * 0.2, big / 90);
  const captions: { cx: number; w: number; y: number; below: boolean; segs: string[] }[] = [], regions: Prim[] = [], badges: { x0: number; x1: number; row: number }[] = [], drawn = new Set<number>(), groupAn = analyzeLedProject(lp, cabs, cat, settings);
  const shown = Lay.screens.filter((x) => x.w).length;
  let seen = 0;
  lp.screens.forEach((scr, i) => {
    const sc = Lay.screens[i];
    if (!sc.w) return;
    const order = seen++, an = groupAn.get(scr.id) ?? analyzeScreen(scr, cabs, cat, settings), owner = new Map<string, { ci: number; pos: number }>();
    an.data.forEach((c, ci) => c.pieces.forEach((id, k) => owner.set(id, { ci, pos: k + 1 })));
    const byCab = new Map(cabs.map((c) => [c.id, c])), cabOf = new Map(scr.pieces.map((p) => [p.id, byCab.get(p.cabinet)]));
    for (const p of sc.pieces) {
      const poly = p.poly.map(([x, y]): Pt => [sc.x + x, sc.y + y]), cab = cabOf.get(p.id), o = owner.get(p.id);
      const sh: Shape = { id: p.id, poly, ...(() => { const c = centreOf(poly, !cab || cab.kind === 'rect' || cab.kind === 'strip'); return { cx: c[0], cy: c[1] }; })(), tag: cab ? kindTag(cab) : '' };
      if (mode === 'canvas') { pieceDraw(prims, sh, { fill: UNASSIGNED, op: 0.2, stroke: 'mute', u, labelColor: 'mute' }); continue; }
      const col = o ? CHAIN_COLORS[o.ci % CHAIN_COLORS.length] : UNASSIGNED;
      pieceDraw(prims, sh, { fill: col, op: o ? 0.42 : 0.25, stroke: col, u, label: o ? `${portTag(an, o.ci)}·${pad2(o.pos)}` : undefined, labelColor: 'ink', halo: false });
    }
    if (mode === 'canvas') {
      regions.push({ k: 'line', pts: [[sc.x, sc.y], [sc.x + sc.w, sc.y], [sc.x + sc.w, sc.y + sc.h], [sc.x, sc.y + sc.h], [sc.x, sc.y]], color: CHAIN_COLORS[order % CHAIN_COLORS.length], sw: fs * 0.14 });
      const n = scr.pieces.filter((pc) => cabs.some((c) => c.id === pc.cabinet)).length, nb = '\u00a0';
      captions.push({ cx: sc.x + sc.w / 2, w: sc.w, y: -fs * 0.8, below: false, segs: [screenRoleName(order, shown).replace(/^Screen /, `Screen${nb}`), `${n}${nb}${n === 1 ? 'cabinet' : 'cabinets'}`, `(${cabinetKinds(scr, cabs)})`, `${sc.w} × ${sc.h} px`] });
      return;
    }
    // Pixel map: «Screen Left (1536 × 1024 px)» ao centro do topo do ecrã, por cima das réguas (as legendas das sources ficam por baixo).
    const role = screenRoleName(order, shown).replace(/^Screen /, 'Screen\u00a0');
    captions.push({ cx: sc.x + sc.w / 2, w: sc.w, y: -fs * 2.4, below: false, segs: [`${role} (${sc.w}\u2009×\u2009${sc.h}\u2009px)`] });
    // Uma controladora pode servir vários ecrãs: a borda e a etiqueta da região desenham-se uma vez, com a região inteira (só no pixel map).
    // Cada source (A, B…) tem a sua cor; a etiqueta fica acima das réguas, sem tapar os cabinets.
    an.units.forEach((un) => {
      if (!un.pieces) return;
      const k = an.group.base + un.index;
      if (drawn.has(k)) return;
      drawn.add(k);
      const x = sc.x - an.group.ox + un.gx, y = sc.y + un.gy, col = SOURCE_COLORS[k % SOURCE_COLORS.length], L = sourceLetter(k);
      // a borda afasta-se um pouco do ecrã em cima e em baixo, para se distinguir das bordas dos cabinets e do ecrã
      const off = fs * 0.16, yt = y - off, yb = y + un.gh + off;
      regions.push({ k: 'line', pts: [[x, yt], [x + un.gw, yt], [x + un.gw, yb], [x, yb], [x, yt]], color: col, sw: fs * 0.14 });
      const model = an.processor?.model ?? 'Controladora', cx = x + un.gw / 2;
      const full = `Source ${L} - ${model} #${k + 1} - ${un.gw} × ${un.gh} px`, short = `Source ${L} #${k + 1} - ${un.gw} × ${un.gh}`;
      const ts = fs * 0.85, text = tagSize(full, ts).w < un.gw * 0.97 ? full : short, t = tagSize(text, ts);
      // legenda ao centro, por baixo da região, com uma seta para cima até à borda; se outra ocupar o mesmo troço, desce uma fila
      let row = 0;
      while (badges.some((b) => b.row === row && cx - t.w / 2 < b.x1 && cx + t.w / 2 > b.x0)) row++;
      badges.push({ x0: cx - t.w / 2, x1: cx + t.w / 2, row });
      const cy = Lay.h + fs * 3 + t.h / 2 + row * (t.h + fs * 1.2), hd = fs * 0.5;
      regions.push({ k: 'line', pts: [[cx, cy - t.h / 2], [cx, yb + hd * 0.6]], color: col, sw: fs * 0.07 },
        { k: 'poly', pts: [[cx, yb], [cx - hd * 0.45, yb + hd], [cx + hd * 0.45, yb + hd]], fill: col, op: 1, stroke: col, sw: 0 },
        { k: 'tag', x: cx, y: cy, w: t.w, h: t.h, text, size: ts, fill: 'bg', color: col, border: col });
    });
  });
  // Canvas: o texto de cada ecrã sai do centro do topo, em várias linhas (nome, cabinets, tipo, resolução), quebrado à largura do ecrã
  // (a letra encolhe até a palavra mais comprida caber), por isso nunca toca nos vizinhos.
  for (const c of captions) caption(prims, c.cx, c.w, c.segs, fs, c.y, c.below);
  const step = niceStep(big), tk = fs * 0.5;
  if (mode === 'canvas') {
    // Cotas fora do canvas: uma linha por ecrã (em baixo), a do conjunto, as medidas em metros; à direita, a altura.
    const n = Lay.screens.filter((s) => s.w).length;
    let k = 0;
    for (const sc of Lay.screens) {
      if (!sc.w) continue;
      dimH(prims, sc.x, sc.x + sc.w, Lay.h + fs * (2.6 + 2.4 * k), sc.y + sc.h, `${sc.w} px`, fs, PX_COLOR);
      k++;
    }
    if (n > 1) dimH(prims, 0, Lay.w, Lay.h + fs * (2.6 + 2.4 * k++), Lay.h, `Canvas ${Lay.w} px`, fs, PX_COLOR);
    // alturas à direita: por cada altura diferente uma cota em px e outra em metros; a do canvas por fora
    const heights = new Map<number, { edge: number; mm: number }>();
    for (const sc of Lay.screens) if (sc.w && sc.h !== Lay.h) heights.set(sc.h, { edge: sc.x + sc.w, mm: screenTotals(lp.screens[Lay.screens.indexOf(sc)], cabs).heightMm });
    const tall = Math.max(...Lay.screens.map((x) => (x.w ? screenTotals(lp.screens[Lay.screens.indexOf(x)], cabs).heightMm : 0)));
    [...heights.entries(), [Lay.h, { edge: Lay.w, mm: tall }] as const].forEach(([h, o], i) => {
      const x = Lay.w + fs * (2.2 + 10.8 * i);
      dimV(prims, 0, h, x, o.edge, `${h} px`, fs, PX_COLOR);
      dimV(prims, 0, h, x + fs * 5.4, o.edge, metres(o.mm), fs, M_COLOR);
    });
    metreDims(prims, lp, cabs, Lay, fs, k);
  } else {
    for (let x = 0; x <= Lay.w; x += step) {
      prims.push({ k: 'line', pts: [[x, -tk], [x, 0]], color: 'mute', sw: fs * 0.06 }, { k: 'text', x, y: -tk - fs * 0.35, text: String(x), size: fs, color: 'mute', anchor: 'c' });
    }
    for (let y = 0; y <= Lay.h; y += step) {
      prims.push({ k: 'line', pts: [[-tk, y], [0, y]], color: 'mute', sw: fs * 0.06 }, { k: 'text', x: -tk - fs * 0.35, y: y + fs * 0.35, text: String(y), size: fs, color: 'mute', anchor: 'r' });
    }
  }
  prims.push({ k: 'line', pts: [[0, 0], [Lay.w, 0], [Lay.w, Lay.h], [0, Lay.h], [0, 0]], color: mode === 'canvas' ? 'ink' : 'mute', sw: fs * 0.05, dash: [fs * 0.8, fs * 0.5] });
  prims.push(...regions);
  return frame(prims, 'px', fs, [], 1.2);
}

/**
 * Canvas para os criativos de GFX (Resolume, Pixera): um bloco por ecrã com o nome e W × H, as cotas em px encadeadas por cima
 * (ecrãs e intervalos) com o total, e a altura à esquerda. «offsets» deixa os intervalos como blocos «No Content»; «final» encosta os
 * ecrãs (o formato que o criativo entrega depois de cortado).
 */
export function creativeScene(lp: LedProject, cabs: CabinetDef[], mode: 'offsets' | 'final'): Scene | null {
  const screens = mode === 'final' ? lp.screens.map((s) => ({ ...s, gapMm: undefined })) : lp.screens;
  const Lay = layoutCanvas(screens, cabs, mode === 'final' ? 0 : lp.canvas.gap);
  if (!Lay.w) return null;
  const fs = Math.max(Lay.w, Lay.h) / 80, prims: Prim[] = [], rowY = -fs * 2.8, totalY = -fs * 5.8;
  const roles = screenRoles(lp, cabs), live = Lay.screens.map((s, i) => ({ s, scr: lp.screens[i] })).filter((x) => x.s.w), outside: { x: number; text: string; y0: number; y1: number }[] = [];
  let end = 0, k = 0;
  const gaps: { x0: number; x1: number }[] = [];
  for (const { s } of live) { if (s.x > end) gaps.push({ x0: end, x1: s.x }); end = s.x + s.w; }
  for (const g of gaps) {
    const w = g.x1 - g.x0, box: Pt[] = [[g.x0, 0], [g.x1, 0], [g.x1, Lay.h], [g.x0, Lay.h]];
    prims.push({ k: 'poly', pts: box, fill: UNASSIGNED, op: 0.16, stroke: 'mute', sw: fs * 0.06 }, { k: 'line', pts: [...box, box[0]], color: 'mute', sw: fs * 0.08, dash: [fs * 0.8, fs * 0.5] });
    const narrow = w < fs * 9;
    prims.push({ k: 'text', x: (g.x0 + g.x1) / 2, y: Lay.h / 2, text: narrow ? 'NC' : 'No Content', size: fs, color: 'mute', anchor: 'c' });
    dimH(prims, g.x0, g.x1, rowY, 0, `${w} px`, fs, 'mute');
  }
  for (const { s, scr } of live) {
    const col = CHAIN_COLORS[k++ % CHAIN_COLORS.length], box: Pt[] = [[s.x, 0], [s.x + s.w, 0], [s.x + s.w, s.h], [s.x, s.h]];
    prims.push({ k: 'poly', pts: box, fill: col, op: 0.35, stroke: col, sw: fs * 0.1 });
    const role = roles.get(scr.id) ?? scr.name, fits = Math.max(role.length * fs * 1.3, `${s.w} × ${s.h} px`.length * fs) * 0.66 < s.w * 0.95;
    if (fits) prims.push({ k: 'text', x: s.x + s.w / 2, y: s.h / 2 - fs * 0.3, text: role, size: fs * 1.3, color: 'ink', anchor: 'c', bold: true, halo: false }, { k: 'text', x: s.x + s.w / 2, y: s.h / 2 + fs * 1.3, text: `${s.w} × ${s.h} px`, size: fs, color: 'ink', anchor: 'c' });
    else outside.push({ x: s.x, text: `${role} · ${s.w} × ${s.h} px`, y0: s.h, y1: s.h });
    dimH(prims, s.x, s.x + s.w, rowY, 0, `${s.w} px`, fs);
  }
  const rowsOut = stagger(outside, fs * 1.3);
  outside.forEach((l, i) => {
    const y = Lay.h + fs * 1.8 + rowsOut[i] * fs * 2.2;
    prims.push(bold(l.x, y, l.text, fs * 1.3, 'l'));
    if (rowsOut[i] > 0) prims.push({ k: 'line', pts: [[l.x + fs * 0.3, l.y0], [l.x + fs * 0.3, y - fs * 1.4]], color: 'mute', sw: fs * 0.05, dash: [fs * 0.3, fs * 0.3] });
  });
  dimH(prims, 0, Lay.w, totalY, rowY, `Canvas ${Lay.w} px`, fs);
  dimV(prims, 0, Lay.h, -fs * 3, 0, `${Lay.h} px`, fs, 'ink', true);
  return frame(prims, 'px', fs, [], 1.5);
}

const shift = (p: Prim, dx: number, dy: number): Prim =>
  p.k === 'poly' || p.k === 'line' ? { ...p, pts: p.pts.map(([x, y]): Pt => [x + dx, y + dy]) } : { ...p, x: p.x + dx, y: p.y + dy };

/**
 * Junta as cenas (uma por ecrã) numa só, cada uma com o título por cima, numa grelha que enche melhor uma caixa de proporção
 * `aspect` (largura / altura). Serve as folhas de sinal e de corrente de todos os ecrãs.
 */
export function combineScenes(items: { title: string; scene: Scene }[], aspect: number): Scene | null {
  if (!items.length) return null;
  const unit = items[0].scene.unit, ts = Math.max(...items.map((i) => Math.max(i.scene.w, i.scene.h))) / 40, band = ts * 2.2, gap = ts * 3;
  let best: { cols: number; s: number } | null = null;
  const sizeOf = (cols: number): { w: number; h: number } => {
    let w = 0, h = 0;
    for (let r = 0; r * cols < items.length; r++) {
      const row = items.slice(r * cols, r * cols + cols);
      w = Math.max(w, row.reduce((t, i) => t + i.scene.w, 0) + (row.length - 1) * gap);
      h += Math.max(...row.map((i) => i.scene.h)) + band + (r ? gap : 0);
    }
    return { w, h };
  };
  for (let cols = 1; cols <= items.length; cols++) {
    const { w, h } = sizeOf(cols), s = Math.min(aspect / w, 1 / h);
    if (!best || s > best.s * 1.0001) best = { cols, s };
  }
  const cols = best!.cols, prims: Prim[] = [], legend: LegendItem[] = [];
  let y = 0, w = 0;
  for (let r = 0; r * cols < items.length; r++) {
    const row = items.slice(r * cols, r * cols + cols), rowH = Math.max(...row.map((i) => i.scene.h));
    let x = 0;
    for (const it of row) {
      // título ao centro do topo do desenho do ecrã (o centro das peças, não o da cena, que leva margens e etiquetas); se for mais largo do que a cena, quebra
      const xs = it.scene.prims.flatMap((p) => (p.k === 'poly' ? p.pts.map((pt) => pt[0]) : [])), mid = (xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : it.scene.x + it.scene.w / 2) - it.scene.x + x;
      const lines = wrapWords(it.title, it.scene.w + gap * 0.6, ts);
      lines.forEach((text, i) => prims.push(bold(mid, y + ts * 1.3 - (lines.length - 1 - i) * ts * 1.2, text, ts, 'c')));
      prims.push(...it.scene.prims.map((p) => shift(p, x - it.scene.x, y + band - it.scene.y)));
      for (const l of it.scene.legend) if (!legend.some((q) => q.text === l.text && q.color === l.color)) legend.push(l);
      x += it.scene.w + gap;
    }
    w = Math.max(w, x - gap);
    y += rowH + band + gap;
  }
  return { unit, x: -gap / 2, y: -gap / 2, w: w + gap, h: y - gap + gap, prims, legend };
}
