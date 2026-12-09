// Janelas extra: sala imersiva, fachada, vista 2D de frente de um ledwall e todas as controladoras LED.
import { rowSpecs } from '../core/ledrows';
import type { Catalog } from '../core/db';
import type { LedWallItem, Project, SurfaceItem } from '../core/model';
import type { Analysis } from '../core/report';
import { FacadeOpts, RoomOpts, facade, immersiveRoom } from '../core/presets';
import { tileLabel } from '../core/ledpattern';
import { h, labelled, n, s as svg } from './dom';

/** Janela simples com corpo e rodapé; devolve a função de fechar. */
export function modal(title: string, body: HTMLElement, foot: (close: () => void) => (HTMLElement | null)[], cls = ''): () => void {
  const back = h('div', { class: 'modal-back' });
  const close = () => { back.remove(); window.removeEventListener('keydown', onKey, true); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onKey, true);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  back.append(h('div', { class: `modal ${cls}` }, h('h2', {}, title), body, h('div', { class: 'foot' }, ...foot(close))));
  document.body.append(back);
  return close;
}

const numIn = (get: () => number, set: (v: number) => void, step = 0.1, min = 0) => {
  const el = h('input', { type: 'number', step, min, value: get() });
  el.addEventListener('input', () => { const v = parseFloat(el.value); if (Number.isFinite(v)) set(Math.max(min, v)); });
  return el;
};
const check = (label: string, get: () => boolean, set: (v: boolean) => void) => {
  const el = h('input', { type: 'checkbox' });
  el.checked = get();
  el.addEventListener('change', () => set(el.checked));
  return h('label', { class: 'check' }, el, label);
};

/** Sala imersiva: paredes, chão e teto num só passo. */
export function openRoom(add: (items: SurfaceItem[]) => void): void {
  const o: RoomOpts = { width: 12, depth: 8, height: 4, name: 'Sala', walls: { front: true, left: true, right: true, back: false, floor: true, ceiling: false } };
  const name = h('input', { type: 'text', value: o.name });
  name.addEventListener('input', () => { o.name = name.value; });
  const W = o.walls;
  const body = h('div', { class: 'body' },
    h('div', { class: 'grid2' }, labelled('Nome', name), labelled('Largura (m)', numIn(() => o.width, (v) => { o.width = v; })),
      labelled('Fundo (m)', numIn(() => o.depth, (v) => { o.depth = v; })), labelled('Altura (m)', numIn(() => o.height, (v) => { o.height = v; }))),
    h('div', { class: 'actions wrap' },
      check('Frente', () => W.front, (v) => { W.front = v; }), check('Esquerda', () => W.left, (v) => { W.left = v; }),
      check('Direita', () => W.right, (v) => { W.right = v; }), check('Trás', () => W.back, (v) => { W.back = v; }),
      check('Chão', () => W.floor, (v) => { W.floor = v; }), check('Teto', () => W.ceiling, (v) => { W.ceiling = v; })),
    h('p', { class: 'note' }, 'O centro do chão fica na origem e todas as superfícies ficam viradas para dentro. Depois junta projetores (ou um array) e vê a sala no modo Luz.'));
  modal('Sala imersiva', body, (close) => [
    h('button', { class: 'primary', onclick: () => { const it = immersiveRoom(o); if (it.length) { add(it); close(); } } }, 'Criar'),
    h('span', { class: 'spacer' }), h('button', { onclick: close }, 'Cancelar')]);
}

/** Fachada de edifício por andares (uma superfície por andar ou uma só). */
export function openFacade(add: (items: SurfaceItem[]) => void): void {
  const o: FacadeOpts = { width: 24, floors: 3, groundH: 4.5, floorH: 3.2, split: true, distance: 0, name: 'Fachada' };
  const name = h('input', { type: 'text', value: o.name });
  name.addEventListener('input', () => { o.name = name.value; });
  const info = h('p', { class: 'note' });
  const show = () => { info.textContent = `Fachada de ${n(o.width, 1)} × ${n(o.groundH + o.floors * o.floorH, 1)} m, ${o.floors + 1} pisos.`; };
  const upd = <T,>(f: (v: T) => void) => (v: T) => { f(v); show(); };
  const body = h('div', { class: 'body' },
    h('div', { class: 'grid2' }, labelled('Nome', name), labelled('Largura (m)', numIn(() => o.width, upd((v: number) => { o.width = v; }))),
      labelled('Andares acima do R/C', numIn(() => o.floors, upd((v: number) => { o.floors = Math.round(v); }), 1)),
      labelled('Altura do R/C (m)', numIn(() => o.groundH, upd((v: number) => { o.groundH = v; }))),
      labelled('Altura de cada andar (m)', numIn(() => o.floorH, upd((v: number) => { o.floorH = v; }))),
      labelled('Distância à origem (m)', numIn(() => o.distance, (v) => { o.distance = v; }))),
    check('Uma superfície por piso (conteúdo e cobertura por andar)', () => o.split, (v) => { o.split = v; }),
    info);
  show();
  modal('Fachada de edifício', body, (close) => [
    h('button', { class: 'primary', onclick: () => { add(facade(o)); close(); } }, 'Criar'),
    h('span', { class: 'spacer' }), h('button', { onclick: close }, 'Cancelar')]);
}

