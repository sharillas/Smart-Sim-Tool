// Cálculo de ledwalls: dimensões, resolução, peso, consumos, dados e distâncias de visão.
import { ampVoltage } from './powerfactor';
import { DEG, Vec3 } from './math';
import type { Catalog, DbLed } from './db';
import type { LedWallItem, Settings } from './model';
import { headings, jointIssues } from './ledcurve';
import { flexColumns, flexIssues, type FlexPiece } from './ledflex';
import { rowIssues, rowSpecs } from './ledrows';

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

/** Posição de uma parede em relação ao chão e às vizinhas (paredes viradas para o mesmo lado). */
export interface LedSpacing {
  id: string;
  /** Altura da base ao chão (m). */
  floorM: number;
  right: { name: string; gapM: number } | null;
  above: { name: string; gapM: number } | null;
}

/**
 * Distância entre ledwalls vizinhas, medida no plano dos ledwalls: «à direita» = a mais próxima à direita com
 * alturas sobrepostas; «acima» = a mais próxima por cima com larguras sobrepostas. Só compara ledwalls com a mesma
 * orientação (yaw ±1°, sem inclinação) e a menos de 1 m de profundidade uma da outra. Gap negativo = sobrepostas.
 */
export function ledSpacing(walls: LedWallItem[], results: { id: string; ok: boolean; chordM: number; heightM: number }[]): LedSpacing[] {
  const box = walls.map((w) => {
    const r = results.find((x) => x.id === w.id);
    const yaw = w.rot[0] * DEG, ax: Vec3 = [Math.cos(yaw), 0, -Math.sin(yaw)], nz: Vec3 = [Math.sin(yaw), 0, Math.cos(yaw)];
    const x = w.pos[0] * ax[0] + w.pos[2] * ax[2], z = w.pos[0] * nz[0] + w.pos[2] * nz[2];
    const hw = (r?.chordM ?? 0) / 2, hh = (r?.heightM ?? 0) / 2;
    return { w, ok: !!r?.ok, yaw: w.rot[0], flat: Math.abs(w.rot[1]) < 1 && Math.abs(w.rot[2]) < 1, x0: x - hw, x1: x + hw, y0: w.pos[1] - hh, y1: w.pos[1] + hh, z };
  });
  const same = (a: (typeof box)[0], b: (typeof box)[0]) =>
    a !== b && a.ok && b.ok && a.flat && b.flat && Math.abs(((a.yaw - b.yaw + 540) % 360) - 180) < 1 && Math.abs(a.z - b.z) < 1;
  const eps = 1e-3;
  return box.map((a) => {
    let right: LedSpacing['right'] = null, above: LedSpacing['above'] = null;
    for (const b of box) {
      if (!same(a, b)) continue;
      if (b.y0 < a.y1 - eps && a.y0 < b.y1 - eps && b.x0 + b.x1 > a.x0 + a.x1) {
        const gap = b.x0 - a.x1;
        if (!right || gap < right.gapM) right = { name: b.w.name, gapM: gap };
      }
      if (b.x0 < a.x1 - eps && a.x0 < b.x1 - eps && b.y0 + b.y1 > a.y0 + a.y1) {
        const gap = b.y0 - a.y1;
        if (!above || gap < above.gapM) above = { name: b.w.name, gapM: gap };
      }
    }
    return { id: a.w.id, floorM: a.y0, right, above };
  });
}

/** Coluna: centro e orientação da corda; nos cabinets de canto, o arco (graus, < 0 = convexo) e o raio (m). */
/** Peças que desenham uma coluna: uma só (a coluna inteira) ou, nos cabinets Flex com metades, as fatias dos arcos. `x`,`z` = centro; `w` = largura. */
export interface ColumnPiece { x: number; z: number; yawDeg: number; w: number }
export function columnPieces(f: ColumnFrame, pw: number): ColumnPiece[] {
  return f.slices ? f.slices.map((s) => ({ x: s.center[0], z: s.center[1], yawDeg: s.yawDeg, w: s.w })) : [{ x: f.center[0], z: f.center[2], yawDeg: f.yawDeg, w: pw }];
}

export interface ColumnFrame {
  center: Vec3; yawDeg: number; arcDeg?: number; radius?: number;
  /** Cabinets Flex com ângulo por metade: as pontas (X, Z) e as fatias de desenho. */
  ends?: [[number, number], [number, number]];
  slices?: FlexPiece[];
}

/** Posição e orientação de cada coluna no referencial local do ledwall (centro na origem, face para +Z). */
export function ledColumns(item: LedWallItem, panel: DbLed): ColumnFrame[] {
  const w = panel.panel.w / 1000;
  if (panel.cornerDeg) return cornerColumns(item, panel);
  const flex = flexColumns(item, panel);
  if (flex) return flex.map((c) => ({ center: [c.center[0], 0, c.center[1]], yawDeg: c.yawDeg, ends: c.ends, slices: c.pieces }));
  const cols = Math.max(1, Math.round(item.cols));
  const pts: [number, number][] = [[0, 0]];
  const head = headings({ ...item, cols });
  for (let i = 0; i < cols; i++) {
    const [x, z] = pts[i];
    pts.push([x + w * Math.cos(head[i]), z + w * Math.sin(head[i])]);
  }
  const cx = (pts[0][0] + pts[cols][0]) / 2;
  const zs = pts.map((p) => p[1]);
  const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  return head.map((h, i) => ({
    center: [(pts[i][0] + pts[i + 1][0]) / 2 - cx, 0, (pts[i][1] + pts[i + 1][1]) / 2 - cz],
    yawDeg: -h / DEG,
  }));
}

