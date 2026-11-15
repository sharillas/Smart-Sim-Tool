// Smart Sim Tool — aplicação: estado do projeto, painéis e ligação à vista 3D.
import equipment from '../../data/equipment.json';
import { Catalog, EquipmentDb } from '../core/db';
import type { Vec3 } from '../core/math';
import {
  Item, LedWallItem, Project, ProjectorItem, SurfaceItem, SurfaceShape,
  demoProject, emptyProject, newLedWall, newProjector, newSurface, parseProject,
} from '../core/model';
import { Analysis, analyzeProject } from '../core/report';
import { aimRotation, autoLens } from '../core/coverage';
import { surfaceWorld } from '../core/surface';
import { buildPdf } from '../pdf/sheet';
import { MapMode, RAMP_CSS, ViewMode, Viewport } from './viewport';
import { generateDiagram, pruneDiagram } from '../core/diagram';
import { embedLibrary } from '../core/library';
import { AppCtx, big, h, n } from './dom';
import { createWiringTab } from './wiringTab';
import { createDiagramTab } from './diagramTab';

const cat = new Catalog(equipment as unknown as EquipmentDb);
// Biblioteca de equipamento do utilizador (edições e equipamento novo), guardada neste computador.
const LIBRARY_KEY = 'smartsim.library.v1';
try { cat.setUserDevices(JSON.parse(localStorage.getItem(LIBRARY_KEY) ?? '[]')); } catch { /* sem armazenamento: começa vazia */ }
function saveLibrary(): void {
  try { localStorage.setItem(LIBRARY_KEY, JSON.stringify(cat.userDevices())); }
  catch { toast('Não foi possível gravar a biblioteca neste computador; as alterações ficam só neste projeto.', true); }
}
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const inFrame = (() => { try { return window.self !== window.top; } catch { return true; } })();

/** Projeto de demonstração já com o diagrama de sinal gerado. */
function demo(): Project {
  const p = demoProject();
  p.diagram = generateDiagram(p, cat);
  return p;
}

let project: Project = demo();
let selected: string | null = null;
let analysis: Analysis = analyzeProject(project, cat);
let mapMode: MapMode = 'cor';
let refreshers: (() => void)[] = [];
let dragging = false;
const history: string[] = [];
let future: string[] = [];

function toast(msg: string, bad = false): void {
  const el = h('div', { class: `toast${bad ? ' bad' : ''}` }, msg);
  $('toasts').append(el);
  setTimeout(() => el.remove(), 5200);
}

const view = new Viewport($('viewport'), cat, {
  onSelect: (id) => select(id),
  onTransform: (id, pos, rot, done) => {
    const item = project.items.find((i) => i.id === id);
    if (!item || (done && !dragging)) return;
    if (!dragging) { commit(); dragging = true; }
    item.pos = pos.map((v) => Math.round(v * 1000) / 1000) as Vec3;
    item.rot = rot.map((v) => Math.round(v * 100) / 100) as Vec3;
    update(false);
    if (done) dragging = false;
  },
});

function pushHistory(snapshot: string): void {
  history.push(snapshot);
  if (history.length > 60) history.shift();
  future = [];
}
/** Chamar antes de uma alteração feita pelo utilizador. */
function commit(): void {
  pushHistory(JSON.stringify(project));
}
function restore(from: string[], to: string[]): void {
  const snap = from.pop();
  if (!snap) return;
  to.push(JSON.stringify(project));
  project = parseProject(snap);
  if (selected && !project.items.some((i) => i.id === selected)) selected = null;
  update(true);
}

const ctx: AppCtx = { cat, project: () => project, analysis: () => analysis, commit, changed: () => update(false), toast, saveLibrary };
const wiringTab = createWiringTab($('wiring'), ctx);
const diagramTab = createDiagramTab($('diagram'), ctx);
let tab: 'scene' | 'wiring' | 'diagram' = 'scene';

