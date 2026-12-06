// Preset de Advanced Output do Resolume para os ecrãs do LED Project: o canvas (todos os ecrãs lado a lado, em px)
// e uma slice por região de sinal, ou seja, por controladora, como no pixel map. Entrada e saída iguais: sai píxel a píxel.
import type { Catalog } from './db';
import type { Project } from './model';
import { analyzeLedProject } from './ledgroup';
import { CabinetDef, cabinetList, ledProjectOf } from './ledproject';
import { layoutCanvas } from './ledprojectcanvas';
import { resolumeXml } from './ledcanvas';
import { sourceLetter } from './ledview';

export interface ResolumeSlice { name: string; x: number; y: number; w: number; h: number }
export interface LedResolume { size: [number, number]; slices: ResolumeSlice[] }

/** Canvas e slices do projeto, ou null se não há nenhum ecrã com peças. */
export function ledResolume(project: Project, cat: Catalog, pieces?: CabinetDef[]): LedResolume | null {
  const lp = ledProjectOf(project), cabs = cabinetList(project, cat, pieces), lay = layoutCanvas(lp.screens, cabs, lp.canvas.gap);
  if (!lay.w || !lay.h) return null;
  const an = analyzeLedProject(lp, cabs, cat, project.settings), drawn = new Set<number>(), slices: ResolumeSlice[] = [];
  lp.screens.forEach((scr, i) => {
    const sc = lay.screens[i], a = an.get(scr.id);
    if (!sc?.w || !a) return;
    for (const un of a.units) {
      if (!un.pieces) continue;
      const k = a.group.base + un.index;
      if (drawn.has(k)) continue; // uma controladora que serve vários ecrãs tem uma só slice, com a região inteira
      drawn.add(k);
      slices.push({ name: `Source ${sourceLetter(k)} #${k + 1} - ${a.processor?.model ?? 'Controladora'}`, x: sc.x - a.group.ox + un.gx, y: sc.y + un.gy, w: un.gw, h: un.gh });
    }
  });
  return slices.length ? { size: [lay.w, lay.h], slices } : null;
}

export const ledResolumeXml = (name: string, r: LedResolume): string =>
  resolumeXml(name, r.size, r.slices.map((s) => ({ ...s, id: s.name, cx: s.x + s.w / 2, cy: s.y + s.h / 2, hm: 0 })));
