// Cobertura: o que cada projetor ilumina e o mapa de luz de cada superfície.
import { ampVoltage } from './powerfactor';
import { DEG, Vec3, add, aimAngles, clamp, cross, dist, dot, len, mulMV, norm, rotYXZ, scale, sub } from './math';
import { frameOf, projectorKg } from './db';
import type { Catalog } from './db';
import type { Project, ProjectorItem, SurfaceItem } from './model';
import { Optics, blurPx, depthOfField, falloff, illuminance, pointToRaster, resolveOptics, worldRay } from './optics';
import { Hit, Ray, intersectSurface, surfaceSize, surfaceWorld } from './surface';
import { H3, UNIT, WarpStats, applyH, homography, inscribedRect, warpMaps, warpStats } from './warp';
import { MeshData, samples } from './mesh';
import { Turn, contentRes, contentTurn, isPortrait } from './orient';
import { venueSurfaces } from './presets';
import { Occluders, blocked, occludersOf } from './occlusion';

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
  /** Peso a pendurar: projetor mais frame de rigging em uso. */
  weightKg: number;
  /** Frame de rigging em uso ('' = sem frame) e o peso que soma. */
  frameName: string;
  frameKg: number;
  /** Warp / keystone: raster usado e resolução útil (no raster nativo). */
  warp: WarpStats;
  /** Orientação do conteúdo e a sua resolução (largura × altura como se vê na superfície). */
  turn: Turn;
  contentRes: [number, number];
  /** Uniformidade da iluminância na imagem (mín. / média). */
  uniformity: number;
  /** Foco e profundidade de campo (estimativa: chip ~0,7", lente f/2 quando não há dados). */
  focus: FocusResult | null;
}

export interface FocusResult {
  /** Distância de focagem axial (m). */
  distance: number;
  auto: boolean;
  /** Profundidade de campo com desfoque <= 1 píxel (m, axial). */
  near: number;
  far: number;
  /** Fração da imagem com desfoque <= 1 píxel. */
  sharp: number;
  maxBlurPx: number;
}

const NU = 24, NV = 14, EDGE = 12;

