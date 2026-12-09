// Test pattern de um ecrã do LED Project: regras sem desenho (cores por peça, posições, etiquetas).
import { controllerLabel, type LedPattern } from './ledpattern';
import { SigItem, boxesAdjacent } from './ledsignal';

const EPS = 1e-6;

/**
 * Índice de cor de cada peça (0…n−1) por coloração gulosa: da peça mais abaixo à esquerda para cima, cada uma
 * leva o menor índice que as vizinhas (arestas partilhadas) ainda não usam. Numa grelha dá o xadrez.
 */
export function colorIndexes(items: SigItem[], n: number): Map<string, number> {
  const k = Math.max(1, Math.round(n)), out = new Map<string, number>();
  const order = [...items].sort((a, b) => (Math.abs(a.box.y - b.box.y) > EPS ? a.box.y - b.box.y : a.box.x - b.box.x));
  for (const it of order) {
    const used = new Array<number>(k).fill(0);
    for (const o of items) {
      const c = out.get(o.pc.id);
      if (o !== it && c !== undefined && boxesAdjacent(it.box, o.box)) used[c]++;
    }
    let best = 0;
    for (let i = 1; i < k; i++) if (used[i] < used[best]) best = i;
    out.set(it.pc.id, best);
  }
  return out;
}

const distinct = (vals: number[]): number[] => {
  const s = [...vals].sort((a, b) => a - b), r: number[] = [];
  for (const v of s) if (!r.length || v - r[r.length - 1] > EPS) r.push(v);
  return r;
};

/** Coluna e linha de cada peça (a contar de 0; a linha 0 é a de baixo) pelos valores distintos de x e de y. */
export function gridPositions(items: SigItem[]): Map<string, { col: number; row: number }> {
  const xs = distinct(items.map((i) => i.box.x)), ys = distinct(items.map((i) => i.box.y));
  const at = (list: number[], v: number) => list.findIndex((u) => Math.abs(u - v) <= EPS);
  return new Map(items.map((i) => [i.pc.id, { col: at(xs, i.box.x), row: at(ys, i.box.y) }]));
}

/** Etiqueta da peça: «coluna,linha» (linha 1 em cima), «coluna.linha» (1.1 em baixo) ou «S1·3» / «CE1·3». */
export function pieceLabel(
  kind: LedPattern['labels'], g: { col: number; row: number }, rows: number,
  chain?: { chain: number; index: number }, colorBy: LedPattern['colorBy'] = 'pattern',
): string {
  if (kind === 'none') return '';
  if (kind === 'port' && colorBy === 'controller') return chain && chain.chain >= 0 ? controllerLabel(chain.chain) : '—';
  if (kind === 'port') return chain && chain.chain >= 0 ? `${colorBy === 'circuit' ? 'CE' : 'S'}${chain.chain + 1}·${chain.index + 1}` : '—';
  if (kind === 'colrowUp') return `${g.col + 1}.${g.row + 1}`;
  return `${g.col + 1},${rows - g.row}`;
}
