// Estrados Prolyte StageDex: decks, pernas, guarda-corpos EasyRail e escadas.
// Dados do site da Prolyte (página do Topline 2×1 SM-D-T-200100, folhetos GM5 e GMF):
//  - Topline 2×1: 35,6 kg, 750 kg/m² (UDL), aro em alumínio EN AW 6063 T6, contraplacado de bétula antiderrapante;
//  - GM5 2×1: 28 kg, 500 kg/m², 50 mm de espessura; GMF 2×1: 25 kg, 750 kg/m², 50 mm; Basicline 2×1: ~35 kg (GM5 é 7 kg mais leve);
//  - pernas Ø48 × 3 mm (fixas e reguláveis), telescópicas 48,3 × 4 / 60 × 5 mm, de 20 a 100 cm.
// A espessura do Topline / Basicline (~100 mm), os pesos dos tamanhos mais pequenos, o EasyRail e as escadas são estimativas.
import type { Item, StageItem } from './model';
import type { Vec3 } from './math';

export interface DeckType {
  id: string;
  line: string;
  /** Código Prolyte. */
  code: string;
  w: number;
  d: number;
  /** Espessura (m). */
  t: number;
  kg: number;
  /** Carga útil (kg/m², UDL). */
  load: number;
  /** Medidas da ficha (true) ou estimadas. */
  official: boolean;
}

const dk = (line: string, code: string, w: number, d: number, t: number, kg2x1: number, load: number, official: boolean): DeckType => ({
  id: `${line.toLowerCase()}-${w * 10}x${d * 10}`, line, code, w, d, t, kg: Math.round(kg2x1 * ((w * d) / 2) * 10) / 10, load, official,
});

export const DECKS: DeckType[] = [
  dk('Topline', 'SM-D-T-200100', 2, 1, 0.1, 35.6, 750, true),
  dk('Topline', 'SM-D-T-200050', 2, 0.5, 0.1, 35.6, 750, false),
  dk('Topline', 'SM-D-T-100100', 1, 1, 0.1, 35.6, 750, false),
  dk('Topline', 'SM-D-T-100050', 1, 0.5, 0.1, 35.6, 750, false),
  dk('Basicline', '', 2, 1, 0.1, 35, 750, false),
  dk('GM5', 'SM-SL-GM5-200100', 2, 1, 0.05, 28, 500, true),
  dk('GMF', '', 2, 1, 0.05, 25, 750, true),
];
export const deckType = (id: string): DeckType => DECKS.find((d) => d.id === id) ?? DECKS[0];

export const LEG = { d: 0.048, min: 0.2, max: 1.0, kgPerM: 1.2 } as const;
/** Comprimentos de perna standard (m). */
export const LEG_LENGTHS = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0];
export const RAIL = { h: 1.1, kgPerM: 3.5 } as const;
export const STEP = { rise: 0.2, run: 0.3, w: 1.0 } as const;
/** Módulo de escada simples: 1 m de largura, 20 cm de altura; empilha-se e junta-se lado a lado. Peso estimado. */
export const STAIR_MODULE = { w: 1, rise: 0.2, tread: 0.2, kg: 6 } as const;

/** Cor de cada tamanho de estrado (e dos módulos de escada) nas folhas do PDF. */
const DECK_COLORS: Record<string, string> = { '2x1': '#2563eb', '2x0.5': '#16a34a', '1x1': '#f59e0b', '1x0.5': '#db2777' };
export const deckColor = (d: Pick<DeckType, 'w' | 'd'>): string => DECK_COLORS[`${d.w}x${d.d}`] ?? '#6b7280';
export const STAIR_MODULE_COLOR = '#7c3aed';

/** Cores de alcatifa mais comuns; qualquer outra cor em #rrggbb também serve. */
export const CARPETS: { color: string; name: string }[] = [
  { color: '#1a1a1a', name: 'preta' }, { color: '#5f646b', name: 'cinzenta' }, { color: '#a3151a', name: 'vermelha' },
  { color: '#1f3a8a', name: 'azul' }, { color: '#1f6b3a', name: 'verde' }, { color: '#c8b89a', name: 'bege' }, { color: '#f2f2f2', name: 'branca' },
];
export const carpetName = (color: string): string => CARPETS.find((c) => c.color.toLowerCase() === color.toLowerCase())?.name ?? color;

