// Pixel map de um ledwall à resolução real: padrão, painéis numerados, portas da cablagem, guias e ficha.
// Desenhado em coordenadas de píxel do LED; quando o ledwall é maior do que o canvas aceita (ou na vista 3D),
// o mesmo desenho é feito à escala.
import type { Catalog } from '../core/db';
import { LedWallItem, Settings, wiringOf } from '../core/model';
import { CHAIN_COLORS, analyzeWiring } from '../core/wiring';
import { rowSpecs, wallHeightM } from '../core/ledrows';
import {
  COLOR_BARS, LedAnim, LedPattern, TileChain, barFront, checkerIndex, circleRadius, fitScale, frameNumber, isAnimated,
  controllerLabel, ledPatternOf, phaseAt, radarAngle, tileChains, tileLabel, tileRectRows, timecode,
} from '../core/ledpattern';

export interface LedRender {
  canvas: HTMLCanvasElement;
  resX: number;
  resY: number;
  /** Escala aplicada (1 = píxel a píxel). */
  scale: number;
}

const FONT = 'Segoe UI, Arial, sans-serif';

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${c((n >> 16) & 255)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

/**
 * Desenha o pixel map. `maxSide` limita o lado maior do canvas (vista 3D, pré-visualização);
 * sem ele usa a resolução nativa sempre que o browser a aceita.
 */
export function renderLedPattern(item: LedWallItem, cat: Catalog, settings: Settings, opt: { maxSide?: number; pattern?: LedPattern } = {}): LedRender | null {
  const panel = cat.led(item.panel);
  if (!panel) return null;
  const P = opt.pattern ?? ledPatternOf(item);
  const cols = Math.max(1, Math.round(item.cols)), rows = Math.max(1, Math.round(item.rows));
  const res = panel.res, rowPx = rowSpecs(item, cat).map((r) => r.panel.res[1]), W = cols * res[0], H = rowPx.reduce((a, b) => a + b, 0);
  const s = Math.min(fitScale(W, H), opt.maxSide ? opt.maxSide / Math.max(W, H) : 1);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(W * s));
  c.height = Math.max(1, Math.round(H * s));
  const g = c.getContext('2d')!;
  g.setTransform(s, 0, 0, s, 0, 0);
  g.imageSmoothingEnabled = false;
  // Linhas finas continuam visíveis quando o desenho é reduzido.
  const lw = (px: number) => Math.max(px, 1.2 / s);
  const count = cols * rows;
  const tiles = Array.from({ length: count }, (_, t) => tileRectRows(t, cols, rowPx, res[0]));

  // ── Fundo ──
  if (P.mode === 'solid') {
    g.fillStyle = P.solid;
    g.fillRect(0, 0, W, H);
    return { canvas: c, resX: W, resY: H, scale: s }; // cor pura: sem guias nem texto
  }
  const wr = P.colorBy !== 'pattern' || P.labels === 'port' || P.path ? analyzeWiring(item, cat, settings) : null;
  const chains: TileChain[] | undefined = wr ? tileChains(wr, P.colorBy === 'circuit' ? 'power' : P.colorBy === 'controller' ? 'controller' : 'data') : undefined;
  const dataChains = wr && (P.colorBy === 'circuit' || P.colorBy === 'controller') ? tileChains(wr, 'data') : chains;

  const byChain = P.mode === 'checker' && P.colorBy !== 'pattern';
  if (byChain && chains) {
    for (const r of tiles) {
      const ch = chains[r.row * cols + r.col];
      g.fillStyle = ch.chain < 0 ? '#2a2a2a' : shade(CHAIN_COLORS[ch.chain % CHAIN_COLORS.length], (r.col + r.row) % 2 ? 0.7 : 1);
      g.fillRect(r.x, r.y, r.w, r.h);
      if (ch.chain < 0) {
        g.strokeStyle = '#ff3b3b'; g.lineWidth = lw(Math.max(2, r.w / 40));
        g.beginPath(); g.moveTo(r.x, r.y); g.lineTo(r.x + r.w, r.y + r.h); g.moveTo(r.x + r.w, r.y); g.lineTo(r.x, r.y + r.h); g.stroke();
      }
    }
  } else if (P.mode === 'checker') {
    const n = P.colors.length, d = P.div;
    for (const r of tiles)
      for (let j = 0; j < d; j++)
        for (let i = 0; i < d; i++) {
          g.fillStyle = P.colors[checkerIndex(r.col * d + i, r.row * d + (d - 1 - j), n)];
          const x0 = r.x + Math.round((i * r.w) / d), y0 = r.y + Math.round((j * r.h) / d);
          g.fillRect(x0, y0, r.x + Math.round(((i + 1) * r.w) / d) - x0, r.y + Math.round(((j + 1) * r.h) / d) - y0);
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

  // ── Grelha de painéis ──
  const guide = P.guideColor, gw = lw(P.guideWidth);
  if (P.guides.panelGrid) {
    g.strokeStyle = guide; g.globalAlpha = 0.55; g.lineWidth = lw(Math.max(1, P.guideWidth / 2));
    g.beginPath();
    for (let i = 1; i < cols; i++) { g.moveTo(i * res[0], 0); g.lineTo(i * res[0], H); }
    for (let j = 1, y = 0; j < rows; j++) { y += rowPx[rows - j]; g.moveTo(0, y); g.lineTo(W, y); }
    g.stroke();
    g.globalAlpha = 1;
  }

  // ── Percurso do cabo de dados ──
  if (P.path && wr && dataChains) {
    wr.data.forEach((ch, ci) => {
      if (ch.tiles.length < 1) return;
      const pts = ch.tiles.map((t) => { const r = tiles[t]; return [r.x + r.w / 2, r.y + r.h / 2] as const; });
      const col = CHAIN_COLORS[ci % CHAIN_COLORS.length];
      const wpx = lw(Math.max(2, Math.min(res[0], res[1]) / 22));
      for (const [stroke, width] of [['#000', wpx * 2.2], [byChain && P.colorBy === 'port' ? '#fff' : col, wpx]] as const) {
        g.strokeStyle = stroke; g.lineWidth = width; g.lineJoin = 'round'; g.lineCap = 'round';
        g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
      }
      // Entrada da porta: círculo com o número.
      const [x0, y0] = pts[0], rr = Math.min(res[0], res[1]) * 0.16;
      g.fillStyle = col; g.strokeStyle = '#000'; g.lineWidth = lw(rr / 5);
      g.beginPath(); g.arc(x0, y0, rr, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = '#fff'; g.font = `700 ${Math.round(rr * 1.1)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(ci + 1), x0, y0 + rr * 0.05);
    });
  }

  // ── Etiquetas dos painéis ──
  if (P.labels !== 'none') {
    const fs = Math.max(6, Math.round(Math.min(res[0], res[1]) * 0.16));
    g.font = `600 ${fs}px ${FONT}`; g.textAlign = 'left'; g.textBaseline = 'top';
    g.lineWidth = lw(fs / 6); g.strokeStyle = 'rgba(0,0,0,0.75)'; g.fillStyle = '#fff'; g.lineJoin = 'round';
    for (let t = 0; t < count; t++) {
      const r = tiles[t], txt = P.labels === 'port' && P.colorBy === 'controller' ? (chains?.[t] && chains[t].chain >= 0 ? controllerLabel(chains[t].chain) : '—') : tileLabel(t, cols, rows, P.labels, dataChains);
      const x = r.x + fs * 0.35, y = r.y + fs * 0.3;
      g.strokeText(txt, x, y); g.fillText(txt, x, y);
    }
  }

  // ── Guias ──
  g.strokeStyle = guide; g.lineWidth = gw; g.lineCap = 'butt';
  const m = Math.min(W, H);
  const line = (x0: number, y0: number, x1: number, y1: number) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  if (P.guides.border) g.strokeRect(gw / 2, gw / 2, W - gw, H - gw);
  if (P.guides.center) { line(W / 2, 0, W / 2, H); line(0, H / 2, W, H / 2); }
  if (P.guides.diagonals) { line(0, 0, W, H); line(W, 0, 0, H); }
  if (P.guides.circle) { g.beginPath(); g.arc(W / 2, H / 2, m / 2 - gw / 2, 0, Math.PI * 2); g.stroke(); }
  if (P.guides.corners) {
    const r = m / 6;
    for (const [x, y] of [[r, r], [W - r, r], [r, H - r], [W - r, H - r]]) { g.beginPath(); g.arc(x, y, r - gw / 2, 0, Math.PI * 2); g.stroke(); }
  }

  // ── Nome e resolução ──
  if (P.info) {
    const fs = Math.max(8, Math.min(m * 0.11, W * 0.07));
    const name = item.name, sub = `${W} × ${H} px`;
    g.font = `800 ${fs}px ${FONT}`;
    const tw = Math.max(g.measureText(name).width, (g.font = `600 ${fs * 0.5}px ${FONT}`, g.measureText(sub).width));
    const bw = tw + fs * 1.4, bh = fs * 2.2, bx = W / 2 - bw / 2, by = H / 2 - bh / 2, br = fs * 0.35;
    g.fillStyle = 'rgba(0,0,0,0.62)'; g.strokeStyle = guide; g.lineWidth = lw(Math.max(1, fs / 18));
    g.beginPath(); g.roundRect(bx, by, bw, bh, br); g.fill(); g.stroke();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `800 ${fs}px ${FONT}`; g.fillText(name, W / 2, H / 2 - fs * 0.3);
    g.font = `600 ${fs * 0.5}px ${FONT}`; g.fillText(sub, W / 2, H / 2 + fs * 0.6);
  }

  // ── Ficha no fundo ──
  if (P.footer && H * s >= 120) {
    const fs = Math.max(7, Math.min(H * 0.035, W * 0.018));
    const wm = (cols * panel.panel.w) / 1000, hm = wallHeightM(item, cat);
    const ports = wr ? wr.data.filter((d) => d.tiles.length).length : 0;
    const txt = `${panel.brand} ${panel.model} · P${panel.pitch} · ${cols}×${rows} painéis ${rowPx.some((q) => q !== res[1]) ? '(linhas mistas)' : `de ${res[0]}×${res[1]} px`} · ${wm.toFixed(2)} × ${hm.toFixed(2)} m${ports ? ` · ${ports} porta${ports > 1 ? 's' : ''}` : ''}`;
    g.font = `600 ${fs}px ${FONT}`; g.textAlign = 'left'; g.textBaseline = 'bottom';
    const tw = g.measureText(txt).width, pad = fs * 0.45;
    g.fillStyle = 'rgba(0,0,0,0.62)';
    g.fillRect(gw + pad, H - gw - pad - fs * 1.5, tw + pad * 2, fs * 1.5);
    g.fillStyle = '#fff';
    g.fillText(txt, gw + pad * 2, H - gw - pad - fs * 0.25);
  }
  return { canvas: c, resX: W, resY: H, scale: s };
}

export const ledPatternFileName = (item: LedWallItem, r: { resX: number; resY: number }): string =>
  `pixelmap_${item.name.replace(/[^\p{L}\p{N}_-]+/gu, '_')}_${r.resX}x${r.resY}.png`;

// ── Sinais dinâmicos ────────────────────────────────────────────────────────

function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function drawSweep(g: CanvasRenderingContext2D, A: LedAnim, ph: number, W: number, H: number, s: number): void {
  if (A.sweep === 'none') return;
  const m = Math.min(W, H), band = Math.max(4, A.sweepWidth * m), edge = Math.max(2 / s, m * 0.006);
  const solid = rgba(A.sweepColor, 0.95), clear = rgba(A.sweepColor, 0);
  if (A.sweep === 'h' || A.sweep === 'both') {
    const x = barFront(ph, W, band);
    const gr = g.createLinearGradient(x - band, 0, x, 0);
    gr.addColorStop(0, clear); gr.addColorStop(1, rgba(A.sweepColor, 0.8));
    g.fillStyle = gr; g.fillRect(x - band, 0, band, H);
    g.fillStyle = solid; g.fillRect(x - edge, 0, edge, H);
  }
  if (A.sweep === 'v' || A.sweep === 'both') {
    const y = barFront(ph, H, band);
    const gr = g.createLinearGradient(0, y - band, 0, y);
    gr.addColorStop(0, clear); gr.addColorStop(1, rgba(A.sweepColor, 0.8));
    g.fillStyle = gr; g.fillRect(0, y - band, W, band);
    g.fillStyle = solid; g.fillRect(0, y - edge, W, edge);
  }
  const cx = W / 2, cy = H / 2;
  if (A.sweep === 'radar') {
    const a = radarAngle(ph), tail = Math.min(3, Math.max(0.25, A.sweepWidth * 6));
    const gr = g.createConicGradient(a - tail, cx, cy), k = tail / (Math.PI * 2);
    gr.addColorStop(0, clear); gr.addColorStop(k, rgba(A.sweepColor, 0.8)); gr.addColorStop(Math.min(1, k + 1e-4), clear); gr.addColorStop(1, clear);
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    const R = Math.hypot(W, H);
    g.strokeStyle = solid; g.lineWidth = edge; g.lineCap = 'butt';
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); g.stroke();
    g.fillStyle = solid; g.beginPath(); g.arc(cx, cy, edge * 3, 0, Math.PI * 2); g.fill();
  }
  if (A.sweep === 'circle') {
    const r = circleRadius(ph, W, H), inner = Math.max(0, r - band), outer = r + edge;
    const gr = g.createRadialGradient(cx, cy, inner, cx, cy, outer);
    gr.addColorStop(0, clear); gr.addColorStop((r - inner) / (outer - inner), rgba(A.sweepColor, 0.95)); gr.addColorStop(1, clear);
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
  }
}

export function drawClock(g: CanvasRenderingContext2D, A: LedAnim, now: number, fps: number, W: number, H: number, s: number): void {
  const fs = Math.max(9 / s, Math.min(Math.min(W, H) * 0.075, W * 0.06));
  const l1 = timecode(new Date(now), fps), l2 = `F ${frameNumber(now / 1000, fps)} · ${fps} fps`;
  g.font = `700 ${fs}px Consolas, 'Courier New', monospace`;
  const w1 = g.measureText(l1).width;
  g.font = `600 ${fs * 0.42}px Consolas, 'Courier New', monospace`;
  const bw = Math.max(w1, g.measureText(l2).width) + fs * 0.8, bh = fs * 1.75, pad = fs * 0.35;
  const x = A.clockPos === 'center' ? W / 2 - bw / 2 : A.clockPos.endsWith('l') ? pad : W - bw - pad;
  const y = A.clockPos === 'center' ? H / 2 - bh / 2 : A.clockPos.startsWith('t') ? pad : H - bh - pad;
  g.fillStyle = 'rgba(0,0,0,0.78)';
  g.fillRect(x, y, bw, bh);
  g.fillStyle = '#fff'; g.textAlign = 'left'; g.textBaseline = 'top';
  g.font = `700 ${fs}px Consolas, 'Courier New', monospace`;
  g.fillText(l1, x + fs * 0.4, y + fs * 0.15);
  g.fillStyle = '#9fe870';
  g.font = `600 ${fs * 0.42}px Consolas, 'Courier New', monospace`;
  g.fillText(l2, x + fs * 0.4, y + fs * 1.2);
}

/**
 * Pixel map animado: a imagem estática é desenhada uma vez e, a cada frame, copiada (com rotação de hue) e
 * coberta pelo varrimento e pelo relógio. O tempo vem do relógio do sistema, para todas as saídas ficarem em fase.
 */
/** O que a saída e a gravação precisam de um sinal animado (um ledwall ou o canvas inteiro). */
export interface Animator {
  readonly base: LedRender | null;
  readonly fps: number;
  readonly animated: boolean;
  draw(dst: HTMLCanvasElement, now?: number): void;
}

export class LedAnimator implements Animator {
  readonly P: LedPattern;
  readonly base: LedRender | null;
  readonly fps: number;
  constructor(item: LedWallItem, cat: Catalog, settings: Settings, opt: { maxSide?: number; pattern?: LedPattern } = {}) {
    this.P = opt.pattern ?? ledPatternOf(item);
    this.base = renderLedPattern(item, cat, settings, { ...opt, pattern: this.P });
    this.fps = wiringOf(item).fps || 60;
  }

  get animated(): boolean { return isAnimated(this.P.anim); }

  /** Desenha o frame do instante `now` (ms, Date.now()) em `dst`, que fica com o tamanho da imagem. */
  draw(dst: HTMLCanvasElement, now = Date.now()): void {
    const b = this.base;
    if (!b) return;
    if (dst.width !== b.canvas.width || dst.height !== b.canvas.height) { dst.width = b.canvas.width; dst.height = b.canvas.height; }
    const g = dst.getContext('2d')!, A = this.P.anim, t = now / 1000;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.filter = A.hue ? `hue-rotate(${Math.round(phaseAt(t, A.period * 2) * 360)}deg)` : 'none';
    g.drawImage(b.canvas, 0, 0);
    g.filter = 'none';
    g.setTransform(b.scale, 0, 0, b.scale, 0, 0);
    drawSweep(g, A, phaseAt(t, A.period), b.resX, b.resY, b.scale);
    if (A.clock) drawClock(g, A, now, this.fps, b.resX, b.resY, b.scale);
    g.setTransform(1, 0, 0, 1, 0, 0);
  }
}
