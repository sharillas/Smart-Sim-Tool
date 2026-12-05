// Aba "LED Project": ecrãs LED desenhados em 2D com cabinets, canvas e totais ao vivo.
// Independente da cena 3D: lê e escreve só `project.ledProject`.
import {
  CabinetDef, LedProject, LedScreen, Piece, cabinetList, findCabinet, ledProjectOf, newPiece, newScreen, pieceBox, screenTotals, snapMm,
} from '../core/ledproject';
import { layoutCanvas } from '../core/ledprojectcanvas';
import { piecePolygon } from '../core/ledshape';
import { cabinetsFromJson, cabinetsToJson, deriveRes, newCustomCabinet, validateCabinet } from '../core/ledcabinet';
import { AppCtx, Tab, big, h, labelled, n, pick, s, toggle } from './dom';

const SNAP = 50;       // mm
const MAGNET = 100;    // mm: distância a que uma peça encosta às vizinhas
const SCREEN_COLORS = ['#3db8ff', '#7ddc5a', '#ffb020', '#e85ad6', '#5af0d0', '#ff8a3d', '#a78bfa', '#ffd23d'];
const KIND_LABEL: Record<CabinetDef['kind'], string> = { rect: 'retângulo', triangle: 'triângulo', quarter: 'quarto de círculo', strip: 'tira' };
const mfmt = (mm: number): string => (mm >= 1000 ? `${n(mm / 1000, 2)} m` : `${Math.round(mm)} mm`);

export interface LedProjectOpts {
  /** Abre a cablagem dos ledwalls da cena 3D (a aba antiga). */
  openLegacy(): void;
}

