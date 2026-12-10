// T-Rent Flex: cada cabinet dobra em duas metades de 250 mm, cada uma com o seu ângulo de fábrica (0, 5, 10, 15 ou 22,5°,
// côncavo ou convexo). O ângulo do cabinet é a soma das duas metades. Só vale para painéis com `halfSteps` na base de dados.
import type { DbLed } from './db';
import type { LedWallItem } from './model';

const DEG = Math.PI / 180;
const fmt = (x: number): string => String(x).replace('.', ',');

/** Este painel dobra em duas metades com degraus de fábrica? */
export const isFlex = (panel: DbLed | undefined): boolean => !!panel?.halfSteps?.length;

/**
 * Ângulo de cada metade (graus; positivo = côncavo para o público), 2 por cabinet, da esquerda para a direita.
 * `null` num painel que não é Flex ou num ledwall sem `halves` (projetos antigos: ficam com o ângulo por junta).
 */
export function flexAngles(item: LedWallItem, panel: DbLed | undefined): number[] | null {
  if (!isFlex(panel)) return null;
  return halfAngles(item);
}

/** Como `flexAngles`, sem olhar ao painel (a app apaga `halves` quando o painel deixa de ser Flex). `null` sem `halves`. */
export function halfAngles(item: LedWallItem): number[] | null {
  if (!item.halves) return null;
  const cols = Math.max(1, Math.round(item.cols)), n = cols * 2;
  const own = Array.from({ length: n }, (_, k) => item.halves?.[k] ?? 0);
  return item.mirror ? own.map((a, k) => (k < cols ? a : own[n - 1 - k])) : own;
}

/** Leva um ângulo ao degrau de fábrica mais perto (com o sinal); 0 se estiver mais perto de 0 do que do primeiro degrau. */
export function snapHalf(deg: number, steps: number[]): number {
  const all = [0, ...steps], a = Math.abs(deg);
  const best = all.reduce((p, s) => (Math.abs(s - a) < Math.abs(p - a) ? s : p), 0);
  return best === 0 ? 0 : deg < 0 ? -best : best;
}

/** Converte o ângulo por junta antigo: cada cabinet vira o mesmo que a junta, repartido pelas duas metades. */
export function halvesFromLegacy(item: LedWallItem, panel: DbLed): number[] {
  const steps = panel.halfSteps ?? [];
  const cols = Math.max(1, Math.round(item.cols));
  return Array.from({ length: cols * 2 }, () => snapHalf(item.curveDeg / 2, steps));
}

/** Uma fatia desenhada: o arco de cada metade é uma poligonal de K segmentos. `u0`..`u1` = parte da largura do cabinet (0..1). */
export interface FlexPiece { center: [number, number]; yawDeg: number; w: number; u0: number; u1: number }
export interface FlexColumn {
  /** Centro do cabinet (a junta entre as duas metades) no plano X-Z do ledwall. */
  center: [number, number];
  /** Rotação do cabinet em volta de Y (graus), pela tangente no centro. */
  yawDeg: number;
  /** Rumo (graus, ao contrário do yaw) no início e no fim do cabinet: o fim menos o início é a soma das duas metades. */
  headStartDeg: number;
  headEndDeg: number;
  /** Ponta da esquerda e ponta da direita. */
  ends: [[number, number], [number, number]];
  pieces: FlexPiece[];
}

