// Pixel map / test pattern de ledwalls: opções guardadas com o ledwall e geometria dos painéis em píxeis.
// O desenho (canvas) está em app/ledPattern.ts; aqui fica o que se pode testar sem browser.
import { CHAIN_COLORS, type WiringResult } from './wiring';

export type LedPatternMode = 'checker' | 'bars' | 'gray' | 'gradient' | 'solid';

export interface LedPattern {
  mode: LedPatternMode;
  /** Cores do xadrez (2 a 4). */
  colors: string[];
  /** Subdivisões de cada painel no xadrez (1 = um quadrado por painel). */
  div: 1 | 2 | 4;
  /** Barras e degraus: 'v' = barras verticais (variam ao longo da largura). */
  orient: 'h' | 'v';
  /** N.º de degraus de cinzento. */
  steps: number;
  solid: string;
  /** No xadrez: pinta os painéis pela porta de dados ou pelo circuito de corrente em vez das cores escolhidas. */
  colorBy: 'pattern' | 'port' | 'circuit' | 'controller';
  /** Etiqueta de cada painel. */
  /** 'colrow' = «coluna,linha» com a linha 1 em cima; 'colrowUp' = «coluna.linha» com 1.1 em baixo à esquerda. */
  labels: 'none' | 'colrow' | 'colrowUp' | 'port';
  /** Desenha o percurso do cabo de dados por cima. */
  path: boolean;
  guides: {
    panelGrid: boolean;
    border: boolean;
    center: boolean;
    diagonals: boolean;
    circle: boolean;
    corners: boolean;
  };
  guideColor: string;
  /** Espessura das guias em píxeis do LED. */
  guideWidth: number;
  /** Nome e resolução ao centro. */
  info: boolean;
  /** Ficha técnica (painel, pitch, medidas) no fundo. */
  footer: boolean;
  /** Sinais dinâmicos (sync, refresh, quebras de sinal). */
  anim: LedAnim;
}

export type SweepMode = 'none' | 'h' | 'v' | 'both' | 'radar' | 'circle';
export type Corner4 = 'tl' | 'tr' | 'bl' | 'br' | 'center';

export interface LedAnim {
  sweep: SweepMode;
  /** Largura do varrimento em fração do lado menor do ledwall. */
  sweepWidth: number;
  sweepColor: string;
  /** Segundos por volta / passagem. */
  period: number;
  /** Rotação contínua de hue (uma volta por período × 2). */
  hue: boolean;
  /** Relógio (hora do sistema) e contador de frames. */
  clock: boolean;
  clockPos: Corner4;
}

export const SWEEP_MODES: [SweepMode, string][] = [
  ['none', 'Sem varrimento'],
  ['h', 'Horizontal (barra a correr na largura)'],
  ['v', 'Vertical (barra a descer)'],
  ['both', 'Horizontal + vertical'],
  ['radar', 'Radar (roda a partir do centro, como um ponteiro)'],
  ['circle', 'Círculo (anel a abrir a partir do centro)'],
];

export const isAnimated = (a: LedAnim): boolean => a.sweep !== 'none' || a.hue || a.clock;

/** Fase 0..1 do ciclo. O tempo é o do relógio do sistema, por isso duas saídas (ou dois computadores acertados) ficam em fase. */
export const phaseAt = (t: number, period: number): number => {
  const p = Math.max(0.1, period);
  return ((t % p) + p) % p / p;
};

/** Ângulo do radar (rad, canvas: 0 = 3 h, sentido dos ponteiros): começa às 12 h. */
export const radarAngle = (phase: number): number => -Math.PI / 2 + phase * Math.PI * 2;

/** Raio do anel: do centro até ao canto mais afastado. */
export const circleRadius = (phase: number, W: number, H: number): number => (phase * Math.hypot(W, H)) / 2;

/** Posição do bordo da frente da barra: entra pela esquerda/cima e sai inteira pelo outro lado. */
export const barFront = (phase: number, length: number, band: number): number => phase * (length + band);