/** Superfícies que recebem projeção: as da cena e as da sala / pavilhão. */
export const surfacesOf = (project: Project): SurfaceItem[] =>
  [...project.items.filter((i): i is SurfaceItem => i.type === 'surface'), ...venueSurfaces(project)];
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
    nitsAvg: 0, contrast: 0, pixelMm: null, incidenceDeg: null, powerW: 0, currentA: 0, weightKg: 0, frameName: '', frameKg: 0,
    warp: warpStats(item.warp, [0, 0]), turn: contentTurn(item), contentRes: [0, 0], uniformity: 0, focus: null,
  };
  if (!o) return { ...base, warnings: [`Modelo de projetor desconhecido: ${item.model}`] };

  const surfaces = surfacesOf(project);
  const gainOf = new Map(surfaces.map((s) => [s.id, s.gain]));
  const axis = mulMV(rotYXZ(item.rot[0], item.rot[1], item.rot[2]), [0, 0, -1]);
  // (u,v) são coordenadas da imagem em [−1,1]; com warp a imagem ocupa só um quadrilátero do raster.
  const toRaster = imageToRaster(item);
  const shoot = (u: number, v: number) => {
    const r = toRaster(u, v);
    const ray = worldRay(item, o, r[0], r[1]);
    return { ray, hit: castRay(ray, surfaces), r };
  };
  const vig = project.settings.vignette !== false;
  const depths: number[] = [];
  const ws = warpStats(item.warp, o.projector.res);

  const grid: (Vec3 | null)[] = new Array(NU * NV).fill(null);
  const cellFlux = (o.lumens * ws.used) / (NU * NV);
  let hits = 0, area = 0, flux = 0, gainFlux = 0, luxMin = Infinity, luxMax = 0;
  for (let j = 0; j < NV; j++) {
    for (let i = 0; i < NU; i++) {
      const { ray, hit, r } = shoot(-1 + ((i + 0.5) * 2) / NU, -1 + ((j + 0.5) * 2) / NV);
      if (!hit) continue;
      const cosAxis = dot(ray.d, axis);
      const f = falloff(o, r[0], r[1], vig);
      const e = illuminance(o, hit.t * cosAxis, -dot(ray.d, hit.n), cosAxis) * f;
      if (e <= 0) continue;
      grid[j * NU + i] = hit.p;
      depths.push(hit.t * cosAxis);
      hits++;
      area += (cellFlux * f) / e;
      flux += cellFlux * f;
      gainFlux += cellFlux * f * (gainOf.get(hit.surfaceId) ?? 1);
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
      if (i + 1 < NU) addPix(grid[j * NU + i], grid[j * NU + i + 1], ws.w / NU);
      if (j + 1 < NV) addPix(grid[j * NU + i], grid[(j + 1) * NU + i], ws.h / NV);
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
  if (ws.on && !ws.ok) warnings.push('Warp com cantos inválidos (cruzados): a correção está a ser ignorada.');
  else if (ws.on && ws.used < 0.7) warnings.push(`O warp usa só ${Math.round(ws.used * 100)}% do raster (≈ ${ws.w}×${ws.h}): corrige com lens shift ou posição.`);
  if (ws.outside) warnings.push('Um canto do warp sai fora do raster físico: essa parte da imagem perde-se.');
  if (hitFraction === 0) warnings.push('A imagem não atinge nenhuma superfície.');
  else if (hitFraction < 0.995) warnings.push(`${Math.round((1 - hitFraction) * 100)}% do raster cai fora das superfícies.`);

  // Foco: automático no centro da imagem (ou à distância pedida); nítido = desfoque <= 1 píxel.
  let focus: FocusResult | null = null;
  const autoF = center.hit ? center.hit.t * dot(center.ray.d, axis) : null;
  const zf = item.focusM && item.focusM > 0 ? item.focusM : autoF;
  if (zf && depths.length) {
    let sharp = 0, maxB = 0;
    for (const z of depths) { const b = blurPx(o, z, zf); if (b <= 1) sharp++; maxB = Math.max(maxB, b); }
    focus = { distance: zf, auto: !(item.focusM && item.focusM > 0), ...depthOfField(o, zf), sharp: sharp / depths.length, maxBlurPx: maxB };
    if (focus.sharp < 0.95) warnings.push(`Só ${Math.round(focus.sharp * 100)}% da imagem fica nítida (desfoque até ${maxB.toFixed(1)} px): a superfície sai da profundidade de campo.`);
  }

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
    // Largura e altura do conteúdo: em retrato a largura na superfície é a altura do raster.
    imageWidth: isPortrait(contentTurn(item)) ? span(mid(0, -1), mid(0, 1)) : span(mid(-1, 0), mid(1, 0)),
    imageHeight: isPortrait(contentTurn(item)) ? span(mid(-1, 0), mid(1, 0)) : span(mid(0, -1), mid(0, 1)),
    area,
    luxAvg,
    luxMin: hits ? luxMin : 0,
    luxMax,
    nitsAvg: area > 0 ? gainFlux / Math.PI / area : 0,
    contrast: project.settings.ambientLux > 0 ? (luxAvg + project.settings.ambientLux) / project.settings.ambientLux : 0,
    pixelMm: pN ? { min: pMin, max: pMax, avg: pSum / pN } : null,
    incidenceDeg: center.hit ? Math.acos(clamp(-dot(center.ray.d, center.hit.n), -1, 1)) / DEG : null,
    powerW,
    currentA: powerW / ampVoltage(project.settings),
    weightKg: projectorKg(o.projector, item),
    frameName: frameOf(o.projector, item)?.name ?? '',
    frameKg: frameOf(o.projector, item)?.kg ?? 0,
    warp: ws,
    turn: contentTurn(item),
    contentRes: contentRes(o.projector.res, contentTurn(item)),
    uniformity: hits && luxAvg > 0 ? luxMin / luxAvg : 0,
    focus,
  };
}

/** Converte coordenadas da imagem (−1..1) em coordenadas do raster (−1..1), aplicando o warp. */
export function imageToRaster(item: ProjectorItem): (u: number, v: number) => [number, number] {
  const m = warpMaps(item.warp);
  if (!m) return (u, v) => [u, v];
  return (u, v) => {
    const r = applyH(m.toRaster, (u + 1) / 2, (v + 1) / 2) ?? [0.5, 0.5];
    return [r[0] * 2 - 1, r[1] * 2 - 1];
  };
}

