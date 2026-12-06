// Cablagem de um ecrã do LED Project: mesmos campos que `LedWiring` (3D), com as cadeias em ids de peças.
import { Corner, defaultWiring } from './model';

export interface ScreenWiring {
  /** Id da controladora na base de dados ('' = por escolher). */
  processor: string;
  /** N.º mínimo de controladoras principais (0 = as necessárias). */
  controllers: number;
  /** Sinal de entrada (ver `inputChoices`): 'std4k' (HDMI 2.0 / DP 1.4, 4096 × 2160) por omissão, 'auto' ou o id de um conector. */
  input: string;
  /** Largura e altura máximas do sinal de cada controladora (px); 0 = as do sinal de entrada escolhido. */
  srcW: number;
  srcH: number;
  fps: number;
  bitDepth: 8 | 10;
  dataMode: 'auto' | 'manual';
  dataStart: Corner;
  /** Sentido das cadeias: 'auto' = vertical, de baixo para cima, e horizontal só se gastar menos portas. */
  dataDir: 'v' | 'h' | 'auto';
  /** Cadeias de sinal (ids de peças), cada uma é uma porta. */
  data: string[][];
  backup: 'none' | 'ports' | 'processor';
  backupProcessor: string;
  spares: number;
  spareProcessor: string;
  /** Disjuntor de cada circuito (A). */
  circuitA: number;
  powerMode: 'auto' | 'manual';
  powerStart: Corner;
  powerDir: 'v' | 'h';
  power: string[][];
}

export const defaultScreenWiring = (): ScreenWiring => {
  const d = defaultWiring();
  return {
    processor: '', controllers: 0, input: 'std4k', srcW: 0, srcH: 0, fps: d.fps, bitDepth: d.bitDepth,
    dataMode: d.dataMode, dataStart: d.dataStart, dataDir: 'auto', data: [],
    backup: 'none', backupProcessor: '', spares: 0, spareProcessor: '',
    circuitA: d.circuitA, powerMode: d.powerMode, powerStart: d.powerStart, powerDir: d.powerDir, power: [],
  };
};

const pick = <T>(v: unknown, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);
const str = (v: unknown, d: string): string => (typeof v === 'string' ? v : d);
const posNum = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : d);
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
const chains = (v: unknown): string[][] => (Array.isArray(v) ? v.filter(Array.isArray).map((c) => (c as unknown[]).filter((x): x is string => typeof x === 'string')) : []);

const CORNERS = ['bl', 'br', 'tl', 'tr'] as const;

/** Cablagem completa do ecrã: o que falta ou não presta volta ao valor omisso. */
export function screenWiringOf(s: { wiring?: Partial<ScreenWiring> }): ScreenWiring {
  const d = defaultScreenWiring(), w: Partial<Record<keyof ScreenWiring, unknown>> = s.wiring ?? {};
  return {
    processor: str(w.processor, d.processor), controllers: count(w.controllers), input: str(w.input, d.input) || d.input, srcW: count(w.srcW), srcH: count(w.srcH),
    fps: posNum(w.fps, d.fps), bitDepth: pick(w.bitDepth, [8, 10] as const, d.bitDepth),
    dataMode: pick(w.dataMode, ['auto', 'manual'] as const, d.dataMode), dataStart: pick(w.dataStart, CORNERS, d.dataStart),
    dataDir: pick(w.dataDir, ['v', 'h', 'auto'] as const, d.dataDir), data: chains(w.data),
    backup: pick(w.backup, ['none', 'ports', 'processor'] as const, d.backup), backupProcessor: str(w.backupProcessor, d.backupProcessor),
    spares: count(w.spares), spareProcessor: str(w.spareProcessor, d.spareProcessor),
    circuitA: posNum(w.circuitA, d.circuitA), powerMode: pick(w.powerMode, ['auto', 'manual'] as const, d.powerMode),
    powerStart: pick(w.powerStart, CORNERS, d.powerStart), powerDir: pick(w.powerDir, ['v', 'h'] as const, d.powerDir), power: chains(w.power),
  };
}
