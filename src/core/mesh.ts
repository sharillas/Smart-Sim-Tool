// Modelos 3D importados (OBJ): leitura, interseção de raios (BVH) e medidas.
import type { Vec3 } from './math';

/** Malha guardada no projeto: vértices em metros (já com unidades aplicadas) e triângulos. */
export interface MeshData {
  file: string;
  /** x,y,z por vértice. */
  v: number[];
  /** Três índices por triângulo. */
  f: number[];
}

export const MAX_TRIANGLES = 150_000;

/**
 * Lê um OBJ (v e f; aceita v/vt/vn, índices negativos e polígonos, que são triangulados em leque).
 * `unit` converte as unidades do ficheiro para metros. A malha fica pousada no chão (y = 0),
 * centrada em X e com a face da frente em z = 0.
 */
export function parseObj(text: string, file: string, unit = 1): MeshData {
  const v: number[] = [], f: number[] = [];
  let tris = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('v ')) {
      const p = line.slice(2).trim().split(/\s+/).map(Number);
      v.push((p[0] || 0) * unit, (p[1] || 0) * unit, (p[2] || 0) * unit);
    } else if (line.startsWith('f ')) {
      const nv = v.length / 3;
      const idx = line.slice(2).trim().split(/\s+/).map((t) => {
        const i = parseInt(t.split('/')[0], 10);
        return i < 0 ? nv + i : i - 1;
      }).filter((i) => Number.isInteger(i) && i >= 0 && i < nv);
      for (let k = 1; k + 1 < idx.length; k++) {
        if (++tris > MAX_TRIANGLES) throw new Error(`O modelo tem mais de ${MAX_TRIANGLES.toLocaleString('pt-PT')} triângulos; simplifica-o antes de importar.`);
        f.push(idx[0], idx[k], idx[k + 1]);
      }
    }
  }
  if (!f.length) throw new Error('O ficheiro não tem faces (linhas "f").');
  return finishMesh(file, v, f);
}

/** Pousa a malha no chão (y = 0), centrada em X e com a face da frente em z = 0, e arredonda a 0,1 mm. */
function finishMesh(file: string, v: number[], f: number[]): MeshData {
  const b = meshBounds({ file, v, f });
  const cx = (b.min[0] + b.max[0]) / 2, cz = b.max[2], y0 = b.min[1];
  for (let i = 0; i < v.length; i += 3) { v[i] -= cx; v[i + 1] -= y0; v[i + 2] -= cz; }
  return { file, v: v.map((x) => Math.round(x * 1e4) / 1e4), f };
}

/** Malha a partir de vértices (x,y,z) e índices de triângulos (sem índices, cada três vértices são um triângulo). */
export function meshFromTriangles(file: string, positions: ArrayLike<number>, index: ArrayLike<number> | null, unit = 1): MeshData {
  const nv = Math.floor(positions.length / 3), v: number[] = [], f: number[] = [];
  for (let i = 0; i < nv * 3; i++) v.push((positions[i] || 0) * unit);
  const n = index ? index.length : nv;
  for (let i = 0; i + 2 < n; i += 3) {
    const a = index ? index[i] : i, b = index ? index[i + 1] : i + 1, c = index ? index[i + 2] : i + 2;
    if ([a, b, c].some((k) => !Number.isInteger(k) || k < 0 || k >= nv)) continue;
    if (f.length / 3 + 1 > MAX_TRIANGLES) throw new Error(`O modelo tem mais de ${MAX_TRIANGLES.toLocaleString('pt-PT')} triângulos; simplifica-o antes de importar.`);
    f.push(a, b, c);
  }
  if (!f.length) throw new Error('O ficheiro não tem triângulos.');
  return finishMesh(file, v, f);
}

export type ModelFormat = 'obj' | 'gltf' | 'fbx' | 'stl' | 'ply' | 'dae';
/** Formato de um ficheiro 3D pela extensão; null se não for um dos suportados. */
export function modelFormat(name: string): ModelFormat | null {
  const e = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase();
  return e === 'glb' || e === 'gltf' ? 'gltf' : e === 'obj' || e === 'fbx' || e === 'stl' || e === 'ply' || e === 'dae' ? e : null;
}

