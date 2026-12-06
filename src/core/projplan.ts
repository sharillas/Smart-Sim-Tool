// Plano da página de Projeção: o que cada projetor cobre numa superfície, sobre a atribuição do MPCDI.
import type { Catalog } from './db';
import { analyzeProjector, projectorsOf, surfaceLuxMap, surfacesOf } from './coverage';
import { overlaps, type Overlap } from './measure';
import { mulMV, rotYXZ } from './math';
import { fitBuffer, surfaceBuffer, type MpcdiRegion } from './mpcdi';
import type { Project, ProjectorItem } from './model';
import { surfaceSize } from './surface';
export { fitBuffer } from './mpcdi';

/** Imagem RGBA de 8 bits, linhas de cima para baixo. */
export interface RgbaImage { w: number; h: number; data: Uint8ClampedArray }

/** Pesos bilinear de uma coordenada em texels (centro do primeiro a 0), com clamp: índice inferior e fração. */
function tap(f: number, n: number): [number, number, number] {
  const i = Math.floor(f), t = f - i;
  return [Math.min(n - 1, Math.max(0, i)), Math.min(n - 1, Math.max(0, i + 1)), t];
}

/**
 * Recorta de um panorama o raster de um projetor: para cada píxel do raster procura, pelo warp do MPCDI, o ponto do panorama que ele ilumina.
 * Com `blend` multiplica pelo alpha (gama 2,2 já embutido, como no MPCDI), pronto a ser projetado sem outro blend.
 */
export function sliceProjector(src: RgbaImage, region: MpcdiRegion, outRes: [number, number], opts: { blend: boolean }): RgbaImage {
  const [W, H] = outRes, { gw, gh, warp, aw, ah, alpha } = region;
  const out = new Uint8ClampedArray(W * H * 4);
  const sd = src.data, sw = src.w, sh = src.h;
  // Por coluna: posição no warp e no alpha (só dependem de x).
  const wxI0 = new Int32Array(W), wxI1 = new Int32Array(W), wxT = new Float64Array(W);
  const axI0 = new Int32Array(W), axI1 = new Int32Array(W), axT = new Float64Array(W);
  for (let x = 0; x < W; x++) {
    const u = (x + 0.5) / W;
    const a = tap(u * (gw - 1), gw), b = tap(u * aw - 0.5, aw);
    wxI0[x] = a[0]; wxI1[x] = a[1]; wxT[x] = a[2];
    axI0[x] = b[0]; axI1[x] = b[1]; axT[x] = b[2];
  }
  for (let y = 0; y < H; y++) {
    const v = 1 - (y + 0.5) / H;
    const [j0, j1, ty] = tap(v * (gh - 1), gh);
    const [k0, k1, tk] = tap(((y + 0.5) / H) * ah - 0.5, ah);
    for (let x = 0; x < W; x++) {
      const i0 = wxI0[x], i1 = wxI1[x], tx = wxT[x];
      const a00 = (j0 * gw + i0) * 2, a10 = (j0 * gw + i1) * 2, a01 = (j1 * gw + i0) * 2, a11 = (j1 * gw + i1) * 2;
      const wx = (warp[a00] * (1 - tx) + warp[a10] * tx) * (1 - ty) + (warp[a01] * (1 - tx) + warp[a11] * tx) * ty;
      const wy = (warp[a00 + 1] * (1 - tx) + warp[a10 + 1] * tx) * (1 - ty) + (warp[a01 + 1] * (1 - tx) + warp[a11 + 1] * tx) * ty;
      const fx = (region.x + wx * region.w) * sw - 0.5, fy = (region.y + wy * region.h) * sh - 0.5;
      const xi = Math.floor(fx), yi = Math.floor(fy), bx = fx - xi, by = fy - yi;
      const x0 = Math.min(sw - 1, Math.max(0, xi)), x1 = Math.min(sw - 1, Math.max(0, xi + 1));
      const y0 = Math.min(sh - 1, Math.max(0, yi)), y1 = Math.min(sh - 1, Math.max(0, yi + 1));
      const p00 = (y0 * sw + x0) * 4, p10 = (y0 * sw + x1) * 4, p01 = (y1 * sw + x0) * 4, p11 = (y1 * sw + x1) * 4;
      let g = 1;
      if (opts.blend) {
        const ax0 = axI0[x], ax1 = axI1[x], at = axT[x];
        g = ((alpha[k0 * aw + ax0] * (1 - at) + alpha[k0 * aw + ax1] * at) * (1 - tk) + (alpha[k1 * aw + ax0] * (1 - at) + alpha[k1 * aw + ax1] * at) * tk) / 255;
      }
      const o = (y * W + x) * 4;
      for (let c = 0; c < 3; c++)
        out[o + c] = ((sd[p00 + c] * (1 - bx) + sd[p10 + c] * bx) * (1 - by) + (sd[p01 + c] * (1 - bx) + sd[p11 + c] * bx) * by) * g;
      out[o + 3] = 255;
    }
  }
  return { w: W, h: H, data: out };
}

