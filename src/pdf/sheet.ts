// PDF técnico vetorial em A3: implantação (planta, alçado, corte) + mapas de equipamento.
import { voltageLabel } from '../core/powerfactor';
import { PDFDocument, PDFFont, PDFImage, PDFPage, RGB, StandardFonts, degrees, rgb, pushGraphicsState, popGraphicsState, rectangle, clip, endPath } from 'pdf-lib';
import type { Catalog } from '../core/db';
import type { Project } from '../core/model';
import { Analysis, analyzeProject } from '../core/report';
import { Layer, P2, Prim, ViewDrawing, buildView, itemColors } from '../core/drawing';
import { drawDiagramSheet, drawPowerDiagramSheet } from './extra';
import { drawLedProjectSheets } from './ledsheets';
import { buildPowerGraph } from '../core/powerdiagram';
import { generateDiagram } from '../core/diagram';
import { cabinetList, ledProjectOf } from '../core/ledproject';
import { analyzeScreen } from '../core/ledsignal';
import { screenWiringOf } from '../core/ledwiring';
import { drawStructuresSheet, hasStructures } from './structures';
import { drawStagesSheet } from './stagesheet';
import { drawRigSheet } from './rigsheet';
import { drawProjectionSheet, projectionScale, projectionSheetTitle } from './projection';
import { projectionPlan } from '../core/projplan';
import { surfacesOf } from '../core/coverage';

export const MM = 72 / 25.4;
const PAGE = { w: 420, h: 297 };
export const FRAME = { x0: 20, y0: 10, x1: 410, y1: 287 };
export const TB = { x: 230, y: 10, w: 180, h: 48 };
const SCALES = [10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 2000];

export const hex = (h: string, k = 1): RGB => {
  const n = parseInt(h.replace('#', ''), 16);
  return rgb((((n >> 16) & 255) / 255) * k, (((n >> 8) & 255) / 255) * k, ((n & 255) / 255) * k);
};
export const BLACK = rgb(0, 0, 0), GREY = rgb(0.38, 0.4, 0.44), LIGHT = rgb(0.93, 0.94, 0.95), BLUE = hex('#1e40af');
export const num = (x: number, d = 2): string => x.toFixed(d).replace('.', ',');
export const int = (x: number): string => Math.round(x).toLocaleString('pt-PT').replace(/ | /g, ' ');

const STYLE: Record<Layer, { w: number; color: RGB; dash?: number[] }> = {
  surface: { w: 0.5, color: BLACK },
  led: { w: 0.3, color: BLUE },
  ledgrid: { w: 0.09, color: hex('#6b8fd6') },
  projector: { w: 0.3, color: BLACK },
  beam: { w: 0.13, color: GREY },
  image: { w: 0.45, color: GREY },
  axis: { w: 0.13, color: GREY, dash: [5, 1.5, 0.8, 1.5] },
  ground: { w: 0.5, color: BLACK },
};

export type Anchor = 'l' | 'c' | 'r';
interface TextOpt { bold?: boolean; anchor?: Anchor; color?: RGB; rot?: number }

/** Uma folha: desenha em milímetros com origem no canto inferior esquerdo. */
export class Sheet {
  private charset: Set<number>;
  constructor(public page: PDFPage, private font: PDFFont, private boldFont: PDFFont, public drawingTitle: string, public scale: string) {
    this.charset = new Set(font.getCharacterSet());
  }
  clean(s: string): string {
    return [...s].map((c) => (this.charset.has(c.codePointAt(0)!) ? c : c === '″' ? '"' : '?')).join('');
  }
  width(s: string, size: number, bold = false): number {
    return (bold ? this.boldFont : this.font).widthOfTextAtSize(this.clean(s), size) / MM;
  }
  fit(s: string, size: number, max: number, bold = false): string {
    if (this.width(s, size, bold) <= max) return s;
    let t = s;
    while (t.length > 1 && this.width(t + '…', size, bold) > max) t = t.slice(0, -1);
    return t + '…';
  }
  line(x1: number, y1: number, x2: number, y2: number, w = 0.18, color: RGB = BLACK, dash?: number[]): void {
    this.page.drawLine({
      start: { x: x1 * MM, y: y1 * MM }, end: { x: x2 * MM, y: y2 * MM }, thickness: w * MM, color,
      dashArray: dash?.map((d) => d * MM),
    });
  }
  rect(x: number, y: number, w: number, h: number, stroke = 0.18, fill?: RGB): void {
    this.page.drawRectangle({
      x: x * MM, y: y * MM, width: w * MM, height: h * MM,
      borderWidth: stroke * MM, borderColor: stroke > 0 ? BLACK : undefined, color: fill,
    });
  }
  text(s: string, x: number, y: number, size: number, o: TextOpt = {}): void {
    const str = this.clean(s);
    const f = o.bold ? this.boldFont : this.font;
    const w = f.widthOfTextAtSize(str, size) / MM;
    const shift = o.anchor === 'c' ? w / 2 : o.anchor === 'r' ? w : 0;
    const a = ((o.rot ?? 0) * Math.PI) / 180;
    this.page.drawText(str, {
      x: (x - shift * Math.cos(a)) * MM, y: (y - shift * Math.sin(a)) * MM, size, font: f,
      color: o.color ?? BLACK, rotate: degrees(o.rot ?? 0),
    });
  }
  /** Polígono pintado; com `outline` (cor e espessura em mm) leva contorno, para se verem as caixas encostadas (cabinets). */
  polygon(pts: P2[], color: RGB, opacity: number, outline?: { color: RGB; w: number }): void {
    const d = pts.map((p, i) => `${i ? 'L' : 'M'} ${(p[0] * MM).toFixed(2)} ${(-p[1] * MM).toFixed(2)}`).join(' ') + ' Z';
    this.page.drawSvgPath(d, { x: 0, y: 0, color, opacity, borderWidth: outline ? outline.w * MM : 0, ...(outline ? { borderColor: outline.color, borderOpacity: 1 } : {}) });
  }
  disc(x: number, y: number, r: number, color: RGB, stroke?: RGB): void {
    this.page.drawCircle({ x: x * MM, y: y * MM, size: r * MM, color, borderWidth: stroke ? 0.25 * MM : 0, borderColor: stroke });
  }
  circle(x: number, y: number, r: number, w = 0.25): void {
    this.page.drawCircle({ x: x * MM, y: y * MM, size: r * MM, borderWidth: w * MM, borderColor: BLACK });
  }
}

