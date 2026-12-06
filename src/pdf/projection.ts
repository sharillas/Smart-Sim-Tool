// Folha «Projeção — <superfície>»: a superfície desenvolvida à escala, com o contorno de cada projetor, as zonas de overlap
// hachuradas, o que fica por cobrir, cotas em metros e píxeis e a tabela de cada projetor.
import type { Catalog } from '../core/db';
import type { Project, ProjectorItem } from '../core/model';
import { PROJECTOR_COLORS } from '../core/model';
import { projectorPower } from '../core/projpower';
import type { ProjRow, ProjectionPlan } from '../core/projplan';
import { FRAME, GREY, LIGHT, Sheet, TB, drawDim, hex, int, num } from './sheet';
import { rgb } from 'pdf-lib';

const SCALES = [10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 2000, 5000];
const RED = rgb(0.85, 0.2, 0.2);
/** Cor do overlap: calculada à chamada porque `sheet.ts` importa este ficheiro (ciclo). */
const orange = () => hex('#e07b00');
const ROW_H = 5.4, MAX_ROWS = 18;

export const projectionSheetTitle = (surfaceName: string): string => `Projeção — ${surfaceName}`;

/** Geometria da folha: caixa do desenho (mm) e altura reservada à tabela. */
function layout(plan: ProjectionPlan) {
  const rows = Math.min(plan.projectors.length, MAX_ROWS);
  // Com projetores a mais para a tabela, sobra uma linha por baixo dela para o «+ N não listados», acima da nota de rodapé.
  const tableTop = TB.y + TB.h + 6 + (plan.projectors.length > rows ? ROW_H : 0) + (rows + 1) * ROW_H;
  // Em cima ficam o título, a legenda e até duas linhas de avisos (18 mm); o desenho começa por baixo.
  const box = { x: FRAME.x0 + 22, y: tableTop + 22, w: FRAME.x1 - FRAME.x0 - 44, h: FRAME.y1 - 20 - (tableTop + 22) };
  return { rows, tableTop, box };
}

/** A caixa (mm) onde a superfície é desenhada. */
export const projectionBox = (plan: ProjectionPlan) => layout(plan).box;

/** A maior escala normalizada 1:N em que a superfície cabe na folha, com margem para as cotas. */
export function projectionScale(plan: ProjectionPlan): number {
  const { box } = layout(plan);
  return SCALES.find((d) => (plan.surface.w * 1000) / d <= box.w && (plan.surface.h * 1000) / d <= box.h) ?? SCALES[SCALES.length - 1];
}

/** Traços a 45° dentro de um retângulo (zonas de overlap). */
function hatch(s: Sheet, x0: number, y0: number, x1: number, y1: number, gap = 1.6): void {
  const w = x1 - x0, h = y1 - y0;
  for (let t = gap; t < w + h; t += gap) {
    // Reta x + y = t (relativa a x0,y0), cortada ao retângulo.
    const ax = Math.max(0, t - h), ay = t - ax, bx = Math.min(w, t), by = t - bx;
    s.line(x0 + ax, y0 + ay, x0 + bx, y0 + by, 0.12, orange());
  }
}

const bbox = (r: ProjRow) => ({
  x0: Math.min(...r.outline.map((q) => q[0])), x1: Math.max(...r.outline.map((q) => q[0])),
  y0: Math.min(...r.outline.map((q) => q[1])), y1: Math.max(...r.outline.map((q) => q[1])),
});