export function meshBounds(m: MeshData): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  const used = new Set(m.f);
  for (const i of used) for (let k = 0; k < 3; k++) {
    const x = m.v[i * 3 + k];
    if (x < min[k]) min[k] = x;
    if (x > max[k]) max[k] = x;
  }
  if (!used.size) return { min: [0, 0, 0], max: [0, 0, 0] };
  return { min, max };
}

export function meshArea(m: MeshData, scale = 1): number {
  let a = 0;
  for (let t = 0; t < m.f.length; t += 3) a += triArea(m, t);
  return a * scale * scale;
}

function triArea(m: MeshData, t: number): number {
  const [a, b, c] = [m.f[t] * 3, m.f[t + 1] * 3, m.f[t + 2] * 3], V = m.v;
  const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2];
  const wx = V[c] - V[a], wy = V[c + 1] - V[a + 1], wz = V[c + 2] - V[a + 2];
  return Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
}

/** Centro, normal e área de cada triângulo (espaço local, sem escala). */
export function triangles(m: MeshData): { c: Vec3; n: Vec3; a: number }[] {
  const out: { c: Vec3; n: Vec3; a: number }[] = [], V = m.v;
  for (let t = 0; t < m.f.length; t += 3) {
    const a = m.f[t] * 3, b = m.f[t + 1] * 3, c = m.f[t + 2] * 3;
    const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2];
    const wx = V[c] - V[a], wy = V[c + 1] - V[a + 1], wz = V[c + 2] - V[a + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, l = Math.hypot(nx, ny, nz);
    out.push({
      c: [(V[a] + V[b] + V[c]) / 3, (V[a + 1] + V[b + 1] + V[c + 1]) / 3, (V[a + 2] + V[b + 2] + V[c + 2]) / 3],
      n: l > 0 ? [nx / l, ny / l, nz / l] : [0, 0, 1],
      a: l / 2,
    });
  }
  return out;
}

/**
 * Pontos de amostragem para o mapa de luz: os triângulos grandes são divididos numa grelha
 * baricêntrica (k² sub-triângulos) para que cada amostra cubra no máximo ~`step` metros.
 */
export function samples(m: MeshData, scale = 1, step = 0.3, cap = 60_000): { c: Vec3; n: Vec3; a: number }[] {
  const tris = triangles(m), V = m.v;
  const edgeMax = (t: number) => {
    const p = [m.f[t * 3] * 3, m.f[t * 3 + 1] * 3, m.f[t * 3 + 2] * 3];
    let e = 0;
    for (let i = 0; i < 3; i++) {
      const a = p[i], b = p[(i + 1) % 3];
      e = Math.max(e, Math.hypot(V[a] - V[b], V[a + 1] - V[b + 1], V[a + 2] - V[b + 2]));
    }
    return e * scale;
  };
  let s = step, ks: number[] = [];
  for (let pass = 0; pass < 8; pass++) {
    ks = tris.map((_, t) => Math.max(1, Math.min(32, Math.ceil(edgeMax(t) / s))));
    if (ks.reduce((a, k) => a + k * k, 0) <= cap) break;
    s *= 1.6;
  }
  const out: { c: Vec3; n: Vec3; a: number }[] = [];
  tris.forEach((tri, t) => {
    const k = ks[t];
    if (k === 1) { out.push(tri); return; }
    const A = m.f[t * 3] * 3, B = m.f[t * 3 + 1] * 3, C = m.f[t * 3 + 2] * 3;
    const at = (i: number, j: number): Vec3 => {
      const u = i / k, w = j / k, v0 = 1 - u - w;
      return [V[A] * v0 + V[B] * u + V[C] * w, V[A + 1] * v0 + V[B + 1] * u + V[C + 1] * w, V[A + 2] * v0 + V[B + 2] * u + V[C + 2] * w];
    };
    const a = tri.a / (k * k);
    const cen = (p: Vec3, q: Vec3, r: Vec3): Vec3 => [(p[0] + q[0] + r[0]) / 3, (p[1] + q[1] + r[1]) / 3, (p[2] + q[2] + r[2]) / 3];
    for (let i = 0; i < k; i++)
      for (let j = 0; j < k - i; j++) {
        out.push({ c: cen(at(i, j), at(i + 1, j), at(i, j + 1)), n: tri.n, a });
        if (j < k - i - 1) out.push({ c: cen(at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)), n: tri.n, a });
      }
  });
  return out;
}