/** Recalcula e redesenha. `rebuildForm` = reconstruir o formulário (seleção ou estrutura mudou). */
function update(rebuildForm: boolean): void {
  embedLibrary(project, cat);
  pruneDiagram(project, cat);
  analysis = analyzeProject(project, cat);
  view.sync(project, analysis, selected, mapMode);
  renderTree();
  if (rebuildForm) renderForm();
  else refreshers.forEach((f) => f());
  renderResults();
  renderStatus();
  if (tab === 'wiring') wiringTab.render();
  if (tab === 'diagram') diagramTab.render();
}

function select(id: string | null): void {
  if (id === selected) return;
  selected = id;
  update(true);
}

// ── Árvore da cena ────────────────────────────────────────────────────────
const ICON: Record<Item['type'], string> = { projector: '◣', surface: '▭', ledwall: '▦' };

function renderTree(): void {
  const list = $('tree');
  list.replaceChildren();
  const groups: [Item['type'], string][] = [['surface', 'Superfícies'], ['projector', 'Projetores'], ['ledwall', 'Paredes LED']];
  for (const [type, title] of groups) {
    const items = project.items.filter((i) => i.type === type);
    if (!items.length) continue;
    list.append(h('div', { class: 'group' }, title));
    for (const item of items) {
      const warn = analysis.warnings.some((w) => w.item === item.name);
      list.append(h('div', { class: `row${item.id === selected ? ' sel' : ''}`, onclick: () => select(item.id) },
        h('span', { class: 'ico', style: item.type === 'projector' ? `color:${item.color}` : '' }, ICON[item.type]),
        h('span', { class: 'name' }, item.name),
        warn && h('span', { class: 'warn', title: 'Tem avisos' }, '!'),
        item.type === 'projector' && h('button', { class: 'mini', title: 'Ligar/desligar', onclick: (e: Event) => { e.stopPropagation(); commit(); item.on = !item.on; update(true); } }, item.on ? '●' : '○'),
        h('button', { class: 'mini', title: 'Apagar', onclick: (e: Event) => { e.stopPropagation(); removeItem(item.id); } }, '×'),
      ));
    }
  }
  if (!project.items.length) list.append(h('div', { class: 'empty' }, 'Cena vazia. Adiciona uma superfície, um projetor ou uma parede LED.'));
}

function removeItem(id: string): void {
  commit();
  project.items = project.items.filter((i) => i.id !== id);
  if (selected === id) selected = null;
  update(true);
}

function addItem(kind: 'projector' | 'ledwall' | SurfaceShape): void {
  commit();
  const count = (t: Item['type']) => project.items.filter((i) => i.type === t).length + 1;
  let item: Item;
  if (kind === 'projector') item = newProjector(count('projector'), 'pt-rq25k', 'ET-D75LE20');
  else if (kind === 'ledwall') item = newLedWall(count('ledwall'), cat.db.led[0].id);
  else item = newSurface(kind, count('surface'));
  project.items.push(item);
  selected = item.id;
  update(true);
  view.frame();
}

// ── Formulário de propriedades ────────────────────────────────────────────
function field(label: string, control: HTMLElement, hint?: string): HTMLElement {
  return h('label', { class: 'field' }, h('span', {}, label), control, hint ? h('small', {}, hint) : null);
}

function numInput(get: () => number, set: (v: number) => void, step = 0.1, rebuild = false): HTMLInputElement {
  const el = h('input', { type: 'number', step, value: get() });
  let armed = true;
  el.addEventListener('focus', () => { armed = true; });
  el.addEventListener('input', () => {
    const v = parseFloat(el.value);
    if (!Number.isFinite(v)) return;
    if (armed) { commit(); armed = false; }
    set(v);
    update(false);
  });
  el.addEventListener('change', () => { if (rebuild) update(true); });
  refreshers.push(() => { if (document.activeElement !== el) el.value = String(Math.round(get() * 1000) / 1000); });
  return el;
}

function textInput(get: () => string, set: (v: string) => void): HTMLInputElement {
  const el = h('input', { type: 'text', value: get() });
  let armed = true;
  el.addEventListener('focus', () => { armed = true; });
  el.addEventListener('input', () => { if (armed) { commit(); armed = false; } set(el.value); update(false); });
  return el;
}

