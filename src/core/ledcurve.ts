// Curvatura do ledwall do 3D: ângulo fixo entre colunas ou um ângulo por junta, com simetria espelhada opcional.
import type { DbLed } from './db';
import type { LedWallItem } from './model';
import { halfAngles } from './ledflex';

const DEG = Math.PI / 180;
const MINUS = '−';

const colsOf = (cols: number): number => Math.max(1, Math.round(cols) || 1);
const byJoint = (item: LedWallItem): boolean => item.curveMode === 'joint';

/** N.º de juntas que o utilizador edita: com simetria, só a metade da esquerda (e a do meio, se houver). */
export function editableJoints(cols: number, mirror: boolean): number {
  const n = Math.max(0, Math.round(cols) - 1);
  return mirror ? Math.ceil(n / 2) : n;
}

/** Ângulo de cada junta (graus, positivo = côncavo para o público), da esquerda para a direita. */
export function jointAngles(item: LedWallItem): number[] {
  const n = colsOf(item.cols) - 1;
  if (!byJoint(item)) return Array.from({ length: n }, () => item.curveDeg);
  const own = Array.from({ length: n }, (_, k) => item.joints?.[k] ?? item.curveDeg);
  if (!item.mirror) return own;
  const half = Math.ceil(n / 2);
  return own.map((a, k) => (k < half ? a : own[n - 1 - k]));
}

/** Rumo de cada coluna (radianos): cada coluna soma a junta anterior e a média dos rumos é zero (o ledwall olha em frente). */
export function headings(item: LedWallItem): number[] {
  const j = jointAngles(item), n = j.length + 1;
  const cum: number[] = [0];
  for (const a of j) cum.push(cum[cum.length - 1] + a);
  const mean = cum.reduce((a, b) => a + b, 0) / n;
  return cum.map((c) => (c - mean) * DEG);
}

const fmt = (x: number): string => String(x).replace('.', ',');
const signed = (x: number): string => (x < 0 ? `${MINUS}${fmt(-x)}` : `+${fmt(x)}`);

/** Avisos da curvatura: gama do painel, degraus do fecho e curvatura total. */
export function jointIssues(item: LedWallItem, panel: DbLed): string[] {
  const out: string[] = [];
  const angles = jointAngles(item);
  if (!angles.some((a) => a !== 0)) return out;
  const steps = panel.curveSteps;
  if (!panel.curve) out.push('Este painel não tem curvatura publicada.');
  else if (!byJoint(item)) {
    const a = item.curveDeg;
    if (a < panel.curve.min || a > panel.curve.max) out.push(`Curvatura ${a}° fora da gama do painel (${panel.curve.min}° a ${panel.curve.max}°).`);
    else if (steps && !steps.some((s) => Math.abs(Math.abs(a) - s) < 0.01))
      out.push(`O fecho de curva do ${panel.model} só trava em ${steps.filter((s) => s > 0).map((s) => `±${s}°`).join(', ')}: ${a}° não existe.`);
  } else {
    const { min, max } = panel.curve;
    angles.forEach((a, k) => {
      const tag = `J${String(k + 1).padStart(2, '0')}`;
      if (a < min || a > max) out.push(`${tag}: ${a}° fora da gama do painel (${min}° a ${max}°).`);
      else if (a !== 0 && steps && !steps.some((s) => Math.abs(Math.abs(a) - s) < 0.01))
        out.push(`${tag}: ${a}° não existe nos degraus do fecho (${steps.filter((s) => s > 0).map((s) => `±${s}°`).join(', ')}).`);
    });
  }
  const total = angles.reduce((a, b) => a + Math.abs(b), 0);
  if (total > 360) out.push('A curvatura total excede 360°.');
  return out;
}

/** Resumo curto para o cartão e para as listas. */
export function curveSummary(item: LedWallItem): string {
  const hv = halfAngles(item);
  if (hv) {
    if (!hv.some((x) => x !== 0)) return 'plano';
    return `por metade (${signed(Math.min(...hv)).replace('+', '')}° a ${signed(Math.max(...hv))}°)`;
  }
  const a = jointAngles(item);
  if (!a.some((x) => x !== 0)) return 'plano';
  if (!byJoint(item)) return `${fmt(item.curveDeg)}° por junta`;
  return `por junta (${signed(Math.min(...a)).replace('+', '')}° a ${signed(Math.max(...a))}°)`;
}

/** Há alguma junta com curvatura? */
export function isCurved(item: LedWallItem): boolean {
  const hv = halfAngles(item);
  if (hv) return hv.some((a) => Math.abs(a) > 0.01);
  return jointAngles(item).some((a) => Math.abs(a) > 0.01);
}

/** Grava o ângulo da junta `k` (0 = a primeira da esquerda); as juntas ainda sem valor ficam com a curvatura fixa. */
export function setJoint(item: LedWallItem, k: number, deg: number): void {
  const n = colsOf(item.cols) - 1;
  if (k < 0 || k >= n) return;
  const j = Array.from({ length: n }, (_, i) => item.joints?.[i] ?? item.curveDeg);
  j[k] = deg;
  item.joints = j;
}
