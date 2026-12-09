// Suporte traseiro em pilares de truss: um pilar atrás de cada coluna escolhida, com braços até às costas do ledwall.
import type { DbLed } from './db';
import type { LedWallItem } from './model';
import type { LedRig } from './rigging';
import { ledColumns } from './led';
import { trussSegments, trussType } from './truss';
import { stackColumns } from './traulux';

const DEG = Math.PI / 180;

export const PILLAR = {
  /** Base plate do pilar (kg). */
  baseKg: 12,
  /** Tubo Ø50 dos braços (kg/m) e do bumper (kg/m). */
  armKgPerM: 1.2,
  bumperKgPerM: 1.2,
  armTube: 0.05,
  /** Primeiro braço a 0,25 m do chão da 1.ª linha; depois a ≤ 1 m uns dos outros; o último a 0,15 m do topo. */
  armHeights(H: number): number[] {
    const first = Math.min(0.25, H * 0.3), top = Math.max(first + 0.05, H - 0.15);
    const out = [first];
    while (out[out.length - 1] + 1 < top - 1e-9) out.push(out[out.length - 1] + 1);
    if (top - out[out.length - 1] > 0.3) out.push(top);
    else if (out.length < 2) out.push(top);
    return out;
  },
};

export interface PillarFrame { x: number; z: number; yawDeg: number }
export interface PillarLayout {
  /** Índice da coluna que cada pilar serve. */
  cols: number[];
  /** Posição (referencial local do ledwall) e rotação de cada pilar. */
  frames: PillarFrame[];
  /** Altura do truss (m): soma dos segmentos de catálogo. */
  heightM: number;
  truss: string;
  segments: { len: number; qty: number }[];
  armM: number;
  /** Alturas dos braços acima da base da 1.ª linha. */
  armHeights: number[];
  /** Troços do bumper no chão, entre pilares vizinhos. */
  bumperRuns: { x0: number; z0: number; x1: number; z1: number }[];
  bumperM: number;
  /** Profundidade da pegada (frente do cabinet até ao fim da base plate), m. */
  depthM: number;
}

/** `rowEdges` = fronteiras das linhas (de baixo para cima); a última é a altura total. */
export function pillarLayout(w: LedWallItem, panel: DbLed, rig: LedRig, rowEdges: number[]): PillarLayout {
  const cols = Math.max(1, Math.round(w.cols));
  const pd = panel.panel.d / 1000, pw = panel.panel.w / 1000;
  const top = rowEdges[rowEdges.length - 1] ?? Math.max(1, Math.round(w.rows)) * (panel.panel.h / 1000);
  const idx = stackColumns(cols, pw, rig.supportM);
  const fr = ledColumns({ ...w, cols }, panel);
  const back = pd / 2 + rig.armM;
  const frames = idx.map((i) => {
    const f = fr[Math.min(i, fr.length - 1)], a = f.yawDeg * DEG;
    return { x: f.center[0] - Math.sin(a) * back, z: f.center[2] - Math.cos(a) * back, yawDeg: f.yawDeg };
  });
  const type = trussType(rig.pillarTruss);
  const segments = trussSegments(type, Math.max(0.25, top - 0.1));
  const heightM = segments.reduce((s, x) => s + x.len * x.qty, 0);
  const bumperRuns = rig.bumper ? frames.slice(1).map((f, i) => ({ x0: frames[i].x, z0: frames[i].z, x1: f.x, z1: f.z })) : [];
  const bumperM = bumperRuns.reduce((s, r) => s + Math.hypot(r.x1 - r.x0, r.z1 - r.z0), 0);
  return {
    cols: idx, frames, heightM, truss: type.id, segments, armM: rig.armM, armHeights: PILLAR.armHeights(top), bumperRuns, bumperM,
    depthM: pd / 2 + rig.armM + 0.3,
  };
}
