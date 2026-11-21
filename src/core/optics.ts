// Ótica do projetor: throw ratio, lens shift, raios do raster e iluminância.
import { Vec3, add, clamp, lerp, mulMTV, mulMV, norm, rotYXZ, sub } from './math';
import type { Catalog, DbLens, DbProjector } from './db';
import type { ProjectorItem } from './model';
import type { Ray } from './surface';

export interface Optics {
  projector: DbProjector;
  lens: DbLens | null;
  /** Throw ratio efetivo (distância / largura da imagem). */
  tr: number;
  trRange: [number, number];
  aspect: number;
  lumens: number;
  /** Largura e altura da imagem a 1 m de distância axial. */
  w1: number;
  h1: number;
  /** Lens shift como fração da largura/altura total da imagem. */
  shiftH: number;
  shiftV: number;
  warnings: string[];
}

/** Resolve projetor + lente + zoom + shift num conjunto de parâmetros óticos. */
export function resolveOptics(item: ProjectorItem, cat: Catalog): Optics | null {
  const projector = cat.projector(item.model);
  if (!projector) return null;
  const warnings: string[] = [];
  const lens = cat.lens(item.lens) ?? null;
  let trRange: [number, number] = [1.5, 1.5];
  if (!lens) warnings.push('Sem lente selecionada — a usar throw ratio 1.5:1.');
  else if (lens.family !== projector.family || !lens.tr[projector.trCol])
    warnings.push(`A lente ${lens.model} não é compatível com o ${projector.model} (sem throw ratio publicado) — a usar 1.5:1.`);
  else trRange = lens.tr[projector.trCol];

  const tr = lerp(trRange[0], trRange[1], clamp(item.zoom, 0, 1));
  const aspect = projector.res[0] / projector.res[1];
  const unit = cat.shiftUnit(projector) === 'half' ? 0.5 : 1;

  if (lens) {
    const range = cat.shiftRange(lens, projector);
    if (!range) {
      if (item.shiftV !== 0 || item.shiftH !== 0) warnings.push('Esta lente não tem lens shift.');
    } else {
      if (item.shiftV < range.v[0] || item.shiftV > range.v[1])
        warnings.push(`Shift vertical ${item.shiftV}% fora da gama da lente (${range.v[0]}% a ${range.v[1]}%).`);
      if (item.shiftH < range.h[0] || item.shiftH > range.h[1])
        warnings.push(`Shift horizontal ${item.shiftH}% fora da gama da lente (${range.h[0]}% a ${range.h[1]}%).`);
      if (shiftComboHigh(range, item.shiftV, item.shiftH))
        warnings.push('Shift vertical e horizontal combinados perto do máximo: a maioria das lentes reduz a gama de um quando se usa o outro — confirma na calculadora do fabricante.');
    }
  }

  const lumens = lens?.lumens?.[projector.id] ?? projector.lumens;
  const w1 = 1 / tr;
  return {
    projector, lens, tr, trRange, aspect, lumens, w1, h1: w1 / aspect,
    shiftH: (item.shiftH / 100) * unit, shiftV: (item.shiftV / 100) * unit, warnings,
  };
}

/** Envolvente em losango: |V|/Vmáx + |H|/Hmáx > 1 (só quando os dois eixos têm shift). */
export function shiftComboHigh(range: { v: [number, number]; h: [number, number] }, v: number, h: number): boolean {
  if (!v || !h) return false;
  const lim = (x: number, r: [number, number]) => (x >= 0 ? r[1] : -r[0]) || Infinity;
  return Math.abs(v) / lim(v, range.v) + Math.abs(h) / lim(h, range.h) > 1 + 1e-9;
}

/**
 * Tranca o lens shift aos limites da lente (como no projetor real). Devolve os valores corrigidos e uma mensagem
 * quando houve correção; lente sem shift → 0 %.
 */
export function clampShift(item: Pick<ProjectorItem, 'model' | 'lens' | 'shiftV' | 'shiftH'>, cat: Catalog): { v: number; h: number; msg: string | null } {
  const projector = cat.projector(item.model), lens = cat.lens(item.lens);
  let v = item.shiftV, h = item.shiftH;
  if (!projector || !lens) return { v, h, msg: null };
  const range = cat.shiftRange(lens, projector);
  if (!range) return v || h ? { v: 0, h: 0, msg: `A lente ${lens.model} não tem lens shift: ficou a 0 %.` } : { v, h, msg: null };
  const c = (x: number, r: [number, number]) => Math.min(r[1], Math.max(r[0], x));
  const nv = c(v, range.v), nh = c(h, range.h);
  if (nv === v && nh === h) return { v, h, msg: null };
  const msg = `Lens shift trancado à gama da ${lens.model}: V ${range.v[0]}…${range.v[1]} %, H ${range.h[0]}…${range.h[1]} %.`;
  v = nv; h = nh;
  return { v, h, msg };
}