export function createLedProjectTab(host: HTMLElement, ctx: AppCtx, pieces: CabinetDef[], opts: LedProjectOpts): Tab {
  let screenId = '';
  let cabId = '';
  let sel = '';
  let view: 'mm' | 'px' = 'mm';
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
            const copy = { ...structuredClone(sc), ...newScreen(`${sc.name} (cópia)`) };
            copy.pieces = sc.pieces.map((p) => ({ ...p, id: newPiece('', 0, 0).id }));
            l.screens.push(copy); screenId = copy.id; sel = '';
          }) }, 'Duplicar')),
        scr && labelled('Nome do ecrã', h('input', { type: 'text', value: scr.name, onchange: (e: Event) => edit((l) => { l.screens.find((x) => x.id === scr.id)!.name = (e.target as HTMLInputElement).value.trim() || scr.name; }) })),
        scr && h('button', { onclick: () => edit((l) => { l.screens = l.screens.filter((x) => x.id !== scr.id); screenId = ''; sel = ''; }) }, 'Apagar ecrã'),
        !lp.screens.length && h('p', { class: 'note' }, 'Cria um ecrã e clica no desenho para ir colocando cabinets.')),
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
      h('div', { class: 'pad' }, h('button', { onclick: opts.openLegacy }, 'Cablagem dos ledwalls do 3D →')));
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
      toggle([['mm', 'Desenho (mm)'], ['px', 'Canvas (px)']], view, (v) => { view = v as 'mm' | 'px'; render(); }),
      h('span', { class: 'spacer' }),
      scr && h('button', { disabled: !sel, onclick: () => sel && edit((l) => { rot(l, scr.id, sel); }) }, 'Rodar 90°'),
      scr && h('button', { disabled: !sel, onclick: () => sel && edit((l) => { const p = l.screens.find((x) => x.id === scr.id)?.pieces.find((q) => q.id === sel); if (p) p.mirror = !p.mirror; }) }, 'Espelhar'),
      scr && h('button', { disabled: !sel, onclick: () => deleteSel() }, 'Apagar peça'));
    const body = view === 'mm' ? drawMm(lp, all, scr) : drawPx(lp, all);
    return h('div', { class: 'stage lp-stage' }, head, body);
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

  /** Encosta o canto da peça às vizinhas (se perto) ou à grelha. */
  function snapped(x: number, y: number, w: number, h2: number, others: { x: number; y: number; w: number; h: number }[]): [number, number] {
    const near = (v: number, cands: number[]): number => {
      let best = snapMm(v, SNAP), d = MAGNET;
      for (const c of cands) if (Math.abs(c - v) < d) { d = Math.abs(c - v); best = c; }
      return best;
    };
    return [
      near(x, others.flatMap((o) => [o.x + o.w, o.x - w, o.x, o.x + o.w - w])),
      near(y, others.flatMap((o) => [o.y + o.h, o.y - h2, o.y, o.y + o.h - h2])),
    ];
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
      const g = s('g', { class: `lp-piece${p.id === sel ? ' sel' : ''}${overl.has(p.id) ? ' over' : ''}${bad ? ' miss' : ''}` });
      const pts = c ? piecePolygon(p, c).map(([x, y]) => `${x},${-y}`).join(' ') : `${b.x},${-b.y} ${b.x + b.w},${-b.y} ${b.x + b.w},${-(b.y + b.h)} ${b.x},${-(b.y + b.h)}`;
      // Etiqueta no centro do polígono (média dos vértices), para cair dentro de um triângulo ou de um quarto de círculo.
      const poly = c ? piecePolygon(p, c) : [];
      const lx = poly.length && c && c.kind !== 'rect' && c.kind !== 'strip' ? poly.reduce((a, q) => a + q[0], 0) / poly.length : b.x + b.w / 2;
      const ly = poly.length && c && c.kind !== 'rect' && c.kind !== 'strip' ? poly.reduce((a, q) => a + q[1], 0) / poly.length : b.y + b.h / 2;
      g.append(
        s('polygon', { points: pts, fill: bad ? '#ff6b5e' : sc, 'fill-opacity': bad ? 0.35 : 0.28, stroke: bad ? '#ff6b5e' : sc, 'stroke-width': fs / 6, 'stroke-linejoin': 'round' }),
        s('text', { x: lx, y: -ly + fs / 3, 'font-size': fs, 'text-anchor': 'middle', class: 'lp-label' }, bad ? '?' : String(i + 1)));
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
      const [px, py] = snapped(mx - fb.w / 2, my - fb.h / 2, fb.w, fb.h, boxes.map((o) => o.b));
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
      [nx, ny] = snapped(b.x + (mx - sx), b.y + (my - sy), b.w, b.h, others);
      moved = moved || nx !== b.x || ny !== b.y;
      g.setAttribute('transform', `translate(${nx - b.x} ${-(ny - b.y)})`);
    };
    const up = (): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved) edit((l) => { const pc = l.screens.find((x) => x.id === sid)?.pieces.find((q) => q.id === p.id); if (pc) { pc.x = nx; pc.y = ny; } });
      else render();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function drawPx(lp: LedProject, all: CabinetDef[]): HTMLElement {
    const L = layoutCanvas(lp.screens, all, lp.canvas.gap);
    if (!L.w) return h('div', { class: 'blank' }, 'O canvas cresce à medida que acrescentas cabinets.');
    const fs = Math.max(L.w, L.h) / 40, m = fs * 3;
    const svg = s('svg', { class: 'lp-svg', viewBox: `${-m} ${-m} ${L.w + 2 * m} ${L.h + 2 * m}`, preserveAspectRatio: 'xMidYMid meet' });
    svg.append(s('rect', { x: 0, y: 0, width: L.w, height: L.h, fill: '#0e1014', stroke: '#56606f', 'stroke-width': fs / 8 }));
    L.screens.forEach((sc, i) => {
      if (!sc.w) return;
      const col = SCREEN_COLORS[i % SCREEN_COLORS.length];
      for (const p of sc.pieces) svg.append(s('polygon', { points: p.poly.map(([x, y]) => `${sc.x + x},${sc.y + y}`).join(' '), fill: col, 'fill-opacity': 0.3, stroke: col, 'stroke-width': fs / 10, 'stroke-linejoin': 'round' }));
      svg.append(s('text', { x: sc.x + sc.w / 2, y: sc.y + sc.h / 2, 'font-size': fs * 1.4, 'text-anchor': 'middle', class: 'lp-label' }, `${lp.screens[i].name} · ${sc.w} × ${sc.h}`));
    });
    svg.append(
      s('text', { x: L.w / 2, y: L.h + fs * 2, 'font-size': fs * 1.2, 'text-anchor': 'middle', class: 'lp-dimt' }, `${big(L.w)} px`),
      s('text', { x: -fs, y: L.h / 2, 'font-size': fs * 1.2, 'text-anchor': 'middle', transform: `rotate(-90 ${-fs} ${L.h / 2})`, class: 'lp-dimt' }, `${big(L.h)} px`));
    return h('div', { class: 'lp-wrap' }, svg);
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
      h('h2', {}, 'Canvas total'),
      h('div', { class: 'pad' },
        row('Tamanho', L.w ? `${big(L.w)} × ${big(L.h)} px` : '—'),
        row('Ecrãs', String(lp.screens.length)),
        labelled('Intervalo entre ecrãs (px)', h('input', { type: 'number', min: 0, step: 8, value: lp.canvas.gap, onchange: (e: Event) => edit((l) => { l.canvas.gap = Math.max(0, +(e.target as HTMLInputElement).value || 0); }) }))));
  }

  return { render, deleteSelected: deleteSel };
}
