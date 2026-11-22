// Peças de truss Prolyte das séries quadradas 30V (X30V, H30V) e 40V (H40V): cantos fixos, box corners e bases.
// Cada peça tem portas (ponto e direção de saída) por onde encaixa noutras; as truss retas têm uma porta em cada ponta.
// Códigos do catálogo Prolyte; pesos de fichas e revendedores (os marcados `est` são estimados): confirmar antes de montar.
import { Vec3, add, dist, dot, mulMV, norm, rotYXZ, scale, sub } from './math';
import type { TrussItem, TrussPartItem } from './model';
import { newId } from './model';
import { trussWorld } from './truss';

export type Series = '30V' | '40V';

/** Medidas por série (m): por fora do perfil, do centro do nó de um canto à porta, passo dos comprimentos e altura da porta da base. */
export const SERIES: Record<Series, { outer: number; reach: number; step: number; baseTop: number; plate: number }> = {
  '30V': { outer: 0.287, reach: 0.3565, step: 0.25, baseTop: 0.045, plate: 0.317 },
  '40V': { outer: 0.39, reach: 0.405, step: 0.5, baseTop: 0.045, plate: 0.43 },
};

const TRUSS_SERIES: Record<string, Series> = { 'prolyte-h30v': '30V', 'prolyte-x30v': '30V', 'prolyte-h40v': '40V' };
/** Série de peças de um tipo de truss; null se não tem cantos nesta base de dados (triangulares, Global Truss). */
export const seriesOf = (trussModel: string): Series | null => TRUSS_SERIES[trussModel] ?? null;

export interface Port { p: Vec3; dir: Vec3 }
export type PieceKind = 'truss' | 'corner' | 'box' | 'base';
export interface WorldPort extends Port { owner: string; index: number; series: Series | null; kind: PieceKind }

export interface TrussPartType {
  id: string;
  series: Series;
  /** Código do catálogo Prolyte. */
  code: string;
  name: string;
  kind: 'corner' | 'box' | 'base';
  kg: number;
  /** Peso estimado (sem ficha do fabricante). */
  est?: boolean;
  /** Lado da chapa (m), nas bases maiores do que a base normal da série. */
  plate?: number;
  ports: Port[];
}

const X: Vec3 = [1, 0, 0], NX: Vec3 = [-1, 0, 0], Y: Vec3 = [0, 1, 0], NY: Vec3 = [0, -1, 0], Z: Vec3 = [0, 0, 1], NZ: Vec3 = [0, 0, -1];

function parts(series: Series, prefix: string, kg: { c003: number; c012: number; c016: number; c017: number; c020: number; box: number; base: number }): TrussPartType[] {
  const s = SERIES[series], tag = series.toLowerCase();
  const arm = (...dirs: Vec3[]): Port[] => dirs.map((dir) => ({ p: scale(dir, s.reach), dir }));
  return [
    { id: `c003-${tag}`, series, code: `${prefix}-C003`, name: 'Canto de 2 vias, 90°', kind: 'corner', kg: kg.c003, ports: arm(X, Z) },
    { id: `c012-${tag}`, series, code: `${prefix}-C012`, name: 'Canto de 3 vias', kind: 'corner', kg: kg.c012, est: true, ports: arm(X, Z, NY) },
    { id: `c017-${tag}`, series, code: `${prefix}-C017`, name: 'T de 3 vias', kind: 'corner', kg: kg.c017, est: true, ports: arm(X, NX, Z) },
    { id: `c016-${tag}`, series, code: `${prefix}-C016`, name: 'Cruz de 4 vias', kind: 'corner', kg: kg.c016, est: true, ports: arm(X, NX, Z, NZ) },
    { id: `c020-${tag}`, series, code: `${prefix}-C020`, name: 'Canto de 4 vias (T com descida)', kind: 'corner', kg: kg.c020, est: true, ports: arm(X, NX, Z, NY) },
    { id: `box-${tag}`, series, code: `BOX-${series}`, name: 'Box corner', kind: 'box', kg: kg.box, ports: arm(X, NX, Y, NY, Z, NZ) },
    { id: `base-${tag}`, series, code: `BASE ${series}`, name: 'Base de chão', kind: 'base', kg: kg.base, ports: [{ p: [0, s.baseTop, 0], dir: Y }] },
    // Bases de chão em aço, de 70 e 100 cm. Peso estimado pelo volume da chapa do modelo 3D (20 mm de aço): confirmar.
    { id: `base70-${tag}`, series, code: 'BASE-70CM', name: 'Base de chão em aço 70 × 70 cm', kind: 'base', kg: 77, est: true, plate: 0.7, ports: [{ p: [0, s.baseTop, 0], dir: Y }] },
    { id: `base100-${tag}`, series, code: 'BASE-100CM', name: 'Base de chão em aço 100 × 100 cm', kind: 'base', kg: 157, est: true, plate: 1, ports: [{ p: [0, s.baseTop, 0], dir: Y }] },
  ];
}

