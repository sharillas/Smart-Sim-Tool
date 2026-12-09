// Cablagem de ledwalls: cadeias de sinal por porta e circuitos de corrente, com validação da controladora.
import { ampVoltage } from './powerfactor';
import { rowSpecs } from './ledrows';
import type { Catalog, DbDevice } from './db';
import { Corner, LedWallItem, LedWiring, Settings, wiringOf } from './model';
import { CIRCUIT_LOAD } from './led';

export interface ChainInfo {
  tiles: number[];
  /** Píxeis (sinal) ou watts (corrente) na cadeia. */
  load: number;
  /** Fração da capacidade usada (1 = cheio). */
  usage: number;
  /** Saltos entre tiles não vizinhos (cabo longo). */
  jumps: number;
}

/** Limite do sinal que uma controladora recebe por uma entrada, a 60 Hz: píxeis e lados máximos. */
export interface InputLimit { id: string; label: string; px: number; w: number; h: number }

/** Limites da fonte, quando o processador de vídeo ou o media server só dá resoluções standard por saída. */
const SOURCE_LIMITS: InputLimit[] = [
  { id: 'std4k', label: 'Fonte 4K standard (HDMI 2.0 / DP 1.4) — 4096 × 2160 @ 60 Hz por saída', px: 4096 * 2160, w: 4096, h: 2160 },
  { id: 'stdhd', label: 'Fonte limitada a Full HD — 1920 × 1200 @ 60 Hz por saída', px: 1920 * 1200, w: 1920, h: 1200 },
];

/**
 * Escolhas de sinal de entrada de uma controladora: 'auto' (os limites globais da ficha), cada conector da ficha
 * e os limites típicos da fonte. O que entra por um conector nunca passa o que a controladora carrega.
 */
export function inputChoices(processor: DbDevice | null): InputLimit[] {
  const led = processor?.led;
  const auto: InputLimit = { id: 'auto', label: 'Automático — limite da controladora', px: led?.maxPixels ?? Infinity, w: led?.maxWidth || Infinity, h: led?.maxHeight || Infinity };
  const conns = (led?.inputs ?? []).map((c): InputLimit => ({
    id: c.id,
    label: `${c.label} — ${c.w} × ${c.h} @ 60 Hz${c.maxWidth ? `, personalizada até ${c.maxWidth} px de lado` : ''}`,
    px: Math.min(auto.px, c.maxPixels ?? c.w * c.h), w: c.maxWidth ?? c.w, h: c.maxHeight ?? c.h,
  }));
  return [auto, ...conns, ...SOURCE_LIMITS.map((l) => ({ ...l, px: Math.min(auto.px, l.px) }))];
}

/** Limite escolhido num ledwall (o automático se a escolha não existir nesta controladora). */
export function inputLimit(processor: DbDevice | null, key?: string): InputLimit {
  const all = inputChoices(processor);
  return all.find((l) => l.id === (key || 'auto')) ?? all[0];
}

/** Uma controladora principal de um ledwall: a zona do ledwall que alimenta e o sinal de entrada de que precisa. */
export interface UnitInfo {
  /** 0 = controladora #1. */
  index: number;
  /** Índices das cadeias (portas) desta unidade. */
  chains: number[];
  tiles: number;
  pixels: number;
  /** Zona do ledwall (colunas e linhas de tiles, 0 = esquerda / baixo, fim exclusivo). */
  col0: number; col1: number; row0: number; row1: number;
  /** Posição e tamanho da zona na imagem do ledwall (px, origem em cima à esquerda): é o recorte a enviar a esta controladora. */
  x: number; y: number; w: number; h: number;
}