function drawFrame(s: Sheet): void {
  const { x0, y0, x1, y1 } = FRAME;
  s.rect(x0, y0, x1 - x0, y1 - y0, 0.7);
  // Campos de referência (grelha alfanumérica) e marcas de centragem.
  const cols = Math.round((x1 - x0) / 48.75), rows = Math.round((y1 - y0) / 46.2);
  for (let i = 0; i < cols; i++) {
    const xa = x0 + ((x1 - x0) / cols) * i, xm = xa + (x1 - x0) / cols / 2;
    if (i) { s.line(xa, y1, xa, y1 + 4, 0.25); s.line(xa, y0, xa, y0 - 4, 0.25); }
    s.text(String(i + 1), xm, y1 + 1.2, 6, { anchor: 'c' });
    s.text(String(i + 1), xm, y0 - 3.4, 6, { anchor: 'c' });
  }
  for (let j = 0; j < rows; j++) {
    const ya = y1 - ((y1 - y0) / rows) * j, ym = ya - (y1 - y0) / rows / 2;
    if (j) { s.line(x0, ya, x0 - 4, ya, 0.25); s.line(x1, ya, x1 + 4, ya, 0.25); }
    const letter = String.fromCharCode(65 + j);
    s.text(letter, x0 - 3, ym - 1, 6, { anchor: 'c' });
    s.text(letter, x1 + 2.6, ym - 1, 6, { anchor: 'c' });
  }
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  s.line(mx, y1 - 4, mx, y1 + 5, 0.7); s.line(mx, y0 + 4, mx, y0 - 5, 0.7);
  s.line(x0 + 4, my, x0 - 5, my, 0.7); s.line(x1 - 4, my, x1 + 5, my, 0.7);
}

function drawTitleBlock(s: Sheet, project: Project, sheetNo: number, sheetCount: number): void {
  const { x, y, w, h } = TB;
  const m = project.meta;
  s.rect(x, y, w, h, 0.7, rgb(1, 1, 1));
  const cell = (cx: number, cy: number, cw: number, ch: number, label: string, value: string, size = 8, bold = false) => {
    s.rect(cx, cy, cw, ch, 0.18);
    s.text(label, cx + 1.2, cy + ch - 3, 4.5, { color: GREY });
    s.text(s.fit(value || '—', size, cw - 2.4, bold), cx + 1.2, cy + 1.6, size, { bold });
  };
  const top = y + h;
  s.rect(x, top - 16, 62, 16, 0.18);
  s.text('SMART SIM TOOL', x + 3, top - 8, 12, { bold: true });
  s.text('Simulação de projeção, LED e imersivo', x + 3, top - 12.5, 5.5, { color: GREY });
  cell(x + 62, top - 16, w - 62, 16, 'PROJETO', m.name, 13, true);
  cell(x, top - 26, w / 2, 10, 'CLIENTE', m.client, 8.5);
  cell(x + w / 2, top - 26, w / 2, 10, 'LOCAL', m.venue, 8.5);
  cell(x, top - 38, w - 46, 12, 'TÍTULO DO DESENHO', s.drawingTitle, 10, true);
  cell(x + w - 46, top - 38, 46, 12, 'N.º DO DESENHO', `SST-${String(sheetNo).padStart(3, '0')}`, 10, true);
  const cw = w / 6;
  const row: [string, string][] = [
    ['ESCALA', s.scale], ['FORMATO', 'A3'], ['DATA', m.date.split('-').reverse().join('/')],
    ['DESENHOU', m.author], ['REVISÃO', m.revision], ['FOLHA', `${sheetNo} / ${sheetCount}`],
  ];
  row.forEach(([l, v], i) => cell(x + cw * i, y, cw, 10, l, v, 8.5, i === 0 || i === 5));
}

/** Linhas de chamada das cotas (do objeto até à cota): a tracejado, para não se confundirem com o desenho. */
const DASH_EXT = [1.4, 1.1];

