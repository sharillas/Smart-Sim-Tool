// Alimentação dos projetores: um steck (CEE 16 A ou 32 A) por projetor, repartidos por L1/L2/L3, e o quadro mínimo.
import { powerFactor } from './powerfactor';
import type { Catalog } from './db';
import type { Project } from './model';
import { projectorsOf } from './coverage';
import { PHASE_LIMIT } from './power';

/** Corrente máxima de cada steck. */
export const STECK_LIMIT = { 16: 16, 32: 32 } as const;
/** Alimentações possíveis do quadro, da menor para a maior. */
const FEEDS = [16, 32, 63, 125] as const;

export interface ProjCircuit {
  id: string;
  name: string;
  watts: number;
  amps: number;
  steck: 16 | 32;
  phase: 1 | 2 | 3;
}

export interface ProjectorPowerPlan {
  circuits: ProjCircuit[];
  /** Corrente por fase (A). */
  totalA: [number, number, number];
  /** Menor alimentação (A por fase) que deixa a fase mais carregada a ≤ 95 %; 0 sem carga, a maior se nenhuma chegar. */
  feedA: number;
  warnings: string[];
}

/** Um circuito por projetor ligado (potência máxima do catálogo); fases repartidas pela mais folgada, do maior para o menor. */
export function projectorPower(project: Project, cat: Catalog): ProjectorPowerPlan {
  const v = project.settings.mainsVoltage;
  const warnings: string[] = [];
  if (!(v > 0)) return { circuits: [], totalA: [0, 0, 0], feedA: 0, warnings: ['A tensão de rede não está definida (> 0 V): sem ela não há corrente nem steck.'] };
  const raw = projectorsOf(project).filter((p) => p.on).map((p) => {
    const watts = cat.projector(p.model)?.power?.max ?? 0;
    if (!watts) warnings.push(`${p.name}: sem potência no catálogo — não entra no cálculo.`);
    return { id: p.id, name: p.name, watts, amps: v > 0 ? watts / (v * powerFactor(project.settings)) : 0 };
  }).filter((c) => c.watts > 0);

  const totalA: [number, number, number] = [0, 0, 0];
  const circuits: ProjCircuit[] = [...raw].sort((a, b) => b.amps - a.amps).map((c): ProjCircuit => {
    const i = totalA.indexOf(Math.min(...totalA));
    totalA[i] += c.amps;
    if (c.amps > STECK_LIMIT[32]) warnings.push(`${c.name}: ${c.amps.toFixed(1)} A não cabe num steck de 32 A.`);
    return { ...c, steck: c.amps <= STECK_LIMIT[16] * PHASE_LIMIT + 1e-9 ? 16 : 32, phase: (i + 1) as 1 | 2 | 3 };
  });
  const peak = Math.max(...totalA);
  const feedA = circuits.length ? (FEEDS.find((f) => peak <= f * PHASE_LIMIT + 1e-9) ?? FEEDS[FEEDS.length - 1]) : 0;
  if (circuits.length && peak > FEEDS[FEEDS.length - 1] * PHASE_LIMIT) warnings.push(`Fase mais carregada com ${peak.toFixed(1)} A: acima do maior quadro (125 A).`);
  return { circuits, totalA, feedA, warnings };
}
