// Distribuição de corrente dos ecrãs do LED Project: quadros do stock, saídas (CE, Schuko, Socapex) e fases.
// Cada circuito (monofásico, 16 A) liga a uma saída de 16 A de um quadro: CE e Schuko dão um circuito, o Socapex dá
// 6 canais (2 por fase, no polvo L1-CH1 … L3-CH6). Os circuitos ligam-se às saídas livres equilibrando as fases,
// salvo os escolhidos à mão; usa-se o menor número de quadros que chega.
import { ampVoltage } from './powerfactor';
import type { Project } from './model';

/** Fração da corrente nominal de um quadro que cada fase pode levar (5 % de folga). */
export const PHASE_LIMIT = 0.95;
export type OutletKind = 'schuko' | 'cee16' | 'soca' | 'cee32' | 'cee63';
export const OUTLETS: Record<OutletKind, { label: string; circuits: number }> = {
  schuko: { label: 'Schuko', circuits: 1 },
  cee16: { label: 'CE', circuits: 1 },
  soca: { label: 'Socapex', circuits: 6 },
  cee32: { label: 'CEE 32 A', circuits: 0 },
  cee63: { label: 'CEE 63 A', circuits: 0 },
};
/** Saídas que alimentam circuitos LED de 16 A (as de 32 e 63 A não contam). */
const LED_OUTLETS: OutletKind[] = ['soca', 'cee16', 'schuko'];
/** Canais do polvo Socapex, por ordem de via: duas por fase. */
export const SOCA_CHANNELS = ['L1-CH1', 'L1-CH2', 'L2-CH3', 'L2-CH4', 'L3-CH5', 'L3-CH6'] as const;