/** Geometria dos cabinets Flex: cada metade é um arco de 250 mm; entre cabinets a junta é reta. `null` sem ângulos por metade. */
export function flexColumns(item: LedWallItem, panel: DbLed, K = 4): FlexColumn[] | null {
  const ang = flexAngles(item, panel);
  if (!ang) return null;
  const hw = panel.panel.w / 2000, cols = ang.length / 2;
  // O ledwall olha em frente: o rumo de partida tira a média dos rumos das cordas de todas as metades.
  let t = 0, sum = 0;
  for (const a of ang) { sum += t + (a * DEG) / 2; t += a * DEG; }
  t = -sum / ang.length;
  let x = 0, z = 0;
  const all: [number, number][] = [[0, 0]], out: FlexColumn[] = [];
  for (let c = 0; c < cols; c++) {
    const start: [number, number] = [x, z], head0 = t;
    let centre: [number, number] = [x, z], headC = t;
    const pieces: FlexPiece[] = [];
    for (let k = 0; k < 2; k++) {
      const a = ang[2 * c + k] * DEG;
      // Cada metade parte-se em K fatias iguais em arco (a textura corre uniforme ao longo do cabinet); a de 0° também.
      const n = K, flat = Math.abs(a) < 1e-12, R = flat ? 0 : hw / Math.abs(a);
      const step = flat ? hw / n : 2 * R * Math.sin(Math.abs(a) / (2 * n));
      for (let j = 0; j < n; j++) {
        const th = t + (flat ? 0 : (a * (j + 0.5)) / n);
        pieces.push({ center: [x + (step / 2) * Math.cos(th), z + (step / 2) * Math.sin(th)], yawDeg: -th / DEG, w: step, u0: (k + j / n) / 2, u1: (k + (j + 1) / n) / 2 });
        x += step * Math.cos(th); z += step * Math.sin(th);
        all.push([x, z]);
      }
      t += a;
      if (k === 0) { centre = [x, z]; headC = t; }
    }
    out.push({ center: centre, yawDeg: -headC / DEG, headStartDeg: head0 / DEG, headEndDeg: t / DEG, ends: [start, [x, z]], pieces });
  }
  // Centra como o modelo por junta: X pelo meio das pontas, Z pelo meio dos extremos.
  const cx = (all[0][0] + all[all.length - 1][0]) / 2, zs = all.map((p) => p[1]), cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const sh = (p: [number, number]): [number, number] => [p[0] - cx, p[1] - cz];
  return out.map((col) => ({
    ...col, center: sh(col.center), ends: [sh(col.ends[0]), sh(col.ends[1])],
    pieces: col.pieces.map((p) => ({ ...p, center: sh(p.center) })),
  }));
}

/** Avisos dos ângulos por metade: degraus de fábrica e curvatura total. */
export function flexIssues(item: LedWallItem, panel: DbLed): string[] {
  const ang = flexAngles(item, panel);
  if (!ang || !panel.halfSteps) return [];
  const steps = panel.halfSteps, max = Math.max(...steps), out: string[] = [];
  ang.forEach((a, k) => {
    if (!a) return;
    const tag = `C${String(Math.floor(k / 2) + 1).padStart(2, '0')} ${k % 2 ? 'dir' : 'esq'}`;
    if (Math.abs(a) > max) out.push(`${tag}: ${fmt(a)}° acima do máximo de ${fmt(max)}° por metade.`);
    else if (!steps.some((s) => Math.abs(Math.abs(a) - s) < 0.01)) out.push(`${tag}: ${fmt(a)}° não existe nos degraus de fábrica (${steps.map((s) => `±${fmt(s)}°`).join(', ')}).`);
  });
  if (ang.reduce((s, a) => s + Math.abs(a), 0) > 360) out.push('A curvatura total excede 360°.');
  return out;
}

/** Ângulo de cada cabinet (soma das duas metades). */
export function flexCabinetTotals(ang: number[]): number[] {
  return Array.from({ length: ang.length / 2 }, (_, c) => ang[2 * c] + ang[2 * c + 1]);
}

/** Grava o ângulo da metade `k` (0 = a primeira da esquerda); as metades sem valor ficam a 0. */
export function setHalf(item: LedWallItem, k: number, deg: number): void {
  const n = Math.max(1, Math.round(item.cols)) * 2;
  if (k < 0 || k >= n) return;
  const h = Array.from({ length: n }, (_, i) => item.halves?.[i] ?? 0);
  h[k] = deg;
  item.halves = h;
}

/** Degraus oferecidos para uma metade, do mais convexo ao mais côncavo (0 no meio). */
export function halfOptions(steps: number[]): number[] {
  const s = [...steps].sort((a, b) => a - b);
  return [...s.map((x) => -x).reverse(), 0, ...s];
}
