// Ficheiros de ecrã do NovaLCT (.scr) para o LED Project: um por controladora, com cada cabinet na porta, na ordem da cadeia
// e na posição (px) que tem no pixel map, relativa ao canto da região da controladora.
import type { Catalog } from './db';
import type { Project } from './model';
import type { CabinetDef } from './ledproject';
import { ledUnits } from './ledunits';
import { scrBuild } from './scr';

export interface LedScrFile { name: string; data: Uint8Array; cabinets: number; ports: number; warnings: string[] }

const safe = (s: string): string => s.replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim();

export function ledScr(project: Project, cat: Catalog, pieces?: CabinetDef[]): LedScrFile[] {
  return ledUnits(project, cat, pieces).map((u) => {
    const warnings: string[] = [];
    const name = `${safe(`Controladora ${u.k + 1} ${u.model}`)}.scr`;
    return { name, data: scrBuild(u.cabs), cabinets: u.cabs.length, ports: new Set(u.cabs.map((c) => c.port)).size, warnings };
  });
}
