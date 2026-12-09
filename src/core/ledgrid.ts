// Detalhe de uma parede LED vista de perto: linhas entre cabinets e grelha de pixel que aparece ao aproximar.

/** Posições (em píxeis do canvas w × h) das juntas internas entre cabinets. Entradas inválidas dão vazio. */
export function cabinetLinePositions(cols: number, rows: number, w: number, h: number): { xs: number[]; ys: number[] } {
  const ok = (v: number) => Number.isFinite(v) && v > 0;
  const lines = (n: number, len: number) => (ok(n) && ok(len) ? Array.from({ length: Math.max(0, Math.floor(n) - 1) }, (_, i) => (len * (i + 1)) / Math.floor(n)) : []);
  if (!ok(cols) || !ok(rows) || !ok(w) || !ok(h)) return { xs: [], ys: [] };
  return { xs: lines(cols, w), ys: lines(rows, h) };
}

/** Quantas vezes a textura da grelha se repete: um ladrilho por píxel do ecrã. */
export function pixelGridRepeat(cols: number, rows: number, res: [number, number]): [number, number] {
  return [cols * res[0], rows * res[1]];
}

/** Opacidade da grelha de píxeis: invisível longe, plena perto (a distância é em metros, o pitch em mm). */
export function gridOpacity(distanceM: number, pitchMm: number): number {
  if (!Number.isFinite(distanceM) || !(pitchMm > 0)) return 0;
  const far = pitchMm * 2, near = pitchMm * 0.8;
  return Math.max(0, Math.min(1, (far - distanceM) / (far - near)));
}

/** Cortes entre linhas (em píxeis do canvas) para linhas de alturas diferentes, indicadas de cima para baixo. */
export function rowLinePositions(heightsM: number[], canvasH: number): number[] {
  const total = heightsM.reduce((a, b) => a + b, 0);
  if (!(canvasH > 0) || !(total > 0) || heightsM.length < 2) return [];
  const out: number[] = [];
  let acc = 0;
  for (const h of heightsM.slice(0, -1)) { acc += h; out.push((acc / total) * canvasH); }
  return out;
}
