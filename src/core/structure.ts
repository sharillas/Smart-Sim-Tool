// Estruturas de truss paramétricas: box de 4 pernas e pórtico de 2 pernas.
// Uma estrutura gera peças (troços retos e partes do catálogo); o 3D, o material, os pesos e o desenho tratam peças.
// Nada aqui verifica cargas admissíveis nem estabilidade: isso é com o catálogo do fabricante e um rigger.
import { Vec3, add, dot, mulMV, rotYXZ } from './math';
import type { Item, Project, StructureItem, TrussItem, TrussPartItem } from './model';
import { newId } from './model';
import { Piece, SERIES, Series, TRUSS_PARTS, TrussPartType, orientPort, seriesOf, trussPart } from './trussparts';

export interface StructureDims {
  /** Série de peças usada (a do modelo, ou 30V se o modelo não tem peças). */
  series: Series;
  /** Medidas reais por fora, com comprimentos de catálogo. */
  width: number;
  depth: number;
  height: number;
  /** Altura livre por baixo das vigas. */
  clearHeight: number;
  /** Vão livre entre pernas, à largura e à profundidade. */
  spanW: number;
  spanD: number;
  /** Comprimento dos troços: vigas à largura, vigas à profundidade e pernas. */
  beamW: number;
  beamD: number;
  leg: number;
  /** As medidas pedidas não se montam com comprimentos de catálogo e foram ajustadas. */
  adjusted: boolean;
}

const num = (x: number, fallback: number): number => (Number.isFinite(x) ? x : fallback);

export function structureDims(s: StructureItem): StructureDims {
  const series = seriesOf(s.model) ?? '30V', k = SERIES[series];
  const q = (x: number): number => Math.max(k.step, Math.round(num(x, k.step) / k.step) * k.step);
  const baseTop = s.base ? k.baseTop : 0;
  const beamW = q(s.width - k.outer - 2 * k.reach);
  const beamD = s.kind === 'box4' ? q(s.depth - k.outer - 2 * k.reach) : 0;
  const leg = q(s.height - k.outer / 2 - k.reach - baseTop);
  const width = beamW + 2 * k.reach + k.outer;
  const depth = s.kind === 'box4' ? beamD + 2 * k.reach + k.outer : k.outer;
  const height = leg + baseTop + k.reach + k.outer / 2;
  const off = (a: number, b: number): boolean => Math.abs(a - num(b, NaN)) > 0.005 || !Number.isFinite(b);
  return {
    series, width, depth, height, beamW, beamD, leg,
    clearHeight: height - k.outer,
    spanW: width - 2 * k.outer,
    spanD: s.kind === 'box4' ? depth - 2 * k.outer : 0,
    adjusted: off(width, s.width) || off(height, s.height) || (s.kind === 'box4' && off(depth, s.depth)),
  };
}

/** Rotação de uma parte para que as suas portas apontem exatamente para `need` (direções alinhadas com os eixos). */
function rotFor(type: TrussPartType, need: Vec3[]): Vec3 {
  for (let k = 0; k < type.ports.length; k++) for (const target of need) {
    const o = orientPort(type, k, target);
    if (!o) continue;
    const M = rotYXZ(o.rot[0], o.rot[1], o.rot[2]);
    const dirs = type.ports.map((p) => mulMV(M, p.dir));
    if (need.every((n) => dirs.some((d) => dot(d, n) > 0.999)) && dirs.every((d) => need.some((n) => dot(d, n) > 0.999))) return o.rot;
  }
  // Não há orientação exata: procura entre as 64 rotações de quarto de volta.
  for (const yaw of [0, 90, 180, 270]) for (const pitch of [0, 90, -90, 180]) for (const roll of [0, 90, -90, 180]) {
    const M = rotYXZ(yaw, pitch, roll), dirs = type.ports.map((p) => mulMV(M, p.dir));
    if (need.every((n) => dirs.some((d) => dot(d, n) > 0.999)) && dirs.length === need.length) return [yaw, pitch, roll];
  }
  return [0, 0, 0];
}

