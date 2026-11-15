// Cálculo de paredes LED: dimensões, resolução, peso, consumos, dados e distâncias de visão.
import { DEG, Vec3 } from './math';
import type { Catalog, DbLed } from './db';
import type { LedWallItem, Settings } from './model';

/** Píxeis por porta Ethernet de 1 Gb a 60 Hz / 8 bit (valor típico NovaStar). */
export const PX_PER_PORT = 650_000;
/** Carga máxima recomendada por circuito (fração do disjuntor). */
export const CIRCUIT_LOAD = 0.8;

export interface LedWallResult {
  id: string;
  name: string;
  ok: boolean;
  warnings: string[];
  model: string;
  pitch: number;
  cols: number;
  rows: number;
  panels: number;
  /** Largura desenvolvida (soma dos painéis) e corda (extremo a extremo), em m. */
  widthM: number;
  chordM: number;
  heightM: number;
  depthM: number;
  resX: number;
  resY: number;
  pixels: number;
  aspect: number;
  diagonalIn: number;
  areaM2: number;
  weightKg: number;
  nits: number;
  powerMaxW: number;
  powerAvgW: number;
  currentMaxA: number;
  currentAvgA: number;
  btuH: number;
  circuits16A: number;
  ports: number;
  /** Distância mínima (regra 1 m por mm de pitch) e distância a que o pixel deixa de se distinguir (1 arcmin). */
  minViewM: number;
  retinaViewM: number;
}

export interface ColumnFrame { center: Vec3; yawDeg: number }

/** Posição e orientação de cada coluna no referencial local da parede (centro na origem, face para +Z). */
export function ledColumns(item: LedWallItem, panel: DbLed): ColumnFrame[] {
  const w = panel.panel.w / 1000;
  const pts: [number, number][] = [[0, 0]];
  const head: number[] = [];
  for (let i = 0; i < item.cols; i++) {
    const h = (-(item.cols - 1) / 2 + i) * item.curveDeg * DEG;
    head.push(h);
    const [x, z] = pts[i];
    pts.push([x + w * Math.cos(h), z + w * Math.sin(h)]);
  }
  const cx = (pts[0][0] + pts[item.cols][0]) / 2;
  const zs = pts.map((p) => p[1]);
  const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  return head.map((h, i) => ({
    center: [(pts[i][0] + pts[i + 1][0]) / 2 - cx, 0, (pts[i][1] + pts[i + 1][1]) / 2 - cz],
    yawDeg: -h / DEG,
  }));
}

export function analyzeLedWall(item: LedWallItem, cat: Catalog, settings: Settings): LedWallResult {
  const panel = cat.led(item.panel);
  const base: LedWallResult = {
    id: item.id, name: item.name, ok: false, warnings: [], model: item.panel, pitch: 0, cols: item.cols, rows: item.rows,
    panels: 0, widthM: 0, chordM: 0, heightM: 0, depthM: 0, resX: 0, resY: 0, pixels: 0, aspect: 0, diagonalIn: 0,
    areaM2: 0, weightKg: 0, nits: 0, powerMaxW: 0, powerAvgW: 0, currentMaxA: 0, currentAvgA: 0, btuH: 0,
    circuits16A: 0, ports: 0, minViewM: 0, retinaViewM: 0,
  };
  if (!panel) return { ...base, warnings: [`Painel LED desconhecido: ${item.panel}`] };

  const cols = Math.max(1, Math.round(item.cols)), rows = Math.max(1, Math.round(item.rows));
  const pw = panel.panel.w / 1000, ph = panel.panel.h / 1000;
  const panels = cols * rows;
  const widthM = cols * pw, heightM = rows * ph;
  const frames = ledColumns({ ...item, cols }, panel);
  const first = frames[0], last = frames[frames.length - 1];
  const end = (f: ColumnFrame, sign: number): [number, number] => [
    f.center[0] + (sign * pw / 2) * Math.cos(-f.yawDeg * DEG),
    f.center[2] + (sign * pw / 2) * Math.sin(-f.yawDeg * DEG),
  ];
  const a = end(first, -1), b = end(last, 1);
  const chordM = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const resX = cols * panel.res[0], resY = rows * panel.res[1];
  const k = Math.min(100, Math.max(0, item.brightnessPct)) / 100;
  // O consumo acompanha o brilho de forma aproximadamente linear acima do consumo em vazio.
  const powerMaxW = panels * panel.power.max * (0.15 + 0.85 * k);
  const powerAvgW = panels * panel.power.avg * (0.15 + 0.85 * k);
  const v = settings.mainsVoltage;

  const warnings: string[] = [];
  if (panel.verified !== 'fabricante') warnings.push(`Dados do ${panel.model} não confirmados na ficha do fabricante (${panel.verified}).`);
  if (item.curveDeg !== 0) {
    if (!panel.curve) warnings.push('Este painel não tem curvatura publicada.');
    else if (item.curveDeg < panel.curve.min || item.curveDeg > panel.curve.max)
      warnings.push(`Curvatura ${item.curveDeg}° fora da gama do painel (${panel.curve.min}° a ${panel.curve.max}°).`);
  }
  if (panel.maxHang && rows * (panel.panel.h / 500) > panel.maxHang)
    warnings.push(`${rows} linhas excede o máximo suspenso do fabricante (${panel.maxHang} painéis de 500 mm).`);
  if (Math.abs(item.curveDeg) * (cols - 1) > 360) warnings.push('A curvatura total excede 360°.');

  return {
    ...base,
    ok: true, warnings, model: `${panel.brand} ${panel.model}`, pitch: panel.pitch, cols, rows, panels,
    widthM, chordM, heightM, depthM: panel.panel.d / 1000, resX, resY, pixels: resX * resY,
    aspect: widthM / heightM,
    diagonalIn: Math.hypot(widthM, heightM) / 0.0254,
    areaM2: widthM * heightM,
    weightKg: panels * panel.kg,
    nits: panel.nits * k,
    powerMaxW, powerAvgW,
    currentMaxA: powerMaxW / v, currentAvgA: powerAvgW / v,
    btuH: powerAvgW * 3.412,
    circuits16A: Math.ceil(powerMaxW / (v * 16 * CIRCUIT_LOAD)),
    ports: Math.ceil((resX * resY) / PX_PER_PORT),
    minViewM: panel.pitch,
    retinaViewM: (panel.pitch / 1000) / Math.tan(DEG / 60),
  };
}
