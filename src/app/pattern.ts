// Test pattern e grelha de alinhamento de cada projetor, com as zonas de sobreposição e a rampa de blend.
// São desenhados no espaço da imagem (o que o media server envia); o warp é feito pelo projetor.
// Com o projetor em retrato (roll ±90°) ou invertido, o conteúdo é desenhado direito e rodado para o raster,
// para aparecer direito na superfície; o overlap e o blend são calculados no raster e acompanham a rotação.
import type { Catalog } from '../core/db';
import type { Project, ProjectorItem } from '../core/model';
import { blendGrid } from '../core/coverage';
import { resolveOptics } from '../core/optics';
import { warpStats } from '../core/warp';
import { Turn, contentRes, contentToRasterMatrix, contentTurn, swapIf } from '../core/orient';

export interface PatternOptions {
  /** Largura do raster em píxeis (a altura segue o formato do projetor). 0 = resolução nativa. */
  width?: number;
  /** Pinta a laranja as zonas partilhadas com outros projetores. */
  overlap?: boolean;
  /** Aplica a rampa de blend (máscara que escurece as zonas partilhadas). */
  blend?: boolean;
  /** Gama da rampa de blend (2,2 típico). */
  gamma?: number;
  /** Resolução da grelha de overlap (mais baixa na vista 3D, para ser rápida). */
  gridRes?: [number, number];
  /**
   * Devolve a imagem na orientação do conteúdo (em retrato: mais alta do que larga), para media servers que
   * rodam a saída. Por omissão devolve o raster nativo do projetor, já com o conteúdo rodado.
   */
  upright?: boolean;
}

interface Frame {
  /** Raster (W×H) e o seu contexto. */
  c: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  W: number;
  H: number;
  /** Conteúdo (CW×CH) e a rotação. */
  CW: number;
  CH: number;
  turn: Turn;
  res: [number, number];
}

function frame(item: ProjectorItem, cat: Catalog, opt: PatternOptions): Frame {
  const o = resolveOptics(item, cat);
  const res = o?.projector.res ?? [1920, 1080];
  const W = opt.width ? Math.round(opt.width) : res[0];
  const H = Math.round((W * res[1]) / res[0]);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  const turn = contentTurn(item);
  const [CW, CH] = swapIf([W, H], turn);
  return { c, g, W, H, CW, CH, turn, res };
}

/** Passa a desenhar em coordenadas do conteúdo (direito na superfície). */
const toContent = (f: Frame) => f.g.setTransform(...contentToRasterMatrix(f.turn, f.W, f.H));
const toRaster = (f: Frame) => f.g.setTransform(1, 0, 0, 1, 0, 0);

/** Máscara de overlap (laranja) desenhada no raster, a partir da grelha de blend. */
function overlapLayer(f: Frame, grid: Float32Array, BG: number, BV: number, rgba: [number, number, number, number]): void {
  const m = document.createElement('canvas');
  m.width = BG; m.height = BV;
  const mg = m.getContext('2d')!, img = mg.createImageData(BG, BV);
  for (let j = 0; j < BV; j++)
    for (let i = 0; i < BG; i++) {
      const wgt = grid[j * BG + i], q = ((BV - 1 - j) * BG + i) * 4;
      if (wgt >= 0 && wgt < 0.995) { img.data[q] = rgba[0]; img.data[q + 1] = rgba[1]; img.data[q + 2] = rgba[2]; img.data[q + 3] = rgba[3]; }
    }
  mg.putImageData(img, 0, 0);
  toRaster(f);
  f.g.imageSmoothingEnabled = true;
  f.g.drawImage(m, 0, 0, f.W, f.H);
}

/** Rampa de blend: multiplica a imagem pelo peso deste projetor (com correção de gama), no raster. */
function blendLayer(f: Frame, grid: Float32Array, BG: number, BV: number, gamma: number): void {
  const m = document.createElement('canvas');
  m.width = BG; m.height = BV;
  const mg = m.getContext('2d')!, img = mg.createImageData(BG, BV);
  for (let j = 0; j < BV; j++)
    for (let i = 0; i < BG; i++) {
      const wgt = grid[j * BG + i], q = ((BV - 1 - j) * BG + i) * 4;
      const v = Math.round(255 * Math.pow(wgt < 0 ? 1 : wgt, 1 / gamma));
      img.data[q] = img.data[q + 1] = img.data[q + 2] = v;
      img.data[q + 3] = 255;
    }
  mg.putImageData(img, 0, 0);
  toRaster(f);
  f.g.globalCompositeOperation = 'multiply';
  f.g.imageSmoothingEnabled = true;
  f.g.drawImage(m, 0, 0, f.W, f.H);
  f.g.globalCompositeOperation = 'source-over';
}