/** Converte coordenadas do raster (−1..1) em coordenadas da imagem (−1..1); null fora da imagem corrigida. */
export function rasterToImage(item: ProjectorItem): (u: number, v: number) => [number, number] | null {
  const m = warpMaps(item.warp);
  const inside = (u: number, v: number): [number, number] | null => (Math.abs(u) <= 1 && Math.abs(v) <= 1 ? [u, v] : null);
  if (!m) return inside;
  const H: H3 = m.toImage;
  return (u, v) => {
    if (Math.abs(u) > 1 || Math.abs(v) > 1) return null;
    const r = applyH(H, (u + 1) / 2, (v + 1) / 2);
    return r ? inside(r[0] * 2 - 1, r[1] * 2 - 1) : null;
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
  /** Iluminância mínima nas células cobertas e uniformidade (mín. / média). */
  luxMin: number;
  uniformity: number;
  /** Desfoque máximo (px) por célula entre os projetores que a cobrem; vazio nos modelos importados. */
  blur: Float32Array;
  /** Fração da área coberta com desfoque <= 1 px. */
  sharp: number;
  /** Densidade de píxeis média (px por metro, do projetor mais fino em cada célula). */
  pxPerM: number;
}

interface Lit { item: ProjectorItem; index: number; o: Optics; toImage: ReturnType<typeof rasterToImage>; zf: number }

/** Distância de focagem axial do projetor: a pedida, ou a do centro da imagem na primeira superfície. */
export function focusOf(item: ProjectorItem, o: Optics, surfaces: SurfaceItem[]): number {
  if (item.focusM && item.focusM > 0) return item.focusM;
  const ray = worldRay(item, o, 0, 0), h = castRay(ray, surfaces);
  if (!h) return 0;
  const axis = mulMV(rotYXZ(item.rot[0], item.rot[1], item.rot[2]), [0, 0, -1]);
  return h.t * dot(ray.d, axis);
}

function litProjectors(project: Project, cat: Catalog): Lit[] {
  const surfaces = surfacesOf(project);
  return projectorsOf(project)
    .map((item, index) => {
      const o = item.on ? resolveOptics(item, cat) : null;
      return o ? { item, index, o, toImage: rasterToImage(item), zf: focusOf(item, o, surfaces) } : null;
    })
    .filter((x): x is Lit => x !== null);
}

/**
 * Mapa de luz de uma superfície somando todos os projetores ligados. A luz pára no primeiro obstáculo: o que estiver
 * atrás de uma tela, de um ledwall ou de um estrado fica à sombra (`occ` = obstáculos já calculados, para não os repetir).
 */
export function surfaceLuxMap(surface: SurfaceItem, project: Project, cat: Catalog, nu = 96, nv = 54, occ: Occluders = occludersOf(project, cat)): LuxMap {
  if (surface.shape === 'mesh') return meshLuxMap(surface, project, cat, occ);
  const lux = new Float32Array(nu * nv);
  const count = new Uint8Array(nu * nv);
  const mask = new Uint32Array(nu * nv);
  const blur = new Float32Array(nu * nv);
  const dens = new Float32Array(nu * nv);
  const projectors = litProjectors(project, cat);
  const vig = project.settings.vignette !== false;

  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const { p, n } = surfaceWorld(surface, (i + 0.5) / nu, (j + 0.5) / nv);
      const k = j * nu + i;
      for (const { item, index, o, toImage, zf } of projectors) {
        const r = pointToRaster(item, o, p);
        if (!r || !toImage(r.u, r.v)) continue;
        const toProj = norm(sub(item.pos, p));
        let cosInc = dot(n, toProj);
        if (surface.twoSided) cosInc = Math.abs(cosInc);
        if (cosInc <= 0) continue;
        const e0 = illuminance(o, r.depth, cosInc, r.depth / dist(item.pos, p));
        if (e0 <= 0) continue;
        if (blocked(occ, item.pos, p)) continue;
        lux[k] += e0 * falloff(o, r.u, r.v, vig);
        count[k]++;
        mask[k] |= 1 << (index % 32);
        // Sem vinheta, E·N/Φ é o n.º de píxeis por m² deste projetor nesta célula.
        dens[k] = Math.max(dens[k], (e0 * o.projector.res[0] * o.projector.res[1]) / o.lumens);
        if (zf > 0) blur[k] = Math.max(blur[k], blurPx(o, r.depth, zf));
      }
    }
  }
  let covered = 0, over = 0, sum = 0, maxLux = 0, minLux = Infinity, sharp = 0, pxSum = 0;
  for (let k = 0; k < lux.length; k++) {
    if (count[k] > 0) { covered++; sum += lux[k]; minLux = Math.min(minLux, lux[k]); if (blur[k] <= 1) sharp++; pxSum += Math.sqrt(dens[k]); }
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
    luxMin: covered ? minLux : 0,
    uniformity: covered && luxAvg > 0 ? minLux / luxAvg : 0,
    blur, sharp: covered ? sharp / covered : 0, pxPerM: covered ? pxSum / covered : 0,
  };
}

