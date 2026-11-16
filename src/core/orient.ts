// Orientação do conteúdo: com o projetor rodado (roll) em retrato ou invertido, o conteúdo tem de ser
// desenhado rodado no raster para aparecer direito na superfície — como num media server com saída em retrato.
import type { ProjectorItem } from './model';

/** Quartos de volta do conteúdo em relação ao raster: 0 = paisagem, 1 = retrato (roll +90°), 2 = invertido, 3 = retrato (roll −90°). */
export type Turn = 0 | 1 | 2 | 3;
export type Orient = 'auto' | 0 | 90 | 180 | 270;

export const ORIENT_LABELS: [Orient, string][] = [
  ['auto', 'Automática (segue o roll)'],
  [0, 'Paisagem'],
  [90, 'Retrato (roll +90°)'],
  [270, 'Retrato (roll −90°)'],
  [180, 'Invertida (180°, teto)'],
];

/** Volta do conteúdo: pela opção do projetor ou, em automático, pelo roll arredondado a 90°. */
export function contentTurn(item: Pick<ProjectorItem, 'rot' | 'orient'>): Turn {
  const deg = item.orient === undefined || item.orient === 'auto' ? Math.round((item.rot[2] ?? 0) / 90) * 90 : item.orient;
  return ((((deg / 90) % 4) + 4) % 4) as Turn;
}

export const isPortrait = (t: Turn): boolean => t % 2 === 1;

/** Resolução do conteúdo (largura × altura tal como se vê na superfície). */
export const contentRes = (res: [number, number], t: Turn): [number, number] => (isPortrait(t) ? [res[1], res[0]] : [res[0], res[1]]);

/** Troca largura/altura quando o conteúdo está em retrato. */
export const swapIf = <T>(pair: [T, T], t: Turn): [T, T] => (isPortrait(t) ? [pair[1], pair[0]] : pair);

/**
 * Transformação 2D (canvas: a, b, c, d, e, f) que leva um píxel do conteúdo (W'×H') para o raster (W×H).
 * Com roll +90° a direita do raster fica para cima, por isso o topo do conteúdo vai para a direita do raster.
 */
export function contentToRasterMatrix(t: Turn, W: number, H: number): [number, number, number, number, number, number] {
  switch (t) {
    case 1: return [0, 1, -1, 0, W, 0];
    case 2: return [-1, 0, 0, -1, W, H];
    case 3: return [0, -1, 1, 0, 0, H];
    default: return [1, 0, 0, 1, 0, 0];
  }
}

/** Píxel do raster (origem no canto superior esquerdo) → píxel do conteúdo. */
export function rasterToContentPx(t: Turn, W: number, H: number, rx: number, ry: number): [number, number] {
  switch (t) {
    case 1: return [ry, W - rx];
    case 2: return [W - rx, H - ry];
    case 3: return [H - ry, rx];
    default: return [rx, ry];
  }
}