function selectInput(options: { value: string; label: string; group?: string }[], get: () => string, set: (v: string) => void): HTMLSelectElement {
  const el = h('select');
  const groups = new Map<string, HTMLElement>();
  for (const o of options) {
    const opt = h('option', { value: o.value }, o.label);
    if (o.group) {
      if (!groups.has(o.group)) { const g = h('optgroup', { label: o.group }); groups.set(o.group, g); el.append(g); }
      groups.get(o.group)!.append(opt);
    } else el.append(opt);
  }
  el.value = get();
  el.addEventListener('change', () => { commit(); set(el.value); update(true); });
  return el;
}

function vec3Row(label: string, v: () => Vec3, names: string[], step: number): HTMLElement {
  return h('div', { class: 'field' }, h('span', {}, label), h('div', { class: 'triple' },
    ...names.map((nm, i) => h('label', { class: 'axis' }, h('em', {}, nm), numInput(() => v()[i], (x) => { v()[i] = x; }, step)))));
}

function checkbox(label: string, get: () => boolean, set: (v: boolean) => void): HTMLElement {
  const el = h('input', { type: 'checkbox' });
  el.checked = get();
  el.addEventListener('change', () => { commit(); set(el.checked); update(true); });
  return h('label', { class: 'check' }, el, label);
}

function renderForm(): void {
  refreshers = [];
  const box = $('form');
  box.replaceChildren();
  const item = project.items.find((i) => i.id === selected);
  if (!item) return renderProjectForm(box);

  $('formTitle').textContent = { projector: 'Projetor', surface: 'Superfície', ledwall: 'Parede LED' }[item.type];
  box.append(field('Nome', textInput(() => item.name, (v) => { item.name = v; })));

  if (item.type === 'projector') projectorForm(box, item);
  else if (item.type === 'surface') surfaceForm(box, item);
  else ledForm(box, item);

  box.append(vec3Row('Posição (m)', () => item.pos, ['X', 'Y', 'Z'], 0.1), vec3Row('Rotação (°)', () => item.rot, ['Yaw', 'Pitch', 'Roll'], 1));
}

