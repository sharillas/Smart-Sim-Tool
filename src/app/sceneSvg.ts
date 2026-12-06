// Desenha uma cena do LED Project (core/ledview) em SVG, com o tema escuro da app.
import type { LegendItem, Scene } from '../core/ledview';
import { h, s } from './dom';

export interface SceneTheme { ink: string; bg: string; grid: string; mute: string }
export const DARK: SceneTheme = { ink: '#e8edf5', bg: '#0e1014', grid: '#232a34', mute: '#8a94a3' };

export function sceneSvg(sc: Scene, th: SceneTheme = DARK): SVGSVGElement {
  const col = (c: string): string => (c === 'ink' ? th.ink : c === 'bg' ? th.bg : c === 'grid' ? th.grid : c === 'mute' ? th.mute : c);
  const svg = s('svg', { class: 'lp-svg', viewBox: `${sc.x} ${sc.y} ${sc.w} ${sc.h}`, preserveAspectRatio: 'xMidYMid meet' });
  for (const p of sc.prims) {
    if (p.k === 'poly') svg.append(s('polygon', { points: p.pts.map((q) => q.join(',')).join(' '), fill: col(p.fill), 'fill-opacity': p.op, stroke: col(p.stroke), 'stroke-width': p.sw, 'stroke-linejoin': 'round' }));
    else if (p.k === 'line') svg.append(s('polyline', { points: p.pts.map((q) => q.join(',')).join(' '), fill: 'none', stroke: col(p.color), 'stroke-width': p.sw, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'stroke-dasharray': p.dash ? p.dash.join(' ') : null }));
    else if (p.k === 'text') svg.append(s('text', {
      x: p.x, y: p.y, 'font-size': p.size, 'text-anchor': p.anchor === 'l' ? 'start' : p.anchor === 'r' ? 'end' : 'middle', fill: col(p.color), 'font-weight': p.bold ? 700 : 400,
      'font-family': 'var(--mono)', 'paint-order': 'stroke', stroke: p.halo ? th.bg : null, 'stroke-width': p.halo ? p.size * 0.3 : null, 'pointer-events': 'none',
    }, p.text));
    else svg.append(
      s('rect', { x: p.x - p.w / 2, y: p.y - p.h / 2, width: p.w, height: p.h, rx: p.h * 0.22, fill: col(p.fill), stroke: p.border ? col(p.border) : null, 'stroke-width': p.border ? p.size * 0.08 : null, 'stroke-dasharray': p.dashed ? `${p.size * 0.3} ${p.size * 0.2}` : null }),
      s('text', { x: p.x, y: p.y + p.size * 0.36, 'font-size': p.size, 'text-anchor': 'middle', fill: col(p.color), 'font-weight': 700, 'font-family': 'var(--mono)', 'pointer-events': 'none' }, p.text));
  }
  return svg;
}

/** Fichas da legenda por baixo do desenho (cor + nome; o backup a tracejado). */
export function sceneLegend(items: LegendItem[]): HTMLElement | null {
  if (!items.length) return null;
  return h('div', { class: 'lp-legend' }, ...items.map((i) => h('span', { class: `lp-chip${i.dashed ? ' dashed' : ''}` }, h('i', { style: `background:${i.color}` }), i.text)));
}
