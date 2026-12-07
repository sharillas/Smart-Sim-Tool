// Aba "Diagrama": esquema de sinal com equipamento da base de dados, elementos da cena e ligações entre portas.
import type { DbDevice, PortGroup, Signal } from '../core/db';
import { DiagLink, DiagNode, DiagPort, Diagram, newId } from '../core/model';
import {
  NODE_HEAD, NODE_ROW, NODE_W, PortRow, SIGNALS, addBend, autoRoute, connect, generateDiagram, linkAt, linkColor, linkSignal, portColor, BACKUP_COLOR, isBackupLink, ART_PAD, artBlock, linkLabelPos, rowColor, nodeHeight, nodeRows, nodeSubtitle,
  portPosition, portRow, pruneDiagram, removeNode, routePoints,
} from '../core/diagram';
import { cloneDevice } from '../core/library';
import { cabinetList, ledProjectOf, screenSummary } from '../core/ledproject';
import { analyzeScreenIn } from '../core/ledgroup';
import { usedChains } from '../core/ledsignal';
import { EditorResult, newDevice, openDeviceEditor } from './deviceEditor';
import { AppCtx, Tab, h, pick, s } from './dom';
import { buildPowerGraph } from '../core/powerdiagram';
import { fitPower, powerCanvas, powerSide } from './powerView';
import { boardsPanel } from './boardsPanel';

type Pending = { node: string; row: PortRow } | null;