// ── Plano da superfície ─────────────────────────────────────────────────────
export interface ProjRow {
  id: string;
  name: string;
  region: MpcdiRegion;
  /** Retângulo da região no panorama, em píxeis: x, y, largura, altura (origem em cima à esquerda). */
  rectPx: [number, number, number, number];
  /** Perímetro da grelha de warp, em metros da superfície, origem em cima à esquerda. */
  outline: [number, number][];
  /** Raster nativo do projetor (não trocado em retrato). */
  res: [number, number];
  tr: number;
  throwDistance: number | null;
  imageW: number | null;
  imageH: number | null;
  pixelMm: number | null;
  luxAvg: number;
}

export interface ProjectionPlan {
  surfaceId: string;
  surface: { w: number; h: number };
  /** Resolução do panorama. */
  res: [number, number];
  projectors: ProjRow[];
  overlaps: Overlap[];
  /** Fração da superfície que nenhum projetor cobre. */
  uncovered: number;
  /** N.º de projetores por célula (linha 0 em baixo). */
  cover: { nu: number; nv: number; count: Uint8Array };
  /** Só nas pré-visualizações reduzidas (`scalePlan`): píxeis desta cópia por píxel do panorama real (omisso = 1). */
  previewScale?: number;
  /** Projetores ligados que o MPCDI põe noutra superfície. */
  elsewhere: { id: string; name: string; surface: string }[];
  warnings: string[];
}

function outlineOf(r: MpcdiRegion, W: number, H: number): [number, number][] {
  const at = (i: number, j: number): [number, number] => {
    const k = (j * r.gw + i) * 2;
    return [(r.x + r.warp[k] * r.w) * W, (r.y + r.warp[k + 1] * r.h) * H];
  };
  const out: [number, number][] = [];
  for (let i = 0; i < r.gw; i++) out.push(at(i, 0));
  for (let j = 1; j < r.gh; j++) out.push(at(r.gw - 1, j));
  for (let i = r.gw - 2; i >= 0; i--) out.push(at(i, r.gh - 1));
  for (let j = r.gh - 2; j >= 1; j--) out.push(at(0, j));
  return out;
}

/** O que cada projetor ligado cobre numa superfície, com sobreposições e zonas por cobrir; null se a superfície não existe. */
/**
 * Chave de cache do plano: muda com tudo o que o plano lê (superfícies, incluindo as paredes da sala, projetores,
 * vinheta, modo de resolução). Os `alphaW` pequenos só existem para o ecrã e não entram: o plano de ecrã e o de exportação
 * têm o mesmo cálculo, só a precisão do blend difere.
 */
export function projectionSig(project: Project, surfaceId: string, resMode: 'auto' | 'manual', manualW: number): string {
  return JSON.stringify([surfaceId, resMode, manualW, surfacesOf(project), projectorsOf(project), project.settings.vignette, project.venue ?? null]);
}

