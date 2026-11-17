// Truss: catálogo (Prolyte, Global Truss), geometria reta ou curva, divisão em segmentos e lista de material.
// Medidas e pesos indicativos de catálogos de revendedores: confirmar no catálogo do fabricante antes de montar.
import { Vec3, add, dist, dot, mulMV, norm, rotYXZ, sub } from './math';
import type { Project, ProjectorItem, TrussItem } from './model';

export interface TrussType {
  id: string;
  brand: string;
  model: string;
  profile: 'square' | 'triangle';
  /** Distância entre os eixos dos tubos principais (m). */
  size: number;
  /** Diâmetro dos tubos principais (m). */
  tube: number;
  /** Peso aproximado por metro (kg/m). */
  kgPerM: number;
  /** Comprimentos de segmento retos disponíveis (m), do maior para o menor. */
  segments: number[];
}

export const TRUSS_NOTE = 'Medidas e pesos indicativos (revendedores): confirma no catálogo do fabricante e as cargas com um rigger.';

export const TRUSS_TYPES: TrussType[] = [
  { id: 'prolyte-h30v', brand: 'Prolyte', model: 'H30V', profile: 'square', size: 0.29, tube: 0.048, kgPerM: 5.3, segments: [4, 3, 2.5, 2, 1.5, 1, 0.5, 0.25] },
  { id: 'prolyte-x30d', brand: 'Prolyte', model: 'X30D', profile: 'triangle', size: 0.29, tube: 0.048, kgPerM: 3.6, segments: [4, 3, 2.5, 2, 1.5, 1, 0.5, 0.25] },
  { id: 'prolyte-h40v', brand: 'Prolyte', model: 'H40V', profile: 'square', size: 0.389, tube: 0.051, kgPerM: 7.2, segments: [4, 3, 2.5, 2, 1.5, 1, 0.5] },
  { id: 'globaltruss-f34', brand: 'Global Truss', model: 'F34', profile: 'square', size: 0.29, tube: 0.05, kgPerM: 4.6, segments: [4, 3.5, 3, 2.5, 2, 1.5, 1, 0.5] },
  { id: 'globaltruss-f33', brand: 'Global Truss', model: 'F33', profile: 'triangle', size: 0.29, tube: 0.05, kgPerM: 3.6, segments: [4, 3.5, 3, 2.5, 2, 1.5, 1, 0.5] },
];

export const trussType = (id: string): TrussType => TRUSS_TYPES.find((t) => t.id === id) ?? TRUSS_TYPES[0];

/** Ângulo do arco (graus) de uma truss curva; 0 se reta. */
export const trussArcDeg = (t: TrussItem): number => (t.radius ? (t.length / Math.abs(t.radius)) * (180 / Math.PI) : 0);

/** Ponto e tangente no eixo local, s ∈ [−L/2, L/2] ao longo do comprimento. */
export function trussLocal(t: TrussItem, s: number): { p: Vec3; tan: Vec3 } {
  if (!t.radius) return { p: [s, 0, 0], tan: [1, 0, 0] };
  const R = t.radius, th = s / R;
  // Igual ao cilindro: centro da curva em (0, 0, R).
  return { p: [R * Math.sin(th), 0, R * (1 - Math.cos(th))], tan: [Math.cos(th), 0, Math.sin(th)] };
}

export function trussWorld(t: TrussItem, s: number): { p: Vec3; tan: Vec3 } {
  const M = rotYXZ(t.rot[0], t.rot[1], t.rot[2]);
  const l = trussLocal(t, s);
  return { p: add(t.pos, mulMV(M, l.p)), tan: mulMV(M, l.tan) };
}

/** Pontos do eixo da truss (para desenhar). */
export function trussPath(t: TrussItem, n = t.radius ? 48 : 1): Vec3[] {
  return Array.from({ length: n + 1 }, (_, i) => trussWorld(t, -t.length / 2 + (t.length * i) / n).p);
}

