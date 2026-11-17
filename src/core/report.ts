// Análise completa do projeto: resultados por equipamento, totais elétricos e lista de material.
import type { Catalog } from './db';
import type { LedWallItem, Project, SurfaceItem } from './model';
import { LuxMap, ProjectorResult, analyzeProjector, projectorsOf, surfaceLuxMap, surfacesOf } from './coverage';
import { LedSpacing, LedWallResult, analyzeLedWall, ledSpacing } from './led';
import { surfaceArea, surfaceSize } from './surface';
import { WiringResult, analyzeWiring } from './wiring';

export interface SurfaceResult {
  id: string;
  name: string;
  shape: string;
  w: number;
  h: number;
  area: number;
  map: LuxMap;
}

export interface BomLine { qty: number; kind: string; brand: string; model: string }

export interface Totals {
  projectors: number;
  ledPanels: number;
  ledAreaM2: number;
  powerMaxW: number;
  currentA: number;
  /** Corrente por fase assumindo carga repartida por três fases. */
  perPhaseA: number;
  weightKg: number;
  btuH: number;
}

export interface Analysis {
  projectors: ProjectorResult[];
  ledWalls: LedWallResult[];
  /** Altura ao chão e distância às paredes vizinhas (mesma ordem de `ledWalls`). */
  ledSpacing: LedSpacing[];
  /** Cablagem de cada parede LED (mesma ordem de `ledWalls`). */
  wiring: WiringResult[];
  surfaces: SurfaceResult[];
  totals: Totals;
  bom: BomLine[];
  warnings: { item: string; text: string }[];
}

export function analyzeProject(project: Project, cat: Catalog, mapRes: [number, number] = [96, 54]): Analysis {
  const projectors = projectorsOf(project).map((p) => analyzeProjector(p, project, cat));
  const ledWalls = project.items
    .filter((i): i is LedWallItem => i.type === 'ledwall')
    .map((l) => analyzeLedWall(l, cat, project.settings));
  const ledSp = ledSpacing(project.items.filter((i): i is LedWallItem => i.type === 'ledwall'), ledWalls);
  const wiring = project.items
    .filter((i): i is LedWallItem => i.type === 'ledwall')
    .map((l) => analyzeWiring(l, cat, project.settings))
    .filter((w): w is WiringResult => w !== null);
  const surfaces = surfacesOf(project).map((s: SurfaceItem) => ({
    id: s.id, name: s.name, shape: s.shape, ...surfaceSize(s), area: surfaceArea(s),
    map: surfaceLuxMap(s, project, cat, mapRes[0], mapRes[1]),
  }));

  // Controladoras LED pedidas pela cablagem e restante equipamento do diagrama de sinal.
  const devices = new Map<string, number>();
  for (const w of wiring) if (w.processor) devices.set(w.processor.id, (devices.get(w.processor.id) ?? 0) + w.processorsNeeded);
  for (const n of project.diagram?.nodes ?? []) {
    const d = n.kind === 'device' ? cat.device(n.device ?? '') : undefined;
    if (d && !d.led) devices.set(d.id, (devices.get(d.id) ?? 0) + 1);
  }
  const devicePowerW = [...devices].reduce((a, [id, qty]) => a + (cat.device(id)?.powerW ?? 0) * qty, 0);

  const powerMaxW =
    projectors.reduce((a, p) => a + p.powerW, 0) + ledWalls.reduce((a, l) => a + l.powerMaxW, 0) + devicePowerW;
  const currentA = powerMaxW / project.settings.mainsVoltage;
  const totals: Totals = {
    projectors: projectors.length,
    ledPanels: ledWalls.reduce((a, l) => a + l.panels, 0),
    ledAreaM2: ledWalls.reduce((a, l) => a + l.areaM2, 0),
    powerMaxW,
    currentA,
    perPhaseA: currentA / 3,
    weightKg: projectors.reduce((a, p) => a + p.weightKg, 0) + ledWalls.reduce((a, l) => a + l.weightKg, 0),
    btuH: powerMaxW * 3.412,
  };

  const lines = new Map<string, BomLine>();
  const push = (kind: string, brand: string, model: string, qty: number) => {
    const key = `${kind}|${brand}|${model}`;
    const l = lines.get(key);
    if (l) l.qty += qty;
    else lines.set(key, { qty, kind, brand, model });
  };
  for (const item of project.items) {
    if (item.type === 'projector') {
      const p = cat.projector(item.model), l = cat.lens(item.lens);
      if (p) push('Projetor', p.brand, p.model, 1);
      if (l) push('Lente', l.brand, l.model, 1);
    } else if (item.type === 'ledwall') {
      const d = cat.led(item.panel);
      if (d) push('Painel LED', d.brand, d.model, Math.round(item.cols) * Math.round(item.rows));
    }
  }

  for (const [id, qty] of devices) {
    const d = cat.device(id)!;
    push(d.category, d.brand, d.model, qty);
  }

  const warnings = [
    ...projectors.flatMap((p) => p.warnings.map((text) => ({ item: p.name, text }))),
    ...ledWalls.flatMap((l) => l.warnings.map((text) => ({ item: l.name, text }))),
    ...wiring.flatMap((w) => w.warnings.filter((t) => !t.startsWith('Sem controladora')).map((text) => ({ item: w.name, text }))),
  ];
  return { projectors, ledWalls, ledSpacing: ledSp, wiring, surfaces, totals, bom: [...lines.values()], warnings };
}