function projectorForm(box: HTMLElement, p: ProjectorItem): void {
  const model = cat.projector(p.model);
  box.append(field('Modelo', selectInput(
    cat.db.projectors.map((x) => ({ value: x.id, label: `${x.model} — ${big(x.lumens)} lm, ${x.res[0]}×${x.res[1]}`, group: x.brand })),
    () => p.model,
    (v) => {
      p.model = v;
      const m = cat.projector(v)!;
      if (!cat.lensesFor(m).some((l) => l.id === p.lens)) p.lens = cat.lensesFor(m)[Math.floor(cat.lensesFor(m).length / 2)]?.id ?? '';
    })));
  if (!model) return;
  const lenses = cat.lensesFor(model);
  box.append(field('Lente', selectInput(
    lenses.map((l) => { const [a, b] = l.tr[model.trCol]; return { value: l.id, label: `${l.model} — ${a === b ? a : `${a}–${b}`}:1` }; }),
    () => p.lens, (v) => { p.lens = v; })));

  const lens = cat.lens(p.lens);
  const range = lens?.tr[model.trCol];
  const zoom = h('input', { type: 'range', min: 0, max: 100, step: 1, value: Math.round(p.zoom * 100), disabled: !range || range[0] === range[1] });
  const zoomOut = h('small', {});
  const showTr = () => { zoomOut.textContent = range ? `TR ${n(range[0] + (range[1] - range[0]) * p.zoom, 2)}:1` : ''; };
  let armed = true;
  zoom.addEventListener('pointerdown', () => { armed = true; });
  zoom.addEventListener('input', () => { if (armed) { commit(); armed = false; } p.zoom = +zoom.value / 100; showTr(); update(false); });
  refreshers.push(() => { zoom.value = String(Math.round(p.zoom * 100)); showTr(); });
  showTr();
  box.append(h('label', { class: 'field' }, h('span', {}, 'Zoom'), zoom, zoomOut));

  const sr = lens ? cat.shiftRange(lens, model) : null;
  const unit = cat.shiftUnit(model) === 'half' ? '100 % = meia imagem' : '100 % = imagem inteira';
  box.append(h('div', { class: 'field' }, h('span', {}, 'Lens shift (%)'), h('div', { class: 'triple two' },
    h('label', { class: 'axis' }, h('em', {}, 'V'), numInput(() => p.shiftV, (v) => { p.shiftV = v; }, 1)),
    h('label', { class: 'axis' }, h('em', {}, 'H'), numInput(() => p.shiftH, (v) => { p.shiftH = v; }, 1))),
    h('small', {}, sr ? `Gama V ${sr.v[0]}…${sr.v[1]} · H ${sr.h[0]}…${sr.h[1]} · ${unit}` : 'Lente sem lens shift')));

  const surfaces = project.items.filter((i): i is SurfaceItem => i.type === 'surface');
  if (surfaces.length) {
    const target = h('select', {}, ...surfaces.map((s) => h('option', { value: s.id }, s.name)));
    box.append(h('div', { class: 'actions' },
      target,
      h('button', { onclick: () => { const s = surfaces.find((x) => x.id === target.value)!; commit(); p.rot = aimRotation(p, surfaceWorld(s, 0.5, 0.5).p).map((v) => Math.round(v * 100) / 100) as Vec3; p.shiftV = 0; p.shiftH = 0; update(true); } }, 'Apontar'),
      h('button', { onclick: () => {
        const c = autoLens(p, project, cat);
        if (!c) return toast('O eixo do projetor não atinge nenhuma superfície.', true);
        commit(); p.lens = c.lens; p.zoom = c.zoom; update(true);
        toast(c.exact ? `Lente ${c.model}, TR ${n(c.tr)}:1 — enche a largura.` : `Nenhuma lente dá o TR necessário; a mais próxima é ${c.model} (${n(c.tr)}:1).`, !c.exact);
      } }, 'Auto-lente')));
  }
  const color = h('input', { type: 'color', value: p.color });
  color.addEventListener('input', () => { p.color = color.value; update(false); });
  box.append(h('div', { class: 'inline' }, field('Cor', color), checkbox('Ligado', () => p.on, (v) => { p.on = v; })));
}

function surfaceForm(box: HTMLElement, s: SurfaceItem): void {
  box.append(field('Forma', selectInput(
    [{ value: 'plane', label: 'Plana (tela, fachada)' }, { value: 'cylinder', label: 'Curva / sala 360°' }, { value: 'dome', label: 'Cúpula' }],
    () => s.shape,
    (v) => { const d = newSurface(v as SurfaceShape, 1); Object.assign(s, { shape: d.shape, width: d.width, height: d.height, radius: d.radius, arcDeg: d.arcDeg }); })));
  const num = (label: string, key: 'width' | 'height' | 'radius' | 'arcDeg' | 'gain', step: number, hint?: string) =>
    field(label, numInput(() => s[key], (v) => { s[key] = Math.max(key === 'gain' ? 0.1 : 0.05, v); }, step), hint);
  if (s.shape === 'plane') box.append(h('div', { class: 'inline' }, num('Largura (m)', 'width', 0.1), num('Altura (m)', 'height', 0.1)));
  if (s.shape === 'cylinder') box.append(h('div', { class: 'inline' }, num('Raio (m)', 'radius', 0.1), num('Arco (°)', 'arcDeg', 5)), num('Altura (m)', 'height', 0.1));
  if (s.shape === 'dome') box.append(h('div', { class: 'inline' }, num('Raio (m)', 'radius', 0.1), num('Abertura (°)', 'arcDeg', 5, '180 = hemisfério')));
  box.append(num('Ganho da tela', 'gain', 0.1));
  box.append(h('div', { class: 'inline' },
    s.shape !== 'plane' ? checkbox('Projeção por fora', () => s.convex, (v) => { s.convex = v; }) : null,
    checkbox('Retroprojeção', () => s.twoSided, (v) => { s.twoSided = v; })));
}