export function drawDim(s: Sheet, a: P2, b: P2, off: number, label: string, halo = false): void {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  if (L < 0.5) return;
  const d: P2 = [dx / L, dy / L], n: P2 = [-d[1], d[0]], sg = Math.sign(off) || 1;
  const A: P2 = [a[0] + n[0] * off, a[1] + n[1] * off], B: P2 = [b[0] + n[0] * off, b[1] + n[1] * off];
  for (const [p, P] of [[a, A], [b, B]] as const) {
    if (off) s.line(p[0] + n[0] * sg, p[1] + n[1] * sg, P[0] + n[0] * sg * 1.5, P[1] + n[1] * sg * 1.5, 0.13, GREY, DASH_EXT);
    const t = 0.9; // traço oblíquo a 45°
    s.line(P[0] - (d[0] + n[0]) * t, P[1] - (d[1] + n[1]) * t, P[0] + (d[0] + n[0]) * t, P[1] + (d[1] + n[1]) * t, 0.35);
  }
  s.line(A[0] - d[0] * 1.2, A[1] - d[1] * 1.2, B[0] + d[0] * 1.2, B[1] + d[1] * 1.2, 0.13, GREY);
  let ang = (Math.atan2(d[1], d[0]) * 180) / Math.PI;
  if (ang > 90.01 || ang <= -89.99) ang += ang > 0 ? -180 : 180;
  const r = (ang * Math.PI) / 180, up: P2 = [-Math.sin(r), Math.cos(r)];
  const txt = label.replace('.', ','), tx = (A[0] + B[0]) / 2 + up[0] * 0.7, ty = (A[1] + B[1]) / 2 + up[1] * 0.7;
  if (halo) {
    // Fundo branco atrás do número, para se ler quando a cota passa por cima de uma peça.
    const hw = s.width(txt, 6.5) / 2 + 0.6, ax: P2 = [Math.cos(r), Math.sin(r)];
    const q = (u: number, v: number): P2 => [tx + ax[0] * u + up[0] * v, ty + ax[1] * u + up[1] * v];
    s.polygon([q(-hw, -0.4), q(hw, -0.4), q(hw, 2.3), q(-hw, 2.3)], rgb(1, 1, 1), 1);
  }
  s.text(txt, tx, ty, 6.5, { anchor: 'c', rot: ang });
}

function drawScaleBar(s: Sheet, x: number, y: number, den: number): void {
  const total = [0.5, 1, 2, 5, 10, 20, 50, 100].find((m) => (m * 1000) / den >= 18) ?? 100;
  const len = (total * 1000) / den, seg = len / 4;
  for (let i = 0; i < 4; i++) s.rect(x - len + seg * i, y, seg, 1.2, 0.13, i % 2 ? undefined : BLACK);
  s.text('0', x - len, y + 2, 5.5, { anchor: 'c' });
  s.text(`${total} m`, x, y + 2, 5.5, { anchor: 'c' });
}

interface Viewport { x: number; y: number; w: number; h: number }
const PAD = 15;

const OVERLAY: Layer[] = ['beam', 'image', 'axis', 'ground'];

