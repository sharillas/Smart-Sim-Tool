// Distribuição de corrente das paredes LED: quadros elétricos, saídas (Schuko, CEE 16 A, Socapex) e fases.
// Cada circuito da cablagem (monofásico, disjuntor da parede) liga a uma saída de 16 A de um quadro:
// Schuko e CEE 16 A dão um circuito; Socapex dá 6 vias. As fases rodam L1 → L2 → L3 pelas saídas do quadro,
// para a carga ficar equilibrada; os circuitos ligam-se às saídas pela ordem das paredes e dos circuitos,
// salvo os escolhidos à mão.
import type { Project, LedWallItem } from './model';
import type { WiringResult } from './wiring';

export type OutletKind = 'schuko' | 'cee16' | 'soca';
export const OUTLETS: Record<OutletKind, { label: string; circuits: number }> = {
  schuko: { label: 'Schuko', circuits: 1 },
  cee16: { label: 'CEE 16 A', circuits: 1 },
  soca: { label: 'Socapex', circuits: 6 },
};

export interface BoardType { name: string; feed: string; phases: 1 | 3; amps: number; outs: Partial<Record<OutletKind, number>> }
/** Quadros típicos de aluguer (as saídas mudam-se em cada quadro). */
export const BOARD_TYPES: Record<string, BoardType> = {
  b16: { name: 'Quadro 16 A monofásico', feed: 'CEE 16 A 3P', phases: 1, amps: 16, outs: { schuko: 4 } },
  b32: { name: 'Quadro 32 A trifásico', feed: 'CEE 32 A 5P', phases: 3, amps: 32, outs: { cee16: 6, schuko: 3 } },
  b63: { name: 'Quadro 63 A trifásico', feed: 'CEE 63 A 5P', phases: 3, amps: 63, outs: { soca: 2, cee16: 3 } },
  b125: { name: 'Quadro 125 A trifásico', feed: 'CEE 125 A 5P', phases: 3, amps: 125, outs: { soca: 4, cee16: 6 } },
  b400: { name: 'Quadro 400 A (Powerlock)', feed: 'Powerlock 400 A', phases: 3, amps: 400, outs: { soca: 12, cee16: 6 } },
};

export interface PowerBoard {
  id: string;
  name: string;
  type: string;
  phases: 1 | 3;
  /** Corrente por fase do quadro (A). */
  amps: number;
  outs: Partial<Record<OutletKind, number>>;
}

export interface PowerCfg {
  boards: PowerBoard[];
  /** Escolhas à mão: «idParede:n.º do circuito» → id da saída (ou '' = sem saída). */
  pins: Record<string, string>;
}

export const powerOf = (p: Project): PowerCfg => ({ boards: p.power?.boards ?? [], pins: { ...(p.power?.pins ?? {}) } });

export function newBoard(type: string, n: number): PowerBoard {
  const t = BOARD_TYPES[type] ?? BOARD_TYPES.b63;
  return { id: `q-${Date.now().toString(36)}${n}`, name: `Q${n}`, type, phases: t.phases, amps: t.amps, outs: { ...t.outs } };
}

/** Uma via de 16 A de um quadro, pronta a receber um circuito. */
export interface Slot { id: string; board: string; boardName: string; kind: OutletKind; outlet: number; via: number; phase: 1 | 2 | 3; label: string }

export function slotsOf(b: PowerBoard): Slot[] {
  const out: Slot[] = [];
  let k = 0; // conta as vias para rodar as fases
  for (const kind of ['soca', 'cee16', 'schuko'] as OutletKind[]) {
    const n = Math.max(0, Math.round(b.outs[kind] ?? 0));
    for (let o = 1; o <= n; o++)
      for (let v = 1; v <= OUTLETS[kind].circuits; v++) {
        const phase = (b.phases === 1 ? 1 : (k % 3) + 1) as 1 | 2 | 3;
        k++;
        const name = `${OUTLETS[kind].label} ${o}${OUTLETS[kind].circuits > 1 ? ` via ${v}` : ''}`;
        out.push({ id: `${b.id}:${kind}${o}.${v}`, board: b.id, boardName: b.name, kind, outlet: o, via: v, phase, label: `${b.name} · ${name} · L${phase}` });
      }
  }
  return out;
}

