// Análise completa do projeto: resultados por equipamento, totais elétricos e lista de material.
import { ampVoltage } from './powerfactor';
import { frameOf, projectorKg } from './db';
import type { Catalog, DbLed } from './db';
import type { LedWallItem, Project, StructureItem, SurfaceItem, TrussItem } from './model';
import { LuxMap, ProjectorResult, analyzeProjector, projectorsOf, surfaceLuxMap, surfacesOf } from './coverage';
import { occludersOf } from './occlusion';
import { LedSpacing, LedWallResult, analyzeLedWall, ledSpacing } from './led';
import { surfaceArea, surfaceSize } from './surface';
import { rowSpecs } from './ledrows';
import { BOARD_TYPES, PowerPlan, powerPlan } from './power';
import { ledDevices, screenCircuits } from './ledpower';
import { cabinetList, ledProjectOf, screenTotals } from './ledproject';
import { analyzeLedProject } from './ledgroup';
import { TRUSS_NOTE, TrussResult, analyzeTruss, projectorsOnTruss, trussWorld } from './truss';
import { boxKg, findJoints, seriesOf, trussPart } from './trussparts';
import { StructureDims, allPieces, structureDims, structurePieces } from './structure';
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

/** Canto, box corner ou base de chão, solto ou de uma estrutura. */
export interface TrussPartResult {
  id: string;
  name: string;
  code: string;
  /** Texto para o material (o box corner indica as vias montadas). */
  label: string;
  kind: 'corner' | 'box' | 'base';
  /** Vias ligadas (para o box corner, os attachments). */
  ways: number;
  kg: number;
  est: boolean;
}

/** Estrutura de truss: medidas reais, pesos e estimativa de carga no chão por perna. */
export interface StructureResult {
  id: string;
  name: string;
  kind: StructureItem['kind'];
  dims: StructureDims;
  /** Peso próprio: troços, cantos e bases. */
  selfKg: number;
  /** Carga pendurada nas vigas (projetores e ledwalls). */
  loadKg: number;
  totalKg: number;
  /** Estimativa da carga no chão por perna (distribuição simples pelos apoios; não é cálculo estrutural). */
  legKg: number[];
  projectors: string[];
  warnings: string[];
}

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
  /** Cablagem de cada ledwall (mesma ordem de `ledWalls`). */
  surfaces: SurfaceResult[];
  /** Quadros elétricos, saídas e fases dos circuitos LED. */
  power: PowerPlan;
  /** Truss: segmentos, peso e projetores pendurados. Inclui as vigas e pernas das estruturas (ids `estrutura:peça`). */
  trusses: TrussResult[];
  /** Cantos, box corners e bases (soltos e das estruturas). */
  trussParts: TrussPartResult[];
  /** Estruturas de truss paramétricas. */
  structures: StructureResult[];
  /** Estrutura de cada ledwall (mesma ordem de `ledWalls`). */
  rigs: RigResult[];
  /** Estrados Prolyte StageDex. */
  stages: StageResult[];
  totals: Totals;
  bom: BomLine[];
  warnings: { item: string; text: string }[];
}

const seriesOfModel = (model: string) => seriesOf(model);

/** Eixo unitário (mundo) de um troço reto. */
function trussAxis(t: TrussItem): [number, number, number] {
  return trussWorld(t, 0).tan;
}

