// Controladoras do LED Project com cada cabinet na porta, na ordem da cadeia e na posição (px) relativa ao canto da sua região.
import type { Catalog } from './db';
import type { Project } from './model';
import { analyzeLedProject } from './ledgroup';
import { cabinetList, ledProjectOf, type CabinetDef } from './ledproject';
import { layoutCanvas } from './ledprojectcanvas';
import type { ScrCabinet } from './scr';

export interface LedUnit {
  /** Índice global da controladora no projeto (0, 1, 2…). */
  k: number; model: string;
  /** Tamanho da região de sinal da controladora (px). */
  w: number; h: number;
  cabs: ScrCabinet[];
}

export function ledUnits(project: Project, cat: Catalog, pieces?: CabinetDef[]): LedUnit[] {
  const lp = ledProjectOf(project), cabs = cabinetList(project, cat, pieces), lay = layoutCanvas(lp.screens, cabs, lp.canvas.gap);
  if (!lay.w || !lay.h) return [];
  const an = analyzeLedProject(lp, cabs, cat, project.settings);
  // O índice na porta continua ao longo dos ecrãs que a cadeia atravessa.
  const units = new Map<number, LedUnit & { ports: Map<number, number>; depth: Map<number, number> }>();
  lp.screens.forEach((scr, i) => {
    const sc = lay.screens[i], a = an.get(scr.id);
    if (!sc?.w || !a) return;
    const rect = new Map(sc.pieces.map((p) => [p.id, p.rect]));
    for (const un of a.units) {
      if (!un.pieces) continue;
      const k = a.group.base + un.index;
      const u = units.get(k) ?? { k, model: a.processor?.model ?? '', w: un.gw, h: un.gh, cabs: [] as ScrCabinet[], ports: new Map<number, number>(), depth: new Map<number, number>() };
      units.set(k, u);
      un.chains.forEach((ci, order) => {
        const chain = a.data[ci];
        if (!chain?.pieces.length) return;
        if (!u.ports.has(ci)) u.ports.set(ci, order);
        for (const id of chain.pieces) {
          const r = rect.get(id);
          if (!r) continue;
          const idx = u.depth.get(ci) ?? 0;
          u.depth.set(ci, idx + 1);
          u.cabs.push({ port: u.ports.get(ci)!, idx, x: Math.round(a.group.ox + r.x - un.gx), y: Math.round(r.y - un.gy), w: r.w, h: r.h });
        }
      });
    }
  });
  return [...units.values()].sort((a, b) => a.k - b.k).filter((u) => u.cabs.length).map(({ k, model, w, h, cabs: c }) => ({ k, model, w, h, cabs: c }));
}
