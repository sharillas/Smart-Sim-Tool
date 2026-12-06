// Aba «Projeção»: a superfície desenvolvida em 2D com a imagem de cada projetor, tabela de edição fina, panorama para
// pôr em sinal ou no media server e exportação (PNG do panorama, um PNG por projetor, ZIP). Edita a mesma cena da aba 3D.
import type { ProjectorItem, SurfaceItem } from '../core/model';
import { PROJECTOR_COLORS } from '../core/model';
import { clampShift } from '../core/optics';
import { surfaceSize } from '../core/surface';
import { ORIENT_LABELS, type Orient } from '../core/orient';
import { projectorsOf, surfacesOf } from '../core/coverage';
import { projectorPower } from '../core/projpower';
import { projFileName, projectionPlan, projectionSig, setThrowDistance, type GridOpts, type ProjRow, type ProjectionPlan } from '../core/projplan';
import { arrayPanel } from './arrayPanel';
import { AppCtx, Tab, h, labelled, n, pick, s } from './dom';
import { exportProjection, renderPanorama, scalePlan, sliceCanvas } from './projectionGrid';
import { openOutputWindow, paintImageOutput } from './projectionOut';
import { host as sys } from './system';
import { canvasPng } from './pattern';

const PREVIEW_SIDE = 1400;
/** Máximo de recálculos por segundo durante a edição de um campo. */
const MIN_GAP_MS = 200;
/** Largura do alpha de blend no plano do ecrã: o blend a sério (480) custa segundos por recálculo e só a exportação o usa. */
const SCREEN_ALPHA_W = 16;