export const TRUSS_PARTS: TrussPartType[] = [
  // Cantos X30V e H30V partilham a geometria; o código mostra-se como X/H30V.
  ...parts('30V', 'X/H30V', { c003: 5.1, c012: 7.0, c016: 9.5, c017: 9.0, c020: 10.7, box: 9.9, base: 1.86 }),
  ...parts('40V', 'H40V', { c003: 6.6, c012: 9.1, c016: 12.3, c017: 11.6, c020: 13.8, box: 11.5, base: 2.82 }),
];

export const trussPart = (id: string): TrussPartType => TRUSS_PARTS.find((p) => p.id === id) ?? TRUSS_PARTS[0];
export const partsOfSeries = (series: Series): TrussPartType[] => TRUSS_PARTS.filter((p) => p.series === series);

/** Peso de um box corner com `ways` vias montadas (tabela Prolyte; 1 via interpolada). */
export function boxKg(series: Series, ways: number): number {
  const t = series === '30V' ? [9.9, 11.0, 12.2, 13.5, 14.8, 16.1, 17.4] : [11.5, 12.8, 14.1, 15.4, 16.7, 18.0, 19.3];
  return t[Math.min(6, Math.max(0, Math.round(ways)))];
}

export type Piece = TrussItem | TrussPartItem;

/** Portas de uma peça em coordenadas do mundo. */
export function piecePorts(it: Piece): WorldPort[] {
  if (it.type === 'truss') {
    const series = seriesOf(it.model), a = trussWorld(it, -it.length / 2), b = trussWorld(it, it.length / 2);
    return [
      { p: a.p, dir: scale(norm(a.tan), -1), owner: it.id, index: 0, series, kind: 'truss' },
      { p: b.p, dir: norm(b.tan), owner: it.id, index: 1, series, kind: 'truss' },
    ];
  }
  const type = trussPart(it.part), M = rotYXZ(it.rot[0], it.rot[1], it.rot[2]);
  return type.ports.map((pt, index) => ({ p: add(it.pos, mulMV(M, pt.p)), dir: mulMV(M, pt.dir), owner: it.id, index, series: type.series, kind: type.kind }));
}

const sameSeries = (a: WorldPort, b: WorldPort): boolean => a.series !== null && a.series === b.series;

/**
 * Encaixe ao arrastar: se uma porta de `moving` está a menos de `tol` de uma porta de `others` da mesma série
 * e virada em sentido contrário (até `angDeg`), devolve a translação que as faz coincidir.
 */
export function portSnap(moving: WorldPort[], others: WorldPort[], tol = 0.15, angDeg = 10): Vec3 | null {
  const minDot = -Math.cos((angDeg * Math.PI) / 180);
  let best: { d: number; delta: Vec3 } | null = null;
  for (const m of moving) for (const o of others) {
    if (o.owner === m.owner || !sameSeries(m, o) || dot(m.dir, o.dir) > minDot) continue;
    const d = dist(m.p, o.p);
    if (d <= tol && (!best || d < best.d)) best = { d, delta: sub(o.p, m.p) };
  }
  return best ? best.delta : null;
}

export interface Joint {
  a: WorldPort;
  b: WorldPort;
  /** Séries diferentes na mesma junta. */
  mixed: boolean;
  /** Um dos lados é base ou box corner: os meios acopladores já vêm montados, só leva cavilhas e freios. */
  half: boolean;
}