/** Caixa de uma peça do palco, em coordenadas do estrado (origem ao centro, no chão; +Z = frente). */
export interface StageBox {
  kind: 'deck' | 'stairDeck' | 'module';
  deck?: DeckType;
  x0: number; x1: number; z0: number; z1: number; y0: number; y1: number;
  /** É o piso que se pisa (tampo do deck ou módulo de cima de um degrau). */
  cap: boolean;
}

export interface StairLayout {
  side: 'front' | 'back' | 'left' | 'right';
  kind: 'module' | 'deck';
  /** Largura real (m) e unidades lado a lado (módulos de 1 m ou decks). */
  width: number;
  units: number;
  steps: number;
  rise: number;
  /** Altura do último degrau, do degrau de cima ao palco (m). */
  lastRise: number;
  tread: number;
  /** Quanto a escada sai do palco (m). */
  run: number;
  offset: number;
  deck: DeckType | null;
  modules: number;
  decks: number;
  legs: { len: number; qty: number }[];
  kg: number;
  boxes: StageBox[];
  /** Corrimões (pontos no referencial do estrado), só para desenhar. */
  handrails: [Vec3, Vec3][];
  bom: { qty: number; name: string }[];
  warnings: string[];
}

export const STAGE_NOTE = 'StageDex: medidas e cargas do site da Prolyte para o Topline 2×1, GM5 e GMF; espessura do Topline/Basicline, pesos dos tamanhos menores, EasyRail (1,1 m) e escadas são estimativas.';

export interface StageResult {
  id: string;
  name: string;
  deck: DeckType;
  decks: number;
  widthM: number;
  depthM: number;
  heightM: number;
  areaM2: number;
  legs: number;
  legLen: number;
  /** Perna standard escolhida (m) ou 0 se fora da gama. */
  legStd: number;
  railM: number;
  steps: number;
  stairs: number;
  /** Escada: tipo, largura, degraus, peças e caixas para desenhar. */
  stair: StairLayout | null;
  weightKg: number;
  /** Carga útil total (kg). */
  loadKg: number;
  warnings: string[];
  bom: { qty: number; name: string }[];
}

const r2 = (x: number) => Math.round(x * 100) / 100;

