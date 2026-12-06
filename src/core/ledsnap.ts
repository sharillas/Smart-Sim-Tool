// Snap dos cabinets do LED Project: encosta aresta com aresta aos vizinhos (sem folga nem sobreposição) e só depois usa a grelha.
export interface Box { x: number; y: number; w: number; h: number }
/** Aresta partilhada: `at` é a posição da aresta no eixo, `from`..`to` o troço comum no outro eixo. */
export interface Touch { axis: 'x' | 'y'; at: number; from: number; to: number }
export interface SnapOpts { grid: number; magnet: number }

const r3 = (v: number): number => Math.round(v * 1000) / 1000;
const EPS = 0.01;
/** Os intervalos [a0,a1] e [b0,b1] chegam a menos de `m` um do outro (ou cruzam-se). */
const close = (a0: number, a1: number, b0: number, b1: number, m: number): boolean => a0 <= b1 + m && a1 >= b0 - m;

/** Posição final de `b` ao largá-la: encosta aos vizinhos dentro do íman, senão cai na grelha. */
export function snapBox(b: Box, others: Box[], o: SnapOpts): { x: number; y: number; touches: Touch[] } {
  const m = Math.max(0, o.magnet);
  const grid = (v: number): number => (o.grid > 0 ? Math.round(v / o.grid) * o.grid : v);
  const pick = (axis: 'x' | 'y'): number => {
    const v = axis === 'x' ? b.x : b.y, size = axis === 'x' ? b.w : b.h;
    let best = NaN, score = m + 1e-9;
    for (const n of others) {
      // Só conta quem está ao lado no outro eixo: um vizinho longe não puxa a peça.
      const side = axis === 'x' ? close(b.y, b.y + b.h, n.y, n.y + n.h, m) : close(b.x, b.x + b.w, n.x, n.x + n.w, m);
      if (!side) continue;
      const lo = axis === 'x' ? n.x : n.y, len = axis === 'x' ? n.w : n.h;
      const cands: [number, number][] = [[lo + len, 0], [lo - size, 0], [lo, 0.5], [lo + len - size, 0.5]];
      for (const [c, pen] of cands) {
        const s = Math.abs(c - v) + pen;
        if (s < score) { score = s; best = c; }
      }
    }
    return r3(Number.isNaN(best) ? grid(v) : best);
  };
  let x = pick('x'), y = pick('y');
  // Sobreposição pequena que sobrou (por exemplo peças já presas à grelha): empurra para o contacto.
  for (const n of others) {
    const ox = Math.min(x + b.w, n.x + n.w) - Math.max(x, n.x), oy = Math.min(y + b.h, n.y + n.h) - Math.max(y, n.y);
    if (ox <= EPS || oy <= EPS || Math.min(ox, oy) > m) continue;
    if (ox <= oy) x = r3(x + b.w / 2 < n.x + n.w / 2 ? n.x - b.w : n.x + n.w);
    else y = r3(y + b.h / 2 < n.y + n.h / 2 ? n.y - b.h : n.y + n.h);
  }
  const touches: Touch[] = [];
  for (const n of others) {
    const ys = [Math.max(y, n.y), Math.min(y + b.h, n.y + n.h)], xs = [Math.max(x, n.x), Math.min(x + b.w, n.x + n.w)];
    if (ys[1] - ys[0] > EPS) for (const at of [n.x + n.w, n.x]) if (Math.abs(x - at) < EPS || Math.abs(x + b.w - at) < EPS) touches.push({ axis: 'x', at: r3(at), from: ys[0], to: ys[1] });
    if (xs[1] - xs[0] > EPS) for (const at of [n.y + n.h, n.y]) if (Math.abs(y - at) < EPS || Math.abs(y + b.h - at) < EPS) touches.push({ axis: 'y', at: r3(at), from: xs[0], to: xs[1] });
  }
  return { x, y, touches };
}