/** `alphaW` (omisso 480) é a largura do alpha de blend de cada região: o ecrã pede pouco (custa segundos), a exportação pede tudo. */
export function projectionPlan(project: Project, cat: Catalog, surfaceId: string, opts: { res?: [number, number]; alphaW?: number } = {}): ProjectionPlan | null {
  const surface = surfacesOf(project).find((s) => s.id === surfaceId);
  if (!surface) return null;
  const size = surfaceSize(surface);
  const { buffer, warnings, elsewhere } = surfaceBuffer(project, cat, surfaceId, { res: opts.res, alphaW: opts.alphaW });
  const nu = 160, nv = Math.max(8, Math.min(160, Math.round((160 * size.h) / Math.max(1e-6, size.w))));
  const lux = surfaceLuxMap(surface, project, cat, nu, nv);
  const cover = { nu, nv, count: new Uint8Array(lux.count) };
  if (!buffer) {
    if (!warnings.length) warnings.push(`Nenhum projetor ligado cobre ${surface.name}.`);
    let res: [number, number] = [0, 0];
    if (opts.res) {
      const fit = fitBuffer(opts.res);
      res = fit.res;
      if (fit.scaled) warnings.push(`${surface.name}: resolução do panorama reduzida para ${fit.res[0]}×${fit.res[1]} (máximo 16384 px de lado e 100 Mpx).`);
    }
    return { surfaceId, surface: size, res, projectors: [], overlaps: [], uncovered: 1 - lux.coverage, cover, elsewhere, warnings };
  }
  const items = new Map(projectorsOf(project).map((p) => [p.id, p]));
  const rows: ProjRow[] = buffer.regions.map((region) => {
    const item = items.get(region.projector) as ProjectorItem;
    const r = analyzeProjector(item, project, cat);
    return {
      id: item.id, name: item.name, region,
      rectPx: [region.x * buffer.res[0], region.y * buffer.res[1], region.w * buffer.res[0], region.h * buffer.res[1]].map(Math.round) as ProjRow['rectPx'],
      outline: outlineOf(region, size.w, size.h),
      res: region.res, tr: r.tr, throwDistance: r.throwDistance, imageW: r.imageWidth, imageH: r.imageHeight,
      pixelMm: r.pixelMm ? r.pixelMm.avg : null, luxAvg: r.luxAvg,
    };
  });
  const ids = new Set(rows.map((r) => r.id));
  const ov = overlaps(project, cat).filter((o) => ids.has(o.a) && ids.has(o.b));
  return { surfaceId, surface: size, res: buffer.res, projectors: rows, overlaps: ov, uncovered: 1 - lux.coverage, cover, elsewhere, warnings };
}

/**
 * Move o projetor ao longo do eixo ótico até a distância da lente ao centro da imagem valer `d` (tolerância de 1 mm).
 * Mantém a orientação; devolve false (e deixa o projetor onde estava) se `d ≤ 0` ou a imagem não atinge a superfície.
 */
export function setThrowDistance(item: ProjectorItem, project: Project, cat: Catalog, d: number): boolean {
  if (!(d > 0)) return false;
  const start: [number, number, number] = [item.pos[0], item.pos[1], item.pos[2]];
  const t0 = analyzeProjector(item, project, cat).throwDistance;
  if (t0 === null) return false;
  const axis = mulMV(rotYXZ(item.rot[0], item.rot[1], item.rot[2]), [0, 0, -1]);
  // Recuo s (m) ao longo do eixo: dist(s) cresce com s; sem imagem na superfície conta como -Infinity.
  const dist = (s: number): number => {
    item.pos = [start[0] - axis[0] * s, start[1] - axis[1] * s, start[2] - axis[2] * s];
    return analyzeProjector(item, project, cat).throwDistance ?? -Infinity;
  };
  // dist é quase linear em s com declive 1 (o centro da imagem anda pouco com o shift): método da secante com recuo
  // de passo quando o centro da imagem sai da superfície. Com lens shift forte, afastar demasiado perde a superfície.
  let s = 0, fs = t0;
  for (let i = 0; i < 80 && Math.abs(fs - d) > 0.0005; i++) {
    const err = fs - d;
    let k = 1, cand = s - err, fc = dist(cand);
    while (fc === -Infinity && k > 1e-4) { k /= 2; cand = s - err * k; fc = dist(cand); }
    if (fc === -Infinity) { item.pos = start; return false; }
    s = cand; fs = fc;
  }
  if (Math.abs(fs - d) > 0.001) { item.pos = start; return false; }
  dist(s);
  return true;
}

const MAX_STEM = 80;

/** Nome de ficheiro seguro: só letras, dígitos, espaços e `. _ -`; nunca vazio. */
export function projFileName(name: string, ext: string): string {
  const stem = name.replace(/[^\p{L}\p{N} ._-]/gu, '_').replace(/[ _]*_[ _]*/g, '_').replace(/ {2,}/g, ' ').replace(/^[ ._-]+|[ ._-]+$/g, '').slice(0, MAX_STEM).replace(/[ ._-]+$/g, '');
  return `${stem || 'projetor'}.${ext.replace(/[^A-Za-z0-9]/g, '') || 'png'}`;
}

/** Nomes de ficheiro distintos mesmo sem distinguir maiúsculas (Windows, macOS), sem tocar nos `reserved` (ex.: `panorama.png`). */
export function uniqueProjFiles(names: string[], ext: string, reserved: string[] = []): string[] {
  const used = new Set(reserved.map((x) => x.toLowerCase()));
  return names.map((raw) => {
    let name = projFileName(raw, ext);
    for (let n = 2; used.has(name.toLowerCase()); n++) name = projFileName(`${raw} ${n}`, ext);
    used.add(name.toLowerCase());
    return name;
  });
}