function drawView(s: Sheet, vp: Viewport, view: ViewDrawing, den: number, index: number, image?: PDFImage): void {
  s.rect(vp.x, vp.y, vp.w, vp.h, 0.18);
  const k = 1000 / den;
  const cx = vp.x + vp.w / 2, cy = vp.y + vp.h / 2 + 3;
  const bx = (view.min[0] + view.max[0]) / 2, by = (view.min[1] + view.max[1]) / 2;
  const T = (p: P2): P2 => [cx + (p[0] - bx) * k, cy + (p[1] - by) * k];
  // Desenho tirado da cena 3D: cobre exatamente o retângulo min–max da vista, por isso as cotas caem no sítio.
  if (image) {
    const p0 = T(view.min), p1 = T(view.max);
    s.page.drawImage(image, { x: p0[0] * MM, y: p0[1] * MM, width: (p1[0] - p0[0]) * MM, height: (p1[1] - p0[1]) * MM });
  }

  const order: Record<string, number> = { poly: 0, dim: 1, text: 2 };
  const prims = [...view.prims].sort((a, b) => order[a.k] - order[b.k] || (a.k === 'dim' && b.k === 'dim' ? Math.hypot(a.b[0] - a.a[0], a.b[1] - a.a[1]) - Math.hypot(b.b[0] - b.a[0], b.b[1] - b.a[1]) : 0));

  // Cotas horizontais e verticais: vão para faixas por fora do desenho (as mais curtas mais perto), cada uma na
  // primeira faixa onde o seu texto não toca noutra, para não caírem em cima das peças nem umas das outras.
  const geo = prims.flatMap((q) => (q.k === 'poly' ? q.pts.map(T) : []));
  const ext = geo.length
    ? { x0: Math.min(...geo.map((p) => p[0])), x1: Math.max(...geo.map((p) => p[0])), y0: Math.min(...geo.map((p) => p[1])), y1: Math.max(...geo.map((p) => p[1])) }
    : { x0: cx, x1: cx, y0: cy, y1: cy };
  type Side = 'below' | 'above' | 'left' | 'right';
  const lanes: Record<Side, { lo: number; hi: number }[][]> = { below: [], above: [], left: [], right: [] };
  const stacked: { side: Side; lane: number; a: P2; b: P2; s: string }[] = [];
  const seen = new Set<string>();
  const stackDim = (q: Extract<Prim, { k: 'dim' }>): boolean => {
    const a = T(q.a), b = T(q.b), dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    const horiz = Math.abs(dy) < 0.3, vert = Math.abs(dx) < 0.3;
    if (L < 0.5 || (!horiz && !vert) || !(q.outer || view.kind !== 'plan')) return false;
    const side: Side = horiz ? ((dx / L) * q.offsetMm > 0 ? 'above' : 'below') : a[0] - ext.x0 <= ext.x1 - a[0] ? 'left' : 'right';
    const c = horiz ? (a[0] + b[0]) / 2 : (a[1] + b[1]) / 2, half = Math.max(L, s.width(q.s, 6.5) + 2) / 2 + 0.8;
    const lo = c - half, hi = c + half, key = `${side}:${lo.toFixed(1)}:${hi.toFixed(1)}:${q.s}`;
    if (seen.has(key)) return true;
    seen.add(key);
    let lane = lanes[side].findIndex((row) => row.every((p) => hi <= p.lo || lo >= p.hi));
    if (lane < 0) { lane = lanes[side].length; lanes[side].push([]); }
    lanes[side][lane].push({ lo, hi });
    stacked.push({ side, lane, a, b, s: q.s });
    return true;
  };
  /** Retângulos já ocupados por texto (x0, y0, x1, y1), para os nomes se desviarem. */
  const busy: [number, number, number, number][] = [];
  let stackedDone = false;
  const drawStacked = (): void => {
    if (stackedDone) return;
    stackedDone = true;
    const room: Record<Side, number> = { below: ext.y0 - (vp.y + 12), above: vp.y + vp.h - 4 - ext.y1, left: ext.x0 - (vp.x + 4), right: vp.x + vp.w - 4 - ext.x1 };
    for (const d of stacked) {
      const gap = Math.min(5.5, Math.max(3.4, room[d.side] / (lanes[d.side].length + 0.4))), off = Math.min(5, gap) + d.lane * gap;
      if (d.side === 'below' || d.side === 'above') {
        const sg = d.side === 'above' ? 1 : -1, Y = (sg > 0 ? ext.y1 : ext.y0) + sg * off;
        for (const p of [d.a, d.b]) s.line(p[0], p[1] + sg, p[0], Y + sg * 1.2, 0.1, GREY, DASH_EXT);
        drawDim(s, [d.a[0], Y], [d.b[0], Y], 0, d.s);
        const m = (d.a[0] + d.b[0]) / 2, tw = s.width(d.s, 6.5) / 2 + 0.6;
        busy.push([m - tw, Y - 0.6, m + tw, Y + 3.4]);
      } else {
        const sg = d.side === 'right' ? 1 : -1, X = (sg > 0 ? ext.x1 : ext.x0) + sg * off;
        for (const p of [d.a, d.b]) s.line(p[0] + sg, p[1], X + sg * 1.2, p[1], 0.1, GREY, DASH_EXT);
        drawDim(s, [X, d.a[1]], [X, d.b[1]], 0, d.s);
        const m = (d.a[1] + d.b[1]) / 2, tw = s.width(d.s, 6.5) / 2 + 0.6;
        busy.push([X - 3.4, m - tw, X + 0.6, m + tw]);
      }
    }
  };
  for (const q of prims as Prim[]) {
    if (q.k === 'poly') {
      // Com o desenho tirado da cena 3D, a geometria já lá está: por cima só os feixes, a imagem projetada e o chão.
      if (image && !OVERLAY.includes(q.layer)) continue;
      const st = STYLE[q.layer];
      const color = q.color ? hex(q.color, 0.72) : st.color;
      const pts = q.pts.map(T);
      if (q.fill && pts.length > 2) s.polygon(pts, q.color ? hex(q.color) : BLUE, 0.12);
      const n = pts.length;
      for (let i = 0; i < (q.closed ? n : n - 1); i++) {
        const a = pts[i], b = pts[(i + 1) % n];
        s.line(a[0], a[1], b[0], b[1], st.w, color, st.dash);
      }
      if (q.layer === 'ground') {
        const [a, b] = pts;
        for (let x = a[0]; x < b[0]; x += 3) s.line(x, a[1], x - 1.6, a[1] - 1.6, 0.1, GREY);
      }
    } else if (q.k === 'dim') {
      if (!stackDim(q)) drawDim(s, T(q.a), T(q.b), q.offsetMm, q.s);
    } else {
      // Nomes: depois das cotas, e desviados para cima ou para baixo se caírem em cima de outro texto.
      drawStacked();
      const p = T(q.at), w = s.width(q.s, 7, true) / 2 + 0.6, y = p[1] + q.dyMm;
      const free = (dy: number) => busy.every((r) => p[0] + w <= r[0] || p[0] - w >= r[2] || y + dy + 2.9 <= r[1] || y + dy - 0.7 >= r[3]);
      const dy = [0, 3.6, -3.6, 7.2, -7.2, 10.8, -10.8].find(free) ?? 0;
      busy.push([p[0] - w, y + dy - 0.7, p[0] + w, y + dy + 2.9]);
      s.text(q.s, p[0], y + dy, 7, { anchor: 'c', bold: true, color: q.color ? hex(q.color, 0.6) : BLACK });
    }
  }
  drawStacked();
  // Marca da vista, título, escala e barra de escala.
  s.circle(vp.x + 7, vp.y + 7, 3.6);
  s.text(String(index), vp.x + 7, vp.y + 5.7, 9, { anchor: 'c', bold: true });
  s.text(view.title, vp.x + 12.5, vp.y + 7.4, 9, { bold: true });
  s.line(vp.x + 12.5, vp.y + 6.2, vp.x + 12.5 + Math.max(34, s.width(view.title, 9, true)), vp.y + 6.2, 0.35);
  s.text(`ESC. 1:${den}`, vp.x + 12.5, vp.y + 3, 6.5, { color: GREY });
  drawScaleBar(s, vp.x + vp.w - 6, vp.y + 4, den);
}

