// LED Project: sinal (cadeias por porta, controladoras, backup) e corrente (circuitos) de um ecrã de peças livres.
// Independente de `wiring.ts` (3D): só reaproveita funções puras de capacidade.
import { ampVoltage } from './powerfactor';
import type { Catalog, DbDevice } from './db';
import type { Corner, LedWiring, Settings } from './model';
import { CIRCUIT_LOAD } from './led';
import { inputLimit, portCapacity } from './wiring';
import { Box, CabinetDef, LedScreen, Piece, pieceBox, screenTotals } from './ledproject';
import { layoutCanvas } from './ledprojectcanvas';
import { axisCuts, signalRegions } from './ledregions';
import { screenWiringOf } from './ledwiring';

/** Uma peça com o cabinet e a caixa em mm, pronta para ordenar e medir. */
export interface SigItem { pc: Piece; cab: CabinetDef; box: Box }

const EPS = 1e-6;

/**
 * Faixas de peças a percorrer: por colunas (`dir = 'v'`) ou por linhas ('h'), a partir do canto de início.
 * Peças cujos intervalos se sobrepõem de forma estrita pertencem à mesma faixa (dois triângulos complementares ficam juntos).
 */
export function orderedLines(items: SigItem[], start: Corner, dir: 'v' | 'h'): SigItem[][] {
  const fromLeft = start[1] === 'l', fromBottom = start[0] === 'b';
  const along = (b: Box): number => (fromLeft ? b.x : -(b.x + b.w));
  const up = (b: Box): number => (fromBottom ? b.y : -(b.y + b.h));
  const prim = dir === 'v' ? along : up, sec = dir === 'v' ? up : along;
  const size = (b: Box): number => (dir === 'v' ? b.w : b.h);
  const sorted = [...items].sort((a, b) => prim(a.box) - prim(b.box) || sec(a.box) - sec(b.box));
  const lines: { end: number; items: SigItem[] }[] = [];
  for (const it of sorted) {
    const p0 = prim(it.box), last = lines[lines.length - 1];
    if (last && p0 < last.end - EPS) { last.items.push(it); last.end = Math.max(last.end, p0 + size(it.box)); }
    else lines.push({ end: p0 + size(it.box), items: [it] });
  }
  return lines.map((l) => l.items.sort((a, b) => sec(a.box) - sec(b.box) || prim(a.box) - prim(b.box)));
}

/**
 * Cadeias automáticas: cada cadeia leva faixas inteiras em serpentina enquanto `fits` aceitar a cadeia; uma faixa
 * que nunca cabe sozinha parte-se em troços. Em grelha regular o resultado é o de `autoChains` do 3D.
 */
export function autoPieceChains(items: SigItem[], start: Corner, dir: 'v' | 'h', fits: (chain: SigItem[]) => boolean): string[][] {
  const chains: SigItem[][] = [];
  let cur: SigItem[] = [], n = 0;
  const flush = (): void => { if (cur.length) chains.push(cur); cur = []; n = 0; };
  for (const line of orderedLines(items, start, dir)) {
    if (!fits(line)) {
      flush();
      let seg: SigItem[] = [];
      for (const it of line) {
        if (seg.length && !fits([...seg, it])) { chains.push(seg); seg = []; }
        seg.push(it);
      }
      if (seg.length) chains.push(seg);
      continue;
    }
    const add = n % 2 ? [...line].reverse() : line;
    if (cur.length && !fits([...cur, ...add])) { flush(); cur = [...line]; n = 1; continue; }
    cur = [...cur, ...add]; n++;
  }
  flush();
  return chains.map((c) => c.map((i) => i.pc.id));
}

/** Uma porta de dados: as peças da cadeia e o que ela carrega. */
export interface DataChain {
  pieces: string[];
  /** Píxeis do retângulo que envolve as peças da cadeia (a soma, com passos diferentes). */
  load: number;
  /** Soma das resoluções das peças. */
  sumPx: number;
  /** Fração da capacidade da porta (1 = cheia). */
  usage: number;
  /** Saltos entre peças consecutivas que não se tocam (cabo longo). */
  jumps: number;
}

