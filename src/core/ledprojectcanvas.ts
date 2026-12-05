// Canvas ao vivo do LED Project: posição de cada peça em píxeis, cresce com cada peça ou ecrã novo.
import { CabinetDef, LedScreen, Piece, pieceBox, pieceRes, screenTotals } from './ledproject';

export interface PxRect { x: number; y: number; w: number; h: number }

/** Caixa da peça em píxeis do ecrã (origem em cima à esquerda; o eixo Y do modelo sobe, o do ecrã desce). */
export function pieceBoxPx(pc: Piece, cab: CabinetDef, screenResY: number): PxRect {
  const box = pieceBox(pc, cab), [rw, rh] = pieceRes(pc, cab);
  return { x: Math.round(box.x * (rw / box.w)), y: screenResY - Math.round(box.y * (rh / box.h)) - rh, w: rw, h: rh };
}

export interface CanvasLayout {
  w: number; h: number;
  screens: { id: string; x: number; y: number; w: number; h: number; pieces: { id: string; rect: PxRect }[] }[];
}

/** Ecrãs da esquerda para a direita, alinhados ao topo, separados por `gap` px. Ecrãs vazios ocupam 0 × 0 e não contam no intervalo. */
export function layoutCanvas(screens: LedScreen[], cabs: CabinetDef[], gap: number): CanvasLayout {
  const byId = new Map(cabs.map((c) => [c.id, c]));
  const out: CanvasLayout['screens'] = [];
  let x = 0, h = 0, used = 0;
  for (const s of screens) {
    const t = screenTotals(s, cabs);
    if (!t.pieces) { out.push({ id: s.id, x, y: 0, w: 0, h: 0, pieces: [] }); continue; }
    if (used++) x += gap;
    const found = s.pieces.filter((p) => byId.has(p.cabinet));
    const minX = Math.min(...found.map((p) => p.x)), minY = Math.min(...found.map((p) => p.y));
    const pieces = found.map((p) => ({ id: p.id, rect: pieceBoxPx({ ...p, x: p.x - minX, y: p.y - minY }, byId.get(p.cabinet)!, t.resY) }));
    out.push({ id: s.id, x, y: 0, w: t.resX, h: t.resY, pieces });
    x += t.resX; h = Math.max(h, t.resY);
  }
  return { w: x, h, screens: out };
}
