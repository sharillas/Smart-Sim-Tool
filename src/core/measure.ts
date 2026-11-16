// Medidas: overlap entre projetores (em píxeis da imagem e em metros na superfície) e informação de um ponto.
import { Vec3, dist, dot, norm, sub } from './math';
import type { Catalog } from './db';
import type { Project, ProjectorItem, SurfaceItem } from './model';
import { Optics, illuminance, pointToRaster, resolveOptics, worldRay } from './optics';
import type { Hit } from './surface';
import { castRay, imageToRaster, projectorsOf, rasterToImage, surfacesOf } from './coverage';
import { contentRes, contentTurn, rasterToContentPx, swapIf } from './orient';

export type { Measure } from './model';

/** Zona partilhada por dois projetores. */
export interface Overlap {
  a: string;
  b: string;
  aName: string;
  bName: string;
  /**
   * Largura × altura da zona em píxeis do conteúdo de cada projetor (o que se configura no media server).
   * Com o projetor em retrato, a largura é medida ao longo da altura do raster.
   */
  pxA: [number, number];
  pxB: [number, number];
  /** Largura × altura da zona na superfície (m), medidas a meio da zona. */
  m: [number, number];
  /** Linha de cota da largura e da altura (pontos na superfície). */
  spanH: [Vec3, Vec3] | null;
  spanV: [Vec3, Vec3] | null;
  center: Vec3;
  /** 'H' = projetores lado a lado (mede-se a largura); 'V' = um por cima do outro. Na orientação do conteúdo. */
  dir: 'H' | 'V';
  /** Fração da imagem de A que está partilhada. */
  frac: number;
}

interface Lamp { q: ProjectorItem; o: Optics; toImage: ReturnType<typeof rasterToImage> }

function lamps(project: Project, cat: Catalog): Lamp[] {
  return projectorsOf(project)
    .filter((q) => q.on)
    .map((q) => ({ q, o: resolveOptics(q, cat), toImage: rasterToImage(q) }))
    .filter((x): x is Lamp => x.o !== null);
}

/** Coordenadas da imagem (−1..1) com que o projetor `x` ilumina o ponto, ou null (fora, de costas ou com sombra). */
function lights(x: Lamp, hit: Hit, surfaces: SurfaceItem[], twoSided: Map<string, boolean>): [number, number] | null {
  const pr = pointToRaster(x.q, x.o, hit.p);
  const im = pr && x.toImage(pr.u, pr.v);
  if (!im) return null;
  if (dot(hit.n, sub(x.q.pos, hit.p)) <= 0 && !twoSided.get(hit.surfaceId)) return null;
  const back = castRay({ o: x.q.pos, d: norm(sub(hit.p, x.q.pos)) }, surfaces);
  if (back && back.t < dist(x.q.pos, hit.p) - 0.02) return null;
  return im;
}

/** Comprimento entre as células extremas de uma linha/coluna, estendido meia célula para cada lado. */
function span(points: Vec3[]): { d: number; ends: [Vec3, Vec3] } | null {
  if (points.length < 2) return null;
  const a = points[0], b = points[points.length - 1];
  const d = dist(a, b);
  return { d: (d * points.length) / (points.length - 1), ends: [a, b] };
}

/**
 * Zonas de overlap entre cada par de projetores ligados. A imagem de cada projetor é amostrada numa grelha
 * nu × nv; uma célula conta como partilhada quando o outro projetor também a ilumina (sem sombra).
 */
