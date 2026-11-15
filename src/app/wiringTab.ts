// Aba "Cablagem LED": cadeias de sinal por porta e circuitos de corrente, tile a tile.
import { Corner, LedWallItem, LedWiring, wiringOf } from '../core/model';
import { CHAIN_COLORS, ChainInfo, WiringResult } from '../core/wiring';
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
    if (active >= chains.length) active = Math.max(0, chains.length - 1);

    host.append(controls(wall, res, manual), stage(wall, res, chains, manual), summary(res, chains, manual));
  }

  function controls(wall: LedWallItem, res: WiringResult, manual: boolean): HTMLElement {
    const k = keys(layer), w = res.wiring;
    const procs: [string, string][] = [['', '— por escolher —'], ...ctx.cat.ledProcessors().map((d): [string, string] =>
      [d.id, `${d.brand} ${d.model} — ${d.led!.ethPorts} portas, ${n(d.led!.maxPixels / 1e6, 1)} MP`])];
    const corners: [string, string][] = [['bl', 'Baixo, esquerda'], ['br', 'Baixo, direita'], ['tl', 'Cima, esquerda'], ['tr', 'Cima, direita']];
    const box = h('aside', { class: 'side' },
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
          h('button', { onclick: () => edit(wall, (x) => { x[k.chains].push([]); active = x[k.chains].length - 1; }) }, layer === 'data' ? 'Nova porta' : 'Novo circuito'),
          h('button', { onclick: () => edit(wall, (x) => { x[k.chains].splice(active, 1); active = Math.max(0, active - 1); }) }, 'Apagar esta'),
          h('button', { onclick: () => edit(wall, (x) => { x[k.chains] = [[]]; active = 0; }) }, 'Limpar tudo'),
          h('button', { onclick: () => edit(wall, (x) => { x[k.chains] = []; x[k.mode] = 'auto'; }) }, 'Repor automático')),
        h('p', { class: 'note' }, manual
          ? 'Clica nos tiles pela ordem do cabo para os juntar à cadeia selecionada. Clicar num tile da cadeia retira-o.'
          : 'O percurso enche cada cadeia com colunas ou linhas inteiras até à capacidade. Passa a Manual para ajustar tile a tile.'),
        labelled('Vista', toggle([['f', 'De frente'], ['b', 'De trás']], mirror ? 'b' : 'f', (v) => { mirror = v === 'b'; render(); })),
      ));
    return box;
  }

  function stage(wall: LedWallItem, res: WiringResult, chains: ChainInfo[], manual: boolean): HTMLElement {
    const panel = ctx.cat.led(wall.panel)!;
    const T = 54, TH = (T * panel.panel.h) / panel.panel.w, M = 26;
    const { cols, rows } = res;
    const W = cols * T + 2 * M, H = rows * TH + 2 * M;
    const cx = (t: number) => M + (mirror ? cols - 1 - (t % cols) : t % cols) * T + T / 2;
    const cy = (t: number) => M + (rows - 1 - Math.floor(t / cols)) * TH + TH / 2;
    const owner = new Map<number, [number, number]>();
    chains.forEach((c, i) => c.tiles.forEach((t, j) => owner.set(t, [i, j])));
    const prefix = layer === 'data' ? 'P' : 'C';
    const k = keys(layer);

    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'wires', preserveAspectRatio: 'xMidYMid meet' });
    for (let t = 0; t < cols * rows; t++) {
      const o = owner.get(t);
      const color = o ? CHAIN_COLORS[o[0] % CHAIN_COLORS.length] : '';
      const g = s('g', { class: `tile${manual ? ' click' : ''}${o && o[0] === active && manual ? ' act' : ''}`, onclick: () => {
        if (!manual) return ctx.toast('Passa a Manual para editar as ligações tile a tile.');
        edit(wall, (x) => {
          const list = x[k.chains];
          if (!list.length) list.push([]);
          const a = Math.min(active, list.length - 1), at = list[a].indexOf(t);
          if (at >= 0) list[a].splice(at, 1);
          else { for (const c of list) { const i = c.indexOf(t); if (i >= 0) c.splice(i, 1); } list[a].push(t); }
        });
      } },
        s('rect', { x: cx(t) - T / 2 + 1, y: cy(t) - TH / 2 + 1, width: T - 2, height: TH - 2, rx: 2, fill: o ? color : '#20252e', 'fill-opacity': o ? 0.2 : 1, stroke: o ? color : '#c0392b', 'stroke-dasharray': o ? '' : '3 3' }),
        s('text', { x: cx(t) + T / 2 - 5, y: cy(t) + TH / 2 - 5, class: 'seq' }, o ? String(o[1] + 1) : ''),
      );
      svg.append(g);
    }
    chains.forEach((c, i) => {
      if (!c.tiles.length) return;
      const color = CHAIN_COLORS[i % CHAIN_COLORS.length];
      const pts = c.tiles.map((t) => `${cx(t)},${cy(t)}`).join(' ');
      svg.append(s('polyline', { points: pts, fill: 'none', stroke: color, 'stroke-width': i === active && manual ? 4 : 2.6, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'pointer-events': 'none' }));
      const last = c.tiles[c.tiles.length - 1];
      svg.append(s('rect', { x: cx(last) - 4, y: cy(last) - 4, width: 8, height: 8, fill: color, 'pointer-events': 'none' }));
      const first = c.tiles[0];
      svg.append(s('circle', { cx: cx(first), cy: cy(first), r: 11, fill: color, stroke: '#14171c', 'stroke-width': 1.5, 'pointer-events': 'none' }),
        s('text', { x: cx(first), y: cy(first) + 3.5, class: 'badge' }, `${prefix}${i + 1}`));
    });
    svg.append(s('text', { x: M, y: H - 7, class: 'cap' }, `${mirror ? 'Vista de trás' : 'Vista de frente'} · ${cols} × ${rows} tiles · ● início  ■ fim`));
    return h('div', { class: 'stage' }, svg);
  }

  function summary(res: WiringResult, chains: ChainInfo[], manual: boolean): HTMLElement {
    const isData = layer === 'data';
    const ports = res.processor?.led?.ethPorts ?? 0;
    const rows = chains.map((c, i) => {
      const over = c.usage > 1.0001;
      return h('div', { class: `chain${i === active && manual ? ' sel' : ''}${over ? ' over' : ''}`, onclick: () => { active = i; render(); } },
        h('i', { style: `background:${CHAIN_COLORS[i % CHAIN_COLORS.length]}` }),
        h('b', {}, isData ? `Porta ${ports ? (i % ports) + 1 : i + 1}` : `Circuito ${i + 1}`),
        isData && ports && res.processorsNeeded > 1 ? h('small', {}, `#${Math.floor(i / ports) + 1}`) : null,
        h('span', {}, `${c.tiles.length} tiles`),
        h('span', {}, isData ? `${big(c.load)} px` : `${big(c.load)} W · ${n(c.load / ctx.project().settings.mainsVoltage, 1)} A`),
        h('em', {}, `${Math.round(c.usage * 100)} %`));
    });
    const kv = (pairs: [string, string][]) => h('dl', { class: 'kv' }, ...pairs.flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, b)]));
    const totalW = res.power.reduce((a, c) => a + c.load, 0);
    return h('aside', { class: 'side right' },
      h('h2', {}, isData ? 'Portas de sinal' : 'Circuitos de corrente'),
      h('div', { class: 'chains' }, ...rows),
      h('h2', {}, 'Resumo'),
      h('div', { class: 'pad' }, kv(isData ? [
        ['Resolução', `${res.resX} × ${res.resY} px`],
        ['Total', `${n(res.totalPixels / 1e6, 2)} MP`],
        ['Por tile', `${big(res.tilePixels)} px`],
        ['Capacidade por porta', `${big(res.pxPerPort)} px`],
        ['Portas usadas', ports ? `${chains.length} de ${ports * Math.max(1, res.processorsNeeded)}` : String(chains.length)],
        ['Controladoras', res.processor ? `${res.processorsNeeded} × ${res.processor.model}` : '—'],
      ] : [
        ['Potência máxima', `${big(totalW)} W`],
        ['Circuitos', `${chains.length} × ${res.wiring.circuitA} A`],
        ['Por circuito (útil)', `${big(res.circuitW)} W`],
        ['Tiles por circuito (máx.)', String(Math.floor(res.circuitW / res.tileWatts))],
        ['Por fase (trifásico)', `${n(totalW / ctx.project().settings.mainsVoltage / 3, 1)} A`],
      ]),
      ...res.warnings.map((t) => h('p', { class: 'warning' }, t))));
  }

  return { render };
}