function ledForm(box: HTMLElement, w: LedWallItem): void {
  box.append(field('Painel', selectInput(
    cat.db.led.map((x) => ({ value: x.id, label: `${x.model} — P${x.pitch}, ${x.panel.w}×${x.panel.h} mm`, group: x.brand })),
    () => w.panel, (v) => { w.panel = v; })));
  const panel = cat.led(w.panel);
  box.append(h('div', { class: 'inline' },
    field('Colunas', numInput(() => w.cols, (v) => { w.cols = Math.max(1, Math.min(200, Math.round(v))); }, 1)),
    field('Linhas', numInput(() => w.rows, (v) => { w.rows = Math.max(1, Math.min(100, Math.round(v))); }, 1))));
  box.append(h('div', { class: 'inline' },
    field('Curva (°/junta)', numInput(() => w.curveDeg, (v) => { w.curveDeg = v; }, 0.5), panel?.curve ? `${panel.curve.min}…${panel.curve.max}` : 'sem dados'),
    field('Brilho (%)', numInput(() => w.brightnessPct, (v) => { w.brightnessPct = Math.max(0, Math.min(100, v)); }, 5))));
  box.append(h('div', { class: 'actions' }, h('button', { onclick: () => { if (!panel) return; commit(); w.pos[1] = (Math.round(w.rows) * panel.panel.h) / 2000; update(true); } }, 'Pousar no chão')));
  if (panel?.note) box.append(h('p', { class: 'note' }, panel.note));
  box.append(h('div', { class: 'actions' }, h('button', { onclick: () => ($('tabs').querySelector('[data-v=wiring]') as HTMLElement).click() }, 'Cablagem e controladora…')));
}

function renderProjectForm(box: HTMLElement): void {
  $('formTitle').textContent = 'Projeto';
  const m = project.meta;
  const t = (label: string, key: keyof typeof m) => field(label, textInput(() => m[key], (v) => { m[key] = v; }));
  box.append(t('Nome do projeto', 'name'), h('div', { class: 'inline' }, t('Cliente', 'client'), t('Local', 'venue')),
    h('div', { class: 'inline' }, t('Desenhou', 'author'), t('Revisão', 'revision')), t('Data', 'date'), t('Notas (vão para o PDF)', 'notes'),
    h('div', { class: 'inline' },
      field('Tensão (V)', numInput(() => project.settings.mainsVoltage, (v) => { project.settings.mainsVoltage = Math.max(1, v); }, 1)),
      field('Luz ambiente (lux)', numInput(() => project.settings.ambientLux, (v) => { project.settings.ambientLux = Math.max(0, v); }, 1))));
}

// ── Resultados ────────────────────────────────────────────────────────────
function kv(rows: [string, string][]): HTMLElement {
  return h('dl', { class: 'kv' }, ...rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));
}