/** Posição dos tubos principais no perfil: (lateral, vertical), em metros. */
export function chordOffsets(type: TrussType): [number, number][] {
  const a = type.size / 2;
  if (type.profile === 'triangle') { const h = (type.size * Math.sqrt(3)) / 2; return [[0, (2 * h) / 3], [-a, -h / 3], [a, -h / 3]]; }
  return [[-a, -a], [a, -a], [a, a], [-a, a]];
}

/** Divide o comprimento nos segmentos de catálogo (maiores primeiro; o resto arredonda para o menor). */
export function trussSegments(type: TrussType, length: number): { len: number; qty: number }[] {
  const out = new Map<number, number>();
  let rest = Math.max(0, length);
  const smallest = type.segments[type.segments.length - 1];
  for (const L of type.segments) while (rest >= L - 1e-6) { out.set(L, (out.get(L) ?? 0) + 1); rest -= L; }
  if (rest > 1e-3) out.set(smallest, (out.get(smallest) ?? 0) + 1);
  return [...out].map(([len, qty]) => ({ len, qty })).sort((a, b) => b.len - a.len);
}

export interface TrussResult {
  id: string;
  name: string;
  type: TrussType;
  length: number;
  radius: number;
  /** Comprimento montado com os segmentos de catálogo. */
  built: number;
  arcDeg: number;
  segments: { len: number; qty: number }[];
  weightKg: number;
  /** Projetores pendurados (a menos de 0,8 m do eixo). */
  projectors: string[];
  loadKg: number;
  warnings: string[];
}

/** Distância de um ponto ao eixo da truss e o parâmetro s do ponto mais perto. */
export function nearestOnTruss(t: TrussItem, p: Vec3): { d: number; s: number } {
  const n = t.radius ? 96 : 1;
  let best = { d: Infinity, s: 0 };
  for (let i = 0; i < n; i++) {
    const s0 = -t.length / 2 + (t.length * i) / n, s1 = s0 + t.length / n;
    const a = trussWorld(t, s0).p, b = trussWorld(t, s1).p, ab = sub(b, a), L2 = dot(ab, ab);
    const k = L2 > 0 ? Math.min(1, Math.max(0, dot(sub(p, a), ab) / L2)) : 0;
    const q = add(a, [ab[0] * k, ab[1] * k, ab[2] * k]);
    const d = dist(p, q);
    if (d < best.d) best = { d, s: s0 + (s1 - s0) * k };
  }
  return best;
}

export const MOUNT_RANGE = 0.8;

export function projectorsOnTruss(project: Project, t: TrussItem): { item: ProjectorItem; s: number }[] {
  return project.items
    .filter((i): i is ProjectorItem => i.type === 'projector')
    .map((item) => ({ item, ...nearestOnTruss(t, item.pos) }))
    .filter((x) => x.d <= MOUNT_RANGE)
    .map(({ item, s }) => ({ item, s }));
}

export function analyzeTruss(t: TrussItem, project: Project, projectorKg: (p: ProjectorItem) => number): TrussResult {
  const type = trussType(t.model);
  const segments = trussSegments(type, t.length);
  const built = segments.reduce((a, s) => a + s.len * s.qty, 0);
  const on = projectorsOnTruss(project, t);
  const warnings: string[] = [];
  if (built - t.length > 0.01) warnings.push(`Com segmentos de catálogo a truss fica com ${built.toFixed(2)} m (pedido ${t.length.toFixed(2)} m).`);
  if (t.radius && Math.abs(t.radius) < 1) warnings.push('Raio de curva muito pequeno para truss: confirma com o fabricante.');
  return {
    id: t.id, name: t.name, type, length: t.length, radius: t.radius, built, arcDeg: trussArcDeg(t), segments,
    weightKg: type.kgPerM * built,
    projectors: on.map((x) => x.item.name),
    loadKg: on.reduce((a, x) => a + projectorKg(x.item), 0),
    warnings,
  };
}

/** Direção horizontal perpendicular ao eixo no ponto s (para onde os projetores olham por omissão: −Z local). */
export function trussFront(t: TrussItem, s: number): Vec3 {
  const { tan } = trussWorld(t, s);
  return norm([tan[2], 0, -tan[0]]);
}
