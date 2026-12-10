// Geometria do suporte traseiro do ledwall: extensão real da parede curva (corda, flecha) vista de cima.
import type { DbLed } from './db';
import type { LedWallItem, Project, StageItem } from './model';
import { stageSize } from './stagedex';
import { ledColumns } from './led';

const DEG = Math.PI / 180;

export interface CurveExtent {
  /** Comprimento da parede ao longo do arco (m) = colunas × largura do cabinet. */
  arcM: number;
  /** Largura projetada (m): extensão em X das pontas das colunas. É a que apanha o vento. */
  chordM: number;
  /** Diferença de profundidade entre a ponta mais à frente e a mais atrás (m). */
  sagM: number;
  /** Quanto o centro de massa das colunas fica atrás do ponto mais à frente (m, ≥ 0): braço extra contra o derrube frontal. */
  fwdOffsetM: number;
}

/** Extensão da parede vista de cima, a partir das pontas de cada coluna (referencial local, face para +Z). */
export function curveExtent(w: LedWallItem, panel: DbLed): CurveExtent {
  const pw = panel.panel.w / 1000, cols = Math.max(1, Math.round(w.cols));
  const frames = ledColumns(w, panel);
  const xs: number[] = [], zs: number[] = [];
  for (const f of frames) {
    if (f.ends) { xs.push(f.ends[0][0], f.ends[1][0]); zs.push(f.ends[0][1], f.ends[1][1]); }
    for (const sl of f.slices ?? []) { xs.push(sl.center[0]); zs.push(sl.center[1]); }
    if (f.ends) continue;
    const h = -f.yawDeg * DEG, dx = (Math.cos(h) * pw) / 2, dz = (Math.sin(h) * pw) / 2;
    xs.push(f.center[0] - dx, f.center[0] + dx);
    zs.push(f.center[2] - dz, f.center[2] + dz);
  }
  const maxZ = Math.max(...zs), minZ = Math.min(...zs);
  const meanZ = frames.reduce((a, f) => a + f.center[2], 0) / frames.length;
  return {
    arcM: cols * pw,
    chordM: Math.max(...xs) - Math.min(...xs),
    sagM: maxZ - minZ,
    fwdOffsetM: Math.max(0, maxZ - meanZ),
  };
}

export interface DeckBelow {
  stage: StageItem;
  /** Cota do tampo do estrado (m). */
  topY: number;
  /** Da face da frente do ledwall à borda de trás do estrado, na direção das costas do ledwall (m). */
  rearM: number;
  /** Da face da frente do ledwall à borda da frente do estrado (m). */
  frontM: number;
}

const TOL_Y = 0.05;

/**
 * O estrado em que o ledwall assenta: o `StageItem` que contém o centro da base do ledwall e cujo tampo está a ≤ 5 cm da base.
 * `heightM` = altura total do ledwall (a base fica a `pos[1] − heightM / 2`); `depthM` = profundidade do cabinet; `tolY` = diferença de cota aceite (omissão 5 cm).
 */
export function deckBelow(project: Project, w: LedWallItem, heightM: number, depthM = 0, tolY = TOL_Y): DeckBelow | null {
  const baseY = w.pos[1] - heightM / 2, yaw = (w.rot[0] * Math.PI) / 180;
  let best: DeckBelow | null = null, bestDy = Infinity;
  for (const it of project.items) {
    if (it.type !== 'stage') continue;
    const st = it as StageItem, dy = Math.abs(st.pos[1] - baseY);
    if (dy > tolY + 1e-9 || dy >= bestDy) continue;
    const { w: sw, d: sd } = stageSize(st), a = (st.rot[0] * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
    // Ponto, direção das costas e das frente do ledwall no referencial do estrado (inverso de `stageWorld`).
    const toLocal = (dx: number, dz: number): [number, number] => [dx * c - dz * sn, dx * sn + dz * c];
    const [px, pz] = toLocal(w.pos[0] - st.pos[0], w.pos[2] - st.pos[2]);
    if (Math.abs(px) > sw / 2 + 1e-9 || Math.abs(pz) > sd / 2 + 1e-9) continue;
    const [bx, bz] = toLocal(-Math.sin(yaw), -Math.cos(yaw));
    // Distância do centro da base até à borda do estrado, andando em (ux, uz).
    const toEdge = (ux: number, uz: number): number => {
      const tx = ux > 1e-9 ? (sw / 2 - px) / ux : ux < -1e-9 ? (-sw / 2 - px) / ux : Infinity;
      const tz = uz > 1e-9 ? (sd / 2 - pz) / uz : uz < -1e-9 ? (-sd / 2 - pz) / uz : Infinity;
      return Math.max(0, Math.min(tx, tz));
    };
    best = { stage: st, topY: st.pos[1], rearM: toEdge(bx, bz) + depthM / 2, frontM: Math.max(0, toEdge(-bx, -bz) - depthM / 2) };
    bestDy = dy;
  }
  return best;
}