/** Peças com a estrutura na origem e sem rotação. Ids estáveis derivados do id da estrutura. */
export function structureLocalPieces(s: StructureItem): Piece[] {
  const d = structureDims(s), k = SERIES[d.series], tag = d.series.toLowerCase();
  // Modelo sem peças nesta base de dados: usa-se a H da série.
  const model = seriesOf(s.model) ? s.model : 'prolyte-h30v';
  const baseTop = s.base ? k.baseTop : 0;
  const hx = d.beamW / 2 + k.reach, hz = s.kind === 'box4' ? d.beamD / 2 + k.reach : 0, hy = d.height - k.outer / 2;
  const out: Piece[] = [];
  const truss = (key: string, name: string, length: number, pos: Vec3, rot: Vec3): void => {
    out.push({ id: `${s.id}:${key}`, type: 'truss', name: `${s.name} · ${name}`, model, length, radius: 0, pos, rot });
  };
  const part = (key: string, name: string, id: string, pos: Vec3, rot: Vec3): void => {
    out.push({ id: `${s.id}:${key}`, type: 'trusspart', name: `${s.name} · ${name}`, part: id, pos, rot });
  };
  // Base escolhida, se existir e for uma base desta série; senão a base normal.
  const chosen = s.basePart ? TRUSS_PARTS.find((p) => p.id === s.basePart && p.kind === 'base' && p.series === d.series) : undefined;
  const basePart = chosen?.id ?? `base-${tag}`;
  const cornerPart = trussPart(s.corner === 'box' ? `box-${tag}` : s.kind === 'box4' ? `c012-${tag}` : `c003-${tag}`);
  const nodes: [number, number][] = s.kind === 'box4' ? [[-1, 1], [1, 1], [1, -1], [-1, -1]] : [[-1, 0], [1, 0]];
  nodes.forEach(([sx, sz], i) => {
    const x = sx * hx, z = sz * hz, n = i + 1;
    truss(`perna-${n}`, `Perna ${n}`, d.leg, [x, baseTop + d.leg / 2, z], [0, 0, 90]);
    const need: Vec3[] = [[-sx, 0, 0], [0, -1, 0]];
    if (s.kind === 'box4') need.push([0, 0, -sz]);
    part(`canto-${n}`, `Canto ${n}`, cornerPart.id, [x, hy, z], cornerPart.kind === 'box' ? [0, 0, 0] : rotFor(cornerPart, need));
    if (s.base) part(`base-${n}`, `Base ${n}`, basePart, [x, 0, z], [0, 0, 0]);
  });
  if (s.kind === 'box4') {
    truss('viga-f', 'Viga frente', d.beamW, [0, hy, hz], [0, 0, 0]);
    truss('viga-t', 'Viga trás', d.beamW, [0, hy, -hz], [0, 0, 0]);
    truss('viga-e', 'Viga esquerda', d.beamD, [-hx, hy, 0], [90, 0, 0]);
    truss('viga-d', 'Viga direita', d.beamD, [hx, hy, 0], [90, 0, 0]);
  } else truss('viga-f', 'Viga', d.beamW, [0, hy, 0], [0, 0, 0]);
  return out;
}

/** Peças em coordenadas do mundo (posição e yaw da estrutura aplicados). */
export function structurePieces(s: StructureItem): Piece[] {
  const yaw = num(s.rot[0], 0), M = rotYXZ(yaw, 0, 0);
  return structureLocalPieces(s).map((p) => ({ ...p, pos: add(s.pos, mulMV(M, p.pos)), rot: [p.rot[0] + yaw, p.rot[1], p.rot[2]] as Vec3 }));
}

/** Converte a estrutura em peças soltas, com ids novos (as peças deixam de depender dela). */
export function explodeStructure(s: StructureItem): Piece[] {
  return structurePieces(s).map((p) => ({ ...p, id: newId(p.type === 'truss' ? 't' : 'tp') }));
}

const isStructure = (i: Item): i is StructureItem => i.type === 'structure';
const isPiece = (i: Item): i is TrussItem | TrussPartItem => i.type === 'truss' || i.type === 'trusspart';

/** Todas as peças de truss do projeto: as soltas mais as geradas pelas estruturas. */
export function allPieces(project: Project): Piece[] {
  return project.items.flatMap((i) => (isStructure(i) ? structurePieces(i) : isPiece(i) ? [i] : []));
}

/** Troços retos ou curvos de todo o projeto (soltos e de estruturas), para tudo o que trata truss. */
export function allTrusses(project: Project): TrussItem[] {
  return allPieces(project).filter((p): p is TrussItem => p.type === 'truss');
}
