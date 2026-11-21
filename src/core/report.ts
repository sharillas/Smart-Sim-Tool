// Análise completa do projeto: resultados por equipamento, totais elétricos e lista de material.
import { frameOf, projectorKg } from './db';
import type { Catalog } from './db';
import type { LedWallItem, Project, SurfaceItem, TrussItem } from './model';
import { LuxMap, ProjectorResult, analyzeProjector, projectorsOf, surfaceLuxMap, surfacesOf } from './coverage';
import { LedSpacing, LedWallResult, analyzeLedWall, ledSpacing } from './led';
import { surfaceArea, surfaceSize } from './surface';
import { WiringResult, analyzeWiring } from './wiring';
import { PowerPlan, powerPlan } from './power';
import { TRUSS_NOTE, TrussResult, analyzeTruss } from './truss';
import { RIG_NOTE, RigResult, analyzeRig } from './rigging';
import { STAGE_NOTE, StageResult, analyzeStage, isStage } from './stagedex';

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
  /** Quadros elétricos, saídas e fases dos circuitos LED. */
  power: PowerPlan;
  /** Truss: segmentos, peso e projetores pendurados. */
  trusses: TrussResult[];
  /** Estrutura de cada parede LED (mesma ordem de `ledWalls`). */
  rigs: RigResult[];
  /** Estrados Prolyte StageDex. */
  stages: StageResult[];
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

  const trusses = project.items.filter((i): i is TrussItem => i.type === 'truss')
    .map((t) => analyzeTruss(t, project, (p) => projectorKg(cat.projector(p.model), p)));

  const rigs = project.items.filter((i): i is LedWallItem => i.type === 'ledwall')
    .map((w) => analyzeRig(w, cat.led(w.panel), project, (id) => { const p = project.items.find((i) => i.id === id) as { model?: string; frame?: boolean } | undefined; return projectorKg(cat.projector(p?.model ?? ''), p ?? {}); }));
  // Paredes penduradas numa truss somam-se à carga dessa truss.
  for (const r of rigs) {
    const w = project.items.find((i) => i.id === r.id) as LedWallItem;
    const t = r.mode === 'flown' && w.rig?.truss ? trusses.find((x) => x.id === w.rig!.truss) : undefined;
    if (t) { t.loadKg += r.ledKg + r.hardwareKg; t.projectors.push(`${r.name} (LED)`); }
  }

  const stages = project.items.filter(isStage).map(analyzeStage);

  // Controladoras LED pedidas pela cablagem e restante equipamento do diagrama de sinal.
  const devices = new Map<string, number>();
  const addDev = (d: { id: string } | null | undefined, n: number) => { if (d && n > 0) devices.set(d.id, (devices.get(d.id) ?? 0) + n); };
  for (const w of wiring) {
    addDev(w.processor, w.processorsNeeded);
    addDev(w.backup.processor, w.backup.processors);
    addDev(w.spares.processor, w.spares.count);
    if (w.fiber) addDev(w.fiber.converter, w.fiber.units);
  }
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
    weightKg: projectors.reduce((a, p) => a + p.weightKg, 0) + ledWalls.reduce((a, l) => a + l.weightKg, 0) + trusses.reduce((a, t) => a + t.weightKg, 0) + rigs.reduce((a, r) => a + r.hardwareKg + r.ballastKg, 0) + stages.reduce((a, s) => a + s.weightKg, 0),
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
      const f = frameOf(p, item);
      if (p && f && !f.integrated) push('Frame de rigging', p.brand, f.order ? `${f.name} (${f.order})` : f.name, 1);
    } else if (item.type === 'ledwall') {
      const d = cat.led(item.panel);
      if (d) push('Painel LED', d.brand, d.model, Math.round(item.cols) * Math.round(item.rows));
    }
  }

  for (const t of trusses)
    for (const sg of t.segments)
      push('Truss', t.type.brand, `${t.type.model} ${t.arcDeg ? `curva R ${Math.abs(t.radius)} m, ` : ''}${sg.len} m`, sg.qty);

  for (const r of rigs) for (const l of r.bom) push('Estrutura LED', '—', l.name, l.qty);
  for (const st of stages) for (const l of st.bom) push('Estrado', 'Prolyte', l.name, l.qty);

  for (const [id, qty] of devices) {
    const d = cat.device(id)!;
    push(d.category, d.brand, d.model, qty);
  }
  for (const w of wiring)
    if (w.fiber?.links.length)
      push('Cabo', '—', `Fibra LC duplex ${w.fiber.mode === 'SM' ? 'single mode OS2' : 'multimode OM3/OM4'} ${w.fiber.lengthM} m`, w.fiber.links.length);

  // Quadros elétricos e cabos de alimentação dos circuitos LED.
  const pplan = powerPlan(project, wiring);
  for (const b of pplan.boards) push('Quadro elétrico', '—', `${b.board.name} — ${b.board.amps} A ${b.board.phases === 3 ? 'trifásico' : 'monofásico'}`, 1);
  const socaUsed = new Set(pplan.circuits.filter((c) => c.slot?.kind === 'soca').map((c) => `${c.slot!.board}:${c.slot!.outlet}`));
  if (socaUsed.size) push('Cabo', '—', 'Multicore Socapex 19 pinos + breakout 6× (por saída usada)', socaUsed.size);
  const cee = pplan.circuits.filter((c) => c.slot && c.slot.kind !== 'soca').length;
  if (cee) push('Cabo', '—', 'Cabo de alimentação 16 A (CEE / Schuko)', cee);

  const warnings = [
    ...projectors.flatMap((p) => p.warnings.map((text) => ({ item: p.name, text }))),
    ...ledWalls.flatMap((l) => l.warnings.map((text) => ({ item: l.name, text }))),
    ...wiring.flatMap((w) => w.warnings.filter((t) => !t.startsWith('Sem controladora')).map((text) => ({ item: w.name, text }))),
    ...pplan.warnings.map((text) => ({ item: 'Energia', text })),
    ...trusses.flatMap((t) => t.warnings.map((text) => ({ item: t.name, text }))),
    ...(trusses.length ? [{ item: 'Truss', text: TRUSS_NOTE }] : []),
    ...rigs.flatMap((r) => r.problems.map((text) => ({ item: r.name, text: `Estrutura NÃO SEGURA: ${text}` }))),
    ...rigs.flatMap((r) => r.warnings.filter((t) => /máximo/.test(t)).map((text) => ({ item: r.name, text }))),
    ...(rigs.some((r) => r.mode !== 'none') ? [{ item: 'Estrutura', text: RIG_NOTE }] : []),
    ...stages.flatMap((st) => st.warnings.map((text) => ({ item: st.name, text }))),
    ...(stages.length ? [{ item: 'Estrados', text: STAGE_NOTE }] : []),
  ];
  return { projectors, ledWalls, ledSpacing: ledSp, wiring, power: pplan, trusses, rigs, stages, surfaces, totals, bom: [...lines.values()], warnings };
}
