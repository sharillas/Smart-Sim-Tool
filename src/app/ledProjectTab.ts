// Aba "LED Project": ecrãs LED desenhados em 2D com cabinets, canvas e totais ao vivo.
// Independente da cena 3D: lê e escreve só `project.ledProject`.
import {
  CabinetDef, LedProject, LedScreen, Piece, cabinetList, duplicateScreen, findCabinet, ledProjectOf, newPiece, newScreen, pieceBox, screenTotals,
} from '../core/ledproject';
import { layoutCanvas } from '../core/ledprojectcanvas';
import { gridOf, sendScreen } from '../core/ledsend';
import { detectLedwalls, importLedwalls } from '../core/ledimport';
import { sendShape } from '../core/ledshape3d';
import { LIVE_RUNTIME, liveHtml, liveModel, type LiveMedia } from '../core/showlive';
import { ledResolume, ledResolumeXml } from '../core/ledresolume';
import { ledPixera, pixeraScript, type PixeraMode } from '../core/ledpixera';
import { ledScr } from '../core/ledscr';
import { ledVmp } from '../core/ledvmp';
import { ledSrcx } from '../core/ledsrcx';
import { SYNC_FPS } from '../core/ledsyncgen';
import { zip } from '../core/zip';
import { encodeSyncVideo, syncPngZip } from './ledSyncVideo';
import { piecePolygon } from '../core/ledshape';
import { analyzeLedProject, analyzeScreenIn } from '../core/ledgroup';
import { PortPanel, groupAnalysisOf, portPanels, consoleSummary } from '../core/ledports';
import { BACKUP_COLOR } from '../core/diagram';
import { Touch, snapBox } from '../core/ledsnap';
import { creativeScene, kindTag, pixelScene, powerScene, signalScene } from '../core/ledview';
import { sceneLegend, sceneSvg } from './sceneSvg';
import { ScreenWiring, screenWiringOf } from '../core/ledwiring';
import { LED_PATTERN_MODES, LedPattern, SOLID_PRESETS, ledPatternOf } from '../core/ledpattern';
import { renderScreenPattern } from './ledScreenPattern';
import { boardsPanel, outletPick } from './boardsPanel';
import { CHAIN_COLORS, inputChoices } from '../core/wiring';
import { cabinetsFromJson, cabinetsToJson, deriveRes, newCustomCabinet, validateCabinet } from '../core/ledcabinet';
import { AppCtx, Tab, big, h, labelled, n, pick, s, toggle } from './dom';

const SNAP = 50;       // mm
const SCREEN_COLORS = ['#3db8ff', '#7ddc5a', '#ffb020', '#e85ad6', '#5af0d0', '#ff8a3d', '#a78bfa', '#ffd23d'];
const KIND_LABEL: Record<CabinetDef['kind'], string> = { rect: 'retângulo', triangle: 'triângulo', quarter: 'quarto de círculo', strip: 'tira' };
const mfmt = (mm: number): string => (mm >= 1000 ? `${n(mm / 1000, 2)} m` : `${Math.round(mm)} mm`);

