// Test pattern de cada projetor: grelha 16×10, cruz, círculos, identificação e zonas de sobreposição/blend.
// É desenhado no espaço da imagem (o que o media server envia); o warp é feito pelo projetor.
import type { Catalog } from '../core/db';
import type { Project, ProjectorItem } from '../core/model';
import { blendGrid } from '../core/coverage';
import { resolveOptics } from '../core/optics';
import { warpStats } from '../core/warp';

export interface PatternOptions {
  /** Largura em píxeis (a altura segue o formato do projetor). 0 = resolução nativa. */
  width?: number;
  /** Pinta a laranja as zonas partilhadas com outros projetores. */
  overlap?: boolean;
  /** Aplica a rampa de blend (máscara que escurece as zonas partilhadas). */
  blend?: boolean;
  /** Gama da rampa de blend (2,2 típico). */
  gamma?: number;
}

const BG = 160, BV = 100;

export function renderPattern(item: ProjectorItem, project: Project, cat: Catalog, opt: PatternOptions = {}): HTMLCanvasElement {
  const o = resolveOptics(item, cat);
  const res = o?.projector.res ?? [1920, 1080];
  const W = opt.width ? Math.round(opt.width) : res[0];
  const H = Math.round((W * res[1]) / res[0]);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const k = W / 1920;
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);

  const needGrid = opt.overlap || opt.blend;
  const grid = needGrid ? blendGrid(item, project, cat, BG, BV) : null;
  // Fundo: cinzento escuro dentro da zona útil, preto onde a imagem não cai em nenhuma superfície.
  if (grid) {
    const m = document.createElement('canvas');
    m.width = BG; m.height = BV;
    const mg = m.getContext('2d')!, img = mg.createImageData(BG, BV);
    for (let j = 0; j < BV; j++)
      for (let i = 0; i < BG; i++) {
        const wgt = grid[j * BG + i], q = ((BV - 1 - j) * BG + i) * 4;
        const shared = wgt >= 0 && wgt < 0.995;
        img.data[q] = shared && opt.overlap ? 255 : 0;
        img.data[q + 1] = shared && opt.overlap ? 140 : 0;
        img.data[q + 2] = shared && opt.overlap ? 40 : 0;
        img.data[q + 3] = shared && opt.overlap ? 110 : 0;
      }
    mg.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(m, 0, 0, W, H);
  }

  g.strokeStyle = item.color;
  g.lineWidth = Math.max(1, k * 1.5);
  for (let i = 0; i <= 16; i++) { const x = Math.round((i * W) / 16) + 0.5; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  for (let j = 0; j <= 10; j++) { const y = Math.round((j * H) / 10) + 0.5; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  // Quadrados alternados nos cantos ajudam a ver a orientação.
  g.fillStyle = item.color;
  g.fillRect(0, 0, W / 16, H / 10);
  g.fillStyle = '#fff';
  g.fillRect(W - W / 16, H - H / 10, W / 16, H / 10);

  g.strokeStyle = '#fff';
  g.lineWidth = Math.max(2, k * 3);
  g.strokeRect(1, 1, W - 2, H - 2);
  g.beginPath();
  g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.moveTo(0, H / 2); g.lineTo(W, H / 2);
  g.moveTo(0, 0); g.lineTo(W, H); g.moveTo(W, 0); g.lineTo(0, H);
  g.stroke();
  for (const r of [0.1, 0.25, 0.45]) { g.beginPath(); g.arc(W / 2, H / 2, H * r, 0, Math.PI * 2); g.stroke(); }

  // Escala de cinzentos em baixo.
  const steps = 11, sw = W * 0.5 / steps;
  for (let i = 0; i < steps; i++) {
    const v = Math.round((i / (steps - 1)) * 255);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(W * 0.25 + i * sw, H * 0.78, sw, H * 0.06);
  }

  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.font = `700 ${Math.round(H / 14)}px Segoe UI, Arial, sans-serif`;
  g.fillText(item.name, W / 2, H * 0.17);
  g.font = `${Math.round(H / 32)}px Consolas, monospace`;
  const ws = warpStats(item.warp, res);
  const lines = [
    o ? `${o.projector.brand} ${o.projector.model} · ${res[0]}×${res[1]}` : item.model,
    o ? `${o.lens?.model ?? 'sem lente'} · TR ${o.tr.toFixed(3)}:1 · shift V ${item.shiftV}% H ${item.shiftH}%` : '',
    ws.on ? `Warp ativo · resolução útil ≈ ${ws.w}×${ws.h} (${Math.round(ws.used * 100)}%)` : '',
    `${project.meta.name}`,
  ].filter(Boolean);
  lines.forEach((s, i) => g.fillText(s, W / 2, H * 0.17 + (H / 26) * (i + 1.2)));

  if (grid && opt.overlap) {
    g.font = `600 ${Math.round(H / 40)}px Segoe UI, Arial, sans-serif`;
    g.fillStyle = '#ffb36b';
    g.fillText('Laranja = zona partilhada com outro projetor', W / 2, H * 0.9);
  }

  // Rampa de blend: multiplica a imagem pelo peso deste projetor (com correção de gama).
  if (grid && opt.blend) {
    const gamma = opt.gamma ?? 2.2;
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
    g.globalCompositeOperation = 'multiply';
    g.imageSmoothingEnabled = true;
    g.drawImage(m, 0, 0, W, H);
    g.globalCompositeOperation = 'source-over';
  }
  return c;
}

export const patternFileName = (item: ProjectorItem): string =>
  `testpattern_${item.name.replace(/[^\p{L}\p{N}_-]+/gu, '_')}.png`;

export async function canvasPng(c: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'));
  if (!blob) throw new Error('Não foi possível gerar o PNG.');
  return new Uint8Array(await blob.arrayBuffer());
}
