// Cobertura: o que cada projetor ilumina e o mapa de luz de cada superfície.
import { DEG, Vec3, aimAngles, clamp, dist, dot, mulMV, norm, rotYXZ, sub } from './math';
import type { Catalog } from './db';
import type { Project, ProjectorItem, SurfaceItem } from './model';
import { Optics, illuminance, pointToRaster, resolveOptics, worldRay } from './optics';
import { Hit, Ray, intersectSurface, surfaceSize, surfaceWorld } from './surface';

export interface ProjectorResult {
  id: string;
  name: string;
  ok: boolean;
  on: boolean;
  warnings: string[];
  model: string;
  lensModel: string;
  tr: number;
  lumens: number;
  res: [number, number];
  /** Distância da lente ao centro da imagem (m). */
  throwDistance: number | null;
  centerHit: Hit | null;
  /** Cantos da imagem na superfície: inf-esq, inf-dir, sup-dir, sup-esq. */
  corners: (Vec3 | null)[];
  /** Contorno da imagem (pontos consecutivos; null = raio perdido). */
  outline: (Vec3 | null)[];
  /** Fração do raster que atinge alguma superfície. */
  hitFraction: number;
  imageWidth: number | null;
  imageHeight: number | null;
  area: number;
  luxAvg: number;
  luxMin: number;
  luxMax: number;
  nitsAvg: number;
  contrast: number;
  /** Tamanho do pixel na superfície (mm). */
  pixelMm: { min: number; max: number; avg: number } | null;
  /** Ângulo de incidência no centro (0 = perpendicular). */
  incidenceDeg: number | null;
  powerW: number;
  currentA: number;
  weightKg: number;
}

const NU = 24, NV = 14, EDGE = 12;

export const surfacesOf = (project: Project): SurfaceItem[] =>
  project.items.filter((i): i is SurfaceItem => i.type === 'surface');
export const projectorsOf = (project: Project): ProjectorItem[] =>
  project.items.filter((i): i is ProjectorItem => i.type === 'projector');

export function castRay(ray: Ray, surfaces: SurfaceItem[]): Hit | null {
  let best: Hit | null = null;
  for (const s of surfaces) {
    const h = intersectSurface(s, ray);
    if (h && (!best || h.t < best.t)) best = h;
  }
  return best;
}