/**
 * Cabinets de canto (ex.: Traulux T-Rent canto, 90°): cada coluna é um arco de `cornerDeg` com o comprimento do arco igual à
 * largura do cabinet (raio = largura / ângulo). As colunas seguem-se pela tangente, a começar na direção X.
 */
function cornerColumns(item: LedWallItem, panel: DbLed): ColumnFrame[] {
  const th = (panel.cornerDeg! * Math.PI) / 180, R = panel.panel.w / 1000 / th, c = 2 * R * Math.sin(th / 2);
  const s = item.cornerIn ? 1 : -1;
  const pts: [number, number][] = [[0, 0]], head: number[] = [];
  let t = 0;
  for (let i = 0; i < item.cols; i++) {
    const h = t + (s * th) / 2;
    head.push(h);
    const [x, z] = pts[i];
    pts.push([x + c * Math.cos(h), z + c * Math.sin(h)]);
    t += s * th + item.curveDeg * DEG;
  }
  // Sem rodar: o arco começa na direção X (continua um ledwall reta encostada à esquerda) e vira 90° por coluna.
  const n = item.cols, rot = 0;
  const rp = pts.map(([x, z]): [number, number] => [x * Math.cos(rot) - z * Math.sin(rot), x * Math.sin(rot) + z * Math.cos(rot)]);
  const cx = (rp[0][0] + rp[n][0]) / 2, zs = rp.map((p) => p[1]), cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  return head.map((h, i) => ({
    center: [(rp[i][0] + rp[i + 1][0]) / 2 - cx, 0, (rp[i][1] + rp[i + 1][1]) / 2 - cz],
    yawDeg: -(h + rot) / DEG,
    arcDeg: (s * th) / DEG,
    radius: R,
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
  const pw = panel.panel.w / 1000;
  const rowList = rowSpecs({ ...item, rows }, cat);
  const sum = (f: (p: DbLed) => number): number => rowList.reduce((a, x) => a + f(x.panel), 0);
  const panels = cols * rows;
  const widthM = cols * pw, heightM = rowList.reduce((a, x) => a + x.h, 0);
  const frames = ledColumns({ ...item, cols }, panel);
  const first = frames[0], last = frames[frames.length - 1];
  const end = (f: ColumnFrame, sign: number): [number, number] => [
    f.center[0] + (sign * pw / 2) * Math.cos(-f.yawDeg * DEG),
    f.center[2] + (sign * pw / 2) * Math.sin(-f.yawDeg * DEG),
  ];
  const a = first.ends ? first.ends[0] : end(first, -1), b = last.ends ? last.ends[1] : end(last, 1);
  const chordM = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const resX = cols * panel.res[0], resY = sum((p) => p.res[1]);
  const k = Math.min(100, Math.max(0, item.brightnessPct)) / 100;
  // O consumo acompanha o brilho de forma aproximadamente linear acima do consumo em vazio.
  const powerMaxW = cols * sum((p) => p.power.max) * (0.15 + 0.85 * k);
  const powerAvgW = cols * sum((p) => p.power.avg) * (0.15 + 0.85 * k);
  const v = ampVoltage(settings);

  const warnings: string[] = [];
  if (panel.verified !== 'fabricante') warnings.push(`Dados do ${panel.model} não confirmados na ficha do fabricante (${panel.verified}).`);
  const cornerJoint = !!panel.cornerDeg && item.curveMode === 'joint';
  if (cornerJoint) warnings.push('Cabinets de canto não suportam curvatura por junta: usa-se o ângulo fixo.');
  if (first.ends) warnings.push(...flexIssues({ ...item, cols }, panel));
  else warnings.push(...jointIssues({ ...item, cols, ...(cornerJoint ? { curveMode: 'fixed' as const } : {}) }, panel));
  warnings.push(...rowIssues(item, cat));
  if (panel.maxHang && sum((p) => p.panel.h / 500) > panel.maxHang)
    warnings.push(`${rows} linhas excede o máximo suspenso do fabricante (${panel.maxHang} painéis de 500 mm).`);

  return {
    ...base,
    ok: true, warnings, model: `${panel.brand} ${panel.model}`, pitch: panel.pitch, cols, rows, panels,
    widthM, chordM, heightM, depthM: panel.panel.d / 1000, resX, resY, pixels: resX * resY,
    aspect: widthM / heightM,
    diagonalIn: Math.hypot(widthM, heightM) / 0.0254,
    areaM2: widthM * heightM,
    weightKg: cols * sum((p) => p.kg),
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