/** Um circuito de corrente. */
export interface PowerChain { pieces: string[]; watts: number; amps: number; usage: number; jumps: number }

/** Uma controladora principal: as portas que leva e o recorte do canvas que tem de receber (px, origem em cima à esquerda). */
export interface ScreenUnit {
  index: number; chains: number[]; pieces: number; pixels: number; x: number; y: number; w: number; h: number;
  /** A região inteira no canvas do grupo (px): é maior que x/y/w/h quando a controladora serve vários ecrãs. */
  gx: number; gy: number; gw: number; gh: number;
}

export interface ScreenAnalysis {
  processor: DbDevice | null;
  /** Grupo de ecrãs encostados que partilham o corte do sinal: tamanho, posição x do ecrã no grupo e controladoras antes do grupo. */
  group: { size: number; ox: number; base: number };
  /** Sentido das cadeias de sinal usado (o automático escolhe o que gasta menos portas). */
  dataDir: 'v' | 'h';
  /** Limite do sinal de cada controladora (px): fonte, ficha da controladora e o que o utilizador definiu. */
  limit: { w: number; h: number; px: number };
  pxPerPort: number;
  totalPixels: number;
  resX: number;
  resY: number;
  data: DataChain[];
  units: ScreenUnit[];
  processorsNeeded: number;
  backup: { mode: 'none' | 'ports' | 'processor'; ports: number[]; processors: number; processor: DbDevice | null };
  spares: { count: number; processor: DbDevice | null };
  unassignedData: string[];
  power: PowerChain[];
  circuitW: number;
  unassignedPower: string[];
  /** Avisos de sinal e gerais. */
  warnings: string[];
  /** Avisos dos circuitos de corrente. */
  powerWarnings: string[];
}

/** Índices das cadeias com peças (as portas vazias entre controladoras ficam de fora). */
export const usedChains = (an: Pick<ScreenAnalysis, 'data'>): number[] => an.data.flatMap((c, i) => (c.pieces.length ? [i] : []));

/** Duas caixas partilham uma aresta (ou sobrepõem-se): o cabo entre as peças é curto. */
export const boxesAdjacent = (a: Box, b: Box): boolean => {
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return (ox > EPS && oy > -EPS) || (oy > EPS && ox > -EPS);
};

const jumpsOf = (chain: SigItem[]): number => chain.reduce((n, it, i) => (i && !boxesAdjacent(chain[i - 1].box, it.box) ? n + 1 : n), 0);

/** Cadeias manuais: só ids que existem, sem repetir. */
function sanitize(chains: string[][], valid: Set<string>): string[][] {
  const seen = new Set<string>();
  return chains.map((c) => c.filter((id) => valid.has(id) && !seen.has(id) && (seen.add(id), true)));
}

const c0 = (n: number): string => Math.round(n).toLocaleString('pt-PT');

