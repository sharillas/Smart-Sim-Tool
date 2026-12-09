// Estrutura Prolights «OX» (OmegaPix 26BE / 39T e Unilumin Upad III, o mesmo chassis), com as medidas dos desenhos técnicos
// do fabricante (OXHGB01_2D.dwg, OXHGB02_2D.dwg e as fichas OXCJB / OXBS / OXBSC):
//  - OXHGB01 / OXHGB02: fly bar e ground bar de 1 ou 2 colunas (513 / 1013 mm, perfil 75 × 115 mm), com pés de disco Ø100.
//    No chão fica por baixo da 1.ª linha (a parede começa a ~163 mm do chão); suspensa, cada coluna tem o seu olhal.
//  - OXCJB: apoio traseiro horizontal de 1000 mm (perfil 50 × 73 mm, topo a 160 mm do chão), pés Ø100 a 284 e 880 mm da frente,
//    com a placa de 300 mm onde assenta o quadro vertical.
//  - OXBS21 / OXBS41: quadro vertical de 300 mm de fundo, tubos de 50 mm, com 1050 / 2050 mm de altura (empilham-se).
//  - OXBSC: ligador do quadro às braçadeiras «aliscaf» das costas do cabinet.
// Os pesos das ferragens NÃO vêm nos desenhos: são estimativas — confirma com a Prolights / Music & Lights.
import { isCurved } from './ledcurve';
import type { DbLed } from './db';
import type { LedWallItem } from './model';
import { ledColumns } from './led';

export const OX = {
  /** Barra OXHGB: largura (fundo), altura do perfil, pé de disco, comprimentos 1 / 2 colunas. */
  barW: 0.075,
  barH: 0.115,
  footH: 0.048,
  footD: 0.1,
  bar1: 0.513,
  bar2: 1.013,
  /** Pés das barras, a partir do centro (m). */
  feet1: [-0.175, 0.175],
  feet2: [-0.4245, -0.0745, 0.4255],
  /** Olhais de suspensão a partir do centro. */
  eyes1: [0],
  eyes2: [-0.25, 0.25],
  /** Apoio traseiro OXCJB. */
  cjbLen: 1.0,
  cjbW: 0.05,
  cjbH: 0.073,
  cjbTop: 0.16,
  cjbFeet: [0.284, 0.88],
  /** Placa do quadro: de 143 a 443 mm da frente do OXCJB. */
  plate0: 0.143,
  /** Quadros OXBS: fundo, tubo, alturas. */
  bsDepth: 0.3,
  bsTube: 0.05,
  bs21: 1.05,
  bs41: 2.05,
  /** Travessas dos quadros (a partir do fundo do quadro). */
  rungs21: [0.62],
  rungs41: [0.62, 1.12, 1.62],
  /** Apoio do pino do lastro, a partir da frente do OXCJB. */
  ballastAt: 0.94,
} as const;

/** A 1.ª linha fica em cima da ground bar. */
export const OX_BASE_H = OX.footH + OX.barH;

export const OX_HW = {
  bar1: { name: 'Prolights OXHGB01 — fly bar / ground bar 1 coluna (513 mm)', kg: 4.5 },
  bar2: { name: 'Prolights OXHGB02 — fly bar / ground bar 2 colunas (1013 mm)', kg: 8 },
  cjb: { name: 'Prolights OXCJB — apoio traseiro horizontal 1000 mm (pés Ø100)', kg: 6 },
  bs21: { name: 'Prolights OXBS21 — quadro vertical 2 em 1 (1050 mm)', kg: 5 },
  bs41: { name: 'Prolights OXBS41 — quadro vertical 4 em 1 (2050 mm)', kg: 9 },
  bsc: { name: 'Prolights OXBSC — ligador quadro–cabinet (braçadeira)', kg: 1.2 },
} as const;

export const OX_NOTE = 'Geometria das ferragens Prolights OXHGB / OXCJB / OXBS / OXBSC medida nos desenhos técnicos do fabricante; os pesos são estimativas (não vêm nos desenhos).';

export const isOx = (panel: DbLed | undefined): boolean => panel?.stack === 'prolights-ox';