function renderResults(): void {
  const box = $('results');
  box.replaceChildren();
  const item = project.items.find((i) => i.id === selected);
  const warnings: string[] = [];
  if (item?.type === 'projector') {
    const r = analysis.projectors.find((x) => x.id === item.id)!;
    warnings.push(...r.warnings);
    box.append(kv([
      ['Throw ratio', `${n(r.tr)}:1`],
      ['Distância ao centro', r.throwDistance ? `${n(r.throwDistance)} m` : '—'],
      ['Imagem (L × A)', r.imageWidth && r.imageHeight ? `${n(r.imageWidth)} × ${n(r.imageHeight)} m` : '—'],
      ['Área iluminada', `${n(r.area, 1)} m²`],
      ['Iluminância média', `${big(r.luxAvg)} lux`],
      ['Mín. – máx.', `${big(r.luxMin)} – ${big(r.luxMax)} lux`],
      ['Luminância', `${big(r.nitsAvg)} nits`],
      ['Contraste c/ ambiente', r.contrast ? `${big(r.contrast)}:1` : '—'],
      ['Pixel na superfície', r.pixelMm ? `${n(r.pixelMm.avg)} mm (${n(r.pixelMm.min)}–${n(r.pixelMm.max)})` : '—'],
      ['Incidência no centro', r.incidenceDeg !== null ? `${n(r.incidenceDeg, 1)}°` : '—'],
      ['Raster útil', `${n(r.hitFraction * 100, 0)} %`],
      ['Fluxo', `${big(r.lumens)} lm`],
      ['Consumo', r.powerW ? `${big(r.powerW)} W · ${n(r.currentA, 1)} A` : 'sem dados'],
      ['Peso', `${n(r.weightKg, 1)} kg`],
    ]));
  } else if (item?.type === 'ledwall') {
    const r = analysis.ledWalls.find((x) => x.id === item.id)!;
    warnings.push(...r.warnings);
    box.append(kv([
      ['Painéis', `${r.cols} × ${r.rows} = ${r.panels}`],
      ['Dimensão (L × A)', `${n(r.widthM)} × ${n(r.heightM)} m`],
      ...(r.chordM < r.widthM - 0.005 ? [['Corda (extremo a extremo)', `${n(r.chordM)} m`] as [string, string]] : []),
      ['Resolução', `${r.resX} × ${r.resY} px`],
      ['Píxeis', `${n(r.pixels / 1e6, 2)} MP`],
      ['Formato', `${n(r.aspect, 2)}:1 · ${big(r.diagonalIn)}"`],
      ['Área', `${n(r.areaM2, 1)} m²`],
      ['Brilho', `${big(r.nits)} nits`],
      ['Peso', `${big(r.weightKg)} kg`],
      ['Consumo máx.', `${big(r.powerMaxW)} W · ${n(r.currentMaxA, 1)} A`],
      ['Consumo médio', `${big(r.powerAvgW)} W · ${n(r.currentAvgA, 1)} A`],
      ['Circuitos de 16 A', String(r.circuits16A)],
      ['Portas de dados 1G', String(r.ports)],
      ['Visão mínima', `${n(r.minViewM, 1)} m`],
      ['Pixel invisível a', `${n(r.retinaViewM, 1)} m`],
      ['Calor', `${big(r.btuH)} BTU/h`],
    ]));
  } else if (item?.type === 'surface') {
    const r = analysis.surfaces.find((x) => x.id === item.id)!;
    box.append(kv([
      ['Desenvolvida (L × A)', `${n(r.w)} × ${n(r.h)} m`],
      ['Área', `${n(r.area, 1)} m²`],
      ['Cobertura', `${n(r.map.coverage * 100, 0)} %`],
      ['Sobreposição (blend)', `${n(r.map.overlap * 100, 0)} %`],
      ['Iluminância média', `${big(r.map.luxAvg)} lux`],
      ['Iluminância máx.', `${big(r.map.maxLux)} lux`],
      ['Luminância média', `${big(r.map.nitsAvg)} nits`],
    ]));
  } else {
    const t = analysis.totals;
    box.append(kv([
      ['Projetores', String(t.projectors)],
      ['Painéis LED', `${t.ledPanels} (${n(t.ledAreaM2, 1)} m²)`],
      ['Potência máxima', `${n(t.powerMaxW / 1000, 2)} kW`],
      [`Corrente a ${project.settings.mainsVoltage} V`, `${n(t.currentA, 1)} A`],
      ['Por fase (trifásico)', `${n(t.perPhaseA, 1)} A`],
      ['Peso do equipamento', `${big(t.weightKg)} kg`],
      ['Calor', `${big(t.btuH)} BTU/h`],
    ]));
    warnings.push(...analysis.warnings.map((w) => `${w.item}: ${w.text}`));
  }
  for (const w of warnings) box.append(h('p', { class: 'warning' }, w));
}

function renderStatus(): void {
  const t = analysis.totals;
  const maxLux = Math.max(0, ...analysis.surfaces.map((s) => s.map.maxLux));
  $('status').textContent =
    `${t.projectors} projetores · ${t.ledPanels} painéis LED · ${n(t.powerMaxW / 1000, 2)} kW · ${n(t.currentA, 1)} A · ${big(t.weightKg)} kg` +
    ` · ${analysis.warnings.length} avisos · BD ${cat.db.version} (${cat.db.projectors.length} projetores, ${cat.db.lenses.length} lentes, ${cat.db.led.length} LED, ${cat.devices().length} AV)`;
  $('legend').style.display = mapMode === 'lux' ? '' : 'none';
  $('legendMax').textContent = `${big(maxLux)} lux`;
  ($('undo') as HTMLButtonElement).disabled = !history.length;
  ($('redo') as HTMLButtonElement).disabled = !future.length;
}

