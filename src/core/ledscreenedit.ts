// Edição de ecrãs do LED Project: construir um bloco de cabinets por medidas ou por colunas×linhas e mover o ecrã inteiro.
import { Box, CabinetDef, LedScreen, Piece, newPiece, pieceBox } from './ledproject';

/** Teto de cabinets por operação: mais do que isto é quase de certeza um engano (por exemplo metros em vez de cabinets). */
export const MAX_FILL = 5000;

const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/** Passo do cabinet na horizontal e na vertical, já com a rotação. */
function step(cab: CabinetDef, rot: Piece['rot']): [number, number] {
  const swap = rot === 90 || rot === 270;
  return swap ? [cab.h, cab.w] : [cab.w, cab.h];
}

export interface GridSize { cols: number; rows: number; widthMm: number; heightMm: number }

/** Colunas e linhas que mais se aproximam das medidas pedidas (em metros); o tamanho real fica no resultado. */
export function gridForMetres(cab: CabinetDef, widthM: number, heightM: number, rot: Piece['rot'] = 0): GridSize {
  const [sw, sh] = step(cab, rot);
  const n = (m: number, s: number): number => (Number.isFinite(m) && m > 0 && s > 0 ? Math.max(1, Math.round((m * 1000) / s)) : 1);
  const cols = n(widthM, sw), rows = n(heightM, sh);
  return { cols, rows, widthMm: r3(cols * sw), heightMm: r3(rows * sh) };
}

/** Medidas reais de cols×rows cabinets (pelo menos 1×1). */
export function gridForCabinets(cab: CabinetDef, cols: number, rows: number, rot: Piece['rot'] = 0): GridSize {
  const [sw, sh] = step(cab, rot);
  const n = (v: number): number => (Number.isFinite(v) ? Math.max(1, Math.round(v)) : 1);
  const c = n(cols), r = n(rows);
  return { cols: c, rows: r, widthMm: r3(c * sw), heightMm: r3(r * sh) };
}

/** Caixa envolvente das peças reconhecidas do ecrã; null se não houver nenhuma. */
export function screenBox(s: LedScreen, cabs: CabinetDef[]): Box | null {
  const byId = new Map(cabs.map((c) => [c.id, c]));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of s.pieces) {
    const c = byId.get(p.cabinet);
    if (!c) continue;
    const b = pieceBox(p, c);
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
  }
  return Number.isFinite(x0) ? { x: r3(x0), y: r3(y0), w: r3(x1 - x0), h: r3(y1 - y0) } : null;
}

/**
 * Acrescenta ao ecrã um bloco de cols×rows cabinets encostados. Sem posição: ecrã vazio começa na origem; com peças já
 * existentes junta à direita, pela base do que lá está. Devolve as peças acrescentadas.
 */
export function fillGrid(s: LedScreen, cab: CabinetDef, cols: number, rows: number, opt: { x?: number; y?: number; rot?: Piece['rot']; mirror?: boolean; cabs?: CabinetDef[] } = {}): Piece[] {
  const nc = Math.max(1, Math.round(cols)), nr = Math.max(1, Math.round(rows));
  if (nc * nr > MAX_FILL) throw new Error(`Há demasiados cabinets (${nc * nr}); o máximo por operação é ${MAX_FILL}.`);
  const rot = opt.rot ?? 0, [sw, sh] = step(cab, rot);
  let x = opt.x, y = opt.y;
  if (x === undefined || y === undefined) {
    const box = screenBox(s, opt.cabs ?? [cab]);
    x = x ?? (box ? box.x + box.w : 0);
    y = y ?? (box ? box.y : 0);
  }
  const added: Piece[] = [];
  for (let j = 0; j < nr; j++)
    for (let i = 0; i < nc; i++) {
      const p = newPiece(cab.id, r3(x + i * sw), r3(y + j * sh));
      p.rot = rot; p.mirror = !!opt.mirror;
      added.push(p);
    }
  s.pieces.push(...added);
  return added;
}

/** Move o ecrã inteiro (todas as peças o mesmo), sem alterar as posições relativas. */
export function moveScreen(s: LedScreen, dx: number, dy: number): void {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
  for (const p of s.pieces) { p.x = r3(p.x + dx); p.y = r3(p.y + dy); }
}

/** Põe o canto inferior esquerdo da caixa do ecrã em (x, y). */
export function placeScreenAt(s: LedScreen, cabs: CabinetDef[], x: number, y: number): void {
  const b = screenBox(s, cabs);
  if (b) moveScreen(s, x - b.x, y - b.y);
}