export function analyzeScreen(s: LedScreen, cabs: CabinetDef[], cat: Catalog, settings: Settings): ScreenAnalysis {
  const w = screenWiringOf(s);
  const processor = cat.device(w.processor) ?? null;
  const byId = new Map(cabs.map((c) => [c.id, c]));
  const items: SigItem[] = [];
  let missing = 0;
  for (const pc of s.pieces) {
    const cab = byId.get(pc.cabinet);
    if (cab) items.push({ pc, cab, box: pieceBox(pc, cab) }); else missing++;
  }
  const warnings: string[] = [];
  if (missing) warnings.push(`${missing} peça(s) com cabinet em falta: ficam fora do sinal e da corrente.`);
  const link = { bitDepth: w.bitDepth, fps: w.fps } as LedWiring;
  const pxPerPort = portCapacity(processor, link);
  const circuitW = ampVoltage(settings) * w.circuitA * CIRCUIT_LOAD;
  // Limite do sinal de cada controladora: o menor entre a fonte, a ficha da controladora e o que o utilizador definiu.
  const led = processor?.led;
  const lk = inputLimit(processor, w.input), hz = Math.min(1, 60 / Math.max(1, w.fps));
  const capW = Math.min(led?.maxWidth || Infinity, lk.w, w.srcW || Infinity), capH = Math.min(led?.maxHeight || Infinity, lk.h, w.srcH || Infinity);
  const capPx = Math.floor(Math.min(led?.maxPixels ?? Infinity, lk.px, w.srcW && w.srcH ? w.srcW * w.srcH : Infinity) * hz);
  const eth = led?.ethPorts ?? Infinity;
  const empty = (): ScreenAnalysis => ({
    processor, group: { size: 1, ox: 0, base: 0 }, dataDir: w.dataDir === 'h' ? 'h' : 'v', limit: { w: capW, h: capH, px: capPx }, pxPerPort, totalPixels: 0, resX: 0, resY: 0, data: [], units: [], processorsNeeded: 0,
    backup: { mode: w.backup, ports: [], processors: 0, processor: null }, spares: { count: w.spares, processor: null },
    unassignedData: [], power: [], circuitW, unassignedPower: [], warnings, powerWarnings: [],
  });
  if (!items.length) return empty();

  const totals = screenTotals(s, cabs);
  const rect = new Map(layoutCanvas([s], cabs, 0).screens[0].pieces.map((p) => [p.id, p.rect]));
  const sumPx = (chain: SigItem[]): number => chain.reduce((n, it) => n + (rect.get(it.pc.id)!.w * rect.get(it.pc.id)!.h), 0);
  const bboxPx = (ids: SigItem[]): { x: number; y: number; w: number; h: number } => {
    const rs = ids.map((it) => rect.get(it.pc.id)!);
    const x0 = Math.min(...rs.map((r) => r.x)), y0 = Math.min(...rs.map((r) => r.y));
    return { x: x0, y: y0, w: Math.max(...rs.map((r) => r.x + r.w)) - x0, h: Math.max(...rs.map((r) => r.y + r.h)) - y0 };
  };
  const loadPx = (chain: SigItem[]): number => { if (totals.mixedPitch) return sumPx(chain); const b = bboxPx(chain); return b.w * b.h; };
  const itemById = new Map(items.map((it) => [it.pc.id, it]));
  const pick = (ids: string[]): SigItem[] => ids.map((id) => itemById.get(id)!);

  // Sinal automático: regiões iguais de até 4096 × 2160 px (uma por controladora), portas cheias dentro de cada região e
  // o sentido vertical, de baixo para cima; só passa a horizontal se isso gastar menos portas.
  const manual = w.dataMode === 'manual';
  const rects = items.map((it) => rect.get(it.pc.id)!);
  const x0 = Math.min(...rects.map((r) => r.x)), x1 = Math.max(...rects.map((r) => r.x + r.w));
  const y0 = Math.min(...rects.map((r) => r.y)), y1 = Math.max(...rects.map((r) => r.y + r.h));
  const cellsX = Math.max(1, axisCuts(rects.map((r): [number, number] => [r.x, r.x + r.w])).length - 1);
  const cellsY = Math.max(1, axisCuts(rects.map((r): [number, number] => [r.y, r.y + r.h])).length - 1);
  const fits = (chain: SigItem[]): boolean => loadPx(chain) <= pxPerPort;
  /** Mínimo de portas à capacidade máxima e, com esse número, a menor carga máxima: as portas ficam equilibradas. */
  const balanced = (sub: SigItem[], dir: 'v' | 'h'): string[][] => {
    const full = autoPieceChains(sub, w.dataStart, dir, fits), n = full.length;
    if (n < 2) return full;
    let lo = 0, hi = pxPerPort, best = full;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2), c = autoPieceChains(sub, w.dataStart, dir, (ch) => loadPx(ch) <= mid);
      if (c.length <= n) { best = c; hi = mid; } else lo = mid;
    }
    return best;
  };
  const regionPx = (sub: SigItem[]): number => (totals.mixedPitch ? sumPx(sub) : bboxPx(sub).w * bboxPx(sub).h);
  interface Planned { items: SigItem[]; ix: number; iy: number; chains: string[][] }
  const planFor = (dir: 'v' | 'h'): Planned[] => {
    const need = Math.max(1, w.controllers);
    let nx = Math.min(cellsX, Math.max(1, Math.ceil((x1 - x0) / capW))), ny = Math.min(cellsY, Math.max(1, Math.ceil((y1 - y0) / capH)));
    let last: Planned[] = [];
    for (let guard = 0; guard < 120; guard++) {
      let r = signalRegions(rects, capW, capH, nx, ny);
      if (r === 'x') { if (nx < cellsX) { nx++; continue; } r = signalRegions(rects, Infinity, capH, nx, ny); }
      if (r === 'y') { if (ny < cellsY) { ny++; continue; } r = signalRegions(rects, capW, Infinity, nx, ny); }
      if (typeof r === 'string') r = signalRegions(rects, Infinity, Infinity, nx, ny) as Exclude<ReturnType<typeof signalRegions>, string>;
      last = r.map((g) => { const sub = g.idx.map((i) => items[i]); return { items: sub, ix: g.ix, iy: g.iy, chains: balanced(sub, dir) }; });
      const bad = last.some((g) => g.chains.length > eth || regionPx(g.items) > capPx);
      if (!bad && last.length >= need) break;
      const gx = (x1 - x0) / nx, gy = (y1 - y0) / ny, canX = nx < cellsX, canY = ny < cellsY;
      if (!canX && !canY) break;
      if (canX && (!canY || gx >= gy)) nx++; else ny++;
    }
    return last;
  };
  const total = (p: Planned[]): number => p.reduce((n, g) => n + g.chains.length, 0);
  let dataDir: 'v' | 'h' = w.dataDir === 'h' ? 'h' : 'v', planned: Planned[] = [];
  if (!manual) {
    planned = planFor(dataDir);
    if (w.dataDir === 'auto') { const h = planFor('h'); if (total(h) < total(planned)) { planned = h; dataDir = 'h'; } }
    const nxb = Math.max(...planned.map((g) => g.ix)) + 1, nyb = Math.max(...planned.map((g) => g.iy)) + 1;
    const fx = (g: Planned): number => (w.dataStart[1] === 'l' ? g.ix : nxb - 1 - g.ix), fy = (g: Planned): number => (w.dataStart[0] === 'b' ? nyb - 1 - g.iy : g.iy);
    planned.sort((a, b) => (dataDir === 'v' ? fx(a) - fx(b) || fy(a) - fy(b) : fy(a) - fy(b) || fx(a) - fx(b)));
  }
  // Cada região é uma controladora: as suas cadeias começam na primeira porta dela (portas livres ficam vazias).
  const dataIds: string[][] = [];
  const regionAt: { base: number; count: number }[] = [];
  if (manual) dataIds.push(...sanitize(w.data, new Set(itemById.keys())));
  else {
    let base = 0;
    for (const g of planned) {
      regionAt.push({ base, count: g.chains.length });
      g.chains.forEach((c, k) => { while (dataIds.length < base + k) dataIds.push([]); dataIds[base + k] = c; });
      base = Number.isFinite(eth) ? base + Math.ceil(g.chains.length / eth) * eth : base + g.chains.length;
    }
  }
  const data: DataChain[] = dataIds.map((ids) => {
    const chain = pick(ids), load = ids.length ? loadPx(chain) : 0;
    return { pieces: ids, load, sumPx: ids.length ? sumPx(chain) : 0, usage: load / pxPerPort, jumps: jumpsOf(chain) };
  });
  const inData = new Set(dataIds.flat());
  const unassignedData = items.filter((it) => !inData.has(it.pc.id)).map((it) => it.pc.id);

  const used = data.filter((c) => c.pieces.length).length;
  const mainLast = data.reduce((m, c, i) => (c.pieces.length ? i + 1 : m), 0);
  const lastPort = w.backup === 'ports' ? mainLast * 2 : mainLast;
  const totalPixels = items.reduce((n, it) => n + rect.get(it.pc.id)!.w * rect.get(it.pc.id)!.h, 0);
  // Backup nas portas livres: o de cada cadeia vai para uma porta livre da mesma controladora; o que sobra, para controladoras a mais.
  let backupPorts: number[] = [], spill = 0;
  if (w.backup === 'processor') backupPorts = data.map((_, i) => i);
  else if (w.backup === 'ports' && !manual && Number.isFinite(eth)) {
    const extraBase = Math.ceil(mainLast / eth) * eth;
    backupPorts = data.map(() => -1);
    for (const r of regionAt) {
      let free = r.base + r.count;
      const end = r.base + Math.ceil(r.count / eth) * eth;
      for (let k = 0; k < r.count; k++) backupPorts[r.base + k] = free < end ? free++ : extraBase + spill++;
    }
  } else if (w.backup === 'ports') backupPorts = data.map((_, i) => mainLast + i);

  if (!processor) warnings.push('Sem controladora escolhida: a capacidade por porta usa o valor típico de 650 000 px.');
  if (totals.mixedPitch) warnings.push('Passos diferentes no mesmo ecrã: a carga por porta usa a soma dos píxeis das peças, não o retângulo.');

  let processorsNeeded = 0;
  const units: ScreenUnit[] = [];
  const unitOf = (u: number, chains: number[]): ScreenUnit => {
    const ids = chains.flatMap((i) => data[i].pieces);
    if (!ids.length) return { index: u, chains, pieces: 0, pixels: 0, x: 0, y: 0, w: 0, h: 0, gx: 0, gy: 0, gw: 0, gh: 0 };
    const b = bboxPx(pick(ids));
    return { index: u, chains, pieces: ids.length, pixels: b.w * b.h, ...b, gx: b.x, gy: b.y, gw: b.w, gh: b.h };
  };
  if (!manual) planned.forEach((_, u) => units.push(unitOf(u, regionAt[u].count ? data.map((_c, i) => i).filter((i) => i >= regionAt[u].base && i < regionAt[u].base + regionAt[u].count) : [])));
  if (processor && led) {
    const cap = { ...led, maxPixels: capPx, maxWidth: capW, maxHeight: capH };
    const lim = lk.id === 'auto' ? `da ${processor.model}` : 'do sinal de entrada escolhido';
    if (manual) {
      const byPorts = Math.ceil(lastPort / cap.ethPorts);
      processorsNeeded = Math.max(1, byPorts, Math.ceil(totalPixels / cap.maxPixels), Math.min(Math.max(1, w.controllers), Math.max(1, used)));
      if (byPorts > 1)
        warnings.push(`${w.backup === 'ports' ? `${used * 2} portas usadas (com backup)` : `${used} portas usadas`} e a ${processor.model} tem ${cap.ethPorts}: são precisas ${byPorts} unidades.`);
      for (let u = 0; u < processorsNeeded; u++) units.push(unitOf(u, data.map((_, i) => i).filter((i) => Math.floor(i / cap.ethPorts) === u && data[i].pieces.length)));
    } else {
      const extra = spill ? Math.ceil(spill / cap.ethPorts) : 0;
      processorsNeeded = Math.max(1, units.length + extra);
      if (extra) warnings.push(`Com backup nas portas livres, ${spill} cadeia(s) de backup não cabem nas controladoras principais e ocupam ${extra} controladora(s) a mais.`);
    }
    const one = units.length === 1;
    for (const u of units) {
      const who = one ? `uma ${processor.model}` : 'entrada', pre = one ? '' : `Controladora #${u.index + 1}: `;
      if (u.pixels > cap.maxPixels) warnings.push(`${pre}${(u.pixels / 1e6).toFixed(2)} MP excede os ${(cap.maxPixels / 1e6).toFixed(2)} MP de ${who}.`);
      if (u.w > cap.maxWidth) warnings.push(`${pre}${one ? 'Largura' : 'largura'} de ${u.w} px excede o máximo de ${cap.maxWidth} px ${lim}.`);
      if (u.h > cap.maxHeight) warnings.push(`${pre}${one ? 'Altura' : 'altura'} de ${u.h} px excede o máximo de ${cap.maxHeight} px ${lim}.`);
    }
    if (!one) warnings.push(`Sinal dividido por ${units.length} controladoras: a fonte de vídeo tem de enviar a cada uma o seu recorte (${units.map((u) => `#${u.index + 1} ${u.w} × ${u.h} px`).join(', ')}).`);
    if (processor.verified !== 'fabricante') warnings.push(`Dados da ${processor.model} vêm de fontes secundárias: confirma a capacidade na ficha do fabricante.`);
  }
  data.forEach((c, i) => {
    if (c.usage > 1.0001) warnings.push(`Porta ${i + 1}: ${c0(c.load)} px excede a capacidade de ${c0(pxPerPort)} px.`);
    if (c.jumps) warnings.push(`Porta ${i + 1}: ${c.jumps} salto(s) entre peças que não se tocam.`);
  });
  if (unassignedData.length) warnings.push(`${unassignedData.length} peça(s) sem sinal.`);

  // Controladora de backup (modo espelho): pode ser de outro modelo; leva uma porta por cadeia, pela mesma ordem.
  const bproc = w.backup === 'processor' ? cat.device(w.backupProcessor) ?? processor : null;
  let backupProcessors = 0;
  if (w.backup === 'processor') {
    const bc = bproc?.led;
    backupProcessors = bc ? Math.max(1, Math.ceil(mainLast / bc.ethPorts), Math.ceil(totalPixels / bc.maxPixels)) : 1;
    if (bproc && bproc.id !== processor?.id) {
      const bpx = portCapacity(bproc, link), over = data.findIndex((c) => c.load > bpx * 1.0001);
      if (over >= 0) warnings.push(`Backup: a porta ${over + 1} leva ${c0(data[over].load)} px e uma porta da ${bproc.model} só leva ${c0(bpx)} px.`);
      if (bc?.maxWidth && totals.resX > bc.maxWidth) warnings.push(`Backup: largura de ${totals.resX} px excede o máximo de ${bc.maxWidth} px da ${bproc.model}.`);
    }
  }
  const spareProc = w.spares > 0 ? cat.device(w.spareProcessor) ?? processor : null;

  // Corrente: o mesmo percurso, com a potência máxima das peças contra a capacidade de um circuito.
  const wattsOf = (chain: SigItem[]): number => chain.reduce((n, it) => n + it.cab.power.max, 0);
  const powerIds = w.powerMode === 'manual'
    ? sanitize(w.power, new Set(itemById.keys()))
    : autoPieceChains(items, w.powerStart, w.powerDir, (c) => wattsOf(c) <= circuitW + 1e-6);
  const power: PowerChain[] = powerIds.map((ids) => {
    const chain = pick(ids), watts = wattsOf(chain);
    return { pieces: ids, watts, amps: watts / ampVoltage(settings), usage: circuitW > 0 ? watts / circuitW : 0, jumps: jumpsOf(chain) };
  });
  const inPower = new Set(powerIds.flat());
  const unassignedPower = items.filter((it) => !inPower.has(it.pc.id)).map((it) => it.pc.id);
  const powerWarnings: string[] = [];
  power.forEach((c, i) => {
    if (c.usage > 1.0001) powerWarnings.push(`Circuito ${i + 1}: ${c0(c.watts)} W excede os ${c0(circuitW)} W de um circuito de ${w.circuitA} A.`);
    if (c.jumps) powerWarnings.push(`Circuito ${i + 1}: ${c.jumps} salto(s) entre peças que não se tocam.`);
  });
  if (unassignedPower.length) powerWarnings.push(`${unassignedPower.length} peça(s) sem corrente.`);
  return {
    processor, group: { size: 1, ox: 0, base: 0 }, dataDir, limit: { w: capW, h: capH, px: capPx }, pxPerPort, totalPixels, resX: totals.resX, resY: totals.resY, data, units, processorsNeeded,
    backup: { mode: w.backup, ports: backupPorts, processors: backupProcessors, processor: bproc },
    spares: { count: w.spares, processor: spareProc },
    unassignedData, power, circuitW, unassignedPower, warnings, powerWarnings,
  };
}

/** Percurso de uma cadeia: centro da caixa de cada peça, em mm, pela ordem da cadeia. Ids que não existem ignoram-se. */
export function chainPath(chain: string[], s: LedScreen, cabs: CabinetDef[]): { x: number; y: number }[] {
  const byCab = new Map(cabs.map((c) => [c.id, c])), byPiece = new Map(s.pieces.map((p) => [p.id, p]));
  const out: { x: number; y: number }[] = [];
  for (const id of chain) {
    const pc = byPiece.get(id), cab = pc && byCab.get(pc.cabinet);
    if (!pc || !cab) continue;
    const b = pieceBox(pc, cab);
    out.push({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
  }
  return out;
}
