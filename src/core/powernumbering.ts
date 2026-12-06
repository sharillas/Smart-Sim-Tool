// LED Project: numeração de corrente no projeto todo, como no esquema do utilizador (IAPMEI): as CE numeram-se de 1 em diante ecrã a ecrã,
// e cada saída usada de um quadro (polvo Socapex, CE…) recebe um ID.nn.
import type { LedProject } from './ledproject';
import type { ScreenAnalysis } from './ledsignal';
import { OUTLETS, OutletKind, PowerPlan } from './power';

/** Chave `idEcrã:n.º` (a dos circuitos e dos pins) → número da CE no projeto. Só as cadeias de corrente com peças. */
export function circuitNumbers(lp: LedProject, all: Map<string, ScreenAnalysis>): Map<string, number> {
  const out = new Map<string, number>();
  let n = 0;
  for (const s of lp.screens) all.get(s.id)?.power.forEach((c, i) => { if (c.pieces.length) out.set(`${s.id}:${i}`, ++n); });
  return out;
}

export interface OutletId { id: string; kind: OutletKind; board: string; outlet: number; title: string }
const KIND_ORDER: OutletKind[] = ['soca', 'cee16', 'schuko', 'cee32', 'cee63'];

/** Chave `quadro:tipoN` de uma saída usada → `ID.01`, `ID.02`… pela ordem dos quadros e das saídas. */
export function outletIds(plan: PowerPlan): Map<string, OutletId> {
  const boardOrder = new Map(plan.boards.map((b, i) => [b.board.id, i]));
  const used = new Map<string, OutletId>();
  for (const c of plan.circuits) {
    const sl = c.slot;
    if (!sl) continue;
    used.set(`${sl.board}:${sl.kind}${sl.outlet}`, { id: '', kind: sl.kind, board: sl.board, outlet: sl.outlet, title: sl.kind === 'soca' ? 'Socapex 6CH CE' : `${OUTLETS[sl.kind].label} ${sl.outlet}` });
  }
  const sorted = [...used.entries()].sort((a, b) => (boardOrder.get(a[1].board) ?? 0) - (boardOrder.get(b[1].board) ?? 0) || KIND_ORDER.indexOf(a[1].kind) - KIND_ORDER.indexOf(b[1].kind) || a[1].outlet - b[1].outlet);
  sorted.forEach(([, v], i) => { v.id = `ID.${String(i + 1).padStart(2, '0')}`; });
  return new Map(sorted);
}