export function stageSize(s: StageItem): { w: number; d: number; deck: DeckType } {
  const deck = deckType(s.deck);
  return { w: Math.max(1, Math.round(s.cols)) * deck.w, d: Math.max(1, Math.round(s.rows)) * deck.d, deck };
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/**
 * Escada do palco: degraus de `rise` em `rise` a contar do chão, o mais alto encostado ao palco.
 * Módulos: cada degrau é uma pilha de módulos de 20 cm (1 no de baixo, 2 no seguinte…), repetida na largura.
 * Estrados: cada degrau é uma fila de decks em pernas.
 */
export function stairLayout(s: StageItem): StairLayout | null {
  const side = s.stairs;
  if (!side || side === 'none') return null;
  const { w, d } = stageSize(s), H = Math.max(0, s.pos[1]), cfg = s.stair ?? {};
  const kind = cfg.kind === 'deck' ? 'deck' : 'module';
  const deck = kind === 'deck' ? deckType(cfg.deck ?? 'topline-10x5') : null;
  const unitW = deck ? deck.w : STAIR_MODULE.w;
  const units = Math.max(1, Math.round((cfg.width ?? unitW) / unitW)), width = units * unitW;
  const rise = deck ? clamp(cfg.rise ?? 0.2, 0.1, 0.4) : STAIR_MODULE.rise;
  const tread = deck ? deck.d : clamp(cfg.tread ?? STAIR_MODULE.tread, 0.2, 0.5);
  const steps = Math.max(0, Math.ceil(H / rise - 1e-6) - 1), lastRise = H - steps * rise;
  const edge = side === 'front' || side === 'back' ? w : d, maxOff = Math.max(0, (edge - width) / 2);
  const offset = clamp(cfg.offset ?? 0, -maxOff, maxOff);
  const warnings: string[] = [];
  if (!steps) warnings.push(`Escada: palco a ${r2(H)} m não precisa de degraus.`);
  if (width > edge + 1e-6) warnings.push(`Escada de ${r2(width)} m mais larga que o lado do palco (${r2(edge)} m).`);
  if (steps && Math.abs(lastRise - rise) > 0.005) warnings.push(`Escada: o último degrau, até ao palco, fica com ${Math.round(lastRise * 100)} cm (os outros têm ${Math.round(rise * 100)} cm).`);
  // (u ao longo do lado, v a sair do palco) → referencial do estrado.
  const at = (u: number, v: number): [number, number] =>
    side === 'front' ? [u, d / 2 + v] : side === 'back' ? [-u, -d / 2 - v] : side === 'left' ? [-w / 2 - v, u] : [w / 2 + v, -u];
  const boxes: StageBox[] = [], legMap = new Map<number, number>();
  for (let i = 0; i < steps; i++) {
    const level = steps - i, top = level * rise, v0 = i * tread, v1 = v0 + tread;
    for (let j = 0; j < units; j++) {
      const u0 = offset - width / 2 + j * unitW, a = at(u0, v0), b = at(u0 + unitW, v1);
      const base = { x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), z0: Math.min(a[1], b[1]), z1: Math.max(a[1], b[1]) };
      if (deck) {
        boxes.push({ kind: 'stairDeck', deck, ...base, y0: top - deck.t, y1: top, cap: true });
        const len = Math.round((top - deck.t) * 100) / 100;
        if (len > 0.005) legMap.set(len, (legMap.get(len) ?? 0) + 4);
      } else for (let m = 0; m < level; m++) boxes.push({ kind: 'module', ...base, y0: m * rise, y1: (m + 1) * rise, cap: m === level - 1 });
    }
  }
  const legs = [...legMap].map(([len, qty]) => ({ len, qty })).sort((p, q) => q.len - p.len);
  for (const l of legs) if (l.len < LEG.min - 1e-6) warnings.push(`Escada: o degrau a ${r2(l.len + (deck?.t ?? 0))} m pede pernas de ${Math.round(l.len * 100)} cm e a mais curta é de ${LEG.min * 100} cm (usa pés ou calços).`);
  const modules = boxes.filter((b) => b.kind === 'module').length, decks = boxes.filter((b) => b.kind === 'stairDeck').length;
  const kg = modules * STAIR_MODULE.kg + decks * (deck?.kg ?? 0) + legs.reduce((t, l) => t + l.qty * l.len * LEG.kgPerM, 0);
  const handrails: [Vec3, Vec3][] = steps < 2 || cfg.handrail === false ? [] : [-1, 1].map((sg) => {
    const u = offset + (sg * width) / 2, a = at(u, steps * tread), b = at(u, 0);
    return [[a[0], 0.9, a[1]], [b[0], H + 0.9, b[1]]] as [Vec3, Vec3];
  });
  const cm = (x: number) => Math.round(x * 100);
  const bom: StairLayout['bom'] = [];
  if (modules) bom.push({ qty: modules, name: `Módulo de escada ${cm(STAIR_MODULE.w)} × ${cm(rise)} × ${cm(tread)} cm (L × A × P)` });
  if (decks && deck) bom.push({ qty: decks, name: `Prolyte StageDex ${deck.line} ${deck.w}×${deck.d} m${deck.code ? ` (${deck.code})` : ''} — degraus da escada` });
  for (const l of legs) bom.push({ qty: l.qty, name: `Perna StageDex Ø48 ${cm(l.len)} cm — escada` });
  return { side, kind, width, units, steps, rise, lastRise, tread, run: steps * tread, offset, deck, modules, decks, legs, kg, boxes, handrails, bom, warnings };
}

/** Todas as peças de um palco em caixas: os decks do tampo e os degraus da escada. */
export function stageBoxes(s: StageItem): StageBox[] {
  const { w, d, deck } = stageSize(s), H = Math.max(0, s.pos[1]);
  const out: StageBox[] = [];
  for (let i = 0; i < Math.max(1, Math.round(s.cols)); i++)
    for (let j = 0; j < Math.max(1, Math.round(s.rows)); j++) {
      const x0 = -w / 2 + i * deck.w, z0 = -d / 2 + j * deck.d;
      out.push({ kind: 'deck', deck, x0, x1: x0 + deck.w, z0, z1: z0 + deck.d, y0: H - deck.t, y1: H, cap: true });
    }
  return [...out, ...(stairLayout(s)?.boxes ?? [])];
}

