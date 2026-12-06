// Canvas ao vivo do LED Project: posição de cada peça em píxeis, cresce com cada peça ou ecrã novo.
import { CabinetDef, LedScreen, Piece, pieceBox, pieceRes, screenTotals } from './ledproject';
import { Pt, piecePolygon } from './ledshape';

export interface PxRect { x: number; y: number; w: number; h: number }

/** Caixa da peça em píxeis do ecrã (origem em cima à esquerda; o eixo Y do modelo sobe, o do ecrã desce). */
export function pieceBoxPx(pc: Piece, cab: CabinetDef, screenResY: number): PxRect {
  const box = pieceBox(pc, cab), [rw, rh] = pieceRes(pc, cab);
  return { x: Math.round(box.x * (rw / box.w)), y: screenResY - Math.round(box.y * (rh / box.h)) - rh, w: rw, h: rh };
}

/** Forma da peça em píxeis do ecrã (mesmos fatores da caixa; origem em cima à esquerda). */
export function polyPx(pc: Piece, cab: CabinetDef, screenResY: number): Pt[] {
  const box = pieceBox(pc, cab), [rw, rh] = pieceRes(pc, cab);
  return piecePolygon(pc, cab).map(([x, y]): Pt => [(x * rw) / box.w, screenResY - (y * rh) / box.h]);
}

export interface CanvasLayout {
  w: number; h: number;
  screens: { id: string; x: number; y: number; w: number; h: number; pieces: { id: string; rect: PxRect; poly: Pt[] }[] }[];
}

/** Espaço antes de um ecrã em px: o seu `gapMm` convertido ao passo do primeiro cabinet, ou o espaço global. */
export function gapPx(s: LedScreen, byId: Map<string, CabinetDef>, gap: number): number {
  if (s.gapMm === undefined) return gap;
  const cab = byId.get(s.pieces.find((p) => byId.has(p.cabinet))?.cabinet ?? '');
  return cab ? Math.round(s.gapMm * (cab.res[0] / cab.w)) : gap;
}

/** Ecrãs da esquerda para a direita, alinhados ao topo, separados pelo espaço de cada um (ou `gap` px). Ecrãs vazios ocupam 0 × 0 e não contam no intervalo. */
export function layoutCanvas(screens: LedScreen[], cabs: CabinetDef[], gap: number): CanvasLayout {
  const byId = new Map(cabs.map((c) => [c.id, c]));
  const out: CanvasLayout['screens'] = [];
  let x = 0, h = 0, used = 0;
  for (const s of screens) {
    const t = screenTotals(s, cabs);
    if (!t.pieces) { out.push({ id: s.id, x, y: 0, w: 0, h: 0, pieces: [] }); continue; }
    if (used++) x += gapPx(s, byId, gap);
    const found = s.pieces.filter((p) => byId.has(p.cabinet));
    const minX = Math.min(...found.map((p) => p.x)), minY = Math.min(...found.map((p) => p.y));
    const pieces = found.map((p) => {
      const cab = byId.get(p.cabinet)!, at = { ...p, x: p.x - minX, y: p.y - minY };
      return { id: p.id, rect: pieceBoxPx(at, cab, t.resY), poly: polyPx(at, cab, t.resY) };
    });
    out.push({ id: s.id, x, y: 0, w: t.resX, h: t.resY, pieces });
    x += t.resX; h = Math.max(h, t.resY);
  }
  return { w: x, h, screens: out };
}
