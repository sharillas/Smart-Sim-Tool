// Pixel map de uma parede LED à resolução real: padrão, painéis numerados, portas da cablagem, guias e ficha.
// Desenhado em coordenadas de píxel do LED; quando a parede é maior do que o canvas aceita (ou na vista 3D),
// o mesmo desenho é feito à escala.
import type { Catalog } from '../core/db';
import type { LedWallItem, Settings } from '../core/model';
import { CHAIN_COLORS, analyzeWiring } from '../core/wiring';
import {
  COLOR_BARS, LedPattern, TileChain, checkerIndex, fitScale, ledPatternOf, tileChains, tileLabel, tileRect,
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
  const res = panel.res, W = cols * res[0], H = rows * res[1];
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
  const tiles = Array.from({ length: count }, (_, t) => tileRect(t, cols, rows, res));

  // ── Fundo ──
  if (P.mode === 'solid') {
    g.fillStyle = P.solid;
    g.fillRect(0, 0, W, H);
    return { canvas: c, resX: W, resY: H, scale: s }; // cor pura: sem guias nem texto
  }
  const wr = P.colorBy !== 'pattern' || P.labels === 'port' || P.path ? analyzeWiring(item, cat, settings) : null;
  const chains: TileChain[] | undefined = wr ? tileChains(wr, P.colorBy === 'circuit' ? 'power' : 'data') : undefined;
  const dataChains = wr && P.colorBy === 'circuit' ? tileChains(wr, 'data') : chains;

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
    for (let j = 1; j < rows; j++) { g.moveTo(0, j * res[1]); g.lineTo(W, j * res[1]); }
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
      const r = tiles[t], txt = tileLabel(t, cols, rows, P.labels, dataChains);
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
    const wm = (cols * panel.panel.w) / 1000, hm = (rows * panel.panel.h) / 1000;
    const ports = wr ? wr.data.filter((d) => d.tiles.length).length : 0;
    const txt = `${panel.brand} ${panel.model} · P${panel.pitch} · ${cols}×${rows} painéis de ${res[0]}×${res[1]} px · ${wm.toFixed(2)} × ${hm.toFixed(2)} m${ports ? ` · ${ports} porta${ports > 1 ? 's' : ''}` : ''}`;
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