export interface WiringResult {
  id: string;
  name: string;
  cols: number;
  rows: number;
  wiring: LedWiring;
  processor: DbDevice | null;
  /** Píxeis por porta com o frame rate e a profundidade de cor escolhidos. */
  pxPerPort: number;
  tilePixels: number;
  tileWatts: number;
  totalPixels: number;
  resX: number;
  resY: number;
  data: ChainInfo[];
  power: ChainInfo[];
  /** Capacidade de cada circuito em W. */
  circuitW: number;
  /** Controladoras principais: as necessárias para as portas e para o sinal de entrada, ou as pedidas se forem mais. */
  processorsNeeded: number;
  /** O que cada controladora principal leva: portas, tiles e a parte da imagem que tem de receber na entrada. */
  units: UnitInfo[];
  /**
   * Backup: porta (índice global, 0 = porta 1 da unidade 1) que liga ao último painel de cada cadeia, e controladoras
   * de backup a acrescentar (modo espelho). Sem backup: ports vazio.
   */
  backup: { mode: 'none' | 'ports' | 'processor'; ports: number[]; processors: number; processor: DbDevice | null };
  /** Controladoras de reserva (redundância). */
  spares: { count: number; processor: DbDevice | null };
  /** Fibra até ao ledwall (null = cabo de rede direto). */
  fiber: FiberResult | null;
  unassignedData: number[];
  unassignedPower: number[];
  warnings: string[];
}

/** Uma fibra: da OPT de uma controladora à OPT de um conversor, com as portas (cadeias) que leva. */
/** `procIdx` = índice da OPT entre as principais (ou entre as de backup, se `backup`). */
export interface FiberLink { procUnit: number; procOpt: number; procIdx: number; cvt: number; cvtOpt: number; backup: boolean; chains: number[] }

export interface FiberResult {
  converter: DbDevice | null;
  mode: 'SM' | 'MM';
  units: number;
  lengthM: number;
  links: FiberLink[];
  /** Porta Ethernet do conversor (1–16) e conversor (0…) que alimenta cada cadeia. */
  feed: { cvt: number; port: number }[];
}

/** Distância máxima típica por tipo de fibra (m). */
export const FIBER_MAX: Record<'SM' | 'MM', number> = { SM: 10_000, MM: 300 };

/**
 * Fibra: as cadeias agrupam-se pela OPT da controladora que as leva (porta Ethernet ÷ portas por OPT); cada grupo é uma fibra
 * para a OPT1 ou OPT2 de um conversor (OPT1 → portas 1–8, OPT2 → 9–16). Com backup, a OPT de backup da controladora vai à OPT3/4.
 */
function fiberPlan(w: LedWiring, cat: Catalog, processor: DbDevice | null, processorsNeeded: number, data: ChainInfo[], warnings: string[]): FiberResult | null {
  const f = w.fiber;
  if (!f?.on) return null;
  const conv = cat.device(f.converter) ?? null;
  const mode = conv?.fiberMode ?? 'SM';
  const cap = processor?.led;
  const out: FiberResult = { converter: conv, mode, units: 0, lengthM: f.lengthM, links: [], feed: [] };
  if (!processor || !cap) { warnings.push('Fibra: escolhe a controladora para ligar as OPT ao conversor.'); return out; }
  // Uma cópia editada na biblioteca local pode ser anterior aos dados de fibra: usa os da base de dados.
  const fb = cap.fiber ?? cat.builtinDevice(processor.id)?.led?.fiber;
  if (!fb) { warnings.push(`Fibra: a ${processor.model} não tem saídas de fibra na base de dados.`); return out; }
  const eth = cap.ethPorts, per = fb.perOpt, cvtPer = (conv?.ports.find((p) => p.dir === 'out' && p.type === 'led')?.count ?? 16) / 2;
  const groups = new Map<string, { u: number; o: number; chains: number[] }>();
  data.forEach((c, gi) => {
    if (!c.tiles.length) return;
    const u = Math.floor(gi / eth), local = gi % eth, o = Math.floor(local / per);
    if (o >= fb.main) { warnings.push(`Fibra: a porta ${local + 1} da ${processor.model} não sai por nenhuma OPT principal.`); return; }
    const k = `${u}:${o}`;
    if (!groups.has(k)) groups.set(k, { u, o, chains: [] });
    groups.get(k)!.chains.push(gi);
  });
  const list = [...groups.values()].sort((a, b) => a.u - b.u || a.o - b.o);
  let lost = 0;
  list.forEach((g, k) => {
    const cvt = Math.floor(k / 2), side = k % 2;
    out.links.push({ procUnit: g.u, procOpt: g.o + 1, procIdx: g.o, cvt, cvtOpt: side + 1, backup: false, chains: g.chains });
    if (f.backup && fb.backup > 0) {
      const bi = Math.min(g.o, fb.backup - 1);
      out.links.push({ procUnit: g.u, procOpt: fb.main + bi + 1, procIdx: bi, cvt, cvtOpt: side + 3, backup: true, chains: g.chains });
    }
    for (const gi of g.chains) {
      const p = (gi % eth) % per;
      if (p >= cvtPer) lost++;
      out.feed[gi] = { cvt, port: side * cvtPer + p + 1 };
    }
  });
  out.units = Math.ceil(list.length / 2);
  if (lost) warnings.push(`Fibra: a ${processor.model} leva ${per} portas por fibra e o ${conv?.model ?? 'conversor'} só tem ${cvtPer} saídas por fibra — ${lost} cadeia(s) ficam sem saída. Usa até ${cvtPer} portas por OPT ou outro conversor.`);
  if (f.backup && !fb.backup) warnings.push(`Fibra: a ${processor.model} não tem OPT de backup.`);
  if (f.lengthM > FIBER_MAX[mode]) warnings.push(`Fibra ${mode === 'SM' ? 'single mode' : 'multimode'} de ${f.lengthM} m: acima dos ~${FIBER_MAX[mode]} m típicos${mode === 'MM' ? ' — usa o CVT4K-S (single mode)' : ''}.`);
  void processorsNeeded;
  return out;
}

