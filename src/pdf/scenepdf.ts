// Desenha uma cena do LED Project (core/ledview) numa folha do PDF, em tema claro (fundo branco).
import { rgb } from 'pdf-lib';
import type { LegendItem, Scene } from '../core/ledview';
import { Sheet, hex } from './sheet';

const INK = '#111111', BG = '#ffffff', GRID = '#dde1e7', MUTE = '#5b6470';
const tok = (c: string): string => (c === 'ink' ? INK : c === 'bg' ? BG : c === 'grid' ? GRID : c === 'mute' ? MUTE : c);
/** Abaixo disto (pt) o texto deixa de se ler no papel e não se desenha. */
const MIN_PT = 3;

/** Encaixa a cena na caixa (mm, origem em baixo à esquerda), centrada e sem deformar. Devolve os mm por unidade da cena. */
export function drawScene(s: Sheet, sc: Scene, box: { x: number; y: number; w: number; h: number }): number {
  const k = Math.min(box.w / sc.w, box.h / sc.h), ox = box.x + (box.w - sc.w * k) / 2, top = box.y + box.h - (box.h - sc.h * k) / 2;
  const X = (u: number): number => ox + (u - sc.x) * k, Y = (v: number): number => top - (v - sc.y) * k;
  const pt = (size: number): number => size * k * 2.835;
  for (const p of sc.prims) {
    if (p.k === 'poly') {
      s.polygon(p.pts.map(([x, y]): [number, number] => [X(x), Y(y)]), hex(tok(p.fill)), Math.min(0.9, p.op * 1.8));
      if (p.sw > 0) p.pts.forEach((q, i) => { const n = p.pts[(i + 1) % p.pts.length]; s.line(X(q[0]), Y(q[1]), X(n[0]), Y(n[1]), Math.max(0.08, p.sw * k), hex(tok(p.stroke))); });
    } else if (p.k === 'line') {
      const w = Math.max(0.08, p.sw * k), dash = p.dash?.map((d) => Math.max(0.3, d * k));
      for (let i = 1; i < p.pts.length; i++) s.line(X(p.pts[i - 1][0]), Y(p.pts[i - 1][1]), X(p.pts[i][0]), Y(p.pts[i][1]), w, hex(tok(p.color)), dash);
    } else if (p.k === 'text') {
      const size = pt(p.size);
      if (size < MIN_PT) continue;
      if (p.halo) {
        const w = s.width(p.text, size, p.bold) + 0.6, hh = size / 2.835;
        s.rect(X(p.x) - (p.anchor === 'c' ? w / 2 : p.anchor === 'r' ? w : 0), Y(p.y) - hh * 0.2, w, hh * 0.95, 0, hex(BG));
      }
      s.text(p.text, X(p.x), Y(p.y), size, { anchor: p.anchor, bold: p.bold, color: hex(tok(p.color)) });
    } else {
      const size = pt(p.size), w = p.w * k, h = p.h * k, x = X(p.x) - w / 2, y = Y(p.y) - h / 2;
      s.rect(x, y, w, h, 0, hex(tok(p.fill)));
      if (p.border) {
        const c = hex(tok(p.border)), d = p.dashed ? [h * 0.35, h * 0.25] : undefined, lw = Math.max(0.12, p.size * k * 0.08);
        s.line(x, y, x + w, y, lw, c, d); s.line(x, y + h, x + w, y + h, lw, c, d); s.line(x, y, x, y + h, lw, c, d); s.line(x + w, y, x + w, y + h, lw, c, d);
      }
      if (size >= MIN_PT) s.text(p.text, X(p.x), Y(p.y) - size / 2.835 * 0.34, size, { anchor: 'c', bold: true, color: hex(tok(p.color)) });
    }
  }
  return k;
}

/** Legenda em fichas, encostada à direita em `xRight`, com a linha de base em `y`. */
export function drawLegend(s: Sheet, items: LegendItem[], xRight: number, y: number): void {
  let x = xRight;
  for (const it of [...items].reverse()) {
    const w = s.width(it.text, 6.5) + 9;
    x -= w;
    if (it.dashed) { for (let i = 0; i < 3; i++) s.line(x + i * 1.6, y + 1.2, x + i * 1.6 + 1, y + 1.2, 0.5, hex(it.color)); }
    else s.rect(x, y + 0.5, 4.5, 1.4, 0, hex(it.color));
    s.text(it.text, x + 6, y, 6.5, { color: rgb(0.2, 0.22, 0.26) });
  }
}