function drawLegend(s: Sheet, project: Project, a: Analysis, side: 'summary' | 'notes' = 'summary'): void {
  const x = FRAME.x0, y = FRAME.y0, w = TB.x - FRAME.x0, h = TB.h;
  s.rect(x, y, w, h, 0.35);
  // Legenda dos objetos à esquerda (larga); resumo ou notas à direita.
  const c1 = x + 3, c3 = x + 148, c2 = c3, top = y + h - 5;
  s.line(c3 - 3, y, c3 - 3, y + h);
  const head = (t: string, cx: number) => s.text(t, cx, top, 8.5, { bold: true });

  // Legenda: a cor de cada objeto e o seu nome (os nomes já não vão no desenho).
  head('LEGENDA — objetos', c1);
  const colors = itemColors(project), entries = project.items.filter((i) => colors.has(i.id));
  const perCol = entries.length > 24 ? 9 : 8, nCols = entries.length > 24 ? 4 : 3, size = entries.length > 24 ? 7 : 8;
  const colW = (c3 - 6 - c1) / nCols, pitch = (top - 5.5 - (y + 2)) / perCol;
  entries.slice(0, perCol * nCols).forEach((it, i) => {
    const ex = c1 + Math.floor(i / perCol) * colW, ey = top - 6 - (i % perCol) * pitch;
    s.rect(ex, ey - 0.3, 3.4, 2.8, 0.1, hex(colors.get(it.id)!, 0.72));
    const last = i === perCol * nCols - 1 && entries.length > perCol * nCols;
    s.text(s.fit(last ? `… e mais ${entries.length - i}` : it.name, size, colW - 6.5), ex + 4.6, ey, size);
  });

  if (side === 'summary') {
  head('RESUMO', c2);
  const t = a.totals;
  const sum: [string, string][] = [
    ['Projetores', String(t.projectors)],
    ['Painéis LED', `${t.ledPanels}  (${num(t.ledAreaM2, 1)} m2)`],
    ['Potência máxima', `${num(t.powerMaxW / 1000, 2)} kW`],
    [`Corrente a ${voltageLabel(project.settings)}`, `${num(t.currentA, 1)} A`],
    ['Por fase (trifásico)', `${num(t.perPhaseA, 1)} A`],
    ['Peso do equipamento', `${int(t.weightKg)} kg`],
    ['Dissipação térmica', `${int(t.btuH)} BTU/h`],
  ];
  sum.forEach(([l, v], i) => {
    const ly = top - 6 - i * 5;
    s.text(l, c2, ly, 7.5, { color: GREY });
    s.text(v, x + w - 3, ly, 7.5, { anchor: 'r', bold: true });
  });
  return;
  }

  head('NOTAS', c3);
  const notes = [
    '1. Cotas em metros, medidas no plano da vista.',
    '2. Origem (0,0,0) no pavimento; Y vertical.',
    '3. Valores óticos teóricos: tolerância de lentes e',
    '    de montagem não incluída. Confirmar em obra.',
    '4. Lux e nits sem perdas por blend, warp ou',
    '    envelhecimento da fonte de luz.',
    '5. Consumos máximos de catálogo.',
    ...(project.meta.notes ? [`6. ${project.meta.notes}`] : []),
  ];
  notes.slice(0, 8).forEach((n, i) => s.text(s.fit(n, 6.5, x + w - c3 - 3), c3, top - 6 - i * 4.6, 6.5));
}

interface Col { h: string; w: number; a?: Anchor }

/** Resumo do projeto ao lado do carimbo, na folha de apresentação. */
function drawSummary(s: Sheet, project: Project, cat: Catalog, a: Analysis): void {
  const x = FRAME.x0, y = FRAME.y0, w = TB.x - FRAME.x0, h = TB.h;
  s.rect(x, y, w, h, 0.35);
  s.text(s.fit(project.meta.name || 'Projeto', 16, w - 8, true), x + 4, y + h - 9, 16, { bold: true });
  const count = (t: string) => project.items.filter((i) => i.type === t).length;
  const parts = [
    [count('projector'), 'projetor', 'projetores'], [count('ledwall'), 'ledwall', 'ledwalls'], [ledProjectOf(project).screens.filter((sc) => sc.pieces.length).length, 'ecrã LED', 'ecrãs LED'], [count('surface'), 'superfície de projeção', 'superfícies de projeção'],
    [count('stage'), 'palco de estrados', 'palcos de estrados'], [count('structure'), 'estrutura truss', 'estruturas truss'], [count('truss'), 'truss', 'truss'],
  ].filter(([n]) => n).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
  s.text(s.fit(parts.join(' · ') || 'Projeto vazio', 8, w - 8), x + 4, y + h - 16, 8);
  const lm = a.projectors.reduce((t, p) => t + (p.lumens ?? 0), 0), px = ledProjectOf(project).screens.reduce((t, sc) => t + analyzeScreen(sc, cabinetList(project, cat), cat, project.settings).totalPixels, 0);
  const facts = [lm ? `${int(lm)} lm de projeção instalados` : '', px ? `${num(px / 1e6, 2)} MP de LED` : '', a.stages.length ? `${num(a.stages.reduce((t, r) => t + r.areaM2, 0), 1)} m² de palco` : ''].filter(Boolean);
  if (facts.length) s.text(s.fit(facts.join(' · '), 8, w - 8), x + 4, y + h - 22, 8, { color: GREY });
  s.text('Imagem 3D gerada pela aplicação a partir do projeto; as medidas estão nas folhas seguintes.', x + 4, y + 4, 6.5, { color: GREY });
}

