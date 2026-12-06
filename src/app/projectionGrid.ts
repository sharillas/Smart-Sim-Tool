// Panorama da superfície (a grelha que se põe em sinal nos projetores ou no media server) e exportação:
// um PNG da superfície inteira e um PNG por projetor, recortado do panorama com o warp e o blend do MPCDI.
import type { Catalog } from '../core/db';
import type { Project } from '../core/model';
import { PROJECTOR_COLORS } from '../core/model';
import { zip } from '../core/zip';
import { gridModel, scalePlan, projectionManifest, projFileName, sliceProjector, type GridOpts, type ProjRow, type ProjectionPlan, type RgbaImage } from '../core/projplan';
import { canvasPng } from './pattern';

const BARS = ['#ffffff', '#ffff00', '#00ffff', '#00ff00', '#ff00ff', '#ff0000', '#0000ff', '#000000'];

/** Desenha o panorama à resolução do plano: fundo, grelha, cotas em metros, contorno e nome de cada projetor, overlaps e barras de cor. */
export function renderPanorama(plan: ProjectionPlan, opts: GridOpts): HTMLCanvasElement {
  const [W, H] = plan.res;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const k = Math.max(W, H) / 1920;
  g.fillStyle = '#101214';
  g.fillRect(0, 0, W, H);

  // Zonas partilhadas por dois ou mais projetores (a mesma contagem que a vista 2D), com a rampa de blend por cima.
  if (opts.overlaps || opts.blendRamp) {
    const { nu, nv, count } = plan.cover;
    const cw = W / nu, ch = H / nv;
    for (let j = 0; j < nv; j++) {
      let i = 0;
      while (i < nu) {
        if (count[j * nu + i] < 2) { i++; continue; }
        let e = i;
        while (e < nu && count[j * nu + e] >= 2) e++;
        const x0 = i * cw, y = H - (j + 1) * ch, w = (e - i) * cw;
        if (opts.overlaps) { g.fillStyle = 'rgba(255,130,30,0.30)'; g.fillRect(x0, y, w + 1, ch + 1); }
        if (opts.blendRamp) {
          const ramp = g.createLinearGradient(x0, 0, x0 + w, 0);
          ramp.addColorStop(0, 'rgba(255,255,255,0)');
          ramp.addColorStop(1, 'rgba(255,255,255,0.55)');
          g.fillStyle = ramp; g.fillRect(x0, y, w + 1, ch + 1);
        }
        i = e;
      }
    }
  }

  const model = gridModel(plan, opts);
  for (const major of [false, true]) {
    g.strokeStyle = major ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.28)';
    g.lineWidth = Math.max(1, k * (major ? 2 : 1));
    g.beginPath();
    for (const l of model.lines)
      if (l.major === major) { g.moveTo(l.x0 + 0.5, l.y0 + 0.5); g.lineTo(l.x1 + 0.5, l.y1 + 0.5); }
    g.stroke();
  }
  g.strokeStyle = '#fff'; g.lineWidth = Math.max(2, k * 4);
  g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, W - g.lineWidth, H - g.lineWidth);

  const ps = plan.previewScale ?? 1;
  const toPx = (p: [number, number]): [number, number] => [(p[0] / plan.surface.w) * W, (p[1] / plan.surface.h) * H];
  plan.projectors.forEach((r, n) => {
    const color = PROJECTOR_COLORS[n % PROJECTOR_COLORS.length];
    if (opts.outlines) {
      g.strokeStyle = color; g.lineWidth = Math.max(2, k * 4);
      g.beginPath();
      r.outline.forEach((p, i) => { const [x, y] = toPx(p); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      g.closePath(); g.stroke();
    }
    if (opts.names) {
      const [x, y, w, h] = r.rectPx;
      g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `700 ${Math.round(Math.min(w, h) / 9)}px Segoe UI, Arial, sans-serif`;
      g.fillText(r.name, x + w / 2, y + h / 2);
      g.font = `${Math.round(Math.min(w, h) / 22)}px Consolas, monospace`;
      g.fillText(`${r.res[0]}×${r.res[1]} · ${Math.round(w / ps)}×${Math.round(h / ps)} px no panorama`, x + w / 2, y + h / 2 + Math.min(w, h) / 9);
    }
  });

  if (opts.labels) {
    g.font = `${Math.max(10, Math.round(k * 16))}px Consolas, monospace`;
    g.fillStyle = '#fff'; g.textBaseline = 'top';
    for (const l of model.labels) {
      g.textAlign = l.x === 0 ? 'left' : 'center';
      const t = g.measureText(l.text);
      g.fillStyle = 'rgba(0,0,0,0.65)'; g.fillRect(l.x === 0 ? 4 : l.x - t.width / 2 - 2, l.y + 3, t.width + 4, k * 20);
      g.fillStyle = '#fff'; g.fillText(l.text, l.x === 0 ? 6 : l.x, l.y + 4);
    }
  }

  if (opts.colorBars) {
    const bh = Math.round(H * 0.05), by = H - bh - Math.round(g.lineWidth);
    BARS.forEach((col, i) => { g.fillStyle = col; g.fillRect(Math.round((i * W) / BARS.length), by, Math.ceil(W / BARS.length), bh); });
    const ramp = g.createLinearGradient(0, 0, W, 0);
    ramp.addColorStop(0, '#000'); ramp.addColorStop(1, '#fff');
    g.fillStyle = ramp; g.fillRect(0, by - Math.round(bh / 2), W, Math.round(bh / 2));
  }
  return c;
}

function canvasOf(im: RgbaImage): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = im.w; c.height = im.h;
  (c.getContext('2d') as CanvasRenderingContext2D).putImageData(new ImageData(im.data as Uint8ClampedArray<ArrayBuffer>, im.w, im.h), 0, 0);
  return c;
}