// ── Ficheiros ─────────────────────────────────────────────────────────────
function download(name: string, data: BlobPart, type: string): void {
  if (inFrame) return toast('Nesta pré-visualização os downloads estão bloqueados. Abre o ficheiro dist/SmartSim.html ou a app instalada para guardar e exportar.', true);
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
const fileName = () => (project.meta.name || 'projeto').replace(/[^\p{L}\p{N}_-]+/gu, '_');

async function exportPdf(): Promise<void> {
  try {
    const bytes = await buildPdf(project, cat, analysis);
    download(`${fileName()}.pdf`, bytes as unknown as BlobPart, 'application/pdf');
    if (!inFrame) toast('PDF técnico exportado.');
  } catch (e) {
    toast(`Não foi possível gerar o PDF: ${(e as Error).message}`, true);
  }
}

function openFile(file: File): void {
  file.text().then((txt) => {
    const p = parseProject(txt);
    commit();
    project = p;
    selected = null;
    update(true);
    view.frame();
    toast(`Projeto "${p.meta.name}" aberto.`);
  }).catch((e) => toast(`Não foi possível abrir: ${(e as Error).message}`, true));
}

function replaceProject(p: Project): void {
  commit();
  project = p;
  selected = null;
  update(true);
  view.frame();
}

// ── Barra de ferramentas e teclado ────────────────────────────────────────
function segmented(id: string, onPick: (v: string) => void): void {
  const box = $(id);
  box.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    box.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    onPick(b.dataset.v!);
  });
}

$('new').onclick = () => replaceProject(emptyProject());
$('demo').onclick = () => replaceProject(demo());
$('open').onclick = () => $('file').click();
$<HTMLInputElement>('file').onchange = (e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) openFile(f); (e.target as HTMLInputElement).value = ''; };
$('save').onclick = () => download(`${fileName()}.ssim.json`, JSON.stringify(project, null, 1), 'application/json');
$('pdf').onclick = () => void exportPdf();
$('undo').onclick = () => restore(history, future);
$('redo').onclick = () => restore(future, history);
$('frame').onclick = () => view.frame();
segmented('tabs', (v) => { tab = v as typeof tab; $('app').dataset.tab = tab; update(false); });
segmented('views', (v) => view.setView(v as ViewMode));
segmented('gizmo', (v) => view.setGizmoMode(v as 'translate' | 'rotate'));
segmented('maps', (v) => { mapMode = v as MapMode; update(false); });
document.querySelectorAll<HTMLButtonElement>('[data-add]').forEach((b) => { b.onclick = () => addItem(b.dataset.add as never); });
$('legendBar').style.background = RAMP_CSS;

window.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement).tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? restore(future, history) : restore(history, future); }
  else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); restore(future, history); }
  else if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); $('save').click(); }
  else if ((k === 'delete' || k === 'backspace') && tab === 'diagram') diagramTab.deleteSelected?.();
  else if (tab !== 'scene') return;
  else if ((k === 'delete' || k === 'backspace') && selected) removeItem(selected);
  else if (k === 'escape') select(null);
  else if (k === 'w') ($('gizmo').querySelector('[data-v=translate]') as HTMLElement).click();
  else if (k === 'e') ($('gizmo').querySelector('[data-v=rotate]') as HTMLElement).click();
  else if (k === 'f') view.frame();
});
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer?.files?.[0]; if (f) openFile(f); });

update(true);
// Para testes automáticos e depuração.
Object.assign(window, { smartsim: { view, get project() { return project; }, get analysis() { return analysis; }, select, exportPdf: () => buildPdf(project, cat, analysis) } });