export interface BoardType { name: string; feed: string; phases: 1 | 3; amps: number; outs: Partial<Record<OutletKind, number>>; /** Quadros em stock. */ stock: number }
/** Quadros do stock (sempre trifásicos); cada um recebe da rede exatamente a sua corrente. */
export const BOARD_TYPES: Record<string, BoardType> = {
  b16: { name: 'Quadro 16 A', feed: 'CEE 16 A 5P', phases: 3, amps: 16, outs: { cee16: 3 }, stock: 0 },
  b32: { name: 'Quadro 32 A', feed: 'CEE 32 A 5P', phases: 3, amps: 32, outs: { cee16: 12 }, stock: 1 },
  b63: { name: 'Quadro 63 A', feed: 'CEE 63 A 5P', phases: 3, amps: 63, outs: { cee16: 6, soca: 3, schuko: 2, cee32: 2 }, stock: 1 },
  b125: { name: 'Quadro 125 A', feed: 'CEE 125 A 5P', phases: 3, amps: 125, outs: { cee16: 6, soca: 4, schuko: 3, cee32: 2, cee63: 1 }, stock: 1 },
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

/** Uma via de 16 A de um quadro, pronta a receber um circuito. `channel` é o canal do polvo nos Socapex. */
export interface Slot { id: string; board: string; boardName: string; kind: OutletKind; outlet: number; via: number; phase: 1 | 2 | 3; channel?: string; label: string }

/** Fase de uma saída: repartidas em blocos iguais quando a conta dá, senão rodam L1, L2, L3. */
const phaseOfOutlet = (o: number, n: number): 1 | 2 | 3 => (n % 3 === 0 ? Math.floor((o - 1) / (n / 3)) + 1 : ((o - 1) % 3) + 1) as 1 | 2 | 3;

export function slotsOf(b: PowerBoard): Slot[] {
  const out: Slot[] = [];
  for (const kind of LED_OUTLETS) {
    const n = Math.max(0, Math.round(b.outs[kind] ?? 0));
    for (let o = 1; o <= n; o++)
      for (let v = 1; v <= OUTLETS[kind].circuits; v++) {
        const soca = kind === 'soca';
        const phase = (b.phases === 1 ? 1 : soca ? Math.ceil(v / 2) : phaseOfOutlet(o, n)) as 1 | 2 | 3;
        const channel = soca ? SOCA_CHANNELS[v - 1] : undefined;
        const name = soca ? `${OUTLETS.soca.label} ${o} · ${channel}` : `${OUTLETS[kind].label} ${o} · L${phase}`;
        out.push({ id: `${b.id}:${kind}${o}.${v}`, board: b.id, boardName: b.name, kind, outlet: o, via: v, phase, channel, label: `${b.name} · ${name}` });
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

/** Carga de um circuito de corrente de um ecrã do LED Project (chave `idEcrã:n.º`, como os pins). */
export interface CircuitLoad { key: string; wall: string; wallName: string; index: number; watts: number }

export function powerPlan(project: Project, loads: CircuitLoad[]): PowerPlan {
  const cfg = powerOf(project), V = ampVoltage(project.settings);
  const slots = cfg.boards.flatMap(slotsOf), byId = new Map(slots.map((s) => [s.id, s]));
  const circuits: CircuitPlan[] = [];
  for (const e of loads) circuits.push({ ...e, amps: e.watts / V, slot: null, pinned: false });
  const used = new Set<string>();
  // Primeiro as escolhas à mão (uma saída só serve um circuito).
  for (const c of circuits) {
    const pin = cfg.pins[c.key];
    if (pin === undefined) continue;
    c.pinned = true;
    const s = byId.get(pin);
    if (s && !used.has(s.id)) { c.slot = s; used.add(s.id); }
  }
  // Depois, automático, com o menor número de quadros que chega (e, a igualdade, os mais pequenos): a próxima via livre na fase menos carregada.
  const load0 = new Map(cfg.boards.map((bd) => [bd.id, [0, 0, 0] as [number, number, number]]));
  for (const c of circuits) if (c.slot) load0.get(c.slot.board)![c.slot.phase - 1] += c.amps;
  const attempt = (allowed: Set<string>) => {
    const taken = new Set(used), load = new Map([...load0].map(([k, v]) => [k, [...v] as [number, number, number]])), got = new Map<CircuitPlan, Slot>();
    for (const c of circuits) {
      if (c.pinned) continue;
      let best: Slot | null = null, bestScore = Infinity;
      for (const s of slots) {
        if (taken.has(s.id) || !allowed.has(s.board)) continue;
        const b = cfg.boards.find((x) => x.id === s.board)!, L = load.get(b.id)!;
        const after = L[s.phase - 1] + c.amps;
        // Prefere quadros onde cabe (≤ 95 % por fase), depois a fase mais leve, e por fim a ordem das saídas.
        const score = (after > b.amps * PHASE_LIMIT ? 1e6 : 0) + after / b.amps;
        if (score < bestScore - 1e-9) { best = s; bestScore = score; }
      }
      if (best) { got.set(c, best); taken.add(best.id); load.get(best.board)![best.phase - 1] += c.amps; }
    }
    const ok = circuits.every((c) => c.pinned || got.has(c)) && cfg.boards.every((bd) => load.get(bd.id)!.every((a) => a <= bd.amps * PHASE_LIMIT + 1e-9));
    return { got, taken, load, ok };
  };
  // os quadros com circuitos fixados à mão entram sempre; dos restantes tenta-se um, depois dois… do mais pequeno para o maior
  const forced = new Set(circuits.filter((c) => c.slot).map((c) => c.slot!.board));
  const extra = cfg.boards.filter((bd) => !forced.has(bd.id)).slice(0, 12);
  const subsets: typeof extra[] = [];
  for (let m = 0; m < 1 << extra.length; m++) subsets.push(extra.filter((_, i) => m & (1 << i)));
  subsets.sort((x, y) => x.length - y.length || x.reduce((n, bd) => n + bd.amps, 0) - y.reduce((n, bd) => n + bd.amps, 0));
  let chosen = null as ReturnType<typeof attempt> | null;
  for (const sub of subsets) {
    const r = attempt(new Set([...forced, ...sub.map((bd) => bd.id)]));
    if (r.ok) { chosen = r; break; }
  }
  chosen ??= attempt(new Set(cfg.boards.map((bd) => bd.id)));
  for (const [c, s] of chosen.got) c.slot = s;
  for (const id of chosen.taken) used.add(id);
  const load = chosen.load;

  const warnings: string[] = [];
  const boards: BoardLoad[] = cfg.boards.map((b) => {
    const L = load.get(b.id)!, mine = slots.filter((s) => s.board === b.id);
    L.forEach((a, i) => {
      if (a > b.amps * PHASE_LIMIT + 1e-9) warnings.push(`${b.name}: fase L${i + 1} com ${a.toFixed(1)} A, acima de ${Math.round(PHASE_LIMIT * 100)} % de ${b.amps} A.`);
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
