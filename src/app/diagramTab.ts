// Aba "Diagrama": esquema de sinal com equipamento da base de dados, elementos da cena e ligações entre portas.
import type { PortGroup, Signal } from '../core/db';
import { DiagNode, newId } from '../core/model';
import {
  NODE_HEAD, NODE_ROW, NODE_W, PortRow, SIGNALS, connect, generateDiagram, linkSignal, nodeHeight, nodeRows, nodeSubtitle,
  portPosition, pruneDiagram, removeNode,
} from '../core/diagram';
import { AppCtx, Tab, h, pick, s } from './dom';

type Pending = { node: string; row: PortRow } | null;

export function createDiagramTab(host: HTMLElement, ctx: AppCtx): Tab {
  const view = { x: 30, y: 20, k: 1 };
  let selNode: string | null = null, selLink: string | null = null;
  let pending: Pending = null;
  let query = '';
  let stageEl: HTMLElement | null = null;
  let fitted = false;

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
    const scene = project.items.filter((i) => (i.type === 'ledwall' || i.type === 'projector') && !d.nodes.some((nd) => nd.ref === i.id));
    const search = h('input', { type: 'text', placeholder: 'Procurar equipamento…', value: query });
    search.addEventListener('input', () => {
      query = search.value;
      const list = host.querySelector('.devices');
      if (list) list.replaceWith(deviceList());
    });
    const deviceList = (): HTMLElement => {
      const qq = query.trim().toLowerCase();
      const list = ctx.cat.db.devices.filter((x) => !qq || `${x.brand} ${x.model} ${x.category}`.toLowerCase().includes(qq));
      const groups = [...new Set(list.map((x) => x.category))];
      return h('div', { class: 'devices' }, ...groups.flatMap((c) => [
        h('div', { class: 'group' }, c),
        ...list.filter((x) => x.category === c).map((x) => h('button', {
          class: 'dev', title: x.note ?? '', onclick: () => addNode({ kind: 'device', device: x.id, label: x.model }),
        }, h('b', {}, x.model), h('small', {}, x.brand))),
      ]), !list.length && h('div', { class: 'empty' }, 'Nada encontrado.'));
    };
    return h('aside', { class: 'side' },
      h('h2', {}, 'Diagrama'),
      h('div', { class: 'pad actions wrap' },
        h('button', { class: 'primary', onclick: () => { mutate(() => { ctx.project().diagram = generateDiagram(project, ctx.cat); selNode = selLink = null; }); fit(); render(); ctx.toast('Diagrama gerado a partir da cena. Ctrl+Z repõe o anterior.'); } }, 'Gerar a partir da cena'),
        h('button', { onclick: () => { fit(); render(); } }, 'Enquadrar'),
        h('button', { onclick: () => mutate(() => { ctx.project().diagram = { nodes: [], links: [] }; selNode = selLink = null; }) }, 'Limpar')),
      scene.length ? h('h2', {}, 'Da cena') : null,
      scene.length ? h('div', { class: 'devices' }, ...scene.map((i) => h('button', {
        class: 'dev', onclick: () => addNode({ kind: i.type as 'ledwall' | 'projector', ref: i.id, label: i.name }),
      }, h('b', {}, i.name), h('small', {}, i.type === 'ledwall' ? 'Parede LED' : 'Projetor')))) : null,
      h('h2', {}, 'Equipamento'),
      h('div', { class: 'pad' }, search),
      deviceList(),
      h('div', { class: 'pad' }, h('button', { onclick: () => addNode({ kind: 'custom', label: 'Equipamento', ports: [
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
        h('b', {}, `Ligação ${SIGNALS[sig.type].label}${sig.mismatch ? ' — tipos diferentes, precisa de conversor' : ''}`), label,
        h('button', { onclick: () => mutate(() => { d.links = d.links.filter((l) => l.id !== selLink); selLink = null; }) }, 'Apagar ligação'));
    }
    if (!node) return null;
    const label = h('input', { type: 'text', value: node.label });
    label.addEventListener('change', () => mutate(() => { node.label = label.value; }));
    const box = h('div', { class: 'inspector' }, h('b', {}, nodeSubtitle(node, ctx.project(), ctx.cat)), label,
      h('button', { onclick: () => mutate(() => { removeNode(d, node.id); selNode = null; }) }, 'Apagar'));
    if (node.kind === 'custom') {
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

    for (const link of d.links) {
      const a = d.nodes.find((x) => x.id === link.from.node), b = d.nodes.find((x) => x.id === link.to.node);
      const p1 = a && portPosition(a, rowsOf.get(a.id)!, link.from), p2 = b && portPosition(b, rowsOf.get(b.id)!, link.to);
      if (!p1 || !p2) continue;
      const sig = linkSignal(link, d, project, ctx.cat);
      const dx = Math.max(40, Math.abs(p2.x - p1.x) / 2);
      const path = `M${p1.x},${p1.y} C${p1.x + dx},${p1.y} ${p2.x - dx},${p2.y} ${p2.x},${p2.y}`;
      const pickLink = (e: Event) => { e.stopPropagation(); selLink = link.id; selNode = null; pending = null; render(); };
      root.append(
        s('path', { d: path, fill: 'none', stroke: SIGNALS[sig.type].color, 'stroke-width': link.id === selLink ? 4 : 2, 'stroke-dasharray': sig.mismatch ? '6 4' : '' }),
        s('path', { d: path, fill: 'none', stroke: 'transparent', 'stroke-width': 12, class: 'hit', onpointerdown: pickLink }));
      if (link.label) root.append(s('text', { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 - 5, class: 'linklabel' }, link.label));
    }

    for (const node of d.nodes) {
      const rows = rowsOf.get(node.id)!, hgt = nodeHeight(rows);
      const g = s('g', { transform: `translate(${node.x},${node.y})`, class: `node k-${node.kind}${node.id === selNode ? ' sel' : ''}` });
      g.append(
        s('rect', { width: NODE_W, height: hgt, rx: 5, class: 'body', onpointerdown: (e: PointerEvent) => startDrag(e, node) }),
        s('rect', { width: NODE_W, height: NODE_HEAD, rx: 5, class: 'head', onpointerdown: (e: PointerEvent) => startDrag(e, node) }),
        s('text', { x: 9, y: 15, class: 'title' }, clip(node.label, 27)),
        s('text', { x: 9, y: 28, class: 'sub' }, clip(nodeSubtitle(node, project, ctx.cat), 34)));
      const port = (row: PortRow, i: number, right: boolean) => {
        const y = NODE_HEAD + i * NODE_ROW + NODE_ROW / 2;
        const isPending = pending?.node === node.id && pending.row.group.id === row.group.id && pending.row.index === row.index;
        const click = (e: Event) => { e.stopPropagation(); clickPort(node.id, row); };
        g.append(
          s('text', { x: right ? NODE_W - 11 : 11, y: y + 3.5, class: `port${row.used ? '' : ' free'}`, 'text-anchor': right ? 'end' : 'start' }, clip(row.label, 18)),
          s('circle', { cx: right ? NODE_W : 0, cy: y, r: isPending ? 7 : 5, fill: row.used ? SIGNALS[row.group.type].color : '#14171c', stroke: SIGNALS[row.group.type].color, 'stroke-width': 2, class: 'dot', onpointerdown: click }),
          s('rect', { x: right ? NODE_W / 2 : 0, y: y - NODE_ROW / 2, width: NODE_W / 2, height: NODE_ROW, fill: 'transparent', class: 'hit', onpointerdown: click }));
      };
      rows.inputs.forEach((r, i) => port(r, i, false));
      rows.outputs.forEach((r, i) => port(r, i, true));
      root.append(g);
    }
    svg.append(root);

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

  function startDrag(e: PointerEvent, node: DiagNode): void {
    e.stopPropagation();
    const sx = e.clientX, sy = e.clientY, ox = node.x, oy = node.y;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved) { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return; moved = true; ctx.commit(); }
      node.x = Math.round((ox + (ev.clientX - sx) / view.k) / 10) * 10;
      node.y = Math.round((oy + (ev.clientY - sy) / view.k) / 10) * 10;
      render();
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

  function clickPort(nodeId: string, row: PortRow): void {
    if (!pending) {
      if (row.used) return ctx.toast('Essa porta já está ligada. Seleciona a ligação e apaga-a para a libertar.');
      pending = { node: nodeId, row };
      return render();
    }
    const first = pending;
    pending = null;
    if (first.node === nodeId && first.row.group.id === row.group.id && first.row.index === row.index) return render();
    const d = diagram();
    ctx.commit();
    const err = connect(d, first, { node: nodeId, row });
    if (err) { ctx.toast(err, true); render(); return; }
    const sig = linkSignal(d.links[d.links.length - 1], d, ctx.project(), ctx.cat);
    if (sig.mismatch) ctx.toast('Tipos de sinal diferentes: a ligação fica a tracejado, precisa de conversor.');
    ctx.changed();
  }

  function legend(): HTMLElement {
    const used = new Set<Signal>();
    const d = diagram();
    for (const nd of d.nodes) for (const g of nodeRows(nd, d, ctx.project(), ctx.cat).inputs.concat(nodeRows(nd, d, ctx.project(), ctx.cat).outputs)) used.add((g.group as PortGroup).type);
    return h('div', { class: 'siglegend' }, ...[...used].map((t) => h('span', {}, h('i', { style: `background:${SIGNALS[t].color}` }), SIGNALS[t].label)));
  }

  function render(): void {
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
    if (!d.nodes.length) stageEl.append(h('div', { class: 'blank over' }, 'Diagrama vazio. Usa "Gerar a partir da cena" ou clica num equipamento da lista para o acrescentar. Liga clicando numa saída e depois numa entrada.'));
    else if (pending) stageEl.append(h('div', { class: 'hint' }, 'Agora clica na porta de destino (ou no fundo para cancelar).'));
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