export function createDiagramTab(host: HTMLElement, ctx: AppCtx): Tab {
  const view = { x: 30, y: 20, k: 1 };
  let selNode: string | null = null, selLink: string | null = null;
  let pending: Pending = null;
  let query = '';
  let stageEl: HTMLElement | null = null;
  let rootEl: SVGGElement | null = null;
  let fitted = false;
  /** Diagrama de sinal (editável) ou de power (árvore gerada da cena, só de leitura). */
  let mode: 'signal' | 'power' = 'signal';
  const pview = { x: 30, y: 20, k: 1 };
  let pfitted = false;

  const diagram = () => ctx.project().diagram;
  const mutate = (fn: () => void) => { ctx.commit(); fn(); pruneDiagram(ctx.project(), ctx.cat); ctx.changed(); };

  /** Primeiro sítio livre na área visível para pousar um nó novo. */
  function freeSpot(): { x: number; y: number } {
    const r = stageEl?.getBoundingClientRect(), d = diagram();
    const boxes = d.nodes.map((nd) => ({ x: nd.x, y: nd.y, w: NODE_W, h: nodeHeight(nodeRows(nd, d, ctx.project(), ctx.cat)) }));
    const x0 = (20 - view.x) / view.k, y0 = (20 - view.y) / view.k;
    const x1 = ((r?.width ?? 800) - view.x) / view.k - NODE_W - 20, y1 = ((r?.height ?? 500) - view.y) / view.k - 140;
    const snap = (v: number) => Math.round(v / 10) * 10;
    for (let y = y0; y <= Math.max(y0, y1); y += 30)
      for (let x = x0; x <= Math.max(x0, x1); x += 30)
        if (!boxes.some((b) => x < b.x + b.w + 20 && x + NODE_W + 20 > b.x && y < b.y + b.h + 20 && y + 140 > b.y)) return { x: snap(x), y: snap(y) };
    const bottom = Math.max(0, ...boxes.map((b) => b.y + b.h));
    return { x: snap(x0), y: snap(bottom + 30) };
  }
  function addNode(n: Omit<DiagNode, 'id' | 'x' | 'y'>): void {
    mutate(() => { const id = newId('n'); diagram().nodes.push({ ...n, id, ...freeSpot() }); selNode = id; selLink = null; });
  }

  /** Abre o editor e aplica o resultado à biblioteca e ao projeto. */
  function editDevice(dev: DbDevice, onSaved?: (d: DbDevice) => void): void {
    openDeviceEditor(ctx, dev, (r: EditorResult) => {
      const lib = ctx.project().library;
      mutate(() => {
        if (r.action === 'save') {
          ctx.cat.saveUserDevice(r.device);
          if (lib) lib.devices = lib.devices.map((x) => (x.id === r.device.id ? cloneDevice(r.device) : x));
          onSaved?.(r.device);
        } else {
          ctx.cat.removeUserDevice(r.device.id);
          if (lib) lib.devices = lib.devices.filter((x) => x.id !== r.device.id);
        }
      });
      ctx.saveLibrary();
      ctx.toast(r.action === 'save' ? `"${r.device.model}" gravado na biblioteca.`
        : r.action === 'reset' ? `"${r.device.model}" voltou ao original da base de dados.` : 'Equipamento apagado da biblioteca.');
    });
  }

  function fit(): void {
    const d = diagram(), r = stageEl?.getBoundingClientRect();
    if (!d.nodes.length || !r || r.width < 50) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const node of d.nodes) {
      const hgt = nodeHeight(nodeRows(node, d, ctx.project(), ctx.cat));
      x0 = Math.min(x0, node.x); y0 = Math.min(y0, node.y); x1 = Math.max(x1, node.x + NODE_W); y1 = Math.max(y1, node.y + hgt);
    }
    view.k = Math.min(1.4, (r.width - 80) / (x1 - x0), (r.height - 80) / (y1 - y0));
    view.x = (r.width - (x1 - x0) * view.k) / 2 - x0 * view.k;
    view.y = (r.height - (y1 - y0) * view.k) / 2 - y0 * view.k;
  }

  function palette(): HTMLElement {
    const d = diagram(), project = ctx.project();
    const scene = project.items.filter((i) => i.type === 'projector' && !d.nodes.some((nd) => nd.ref === i.id));
    const lp = ledProjectOf(project), lpCabs = lp.screens.length ? cabinetList(project, ctx.cat) : [];
    const screens = lp.screens.filter((sc) => sc.pieces.length && !d.nodes.some((nd) => nd.kind === 'ledscreen' && nd.ref === sc.id));
    const search = h('input', { type: 'text', placeholder: 'Procurar equipamento…', value: query });
    search.addEventListener('input', () => {
      query = search.value;
      const list = host.querySelector('.devices');
      if (list) list.replaceWith(deviceList());
    });
    const deviceList = (): HTMLElement => {
      const qq = query.trim().toLowerCase();
      const list = ctx.cat.devices().filter((x) => !qq || `${x.brand} ${x.model} ${x.category}`.toLowerCase().includes(qq));
      const groups = [...new Set(list.map((x) => x.category))];
      return h('div', { class: 'devices' }, ...groups.flatMap((c) => [
        h('div', { class: 'group' }, c),
        ...list.filter((x) => x.category === c).map((x) => h('div', { class: 'devrow' },
          h('button', { class: 'dev', title: x.note ?? '', onclick: () => addNode({ kind: 'device', device: x.id, label: x.model }) },
            h('b', {}, x.model), h('small', {}, `${ctx.cat.isEdited(x.id) ? '✎ ' : ''}${x.brand}`)),
          h('button', { class: 'mini', title: 'Editar este equipamento', onclick: () => editDevice(x) }, '✎'))),
      ]), !list.length && h('div', { class: 'empty' }, 'Nada encontrado.'));
    };
    return h('aside', { class: 'side' },
      h('h2', {}, 'Diagrama'),
      modeToggle(),
      h('div', { class: 'pad actions wrap' },
        h('button', { class: 'primary', onclick: () => { mutate(() => { ctx.project().diagram = generateDiagram(project, ctx.cat); selNode = selLink = null; }); fit(); render(); ctx.toast('Diagrama gerado a partir da cena. Ctrl+Z repõe o anterior.'); } }, 'Gerar a partir da cena'),
        h('button', { onclick: () => { fit(); render(); } }, 'Enquadrar'),
        h('button', { onclick: () => mutate(() => { ctx.project().diagram = { nodes: [], links: [] }; selNode = selLink = null; }) }, 'Limpar')),
      scene.length ? h('h2', {}, 'Da cena') : null,
      scene.length ? h('div', { class: 'devices' }, ...scene.map((i) => h('button', {
        class: 'dev', onclick: () => addNode({ kind: 'projector', ref: i.id, label: i.name }),
      }, h('b', {}, i.name), h('small', {}, 'Projetor')))) : null,
      screens.length ? h('h2', {}, 'Do LED Project') : null,
      screens.length ? h('div', { class: 'devices' }, ...screens.map((sc) => h('button', {
        class: 'dev', title: screenSummary(sc, lpCabs), onclick: () => addNode({ kind: 'ledscreen', ref: sc.id, label: sc.name }),
      }, h('b', {}, sc.name), h('small', {}, screenSummary(sc, lpCabs))))) : null,
      h('h2', {}, 'Equipamento'),
      h('div', { class: 'pad' }, search),
      deviceList(),
      h('div', { class: 'pad actions wrap' },
        h('button', { title: 'Cria um equipamento na tua biblioteca', onclick: () => editDevice(newDevice(), (d) => addNode({ kind: 'device', device: d.id, label: d.model })) }, '+ Novo equipamento'),
        h('button', { title: 'Nó só deste diagrama, com portas definidas à mão', onclick: () => addNode({ kind: 'custom', label: 'Equipamento', ports: [
          { id: 'in-1', label: 'Entrada', dir: 'in', type: 'hdmi', count: 1 }, { id: 'out-1', label: 'Saída', dir: 'out', type: 'hdmi', count: 1 }] }) }, '+ Personalizado')),
    );
  }

  function inspector(): HTMLElement | null {
    const d = diagram();
    const node = d.nodes.find((x) => x.id === selNode);
    if (selLink && d.links.some((l) => l.id === selLink)) {
      const link = d.links.find((l) => l.id === selLink)!;
      const sig = linkSignal(link, d, ctx.project(), ctx.cat);
      const label = h('input', { type: 'text', value: link.label ?? '', placeholder: 'Etiqueta do cabo (ex.: 20 m)' });
      label.addEventListener('change', () => mutate(() => { link.label = label.value; }));
      return h('div', { class: 'inspector' },
        h('b', {}, `Ligação ${isBackupLink(link, d) ? 'de backup · ' : ''}${SIGNALS[sig.type].label}${sig.mismatch ? ' — tipos diferentes, precisa de conversor' : ''}`), label,
        h('p', { class: 'note' }, 'Caminho reto: arrasta um troço para o mover; duplo clique num troço acrescenta uma dobra.'),
        h('div', { class: 'actions wrap' },
          link.route && h('button', { onclick: () => mutate(() => { delete link.route; }) }, 'Caminho automático'),
          h('button', { onclick: () => mutate(() => { d.links = d.links.filter((l) => l.id !== selLink); selLink = null; }) }, 'Apagar ligação')));
    }
    if (!node) return null;
    const label = h('input', { type: 'text', value: node.label });
    label.addEventListener('change', () => mutate(() => { node.label = label.value; }));
    const dev = node.kind === 'device' ? ctx.cat.device(node.device ?? '') : undefined;
    const box = h('div', { class: 'inspector' }, h('b', {}, nodeSubtitle(node, ctx.project(), ctx.cat)), label,
      h('div', { class: 'actions wrap' },
        dev && h('button', { title: 'Muda as portas e os dados deste equipamento na biblioteca', onclick: () => editDevice(dev) }, 'Editar equipamento…'),
        node.kind === 'custom' && h('button', { title: 'Passa este nó a equipamento da biblioteca, para o reutilizar', onclick: () => editDevice(
          { id: newId('user'), brand: '', model: node.label, category: 'Personalizado', verified: 'utilizador', ports: JSON.parse(JSON.stringify(node.ports ?? [])) },
          (saved) => { node.kind = 'device'; node.device = saved.id; delete node.ports; }) }, 'Guardar na biblioteca'),
        h('button', { onclick: () => mutate(() => { removeNode(d, node.id); selNode = null; }) }, 'Apagar')));
    if (node.kind === 'ledscreen') {
      let autoData = 1, autoBk = 0;
      const lpd = ledProjectOf(ctx.project()), sc = lpd.screens.find((x) => x.id === node.ref);
      if (sc) {
        const an = analyzeScreenIn(lpd, sc, cabinetList(ctx.project(), ctx.cat), ctx.cat, ctx.project().settings);
        autoData = Math.max(1, usedChains(an).length); autoBk = an.backup.mode !== 'none' ? an.backup.ports.filter((p) => p >= 0).length : 0;
      }
      const num = (label: string, get: () => number | undefined, auto: number, set: (v: number | undefined) => void) => {
        const i = h('input', { type: 'number', min: 0, max: 128, value: get() ?? '', placeholder: `${auto} (cablagem)` });
        i.addEventListener('change', () => mutate(() => { const v = i.value.trim(); set(v === '' ? undefined : Math.max(0, Math.min(128, Math.round(+v)))); }));
        return h('label', { class: 'portrow' }, h('span', {}, label), i);
      };
      box.append(h('p', { class: 'note' }, 'Portas deste ecrã: vazio = as calculadas no LED Project (separador Sinal). Podes mudar o número e acrescentar outras (fibra, loop…).'),
        num('Portas de dados', () => node.ledPorts, autoData, (v) => { if (v && v > 0) node.ledPorts = v; else delete node.ledPorts; }),
        num('Portas de backup', () => node.ledBackup, autoBk, (v) => { if (v === undefined) delete node.ledBackup; else node.ledBackup = v; }));
    }
    if (node.kind === 'custom' || node.kind === 'ledscreen') {
      const ports = node.ports ?? (node.ports = []);
      const types = (Object.keys(SIGNALS) as Signal[]).map((t): [string, string] => [t, SIGNALS[t].label]);
      for (const p of ports) {
        const name = h('input', { type: 'text', value: p.label });
        name.addEventListener('change', () => mutate(() => { p.label = name.value; }));
        const count = h('input', { type: 'number', min: 1, max: 64, value: p.count });
        count.addEventListener('change', () => mutate(() => { p.count = Math.max(1, Math.min(64, Math.round(+count.value) || 1)); }));
        box.append(h('div', { class: 'portrow' }, name,
          pick([['in', 'Entrada'], ['out', 'Saída']], p.dir, (v) => mutate(() => { p.dir = v as 'in' | 'out'; })),
          pick(types, p.type, (v) => mutate(() => { p.type = v; })), count,
          h('button', { title: 'Remover porta', onclick: () => mutate(() => { node.ports = ports.filter((x) => x !== p); }) }, '×')));
      }
      box.append(h('button', { onclick: () => mutate(() => { ports.push({ id: newId('pt'), label: 'Porta', dir: 'out', type: 'hdmi', count: 1 }); }) }, '+ Porta'));
    }
    return box;
  }

  function canvas(): SVGSVGElement {
    const d = diagram(), project = ctx.project();
    const svg = s('svg', { class: 'graph' });
    const root = s('g', { transform: `translate(${view.x},${view.y}) scale(${view.k})` });
    const rowsOf = new Map(d.nodes.map((nd) => [nd.id, nodeRows(nd, d, project, ctx.cat)]));

    // Ligações numa camada própria: ao arrastar um nó ou um troço só ela é refeita (o resto do ecrã não se reconstrói).
    const linkLayer = s('g', { class: 'links' });
    const nodeEls = new Map<string, SVGGElement>();
    const fillLinks = (): void => {
      for (const link of d.links) {
        const a = d.nodes.find((x) => x.id === link.from.node), b = d.nodes.find((x) => x.id === link.to.node);
        const p1 = a && portPosition(a, rowsOf.get(a.id)!, link.from), p2 = b && portPosition(b, rowsOf.get(b.id)!, link.to);
        if (!p1 || !p2) continue;
        const sig = linkSignal(link, d, project, ctx.cat);
        const pts = routePoints(p1, p2, link.route);
        const path = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ');
        const sel = link.id === selLink;
        linkLayer.append(s('path', { d: path, fill: 'none', stroke: linkColor(link, d, project, ctx.cat), 'stroke-width': sel ? 4 : 2, 'stroke-dasharray': sig.mismatch ? '6 4' : '', 'stroke-linejoin': 'round', 'data-link': link.id }));
        // Um alvo por troço: clicar escolhe a ligação; arrastar um troço do meio move-o; duplo clique acrescenta uma dobra.
        for (let k = 0; k + 1 < pts.length; k++) {
          const a = pts[k], b = pts[k + 1];
          const movable = k >= 1 && k + 1 < pts.length - 1;
          const vertical = Math.abs(a.x - b.x) < 1e-6;
          linkLayer.append(s('path', {
            d: `M${a.x},${a.y} L${b.x},${b.y}`, fill: 'none', stroke: 'transparent', 'stroke-width': 12, 'data-link': link.id,
            class: `hit${sel && movable ? (vertical ? ' segx' : ' segy') : ''}`,
            onpointerdown: (e: PointerEvent) => startSegment(e, link, k, movable, p1, p2),
          }));
          if (sel && movable) linkLayer.append(s('circle', { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, r: 3.5, class: 'seghandle', 'pointer-events': 'none' }));
        }
        if (link.label) {
          const lp = linkLabelPos(pts, link.label);
          linkLayer.append(s('text', { x: lp.x, y: lp.y, class: 'linklabel', 'text-anchor': lp.anchor === 'l' ? 'start' : lp.anchor === 'r' ? 'end' : 'middle' }, link.label));
        }
      }
    };
    fillLinks();
    refreshLinks = (): void => { linkLayer.replaceChildren(); fillLinks(); };
    moveNodeEl = (node: DiagNode): void => { nodeEls.get(node.id)?.setAttribute('transform', `translate(${node.x},${node.y})`); };
    root.append(linkLayer);

    for (const node of d.nodes) {
      const rows = rowsOf.get(node.id)!, hgt = nodeHeight(rows);
      const g = s('g', { transform: `translate(${node.x},${node.y})`, class: `node k-${node.kind}${node.id === selNode ? ' sel' : ''}` });
      g.append(
        s('rect', { width: NODE_W, height: hgt, rx: 5, class: 'body', ...(node.tint ? { style: `stroke:${node.tint};stroke-width:2.5${node.backup ? ';stroke-dasharray:7 4' : ''}` } : {}), onpointerdown: (e: PointerEvent) => startDrag(e, node) }),
        s('rect', { width: NODE_W, height: NODE_HEAD, rx: 5, class: 'head', onpointerdown: (e: PointerEvent) => startDrag(e, node) }),
        s('text', { x: 9, y: 15, class: 'title' }, clip(node.label, 27)),
        s('text', { x: 9, y: 28, class: 'sub' }, clip(nodeSubtitle(node, project, ctx.cat), 34)));
      if (rows.art) {
        // Desenho do ecrã (LED Project): as formas das peças pintadas pela cadeia de sinal, com o início de cada cadeia marcado.
        const art = s('g', { transform: `translate(8,${NODE_HEAD + ART_PAD})`, 'pointer-events': 'none', class: 'screenart' });
        for (const p of rows.art.pieces)
          art.append(s('polygon', { points: p.points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '), fill: p.color, 'fill-opacity': 0.8, stroke: '#0e1014', 'stroke-width': 0.8, 'stroke-linejoin': 'round' }));
        for (const t of rows.art.tags)
          art.append(s('circle', { cx: t.x, cy: t.y, r: t.r, fill: t.color, stroke: '#0e1014', 'stroke-width': 1.2 }),
            s('text', { x: t.x, y: t.y + t.r * 0.37, 'text-anchor': 'middle', class: 'arttag', style: `font-size:${(t.r * 1.1).toFixed(1)}px` }, t.text));
        g.append(art);
      }
      const port = (row: PortRow, i: number, right: boolean) => {
        const y = NODE_HEAD + artBlock(rows) + i * NODE_ROW + NODE_ROW / 2;
        const isPending = pending?.node === node.id && pending.row.group.id === row.group.id && pending.row.index === row.index;
        const down = (e: PointerEvent) => startWire(e, node, row);
        const tag = { 'data-node': node.id, 'data-port': row.group.id, 'data-index': row.index };
        g.append(
          s('text', { x: right ? NODE_W - 11 : 11, y: y + 3.5, class: `port${row.used ? '' : ' free'}`, 'text-anchor': right ? 'end' : 'start' }, clip(row.label, 18)),
          s('rect', { x: right ? NODE_W / 2 : 0, y: y - NODE_ROW / 2, width: NODE_W / 2, height: NODE_ROW, fill: 'transparent', class: 'hit', onpointerdown: down, ...tag }),
          s('circle', { cx: right ? NODE_W : 0, cy: y, r: isPending ? 7 : 5, fill: row.used ? rowColor(node, row) : '#14171c', stroke: rowColor(node, row), 'stroke-width': 2, class: 'dot', onpointerdown: down, ...tag }));
      };
      rows.inputs.forEach((r, i) => port(r, i, false));
      rows.outputs.forEach((r, i) => port(r, i, true));
      nodeEls.set(node.id, g);
      root.append(g);
    }
    svg.append(root);
    rootEl = root;

    svg.addEventListener('pointerdown', (e) => {
      if (e.target !== svg) return;
      const sx = e.clientX, sy = e.clientY, ox = view.x, oy = view.y;
      let moved = false;
      const move = (ev: PointerEvent) => { moved = true; view.x = ox + ev.clientX - sx; view.y = oy + ev.clientY - sy; root.setAttribute('transform', `translate(${view.x},${view.y}) scale(${view.k})`); };
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); if (!moved && (selNode || selLink || pending)) { selNode = selLink = null; pending = null; render(); } };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = svg.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      const k = Math.min(2.5, Math.max(0.25, view.k * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
      view.x = mx - ((mx - view.x) / view.k) * k; view.y = my - ((my - view.y) / view.k) * k; view.k = k;
      root.setAttribute('transform', `translate(${view.x},${view.y}) scale(${view.k})`);
    }, { passive: false });
    return svg;
  }

  let refreshLinks: () => void = () => undefined;
  let moveNodeEl: (node: DiagNode) => void = () => undefined;

  function startDrag(e: PointerEvent, node: DiagNode): void {
    e.stopPropagation();
    const sx = e.clientX, sy = e.clientY, ox = node.x, oy = node.y;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved) { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return; moved = true; ctx.commit(); }
      node.x = Math.round((ox + (ev.clientX - sx) / view.k) / 10) * 10;
      node.y = Math.round((oy + (ev.clientY - sy) / view.k) / 10) * 10;
      moveNodeEl(node);   // só o nó e as suas ligações: reconstruir o ecrã inteiro a cada movimento é que o tornava lento
      refreshLinks();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved) ctx.changed();
      else { selNode = node.id; selLink = null; render(); }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  /** Cabo reto (horizontal / vertical) de uma saída (a) para uma entrada (b). */
  const cable = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    routePoints(a, b, autoRoute(a, b)).map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ');

  /**
   * Troço de uma ligação: clique seleciona; arrastar (troços do meio de uma ligação já selecionada, ou de qualquer uma)
   * move o troço na perpendicular, com passo de 10.
   */
  function startSegment(e: PointerEvent, link: DiagLink, seg: number, movable: boolean, p1: { x: number; y: number }, p2: { x: number; y: number }): void {
    e.stopPropagation();
    if (e.button !== 0) return;
    const sx = e.clientX, sy = e.clientY;
    const base = link.route && link.route.length % 2 === 1 ? [...link.route] : autoRoute(p1, p2);
    const idx = seg - 1, vertical = idx % 2 === 0; // r[par] = x (troço vertical); r[ímpar] = y (troço horizontal)
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!movable) return;
      if (!moved) { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return; moved = true; ctx.commit(); }
      const r = [...base];
      r[idx] = Math.round((base[idx] + (vertical ? ev.clientX - sx : ev.clientY - sy) / view.k) / 10) * 10;
      link.route = r;
      selLink = link.id; selNode = null;
      refreshLinks();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved) { ctx.changed(); return; }
      // Duplo clique (o ecrã é redesenhado entre cliques, por isso conta-se à mão): acrescenta uma dobra.
      const now = performance.now();
      if (lastClick && lastClick.link === link.id && lastClick.seg === seg && now - lastClick.t < 400 && seg >= 1 && seg <= base.length) {
        lastClick = null;
        mutate(() => { link.route = addBend(p1, p2, link.route, seg); selLink = link.id; });
        return;
      }
      lastClick = { link: link.id, seg, t: now };
      selLink = link.id; selNode = null; pending = null; render();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }
  let lastClick: { link: string; seg: number; t: number } | null = null;
  const samePort = (a: DiagPort, b: DiagPort) => a.node === b.node && a.port === b.port && a.index === b.index;

  /**
   * Arrastar a partir de uma porta: de uma porta livre cria uma ligação nova até à porta onde se larga;
   * de uma porta ligada, desliga essa ponta e leva-a para outra porta. Sem arrastar, funciona por cliques.
   */
  function startWire(e: PointerEvent, node: DiagNode, row: PortRow): void {
    e.stopPropagation();
    if (e.button !== 0 || !rootEl) return;
    const d = diagram(), project = ctx.project();
    const here: DiagPort = { node: node.id, port: row.group.id, index: row.index };
    const moving = row.used ? linkAt(d, here) : undefined;
    // Ponta fixa do cabo: a outra ponta da ligação existente, ou esta porta.
    const fixed: DiagPort = moving ? (samePort(moving.from, here) ? moving.to : moving.from) : here;
    const fixedNode = d.nodes.find((x) => x.id === fixed.node);
    const fixedRows = fixedNode && nodeRows(fixedNode, d, project, ctx.cat);
    const anchor = fixedNode && fixedRows && portPosition(fixedNode, fixedRows, fixed);
    const fixedGroup = fixedRows && [...fixedRows.inputs, ...fixedRows.outputs].find((r) => r.group.id === fixed.port)?.group;
    if (!anchor || !fixedGroup) return;
    const root = rootEl, svg = root.ownerSVGElement!;
    const toLocal = (ev: PointerEvent) => {
      const r = svg.getBoundingClientRect();
      return { x: (ev.clientX - r.left - view.x) / view.k, y: (ev.clientY - r.top - view.y) / view.k };
    };
    const sx = e.clientX, sy = e.clientY;
    let ghost: SVGPathElement | null = null;
    const move = (ev: PointerEvent) => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
        ghost = s('path', { fill: 'none', stroke: portColor(fixedGroup), 'stroke-width': 2.5, 'stroke-dasharray': '7 4', class: 'ghost', 'pointer-events': 'none' });
        root.append(ghost);
        if (moving) root.querySelectorAll(`[data-link="${moving.id}"]`).forEach((el) => el.setAttribute('opacity', '0.15'));
        pending = null;
      }
      const p = toLocal(ev);
      ghost.setAttribute('d', fixedGroup.dir === 'out' ? cable(anchor, p) : cable(p, anchor));
      root.querySelectorAll('.drop').forEach((el) => el.classList.remove('drop'));
      dropTarget(ev)?.el.classList.add('drop');
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (!ghost) return clickPort(node.id, row);
      const target = dropTarget(ev);
      if (!target || samePort(target.port, here) || samePort(target.port, fixed)) return render();
      tryLink(fixed, target.port, moving);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  /** Porta por baixo do rato (lida dos atributos data-* da bolinha ou da linha da porta). */
  function dropTarget(ev: PointerEvent): { el: SVGElement; port: DiagPort } | null {
    const hits = document.elementsFromPoint(ev.clientX, ev.clientY)
      .filter((x): x is SVGElement => x instanceof SVGElement && !!x.dataset.node);
    const el = hits.find((x) => x.classList.contains('dot')) ?? hits[0];
    if (!el) return null;
    const dot = el.classList.contains('dot') ? el : el.parentElement?.querySelector<SVGElement>(
      `.dot[data-port="${el.dataset.port}"][data-index="${el.dataset.index}"]`) ?? el;
    return { el: dot, port: { node: el.dataset.node!, port: el.dataset.port!, index: +el.dataset.index! } };
  }

  /**
   * Liga `a` a `b` (a ordem não importa: uma tem de ser saída e a outra entrada).
   * `replacing` é a ligação que está a mudar de sítio: sai antes de validar e fica como estava se a nova falhar.
   */
  function tryLink(a: DiagPort, b: DiagPort, replacing?: DiagLink): void {
    const d = diagram(), project = ctx.project();
    const trial: Diagram = { nodes: d.nodes, links: d.links.filter((l) => l !== replacing) };
    const rowOf = (p: DiagPort) => {
      const nd = d.nodes.find((x) => x.id === p.node);
      return nd ? portRow(trial, nd, project, ctx.cat, p.port, p.index) : null;
    };
    const ra = rowOf(a), rb = rowOf(b);
    if (!ra || !rb) { render(); return; }
    const err = connect(trial, { node: a.node, row: ra }, { node: b.node, row: rb });
    if (err) { ctx.toast(err, true); render(); return; }
    const added = trial.links[trial.links.length - 1];
    if (replacing?.label) added.label = replacing.label;
    ctx.commit();
    d.links = trial.links;
    selLink = added.id; selNode = null;
    if (linkSignal(added, d, project, ctx.cat).mismatch) ctx.toast('Tipos de sinal diferentes: a ligação fica a tracejado, precisa de conversor.');
    ctx.changed();
  }

  function clickPort(nodeId: string, row: PortRow): void {
    if (!pending) {
      if (row.used) return ctx.toast('Essa porta já está ligada. Arrasta a partir dela para levar o cabo para outra porta.');
      pending = { node: nodeId, row };
      return render();
    }
    const first = pending;
    pending = null;
    if (first.node === nodeId && first.row.group.id === row.group.id && first.row.index === row.index) return render();
    tryLink({ node: first.node, port: first.row.group.id, index: first.row.index }, { node: nodeId, port: row.group.id, index: row.index });
  }

  function legend(): HTMLElement {
    const used = new Set<Signal>();
    const d = diagram();
    for (const nd of d.nodes) for (const g of nodeRows(nd, d, ctx.project(), ctx.cat).inputs.concat(nodeRows(nd, d, ctx.project(), ctx.cat).outputs)) used.add((g.group as PortGroup).type);
    return h('div', { class: 'siglegend' }, ...[...used].map((t) => h('span', {}, h('i', { style: `background:${SIGNALS[t].color}` }), SIGNALS[t].label)),
      d.links.some((l) => isBackupLink(l, d)) ? h('span', {}, h('i', { style: `background:${BACKUP_COLOR}` }), 'Backup / redundância') : null);
  }

  function modeToggle(): HTMLElement {
    const b = (m: 'signal' | 'power', label: string) => h('button', { class: mode === m ? 'primary' : '', onclick: () => { if (mode !== m) { mode = m; render(); } } }, label);
    return h('div', { class: 'pad actions' }, b('signal', 'Sinal'), b('power', 'Power'));
  }

  function renderPower(): void {
    const graph = buildPowerGraph(ctx.project(), ctx.cat, ctx.analysis());
    stageEl = h('div', { class: 'stage graphstage' });
    host.replaceChildren(h('aside', { class: 'side' }, h('h2', {}, 'Diagrama'), modeToggle(), powerSide(graph, () => { fitPower(graph, pview, stageEl!.clientWidth, stageEl!.clientHeight); render(); }), h('h2', {}, 'Quadros elétricos'), h('div', { class: 'pad' }, boardsPanel(ctx, render))), stageEl);
    const r = stageEl.getBoundingClientRect();
    if (!pfitted && r.width > 50) { pfitted = true; fitPower(graph, pview, r.width, r.height); }
    stageEl.append(powerCanvas(graph, pview));
    stageEl.append(h('div', { class: 'siglegend' },
      ...['L1', 'L2', 'L3'].map((l, i) => h('span', {}, h('i', { style: `background:${['#e03131', '#f59f00', '#1c7ed6'][i]}` }), l)),
      h('span', {}, h('i', { style: 'background:#74c0fc' }), 'Equipamento')));
    if (!graph.nodes.some((n) => n.kind !== 'mains')) stageEl.append(h('div', { class: 'blank over' }, 'Sem consumos para mostrar. Acrescenta ecrãs no LED Project ou equipamento no diagrama de sinal.'));
  }

  function render(): void {
    if (mode === 'power') { renderPower(); return; }
    const d = diagram();
    if (selNode && !d.nodes.some((x) => x.id === selNode)) selNode = null;
    if (selLink && !d.links.some((x) => x.id === selLink)) selLink = null;
    const side = host.querySelector('aside.side');
    const scroll = side?.scrollTop ?? 0;
    const hadFocus = document.activeElement?.closest?.('.side') && (document.activeElement as HTMLInputElement).placeholder?.startsWith('Procurar');
    stageEl = h('div', { class: 'stage graphstage' });
    host.replaceChildren(palette(), stageEl);
    stageEl.append(canvas());
    const insp = inspector();
    if (insp) stageEl.append(insp);
    stageEl.append(legend());
    if (!d.nodes.length) stageEl.append(h('div', { class: 'blank over' }, 'Diagrama vazio. Usa "Gerar a partir da cena" ou clica num equipamento da lista para o acrescentar. Liga arrastando de uma saída para uma entrada.'));
    else if (pending) stageEl.append(h('div', { class: 'hint' }, 'Agora clica na porta de destino (ou no fundo para cancelar). Também podes arrastar de porta para porta.'));
    host.querySelector('aside.side')!.scrollTop = scroll;
    if (hadFocus) { const i = host.querySelector<HTMLInputElement>('.side input[type=text]'); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length); }
    if (!fitted && d.nodes.length && stageEl.getBoundingClientRect().width > 50) { fitted = true; fit(); render(); }
  }

  function deleteSelected(): boolean {
    const d = diagram();
    if (selLink) { mutate(() => { d.links = d.links.filter((l) => l.id !== selLink); selLink = null; }); return true; }
    if (selNode) { mutate(() => { removeNode(d, selNode!); selNode = null; }); return true; }
    return false;
  }

  const clip = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);
  return { render, deleteSelected };
}
