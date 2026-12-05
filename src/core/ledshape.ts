// Geometria das peças do LED Project: polígono de cada peça em mm e teste de sobreposição pela forma real.
import type { CabinetDef, Piece } from './ledproject';

export type Pt = [number, number];

const ARC_STEPS = 16;

/** Polígono da peça no seu referencial: caixa w × h com origem em baixo à esquerda, Y para cima. */
export function localPolygon(cab: CabinetDef): Pt[] {
  const { w, h } = cab;
  if (cab.kind === 'triangle') return [[0, 0], [w, 0], [0, h]];
  if (cab.kind === 'quarter') {
    // Quarto de elipse (círculo quando w = h) com o centro no canto; os extremos são exatos.
    const pts: Pt[] = [[0, 0], [w, 0]];
    for (let i = 1; i < ARC_STEPS; i++) { const t = (i / ARC_STEPS) * (Math.PI / 2); pts.push([w * Math.cos(t), h * Math.sin(t)]); }
    pts.push([0, h]);
    return pts;
  }
  return [[0, 0], [w, 0], [w, h], [0, h]];
}

/** Polígono da peça no ecrã: espelho (antes da rotação), rotação anti-horária de 90° em 90° e posição. */
export function piecePolygon(pc: Piece, cab: CabinetDef): Pt[] {
  const { w, h } = cab;
  return localPolygon(cab).map(([x0, y0]): Pt => {
    const x = pc.mirror ? w - x0 : x0, y = y0;
    const [rx, ry]: Pt = pc.rot === 90 ? [h - y, x] : pc.rot === 180 ? [w - x, h - y] : pc.rot === 270 ? [y, w - x] : [x, y];
    return [rx + pc.x, ry + pc.y];
  });
}

const EPS = 1e-6;

/** Sobreposição estrita de dois polígonos convexos (eixos separadores): encostar não conta. */
export function polygonsOverlap(a: Pt[], b: Pt[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (len < EPS) continue;
      const nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
      let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
      for (const [x, y] of a) { const d = x * nx + y * ny; minA = Math.min(minA, d); maxA = Math.max(maxA, d); }
      for (const [x, y] of b) { const d = x * nx + y * ny; minB = Math.min(minB, d); maxB = Math.max(maxB, d); }
      if (maxA <= minB + EPS || maxB <= minA + EPS) return false;
    }
  }
  return true;
}