/** `defProjector`: o modelo de projetor «para os novos» das definições (o mesmo do diálogo do 3D). */
export function createProjectionTab(host: HTMLElement, ctx: AppCtx, defProjector: () => string = () => ''): Tab {
  let surfaceId: string | null = null;
  let view: 'plan' | 'pano' = 'plan';
  let resMode: 'auto' | 'manual' = 'auto';
  let manualW = 3840;
  let blend = true;
  let outTarget = 'pano';
  const grid: GridOpts = { stepM: 1, labels: true, names: true, outlines: true, overlaps: true, blendRamp: false, colorBars: false };

  let plan: ProjectionPlan | null = null;
  let planSig = '';
  let planError = '';
  let built = false;
  let stageView: HTMLElement, stageHead: HTMLElement, tableBox: HTMLElement, side: HTMLElement, infoBox: HTMLElement, surfSel: HTMLElement, outBox: HTMLElement;
  let rowRefresh = new Map<string, () => void>();
  let rowsSig = '';
  /** Muda quando o projeto é substituído (anular/refazer, abrir): as linhas da tabela apontam para os objetos antigos. */
  let lastProject: unknown = null, projectToken = 0;

  // ── Edição: um passo de anular por «sessão» de edição e no máximo 5 recálculos por segundo ───────────────
  let editing = false, lastRun = 0, timer = 0;
  const begin = () => { if (!editing) { ctx.commit(); editing = true; } };
  const end = () => { editing = false; clearTimeout(timer); lastRun = performance.now(); ctx.changed(); };
  const later = () => {
    const wait = Math.max(0, MIN_GAP_MS - (performance.now() - lastRun));
    clearTimeout(timer);
    timer = window.setTimeout(() => { lastRun = performance.now(); ctx.changed(); }, wait);
  };
  const edit = (fn: () => void) => { begin(); fn(); later(); };
  const once = (fn: () => void) => { ctx.commit(); fn(); ctx.changed(); };

  const surfaces = (): SurfaceItem[] => surfacesOf(ctx.project());
  const projectors = (): ProjectorItem[] => projectorsOf(ctx.project());
  const current = (): SurfaceItem | undefined => surfaces().find((x) => x.id === surfaceId);

  function computePlan(): void {
    const surf = current();
    if (!surf) { plan = null; return; }
    const sig = projectionSig(ctx.project(), surf.id, resMode, manualW);
    if (sig === planSig && plan) return;
    planSig = sig; planError = '';
    try {
      const res = resMode === 'manual' ? manualRes(surf) : undefined;
      plan = projectionPlan(ctx.project(), ctx.cat, surf.id, { res, alphaW: SCREEN_ALPHA_W });
    } catch (e) {
      plan = null; planError = e instanceof Error ? e.message : String(e);
    }
  }
  /** Resolução manual: a largura pedida e a altura pela proporção da superfície desenvolvida. */
  function manualRes(surf: SurfaceItem): [number, number] | undefined {
    const size = surfaceSize(surf);
    const aspect = size.h / size.w;
    return [Math.max(16, Math.round(manualW)), Math.max(16, Math.round(manualW * aspect))];
  }

  // ── Vista 2D (SVG, em metros da superfície desenvolvida) ────────────────────────────────────────────────
  function coverImage(p: ProjectionPlan): string {
    const { nu, nv, count } = p.cover;
    const c = document.createElement('canvas');
    c.width = nu; c.height = nv;
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    const img = g.createImageData(nu, nv);
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const k = count[j * nu + i], o = ((nv - 1 - j) * nu + i) * 4;
        if (k === 0) img.data.set([225, 60, 60, 105], o);
        else if (k >= 2) img.data.set([255, 140, 30, (i + (nv - 1 - j)) % 4 < 2 ? 190 : 70], o);
      }
    g.putImageData(img, 0, 0);
    return c.toDataURL('image/png');
  }

  function drawPlan(p: ProjectionPlan): SVGSVGElement {
    const W = p.surface.w, H = p.surface.h, pad = Math.max(W, H) * 0.07, fs = pad * 0.3;
    const svg = s('svg', { viewBox: `${-pad} ${-pad} ${W + pad * 2} ${H + pad * 2}`, preserveAspectRatio: 'xMidYMid meet' });
    const line = { stroke: '#8a94a6', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke' };
    svg.append(s('rect', { x: 0, y: 0, width: W, height: H, fill: '#171b22', stroke: '#c7cfdb', 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke' }));
    svg.append(s('image', { href: coverImage(p), x: 0, y: 0, width: W, height: H, preserveAspectRatio: 'none', style: 'image-rendering: pixelated' }));
    p.projectors.forEach((r, i) => {
      const color = PROJECTOR_COLORS[i % PROJECTOR_COLORS.length];
      const pts = r.outline.map((q) => `${q[0].toFixed(3)},${q[1].toFixed(3)}`).join(' ');
      svg.append(s('polygon', { points: pts, fill: color, 'fill-opacity': ctx.selected?.() === r.id ? 0.22 : 0.08, stroke: color, 'stroke-width': ctx.selected?.() === r.id ? 3 : 1.6, 'vector-effect': 'non-scaling-stroke', style: 'cursor:pointer', onclick: () => ctx.select?.(r.id) }));
      const cx = r.outline.reduce((a, q) => a + q[0], 0) / r.outline.length, cy = r.outline.reduce((a, q) => a + q[1], 0) / r.outline.length;
      svg.append(s('text', { x: cx, y: cy, fill: color, 'font-size': fs * 1.25, 'text-anchor': 'middle', 'font-weight': 700, 'pointer-events': 'none' }, r.name));
      if (r.imageW !== null && r.imageH !== null) svg.append(s('text', { x: cx, y: cy + fs * 1.4, fill: color, 'font-size': fs, 'text-anchor': 'middle', 'pointer-events': 'none' }, `${n(r.imageW)} × ${n(r.imageH)} m`));
    });
    // Cotas dos overlaps: largura (ou altura) da zona em metros e em píxeis do conteúdo de cada projetor.
    for (const o of p.overlaps) {
      const a = p.projectors.find((r) => r.id === o.a), b = p.projectors.find((r) => r.id === o.b);
      if (!a || !b) continue;
      const box = (r: ProjRow) => ({ x0: Math.min(...r.outline.map((q) => q[0])), x1: Math.max(...r.outline.map((q) => q[0])), y0: Math.min(...r.outline.map((q) => q[1])), y1: Math.max(...r.outline.map((q) => q[1])) });
      const A = box(a), B = box(b);
      const x0 = Math.max(A.x0, B.x0), x1 = Math.min(A.x1, B.x1), y0 = Math.max(A.y0, B.y0), y1 = Math.min(A.y1, B.y1);
      if (x1 <= x0 || y1 <= y0) continue;
      const horizontal = o.dir === 'H';
      const text = horizontal ? `${n(o.m[0])} m · ${o.pxA[0]} px` : `${n(o.m[1])} m · ${o.pxA[1]} px`;
      if (horizontal) svg.append(s('line', { x1: x0, x2: x1, y1: y1 - fs * 1.2, y2: y1 - fs * 1.2, ...line, stroke: '#ffb060' }));
      else svg.append(s('line', { x1: x1 - fs * 1.2, x2: x1 - fs * 1.2, y1: y0, y2: y1, ...line, stroke: '#ffb060' }));
      svg.append(s('text', { x: (x0 + x1) / 2, y: horizontal ? y1 - fs * 1.8 : (y0 + y1) / 2, fill: '#ffb060', 'font-size': fs, 'text-anchor': 'middle', 'pointer-events': 'none' }, text));
    }
    // Cotas da superfície.
    svg.append(s('text', { x: W / 2, y: -pad * 0.35, fill: '#c7cfdb', 'font-size': fs * 1.2, 'text-anchor': 'middle' }, p.res[0] ? `${n(W)} m · ${p.res[0]} px` : `${n(W)} m`));
    svg.append(s('text', { x: 0, y: 0, fill: '#c7cfdb', 'font-size': fs * 1.2, 'text-anchor': 'middle', transform: `translate(${W + pad * 0.6} ${H / 2}) rotate(90)` }, p.res[1] ? `${n(H)} m · ${p.res[1]} px` : `${n(H)} m`));
    return svg;
  }

  function drawStage(): void {
    stageView.replaceChildren();
    const surf = current();
    if (!surf) return;
    if (!plan) { stageView.append(h('div', { class: 'blank' }, planError ? `Não foi possível calcular a projeção: ${planError}` : 'Sem plano.')); return; }
    if (view === 'pano' && !plan.projectors.length) { stageView.append(h('div', { class: 'blank' }, 'Nenhum projetor ligado ilumina esta superfície: não há panorama para mostrar. Liga um projetor, aponta-o à superfície ou gera um array no painel da direita.')); return; }
    if (view === 'pano') {
      const c = renderPanorama(scalePlan(plan, PREVIEW_SIDE), grid);
      stageView.append(c);
    } else {
      stageView.append(drawPlan(plan));
      if (!plan.projectors.length) stageView.append(h('div', { class: 'blank over' }, 'Nenhum projetor ligado ilumina esta superfície. Liga um projetor, aponta-o à superfície ou gera um array no painel da direita.'));
    }
  }

  // ── Tabela de edição ──────────────────────────────────────────────────────────────────────────────────
  const numCell = (get: () => number, set: (v: number) => void, step: number, fmt = (v: number) => String(Math.round(v * 1000) / 1000)): { el: HTMLInputElement; refresh(): void } => {
    const el = h('input', { type: 'number', step, value: fmt(get()) });
    el.addEventListener('input', () => { const v = parseFloat(el.value); if (Number.isFinite(v)) edit(() => set(v)); });
    el.addEventListener('change', end);
    return { el, refresh: () => { if (document.activeElement !== el) el.value = fmt(get()); } };
  };

  function rowOf(r: ProjRow, idx: number): { tr: HTMLTableRowElement; refresh(): void } {
    const item = projectors().find((x) => x.id === r.id) as ProjectorItem;
    const refreshers: (() => void)[] = [];
    const td = (...kids: (Node | string)[]) => h('td', {}, ...kids);
    const num = (get: () => number, set: (v: number) => void, step: number, fmt?: (v: number) => string) => { const c = numCell(get, set, step, fmt); refreshers.push(c.refresh); return td(c.el); };
    const ro = (get: () => string) => { const c = h('td', { class: 'ro' }); refreshers.push(() => { c.textContent = get(); }); c.textContent = get(); return c; };
    const live = () => rowByPlan(r.id);
    const on = h('input', { type: 'checkbox', checked: item.on });
    on.addEventListener('change', () => once(() => { item.on = on.checked; }));
    const name = h('input', { type: 'text', value: item.name });
    name.addEventListener('input', () => edit(() => { item.name = name.value; }));
    name.addEventListener('change', end);
    refreshers.push(() => { if (document.activeElement !== name) name.value = item.name; });
    const model = pick(ctx.cat.db.projectors.map((x) => [x.id, `${x.brand} ${x.model}`] as [string, string]), item.model, (v) => once(() => {
      item.model = v;
      const pm = ctx.cat.projector(v);
      item.lens = pm ? (ctx.cat.lensesFor(pm)[0]?.id ?? '') : '';
      fixShift(item);
    }));
    const lens = h('select');
    const fillLens = () => {
      const pm = ctx.cat.projector(item.model);
      lens.replaceChildren(...(pm ? ctx.cat.lensesFor(pm) : []).map((l) => { const [a, b] = l.tr[pm!.trCol]; return h('option', { value: l.id }, `${l.model} — ${a === b ? a : `${a}–${b}`}:1`); }));
      lens.value = item.lens;
    };
    fillLens();
    lens.addEventListener('change', () => once(() => { item.lens = lens.value; fixShift(item); }));
    refreshers.push(() => { model.value = item.model; fillLens(); });
    const orient = pick(ORIENT_LABELS.map(([v, t]) => [String(v), t] as [string, string]), String(item.orient ?? 'auto'), (v) => once(() => { item.orient = (v === 'auto' ? 'auto' : Number(v)) as Orient; }));
    refreshers.push(() => { orient.value = String(item.orient ?? 'auto'); });
    const dist = numCell(() => live()?.throwDistance ?? 0, (v) => { if (!setThrowDistance(item, ctx.project(), ctx.cat, v) && v > 0) ctx.toast('Com esta distância o projetor deixa de atingir a superfície.', true); }, 0.1, (v) => (v ? v.toFixed(2) : ''));
    refreshers.push(dist.refresh);
    const swatch = h('span', { class: 'swatch' });
    swatch.style.background = PROJECTOR_COLORS[idx % PROJECTOR_COLORS.length];
    const tr = h('tr', { class: ctx.selected?.() === r.id ? 'sel' : '' },
      td(on), td(swatch, name), td(model), td(lens),
      num(() => item.zoom * 100, (v) => { item.zoom = Math.min(1, Math.max(0, v / 100)); }, 1, (v) => String(Math.round(v))),
      num(() => item.shiftV, (v) => { item.shiftV = v; fixShift(item); }, 1), num(() => item.shiftH, (v) => { item.shiftH = v; fixShift(item); }, 1),
      td(dist.el),
      num(() => item.pos[0], (v) => { item.pos = [v, item.pos[1], item.pos[2]]; }, 0.1), num(() => item.pos[1], (v) => { item.pos = [item.pos[0], v, item.pos[2]]; }, 0.1), num(() => item.pos[2], (v) => { item.pos = [item.pos[0], item.pos[1], v]; }, 0.1),
      num(() => item.rot[0], (v) => { item.rot = [v, item.rot[1], item.rot[2]]; }, 0.5), num(() => item.rot[1], (v) => { item.rot = [item.rot[0], v, item.rot[2]]; }, 0.5), num(() => item.rot[2], (v) => { item.rot = [item.rot[0], item.rot[1], v]; }, 0.5),
      td(orient),
      ro(() => (live() ? `${n(live()!.tr)}:1` : '—')),
      ro(() => (live() && live()!.imageW !== null ? `${n(live()!.imageW!)} × ${n(live()!.imageH!)} m` : '—')),
      ro(() => (live()?.pixelMm ? `${n(live()!.pixelMm!, 1)} mm` : '—')),
      ro(() => (live() ? `${Math.round(live()!.luxAvg)} lx` : '—')));
    tr.addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('input,select')) ctx.select?.(r.id); });
    return { tr, refresh: () => { refreshers.forEach((f) => f()); tr.className = ctx.selected?.() === r.id ? 'sel' : ''; } };
  }
  const fixShift = (item: ProjectorItem) => { const c = clampShift(item, ctx.cat); item.shiftV = c.v; item.shiftH = c.h; if (c.msg) ctx.toast(c.msg, true); };
  const rowByPlan = (id: string): ProjRow | undefined => plan?.projectors.find((r) => r.id === id);

  function drawTable(): void {
    const ids = plan?.projectors.map((r) => r.id).join(',') ?? '';
    if (lastProject !== ctx.project()) { lastProject = ctx.project(); projectToken++; }
    const sig = `${projectToken}|${surfaceId}|${ids}|${plan?.projectors.map((r) => ctx.project().items.find((i) => i.id === r.id) && (ctx.project().items.find((i) => i.id === r.id) as ProjectorItem).model).join(',')}`;
    if (sig === rowsSig && rowRefresh.size) { rowRefresh.forEach((f) => f()); return; }
    rowsSig = sig; rowRefresh = new Map(); editing = false; // as caixas de edição antigas desaparecem: a próxima edição abre um novo passo de anular
    if (!plan || !plan.projectors.length) { tableBox.replaceChildren(); tableBox.hidden = true; return; }
    tableBox.hidden = false;
    const head = ['Lig.', 'Nome', 'Modelo', 'Lente', 'Zoom %', 'Shift V', 'Shift H', 'Dist. (m)', 'X', 'Y', 'Z', 'Yaw', 'Pitch', 'Roll', 'Orientação', 'TR', 'Imagem', 'Píxel', 'Lux'];
    const body = h('tbody');
    plan.projectors.forEach((r, i) => { const row = rowOf(r, i); rowRefresh.set(r.id, row.refresh); body.append(row.tr); });
    tableBox.replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, ...head.map((t) => h('th', {}, t)))), body));
  }

  // ── Painel lateral ────────────────────────────────────────────────────────────────────────────────────
  const stepOpts: [string, string][] = [['0.5', '0,5 m'], ['1', '1 m'], ['2', '2 m'], ['5', '5 m'], ['px', 'Em píxeis (100 px)']];
  const check = (label: string, get: () => boolean, set: (v: boolean) => void) => {
    const el = h('input', { type: 'checkbox', checked: get() });
    el.addEventListener('change', () => { set(el.checked); drawStage(); });
    return h('label', { class: 'check' }, el, ` ${label}`);
  };

  function download(name: string, data: Uint8Array, type: string): void { ctx.download(name, data.buffer as ArrayBuffer, type); }

  async function doExport(what: 'pano' | 'each' | 'zip'): Promise<void> {
    const surf = current();
    const full = fullPlan();
    if (!full || !surf) return;
    if (!full.projectors.length) return ctx.toast('Nenhum projetor ligado ilumina esta superfície.', true);
    // A janela abre-se já, no clique: depois de esperar pelos ecrãs ou de desenhar, o browser tomava-a por um pop-up não pedido.
    const w = openOutputWindow();
    if (!w) return ctx.toast('O browser bloqueou a janela: autoriza pop-ups para esta página.', true);
    try {
      const pano = renderPanorama(full, grid);
      if (what === 'pano') { download(projFileName(`${surf.name} panorama`, 'png'), await canvasPng(pano), 'image/png'); return; }
      const out = await exportProjection(full, pano, { blend });
      if (what === 'zip') { download(projFileName(`${surf.name} projecao`, 'zip'), out.zip, 'application/zip'); }
      else for (const f of out.files.filter((x) => x.name.endsWith('.png') && x.name !== 'panorama.png')) { download(f.name, f.data, 'image/png'); await new Promise((r) => setTimeout(r, 200)); }
      ctx.toast(`${out.files.length - 1} ficheiros gerados (${full.res[0]}×${full.res[1]} px).`);
    } catch (e) {
      ctx.toast(`Não foi possível exportar: ${e instanceof Error ? e.message : String(e)}`, true);
    }
  }

  /** O mesmo plano com o blend completo, para exportar ou enviar para a saída. */
  function fullPlan(): ProjectionPlan | null {
    const surf = current();
    if (!plan || !surf) return null;
    return projectionPlan(ctx.project(), ctx.cat, surf.id, { res: plan.res[0] > 0 ? plan.res : undefined }) ?? plan;
  }

  /** Abre a saída em ecrã inteiro com o panorama ou o raster de um projetor, no 1.º monitor que não é o principal. */
  async function sendOut(): Promise<void> {
    const full = fullPlan();
    if (!full) return;
    if (!full.projectors.length) return ctx.toast('Nenhum projetor ligado ilumina esta superfície.', true);
    // A janela abre-se já, no clique: depois de esperar pelos ecrãs ou de desenhar, o browser tomava-a por um pop-up não pedido.
    const w = openOutputWindow();
    if (!w) return ctx.toast('O browser bloqueou a janela: autoriza pop-ups para esta página.', true);
    try {
      const pano = renderPanorama(full, grid);
      const row = outTarget === 'pano' ? null : full.projectors.find((r) => r.id === outTarget);
      const img = row ? sliceCanvas(pano, row, blend) : pano;
      const ds = (await sys?.displays?.().catch(() => [])) ?? [];
      const d = ds.find((x) => !x.primary);
      paintImageOutput(w, img, row ? row.name : 'Panorama', d);
      if (!d) ctx.toast('Arrasta a janela para o ecrã ou projetor e clica nela para ecrã inteiro (A ajusta/1:1).');
    } catch (e) {
      w.close();
      ctx.toast(`Não foi possível abrir a saída: ${e instanceof Error ? e.message : String(e)}`, true);
    }
  }

  function drawOut(): void {
    const rows = plan?.projectors ?? [];
    if (outTarget !== 'pano' && !rows.some((r) => r.id === outTarget)) outTarget = 'pano';
    outBox.replaceChildren(labelled('Enviar para o ecrã', pick([['pano', 'Panorama'], ...rows.map((r) => [r.id, `${r.name} (${r.res[0]}×${r.res[1]})`] as [string, string])], outTarget, (v) => { outTarget = v; })));
  }

  function drawInfo(): void {
    drawOut();
    infoBox.replaceChildren();
    if (!plan) return;
    infoBox.append(h('p', { class: 'note' }, `Superfície ${n(plan.surface.w)} × ${n(plan.surface.h)} m · panorama ${plan.res[0]} × ${plan.res[1]} px · por cobrir ${(plan.uncovered * 100).toFixed(1)} %`));
    for (const w of plan.warnings) infoBox.append(h('p', { class: 'warning' }, w));
    if (plan.elsewhere.length) {
      infoBox.append(h('p', { class: 'note' }, 'Projetores que o MPCDI põe noutra superfície: '),
        ...plan.elsewhere.map((e) => h('button', { title: 'Ver essa superfície', onclick: () => { surfaceId = e.surface; ctx.select?.(e.surface); refreshAll(true); } }, `${e.name} → ${surfaces().find((x) => x.id === e.surface)?.name ?? e.surface}`)));
    }
    const off = projectors().filter((p) => !p.on);
    if (off.length) infoBox.append(h('p', { class: 'note' }, 'Desligados: '), ...off.map((p) => h('button', { onclick: () => once(() => { p.on = true; }) }, `Ligar ${p.name}`)));
  }

  function buildSide(): void {
    const stepSel = pick(stepOpts, grid.stepPx ? 'px' : String(grid.stepM), (v) => { if (v === 'px') grid.stepPx = 100; else { grid.stepPx = undefined; grid.stepM = parseFloat(v); } drawStage(); });
    const resSel = pick([['auto', 'Automática (densidade do projetor mais fino)'], ['manual', 'Manual']], resMode, (v) => { resMode = v as 'auto' | 'manual'; refreshAll(true); });
    const wIn = h('input', { type: 'number', step: 64, min: 64, value: manualW });
    wIn.addEventListener('change', () => { const v = parseFloat(wIn.value); if (Number.isFinite(v) && v > 0) { manualW = v; refreshAll(true); } });
    const arr = h('details', {}, h('summary', {}, 'Planear grelha de projetores'));
    arr.addEventListener('toggle', () => {
      if (!arr.open) return;
      const first = arr.firstElementChild;
      arr.replaceChildren(first as Element);
      const panel = arrayPanel(ctx, defProjector() || (ctx.cat.db.projectors[0]?.id ?? ''), surfaceId);
      if (!panel) { arr.append(h('p', { class: 'note' }, 'Primeiro adiciona a superfície onde o array vai projetar.')); return; }
      arr.append(panel.body, h('div', { class: 'actions' }, h('button', { class: 'primary', onclick: () => {
        const r = panel.create();
        if (typeof r === 'string') return ctx.toast(r, true);
        ctx.select?.(r.first);
        ctx.changed();
        ctx.toast(`${r.count} projetores criados${r.truss ? ' e uma truss' : ''}.`);
        arr.open = false;
      } }, 'Criar projetores')));
    });
    const powerBox = (): HTMLElement => {
      const pp = projectorPower(ctx.project(), ctx.cat);
      if (!pp.circuits.length) return h('p', { class: 'note' }, 'Sem projetores ligados com potência no catálogo.');
      const row = (k: string, v: string): HTMLElement => h('div', { class: 'pw-row' }, h('span', {}, k), h('b', {}, v));
      return h('div', {},
        row('Fases L1 / L2 / L3', pp.totalA.map((a) => `${a.toFixed(1)} A`).join(' · ')),
        row('Quadro mínimo', `${pp.feedA} A por fase (≤ 95 %)`),
        ...pp.circuits.map((c) => row(`${c.name} · steck ${c.steck} A`, `L${c.phase} · ${c.amps.toFixed(1)} A · ${Math.round(c.watts)} W`)),
        ...pp.warnings.map((m) => h('p', { class: 'note' }, `⚠ ${m}`)));
    };
    side.replaceChildren(
      h('h3', {}, 'Superfície'), surfSel, infoBox,
      h('h3', {}, 'Panorama'),
      labelled('Resolução', resSel), labelled('Largura (px) — manual', wIn, 'A altura segue a proporção da superfície; o máximo é 16 384 px de lado e 100 Mpx.'),
      h('h3', {}, 'Grelha'),
      labelled('Passo', stepSel),
      h('div', { class: 'checks' },
        check('Cotas em metros', () => grid.labels, (v) => { grid.labels = v; }),
        check('Nome e resolução de cada projetor', () => grid.names, (v) => { grid.names = v; }),
        check('Contorno de cada projetor', () => grid.outlines, (v) => { grid.outlines = v; }),
        check('Zonas de overlap a laranja', () => grid.overlaps, (v) => { grid.overlaps = v; }),
        check('Rampa de blend nas zonas partilhadas', () => grid.blendRamp, (v) => { grid.blendRamp = v; }),
        check('Barras de cor', () => grid.colorBars, (v) => { grid.colorBars = v; })),
      h('h3', {}, 'Exportar'),
      labelled('PNG de cada projetor', pick([['1', 'Com blend (pronto a projetar)'], ['0', 'Só o recorte (o media server faz o blend)']], blend ? '1' : '0', (v) => { blend = v === '1'; })),
      h('div', { class: 'actions wrap' },
        h('button', { onclick: () => void doExport('pano') }, 'PNG do panorama'),
        h('button', { onclick: () => void doExport('each') }, 'PNG de cada projetor'),
        h('button', { class: 'primary', onclick: () => void doExport('zip') }, 'ZIP completo')),
      h('h3', {}, 'Alimentação'),
      powerBox(),
      h('h3', {}, 'Saída'),
      outBox,
      h('div', { class: 'actions wrap' }, h('button', { class: 'primary', onclick: () => void sendOut() }, 'Enviar para a saída')),
      h('p', { class: 'note' }, 'Abre uma janela sem menus, à resolução nativa, a partir do canto superior esquerdo. Clica nela para ecrã inteiro.'),
      h('p', { class: 'note' }, 'Cada PNG de projetor é o raster nativo, antes do warp interno do projetor (como no MPCDI). O ZIP leva também o projecao.json com a posição de cada um no panorama.'),
      arr);
  }

  function drawHead(): void {
    const list = surfaces();
    surfSel.replaceChildren(pick(list.map((x) => [x.id, x.name] as [string, string]), surfaceId ?? '', (v) => { surfaceId = v; ctx.select?.(v); refreshAll(true); }));
    stageHead.replaceChildren(
      h('b', {}, current()?.name ?? 'Projeção'),
      h('div', { class: 'seg' },
        h('button', { class: view === 'plan' ? 'on' : '', onclick: () => { view = 'plan'; drawHead(); drawStage(); } }, 'Planta 2D'),
        h('button', { class: view === 'pano' ? 'on' : '', onclick: () => { view = 'pano'; drawHead(); drawStage(); } }, 'Panorama')));
  }

  function build(): void {
    stageHead = h('div', { class: 'proj-head' });
    stageView = h('div', { class: 'proj-view' });
    tableBox = h('div', { class: 'proj-table' });
    side = h('div', { class: 'proj-side' });
    infoBox = h('div');
    surfSel = h('div');
    outBox = h('div');
    host.replaceChildren(h('div', { class: 'proj-stage' }, stageHead, stageView), tableBox, side);
    buildSide();
    built = true;
  }

  function refreshAll(force = false): void {
    if (force) planSig = '';
    computePlan();
    drawHead();
    drawStage();
    drawTable();
    drawInfo();
  }

  function render(): void {
    const list = surfaces();
    if (!list.length) {
      built = false; plan = null; planSig = '';
      host.replaceChildren(h('div', { class: 'blank' }, 'Ainda não há superfícies na cena. Adiciona uma tela, um cilindro ou uma sala na aba «Cena 3D» e volta aqui para planear a projeção.'));
      return;
    }
    if (!built) build();
    const sel = ctx.selected?.() ?? null;
    const selItem = ctx.project().items.find((i) => i.id === sel);
    if (selItem?.type === 'surface') surfaceId = selItem.id;
    if (!list.some((x) => x.id === surfaceId)) surfaceId = list[0].id;
    const before = planSig;
    computePlan();
    // Projeto substituído (anular/refazer, abrir): as linhas da tabela apontam para objetos antigos, por isso nunca se usa o atalho.
    if (planSig === before && stageView.childElementCount && lastProject === ctx.project()) {
      // Nada mudou no cálculo: só a seleção e os valores da tabela.
      drawHead();
      rowRefresh.forEach((f) => f());
      if (view === 'plan') drawStage();
      return;
    }
    drawHead();
    drawStage();
    drawTable();
    drawInfo();
  }

  return { render };
}