/** Ordem em serpentina a partir de um canto, agrupada por linhas (colunas se dir = 'v'). */
function lines(cols: number, rows: number, start: Corner, dir: 'v' | 'h'): number[][] {
  const fromLeft = start[1] === 'l', fromBottom = start[0] === 'b';
  const colOrder = [...Array(cols).keys()], rowOrder = [...Array(rows).keys()];
  if (!fromLeft) colOrder.reverse();
  if (!fromBottom) rowOrder.reverse();
  return dir === 'v'
    ? colOrder.map((c) => rowOrder.map((r) => r * cols + c))
    : rowOrder.map((r) => colOrder.map((c) => r * cols + c));
}

/**
 * Encaminhamento automático: cada cadeia leva linhas inteiras em serpentina enquanto couberem.
 * Uma linha maior que a capacidade é partida em troços.
 */
export function autoChains(cols: number, rows: number, start: Corner, dir: 'v' | 'h', maxTiles: number, weights?: number[]): number[][] {
  // Sem pesos a capacidade conta tiles; com pesos (linhas de cabinets diferentes) conta a carga de cada tile.
  const cap = weights ? Math.max(1e-9, maxTiles) : Math.max(1, Math.floor(maxTiles));
  const wt = (t: number) => (weights ? weights[t] ?? 1 : 1);
  const chains: number[][] = [];
  let current: number[] = [], load = 0, linesInChain = 0;
  const flush = () => { if (current.length) chains.push(current); current = []; load = 0; linesInChain = 0; };
  for (const line of lines(cols, rows, start, dir)) {
    const lineLoad = line.reduce((a, t) => a + wt(t), 0);
    if (lineLoad > cap) {
      flush();
      let part: number[] = [], pl = 0;
      for (const t of line) {
        if (part.length && pl + wt(t) > cap) { chains.push(part); part = []; pl = 0; }
        part.push(t); pl += wt(t);
      }
      if (part.length) chains.push(part);
      continue;
    }
    if (load + lineLoad > cap) flush();
    current.push(...(linesInChain % 2 ? [...line].reverse() : line));
    load += lineLoad;
    linesInChain++;
  }
  flush();
  return chains;
}

function sanitize(chains: number[][], count: number): number[][] {
  const seen = new Set<number>();
  return chains.map((c) => c.filter((t) => Number.isInteger(t) && t >= 0 && t < count && !seen.has(t) && (seen.add(t), true)));
}