export function overlaps(project: Project, cat: Catalog, nu = 80, nv = 50): Overlap[] {
  const surfaces = surfacesOf(project);
  const twoSided = new Map(surfaces.map((s) => [s.id, s.twoSided || s.shape === 'mesh']));
  const L = lamps(project, cat);
  // stats[a][b]: células da imagem de A iluminadas também por B.
  const stats = L.map((A) => {
    const toR = imageToRaster(A.q);
    const hits: (Hit | null)[] = new Array(nu * nv).fill(null);
    const shared = L.map(() => new Uint8Array(nu * nv));
    let lit = 0;
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const r = toR(-1 + ((i + 0.5) * 2) / nu, -1 + ((j + 0.5) * 2) / nv);
        const hit = castRay(worldRay(A.q, A.o, r[0], r[1]), surfaces);
        if (!hit) continue;
        hits[j * nu + i] = hit;
        lit++;
        L.forEach((B, k) => { if (B !== A && lights(B, hit, surfaces, twoSided)) shared[k][j * nu + i] = 1; });
      }
    return { hits, shared, lit };
  });

  const box = (mask: Uint8Array) => {
    let i0 = nu, i1 = -1, j0 = nv, j1 = -1, n = 0;
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++)
        if (mask[j * nu + i]) { n++; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); }
    return n ? { i0, i1, j0, j1, n } : null;
  };

  const out: Overlap[] = [];
  for (let a = 0; a < L.length; a++)
    for (let b = a + 1; b < L.length; b++) {
      const A = L[a], B = L[b], sa = stats[a], sb = stats[b];
      const ba = box(sa.shared[b]), bb = box(sb.shared[a]);
      if (!ba || !bb) continue;
      const resA = A.o.projector.res, resB = B.o.projector.res;
      const px = (bx: NonNullable<typeof ba>, res: [number, number]): [number, number] =>
        [Math.round(((bx.i1 - bx.i0 + 1) / nu) * res[0]), Math.round(((bx.j1 - bx.j0 + 1) / nv) * res[1])];
      // Cotas a meio da zona, na imagem de A.
      const jm = Math.round((ba.j0 + ba.j1) / 2), im = Math.round((ba.i0 + ba.i1) / 2);
      const row: Vec3[] = [], col: Vec3[] = [];
      for (let i = ba.i0; i <= ba.i1; i++) { const k = jm * nu + i; if (sa.shared[b][k] && sa.hits[k]) row.push(sa.hits[k]!.p); }
      for (let j = ba.j0; j <= ba.j1; j++) { const k = j * nu + im; if (sa.shared[b][k] && sa.hits[k]) col.push(sa.hits[k]!.p); }
      const tA = contentTurn(A.q), tB = contentTurn(B.q);
      // row = ao longo do u do raster, col = ao longo do v; em retrato trocam de papel.
      const [sh, sv] = swapIf([span(row), span(col)], tA);
      const c: Vec3 = [0, 0, 0];
      let cn = 0;
      for (let k = 0; k < nu * nv; k++) if (sa.shared[b][k] && sa.hits[k]) { const p = sa.hits[k]!.p; c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; cn++; }
      const pxA = swapIf(px(ba, resA), tA), cA = contentRes(resA, tA);
      out.push({
        a: A.q.id, b: B.q.id, aName: A.q.name, bName: B.q.name,
        pxA, pxB: swapIf(px(bb, resB), tB),
        m: [sh?.d ?? 0, sv?.d ?? 0],
        spanH: sh?.ends ?? null, spanV: sv?.ends ?? null,
        center: cn ? [c[0] / cn, c[1] / cn, c[2] / cn] : [0, 0, 0],
        dir: pxA[0] / cA[0] <= pxA[1] / cA[1] ? 'H' : 'V',
        frac: sa.lit ? ba.n / sa.lit : 0,
      });
    }
  return out;
}

/** O que acontece num ponto da cena: que projetores o iluminam, com que píxel e quanta luz. */
export interface PointInfo {
  p: Vec3;
  surface: string | null;
  lux: number;
  nits: number;
  projectors: { id: string; name: string; px: [number, number]; lux: number; distance: number; incidenceDeg: number }[];
}

export function pointInfo(project: Project, cat: Catalog, p: Vec3, n: Vec3 | null, surfaceId: string | null): PointInfo {
  const surfaces = surfacesOf(project);
  const s = surfaces.find((x) => x.id === surfaceId) ?? null;
  const twoSided = new Map(surfaces.map((x) => [x.id, x.twoSided || x.shape === 'mesh']));
  const hit: Hit = { p, n: n ?? [0, 1, 0], t: 0, u: 0, v: 0, surfaceId: surfaceId ?? '' };
  const list: PointInfo['projectors'] = [];
  let lux = 0;
  for (const x of lamps(project, cat)) {
    const im = s ? lights(x, hit, surfaces, twoSided) : null;
    if (!im) continue;
    const pr = pointToRaster(x.q, x.o, p)!;
    const d = sub(p, x.q.pos), dl = Math.hypot(d[0], d[1], d[2]);
    const cosAxis = pr.depth / dl;
    const cosInc = Math.abs(dot(hit.n, d)) / dl;
    const e = illuminance(x.o, pr.depth, cosInc, cosAxis);
    lux += e;
    const res = x.o.projector.res;
    // Píxel no conteúdo (origem no canto superior esquerdo, como num media server), já com a orientação.
    const cp = rasterToContentPx(contentTurn(x.q), res[0], res[1], ((im[0] + 1) / 2) * res[0], ((1 - im[1]) / 2) * res[1]);
    list.push({
      id: x.q.id, name: x.q.name, lux: e, distance: dl,
      px: [Math.round(cp[0]), Math.round(cp[1])],
      incidenceDeg: (Math.acos(Math.min(1, cosInc)) * 180) / Math.PI,
    });
  }
  return { p, surface: s?.name ?? null, lux, nits: (lux * (s?.gain ?? 1)) / Math.PI, projectors: list };
}

/** Formata uma distância em metros nas unidades escolhidas. */
export function fmtLen(m: number, unit: 'm' | 'cm' | 'mm' = 'm'): string {
  if (Math.abs(m) < 5e-4) m = 0; // evita «-0,0 cm»
  const f = (x: number, d: number) => x.toLocaleString('pt-PT', { minimumFractionDigits: d, maximumFractionDigits: d });
  if (unit === 'mm') return `${f(m * 1000, 0)} mm`;
  if (unit === 'cm') return `${f(m * 100, 1)} cm`;
  return m < 1 ? `${f(m * 100, 1)} cm` : `${f(m, 2)} m`;
}
