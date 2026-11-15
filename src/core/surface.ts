// Geometria das superfícies de projeção: parametrização (u,v) e interseção com raios.
import { DEG, Vec3, add, clamp, dot, mulMTV, mulMV, rotYXZ, scale, sub } from './math';
import type { SurfaceItem } from './model';

export interface Ray { o: Vec3; d: Vec3 }

export interface Hit {
  t: number;
  p: Vec3;
  /** Normal virada para a origem do raio. */
  n: Vec3;
  u: number;
  v: number;
  surfaceId: string;
}

const EPS = 1e-6;

/** Ponto e normal (face útil) em coordenadas locais. u,v ∈ [0,1]. */
export function surfaceLocal(s: SurfaceItem, u: number, v: number): { p: Vec3; n: Vec3 } {
  if (s.shape === 'cylinder') {
    const th = (u - 0.5) * s.arcDeg * DEG;
    const p: Vec3 = [s.radius * Math.sin(th), (v - 0.5) * s.height, s.radius * (1 - Math.cos(th))];
    const n: Vec3 = [-Math.sin(th), 0, Math.cos(th)];
    return { p, n: s.convex ? scale(n, -1) : n };
  }
  if (s.shape === 'dome') {
    const ph = u * 2 * Math.PI;
    const th = (1 - v) * (s.arcDeg / 2) * DEG;
    const p: Vec3 = [s.radius * Math.sin(th) * Math.cos(ph), s.radius * Math.cos(th), s.radius * Math.sin(th) * Math.sin(ph)];
    const n = scale(p, -1 / s.radius);
    return { p, n: s.convex ? scale(n, -1) : n };
  }
  return { p: [(u - 0.5) * s.width, (v - 0.5) * s.height, 0], n: [0, 0, 1] };
}

export function surfaceWorld(s: SurfaceItem, u: number, v: number): { p: Vec3; n: Vec3 } {
  const R = rotYXZ(s.rot[0], s.rot[1], s.rot[2]);
  const l = surfaceLocal(s, u, v);
  return { p: add(s.pos, mulMV(R, l.p)), n: mulMV(R, l.n) };
}

/** Dimensões desenvolvidas (ao longo da superfície), em metros. */
export function surfaceSize(s: SurfaceItem): { w: number; h: number } {
  if (s.shape === 'cylinder') return { w: s.radius * s.arcDeg * DEG, h: s.height };
  if (s.shape === 'dome') {
    const half = (s.arcDeg / 2) * DEG;
    return { w: 2 * Math.PI * s.radius * Math.sin(half), h: s.radius * half };
  }
  return { w: s.width, h: s.height };
}

export function surfaceArea(s: SurfaceItem): number {
  if (s.shape === 'cylinder') return s.radius * s.arcDeg * DEG * s.height;
  if (s.shape === 'dome') return 2 * Math.PI * s.radius ** 2 * (1 - Math.cos((s.arcDeg / 2) * DEG));
  return s.width * s.height;
}

/** Primeira interseção do raio com a face útil da superfície. */
export function intersectSurface(s: SurfaceItem, ray: Ray): Hit | null {
  const R = rotYXZ(s.rot[0], s.rot[1], s.rot[2]);
  const o = mulMTV(R, sub(ray.o, s.pos));
  const d = mulMTV(R, ray.d);
  let best: { t: number; p: Vec3; n: Vec3; u: number; v: number } | null = null;

  const accept = (t: number, p: Vec3, nUseful: Vec3, u: number, v: number): boolean => {
    if (t <= EPS) return false;
    const facing = dot(d, nUseful) < 0;
    if (!facing && !s.twoSided) return false;
    best = { t, p, n: facing ? nUseful : scale(nUseful, -1), u, v };
    return true;
  };

  if (s.shape === 'plane') {
    if (Math.abs(d[2]) < EPS) return null;
    const t = -o[2] / d[2];
    const p = add(o, scale(d, t));
    if (Math.abs(p[0]) <= s.width / 2 + EPS && Math.abs(p[1]) <= s.height / 2 + EPS)
      accept(t, p, [0, 0, 1], p[0] / s.width + 0.5, p[1] / s.height + 0.5);
  } else {
    const isCyl = s.shape === 'cylinder';
    const r = s.radius;
    // Cilindro: eixo vertical em (0, y, r). Cúpula: esfera centrada na origem.
    const ox = o[0], oy = isCyl ? 0 : o[1], oz = isCyl ? o[2] - r : o[2];
    const dx = d[0], dy = isCyl ? 0 : d[1], dz = d[2];
    const a = dx * dx + dy * dy + dz * dz;
    if (a < EPS) return null;
    const b = 2 * (ox * dx + oy * dy + oz * dz);
    const c = ox * ox + oy * oy + oz * oz - r * r;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const sq = Math.sqrt(disc);
    for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
      if (t <= EPS) continue;
      const p = add(o, scale(d, t));
      if (isCyl) {
        const th = Math.atan2(p[0], r - p[2]);
        const half = (s.arcDeg / 2) * DEG;
        if (Math.abs(th) > half + 1e-9 || Math.abs(p[1]) > s.height / 2 + EPS) continue;
        const nIn: Vec3 = [-Math.sin(th), 0, Math.cos(th)];
        if (accept(t, p, s.convex ? scale(nIn, -1) : nIn, th / (s.arcDeg * DEG) + 0.5, p[1] / s.height + 0.5)) break;
      } else {
        const th = Math.acos(clamp(p[1] / r, -1, 1));
        const half = (s.arcDeg / 2) * DEG;
        if (th > half + 1e-9) continue;
        const nIn = scale(p, -1 / r);
        const u = (Math.atan2(p[2], p[0]) / (2 * Math.PI) + 1) % 1;
        if (accept(t, p, s.convex ? scale(nIn, -1) : nIn, u, 1 - th / half)) break;
      }
    }
  }
  if (!best) return null;
  const h = best as { t: number; p: Vec3; n: Vec3; u: number; v: number };
  return { t: h.t, p: add(s.pos, mulMV(R, h.p)), n: mulMV(R, h.n), u: h.u, v: h.v, surfaceId: s.id };
}