/** Ponto do referencial do estrado (x, altura acima do chão, z) no mundo, com a rotação do palco. */
export function stageWorld(s: StageItem, x: number, y: number, z: number): Vec3 {
  const yaw = (s.rot[0] * Math.PI) / 180, c = Math.cos(yaw), sn = Math.sin(yaw);
  return [s.pos[0] + x * c + z * sn, y, s.pos[2] - x * sn + z * c];
}

export function analyzeStage(s: StageItem): StageResult {
  const { w, d, deck } = stageSize(s);
  const cols = Math.max(1, Math.round(s.cols)), rows = Math.max(1, Math.round(s.rows));
  const decks = cols * rows, H = Math.max(0, s.pos[1]);
  const legLen = H - deck.t;
  // Sem pés: os decks assentam no chão (o tampo fica à altura do deck) e não há pernas na lista.
  const noLegs = !!s.noLegs, legs = noLegs ? 0 : decks * 4;
  const legStd = LEG_LENGTHS.find((l) => l >= legLen - 0.005 && l - legLen < 0.1 + 1e-9) ?? 0;
  const warnings: string[] = [];
  if (noLegs && Math.abs(H - deck.t) > 0.005) warnings.push(`Estrado sem pés: o tampo fica a ${Math.round(deck.t * 100)} cm (altura do deck), não a ${r2(H)} m.`);
  if (!noLegs && legLen < LEG.min - 1e-6) warnings.push(`Altura ${r2(H)} m: a perna mais curta é de ${LEG.min * 100} cm (palco a ${r2(LEG.min + deck.t)} m).`);
  if (!noLegs && legLen > LEG.max + 1e-6) warnings.push(`Pernas de ${r2(legLen)} m: acima de 1 m usa pernas telescópicas ou estrutura de andaime (confirma com a Prolyte).`);
  if (!noLegs && legLen > 0.6) warnings.push('Acima de 60 cm de pernas, contraventa as pernas (diagonais) conforme o manual StageDex.');
  const rails = s.rails ?? {};
  const railM = (rails.front ? w : 0) + (rails.back ? w : 0) + (rails.left ? d : 0) + (rails.right ? d : 0);
  if (H > 0.5 && railM === 0) warnings.push(`Palco a ${r2(H)} m sem guarda-corpos: acima de ~0,5 m o local costuma exigir EasyRail nos lados livres.`);
  const stair = stairLayout(s), stairs = stair ? 1 : 0, steps = stair?.steps ?? 0;
  if (stair) warnings.push(...stair.warnings);
  const weightKg = decks * deck.kg + legs * Math.max(0, legLen) * LEG.kgPerM + railM * RAIL.kgPerM + (stair?.kg ?? 0);
  const bom: StageResult['bom'] = [];
  const add = (q: number, n: string) => { if (q > 0) bom.push({ qty: q, name: n }); };
  add(decks, `Prolyte StageDex ${deck.line} ${deck.w}×${deck.d} m${deck.code ? ` (${deck.code})` : ''}`);
  if (s.carpet) add(Math.ceil(w * d), `Alcatifa ${carpetName(s.carpet)} (m²)`);
  if (legs) add(legs, legLen > LEG.max ? `Perna telescópica StageDex (${Math.round(legLen * 100)} cm)` : `Perna StageDex Ø48 ${Math.round((legStd || legLen) * 100)} cm`);
  if (railM) add(Math.ceil(railM), 'Prolyte StageDex EasyRail (m)');
  for (const l of stair?.bom ?? []) add(l.qty, l.name);
  return {
    id: s.id, name: s.name, deck, decks, widthM: w, depthM: d, heightM: H, areaM2: w * d, legs, legLen, legStd, railM, steps, stairs, stair,
    weightKg, loadKg: w * d * deck.load, warnings, bom,
  };
}

export const isStage = (i: Item): i is StageItem => i.type === 'stage';
