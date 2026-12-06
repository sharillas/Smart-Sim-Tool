// LED Project: regiões de sinal. O canvas parte-se em bandas de colunas e de linhas de cabinets inteiros, todas com
// o mesmo tamanho sempre que a grelha o permite (5120 px dão 2 × 2560, não 4096 + 1024); cada região é uma controladora.
export interface PxRect { x: number; y: number; w: number; h: number }

/** Uma região de sinal: as peças (índices) e o retângulo que as envolve, em px (origem em cima à esquerda). */
export interface Region { ix: number; iy: number; idx: number[]; x: number; y: number; w: number; h: number }

const EPS = 1e-6;

/** Posições onde se pode cortar um eixo: nenhuma peça as atravessa. Inclui sempre as pontas. */
export function axisCuts(spans: [number, number][]): number[] {
  if (!spans.length) return [];
  const all = [...new Set(spans.flatMap(([a, b]) => [a, b]))].sort((p, q) => p - q);
  return all.filter((c) => !spans.some(([a, b]) => a < c - EPS && c < b - EPS));
}

/** Enche cada banda até `len` (guloso); null se uma célula entre cortes já passa `len`. */
function greedy(cuts: number[], len: number): number[] | null {
  const out = [cuts[0]];
  let i = 0;
  while (i < cuts.length - 1) {
    let j = i;
    while (j + 1 < cuts.length && cuts[j + 1] - cuts[i] <= len + EPS) j++;
    if (j === i) return null;
    out.push(cuts[j]); i = j;
  }
  return out;
}

/**
 * Fronteiras das bandas de um eixo: no máximo `count` bandas, nenhuma com mais de `maxLen`, e a maior banda o mais
 * pequena possível (daí a divisão igual). null se não é possível.
 */
export function splitAxis(spans: [number, number][], maxLen: number, count: number): number[] | null {
  const cuts = axisCuts(spans);
  if (!cuts.length) return null;
  if (cuts.length === 1) return [cuts[0], cuts[0]];
  const lens = new Set<number>();
  for (let i = 0; i < cuts.length; i++)
    for (let j = i + 1; j < cuts.length; j++) { const d = cuts[j] - cuts[i]; if (d <= maxLen + EPS) lens.add(Math.round(d * 1e6) / 1e6); }
  const cand = [...lens].sort((p, q) => p - q);
  const ok = (len: number): number[] | null => { const b = greedy(cuts, len); return b && b.length - 1 <= count ? b : null; };
  let lo = 0, hi = cand.length - 1, best: number[] | null = null, bestLen = 0;
  if (!cand.length || !ok(cand[hi])) return null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, b = ok(cand[mid]);
    if (b) { best = b; bestLen = cand[mid]; hi = mid - 1; } else lo = mid + 1;
  }
  return best && balance(cuts, best, bestLen);
}

/**
 * Com o mesmo tamanho máximo, o enchimento guloso deixa a última banda curta. Cada fronteira pode andar entre a do
 * enchimento pela esquerda e a do enchimento pela direita; escolhe-se a que fica mais perto da divisão igual.
 */
function balance(cuts: number[], left: number[], len: number): number[] {
  const m = left.length - 1;
  if (m < 2) return left;
  const mirrored = greedy(cuts.map((c) => -c).reverse(), len);
  if (!mirrored || mirrored.length - 1 !== m) return left;
  const right = mirrored.map((c) => -c).reverse(), a = cuts[0], b = cuts[cuts.length - 1];
  const out = [a];
  for (let i = 1; i < m; i++) {
    const prev = out[i - 1], target = a + ((b - a) * i) / m;
    const ok = cuts.filter((c) => c > prev + EPS && c >= right[i] - EPS && c <= Math.min(left[i], prev + len) + EPS);
    out.push(ok.length ? ok.reduce((p, q) => (Math.abs(q - target) < Math.abs(p - target) - EPS ? q : p)) : left[i]);
  }
  out.push(b);
  return out;
}

const bandOf = (bounds: number[], v: number): number => {
  for (let i = 0; i < bounds.length - 1; i++) if (v < bounds[i + 1] - EPS) return i;
  return bounds.length - 2;
};

/**
 * Parte as peças em até `nx` × `ny` regiões com no máximo `maxW` × `maxH` px cada. Devolve só as regiões com peças,
 * por colunas e depois por linhas; ou o eixo ('x' | 'y') onde não há maneira de cumprir o máximo com essas bandas.
 */
export function signalRegions(rects: PxRect[], maxW: number, maxH: number, nx: number, ny: number): Region[] | 'x' | 'y' {
  if (!rects.length) return [];
  const bx = splitAxis(rects.map((r) => [r.x, r.x + r.w]), maxW, Math.max(1, nx));
  if (!bx) return 'x';
  const by = splitAxis(rects.map((r) => [r.y, r.y + r.h]), maxH, Math.max(1, ny));
  if (!by) return 'y';
  const cells = new Map<string, Region>();
  rects.forEach((r, i) => {
    const ix = bandOf(bx, r.x + r.w / 2), iy = bandOf(by, r.y + r.h / 2), key = `${ix}:${iy}`;
    const g = cells.get(key);
    if (!g) { cells.set(key, { ix, iy, idx: [i], x: r.x, y: r.y, w: r.w, h: r.h }); return; }
    g.idx.push(i);
    const x1 = Math.max(g.x + g.w, r.x + r.w), y1 = Math.max(g.y + g.h, r.y + r.h);
    g.x = Math.min(g.x, r.x); g.y = Math.min(g.y, r.y); g.w = x1 - g.x; g.h = y1 - g.y;
  });
  return [...cells.values()].sort((a, b) => a.ix - b.ix || a.iy - b.iy);
}
