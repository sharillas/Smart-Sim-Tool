// Test pattern de um ecrã do LED Project, à resolução real e só nas formas das peças (retângulos, triângulos, quartos, tiras).
import type { Catalog } from '../core/db';
import type { Settings } from '../core/model';
import { CabinetDef, LedScreen, pieceBox } from '../core/ledproject';
import { layoutCanvas } from '../core/ledprojectcanvas';
import { ScreenAnalysis, SigItem, analyzeScreen } from '../core/ledsignal';
import { COLOR_BARS, LedPattern, checkerIndex, fitScale, isAnimated, ledPatternOf, phaseAt } from '../core/ledpattern';
import { screenWiringOf } from '../core/ledwiring';
import { drawClock, drawSweep } from './ledPattern';
import { colorIndexes, gridPositions, pieceLabel } from '../core/ledscreenpattern';
import { CHAIN_COLORS } from '../core/wiring';

export interface ScreenRender { canvas: HTMLCanvasElement; resX: number; resY: number; scale: number }

const FONT = 'Segoe UI, Arial, sans-serif';

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${c((n >> 16) & 255)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

/** Desenha o pattern do ecrã; null sem peças. `maxSide` limita o lado maior do canvas (pré-visualização). */
export function renderScreenPattern(s: LedScreen, cabs: CabinetDef[], cat: Catalog, settings: Settings, maxSide?: number, analysis?: ScreenAnalysis): ScreenRender | null {
  const L = layoutCanvas([s], cabs, 0).screens[0];
  if (!L || !L.w || !L.pieces.length) return null;
  const P = ledPatternOf(s), W = L.w, H = L.h;
  const sc = Math.min(fitScale(W, H), maxSide ? maxSide / Math.max(W, H) : 1);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(W * sc));
  c.height = Math.max(1, Math.round(H * sc));
  const g = c.getContext('2d')!;
  g.setTransform(sc, 0, 0, sc, 0, 0);
  g.imageSmoothingEnabled = false;
  const lw = (px: number) => Math.max(px, 1.2 / sc);

  const byId = new Map(cabs.map((x) => [x.id, x]));
  const items: SigItem[] = s.pieces.filter((p) => byId.has(p.cabinet)).map((pc) => ({ pc, cab: byId.get(pc.cabinet)!, box: pieceBox(pc, byId.get(pc.cabinet)!) }));
  const pos = gridPositions(items), rows = Math.max(1, ...[...pos.values()].map((p) => p.row + 1));
  const shapes = new Map(L.pieces.map((p) => [p.id, p]));
  const outline = new Path2D();
  for (const p of L.pieces) { p.poly.forEach(([x, y], i) => (i ? outline.lineTo(x, y) : outline.moveTo(x, y))); outline.closePath(); }
  const polyPath = (id: string): Path2D => {
    const q = new Path2D();
    shapes.get(id)!.poly.forEach(([x, y], i) => (i ? q.lineTo(x, y) : q.moveTo(x, y)));
    q.closePath();
    return q;
  };

  // ── Fundo ──
  g.save();
  g.clip(outline);
  if (P.mode === 'solid') {
    g.fillStyle = P.solid;
    g.fillRect(0, 0, W, H);
    g.restore();
    return { canvas: c, resX: W, resY: H, scale: sc }; // cor pura: sem guias nem texto
  }
  const needChains = P.colorBy !== 'pattern' || P.labels === 'port' || P.path;
  const an = needChains ? analysis ?? analyzeScreen(s, cabs, cat, settings) : null;
  const chainOf = new Map<string, { chain: number; index: number }>();
  if (P.colorBy === 'controller') an?.units.forEach((u) => { let i = 0; for (const ci of u.chains) for (const id of an.data[ci]?.pieces ?? []) chainOf.set(id, { chain: u.index, index: i++ }); });
  else (P.colorBy === 'circuit' ? an?.power : an?.data)?.forEach((ch, ci) => ch.pieces.forEach((id, i) => chainOf.set(id, { chain: ci, index: i })));

  const byChain = P.mode === 'checker' && P.colorBy !== 'pattern';
  if (byChain) {
    for (const it of items) {
      const ch = chainOf.get(it.pc.id), q = pos.get(it.pc.id)!;
      g.fillStyle = ch ? shade(CHAIN_COLORS[ch.chain % CHAIN_COLORS.length], (q.col + q.row) % 2 ? 0.7 : 1) : '#2a2a2a';
      g.fill(polyPath(it.pc.id));
      if (!ch) {
        const r = shapes.get(it.pc.id)!.rect;
        g.strokeStyle = '#ff3b3b'; g.lineWidth = lw(Math.max(2, r.w / 40));
        g.beginPath(); g.moveTo(r.x, r.y); g.lineTo(r.x + r.w, r.y + r.h); g.moveTo(r.x + r.w, r.y); g.lineTo(r.x, r.y + r.h); g.stroke();
      }
    }
  } else if (P.mode === 'checker') {
    const n = P.colors.length, d = P.div, idx = colorIndexes(items, n);
    for (const it of items) {
      const r = shapes.get(it.pc.id)!.rect, q = pos.get(it.pc.id)!;
      if (d === 1) { g.fillStyle = P.colors[idx.get(it.pc.id) ?? 0]; g.fill(polyPath(it.pc.id)); continue; }
      g.save();
      g.clip(polyPath(it.pc.id));
      for (let j = 0; j < d; j++)
        for (let i = 0; i < d; i++) {
          g.fillStyle = P.colors[checkerIndex(q.col * d + i, q.row * d + (d - 1 - j), n)];
          const x0 = r.x + Math.round((i * r.w) / d), y0 = r.y + Math.round((j * r.h) / d);
          g.fillRect(x0, y0, r.x + Math.round(((i + 1) * r.w) / d) - x0, r.y + Math.round(((j + 1) * r.h) / d) - y0);
        }
      g.restore();
    }
  } else if (P.mode === 'bars' || P.mode === 'gray') {
    const n = P.mode === 'bars' ? COLOR_BARS.length : Math.max(2, Math.min(64, Math.round(P.steps)));
    const along = P.orient === 'v' ? W : H;
    for (let i = 0; i < n; i++) {
      const a = Math.round((i * along) / n), b = Math.round(((i + 1) * along) / n);
      if (P.mode === 'bars') g.fillStyle = COLOR_BARS[i];
      else { const v = Math.round((i * 255) / (n - 1)); g.fillStyle = `rgb(${v},${v},${v})`; }
      if (P.orient === 'v') g.fillRect(a, 0, b - a, H); else g.fillRect(0, a, W, b - a);
    }
  } else {
    const gr = P.orient === 'v' ? g.createLinearGradient(0, 0, W, 0) : g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, '#000'); gr.addColorStop(1, '#fff');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
  }
  g.restore();

  const guide = P.guideColor, gw = lw(P.guideWidth), m = Math.min(W, H);

  // ── Contorno de cada peça ──
  if (P.guides.panelGrid) {
    g.save();
    g.strokeStyle = guide; g.globalAlpha = 0.55; g.lineWidth = lw(Math.max(1, P.guideWidth / 2)); g.lineJoin = 'round';
    g.stroke(outline);
    g.restore();
  }

  // ── Percurso do cabo de dados ──
  if (P.path && an) {
    an.data.forEach((ch, ci) => {
      const pts = ch.pieces.map((id) => shapes.get(id)).filter((p) => !!p).map((p) => [p!.rect.x + p!.rect.w / 2, p!.rect.y + p!.rect.h / 2] as const);
      if (!pts.length) return;
      const col = CHAIN_COLORS[ci % CHAIN_COLORS.length], ref = Math.min(...L.pieces.map((p) => Math.min(p.rect.w, p.rect.h)));
      const wpx = lw(Math.max(2, ref / 22));
      for (const [stroke, width] of [['#000', wpx * 2.2], [byChain && P.colorBy === 'port' ? '#fff' : col, wpx]] as const) {
        g.strokeStyle = stroke; g.lineWidth = width; g.lineJoin = 'round'; g.lineCap = 'round';
        g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
      }
      const [x0, y0] = pts[0], rr = ref * 0.16;
      g.fillStyle = col; g.strokeStyle = '#000'; g.lineWidth = lw(rr / 5);
      g.beginPath(); g.arc(x0, y0, rr, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = '#fff'; g.font = `700 ${Math.round(rr * 1.0)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(`S${ci + 1}`, x0, y0 + rr * 0.05);
    });
  }

  // ── Etiquetas das peças, no centro de cada forma ──
  if (P.labels !== 'none') {
    const ref = Math.min(...L.pieces.map((p) => Math.min(p.rect.w, p.rect.h)));
    const fs = Math.max(6, Math.round(ref * 0.16));
    g.font = `600 ${fs}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = lw(fs / 6); g.strokeStyle = 'rgba(0,0,0,0.75)'; g.fillStyle = '#fff'; g.lineJoin = 'round';
    for (const it of items) {
      const poly = shapes.get(it.pc.id)!.poly;
      const cx = poly.reduce((a, [x]) => a + x, 0) / poly.length, cy = poly.reduce((a, [, y]) => a + y, 0) / poly.length;
      const txt = pieceLabel(P.labels, pos.get(it.pc.id)!, rows, chainOf.get(it.pc.id), P.colorBy);
      g.strokeText(txt, cx, cy + fs * 0.9); g.fillText(txt, cx, cy + fs * 0.9);
    }
  }

  // ── Guias do ecrã, só sobre as peças ──
  g.save();
  g.clip(outline);
  g.strokeStyle = guide; g.lineWidth = gw; g.lineCap = 'butt';
  const line = (x0: number, y0: number, x1: number, y1: number) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  if (P.guides.border) g.strokeRect(gw / 2, gw / 2, W - gw, H - gw);
  if (P.guides.center) { line(W / 2, 0, W / 2, H); line(0, H / 2, W, H / 2); }
  if (P.guides.diagonals) { line(0, 0, W, H); line(W, 0, 0, H); }
  if (P.guides.circle) { g.beginPath(); g.arc(W / 2, H / 2, m / 2 - gw / 2, 0, Math.PI * 2); g.stroke(); }
  if (P.guides.corners) {
    const r = m / 6;
    for (const [x, y] of [[r, r], [W - r, r], [r, H - r], [W - r, H - r]]) { g.beginPath(); g.arc(x, y, r - gw / 2, 0, Math.PI * 2); g.stroke(); }
  }
  g.restore();

  // ── Nome e resolução ──
  if (P.info) {
    const fs = Math.max(8, Math.min(m * 0.11, W * 0.07));
    const name = s.name, sub = `${W} × ${H} px`;
    g.font = `800 ${fs}px ${FONT}`;
    const tw = Math.max(g.measureText(name).width, (g.font = `600 ${fs * 0.5}px ${FONT}`, g.measureText(sub).width));
    const bw = tw + fs * 1.4, bh = fs * 2.2, bx = W / 2 - bw / 2, by = H / 2 - bh / 2, br = fs * 0.35;
    g.fillStyle = 'rgba(0,0,0,0.62)'; g.strokeStyle = guide; g.lineWidth = lw(Math.max(1, fs / 18));
    g.beginPath(); g.roundRect(bx, by, bw, bh, br); g.fill(); g.stroke();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `800 ${fs}px ${FONT}`; g.fillText(name, W / 2, H / 2 - fs * 0.3);
    g.font = `600 ${fs * 0.5}px ${FONT}`; g.fillText(sub, W / 2, H / 2 + fs * 0.6);
  }
  return { canvas: c, resX: W, resY: H, scale: sc };
}

/**
 * Pattern do ecrã com sinais dinâmicos (radar, círculo, barras, hue, relógio): a imagem estática desenha-se uma vez e,
 * a cada frame, é copiada e coberta pelo varrimento, que só aparece onde há peças (não nos vazios entre elas).
 * O tempo vem do relógio do sistema, como nos ledwalls do 3D.
 */
export class ScreenAnimator {
  readonly P: LedPattern;
  readonly base: ScreenRender | null;
  readonly fps: number;
  private readonly outline = new Path2D();

  constructor(s: LedScreen, cabs: CabinetDef[], cat: Catalog, settings: Settings, maxSide?: number, analysis?: ScreenAnalysis) {
    this.P = ledPatternOf(s);
    this.base = renderScreenPattern(s, cabs, cat, settings, maxSide, analysis);
    this.fps = screenWiringOf(s).fps || 60;
    const L = layoutCanvas([s], cabs, 0).screens[0];
    for (const p of L?.pieces ?? []) { p.poly.forEach(([x, y], i) => (i ? this.outline.lineTo(x, y) : this.outline.moveTo(x, y))); this.outline.closePath(); }
  }

  get animated(): boolean { return isAnimated(this.P.anim); }

  draw(dst: HTMLCanvasElement, now = Date.now()): void {
    const b = this.base;
    if (!b) return;
    if (dst.width !== b.canvas.width || dst.height !== b.canvas.height) { dst.width = b.canvas.width; dst.height = b.canvas.height; }
    const g = dst.getContext('2d')!, A = this.P.anim, t = now / 1000;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, dst.width, dst.height);
    g.filter = A.hue ? `hue-rotate(${Math.round(phaseAt(t, A.period * 2) * 360)}deg)` : 'none';
    g.drawImage(b.canvas, 0, 0);
    g.filter = 'none';
    g.setTransform(b.scale, 0, 0, b.scale, 0, 0);
    if (A.sweep !== 'none') {
      g.save();
      g.clip(this.outline);
      drawSweep(g, A, phaseAt(t, A.period), b.resX, b.resY, b.scale);
      g.restore();
    }
    if (A.clock) drawClock(g, A, now, this.fps, b.resX, b.resY, b.scale);
    g.setTransform(1, 0, 0, 1, 0, 0);
  }
}