/** Direção local (não normalizada, profundidade axial = 1) do ponto (u,v) do raster, u,v ∈ [−1,1]. */
export function rasterDirLocal(o: Optics, u: number, v: number): Vec3 {
  return [(u / 2 + o.shiftH) * o.w1, (v / 2 + o.shiftV) * o.h1, -1];
}

export function worldRay(item: ProjectorItem, o: Optics, u: number, v: number): Ray {
  const R = rotYXZ(item.rot[0], item.rot[1], item.rot[2]);
  return { o: item.pos, d: norm(mulMV(R, rasterDirLocal(o, u, v))) };
}

/** Coordenadas de raster de um ponto do mundo e a sua profundidade axial; null se estiver atrás da lente. */
export function pointToRaster(item: ProjectorItem, o: Optics, p: Vec3): { u: number; v: number; depth: number } | null {
  const R = rotYXZ(item.rot[0], item.rot[1], item.rot[2]);
  const l = mulMTV(R, sub(p, item.pos));
  const depth = -l[2];
  if (depth <= 1e-6) return null;
  return {
    u: (l[0] / depth / o.w1 - o.shiftH) * 2,
    v: (l[1] / depth / o.h1 - o.shiftV) * 2,
    depth,
  };
}

/**
 * Iluminância (lux) num ponto da superfície.
 * Fluxo uniforme no plano-imagem: E = Φ / (A₁·z²) · cos(incidência) / cos(ângulo ao eixo),
 * com z = profundidade axial e A₁ = área da imagem a 1 m.
 */
export function illuminance(o: Optics, depth: number, cosIncidence: number, cosAxis: number): number {
  if (depth <= 0 || cosAxis <= 0) return 0;
  return (o.lumens / (o.w1 * o.h1 * depth * depth)) * (Math.max(0, cosIncidence) / cosAxis);
}

export const imageSizeAt = (distance: number, tr: number, aspect: number): { w: number; h: number } => ({
  w: distance / tr,
  h: distance / tr / aspect,
});

/** Luminância (cd/m², nits) de uma tela difusa com ganho. */
export const luminance = (lux: number, gain: number): number => (lux * gain) / Math.PI;

export const lensPoint = (item: ProjectorItem, axial: number): Vec3 => {
  const R = rotYXZ(item.rot[0], item.rot[1], item.rot[2]);
  return add(item.pos, mulMV(R, [0, 0, -axial]));
};

// ── Vinheta (P8) ───────────────────────────────────────────────────────────
/** Uniformidade cantos/centro usada quando o projetor não a publica. */
export const DEFAULT_UNIFORMITY = 0.85;

/**
 * Queda de luz nas bordas da lente no ponto (u,v) do raster (−1..1): 1 − k·r², com r = 1 nos cantos
 * e k = 1 − uniformidade. Normalizada para média 1 no raster, para os lúmenes ANSI continuarem certos.
 */
export function falloff(o: Optics, u: number, v: number, on = true): number {
  if (!on) return 1;
  const k = 1 - Math.min(1, Math.max(0.3, o.projector.uniformity ?? DEFAULT_UNIFORMITY));
  return (1 - (k * (u * u + v * v)) / 2) / (1 - k / 3);
}

// ── Foco e profundidade de campo (P9) ──────────────────────────────────────
/** Largura típica do chip (DMD/LCD ~0,67–0,8") e abertura típica de uma lente de projeção. */
export const CHIP_W = 0.0155;
export const DEFAULT_F = 2.0;

/** Diâmetro da pupila da lente (m): distância focal (TR × largura do chip) / número f. */
export const aperture = (o: Optics): number => (o.tr * CHIP_W) / (o.lens?.fNumber ?? DEFAULT_F);

/**
 * Desfoque em píxeis de um ponto à profundidade axial z com o foco à distância zf:
 * o cone de luz tem diâmetro D·|z − zf|/zf; o píxel mede z·w1/resX.
 */
export function blurPx(o: Optics, z: number, zf: number): number {
  if (z <= 0 || zf <= 0) return Infinity;
  return (aperture(o) * Math.abs(z - zf)) / zf / ((z * o.w1) / o.projector.res[0]);
}

/** Limites da profundidade de campo (desfoque ≤ `px` píxeis) à volta do foco zf. far = Infinity se não houver limite. */
export function depthOfField(o: Optics, zf: number, px = 1): { near: number; far: number } {
  const D = aperture(o), c = (px * o.w1) / o.projector.res[0];
  return { near: D / (D / zf + c), far: D / zf > c ? D / (D / zf - c) : Infinity };
}