/** Categorias da lista de material, pela ordem em que saem no PDF. */
export const BOM_CATEGORIES = ['Projeção', 'Truss', 'Estrados e escadas', 'Ledwall', 'Power', 'Sinal e outros'] as const;

/** Categoria de uma linha do material, pelo tipo e pela descrição. */
export function bomCategory(b: { kind: string; model: string }): (typeof BOM_CATEGORIES)[number] {
  const t = `${b.kind} ${b.model}`;
  if (/truss|rigging de projetor|manilha|estropo|motor|clamp/i.test(b.kind) && !/LED/i.test(b.kind)) return 'Truss';
  if (/estrado|stagedex|escada|alcatifa/i.test(t)) return 'Estrados e escadas';
  if (/circuito|quadro|corrente|power|alimenta|cetac|schuko|powercon|distribui|trifás|monofás/i.test(t)) return 'Power';
  if (/LED|ledwall|controladora|novastar|brompton|colorlight|fibra|conversor/i.test(t)) return 'Ledwall';
  if (/projetor|lente|frame/i.test(b.kind)) return 'Projeção';
  return 'Sinal e outros';
}

/** Linhas do material agrupadas por categoria (só as categorias que têm linhas). */
export function bomByCategory<T extends { kind: string; model: string }>(bom: T[]): [string, T[]][] {
  return BOM_CATEGORIES.map((c): [string, T[]] => [c, bom.filter((b) => bomCategory(b) === c)]).filter(([, l]) => l.length > 0);
}

export interface PdfOptions {
  /** Imagem 3D do projeto (JPEG) para a folha de apresentação; sem ela, essa folha não sai. */
  render?: Uint8Array;
  /**
   * Desenho em traço de cada vista (PNG), tirado da cena 3D com o enquadramento de `buildView` (min/max).
   * Com ele, a folha mostra a geometria real e por cima só vão as cotas, os feixes e o chão.
   */
  views?: Partial<Record<ViewDrawing['kind'], Uint8Array>>;
}

