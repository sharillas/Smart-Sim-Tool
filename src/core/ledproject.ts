// LED Project: modelo de dados (em milímetros, eixo Y para cima) e totais por ecrã.
// Independente de `Project.items`: nada aqui toca na vista 3D.
import type { Catalog, DbLed } from './db';
import { newId } from './model';
import { piecesOf } from './ledpieces';
import { piecePolygon, polygonsOverlap } from './ledshape';
import { LedPattern, ledPatternOf } from './ledpattern';
import { ScreenWiring, screenWiringOf } from './ledwiring';

export type PieceKind = 'rect' | 'triangle' | 'quarter' | 'strip';

/** Definição de um cabinet (BD, peça especial ou genérico do utilizador). */
export interface CabinetDef {
  id: string;
  brand: string;
  model: string;
  kind: PieceKind;
  category: 'wall' | 'floor';
  /** Caixa envolvente em mm. */
  w: number;
  h: number;
  d: number;
  /** Resolução em píxeis da caixa envolvente. */
  res: [number, number];
  /** Passo nominal em mm. */
  pitch: number;
  kg: number;
  power: { max: number; avg: number };
  /** Chave em `sources` do ficheiro de dados, quando existe. */
  source?: string;
  /** Valor deduzido ou estimado (não vem de uma tabela do fabricante). */
  estimate?: boolean;
  note?: string;
  floor?: { loadKg?: number; note?: string };
}

export interface Piece { id: string; cabinet: string; x: number; y: number; rot: 0 | 90 | 180 | 270; mirror: boolean }
export interface LedScreen {
  id: string; name: string; pieces: Piece[]; wiring?: Partial<ScreenWiring>;
  /** Test pattern do ecrã (as mesmas opções do ledwall 3D) e se está ligado. */
  pattern?: Partial<LedPattern>; patternOn?: boolean;
  /** Espaço antes do ecrã no canvas (mm, ao passo dos cabinets); sem valor usa o espaço global em px. */
  gapMm?: number;
}
export interface LedProject { screens: LedScreen[]; customCabinets: CabinetDef[]; canvas: { gap: number } }

export const defaultLedProject = (): LedProject => ({ screens: [], customCabinets: [], canvas: { gap: 0 } });

const isRot = (r: unknown): r is Piece['rot'] => r === 0 || r === 90 || r === 180 || r === 270;
const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** Projeto normalizado: cópia profunda, com o que falta preenchido e o que não presta descartado. */
export function ledProjectOf(p: { ledProject?: Partial<LedProject> }): LedProject {
  const d = defaultLedProject(), src = p.ledProject ?? {};
  const screens: LedScreen[] = [];
  for (const s of Array.isArray(src.screens) ? src.screens : []) {
    if (!s || typeof s.id !== 'string' || !Array.isArray(s.pieces)) continue;
    const pieces: Piece[] = [];
    for (const pc of s.pieces) {
      if (!pc || typeof pc.id !== 'string' || typeof pc.cabinet !== 'string' || !fin(pc.x) || !fin(pc.y) || !isRot(pc.rot)) continue;
      pieces.push({ id: pc.id, cabinet: pc.cabinet, x: pc.x, y: pc.y, rot: pc.rot, mirror: pc.mirror === true });
    }
    const screen: LedScreen = { id: s.id, name: typeof s.name === 'string' ? s.name : s.id, pieces };
    if (s.wiring && typeof s.wiring === 'object') screen.wiring = screenWiringOf(s);
    if (s.pattern && typeof s.pattern === 'object') screen.pattern = ledPatternOf(s);
    if (s.patternOn === true) screen.patternOn = true;
    if (fin(s.gapMm) && s.gapMm >= 0) screen.gapMm = s.gapMm;
    screens.push(screen);
  }
  const gap = src.canvas?.gap;
  return { screens, customCabinets: piecesOf({ pieces: src.customCabinets }), canvas: { gap: fin(gap) && gap >= 0 ? gap : d.canvas.gap } };
}

