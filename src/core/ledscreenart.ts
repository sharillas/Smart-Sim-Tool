// Desenho miniatura de um ecrã do LED Project para o Diagrama: formas reais das peças, pintadas pela cadeia de sinal.
import { CabinetDef, LedScreen } from './ledproject';
import { ScreenAnalysis } from './ledsignal';
import { piecePolygon } from './ledshape';
import { CHAIN_COLORS } from './wiring';

export interface ArtPiece { id: string; points: [number, number][]; color: string }
/** `r`: raio da bola em unidades do diagrama (8 no máximo; encolhe com o cabinet da primeira peça da cadeia). */
export interface ArtTag { x: number; y: number; text: string; color: string; r: number }
/** Desenho em unidades do diagrama, origem em cima à esquerda da área `w × h`. */
export interface ScreenArt { w: number; h: number; pieces: ArtPiece[]; tags: ArtTag[] }

export const UNASSIGNED_COLOR = '#4a4f59';

/** Ecrã à escala, a caber em `w` de largura e `maxH` de altura (centrado em `w`); null sem peças reconhecidas. */
export function screenArt(s: LedScreen, cabs: CabinetDef[], an: ScreenAnalysis, w: number, maxH: number, layer: 'data' | 'power' = 'data', numbers?: Map<string, number>): ScreenArt | null {
  const byCab = new Map(cabs.map((c) => [c.id, c]));
  const shapes: { id: string; poly: [number, number][] }[] = [];
  for (const pc of s.pieces) {
    const cab = byCab.get(pc.cabinet);
    if (cab) shapes.push({ id: pc.id, poly: piecePolygon(pc, cab) });
  }
  if (!shapes.length) return null;
  const xs = shapes.flatMap((p) => p.poly.map((q) => q[0])), ys = shapes.flatMap((p) => p.poly.map((q) => q[1]));
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const bw = Math.max(1e-6, x1 - x0), bh = Math.max(1e-6, y1 - y0);
  const k = Math.min(w / bw, maxH / bh), dw = bw * k, dh = bh * k, ox = (w - dw) / 2;
  const to = ([x, y]: [number, number]): [number, number] => [ox + (x - x0) * k, (y1 - y) * k];
  const colorOf = new Map<string, string>();
  const chains = layer === 'power' ? an.power : an.data, prefix = layer === 'power' ? 'CE' : 'S';
  chains.forEach((c, ci) => c.pieces.forEach((id) => colorOf.set(id, CHAIN_COLORS[ci % CHAIN_COLORS.length])));
  const pieces = shapes.map((p) => ({ id: p.id, points: p.poly.map(to), color: colorOf.get(p.id) ?? UNASSIGNED_COLOR }));
  const tags: ArtTag[] = [];
  // A cor é a da cadeia no corte do projeto (a do pixel map); a etiqueta conta só as cadeias com peças neste ecrã (S1…Sn, como as portas do nó).
  let ordinal = 0;
  chains.forEach((c, ci) => {
    const first = pieces.find((p) => p.id === c.pieces[0]);
    if (!first) return;
    const n = first.points.length;
    ordinal++;
    const fx = first.points.map((q) => q[0]), fy = first.points.map((q) => q[1]), r = Math.max(3, Math.min(8, Math.min(Math.max(...fx) - Math.min(...fx), Math.max(...fy) - Math.min(...fy)) * 0.45));
    tags.push({ r, x: first.points.reduce((t, p) => t + p[0], 0) / n, y: first.points.reduce((t, p) => t + p[1], 0) / n, text: `${prefix}${layer === 'power' ? numbers?.get(`${s.id}:${ci}`) ?? ci + 1 : ordinal}`, color: CHAIN_COLORS[ci % CHAIN_COLORS.length] });
  });
  return { w, h: dh, pieces, tags };
}