export async function buildPdf(project: Project, cat: Catalog, analysis?: Analysis, opts: PdfOptions = {}): Promise<Uint8Array> {
  const a = analysis ?? analyzeProject(project, cat);
  const doc = await PDFDocument.create();
  doc.setTitle(`${project.meta.name} — Desenho técnico`);
  doc.setAuthor(project.meta.author || 'Smart Sim Tool');
  doc.setCreator('Smart Sim Tool');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const sheets: Sheet[] = [];
  const newSheet = (title: string, scale: string): Sheet => {
    const s = new Sheet(doc.addPage([PAGE.w * MM, PAGE.h * MM]), font, bold, title, scale);
    drawFrame(s);
    sheets.push(s);
    return s;
  };

  // ── Folha 1: apresentação, com a imagem 3D do projeto (só quando a aplicação a fornece) ──
  if (opts.render) {
    const s0 = newSheet('Apresentação — vista 3D do projeto', '—');
    const img = await doc.embedJpg(opts.render);
    const top0 = FRAME.y0 + TB.h, box = { x: FRAME.x0, y: top0, w: FRAME.x1 - FRAME.x0, h: FRAME.y1 - top0 };
    // A imagem enche a área toda acima do carimbo, sem deformar (o que sobra dos lados fica fora).
    const k = Math.max(box.w / img.width, box.h / img.height), iw = img.width * k, ih = img.height * k;
    s0.page.pushOperators(pushGraphicsState(), rectangle(box.x * MM, box.y * MM, box.w * MM, box.h * MM), clip(), endPath());
    s0.page.drawImage(img, { x: (box.x + (box.w - iw) / 2) * MM, y: (box.y + (box.h - ih) / 2) * MM, width: iw * MM, height: ih * MM });
    s0.page.pushOperators(popGraphicsState());
    s0.rect(box.x, box.y, box.w, box.h, 0.35);
    drawSummary(s0, project, cat, a);
  }

  // ── Vista 3D em traço, depois planta, alçado e corte: cada vista numa folha inteira ──
  const top = FRAME.y0 + TB.h, full: Viewport = { x: FRAME.x0, y: top, w: FRAME.x1 - FRAME.x0, h: FRAME.y1 - top };
  const SHEET_TITLES: Record<string, string> = { iso: 'Vista 3D — conjunto', plan: 'Planta', front: 'Alçado frontal', side: 'Corte lateral' };
  for (const kind of ['iso', 'plan', 'front', 'side'] as const) {
    const v = buildView(project, a, cat, kind);
    // A maior escala normalizada em que a vista cabe na folha, com margem para as cotas.
    const den = SCALES.find((d) => ((v.max[0] - v.min[0]) * 1000) / d <= full.w - 2 * PAD - 16 && ((v.max[1] - v.min[1]) * 1000) / d <= full.h - 2 * PAD - 16) ?? SCALES[SCALES.length - 1];
    const sv = newSheet(SHEET_TITLES[kind], `1:${den}`);
    drawView(sv, full, v, den, 1, opts.views?.[kind] ? await doc.embedPng(opts.views[kind]!) : undefined);
    drawLegend(sv, project, a, kind === 'iso' ? 'notes' : 'summary');
  }
  // Estrados e truss logo a seguir às vistas; depois a cablagem LED e o resto.
  if (a.stages.length) drawStagesSheet(newSheet('Estrados — planta, alçado e peças', '—'), project, a);
  if (hasStructures(project)) drawStructuresSheet(newSheet('Estruturas truss — peças e cargas', '—'), project, a);
  // Uma folha de projeção por superfície que tenha projetores ligados a iluminá-la.
  for (const surf of surfacesOf(project)) {
    const plan = projectionPlan(project, cat, surf.id, { alphaW: 16 });
    if (plan && plan.projectors.length) drawProjectionSheet(newSheet(projectionSheetTitle(surf.name), `1:${projectionScale(plan)}`), plan, project, cat);
  }

  // ── Ligações do LED Project (sinal e corrente de cada ecrã), diagrama de sinal e diagrama de power ──
  drawLedProjectSheets((title) => newSheet(title, '—'), project, cat, a.power);
  for (const r of a.rigs) if (r.mode !== 'none') drawRigSheet(newSheet(`Estrutura — ${r.name}`, '—'), project, cat, r);
  // O diagrama de sinal vai sempre que haja ecrãs LED: se nunca foi gerado no separador Diagrama, gera-se aqui a partir do LED Project.
  const sigProject = project.diagram.nodes.length || !ledProjectOf(project).screens.some((x) => x.pieces.length) ? project : { ...project, diagram: generateDiagram(project, cat) };
  if (sigProject.diagram.nodes.length) drawDiagramSheet(newSheet('Diagrama de sinal', '—'), sigProject, cat);
  const powerGraph = buildPowerGraph(project, cat, a);
  if (powerGraph.nodes.length > 1) drawPowerDiagramSheet(newSheet('Diagrama de power', '—'), powerGraph);

  // ── Folhas seguintes: mapas ─────────────────────────────────────────────
  const ROW = 6.4, X = FRAME.x0 + 5, LIMIT = FRAME.y0 + TB.h + 6;
  let s = newSheet('Mapas de equipamento e quadro elétrico', '—');
  let y = FRAME.y1 - 10;
  const ensure = (need: number) => {
    if (y - need >= LIMIT) return;
    s = newSheet('Mapas de equipamento (continuação)', '—');
    y = FRAME.y1 - 10;
  };
  const header = (cols: Col[]) => {
    const W = cols.reduce((t, c) => t + c.w, 0);
    s.rect(X, y - ROW, W, ROW, 0.35, LIGHT);
    let cx = X;
    for (const c of cols) {
      s.text(s.fit(c.h, 7, c.w - 2, true), c.a === 'r' ? cx + c.w - 1.2 : cx + 1.2, y - ROW + 1.9, 7, { bold: true, anchor: c.a === 'r' ? 'r' : 'l' });
      cx += c.w;
    }
    y -= ROW;
  };
  const table = (title: string, cols: Col[], rows: string[][]) => {
    if (!rows.length) return;
    ensure(ROW * 3 + 8);
    s.text(title, X, y - 3.5, 10, { bold: true });
    y -= 6;
    header(cols);
    const W = cols.reduce((t, c) => t + c.w, 0);
    for (const r of rows) {
      if (y - ROW < LIMIT) { ensure(Infinity); header(cols); }
      let cx = X;
      s.line(X, y - ROW, X + W, y - ROW, 0.1, GREY);
      cols.forEach((c, i) => {
        s.text(s.fit(r[i] ?? '', 7.5, c.w - 2), c.a === 'r' ? cx + c.w - 1.2 : cx + 1.2, y - ROW + 1.9, 7.5, { anchor: c.a === 'r' ? 'r' : 'l', bold: i === 0 });
        cx += c.w;
      });
      y -= ROW;
    }
    y -= 7;
  };
  const opt = (v: number | null | undefined, d = 2) => (v === null || v === undefined ? '—' : num(v, d));
  const ledSource = (id: string): string => {
    const it = project.items.find((i) => i.id === id);
    return it?.type === 'ledwall' ? cat.led(it.panel)?.verified ?? '' : '';
  };
  const R = 'r' as const;

  table('MAPA DE PROJETORES', [
    { h: 'Ref.', w: 14 }, { h: 'Projetor', w: 50 }, { h: 'Lente', w: 68 }, { h: 'TR', w: 12, a: R }, { h: 'Zoom %', w: 14, a: R },
    { h: 'Dist. (m)', w: 16, a: R }, { h: 'Imagem L×A (m)', w: 28, a: R }, { h: 'Área (m2)', w: 16, a: R }, { h: 'Lux méd.', w: 16, a: R },
    { h: 'Nits', w: 13, a: R }, { h: 'Pixel (mm)', w: 17, a: R }, { h: 'Shift V/H (%)', w: 22, a: R }, { h: 'Posição X/Y/Z (m)', w: 38, a: R },
    { h: 'Rot. Y/P/R (°)', w: 32, a: R }, { h: 'P (W)', w: 14, a: R }, { h: 'I (A)', w: 12, a: R },
  ], a.projectors.map((p) => {
    const it = project.items.find((i) => i.id === p.id);
    if (!it || it.type !== 'projector') return [];
    return [
      p.name + (p.on ? '' : ' (off)'), p.model, p.lensModel, num(p.tr, 2), int(it.zoom * 100), opt(p.throwDistance),
      p.imageWidth && p.imageHeight ? `${num(p.imageWidth)} × ${num(p.imageHeight)}` : '—', num(p.area, 1), int(p.luxAvg), int(p.nitsAvg),
      p.pixelMm ? num(p.pixelMm.avg, 2) : '—', `${num(it.shiftV, 0)} / ${num(it.shiftH, 0)}`,
      it.pos.map((v) => num(v)).join(' / '), it.rot.map((v) => num(v, 1)).join(' / '), int(p.powerW), num(p.currentA, 1),
    ];
  }).filter((r) => r.length > 0));

  table('MAPA DE LEDWALLS', [
    { h: 'Ref.', w: 24 }, { h: 'Painel', w: 68 }, { h: 'Matriz', w: 18, a: R }, { h: 'L × A (m)', w: 28, a: R }, { h: 'Resolução (px)', w: 30, a: R },
    { h: 'Pitch', w: 13, a: R }, { h: 'Nits', w: 14, a: R }, { h: 'Área (m2)', w: 17, a: R }, { h: 'Peso (kg)', w: 18, a: R }, { h: 'P máx. (W)', w: 20, a: R },
    { h: 'P méd. (W)', w: 20, a: R }, { h: 'I máx. (A)', w: 18, a: R }, { h: 'Circ. 16 A', w: 17, a: R }, { h: 'Portas 1G', w: 17, a: R },
    { h: 'Visão mín. (m)', w: 24, a: R }, { h: 'Dados', w: 22 },
  ], a.ledWalls.filter((l) => l.ok).map((l) => [
    l.name, l.model, `${l.cols} × ${l.rows}`, `${num(l.chordM)} × ${num(l.heightM)}`, `${l.resX} × ${l.resY}`, num(l.pitch, 1), int(l.nits),
    num(l.areaM2, 1), int(l.weightKg), int(l.powerMaxW), int(l.powerAvgW), num(l.currentMaxA, 1), String(l.circuits16A), String(l.ports),
    num(l.minViewM, 1), ledSource(l.id),
  ]));

  const sp = a.ledSpacing.filter((x) => x.right || x.above || a.ledWalls.length > 1);
  if (sp.length) {
    const name = (id: string) => a.ledWalls.find((l) => l.id === id)?.name ?? id;
    const gap = (g: { name: string; gapM: number } | null) => !g ? '—' : g.gapM < -0.001 ? `sobreposta ${num(-g.gapM)} (${g.name})` : `${num(Math.max(0, g.gapM))} (${g.name})`;
    table('POSIÇÃO DOS LEDWALLS', [
      { h: 'Ref.', w: 40 }, { h: 'Base ao chão (m)', w: 30, a: R }, { h: 'Ao LED à direita (m)', w: 60 }, { h: 'Ao LED por cima (m)', w: 60 },
    ], sp.map((x) => [name(x.id), num(x.floorM), gap(x.right), gap(x.above)]));
  }

  table('SUPERFÍCIES DE PROJEÇÃO', [
    { h: 'Ref.', w: 44 }, { h: 'Forma', w: 26 }, { h: 'Desenvolvida L×A (m)', w: 40, a: R }, { h: 'Área (m2)', w: 22, a: R }, { h: 'Cobertura (%)', w: 26, a: R },
    { h: 'Sobreposição (%)', w: 30, a: R }, { h: 'Lux méd.', w: 22, a: R }, { h: 'Lux máx.', w: 22, a: R }, { h: 'Nits méd.', w: 22, a: R },
  ], a.surfaces.map((f) => [
    f.name, { plane: 'Plana', cylinder: 'Cilíndrica', dome: 'Cúpula', mesh: 'Modelo 3D' }[f.shape] ?? f.shape, `${num(f.w)} × ${num(f.h)}`, num(f.area, 1),
    num(f.map.coverage * 100, 0), num(f.map.overlap * 100, 0), int(f.map.luxAvg), int(f.map.maxLux), int(f.map.nitsAvg),
  ]));

  // Lista de material por categorias, cada uma com a sua tabela.
  // Power: os circuitos de cada ledwall entram na lista, ao lado do material físico.
  const powerLines = ledProjectOf(project).screens.flatMap((sc) => {
    const an = analyzeScreen(sc, cabinetList(project, cat), cat, project.settings), n = an.power.filter((c) => c.pieces.length).length;
    return n ? [{ qty: n, kind: 'Circuito', brand: '', model: `CE ${screenWiringOf(sc).circuitA} A a ${project.settings.mainsVoltage} V — ${sc.name} (${int(an.circuitW)} W cada)` }] : [];
  });
  for (const [name, lines] of bomByCategory([...a.bom, ...powerLines]))
    table(`LISTA DE MATERIAL — ${name.toUpperCase()}`, [{ h: 'Qt.', w: 16, a: R }, { h: 'Tipo', w: 36 }, { h: 'Marca', w: 44 }, { h: 'Modelo', w: 120 }],
      lines.map((b) => [String(b.qty), b.kind, b.brand, b.model]));

  const t = a.totals;
  table('QUADRO ELÉTRICO — RESUMO', [{ h: 'Grandeza', w: 80 }, { h: 'Valor', w: 50, a: R }], [
    ['Tensão de cálculo', voltageLabel(project.settings)],
    ['Potência máxima total', `${num(t.powerMaxW / 1000, 2)} kW`],
    ['Corrente total (monofásico)', `${num(t.currentA, 1)} A`],
    ['Corrente por fase (trifásico equilibrado)', `${num(t.perPhaseA, 1)} A`],
    ['Dissipação térmica', `${int(t.btuH)} BTU/h`],
    ['Peso total do equipamento', `${int(t.weightKg)} kg`],
  ]);

  table('AVISOS', [{ h: 'Elemento', w: 40 }, { h: 'Aviso', w: 300 }], a.warnings.map((w) => [w.item, w.text]));

  sheets.forEach((sh, i) => drawTitleBlock(sh, project, i + 1, sheets.length));
  return doc.save();
}
