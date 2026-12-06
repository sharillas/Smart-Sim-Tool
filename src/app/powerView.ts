// Vista do diagrama de Power: árvore gerada (Rede → quadros → circuitos), só para ler. Pan e zoom como o diagrama de sinal.
import { PART_PAD, PHEAD, PROW, PBAR, PowerGraph, PowerNode } from '../core/powerdiagram';
import { PHASE_COLORS } from '../core/power';
import { h, s } from './dom';

export interface PowerView { x: number; y: number; k: number }

const fmt = (w: number): string => (w >= 1000 ? `${(w / 1000).toFixed(2)} kW` : `${Math.round(w)} W`);
const clip = (t: string, n: number): string => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

function nodeEl(n: PowerNode): SVGGElement {
  const g = s('g', { transform: `translate(${n.x},${n.y})`, class: `pnode pn-${n.kind}${n.warn ? ' warn' : ''}` });
  g.append(s('rect', { width: n.w, height: n.h, rx: 5, class: 'body' }), s('rect', { width: n.w, height: PHEAD, rx: 5, class: 'head' }),
    s('text', { x: 10, y: 15, class: 'title' }, clip(n.title, 34)));
  if (n.subtitle) g.append(s('text', { x: 10, y: 28, class: 'sub' }, clip(n.subtitle, 44)));
  let y = PHEAD;
  n.lines.forEach((t, i) => g.append(s('text', { x: 10, y: y + i * PROW + 13, class: 'port' }, clip(t, 42))));
  y += n.lines.length * PROW;
  for (const b of n.bars ?? []) {
    const w = n.w - 110, f = b.limit > 0 ? Math.min(1, b.a / b.limit) : 0;
    g.append(s('text', { x: 10, y: y + 14, class: 'port' }, b.label),
      s('rect', { x: 30, y: y + 5, width: w, height: 10, rx: 2, fill: '#14171c', stroke: '#3b4452' }),
      s('rect', { x: 30, y: y + 5, width: Math.max(0, w * f), height: 10, rx: 2, fill: b.a > b.limit + 1e-9 ? '#e03131' : b.color }),
      s('text', { x: n.w - 8, y: y + 14, class: 'port', 'text-anchor': 'end' }, `${b.a.toFixed(1)} / ${b.limit.toFixed(0)} A`));
    y += PBAR;
  }
  (n.channels ?? []).forEach((c, i) => {
    const cy = y + i * PROW;
    g.append(s('circle', { cx: 14, cy: cy + 9, r: 4, fill: PHASE_COLORS[c.phase - 1] }), s('text', { x: 24, y: cy + 13, class: 'port chan' }, c.label),
      s('text', { x: n.w - 8, y: cy + 13, class: `port${c.circuit ? '' : ' free'}`, 'text-anchor': 'end' }, clip(c.circuit ?? 'livre', 22)));
  });
  if (n.art) {
    const art = s('g', { transform: `translate(8,${y + PART_PAD})`, 'pointer-events': 'none' });
    for (const p of n.art.pieces)
      art.append(s('polygon', { points: p.points.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' '), fill: p.color, 'fill-opacity': 0.8, stroke: '#0e1014', 'stroke-width': 0.8, 'stroke-linejoin': 'round' }));
    for (const t of n.art.tags)
      art.append(s('circle', { cx: t.x, cy: t.y, r: t.r, fill: t.color, stroke: '#0e1014', 'stroke-width': 1.2 }), s('text', { x: t.x, y: t.y + t.r * 0.37, class: 'arttag', style: `font-size:${(t.r * 1.1).toFixed(1)}px`, 'text-anchor': 'middle' }, t.text));
    g.append(art);
    y += n.art.h + PART_PAD * 2;
  }
  (n.circuits ?? []).forEach((c, i) => {
    g.append(s('circle', { cx: 14, cy: y + i * PROW + 9, r: 4, fill: c.color }), s('text', { x: 24, y: y + i * PROW + 13, class: 'port chan' }, c.label),
      s('text', { x: n.w - 8, y: y + i * PROW + 13, class: 'port', 'text-anchor': 'end' }, clip(c.text, 30)));
  });
  (n.rows ?? []).forEach((r, i) => {
    g.append(s('text', { x: 10, y: y + i * PROW + 13, class: 'port' }, clip(r.label, 26)),
      s('text', { x: n.w - 8, y: y + i * PROW + 13, class: 'port', 'text-anchor': 'end' }, `${fmt(r.watts)} · ${r.amps.toFixed(1)} A`));
  });
  return g;
}

export function powerCanvas(graph: PowerGraph, view: PowerView): SVGSVGElement {
  const svg = s('svg', { class: 'graph' });
  const root = s('g', { transform: `translate(${view.x},${view.y}) scale(${view.k})` });
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const apply = () => root.setAttribute('transform', `translate(${view.x},${view.y}) scale(${view.k})`);
  for (const l of graph.links) {
    const a = byId.get(l.from), b = byId.get(l.to);
    if (!a || !b) continue;
    // Ligação em degraus; cada uma tem a sua altura de saída e o seu troço vertical (`mx`), por isso não se sobrepõem.
    root.append(s('path', { d: `M${l.x1},${l.y1} H${l.mx} V${l.y2} H${l.x2}`, fill: 'none', stroke: l.color, 'stroke-width': 2, 'stroke-linejoin': 'round' }),
      s('circle', { cx: l.x1, cy: l.y1, r: 2.5, fill: l.color }));
  }
  for (const l of graph.links) {
    if (!l.label || l.mx - l.x1 < l.label.length * 5.2 + 10) continue;
    root.append(s('text', { x: l.x1 + 5, y: l.y1 - 4, class: 'linklabel', style: 'text-anchor:start' }, l.label));
  }
  for (const n of graph.nodes) root.append(nodeEl(n));
  svg.append(root);
  svg.addEventListener('pointerdown', (e) => {
    const sx = e.clientX, sy = e.clientY, ox = view.x, oy = view.y;
    const move = (ev: PointerEvent) => { view.x = ox + ev.clientX - sx; view.y = oy + ev.clientY - sy; apply(); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = svg.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const k = Math.min(2.5, Math.max(0.25, view.k * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
    view.x = mx - ((mx - view.x) / view.k) * k; view.y = my - ((my - view.y) / view.k) * k; view.k = k;
    apply();
  }, { passive: false });
  return svg;
}

/** Ajusta a vista para a árvore caber toda na área `w × h`. */
export function fitPower(graph: PowerGraph, view: PowerView, w: number, h: number): void {
  view.k = Math.min(1.4, (w - 60) / graph.width, (h - 60) / graph.height);
  view.x = (w - graph.width * view.k) / 2;
  view.y = (h - graph.height * view.k) / 2;
}

export function powerSide(graph: PowerGraph, onFit: () => void): HTMLElement {
  return h('div', {},
    h('div', { class: 'pad actions wrap' }, h('button', { onclick: onFit }, 'Enquadrar')),
    h('h2', {}, 'Consumo'),
    h('div', { class: 'pad' }, `${fmt(graph.totalW)} · ${graph.totalA.toFixed(1)} A no total`),
    graph.warnings.length ? h('h2', {}, 'Avisos') : null,
    ...graph.warnings.map((w) => h('div', { class: 'pad warnline' }, w)));
}
