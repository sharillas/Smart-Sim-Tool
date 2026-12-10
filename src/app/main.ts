// Smart Sim Tool — aplicação: estado do projeto, painéis e ligação à vista 3D.
// Base de dados da aplicação: só o equipamento em stock (o catálogo completo está em data/equipment.json).
import { curveSummary, editableJoints, jointAngles, setJoint } from '../core/ledcurve';
import { flexAngles, flexCabinetTotals, halfOptions, halvesFromLegacy, isFlex, setHalf } from '../core/ledflex';
import { powerFactor, voltageLabel } from '../core/powerfactor';
import { rowCompatible, rowIssues, setRowPanel, wallHeightM } from '../core/ledrows';
import { deckBelow } from '../core/ledsupport';
import { buildView, itemColors, VIEW_TITLES } from '../core/drawing';
import { viewDxf } from '../core/dxf';
import { shapeGeometry } from '../core/ledshape3d';
import equipment from '../../data/equipment-stock.json';
import { moveTogether, nextGroupName, selectionIds } from '../core/groups';
import { Catalog, EquipmentDb, frameOf } from '../core/db';
import type { DbLed } from '../core/db';
import { add } from '../core/math';
import type { Vec3 } from '../core/math';
import {
  Item, LedWallItem, Project, ProjectorItem, SurfaceItem, StageItem, StructureItem, SurfaceShape, TrussItem, TrussPartItem,
  PROJECTOR_COLORS, defaultVenue, demoProject, emptyProject, newId, newLedWall, newProjector, newSurface, newStage, newStructure, newTruss, newTrussPart, parseProject,
} from '../core/model';
import { TRUSS_NOTE, TRUSS_TYPES, partColor, segmentColor, trussArcDeg, trussRuns, trussType } from '../core/truss';
import { SERIES, TRUSS_PARTS, WorldPort, attachAt, freePorts, partsOfSeries, piecePorts, portSnap, seriesOf, trussPart } from '../core/trussparts';
import { allPieces, allTrusses, explodeStructure, structureDims, structurePieces } from '../core/structure';
import { DISC, LedRig, RIG_NOTE, VERDICT_LABEL, defaultRig, discRule, rigOf, usesDeck, usesDiscs, usesOx, usesPillars, usesSpider, usesSpiderFly } from '../core/rigging';
import { OX_BASE_H, isOx } from '../core/prolightsox';
import { CARPETS, stairLayout, DECKS, STAGE_NOTE, stageSize } from '../core/stagedex';
import { SPIDER, isSpider } from '../core/traulux';
import { applyFit, fitTruss } from '../core/arrays';
import { arrayPanel } from './arrayPanel';
import { mpcdiFile } from '../core/mpcdi';
import { PIXERA_PORT, PixeraConv, defaultConv, matchByName, projectorCalls } from '../core/pixera';
import { Overlap, fmtLen, overlaps, pointInfo } from '../core/measure';
import { Analysis, analyzeProject } from '../core/report';
import { aimRotation, autoKeystone, autoLens } from '../core/coverage';
import { defaultWarp, warpOf } from '../core/warp';
import { meshBounds, meshFromTriangles, modelFormat, parseObj, type MeshData } from '../core/mesh';
import { readModel } from './modelImport';
import { zip } from '../core/zip';
import { canvasPng, patternFileName, renderAlignGrid, renderPattern } from './pattern';
import { LedAnimator, ledPatternFileName, renderLedPattern } from './ledPattern';
import { DisplayInfo, OutputSource, ndiAvailable, ndiSession, openLedOutput, recordLed, startNdi, stopNdi, videoMime, wallLoop, wallSource } from './ledOutput';
import { CanvasAnimator, canvasSource } from './ledCanvas';
import { openViewOutput } from './viewOutput';
import { LedCanvasCfg, defaultLedCanvas, ledCanvasOf, overlaps as canvasOverlaps, resolumeXml, snapPlace } from '../core/ledcanvas';
import { LED_PATTERN_MODES, LedAnim, LedPattern, SOLID_PRESETS, SWEEP_MODES, controllerLegend, defaultLedPattern, fitScale, ledPatternOf } from '../core/ledpattern';
import { analyzeWiring } from '../core/wiring';
import { ORIENT_LABELS, Orient, contentRes, contentTurn, swapIf } from '../core/orient';
import { surfaceWorld } from '../core/surface';
import { clampShift } from '../core/optics';
import { projectorsCsv, sceneObj } from '../core/sceneexport';
import { PdfOptions, buildPdf } from '../pdf/sheet';
import { FOCUS_CSS, LightContent, MapMode, MeasureMode, PickPoint, RAMP_CSS, ViewMode, Viewport } from './viewport';
import { SystemPanel, host } from './system';
import { generateDiagram, pruneDiagram } from '../core/diagram';
import { embedLibrary } from '../core/library';
import { AppCtx, big, h, labelled, legendChips, n, section } from './dom';
import { inspectorCard } from '../core/inspector';
import { sectionColor } from '../core/visualstyle';
import { createLedProjectTab } from './ledProjectTab';
import { piecesOf } from '../core/ledpieces';
import { ledProjectOf, setSpecialPieces } from '../core/ledproject';
import ledPieces from '../../data/ledpieces.json';
import { createDiagramTab } from './diagramTab';
import { createProjectionTab } from './projectionTab';
import { createSignalTab } from './signalTab';
import { createCatalogTab } from './catalogTab';
import { createShowPanel } from './showPanel';
import { openFacade, openLedFront, openRoom } from './extras';
import { resolumeProjection, resolumeProjectionXml } from '../core/resolumeproj';
import { ambientLux, showOf } from '../core/show';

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

/** Projetor e lente do exemplo quando o catálogo é o de stock. */
const DEMO_STOCK = ['udm-4k22', 'R9862010'] as const;

/** Projeto de demonstração já com o diagrama de sinal gerado. */
function demo(): Project {
  // Com a base de dados de stock, o exemplo usa projetores e lentes que existem.
  const p = cat.projector('pt-rq25k') ? demoProject() : demoProject(DEMO_STOCK[0], DEMO_STOCK[1]);
  p.diagram = generateDiagram(p, cat);
  return p;
}

let project: Project = demo();
let selected: string | null = null;
/** Selecionados além do principal (Ctrl ou Shift + clique). */
const extra = new Set<string>();
/** Principal visto na última atualização: se mudar fora de `select`, a seleção extra deixa de valer. */
let selTrack: string | null = null;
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
  onSelect: (id, additive) => select(id, additive),
  onMeasure: (a, b) => {
    commit();
    (project.measures ??= []).push({ id: newId('m'), a: a.map((v) => Math.round(v * 1000) / 1000) as Vec3, b: b.map((v) => Math.round(v * 1000) / 1000) as Vec3 });
    update(false);
  },
  onDeleteMeasure: (id) => { commit(); project.measures = (project.measures ?? []).filter((m) => m.id !== id); update(true); },
  onPoint: (pt) => showPoint(pt),
  onHoverInfo: (id) => hoverInfo(id),
  onContextLost: (lost) => {
    $('glLost').hidden = !lost;
    host?.log(lost ? 'webglcontextlost' : 'webglcontextrestored');
  },
  onTransform: (id, pos, rot, done) => {
    const item = project.items.find((i) => i.id === id);
    if (!item || (done && !dragging)) return;
    if (!dragging) { commit(); dragging = true; }
    // Vários objetos selecionados (ou um grupo): os outros vão atrás do que tem o gizmo.
    const ids = selIds();
    if (ids.length > 1 && ids.includes(id)) moveTogether(project.items, ids, id, pos, rot);
    item.pos = pos.map((v) => Math.round(v * 1000) / 1000) as Vec3;
    item.rot = rot.map((v) => Math.round(v * 100) / 100) as Vec3;
    // Peças de truss: ao largar, encaixa na ponta livre mais próxima (Alt = livre).
    if (done && !altDown && (item.type === 'truss' || item.type === 'trusspart')) {
      const d = portSnap(piecePorts(item), allPieces(project).filter((p) => p.id !== item.id).flatMap(piecePorts));
      if (d) { item.pos = add(item.pos, d).map((v) => Math.round(v * 10000) / 10000) as Vec3; toast('Peça encaixada.'); }
    }
    update(false);
    if (done) dragging = false;
  },
});

let altDown = false;
window.addEventListener('keydown', (e) => { if (e.key === 'Alt') altDown = true; });
window.addEventListener('keyup', (e) => { if (e.key === 'Alt') altDown = false; });
window.addEventListener('blur', () => { altDown = false; });

function pushHistory(snapshot: string): void {
  history.push(snapshot);
  // Projetos com modelos 3D grandes guardam menos passos para não encher a memória.
  const limit = snapshot.length > 2_000_000 ? 15 : 60;
  while (history.length > limit) history.shift();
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

const ctx: AppCtx = { cat, project: () => project, analysis: () => analysis, commit, changed: () => update(false), toast, saveLibrary, download: (a, b, c) => download(a, b, c), selected: () => selected, select: (id) => select(id) };
setSpecialPieces(piecesOf(ledPieces));
const ledProjectTab = createLedProjectTab($('ledproject'), ctx, piecesOf(ledPieces));
const diagramTab = createDiagramTab($('diagram'), ctx);
const projectionTab = createProjectionTab($('projection'), ctx, () => sys.settings.defProjector);
const signalTab = createSignalTab($('signal'), ctx);
const catalogTab = createCatalogTab($('catalog'), ctx);
const showPanel = createShowPanel($('showPanel'), {
  ...ctx, view, fileName: () => fileName(),
  showMode(on: boolean) {
    const sel = $<HTMLSelectElement>('lightContent');
    if (on) {
      if (mapMode !== 'luz') ($('maps').querySelector('[data-v=luz]') as HTMLElement).click();
      sel.value = 'media';
      view.setLight({ content: 'media' });
    } else if (sel.value === 'media') { sel.value = 'pattern'; view.setLight({ content: 'pattern' }); }
    $('showBtn').classList.toggle('on', on);
  },
});
type TabName = 'scene' | 'projection' | 'ledproject' | 'diagram' | 'signal' | 'catalog';
let tab: TabName = 'scene';
/** Muda de aba por código. */
function setTab(t: TabName): void {
  if (tab === 'catalog' && t !== 'catalog') catalogTab.dispose?.();
  tab = t;
  $('app').dataset.tab = tab;
  $('tabs').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === tab));
  update(false);
}

// ── Medidas: régua, medir ponto e overlaps ────────────────────────────────
let measureMode: MeasureMode = 'off';
let measuresVisible = true;
let ovl: Overlap[] = [];
let ovlTime = 0, ovlTimer = 0;
const sys = new SystemPanel($('sys'), view, cat);

/** Os overlaps só se calculam quando se veem: no modo Luz ou com um projetor selecionado. */
function overlapsWanted(): boolean {
  const it = project.items.find((i) => i.id === selected);
  return measuresVisible && (mapMode === 'luz' || it?.type === 'projector');
}

function refreshMeasures(): void {
  const it = project.items.find((i) => i.id === selected);
  const wanted = overlapsWanted();
  if (wanted) {
    // A arrastar, recalcula no máximo 5 vezes por segundo (e mais uma no fim).
    const now = performance.now();
    if (!dragging || now - ovlTime > 200) {
      ovl = overlaps(project, cat, dragging ? 48 : 80, dragging ? 30 : 50);
      ovlTime = now;
    } else {
      clearTimeout(ovlTimer);
      ovlTimer = window.setTimeout(() => { ovlTime = 0; refreshMeasures(); renderResults(); }, 220);
    }
  }
  view.setMeasures({
    list: project.measures ?? [], overlaps: wanted ? ovl : [], visible: measuresVisible, showOverlaps: wanted,
    units: sys.settings.units, focus: it?.type === 'projector' && mapMode !== 'luz' ? it.id : null,
  });
}

function setMeasureMode(m: MeasureMode): void {
  measureMode = measureMode === m ? 'off' : m;
  view.setMeasureMode(measureMode);
  $('tRuler').classList.toggle('on', measureMode === 'ruler');
  $('tPoint').classList.toggle('on', measureMode === 'point');
  if (measureMode !== 'point') $('pointInfo').hidden = true;
  if (measureMode === 'ruler') toast('Régua: clica em dois pontos. Cola às lentes, cantos das telas e pontas das medidas. Shift = na horizontal, Ctrl = na vertical, Esc = cancelar.');
  if (measureMode === 'point') toast('Medir ponto: clica numa superfície para ver os píxeis de cada projetor, a distância e a luz.');
}

function showPoint(pt: PickPoint): void {
  const it = project.items.find((i) => i.id === pt.itemId);
  const info = pointInfo(project, cat, pt.p, pt.n, it?.type === 'surface' ? it.id : null);
  const u = sys.settings.units;
  const box = $('pointInfo');
  box.hidden = false;
  box.replaceChildren(
    h('div', { class: 'phead' }, h('b', {}, 'Ponto'), h('button', { class: 'mini', title: 'Fechar', onclick: () => { box.hidden = true; view.setPointMark(null); } }, '×')),
    kv([
      ['X · Y · Z', pt.p.map((v) => fmtLen(v, u)).join(' · ')],
      ['Superfície', info.surface ?? (it ? it.name : 'chão')],
      ...(info.surface ? [['Iluminância', `${big(info.lux)} lux`], ['Luminância', `${big(info.nits)} nits`]] as [string, string][] : []),
    ]),
    ...info.projectors.map((p) => h('div', { class: 'pproj' },
      h('b', {}, p.name), ` píxel ${p.px[0]}, ${p.px[1]} · ${fmtLen(p.distance, u)} · ${big(p.lux)} lux · ${n(p.incidenceDeg, 0)}°`)),
  );
  if (info.surface && !info.projectors.length) box.append(h('p', { class: 'note' }, 'Nenhum projetor ilumina este ponto.'));
}

/** Recalcula e redesenha. `rebuildForm` = reconstruir o formulário (seleção ou estrutura mudou). */
function update(rebuildForm: boolean): void {
  embedLibrary(project, cat);
  pruneDiagram(project, cat);
  analysis = analyzeProject(project, cat);
  view.setAmbient(ambientLux(showOf(project.show), project.settings.ambientLux));
  if (selected !== selTrack) { extra.clear(); selTrack = selected; }
  for (const id of [...extra]) if (!project.items.some((i) => i.id === id)) extra.delete(id);
  view.setExtraSelection(selIds().filter((id) => id !== selected));
  view.sync(project, analysis, selected, mapMode);
  refreshMeasures();
  renderTree();
  if (rebuildForm) renderForm();
  else refreshers.forEach((f) => f());
  renderResults();
  renderStatus();
  if (tab === 'projection') projectionTab.render();
  if (tab === 'ledproject') ledProjectTab.render();
  if (tab === 'diagram') diagramTab.render();
  if (tab === 'signal') signalTab.render();
  if (tab === 'catalog') catalogTab.render();
  scheduleAutosave();
}

// ── Gravação automática ───────────────────────────────────────────────────
const AUTOSAVE_KEY = 'smartsim.autosave.v1';
let autoTimer = 0, autoLast = '', autoReady = false, autoFailed = false;
function scheduleAutosave(): void {
  if (!autoReady || !sys.settings.autosave) return;
  clearTimeout(autoTimer);
  autoTimer = window.setTimeout(flushAutosave, 1500);
}
function flushAutosave(): void {
  clearTimeout(autoTimer);
  if (!autoReady || !sys.settings.autosave) return;
  const json = JSON.stringify(project);
  if (json === autoLast) return;
  autoLast = json;
  const fail = () => { if (!autoFailed) { autoFailed = true; toast('A gravação automática falhou (espaço?). Usa Guardar.', true); } };
  if (host?.autosave) void host.autosave(json).then((ok) => { if (!ok) fail(); }).catch(fail);
  else { try { localStorage.setItem(AUTOSAVE_KEY, json); } catch { fail(); } }
}
async function restoreAutosave(): Promise<void> {
  try {
    if (!sys.settings.autosave) return;
    const txt = host?.loadAutosave ? await host.loadAutosave() : localStorage.getItem(AUTOSAVE_KEY);
    if (!txt) return;
    const p = parseProject(txt);
    autoLast = JSON.stringify(p);
    project = p;
    selected = null;
    update(true);
    view.frame();
    toast(`Projeto «${p.meta.name}» recuperado da última sessão (gravação automática).`);
  } catch { /* gravação estragada: fica o projeto de demonstração */ }
  finally { autoReady = true; }
}
window.addEventListener('beforeunload', flushAutosave);

function select(id: string | null, additive = false): void {
  if (additive && id) {
    // Ctrl/Shift + clique: junta ou tira da seleção; o primeiro escolhido fica com o gizmo.
    if (!selected) selected = id;
    else if (id === selected) { const next = [...extra][0] ?? null; if (next) extra.delete(next); selected = next; }
    else if (extra.has(id)) extra.delete(id);
    else extra.add(id);
    selTrack = selected;
    return update(true);
  }
  if (id === selected && !extra.size) return;
  extra.clear();
  selected = id;
  selTrack = id;
  update(true);
}

/** Tudo o que está selecionado: o principal, os juntos com Ctrl/Shift e os grupos de qualquer deles. */
const selIds = (): string[] => selectionIds(project.items, selected, extra);

/** Etiqueta curta ao passar o rato por um objeto na vista 3D. */
function hoverInfo(id: string): string | null {
  const it = project.items.find((i) => i.id === id);
  if (!it) return null;
  const warn = analysis.warnings.filter((w) => w.item === it.name).length;
  const tail = warn ? ` · ${warn} aviso${warn > 1 ? 's' : ''}` : '';
  const text = hoverText(it, tail);
  return text && it.locked ? `🔒 ${text}` : text;
}

function hoverText(it: Item, tail: string): string | null {
  const id = it.id;
  if (it.type === 'projector') {
    const r = analysis.projectors.find((x) => x.id === id);
    return `${it.name} — ${r?.model ?? it.model}${r?.lensModel && r.lensModel !== '—' ? ` · ${r.lensModel}` : ''} · ${r ? `${big(r.lumens)} lm · TR ${n(r.tr)}:1` : ''}${r?.imageWidth ? ` · imagem ${n(r.imageWidth)} m` : ''}${r?.weightKg ? ` · ${n(r.weightKg, 0)} kg${r.frameName ? ' com frame' : ''}` : ''}${it.on ? '' : ' · desligado'}${tail}`;
  }
  if (it.type === 'ledwall') {
    const r = analysis.ledWalls.find((x) => x.id === id);
    return `${it.name} — ${r ? `${r.cols}×${r.rows} painéis · ${n(r.widthM)} × ${n(r.heightM)} m · ${r.resX}×${r.resY} px · ${big(r.weightKg)} kg` : it.panel}${tail}`;
  }
  if (it.type === 'stage') {
    const r = analysis.stages.find((x) => x.id === id);
    return `${it.name} — ${r ? `StageDex ${r.deck.line} · ${r.decks} decks · ${n(r.widthM)} × ${n(r.depthM)} m a ${n(r.heightM)} m` : ''}${tail}`;
  }
  if (it.type === 'truss') {
    const r = analysis.trusses.find((x) => x.id === id);
    return `${it.name} — ${r ? `${r.type.brand} ${r.type.model} · ${n(r.length)} m · ${n(r.weightKg + r.loadKg, 0)} kg com carga` : ''}${tail}`;
  }
  if (it.type === 'trusspart') {
    const r = analysis.trussParts.find((x) => x.id === id);
    return `${it.name} — ${r ? `Prolyte ${r.label}${r.kind === 'box' ? ` · ${r.ways} vias` : ''} · ${n(r.kg, 1)} kg${r.est ? ' (est.)' : ''}` : ''}${tail}`;
  }
  if (it.type === 'structure') {
    const r = analysis.structures.find((x) => x.id === id);
    return `${it.name} — ${r ? `${STRUCT_KIND[it.kind]} ${trussType(it.model).model} · ${n(r.dims.width)} × ${it.kind === 'box4' ? `${n(r.dims.depth)} × ` : ''}${n(r.dims.height)} m · ${n(r.totalKg, 0)} kg com carga` : ''}${tail}`;
  }
  const r = analysis.surfaces.find((x) => x.id === id);
  return `${it.name} — ${r ? `${n(r.w)} × ${n(r.h)} m · cobertura ${n(r.map.coverage * 100, 0)} %${r.map.luxAvg ? ` · ${big(r.map.luxAvg)} lux` : ''}` : ''}${tail}`;
}

// ── Árvore da cena ────────────────────────────────────────────────────────
let dragId: string | null = null;
const ICON: Record<Item['type'], string> = { projector: '◣', surface: '▭', ledwall: '▦', truss: '⊟', stage: '▬', trusspart: '⌜', structure: '⊞', ledshape: '◤' };
const STRUCT_KIND: Record<StructureItem['kind'], string> = { box4: 'Box de 4 pernas', goalpost: 'Pórtico de 2 pernas' };
const TYPE_NAME: Record<Item['type'], string> = { projector: 'Projetor', surface: 'Superfície', ledwall: 'Ledwall', truss: 'Truss', stage: 'Estrado', trusspart: 'Peça de truss', structure: 'Estrutura de truss', ledshape: 'Forma LED' };

