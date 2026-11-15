// Warp e keystone dentro do raster do projetor, como no menu de um projetor real.
// Coordenadas do raster em [0,1] (u para a direita, v para cima). Cantos pela ordem BL, BR, TR, TL.
// A imagem corrigida ocupa o quadrilátero; fora dele o projetor envia preto.

export type P2 = [number, number];
export type H3 = number[]; // homografia 3×3 por linhas

export interface Warp {
  on: boolean;
  mode: 'keystone' | 'corners';
  /** Keystone em % (−60…60): kV > 0 estreita o topo; kH > 0 encurta o lado direito. */
  kV: number;
  kH: number;
  /** Cantos BL, BR, TR, TL em % do raster. */
  c: P2[];
}

export const UNIT: P2[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
export const defaultWarp = (): Warp => ({ on: false, mode: 'keystone', kV: 0, kH: 0, c: UNIT.map(([u, v]) => [u * 100, v * 100]) });
export const warpOf = (w: Warp | undefined): Warp => {
  const d = defaultWarp();
  if (!w) return d;
  return { ...d, ...w, c: Array.isArray(w.c) && w.c.length === 4 ? w.c : d.c };
};

const clamp = (x: number, a: number, b: number) => Math.min(Math.max(x, a), b);

/** Quadrilátero da imagem no raster; null se não há correção. */
export function warpQuad(w: Warp | undefined): P2[] | null {
  if (!w?.on) return null;
  let q: P2[];
  if (w.mode === 'corners') q = warpOf(w).c.map(([u, v]) => [clamp(+u || 0, -50, 150) / 100, clamp(+v || 0, -50, 150) / 100]);
  else {
    const kV = clamp(+w.kV || 0, -60, 60) / 100, kH = clamp(+w.kH || 0, -60, 60) / 100;
    const sx = (v: number) => 1 - (v > 0.5 ? Math.max(0, kV) : Math.max(0, -kV));
    const sy = (u: number) => 1 - (u > 0.5 ? Math.max(0, kH) : Math.max(0, -kH));
    q = UNIT.map(([u, v]) => [0.5 + (u - 0.5) * sx(v), 0.5 + (v - 0.5) * sy(u)]);
  }
  if (q.every((c, i) => Math.abs(c[0] - UNIT[i][0]) < 1e-6 && Math.abs(c[1] - UNIT[i][1]) < 1e-6)) return null;
  return q;
}

/** Homografia que leva src[i] → dst[i]; null se degenerada. */
export function homography(src: P2[], dst: P2[]): H3 | null {
  const A: number[][] = [], b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [X, Y] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -x * X, -y * X]); b.push(X);
    A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y]); b.push(Y);
  }
  for (let c = 0; c < 8; c++) {
    let piv = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    if (Math.abs(A[piv][c]) < 1e-12) return null;
    [A[c], A[piv]] = [A[piv], A[c]];
    [b[c], b[piv]] = [b[piv], b[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  const h = b.map((v, i) => v / A[i][i]);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function applyH(H: H3, x: number, y: number): P2 | null {
  const w = H[6] * x + H[7] * y + H[8];
  if (w <= 1e-12) return null;
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}

export function convex(q: P2[]): boolean {
  let s = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(z) < 1e-9) return false;
    if (s === 0) s = Math.sign(z);
    else if (Math.sign(z) !== s) return false;
  }
  return true;
}

/** Mapeamentos entre a imagem (0..1) e o raster (0..1); null = identidade. */
export function warpMaps(w: Warp | undefined): { toRaster: H3; toImage: H3 } | null {
  const q = warpQuad(w);
  if (!q || !convex(q)) return null;
  const toRaster = homography(UNIT, q), toImage = homography(q, UNIT);
  return toRaster && toImage ? { toRaster, toImage } : null;
}

const area = (q: P2[]) => Math.abs(q.reduce((s, a, i) => { const b = q[(i + 1) % 4]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;

export interface WarpStats {
  on: boolean;
  ok: boolean;
  /** Fração do raster que fica com imagem. */
  used: number;
  /** Algum canto sai fora do raster físico. */
  outside: boolean;
  /** Resolução útil aproximada. */
  w: number;
  h: number;
}

export function warpStats(w: Warp | undefined, res: [number, number]): WarpStats {
  const q = warpQuad(w);
  if (!q) return { on: false, ok: true, used: 1, outside: false, w: res[0], h: res[1] };
  const cl = q.map(([u, v]) => [clamp(u, 0, 1), clamp(v, 0, 1)] as P2);
  const len = (a: P2, b: P2) => Math.hypot((b[0] - a[0]) * res[0], (b[1] - a[1]) * res[1]);
  return {
    on: true, ok: convex(q), used: area(cl),
    outside: q.some(([u, v]) => u < -1e-6 || u > 1 + 1e-6 || v < -1e-6 || v > 1 + 1e-6),
    w: Math.round(Math.min(len(cl[0], cl[1]), len(cl[3], cl[2]))),
    h: Math.round(Math.min(len(cl[0], cl[3]), len(cl[1], cl[2]))),
  };
}

/** Maior retângulo com o formato A (largura/altura) dentro do quadrilátero convexo Q. */
export function inscribedRect(Q: P2[], A: number): P2[] | null {
  const sgn = Math.sign(Q.reduce((s, a, i) => { const b = Q[(i + 1) % 4]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) || 1;
  const inside = (x: number, y: number) => Q.every((a, i) => {
    const b = Q[(i + 1) % 4];
    return sgn * ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) >= -1e-9;
  });
  const fits = (cx: number, cy: number, h: number) => {
    const w = h * A;
    return inside(cx - w / 2, cy - h / 2) && inside(cx + w / 2, cy - h / 2) && inside(cx + w / 2, cy + h / 2) && inside(cx - w / 2, cy + h / 2);
  };
  const xs = Q.map((c) => c[0]), ys = Q.map((c) => c[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const Hmax = Math.min(y1 - y0, (x1 - x0) / A);
  const best = { h: 0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  const tryC = (cx: number, cy: number) => {
    if (!inside(cx, cy) || !fits(cx, cy, best.h + 1e-9)) return;
    let lo = best.h, hi = Hmax;
    for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (fits(cx, cy, m)) lo = m; else hi = m; }
    if (lo > best.h) Object.assign(best, { h: lo, cx, cy });
  };
  let sx = x1 - x0, sy = y1 - y0;
  for (let pass = 0; pass < 4; pass++) {
    const N = 10, ax = pass ? best.cx - sx / 2 : x0, ay = pass ? best.cy - sy / 2 : y0;
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) tryC(ax + (sx * i) / N, ay + (sy * j) / N);
    sx /= 4; sy /= 4;
  }
  if (!best.h) return null;
  // Com folga, centra o retângulo no espaço livre.
  const h0 = best.h * 0.999;
  const span = (dx: number, dy: number) => {
    let lo = 0, hi = Math.max(x1 - x0, y1 - y0);
    for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (fits(best.cx + dx * m, best.cy + dy * m, h0)) lo = m; else hi = m; }
    return lo;
  };
  for (let it = 0; it < 3; it++) { best.cy += (span(0, 1) - span(0, -1)) / 2; best.cx += (span(1, 0) - span(-1, 0)) / 2; }
  const w = h0 * A;
  return [[best.cx - w / 2, best.cy - h0 / 2], [best.cx + w / 2, best.cy - h0 / 2], [best.cx + w / 2, best.cy + h0 / 2], [best.cx - w / 2, best.cy + h0 / 2]];
}