export function drawProjectionSheet(s: Sheet, plan: ProjectionPlan, project: Project, cat: Catalog): void {
  const { rows, tableTop, box } = layout(plan);
  const den = projectionScale(plan), k = 1000 / den;
  const W = plan.surface.w * k, H = plan.surface.h * k;
  const ox = box.x + (box.w - W) / 2, top = box.y + box.h - (box.h - H) / 2; // canto superior esquerdo da superfície
  const X = (u: number) => ox + u * k, Y = (v: number) => top - v * k;

  s.text(`SUPERFÍCIE ${num(plan.surface.w)} × ${num(plan.surface.h)} m · PANORAMA ${plan.res[0]} × ${plan.res[1]} px`, FRAME.x0 + 5, FRAME.y1 - 7, 8, { bold: true });
  s.rect(ox, top - H, W, H, 0.5, LIGHT);

  // Por cobrir: células sem projetor, a vermelho (corridas por linha).
  const { nu, nv, count } = plan.cover;
  for (let j = 0; j < nv; j++) {
    let i = 0;
    while (i < nu) {
      if (count[j * nu + i] !== 0) { i++; continue; }
      let e = i;
      while (e < nu && count[j * nu + e] === 0) e++;
      s.polygon([[ox + (i / nu) * W, top - H + (j / nv) * H], [ox + (e / nu) * W, top - H + (j / nv) * H], [ox + (e / nu) * W, top - H + ((j + 1) / nv) * H], [ox + (i / nu) * W, top - H + ((j + 1) / nv) * H]], RED, 0.28);
      i = e;
    }
  }

  // Overlaps: hachurados e cotados (m e px do conteúdo).
  for (const o of plan.overlaps) {
    const a = plan.projectors.find((r) => r.id === o.a), b = plan.projectors.find((r) => r.id === o.b);
    if (!a || !b) continue;
    const A = bbox(a), B = bbox(b);
    const x0 = Math.max(A.x0, B.x0), x1 = Math.min(A.x1, B.x1), y0 = Math.max(A.y0, B.y0), y1 = Math.min(A.y1, B.y1);
    if (x1 <= x0 || y1 <= y0) continue;
    hatch(s, X(x0), Y(y1), X(x1), Y(y0));
    const horizontal = o.dir === 'H';
    const label = horizontal ? `${num(o.m[0])} m · ${o.pxA[0]} px` : `${num(o.m[1])} m · ${o.pxA[1]} px`;
    const my = Y((y0 + y1) / 2), mx = X((x0 + x1) / 2);
    if (horizontal) drawDim(s, [X(x0), my], [X(x1), my], 0, label, true);
    else drawDim(s, [mx, Y(y1)], [mx, Y(y0)], 0, label, true);
  }

  // Contorno e nome de cada projetor.
  plan.projectors.forEach((r, i) => {
    const color = hex(PROJECTOR_COLORS[i % PROJECTOR_COLORS.length], 0.8);
    s.polygon(r.outline.map((q) => [X(q[0]), Y(q[1])] as [number, number]), color, 0.1, { color, w: 0.45 });
    const cx = r.outline.reduce((t, q) => t + q[0], 0) / r.outline.length, cy = r.outline.reduce((t, q) => t + q[1], 0) / r.outline.length;
    s.text(s.fit(r.name, 7, Math.max(10, (bbox(r).x1 - bbox(r).x0) * k - 2), true), X(cx), Y(cy) + 1, 7, { anchor: 'c', bold: true, color });
    s.text(`${r.res[0]} × ${r.res[1]}`, X(cx), Y(cy) - 3.4, 5, { anchor: 'c', color: GREY });
  });

  // Cotas da superfície.
  drawDim(s, [ox, top - H], [ox + W, top - H], -9, `${num(plan.surface.w)} m · ${plan.res[0]} px`, true);
  drawDim(s, [ox + W, top - H], [ox + W, top], 9, `${num(plan.surface.h)} m · ${plan.res[1]} px`, true);

  // Legenda.
  const ly = FRAME.y1 - 6;
  s.rect(FRAME.x1 - 120, ly - 1.5, 5, 3, 0.12); hatch(s, FRAME.x1 - 120, ly - 1.5, FRAME.x1 - 115, ly + 1.5, 1);
  s.text('Zona de overlap (blend)', FRAME.x1 - 113, ly - 1, 5.5);
  s.polygon([[FRAME.x1 - 75, ly - 1.5], [FRAME.x1 - 70, ly - 1.5], [FRAME.x1 - 70, ly + 1.5], [FRAME.x1 - 75, ly + 1.5]], RED, 0.4);
  s.text(`Sem cobertura (${(plan.uncovered * 100).toFixed(1).replace('.', ',')} %)`, FRAME.x1 - 68, ly - 1, 5.5);

  // Avisos do plano (por exemplo, panorama reduzido pelo limite de 100 Mpx), no máximo duas linhas.
  const power = projectorPower(project, cat);
  [...plan.warnings, ...power.warnings].slice(0, 2).forEach((w, i) => s.text(s.fit(w, 5.5, FRAME.x1 - FRAME.x0 - 10), FRAME.x0 + 5, FRAME.y1 - 12 - i * 3.6, 5.5, { color: GREY }));

  // Tabela dos projetores.
  const pw = new Map(power.circuits.map((c) => [c.id, c]));
  const cols: [string, number, (r: ProjRow, it: ProjectorItem | undefined) => string][] = [
    ['Projetor', 22, (r) => r.name],
    ['Modelo', 52, (_r, it) => { const pm = it && cat.projector(it.model); return pm ? `${pm.brand} ${pm.model}` : '—'; }],
    ['Lente', 40, (_r, it) => (it && cat.lens(it.lens)?.model) || '—'],
    ['TR', 14, (r) => `${num(r.tr)}:1`],
    ['Distância', 20, (r) => (r.throwDistance === null ? '—' : `${num(r.throwDistance)} m`)],
    ['Imagem', 30, (r) => (r.imageW === null || r.imageH === null ? '—' : `${num(r.imageW)} × ${num(r.imageH)} m`)],
    ['Píxel', 16, (r) => (r.pixelMm === null ? '—' : `${num(r.pixelMm, 1)} mm`)],
    ['Raster', 24, (r) => `${r.res[0]} × ${r.res[1]}`],
    ['No panorama (x, y, l × a)', 52, (r) => r.rectPx.map((v) => int(v)).join(', ')],
    ['Alimentação', 26, (r) => { const c = pw.get(r.id); return c ? `${c.steck} A · L${c.phase} · ${num(c.amps, 1)} A` : '—'; }],
    ['Overlap', 100, (r) => plan.overlaps.filter((o) => o.a === r.id || o.b === r.id).map((o) => {
      const mine = o.a === r.id, other = mine ? o.bName : o.aName, px = mine ? o.pxA : o.pxB;
      return o.dir === 'H' ? `${other}: ${num(o.m[0])} m · ${px[0]} px` : `${other}: ${num(o.m[1])} m · ${px[1]} px`;
    }).join(' ; ') || '—'],
  ];
  const TW = cols.reduce((t, c) => t + c[1], 0), tx = FRAME.x0 + 5, scale = Math.min(1, (FRAME.x1 - FRAME.x0 - 10) / TW);
  let y = tableTop;
  s.rect(tx, y - ROW_H, TW * scale, ROW_H, 0.3, LIGHT);
  let cx = tx;
  for (const [t, w] of cols) { s.text(t, cx + 1, y - ROW_H + 1.6, 5.5, { bold: true }); cx += w * scale; }
  plan.projectors.slice(0, rows).forEach((r) => {
    y -= ROW_H;
    s.rect(tx, y - ROW_H, TW * scale, ROW_H, 0.15);
    const it = project.items.find((i): i is ProjectorItem => i.type === 'projector' && i.id === r.id);
    cx = tx;
    for (const [, w, f] of cols) { s.text(s.fit(f(r, it), 5.5, w * scale - 2), cx + 1, y - ROW_H + 1.6, 5.5); cx += w * scale; }
  });
  if (plan.projectors.length > rows) s.text(`+ ${plan.projectors.length - rows} projetores não listados`, tx, y - ROW_H - 3.5, 5.5, { color: GREY });
  s.text('Raster nativo de cada projetor, antes do warp interno (como no MPCDI).', tx, TB.y + TB.h + 1.5, 5.5, { color: GREY });
}
