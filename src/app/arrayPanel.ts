// Painel «Gerar array de projetores»: partilhado entre o diálogo da cena 3D e o separador Projeção.
import { ArrayOpts, planArray } from '../core/arrays';
import type { SurfaceItem } from '../core/model';
import { TRUSS_TYPES, trussType } from '../core/truss';
import { AppCtx, big, h, labelled, n } from './dom';

/** Últimas opções usadas (valem para os dois sítios onde o painel aparece). */
let arrayOpts: ArrayOpts | null = null;

export interface ArrayPanel {
  body: HTMLElement;
  /** Cria os projetores (e a truss) no projeto; devolve o id do primeiro objeto criado, ou a mensagem de erro. */
  create(): { count: number; truss: boolean; first: string | null } | string;
}

/**
 * Monta o formulário (com a pré-visualização do que vai ser criado). `preferSurface` = superfície escolhida à partida;
 * `defProjector` = modelo de projetor por omissão. Devolve null se o projeto não tem superfícies.
 */
export function arrayPanel(ctx: AppCtx, defProjector: string, preferSurface: string | null): ArrayPanel | null {
  const cat = ctx.cat;
  const surfaces = ctx.project().items.filter((i): i is SurfaceItem => i.type === 'surface');
  if (!surfaces.length) return null;
  const def = cat.projector(defProjector) ?? cat.projector('pt-rq25k') ?? cat.db.projectors[0];
  const o: ArrayOpts = arrayOpts ? { ...arrayOpts } : {
    surface: '', model: def.id, lens: '', cols: 0, rows: 1, overlap: 0.15, distance: 0, maxDist: 0,
    mount: 'height', height: 5, stack: 1, truss: '', prefix: 'P',
  };
  if (!surfaces.some((x) => x.id === o.surface)) o.surface = preferSurface && surfaces.some((x) => x.id === preferSurface) ? preferSurface : surfaces[0].id;
  if (preferSurface && surfaces.some((x) => x.id === preferSurface)) o.surface = preferSurface;
  const out = h('div', { class: 'note' });
  const num = (get: () => number, set: (v: number) => void, step: number, min = 0) => {
    const el = h('input', { type: 'number', step, min, value: get() });
    el.addEventListener('input', () => { const v = parseFloat(el.value); if (Number.isFinite(v)) { set(v); preview(); } });
    return el;
  };
  const sel2 = (opts: [string, string][], get: () => string, set: (v: string) => void) => {
    const el = h('select', {}, ...opts.map(([v, t]) => h('option', { value: v }, t)));
    el.value = get();
    el.addEventListener('change', () => { set(el.value); if (el === modelSel) refillLens(); preview(); });
    return el;
  };
  const modelSel: HTMLSelectElement = sel2(cat.db.projectors.map((x) => [x.id, `${x.brand} ${x.model} — ${big(x.lumens)} lm`]), () => o.model, (v) => { o.model = v; o.lens = ''; });
  const lensSel = h('select');
  const refillLens = () => {
    const m = cat.projector(o.model);
    lensSel.replaceChildren(h('option', { value: '' }, 'Automática'), ...(m ? cat.lensesFor(m) : []).map((l) => { const [a, b] = l.tr[m!.trCol]; return h('option', { value: l.id }, `${l.model} — ${a === b ? a : `${a}–${b}`}:1`); }));
    lensSel.value = o.lens;
  };
  lensSel.addEventListener('change', () => { o.lens = lensSel.value; preview(); });
  refillLens();
  const heightBox = labelled('Altura dos projetores (m)', num(() => o.height, (v) => { o.height = v; }, 0.1, -50));
  const trussBox = labelled('Truss por cima', sel2([['', 'Sem truss'], ...TRUSS_TYPES.map((x) => [x.id, `${x.brand} ${x.model}`] as [string, string])], () => o.truss, (v) => { o.truss = v; }));
  const showMount = () => { heightBox.hidden = o.mount !== 'height'; trussBox.hidden = o.mount !== 'height'; };
  const body = h('div', { class: 'body arraybody' },
    h('div', { class: 'grid2' },
      labelled('Superfície', sel2(surfaces.map((x) => [x.id, x.name]), () => o.surface, (v) => { o.surface = v; })),
      labelled('Prefixo dos nomes', (() => { const el = h('input', { type: 'text', value: o.prefix }); el.addEventListener('input', () => { o.prefix = el.value; preview(); }); return el; })()),
      labelled('Projetor', modelSel),
      labelled('Lente', lensSel),
      labelled('Colunas (0 = automático)', num(() => o.cols, (v) => { o.cols = Math.max(0, Math.round(v)); }, 1)),
      labelled('Linhas', num(() => o.rows, (v) => { o.rows = Math.max(1, Math.round(v)); }, 1, 1)),
      labelled('Overlap (%)', num(() => o.overlap * 100, (v) => { o.overlap = Math.min(50, Math.max(0, v)) / 100; }, 1)),
      labelled('Stacking (por posição)', num(() => o.stack, (v) => { o.stack = Math.min(4, Math.max(1, Math.round(v))); }, 1, 1)),
      labelled('Distância à superfície (m, 0 = automática)', num(() => o.distance, (v) => { o.distance = Math.max(0, v); }, 0.5)),
      labelled('Distância máxima (m, espaço disponível)', num(() => o.maxDist, (v) => { o.maxDist = Math.max(0, v); }, 0.5), 'Com distância automática escolhe a lente mais longa que cabe.'),
      labelled('Montagem', sel2([['height', 'Todos à mesma altura (shift)'], ['axis', 'Cada um à altura da sua imagem']], () => o.mount, (v) => { o.mount = v as ArrayOpts['mount']; showMount(); })),
      heightBox, trussBox),
    out);
  showMount();
  function preview(): void {
    const r = planArray(ctx.project(), cat, o);
    if (typeof r === 'string') { out.className = 'warning'; out.textContent = r; return; }
    out.className = 'note';
    out.replaceChildren(
      h('b', {}, `${r.cols} × ${r.rows}${o.stack > 1 ? ` × ${o.stack} (stack)` : ''} = ${r.projectors.length} projetores`),
      ` · imagem ${n(r.imgW)} × ${n(r.imgH)} m · distância ${n(r.distance)} m · lente ${cat.lens(r.projectors[0]?.lens ?? '')?.model ?? '—'}`,
      r.truss ? ` · truss ${trussType(r.truss.model).model} ${n(r.truss.length)} m${r.truss.radius ? ` (R ${n(r.truss.radius)} m)` : ''}` : '',
      ...r.warnings.map((w) => h('p', { class: 'warning' }, w)));
  }
  preview();
  return {
    body,
    create() {
      const r = planArray(ctx.project(), cat, o);
      if (typeof r === 'string') return r;
      ctx.commit();
      ctx.project().items.push(...r.projectors);
      if (r.truss) ctx.project().items.push(r.truss);
      arrayOpts = o;
      return { count: r.projectors.length, truss: !!r.truss, first: r.truss?.id ?? r.projectors[0]?.id ?? null };
    },
  };
}