const sampleCache = new WeakMap<MeshData, { scale: number; s: ReturnType<typeof samples> }>();

/** Mapa de luz de um modelo importado: um valor por amostra (triângulos subdivididos; nu = n.º de amostras, nv = 1). */
const meshMapCache = new WeakMap<MeshData, { key: string; map: LuxMap }>();

function meshLuxMap(surface: SurfaceItem, project: Project, cat: Catalog, occ: Occluders): LuxMap {
  const mesh = surface.mesh;
  // O cálculo com oclusão é pesado: só se repete quando os projetores ou as superfícies mudam.
  const key = JSON.stringify([project.items.map((i) => (i.type === 'surface' ? { ...i, mesh: i.mesh?.v.length } : i.type === 'projector' || i.type === 'ledwall' || i.type === 'stage' ? i : null)), project.venue ?? null, surface.id]);
  const cached = mesh && meshMapCache.get(mesh);
  if (cached && cached.key === key) return cached.map;
  const k = surface.scale ?? 1;
  let sc = mesh ? sampleCache.get(mesh) : undefined;
  if (mesh && (!sc || sc.scale !== k)) { sc = { scale: k, s: samples(mesh, k) }; sampleCache.set(mesh, sc); }
  const T = sc?.s ?? [], n = T.length;
  const lux = new Float32Array(n), count = new Uint8Array(n), mask = new Uint32Array(n);
  const R = rotYXZ(surface.rot[0], surface.rot[1], surface.rot[2]);
  const projectors = litProjectors(project, cat);
  const vig = project.settings.vignette !== false;
  let area = 0, covA = 0, overA = 0, sum = 0, maxLux = 0, minLux = Infinity;
  for (let t = 0; t < n; t++) {
    const c = T[t].c, w = mulMV(R, [c[0] * k, c[1] * k, c[2] * k]);
    const p: Vec3 = [surface.pos[0] + w[0], surface.pos[1] + w[1], surface.pos[2] + w[2]];
    const nw = mulMV(R, T[t].n);
    for (const { item, index, o, toImage } of projectors) {
      const r = pointToRaster(item, o, p);
      if (!r || !toImage(r.u, r.v)) continue;
      if (blocked(occ, item.pos, p)) continue;
      const cosInc = Math.abs(dot(nw, norm(sub(item.pos, p))));
      const e = illuminance(o, r.depth, cosInc, r.depth / dist(item.pos, p)) * falloff(o, r.u, r.v, vig);
      if (e <= 0) continue;
      lux[t] += e; count[t]++; mask[t] |= 1 << (index % 32);
    }
    const a = T[t].a;
    area += a;
    if (count[t]) { covA += a; sum += lux[t] * a; minLux = Math.min(minLux, lux[t]); }
    if (count[t] > 1) overA += a;
    if (lux[t] > maxLux) maxLux = lux[t];
  }
  const luxAvg = covA ? sum / covA : 0;
  const map: LuxMap = {
    nu: n, nv: 1, lux, count, mask, maxLux,
    coverage: area ? covA / area : 0, overlap: area ? overA / area : 0,
    luxAvg, nitsAvg: (luxAvg * surface.gain) / Math.PI,
    luxMin: covA ? minLux : 0, uniformity: covA && luxAvg > 0 ? minLux / luxAvg : 0,
    blur: new Float32Array(0), sharp: 0, pxPerM: 0,
  };
  if (mesh) meshMapCache.set(mesh, { key, map });
  return map;
}

/**
 * Parte da imagem de cada projetor que se sobrepõe a outros (para o test pattern e o blend).
 * Grelha nu×nv em coordenadas da imagem, linha 0 em baixo: −1 = não atinge superfície;
 * senão o peso de blend deste projetor (1 = sozinho, <1 = zona partilhada).
 */