/** Resultado final: o raster, ou o conteúdo direito se `upright`. */
function finish(f: Frame, opt: PatternOptions): HTMLCanvasElement {
  toRaster(f);
  if (!opt.upright || f.turn === 0) return f.c;
  const out = document.createElement('canvas');
  out.width = f.CW; out.height = f.CH;
  const g = out.getContext('2d')!;
  g.setTransform(new DOMMatrix(contentToRasterMatrix(f.turn, f.W, f.H)).inverse());
  g.drawImage(f.c, 0, 0);
  return out;
}

const orientName = (t: Turn) => (t === 0 ? '' : t === 2 ? ' · invertido' : ' · retrato');

export function renderPattern(item: ProjectorItem, project: Project, cat: Catalog, opt: PatternOptions = {}): HTMLCanvasElement {
  const f = frame(item, cat, opt);
  const { g, CW, CH } = f;
  const o = resolveOptics(item, cat);
  const k = Math.max(CW, CH) / 1920;

  const [BG, BV] = opt.gridRes ?? [160, 100];
  const grid = opt.overlap || opt.blend ? blendGrid(item, project, cat, BG, BV) : null;
  if (grid && opt.overlap) overlapLayer(f, grid, BG, BV, [255, 140, 40, 110]);

  toContent(f);
  // Grelha de células quadradas: 16 × 10 em paisagem, 10 × 16 em retrato.
  const [cols, rows] = CW >= CH ? [16, 10] : [10, 16];
  g.strokeStyle = item.color;
  g.lineWidth = Math.max(1, k * 1.5);
  for (let i = 0; i <= cols; i++) { const x = Math.round((i * CW) / cols) + 0.5; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, CH); g.stroke(); }
  for (let j = 0; j <= rows; j++) { const y = Math.round((j * CH) / rows) + 0.5; g.beginPath(); g.moveTo(0, y); g.lineTo(CW, y); g.stroke(); }
  // Quadrados nos cantos ajudam a ver a orientação: cor do projetor em cima à esquerda, branco em baixo à direita.
  g.fillStyle = item.color;
  g.fillRect(0, 0, CW / cols, CH / rows);
  g.fillStyle = '#fff';
  g.fillRect(CW - CW / cols, CH - CH / rows, CW / cols, CH / rows);

  g.strokeStyle = '#fff';
  g.lineWidth = Math.max(2, k * 3);
  g.strokeRect(1, 1, CW - 2, CH - 2);
  g.beginPath();
  g.moveTo(CW / 2, 0); g.lineTo(CW / 2, CH); g.moveTo(0, CH / 2); g.lineTo(CW, CH / 2);
  g.moveTo(0, 0); g.lineTo(CW, CH); g.moveTo(CW, 0); g.lineTo(0, CH);
  g.stroke();
  const rMin = Math.min(CW, CH);
  for (const r of [0.1, 0.25, 0.45]) { g.beginPath(); g.arc(CW / 2, CH / 2, rMin * r, 0, Math.PI * 2); g.stroke(); }

  // Escala de cinzentos em baixo.
  const steps = 11, sw = (CW * 0.5) / steps;
  for (let i = 0; i < steps; i++) {
    const v = Math.round((i / (steps - 1)) * 255);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(CW * 0.25 + i * sw, CH * 0.78, sw, CH * 0.06);
  }

  const T = rMin; // os textos seguem o lado menor, para caberem em retrato
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.font = `700 ${Math.round(T / 14)}px Segoe UI, Arial, sans-serif`;
  g.fillText(item.name, CW / 2, CH * 0.17);
  g.font = `${Math.round(T / (CW >= CH ? 32 : 26))}px Consolas, monospace`;
  const ws = warpStats(item.warp, f.res);
  const cr = contentRes(f.res, f.turn);
  const lines = [
    o ? `${o.projector.brand} ${o.projector.model}` : item.model,
    `${cr[0]}×${cr[1]}${orientName(f.turn)}`,
    o ? `${o.lens?.model ?? 'sem lente'} · TR ${o.tr.toFixed(3)}:1` : '',
    `shift V ${item.shiftV}% H ${item.shiftH}%`,
    ws.on ? `Warp · útil ≈ ${swapIf([ws.w, ws.h], f.turn).join('×')} (${Math.round(ws.used * 100)}%)` : '',
    `${project.meta.name}`,
  ].filter(Boolean);
  lines.forEach((s, i) => g.fillText(s, CW / 2, CH * 0.17 + (T / 24) * (i + 1.2)));

  if (grid && opt.overlap) {
    g.font = `600 ${Math.round(T / 40)}px Segoe UI, Arial, sans-serif`;
    g.fillStyle = '#ffb36b';
    g.fillText('Laranja = zona partilhada com outro projetor', CW / 2, CH * 0.9);
  }

  if (grid && opt.blend) blendLayer(f, grid, BG, BV, opt.gamma ?? 2.2);
  return finish(f, opt);
}