export function cabinetFromDb(l: DbLed): CabinetDef {
  return {
    id: l.id, brand: l.brand, model: l.model, kind: 'rect', category: 'wall',
    w: l.panel.w, h: l.panel.h, d: l.panel.d, res: [l.res[0], l.res[1]], pitch: l.pitch, kg: l.kg,
    power: { max: l.power.max, avg: l.power.avg }, source: l.src?.[0], note: l.note,
  };
}

let specialPieces: CabinetDef[] = [];
/** Regista as peças especiais da aplicação (o `core` não lê ficheiros): passam a entrar em `cabinetList` por omissão. */
export function setSpecialPieces(list: CabinetDef[]): void { specialPieces = list; }

/** BD, peças especiais e genéricos do projeto, por esta ordem; com ids repetidos o último ganha. */
export function cabinetList(p: { ledProject?: Partial<LedProject> }, cat: Catalog, pieces: CabinetDef[] = specialPieces): CabinetDef[] {
  const m = new Map<string, CabinetDef>();
  for (const l of cat.db.led) m.set(l.id, cabinetFromDb(l));
  for (const c of pieces) m.set(c.id, c);
  for (const c of ledProjectOf(p).customCabinets) m.set(c.id, c);
  return [...m.values()];
}

export const findCabinet = (list: CabinetDef[], id: string): CabinetDef | undefined => list.find((c) => c.id === id);

export interface Box { x: number; y: number; w: number; h: number }

/** Caixa da peça em mm (a rotação de 90° ou 270° troca largura e altura). */
export function pieceBox(pc: Piece, cab: CabinetDef): Box {
  const swap = pc.rot === 90 || pc.rot === 270;
  return { x: pc.x, y: pc.y, w: swap ? cab.h : cab.w, h: swap ? cab.w : cab.h };
}

/** Só a sobreposição estrita conta: encostar é permitido. */
export const boxesOverlap = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;

export const snapMm = (v: number, step: number): number => (step > 0 ? Math.round(v / step) * step : v);

export interface ScreenTotals {
  /** Há passos diferentes no ecrã: a resolução em píxeis deixa de ter sentido única. */
  mixedPitch: boolean;
  pieces: number; missing: number; widthMm: number; heightMm: number; resX: number; resY: number;
  areaM2: number; kg: number; powerMaxW: number; powerAvgW: number;
  overlaps: [string, string][]; warnings: string[]; byCabinet: { id: string; count: number }[];
}

/** Resolução em píxeis da caixa da peça (rodada). */
export const pieceRes = (pc: Piece, cab: CabinetDef): [number, number] =>
  pc.rot === 90 || pc.rot === 270 ? [cab.res[1], cab.res[0]] : [cab.res[0], cab.res[1]];

const AREA_FACTOR: Record<PieceKind, number> = { rect: 1, strip: 1, triangle: 0.5, quarter: Math.PI / 4 };
const r1 = (n: number): number => Math.round(n * 10) / 10;

const isBoxLike = (c: CabinetDef): boolean => c.kind === 'rect' || c.kind === 'strip';
/** As caixas já se sobrepõem; para formas não retangulares confirma-se pelo polígono real. */
const shapesOverlap = (a: { pc: Piece; cab: CabinetDef }, b: { pc: Piece; cab: CabinetDef }): boolean =>
  (isBoxLike(a.cab) && isBoxLike(b.cab)) || polygonsOverlap(piecePolygon(a.pc, a.cab), piecePolygon(b.pc, b.cab));