export function blendGrid(item: ProjectorItem, project: Project, cat: Catalog, nu = 160, nv = 100): Float32Array {
  const out = new Float32Array(nu * nv).fill(-1);
  const o = resolveOptics(item, cat);
  if (!o) return out;
  const surfaces = surfacesOf(project);
  const twoSided = new Map(surfaces.map((s) => [s.id, s.twoSided || s.shape === 'mesh']));
  const others = projectorsOf(project)
    .filter((q) => q.id !== item.id && q.on)
    .map((q) => ({ q, o: resolveOptics(q, cat), toImage: rasterToImage(q) }))
    .filter((x): x is { q: ProjectorItem; o: Optics; toImage: ReturnType<typeof rasterToImage> } => x.o !== null);
  const toRaster = imageToRaster(item);
  // Peso suave: distância à borda da imagem, como num blend automático.
  const edge = (u: number, v: number) => Math.max(0, Math.min(1 - Math.abs(u), 1 - Math.abs(v)));
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const u = -1 + ((i + 0.5) * 2) / nu, v = -1 + ((j + 0.5) * 2) / nv;
      const r = toRaster(u, v);
      const hit = castRay(worldRay(item, o, r[0], r[1]), surfaces);
      if (!hit) continue;
      const mine = edge(u, v) ** 1.5;
      let total = mine;
      for (const x of others) {
        const pr = pointToRaster(x.q, x.o, hit.p);
        const im = pr && x.toImage(pr.u, pr.v);
        if (!im) continue;
        // A superfície tem de estar virada para o outro projetor e sem nada no caminho.
        if (dot(hit.n, sub(x.q.pos, hit.p)) <= 0 && !twoSided.get(hit.surfaceId)) continue;
        const back = castRay({ o: x.q.pos, d: norm(sub(hit.p, x.q.pos)) }, surfaces);
        if (back && back.t < dist(x.q.pos, hit.p) - 0.02) continue;
        total += edge(im[0], im[1]) ** 1.5;
      }
      out[j * nu + i] = total > 0 ? mine / total : 1;
    }
  return out;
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

/**
 * Keystone automático: os cantos do raster no plano do ponto apontado definem um quadrilátero;
 * o maior retângulo direito com o formato do projetor dentro dele, levado de volta ao raster,
 * dá os 4 cantos do warp (em % do raster).
 */
export function autoKeystone(item: ProjectorItem, project: Project, cat: Catalog): { c: [number, number][]; width: number; height: number } | string {
  const o = resolveOptics(item, cat);
  if (!o) return 'Modelo de projetor desconhecido.';
  const surfaces = surfacesOf(project);
  const center = castRay(worldRay(item, o, 0, 0), surfaces);
  if (!center) return 'O centro da imagem não atinge nenhuma superfície.';
  const n = center.n;
  let ux = cross([0, 1, 0], n);
  if (len(ux) < 0.15) ux = cross(mulMV(rotYXZ(item.rot[0], item.rot[1], item.rot[2]), [0, 0, 1]), n);
  ux = norm(ux);
  const vy = norm(cross(n, ux));
  const Q: [number, number][] = [];
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const ray = worldRay(item, o, u, v), den = dot(ray.d, n);
    if (den > -1e-4) return 'Um canto do raster não atinge o plano do alvo (ângulo demasiado rasante).';
    const t = dot(sub(center.p, ray.o), n) / den;
    if (t <= 0) return 'Um canto do raster não atinge o plano do alvo.';
    const p = sub(add(ray.o, scale(ray.d, t)), center.p);
    Q.push([dot(p, ux), dot(p, vy)]);
  }
  const A = o.projector.res[0] / o.projector.res[1];
  const R = inscribedRect(Q, A), G = homography(Q, UNIT);
  if (!R || !G) return 'Não foi possível encontrar um retângulo dentro da imagem.';
  const c = R.map(([x, y]) => applyH(G, x, y) ?? [0, 0]).map(([a, b]) => [Math.round(a * 1e4) / 100, Math.round(b * 1e4) / 100] as [number, number]);
  const width = Math.hypot(R[1][0] - R[0][0], R[1][1] - R[0][1]);
  return { c, width, height: width / A };
}