/**
 * Grelha de alinhamento: linhas finas na cor do projetor sobre preto (uma a cada 1/32 da imagem, mais fortes
 * a cada 1/8), cruz central, contorno e zona de overlap. Sobrepondo as grelhas de dois projetores vê-se logo
 * se a geometria e o overlap estão certos.
 */
export function renderAlignGrid(item: ProjectorItem, project: Project, cat: Catalog, opt: PatternOptions = {}): HTMLCanvasElement {
  const f = frame(item, cat, opt);
  const { g, CW, CH } = f;
  const k = Math.max(CW, CH) / 1920;
  const [BG, BV] = opt.gridRes ?? [160, 100];
  const grid = opt.overlap || opt.blend ? blendGrid(item, project, cat, BG, BV) : null;
  if (grid && opt.overlap) overlapLayer(f, grid, BG, BV, [255, 130, 30, 70]);

  toContent(f);
  const line = (x0: number, y0: number, x1: number, y1: number) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  for (const [n, alpha, lw] of [[32, 0.45, 1], [8, 1, 2.5]] as const) {
    g.strokeStyle = item.color;
    g.globalAlpha = alpha;
    g.lineWidth = Math.max(1, k * lw);
    for (let i = 1; i < n; i++) { const x = Math.round((i * CW) / n) + 0.5; line(x, 0, x, CH); }
    for (let j = 1; j < n; j++) { const y = Math.round((j * CH) / n) + 0.5; line(0, y, CW, y); }
  }
  g.globalAlpha = 1;
  g.strokeStyle = '#fff';
  g.lineWidth = Math.max(2, k * 3);
  g.strokeRect(1, 1, CW - 2, CH - 2);
  line(CW / 2, 0, CW / 2, CH);
  line(0, CH / 2, CW, CH / 2);
  const T = Math.min(CW, CH);
  g.beginPath(); g.arc(CW / 2, CH / 2, T * 0.06, 0, Math.PI * 2); g.stroke();
  // Seta para cima: confirma que o conteúdo está direito.
  g.fillStyle = '#fff';
  g.beginPath(); g.moveTo(CW / 2, CH * 0.04); g.lineTo(CW / 2 - T * 0.025, CH * 0.04 + T * 0.04); g.lineTo(CW / 2 + T * 0.025, CH * 0.04 + T * 0.04); g.fill();
  g.fillStyle = item.color;
  g.font = `700 ${Math.round(T / 18)}px Segoe UI, Arial, sans-serif`;
  g.textAlign = 'center';
  g.fillText(item.name, CW / 2, CH / 2 - T * 0.09);
  g.font = `${Math.round(T / 40)}px Consolas, monospace`;
  const cr = contentRes(f.res, f.turn);
  g.fillText(`${cr[0]}×${cr[1]}${orientName(f.turn)} · grelha de ${Math.round(Math.max(...cr) / 32)} px`, CW / 2, CH / 2 + T * 0.12);

  if (grid && opt.blend) blendLayer(f, grid, BG, BV, opt.gamma ?? 2.2);
  return finish(f, opt);
}

export const patternFileName = (item: ProjectorItem): string =>
  `testpattern_${item.name.replace(/[^\p{L}\p{N}_-]+/gu, '_')}.png`;

export async function canvasPng(c: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'));
  if (!blob) throw new Error('Não foi possível gerar o PNG.');
  return new Uint8Array(await blob.arrayBuffer());
}