/** Vista 2D de frente de uma parede: cotas em m e px, altura ao chão, numeração e o painel por baixo do rato. */
export function openLedFront(w: LedWallItem, cat: Catalog, analysis: Analysis): void {
  const panel = cat.led(w.panel);
  if (!panel) return;
  const cols = Math.max(1, Math.round(w.cols)), rows = Math.max(1, Math.round(w.rows));
  const pw = panel.panel.w, ph = panel.panel.h, [rx, ry] = panel.res;
  const rowList = rowSpecs(w, cat), W = cols * pw, H = rowList.reduce((a, x) => a + x.h, 0) * 1000;
  const floor = analysis.ledSpacing.find((x) => x.id === w.id)?.floorM ?? 0;
  let mode: 'colrowUp' | 'colrow' = 'colrowUp';
  const M = Math.max(W, H) * 0.09;
  const root = svg('svg', { viewBox: `${-M * 1.6} ${-M * 1.2} ${W + M * 3} ${H + M * 2.8}`, class: 'ledfront' });
  const tip = h('div', { class: 'ltip', hidden: true });
  const draw = () => {
    root.replaceChildren();
    const fs = Math.min(pw, ph) * 0.22;
    for (let t = 0; t < cols * rows; t++) {
      const c = t % cols, r = Math.floor(t / cols);
      const x = c * pw, y = (rows - 1 - r) * ph;
      const col = (c + r) % 2 ? '#2a3240' : '#323b4b';
      const g = svg('g', { class: 'tile', 'data-t': t },
        svg('rect', { x, y, width: pw, height: ph, fill: col, stroke: '#0e1116', 'stroke-width': Math.min(pw, ph) * 0.015 }),
        svg('text', { x: x + pw / 2, y: y + ph / 2 + fs * 0.35, 'font-size': fs, 'text-anchor': 'middle', fill: '#e8ecf2' }, tileLabel(t, cols, rows, mode)));
      root.append(g);
    }
    const dim = (x1: number, y1: number, x2: number, y2: number, label: string, vertical = false) => {
      root.append(svg('line', { x1, y1, x2, y2, stroke: '#ffb070', 'stroke-width': M * 0.03 }));
      const tx = (x1 + x2) / 2, ty = (y1 + y2) / 2;
      root.append(svg('text', { x: vertical ? tx - M * 0.15 : tx, y: vertical ? ty : ty - M * 0.15, 'font-size': M * 0.32, fill: '#ffb070', 'text-anchor': vertical ? 'end' : 'middle' }, label));
    };
    dim(0, -M * 0.45, W, -M * 0.45, `${n(W / 1000, 2)} m · ${cols * rx} px`);
    dim(-M * 0.45, 0, -M * 0.45, H, `${n(H / 1000, 2)} m · ${rowList.reduce((a, x) => a + x.panel.res[1], 0)} px`, true);
    // Chão e altura da base.
    const gy = H + (floor * 1000);
    root.append(svg('line', { x1: -M, y1: gy, x2: W + M, y2: gy, stroke: '#7b8494', 'stroke-width': M * 0.04, 'stroke-dasharray': `${M * 0.2} ${M * 0.12}` }));
    if (floor > 0.005) dim(W + M * 0.6, H, W + M * 0.6, gy, `${n(floor, 2)} m ao chão`);
    root.append(svg('text', { x: W / 2, y: gy + M * 0.7, 'font-size': M * 0.3, fill: '#9aa3b0', 'text-anchor': 'middle' },
      `${panel.brand} ${panel.model} · ${cols} × ${rows} = ${cols * rows} painéis · ${pw}×${ph} mm · P${panel.pitch}`));
  };
  draw();
  root.addEventListener('pointermove', (e) => {
    const g = (e.target as Element).closest('g.tile');
    if (!g) { tip.hidden = true; return; }
    const t = +(g.getAttribute('data-t') ?? 0), c = t % cols, r = Math.floor(t / cols);
    const x0 = c * rx, y0 = (rows - 1 - r) * ry;
    tip.hidden = false;
    tip.textContent = `Coluna ${c + 1}, linha ${r + 1} de baixo (${c + 1},${rows - r} de cima) · píxeis X ${x0}–${x0 + rx - 1}, Y ${y0}–${y0 + ry - 1}`;
    const box = body.getBoundingClientRect();
    tip.style.left = `${e.clientX - box.left + 14}px`;
    tip.style.top = `${e.clientY - box.top + 14}px`;
  });
  root.addEventListener('pointerleave', () => { tip.hidden = true; });
  const pick = h('select', {}, h('option', { value: 'colrowUp' }, 'Coluna.linha de baixo (1.1 em baixo à esquerda)'), h('option', { value: 'colrow' }, 'Coluna, linha de cima'));
  pick.addEventListener('change', () => { mode = pick.value as typeof mode; draw(); });
  const body = h('div', { class: 'body ledfrontbody' }, labelled('Numeração', pick), root, tip);
  modal(`Vista de frente — ${w.name}`, body, (close) => [h('span', { class: 'spacer' }), h('button', { onclick: close }, 'Fechar')], 'wide');
}