/** `projecao.json`: o que há no ZIP e onde cada projetor cai no panorama. */
export function projectionManifest(plan: ProjectionPlan, files: { surface: string; projectors: { id: string; file: string }[] }): string {
  const fileOf = new Map(files.projectors.map((f) => [f.id, f.file]));
  return JSON.stringify({
    surface: { id: plan.surfaceId, widthM: plan.surface.w, heightM: plan.surface.h },
    panorama: { file: files.surface, res: plan.res },
    projectors: plan.projectors.map((r) => ({ id: r.id, name: r.name, file: fileOf.get(r.id) ?? null, rectPx: r.rectPx, res: r.res, tr: r.tr, throwDistance: r.throwDistance })),
    overlaps: plan.overlaps.map((o) => ({ a: o.a, b: o.b, aName: o.aName, bName: o.bName, pxA: o.pxA, pxB: o.pxB, m: o.m })),
  }, null, 2);
}

// ── Grelha do panorama ──────────────────────────────────────────────────────
export interface GridOpts {
  /** Passo da grelha em metros da superfície (ignorado se houver `stepPx`). */
  stepM: number;
  stepPx?: number;
  labels: boolean;
  names: boolean;
  outlines: boolean;
  overlaps: boolean;
  blendRamp: boolean;
  colorBars: boolean;
}

export interface GridModel {
  lines: { x0: number; y0: number; x1: number; y1: number; major: boolean }[];
  labels: { x: number; y: number; text: string }[];
}

const MAX_LINES_PER_AXIS = 500;

/** Linhas e etiquetas da grelha, em píxeis do panorama; as linhas maiores são de 5 em 5. */
export function gridModel(plan: ProjectionPlan, opts: GridOpts): GridModel {
  const [W, H] = plan.res;
  const f = plan.previewScale ?? 1;
  const byPx = !!opts.stepPx && opts.stepPx > 0;
  // Em metros ou em píxeis, o passo nunca dá mais de MAX_LINES_PER_AXIS linhas por eixo.
  const sx = byPx ? opts.stepPx! * f : (Math.max(opts.stepM, 1e-6) * W) / plan.surface.w;
  const sy = byPx ? opts.stepPx! * f : (Math.max(opts.stepM, 1e-6) * H) / plan.surface.h;
  const widen = Math.max(1, Math.ceil(Math.max(W / sx, H / sy) / MAX_LINES_PER_AXIS));
  const stepX = sx * widen, stepY = sy * widen;
  const lines: GridModel['lines'] = [], labels: GridModel['labels'] = [];
  const label = (px: number, total: number, meters: number) => (byPx ? `${Math.round(px / f)}` : `${String(Number(((px / total) * meters).toFixed(2))).replace('.', ',')} m`);
  const nx = Math.floor(W / stepX + 1e-9), ny = Math.floor(H / stepY + 1e-9);
  for (let i = 0; i <= nx; i++) {
    const x = Math.round(i * stepX);
    lines.push({ x0: x, y0: 0, x1: x, y1: H, major: i % 5 === 0 });
    if (opts.labels && i % 5 === 0) labels.push({ x, y: 0, text: label(i * stepX, W, plan.surface.w) });
  }
  for (let j = 0; j <= ny; j++) {
    const y = Math.round(j * stepY);
    lines.push({ x0: 0, y0: y, x1: W, y1: y, major: j % 5 === 0 });
    if (opts.labels && j % 5 === 0 && j > 0) {
      labels.push({ x: 0, y, text: label(j * stepY, H, plan.surface.h) });
    }
  }
  return { lines, labels };
}

/** O mesmo plano com o panorama reduzido a `maxSide` px de lado: serve para a pré-visualização no ecrã. */
export function scalePlan(plan: ProjectionPlan, maxSide: number): ProjectionPlan {
  const f = Math.min(1, maxSide / Math.max(...plan.res));
  if (f >= 1) return plan;
  const res: [number, number] = [Math.max(1, Math.round(plan.res[0] * f)), Math.max(1, Math.round(plan.res[1] * f))];
  return { ...plan, res, previewScale: (plan.previewScale ?? 1) * f, projectors: plan.projectors.map((r) => ({ ...r, rectPx: r.rectPx.map((v) => v * f) as typeof r.rectPx })) };
}