function renderTree(): void {
  const list = $('tree');
  list.replaceChildren();
  const groups: [Item['type'], string][] = [['surface', 'Superfícies'], ['projector', 'Projetores'], ['ledwall', 'Ledwalls'], ['structure', 'Estruturas de truss'], ['truss', 'Truss'], ['trusspart', 'Peças de truss'], ['stage', 'Estrados'], ['ledshape', 'Formas LED']];
  for (const [type, title] of groups) {
    const items = project.items.filter((i) => i.type === type);
    if (!items.length) continue;
    list.append(h('div', { class: 'group' }, title));
    const sel = selIds();
    for (const item of items) {
      const warn = analysis.warnings.some((w) => w.item === item.name);
      list.append(h('div', {
        class: `row${item.id === selected ? ' sel' : sel.includes(item.id) ? ' sel2' : ''}${item.hidden ? ' hid' : ''}`, onclick: (e: MouseEvent) => select(item.id, e.ctrlKey || e.shiftKey || e.metaKey),
        title: item.group ? `${item.group} — move-se em conjunto` : '',
        oncontextmenu: (e: MouseEvent) => { e.preventDefault(); itemMenu(item, e.clientX, e.clientY); },
        // Arrastar para reordenar dentro do grupo (a ordem conta: nomes, PDF, camadas).
        draggable: 'true',
        ondragstart: (e: DragEvent) => { dragId = item.id; e.dataTransfer?.setData('text/plain', item.id); e.dataTransfer!.effectAllowed = 'move'; },
        ondragover: (e: DragEvent) => {
          const src = project.items.find((i) => i.id === dragId);
          if (!src || src.type !== item.type || src.id === item.id) return;
          e.preventDefault();
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          (e.currentTarget as HTMLElement).classList.toggle('dropafter', e.clientY > r.top + r.height / 2);
          (e.currentTarget as HTMLElement).classList.toggle('dropbefore', e.clientY <= r.top + r.height / 2);
        },
        ondragleave: (e: DragEvent) => (e.currentTarget as HTMLElement).classList.remove('dropafter', 'dropbefore'),
        ondrop: (e: DragEvent) => {
          e.preventDefault();
          const after = (e.currentTarget as HTMLElement).classList.contains('dropafter');
          const src = project.items.find((i) => i.id === dragId);
          dragId = null;
          if (!src || src.type !== item.type || src.id === item.id) return;
          commit();
          project.items.splice(project.items.indexOf(src), 1);
          project.items.splice(project.items.indexOf(item) + (after ? 1 : 0), 0, src);
          update(true);
        },
        ondragend: () => { dragId = null; },
      },
        h('span', { class: 'ico', style: item.type === 'projector' ? `color:${item.color}` : '' }, ICON[item.type]),
        h('span', { class: 'name' }, item.name),
        item.locked && h('span', { class: 'flag', title: 'Trancado' }, '🔒'),
        item.hidden && h('span', { class: 'flag', title: 'Oculto na vista 3D' }, '◌'),
        warn && h('span', { class: 'warn', title: 'Tem avisos' }, '!'),
        item.type === 'projector' && h('button', { class: 'mini', title: 'Ligar/desligar', onclick: (e: Event) => { e.stopPropagation(); commit(); item.on = !item.on; update(true); } }, item.on ? '●' : '○'),
        h('button', { class: 'mini', title: 'Apagar', onclick: (e: Event) => { e.stopPropagation(); removeItem(item.id); } }, '×'),
      ));
    }
  }
  if (!project.items.length) list.append(h('div', { class: 'empty' }, 'Cena vazia. Adiciona uma superfície, um projetor ou um ledwall.'));
}

