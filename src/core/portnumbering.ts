// LED Project: numeração de portas de sinal no projeto todo (como no esquema do utilizador): as cadeias principais levam números
// (1, 2, 3…) e as de backup letras (A…Z, za, zb…), pela mesma ordem, ecrã a ecrã e porta a porta.
import type { CabinetDef, LedProject } from './ledproject';
import { signalGroups } from './ledgroup';
import type { ScreenAnalysis } from './ledsignal';

/** 0 → A, 25 → Z, 26 → za, 27 → zb… 51 → zz; depois continua com zza… (raro). */
export const portLetter = (k: number): string => (k < 26 ? String.fromCharCode(65 + k) : `z${portLetter(k - 26).toLowerCase()}`);

export interface PortNumbers {
  /** Ecrã → cadeia (índice em `analysis.data`) → número no projeto. */
  main: Map<string, Map<number, number>>;
  /** Ecrã → cadeia → letra da porta de backup que a espelha (só com backup). */
  backup: Map<string, Map<number, string>>;
}

/**
 * Numera as cadeias com peças de todos os ecrãs. Cada cadeia do corte do grupo tem um só número, mesmo que passe por mais de um ecrã
 * (a análise de cada ecrã usa os índices globais do grupo). A ordem é a dos ecrãs e, dentro de cada grupo, a das portas.
 */
export function projectPortNumbers(lp: LedProject, cabs: CabinetDef[], all: Map<string, ScreenAnalysis>): PortNumbers {
  const out: PortNumbers = { main: new Map(), backup: new Map() };
  let next = 0;
  for (const group of signalGroups(lp, cabs)) {
    const live = new Set<number>();
    for (const s of group) all.get(s.id)?.data.forEach((c, i) => { if (c.pieces.length) live.add(i); });
    const order = new Map<number, number>();
    for (const gi of [...live].sort((a, b) => a - b)) order.set(gi, next++);
    for (const s of group) {
      const an = all.get(s.id);
      if (!an) continue;
      const main = new Map<number, number>(), bk = new Map<number, string>();
      an.data.forEach((c, i) => {
        const k = order.get(i);
        if (!c.pieces.length || k === undefined) return;
        main.set(i, k + 1);
        if (an.backup.mode !== 'none' && (an.backup.ports[i] ?? -1) >= 0) bk.set(i, portLetter(k));
      });
      out.main.set(s.id, main);
      out.backup.set(s.id, bk);
    }
  }
  return out;
}
