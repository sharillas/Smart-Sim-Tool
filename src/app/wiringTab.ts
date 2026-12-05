// Aba "Cablagem LED": cadeias de sinal por porta e circuitos de corrente, tile a tile.
// As ligações desenham-se como no NovaStar SmartLCT: escolhe-se a porta e arrasta-se o rato pelos tiles.
import { Corner, LedWallItem, LedWiring, wiringOf } from '../core/model';
import { inputChoices, unitText, CHAIN_COLORS, ChainInfo, WiringResult, backupLabel, ctrlText, fiberFeedLabel, fiberText, removeTile, strokeStart, strokeTo, trimChains } from '../core/wiring';
import { CSV_FLAVOURS, CsvFlavour, controllerCsv, flavourOf } from '../core/ledexport';
import { BOARD_TYPES, OUTLETS, OutletKind, PHASE_COLORS, PowerBoard, PowerCfg, newBoard, powerOf, slotsOf } from '../core/power';

// Biblioteca de quadros da empresa: guardada neste computador e exportável/importável em JSON.
const BOARD_LIB = 'smartsim.boards.v1';
type BoardTpl = Omit<PowerBoard, 'id'>;
const readLib = (): BoardTpl[] => { try { const v = JSON.parse(localStorage.getItem(BOARD_LIB) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const writeLib = (l: BoardTpl[]) => { try { localStorage.setItem(BOARD_LIB, JSON.stringify(l)); } catch { /* sem armazenamento */ } };
const validTpl = (x: unknown): x is BoardTpl => !!x && typeof (x as BoardTpl).name === 'string' && typeof (x as BoardTpl).amps === 'number'
  && ((x as BoardTpl).phases === 1 || (x as BoardTpl).phases === 3) && typeof (x as BoardTpl).outs === 'object';
import { AppCtx, Tab, big, h, labelled, n, pick, s, toggle } from './dom';

type Layer = 'data' | 'power';

export function createWiringTab(host: HTMLElement, ctx: AppCtx, back?: () => void): Tab {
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
      host.append(h('div', { class: 'blank' }, 'Ainda não há ledwalls no projeto. Adiciona um na aba Cena 3D.'));
      return;
    }
    const wall = list.find((w) => w.id === wallId) ?? list[0];
    wallId = wall.id;
    const res = ctx.analysis().wiring.find((w) => w.id === wall.id);
    if (!res) {
      host.append(h('div', { class: 'blank' }, 'O painel deste ledwall não está na base de dados.'));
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
      h('h2', {}, 'Ledwall'),
      h('div', { class: 'pad' },
        back && h('button', { onclick: back }, '← LED Project'),
        labelled('Ledwall', pick(walls().map((x): [string, string] => [x.id, x.name]), wall.id, (v) => { wallId = v; active = 0; render(); })),
        labelled('Controladora', pick(procs, w.processor, (v) => edit(wall, (x) => { x.processor = v; })), res.processor?.note),
        labelled('N.º de controladoras', pick([['0', `Automático (${res.processorsNeeded || 1})`], ...[2, 3, 4, 5, 6, 8].map((q): [string, string] => [String(q), `${q} — dividir o sinal`])], String(w.controllers ?? 0),
            (v) => edit(wall, (x) => { x.controllers = +v || undefined; })),
            'Divide o ledwall em fatias de colunas, uma por controladora; cada uma recebe só o seu recorte da imagem. Só no encaminhamento automático e sem backup nas portas livres.'),
        labelled('Sinal de entrada (por controladora)', pick(inputChoices(res.processor).map((l): [string, string] => [l.id, l.label]), w.input ?? 'auto',
            (v) => edit(wall, (x) => { x.input = v === 'auto' ? undefined : v; })),
            'O conector por onde o sinal entra (ficha da controladora) ou o que a fonte — Barco E2/E3/S3, media server — consegue dar por saída. Se o ledwall não couber, o sinal divide-se por mais controladoras.'),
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
        layer === 'data' && labelled('Backup do sinal', pick([['none', 'Sem backup'], ['ports', 'Anel — portas livres da mesma controladora'], ['processor', 'Controladora de backup (espelho)']],
          w.backup ?? 'none', (v) => edit(wall, (x) => { x.backup = v as LedWiring['backup']; })),
          (w.backup ?? 'none') === 'none' ? 'O cabo de backup liga ao último painel de cada cadeia.' : res.backup.mode === 'ports'
            ? 'Cada cadeia tem uma porta de backup, a seguir às principais, ligada ao último painel (anel).'
            : `${res.backup.processors} × ${res.backup.processor?.model ?? 'controladora'} de backup, uma porta por cadeia, ligadas ao último painel de cada cadeia.`),
        layer === 'data' && (w.backup ?? 'none') === 'processor' && labelled('Modelo da controladora de backup',
          pick([['', 'O mesmo da principal'], ...procs.slice(1)], w.backupProcessor ?? '', (v) => edit(wall, (x) => { x.backupProcessor = v; })),
          'Pode ser outro modelo (ex.: MX40 Pro principal e MCTRL4K de backup); a app avisa se não aguentar as cadeias.'),
        layer === 'data' && labelled('Ligação controladora → ledwall',
          pick([['', 'Cabo de rede direto'], ...ctx.cat.devices().filter((d) => d.fiberMode).map((d): [string, string] => [d.id, `Fibra → ${d.brand} ${d.model} (${d.fiberMode === 'SM' ? 'single mode' : 'multimode'})`])],
            w.fiber?.on ? w.fiber.converter : '', (v) => edit(wall, (x) => { x.fiber = v ? { on: true, converter: v, lengthM: x.fiber?.lengthM ?? 100, backup: x.fiber?.backup ?? false } : undefined; })),
          w.fiber?.on ? (fiberText(res) ?? '') : 'Com fibra: as OPT (SFP, LC duplex) da controladora vão a um conversor junto do ledwall, que dá as portas Ethernet aos painéis.'),
        layer === 'data' && w.fiber?.on && h('div', { class: 'inline' },
          labelled('Comprimento da fibra (m)', (() => {
            const i = h('input', { type: 'number', min: 1, step: 10, value: w.fiber!.lengthM });
            i.addEventListener('change', () => edit(wall, (x) => { if (x.fiber) x.fiber.lengthM = Math.max(1, Math.round(+i.value) || 1); }));
            return i;
          })()),
          labelled('Fibras de backup', pick([['0', 'Não'], ['1', 'Sim (OPT3/4)']], w.fiber!.backup ? '1' : '0', (v) => edit(wall, (x) => { if (x.fiber) x.fiber.backup = v === '1'; })))),
        layer === 'data' && h('div', { class: 'inline' },
          labelled('Controladoras de reserva', pick(['0', '1', '2', '3', '4'].map((q): [string, string] => [q, q === '0' ? 'Nenhuma' : q]), String(w.spares ?? 0),
            (v) => edit(wall, (x) => { x.spares = +v; })), 'Redundância: unidades prontas a trocar, sem cabos.'),
          (w.spares ?? 0) > 0 && labelled('Modelo', pick([['', 'O mesmo da principal'], ...procs.slice(1)], w.spareProcessor ?? '', (v) => edit(wall, (x) => { x.spareProcessor = v; })))),
        layer === 'power' && labelled('Disjuntor por circuito', pick([10, 13, 16, 20, 32].map((a): [string, string] => [String(a), `${a} A`]), String(w.circuitA),
          (v) => edit(wall, (x) => { x.circuitA = +v; })), `${big(res.circuitW)} W úteis a 80 % · ${big(res.tileWatts)} W por tile`),
        manual && h('div', { class: 'actions wrap' },
          h('button', { onclick: () => edit(wall, (x) => { if (x[k.chains][active]) x[k.chains][active] = []; x[k.chains] = trimChains(x[k.chains]); }) }, `Limpar esta ${what}`),
          h('button', { onclick: () => edit(wall, (x) => { x[k.chains] = []; active = 0; }) }, 'Limpar tudo'),
          h('button', { onclick: () => edit(wall, (x) => { x[k.chains] = []; x[k.mode] = 'auto'; }) }, 'Repor automático')),
        h('p', { class: 'note' },
          `Escolhe a ${what} na lista à direita e arrasta o rato a partir do primeiro tile — para cima, baixo, esquerda ou direita — para desenhar a cobra. `
          + 'Voltar atrás com o rato desfaz. Começar num tile que já é da cadeia continua a partir dele. Botão direito retira um tile.'
          + (manual ? '' : ' Ao desenhar, o ledwall passa a Manual.')),
        labelled('Vista', toggle([['f', 'De frente'], ['b', 'De trás']], mirror ? 'b' : 'f', (v) => { mirror = v === 'b'; render(); })),
      ),
      layer === 'power' ? h('h2', {}, 'Quadros elétricos') : h('h2', {}, 'Software da controladora'),
      h('div', { class: 'pad' }, layer === 'power' ? boardsPanel() : exportCsv(wall, res)));
  }

  /** Quadros do projeto (servem todos os ledwalls): tipo, saídas e carga por fase. */
  function boardsPanel(): HTMLElement {
    const P = ctx.project(), plan = ctx.analysis().power, V = P.settings.mainsVoltage;
    const editP = (f: (c: PowerCfg) => void) => { ctx.commit(); const c = powerOf(P); f(c); P.power = c; ctx.changed(); };
    const cards = powerOf(P).boards.map((b, bi) => {
      const load = plan.boards.find((x) => x.board.id === b.id);
      const name = h('input', { type: 'text', value: b.name, class: 'bname' });
      name.addEventListener('change', () => editP((c) => { c.boards[bi].name = name.value || b.name; }));
      const outs = (['soca', 'cee16', 'schuko'] as OutletKind[]).map((k) => {
        const el = h('input', { type: 'number', min: '0', max: '48', step: '1', value: String(b.outs[k] ?? 0) });
        el.addEventListener('change', () => editP((c) => { c.boards[bi].outs[k] = Math.max(0, Math.min(48, Math.round(+el.value || 0))); }));
        return h('label', { class: 'axis' }, h('em', {}, OUTLETS[k].label), el);
      });
      const amps = h('input', { type: 'number', min: '1', max: '800', step: '1', value: String(b.amps) });
      amps.addEventListener('change', () => editP((c) => { c.boards[bi].amps = Math.max(1, Math.round(+amps.value || b.amps)); }));
      const phases = (load?.phaseA ?? [0, 0, 0]).slice(0, b.phases).map((a, i) =>
        h('span', { class: `ph${a > b.amps * 0.8 ? ' bad' : ''}`, style: `border-color:${PHASE_COLORS[i]}` }, `L${i + 1} ${n(a, 1)} A`));
      return h('div', { class: 'board' },
        h('div', { class: 'bhead' }, name,
          pick(Object.entries(BOARD_TYPES).map(([k, t]): [string, string] => [k, t.name]), b.type, (v) => editP((c) => {
            const t = BOARD_TYPES[v]; Object.assign(c.boards[bi], { type: v, phases: t.phases, amps: t.amps, outs: { ...t.outs } });
          })),
          h('button', { class: 'mini', title: 'Guardar este quadro na biblioteca (neste computador)', onclick: () => {
            const lib = readLib().filter((x) => x.name !== b.name);
            const { id: _id, ...tpl } = b;
            lib.push(structuredClone(tpl));
            writeLib(lib);
            ctx.toast(`«${b.name}» guardado na biblioteca de quadros.`);
            render();
          } }, '★'),
          h('button', { class: 'mini', title: 'Apagar quadro (os circuitos escolhidos para ele ficam sem saída)', onclick: () => editP((c) => {
            c.boards.splice(bi, 1);
            for (const k of Object.keys(c.pins)) if (c.pins[k].startsWith(`${b.id}:`)) delete c.pins[k];
          }) }, '×')),
        h('div', { class: 'triple' }, ...outs),
        h('div', { class: 'inline' }, labelled('Corrente por fase (A)', amps),
          h('small', { class: 'note' }, `${load?.used ?? 0} de ${load?.slots ?? 0} vias de 16 A usadas`)),
        h('div', { class: 'phases' }, ...phases));
    });
    let addType = 'b63';
    const lib = readLib();
    let libPick = 0;
    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
    file.addEventListener('change', async () => {
      const f = file.files?.[0];
      file.value = '';
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        const list = (Array.isArray(data) ? data : data?.boards ?? []).filter(validTpl) as BoardTpl[];
        if (!list.length) throw new Error('o ficheiro não tem quadros.');
        const cur = readLib().filter((x) => !list.some((y) => y.name === x.name));
        writeLib([...cur, ...list]);
        ctx.toast(`${list.length} quadro(s) importados para a biblioteca.`);
        render();
      } catch (e) { ctx.toast(`Não foi possível importar: ${(e as Error).message}`, true); }
    });
    return h('div', {},
      ...cards,
      h('div', { class: 'inline' },
        pick(Object.entries(BOARD_TYPES).map(([k, t]): [string, string] => [k, t.name]), addType, (v) => { addType = v; }),
        h('button', { onclick: () => editP((c) => { c.boards.push(newBoard(addType, c.boards.length + 1)); }) }, '+ Quadro')),
      h('div', { class: 'inline' },
        lib.length ? pick(lib.map((t, i): [string, string] => [String(i), `${t.name} — ${t.amps} A ${t.phases === 3 ? '3F' : '1F'}`]), '0', (v) => { libPick = +v; })
          : h('small', { class: 'note' }, 'Biblioteca vazia: ★ num quadro guarda-o.'),
        lib.length ? h('button', { title: 'Acrescenta ao projeto um quadro da biblioteca', onclick: () => editP((c) => {
          const t = lib[libPick];
          c.boards.push({ ...structuredClone(t), id: newBoard(t.type, c.boards.length + 1).id });
        }) }, '+ Da biblioteca') : null),
      h('div', { class: 'actions wrap' },
        h('button', { title: 'Guarda a biblioteca de quadros num ficheiro (para outro computador ou para a equipa)', disabled: !lib.length, onclick: () => ctx.download('quadros_smartsim.json', JSON.stringify({ format: 'smartsim-boards', boards: lib }, null, 1), 'application/json') }, 'Exportar biblioteca'),
        h('button', { onclick: () => file.click() }, 'Importar biblioteca…'),
        lib.length ? h('button', { class: 'danger', title: 'Esvazia a biblioteca deste computador', onclick: () => { writeLib([]); render(); } }, 'Limpar') : null,
        file),
      plan.boards.length ? h('p', { class: 'note' },
        `Total: L1 ${n(plan.totalA[0], 1)} A · L2 ${n(plan.totalA[1], 1)} A · L3 ${n(plan.totalA[2], 1)} A a ${V} V. `
        + 'Os circuitos ligam-se sozinhos à fase mais leve; escolhe uma saída na lista à direita para a fixar.') :
        h('p', { class: 'note' }, 'Acrescenta os quadros que vais usar: os circuitos de todos os ledwalls ligam-se às saídas (Socapex = 6 vias, CEE 16 A e Schuko = 1), a rodar as fases L1, L2 e L3.'),
      ...plan.warnings.map((w) => h('p', { class: 'warning' }, w)));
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
    const unitPorts = res.processor?.led?.ethPorts ?? 0;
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
        const bk = layer === 'data' && !drawing ? backupLabel(res, i) : null;
        if (bk) {
          // Backup: entra pelo último painel da cadeia (tracejado com «B»).
          const bx = cx(last) + T * 0.28, by = cy(last) - TH * 0.28;
          kids.push(s('line', { x1: cx(last), y1: cy(last), x2: bx, y2: by, stroke: color, 'stroke-width': 2, 'stroke-dasharray': '3 2', 'pointer-events': 'none' }),
            s('circle', { cx: bx, cy: by, r: 8, fill: '#14171c', stroke: color, 'stroke-width': 1.5, 'stroke-dasharray': '3 2', 'pointer-events': 'none' }),
            s('text', { x: bx, y: by + 3.2, class: 'badge' }, 'B'));
        }
        const first = c[0];
        const ph = layer === 'power' ? ctx.analysis().power.circuits.find((c) => c.key === `${res.id}:${i}`)?.slot?.phase : undefined;
        if (ph) kids.push(s('circle', { cx: cx(first), cy: cy(first), r: 14.5, fill: 'none', stroke: PHASE_COLORS[ph - 1], 'stroke-width': 3, 'pointer-events': 'none' }));
        kids.push(s('circle', { cx: cx(first), cy: cy(first), r: 11, fill: color, stroke: '#14171c', 'stroke-width': 1.5, 'pointer-events': 'none' }),
          s('text', { x: cx(first), y: cy(first) + 3.5, class: 'badge' }, `${prefix}${layer === 'data' && res.units.length > 1 && unitPorts ? (i % unitPorts) + 1 : i + 1}`));
      });
      // Zona de cada controladora, com o recorte de imagem que ela tem de receber.
      if (layer === 'data' && res.units.length > 1 && !drawing && cols > 1) {
        const tw = Math.abs(cx(1) - cx(0)), th = rows > 1 ? Math.abs(cy(cols) - cy(0)) : tw;
        for (const u of res.units) {
          if (!u.tiles) continue;
          const a = u.row0 * cols + u.col0, b = (u.row1 - 1) * cols + u.col1 - 1;
          const x = Math.min(cx(a), cx(b)) - tw / 2, y = Math.min(cy(a), cy(b)) - th / 2, w = Math.abs(cx(b) - cx(a)) + tw, hh = Math.abs(cy(b) - cy(a)) + th;
          kids.push(s('rect', { x, y, width: w, height: hh, fill: 'none', stroke: '#e5e7eb', 'stroke-width': 2, 'stroke-dasharray': '8 5', 'pointer-events': 'none' }),
            s('text', { x: x + w - 4, y: y - 9, class: 'cap', 'text-anchor': 'end' }, `Controladora #${u.index + 1} · ${u.w} × ${u.h} px`));
        }
      }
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
      try { svg.setPointerCapture(e.pointerId); } catch { /* sem captura: o traço continua enquanto o rato estiver no ledwall */ }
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
      if (wasAuto) ctx.toast('O ledwall passou a Manual. "Repor automático" volta ao percurso calculado.');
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

  /** Saída do quadro de um circuito: automática (mostra a escolhida), fixada à mão ou nenhuma. */
  function outletPick(res: WiringResult, i: number): HTMLElement | null {
    const P = ctx.project(), plan = ctx.analysis().power, key = `${res.id}:${i}`;
    const cfg = powerOf(P);
    if (!cfg.boards.length) return null;
    const me = plan.circuits.find((c) => c.key === key);
    const taken = new Set(plan.circuits.filter((c) => c.key !== key && c.slot).map((c) => c.slot!.id));
    const free = cfg.boards.flatMap(slotsOf).filter((x) => !taken.has(x.id));
    const value = me?.pinned ? (cfg.pins[key] || 'none') : 'auto';
    const el = pick([
      ['auto', `Auto${me?.slot && !me.pinned ? ` — ${me.slot.label}` : ' — sem saída livre'}`],
      ['none', 'Sem saída'],
      ...free.map((x): [string, string] => [x.id, x.label]),
    ], value, (v) => {
      ctx.commit();
      const c = powerOf(P);
      if (v === 'auto') delete c.pins[key]; else c.pins[key] = v === 'none' ? '' : v;
      P.power = c;
      ctx.changed();
    });
    el.classList.add('outlet');
    el.addEventListener('click', (e) => e.stopPropagation());
    if (me?.slot) el.style.borderLeft = `4px solid ${PHASE_COLORS[me.slot.phase - 1]}`;
    return el;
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
        h('small', {}, isData && tiles ? [fiberFeedLabel(res, i), backupLabel(res, i) ? `B: ${backupLabel(res, i)}` : ''].filter(Boolean).join(' · ') : ''),
        h('span', {}, tiles ? `${tiles} tiles` : 'livre'),
        h('span', {}, tiles ? (isData ? `${big(load)} px` : `${big(load)} W · ${n(load / ctx.project().settings.mainsVoltage, 1)} A`) : ''),
        h('em', {}, tiles ? `${Math.round((tiles / cap) * 100)} %` : ''),
        !isData && tiles ? outletPick(res, i) : null);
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
        ['Controladoras', res.processor ? ctrlText(res) : '—'],
        ...(res.units.length > 1 ? res.units.map((u): [string, string] => [`Entrada #${u.index + 1}`, `${unitText(u)} · ${u.chains.length} portas`]) : res.units.length ? [['Sinal de entrada', unitText(res.units[0])] as [string, string]] : []),
        ...(res.fiber ? [['Fibra', fiberText(res) ?? '']] as [string, string][] : []),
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
