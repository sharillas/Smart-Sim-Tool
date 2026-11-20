// Estrados Prolyte StageDex: decks, pernas, guarda-corpos EasyRail e escadas.
// Dados do site da Prolyte (página do Topline 2×1 SM-D-T-200100, folhetos GM5 e GMF):
//  - Topline 2×1: 35,6 kg, 750 kg/m² (UDL), aro em alumínio EN AW 6063 T6, contraplacado de bétula antiderrapante;
//  - GM5 2×1: 28 kg, 500 kg/m², 50 mm de espessura; GMF 2×1: 25 kg, 750 kg/m², 50 mm; Basicline 2×1: ~35 kg (GM5 é 7 kg mais leve);
//  - pernas Ø48 × 3 mm (fixas e reguláveis), telescópicas 48,3 × 4 / 60 × 5 mm, de 20 a 100 cm.
// A espessura do Topline / Basicline (~100 mm), os pesos dos tamanhos mais pequenos, o EasyRail e as escadas são estimativas.
import type { Item, StageItem } from './model';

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

export function analyzeStage(s: StageItem): StageResult {
  const { w, d, deck } = stageSize(s);
  const cols = Math.max(1, Math.round(s.cols)), rows = Math.max(1, Math.round(s.rows));
  const decks = cols * rows, H = Math.max(0, s.pos[1]);
  const legLen = H - deck.t;
  const legs = decks * 4;
  const legStd = LEG_LENGTHS.find((l) => l >= legLen - 0.005 && l - legLen < 0.1 + 1e-9) ?? 0;
  const warnings: string[] = [];
  if (legLen < LEG.min - 1e-6) warnings.push(`Altura ${r2(H)} m: a perna mais curta é de ${LEG.min * 100} cm (palco a ${r2(LEG.min + deck.t)} m).`);
  if (legLen > LEG.max + 1e-6) warnings.push(`Pernas de ${r2(legLen)} m: acima de 1 m usa pernas telescópicas ou estrutura de andaime (confirma com a Prolyte).`);
  if (legLen > 0.6) warnings.push('Acima de 60 cm de pernas, contraventa as pernas (diagonais) conforme o manual StageDex.');
  const rails = s.rails ?? {};
  const railM = (rails.front ? w : 0) + (rails.back ? w : 0) + (rails.left ? d : 0) + (rails.right ? d : 0);
  if (H > 0.5 && railM === 0) warnings.push(`Palco a ${r2(H)} m sem guarda-corpos: acima de ~0,5 m o local costuma exigir EasyRail nos lados livres.`);
  const stairs = s.stairs && s.stairs !== 'none' ? 1 : 0;
  const steps = stairs ? Math.max(1, Math.round(H / STEP.rise) - 1) : 0;
  const weightKg = decks * deck.kg + legs * Math.max(0, legLen) * LEG.kgPerM + railM * RAIL.kgPerM + stairs * (steps * 6 + 8);
  const bom: StageResult['bom'] = [];
  const add = (q: number, n: string) => { if (q > 0) bom.push({ qty: q, name: n }); };
  add(decks, `Prolyte StageDex ${deck.line} ${deck.w}×${deck.d} m${deck.code ? ` (${deck.code})` : ''}`);
  add(legs, legLen > LEG.max ? `Perna telescópica StageDex (${Math.round(legLen * 100)} cm)` : `Perna StageDex Ø48 ${Math.round((legStd || legLen) * 100)} cm`);
  if (railM) add(Math.ceil(railM), 'Prolyte StageDex EasyRail (m)');
  if (stairs) add(1, `Escada StageDex ${steps} degraus (${r2(H)} m)`);
  return {
    id: s.id, name: s.name, deck, decks, widthM: w, depthM: d, heightM: H, areaM2: w * d, legs, legLen, legStd, railM, steps, stairs,
    weightKg, loadKg: w * d * deck.load, warnings, bom,
  };
}

export const isStage = (i: Item): i is StageItem => i.type === 'stage';