export interface CircuitPlan {
  key: string;
  wall: string;
  wallName: string;
  index: number;
  watts: number;
  amps: number;
  slot: Slot | null;
  pinned: boolean;
}

export interface BoardLoad { board: PowerBoard; phaseA: [number, number, number]; slots: number; used: number }

export interface PowerPlan { circuits: CircuitPlan[]; boards: BoardLoad[]; warnings: string[]; totalA: [number, number, number] }

export function powerPlan(project: Project, wiring: WiringResult[]): PowerPlan {
  const cfg = powerOf(project), V = project.settings.mainsVoltage;
  const slots = cfg.boards.flatMap(slotsOf), byId = new Map(slots.map((s) => [s.id, s]));
  const circuits: CircuitPlan[] = [];
  for (const it of project.items) {
    if (it.type !== 'ledwall') continue;
    const w = wiring.find((x) => x.id === it.id);
    if (!w) continue;
    w.power.forEach((c, i) => {
      if (!c.tiles.length) return;
      circuits.push({ key: `${it.id}:${i}`, wall: it.id, wallName: (it as LedWallItem).name, index: i, watts: c.load, amps: c.load / V, slot: null, pinned: false });
    });
  }
  const used = new Set<string>();
  // Primeiro as escolhas à mão (uma saída só serve um circuito).
  for (const c of circuits) {
    const pin = cfg.pins[c.key];
    if (pin === undefined) continue;
    c.pinned = true;
    const s = byId.get(pin);
    if (s && !used.has(s.id)) { c.slot = s; used.add(s.id); }
  }
  // Depois, automático: a próxima via livre na fase menos carregada do quadro com mais folga.
  const load = new Map(cfg.boards.map((b) => [b.id, [0, 0, 0] as [number, number, number]]));
  for (const c of circuits) if (c.slot) load.get(c.slot.board)![c.slot.phase - 1] += c.amps;
  for (const c of circuits) {
    if (c.pinned) continue;
    let best: Slot | null = null, bestScore = Infinity;
    for (const s of slots) {
      if (used.has(s.id)) continue;
      const b = cfg.boards.find((x) => x.id === s.board)!, L = load.get(b.id)!;
      const after = L[s.phase - 1] + c.amps;
      // Prefere quadros onde cabe (≤ 80 % por fase), depois a fase mais leve, e por fim a ordem das saídas.
      const score = (after > b.amps * 0.8 ? 1e6 : 0) + after / b.amps;
      if (score < bestScore - 1e-9) { best = s; bestScore = score; }
    }
    if (best) { c.slot = best; used.add(best.id); load.get(best.board)![best.phase - 1] += c.amps; }
  }

  const warnings: string[] = [];
  const boards: BoardLoad[] = cfg.boards.map((b) => {
    const L = load.get(b.id)!, mine = slots.filter((s) => s.board === b.id);
    L.forEach((a, i) => {
      if (a > b.amps * 0.8 + 1e-9) warnings.push(`${b.name}: fase L${i + 1} com ${a.toFixed(1)} A, acima de 80 % de ${b.amps} A.`);
    });
    return { board: b, phaseA: L, slots: mine.length, used: mine.filter((s) => used.has(s.id)).length };
  });
  const free = circuits.filter((c) => !c.slot);
  if (cfg.boards.length && free.length)
    warnings.push(`${free.length} circuito(s) LED sem saída de quadro: acrescenta saídas ou outro quadro.`);
  const totalA = boards.reduce((t, b) => [t[0] + b.phaseA[0], t[1] + b.phaseA[1], t[2] + b.phaseA[2]] as [number, number, number], [0, 0, 0] as [number, number, number]);
  return { circuits, boards, warnings, totalA };
}

/** Cores das fases nos desenhos. */
export const PHASE_COLORS = ['#e03131', '#f59f00', '#1c7ed6'];
