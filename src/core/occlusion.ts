// Oclusão da luz dos projetores: o que está no caminho entre a lente e um ponto de uma superfície.
// Tapam a luz as superfícies de projeção (telas, salas, modelos), os ledwalls, as formas LED e os estrados.
import { wallHeightM } from './ledrows';
import { DEG, Vec3, add, dot, mulMV, rotYXZ } from './math';
import type { Catalog } from './db';
import type { LedWallItem, Project, StageItem, SurfaceItem } from './model';
import { ledColumns } from './led';
import { shapeWorld } from './ledshape3d';
import { stageBoxes } from './stagedex';
import { intersectSurface } from './surface';
import { venueSurfaces } from './presets';

/** Retângulo no espaço: centro, dois eixos unitários no plano, normal e meias medidas. */
interface Rect { c: Vec3; u: Vec3; v: Vec3; n: Vec3; hu: number; hv: number }
/** Caixa alinhada com um palco rodado só em torno da vertical (y em metros acima do chão). */
interface Box { px: number; pz: number; cos: number; sin: number; x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }

export interface Occluders {
  rects: Rect[];
  boxes: Box[];
  /** Superfícies curvas e modelos importados: usam a interseção própria, pelas duas faces. */
  others: SurfaceItem[];
}

/** Tudo o que tapa a luz dos projetores neste projeto (os objetos ocultos na vista não contam). */
export function occludersOf(project: Project, cat: Catalog): Occluders {
  const rects: Rect[] = [], boxes: Box[] = [], others: SurfaceItem[] = [];
  const surfaces = [...project.items.filter((i): i is SurfaceItem => i.type === 'surface' && !i.hidden), ...venueSurfaces(project)];
  for (const s of surfaces) {
    if (s.shape !== 'plane') { others.push({ ...s, twoSided: true }); continue; }
    const R = rotYXZ(s.rot[0], s.rot[1], s.rot[2]);
    rects.push({ c: s.pos, u: mulMV(R, [1, 0, 0]), v: mulMV(R, [0, 1, 0]), n: mulMV(R, [0, 0, 1]), hu: s.width / 2, hv: s.height / 2 });
  }
  for (const w of project.items) {
    if (w.type !== 'ledwall' || w.hidden) continue;
    const panel = cat.led((w as LedWallItem).panel);
    if (!panel) continue;
    const cols = Math.max(1, Math.round(w.cols)), rows = Math.max(1, Math.round(w.rows));
    const pw = panel.panel.w / 1000, H = wallHeightM(w as LedWallItem, cat);
    const R = rotYXZ(w.rot[0], w.rot[1], w.rot[2]), up = mulMV(R, [0, 1, 0]);
    // Um retângulo por coluna, a seguir a curvatura (nos cabinets de canto, pela corda).
    for (const fr of ledColumns({ ...w, cols }, panel)) {
      const a = -fr.yawDeg * DEG;
      rects.push({
        c: add(w.pos, mulMV(R, [fr.center[0], 0, fr.center[2]])),
        u: mulMV(R, [Math.cos(a), 0, Math.sin(a)]), v: up, n: mulMV(R, [-Math.sin(a), 0, Math.cos(a)]),
        hu: pw / 2, hv: H / 2,
      });
    }
  }
  // Forma LED: cada peça tapa a luz como um retângulo (o do seu invólucro; um triângulo tapa um pouco mais do que ocupa).
  for (const it of project.items) {
    if (it.type !== 'ledshape' || it.hidden) continue;
    const R = rotYXZ(it.rot[0], it.rot[1], it.rot[2]), u = mulMV(R, [1, 0, 0]), v = mulMV(R, [0, 1, 0]), n = mulMV(R, [0, 0, 1]);
    for (const poly of shapeWorld(project, cat, it)) {
      const loc = poly.map((q): [number, number] => { const d: Vec3 = [q[0] - it.pos[0], q[1] - it.pos[1], q[2] - it.pos[2]]; return [dot(d, u), dot(d, v)]; });
      const x0 = Math.min(...loc.map((q) => q[0])), x1 = Math.max(...loc.map((q) => q[0])), y0 = Math.min(...loc.map((q) => q[1])), y1 = Math.max(...loc.map((q) => q[1]));
      rects.push({ c: add(it.pos, mulMV(R, [(x0 + x1) / 2, (y0 + y1) / 2, 0])), u, v, n, hu: (x1 - x0) / 2, hv: (y1 - y0) / 2 });
    }
  }
  for (const s of project.items) {
    if (s.type !== 'stage' || s.hidden) continue;
    const yaw = ((s as StageItem).rot[0] * Math.PI) / 180, cos = Math.cos(yaw), sin = Math.sin(yaw);
    for (const b of stageBoxes(s)) boxes.push({ px: s.pos[0], pz: s.pos[2], cos, sin, x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, z0: b.z0, z1: b.z1 });
  }
  return { rects, boxes, others };
}

/** Intervalo [t0, t1] em que o raio está entre dois planos paralelos a um eixo; false se não os cruza. */
function slab(o: number, d: number, lo: number, hi: number, t: [number, number]): boolean {
  if (Math.abs(d) < 1e-12) return o >= lo && o <= hi;
  let a = (lo - o) / d, b = (hi - o) / d;
  if (a > b) { const x = a; a = b; b = x; }
  if (a > t[0]) t[0] = a;
  if (b < t[1]) t[1] = b;
  return t[0] <= t[1];
}

/**
 * Há alguma coisa entre `from` (a lente) e `to` (o ponto iluminado)? O que está encostado ao ponto de chegada
 * (a menos de 2 cm, ou 1 ‰ da distância) não conta, para uma superfície não se tapar a si própria.
 */
export function blocked(occ: Occluders, from: Vec3, to: Vec3): boolean {
  const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
  const L = Math.hypot(dx, dy, dz);
  if (L < 1e-6) return false;
  const d: Vec3 = [dx / L, dy / L, dz / L], tMax = L - Math.max(0.02, L * 1e-3), T0 = 1e-4;
  for (const r of occ.rects) {
    const den = dot(d, r.n);
    if (Math.abs(den) < 1e-9) continue;
    const cx = r.c[0] - from[0], cy = r.c[1] - from[1], cz = r.c[2] - from[2];
    const t = (cx * r.n[0] + cy * r.n[1] + cz * r.n[2]) / den;
    if (t <= T0 || t >= tMax) continue;
    const qx = d[0] * t - cx, qy = d[1] * t - cy, qz = d[2] * t - cz;
    if (Math.abs(qx * r.u[0] + qy * r.u[1] + qz * r.u[2]) <= r.hu && Math.abs(qx * r.v[0] + qy * r.v[1] + qz * r.v[2]) <= r.hv) return true;
  }
  for (const b of occ.boxes) {
    // Raio no referencial do palco (inverso da rotação em torno da vertical).
    const X = from[0] - b.px, Z = from[2] - b.pz;
    const ox = X * b.cos - Z * b.sin, oz = X * b.sin + Z * b.cos;
    const ddx = d[0] * b.cos - d[2] * b.sin, ddz = d[0] * b.sin + d[2] * b.cos;
    const t: [number, number] = [T0, tMax];
    if (slab(ox, ddx, b.x0, b.x1, t) && slab(from[1], d[1], b.y0, b.y1, t) && slab(oz, ddz, b.z0, b.z1, t)) return true;
  }
  for (const s of occ.others) {
    const h = intersectSurface(s, { o: from, d });
    if (h && h.t > T0 && h.t < tMax) return true;
  }
  return false;
}