// ── Menu do botão direito na lista ──────────────────────────────────────────
function itemMenu(item: Item, x: number, y: number): void {
  document.querySelector('.ctxmenu')?.remove();
  const close = () => { menu.remove(); window.removeEventListener('pointerdown', outside, true); window.removeEventListener('keydown', esc, true); };
  const outside = (e: Event) => { if (!menu.contains(e.target as Node)) close(); };
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const act = (label: string, fn: () => void, extra = '') => h('button', { class: extra, onclick: () => { close(); fn(); } }, label);
  const set = (f: () => void) => { commit(); f(); update(true); };
  const menu = h('div', { class: 'ctxmenu' },
    h('div', { class: 'ctitle' }, item.name),
    act('Ver informação…', () => openInfo(item)),
    act('Duplicar', () => duplicateItem(item)),
    act('Mudar o nome', () => { select(item.id); requestAnimationFrame(() => { const el = $('form').querySelector<HTMLInputElement>('input[type=text]'); el?.focus(); el?.select(); }); }),
    act('Focar na vista', () => view.focusOn(item.id)),
    item.type === 'projector' ? act(item.on ? 'Desligar' : 'Ligar', () => set(() => { item.on = !item.on; })) : null,
    act(item.hidden ? 'Mostrar na vista 3D' : 'Ocultar na vista 3D', () => set(() => { item.hidden = !item.hidden || undefined; })),
    act(item.locked ? 'Destrancar' : 'Trancar (não se move)', () => set(() => { item.locked = !item.locked || undefined; })),
    item.type === 'projector' ? act('Test pattern…', () => openPatterns(item.id)) : null,
    item.type === 'ledwall' ? act('Pixel map…', () => openLedPatterns(item.id)) : null,
    item.type === 'ledwall' ? act('Vista de frente 2D…', () => openLedFront(item, cat, analysis)) : null,
    act('Apagar', () => removeItem(item.id), 'danger'));
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(x, innerWidth - r.width - 6)}px`;
  menu.style.top = `${Math.min(y, innerHeight - r.height - 6)}px`;
  window.addEventListener('pointerdown', outside, true);
  window.addEventListener('keydown', esc, true);
}

function duplicateItem(item: Item): void {
  commit();
  const c = structuredClone(item) as Item;
  c.id = newId({ projector: 'p', surface: 's', ledwall: 'l', truss: 't', stage: 'st', trusspart: 'tp', structure: 'st', ledshape: 'ls' }[item.type]);
  c.name = `${item.name} (cópia)`;
  c.pos = [item.pos[0] + 1, item.pos[1], item.pos[2]];
  delete c.locked; delete c.hidden;
  if (c.type === 'projector') c.color = PROJECTOR_COLORS[project.items.filter((i) => i.type === 'projector').length % PROJECTOR_COLORS.length];
  project.items.splice(project.items.indexOf(item) + 1, 0, c);
  selected = c.id;
  update(true);
}

/** Tudo sobre um elemento, numa janela, com «Copiar texto». */
function openInfo(item: Item): void {
  const back = h('div', { class: 'modal-back' });
  const close = () => { back.remove(); window.removeEventListener('keydown', onKey, true); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onKey, true);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  const head: [string, string][] = [['Tipo', TYPE_NAME[item.type]]];
  if (item.type === 'projector') {
    const m = cat.projector(item.model), l = cat.lens(item.lens);
    head.push(['Modelo', m ? `${m.brand} ${m.model} — ${m.res[0]}×${m.res[1]}` : item.model], ['Lente', l?.model ?? '—'],
      ['Zoom', `${Math.round(item.zoom * 100)} %`], ['Lens shift', `V ${item.shiftV} % · H ${item.shiftH} %`], ['Ligado', item.on ? 'sim' : 'não']);
  } else if (item.type === 'ledwall') {
    const pnl = cat.led(item.panel);
    head.push(['Painel', pnl ? `${pnl.brand} ${pnl.model} — P${pnl.pitch}, ${pnl.panel.w}×${pnl.panel.h} mm, ${pnl.res[0]}×${pnl.res[1]} px` : item.panel],
      ['Curva', curveSummary(item)], ['Brilho', `${item.brightnessPct} %`]);
  } else if (item.type === 'truss') {
    const tt = trussType(item.model);
    head.push(['Modelo', `${tt.brand} ${tt.model} (${tt.profile === 'square' ? 'quadrada' : 'triangular'} ${Math.round(tt.size * 1000)} mm)`],
      ['Comprimento', `${n(item.length)} m`], ['Curva', item.radius ? `R ${n(Math.abs(item.radius))} m, ${n(trussArcDeg(item), 1)}°` : 'reta']);
  } else if (item.type === 'trusspart') {
    const tp = trussPart(item.part);
    head.push(['Peça', `Prolyte ${tp.code} — ${tp.name}`]);
  } else if (item.type === 'structure') {
    const dm = structureDims(item);
    head.push(['Estrutura', `${STRUCT_KIND[item.kind]} em ${trussType(item.model).brand} ${trussType(item.model).model}`],
      ['Medidas por fora', `${n(dm.width)} × ${item.kind === 'box4' ? `${n(dm.depth)} × ` : ''}${n(dm.height)} m`]);
  } else if (item.type === 'stage') {
    const { w, d, deck } = stageSize(item);
    head.push(['Deck', `Prolyte StageDex ${deck.line} ${deck.w}×${deck.d} m`], ['Tamanho', `${n(w)} × ${n(d)} m a ${n(item.pos[1])} m`]);
  } else if (item.type === 'ledshape') {
    const g = shapeGeometry(project, cat, item.screen, piecesOf(ledPieces));
    head.push(['Ecrã do LED Project', ledProjectOf(project).screens.find((x) => x.id === item.screen)?.name ?? '— (apagado)'], ['Tamanho', g ? `${n(g.widthM)} × ${n(g.heightM)} m · ${g.polys.length} peças` : '—']);
  } else head.push(['Forma', { plane: 'Plano', cylinder: 'Cilindro', dome: 'Cúpula', mesh: 'Modelo 3D' }[item.shape]], ['Ganho', String(item.gain)]);
  head.push(['Posição (m)', item.pos.map((v) => n(v, 3)).join(' · ')], ['Rotação (°) yaw · pitch · roll', item.rot.map((v) => n(v, 1)).join(' · ')]);
  const res = h('div', { class: 'results' });
  renderResults(res, item);
  const body = h('div', { class: 'body infobody' }, kv(head), h('h3', { class: 'sub' }, 'Resultados'), res);
  const copy = async () => {
    const text = `${item.name}\n` + Array.from(body.querySelectorAll('dt')).map((dt) => `${dt.textContent}: ${dt.nextElementSibling?.textContent ?? ''}`).join('\n')
      + Array.from(body.querySelectorAll('.warning')).map((w) => `\n! ${w.textContent}`).join('');
    try { await navigator.clipboard.writeText(text); toast('Informação copiada.'); } catch { toast('Não foi possível copiar.', true); }
  };
  back.append(h('div', { class: 'modal' }, h('h2', {}, item.name), body,
    h('div', { class: 'foot' }, h('button', { class: 'primary', onclick: () => void copy() }, 'Copiar texto'), h('span', { class: 'spacer' }), h('button', { onclick: close }, 'Fechar'))));
  document.body.append(back);
}

/** Apaga vários objetos de uma vez (um só passo de anular). */
function removeItems(ids: string[]): void {
  commit();
  project.items = project.items.filter((i) => !ids.includes(i.id));
  selected = null;
  extra.clear();
  update(true);
}

function removeItem(id: string): void {
  commit();
  project.items = project.items.filter((i) => i.id !== id);
  if (selected === id) selected = null;
  update(true);
}

/** Tranca o lens shift à lente; devolve a mensagem quando corrigiu. */
function lockShift(p: ProjectorItem): string | null {
  const c = clampShift(p, cat);
  p.shiftV = c.v; p.shiftH = c.h;
  return c.msg;
}
let shiftToastAt = 0;
const shiftToast = (msg: string | null) => { if (msg && Date.now() - shiftToastAt > 2500) { shiftToastAt = Date.now(); toast(msg, true); } };

function addItem(kind: 'projector' | 'ledwall' | 'truss' | 'stage' | 'trusspart' | 'structure' | SurfaceShape): void {
  commit();
  const count = (t: Item['type']) => project.items.filter((i) => i.type === t).length + 1;
  let item: Item;
  if (kind === 'projector') {
    const m = cat.projector(sys.settings.defProjector) ?? cat.projector('pt-rq25k') ?? cat.db.projectors[0];
    const lenses = cat.lensesFor(m);
    item = newProjector(count('projector'), m.id, (m.id === 'pt-rq25k' ? 'ET-D75LE20' : lenses[Math.floor(lenses.length / 2)]?.id) ?? '');
  }
  else if (kind === 'ledwall') item = newLedWall(count('ledwall'), cat.db.led[0].id);
  else if (kind === 'truss') item = newTruss(count('truss'), TRUSS_TYPES[0].id);
  else if (kind === 'stage') item = newStage(count('stage'), DECKS[0].id);
  else if (kind === 'trusspart') item = newTrussPart(count('trusspart'), 'c003-30v');
  else if (kind === 'structure') item = newStructure(count('structure'), 'prolyte-h30v');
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

/** Cartão-resumo no topo do painel (ledwall e projetor). */
function inspectorEl(item: Item): HTMLElement | null {
  const c = inspectorCard(item, cat);
  if (!c) return null;
  return h('div', { class: 'insp', style: `--sec:${sectionColor(item.type === 'projector' ? 'projetor' : 'cabinet')}` },
    h('div', { class: 'it' }, c.title), c.subtitle ? h('div', { class: 'is' }, c.subtitle) : null,
    c.stats.length ? h('div', { class: 'ist' }, ...c.stats.map((x) => h('div', {}, h('b', {}, x.value), h('span', {}, x.label)))) : null);
}

function renderForm(): void {
  refreshers = [];
  const box = $('form');
  box.replaceChildren();
  const item = project.items.find((i) => i.id === selected);
  if (!item) return renderProjectForm(box);

  $('formTitle').textContent = TYPE_NAME[item.type];
  // Vários selecionados ou um grupo: agrupar e desagrupar. O formulário por baixo é o do objeto principal.
  const ids = selIds(), members = project.items.filter((i) => ids.includes(i.id));
  if (ids.length > 1 || item.group) {
    const groups = [...new Set(members.map((i) => i.group).filter((g): g is string => !!g))];
    const same = groups.length === 1 && members.every((i) => i.group === groups[0]);
    box.append(h('div', { class: 'selbox' },
      h('p', { class: 'note' }, `${ids.length} objetos selecionados${same ? ` — ${groups[0]}` : ''}. Movem-se juntos com o gizmo e com as setas. Ctrl ou Shift + clique junta ou tira objetos.`),
      h('div', { class: 'actions wrap' },
        ...(ids.length > 1 && !same ? [h('button', { onclick: () => { commit(); const g = nextGroupName(project.items); for (const i of members) i.group = g; update(true); toast(`${g} criado com ${members.length} objetos.`); } }, `Agrupar ${ids.length} objetos`)] : []),
        ...(groups.length ? [h('button', { onclick: () => { commit(); for (const i of project.items) if (i.group && groups.includes(i.group)) delete i.group; extra.clear(); update(true); } }, 'Desagrupar')] : []),
        ...(same && ids.length > 1 ? [h('button', { onclick: () => { commit(); delete item.group; update(true); } }, 'Tirar este do grupo')] : []))));
  }
  box.append(field('Nome', textInput(() => item.name, (v) => { item.name = v; })));
  const card = inspectorEl(item);
  if (card) box.append(card);

  if (item.type === 'projector') projectorForm(box, item);
  else if (item.type === 'surface') surfaceForm(box, item);
  else if (item.type === 'truss') trussForm(box, item);
  else if (item.type === 'stage') stageForm(box, item);
  else if (item.type === 'trusspart') trussPartForm(box, item);
  else if (item.type === 'structure') structureForm(box, item);
  else if (item.type === 'ledshape') box.append(h('p', { class: 'note' }, 'Desenha no 3D as peças do ecrã do LED Project (triângulos, quartos de círculo…). A cablagem, as portas e os circuitos ficam no LED Project; a forma acompanha o ecrã sozinha.'));
  else ledForm(box, item);

  const posBox = section(box, 'posicao', 'Posição');
  posBox.append(vec3Row('Posição (m)', () => item.pos, ['X', 'Y', 'Z'], 0.1), vec3Row('Rotação (°)', () => item.rot, ['Yaw', 'Pitch', 'Roll'], 1));
  posBox.append(h('div', { class: 'actions wrap' },
    h('button', { title: 'Yaw, pitch e roll a 0°', onclick: () => { commit(); item.rot = [0, 0, 0]; update(true); } }, 'Repor rotação'),
    h('button', { title: 'Volta à origem (0, 0, 0)', onclick: () => { commit(); item.pos = [0, item.type === 'surface' && item.shape === 'mesh' ? 0 : item.pos[1], 0]; update(true); } }, 'Centrar em X/Z')));
}

/** Filtro da lista de projetores (fica entre seleções). */
const projFilter = { q: '', brand: '', minLm: 0, res: '' };
const RES_CLASSES: [string, string, (r: [number, number]) => boolean][] = [
  ['', 'Qualquer resolução', () => true],
  ['hd', 'Até WUXGA (1920×1200)', (r) => r[0] <= 1920],
  ['wqxga', '2.5K / WQXGA', (r) => r[0] > 1920 && r[0] < 3840],
  ['4k', '4K e acima', (r) => r[0] >= 3840],
];

function projectorForm(root: HTMLElement, p: ProjectorItem): void {
  let box = section(root, 'projetor', 'Modelo');
  const model = cat.projector(p.model);
  const modelSel = h('select');
  const count = h('small', {});
  const fill = () => {
    const q = projFilter.q.trim().toLowerCase(), rc = RES_CLASSES.find((x) => x[0] === projFilter.res)!;
    const list = cat.db.projectors.filter((x) => x.id === p.model || (
      (!q || `${x.brand} ${x.model} ${x.series ?? ''}`.toLowerCase().includes(q)) && (!projFilter.brand || x.brand === projFilter.brand)
      && x.lumens >= projFilter.minLm && rc[2](x.res)));
    const groups = new Map<string, HTMLOptGroupElement>();
    modelSel.replaceChildren();
    for (const x of list) {
      if (!groups.has(x.brand)) { const g = h('optgroup', { label: x.brand }); groups.set(x.brand, g); modelSel.append(g); }
      groups.get(x.brand)!.append(h('option', { value: x.id }, `${x.model} — ${big(x.lumens)} lm, ${x.res[0]}×${x.res[1]}${x.stock !== undefined ? ` · stock ${x.stock}` : ''}`));
    }
    modelSel.value = p.model;
    count.textContent = `${list.length} de ${cat.db.projectors.length} projetores`;
  };
  modelSel.addEventListener('change', () => {
    commit();
    p.model = modelSel.value;
    const m = cat.projector(p.model)!;
    if (!cat.lensesFor(m).some((l) => l.id === p.lens)) p.lens = cat.lensesFor(m)[Math.floor(cat.lensesFor(m).length / 2)]?.id ?? '';
    shiftToast(lockShift(p));
    update(true);
  });
  const qIn = h('input', { type: 'search', placeholder: 'Procurar marca ou modelo', value: projFilter.q });
  qIn.addEventListener('input', () => { projFilter.q = qIn.value; fill(); });
  const brands = [...new Set(cat.db.projectors.map((x) => x.brand))];
  const brandSel = h('select', {}, h('option', { value: '' }, 'Todas as marcas'), ...brands.map((b) => h('option', { value: b }, b)));
  brandSel.value = projFilter.brand;
  brandSel.addEventListener('change', () => { projFilter.brand = brandSel.value; fill(); });
  const lmSel = h('select', {}, ...[0, 10000, 15000, 20000, 25000, 30000, 40000].map((v) => h('option', { value: v }, v ? `≥ ${big(v)} lm` : 'Qualquer fluxo')));
  lmSel.value = String(projFilter.minLm);
  lmSel.addEventListener('change', () => { projFilter.minLm = +lmSel.value; fill(); });
  const resSel = h('select', {}, ...RES_CLASSES.map(([v, t]) => h('option', { value: v }, t)));
  resSel.value = projFilter.res;
  resSel.addEventListener('change', () => { projFilter.res = resSel.value; fill(); });
  fill();
  box.append(h('div', { class: 'field pfilter' }, h('span', {}, 'Modelo'), qIn, h('div', { class: 'triple' }, brandSel, lmSel, resSel), modelSel, count));
  if (!model) return;
  const lenses = cat.lensesFor(model);
  box = section(root, 'lente', 'Lente e ótica');
  box.append(field('Lente', selectInput(
    lenses.map((l) => { const [a, b] = l.tr[model.trCol]; return { value: l.id, label: `${l.model} — ${a === b ? a : `${a}–${b}`}:1${l.stock !== undefined ? ` · stock ${l.stock}` : ''}` }; }),
    () => p.lens, (v) => { p.lens = v; shiftToast(lockShift(p)); })));
  // Frame de rigging do fabricante: soma o peso e aparece no 3D, no material e no desenho.
  if (model.frame) {
    const f = model.frame;
    const size = `${Math.round(f.w * 1000)} × ${Math.round(f.d * 1000)} × ${Math.round(f.h * 1000)} mm`;
    if (f.integrated) box.append(h('div', { class: 'field' }, h('span', {}, 'Frame de rigging'), h('small', {}, `${f.name} — já incluído no peso e nas medidas do projetor.`)));
    else box.append(h('div', { class: 'field' }, h('span', {}, 'Frame de rigging'),
      checkbox(`${f.name}${f.order ? ` (${f.order})` : ''}`, () => !!frameOf(model, p), (v) => { p.frame = v ? undefined : false; }),
      h('small', { title: f.note ?? '' }, `+ ${n(f.kg, 1)} kg · ${size}`)));
  }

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
    h('label', { class: 'axis' }, h('em', {}, 'V'), numInput(() => p.shiftV, (v) => { p.shiftV = v; shiftToast(lockShift(p)); }, 1, true)),
    h('label', { class: 'axis' }, h('em', {}, 'H'), numInput(() => p.shiftH, (v) => { p.shiftH = v; shiftToast(lockShift(p)); }, 1, true))),
    h('small', {}, sr ? `Gama V ${sr.v[0]}…${sr.v[1]} · H ${sr.h[0]}…${sr.h[1]} · ${unit}` : 'Lente sem lens shift')));
  box.append(field('Foco (m, 0 = automático)', numInput(() => p.focusM ?? 0, (v) => { p.focusM = v > 0 ? v : undefined; }, 0.1),
    'Distância de focagem ao longo do eixo. Automático = centro da imagem. Vê o modo «Foco» na vista 3D.'));

  const surfaces = project.items.filter((i): i is SurfaceItem => i.type === 'surface');
  if (surfaces.length) {
    const target = h('select', {}, ...surfaces.map((s) => h('option', { value: s.id }, s.name)));
    box.append(h('div', { class: 'actions' },
      target,
      h('button', { onclick: () => { const s = surfaces.find((x) => x.id === target.value)!; commit(); p.rot = aimRotation(p, surfaceWorld(s, 0.5, 0.5).p).map((v) => Math.round(v * 100) / 100) as Vec3; p.shiftV = 0; p.shiftH = 0; update(true); } }, 'Apontar'),
      h('button', { onclick: () => {
        const c = autoLens(p, project, cat);
        if (!c) return toast('O eixo do projetor não atinge nenhuma superfície.', true);
        commit(); p.lens = c.lens; p.zoom = c.zoom; shiftToast(lockShift(p)); update(true);
        toast(c.exact ? `Lente ${c.model}, TR ${n(c.tr)}:1 — enche a largura.` : `Nenhuma lente dá o TR necessário; a mais próxima é ${c.model} (${n(c.tr)}:1).`, !c.exact);
      } }, 'Auto-lente')));
  }
  box = section(root, 'posicao', 'Orientação e estado');
  const turnName = ['paisagem', 'retrato (+90°)', 'invertida', 'retrato (−90°)'];
  const orientHint = h('small', {});
  const showOrient = () => {
    const t = contentTurn(p), cr = contentRes(model.res, t);
    orientHint.textContent = `Conteúdo ${cr[0]}×${cr[1]}, ${turnName[t]}. Test patterns, grelhas, overlaps e blend seguem esta orientação.`;
  };
  refreshers.push(showOrient);
  showOrient();
  box.append(h('label', { class: 'field' }, h('span', {}, 'Orientação do conteúdo'),
    selectInput(ORIENT_LABELS.map(([v, t]) => ({ value: String(v), label: t })), () => String(p.orient ?? 'auto'),
      (v) => { p.orient = (v === 'auto' ? 'auto' : +v) as Orient; }), orientHint));
  box.append(h('div', { class: 'actions wrap' },
    h('button', { title: 'Roll a +90° (projetor deitado de lado) e conteúdo em retrato', onclick: () => { commit(); p.rot[2] = 90; p.orient = 'auto'; update(true); } }, 'Retrato +90°'),
    h('button', { title: 'Roll a −90°', onclick: () => { commit(); p.rot[2] = -90; p.orient = 'auto'; update(true); } }, 'Retrato −90°'),
    h('button', { title: 'Roll a 0° (paisagem)', onclick: () => { commit(); p.rot[2] = 0; p.orient = 'auto'; update(true); } }, 'Paisagem')));
  const color = h('input', { type: 'color', value: p.color });
  color.addEventListener('input', () => { p.color = color.value; update(false); });
  box.append(h('div', { class: 'inline' }, field('Cor', color), checkbox('Ligado', () => p.on, (v) => { p.on = v; })));

  box.append(h('div', { class: 'actions wrap' },
    h('button', { title: 'Lens shift a 0 %', onclick: () => { commit(); p.shiftV = 0; p.shiftH = 0; update(true); } }, 'Repor shift'),
    h('button', { title: 'Zoom a meio da gama', onclick: () => { commit(); p.zoom = 0.5; update(true); } }, 'Repor zoom'),
    h('button', { title: 'Zoom, shift, rotação e warp de origem', onclick: () => { commit(); Object.assign(p, { zoom: 0.5, shiftV: 0, shiftH: 0, rot: [0, 0, 0], warp: undefined }); update(true); } }, 'Repor tudo')));
  box.append(h('div', { class: 'actions' },
    h('button', { class: 'primary', onclick: () => openPatterns(p.id) }, 'Test pattern…')));

  warpSection(root, p, model.res);
}

const CORNERS = ['Inferior esquerdo', 'Inferior direito', 'Superior direito', 'Superior esquerdo'];

function warpSection(box: HTMLElement, p: ProjectorItem, res: [number, number]): void {
  const w = () => { if (!p.warp) p.warp = defaultWarp(); return p.warp; };
  const cur = warpOf(p.warp);
  box = section(box, 'imagem', 'Warp / Keystone');
  box.append(h('div', { class: 'inline' },
    checkbox('Ativar correção', () => cur.on, (v) => { w().on = v; }),
    field('Tipo', selectInput([{ value: 'keystone', label: 'Keystone H/V' }, { value: 'corners', label: '4 cantos' }], () => cur.mode, (v) => { w().mode = v as 'keystone' | 'corners'; w().on = true; }))));
  if (cur.mode === 'keystone') {
    box.append(h('div', { class: 'inline' },
      field('Vertical (%)', numInput(() => warpOf(p.warp).kV, (v) => { w().kV = Math.max(-60, Math.min(60, v)); w().on = true; }, 0.5), '+ estreita o topo'),
      field('Horizontal (%)', numInput(() => warpOf(p.warp).kH, (v) => { w().kH = Math.max(-60, Math.min(60, v)); w().on = true; }, 0.5), '+ encurta a direita')));
  } else {
    CORNERS.forEach((nm, i) => box.append(h('div', { class: 'field' }, h('span', {}, `${nm} (% do raster)`), h('div', { class: 'triple two' },
      h('label', { class: 'axis' }, h('em', {}, 'X'), numInput(() => warpOf(p.warp).c[i][0], (v) => { w().c[i][0] = v; w().on = true; }, 0.5)),
      h('label', { class: 'axis' }, h('em', {}, 'Y'), numInput(() => warpOf(p.warp).c[i][1], (v) => { w().c[i][1] = v; w().on = true; }, 0.5))))));
  }
  box.append(h('div', { class: 'actions wrap' },
    h('button', { class: 'primary', title: 'Calcula os 4 cantos para a imagem ficar retangular e direita na superfície', onclick: () => {
      const r = autoKeystone(p, project, cat);
      if (typeof r === 'string') return toast(r, true);
      commit();
      p.warp = { ...warpOf(p.warp), on: true, mode: 'corners', c: r.c };
      update(true);
      toast(`Keystone automático: imagem de ${n(r.width)} × ${n(r.height)} m.`);
    } }, 'Keystone automático'),
    h('button', { onclick: () => { commit(); p.warp = { ...defaultWarp(), mode: warpOf(p.warp).mode }; update(true); } }, 'Repor warp')));
  const stat = h('small', { class: 'note' });
  const show = () => {
    const r = analysis.projectors.find((x) => x.id === p.id)?.warp;
    stat.textContent = !r || !r.on ? `Sem correção: raster completo ${res[0]}×${res[1]}.`
      : !r.ok ? 'Cantos inválidos (cruzados): a correção é ignorada.'
      : `Resolução útil ≈ ${r.w}×${r.h} (${Math.round(r.used * 100)} % do raster). A zona fora da imagem fica preta.`;
  };
  refreshers.push(show);
  show();
  box.append(stat, h('p', { class: 'note' }, 'Como no projetor real, a correção é feita dentro do raster: perde-se resolução e brilho. Sempre que possível corrige com lens shift e posição.'));
}

function surfaceForm(root: HTMLElement, s: SurfaceItem): void {
  if (s.shape === 'mesh') return meshForm(root, s);
  const box = section(root, 'imagem', 'Superfície');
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

function meshForm(box: HTMLElement, s: SurfaceItem): void {
  const m = s.mesh;
  const info = h('p', { class: 'note' });
  const show = () => {
    if (!m) { info.textContent = 'Modelo sem geometria.'; return; }
    const b = meshBounds(m), k = s.scale ?? 1;
    info.textContent = `${m.file} · ${big(m.f.length / 3)} triângulos · ${n((b.max[0] - b.min[0]) * k)} × ${n((b.max[1] - b.min[1]) * k)} × ${n((b.max[2] - b.min[2]) * k)} m`;
  };
  refreshers.push(show);
  show();
  box.append(info);
  box.append(h('div', { class: 'inline' },
    field('Escala', numInput(() => s.scale ?? 1, (v) => { s.scale = Math.max(1e-4, v); }, 0.01, true), '1 = tamanho importado'),
    field('Ganho', numInput(() => s.gain, (v) => { s.gain = Math.max(0.1, v); }, 0.1))));
  box.append(h('div', { class: 'actions wrap' },
    h('button', { title: 'O ficheiro estava em milímetros', onclick: () => { commit(); s.scale = (s.scale ?? 1) / 1000; update(true); } }, 'mm → m'),
    h('button', { title: 'O ficheiro estava em centímetros', onclick: () => { commit(); s.scale = (s.scale ?? 1) / 100; update(true); } }, 'cm → m'),
    h('button', { onclick: () => { commit(); s.scale = (s.scale ?? 1) * 10; update(true); } }, '×10'),
    h('button', { onclick: () => { commit(); s.scale = 1; update(true); } }, 'Repor escala')));
  box.append(h('div', { class: 'actions wrap' },
    h('button', { onclick: () => { importTarget = s.id; $('fileObj').click(); } }, 'Substituir modelo…'),
    h('button', { title: 'A base do modelo fica em y = 0', onclick: () => { commit(); s.pos[1] = 0; update(true); } }, 'Pousar no chão')));
  box.append(h('p', { class: 'note' }, 'O modelo recebe luz pelas duas faces e faz sombra aos outros objetos no modo Luz.'));
}

function ledForm(root: HTMLElement, w: LedWallItem): void {
  let box = section(root, 'cabinet', 'Cabinet e ecrã');
  box.append(field('Painel', selectInput(
    cat.db.led.map((x) => ({ value: x.id, label: `${x.model} — P${x.pitch}, ${x.panel.w}×${x.panel.h} mm`, group: x.brand })),
    () => w.panel, (v) => { w.panel = v; if (!isFlex(cat.led(v))) delete w.halves; })));
  const panel = cat.led(w.panel);
  box.append(h('div', { class: 'inline' },
    field('Colunas', numInput(() => w.cols, (v) => { w.cols = Math.max(1, Math.min(200, Math.round(v))); }, 1)),
    field('Linhas', numInput(() => w.rows, (v) => { w.rows = Math.max(1, Math.min(100, Math.round(v))); }, 1))));
  if (panel && !panel.cornerDeg) {
    // Linhas com cabinets de alturas diferentes (mesma largura, resolução horizontal e pitch).
    const opts = cat.db.led.filter((x) => rowCompatible(panel, x));
    if (opts.length > 1) {
      const nRows = Math.max(1, Math.round(w.rows));
      const list = h('div', { class: 'rowlist' });
      for (let i = nRows - 1; i >= 0; i--)
        list.append(field(`Linha ${i + 1}${i === 0 ? ' · em baixo' : i === nRows - 1 ? ' · em cima' : ''}`, selectInput(
          opts.map((x) => ({ value: x.id, label: `${x.model} — ${x.panel.w}×${x.panel.h} mm` })),
          () => w.rowPanels?.[i] ?? w.panel, (v) => { setRowPanel(w, i, v); })));
      box.append(h('details', { class: 'rows', open: w.rowPanels ? true : undefined }, h('summary', {}, 'Linhas com cabinets diferentes'), list,
        h('div', { class: 'actions wrap' }, h('button', { onclick: () => { commit(); delete w.rowPanels; update(true); } }, 'Todas iguais ao cabinet do ledwall')),
        ...(w.source && w.rowPanels ? [h('p', { class: 'note' }, 'Este ledwall veio do LED Project: os totais, a lista de material e a cablagem contam pelo ecrã de origem. Aqui as linhas só mudam o 3D, o desenho e a estrutura.')] : []),
        ...rowIssues(w, cat).map((x) => h('p', { class: 'note warn' }, x))));
    }
  }
  box = section(root, 'curvatura', 'Curvatura e brilho');
  const flexOn = !!panel && isFlex(panel) && !!w.halves;
  const byJoint = w.curveMode === 'joint' && !panel?.cornerDeg && !flexOn;
  box.append(h('div', { class: 'inline' },
    flexOn ? null : field('Curva (°/junta)', numInput(() => w.curveDeg, (v) => { w.curveDeg = v; }, 0.5), panel?.curve ? `${panel.curve.min}…${panel.curve.max}` : 'sem dados'),
    field('Brilho (%)', numInput(() => w.brightnessPct, (v) => { w.brightnessPct = Math.max(0, Math.min(100, v)); }, 5))));
  if (panel && isFlex(panel)) flexSection(box, w, panel);
  if (!panel?.cornerDeg && !flexOn) {
    box.append(field('Modo da curva', selectInput(
      [{ value: 'fixed', label: 'Mesmo ângulo em todas as juntas' }, { value: 'joint', label: 'Um ângulo por junta' }],
      () => w.curveMode ?? 'fixed', (v) => { w.curveMode = v === 'joint' ? 'joint' : undefined; })));
    if (byJoint) {
      box.append(checkbox('Simetria: a metade direita espelha a esquerda', () => !!w.mirror, (v) => { w.mirror = v || undefined; }));
      const nJ = editableJoints(w.cols, !!w.mirror), angles = jointAngles(w);
      const jointNote = h('p', { class: 'note' });
      const showNote = (): void => {
        const a = jointAngles(w);
        jointNote.textContent = `${a.length} juntas, da esquerda para a direita. Positivo = côncavo para o público. Total ${n(a.reduce((x, y) => x + Math.abs(y), 0), 1)}° (soma dos ângulos em valor absoluto).`;
      };
      box.append(h('div', { class: 'joints' }, ...Array.from({ length: nJ }, (_, k) =>
        h('label', { class: 'axis' }, h('em', {}, `J${String(k + 1).padStart(2, '0')}`),
          numInput(() => jointAngles(w)[k] ?? 0, (v) => { setJoint(w, k, v); showNote(); }, 0.5)))));
      box.append(h('div', { class: 'actions wrap' },
        h('button', { title: 'Põe todas as juntas no ângulo de «Curva (°/junta)»', onclick: () => { commit(); w.joints = angles.map(() => w.curveDeg); update(true); } }, 'Aplicar a Curva a todas'),
        h('button', { onclick: () => { commit(); w.joints = angles.map(() => 0); update(true); } }, 'Zerar juntas')));
      showNote();
      box.append(jointNote);
    }
  } else if (w.curveMode === 'joint')
    box.append(h('p', { class: 'note' }, 'Cabinets de canto usam sempre o mesmo ângulo (a curvatura por junta não se aplica).'));
  if (panel?.cornerDeg)
    box.append(checkbox(`Canto de ${panel.cornerDeg}° com o LED por dentro (côncavo)`, () => !!w.cornerIn, (v) => { w.cornerIn = v || undefined; }),
      h('p', { class: 'note' }, `Cada coluna é um arco de ${panel.cornerDeg}° com ${panel.panel.w} mm na face (${panel.res[0]} × ${panel.res[1]} px). Por omissão o LED fica por fora (canto convexo).`));
  if (panel) {
    // Tamanho pretendido em metros → painéis (arredonda ao painel mais próximo, mínimo 1).
    const pw = panel.panel.w / 1000, ph = panel.panel.h / 1000;
    const wm = h('input', { type: 'number', step: 0.1, min: 0, value: n(w.cols * pw, 2) });
    const hm = h('input', { type: 'number', step: 0.1, min: 0, value: n(w.rows * ph, 2) });
    const out = h('small', {});
    const calc = () => {
      const c = Math.max(1, Math.round(+wm.value / pw || 1)), r = Math.max(1, Math.round(+hm.value / ph || 1));
      out.textContent = `${c} × ${r} painéis = ${n(c * pw, 2)} × ${n(r * ph, 2)} m · ${c * panel.res[0]} × ${r * panel.res[1]} px · ${n(c * r * panel.kg, 0)} kg`;
      return [c, r];
    };
    wm.addEventListener('input', calc); hm.addEventListener('input', calc); calc();
    box.append(h('div', { class: 'field' }, h('span', {}, 'Tamanho pretendido (m)'),
      h('div', { class: 'triple two' }, h('label', { class: 'axis' }, h('em', {}, 'L'), wm), h('label', { class: 'axis' }, h('em', {}, 'A'), hm)),
      out,
      h('div', { class: 'actions' }, h('button', { onclick: () => { const [c, r] = calc(); commit(); w.cols = c; w.rows = r; update(true); } }, 'Aplicar painéis'))));
  }
  box.append(h('div', { class: 'actions' }, h('button', { onclick: () => { if (!panel) return; commit(); w.pos[1] = wallHeightM(w, cat) / 2; update(true); } }, 'Pousar no chão')));
  rigSection(root, w);
  box = section(root, 'imagem', 'Pixel map e vistas');
  if (panel?.note) box.append(h('p', { class: 'note' }, panel.note));
  box.append(h('div', { class: 'actions wrap' },
    h('button', { class: 'primary', onclick: () => openLedPatterns(w.id) }, 'Pixel map / test pattern…'),
    h('button', { title: 'Cotas em metros e píxeis, altura ao chão, numeração e o painel por baixo do rato', onclick: () => openLedFront(w, cat, analysis) }, 'Vista de frente 2D…'),));
}

/** T-Rent Flex: cada cabinet dobra em duas metades de 250 mm; escolhe-se o ângulo de fábrica de cada metade (côncavo ou convexo). */
function flexSection(box: HTMLElement, w: LedWallItem, panel: DbLed): void {
  const steps = panel.halfSteps ?? [];
  const opts = halfOptions(steps);
  const fmtA = (a: number): string => String(Math.abs(a)).replace('.', ',');
  const label = (a: number): string => (a === 0 ? '0° · reto' : a > 0 ? `${fmtA(a)}° côncavo` : `${fmtA(a)}° convexo`);
  if (!w.halves) {
    box.append(h('div', { class: 'actions wrap' }, h('button', {
      class: 'primary',
      title: 'Cada cabinet do T-Rent Flex dobra em duas metades de 250 mm com ângulos de fábrica: 0, 5, 10, 15 ou 22,5°, côncavo ou convexo.',
      onclick: () => { commit(); w.halves = halvesFromLegacy(w, panel); w.curveMode = undefined; w.joints = undefined; update(true); },
    }, 'Escolher o ângulo de cada metade')));
    return;
  }
  const cols = Math.max(1, Math.round(w.cols));
  const sel = (get: () => number, set: (v: number) => void, disabled = false): HTMLSelectElement => {
    const el = selectInput(
      [...opts, ...(opts.includes(get()) ? [] : [get()])].map((a) => ({ value: String(a), label: opts.includes(a) ? label(a) : `${String(a).replace('.', ',')}° · fora dos degraus` })),
      () => String(get()), (v) => set(parseFloat(v)));
    el.disabled = disabled;
    return el;
  };
  box.append(field('Todas as metades', selectInput(
    [{ value: '', label: 'Escolher para pôr em todas…' }, ...opts.map((a) => ({ value: String(a), label: label(a) }))],
    () => '', (v) => { if (v !== '') w.halves = Array.from({ length: cols * 2 }, () => parseFloat(v)); }),
    'Cada metade tem 250 mm; o ângulo do cabinet é a soma das duas (máx. 45°).'));
  box.append(checkbox('Simetria: a metade direita espelha a esquerda', () => !!w.mirror, (v) => { w.mirror = v || undefined; }));
  const own = w.halves, shown = flexAngles(w, panel) ?? own;
  const summary = h('p', { class: 'note' });
  const showSummary = (): void => {
    const a = flexAngles(w, panel) ?? [];
    const tot = flexCabinetTotals(a);
    summary.textContent = `${cols} cabinets · ${a.length} metades, da esquerda para a direita. Soma por cabinet: ${tot.map((t) => `${String(Math.round(t * 10) / 10).replace('.', ',')}°`).join(' · ')}. Total ${String(Math.round(a.reduce((x, y) => x + Math.abs(y), 0) * 10) / 10).replace('.', ',')}° (em valor absoluto).`;
  };
  box.append(h('div', { class: 'flexrows' }, ...Array.from({ length: cols }, (_, c) =>
    h('div', { class: 'flexrow' }, h('em', {}, `C${String(c + 1).padStart(2, '0')}`),
      ...[0, 1].map((k) => {
        const slot = 2 * c + k;
        return sel(() => (flexAngles(w, panel) ?? shown)[slot] ?? 0, (v) => { setHalf(w, slot, v); }, !!w.mirror && slot >= cols);
      })))));
  showSummary();
  box.append(summary);
  box.append(h('div', { class: 'actions wrap' }, h('button', {
    title: 'Volta ao ângulo único por junta (modelo anterior)',
    onclick: () => { commit(); delete w.halves; update(true); },
  }, 'Voltar ao ângulo por junta')));
}

/** Estrutura da parede: suspensa (fly bars, fixação, motores) ou no chão (base plates, stacks, lastro). */
function rigSection(root: HTMLElement, w: LedWallItem): void {
  const rig = () => { if (!w.rig) w.rig = {}; return w.rig as Partial<LedRig>; };
  const cur = rigOf(w);
  const panel = cat.led(w.panel);
  const box = section(root, 'estrutura', 'Estrutura');
  const sel = <T extends string | number>(label: string, opts: [T, string][], get: () => T, set: (v: T) => void) =>
    field(label, selectInput(opts.map(([v, t]) => ({ value: String(v), label: t })), () => String(get()), (v) => set((typeof get() === 'number' ? +v : v) as T)));
  box.append(sel('Montagem', [['none', 'Sem estrutura'], ['flown', 'Suspensa (fly bars)'], ['stack', 'No chão (ground stack)']], () => cur.mode, (v) => { rig().mode = v; if (v !== 'stack' && (cur.system === 'pillars' || cur.system === 'deck')) rig().system = 'auto'; }));
  const num = (label: string, get: () => number, set: (v: number) => void, step: number, hint?: string) => field(label, numInput(get, set, step, true), hint);
  // Sistema do fabricante (Traulux Spider no chão; Prolights OX no chão e suspensa) ou genérico.
  const maker = isOx(panel) ? `Prolights OXHGB / OXCJB / OXBS (do fabricante)` : isSpider(panel) ? `${panel!.brand} Spider (do fabricante)` : '';
  if (cur.mode === 'flown' && maker)
    box.append(sel('Sistema', [['auto', maker], ['generic', 'Genérico (fly bars)']], () => cur.system === 'generic' ? 'generic' : 'auto', (v) => { rig().system = v as LedRig['system']; }));
  // No chão: «Suporte traseiro» — o do fabricante (quando há), pilares de truss, estrado ou escoras simples.
  if (cur.mode === 'stack') {
    const opts: [string, string][] = maker
      ? [['auto', maker], ['generic', 'Escoras simples (genérico)'], ['pillars', 'Pilares de truss'], ['deck', 'Estrado']]
      : [['auto', 'Escoras simples (genérico)'], ['pillars', 'Pilares de truss'], ['deck', 'Estrado']];
    box.append(sel('Suporte traseiro', opts, () => (!maker && cur.system === 'generic' ? 'auto' : cur.system), (v) => { rig().system = v as LedRig['system']; }));
  }
  const H = panel ? wallHeightM(w, cat) : 0;
  if (cur.mode === 'flown') {
    // Truss soltas e vigas das estruturas (as pernas não servem para pendurar).
    const trusses = allTrusses(project).filter((t) => !t.id.includes(':perna'));
    if (usesOx(cur, panel)) box.append(h('p', { class: 'note' }, 'Fly bars Prolights OXHGB02 (2 colunas) e OXHGB01 (1 coluna, e nos ledwalls curvos): um olhal por coluna.'));
    if (usesSpiderFly(cur, panel)) box.append(h('p', { class: 'note' }, 'Traulux: a barra de 500 mm do Spider em cima de cada coluna, com o conector para manilha, estropo, cabo de aço ou clamp de motor.'));
    box.append(h('div', { class: 'inline' },
      usesOx(cur, panel) || usesSpiderFly(cur, panel) ? null : sel('Fly bar', [[1, '1 m (2 painéis)'], [0.5, '0,5 m (1 painel)']], () => cur.barM, (v) => { rig().barM = v as LedRig['barM']; }),
      sel('Fixação', [['clamp', 'Clamp de truss / motor'], ['adapter', 'Adaptador do fabricante'], ['eyebolt', 'Olhal + manilha + estropo'], ['wire', 'Manilha + cabo de aço']], () => cur.attach, (v) => { rig().attach = v as LedRig['attach']; })));
    box.append(h('div', { class: 'inline' },
      sel('Pendurada em', [['', 'Pontos livres (um motor cada)'], ...trusses.map((t) => [t.id, t.name] as [string, string])], () => cur.truss, (v) => { rig().truss = v; }),
      sel('Motores', [[250, '250 kg'], [500, '500 kg'], [1000, '1000 kg'], [2000, '2000 kg']], () => cur.motorWLL, (v) => { rig().motorWLL = v as LedRig['motorWLL']; })));
    box.append(h('div', { class: 'inline' },
      num('N.º de motores (0 = auto)', () => cur.motors, (v) => { rig().motors = Math.max(0, Math.round(v)); }, 1),
      panel?.maxHang ? field('Máx. suspensos', h('input', { type: 'text', value: `${panel.maxHang} (base de dados)`, disabled: true }))
        : num('Máx. suspensos (manual)', () => cur.maxHang, (v) => { rig().maxHang = Math.max(0, Math.round(v)); }, 1, '0 = desconhecido')));
  } else if (cur.mode === 'stack') {
    if (usesOx(cur, panel)) {
      box.append(h('p', { class: 'note' }, `Prolights: ground bars OXHGB por baixo da 1.ª linha (a ${Math.round(OX_BASE_H * 1000)} mm do chão); em cada apoio, OXCJB de 1 m no chão, quadros OXBS21/41 e um ligador OXBSC por linha — medidas dos desenhos do fabricante.`));
    } else if (usesPillars(cur)) {
      box.append(h('p', { class: 'note' }, `Pilares de truss atrás do ledwall, um a cada ${n(cur.supportM, 1)} m (nas pontas e onde fica a coluna escolhida), com braços Ø50 de ${n(cur.armM, 2)} m até às costas e bumper no chão. Seguem a curva do ledwall.`),
        h('div', { class: 'inline' },
          sel('Truss do pilar', TRUSS_TYPES.map((t) => [t.id, `${t.brand} ${t.model}`] as [string, string]), () => cur.pillarTruss, (v) => { rig().pillarTruss = v; }),
          num('Distância ao ledwall (m)', () => cur.armM, (v) => { rig().armM = Math.max(0.3, v); }, 0.1, 'Das costas do cabinet ao eixo do pilar')),
        checkbox('Bumper (tubo no chão entre os pilares)', () => cur.bumper, (v) => { rig().bumper = v; }));
    } else if (usesDeck(cur)) {
      const pd = panel ? panel.panel.d / 1000 : 0, found = panel ? deckBelow(project, w, H, pd, 5) : null;
      box.append(h('p', { class: 'note' }, found
        ? `Escoras Ø50 atrás do ledwall, com diagonal ao tampo do estrado «${found.stage.name}» (tampo a ${n(found.topY, 2)} m). Sem lastro: o estrado faz de contrapeso.`
        : 'Sem estrado por baixo do ledwall: põe um estrado (Estrado Prolyte) por baixo e pousa o ledwall nele.'));
      if (found && Math.abs(w.pos[1] - (found.topY + H / 2)) > 0.005)
        box.append(h('div', { class: 'actions' }, h('button', { title: 'Põe a 1.ª linha no tampo do estrado', onclick: () => { commit(); w.pos[1] = found.topY + H / 2; update(true); } }, `Pousar no estrado (${n(found.topY, 2)} m)`)));
    } else if (usesSpider(cur, panel))
      box.append(h('p', { class: 'note' }, `Spider: base de chão (1.ª linha a ${Math.round(SPIDER.baseH * 100)} cm do chão), em cada stack (a cada ${n(cur.supportM, 1)} m) um pé traseiro de ${Math.round(SPIDER.legLen * 1000)} mm com torre em escada Ø50, braços por linha e pesos; travamento entre stacks — medidas dos desenhos CAD da Traulux.`));
    else box.append(h('div', { class: 'inline' },
      sel('Base plate', [[1, '1 m'], [0.5, '0,5 m']], () => cur.baseM, (v) => { rig().baseM = v as LedRig['baseM']; }),
      num('Stack para trás (m)', () => cur.stackM, (v) => { rig().stackM = Math.max(0.3, v); }, 0.25)));
    if (usesOx(cur, panel) || usesSpider(cur, panel) || usesPillars(cur) || usesDeck(cur))
      box.append(sel(usesPillars(cur) ? 'Pilares a cada' : usesDeck(cur) ? 'Escoras a cada' : 'Stacks (pé + estrutura + pesos) a cada', [[1, '1 m'], [1.5, '1,5 m (plataforma OXGBMP)'], [2, '2 m (regra)'], [2.5, '2,5 m'], [3, '3 m']], () => cur.supportM, (v) => { rig().supportM = v; }));
    const discs = usesDiscs(cur, panel);
    if (!usesDeck(cur)) box.append(h('div', { class: 'inline' },
      sel('Lastro', [['auto', 'Automático'], ['discs', 'Discos de 10 kg'], ['kg', 'Valor em kg']], () => cur.ballastMode, (v) => { rig().ballastMode = v as LedRig['ballastMode']; }),
      discs ? num(`Discos por pé (0 = regra: ${discRule(H)})`, () => cur.discs, (v) => { rig().discs = Math.max(0, Math.round(v)); }, 1, `Ferro ${DISC.kg} kg Ø${Math.round(DISC.d * 1000)}; regra da casa: 1 m de ledwall = 2 discos, 2 m = 3, 3 m = 4…`)
        : num(usesSpider(cur, panel) || usesOx(cur, panel) ? 'Lastro por pé (kg)' : 'Lastro por stack (kg)', () => cur.ballastKg, (v) => { rig().ballastKg = Math.max(0, v); }, 10)));
    box.append(h('div', { class: 'inline' },
      num('Carga horizontal (kg/m²)', () => cur.hLoadKgM2, (v) => { rig().hLoadKgM2 = Math.max(0, v); }, 1, 'Interior ~10; exterior: valor de vento do engenheiro'),
      panel?.maxStack ? field('Máx. empilhados', h('input', { type: 'text', value: `${panel.maxStack} (base de dados)`, disabled: true }))
        : num('Máx. empilhados (manual)', () => cur.maxStack, (v) => { rig().maxStack = Math.max(0, Math.round(v)); }, 1, '0 = desconhecido')));
  }
  const r = analysis.rigs.find((x) => x.id === w.id);
  if (!r || cur.mode === 'none') return;
  box.append(h('div', { class: `verdict v-${r.verdict}` }, VERDICT_LABEL[r.verdict]));
  const rows: [string, string][] = [['Peso do LED', `${big(r.ledKg)} kg (${n(r.columnKg, 1)} kg por coluna)`], ['Ferragens', `${n(r.hardwareKg, 1)} kg`]];
  if (r.mode === 'flown') rows.push(['Pontos de suspensão', `${r.points} × ${n(r.pointKg, 1)} kg (WLL ${r.pointWLL} kg)`],
    ['Motores', `${r.motors} × ~${n(r.motorKg, 0)} kg com × 1,2${r.trussName ? ` · na ${r.trussName}` : ''}`]);
  else if (r.system === 'pillars') rows.push(['Pilares', `${r.stacks} × truss de ${n(r.towerTop, 2)} m (a cada ${n(r.spanM, 2)} m, ${n(cur.armM, 2)} m atrás do ledwall)`],
    ['Lastro', `${big(r.ballastKg)} kg${r.discs ? ` (${r.discs} discos de 10 kg + suporte por pilar)` : ''} · mínimo ${r.ballastNeedKg} kg por pilar`],
    ['Derrube (× 1,5)', `${n(r.overturnKgm, 0)} kg·m contra ${n(r.restoreKgm, 0)} kg·m`],
    ['Carga por pé · no chão', `${n(r.footKg, 0)} kg · ${n(r.floorKgM2, 0)} kg/m²`]);
  else if (r.system === 'deck') rows.push(['Escoras', `${r.stacks} escoras Ø50 com diagonal ao tampo (a cada ${n(r.spanM, 2)} m)`],
    ['Derrube (× 1,5)', `${n(r.overturnKgm, 0)} kg·m contra ${n(r.restoreKgm, 0)} kg·m`],
    ['Carga no estrado', `${n(r.floorKgM2, 0)} kg/m²`]);
  else if (r.system === 'ox') rows.push(['Barras · apoios', `${r.bases} OXHGB · ${r.stacks} apoios OXCJB (a ${n(r.spanM, 2)} m) · quadros ${r.frames.map((f) => `OXBS${f}`).join(' + ')} (topo a ${n(r.towerTop, 2)} m)`],
    ['Lastro', `${big(r.ballastKg)} kg${r.discs ? ` (${r.discs} discos de 10 kg + suporte por apoio)` : ''} · mínimo ${r.ballastNeedKg} kg por apoio`],
    ['Derrube (× 1,5)', `${n(r.overturnKgm, 0)} kg·m contra ${n(r.restoreKgm, 0)} kg·m`],
    ['Carga por pé · no chão', `${n(r.footKg, 0)} kg · ${n(r.floorKgM2, 0)} kg/m²`]);
  else if (r.system === 'spider') rows.push(['Pés · torres', `${r.stacks} pés de ${n(SPIDER.legLen, 2)} m · ${r.modules} módulo(s) de torre por coluna (topo a ${n(r.towerTop, 2)} m)`],
    ['Lastro', `${big(r.ballastKg)} kg${r.discs ? ` (${r.discs} discos de 10 kg + suporte por pé)` : ''} · mínimo ${r.ballastNeedKg} kg por pé`],
    ['Derrube (× 1,5)', `${n(r.overturnKgm, 0)} kg·m contra ${n(r.restoreKgm, 0)} kg·m`],
    ['Carga por apoio · no chão', `${n(r.footKg, 0)} kg · ${n(r.floorKgM2, 0)} kg/m²`]);
  else rows.push(['Base plates · stacks', `${r.bases} · ${r.stacks} (troço ${n(r.spanM, 2)} m)`],
    ['Lastro', `${big(r.ballastKg)} kg${r.discs ? ` (${r.discs} discos de 10 kg + suporte por stack)` : ''} · mínimo ${r.ballastNeedKg} kg por stack`],
    ['Derrube (× 1,5)', `${n(r.overturnKgm, 0)} kg·m contra ${n(r.restoreKgm, 0)} kg·m`],
    ['Carga por pé · no chão', `${n(r.footKg, 0)} kg · ${n(r.floorKgM2, 0)} kg/m²`]);
  box.append(kv(rows));
  for (const p of r.problems) box.append(h('p', { class: 'warning' }, p));
  for (const x of r.warnings) box.append(h('p', { class: 'note' }, x));
  if ((r.system === 'spider' || r.system === 'ox') && panel) {
    const baseH = r.system === 'ox' ? OX_BASE_H : SPIDER.baseH, y = baseH + H / 2;
    if (Math.abs(w.pos[1] - y) > 0.005)
      box.append(h('div', { class: 'actions' }, h('button', { title: 'Põe a 1.ª linha em cima da base / ground bar do fabricante', onclick: () => { commit(); w.pos[1] = y; update(true); } }, `Pousar na base (${Math.round(baseH * 1000)} mm)`)));
  }
  const perFoot = r.stacks ? r.ballastKg / r.stacks : 0;
  if (r.mode === 'stack' && r.ballastNeedKg > perFoot + 1e-6) {
    const nd = Math.ceil(Math.max(0, r.ballastNeedKg - 3) / DISC.kg);
    box.append(h('div', { class: 'actions' }, r.discs
      ? h('button', { onclick: () => { commit(); rig().discs = nd; update(true); } }, `Pôr ${nd} discos por ${r.system === 'pillars' ? 'pilar' : 'pé'}`)
      : h('button', { onclick: () => { commit(); rig().ballastKg = Math.ceil(r.ballastNeedKg / 10) * 10; update(true); } }, `Pôr ${Math.ceil(r.ballastNeedKg / 10) * 10} kg por stack`)));
  }
  box.append(h('p', { class: 'note' }, RIG_NOTE));
}

/** Sala / pavilhão: medidas das paredes, chão e teto (referência na vista 3D e nos desenhos). */
function venueSection(box: HTMLElement): void {
  box.append(h('h3', { class: 'sub' }, 'Sala / pavilhão'));
  const v = project.venue;
  if (!v) {
    box.append(h('p', { class: 'note' }, 'Desenha as paredes, o chão e o teto do local com as medidas reais, para veres o palco, o LED e os projetores lá dentro.'),
      h('div', { class: 'actions' }, h('button', { onclick: () => { commit(); project.venue = defaultVenue(); update(true); } }, '+ Sala / pavilhão')));
    return;
  }
  const num = (label: string, get: () => number, set: (x: number) => void, step = 0.5) => field(label, numInput(get, set, step));
  box.append(checkbox('Mostrar a sala', () => v.on, (x) => { v.on = x; }),
    checkbox('Recebe projeção (chão, paredes e teto entram no cálculo de luz)', () => v.receive !== false, (x) => { v.receive = x; }));
  box.append(h('div', { class: 'inline' },
    num('Largura X (m)', () => v.w, (x) => { v.w = Math.max(1, x); }),
    num('Comprimento Z (m)', () => v.d, (x) => { v.d = Math.max(1, x); }),
    num('Pé-direito (m)', () => v.h, (x) => { v.h = Math.max(1, x); })));
  box.append(h('div', { class: 'inline' },
    num('Centro X (m)', () => v.x, (x) => { v.x = x; }), num('Centro Z (m)', () => v.z, (x) => { v.z = x; })));
  box.append(h('div', { class: 'actions wrap' },
    checkbox('Fundo', () => v.walls.back, (x) => { v.walls.back = x; }), checkbox('Frente', () => v.walls.front, (x) => { v.walls.front = x; }),
    checkbox('Esquerda', () => v.walls.left, (x) => { v.walls.left = x; }), checkbox('Direita', () => v.walls.right, (x) => { v.walls.right = x; }),
    checkbox('Teto', () => v.ceiling, (x) => { v.ceiling = x; })));
  box.append(h('p', { class: 'note' }, `${n(v.w * v.d, 0)} m² · ${n(v.w * v.d * v.h, 0)} m³. Com «Recebe projeção», cada parede, o chão e o teto aparecem nos resultados de luz e no PDF.`),
    h('div', { class: 'actions' }, h('button', { onclick: () => { commit(); delete project.venue; update(true); } }, 'Remover a sala')));
}

function renderProjectForm(box: HTMLElement): void {
  $('formTitle').textContent = 'Projeto';
  const m = project.meta;
  const t = (label: string, key: keyof typeof m) => field(label, textInput(() => m[key], (v) => { m[key] = v; }));
  box.append(t('Nome do projeto', 'name'), h('div', { class: 'inline' }, t('Cliente', 'client'), t('Local', 'venue')),
    h('div', { class: 'inline' }, t('Desenhou', 'author'), t('Revisão', 'revision')), t('Data', 'date'), t('Notas (vão para o PDF)', 'notes'),
    h('div', { class: 'inline' },
      field('Tensão (V)', numInput(() => project.settings.mainsVoltage, (v) => { project.settings.mainsVoltage = Math.max(1, v); }, 1)),
      field('Fator de potência (cos φ)', numInput(() => powerFactor(project.settings), (v) => { project.settings.powerFactor = Math.min(1, Math.max(0.1, v)); }, 0.01), 'corrente = W ÷ (V · cos φ)')),
    h('div', { class: 'inline' }, field('Luz ambiente (lux)', numInput(() => project.settings.ambientLux, (v) => { project.settings.ambientLux = Math.max(0, v); }, 1))),
    checkbox('Queda de luz nas bordas da lente (vinheta)', () => project.settings.vignette !== false, (v) => { project.settings.vignette = v ? undefined : false; }));
  venueSection(box);
  if (project.items.some((i) => i.type === 'projector'))
    box.append(h('div', { class: 'actions' }, h('button', { onclick: () => openPatterns(null) }, 'Test patterns de todos os projetores…')));
  if (project.items.some((i) => i.type === 'ledwall'))
    box.append(h('div', { class: 'actions' }, h('button', { onclick: () => openLedPatterns(null) }, 'Pixel maps dos ledwalls…'),
      h('button', { onclick: () => openLedCanvas() }, 'Canvas LED / Resolume…')));
  if (project.items.length)
    box.append(h('h3', { class: 'sub' }, 'Exportar para media servers'), h('div', { class: 'actions wrap' },
      ...(['plan', 'front', 'side'] as const).map((kind) => h('button', { title: `${VIEW_TITLES[kind]} em DXF (metros, uma camada por tipo de objeto) — AutoCAD, Vectorworks, Capture…`, onclick: () => download(`${fileName()}_${kind === 'plan' ? 'planta' : kind === 'front' ? 'alcado' : 'corte'}.dxf`, viewDxf(buildView(project, analysis, cat, kind)), 'application/dxf') }, `${kind === 'plan' ? 'Planta' : kind === 'front' ? 'Alçado' : 'Corte'} (DXF)`)),
      h('button', { title: 'Superfícies e ledwalls em OBJ (metros, Y para cima), com UV — disguise, PIXERA, WATCHOUT…', onclick: () => download(`${fileName()}_cena.obj`, sceneObj(project, cat), 'model/obj') }, 'Cena 3D (OBJ)'),
      project.items.some((i) => i.type === 'projector') ? h('button', { title: 'Posição, rotação, lente, throw ratio, shift e imagem de cada projetor', onclick: () => download(`${fileName()}_projetores.csv`, projectorsCsv(project, cat, analysis), 'text/csv') }, 'Projetores (CSV)') : null,
      project.items.some((i) => i.type === 'projector') ? h('button', { title: 'MPCDI v2 (2D Media): warp e blend de cada projetor — WATCHOUT 7 e outros', onclick: () => exportMpcdi() }, 'WATCHOUT (MPCDI)') : null,
      project.items.some((i) => i.type === 'projector') ? h('button', { title: 'Advanced Output do Resolume Arena 7: um ecrã por projetor, com a slice e o warper', onclick: () => exportResolumeProj() }, 'Resolume (projeção)') : null,
      project.items.some((i) => i.type === 'projector') && host?.pixeraCall ? h('button', { title: 'Envia posição, rotação, throw ratio, shift e resolução para o PIXERA pela rede', onclick: () => openPixera() }, 'PIXERA ao vivo…') : null));
  const ms = project.measures ?? [];
  box.append(h('h3', { class: 'sub' }, `Medidas da régua (${ms.length})`));
  if (!ms.length) box.append(h('p', { class: 'note' }, 'Usa a Régua (R) na barra de cima para medir entre dois pontos.'));
  ms.forEach((m, i) => {
    const d = Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1], m.b[2] - m.a[2]);
    box.append(h('div', { class: 'mrow' }, h('span', {}, `${i + 1}.`), h('b', {}, fmtLen(d, sys.settings.units)),
      h('small', {}, `ΔX ${fmtLen(Math.abs(m.b[0] - m.a[0]), sys.settings.units)} · ΔY ${fmtLen(Math.abs(m.b[1] - m.a[1]), sys.settings.units)} · ΔZ ${fmtLen(Math.abs(m.b[2] - m.a[2]), sys.settings.units)}`),
      h('button', { class: 'mini', title: 'Apagar', onclick: () => { commit(); project.measures = ms.filter((x) => x.id !== m.id); update(true); } }, '×')));
  });
  if (ms.length) box.append(h('div', { class: 'actions' }, h('button', { onclick: () => { commit(); project.measures = []; update(true); } }, 'Apagar todas')));
}

// ── Truss, arrays e ajuste automático ─────────────────────────────────────
function stageForm(box: HTMLElement, st: StageItem): void {
  box.append(field('Deck', selectInput(DECKS.map((x) => ({ value: x.id, label: `${x.line} ${x.w}×${x.d} m — ${x.load} kg/m²${x.official ? '' : ' (estimado)'}`, group: 'Prolyte StageDex' })),
    () => st.deck, (v) => { st.deck = v; if (st.noLegs) st.pos[1] = stageSize(st).deck.t; })));
  box.append(h('div', { class: 'inline' },
    field('Decks em largura', numInput(() => st.cols, (v) => { st.cols = Math.max(1, Math.round(v)); }, 1)),
    field('Decks em fundo', numInput(() => st.rows, (v) => { st.rows = Math.max(1, Math.round(v)); }, 1))));
  box.append(checkbox('Sem pés (decks assentes no chão)', () => !!st.noLegs, (v) => { st.noLegs = v || undefined; st.pos[1] = v ? stageSize(st).deck.t : 0.6; }));
  if (!st.noLegs) box.append(field('Altura do palco (m)', numInput(() => st.pos[1], (v) => { st.pos[1] = Math.max(0, v); }, 0.1), 'Tampo do deck acima do chão; pés de 20 a 100 cm'));
  else box.append(h('small', { class: 'note' }, `Tampo a ${Math.round(stageSize(st).deck.t * 100)} cm do chão (altura do deck), sem pés na lista de material.`));
  // Revestimento: madeira à vista ou alcatifa de uma cor.
  const known = CARPETS.some((c) => c.color === st.carpet);
  box.append(field('Tampo', selectInput([{ value: '', label: 'Madeira à vista' }, ...CARPETS.map((c) => ({ value: c.color, label: `Alcatifa ${c.name}` })), { value: 'custom', label: 'Alcatifa de outra cor…' }],
    () => (!st.carpet ? '' : known ? st.carpet : 'custom'), (v) => { st.carpet = v === '' ? undefined : v === 'custom' ? (st.carpet && !known ? st.carpet : '#7a3b8f') : v; })));
  if (st.carpet && !known) {
    const col = h('input', { type: 'color', value: st.carpet }) as HTMLInputElement;
    col.addEventListener('change', () => { commit(); st.carpet = col.value; update(true); });
    box.append(field('Cor da alcatifa', col));
  }
  const r = (st.rails ??= {});
  box.append(h('div', { class: 'field' }, h('label', {}, 'Guarda-corpos EasyRail'), h('div', { class: 'actions wrap' },
    ...(['front', 'back', 'left', 'right'] as const).map((k) => checkbox({ front: 'Frente', back: 'Trás', left: 'Esquerda', right: 'Direita' }[k], () => !!r[k], (v) => { r[k] = v; })))));
  box.append(field('Escada', selectInput([['none', 'Sem escada'], ['front', 'À frente'], ['back', 'Atrás'], ['left', 'À esquerda'], ['right', 'À direita']].map(([value, label]) => ({ value, label })),
    () => st.stairs ?? 'none', (v) => { st.stairs = v as StageItem['stairs']; })));
  if (st.stairs && st.stairs !== 'none') {
    const cfg = (st.stair ??= {}), lay = stairLayout(st);
    box.append(field('Tipo de escada', selectInput([{ value: 'module', label: 'Módulos de escada (1 m × 20 cm), empilhados' }, { value: 'deck', label: 'Estrados em degraus (decks com pés)' }],
      () => cfg.kind ?? 'module', (v) => { cfg.kind = v as 'module' | 'deck'; cfg.width = undefined; })));
    if (cfg.kind === 'deck')
      box.append(h('div', { class: 'inline' },
        field('Deck dos degraus', selectInput(DECKS.map((x) => ({ value: x.id, label: `${x.line} ${x.w}×${x.d} m` })), () => cfg.deck ?? 'topline-10x5', (v) => { cfg.deck = v; cfg.width = undefined; })),
        field('Altura do degrau', selectInput([0.2, 0.3, 0.4].map((r) => ({ value: String(r), label: `${r * 100} cm` })), () => String(cfg.rise ?? 0.2), (v) => { cfg.rise = +v; }))));
    else
      box.append(field('Profundidade do degrau', selectInput([0.2, 0.25, 0.3, 0.4].map((r) => ({ value: String(r), label: `${r * 100} cm` })), () => String(cfg.tread ?? 0.2), (v) => { cfg.tread = +v; })));
    const unit = lay?.deck?.w ?? 1;
    box.append(h('div', { class: 'inline' },
      field('Largura da escada (m)', numInput(() => lay?.width ?? unit, (v) => { cfg.width = Math.max(unit, Math.round(v / unit) * unit); }, unit, true), `Em passos de ${unit} m (${cfg.kind === 'deck' ? 'um deck' : 'um módulo'})`),
      field('Desvio no lado (m)', numInput(() => cfg.offset ?? 0, (v) => { cfg.offset = v; }, 0.5, true), '0 = ao centro; − e + deslocam')));
    box.append(checkbox('Corrimões na escada', () => cfg.handrail !== false, (v) => { cfg.handrail = v ? undefined : false; }));
    if (lay) box.append(h('p', { class: 'note' }, `${lay.steps} degraus de ${Math.round(lay.rise * 100)} cm × ${Math.round(lay.tread * 100)} cm · ${lay.width.toFixed(2)} m de largura · sai ${lay.run.toFixed(2)} m do palco · ${lay.kind === 'module' ? `${lay.modules} módulos` : `${lay.decks} decks, ${lay.legs.reduce((t, l) => t + l.qty, 0)} pés`}`));
  }
}

/** Lista das peças de catálogo de um truss ou de uma estrutura, com a cor de cada uma (a do 3D e do PDF). */
function piecesBox(title: string, pieces: (TrussItem | TrussPartItem)[]): HTMLElement {
  const rows = new Map<string, { color: string; label: string; qty: number; kg: number }>();
  const put = (key: string, r: { color: string; label: string; kg: number }) => { const e = rows.get(key); if (e) e.qty++; else rows.set(key, { ...r, qty: 1 }); };
  let joints = 0;
  for (const p of pieces) {
    if (p.type === 'truss') {
      const T = trussType(p.model), runs = trussRuns(T, p.length);
      joints += Math.max(0, runs.length - 1);
      for (const r of runs) put(`${T.id}:${r.len}`, { color: segmentColor(r.len), label: `${T.model} — troço de ${n(r.len, 2)} m`, kg: r.len * T.kgPerM });
    } else {
      const r = analysis.trussParts.find((x) => x.id === p.id), tp = trussPart(p.part);
      put(`${p.part}:${r?.label ?? ''}`, { color: partColor(p.part), label: r?.label ?? `${tp.code} — ${tp.name}`, kg: r?.kg ?? tp.kg });
    }
  }
  const list = [...rows.values()], total = list.reduce((t, r) => t + r.kg * r.qty, 0);
  return h('div', { class: 'pieces' }, h('h3', { class: 'sub' }, title),
    ...list.map((r) => h('div', { class: 'piece' }, h('span', { class: 'sw', style: `background:${r.color}` }), h('span', { class: 'what' }, `${r.qty} × ${r.label}`), h('span', { class: 'kg' }, `${n(r.kg * r.qty, 1)} kg`))),
    h('small', { class: 'note' }, `${list.reduce((t, r) => t + r.qty, 0)} peças · ${n(total, 1)} kg${joints ? ` · ${joints} ${joints === 1 ? 'ligação' : 'ligações'} entre troços` : ''}. Cónicos, cavilhas e molas vêm na lista de material.`));
}

function trussForm(box: HTMLElement, t: TrussItem): void {
  box.append(field('Modelo', selectInput(TRUSS_TYPES.map((x) => ({ value: x.id, label: `${x.model} — ${x.profile === 'square' ? 'quadrada' : 'triangular'} ${Math.round(x.size * 1000)} mm`, group: x.brand })),
    () => t.model, (v) => { t.model = v; })));
  box.append(h('div', { class: 'inline' },
    field('Comprimento (m)', numInput(() => t.length, (v) => { t.length = Math.max(0.25, v); }, 0.5, true)),
    field('Raio (m, 0 = reta)', numInput(() => t.radius, (v) => { t.radius = Math.abs(v) < 0.5 ? 0 : v; }, 0.5))));
  if (!t.radius) box.append(checkbox('Vertical (perna)', () => Math.abs(Math.abs(t.rot[2]) - 90) < 1, (v) => { t.rot = [t.rot[0], 0, v ? 90 : 0]; }));
  portsSection(box, t);
  box.append(h('small', { class: 'note' }, 'Raio positivo: côncava para +Z (como o cilindro); negativo: para o outro lado. Projetores a menos de 0,8 m do eixo contam como pendurados.'));
  box.append(piecesBox('Peças deste truss', [t]));
  // Comprimento que não se faz com troços de catálogo: diz quanto dá e deixa acertar com um clique.
  const built = Math.round(trussRuns(trussType(t.model), t.length).reduce((sum, r) => sum + r.len, 0) * 1000) / 1000;
  if (Math.abs(built - t.length) > 0.001)
    box.append(h('div', { class: 'selbox' },
      h('p', { class: 'note' }, `Com troços de catálogo este truss fica com ${n(built, 2)} m, não ${n(t.length, 2)} m: a lista acima é a do que se monta.`),
      h('div', { class: 'actions wrap' }, h('button', { onclick: () => { commit(); t.length = built; update(true); } }, `Usar ${n(built, 2)} m`))));
  fitSection(box, t);
}

/** «Ajuste automático» dos projetores pendurados numa truss (solta ou viga de uma estrutura). */
function fitSection(box: HTMLElement, t: TrussItem): void {
  const surfaces = project.items.filter((i): i is SurfaceItem => i.type === 'surface');
  if (!surfaces.length) return;
  const target = h('select', {}, ...surfaces.map((x) => h('option', { value: x.id }, x.name)));
  const ov = h('input', { type: 'number', min: 0, max: 50, step: 1, value: 15, style: 'width:64px' });
  box.append(h('h3', { class: 'sub' }, 'Ajuste automático ⚡'),
    h('div', { class: 'actions wrap' }, target, h('label', { class: 'check' }, 'Overlap %', ov),
      h('button', { class: 'primary', title: 'Divide a superfície pelos projetores desta truss e escolhe lente, zoom, shift e inclinação (prefere shift a inclinar)', onclick: () => {
        const r = fitTruss(project, cat, t, target.value, (+ov.value || 0) / 100);
        if (typeof r === 'string') return toast(r, true);
        commit();
        for (const it of project.items) if (it.type === 'projector' && r.fits.has(it.id)) applyFit(it, r.fits.get(it.id)!);
        update(true);
        toast(r.warnings.length ? r.warnings.join(' ') : `${r.fits.size} projetores ajustados.`, r.warnings.length > 0);
      } }, 'Ajustar projetores')));
}

// ── Peças de truss e estruturas ─────────────────────────────────────────────
const DIR_NAME = (d: Vec3): string => {
  const [ax, name] = ([[d[0], 'direita (+X)'], [-d[0], 'esquerda (−X)'], [d[1], 'cima'], [-d[1], 'baixo'], [d[2], 'frente (+Z)'], [-d[2], 'trás (−Z)']] as [number, string][])
    .sort((a, b) => b[0] - a[0])[0];
  return ax > 0.9 ? name : `${name}, inclinada`;
};
let attachChoice = 'len:2';

/** Pontas livres de uma peça solta, com «acrescentar aqui»: a peça nova nasce encaixada e orientada. */
function portsSection(box: HTMLElement, piece: TrussItem | TrussPartItem): void {
  const all = allPieces(project), ports = piecePorts(piece), series = ports[0]?.series;
  if (!series) {
    if (piece.type === 'truss' && !piece.radius) box.append(h('small', { class: 'note' }, 'Este modelo não tem cantos nem bases na base de dados (só X30V, H30V e H40V).'));
    return;
  }
  const free = freePorts(piece, all);
  box.append(h('h3', { class: 'sub' }, 'Pontas e encaixe'));
  if (!free.length) { box.append(h('small', { class: 'note' }, `As ${ports.length} pontas estão ligadas.`)); return; }
  // O troço novo usa o modelo desta peça, ou o da primeira truss da mesma série no projeto.
  const model = piece.type === 'truss' ? piece.model
    : (all.find((p): p is TrussItem => p.type === 'truss' && seriesOf(p.model) === series)?.model ?? (series === '30V' ? 'prolyte-h30v' : 'prolyte-h40v'));
  const T = trussType(model);
  const opts = [
    ...T.segments.map((L) => ({ value: `len:${L}`, label: `Troço ${T.model} de ${L} m`, group: 'Troço reto' })),
    ...partsOfSeries(series).map((p) => ({ value: `part:${p.id}`, label: `${p.code} — ${p.name}`, group: 'Cantos e bases' })),
  ];
  if (!opts.some((o) => o.value === attachChoice)) attachChoice = opts[0].value;
  box.append(field('Peça a acrescentar', selectInput(opts, () => attachChoice, (v) => { attachChoice = v; })));
  const addAt = (port: WorldPort): void => {
    const [kind, val] = attachChoice.split(':');
    const count = (t: Item['type']) => project.items.filter((i) => i.type === t).length + 1;
    const made = kind === 'len' ? attachAt(port, { length: +val, model }, `Truss ${count('truss')}`) : attachAt(port, { part: val }, `Peça ${count('trusspart')}`);
    if (!made) return toast('Esta peça não tem como se virar para essa ponta.', true);
    commit();
    project.items.push(made);
    selected = made.id;
    update(true);
  };
  for (const pt of free)
    box.append(h('div', { class: 'actions wrap' },
      h('span', { class: 'grow' }, `Ponta ${DIR_NAME(pt.dir)}`),
      h('button', { title: 'Cria a peça escolhida já encaixada nesta ponta', onclick: () => addAt(pt) }, 'Acrescentar aqui')));
  box.append(h('small', { class: 'note' }, 'Ao arrastar uma peça, a ponta encaixa na ponta livre mais próxima da mesma série (a menos de 15 cm). Alt = livre.'));
}

function trussPartForm(box: HTMLElement, t: TrussPartItem): void {
  box.append(field('Peça', selectInput(TRUSS_PARTS.map((p) => ({ value: p.id, label: `${p.code} — ${p.name}`, group: `Prolyte série ${p.series}` })),
    () => t.part, (v) => { t.part = v; })));
  portsSection(box, t);
}

function structureForm(box: HTMLElement, s: StructureItem): void {
  box.append(field('Tipo', selectInput((Object.keys(STRUCT_KIND) as StructureItem['kind'][]).map((k) => ({ value: k, label: STRUCT_KIND[k] })),
    () => s.kind, (v) => { s.kind = v as StructureItem['kind']; })));
  box.append(field('Truss', selectInput(TRUSS_TYPES.filter((x) => seriesOf(x.id)).map((x) => ({ value: x.id, label: `${x.model} — quadrada ${Math.round(x.size * 1000)} mm`, group: x.brand })),
    () => s.model, (v) => { s.model = v; })));
  const step = SERIES[seriesOf(s.model) ?? '30V'].step;
  box.append(h('div', { class: 'inline' },
    field('Largura (m)', numInput(() => s.width, (v) => { s.width = Math.max(1, v); }, step, true)),
    ...(s.kind === 'box4' ? [field('Profundidade (m)', numInput(() => s.depth, (v) => { s.depth = Math.max(1, v); }, step, true))] : []),
    field('Altura (m)', numInput(() => s.height, (v) => { s.height = Math.max(1, v); }, step, true))));
  const d = structureDims(s);
  box.append(h('small', { class: 'note' }, `Medidas por fora. Com comprimentos de catálogo fica ${n(d.width)} × ${s.kind === 'box4' ? `${n(d.depth)} × ` : ''}${n(d.height)} m; `
    + `altura livre por baixo das vigas ${n(d.clearHeight)} m; vão livre ${n(d.spanW)}${s.kind === 'box4' ? ` × ${n(d.spanD)}` : ''} m.`));
  box.append(piecesBox('Peças da estrutura (calculadas pelas medidas)', allPieces(project).filter((p) => p.id.startsWith(`${s.id}:`))));
  box.append(field('Cantos', selectInput([{ value: 'fixed', label: s.kind === 'box4' ? 'Canto fixo de 3 vias (C012)' : 'Canto fixo de 2 vias (C003)' }, { value: 'box', label: 'Box corner com attachments' }],
    () => s.corner, (v) => { s.corner = v as StructureItem['corner']; })));
  box.append(checkbox('Bases de chão nas pernas', () => s.base, (v) => { s.base = v; }));
  if (s.base) {
    const ser = seriesOf(s.model) ?? '30V';
    box.append(field('Tipo de base', selectInput(partsOfSeries(ser).filter((p) => p.kind === 'base').map((p) => ({ value: p.id, label: `${p.code} — ${p.name}${p.est ? ' (peso estimado)' : ''}` })),
      () => s.basePart ?? `base-${ser.toLowerCase()}`, (v) => { s.basePart = v; })));
  }
  box.append(h('div', { class: 'actions wrap' },
    h('button', { title: 'Troca a estrutura pelos seus troços, cantos e bases como peças soltas, para alterar ou acrescentar', onclick: () => {
      commit();
      const pieces = explodeStructure(s);
      project.items.splice(project.items.indexOf(s), 1, ...pieces);
      selected = pieces[0]?.id ?? null;
      update(true);
      toast(`${s.name} convertida em ${pieces.length} peças soltas.`);
    } }, 'Converter em peças soltas')));
  box.append(h('small', { class: 'note' }, 'Projetores a menos de 0,8 m do eixo de uma viga contam como pendurados nela.'));
  // Ajuste automático dos projetores de uma das vigas.
  const beams = structurePieces(s).filter((p): p is TrussItem => p.type === 'truss' && p.id.includes(':viga'));
  if (beams.length > 1) {
    if (!beams.some((b) => b.id === fitBeam)) fitBeam = beams[0].id;
    box.append(field('Viga para o ajuste automático', selectInput(beams.map((b) => ({ value: b.id, label: b.name.split(' · ').pop() ?? b.name })), () => fitBeam, (v) => { fitBeam = v; })));
  }
  const beam = beams.find((b) => b.id === fitBeam) ?? beams[0];
  if (beam) fitSection(box, beam);
}
let fitBeam = '';

function modal(title: string, body: HTMLElement, foot: (close: () => void) => (HTMLElement | null)[], cls = ''): () => void {
  const back = h('div', { class: 'modal-back' });
  const close = () => { back.remove(); window.removeEventListener('keydown', onKey, true); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onKey, true);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  back.append(h('div', { class: `modal ${cls}` }, h('h2', {}, title), body, h('div', { class: 'foot' }, ...foot(close))));
  document.body.append(back);
  return close;
}

function openArray(): void {
  if (!project.items.some((i) => i.type === 'surface')) return toast('Primeiro adiciona a superfície onde o array vai projetar.', true);
  const sel = project.items.find((i) => i.id === selected);
  const panel = arrayPanel(ctx, sys.settings.defProjector, sel?.type === 'surface' ? sel.id : null);
  if (!panel) return;
  modal('Gerar array de projetores', panel.body, (close) => [
    h('button', { class: 'primary', onclick: () => {
      const r = panel.create();
      if (typeof r === 'string') return toast(r, true);
      selected = r.first;
      update(true);
      view.frame();
      close();
      toast(`${r.count} projetores criados${r.truss ? ' e uma truss' : ''}.`);
    } }, 'Criar'),
    h('span', { class: 'spacer' }), h('button', { onclick: close }, 'Cancelar')], 'wide');
}

// ── WATCHOUT (MPCDI) e PIXERA ao vivo ─────────────────────────────────────
function exportMpcdi(): void {
  const r = mpcdiFile(project, cat);
  if (!r.buffers.length) return toast(r.warnings.join(' ') || 'Nada para exportar.', true);
  download(`${fileName()}.mpcdi`, r.data.buffer as ArrayBuffer, 'application/zip');
  const nReg = r.buffers.reduce((a, b) => a + b.regions.length, 0);
  toast(`MPCDI: ${r.buffers.length} superfície(s), ${nReg} projetor(es).${r.warnings.length ? ' ' + r.warnings.join(' ') : ''} Confirma o warp e o blend no WATCHOUT antes do espetáculo.`, r.warnings.length > 0);
}

function exportResolumeProj(): void {
  const r = resolumeProjection(project, cat);
  if (!r.slices.length) return toast(r.warnings.join(' ') || 'Nada para exportar.', true);
  download(`${fileName()}_projecao_resolume.xml`, resolumeProjectionXml(project.meta.name || 'Smart Sim', r), 'application/xml');
  toast(`Resolume: composição ${r.size[0]}×${r.size[1]} (${r.surfaces.map((x) => x.name).join(' | ')}), ${r.slices.length} ecrãs. Importa em Output › Advanced Output › Presets e confirma o warper com uma grelha.${r.warnings.length ? ' ' + r.warnings.join(' ') : ''}`, r.warnings.length > 0);
}

const PIXERA_KEY = 'smartsim.pixera.v1';
function openPixera(): void {
  let cfg: { host: string; port: number; conv: PixeraConv } = { host: '127.0.0.1', port: PIXERA_PORT, conv: defaultConv() };
  try { cfg = { ...cfg, ...JSON.parse(localStorage.getItem(PIXERA_KEY) ?? '{}') }; cfg.conv = { ...defaultConv(), ...cfg.conv }; } catch { /* sem armazenamento */ }
  const save = () => { try { localStorage.setItem(PIXERA_KEY, JSON.stringify(cfg)); } catch { /* ignora */ } };
  const hostIn = h('input', { type: 'text', value: cfg.host });
  const portIn = h('input', { type: 'number', min: 1, max: 65535, value: cfg.port });
  const scaleSel = h('select', {}, h('option', { value: '1' }, 'metros'), h('option', { value: '100' }, 'centímetros'), h('option', { value: '1000' }, 'milímetros'));
  scaleSel.value = String(cfg.conv.scale);
  const shiftSel = h('select', {}, h('option', { value: 'fraction' }, 'fração (−1…1)'), h('option', { value: 'percent' }, 'percentagem'));
  shiftSel.value = cfg.conv.shift;
  const flip = h('input', { type: 'checkbox' });
  flip.checked = cfg.conv.flipZ;
  const list = h('div', { class: 'pxlist' });
  const status = h('p', { class: 'note' }, 'Liga a API nativa no PIXERA (Settings → API, JSON/TCP(dl)) e escreve aqui o IP e a porta.');
  const read = () => {
    cfg = { host: hostIn.value.trim(), port: Math.round(+portIn.value), conv: { scale: +scaleSel.value, shift: shiftSel.value as PixeraConv['shift'], flipZ: flip.checked } };
    save();
  };
  let names: string[] = [];
  const projs = () => project.items.filter((i): i is ProjectorItem => i.type === 'projector');
  const showList = () => {
    const m = matchByName(projs(), names);
    list.replaceChildren(...m.map((x) => h('div', { class: 'mrow' }, h('b', {}, x.item.name), h('span', {}, x.name ? `↔ ${x.name}` : 'sem projetor com este nome no PIXERA'))),
      ...names.filter((nm) => !m.some((x) => x.name === nm)).map((nm) => h('div', { class: 'mrow dim' }, h('span', {}, nm), h('span', {}, 'só no PIXERA'))));
  };
  const busy = (b: boolean) => { for (const x of [readBtn, sendBtn]) x.disabled = b; };
  const readBtn = h('button', { onclick: async () => {
    read(); busy(true); status.textContent = 'A ligar…';
    const r = await host!.pixeraCall!(cfg.host, cfg.port, [{ method: 'Pixera.Projectors.getProjectorNames' }]);
    busy(false);
    if (!r.ok || r.results[0]?.error) { status.className = 'warning'; status.textContent = r.error ?? r.results[0]?.error ?? 'Erro.'; return; }
    names = Array.isArray(r.results[0].result) ? (r.results[0].result as unknown[]).map(String) : [];
    status.className = 'note';
    status.textContent = `${names.length} projetores no PIXERA. Os do Smart Sim são enviados para o projetor com o mesmo nome.`;
    showList();
  } }, 'Ler projetores');
  const sendBtn = h('button', { class: 'primary', onclick: async () => {
    read();
    const m = matchByName(projs(), names).filter((x) => x.name);
    if (!m.length) { status.className = 'warning'; status.textContent = 'Primeiro «Ler projetores»: nenhum nome coincide.'; return; }
    busy(true); status.textContent = 'A enviar…';
    const hs = await host!.pixeraCall!(cfg.host, cfg.port, m.map((x) => ({ method: 'Pixera.Projectors.getProjectorWithName', params: { name: x.name } })));
    if (!hs.ok) { busy(false); status.className = 'warning'; status.textContent = hs.error ?? 'Erro.'; return; }
    const calls = m.flatMap((x, i) => { const hd = hs.results[i]?.result; return hd === undefined || hd === null ? [] : projectorCalls(x.item, cat, hd as number, cfg.conv); });
    const r = await host!.pixeraCall!(cfg.host, cfg.port, calls);
    busy(false);
    const errs = r.results.filter((x) => x.error).length;
    status.className = r.ok && !errs ? 'note' : 'warning';
    status.textContent = r.ok && !errs ? `Enviado: ${m.length} projetores (${calls.length} comandos).` : `${r.error ?? ''} ${errs} comandos com erro: ${r.results.find((x) => x.error)?.error ?? ''}`.trim();
  } }, 'Enviar para o PIXERA');
  const body = h('div', { class: 'body' },
    h('div', { class: 'grid2' }, labelled('IP do PIXERA', hostIn), labelled('Porta (TCP, delimitador 0xPX)', portIn),
      labelled('Unidades de posição', scaleSel), labelled('Lens shift', shiftSel)),
    h('label', { class: 'check' }, flip, 'Inverter o eixo Z'),
    h('p', { class: 'note' }, 'As convenções de eixos e unidades do PIXERA não estão confirmadas: envia um projetor de teste e compara a posição antes de usar no espetáculo.'),
    status, list);
  modal('PIXERA ao vivo', body, (close) => [readBtn, sendBtn, h('span', { class: 'spacer' }), h('button', { onclick: close }, 'Fechar')]);
}

// ── Modelos 3D (OBJ) ──────────────────────────────────────────────────────
let importTarget: string | null = null;

function importObj(file: File): void {
  const fmt = modelFormat(file.name);
  if (!fmt) return toast('Formato 3D não suportado. Usa OBJ, glTF/GLB, FBX, STL, PLY ou Collada (DAE).', true);
  // Leitura em metros e em unidade desconhecida: adivinha as unidades pelo tamanho (centenas de unidades = cm ou mm).
  const read: Promise<(unit: number) => MeshData> = fmt === 'obj'
    ? file.text().then((txt) => (unit) => parseObj(txt, file.name, unit))
    : readModel(file, fmt).then((t) => (unit) => meshFromTriangles(file.name, t.positions, t.index, unit));
  read.then((make) => {
    const raw = make(1), b = meshBounds(raw);
    const size = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
    const unit = size > 2000 ? 0.001 : size > 300 ? 0.01 : 1;
    const mesh = unit === 1 ? raw : make(unit);
    const mb = meshBounds(mesh);
    commit();
    const old = importTarget ? project.items.find((i): i is SurfaceItem => i.id === importTarget && i.type === 'surface') : undefined;
    importTarget = null;
    if (old) { old.mesh = mesh; old.scale = 1; selected = old.id; }
    else {
      const s: SurfaceItem = {
        ...newSurface('plane', 1), name: file.name.replace(/\.[a-z0-9]+$/i, ''), shape: 'mesh', mesh, scale: 1, twoSided: true,
        width: mb.max[0] - mb.min[0], height: mb.max[1] - mb.min[1], pos: [0, 0, 0],
      };
      project.items.push(s);
      selected = s.id;
    }
    update(true);
    view.frame();
    const u = unit === 1 ? 'metros' : unit === 0.01 ? 'centímetros' : 'milímetros';
    toast(`${file.name}: ${big(mesh.f.length / 3)} triângulos, lido em ${u} (${n(mb.max[0] - mb.min[0])} × ${n(mb.max[1] - mb.min[1])} m). Ajusta a escala se não estiver certo.`);
  }).catch((e) => toast(`Não foi possível importar: ${(e as Error).message}`, true));
}

// ── Test patterns ─────────────────────────────────────────────────────────
const patternOpts = { overlap: true, blend: false, upright: false, grid: false };
const patternOf = (p: ProjectorItem, o: Partial<typeof patternOpts> & { width?: number }) =>
  (o.grid ? renderAlignGrid : renderPattern)(p, project, cat, o);

function openPatterns(id: string | null): void {
  const list = project.items.filter((i): i is ProjectorItem => i.type === 'projector');
  if (!list.length) return toast('Não há projetores.', true);
  let cur = list.find((p) => p.id === id) ?? list[0];
  const back = h('div', { class: 'modal-back' });
  const close = () => { back.remove(); window.removeEventListener('keydown', onKey, true); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onKey, true);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });

  const img = h('img', { class: 'pattern', alt: 'Test pattern' });
  const info = h('small', { class: 'note' });
  const draw = () => {
    const c = patternOf(cur, { width: 960, ...patternOpts });
    img.src = c.toDataURL('image/png');
    const pm = cat.projector(cur.model);
    const t = contentTurn(cur), r = pm ? (patternOpts.upright ? contentRes(pm.res, t) : pm.res) : null;
    info.textContent = `Exporta ${r ? `${r[0]}×${r[1]}` : ''}${t % 2 ? (patternOpts.upright ? ' (retrato, direito — o media server roda a saída)' : ' (raster nativo, com o conteúdo já rodado para o projetor em retrato)') : ''}. O warp é feito pelo projetor.`;
  };
  const chk = (label: string, key: keyof typeof patternOpts) => {
    const el = h('input', { type: 'checkbox' });
    el.checked = patternOpts[key];
    el.addEventListener('change', () => { patternOpts[key] = el.checked; draw(); });
    return h('label', { class: 'check' }, el, label);
  };
  const sel = h('select', {}, ...list.map((p) => h('option', { value: p.id }, p.name)));
  sel.value = cur.id;
  sel.addEventListener('change', () => { cur = list.find((p) => p.id === sel.value)!; draw(); });

  const saveOne = async () => {
    const png = await canvasPng(patternOf(cur, patternOpts));
    download(patternFileName(cur), png as unknown as BlobPart, 'image/png');
  };
  const saveAll = async () => {
    const files = [];
    for (const p of list) files.push({ name: patternFileName(p), data: await canvasPng(patternOf(p, patternOpts)) });
    download(`${fileName()}_testpatterns.zip`, zip(files) as unknown as BlobPart, 'application/zip');
    if (!inFrame) toast(`${files.length} test patterns exportados.`);
  };
  back.append(h('div', { class: 'modal wide' },
    h('h2', {}, 'Test patterns'),
    h('div', { class: 'body' },
      h('div', { class: 'grid2' }, labelled('Projetor', sel), h('div', {}, chk('Grelha de alinhamento (em vez do test pattern)', 'grid'), chk('Zonas de overlap (laranja)', 'overlap'), chk('Rampa de blend nas zonas partilhadas', 'blend'),
        chk('Projetores em retrato: exportar direito (sem rodar para o raster)', 'upright'))),
      img, info),
    h('div', { class: 'foot' },
      h('button', { class: 'primary', onclick: () => void saveOne() }, 'Guardar PNG'),
      h('button', { onclick: () => void saveAll() }, `Guardar todos (${list.length}) em ZIP`),
      h('span', { class: 'spacer' }),
      h('button', { onclick: close }, 'Fechar'))));
  document.body.append(back);
  draw();
}

// ── Pixel map / test patterns LED ─────────────────────────────────────────
function openLedPatterns(id: string | null): void {
  const list = project.items.filter((i): i is LedWallItem => i.type === 'ledwall');
  if (!list.length) return toast('Não há ledwalls.', true);
  let cur = list.find((w) => w.id === id) ?? list[0];
  let P = ledPatternOf(cur);
  let committed = false;
  const back = h('div', { class: 'modal-back' });
  const close = () => { back.remove(); window.removeEventListener('keydown', onKey, true); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onKey, true);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });

  const img = h('canvas', { class: 'pattern' });
  const info = h('small', { class: 'note' });
  const opts = h('div', { class: 'lpopts' });
  // A pré-visualização anima enquanto a janela está aberta e o padrão tem sinais dinâmicos.
  let anim: LedAnimator | null = null, raf = 0;
  const tick = () => {
    raf = 0;
    if (!back.isConnected || !anim?.animated) return;
    anim.draw(img);
    raf = requestAnimationFrame(tick);
  };
  const draw = () => {
    anim = new LedAnimator(cur, cat, project.settings, { maxSide: 1400, pattern: P });
    const r = anim.base;
    if (!r) { info.textContent = 'Painel desconhecido.'; return; }
    anim.draw(img);
    if (anim.animated && !raf) raf = requestAnimationFrame(tick);
    const full = fitScale(r.resX, r.resY);
    info.textContent = full >= 1
      ? `Exporta ${r.resX} × ${r.resY} px, píxel a píxel (um painel = ${cat.led(cur.panel)!.res.join(' × ')} px).`
      : `O ledwall tem ${r.resX} × ${r.resY} px, mais do que um PNG aceita: exporta reduzido a ${Math.round(r.resX * full)} × ${Math.round(r.resY * full)} px.`;
  };
  // Cada alteração fica no ledwall (vê-se na vista 3D) e pode ser anulada.
  const change = (f: () => void, rebuild = false) => {
    if (!committed) { commit(); committed = true; }
    f();
    cur.pattern = structuredClone(P);
    update(false);
    if (rebuild) buildOpts();
    draw();
  };
  const sel = (options: [string, string][], get: () => string, set: (v: string) => void, rebuild = false) => {
    const el = h('select', {}, ...options.map(([v, t]) => h('option', { value: v }, t)));
    el.value = get();
    el.addEventListener('change', () => change(() => set(el.value), rebuild));
    return el;
  };
  const chk = (label: string, get: () => boolean, set: (v: boolean) => void, rebuild = false) => {
    const el = h('input', { type: 'checkbox' });
    el.checked = get();
    el.addEventListener('change', () => change(() => set(el.checked), rebuild));
    return h('label', { class: 'check' }, el, label);
  };
  const color = (get: () => string, set: (v: string) => void) => {
    const el = h('input', { type: 'color', value: get() });
    el.addEventListener('input', () => change(() => set(el.value)));
    return el;
  };
  const num = (get: () => number, set: (v: number) => void, min: number, max: number) => {
    const el = h('input', { type: 'number', min: String(min), max: String(max), step: '1', value: String(get()) });
    el.addEventListener('change', () => change(() => set(Math.max(min, Math.min(max, Math.round(+el.value || min))))));
    return el;
  };

  function buildOpts(): void {
    const G = P.guides;
    const mode: HTMLElement[] = [];
    if (P.mode === 'checker' && P.colorBy === 'pattern') {
      mode.push(labelled('Cores do xadrez', h('div', { class: 'lpcolors' },
        ...P.colors.map((_, i) => color(() => P.colors[i], (v) => { P.colors[i] = v; })),
        P.colors.length < 4 ? h('button', { class: 'mini', title: 'Mais uma cor', onclick: () => change(() => { P.colors.push(['#e8590c', '#2f9e44'][P.colors.length - 2]); }, true) }, '+') : null,
        P.colors.length > 2 ? h('button', { class: 'mini', title: 'Menos uma cor', onclick: () => change(() => { P.colors.pop(); }, true) }, '−') : null)));
      mode.push(labelled('Quadrados por painel', sel([['1', '1 × 1'], ['2', '2 × 2'], ['4', '4 × 4']], () => String(P.div), (v) => { P.div = +v as 1 | 2 | 4; })));
    }
    if (P.mode === 'bars' || P.mode === 'gray' || P.mode === 'gradient')
      mode.push(labelled('Orientação', sel([['v', 'Barras verticais (varia na largura)'], ['h', 'Barras horizontais (varia na altura)']], () => P.orient, (v) => { P.orient = v as 'h' | 'v'; })));
    if (P.mode === 'gray') mode.push(labelled('Degraus', num(() => P.steps, (v) => { P.steps = v; }, 2, 64)));
    if (P.mode === 'solid') {
      mode.push(labelled('Cor', h('div', { class: 'lpcolors' }, color(() => P.solid, (v) => { P.solid = v; }),
        ...SOLID_PRESETS.map(([c, t]) => h('button', { class: 'swatch', title: t, style: `background:${c}`, onclick: () => change(() => { P.solid = c; }, true) })))));
      mode.push(h('p', { class: 'note' }, 'Cor pura em todo o ledwall, sem guias nem texto: percorre branco, vermelho, verde e azul para encontrar píxeis mortos e ver a uniformidade.'));
    }
    const rest: HTMLElement[] = P.mode === 'solid' ? [] : [
      h('div', { class: 'grid2' },
        P.mode !== 'checker' ? h('span') : labelled('Pintar painéis por', sel([['pattern', 'Padrão escolhido'], ['port', 'Porta de dados (cablagem)'], ['circuit', 'Circuito de corrente'], ['controller', 'Sending card (controladora)']], () => P.colorBy, (v) => { P.colorBy = v as LedPattern['colorBy']; }, true)),
        labelled('Etiqueta de cada painel', sel([['colrow', 'Coluna, linha (linha 1 em cima)'], ['colrowUp', 'Coluna.linha de baixo (1.1 em baixo à esquerda)'], ['port', 'Porta · n.º na cadeia'], ['none', 'Nenhuma']], () => P.labels, (v) => { P.labels = v as LedPattern['labels']; }))),
      ...(P.mode === 'checker' && P.colorBy === 'controller' ? [legendChips(controllerLegend(analyzeWiring(cur, cat, project.settings) ?? { units: [] }))] : []),
      chk('Percurso do cabo de dados, com o número da porta', () => P.path, (v) => { P.path = v; }),
      h('h3', {}, 'Guias'),
      h('div', { class: 'grid2' },
        chk('Grelha de painéis', () => G.panelGrid, (v) => { G.panelGrid = v; }),
        chk('Contorno', () => G.border, (v) => { G.border = v; }),
        chk('Linhas centrais', () => G.center, (v) => { G.center = v; }),
        chk('Diagonais', () => G.diagonals, (v) => { G.diagonals = v; }),
        chk('Círculo central', () => G.circle, (v) => { G.circle = v; }),
        chk('Círculos nos cantos', () => G.corners, (v) => { G.corners = v; })),
      h('div', { class: 'grid2' },
        labelled('Cor das guias', color(() => P.guideColor, (v) => { P.guideColor = v; })),
        labelled('Espessura (px do LED)', num(() => P.guideWidth, (v) => { P.guideWidth = v; }, 1, 32))),
      h('h3', {}, 'Texto'),
      chk('Nome e resolução ao centro', () => P.info, (v) => { P.info = v; }),
      chk('Ficha do ledwall no fundo (painel, pitch, medidas, portas)', () => P.footer, (v) => { P.footer = v; }),
    ];
    const A = P.anim;
    const dyn: HTMLElement[] = [
      h('h3', {}, 'Sinais dinâmicos (sync)'),
      labelled('Varrimento', sel(SWEEP_MODES, () => A.sweep, (v) => { A.sweep = v as LedAnim['sweep']; }, true)),
      A.sweep === 'none' ? null : h('div', { class: 'grid2' },
        labelled('Largura (% do lado menor)', num(() => Math.round(A.sweepWidth * 100), (v) => { A.sweepWidth = v / 100; }, 1, 60)),
        labelled('Cor', color(() => A.sweepColor, (v) => { A.sweepColor = v; }))),
      labelled('Período (s por volta)', num(() => A.period, (v) => { A.period = v; }, 1, 60)),
      chk('Rotação de hue (as cores rodam 360°)', () => A.hue, (v) => { A.hue = v; }),
      chk('Relógio HH:MM:SS:FF e contador de frames', () => A.clock, (v) => { A.clock = v; }, true),
      A.clock ? labelled('Posição do relógio', sel([['br', 'Em baixo à direita'], ['bl', 'Em baixo à esquerda'], ['tr', 'Em cima à direita'], ['tl', 'Em cima à esquerda'], ['center', 'Ao centro']], () => A.clockPos, (v) => { A.clockPos = v as LedAnim['clockPos']; })) : null,
      h('p', { class: 'note' }, 'O tempo é o relógio do sistema: todas as saídas (e computadores acertados) mostram o mesmo ângulo e o mesmo frame. Se um ledwall ou porta vai atrás, o varrimento salta na junta.'),
    ].filter((x): x is HTMLElement => !!x);
    opts.replaceChildren(
      labelled('Padrão', sel(LED_PATTERN_MODES, () => P.mode, (v) => { P.mode = v as LedPattern['mode']; }, true)),
      ...mode, ...rest, ...dyn);
  }

  const wallSel = h('select', {}, ...list.map((w) => h('option', { value: w.id }, w.name)));
  wallSel.value = cur.id;
  wallSel.addEventListener('change', () => { cur = list.find((w) => w.id === wallSel.value)!; P = ledPatternOf(cur); committed = false; buildOpts(); draw(); });

  const render = (w: LedWallItem) => renderLedPattern(w, cat, project.settings);
  // Saída: na app instalada escolhe-se o monitor; no browser abre uma janela para arrastar.
  const picker = displayPicker(), outSel = picker.el;
  const openOut = () => {
    const d = picker.get();
    const w = openLedOutput(wallSource(cur, cat, () => project.settings), d);
    if (!w) toast('O browser bloqueou a janela de saída: autoriza pop-ups para esta página.', true);
    else if (!d || d.primary) toast('Arrasta a janela para o ecrã do LED e clica nela para ecrã inteiro (A alterna 1:1 / ajustar).');
  };
  const recBtn = h('button', { title: 'Grava um ciclo completo da animação (em tempo real)', hidden: !videoMime() }, 'Gravar vídeo');
  recBtn.addEventListener('click', async () => {
    if (recBtn.disabled) return;
    const secs = wallLoop(cur), label = recBtn.textContent;
    recBtn.disabled = true;
    try {
      const v = await recordLed(wallSource(cur, cat, () => project.settings), secs, (f) => { recBtn.textContent = `A gravar… ${Math.round(f * 100)} %`; });
      const r = anim?.base;
      download(`pixelmap_${cur.name.replace(/[^\p{L}\p{N}_-]+/gu, '_')}${r ? `_${r.resX}x${r.resY}` : ''}.${v.ext}`, v.data, v.data.type);
      if (!inFrame) toast(`Vídeo de ${secs} s gravado (${v.ext.toUpperCase()}, dá a volta sem salto).`);
    } catch (e) { toast(`Não foi possível gravar: ${(e as Error).message}`, true); }
    recBtn.disabled = false; recBtn.textContent = label;
  });
  const saveOne = async () => {
    const r = render(cur);
    if (r) download(ledPatternFileName(cur, r), await canvasPng(r.canvas) as unknown as BlobPart, 'image/png');
  };
  const saveAll = async () => {
    const files = [];
    for (const w of list) { const r = render(w); if (r) files.push({ name: ledPatternFileName(w, r), data: await canvasPng(r.canvas) }); }
    download(`${fileName()}_pixelmaps.zip`, zip(files) as unknown as BlobPart, 'application/zip');
    if (!inFrame) toast(`${files.length} pixel maps exportados.`);
  };
  back.append(h('div', { class: 'modal wide' },
    h('h2', {}, 'Pixel map / test pattern LED'),
    h('div', { class: 'body lpbody' },
      h('div', {}, labelled('Ledwall', wallSel), opts),
      h('div', { class: 'lpview' }, img, info,
        h('small', { class: 'note' }, 'O padrão fica guardado com o ledwall e aparece na vista 3D. A etiqueta «coluna, linha» conta a partir do canto superior esquerdo, como no media server.'))),
    h('div', { class: 'foot' },
      h('button', { class: 'primary', onclick: () => void saveOne() }, 'Guardar PNG'),
      h('button', { onclick: () => void saveAll() }, `Guardar todas (${list.length}) em ZIP`),
      h('button', { title: 'Volta às opções por omissão', onclick: () => change(() => { P = defaultLedPattern(); }, true) }, 'Repor'),
      h('button', { title: 'Todos os ledwalls num só raster, com sinais em todo o canvas e XML para o Resolume', onclick: () => { close(); openLedCanvas(); } }, 'Canvas LED…'),
      h('span', { class: 'spacer' }),
      outSel,
      h('button', { title: 'Abre a saída píxel a píxel (canto superior esquerdo) para ligar ao processador LED', onclick: openOut }, 'Saída em ecrã inteiro'),
      ndiButton(() => wallSource(cur, cat, () => project.settings)),
      recBtn,
      h('button', { onclick: close }, 'Fechar'))));
  document.body.append(back);
  buildOpts();
  draw();
}

/** Botão NDI de uma saída: liga/desliga a fonte NDI na rede (só na app instalada). */
function ndiButton(src: () => OutputSource): HTMLButtonElement {
  const b = h('button', { hidden: !ndiAvailable(), title: 'Envia o sinal como fonte NDI na rede (Resolume, vMix, OBS, NDI Studio Monitor…). Precisa do NDI Tools ou NDI Runtime instalado.' });
  const show = () => {
    const sess = ndiSession(src().key);
    b.textContent = sess ? `NDI ● ${sess.connections ? `${sess.connections} recetor${sess.connections > 1 ? 'es' : ''}` : 'a enviar'}` : 'NDI';
    b.classList.toggle('primary', !!sess);
  };
  b.addEventListener('click', async () => {
    const s = src();
    if (ndiSession(s.key)) { stopNdi(s.key); show(); return toast(`NDI «Smart Sim — ${s.title}» parado.`); }
    b.disabled = true;
    const err = await startNdi(s, `Smart Sim — ${s.title}`, 30, 3840, () => { if (b.isConnected) show(); });
    b.disabled = false;
    show();
    toast(err ?? `Fonte NDI «Smart Sim — ${s.title}» ativa na rede. Continua a enviar com esta janela fechada; carrega outra vez para parar.`, !!err);
  });
  show();
  return b;
}

/** Selector de monitor para as saídas (só aparece com mais de um ecrã na app instalada). */
function displayPicker(): { el: HTMLSelectElement; get: () => DisplayInfo | undefined } {
  let displays: DisplayInfo[] = [];
  const el = h('select', { class: 'outsel', hidden: true, title: 'Monitor da saída' });
  void host?.displays?.().then((ds) => {
    displays = ds;
    el.replaceChildren(...ds.map((d) => h('option', { value: String(d.id) }, d.label)));
    const ext = ds.find((d) => !d.primary);
    if (ext) el.value = String(ext.id);
    el.hidden = ds.length < 2;
  });
  return { el, get: () => displays.find((x) => String(x.id) === el.value) };
}

// ── Canvas LED ────────────────────────────────────────────────────────────
function openLedCanvas(): void {
  const walls = project.items.filter((i): i is LedWallItem => i.type === 'ledwall');
  if (!walls.length) return toast('Não há ledwalls.', true);
  let C: LedCanvasCfg = ledCanvasOf(project);
  let committed = false;
  const back = h('div', { class: 'modal-back' });
  const close = () => { back.remove(); window.removeEventListener('keydown', onKey, true); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onKey, true);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });

  const view = h('canvas', { class: 'pattern lcview' });
  const info = h('small', { class: 'note' });
  const warn = h('small', { class: 'note warn' });
  const opts = h('div', { class: 'lpopts' });
  let anim: CanvasAnimator | null = null, raf = 0;
  const tick = () => {
    raf = 0;
    if (!back.isConnected || !anim?.animated || drag) return;
    anim.draw(view);
    raf = requestAnimationFrame(tick);
  };
  const draw = () => {
    anim = new CanvasAnimator(project, cat, { maxSide: 1600, cfg: C });
    const r = anim.base;
    if (!r) { info.textContent = 'Nenhum ledwall no canvas.'; view.width = view.height = 1; return; }
    anim.draw(view);
    if (anim.animated && !raf) raf = requestAnimationFrame(tick);
    const full = fitScale(r.resX, r.resY);
    info.textContent = `Canvas ${r.resX} × ${r.resY} px · ${anim.placed.length} ledwall${anim.placed.length > 1 ? 's' : ''}` +
      (full < 1 ? ` · o PNG sai reduzido a ${Math.round(r.resX * full)} × ${Math.round(r.resY * full)} px` : '') +
      '. Arrasta os ledwalls na imagem para os mudar de sítio (encostam às arestas).';
    const ov = canvasOverlaps(anim.placed);
    warn.textContent = ov.length ? `Ledwalls sobrepostos (recebem a mesma imagem): ${ov.map(([a, b]) => `${a} + ${b}`).join(', ')}.` : '';
  };
  const change = (f: () => void, rebuild = false) => {
    if (!committed) { commit(); committed = true; }
    f();
    project.ledCanvas = structuredClone(C);
    update(false);
    if (rebuild) buildOpts();
    draw();
  };
  /** Passa para posições manuais, partindo das posições que se veem agora. */
  const toManual = () => {
    if (C.layout === 'manual' && anim) { for (const p of anim.placed) C.place[p.id] ??= { x: p.x, y: p.y }; return; }
    C.layout = 'manual';
    C.place = Object.fromEntries((anim?.placed ?? []).map((p) => [p.id, { x: p.x, y: p.y }]));
  };
  const sel = (options: [string, string][], get: () => string, set: (v: string) => void, rebuild = false) => {
    const el = h('select', {}, ...options.map(([v, t]) => h('option', { value: v }, t)));
    el.value = get();
    el.addEventListener('change', () => change(() => set(el.value), rebuild));
    return el;
  };
  const chk = (label: string, get: () => boolean, set: (v: boolean) => void, rebuild = false) => {
    const el = h('input', { type: 'checkbox' });
    el.checked = get();
    el.addEventListener('change', () => change(() => set(el.checked), rebuild));
    return h('label', { class: 'check' }, el, label);
  };
  const num = (get: () => number, set: (v: number) => void, min: number, max: number, rebuild = false) => {
    const el = h('input', { type: 'number', min: String(min), max: String(max), step: '1', value: String(get()) });
    el.addEventListener('change', () => change(() => set(Math.max(min, Math.min(max, Math.round(+el.value || 0)))), rebuild));
    return el;
  };

  function buildOpts(): void {
    const placed = new Map((anim?.placed ?? []).map((p) => [p.id, p]));
    const rows = walls.map((w) => {
      const p = placed.get(w.id), on = !C.exclude.includes(w.id);
      const inc = h('input', { type: 'checkbox', title: 'Incluir no canvas' });
      inc.checked = on;
      inc.addEventListener('change', () => change(() => { C.exclude = inc.checked ? C.exclude.filter((x) => x !== w.id) : [...C.exclude, w.id]; }, true));
      const xy = (k: 'x' | 'y') => p ? num(() => p[k], (v) => { toManual(); C.place[w.id] = { ...C.place[w.id], [k]: v }; }, 0, 65535, true) : h('span');
      return h('div', { class: 'lcrow' }, inc, h('span', { title: w.name }, w.name), h('small', {}, p ? `${p.w}×${p.h}` : '—'), xy('x'), xy('y'));
    });
    const A = C.anim;
    opts.replaceChildren(...[
      h('h3', {}, 'Ledwalls no canvas'),
      h('div', { class: 'lcrow head' }, h('span'), h('span', {}, 'Ledwall'), h('small', {}, 'px'), h('small', {}, 'X'), h('small', {}, 'Y')),
      ...rows,
      h('div', { class: 'grid2' },
        labelled('Posições', sel([['auto', 'Automáticas (pela sala)'], ['manual', 'Manuais']], () => C.layout, (v) => { if (v === 'manual') toManual(); else C.layout = 'auto'; }, true)),
        C.layout === 'auto' ? labelled('Espaço entre ledwalls (px)', num(() => C.gap, (v) => { C.gap = v; }, 0, 4096, true)) : h('span')),
      C.layout === 'auto'
        ? h('p', { class: 'note' }, 'Ledwalls à mesma altura na sala ficam na mesma linha, da esquerda para a direita; os mais altos ficam em cima.')
        : h('div', { class: 'actions' }, h('button', { onclick: () => change(() => { C.layout = 'auto'; C.place = {}; }, true) }, 'Voltar ao automático')),
      h('h3', {}, 'Tamanho do canvas'),
      h('div', { class: 'grid2' },
        labelled('Largura (0 = ajustar)', num(() => C.width, (v) => { C.width = v; }, 0, 65535)),
        labelled('Altura (0 = ajustar)', num(() => C.height, (v) => { C.height = v; }, 0, 65535))),
      h('div', { class: 'lpcolors' },
        ...([[0, 0, 'Ajustar'], [1920, 1080, 'HD'], [3840, 2160, '4K'], [7680, 4320, '8K']] as const).map(([w2, h2, t]) =>
          h('button', { class: 'mini', onclick: () => change(() => { C.width = w2; C.height = h2; }, true) }, t))),
      h('p', { class: 'note' }, 'Um tamanho fixo menor do que os ledwalls ocupam é ignorado.'),
      h('h3', {}, 'Sinal em todo o canvas (sync)'),
      labelled('Varrimento', sel(SWEEP_MODES, () => A.sweep, (v) => { A.sweep = v as LedAnim['sweep']; }, true)),
      A.sweep === 'none' ? null : h('div', { class: 'grid2' },
        labelled('Largura (% do lado menor)', num(() => Math.round(A.sweepWidth * 100), (v) => { A.sweepWidth = v / 100; }, 1, 60)),
        labelled('Cor', (() => { const el = h('input', { type: 'color', value: A.sweepColor }); el.addEventListener('input', () => change(() => { A.sweepColor = el.value; })); return el; })())),
      labelled('Período (s por volta)', num(() => A.period, (v) => { A.period = Math.max(1, v); }, 1, 60)),
      chk('Rotação de hue em todo o canvas', () => A.hue, (v) => { A.hue = v; }),
      chk('Relógio HH:MM:SS:FF e contador de frames', () => A.clock, (v) => { A.clock = v; }, true),
      A.clock ? labelled('Posição do relógio', sel([['br', 'Em baixo à direita'], ['bl', 'Em baixo à esquerda'], ['tr', 'Em cima à direita'], ['tl', 'Em cima à esquerda'], ['center', 'Ao centro']], () => A.clockPos, (v) => { A.clockPos = v as LedAnim['clockPos']; })) : null,
      h('p', { class: 'note' }, 'O varrimento passa de um ledwall para o outro pelas posições do canvas: se o media server ou o processador troca ou atrasa um ledwall, vê-se o salto na passagem. Os padrões e sinais de cada ledwall continuam por baixo.'),
    ].filter((x): x is HTMLElement => !!x));
  }

  // Arrastar ledwalls na pré-visualização.
  let drag: { id: string; dx: number; dy: number; moved: boolean } | null = null, dragRaf = 0;
  const toCanvas = (e: PointerEvent) => {
    const r = view.getBoundingClientRect(), b = anim!.base!;
    return { x: ((e.clientX - r.left) / r.width) * b.resX, y: ((e.clientY - r.top) / r.height) * b.resY, k: b.resX / r.width };
  };
  view.addEventListener('pointerdown', (e) => {
    if (!anim?.base) return;
    const q = toCanvas(e);
    const hit = [...anim.placed].reverse().find((p) => q.x >= p.x && q.x < p.x + p.w && q.y >= p.y && q.y < p.y + p.h);
    if (!hit) return;
    drag = { id: hit.id, dx: q.x - hit.x, dy: q.y - hit.y, moved: false };
    view.setPointerCapture(e.pointerId);
  });
  view.addEventListener('pointermove', (e) => {
    if (!anim?.base) return;
    const q = toCanvas(e);
    if (!drag) {
      view.style.cursor = anim.placed.some((p) => q.x >= p.x && q.x < p.x + p.w && q.y >= p.y && q.y < p.y + p.h) ? 'grab' : '';
      return;
    }
    const me = anim.placed.find((p) => p.id === drag!.id);
    if (!me) return;
    const pos = snapPlace({ x: q.x - drag.dx, y: q.y - drag.dy }, me, anim.placed.filter((p) => p.id !== me.id), 14 * q.k);
    if (pos.x === me.x && pos.y === me.y) return;
    if (!drag.moved) { if (!committed) { commit(); committed = true; } toManual(); drag.moved = true; }
    C.place[me.id] = pos;
    project.ledCanvas = structuredClone(C);
    if (!dragRaf) dragRaf = requestAnimationFrame(() => { dragRaf = 0; draw(); });
  });
  const endDrag = () => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    if (moved) { update(false); buildOpts(); draw(); }
  };
  view.addEventListener('pointerup', endDrag);
  view.addEventListener('pointercancel', endDrag);

  const out = displayPicker();
  const src = canvasSource(() => project, cat);
  const openOut = () => {
    if (!anim?.base) return toast('Nenhum ledwall no canvas.', true);
    const d = out.get();
    const w = openLedOutput(src, d);
    if (!w) toast('O browser bloqueou a janela de saída: autoriza pop-ups para esta página.', true);
    else if (!d || d.primary) toast('Arrasta a janela para o ecrã de saída e clica nela para ecrã inteiro (A alterna 1:1 / ajustar).');
  };
  const recBtn = h('button', { title: 'Grava um ciclo completo da animação do canvas (em tempo real)', hidden: !videoMime() }, 'Gravar vídeo');
  recBtn.addEventListener('click', async () => {
    if (recBtn.disabled || !anim?.base) return;
    const secs = anim.loop, label = recBtn.textContent;
    recBtn.disabled = true;
    try {
      const v = await recordLed(src, secs, (f) => { recBtn.textContent = `A gravar… ${Math.round(f * 100)} %`; });
      download(`${fileName()}_canvas_${anim.base.resX}x${anim.base.resY}.${v.ext}`, v.data, v.data.type);
      if (!inFrame) toast(`Vídeo de ${secs} s gravado (${v.ext.toUpperCase()}${Math.max(anim.base.resX, anim.base.resY) > 3840 ? ', reduzido a 3840 px de lado' : ''}).`);
    } catch (e) { toast(`Não foi possível gravar: ${(e as Error).message}`, true); }
    recBtn.disabled = false; recBtn.textContent = label;
  });
  const savePng = async () => {
    const a = new CanvasAnimator(project, cat, { cfg: C });
    if (!a.base) return;
    const c = h('canvas');
    a.draw(c);
    download(`${fileName()}_canvas_${a.base.resX}x${a.base.resY}.png`, await canvasPng(c) as unknown as BlobPart, 'image/png');
  };
  const saveXml = () => {
    if (!anim?.base) return toast('Nenhum ledwall no canvas.', true);
    const ov = canvasOverlaps(anim.placed);
    download(`${fileName()}_resolume.xml`, resolumeXml(project.meta.name || 'Smart Sim', anim.size, anim.placed), 'application/xml');
    if (!inFrame) toast(`XML com ${anim.placed.length} slice${anim.placed.length > 1 ? 's' : ''} exportado${ov.length ? ' (atenção: há ledwalls sobrepostos)' : ''}. No Resolume: Output › Advanced Output › Presets › Import.`);
  };

  back.append(h('div', { class: 'modal wide' },
    h('h2', {}, 'Canvas LED — todos os ledwalls num raster'),
    h('div', { class: 'body lpbody' },
      opts,
      h('div', { class: 'lpview' }, view, info, warn,
        h('small', { class: 'note' }, 'O canvas é a imagem que o media server envia: cada ledwall ocupa a sua área, píxel a píxel. O XML do Resolume cria uma saída do tamanho do canvas com uma slice por ledwall (entrada = saída).'))),
    h('div', { class: 'foot' },
      h('button', { class: 'primary', onclick: () => void savePng() }, 'Guardar PNG'),
      h('button', { title: 'Preset de Advanced Output (Resolume Arena 7)', onclick: saveXml }, 'Exportar XML Resolume'),
      h('button', { title: 'Volta às opções por omissão', onclick: () => change(() => { C = defaultLedCanvas(); }, true) }, 'Repor'),
      h('button', { onclick: () => { close(); openLedPatterns(null); } }, 'Padrões dos ledwalls…'),
      h('span', { class: 'spacer' }),
      out.el,
      h('button', { title: 'Abre o canvas píxel a píxel (canto superior esquerdo) para ligar à saída de vídeo', onclick: openOut }, 'Saída em ecrã inteiro'),
      ndiButton(() => src),
      recBtn,
      h('button', { onclick: close }, 'Fechar'))));
  document.body.append(back);
  draw();
  buildOpts();
}

/** Altura ao chão e distância às paredes vizinhas, para os resultados. */
function ledSpacingRows(id: string): [string, string][] {
  const sp = analysis.ledSpacing.find((x) => x.id === id);
  if (!sp) return [];
  const gap = (g: { name: string; gapM: number }) => g.gapM < -0.001 ? `sobreposta a ${g.name} (${n(-g.gapM)} m)` : `${n(Math.max(0, g.gapM))} m até ${g.name}`;
  return [
    ['Base ao chão', `${n(sp.floorM)} m`],
    ...(sp.right ? [['LED à direita', gap(sp.right)] as [string, string]] : []),
    ...(sp.above ? [['LED por cima', gap(sp.above)] as [string, string]] : []),
  ];
}

// ── Resultados ────────────────────────────────────────────────────────────
function kv(rows: [string, string][]): HTMLElement {
  return h('dl', { class: 'kv' }, ...rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));
}

function renderResults(box: HTMLElement = $('results'), item: Item | undefined = project.items.find((i) => i.id === selected)): void {
  box.replaceChildren();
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
      ['Uniformidade (mín./média)', r.uniformity ? `${n(r.uniformity * 100, 0)} %` : '—'],
      ['Raster útil', `${n(r.hitFraction * 100, 0)} %`],
      ...(r.focus ? [
        ['Foco', `${n(r.focus.distance)} m${r.focus.auto ? ' (auto)' : ''}`],
        ['Profundidade de campo (≤ 1 px)', `${n(r.focus.near)} – ${Number.isFinite(r.focus.far) ? `${n(r.focus.far)} m` : '∞'}`],
        ['Imagem nítida', `${n(r.focus.sharp * 100, 0)} % (máx. ${n(r.focus.maxBlurPx, 1)} px)`],
      ] as [string, string][] : []),
      ['Conteúdo', `${r.contentRes[0]} × ${r.contentRes[1]}${r.turn === 0 ? '' : r.turn === 2 ? ' (invertido)' : ' (retrato)'}`],
      ['Resolução útil', r.warp.on ? `${swapIf([r.warp.w, r.warp.h], r.turn).join(' × ')} (warp, ${n(r.warp.used * 100, 0)} %)` : `${r.contentRes[0]} × ${r.contentRes[1]}`],
      ['Fluxo', `${big(r.lumens)} lm`],
      ['Consumo', r.powerW ? `${big(r.powerW)} W · ${n(r.currentA, 1)} A` : 'sem dados'],
      ['Peso', r.frameKg ? `${n(r.weightKg, 1)} kg (${n(r.weightKg - r.frameKg, 1)} + ${n(r.frameKg, 1)} do frame)` : `${n(r.weightKg, 1)} kg`],
      ...(r.frameName ? [['Frame de rigging', r.frameName]] as [string, string][] : []),
    ]));
    const mine = ovl.filter((o) => o.a === item.id || o.b === item.id);
    if (overlapsWanted()) {
      box.append(h('h3', { class: 'sub' }, 'Overlap com outros projetores'));
      if (!mine.length) box.append(h('p', { class: 'note' }, 'Sem zonas partilhadas.'));
      for (const o of mine) {
        const me = o.a === item.id, other = me ? o.bName : o.aName, px = me ? o.pxA : o.pxB, u = sys.settings.units;
        box.append(kv([[`↔ ${other}`, `${px[0]} × ${px[1]} px`], ['na superfície', `${fmtLen(o.m[0], u)} × ${fmtLen(o.m[1], u)}`],
          ['blend', o.dir === 'H' ? `lateral, ${px[0]} px` : `vertical, ${px[1]} px`]]));
      }
    }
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
      ...ledSpacingRows(item.id),
      ['Pixel invisível a', `${n(r.retinaViewM, 1)} m`],
      ['Calor', `${big(r.btuH)} BTU/h`],
    ]));
  } else if (item?.type === 'truss') {
    const r = analysis.trusses.find((x) => x.id === item.id)!;
    warnings.push(...r.warnings);
    box.append(kv([
      ['Modelo', `${r.type.brand} ${r.type.model}`],
      ['Comprimento', `${n(r.length)} m${r.arcDeg ? ` · curva ${n(r.arcDeg, 1)}°` : ''}`],
      ['Segmentos', r.segments.map((sg) => `${sg.qty}× ${sg.len} m`).join(' + ') || '—'],
      ['Peso da truss', `${n(r.weightKg, 1)} kg`],
      ['Projetores pendurados', r.projectors.length ? `${r.projectors.length} (${r.projectors.join(', ')})` : '—'],
      ['Carga dos projetores', `${n(r.loadKg, 1)} kg`],
      ['Total', `${n(r.weightKg + r.loadKg, 1)} kg`],
    ]));
    box.append(h('p', { class: 'note' }, TRUSS_NOTE));
  } else if (item?.type === 'trusspart') {
    const r = analysis.trussParts.find((x) => x.id === item.id)!;
    box.append(kv([
      ['Peça', `Prolyte ${r.label}`],
      ['Pontas ligadas', `${r.ways} de ${trussPart(item.part).ports.length}`],
      ['Peso', `${n(r.kg, 2)} kg${r.est ? ' (estimado)' : ''}`],
    ]));
    box.append(h('p', { class: 'note' }, TRUSS_NOTE));
  } else if (item?.type === 'structure') {
    const r = analysis.structures.find((x) => x.id === item.id)!;
    warnings.push(...r.warnings);
    const tr = analysis.trusses.filter((t) => t.id.startsWith(`${item.id}:`));
    box.append(kv([
      ['Medidas por fora', `${n(r.dims.width)} × ${item.kind === 'box4' ? `${n(r.dims.depth)} × ` : ''}${n(r.dims.height)} m`],
      ['Altura livre', `${n(r.dims.clearHeight)} m por baixo das vigas`],
      ['Vão livre', `${n(r.dims.spanW)}${item.kind === 'box4' ? ` × ${n(r.dims.spanD)}` : ''} m entre pernas`],
      ['Pernas', `${r.legKg.length} × ${n(r.dims.leg)} m`],
      ['Vigas', item.kind === 'box4' ? `2 × ${n(r.dims.beamW)} m + 2 × ${n(r.dims.beamD)} m` : `1 × ${n(r.dims.beamW)} m`],
      ['Peso próprio', `${n(r.selfKg, 1)} kg`],
      ['Pendurado', r.projectors.length ? `${n(r.loadKg, 1)} kg (${r.projectors.join(', ')})` : '—'],
      ...tr.filter((t) => t.loadKg > 0).map((t) => [t.name.split(' · ').pop() ?? t.name, `${n(t.loadKg, 1)} kg pendurados`] as [string, string]),
      ['Total', `${n(r.totalKg, 1)} kg`],
      ['Carga no chão por perna (estimativa)', r.legKg.map((k, i) => `${i + 1}: ${n(k, 0)} kg`).join(' · ')],
    ]));
    box.append(h('p', { class: 'note' }, `${item.kind === 'box4' ? 'Pernas: 1 frente-esquerda, 2 frente-direita, 3 trás-direita, 4 trás-esquerda' : 'Pernas: 1 esquerda, 2 direita'} (a frente é o lado +Z). A carga por perna é uma repartição simples pelos apoios, não um cálculo estrutural. ${TRUSS_NOTE}`));
  } else if (item?.type === 'stage') {
    const r = analysis.stages.find((x) => x.id === item.id)!;
    warnings.push(...r.warnings);
    box.append(kv([
      ['Decks', `${r.decks} × ${r.deck.line} ${r.deck.w}×${r.deck.d} m`],
      ['Palco', `${n(r.widthM)} × ${n(r.depthM)} m = ${n(r.areaM2, 1)} m² a ${n(r.heightM)} m`],
      ['Pés', `${r.legs} × ${r.legStd ? `${Math.round(r.legStd * 100)} cm` : `${n(r.legLen)} m`}`],
      ['Guarda-corpos', r.railM ? `${n(r.railM, 1)} m` : '—'],
      ['Escada', r.stair ? `${r.steps} degraus · ${n(r.stair.width)} m de largura · ${r.stair.kind === 'module' ? `${r.stair.modules} módulos` : `${r.stair.decks} decks com pés`} · ${n(r.stair.kg, 0)} kg` : '—'],
      ['Peso', `${big(r.weightKg)} kg`],
      ['Carga útil', `${r.deck.load} kg/m² · ${big(r.loadKg)} kg no total`],
    ]));
    box.append(h('p', { class: 'note' }, STAGE_NOTE));
  } else if (item?.type === 'surface') {
    const r = analysis.surfaces.find((x) => x.id === item.id)!;
    box.append(kv([
      ['Desenvolvida (L × A)', `${n(r.w)} × ${n(r.h)} m`],
      ['Área', `${n(r.area, 1)} m²`],
      ['Cobertura', `${n(r.map.coverage * 100, 0)} %`],
      ['Sobreposição (blend)', `${n(r.map.overlap * 100, 0)} %`],
      ['Iluminância média', `${big(r.map.luxAvg)} lux`],
      ['Iluminância mín. – máx.', `${big(r.map.luxMin)} – ${big(r.map.maxLux)} lux`],
      ['Uniformidade (mín./média)', r.map.uniformity ? `${n(r.map.uniformity * 100, 0)} %` : '—'],
      ...(r.map.blur.length ? [['Área nítida (≤ 1 px)', `${n(r.map.sharp * 100, 0)} %`], ['Densidade de píxeis', r.map.pxPerM ? `${big(r.map.pxPerM)} px/m` : '—']] as [string, string][] : []),
      ['Luminância média', `${big(r.map.nitsAvg)} nits`],
    ]));
  } else {
    const t = analysis.totals;
    box.append(kv([
      ['Projetores', String(t.projectors)],
      ['Painéis LED', `${t.ledPanels} (${n(t.ledAreaM2, 1)} m²)`],
      ['Potência máxima', `${n(t.powerMaxW / 1000, 2)} kW`],
      [`Corrente a ${voltageLabel(project.settings)}`, `${n(t.currentA, 1)} A`],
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
  $('legend').style.display = mapMode === 'lux' || mapMode === 'foco' ? '' : 'none';
  $('legendMin').textContent = mapMode === 'foco' ? 'nítido' : '0';
  $('legendMax').textContent = mapMode === 'foco' ? '≥ 2 px de desfoque' : `${big(maxLux)} lux`;
  $('legendBar').style.background = mapMode === 'foco' ? FOCUS_CSS : RAMP_CSS;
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
    // Folha de apresentação: imagem 3D do projeto, tirada da própria cena. Se a placa gráfica falhar, o PDF sai sem ela.
    let render: Uint8Array | undefined;
    try {
      const url = view.renderPresentation(2400, 1408);
      render = Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (ch) => ch.charCodeAt(0));
    } catch { render = undefined; }
    // Vistas em traço (3D, planta, alçado, corte) tiradas da cena 3D, com o mesmo enquadramento das cotas do PDF.
    const views: PdfOptions['views'] = {};
    const colors = itemColors(project);
    for (const kind of ['iso', 'plan', 'front', 'side'] as const) {
      try {
        const v = buildView(project, analysis, cat, kind);
        const url = view.renderTechnical(kind, v.min, v.max, colors);
        if (url) views[kind] = Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (ch) => ch.charCodeAt(0));
      } catch { /* sem imagem: a folha sai com o desenho simplificado */ }
    }
    const bytes = await buildPdf(project, cat, analysis, { render, views });
    download(`${fileName()}.pdf`, bytes as unknown as BlobPart, 'application/pdf');
    if (!inFrame) toast('PDF técnico exportado.');
  } catch (e) {
    toast(`Não foi possível gerar o PDF: ${(e as Error).message}`, true);
  }
}

function openFile(file: File): void {
  file.text().then((txt) => {
    const p = parseProject(txt);
    replaceProject(p);
    toast(`Projeto "${p.meta.name}" aberto.`);
  }).catch((e) => toast(`Não foi possível abrir: ${(e as Error).message}`, true));
}

function replaceProject(p: Project): void {
  commit();
  // Projetos antigos com shift fora da gama da lente são corrigidos ao abrir.
  const fixed = p.items.filter((i): i is ProjectorItem => i.type === 'projector').filter((x) => lockShift(x)).map((x) => x.name);
  if (fixed.length) setTimeout(() => toast(`Lens shift corrigido para a gama da lente: ${fixed.join(', ')}.`, true), 0);
  project = p;
  selected = null;
  showPanel.reset();
  ledProjectTab.reset?.();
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

// Menu «Ficheiro»: abre e fecha com o clique; fecha ao escolher ou ao clicar fora.
(() => {
  const m = $('fileMenu');
  m.querySelector('.menubtn')!.addEventListener('click', (e) => { e.stopPropagation(); m.classList.toggle('open'); });
  m.querySelector('.menupop')!.addEventListener('click', () => m.classList.remove('open'));
  window.addEventListener('pointerdown', (e) => { if (!m.contains(e.target as Node)) m.classList.remove('open'); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') m.classList.remove('open'); });
})();
$('new').onclick = () => {
  const p = emptyProject();
  p.settings.ambientLux = sys.settings.defAmbientLux;
  p.settings.mainsVoltage = sys.settings.defMainsV;
  replaceProject(p);
};
$('demo').onclick = () => replaceProject(demo());
$('open').onclick = () => $('file').click();
$<HTMLInputElement>('file').onchange = (e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) openFile(f); (e.target as HTMLInputElement).value = ''; };
$('save').onclick = () => download(`${fileName()}.ssim.json`, JSON.stringify(project, null, 1), 'application/json');
$('pdf').onclick = () => void exportPdf();
$('undo').onclick = () => restore(history, future);
$('redo').onclick = () => restore(future, history);
$('frame').onclick = () => view.frame();
segmented('tabs', (v) => setTab(v as TabName));
segmented('views', (v) => view.setView(v as ViewMode));
segmented('gizmo', (v) => view.setGizmoMode(v as 'translate' | 'rotate'));
segmented('maps', (v) => { mapMode = v as MapMode; $('lightPanel').hidden = mapMode !== 'luz'; $('coverPanel').hidden = mapMode !== 'cor'; update(false); });
const cone = { frustum: true, beam: true };
$('cone').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
  const k = b.dataset.v as keyof typeof cone;
  cone[k] = !cone[k];
  b.classList.toggle('on', cone[k]);
  view.setCone(cone.frustum, cone.beam);
});
$('tRuler').onclick = () => setMeasureMode('ruler');
$('tPoint').onclick = () => setMeasureMode('point');
$('tMeasVis').onclick = () => {
  measuresVisible = !measuresVisible;
  $('tMeasVis').classList.toggle('on', measuresVisible);
  refreshMeasures();
  renderResults();
};
$('settings').onclick = () => void sys.open();
$('showBtn').onclick = () => (showPanel.isOpen ? showPanel.close() : showPanel.open());
$('view3d').onclick = async () => {
  // Escolhe logo o outro ecrã (o primeiro que não é o principal).
  const ds = (await host?.displays?.().catch(() => [])) ?? [];
  const d = ds.find((x) => !x.primary);
  const w = openViewOutput(view.canvas, d, () => project.meta.name);
  if (!w) toast('O browser bloqueou a janela: autoriza pop-ups para esta página.', true);
  else if (!d) toast('Arrasta a janela para o outro ecrã e clica nela para ecrã inteiro (L mostra/esconde a legenda).');
};
$<HTMLSelectElement>('coverContent').onchange = (e) => { view.setCoverGrid((e.target as HTMLSelectElement).value === 'grid'); update(false); };
$<HTMLSelectElement>('lightContent').onchange = (e) => view.setLight({ content: (e.target as HTMLSelectElement).value as LightContent });
$<HTMLInputElement>('lightExposure').oninput = (e) => view.setLight({ exposure: 2 ** +(e.target as HTMLInputElement).value });
$<HTMLInputElement>('lightBlend').onchange = (e) => view.setLight({ blend: (e.target as HTMLInputElement).checked });
$('importObj').onclick = () => { importTarget = null; $('fileObj').click(); };
$<HTMLInputElement>('fileObj').onchange = (e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) importObj(f); (e.target as HTMLInputElement).value = ''; };
document.querySelectorAll<HTMLButtonElement>('[data-add]').forEach((b) => { b.onclick = () => addItem(b.dataset.add as never); });
$('addArray').onclick = () => openArray();

// ── Painéis laterais redimensionáveis (a largura fica guardada neste computador) ──
(() => {
  const app = $('app'), KEY = 'smartsim.panels.v1';
  const W = { l: 224, r: 316 };
  try { Object.assign(W, JSON.parse(localStorage.getItem(KEY) ?? '{}')); } catch { /* sem armazenamento */ }
  const apply = () => { app.style.setProperty('--lw', `${W.l}px`); app.style.setProperty('--rw', `${W.r}px`); };
  apply();
  for (const side of ['l', 'r'] as const) {
    const g = h('div', { class: `splitter ${side}`, title: 'Arrasta para alargar o painel (duplo clique repõe)' });
    g.addEventListener('dblclick', () => { W[side] = side === 'l' ? 224 : 316; apply(); try { localStorage.setItem(KEY, JSON.stringify(W)); } catch { /* ignora */ } });
    g.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      g.setPointerCapture(e.pointerId);
      const x0 = e.clientX, w0 = W[side];
      const move = (ev: PointerEvent) => {
        const d = ev.clientX - x0;
        W[side] = Math.round(Math.min(Math.max(side === 'l' ? w0 + d : w0 - d, 170), Math.min(640, innerWidth * 0.4)));
        apply();
      };
      const up = () => { g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); try { localStorage.setItem(KEY, JSON.stringify(W)); } catch { /* ignora */ } };
      g.addEventListener('pointermove', move);
      g.addEventListener('pointerup', up);
    });
    app.append(g);
  }
})();
const addSurfaces = (items: SurfaceItem[]) => { commit(); project.items.push(...items); selected = items[0]?.id ?? null; update(true); view.frame(); toast(`${items.length} superfícies criadas.`); };
$('addRoom').onclick = () => openRoom(addSurfaces);
$('addFacade').onclick = () => openFacade(addSurfaces);
$('legendBar').style.background = RAMP_CSS;

window.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement).tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? restore(future, history) : restore(history, future); }
  else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); restore(future, history); }
  else if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); $('save').click(); }
  else if ((e.ctrlKey || e.metaKey) && k === ',') { e.preventDefault(); void sys.open(); }
  else if ((k === 'delete' || k === 'backspace') && tab === 'diagram') diagramTab.deleteSelected?.();
  else if ((k === 'delete' || k === 'backspace') && tab === 'ledproject') ledProjectTab.deleteSelected?.();
  else if (tab !== 'scene') return;
  else if (k === ' ' && showPanel.isOpen) { e.preventDefault(); showPanel.toggle(); }
  else if ((k === 'delete' || k === 'backspace') && selected) removeItems(selIds());
  else if (k === 'escape') {
    if (measureMode === 'ruler' && view.cancelRuler()) return;
    if (measureMode !== 'off') return setMeasureMode(measureMode);
    select(null);
  }
  else if (k === 'r' && !e.ctrlKey) setMeasureMode('ruler');
  else if (k === 'm' && !e.ctrlKey) setMeasureMode('point');
  else if (k === 'w') ($('gizmo').querySelector('[data-v=translate]') as HTMLElement).click();
  else if (k === 'e') ($('gizmo').querySelector('[data-v=rotate]') as HTMLElement).click();
  else if (k === 'f') view.frame();
  else if (selected && ['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'pageup', 'pagedown'].includes(k)) {
    e.preventDefault();
    nudge(k, e.shiftKey ? 10 : e.altKey ? 0.2 : 1);
  }
});

/** Move o objeto selecionado com as setas, relativo à vista (← → lados, ↑ ↓ altura, Page Up/Down fundo/frente). */
let nudgeArmed = 0;
function nudge(key: string, k: number): void {
  const item = project.items.find((i) => i.id === selected);
  if (!item || item.locked) return;
  const ax = view.screenAxes(), step = Math.max(0.001, sys.settings.nudgeStep || 0.05) * k;
  const dir = key === 'arrowleft' ? ax.right.map((x) => -x) : key === 'arrowright' ? ax.right
    : key === 'arrowup' ? ax.up : key === 'arrowdown' ? ax.up.map((x) => -x)
      : key === 'pageup' ? ax.depth : ax.depth.map((x) => -x);
  // Um só passo de anular por sequência de teclas (até 0,8 s sem mexer).
  if (Date.now() - nudgeArmed > 800) commit();
  nudgeArmed = Date.now();
  const to = item.pos.map((p, i) => Math.round((p + dir[i] * step) * 10000) / 10000) as Vec3;
  const ids = selIds();
  if (ids.length > 1) moveTogether(project.items, ids, item.id, to, item.rot);
  item.pos = to;
  update(false);
}
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = e.dataTransfer?.files?.[0];
  if (f && modelFormat(f.name)) importObj(f);
  else if (f) openFile(f);
});

void sys.load((s) => { refreshMeasures(); if (!selected) renderForm(); }).then(restoreAutosave);
update(true);
// Para testes automáticos e depuração.
Object.assign(window, { smartsim: { view, sys, get project() { return project; }, get analysis() { return analysis; }, get overlaps() { return ovl; }, select, exportPdf: () => buildPdf(project, cat, analysis) } });