export function analyzeProjector(item: ProjectorItem, project: Project, cat: Catalog): ProjectorResult {
  const o = resolveOptics(item, cat);
  const base: ProjectorResult = {
    id: item.id, name: item.name, ok: false, on: item.on, warnings: [], model: item.model, lensModel: '—',
    tr: 0, lumens: 0, res: [0, 0], throwDistance: null, centerHit: null, corners: [null, null, null, null],
    outline: [], hitFraction: 0, imageWidth: null, imageHeight: null, area: 0, luxAvg: 0, luxMin: 0, luxMax: 0,
    nitsAvg: 0, contrast: 0, pixelMm: null, incidenceDeg: null, powerW: 0, currentA: 0, weightKg: 0,
  };
  if (!o) return { ...base, warnings: [`Modelo de projetor desconhecido: ${item.model}`] };

  const surfaces = surfacesOf(project);
  const gainOf = new Map(surfaces.map((s) => [s.id, s.gain]));
  const axis = mulMV(rotYXZ(item.rot[0], item.rot[1], item.rot[2]), [0, 0, -1]);
  const shoot = (u: number, v: number) => {
    const ray = worldRay(item, o, u, v);
    return { ray, hit: castRay(ray, surfaces) };
  };

  const grid: (Vec3 | null)[] = new Array(NU * NV).fill(null);
  const cellFlux = o.lumens / (NU * NV);
  let hits = 0, area = 0, flux = 0, gainFlux = 0, luxMin = Infinity, luxMax = 0;
  for (let j = 0; j < NV; j++) {
    for (let i = 0; i < NU; i++) {
      const { ray, hit } = shoot(-1 + ((i + 0.5) * 2) / NU, -1 + ((j + 0.5) * 2) / NV);
      if (!hit) continue;
      const cosAxis = dot(ray.d, axis);
      const e = illuminance(o, hit.t * cosAxis, -dot(ray.d, hit.n), cosAxis);
      if (e <= 0) continue;
      grid[j * NU + i] = hit.p;
      hits++;
      area += cellFlux / e;
      flux += cellFlux;
      gainFlux += cellFlux * (gainOf.get(hit.surfaceId) ?? 1);
      luxMin = Math.min(luxMin, e);
      luxMax = Math.max(luxMax, e);
    }
  }

  // Tamanho do pixel a partir da distância entre células vizinhas.
  let pMin = Infinity, pMax = 0, pSum = 0, pN = 0;
  const addPix = (a: Vec3 | null, b: Vec3 | null, pixels: number) => {
    if (!a || !b) return;
    const mm = (dist(a, b) / pixels) * 1000;
    pMin = Math.min(pMin, mm); pMax = Math.max(pMax, mm); pSum += mm; pN++;
  };
  for (let j = 0; j < NV; j++)
    for (let i = 0; i < NU; i++) {
      if (i + 1 < NU) addPix(grid[j * NU + i], grid[j * NU + i + 1], o.projector.res[0] / NU);
      if (j + 1 < NV) addPix(grid[j * NU + i], grid[(j + 1) * NU + i], o.projector.res[1] / NV);
    }

  const outline: (Vec3 | null)[] = [];
  const edge = (f: (t: number) => [number, number]) => {
    for (let k = 0; k < EDGE; k++) outline.push(shoot(...f(k / EDGE)).hit?.p ?? null);
  };
  edge((t) => [-1 + 2 * t, -1]);
  edge((t) => [1, -1 + 2 * t]);
  edge((t) => [1 - 2 * t, 1]);
  edge((t) => [-1, 1 - 2 * t]);

  const center = shoot(0, 0);
  const mid = (u: number, v: number) => shoot(u, v).hit?.p ?? null;
  const span = (a: Vec3 | null, b: Vec3 | null) => (a && b ? dist(a, b) : null);
  const hitFraction = hits / (NU * NV);
  const luxAvg = area > 0 ? flux / area : 0;
  const powerW = o.projector.power?.max ?? 0;

  const warnings = [...o.warnings];
  if (hitFraction === 0) warnings.push('A imagem não atinge nenhuma superfície.');
  else if (hitFraction < 0.995) warnings.push(`${Math.round((1 - hitFraction) * 100)}% do raster cai fora das superfícies.`);

  return {
    ...base,
    ok: hitFraction > 0,
    warnings,
    model: `${o.projector.brand} ${o.projector.model}`,
    lensModel: o.lens ? o.lens.model : '—',
    tr: o.tr,
    lumens: o.lumens,
    res: o.projector.res,
    throwDistance: center.hit ? center.hit.t : null,
    centerHit: center.hit,
    corners: [mid(-1, -1), mid(1, -1), mid(1, 1), mid(-1, 1)],
    outline,
    hitFraction,
    imageWidth: span(mid(-1, 0), mid(1, 0)),
    imageHeight: span(mid(0, -1), mid(0, 1)),
    area,
    luxAvg,
    luxMin: hits ? luxMin : 0,
    luxMax,
    nitsAvg: area > 0 ? gainFlux / Math.PI / area : 0,
    contrast: project.settings.ambientLux > 0 ? (luxAvg + project.settings.ambientLux) / project.settings.ambientLux : 0,
    pixelMm: pN ? { min: pMin, max: pMax, avg: pSum / pN } : null,
    incidenceDeg: center.hit ? Math.acos(clamp(-dot(center.ray.d, center.hit.n), -1, 1)) / DEG : null,
    powerW,
    currentA: powerW / project.settings.mainsVoltage,
    weightKg: o.projector.kg,
  };
}

export interface LuxMap {
  nu: number;
  nv: number;
  /** Iluminância total por célula (lux), linha a linha, v crescente. */
  lux: Float32Array;
  /** N.º de projetores que cobrem a célula. */
  count: Uint8Array;
  /** Bit i = projetor i (ordem do projeto) cobre a célula. */
  mask: Uint32Array;
  maxLux: number;
  /** Fração da superfície coberta por pelo menos um projetor. */
  coverage: number;
  /** Fração coberta por dois ou mais (zona de blend/stack). */
  overlap: number;
  luxAvg: number;
  nitsAvg: number;
}