export function screenTotals(s: LedScreen, cabs: CabinetDef[]): ScreenTotals {
  const byId = new Map(cabs.map((c) => [c.id, c]));
  const found: { pc: Piece; cab: CabinetDef; box: Box }[] = [];
  let missing = 0, area = 0, kg = 0, pmax = 0, pavg = 0;
  const counts = new Map<string, number>();
  for (const pc of s.pieces) {
    const cab = byId.get(pc.cabinet);
    if (!cab) { missing++; continue; }
    found.push({ pc, cab, box: pieceBox(pc, cab) });
    area += (cab.w * cab.h * AREA_FACTOR[cab.kind]) / 1e6;
    kg += cab.kg; pmax += cab.power.max; pavg += cab.power.avg;
    counts.set(cab.id, (counts.get(cab.id) ?? 0) + 1);
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, px0 = Infinity, py0 = Infinity, px1 = -Infinity, py1 = -Infinity;
  for (const { pc, cab, box } of found) {
    const [rw, rh] = pieceRes(pc, cab), kx = rw / box.w, ky = rh / box.h;
    x0 = Math.min(x0, box.x); y0 = Math.min(y0, box.y); x1 = Math.max(x1, box.x + box.w); y1 = Math.max(y1, box.y + box.h);
    px0 = Math.min(px0, Math.round(box.x * kx)); py0 = Math.min(py0, Math.round(box.y * ky));
    px1 = Math.max(px1, Math.round(box.x * kx) + rw); py1 = Math.max(py1, Math.round(box.y * ky) + rh);
  }
  const any = found.length > 0;
  const overlaps: [string, string][] = [];
  for (let i = 0; i < found.length; i++)
    for (let j = i + 1; j < found.length; j++)
      if (boxesOverlap(found[i].box, found[j].box) && shapesOverlap(found[i], found[j])) overlaps.push([found[i].pc.id, found[j].pc.id]);
  const warnings: string[] = [];
  if (missing) warnings.push(`${missing} peça(s) com cabinet em falta: ficam de fora dos totais.`);
  if (overlaps.length) warnings.push(`${overlaps.length} par(es) de peças sobrepostas.`);
  const pitches = [...new Set(found.map((f) => f.cab.pitch))].sort((a, b) => a - b);
  if (pitches.length > 1) warnings.push(`Passos diferentes no mesmo ecrã (${pitches.join(', ')} mm): vários passos no mesmo canvas ainda não são tratados.`);
  const cats = new Set(found.map((f) => f.cab.category));
  if (cats.size > 1) warnings.push('Peças de chão misturadas com peças de parede no mesmo ecrã.');
  return {
    mixedPitch: pitches.length > 1,
    pieces: found.length, missing,
    widthMm: any ? x1 - x0 : 0, heightMm: any ? y1 - y0 : 0, resX: any ? px1 - px0 : 0, resY: any ? py1 - py0 : 0,
    areaM2: Math.round(area * 1e4) / 1e4, kg: r1(kg), powerMaxW: r1(pmax), powerAvgW: r1(pavg),
    overlaps, warnings, byCabinet: [...counts].map(([id, count]) => ({ id, count })),
  };
}

/** «MG10 1.9 × 8 · MG12 2.6 (triângulo) × 2»: cabinets do ecrã por ordem de aparecimento. */
export function screenSummary(s: LedScreen, cabs: CabinetDef[]): string {
  const counts = new Map<string, number>();
  for (const pc of s.pieces) counts.set(pc.cabinet, (counts.get(pc.cabinet) ?? 0) + 1);
  if (!counts.size) return 'sem peças';
  return [...counts].map(([id, n]) => `${findCabinet(cabs, id)?.model ?? id} × ${n}`).join(' · ');
}

export const newScreen = (name: string): LedScreen => ({ id: newId('scr'), name, pieces: [] });
/** Cópia de um ecrã com peças novas; as cadeias manuais de sinal e corrente passam a apontar para as peças novas. */
export function duplicateScreen(sc: LedScreen, name: string): LedScreen {
  const copy = structuredClone(sc);
  const ids = new Map<string, string>();
  copy.pieces = sc.pieces.map((p) => { const id = newId('pc'); ids.set(p.id, id); return { ...p, id }; });
  copy.id = newId('scr');
  copy.name = name;
  if (copy.wiring) {
    const remap = (cs?: string[][]): string[][] => (cs ?? []).map((c) => c.filter((id) => ids.has(id)).map((id) => ids.get(id)!));
    copy.wiring.data = remap(copy.wiring.data);
    copy.wiring.power = remap(copy.wiring.power);
  }
  return copy;
}
export const newPiece = (cabinet: string, x: number, y: number): Piece => ({ id: newId('pc'), cabinet, x, y, rot: 0, mirror: false });