/** Ponto de junta entre colunas (0 = borda esquerda, cols = borda direita), no plano do ledwall (x, z) e a sua orientação. */
export interface Joint { x: number; z: number; yawDeg: number }

export function columnJoints(w: LedWallItem, panel: DbLed): Joint[] {
  const cols = Math.max(1, Math.round(w.cols)), pw = panel.panel.w / 1000;
  const fr = ledColumns({ ...w, cols }, panel);
  const edge = (i: number, s: number) => {
    const a = (fr[i].yawDeg * Math.PI) / 180;
    return { x: fr[i].center[0] + (s * pw * Math.cos(a)) / 2, z: fr[i].center[2] - (s * pw * Math.sin(a)) / 2, yawDeg: fr[i].yawDeg };
  };
  const out: Joint[] = [edge(0, -1)];
  for (let k = 1; k < cols; k++) {
    const a = edge(k - 1, 1), b = edge(k, -1);
    out.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, yawDeg: (a.yawDeg + b.yawDeg) / 2 });
  }
  out.push(edge(cols - 1, 1));
  return out;
}

/** Posições (índices de junta, podem ser .5 = centro de coluna) dos apoios traseiros, a no máximo `spacingM` uns dos outros. */
export function supportJoints(cols: number, pw: number, spacingM: number): number[] {
  if (cols <= 1) return [0.5];
  const k0 = 1, k1 = cols - 1;
  if (k1 <= k0) return [k0];
  const step = Math.max(1, Math.floor(spacingM / pw + 1e-6));
  const n = Math.ceil((k1 - k0) / step - 1e-9);
  return Array.from({ length: n + 1 }, (_, i) => k0 + Math.round((i * (k1 - k0)) / n));
}

/** Quadros OXBS empilhados para chegar ao topo do ledwall (de baixo para cima). */
export function frameStack(heightM: number): (21 | 41)[] {
  const need = heightM - 0.147;
  const out: (21 | 41)[] = [];
  let left = need;
  while (left > OX.bs21 + 1e-6) { out.push(41); left -= OX.bs41; }
  if (left > 1e-6) out.push(21);
  return out.length ? out : [21];
}

export interface OxLayout {
  cols: number;
  rows: number;
  /** Barras OXHGB: { col0, n (1 ou 2 colunas) }. */
  bars: { col0: number; n: 1 | 2 }[];
  /** Apoios traseiros: índice de junta. */
  supports: number[];
  /** Quadros por apoio (de baixo para cima). */
  frames: (21 | 41)[];
  /** OXBSC por apoio (um por linha). */
  connectors: number;
  /** Altura do centro de cada linha (m): onde vai cada OXBSC. */
  rowMids: number[];
  /** Topo dos quadros acima do chão. */
  frameTop: number;
  depth: number;
}

export function oxLayout(w: LedWallItem, panel: DbLed, spacingM: number, rowEdges?: number[]): OxLayout {
  const cols = Math.max(1, Math.round(w.cols)), rows = Math.max(1, Math.round(w.rows));
  const pw = panel.panel.w / 1000;
  const edges = rowEdges && rowEdges.length > 1 ? rowEdges : Array.from({ length: rows + 1 }, (_, i) => i * (panel.panel.h / 1000));
  const H = edges[edges.length - 1];
  // Ledwalls curvas: uma barra por coluna (a OXHGB02 é reta).
  const curved = isCurved(w);
  const bars: OxLayout['bars'] = [];
  for (let c = 0; c < cols;) {
    const n: 1 | 2 = !curved && c + 1 < cols ? 2 : 1;
    bars.push({ col0: c, n });
    c += n;
  }
  const frames = frameStack(H);
  const frameTop = OX.cjbTop + frames.reduce((a, f) => a + (f === 41 ? OX.bs41 : OX.bs21), 0);
  return { cols, rows, bars, supports: supportJoints(cols, pw, spacingM), frames, connectors: edges.length - 1, rowMids: edges.slice(1).map((e, i) => (e + edges[i]) / 2), frameTop, depth: OX.barW / 2 + OX.cjbLen + panel.panel.d / 2000 };
}