/** Mapa de luz de uma superfície somando todos os projetores ligados (sem oclusão entre superfícies). */
export function surfaceLuxMap(surface: SurfaceItem, project: Project, cat: Catalog, nu = 96, nv = 54): LuxMap {
  const lux = new Float32Array(nu * nv);
  const count = new Uint8Array(nu * nv);
  const mask = new Uint32Array(nu * nv);
  const projectors = projectorsOf(project)
    .map((item, index) => ({ item, index, o: item.on ? resolveOptics(item, cat) : null }))
    .filter((x): x is { item: ProjectorItem; index: number; o: Optics } => x.o !== null);

  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const { p, n } = surfaceWorld(surface, (i + 0.5) / nu, (j + 0.5) / nv);
      const k = j * nu + i;
      for (const { item, index, o } of projectors) {
        const r = pointToRaster(item, o, p);
        if (!r || Math.abs(r.u) > 1 || Math.abs(r.v) > 1) continue;
        const toProj = norm(sub(item.pos, p));
        let cosInc = dot(n, toProj);
        if (surface.twoSided) cosInc = Math.abs(cosInc);
        if (cosInc <= 0) continue;
        const e = illuminance(o, r.depth, cosInc, r.depth / dist(item.pos, p));
        if (e <= 0) continue;
        lux[k] += e;
        count[k]++;
        mask[k] |= 1 << (index % 32);
      }
    }
  }
  let covered = 0, over = 0, sum = 0, maxLux = 0;
  for (let k = 0; k < lux.length; k++) {
    if (count[k] > 0) { covered++; sum += lux[k]; }
    if (count[k] > 1) over++;
    if (lux[k] > maxLux) maxLux = lux[k];
  }
  const luxAvg = covered ? sum / covered : 0;
  return {
    nu, nv, lux, count, mask, maxLux,
    coverage: covered / lux.length,
    overlap: over / lux.length,
    luxAvg,
    nitsAvg: (luxAvg * surface.gain) / Math.PI,
  };
}

/** Rotação [yaw, pitch, 0] para apontar o projetor a um ponto. */
export function aimRotation(item: ProjectorItem, target: Vec3): Vec3 {
  const a = aimAngles(item.pos, target);
  return [a.yaw, a.pitch, 0];
}

export interface LensChoice { lens: string; model: string; zoom: number; tr: number; exact: boolean }

/** Escolhe lente e zoom para que a imagem encha a largura da superfície apontada. */
export function autoLens(item: ProjectorItem, project: Project, cat: Catalog): LensChoice | null {
  const o = resolveOptics(item, cat);
  if (!o) return null;
  const surfaces = surfacesOf(project);
  const ray = worldRay(item, o, 0, 0);
  const hit = castRay(ray, surfaces);
  if (!hit) return null;
  const surface = surfaces.find((s) => s.id === hit.surfaceId)!;
  const axis = mulMV(rotYXZ(item.rot[0], item.rot[1], item.rot[2]), [0, 0, -1]);
  const need = (hit.t * dot(ray.d, axis)) / surfaceSize(surface).w;

  let best: (LensChoice & { score: number }) | null = null;
  for (const l of cat.lensesFor(o.projector)) {
    const [a, b] = l.tr[o.projector.trCol];
    const tr = clamp(need, a, b);
    const exact = Math.abs(tr - need) / need < 0.02;
    const zoom = b > a ? (tr - a) / (b - a) : 0;
    // Prefere lentes que servem exatamente e com o zoom mais perto do meio.
    const score = (exact ? 0 : 10 + Math.abs(tr - need) / need) + Math.abs(zoom - 0.5) * 0.1;
    if (!best || score < best.score) best = { lens: l.id, model: l.model, zoom, tr, exact, score };
  }
  return best && { lens: best.lens, model: best.model, zoom: best.zoom, tr: best.tr, exact: best.exact };
}