const jumpsOf = (tiles: number[], cols: number): number => {
  let n = 0;
  for (let i = 1; i < tiles.length; i++) {
    const a = tiles[i - 1], b = tiles[i];
    if (Math.abs((a % cols) - (b % cols)) + Math.abs(Math.floor(a / cols) - Math.floor(b / cols)) !== 1) n++;
  }
  return n;
};

/** Capacidade por porta: reduz com 10 bit e com frame rates acima de 60 Hz. */
export function portCapacity(processor: DbDevice | null, w: LedWiring): number {
  const base = w.bitDepth === 10 ? processor?.led?.pxPerPort10 ?? 325_000 : processor?.led?.pxPerPort8 ?? 650_000;
  return Math.floor(base * Math.min(1, 60 / Math.max(1, w.fps)));
}

export function analyzeWiring(item: LedWallItem, cat: Catalog, settings: Settings): WiringResult | null {
  const panel = cat.led(item.panel);
  if (!panel) return null;
  const cols = Math.max(1, Math.round(item.cols)), rows = Math.max(1, Math.round(item.rows)), count = cols * rows;
  const wiring = wiringOf(item);
  const processor = cat.device(wiring.processor) ?? null;
  const rowList = rowSpecs({ ...item, rows }, cat);
  const rowPx = rowList.map((x) => x.panel.res[1]); // linha 0 = a de baixo
  const tilePx = Array.from({ length: count }, (_, t) => panel.res[0] * rowPx[Math.floor(t / cols)]);
  const tileW = Array.from({ length: count }, (_, t) => rowList[Math.floor(t / cols)].panel.power.max);
  const mixed = rowList.some((x) => x.panel !== rowList[0].panel);
  const tilePixels = panel.res[0] * rowPx[0], tileWatts = rowList[0].panel.power.max;
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const pxPerPort = portCapacity(processor, wiring);
  const circuitW = ampVoltage(settings) * wiring.circuitA * CIRCUIT_LOAD;

  // Sinal automático com várias controladoras: o ledwall divide-se em fatias de colunas seguidas, uma por controladora.
  // Cada fatia encaminha-se sozinha e as suas cadeias ocupam as portas dessa unidade (as que sobram ficam vazias),
  // para que a cadeia i continue a ser a porta i do sistema. O número de fatias é o menor que cabe na entrada
  // (píxeis e largura máximos) e nas portas de cada unidade, ou o pedido em `controllers` se for maior.
  // Acima de 60 Hz a mesma ligação leva menos píxeis, na mesma proporção das portas de saída.
  const link = inputLimit(processor, wiring.input), hz = Math.min(1, 60 / Math.max(1, wiring.fps));
  // Entrada de cada controladora: o menor entre o que ela aceita e o que a ligação escolhida transporta.
  const capL = processor?.led ? { ...processor.led, maxPixels: Math.floor(Math.min(processor.led.maxPixels, link.px) * hz), maxWidth: Math.min(processor.led.maxWidth || Infinity, link.w), maxHeight: Math.min(processor.led.maxHeight || Infinity, link.h) } : undefined;
  const wanted = Math.max(1, Math.round(wiring.controllers ?? 0) || 1);
  const sliced = (n: number): number[][] | null => {
    if (!capL) return null;
    const out: number[][] = [];
    for (let k = 0; k < n; k++) {
      const c0 = Math.round((k * cols) / n), c1 = Math.round(((k + 1) * cols) / n), w = c1 - c0;
      if (w < 1) return null;
      const px = w * sum(rowPx) * panel.res[0];
      if (n < cols && (px > capL.maxPixels || w * panel.res[0] > capL.maxWidth)) return null;
      const local = autoChains(w, rows, wiring.dataStart, wiring.dataDir, mixed ? pxPerPort : pxPerPort / tilePixels, mixed ? Array.from({ length: w * rows }, (_, t) => tilePx[Math.floor(t / w) * cols]) : undefined);
      if (local.length > capL.ethPorts && n < cols) return null;
      for (let j = 0; j < Math.max(capL.ethPorts, local.length); j++)
        if (j < local.length || k < n - 1) out.push((local[j] ?? []).map((t) => Math.floor(t / w) * cols + c0 + (t % w)));
    }
    return out;
  };
  let autoData = autoChains(cols, rows, wiring.dataStart, wiring.dataDir, mixed ? pxPerPort : pxPerPort / tilePixels, mixed ? tilePx : undefined);
  let slices = 1;
  if (wiring.dataMode !== 'manual' && capL && (wiring.backup ?? 'none') !== 'ports') {
    const fitsOne = autoData.length <= capL.ethPorts && sum(tilePx) <= capL.maxPixels && cols * panel.res[0] <= capL.maxWidth;
    if (wanted > 1 || !fitsOne)
      for (let n = Math.max(wanted, fitsOne ? 1 : 2); n <= cols; n++) { const s = sliced(n); if (s) { autoData = s; slices = n; break; } }
  }
  const dataChains = wiring.dataMode === 'manual' ? sanitize(wiring.data, count) : autoData;
  const powerChains = wiring.powerMode === 'manual'
    ? sanitize(wiring.power, count)
    : autoChains(cols, rows, wiring.powerStart, wiring.powerDir, mixed ? circuitW : circuitW / tileWatts, mixed ? tileW : undefined);

  const info = (chains: number[][], unit: number[], cap: number): ChainInfo[] =>
    chains.map((tiles) => { const load = tiles.reduce((a, t) => a + unit[t], 0); return { tiles, load, usage: load / cap, jumps: jumpsOf(tiles, cols) }; });
  const data = info(dataChains, tilePx, pxPerPort), power = info(powerChains, tileW, circuitW);
  const missing = (chains: number[][]) => {
    const used = new Set(chains.flat());
    return [...Array(count).keys()].filter((t) => !used.has(t));
  };
  const unassignedData = missing(dataChains), unassignedPower = missing(powerChains);
  const totalPixels = sum(tilePx), resX = cols * panel.res[0], resY = sum(rowPx);
  const usedPorts = data.filter((c) => c.tiles.length).length;
  // A cadeia i é a porta i: a n.ª porta do sistema pode estar numa segunda unidade mesmo com portas livres antes dela.
  const mainLast = data.reduce((m, c, i) => (c.tiles.length ? i + 1 : m), 0);
  const backupMode = wiring.backup ?? 'none';
  // Backup nas portas livres: a porta de backup da cadeia i é a (n.º de portas principais + i).
  const backupPorts = backupMode === 'none' ? [] : data.map((_, i) => (backupMode === 'ports' ? mainLast + i : i));
  const lastPort = backupMode === 'ports' ? mainLast * 2 : mainLast;

  const warnings: string[] = [];
  let processorsNeeded = 0;
  let units: UnitInfo[] = [];
  // Controladora de backup: pode ser de outro modelo; leva uma porta por cadeia, pela mesma ordem.
  const bproc = backupMode === 'processor' ? cat.device(wiring.backupProcessor || '') ?? processor : null;
  let backupProcessors = 0;
  if (backupMode === 'processor') {
    const cap = bproc?.led;
    backupProcessors = cap ? Math.max(1, Math.ceil(mainLast / cap.ethPorts), Math.ceil(totalPixels / cap.maxPixels)) : Math.max(1, 1);
    if (bproc && bproc.id !== processor?.id) {
      const bpx = portCapacity(bproc, wiring);
      const over = data.findIndex((c) => c.load > bpx * 1.0001);
      if (over >= 0) warnings.push(`Backup: a porta ${over + 1} leva ${c0(data[over].load)} px e uma porta da ${bproc.model} só leva ${c0(bpx)} px.`);
      if (cap?.maxWidth && resX > cap.maxWidth) warnings.push(`Backup: largura de ${resX} px excede o máximo de ${cap.maxWidth} px da ${bproc.model}.`);
    }
  }
  const spareProc = (wiring.spares ?? 0) > 0 ? cat.device(wiring.spareProcessor || '') ?? processor : null;
  const fiber = fiberPlan(wiring, cat, processor, processorsNeeded, data, warnings);
  if (!processor) warnings.push('Sem controladora escolhida: a capacidade por porta usa o valor típico de 650 000 px.');
  else if (processor.led && capL) {
    const cap = capL, lim = link.id === 'auto' ? `da ${processor.model}` : 'do sinal de entrada escolhido';
    const byPorts = Math.ceil(lastPort / cap.ethPorts);
    processorsNeeded = Math.max(1, byPorts, Math.ceil(totalPixels / cap.maxPixels), Math.min(wanted, Math.max(1, cols)));
    if (byPorts > 1 && slices === 1)
      warnings.push(usedPorts === lastPort
        ? `${backupMode === 'ports' ? usedPorts * 2 : usedPorts} portas usadas${backupMode === 'ports' ? ' (com backup)' : ''} e a ${processor.model} tem ${cap.ethPorts}: são precisas ${byPorts} unidades.`
        : `A cablagem usa até à porta ${lastPort} e a ${processor.model} tem ${cap.ethPorts}: são precisas ${byPorts} unidades.`);
    // Sinal de entrada: cada controladora recebe só a sua zona do ledwall, e é essa que tem de caber na entrada.
    units = unitsOf(data, cap.ethPorts, processorsNeeded, cols, rowPx, panel.res[0], tilePx);
    const one = units.length === 1;
    for (const u of units) {
      const who = one ? `uma ${processor.model}` : `a ${processor.model} #${u.index + 1}`;
      if (u.pixels > cap.maxPixels)
        warnings.push(`${one ? '' : `Controladora #${u.index + 1}: `}${(u.pixels / 1e6).toFixed(2)} MP excede os ${(cap.maxPixels / 1e6).toFixed(2)} MP de ${one ? who : 'entrada'}.`);
      if (u.w > cap.maxWidth) warnings.push(`${one ? '' : `Controladora #${u.index + 1}: `}Largura de ${u.w} px excede o máximo de ${cap.maxWidth} px ${lim}.`.replace(': L', ': l'));
      if (u.h > cap.maxHeight) warnings.push(`${one ? '' : `Controladora #${u.index + 1}: `}Altura de ${u.h} px excede o máximo de ${cap.maxHeight} px ${lim}.`.replace(': A', ': a'));
    }
    if (!one) warnings.push(`Sinal dividido por ${units.length} controladoras: a fonte de vídeo tem de enviar a cada uma o seu recorte (${units.map((u) => `#${u.index + 1} ${u.w} × ${u.h} px`).join(', ')}).`);
  }
  data.forEach((c, i) => {
    if (c.usage > 1.0001) warnings.push(`Porta ${i + 1}: ${c.load.toLocaleString('pt-PT')} px excede a capacidade de ${pxPerPort.toLocaleString('pt-PT')} px.`);
    if (c.jumps) warnings.push(`Porta ${i + 1}: ${c.jumps} salto(s) entre tiles não vizinhos.`);
  });
  power.forEach((c, i) => {
    if (c.usage > 1.0001) warnings.push(`Circuito ${i + 1}: ${Math.round(c.load)} W excede os ${Math.round(circuitW)} W de um circuito de ${wiring.circuitA} A.`);
    if (c.jumps) warnings.push(`Circuito ${i + 1}: ${c.jumps} salto(s) entre tiles não vizinhos.`);
  });
  if (unassignedData.length) warnings.push(`${unassignedData.length} tile(s) sem sinal.`);
  if (processor && processor.verified !== 'fabricante')
    warnings.push(`Dados da ${processor.model} vêm de fontes secundárias: confirma a capacidade na ficha do fabricante.`);
  if (unassignedPower.length) warnings.push(`${unassignedPower.length} tile(s) sem corrente.`);

  return {
    id: item.id, name: item.name, cols, rows, wiring, processor, pxPerPort, tilePixels, tileWatts, totalPixels, resX, resY,
    data, power, circuitW, processorsNeeded, units, unassignedData, unassignedPower, warnings,
    backup: { mode: backupMode, ports: backupPorts, processors: backupProcessors, processor: backupMode === 'processor' ? bproc : null },
    spares: { count: Math.max(0, Math.round(wiring.spares ?? 0)), processor: spareProc },
    fiber,
  };
}

/** Zona do ledwall e sinal de entrada de cada controladora principal, pelas cadeias (portas) que lhe pertencem. */
function unitsOf(data: ChainInfo[], ethPorts: number, n: number, cols: number, rowPx: number[], tileW: number, tilePx: number[]): UnitInfo[] {
  const out: UnitInfo[] = [];
  for (let u = 0; u < Math.max(1, n); u++) {
    const chains = data.map((_, i) => i).filter((i) => Math.floor(i / ethPorts) === u && data[i].tiles.length);
    const tiles = chains.flatMap((i) => data[i].tiles);
    if (!tiles.length) { out.push({ index: u, chains, tiles: 0, pixels: 0, col0: 0, col1: 0, row0: 0, row1: 0, x: 0, y: 0, w: 0, h: 0 }); continue; }
    const cs = tiles.map((t) => t % cols), rs = tiles.map((t) => Math.floor(t / cols));
    const col0 = Math.min(...cs), col1 = Math.max(...cs) + 1, row0 = Math.min(...rs), row1 = Math.max(...rs) + 1;
    const px = (a: number, b: number) => rowPx.slice(a, b).reduce((x, y) => x + y, 0);
    out.push({ index: u, chains, tiles: tiles.length, pixels: tiles.reduce((a, t) => a + tilePx[t], 0), col0, col1, row0, row1,
      x: col0 * tileW, y: px(row1, rowPx.length), w: (col1 - col0) * tileW, h: px(row0, row1) });
  }
  return out;
}

/** Texto do sinal de entrada de uma controladora: recorte da imagem e megapíxeis. */
export function unitText(u: UnitInfo): string {
  return u.tiles ? `${u.w} × ${u.h} px (${(u.pixels / 1e6).toFixed(2)} MP) · colunas ${u.col0 + 1}–${u.col1}` : 'sem tiles';
}

/** Resumo das controladoras de um ledwall: principais, backup e reservas. */
export function ctrlText(res: WiringResult): string {
  if (!res.processor) return 'por escolher';
  const parts = [`${res.processorsNeeded} × ${res.processor.brand} ${res.processor.model}`];
  if (res.backup.processors) parts.push(`${res.backup.processors} × ${(res.backup.processor ?? res.processor).model} de backup`);
  if (res.spares.count) parts.push(`${res.spares.count} × ${(res.spares.processor ?? res.processor).model} de reserva`);
  if (res.fiber?.units && res.fiber.converter) parts.push(`${res.fiber.units} × ${res.fiber.converter.model} (fibra)`);
  return parts.join(' + ');
}

const c0 = (x: number) => Math.round(x).toLocaleString('pt-PT');

/** Nome de uma porta pelo índice global: «P3» ou «P3 #2» (unidade 2); `backupUnit` = na controladora de backup. */
export function portLabel(res: Pick<WiringResult, 'processor' | 'processorsNeeded'> & { backup?: WiringResult['backup'] }, gi: number, backupUnit = false): string {
  const proc = backupUnit ? res.backup?.processor ?? res.processor : res.processor;
  const ports = proc?.led?.ethPorts ?? 0;
  if (!ports) return `P${gi + 1}${backupUnit ? ' (backup)' : ''}`;
  const unit = Math.floor(gi / ports);
  const many = (backupUnit ? res.backup?.processors ?? res.processorsNeeded : res.processorsNeeded) > 1 || unit > 0;
  return `P${(gi % ports) + 1}${backupUnit ? ` · backup${many ? ` #${unit + 1}` : ''}` : many ? ` #${unit + 1}` : ''}`;
}

/** Porta de backup de uma cadeia, já com nome (ou null sem backup). */
export function backupLabel(res: WiringResult, chain: number): string | null {
  if (res.backup.mode === 'none' || res.backup.ports[chain] === undefined) return null;
  return portLabel(res, res.backup.ports[chain], res.backup.mode === 'processor');
}

/** Cores para distinguir cadeias (repetem a partir da 12.ª). */
export const CHAIN_COLORS = ['#e8590c', '#1c7ed6', '#2f9e44', '#ae3ec9', '#f08c00', '#0c8599', '#e03131', '#5f3dc4', '#74b816', '#d6336c', '#1098ad', '#b08900'];

// ── Desenho à mão das cadeias (como no NovaStar SmartLCT) ─────────────────

const take = (chains: number[][], keep: number, t: number) => {
  chains.forEach((c, i) => { if (i !== keep) { const at = c.indexOf(t); if (at >= 0) c.splice(at, 1); } });
};

/**
 * Começa um traço na cadeia `active` no tile `t`:
 * se o tile já é da cadeia, ela é cortada a seguir a ele e continua dali; senão o tile junta-se ao fim.
 * Um tile de outra cadeia passa para esta.
 */
export function strokeStart(chains: number[][], active: number, t: number): void {
  while (chains.length <= active) chains.push([]);
  const chain = chains[active], at = chain.indexOf(t);
  if (at >= 0) { chain.splice(at + 1); return; }
  take(chains, active, t);
  chain.push(t);
}

/**
 * Leva a ponta da cadeia `active` até ao tile `t`, uma casa de cada vez na horizontal ou na vertical,
 * para um movimento rápido do rato não saltar tiles. Passar por cima do tile anterior desfaz o último passo.
 * Pára ao encontrar um tile que já é desta cadeia.
 */
export function strokeTo(chains: number[][], active: number, t: number, cols: number, rows: number): void {
  const chain = chains[active];
  if (!chain?.length || t < 0 || t >= cols * rows) return;
  const tc = t % cols, tr = Math.floor(t / cols);
  for (let guard = 0; guard < cols * rows * 2; guard++) {
    const head = chain[chain.length - 1];
    if (head === t) return;
    const hc = head % cols, hr = Math.floor(head / cols);
    const dc = tc - hc, dr = tr - hr;
    const next = Math.abs(dc) >= Math.abs(dr) ? head + Math.sign(dc) : head + Math.sign(dr) * cols;
    if (chain.length >= 2 && chain[chain.length - 2] === next) { chain.pop(); continue; }
    if (chain.includes(next)) return;
    take(chains, active, next);
    chain.push(next);
  }
}

/** Retira um tile de qualquer cadeia. */
export function removeTile(chains: number[][], t: number): void {
  for (const c of chains) { const at = c.indexOf(t); if (at >= 0) c.splice(at, 1); }
}

/** Remove as cadeias vazias do fim (as do meio ficam, para não mudar o número das portas seguintes). */
export function trimChains(chains: number[][]): number[][] {
  const out = chains.map((c) => [...c]);
  while (out.length && !out[out.length - 1].length) out.pop();
  return out;
}

/** Texto da fibra de um ledwall: conversores, n.º de fibras e tipo. */
export function fiberText(res: WiringResult): string | null {
  const f = res.fiber;
  if (!f) return null;
  const main = f.links.filter((l) => !l.backup).length, bk = f.links.length - main;
  return `${f.units} × ${f.converter?.model ?? 'conversor'} · ${main} fibra(s)${bk ? ` + ${bk} de backup` : ''} LC duplex ${f.mode === 'SM' ? 'single mode (OS2)' : 'multimode (OM3/OM4)'} de ${f.lengthM} m`;
}

/** Porta do conversor que alimenta uma cadeia («CVT #1 · P3»), ou null sem fibra. */
export function fiberFeedLabel(res: WiringResult, chain: number): string | null {
  const x = res.fiber?.feed[chain];
  return x ? `${res.fiber!.converter?.model ?? 'CVT'}${res.fiber!.units > 1 ? ` #${x.cvt + 1}` : ''} · P${x.port}` : null;
}
