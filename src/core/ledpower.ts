// Consumos dos ecrãs do LED Project: circuitos de corrente para o plano de quadros e equipamento que consome.
import type { Catalog } from './db';
import type { Project } from './model';
import { cabinetList, ledProjectOf } from './ledproject';
import { analyzeLedProject } from './ledgroup';
import { analyzeScreen } from './ledsignal';
import type { CircuitLoad } from './power';

/** Circuitos de corrente dos ecrãs (chave `idEcrã:n.º`, como os pins); as cadeias vazias não contam. */
export function screenCircuits(project: Project, cat: Catalog): CircuitLoad[] {
  const cabs = cabinetList(project, cat), out: CircuitLoad[] = [];
  for (const s of ledProjectOf(project).screens) {
    const an = analyzeScreen(s, cabs, cat, project.settings);
    an.power.forEach((c, i) => {
      if (c.pieces.length) out.push({ key: `${s.id}:${i}`, wall: s.id, wallName: s.name, index: i, watts: c.watts });
    });
  }
  return out;
}

/** Controladoras dos ecrãs (principais, backup e reservas) mais o restante equipamento do diagrama de sinal: id → quantidade. */
export function ledDevices(project: Project, cat: Catalog): Map<string, number> {
  const devices = new Map<string, number>();
  const add = (d: { id: string } | null | undefined, n: number) => { if (d && n > 0) devices.set(d.id, (devices.get(d.id) ?? 0) + n); };
  const cabs = cabinetList(project, cat), lp = ledProjectOf(project), all = analyzeLedProject(lp, cabs, cat, project.settings);
  for (const s of lp.screens) {
    const an = all.get(s.id) ?? analyzeScreen(s, cabs, cat, project.settings);
    add(an.processor, an.processorsNeeded);
    add(an.backup.processor, an.backup.processors);
    add(an.spares.processor, an.spares.count);
  }
  for (const n of project.diagram?.nodes ?? []) {
    const d = n.kind === 'device' ? cat.device(n.device ?? '') : undefined;
    if (d && !d.led) add(d, 1);
  }
  return devices;
}
