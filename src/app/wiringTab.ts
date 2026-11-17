// Aba "Cablagem LED": cadeias de sinal por porta e circuitos de corrente, tile a tile.
// As ligações desenham-se como no NovaStar SmartLCT: escolhe-se a porta e arrasta-se o rato pelos tiles.
import { Corner, LedWallItem, LedWiring, wiringOf } from '../core/model';
import { CHAIN_COLORS, ChainInfo, WiringResult, removeTile, strokeStart, strokeTo, trimChains } from '../core/wiring';
import { CSV_FLAVOURS, CsvFlavour, controllerCsv, flavourOf } from '../core/ledexport';
import { AppCtx, Tab, big, h, labelled, n, pick, s, toggle } from './dom';

type Layer = 'data' | 'power';

export function createWiringTab(host: HTMLElement, ctx: AppCtx): Tab {
  let wallId = '';
  let layer: Layer = 'data';
  let active = 0;
  let mirror = false;

  const walls = () => ctx.project().items.filter((i): i is LedWallItem => i.type === 'ledwall');
  const edit = (wall: LedWallItem, fn: (w: LedWiring) => void) => {
    ctx.commit();
    const w = wiringOf(wall);
    fn(w);
    wall.wiring = w;
    ctx.changed();
  };
  const keys = (l: Layer) => (l === 'data'
    ? { mode: 'dataMode', start: 'dataStart', dir: 'dataDir', chains: 'data' } as const
    : { mode: 'powerMode', start: 'powerStart', dir: 'powerDir', chains: 'power' } as const);

  /** Portas da controladora (todas as unidades) ou circuitos, mais um livre para começar outro. */
  function slotCount(res: WiringResult, chains: ChainInfo[]): number {
    if (layer === 'power') return chains.length + 1;
    const ports = res.processor?.led?.ethPorts ?? 0;
    return Math.max(ports * Math.max(1, res.processorsNeeded), chains.length + 1);
  }
  function slotName(res: WiringResult, i: number): string {
    if (layer === 'power') return `Circuito ${i + 1}`;
    const ports = res.processor?.led?.ethPorts ?? 0;
    if (!ports) return `Porta ${i + 1}`;
    const unit = Math.floor(i / ports);
    return `Porta ${(i % ports) + 1}${unit || res.processorsNeeded > 1 ? ` · #${unit + 1}` : ''}`;
  }
  /** Quantos tiles cabem numa cadeia. */
  const capTiles = (res: WiringResult) => Math.max(1, Math.floor(layer === 'data' ? res.pxPerPort / res.tilePixels : res.circuitW / res.tileWatts));

  function render(): void {
    host.replaceChildren();
    const list = walls();
    if (!list.length) {
      host.append(h('div', { class: 'blank' }, 'Ainda não há paredes LED no projeto. Adiciona uma na aba Cena 3D.'));
      return;
    }
    const wall = list.find((w) => w.id === wallId) ?? list[0];
    wallId = wall.id;
    const res = ctx.analysis().wiring.find((w) => w.id === wall.id);
    if (!res) {
      host.append(h('div', { class: 'blank' }, 'O painel desta parede não está na base de dados.'));
      return;
    }
    const k = keys(layer), w = res.wiring;
    const chains = layer === 'data' ? res.data : res.power;
    const manual = w[k.mode] === 'manual';
    active = Math.max(0, Math.min(active, slotCount(res, chains) - 1));

    host.append(controls(wall, res, manual), stage(wall, res, chains), summary(res, chains));
  }

  function controls(wall: LedWallItem, res: WiringResult, manual: boolean): HTMLElement {
    const k = keys(layer), w = res.wiring;
    const procs: [string, string][] = [['', '— por escolher —'], ...ctx.cat.ledProcessors().map((d): [string, string] =>
      [d.id, `${d.brand} ${d.model} — ${d.led!.ethPorts} portas, ${n(d.led!.maxPixels / 1e6, 1)} MP`])];
    const corners: [string, string][] = [['bl', 'Baixo, esquerda'], ['br', 'Baixo, direita'], ['tl', 'Cima, esquerda'], ['tr', 'Cima, direita']];
    const what = layer === 'data' ? 'porta' : 'circuito';
    return h('aside', { class: 'side' },
      h('h2', {}, 'Parede'),
      h('div', { class: 'pad' },
        labelled('Parede LED', pick(walls().map((x): [string, string] => [x.id, x.name]), wall.id, (v) => { wallId = v; active = 0; render(); })),
        labelled('Controladora', pick(procs, w.processor, (v) => edit(wall, (x) => { x.processor = v; })), res.processor?.note),
        h('div', { class: 'inline' },
          labelled('Frame rate', pick([24, 25, 30, 50, 60, 100, 120].map((f): [string, string] => [String(f), `${f} Hz`]), String(w.fps), (v) => edit(wall, (x) => { x.fps = +v; }))),
          labelled('Cor', pick([['8', '8 bit'], ['10', '10 bit']], String(w.bitDepth), (v) => edit(wall, (x) => { x.bitDepth = v === '10' ? 10 : 8; })))),
      ),
      h('h2', {}, 'Ligações'),
      h('div', { class: 'pad' },
        h('div', { class: 'field' }, toggle([['data', 'Sinal'], ['power', 'Corrente']], layer, (v) => { layer = v as Layer; active = 0; render(); })),
        h('div', { class: 'field' }, toggle([['auto', 'Automático'], ['manual', 'Manual']], w[k.mode], (v) => edit(wall, (x) => {
          // Ao passar a manual, parte-se do encaminhamento automático atual.
          if (v === 'manual' && !x[k.chains].length) x[k.chains] = (layer === 'data' ? res.data : res.power).map((c) => [...c.tiles]);
          x[k.mode] = v as 'auto' | 'manual';
        }))),
        !manual && h('div', { class: 'inline' },
          labelled('Começa em', pick(corners, w[k.start], (v) => edit(wall, (x) => { x[k.start] = v as Corner; }))),
          labelled('Percurso', pick([['v', 'Por colunas'], ['h', 'Por linhas']], w[k.dir], (v) => edit(wall, (x) => { x[k.dir] = v as 'v' | 'h'; })))),
        layer === 'power' && labelled('Disjuntor por circuito', pick([10, 13, 16, 20, 32].map((a): [string, string] => [String(a), `${a} A`]), String(w.circuitA),
          (v) => edit(wall, (x) => { x.circuitA = +v; })), `${big(res.circuitW)} W úteis a 80 % · ${big(res.tileWatts)} W por tile`),
        manual && h('div', { class: 'actions wrap' },
          h('button', { onclick: () => edit(wall, (x) => { if (x[k.chains][active]) x[k.chains][active] = []; x[k.chains] = trimChains(x[k.chains]); }) }, `Limpar esta ${what}`),
          h('button', { onclick: () => edit(wall, (x) => { x[k.chains] = []; active = 0; }) }, 'Limpar tudo'),
          h('button', { onclick: () => edit(wall, (x) => { x[k.chains] = []; x[k.mode] = 'auto'; }) }, 'Repor automático')),
        h('p', { class: 'note' },
          `Escolhe a ${what} na lista à direita e arrasta o rato a partir do primeiro tile — para cima, baixo, esquerda ou direita — para desenhar a cobra. `
          + 'Voltar atrás com o rato desfaz. Começar num tile que já é da cadeia continua a partir dele. Botão direito retira um tile.'
          + (manual ? '' : ' Ao desenhar, a parede passa a Manual.')),
        labelled('Vista', toggle([['f', 'De frente'], ['b', 'De trás']], mirror ? 'b' : 'f', (v) => { mirror = v === 'b'; render(); })),
      ),
      h('h2', {}, 'Software da controladora'),
      h('div', { class: 'pad' }, exportCsv(wall, res)));
  }

  /** CSV com a ligação de cada porta (ordem, painel e posição em píxeis) nos termos de cada marca. */
  function exportCsv(wall: LedWallItem, res: WiringResult): HTMLElement {
    let fl: CsvFlavour = flavourOf(res.processor?.brand);
    const sel = pick(CSV_FLAVOURS, fl, (v) => { fl = v as CsvFlavour; });
    const go = () => {
      const panel = ctx.cat.led(wall.panel);
      if (!panel) return;
      const safe = wall.name.replace(/[^\p{L}\p{N}_-]+/gu, '_');
      ctx.download(`ligacao_${safe}_${fl}.csv`, controllerCsv(res, panel.res, fl), 'text/csv');
    };
    return h('div', {},
      labelled('Formato', sel),
      h('div', { class: 'actions' }, h('button', { onclick: go }, 'Exportar ligação (CSV)')),
      h('p', { class: 'note' }, 'Uma linha por painel, pela ordem do cabo de cada porta, com X/Y e tamanho em píxeis — o que se introduz no Screen Connection do NovaLCT, no mapa de painéis do Tessera ou no LEDVISION.'));
  }

  function stage(wall: LedWallItem, res: WiringResult, chains: ChainInfo[]): HTMLElement {
    const panel = ctx.cat.led(wall.panel)!;
    const T = 54, TH = (T * panel.panel.h) / panel.panel.w, M = 26;
    const { cols, rows } = res;
    const W = cols * T + 2 * M, H = rows * TH + 2 * M;
    const cx = (t: number) => M + (mirror ? cols - 1 - (t % cols) : t % cols) * T + T / 2;
    const cy = (t: number) => M + (rows - 1 - Math.floor(t / cols)) * TH + TH / 2;
    const prefix = layer === 'data' ? 'P' : 'C';
    const k = keys(layer), cap = capTiles(res);
    const unit = layer === 'data' ? res.tilePixels : res.tileWatts;

    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'wires draw', preserveAspectRatio: 'xMidYMid meet' });

    /** Desenha as cadeias (as gravadas, ou o rascunho enquanto se arrasta). */
    function draw(lists: number[][], drawing: boolean): void {
      const owner = new Map<number, [number, number]>();
      lists.forEach((c, i) => c.forEach((t, j) => owner.set(t, [i, j])));
      const kids: SVGElement[] = [];
      for (let t = 0; t < cols * rows; t++) {
        const o = owner.get(t);
        const color = o ? CHAIN_COLORS[o[0] % CHAIN_COLORS.length] : '';
        const over = !!o && o[1] >= cap;
        kids.push(s('g', { class: `tile${o && o[0] === active ? ' act' : ''}` },
          s('rect', { x: cx(t) - T / 2 + 1, y: cy(t) - TH / 2 + 1, width: T - 2, height: TH - 2, rx: 2,
            fill: o ? color : '#20252e', 'fill-opacity': o ? (o[0] === active ? 0.32 : 0.18) : 1,
            stroke: over ? '#ff6b5e' : o ? color : '#c0392b', 'stroke-width': over ? 2.5 : 1, 'stroke-dasharray': o ? '' : '3 3' }),
          s('text', { x: cx(t) + T / 2 - 5, y: cy(t) + TH / 2 - 5, class: 'seq' }, o ? String(o[1] + 1) : '')));
      }
      lists.forEach((c, i) => {
        if (!c.length) return;
        const color = CHAIN_COLORS[i % CHAIN_COLORS.length];
        kids.push(s('polyline', { points: c.map((t) => `${cx(t)},${cy(t)}`).join(' '), fill: 'none', stroke: color,
          'stroke-width': i === active ? 4 : 2.6, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'pointer-events': 'none' }));
        const last = c[c.length - 1];
        kids.push(s('rect', { x: cx(last) - 4, y: cy(last) - 4, width: 8, height: 8, fill: color, 'pointer-events': 'none' }));
        const first = c[0];
        kids.push(s('circle', { cx: cx(first), cy: cy(first), r: 11, fill: color, stroke: '#14171c', 'stroke-width': 1.5, 'pointer-events': 'none' }),
          s('text', { x: cx(first), y: cy(first) + 3.5, class: 'badge' }, `${prefix}${i + 1}`));
      });
      const mine = lists[active]?.length ?? 0;
      const load = layer === 'data' ? `${big(mine * unit)} px` : `${big(mine * unit)} W`;
      kids.push(s('text', { x: M, y: M - 9, class: `cap${mine > cap ? ' bad' : ''}` },
        `${drawing ? '✎ ' : ''}${slotName(res, active)}: ${mine} de ${cap} tiles · ${load} · ${Math.round((mine / cap) * 100)} %`),
      s('text', { x: M, y: H - 7, class: 'cap' }, `${mirror ? 'Vista de trás' : 'Vista de frente'} · ${cols} × ${rows} tiles · ● início  ■ fim`));
      svg.replaceChildren(...kids);
    }

    /** Tile por baixo do rato, ou -1. */
    function tileAt(e: PointerEvent | MouseEvent): number {
      const m = svg.getScreenCTM();
      if (!m) return -1;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
      const col = Math.floor((p.x - M) / T), rowTop = Math.floor((p.y - M) / TH);
      if (col < 0 || col >= cols || rowTop < 0 || rowTop >= rows) return -1;
      return (rows - 1 - rowTop) * cols + (mirror ? cols - 1 - col : col);
    }

    const saved = () => chains.map((c) => [...c.tiles]);
    let draft: number[][] | null = null;

    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const t = tileAt(e);
      if (t < 0) return;
      e.preventDefault();
      draft = saved();
      strokeStart(draft, active, t);
      try { svg.setPointerCapture(e.pointerId); } catch { /* sem captura: o traço continua enquanto o rato estiver na parede */ }
      draw(draft, true);
    });
    svg.addEventListener('pointermove', (e) => {
      if (!draft) return;
      const t = tileAt(e);
      if (t < 0) return;
      const before = draft[active].join();
      strokeTo(draft, active, t, cols, rows);
      if (draft[active].join() !== before) draw(draft, true);
    });
    const finish = () => {
      if (!draft) return;
      const result = trimChains(draft);
      draft = null;
      const wasAuto = res.wiring[k.mode] !== 'manual';
      edit(wall, (x) => { x[k.mode] = 'manual'; x[k.chains] = result; });
      if (wasAuto) ctx.toast('A parede passou a Manual. "Repor automático" volta ao percurso calculado.');
    };
    svg.addEventListener('pointerup', finish);
    svg.addEventListener('pointercancel', finish);
    svg.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const t = tileAt(e);
      if (t < 0) return;
      const lists = saved();
      if (!lists.some((c) => c.includes(t))) return;
      removeTile(lists, t);
      edit(wall, (x) => { x[k.mode] = 'manual'; x[k.chains] = trimChains(lists); });
    });

    draw(saved(), false);
    return h('div', { class: 'stage' }, svg);
  }

  function summary(res: WiringResult, chains: ChainInfo[]): HTMLElement {
    const isData = layer === 'data';
    const ports = res.processor?.led?.ethPorts ?? 0;
    const unitLoad = isData ? res.tilePixels : res.tileWatts;
    const cap = capTiles(res);
    const rows = [...Array(slotCount(res, chains)).keys()].map((i) => {
      const c = chains[i];
      const tiles = c?.tiles.length ?? 0;
      const over = tiles > cap;
      const load = tiles * unitLoad;
      return h('div', { class: `chain${i === active ? ' sel' : ''}${over ? ' over' : ''}${tiles ? '' : ' empty'}`, onclick: () => { active = i; render(); } },
        h('i', { style: `background:${CHAIN_COLORS[i % CHAIN_COLORS.length]}` }),
        h('b', {}, slotName(res, i)),
        h('small', {}, ''),
        h('span', {}, tiles ? `${tiles} tiles` : 'livre'),
        h('span', {}, tiles ? (isData ? `${big(load)} px` : `${big(load)} W · ${n(load / ctx.project().settings.mainsVoltage, 1)} A`) : ''),
        h('em', {}, tiles ? `${Math.round((tiles / cap) * 100)} %` : ''));
    });
    const kv = (pairs: [string, string][]) => h('dl', { class: 'kv' }, ...pairs.flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, b)]));
    const totalW = res.power.reduce((a, c) => a + c.load, 0);
    const usedPorts = chains.filter((c) => c.tiles.length).length;
    return h('aside', { class: 'side right' },
      h('h2', {}, isData ? 'Portas de sinal' : 'Circuitos de corrente'),
      h('p', { class: 'note pad' }, `Clica numa ${isData ? 'porta' : 'linha'} para a selecionar e depois desenha no ecrã.`),
      h('div', { class: 'chains' }, ...rows),
      h('h2', {}, 'Resumo'),
      h('div', { class: 'pad' }, kv(isData ? [
        ['Resolução', `${res.resX} × ${res.resY} px`],
        ['Total', `${n(res.totalPixels / 1e6, 2)} MP`],
        ['Por tile', `${big(res.tilePixels)} px`],
        ['Capacidade por porta', `${big(res.pxPerPort)} px · ${cap} tiles`],
        ['Portas usadas', ports ? `${usedPorts} de ${ports * Math.max(1, res.processorsNeeded)}` : String(usedPorts)],
        ['Controladoras', res.processor ? `${res.processorsNeeded} × ${res.processor.model}` : '—'],
      ] : [
        ['Potência máxima', `${big(totalW)} W`],
        ['Circuitos', `${usedPorts} × ${res.wiring.circuitA} A`],
        ['Por circuito (útil)', `${big(res.circuitW)} W`],
        ['Tiles por circuito (máx.)', String(cap)],
        ['Por fase (trifásico)', `${n(totalW / ctx.project().settings.mainsVoltage / 3, 1)} A`],
      ]),
      ...res.warnings.map((t) => h('p', { class: 'warning' }, t))));
  }

  return { render };
}