// ── BVH ───────────────────────────────────────────────────────────────────
interface Node { min: Vec3; max: Vec3; l?: Node; r?: Node; tris?: number[] }
const cache = new WeakMap<MeshData, Node>();

function build(m: MeshData, ids: number[], cent: Float64Array, depth: number): Node {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const t of ids) for (let j = 0; j < 3; j++) {
    const i = m.f[t * 3 + j] * 3;
    for (let k = 0; k < 3; k++) { const x = m.v[i + k]; if (x < min[k]) min[k] = x; if (x > max[k]) max[k] = x; }
  }
  if (ids.length <= 8 || depth > 40) return { min, max, tris: ids };
  const ext = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const ax = ext[0] >= ext[1] && ext[0] >= ext[2] ? 0 : ext[1] >= ext[2] ? 1 : 2;
  ids.sort((a, b) => cent[a * 3 + ax] - cent[b * 3 + ax]);
  const mid = ids.length >> 1;
  return { min, max, l: build(m, ids.slice(0, mid), cent, depth + 1), r: build(m, ids.slice(mid), cent, depth + 1) };
}

function bvh(m: MeshData): Node {
  let root = cache.get(m);
  if (!root) {
    const n = m.f.length / 3, cent = new Float64Array(n * 3);
    for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++)
      cent[t * 3 + k] = (m.v[m.f[t * 3] * 3 + k] + m.v[m.f[t * 3 + 1] * 3 + k] + m.v[m.f[t * 3 + 2] * 3 + k]) / 3;
    root = build(m, [...Array(n).keys()], cent, 0);
    cache.set(m, root);
  }
  return root;
}

function boxHit(n: Node, o: Vec3, inv: Vec3, tMax: number): boolean {
  let t0 = 0, t1 = tMax;
  for (let k = 0; k < 3; k++) {
    let a = (n.min[k] - o[k]) * inv[k], b = (n.max[k] - o[k]) * inv[k];
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 > t1) return false;
  }
  return true;
}

/** Interseção mais próxima do raio (espaço local da malha). Devolve t e a normal geométrica do triângulo. */
export function intersectMesh(m: MeshData, o: Vec3, d: Vec3): { t: number; n: Vec3 } | null {
  const root = bvh(m), V = m.v;
  const inv: Vec3 = [1 / d[0], 1 / d[1], 1 / d[2]];
  let best = Infinity, bn: Vec3 = [0, 0, 1];
  const stack: Node[] = [root];
  while (stack.length) {
    const n = stack.pop()!;
    if (!boxHit(n, o, inv, best)) continue;
    if (!n.tris) { stack.push(n.l!, n.r!); continue; }
    for (const t of n.tris) {
      const a = m.f[t * 3] * 3, b = m.f[t * 3 + 1] * 3, c = m.f[t * 3 + 2] * 3;
      const e1x = V[b] - V[a], e1y = V[b + 1] - V[a + 1], e1z = V[b + 2] - V[a + 2];
      const e2x = V[c] - V[a], e2y = V[c + 1] - V[a + 1], e2z = V[c + 2] - V[a + 2];
      const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const id = 1 / det;
      const sx = o[0] - V[a], sy = o[1] - V[a + 1], sz = o[2] - V[a + 2];
      const u = (sx * px + sy * py + sz * pz) * id;
      if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
      const w = (d[0] * qx + d[1] * qy + d[2] * qz) * id;
      if (w < 0 || u + w > 1) continue;
      const tt = (e2x * qx + e2y * qy + e2z * qz) * id;
      if (tt > 1e-6 && tt < best) {
        best = tt;
        const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x, l = Math.hypot(nx, ny, nz) || 1;
        bn = [nx / l, ny / l, nz / l];
      }
    }
  }
  return best < Infinity ? { t: best, n: bn } : null;
}