/** O raster nativo de um projetor recortado do panorama (com `blend` já multiplicado pelo alpha das zonas partilhadas). */
export function sliceCanvas(panorama: HTMLCanvasElement, row: ProjRow, blend: boolean): HTMLCanvasElement {
  const src = (panorama.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, panorama.width, panorama.height);
  return canvasOf(sliceProjector({ w: src.width, h: src.height, data: src.data }, row.region, row.res, { blend }));
}

/**
 * `panorama.png`, um PNG por projetor ligado (raster nativo, antes do warp interno do projetor) e `projecao.json`.
 * Com `blend` o PNG do projetor já leva o blend das zonas partilhadas; sem ele é só o recorte.
 */
export async function exportProjection(plan: ProjectionPlan, panorama: HTMLCanvasElement, _project: Project, _cat: Catalog, opts: { blend: boolean }): Promise<{ files: { name: string; data: Uint8Array }[]; zip: Uint8Array }> {
  const src = (panorama.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, panorama.width, panorama.height);
  const used = new Set<string>(['panorama.png', 'projecao.json']);
  const files: { name: string; data: Uint8Array }[] = [{ name: 'panorama.png', data: await canvasPng(panorama) }];
  const names: { id: string; file: string }[] = [];
  for (const r of plan.projectors) {
    let name = projFileName(r.name, 'png');
    for (let n = 2; used.has(name.toLowerCase()) || used.has(name); n++) name = projFileName(`${r.name} ${n}`, 'png');
    used.add(name);
    const slice = sliceProjector({ w: src.width, h: src.height, data: src.data }, r.region, r.res, { blend: opts.blend });
    files.push({ name, data: await canvasPng(canvasOf(slice)) });
    names.push({ id: r.id, file: name });
  }
  files.push({ name: 'projecao.json', data: new TextEncoder().encode(projectionManifest(plan, { surface: 'panorama.png', projectors: names })) });
  return { files, zip: zip(files) };
}

export { scalePlan };
