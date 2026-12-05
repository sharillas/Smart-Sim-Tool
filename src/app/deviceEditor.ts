// Editor de equipamento: altera os dispositivos da base de dados ou cria novos, guardados na biblioteca do utilizador.
import type { DbDevice, LedCapacity, Signal } from '../core/db';
import { checkDevice, cloneDevice } from '../core/library';
import { newId } from '../core/model';
import { SIGNALS } from '../core/diagram';
import { AppCtx, h, labelled, pick } from './dom';

export interface EditorResult {
  /** 'save' = gravado; 'reset' = voltou ao original; 'delete' = equipamento novo apagado. */
  action: 'save' | 'reset' | 'delete';
  device: DbDevice;
}

const blankLed = (): LedCapacity => ({ ethPorts: 8, optPorts: 0, maxPixels: 4_000_000, pxPerPort8: 650_000, pxPerPort10: 325_000, maxWidth: null, maxHeight: null });

export function newDevice(): DbDevice {
  return {
    id: newId('user'), brand: '', model: 'Novo equipamento', category: 'Outro', verified: 'utilizador',
    ports: [
      { id: 'in-1', label: 'HDMI', dir: 'in', type: 'hdmi', count: 1 },
      { id: 'out-1', label: 'HDMI', dir: 'out', type: 'hdmi', count: 1 },
    ],
  };
}

/** Abre o editor numa janela por cima da app. `onDone` só é chamado se o utilizador gravar, repuser ou apagar. */
export function openDeviceEditor(ctx: AppCtx, source: DbDevice, onDone: (r: EditorResult) => void): void {
  const d = cloneDevice(source);
  const builtin = ctx.cat.builtinDevice(d.id);
  const edited = ctx.cat.isEdited(d.id);
  const categories = [...new Set(ctx.cat.devices().map((x) => x.category))];
  const types = (Object.keys(SIGNALS) as Signal[]).map((t): [string, string] => [t, SIGNALS[t].label]);

  const back = h('div', { class: 'modal-back' });
  const close = () => { back.remove(); window.removeEventListener('keydown', onKey, true); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onKey, true);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });

  const text = (value: string, set: (v: string) => void, attrs: Record<string, unknown> = {}) => {
    const el = h('input', { type: 'text', value, ...attrs });
    el.addEventListener('input', () => set(el.value));
    return el;
  };
  const num = (value: number | null | undefined, set: (v: number | null) => void, attrs: Record<string, unknown> = {}) => {
    const el = h('input', { type: 'number', value: value ?? '', ...attrs });
    el.addEventListener('input', () => set(el.value === '' ? null : +el.value));
    return el;
  };

  const box = h('div', { class: 'modal', role: 'dialog', 'aria-label': 'Editar equipamento' });
  function build(): void {
    const ports = h('div', { class: 'ports' },
      h('div', { class: 'portrow head' }, h('span', {}, 'Nome'), h('span', {}, 'Sentido'), h('span', {}, 'Sinal'), h('span', {}, 'Qtd.'), h('span', {}, '')),
      ...d.ports.map((p) => h('div', { class: 'portrow' },
        text(p.label, (v) => { p.label = v; }),
        pick([['in', 'Entrada'], ['out', 'Saída']], p.dir, (v) => { p.dir = v as 'in' | 'out'; }),
        pick(types, p.type, (v) => { p.type = v as Signal; }),
        num(p.count, (v) => { p.count = v ?? 1; }, { min: 1, max: 256 }),
        h('button', { title: 'Remover porta', onclick: () => { d.ports = d.ports.filter((x) => x !== p); build(); } }, '×'))),
      h('button', { onclick: () => { d.ports.push({ id: newId('pt'), label: 'Porta', dir: 'out', type: 'hdmi', count: 1 }); build(); } }, '+ Porta'));

    const led = d.led;
    const ledBox = h('div', { class: 'ledcap' },
      h('label', { class: 'check' },
        h('input', { type: 'checkbox', ...(led ? { checked: true } : {}), onchange: () => { d.led = d.led ? undefined : blankLed(); build(); } }),
        'É uma controladora LED (aparece em LED Project → Cablagem dos ledwalls do 3D)'),
      led && h('div', { class: 'grid3' },
        labelled('Portas Ethernet', num(led.ethPorts, (v) => { led.ethPorts = v ?? 0; }, { min: 1 })),
        labelled('Portas óticas', num(led.optPorts, (v) => { led.optPorts = v ?? 0; }, { min: 0 })),
        labelled('Píxeis máximos', num(led.maxPixels, (v) => { led.maxPixels = v ?? 0; }, { min: 1, step: 10000 })),
        labelled('Px por porta, 8 bit', num(led.pxPerPort8, (v) => { led.pxPerPort8 = v ?? 0; }, { min: 1, step: 1000 })),
        labelled('Px por porta, 10 bit', num(led.pxPerPort10, (v) => { led.pxPerPort10 = v ?? 0; }, { min: 1, step: 1000 })),
        labelled('Largura máx. (px)', num(led.maxWidth, (v) => { led.maxWidth = v; }, { min: 1, placeholder: 'sem limite' })),
        labelled('Altura máx. (px)', num(led.maxHeight, (v) => { led.maxHeight = v; }, { min: 1, placeholder: 'sem limite' }))));

    const catList = h('datalist', { id: 'dev-cats' }, ...categories.map((c) => h('option', { value: c })));
    const err = h('p', { class: 'warning', hidden: true });
    const save = () => {
      const msg = checkDevice(d);
      if (msg) { err.textContent = msg; err.hidden = false; return; }
      d.verified = 'utilizador';
      close();
      onDone({ action: 'save', device: d });
    };

    box.replaceChildren(
      h('h2', {}, builtin ? `Editar ${builtin.brand} ${builtin.model}` : 'Equipamento da biblioteca'),
      h('div', { class: 'body' },
        builtin && h('p', { class: 'note' }, edited
          ? 'Este equipamento já tem alterações tuas. "Repor original" volta à base de dados.'
          : 'As alterações ficam na tua biblioteca (neste computador) e são guardadas dentro dos projetos que o usam.'),
        h('div', { class: 'grid2' },
          labelled('Marca', text(d.brand, (v) => { d.brand = v; })),
          labelled('Modelo', text(d.model, (v) => { d.model = v; })),
          labelled('Categoria', text(d.category, (v) => { d.category = v; }, { list: 'dev-cats' })),
          labelled('Consumo (W)', num(d.powerW, (v) => { d.powerW = v ?? undefined; }, { min: 0 }))),
        catList,
        labelled('Nota', text(d.note ?? '', (v) => { d.note = v || undefined; })),
        h('h3', {}, 'Portas'),
        ports,
        ledBox,
        err),
      h('div', { class: 'foot' },
        builtin && edited && h('button', { onclick: () => { close(); onDone({ action: 'reset', device: builtin }); } }, 'Repor original'),
        !builtin && ctx.cat.userDevice(d.id) && h('button', { class: 'danger', onclick: () => {
          if (!confirm(`Apagar "${d.model}" da biblioteca? Os nós do diagrama que o usam ficam sem portas.`)) return;
          close(); onDone({ action: 'delete', device: d });
        } }, 'Apagar da biblioteca'),
        h('span', { class: 'spacer' }),
        h('button', { onclick: close }, 'Cancelar'),
        h('button', { class: 'primary', onclick: save }, 'Guardar')));
  }
  build();
  back.append(box);
  document.body.append(back);
  box.querySelector<HTMLInputElement>('input[type=text]')?.focus();
}