export function createLedProjectTab(host: HTMLElement, ctx: AppCtx, pieces: CabinetDef[]): Tab {
  let screenId = '';
  let cabId = '';
  let sel = '';
  let view: 'mm' | 'canvas' | 'gfx' | 'px' | 'signal' | 'power' | 'live' = 'mm';
  let gfxMode: 'offsets' | 'final' = 'offsets';
  let nextRot: Piece['rot'] = 0;   // orientação das peças novas
  let nextMirror = false;
  let editing = '';   // id do cabinet genérico em edição

  const lpOf = (): LedProject => ledProjectOf(ctx.project());
  const cabs = (): CabinetDef[] => cabinetList(ctx.project(), ctx.cat, pieces);
  /** Altera o projeto LED: guarda para anular, aplica, grava e redesenha. */
  const edit = (fn: (lp: LedProject) => void): void => {
    ctx.commit();
    const lp = lpOf();
    fn(lp);
    ctx.project().ledProject = lp;
    ctx.changed();
  };
  /** Envia o ecrã para o 3D (só geometria); o que não for uma grelha completa fica por enviar, com o motivo. */
  const sendToScene = (scr: LedScreen): void => {
    const g = gridOf(scr, cabs(), ctx.cat);
    if (!g.ok) {
      // Não é uma grelha de um só modelo: vai como forma LED, com os polígonos reais das peças.
      ctx.commit();
      const sh = sendShape(ctx.project(), ctx.cat, scr.id, pieces);
      ctx.changed();
      ctx.toast(sh.ok ? `${sh.created ? 'Enviado' : 'Atualizado'} como forma LED (${g.reason}): ${scr.name}.` : `Não enviado — ${sh.reason}.`, !sh.ok);
      return;
    }
    ctx.commit();
    const r = sendScreen(ctx.project(), ctx.cat, scr.id, pieces);
    ctx.changed();
    ctx.toast(r.ok ? `${r.created ? 'Enviado para o 3D' : 'Atualizado no 3D'}: ${scr.name} (${g.cols} × ${g.rows}).` : `Não enviado — ${r.reason}.`, !r.ok);
  };
  let syncFps = 25, syncSecs = 10, pxMode: PixeraMode = 'screen';
  const safe = (t: string): string => t.replace(/[^\p{L}\p{N} ._-]+/gu, '').trim() || 'LED';
  /** Ecrãs do canvas (px) para o vídeo de sync, com o nome que cada um tem no projeto. */
  const syncScreens = (lp: LedProject, all: CabinetDef[]) => {
    const lay = layoutCanvas(lp.screens, all, lp.canvas.gap);
    return { w: lay.w, h: lay.h, screens: lay.screens.map((x, i) => ({ name: lp.screens[i].name, x: x.x, y: x.y, w: x.w, h: x.h })).filter((x) => x.w > 0) };
  };
  function exportPanel(lp: LedProject, all: CabinetDef[]): HTMLElement {
    const any = lp.screens.some((x) => x.pieces.length), name = safe(ctx.project().meta.name || 'Smart Sim');
    const busy = (b: HTMLButtonElement, text: string): ((f: number) => void) => (f) => { b.textContent = `${text} ${Math.round(f * 100)} %`; };
    const run = (b: HTMLButtonElement, label: string, job: (progress: (f: number) => void) => Promise<void>): void => {
      b.disabled = true;
      job(busy(b, label)).catch((e: unknown) => ctx.toast(e instanceof Error ? e.message : String(e), true)).finally(() => { b.disabled = false; b.textContent = label; });
    };
    const base = syncScreens(lp, all), video = (): Parameters<typeof encodeSyncVideo>[0] => ({ w: base.w, h: base.h, fps: syncFps, seconds: syncSecs, screens: base.screens, title: name });
    const bResolume = h('button', { disabled: !any, title: 'Advanced Output do Resolume: canvas dos ecrãs e uma slice por controladora. Importa em Output › Advanced Output › Presets.', onclick: () => {
      const r = ledResolume(ctx.project(), ctx.cat, pieces);
      if (!r) return ctx.toast('Não há ecrãs com peças para exportar.', true);
      ctx.download(`${name}_led_resolume.xml`, ledResolumeXml(name, r), 'application/xml');
      ctx.toast(`Resolume: canvas ${r.size[0]} × ${r.size[1]} px, ${r.slices.length} slice(s) (${r.slices.map((s) => s.name).join(' | ')}).`);
    } }, 'Resolume (XML)');
    const bPixera = h('button', { disabled: !any, title: 'Script Node que cria os screens no Pixera pela API (JSON/TCP em modo «dl»): tamanho em metros e resolução em px vindos dos cabinets. Corre-se com: node pixera_screens.mjs [host] [porta].', onclick: () => {
      const s = ledPixera(ctx.project(), ctx.cat, pxMode, pieces);
      if (!s.length) return ctx.toast('Não há ecrãs com peças para exportar.', true);
      ctx.download('pixera_screens.mjs', pixeraScript(s, '127.0.0.1', 1400), 'text/javascript');
      ctx.toast(`Pixera: script para criar ${s.length} screen(s). No Pixera define a porta da API como «JSON/TCP (dl)» e reinicia; depois: node pixera_screens.mjs <host> <porta>.`);
    } }, 'Pixera (script)');
    const bScr = h('button', { disabled: !any, title: 'Ficheiros de ecrã do NovaLCT (.scr), um por controladora, com cada cabinet na porta, na ordem e na posição do pixel map. Carrega-se no NovaLCT em Screen Configuration › Load.', onclick: () => {
      const files = ledScr(ctx.project(), ctx.cat, pieces);
      if (!files.length) return ctx.toast('Não há ecrãs com peças para exportar.', true);
      const warn = [...new Set(files.flatMap((f) => f.warnings))];
      if (files.length === 1) ctx.download(files[0].name, new Uint8Array(files[0].data), 'application/octet-stream'); else ctx.download(`${name}_led_novalct_scr.zip`, new Uint8Array(zip(files.map((f) => ({ name: f.name, data: f.data })))), 'application/zip');
      ctx.toast(`NovaLCT: ${files.length} ficheiro(s) .scr, ${files.reduce((t, f) => t + f.cabinets, 0)} cabinets.${warn.length ? ' ' + warn.join(' ') : ''}`, warn.length > 0);
    } }, 'NovaLCT (.scr)');
    /** Pede o projeto-modelo do utilizador (as controladoras e a biblioteca de cabinets vêm dele) e corre o trabalho com os seus bytes. */
    const withTemplate = (b: HTMLButtonElement, label: string, accept: string, job: (tpl: Uint8Array) => Promise<void>): void => {
      const inp = h('input', { type: 'file', accept });
      inp.addEventListener('change', () => {
        const f = inp.files?.[0];
        if (!f) return;
        b.disabled = true; b.textContent = `${label}…`;
        f.arrayBuffer().then((buf) => job(new Uint8Array(buf))).catch((e: unknown) => ctx.toast(e instanceof Error ? e.message : String(e), true)).finally(() => { b.disabled = false; b.textContent = label; });
      });
      inp.click();
    };
    const bVmp = h('button', { disabled: !any, title: 'Projeto do VMP COEX (.nprj): escolhe um .nprj teu, já com as controladoras e os cabinets na biblioteca, e o layout de cada controladora é reescrito com os cabinets do LED Project. Mantém o resto do modelo.', onclick: () => withTemplate(bVmp, 'VMP COEX (.nprj)', '.nprj', async (tpl) => {
      const r = await ledVmp(ctx.project(), ctx.cat, tpl, pieces);
      ctx.download(`${name}_led_vmp.nprj`, new Uint8Array(r.data), 'application/octet-stream');
      ctx.toast(`VMP: ${r.cabinets} cabinets em ${r.devices} controladora(s). ${r.warnings.join(' ')}`, r.warnings.length > 1);
    }) }, 'VMP COEX (.nprj)');
    const bSrcx = h('button', { disabled: !any, title: 'Projeto do SmartLCT (.srcx): escolhe um .srcx teu como modelo e a cena é reescrita com os cabinets do LED Project, um ficheiro por controladora.', onclick: () => withTemplate(bSrcx, 'SmartLCT (.srcx)', '.srcx', async (tpl) => {
      const r = await ledSrcx(ctx.project(), ctx.cat, tpl, pieces);
      if (r.files.length === 1) ctx.download(r.files[0].name, new Uint8Array(r.files[0].data), 'application/octet-stream');
      else ctx.download(`${name}_led_smartlct_srcx.zip`, new Uint8Array(zip(r.files)), 'application/zip');
      ctx.toast(`SmartLCT: ${r.files.length} ficheiro(s) .srcx. ${r.warnings.join(' ')}`, r.warnings.length > 1);
    }) }, 'SmartLCT (.srcx)');
    const bPng = h('button', { disabled: !any, title: 'Test pattern de cada ecrã na resolução real, em PNG (um ficheiro; vários ecrãs vão num zip).', onclick: () => run(bPng, 'PNG por ecrã', async () => {
      const files: { name: string; data: Uint8Array }[] = [];
      for (const s of lp.screens) {
        const r = renderScreenPattern(s, all, ctx.cat, ctx.project().settings);
        if (!r) continue;
        const blob = await new Promise<Blob | null>((ok) => r.canvas.toBlob(ok, 'image/png'));
        if (blob) files.push({ name: `${safe(s.name)}_${r.resX}x${r.resY}.png`, data: new Uint8Array(await blob.arrayBuffer()) });
      }
      if (!files.length) return ctx.toast('Não há ecrãs com peças para exportar.', true);
      if (files.length === 1) ctx.download(files[0].name, new Uint8Array(files[0].data), 'image/png');
      else ctx.download(`${name}_led_png.zip`, new Uint8Array(zip(files)), 'application/zip');
    }) }, 'PNG por ecrã');
    const bVideo = h('button', { class: 'primary', disabled: !any, title: 'MP4 gerado frame a frame: fps constante e exatamente duração × fps frames. Contador, timecode, flash a cada segundo, barra em movimento e bits do n.º do frame em cada ecrã.', onclick: () => run(bVideo, 'Vídeo de sync (MP4)', async (p) => {
      const r = await encodeSyncVideo({ ...video(), onProgress: p });
      ctx.download(`${name}_led_sync_${r.w}x${r.h}_${r.fps}fps.mp4`, r.data, 'video/mp4');
      ctx.toast(`Vídeo de sync: ${r.frames} frames a ${r.fps} fps, ${r.w} × ${r.h} px (${r.codec}).`);
    }) }, 'Vídeo de sync (MP4)');
    const bSeq = h('button', { disabled: !any, title: 'Os mesmos frames em PNG numerados (sync_00000.png…), num zip, para montar o vídeo noutro programa. Até 300 frames.', onclick: () => run(bSeq, 'Sequência de PNG (zip)', async (p) => {
      const r = await syncPngZip({ ...video(), onProgress: p });
      ctx.download(`${name}_led_sync_${syncFps}fps.zip`, r.data, 'application/zip');
      ctx.toast(`Sequência de sync: ${r.frames} PNG, ${syncFps} fps.`);
    }) }, 'Sequência de PNG (zip)');
    return h('div', {},
      h('div', { class: 'inline' }, bResolume, bPng, bScr),
      h('div', { class: 'inline' }, bVmp, bSrcx),
      h('div', { class: 'inline' }, labelled('Pixera', pick([['screen', 'Um screen por ecrã'], ['cabinet', 'Um screen por cabinet']], pxMode, (v) => { pxMode = v as PixeraMode; })), bPixera),
      h('div', { class: 'inline' },
        labelled('fps', pick(SYNC_FPS.map((f): [string, string] => [String(f), `${f} fps`]), String(syncFps), (v) => { syncFps = +v; })),
        labelled('Duração (s)', h('input', { type: 'number', min: '1', max: '600', step: '1', value: syncSecs, onchange: (e: Event) => { syncSecs = Math.max(1, Math.min(600, Math.round(+(e.target as HTMLInputElement).value) || 10)); } }))),
      h('div', { class: 'inline' }, bVideo, bSeq),
      h('p', { class: 'note' }, any ? `Canvas ${base.w} × ${base.h} px.` : 'Sem ecrãs com peças.'));
  }

  const activeScreen = (lp: LedProject): LedScreen | undefined => lp.screens.find((x) => x.id === screenId) ?? lp.screens[0];

  function render(): void {
    host.replaceChildren();
    const lp = lpOf(), all = cabs();
    const scr = activeScreen(lp);
    screenId = scr?.id ?? '';
    if (!cabId || !findCabinet(all, cabId)) cabId = all.find((c) => c.kind === 'rect' && c.category === 'wall')?.id ?? '';
    host.append(left(lp, all, scr), stage(lp, all, scr), right(lp, all, scr));
  }

  // ───────────────────────── esquerda: ecrãs e cabinets
  function left(lp: LedProject, all: CabinetDef[], scr?: LedScreen): HTMLElement {
    const brands = [...new Set(all.map((c) => c.brand))];
    const cab = findCabinet(all, cabId);
    const brand = cab?.brand ?? brands[0];
    const inBrand = all.filter((c) => c.brand === brand);
    const brandSel = pick(brands.map((b): [string, string] => [b, b]), brand, (b) => {
      cabId = all.find((c) => c.brand === b && c.kind === 'rect' && c.category === 'wall')?.id ?? all.find((c) => c.brand === b)?.id ?? cabId;
      render();
    });
    const modelSel = h('select', {}, ...inBrand.map((c) =>
      h('option', { value: c.id }, `${c.model}${c.kind !== 'rect' ? ` · ${KIND_LABEL[c.kind]}` : ''}${c.category === 'floor' ? ' · chão' : ''}`)));
    modelSel.value = cabId;
    modelSel.addEventListener('change', () => { cabId = modelSel.value; render(); });

    return h('aside', { class: 'side' },
      h('h2', {}, 'Ecrãs'),
      h('div', { class: 'pad' },
        h('div', { class: 'lp-screens' }, ...lp.screens.map((x, i) => {
          const t = screenTotals(x, all);
          return h('button', { class: x.id === scr?.id ? 'on' : '', onclick: () => { screenId = x.id; sel = ''; render(); } },
            h('i', { style: `background:${SCREEN_COLORS[i % SCREEN_COLORS.length]}` }), h('b', {}, x.name), h('small', {}, t.pieces ? `${mfmt(t.widthMm)} × ${mfmt(t.heightMm)}` : 'vazio'));
        })),
        h('div', { class: 'inline' },
          h('button', { onclick: () => edit((l) => { const sc = newScreen(`Ecrã ${l.screens.length + 1}`); l.screens.push(sc); screenId = sc.id; sel = ''; }) }, '+ Novo ecrã'),
          h('button', { disabled: !scr, onclick: () => scr && edit((l) => {
            const sc = l.screens.find((x) => x.id === scr.id)!;
            const copy = duplicateScreen(sc, `${sc.name} (cópia)`);
            l.screens.push(copy); screenId = copy.id; sel = '';
          }) }, 'Duplicar'),
          h('button', { disabled: !detectLedwalls(ctx.project(), ctx.cat, pieces).length, title: 'Cria um ecrã para cada ledwall da cena 3D que ainda não está no LED Project', onclick: () => {
            ctx.commit();
            const r = importLedwalls(ctx.project(), ctx.cat, pieces);
            if (r.added) screenId = ledProjectOf(ctx.project()).screens.at(-1)!.id;
            sel = '';
            ctx.changed();
            ctx.toast(`${r.added} ecrã(s) importado(s) do 3D.${r.skipped.length ? ` ${r.skipped.join(' ')}` : ''}${r.notes.length ? ` ${r.notes.join(' ')}` : ''}`, !r.added);
          } }, `Importar do 3D (${detectLedwalls(ctx.project(), ctx.cat, pieces).length})`)),
        scr && labelled('Nome do ecrã', h('input', { type: 'text', value: scr.name, onchange: (e: Event) => edit((l) => { l.screens.find((x) => x.id === scr.id)!.name = (e.target as HTMLInputElement).value.trim() || scr.name; }) })),
        scr && h('button', { onclick: () => edit((l) => { l.screens = l.screens.filter((x) => x.id !== scr.id); screenId = ''; sel = ''; }) }, 'Apagar ecrã'),
        !lp.screens.length && h('p', { class: 'note' }, 'Cria um ecrã e clica no desenho para ir colocando cabinets.')),
      h('h2', {}, 'Exportar'),
      h('div', { class: 'pad' }, exportPanel(lp, all)),
      h('h2', {}, 'Cabinet a colocar'),
      h('div', { class: 'pad' },
        labelled('Marca', brandSel), labelled('Modelo', modelSel),
        cab && h('p', { class: 'note' }, `${cab.w} × ${cab.h} × ${cab.d} mm · ${cab.res[0]} × ${cab.res[1]} px · ${n(cab.kg, 1)} kg · ${n(cab.power.max, 0)} W máx.`
          + (cab.estimate ? ' · valores deduzidos' : '')),
        h('div', { class: 'inline' },
          h('button', { onclick: () => { nextRot = ((nextRot + 90) % 360) as Piece['rot']; render(); } }, `Rodar · ${nextRot}°`),
          h('button', { class: nextMirror ? 'on' : '', onclick: () => { nextMirror = !nextMirror; render(); } }, nextMirror ? 'Espelhado' : 'Espelhar')),
        cab?.floor && h('p', { class: 'note' }, `Chão: ${cab.floor.loadKg ? `${big(cab.floor.loadKg)} kg de carga (dado do fabricante). ` : ''}${cab.floor.note ?? ''}`)),
      h('h2', {}, 'Cabinets genéricos'),
      h('div', { class: 'pad' }, genericPanel(lp, all, cab)),
      );
  }

  function genericPanel(lp: LedProject, all: CabinetDef[], cab?: CabinetDef): HTMLElement {
    const custom = lp.customCabinets.find((c) => c.id === editing);
    const box = h('div', { class: 'lp-gen' });
    box.append(h('div', { class: 'inline' },
      h('button', { onclick: () => { const c = newCustomCabinet(); edit((l) => { l.customCabinets.push(c); }); cabId = c.id; editing = c.id; render(); } }, '+ Novo'),
      h('button', { disabled: !cab, onclick: () => {
        if (!cab) return;
        const c = newCustomCabinet({ ...structuredClone(cab), id: newCustomCabinet().id, brand: 'Genérico', model: `${cab.model} (cópia)`, source: undefined });
        edit((l) => { l.customCabinets.push(c); }); cabId = c.id; editing = c.id; render();
      } }, 'Copiar do atual')));
    box.append(h('div', { class: 'inline' },
      h('button', { disabled: !lp.customCabinets.length, onclick: () => ctx.download('smartsim-cabinets.json', cabinetsToJson(lp.customCabinets), 'application/json') }, 'Exportar…'),
      h('button', { onclick: () => importCabinets() }, 'Importar…')));
    if (lp.customCabinets.length) {
      box.append(pick([['', '— editar um genérico —'], ...lp.customCabinets.map((c): [string, string] => [c.id, `${c.brand} ${c.model}`])], editing, (v) => { editing = v; if (v) cabId = v; render(); }));
    }
    if (custom) box.append(genericForm(custom));
    return box;
  }

  function importCabinets(): void {
    const inp = h('input', { type: 'file', accept: '.json,application/json' });
    inp.addEventListener('change', async () => {
      const f = inp.files?.[0];
      if (!f) return;
      const { cabinets, errors } = cabinetsFromJson(await f.text());
      if (cabinets.length) edit((l) => {
        const have = new Set(l.customCabinets.map((c) => c.id));
        for (const c of cabinets) { let id = c.id; for (let k = 2; have.has(id); k++) id = `${c.id}-${k}`; have.add(id); l.customCabinets.push({ ...c, id }); }
      });
      ctx.toast(`${cabinets.length} cabinet(s) importado(s)${errors.length ? `; ${errors.length} ignorado(s): ${errors[0]}` : ''}.`, !cabinets.length);
    });
    inp.click();
  }

  function genericForm(c: CabinetDef): HTMLElement {
    const draft: CabinetDef = structuredClone(c);
    const msgs = h('div', { class: 'note lp-msgs' });
    const num = (label: string, get: () => number, set: (v: number) => void, step = 1): HTMLElement => labelled(label, h('input', {
      type: 'number', step, value: get(), onchange: (e: Event) => { set(+(e.target as HTMLInputElement).value); refresh(); },
    }));
    const refresh = (): void => { msgs.textContent = validateCabinet(draft).join(' '); };
    const resIn = (i: 0 | 1): HTMLElement => num(i ? 'Resolução V (px)' : 'Resolução H (px)', () => draft.res[i], (v) => { draft.res[i] = Math.round(v); });
    refresh();
    return h('div', { class: 'lp-form' },
      labelled('Marca', h('input', { type: 'text', value: draft.brand, onchange: (e: Event) => { draft.brand = (e.target as HTMLInputElement).value; refresh(); } })),
      labelled('Modelo', h('input', { type: 'text', value: draft.model, onchange: (e: Event) => { draft.model = (e.target as HTMLInputElement).value; refresh(); } })),
      labelled('Forma', pick((Object.keys(KIND_LABEL) as CabinetDef['kind'][]).map((k): [string, string] => [k, KIND_LABEL[k]]), draft.kind, (v) => { draft.kind = v as CabinetDef['kind']; }), 'Triângulo e quarto de círculo: as medidas e a resolução são as da caixa que os envolve.'),
      h('div', { class: 'inline' }, num('Largura (mm)', () => draft.w, (v) => { draft.w = v; }), num('Altura (mm)', () => draft.h, (v) => { draft.h = v; })),
      h('div', { class: 'inline' }, num('Profund. (mm)', () => draft.d, (v) => { draft.d = v; }), num('Passo real (mm)', () => draft.pitch, (v) => { draft.pitch = v; }, 0.001)),
      h('div', { class: 'inline' }, resIn(0), resIn(1)),
      h('button', { onclick: () => { draft.res = deriveRes(draft.w, draft.h, draft.pitch); edit((l) => { Object.assign(l.customCabinets.find((x) => x.id === c.id)!, { res: draft.res }); }); render(); } }, 'Calcular resolução pelo passo'),
      h('div', { class: 'inline' }, num('Peso (kg)', () => draft.kg, (v) => { draft.kg = v; }, 0.1), labelled('Categoria', pick([['wall', 'Parede'], ['floor', 'Chão']], draft.category, (v) => { draft.category = v as 'wall' | 'floor'; }))),
      h('div', { class: 'inline' }, num('Potência máx. (W)', () => draft.power.max, (v) => { draft.power.max = v; }), num('Potência média (W)', () => draft.power.avg, (v) => { draft.power.avg = v; })),
      msgs,
      h('div', { class: 'inline' },
        h('button', { class: 'primary', onclick: () => {
          const bad = validateCabinet(draft).filter((m) => !m.startsWith('O passo'));
          if (bad.length) { ctx.toast(bad[0], true); return; }
          edit((l) => { const i = l.customCabinets.findIndex((x) => x.id === c.id); if (i >= 0) l.customCabinets[i] = { ...draft, estimate: true }; });
          render();
        } }, 'Guardar'),
        h('button', { onclick: () => {
          edit((l) => { l.customCabinets = l.customCabinets.filter((x) => x.id !== c.id); });
          editing = ''; render();
        } }, 'Apagar')));
  }

  // ───────────────────────── centro: desenho em mm e canvas em px
  function stage(lp: LedProject, all: CabinetDef[], scr?: LedScreen): HTMLElement {
    const head = h('div', { class: 'lp-head' },
      toggle([['mm', 'Design'], ['canvas', 'Canvas'], ['gfx', 'Criativos'], ['signal', 'Signal'], ['power', 'Power'], ['px', 'Pixel map'], ['live', 'Show Live']], view, (v) => { view = v as typeof view; render(); }),
      view === 'gfx' ? toggle([['offsets', 'Com offsets'], ['final', 'Formato final']], gfxMode, (v) => { gfxMode = v as typeof gfxMode; render(); }) : null,
      h('span', { class: 'spacer' }),
      scr && scr.pieces.length ? h('button', {
        title: 'Cria (ou atualiza) um ledwall na cena 3D com o painel e a grelha deste ecrã; se não for uma grelha de um só modelo, vai como forma LED com os polígonos das peças. Posição e rotação trabalham-se no 3D; reenviar não as altera.',
        onclick: () => sendToScene(scr),
      }, 'Enviar para o 3D') : null,
      scr && scr.pieces.length ? h('button', {
        class: scr.patternOn ? 'primary' : '', title: 'Mostra no centro só o test pattern deste ecrã, nas formas das peças',
        onclick: () => edit((l) => { const x = l.screens.find((q) => q.id === scr.id); if (x) { if (x.patternOn) delete x.patternOn; else x.patternOn = true; } }),
      }, scr.patternOn ? 'Test pattern: ligado' : 'Test pattern: desligado') : null,
      scr && view === 'mm' && !scr.patternOn && h('button', { disabled: !sel, onclick: () => sel && edit((l) => { rot(l, scr.id, sel); }) }, 'Rodar 90°'),
      scr && view === 'mm' && !scr.patternOn && h('button', { disabled: !sel, onclick: () => sel && edit((l) => { const p = l.screens.find((x) => x.id === scr.id)?.pieces.find((q) => q.id === sel); if (p) p.mirror = !p.mirror; }) }, 'Espelhar'),
      scr && view === 'mm' && !scr.patternOn && h('button', { disabled: !sel, onclick: () => deleteSel() }, 'Apagar peça'));
    if (scr?.patternOn && scr.pieces.length) return h('div', { class: 'stage lp-stage' }, head, patternBody(scr, all));
    if (view === 'mm') return h('div', { class: 'stage lp-stage' }, head, drawMm(lp, all, scr));
    if (view === 'live') return h('div', { class: 'stage lp-stage' }, head, liveBody(lp, all));
    const set = ctx.project().settings;
    const sc = view === 'gfx' ? creativeScene(lp, all, gfxMode)
      : view === 'px' || view === 'canvas' ? pixelScene(lp, all, ctx.cat, set, view === 'canvas' ? 'canvas' : 'dist')
      : !scr ? null : view === 'signal' ? signalScene(scr, all, ctx.cat, set, analyzeScreenIn(lp, scr, all, ctx.cat, set)) : powerScene(scr, all, ctx.cat, set, ctx.analysis().power);
    const blank = view === 'px' || view === 'canvas' || view === 'gfx' ? 'O canvas cresce à medida que acrescentas cabinets.' : scr ? 'Sem peças reconhecidas neste ecrã.' : 'Cria um ecrã (à esquerda) para ver as ligações.';
    return h('div', { class: 'stage lp-stage' }, head, sc
      ? h('div', { class: 'lp-scene' }, h('div', { class: 'lp-wrap' }, sceneSvg(sc)), sceneLegend(sc.legend))
      : h('div', { class: 'blank' }, blank));
  }

  // ── Show Live: maqueta com um vídeo/imagem a correr, para mostrar ao cliente ──────────────
  const MAX_LIVE_MB = 60;
  let liveFile: { file: File; kind: LiveMedia['kind']; el: HTMLVideoElement | HTMLImageElement; url: string } | null = null;
  const liveDraw = new Function(`${LIVE_RUNTIME}; return liveDraw;`)() as (g: CanvasRenderingContext2D, m: unknown, media: unknown, t: number) => void;

  /** Larga a média atual: pára o vídeo (senão continua a descodificar em segundo plano) e liberta o URL. */
  function dropLive(): void {
    if (!liveFile) return;
    if (liveFile.el instanceof HTMLVideoElement) { liveFile.el.pause(); liveFile.el.removeAttribute('src'); liveFile.el.load(); }
    URL.revokeObjectURL(liveFile.url);
    liveFile = null;
  }

  function loadLive(file: File): void {
    dropLive();
    const url = URL.createObjectURL(file), isVideo = file.type.startsWith('video/') || (!file.type.startsWith('image/') && /\.(mp4|m4v|mov|mkv|webm|ogv|avi)$/i.test(file.name));
    const el = isVideo ? Object.assign(document.createElement('video'), { muted: true, loop: true, playsInline: true, src: url }) : Object.assign(new Image(), { src: url });
    if (isVideo) void (el as HTMLVideoElement).play().catch(() => undefined);
    liveFile = { file, kind: isVideo ? 'video' : 'image', el, url };
    render();
  }

  function liveBody(lp: LedProject, all: CabinetDef[]): HTMLElement {
    const model = liveModel(ctx.project(), ctx.cat, pieces);
    if (!model.screens.length) return h('div', { class: 'blank' }, 'Acrescenta cabinets a um ecrã para ver a maqueta.');
    const canvas = h('canvas', { width: model.w, height: model.h, class: 'lp-pat' });
    const g = canvas.getContext('2d')!;
    const paint = (t: number): void => {
      const f = liveFile, el = f?.el;
      const w = el instanceof HTMLVideoElement ? el.videoWidth : el?.naturalWidth, hh = el instanceof HTMLVideoElement ? el.videoHeight : el?.naturalHeight;
      liveDraw(g, model, f && w && hh ? { el, w, h: hh } : null, t / 1000);
    };
    const tick = (t: number): void => {
      if (!canvas.isConnected) return;
      paint(t);
      requestAnimationFrame(tick);
    };
    paint(0);   // o primeiro fotograma não espera pelo requestAnimationFrame
    requestAnimationFrame(tick);
    const input = h('input', { type: 'file', accept: 'video/*,image/*', hidden: true, onchange: (e: Event) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) loadLive(f); } });
    const exportHtml = async (): Promise<void> => {
      let media: LiveMedia | null = null;
      if (liveFile) {
        if (liveFile.file.size > MAX_LIVE_MB * 1024 * 1024) return ctx.toast(`O ficheiro tem mais de ${MAX_LIVE_MB} MB: reduz o vídeo antes de o embeber.`, true);
        const dataUrl = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(liveFile!.file); });
        media = { kind: liveFile.kind, dataUrl };
      }
      const name = safe(ctx.project().meta.name || 'Smart Sim');
      ctx.download(`${name}_show_live.html`, liveHtml(model, media, `${ctx.project().meta.name || 'Smart Sim'} — Show Live`), 'text/html');
      ctx.toast(media ? 'HTML do cliente exportado com o vídeo embebido.' : 'HTML do cliente exportado (sem média: mostra um padrão de teste).');
    };
    return h('div', { class: 'lp-wrap lp-patwrap' }, canvas,
      h('div', { class: 'actions wrap' },
        h('button', { onclick: () => (input as HTMLInputElement).click() }, liveFile ? 'Trocar vídeo / imagem…' : 'Carregar vídeo / imagem…'),
        liveFile ? h('button', { onclick: () => { dropLive(); render(); } }, 'Remover') : null,
        h('button', { class: 'primary', onclick: () => void exportHtml() }, 'Exportar HTML do cliente'), input),
      h('small', { class: 'note' }, `${big(model.w)} × ${big(model.h)} px — o conteúdo cobre o canvas todo e cada ecrã mostra a sua parte. O HTML é um só ficheiro, sem ligação à rede, que repete o vídeo e abre em ecrã inteiro com duplo clique.`));
  }

  /** Centro com o pattern ligado: só o pattern, à resolução do ecrã, ajustado à área. */
  function patternBody(scr: LedScreen, all: CabinetDef[]): HTMLElement {
    const r = renderScreenPattern(scr, all, ctx.cat, ctx.project().settings, 1600, analyzeScreenIn(lpOf(), scr, all, ctx.cat, ctx.project().settings));
    if (!r) return h('div', { class: 'blank' }, 'Sem peças reconhecidas neste ecrã.');
    r.canvas.className = 'lp-pat';
    return h('div', { class: 'lp-wrap lp-patwrap' }, r.canvas, h('small', { class: 'note' }, `${big(r.resX)} × ${big(r.resY)} px`));
  }

  const rot = (l: LedProject, sid: string, pid: string): void => {
    const p = l.screens.find((x) => x.id === sid)?.pieces.find((q) => q.id === pid);
    if (p) p.rot = ((p.rot + 90) % 360) as Piece['rot'];
  };
  function deleteSel(): boolean {
    if (!sel || !screenId) return false;
    const id = sel, sid = screenId;
    sel = '';
    edit((l) => { const sc = l.screens.find((x) => x.id === sid); if (sc) sc.pieces = sc.pieces.filter((p) => p.id !== id); });
    return true;
  }

  /** Posição final da peça: encosta aos vizinhos (íman de 10 px do ecrã) ou cai na grelha; Alt = livre. */
  function snapAt(svg: SVGSVGElement, x: number, y: number, w: number, h2: number, others: { x: number; y: number; w: number; h: number }[], free = false): { x: number; y: number; touches: Touch[] } {
    if (free) return { x, y, touches: [] };
    const k = svg.getScreenCTM()?.a || 0.1;
    return snapBox({ x, y, w, h: h2 }, others, { grid: SNAP, magnet: Math.min(250, Math.max(40, 10 / k)) });
  }

  function drawMm(lp: LedProject, all: CabinetDef[], scr?: LedScreen): HTMLElement {
    if (!scr) return h('div', { class: 'blank' }, 'Cria um ecrã (à esquerda) para começar a desenhar.');
    const t = screenTotals(scr, all);
    const boxes = scr.pieces.map((p) => { const c = findCabinet(all, p.cabinet); return { p, c, b: c ? pieceBox(p, c) : { x: p.x, y: p.y, w: 500, h: 500 } }; });
    const minX = boxes.length ? Math.min(...boxes.map((o) => o.b.x)) : 0, minY = boxes.length ? Math.min(...boxes.map((o) => o.b.y)) : 0;
    const maxX = boxes.length ? Math.max(...boxes.map((o) => o.b.x + o.b.w)) : 0, maxY = boxes.length ? Math.max(...boxes.map((o) => o.b.y + o.b.h)) : 0;
    const x0 = Math.min(0, minX) - 600, x1 = Math.max(maxX + 1500, 3000), y0 = Math.min(0, minY) - 700, y1 = Math.max(maxY + 1000, 2000);
    const vw = x1 - x0, vh = y1 - y0, fs = vw / 70;   // tamanho de letra relativo ao desenho
    const svg = s('svg', { class: 'lp-svg', viewBox: `${x0} ${-y1} ${vw} ${vh}`, preserveAspectRatio: 'xMidYMid meet' });
    const sc = SCREEN_COLORS[Math.max(0, lp.screens.findIndex((x) => x.id === scr.id)) % SCREEN_COLORS.length];
    // grelha de 500 mm
    for (let gx = Math.ceil(x0 / 500) * 500; gx < x1; gx += 500) svg.append(s('line', { x1: gx, y1: -y1, x2: gx, y2: -y0, class: 'lp-grid' }));
    for (let gy = Math.ceil(y0 / 500) * 500; gy < y1; gy += 500) svg.append(s('line', { x1: x0, y1: -gy, x2: x1, y2: -gy, class: 'lp-grid' }));
    svg.append(s('line', { x1: x0, y1: 0, x2: x1, y2: 0, class: 'lp-axis' }), s('line', { x1: 0, y1: -y1, x2: 0, y2: -y0, class: 'lp-axis' }));
    const overl = new Set(t.overlaps.flat());
    boxes.forEach(({ p, c, b }, i) => {
      const bad = !c;
      const col = bad ? '#ff6b5e' : sc;
      const g = s('g', { class: `lp-piece${p.id === sel ? ' sel' : ''}${overl.has(p.id) ? ' over' : ''}${bad ? ' miss' : ''}` });
      const pts = c ? piecePolygon(p, c).map(([x, y]) => `${x},${-y}`).join(' ') : `${b.x},${-b.y} ${b.x + b.w},${-b.y} ${b.x + b.w},${-(b.y + b.h)} ${b.x},${-(b.y + b.h)}`;
      // Etiqueta no centro do polígono (média dos vértices), para cair dentro de um triângulo ou de um quarto de círculo.
      const poly = c ? piecePolygon(p, c) : [];
      const lx = poly.length && c && c.kind !== 'rect' && c.kind !== 'strip' ? poly.reduce((a, q) => a + q[0], 0) / poly.length : b.x + b.w / 2;
      const ly = poly.length && c && c.kind !== 'rect' && c.kind !== 'strip' ? poly.reduce((a, q) => a + q[1], 0) / poly.length : b.y + b.h / 2;
      g.append(
        s('polygon', { points: pts, fill: col, 'fill-opacity': bad ? 0.35 : 0.28, stroke: col, 'stroke-width': fs / 6, 'stroke-linejoin': 'round' }),
        s('text', { x: lx, y: -ly + fs / 3, 'font-size': fs, 'text-anchor': 'middle', class: 'lp-label' }, bad ? '?' : String(i + 1)));
      if (c && kindTag(c)) g.append(s('text', { x: lx, y: -ly + fs * 1.5, 'font-size': fs * 0.62, 'text-anchor': 'middle', class: 'lp-kind' }, kindTag(c)));
      g.addEventListener('pointerdown', (e: PointerEvent) => startDrag(e, svg, g, scr.id, p, b, boxes.filter((o) => o.p.id !== p.id).map((o) => o.b)));
      svg.append(g);
    });
    // cotas
    if (t.pieces) {
      const cx0 = minX, cx1 = maxX, cy0 = minY, cy1 = maxY, o = fs * 1.6;
      svg.append(
        s('line', { x1: cx0, y1: -(cy0 - o), x2: cx1, y2: -(cy0 - o), class: 'lp-dim' }),
        s('text', { x: (cx0 + cx1) / 2, y: -(cy0 - o) + fs * 1.2, 'font-size': fs, 'text-anchor': 'middle', class: 'lp-dimt' }, t.mixedPitch ? mfmt(t.widthMm) : `${mfmt(t.widthMm)} · ${big(t.resX)} px`),
        s('line', { x1: cx0 - o, y1: -cy0, x2: cx0 - o, y2: -cy1, class: 'lp-dim' }),
        s('text', { x: cx0 - o - fs / 2, y: -(cy0 + cy1) / 2, 'font-size': fs, 'text-anchor': 'middle', transform: `rotate(-90 ${cx0 - o - fs / 2} ${-(cy0 + cy1) / 2})`, class: 'lp-dimt' }, t.mixedPitch ? mfmt(t.heightMm) : `${mfmt(t.heightMm)} · ${big(t.resY)} px`));
    }
    svg.addEventListener('pointerdown', (e: PointerEvent) => {
      if ((e.target as Element).closest('.lp-piece')) return;
      sel = '';
      const cab = findCabinet(all, cabId);
      if (!cab) { render(); ctx.toast('Escolhe um cabinet para colocar.', true); return; }
      const proto: Piece = { ...newPiece(cab.id, 0, 0), rot: nextRot, mirror: nextMirror }, fb = pieceBox(proto, cab);
      const [mx, my] = toMm(svg, e);
      const { x: px, y: py } = snapAt(svg, mx - fb.w / 2, my - fb.h / 2, fb.w, fb.h, boxes.map((o) => o.b), e.altKey);
      const np: Piece = { ...proto, x: px, y: py };
      edit((l) => { l.screens.find((x) => x.id === scr.id)?.pieces.push(np); });
      sel = np.id; render();
    });
    return h('div', { class: 'lp-wrap' }, svg);
  }

  function toMm(svg: SVGSVGElement, e: PointerEvent): [number, number] {
    const m = svg.getScreenCTM();
    if (!m) return [0, 0];
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return [pt.x, -pt.y];
  }

  /** Arestas em que a peça arrastada encosta, a destacar enquanto se arrasta. */
  function guides(svg: SVGSVGElement, touches: Touch[]): void {
    svg.querySelectorAll('.lp-snapline').forEach((n) => n.remove());
    for (const t of touches) svg.append(t.axis === 'x'
      ? s('line', { x1: t.at, y1: -t.from, x2: t.at, y2: -t.to, class: 'lp-snapline' })
      : s('line', { x1: t.from, y1: -t.at, x2: t.to, y2: -t.at, class: 'lp-snapline' }));
  }

  function startDrag(e: PointerEvent, svg: SVGSVGElement, g: SVGGElement, sid: string, p: Piece, b: { x: number; y: number; w: number; h: number }, others: typeof b[]): void {
    e.stopPropagation();
    sel = p.id;
    const inv = svg.getScreenCTM()?.inverse();
    if (!inv) return;
    const at = (ev: PointerEvent): [number, number] => { const pt = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(inv); return [pt.x, -pt.y]; };
    const [sx, sy] = at(e);
    let nx = b.x, ny = b.y, moved = false;
    // Durante o arrasto só se move o desenho; o modelo grava-se uma vez, ao largar.
    const move = (ev: PointerEvent): void => {
      const [mx, my] = at(ev);
      const r = snapAt(svg, b.x + (mx - sx), b.y + (my - sy), b.w, b.h, others, ev.altKey);
      [nx, ny] = [r.x, r.y];
      moved = moved || nx !== b.x || ny !== b.y;
      g.setAttribute('transform', `translate(${nx - b.x} ${-(ny - b.y)})`);
      guides(svg, r.touches);
    };
    const up = (): void => {
      guides(svg, []);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved) edit((l) => { const pc = l.screens.find((x) => x.id === sid)?.pieces.find((q) => q.id === p.id); if (pc) { pc.x = nx; pc.y = ny; } });
      else render();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  // ───────────────────────── direita: totais ao vivo
  function right(lp: LedProject, all: CabinetDef[], scr?: LedScreen): HTMLElement {
    const t = scr ? screenTotals(scr, all) : undefined;
    const L = layoutCanvas(lp.screens, all, lp.canvas.gap);
    const row = (k: string, v: string): HTMLElement => h('div', { class: 'lp-row' }, h('span', {}, k), h('b', {}, v));
    return h('aside', { class: 'side right' },
      h('h2', {}, scr ? scr.name : 'Totais'),
      h('div', { class: 'pad' },
        t ? h('div', {},
          row('Tamanho', t.pieces ? `${mfmt(t.widthMm)} × ${mfmt(t.heightMm)}` : '—'),
          row('Resolução', t.pieces && !t.mixedPitch ? `${big(t.resX)} × ${big(t.resY)} px` : '—'),
          row('Cabinets', String(t.pieces)),
          row('Área', `${n(t.areaM2, 2)} m²`),
          row('Peso', `${n(t.kg, 1)} kg`),
          row('Potência máx.', `${big(t.powerMaxW)} W`),
          row('Potência média', `${big(t.powerAvgW)} W`),
          ...t.byCabinet.map((b) => row(findCabinet(all, b.id)?.model ?? b.id, `× ${b.count}`)),
          ...t.warnings.map((w) => h('p', { class: 'note lp-warn' }, `⚠ ${w}`))) : h('p', { class: 'note' }, 'Sem ecrãs.')),
      ...(scr && t?.pieces ? [...wiringPanels(scr, all), ...patternPanel(scr)] : []),
      h('h2', {}, 'Canvas total'),
      h('div', { class: 'pad' },
        row('Tamanho', L.w ? `${big(L.w)} × ${big(L.h)} px` : '—'),
        row('Ecrãs', String(lp.screens.length)),
        labelled('Intervalo entre ecrãs (px)', h('input', { type: 'number', min: 0, step: 8, value: lp.canvas.gap, onchange: (e: Event) => edit((l) => { l.canvas.gap = Math.max(0, +(e.target as HTMLInputElement).value || 0); }) })),
        scr && labelled(`Espaço antes de «${scr.name}» (mm; vazio = o intervalo global)`, h('input', {
          type: 'number', min: 0, step: 10, value: scr.gapMm ?? '', placeholder: 'global',
          onchange: (e: Event) => edit((l) => {
            const x = l.screens.find((q) => q.id === scr.id), v = (e.target as HTMLInputElement).value.trim();
            if (x) { if (v === '' || !Number.isFinite(+v)) delete x.gapMm; else x.gapMm = Math.max(0, +v); }
          }),
        }))));
  }

  // ───────────────────────── direita: sinal e power do ecrã ativo
  /** Altera a cablagem do ecrã (cópia completa e normalizada) e grava. */
  function wedit(sid: string, fn: (w: ScreenWiring) => void): void {
    edit((l) => { const sc = l.screens.find((x) => x.id === sid); if (!sc) return; const w = screenWiringOf(sc); fn(w); sc.wiring = w; });
  }
  const numIn = (value: number, min: number, set: (v: number) => void): HTMLElement =>
    h('input', { type: 'number', min, step: 1, value, onchange: (e: Event) => set(+(e.target as HTMLInputElement).value || 0) });
  const bar = (usage: number): HTMLElement => h('div', { class: 'lp-bar' }, h('i', { class: usage > 1.0001 ? 'over' : '', style: `width:${Math.min(100, usage * 100)}%` }));
  const CORNER_OPTS: [string, string][] = [['bl', 'Em baixo à esquerda'], ['br', 'Em baixo à direita'], ['tl', 'Em cima à esquerda'], ['tr', 'Em cima à direita']];
  const DIR_OPTS: [string, string][] = [['v', 'Por colunas'], ['h', 'Por linhas']];

  // ───────────────────────── direita: test pattern do ecrã ativo
  /** Altera o pattern do ecrã (cópia completa e normalizada) e grava. */
  function pedit(sid: string, fn: (p: LedPattern) => void): void {
    edit((l) => { const sc = l.screens.find((x) => x.id === sid); if (!sc) return; const p = ledPatternOf(sc); fn(p); sc.pattern = p; });
  }

  function patternPanel(scr: LedScreen): HTMLElement[] {
    const P = ledPatternOf(scr), sid = scr.id, G = P.guides;
    const sel = (opts: [string, string][], get: string, set: (p: LedPattern, v: string) => void): HTMLElement =>
      pick(opts, get, (v) => pedit(sid, (p) => set(p, v)));
    const chk = (label: string, get: boolean, set: (p: LedPattern, v: boolean) => void): HTMLElement => {
      const el = h('input', { type: 'checkbox' });
      el.checked = get;
      el.addEventListener('change', () => pedit(sid, (p) => set(p, el.checked)));
      return h('label', { class: 'check' }, el, label);
    };
    const color = (get: string, set: (p: LedPattern, v: string) => void): HTMLElement =>
      h('input', { type: 'color', value: get, onchange: (e: Event) => pedit(sid, (p) => set(p, (e.target as HTMLInputElement).value)) });
    const num = (get: number, min: number, max: number, set: (p: LedPattern, v: number) => void): HTMLElement =>
      h('input', { type: 'number', min, max, step: 1, value: get, onchange: (e: Event) => pedit(sid, (p) => set(p, Math.max(min, Math.min(max, Math.round(+(e.target as HTMLInputElement).value || min))))) });
    const on = h('input', { type: 'checkbox' });
    on.checked = !!scr.patternOn;
    on.addEventListener('change', () => edit((l) => { const x = l.screens.find((q) => q.id === sid); if (x) { if (on.checked) x.patternOn = true; else delete x.patternOn; } }));
    const body: HTMLElement[] = [h('label', { class: 'check' }, on, 'Ativo (mostra só o pattern no centro)')];
    body.push(labelled('Padrão', sel(LED_PATTERN_MODES, P.mode, (p, v) => { p.mode = v as LedPattern['mode']; })));
    if (P.mode === 'checker' && P.colorBy === 'pattern') {
      body.push(labelled('Cores do xadrez', h('div', { class: 'lpcolors' },
        ...P.colors.map((c, i) => color(c, (p, v) => { p.colors[i] = v; })),
        P.colors.length < 4 ? h('button', { class: 'mini', title: 'Mais uma cor', onclick: () => pedit(sid, (p) => { p.colors.push(['#e8590c', '#2f9e44'][p.colors.length - 2]); }) }, '+') : null,
        P.colors.length > 2 ? h('button', { class: 'mini', title: 'Menos uma cor', onclick: () => pedit(sid, (p) => { p.colors.pop(); }) }, '−') : null)));
      body.push(labelled('Quadrados por painel', sel([['1', '1 × 1'], ['2', '2 × 2'], ['4', '4 × 4']], String(P.div), (p, v) => { p.div = +v as 1 | 2 | 4; })));
    }
    if (P.mode === 'bars' || P.mode === 'gray' || P.mode === 'gradient')
      body.push(labelled('Orientação', sel([['v', 'Barras verticais'], ['h', 'Barras horizontais']], P.orient, (p, v) => { p.orient = v as 'h' | 'v'; })));
    if (P.mode === 'gray') body.push(labelled('Degraus', num(P.steps, 2, 64, (p, v) => { p.steps = v; })));
    if (P.mode === 'solid')
      body.push(labelled('Cor', h('div', { class: 'lpcolors' }, color(P.solid, (p, v) => { p.solid = v; }),
        ...SOLID_PRESETS.map(([c, t]) => h('button', { class: 'swatch', title: t, style: `background:${c}`, onclick: () => pedit(sid, (p) => { p.solid = c; }) })))));
    if (P.mode !== 'solid') {
      if (P.mode === 'checker')
        body.push(labelled('Pintar painéis por', sel([['pattern', 'Padrão escolhido'], ['port', 'Porta de dados (S)'], ['circuit', 'Circuito de corrente (CE)']], P.colorBy, (p, v) => { p.colorBy = v as LedPattern['colorBy']; })));
      body.push(
        labelled('Etiqueta de cada peça', sel([['colrow', 'Coluna, linha (linha 1 em cima)'], ['colrowUp', 'Coluna.linha de baixo'], ['port', 'Porta · n.º na cadeia'], ['none', 'Nenhuma']], P.labels, (p, v) => { p.labels = v as LedPattern['labels']; })),
        chk('Percurso do cabo de dados, com o número da porta', P.path, (p, v) => { p.path = v; }),
        h('div', { class: 'grid2' },
          chk('Contorno das peças', G.panelGrid, (p, v) => { p.guides.panelGrid = v; }),
          chk('Contorno do ecrã', G.border, (p, v) => { p.guides.border = v; }),
          chk('Linhas centrais', G.center, (p, v) => { p.guides.center = v; }),
          chk('Diagonais', G.diagonals, (p, v) => { p.guides.diagonals = v; }),
          chk('Círculo central', G.circle, (p, v) => { p.guides.circle = v; }),
          chk('Círculos nos cantos', G.corners, (p, v) => { p.guides.corners = v; })),
        h('div', { class: 'grid2' },
          labelled('Cor das guias', color(P.guideColor, (p, v) => { p.guideColor = v; })),
          labelled('Espessura (px)', num(P.guideWidth, 1, 32, (p, v) => { p.guideWidth = v; }))),
        chk('Nome e resolução ao centro', P.info, (p, v) => { p.info = v; }));
    }
    body.push(h('p', { class: 'note' }, 'Sinais dinâmicos (varrimento, relógio) ficam para a vista 3D.'));
    return [h('h2', {}, 'Test pattern'), h('div', { class: 'pad lp-pattern' }, ...body)];
  }

  function wiringPanels(scr: LedScreen, all: CabinetDef[]): HTMLElement[] {
    const w = screenWiringOf(scr), sid = scr.id;
    const analyses = analyzeLedProject(lpOf(), all, ctx.cat, ctx.project().settings);
    const an = analyses.get(sid) ?? analyzeScreenIn(lpOf(), scr, all, ctx.cat, ctx.project().settings);
    const grp = analyses.has(sid) ? groupAnalysisOf(analyses, sid) : { merged: an, members: 1 };
    const row = (k: string, v: string): HTMLElement => h('div', { class: 'lp-row' }, h('span', {}, k), h('b', {}, v));
    const procs = ctx.cat.db.devices.filter((d) => d.led).sort((a, b) => `${a.brand} ${a.model}`.localeCompare(`${b.brand} ${b.model}`));
    const procOpts = (first: string): [string, string][] => [['', first], ...procs.map((d): [string, string] => [d.id, `${d.brand} ${d.model}`])];
    const chainRow = (i: number, label: string, text: string, usage: number): HTMLElement =>
      h('div', { class: 'lp-chain' }, h('i', { style: `background:${CHAIN_COLORS[i % CHAIN_COLORS.length]}` }), h('span', {}, `${label}${i + 1} · ${text}`), h('b', {}, `${Math.round(usage * 100)} %`), bar(usage));
    const span = (a: number[]): string => (a.length ? (a.length === 1 || a[a.length - 1] - a[0] !== a.length - 1 ? a.map((x) => x + 1).join(', ') : `${a[0] + 1}–${a[a.length - 1] + 1}`) : '—');
    const sum = consoleSummary(an, scr, grp.merged);
    const summary = h('div', { class: 'lp-sum' },
      row('Cabinets', `${sum.connected}/${sum.cabinets} ligados${sum.unconnected ? ` · ${sum.unconnected} sem ligação` : ''}`),
      row('Máx. por porta', String(sum.maxPerPort)),
      row('Portas', `${sum.portsUsed}${sum.portsTotal ? `/${sum.portsTotal}` : ' (sem controladora)'}${sum.overflowPorts ? ` · ${sum.overflowPorts} acima da capacidade` : ''}`),
      row('Resolução', `${big(sum.resX)} × ${big(sum.resY)} px`));
    const panelEl = (p: PortPanel): HTMLElement => h('div', { class: `lp-ports lp-ports-${p.kind}` },
      h('div', { class: 'lp-ports-t' }, h('span', {}, p.title), h('b', {}, p.kind === 'spare' ? 'reserva' : `${p.usedPrimary + p.usedBackup}/${p.ports.length}`)),
      h('div', { class: 'lp-jacks' }, ...p.ports.map((q) => {
        const col = q.role === 'primary' ? CHAIN_COLORS[(q.chain ?? 0) % CHAIN_COLORS.length] : q.role === 'backup' ? BACKUP_COLOR : '';
        const tip = q.role === 'primary' ? `Porta ${q.n} · cadeia S${(q.chain ?? 0) + 1} · ${q.pieces} peças · ${big(q.load)} px` : q.role === 'backup' ? `Porta ${q.n} · backup da cadeia S${(q.chain ?? 0) + 1}` : `Porta ${q.n} · livre`;
        return h('span', { class: `lp-jack lp-jack-${q.role}`, title: tip, style: col ? `background:${col}` : '' }, String(q.n));
      })));
    const units = portPanels(grp.merged).map(panelEl);
    const signal = h('div', { class: 'pad' },
      labelled('Controladora', pick(procOpts('— por escolher —'), w.processor, (v) => wedit(sid, (x) => { x.processor = v; if (!inputChoices(ctx.cat.device(v) ?? null).some((c) => c.id === x.input)) x.input = 'std4k'; }))),
      labelled('Controladoras (mínimo)', numIn(w.controllers, 0, (v) => wedit(sid, (x) => { x.controllers = Math.max(0, Math.round(v)); }))),
      labelled('Frame rate (Hz)', numIn(w.fps, 1, (v) => wedit(sid, (x) => { x.fps = v > 0 ? v : 60; }))),
      labelled('Cor', pick([['8', '8 bit'], ['10', '10 bit']], String(w.bitDepth), (v) => wedit(sid, (x) => { x.bitDepth = v === '10' ? 10 : 8; }))),
      labelled('Sinal de entrada', pick(inputChoices(an.processor).map((c): [string, string] => [c.id, c.label]), w.input, (v) => wedit(sid, (x) => { x.input = v; }))),
      labelled('Início da cadeia', pick(CORNER_OPTS, w.dataStart, (v) => wedit(sid, (x) => { x.dataStart = v as ScreenWiring['dataStart']; }))),
      labelled('Largura máx. do sinal (px, 0 = do sinal de entrada)', numIn(w.srcW, 0, (v) => wedit(sid, (x) => { x.srcW = Math.max(0, Math.round(v)); }))),
      labelled('Altura máx. do sinal (px, 0 = do sinal de entrada)', numIn(w.srcH, 0, (v) => wedit(sid, (x) => { x.srcH = Math.max(0, Math.round(v)); }))),
      labelled('Percurso', pick([['auto', 'Automático — vertical, de baixo para cima'], ...DIR_OPTS], w.dataDir, (v) => wedit(sid, (x) => { x.dataDir = v as ScreenWiring['dataDir']; }))),
      row('Percurso usado', an.dataDir === 'h' ? 'Por linhas (gasta menos portas)' : 'Por colunas'),
      labelled('Backup', pick([['none', 'Sem backup'], ['ports', 'Portas livres da mesma controladora'], ['processor', 'Controladora de backup']], w.backup, (v) => wedit(sid, (x) => { x.backup = v as ScreenWiring['backup']; }))),
      w.backup === 'processor' ? labelled('Modelo de backup', pick(procOpts('A mesma da principal'), w.backupProcessor, (v) => wedit(sid, (x) => { x.backupProcessor = v; }))) : null,
      labelled('Reservas', numIn(w.spares, 0, (v) => wedit(sid, (x) => { x.spares = Math.max(0, Math.round(v)); }))),
      row('Portas usadas', String(an.data.filter((c) => c.pieces.length).length)),
      row('Capacidade por porta', `${big(an.pxPerPort)} px`),
      row('Controladoras', an.processorsNeeded ? String(an.processorsNeeded) : '—'),
      ...an.data.map((c, i) => (c.pieces.length ? chainRow(i, 'S', `${c.pieces.length} peças · ${big(c.load)} px`, c.usage) : null)),
      summary, ...(grp.members > 1 ? [h('p', { class: 'note' }, `Controladoras partilhadas com ${grp.members - 1} ecrã(s) do mesmo grupo de sinal.`)] : []), ...units,
      ...an.warnings.map((m) => h('p', { class: 'note lp-warn' }, `⚠ ${m}`)));
    const power = h('div', { class: 'pad' },
      labelled('Disjuntor do circuito', pick([['10', '10 A'], ['16', '16 A'], ['20', '20 A'], ['32', '32 A'], ['63', '63 A']], String(w.circuitA), (v) => wedit(sid, (x) => { x.circuitA = +v; }))),
      labelled('Início da cadeia', pick(CORNER_OPTS, w.powerStart, (v) => wedit(sid, (x) => { x.powerStart = v as ScreenWiring['powerStart']; }))),
      labelled('Percurso', pick(DIR_OPTS, w.powerDir, (v) => wedit(sid, (x) => { x.powerDir = v as 'v' | 'h'; }))),
      row('Capacidade do circuito', `${big(an.circuitW)} W`),
      row('Circuitos', String(an.power.length)),
      ...an.power.flatMap((c, i) => [chainRow(i, 'CE', `${c.pieces.length} peças · ${big(c.watts)} W · ${n(c.amps, 1)} A`, c.usage), c.pieces.length ? outletPick(ctx, sid, i) : null]),
      ...an.powerWarnings.map((m) => h('p', { class: 'note lp-warn' }, `⚠ ${m}`)));
    return [h('h2', {}, 'Sinal'), signal, h('h2', {}, 'Power'), power, h('h2', {}, 'Quadros elétricos'), h('div', { class: 'pad' }, boardsPanel(ctx, render))];
  }

  return { render, deleteSelected: deleteSel, reset: dropLive };
}