/** Juntas: portas de peças diferentes a 5 mm ou menos, viradas em sentidos opostos. Cada porta entra numa só junta. */
export function findJoints(pieces: Piece[]): Joint[] {
  const ports = pieces.flatMap(piecePorts), used = new Set<number>(), out: Joint[] = [];
  for (let i = 0; i < ports.length; i++) {
    if (used.has(i)) continue;
    for (let j = i + 1; j < ports.length; j++) {
      const a = ports[i], b = ports[j];
      if (used.has(j) || a.owner === b.owner || dist(a.p, b.p) > 0.005 || dot(a.dir, b.dir) > -0.98) continue;
      used.add(i); used.add(j);
      out.push({ a, b, mixed: a.series !== b.series, half: [a.kind, b.kind].some((k) => k === 'base' || k === 'box') });
      break;
    }
  }
  return out;
}

/** Portas livres (sem junta) de uma peça dentro de um conjunto. */
export function freePorts(piece: Piece, all: Piece[]): WorldPort[] {
  const taken = new Set(findJoints(all).flatMap((j) => [j.a, j.b]).filter((p) => p.owner === piece.id).map((p) => p.index));
  return piecePorts(piece).filter((p) => !taken.has(p.index));
}

const QUARTER = [0, 90, -90, 180];

/**
 * Rotação [yaw, pitch, roll] que põe a porta `k` de uma peça virada para `target` (vetor unitário).
 * Entre as soluções, prefere a que deixa a porta de descida (−Y local) virada para baixo e mais portas na horizontal.
 */
export function orientPort(type: TrussPartType, k: number, target: Vec3): { rot: Vec3; score: number } | null {
  let best: { rot: Vec3; score: number } | null = null;
  const down = type.ports.findIndex((p) => p.dir[1] < -0.5);
  for (const pitch of QUARTER) for (const roll of QUARTER) {
    const v = mulMV(rotYXZ(0, pitch, roll), type.ports[k].dir);
    const vertical = Math.abs(v[1]) > 0.99, tVertical = Math.abs(target[1]) > 0.99;
    let yaws: number[];
    if (vertical !== tVertical) continue;
    if (vertical) { if (v[1] * target[1] < 0) continue; yaws = QUARTER; }
    else {
      // Ry(yaw) leva v (horizontal) para target: ângulo de v a target em torno de Y.
      const a = Math.atan2(-target[2], target[0]) - Math.atan2(-v[2], v[0]);
      yaws = [(a * 180) / Math.PI];
    }
    for (const yaw of yaws) {
      const M = rotYXZ(yaw, pitch, roll);
      if (dot(mulMV(M, type.ports[k].dir), target) < 0.999) continue;
      const dirs = type.ports.map((p) => mulMV(M, p.dir));
      const score = dirs.filter((d) => Math.abs(d[1]) < 0.01).length + (down >= 0 && dirs[down][1] < -0.99 ? 3 : 0) - (yaw === 0 ? 0 : 0.01);
      if (!best || score > best.score + 1e-9) best = { rot: [yaw, pitch, roll], score };
    }
  }
  return best;
}

/** Rotação de um troço reto para o eixo local X apontar para `dir`. */
export function trussRotFor(dir: Vec3): Vec3 {
  const d = norm(dir), horiz = Math.hypot(d[0], d[2]);
  const yaw = horiz > 1e-6 ? (Math.atan2(-d[2], d[0]) * 180) / Math.PI : 0;
  return [yaw, 0, (Math.asin(Math.max(-1, Math.min(1, d[1]))) * 180) / Math.PI];
}

/**
 * Peça nova já encaixada numa porta: um troço reto do `model` com `length`, ou uma parte do catálogo.
 * Devolve null se a parte não tem nenhuma porta que se possa virar para essa porta.
 */
export function attachAt(port: WorldPort, what: { length: number; model: string } | { part: string }, name: string): Piece | null {
  if ('length' in what) {
    const rot = trussRotFor(port.dir);
    return { id: newId('t'), type: 'truss', name, model: what.model, length: what.length, radius: 0, pos: add(port.p, scale(norm(port.dir), what.length / 2)), rot };
  }
  const type = trussPart(what.part), target = scale(norm(port.dir), -1);
  let best: { k: number; rot: Vec3; score: number } | null = null;
  type.ports.forEach((_, k) => {
    const o = orientPort(type, k, target);
    if (o && (!best || o.score > best.score + 1e-9)) best = { k, ...o };
  });
  if (!best) return null;
  const b = best as { k: number; rot: Vec3 };
  const M = rotYXZ(b.rot[0], b.rot[1], b.rot[2]);
  return { id: newId('tp'), type: 'trusspart', name, part: type.id, pos: sub(port.p, mulMV(M, type.ports[b.k].p)), rot: b.rot };
}