/** «HH:MM:SS:FF» com frames ao frame rate dado. */
export function timecode(d: Date, fps: number): string {
  const p = (x: number, n = 2) => String(x).padStart(n, '0');
  const ff = Math.floor((d.getMilliseconds() / 1000) * fps);
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}:${p(ff)}`;
}

/** N.º do frame desde a meia-noite UTC (igual em todas as saídas acertadas pelo relógio). */
export const frameNumber = (t: number, fps: number): number => Math.floor((((t % 86400) + 86400) % 86400) * fps);

export const LED_PATTERN_MODES: [LedPatternMode, string][] = [
  ['checker', 'Xadrez por painel'],
  ['bars', 'Barras de cor'],
  ['gray', 'Degraus de cinzento'],
  ['gradient', 'Rampa contínua (preto → branco)'],
  ['solid', 'Cor sólida (píxeis mortos, uniformidade)'],
];

export const SOLID_PRESETS: [string, string][] = [
  ['#ffffff', 'Branco'], ['#ff0000', 'Vermelho'], ['#00ff00', 'Verde'], ['#0000ff', 'Azul'],
  ['#00ffff', 'Ciano'], ['#ff00ff', 'Magenta'], ['#ffff00', 'Amarelo'], ['#000000', 'Preto'],
];

/** Barras a 100 %: branco, amarelo, ciano, verde, magenta, vermelho, azul, preto. */
export const COLOR_BARS = ['#ffffff', '#ffff00', '#00ffff', '#00ff00', '#ff00ff', '#ff0000', '#0000ff', '#000000'];

export const defaultLedPattern = (): LedPattern => ({
  mode: 'checker',
  colors: ['#1f6fff', '#0a1a4a'],
  div: 1,
  orient: 'v',
  steps: 11,
  solid: '#ffffff',
  colorBy: 'pattern',
  labels: 'colrow',
  path: false,
  guides: { panelGrid: true, border: true, center: true, diagonals: true, circle: true, corners: true },
  guideColor: '#ffffff',
  guideWidth: 2,
  info: true,
  footer: true,
  anim: { sweep: 'none', sweepWidth: 0.12, sweepColor: '#ffffff', period: 4, hue: false, clock: false, clockPos: 'br' },
});

/** Opções do ledwall, com valores por omissão para o que faltar (projetos antigos). */
export function ledPatternOf(item: { pattern?: Partial<LedPattern> }): LedPattern {
  const d = defaultLedPattern(), p = item.pattern ?? {};
  const colors = Array.isArray(p.colors) && p.colors.length >= 2 ? p.colors.slice(0, 4) : d.colors;
  return { ...d, ...p, colors, guides: { ...d.guides, ...p.guides }, anim: { ...d.anim, ...p.anim } };
}

/** Retângulo de um painel em píxeis, origem no canto superior esquerdo (a linha 0 do ledwall é a de baixo). */
export function tileRect(t: number, cols: number, rows: number, res: [number, number]): { x: number; y: number; w: number; h: number; col: number; row: number } {
  const col = t % cols, row = Math.floor(t / cols);
  return { x: col * res[0], y: (rows - 1 - row) * res[1], w: res[0], h: res[1], col, row };
}

/** Como `tileRect`, com linhas de alturas diferentes: `rowPx` é a altura de cada linha em píxeis, da linha 0 (em baixo) para cima. */
export function tileRectRows(t: number, cols: number, rowPx: number[], resW: number): { x: number; y: number; w: number; h: number; col: number; row: number } {
  const col = t % cols, row = Math.floor(t / cols);
  const above = rowPx.slice(row + 1).reduce((a, b) => a + b, 0);
  return { x: col * resW, y: above, w: resW, h: rowPx[row], col, row };
}

/** Índice de cor do xadrez: vizinhos na horizontal e na vertical têm sempre cores diferentes. */
export const checkerIndex = (col: number, row: number, n: number): number => (n <= 2 ? (col + row) % 2 : (col + 2 * row) % n);

export interface TileChain {
  /** Cadeia (porta ou circuito, a contar de 0) e posição nela (a contar de 0), ou -1 sem ligação. */
  chain: number;
  index: number;
}

/** Porta/circuito de cada painel a partir da análise da cablagem. */
export function tileChains(w: WiringResult, kind: 'data' | 'power' | 'controller'): TileChain[] {
  const out: TileChain[] = Array.from({ length: w.cols * w.rows }, () => ({ chain: -1, index: -1 }));
  if (kind === 'controller') {
    // Sending card: «chain» é o n.º da controladora (a partir de 0) e «index» a posição do tile entre os que ela leva.
    w.units.forEach((u) => { let i = 0; for (const ci of u.chains) for (const t of w.data[ci]?.tiles ?? []) if (out[t]) out[t] = { chain: u.index, index: i++ }; });
    return out;
  }
  (kind === 'data' ? w.data : w.power).forEach((c, ci) => c.tiles.forEach((t, i) => { if (out[t]) out[t] = { chain: ci, index: i }; }));
  return out;
}

/** Etiqueta de uma controladora (sending card): «MCTRL 01». */
export const controllerLabel = (index: number): string => `MCTRL ${String(index + 1).padStart(2, '0')}`;

/** Legenda do mapa por controladora: uma entrada por controladora (etiqueta e cor com que o mapa a pinta). */
export function controllerLegend(w: { units: { index: number }[]; processor?: { model: string } | null }): { label: string; color: string }[] {
  const model = w.processor?.model;
  return w.units.map((u) => ({ label: model ? `${controllerLabel(u.index)} · ${model}` : controllerLabel(u.index), color: CHAIN_COLORS[u.index % CHAIN_COLORS.length] }));
}

/** Etiqueta do painel: «coluna,linha» a contar de 1 (linha 1 em cima, como num media server) ou «P porta·n.º». */
export function tileLabel(t: number, cols: number, rows: number, kind: LedPattern['labels'], chains?: TileChain[]): string {
  if (kind === 'none') return '';
  const col = t % cols, row = Math.floor(t / cols);
  if (kind === 'port') {
    const c = chains?.[t];
    return c && c.chain >= 0 ? `P${c.chain + 1}·${c.index + 1}` : '—';
  }
  if (kind === 'colrowUp') return `${col + 1}.${row + 1}`;
  return `${col + 1},${rows - row}`;
}

/** Maior lado de canvas que os browsers aceitam com folga. */
export const MAX_CANVAS = 16384;

/** Escala para caber no canvas: 1 quando a resolução nativa cabe. */
export function fitScale(resX: number, resY: number, maxSide = MAX_CANVAS, maxArea = 16384 * 16384 / 2): number {
  return Math.min(1, maxSide / resX, maxSide / resY, Math.sqrt(maxArea / (resX * resY)));
}
