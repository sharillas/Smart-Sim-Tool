// Cablagem de paredes LED: cadeias de sinal por porta e circuitos de corrente, com validação da controladora.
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
  /** Controladoras necessárias para as portas e píxeis usados. */
  processorsNeeded: number;
  unassignedData: number[];
  unassignedPower: number[];
  warnings: string[];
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
export function autoChains(cols: number, rows: number, start: Corner, dir: 'v' | 'h', maxTiles: number): number[][] {
  const cap = Math.max(1, Math.floor(maxTiles));
  const chains: number[][] = [];
  let current: number[] = [], linesInChain = 0;
  const flush = () => { if (current.length) chains.push(current); current = []; linesInChain = 0; };
  for (const line of lines(cols, rows, start, dir)) {
    if (line.length > cap) {
      flush();
      for (let i = 0; i < line.length; i += cap) chains.push(line.slice(i, i + cap));
      continue;
    }
    if (current.length + line.length > cap) flush();
    current.push(...(linesInChain % 2 ? [...line].reverse() : line));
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
  const tilePixels = panel.res[0] * panel.res[1], tileWatts = panel.power.max;
  const pxPerPort = portCapacity(processor, wiring);
  const circuitW = settings.mainsVoltage * wiring.circuitA * CIRCUIT_LOAD;

  const dataChains = wiring.dataMode === 'manual'
    ? sanitize(wiring.data, count)
    : autoChains(cols, rows, wiring.dataStart, wiring.dataDir, pxPerPort / tilePixels);
  const powerChains = wiring.powerMode === 'manual'
    ? sanitize(wiring.power, count)
    : autoChains(cols, rows, wiring.powerStart, wiring.powerDir, circuitW / tileWatts);

  const info = (chains: number[][], unit: number, cap: number): ChainInfo[] =>
    chains.map((tiles) => ({ tiles, load: tiles.length * unit, usage: (tiles.length * unit) / cap, jumps: jumpsOf(tiles, cols) }));
  const data = info(dataChains, tilePixels, pxPerPort), power = info(powerChains, tileWatts, circuitW);
  const missing = (chains: number[][]) => {
    const used = new Set(chains.flat());
    return [...Array(count).keys()].filter((t) => !used.has(t));
  };
  const unassignedData = missing(dataChains), unassignedPower = missing(powerChains);
  const totalPixels = count * tilePixels, resX = cols * panel.res[0], resY = rows * panel.res[1];
  const usedPorts = data.filter((c) => c.tiles.length).length;

  const warnings: string[] = [];
  let processorsNeeded = 0;
  if (!processor) warnings.push('Sem controladora escolhida: a capacidade por porta usa o valor típico de 650 000 px.');
  else if (processor.led) {
    const cap = processor.led;
    processorsNeeded = Math.max(1, Math.ceil(usedPorts / cap.ethPorts), Math.ceil(totalPixels / cap.maxPixels));
    if (usedPorts > cap.ethPorts)
      warnings.push(`${usedPorts} portas usadas e a ${processor.model} tem ${cap.ethPorts}: são precisas ${Math.ceil(usedPorts / cap.ethPorts)} unidades.`);
    if (totalPixels > cap.maxPixels)
      warnings.push(`${(totalPixels / 1e6).toFixed(2)} MP excede os ${(cap.maxPixels / 1e6).toFixed(2)} MP de uma ${processor.model}.`);
    if (cap.maxWidth && resX > cap.maxWidth) warnings.push(`Largura de ${resX} px excede o máximo de ${cap.maxWidth} px da ${processor.model}.`);
    if (cap.maxHeight && resY > cap.maxHeight) warnings.push(`Altura de ${resY} px excede o máximo de ${cap.maxHeight} px da ${processor.model}.`);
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
  if (unassignedPower.length) warnings.push(`${unassignedPower.length} tile(s) sem corrente.`);

  return {
    id: item.id, name: item.name, cols, rows, wiring, processor, pxPerPort, tilePixels, tileWatts, totalPixels, resX, resY,
    data, power, circuitW, processorsNeeded, unassignedData, unassignedPower, warnings,
  };
}

/** Cores para distinguir cadeias (repetem a partir da 12.ª). */
export const CHAIN_COLORS = ['#e8590c', '#1c7ed6', '#2f9e44', '#ae3ec9', '#f08c00', '#0c8599', '#e03131', '#5f3dc4', '#74b816', '#d6336c', '#1098ad', '#b08900'];
