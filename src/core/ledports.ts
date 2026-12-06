// Painel de portas de cada controladora de um ecrã do LED Project (principais, backup e reservas) e o resumo tipo consola.
import type { LedScreen } from './ledproject';
import type { ScreenAnalysis } from './ledsignal';

/** Uma porta RJ45: livre, a levar uma cadeia (primary) ou a proteger uma cadeia (backup). */
export interface PortCell {
  /** N.º da porta na controladora (1…). */
  n: number;
  role: 'free' | 'primary' | 'backup';
  /** Primary: índice global da cadeia que leva. Backup: o da cadeia que protege. */
  chain: number | null;
  /** Só primary: píxeis, peças e ocupação da porta. */
  load: number;
  pieces: number;
  usage: number;
}

export interface PortPanel {
  kind: 'main' | 'backup' | 'spare';
  title: string;
  /** N.º da controladora do seu tipo (1…). */
  unit: number;
  ports: PortCell[];
  usedPrimary: number;
  usedBackup: number;
}

const free = (n: number): PortCell => ({ n, role: 'free', chain: null, load: 0, pieces: 0, usage: 0 });

/** As controladoras do ecrã, com cada porta marcada como primary, backup ou livre; vazio sem controladora de LED escolhida. */
export function portPanels(an: ScreenAnalysis): PortPanel[] {
  const eth = an.processor?.led?.ethPorts ?? 0;
  if (!eth || !an.processor) return [];
  // Porta de backup (índice global na controladora de backup, ou nas portas livres) → cadeia que protege.
  const protectedBy = new Map<number, number>();
  if (an.backup.mode !== 'none') an.backup.ports.forEach((gi, c) => { if (gi >= 0 && an.data[c]?.pieces.length) protectedBy.set(gi, c); });
  const name = `${an.processor.brand} ${an.processor.model}`;
  const out: PortPanel[] = [];
  const count = (ports: PortCell[]) => ({ usedPrimary: ports.filter((q) => q.role === 'primary').length, usedBackup: ports.filter((q) => q.role === 'backup').length });

  for (let u = 0; u < an.processorsNeeded; u++) {
    const ports = Array.from({ length: eth }, (_, p): PortCell => {
      const gi = u * eth + p, c = an.data[gi];
      if (c?.pieces.length) return { n: p + 1, role: 'primary', chain: gi, load: c.load, pieces: c.pieces.length, usage: c.usage };
      const prot = an.backup.mode === 'ports' ? protectedBy.get(gi) : undefined;
      return prot !== undefined ? { ...free(p + 1), role: 'backup', chain: prot } : free(p + 1);
    });
    out.push({ kind: 'main', title: `${name}${an.processorsNeeded > 1 ? ` #${u + 1}` : ''}`, unit: u + 1, ports, ...count(ports) });
  }
  const bp = an.backup.processor?.led;
  if (an.backup.mode === 'processor' && an.backup.processor && bp)
    for (let u = 0; u < an.backup.processors; u++) {
      const ports = Array.from({ length: bp.ethPorts }, (_, p): PortCell => {
        const prot = protectedBy.get(u * bp.ethPorts + p);
        return prot !== undefined ? { ...free(p + 1), role: 'backup', chain: prot } : free(p + 1);
      });
      out.push({ kind: 'backup', title: `Backup — ${an.backup.processor.brand} ${an.backup.processor.model}${an.backup.processors > 1 ? ` #${u + 1}` : ''}`, unit: u + 1, ports, ...count(ports) });
    }
  const spare = an.spares.processor ?? an.processor;
  for (let u = 0; u < an.spares.count; u++) {
    const n = spare.led?.ethPorts ?? eth;
    const ports = Array.from({ length: n }, (_, p) => free(p + 1));
    out.push({ kind: 'spare', title: `Reserva — ${spare.brand} ${spare.model}${an.spares.count > 1 ? ` #${u + 1}` : ''}`, unit: u + 1, ports, ...count(ports) });
  }
  return out;
}

/** O resumo do ecrã em números, como um relatório de consola: o que cabe, o que está ligado e o que não. */
export interface ScreenSummary {
  cabinets: number;
  connected: number;
  unconnected: number;
  maxPerPort: number;
  portsUsed: number;
  portsTotal: number;
  overflowPorts: number;
  resX: number;
  resY: number;
  totalPixels: number;
}

/** Análise de um grupo de ecrãs que partilham controladoras como se fosse uma só: as portas levam as peças de todos. */
export function mergeAnalyses(list: ScreenAnalysis[]): ScreenAnalysis {
  if (list.length === 1) return list[0];
  const f = list[0];
  return { ...f, data: f.data.map((c, i) => ({ ...c, pieces: list.flatMap((a) => a.data[i]?.pieces ?? []) })), processorsNeeded: list.reduce((n, a) => n + a.processorsNeeded, 0), spares: { ...f.spares, count: list.reduce((n, a) => n + a.spares.count, 0) } };
}

/** O grupo do ecrã `id` (os que partilham a mesma partição de sinal) fundido numa só análise, e quantos ecrãs tem. */
export function groupAnalysisOf(all: Map<string, ScreenAnalysis>, id: string): { merged: ScreenAnalysis; members: number } {
  const me = all.get(id);
  if (!me) throw new Error(`ecrã desconhecido: ${id}`);
  const list = [...all.values()].filter((a) => a.group.base === me.group.base && a.group.size === me.group.size);
  return { merged: mergeAnalyses(list), members: list.length };
}

/** `shared`: a análise do grupo (de `groupAnalysisOf`), para contar as portas da controladora que o ecrã partilha. */
export function consoleSummary(an: ScreenAnalysis, s: Pick<LedScreen, 'pieces'>, shared?: ScreenAnalysis): ScreenSummary {
  const used = an.data.filter((c) => c.pieces.length);
  const connected = used.reduce((t, c) => t + c.pieces.length, 0);
  const eth = an.processor?.led?.ethPorts ?? 0;
  return {
    cabinets: s.pieces.length,
    connected,
    unconnected: Math.max(0, s.pieces.length - connected),
    maxPerPort: used.reduce((m, c) => Math.max(m, c.pieces.length), 0),
    portsUsed: used.length,
    portsTotal: (shared ?? an).processorsNeeded * eth,
    overflowPorts: used.filter((c) => c.usage > 1 + 1e-9).length,
    resX: an.resX, resY: an.resY, totalPixels: an.totalPixels,
  };
}