export function analyzeProject(project: Project, cat: Catalog, mapRes: [number, number] = [96, 54]): Analysis {
  const projectors = projectorsOf(project).map((p) => analyzeProjector(p, project, cat));
  const ledWalls = project.items
    .filter((i): i is LedWallItem => i.type === 'ledwall')
    .map((l) => analyzeLedWall(l, cat, project.settings));
  const ledSp = ledSpacing(project.items.filter((i): i is LedWallItem => i.type === 'ledwall'), ledWalls);
  // A luz pára no primeiro obstáculo (tela, ledwall, estrado): os obstáculos calculam-se uma vez para todas as superfícies.
  const occ = occludersOf(project, cat);
  const surfaces = surfacesOf(project).map((s: SurfaceItem) => ({
    id: s.id, name: s.name, shape: s.shape, ...surfaceSize(s), area: surfaceArea(s),
    map: surfaceLuxMap(s, project, cat, mapRes[0], mapRes[1], occ),
  }));

  // Peças de truss: as soltas e as geradas pelas estruturas. Os troços analisam-se todos da mesma maneira.
  const pieces = allPieces(project);
  const kgOf = (p: { model: string; frame?: boolean }): number => projectorKg(cat.projector(p.model), p);
  const trusses = pieces.filter((p) => p.type === 'truss').map((t) => analyzeTruss(t, project, kgOf));
  const joints = findJoints(pieces);
  const trussParts: TrussPartResult[] = pieces.filter((p) => p.type === 'trusspart').map((p) => {
    const type = trussPart(p.part);
    const ways = joints.filter((j) => j.a.owner === p.id || j.b.owner === p.id).length;
    const box = type.kind === 'box';
    return {
      id: p.id, name: p.name, code: type.code, kind: type.kind, ways,
      label: `${type.code} — ${type.name}`,
      kg: box ? boxKg(type.series, ways) : type.kg, est: box ? ways === 1 : !!type.est,
    };
  });
  // Nas estruturas, cada projetor conta numa só viga (a mais próxima), para não duplicar junto aos cantos.
  const structItems = project.items.filter((i): i is StructureItem => i.type === 'structure');
  const hung = new Map<string, { beam: string; kg: number; t: number; name: string }[]>();
  for (const s of structItems) {
    const beams = structurePieces(s).filter((p) => p.type === 'truss' && p.id.includes(':viga'));
    const list: { beam: string; kg: number; t: number; name: string; d: number; id: string }[] = [];
    for (const b of beams) if (b.type === 'truss')
      for (const { item, s: at } of projectorsOnTruss(project, b)) {
        const d = Math.hypot(...[0, 1, 2].map((k) => item.pos[k] - (b.pos[k] + (trussAxis(b)[k] * at))));
        const prev = list.find((x) => x.id === item.id);
        if (prev && prev.d <= d) continue;
        if (prev) list.splice(list.indexOf(prev), 1);
        list.push({ beam: b.id, kg: kgOf(item), t: Math.min(1, Math.max(0, at / b.length + 0.5)), name: item.name, d, id: item.id });
      }
    hung.set(s.id, list);
    for (const b of beams) {
      const r = trusses.find((x) => x.id === b.id)!, mine = list.filter((x) => x.beam === b.id);
      r.projectors = mine.map((x) => x.name);
      r.loadKg = mine.reduce((a, x) => a + x.kg, 0);
    }
  }

  const rigs = project.items.filter((i): i is LedWallItem => i.type === 'ledwall')
    .map((w) => analyzeRig(w, cat.led(w.panel), project, (id) => { const p = project.items.find((i) => i.id === id) as { model?: string; frame?: boolean } | undefined; return projectorKg(cat.projector(p?.model ?? ''), p ?? {}); }, rowSpecs(w, cat)));
  // Ledwalls penduradas numa truss somam-se à carga dessa truss.
  for (const r of rigs) {
    const w = project.items.find((i) => i.id === r.id) as LedWallItem;
    const t = r.mode === 'flown' && w.rig?.truss ? trusses.find((x) => x.id === w.rig!.truss) : undefined;
    if (t) { t.loadKg += r.ledKg + r.hardwareKg; t.projectors.push(`${r.name} (LED)`); }
  }

  const stages = project.items.filter(isStage).map(analyzeStage);

  // Estruturas: peso próprio, carga pendurada e estimativa por perna (cada viga reparte pelas duas pontas).
  const structures: StructureResult[] = structItems.map((s) => {
    const dims = structureDims(s), mine = (id: string) => id.startsWith(`${s.id}:`);
    const tr = trusses.filter((t) => mine(t.id)), pt = trussParts.filter((p) => mine(p.id));
    const legs = s.kind === 'box4' ? 4 : 2, legKg = new Array<number>(legs).fill(0);
    for (let n = 0; n < legs; n++)
      legKg[n] = (tr.find((t) => t.id === `${s.id}:perna-${n + 1}`)?.weightKg ?? 0)
        + pt.filter((p) => p.id === `${s.id}:canto-${n + 1}` || p.id === `${s.id}:base-${n + 1}`).reduce((a, p) => a + p.kg, 0);
    // Nós por viga: [ponta do lado negativo do eixo, ponta do lado positivo], como índices de perna.
    const ends: Record<string, [number, number]> = s.kind === 'box4'
      ? { 'viga-f': [0, 1], 'viga-t': [3, 2], 'viga-e': [0, 3], 'viga-d': [1, 2] }
      : { 'viga-f': [0, 1] };
    const list = hung.get(s.id) ?? [];
    for (const [key, [a, b]] of Object.entries(ends)) {
      const r = tr.find((t) => t.id === `${s.id}:${key}`);
      if (!r) continue;
      const proj = list.filter((x) => x.beam === r.id), projKg = proj.reduce((x, y) => x + y.kg, 0);
      // Peso próprio e outras cargas (ledwalls) a meias; projetores pela posição na viga.
      const even = r.weightKg + (r.loadKg - projKg);
      legKg[a] += even / 2; legKg[b] += even / 2;
      for (const x of proj) { legKg[a] += x.kg * (1 - x.t); legKg[b] += x.kg * x.t; }
    }
    const selfKg = tr.reduce((a, t) => a + t.weightKg, 0) + pt.reduce((a, p) => a + p.kg, 0);
    const loadKg = tr.reduce((a, t) => a + t.loadKg, 0);
    const warnings: string[] = [];
    if (dims.adjusted) warnings.push(`Medidas ajustadas aos comprimentos de catálogo: ${dims.width.toFixed(2)} × ${s.kind === 'box4' ? `${dims.depth.toFixed(2)} × ` : ''}${dims.height.toFixed(2)} m por fora.`);
    if (!s.base) warnings.push('Estrutura sem bases de chão nas pernas.');
    if (!seriesOfModel(s.model)) warnings.push('Este modelo de truss não tem cantos na base de dados: a estrutura usa H30V.');
    return { id: s.id, name: s.name, kind: s.kind, dims, selfKg, loadKg, totalKg: selfKg + loadKg, legKg, projectors: tr.flatMap((t) => t.projectors), warnings };
  });
  const mixed = joints.filter((j) => j.mixed);

  // Ecrãs do LED Project: tiles, área, peso e corrente dos circuitos (a cena 3D já não leva ledwalls com circuitos).
  const cabs = cabinetList(project, cat), lpr = ledProjectOf(project), pplan = powerPlan(project, screenCircuits(project, cat));
  const lpTotals = lpr.screens.map((sc) => screenTotals(sc, cabs));
  const lpPanels = lpTotals.reduce((a, t) => a + t.pieces, 0), lpAreaM2 = lpTotals.reduce((a, t) => a + t.areaM2, 0), lpKg = lpTotals.reduce((a, t) => a + t.kg, 0);
  const lpPowerW = pplan.circuits.reduce((a, c) => a + c.watts, 0);
  // Ledwalls enviados do LED Project contam-se pelo ecrã de origem: do 3D só entra a estrutura.
  const fromScreen = (i: LedWallItem | undefined): boolean => !!i?.source && lpr.screens.some((s) => s.id === i.source!.screen);
  const own = ledWalls.filter((l) => !fromScreen(project.items.find((i) => i.id === l.id) as LedWallItem | undefined));
  // Controladoras LED dos ecrãs do LED Project e restante equipamento do diagrama de sinal.
  const devices = ledDevices(project, cat);
  const devicePowerW = [...devices].reduce((a, [id, qty]) => a + (cat.device(id)?.powerW ?? 0) * qty, 0);

  const powerMaxW =
    projectors.reduce((a, p) => a + p.powerW, 0) + own.reduce((a, l) => a + l.powerMaxW, 0) + devicePowerW + lpPowerW;
  const currentA = powerMaxW / ampVoltage(project.settings);
  const totals: Totals = {
    projectors: projectors.length,
    ledPanels: own.reduce((a, l) => a + l.panels, 0) + lpPanels,
    ledAreaM2: own.reduce((a, l) => a + l.areaM2, 0) + lpAreaM2,
    powerMaxW,
    currentA,
    perPhaseA: currentA / 3,
    weightKg: projectors.reduce((a, p) => a + p.weightKg, 0) + own.reduce((a, l) => a + l.weightKg, 0) + lpKg + trusses.reduce((a, t) => a + t.weightKg, 0) + trussParts.reduce((a, p) => a + p.kg, 0) + rigs.reduce((a, r) => a + r.hardwareKg + r.ballastKg, 0) + stages.reduce((a, s) => a + s.weightKg, 0),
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
      if (d && !fromScreen(item)) {
        const perModel = new Map<DbLed, number>();
        for (const r of rowSpecs(item, cat)) perModel.set(r.panel, (perModel.get(r.panel) ?? 0) + Math.round(item.cols));
        for (const [pn, qty] of perModel) push('Painel LED', pn.brand, pn.model, qty);
      }
    }
  }

  for (const t of trusses)
    for (const sg of t.segments)
      push('Truss', t.type.brand, `${t.type.model} ${t.arcDeg ? `curva R ${Math.abs(t.radius)} m, ` : ''}${sg.len} m`, sg.qty);

  // Cantos, box corners (com os attachments das vias montadas) e bases.
  for (const p of trussParts) {
    push('Truss', 'Prolyte', p.label, 1);
    if (p.kind === 'box' && p.ways) push('Truss', 'Prolyte', `Attachment de box corner ${p.code.replace('BOX-', '')} (4 meios acopladores CCS6-651)`, p.ways);
  }
  // Ligações: juntas entre peças e entre segmentos do mesmo troço. Com base ou box corner só leva cavilhas e freios.
  const inner = trusses.reduce((a, t) => a + Math.max(0, t.segments.reduce((n, sg) => n + sg.qty, 0) - 1), 0);
  const full = joints.filter((j) => !j.half).length + inner, half = joints.filter((j) => j.half).length;
  if (trussParts.length || joints.length) {
    if (full) push('Truss', 'Prolyte', 'CCS6-600 — acoplador cónico', full * 4);
    push('Truss', 'Prolyte', 'CCS6-603 — cavilha', full * 8 + half * 4);
    push('Truss', 'Prolyte', 'CCS6-605 — freio (R-spring)', full * 8 + half * 4);
  }

  // Os pilares de truss entram na lista «Truss» (por marca); o resto da estrutura fica em «Estrutura LED».
  for (const r of rigs) for (const l of r.bom) {
    const tr = /^Truss (Prolyte|Global Truss) (.+) \(pilar\)$/.exec(l.name);
    if (tr) push('Truss', tr[1], `${tr[2]} (pilar)`, l.qty);
    else push('Estrutura LED', '—', l.name, l.qty);
  }
  for (const st of stages) for (const l of st.bom) push('Estrado', 'Prolyte', l.name, l.qty);

  // Tiles do LED Project por modelo.
  for (const [id, qty] of lpTotals.flatMap((t) => t.byCabinet).reduce((m, b) => m.set(b.id, (m.get(b.id) ?? 0) + b.count), new Map<string, number>())) {
    const c = cabs.find((x) => x.id === id);
    if (c) push('Painel LED', c.brand, `${c.model} (${c.res[0]}px/${c.res[1]}px)`, qty);
  }
  for (const [id, qty] of devices) {
    const d = cat.device(id)!;
    push(d.category, d.brand, d.model, qty);
  }
  // Quadros elétricos e cabos de alimentação dos circuitos LED.
  for (const b of pplan.boards.filter((x) => x.used > 0)) push('Quadro elétrico', '—', `${b.board.name} — ${b.board.amps} A ${b.board.phases === 3 ? 'trifásico' : 'monofásico'}`, 1);
  const boardsByType = new Map<string, number>();
  for (const b of pplan.boards) boardsByType.set(b.board.type, (boardsByType.get(b.board.type) ?? 0) + 1);
  const socaUsed = new Set(pplan.circuits.filter((c) => c.slot?.kind === 'soca').map((c) => `${c.slot!.board}:${c.slot!.outlet}`));
  if (socaUsed.size) push('Cabo', '—', 'Multicore Socapex 19 pinos + breakout 6× (por saída usada)', socaUsed.size);
  const cee = pplan.circuits.filter((c) => c.slot && c.slot.kind !== 'soca').length;
  if (cee) push('Cabo', '—', 'Cabo de alimentação 16 A (CEE / Schuko)', cee);

  // Stock: unidades usadas no projeto contra as que existem (só quando a base de dados traz o stock).
  const stockWarnings: { item: string; text: string }[] = [];
  const used = new Map<string, number>(), usedLens = new Map<string, number>();
  for (const it of project.items) if (it.type === 'projector') {
    used.set(it.model, (used.get(it.model) ?? 0) + 1);
    if (it.lens) usedLens.set(it.lens, (usedLens.get(it.lens) ?? 0) + 1);
  }
  for (const [id, n] of used) { const p = cat.projector(id); if (p?.stock !== undefined && n > p.stock) stockWarnings.push({ item: 'Stock', text: `${p.brand} ${p.model}: ${n} no projeto e ${p.stock} em stock.` }); }
  for (const [id, n] of usedLens) { const l = cat.lens(id); if (l?.stock !== undefined && n > l.stock) stockWarnings.push({ item: 'Stock', text: `Lente ${l.brand} ${l.model}: ${n} no projeto e ${l.stock} em stock.` }); }
  for (const [type, n] of boardsByType) { const t = BOARD_TYPES[type]; if (t && n > t.stock) stockWarnings.push({ item: 'Stock', text: `${t.name}: ${n} no projeto e ${t.stock} em stock.` }); }
  const anAll = analyzeLedProject(lpr, cabs, cat, project.settings), seenWarn = new Set<string>();
  // ecrãs que partilham o sinal repetem os mesmos avisos de sinal: mostra-se cada texto uma vez
  const screenWarnings = lpr.screens.flatMap((s) => {
    const an = anAll.get(s.id)!;
    return [...an.warnings, ...an.powerWarnings].filter((t) => !t.startsWith('Sem controladora') && !seenWarn.has(t) && (seenWarn.add(t), true)).map((text) => ({ item: s.name, text }));
  });
  const warnings = [
    ...stockWarnings,
    ...projectors.flatMap((p) => p.warnings.map((text) => ({ item: p.name, text }))),
    ...ledWalls.flatMap((l) => l.warnings.map((text) => ({ item: l.name, text }))),
    ...screenWarnings,
    ...pplan.warnings.map((text) => ({ item: 'Energia', text })),
    ...trusses.flatMap((t) => t.warnings.map((text) => ({ item: t.name, text }))),
    ...structures.flatMap((s) => s.warnings.map((text) => ({ item: s.name, text }))),
    ...(mixed.length ? [{ item: 'Truss', text: `${mixed.length} junta${mixed.length > 1 ? 's' : ''} com peças de séries diferentes (30 e 40 não ligam diretamente).` }] : []),
    ...(trusses.length || trussParts.length ? [{ item: 'Truss', text: TRUSS_NOTE }] : []),
    ...rigs.flatMap((r) => r.problems.map((text) => ({ item: r.name, text: `Estrutura NÃO SEGURA: ${text}` }))),
    ...rigs.flatMap((r) => r.warnings.filter((t) => /máximo/.test(t)).map((text) => ({ item: r.name, text }))),
    ...(rigs.some((r) => r.mode !== 'none') ? [{ item: 'Estrutura', text: RIG_NOTE }] : []),
    ...stages.flatMap((st) => st.warnings.map((text) => ({ item: st.name, text }))),
    ...(stages.length ? [{ item: 'Estrados', text: STAGE_NOTE }] : []),
  ];
  return { projectors, ledWalls, ledSpacing: ledSp, power: pplan, trusses, trussParts, structures, rigs, stages, surfaces, totals, bom: [...lines.values()], warnings };
}
