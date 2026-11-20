// Diagrama de sinal: portas de cada nó, geometria partilhada pelo ecrã e pelo PDF, e geração a partir do projeto.
import type { Catalog, PortGroup, Signal } from './db';
import { DiagLink, DiagNode, DiagPort, Diagram, Project, newId } from './model';
import { analyzeWiring } from './wiring';

export const SIGNALS: Record<Signal, { label: string; color: string }> = {
  hdmi: { label: 'HDMI', color: '#2f9e44' },
  sdi: { label: 'SDI', color: '#e03131' },
  dp: { label: 'DisplayPort', color: '#7048e8' },
  dvi: { label: 'DVI', color: '#868e96' },
  led: { label: 'Dados LED (Cat)', color: '#f08c00' },
  fiber: { label: 'Fibra', color: '#1098ad' },
  eth: { label: 'Rede', color: '#1c7ed6' },
  ref: { label: 'Sincronismo', color: '#b08900' },
  audio: { label: 'Áudio', color: '#d6336c' },
};

export const NODE_W = 200, NODE_HEAD = 36, NODE_ROW = 18, NODE_PAD = 8;

const PROJECTOR_PORTS: PortGroup[] = [
  { id: 'in-hdmi', label: 'HDMI', dir: 'in', type: 'hdmi', count: 1 },
  { id: 'in-sdi', label: 'SDI', dir: 'in', type: 'sdi', count: 1 },
  { id: 'in-dp', label: 'DisplayPort', dir: 'in', type: 'dp', count: 1 },
];

/** Grupos de portas de um nó. */
export function nodePorts(node: DiagNode, project: Project, cat: Catalog): PortGroup[] {
  if (node.kind === 'device') return cat.device(node.device ?? '')?.ports ?? [];
  if (node.kind === 'projector') return PROJECTOR_PORTS;
  if (node.kind === 'ledwall') {
    const wall = project.items.find((i) => i.id === node.ref);
    const res = wall?.type === 'ledwall' ? analyzeWiring(wall, cat, project.settings) : null;
    const data = node.ledPorts && node.ledPorts > 0 ? node.ledPorts : Math.max(1, res?.data.length ?? 1);
    const groups: PortGroup[] = [{ id: 'in-led', label: 'Porta', dir: 'in', type: 'led', count: data }];
    // Backup: o cabo entra pelo último painel de cada cadeia (anel ou controladora espelho).
    const bk = node.ledBackup !== undefined && node.ledBackup >= 0 ? node.ledBackup
      : res && res.backup.mode !== 'none' ? res.backup.ports.length : 0;
    if (bk > 0) groups.push({ id: 'in-led-b', label: 'Backup', dir: 'in', type: 'led', count: bk });
    // Portas acrescentadas à mão (ex.: entrada de fibra, saída de loop).
    for (const p of node.ports ?? []) groups.push(p as PortGroup);
    return groups;
  }
  return (node.ports ?? []) as PortGroup[];
}

export function nodeSubtitle(node: DiagNode, project: Project, cat: Catalog): string {
  if (node.kind === 'device') { const d = cat.device(node.device ?? ''); return d ? `${d.brand} ${d.model}` : 'Dispositivo desconhecido'; }
  const item = project.items.find((i) => i.id === node.ref);
  if (node.kind === 'ledwall') return item?.type === 'ledwall' ? `Parede LED · ${cat.led(item.panel)?.model ?? ''}` : 'Parede LED removida';
  if (node.kind === 'projector') { const p = item?.type === 'projector' ? cat.projector(item.model) : undefined; return p ? `${p.brand} ${p.model}` : 'Projetor removido'; }
  return 'Personalizado';
}

export interface PortRow { group: PortGroup; index: number; used: boolean; label: string }

export interface Pt { x: number; y: number }

/** Caminho automático: em L a meio caminho, ou a contornar quando a entrada fica atrás da saída. */
export function autoRoute(p1: Pt, p2: Pt): number[] {
  const r10 = (v: number) => Math.round(v / 10) * 10;
  if (p2.x - p1.x >= 40) return [r10((p1.x + p2.x) / 2)];
  return [r10(p1.x + 24), r10((p1.y + p2.y) / 2), r10(p2.x - 24)];
}

/** Pontos do caminho ortogonal de uma ligação (saída p1 → entrada p2). */
export function routePoints(p1: Pt, p2: Pt, route?: number[]): Pt[] {
  const r = route && route.length % 2 === 1 ? route : autoRoute(p1, p2);
  const pts: Pt[] = [p1];
  let cur = { ...p1 };
  r.forEach((v, i) => { cur = i % 2 === 0 ? { x: v, y: cur.y } : { x: cur.x, y: v }; pts.push(cur); });
  pts.push({ x: cur.x, y: p2.y }, p2);
  return pts;
}

/** Acrescenta uma dobra a meio do troço `seg` (1…n) do caminho. */
export function addBend(p1: Pt, p2: Pt, route: number[] | undefined, seg: number): number[] {
  const r = route && route.length % 2 === 1 ? [...route] : autoRoute(p1, p2);
  const pts = routePoints(p1, p2, r);
  const a = pts[seg], b = pts[seg + 1];
  if (!a || !b || seg < 1 || seg > r.length) return r;
  const vertical = Math.abs(a.x - b.x) < 1e-6;
  const v = r[seg - 1];
  const mid = Math.round((vertical ? (a.y + b.y) / 2 : (a.x + b.x) / 2) / 10) * 10;
  r.splice(seg, 0, mid, v + 30);
  return r;
}

/** Linhas visíveis de um nó: as portas em uso mais a próxima livre de cada grupo. */
export function nodeRows(node: DiagNode, diagram: Diagram, project: Project, cat: Catalog): { inputs: PortRow[]; outputs: PortRow[] } {
  const inputs: PortRow[] = [], outputs: PortRow[] = [];
  for (const group of nodePorts(node, project, cat)) {
    const used = new Set<number>();
    for (const l of diagram.links) {
      if (l.from.node === node.id && l.from.port === group.id) used.add(l.from.index);
      if (l.to.node === node.id && l.to.port === group.id) used.add(l.to.index);
    }
    const shown = [...used].filter((i) => i < group.count).sort((a, b) => a - b);
    let free = 0;
    while (used.has(free)) free++;
    if (free < group.count) shown.push(free);
    shown.sort((a, b) => a - b);
    for (const index of shown) {
      const left = group.count - used.size;
      const isFree = !used.has(index);
      const label = group.count === 1 ? group.label : `${group.label} ${index + 1}${isFree && left > 1 ? ` +${left - 1}` : ''}`;
      (group.dir === 'in' ? inputs : outputs).push({ group, index, used: !isFree, label });
    }
  }
  return { inputs, outputs };
}

export const nodeHeight = (rows: { inputs: PortRow[]; outputs: PortRow[] }): number =>
  NODE_HEAD + Math.max(1, rows.inputs.length, rows.outputs.length) * NODE_ROW + NODE_PAD;

/** Posição (no espaço do diagrama) de uma porta; null se a linha não existir. */
export function portPosition(node: DiagNode, rows: { inputs: PortRow[]; outputs: PortRow[] }, p: DiagPort): { x: number; y: number } | null {
  for (const [list, x] of [[rows.inputs, node.x], [rows.outputs, node.x + NODE_W]] as const) {
    const i = list.findIndex((r) => r.group.id === p.port && r.index === p.index);
    if (i >= 0) return { x, y: node.y + NODE_HEAD + i * NODE_ROW + NODE_ROW / 2 };
  }
  return null;
}

export function linkSignal(link: DiagLink, diagram: Diagram, project: Project, cat: Catalog): { type: Signal; mismatch: boolean } {
  const find = (p: DiagPort) => {
    const n = diagram.nodes.find((x) => x.id === p.node);
    return n ? nodePorts(n, project, cat).find((g) => g.id === p.port) : undefined;
  };
  const a = find(link.from), b = find(link.to);
  return { type: (a?.type ?? b?.type ?? 'hdmi') as Signal, mismatch: !!a && !!b && a.type !== b.type };
}

/** Linha de uma porta concreta (grupo + índice), com o estado de ocupação atual; null se não existir. */
export function portRow(diagram: Diagram, node: DiagNode, project: Project, cat: Catalog, portId: string, index: number): PortRow | null {
  const group = nodePorts(node, project, cat).find((g) => g.id === portId);
  if (!group || index < 0 || index >= group.count) return null;
  const used = diagram.links.some((l) => (l.from.node === node.id && l.from.port === portId && l.from.index === index)
    || (l.to.node === node.id && l.to.port === portId && l.to.index === index));
  return { group, index, used, label: group.count === 1 ? group.label : `${group.label} ${index + 1}` };
}

/** Ligação que usa esta porta, se houver. */
export function linkAt(diagram: Diagram, p: DiagPort): DiagLink | undefined {
  const same = (a: DiagPort) => a.node === p.node && a.port === p.port && a.index === p.index;
  return diagram.links.find((l) => same(l.from) || same(l.to));
}

/** Liga uma saída a uma entrada. Devolve o erro, ou null se ligou. */
export function connect(diagram: Diagram, a: { node: string; row: PortRow }, b: { node: string; row: PortRow }): string | null {
  if (a.node === b.node) return 'Não se liga um equipamento a si próprio.';
  if (a.row.group.dir === b.row.group.dir) return 'Liga uma saída a uma entrada.';
  const [from, to] = a.row.group.dir === 'out' ? [a, b] : [b, a];
  if (to.row.used) return 'Essa entrada já está ocupada.';
  if (from.row.used) return 'Essa saída já está ocupada.';
  diagram.links.push({
    id: newId('k'),
    from: { node: from.node, port: from.row.group.id, index: from.row.index },
    to: { node: to.node, port: to.row.group.id, index: to.row.index },
  });
  return null;
}

export function removeNode(diagram: Diagram, id: string): void {
  diagram.nodes = diagram.nodes.filter((n) => n.id !== id);
  diagram.links = diagram.links.filter((l) => l.from.node !== id && l.to.node !== id);
}

/** Remove ligações cujos nós ou portas deixaram de existir (ex.: a parede passou a ter menos portas). */
export function pruneDiagram(project: Project, cat: Catalog): void {
  const d = project.diagram;
  const ok = (p: DiagPort) => {
    const n = d.nodes.find((x) => x.id === p.node);
    const g = n && nodePorts(n, project, cat).find((x) => x.id === p.port);
    return !!g && p.index < g.count;
  };
  d.links = d.links.filter((l) => ok(l.from) && ok(l.to));
}

/** Cria o diagrama base a partir da cena: fonte → controladoras → paredes LED, e fonte → projetores. */
export function generateDiagram(project: Project, cat: Catalog): Diagram {
  const d: Diagram = { nodes: [], links: [] };
  const node = (n: Omit<DiagNode, 'id'>): DiagNode => { const x = { ...n, id: newId('n') }; d.nodes.push(x); return x; };
  const link = (from: DiagPort, to: DiagPort, label?: string) => d.links.push({ id: newId('k'), from, to, ...(label ? { label } : {}) });
  const source = node({ kind: 'device', device: 'generic-media-server', label: 'Media server', x: 40, y: 40 });
  const outUsed: Record<string, number> = {};
  /** Liga a fonte a um destino, pela primeira saída livre de um tipo que o destino aceite. */
  const feed = (target: DiagNode) => {
    const inputs = nodePorts(target, project, cat).filter((g) => g.dir === 'in' && g.type !== 'ref' && g.type !== 'led');
    for (const out of cat.device('generic-media-server')?.ports.filter((g) => g.dir === 'out') ?? []) {
      const into = inputs.find((g) => g.type === out.type);
      const n = outUsed[out.id] ?? 0;
      if (!into || n >= out.count) continue;
      outUsed[out.id] = n + 1;
      link({ node: source.id, port: out.id, index: n }, { node: target.id, port: into.id, index: 0 });
      return;
    }
  };

  // Projetores em cima; cada controladora fica à altura da sua parede, para os cabos não passarem por trás de caixas.
  let y = 40;
  for (const item of project.items) {
    if (item.type !== 'projector') continue;
    feed(node({ kind: 'projector', ref: item.id, label: item.name, x: 680, y }));
    y += NODE_HEAD + 3 * NODE_ROW + NODE_PAD + 24;
  }
  for (const item of project.items) {
    if (item.type !== 'ledwall') continue;
    const res = analyzeWiring(item, cat, project.settings);
    const ports = res?.data.length ?? 1;
    const wall = node({ kind: 'ledwall', ref: item.id, label: item.name, x: 680, y });
    const proc = res?.processor;
    let yProc = y;
    if (res && proc?.led) {
      const units: DiagNode[] = [];
      for (let u = 0; u < res.processorsNeeded; u++) {
        const used = Math.max(0, Math.min(proc.led.ethPorts, ports - u * proc.led.ethPorts));
        const p = node({ kind: 'device', device: proc.id, label: `${proc.model}${res.processorsNeeded > 1 ? ` #${u + 1}` : ''} — ${item.name}`, x: 360, y: yProc });
        yProc += NODE_HEAD + Math.max(4, used + 2) * NODE_ROW + NODE_PAD + 24;
        units.push(p);
        feed(p);
      }
      const ledOut = proc.ports.find((g) => g.dir === 'out' && g.type === 'led')?.id ?? 'out-led';
      const fib = res.fiber;
      if (fib?.converter && fib.links.length) {
        // Fibra: OPT da controladora → OPT do conversor; Ethernet do conversor → portas da parede.
        const conv = fib.converter;
        // A n.ª OPT conta por ordem em todos os grupos de portas de fibra (há equipamentos com um grupo por OPT).
        // Se o equipamento tiver grupos de backup à parte (etiqueta «BK» / «backup»), as fibras de backup vão para esses.
        const nth = (dev: typeof proc, dir: 'in' | 'out', n: number, backup?: { idx: number; on: boolean }): { port: string; index: number } | null => {
          let groups = dev.ports.filter((x) => x.dir === dir && x.type === 'fiber'), k = n;
          const bk = groups.filter((g) => /\bbk\b|backup/i.test(g.label));
          if (backup && bk.length && bk.length < groups.length) { groups = backup.on ? bk : groups.filter((g) => !bk.includes(g)); k = backup.idx; }
          for (const g of groups) { if (k < g.count) return { port: g.id, index: k }; k -= g.count; }
          return null;
        };
        const cOut = conv.ports.find((g) => g.dir === 'out' && g.type === 'led')?.id ?? 'out-led';
        const cvts: DiagNode[] = [];
        wall.x = 960;
        for (let c = 0; c < fib.units; c++)
          cvts.push(node({ kind: 'device', device: conv.id, label: `${conv.model}${fib.units > 1 ? ` #${c + 1}` : ''} — ${item.name}`, x: 660, y: y + c * (NODE_HEAD + 18 * NODE_ROW + 24) }));
        for (const l of fib.links) {
          const o = nth(proc, 'out', l.procOpt - 1, { idx: l.procIdx, on: l.backup }), i = nth(conv, 'in', l.cvtOpt - 1);
          if (units[l.procUnit] && cvts[l.cvt] && o && i) link({ node: units[l.procUnit].id, ...o }, { node: cvts[l.cvt].id, ...i }, l.backup ? 'backup' : undefined);
        }
        fib.feed.forEach((f, i) => { if (f && cvts[f.cvt]) link({ node: cvts[f.cvt].id, port: cOut, index: f.port - 1 }, { node: wall.id, port: 'in-led', index: i }); });
      } else
      for (let i = 0; i < ports; i++) {
        const u = Math.floor(i / proc.led.ethPorts);
        if (units[u]) link({ node: units[u].id, port: ledOut, index: i % proc.led.ethPorts }, { node: wall.id, port: 'in-led', index: i });
      }
      // Backup: controladoras espelho (podem ser de outro modelo) ou portas livres das principais.
      const eth = proc.led.ethPorts;
      const bp = res.backup.processor ?? proc, beth = bp.led?.ethPorts ?? eth;
      const bOut = bp.ports.find((g) => g.dir === 'out' && g.type === 'led')?.id ?? 'out-led';
      const mirrors: DiagNode[] = [];
      if (res.backup.mode === 'processor')
        for (let u = 0; u < res.backup.processors; u++) {
          const used = Math.max(0, Math.min(beth, res.backup.ports.length - u * beth));
          const p = node({ kind: 'device', device: bp.id, label: `${bp.model}${res.backup.processors > 1 ? ` #${u + 1}` : ''} (backup) — ${item.name}`, x: 360, y: yProc });
          yProc += NODE_HEAD + Math.max(4, used + 2) * NODE_ROW + NODE_PAD + 24;
          mirrors.push(p);
          feed(p);
        }
      res.backup.ports.forEach((gi, i) => {
        if (res.backup.mode === 'processor') {
          const u = Math.floor(gi / beth);
          if (mirrors[u]) link({ node: mirrors[u].id, port: bOut, index: gi % beth }, { node: wall.id, port: 'in-led-b', index: i });
        } else {
          const u = Math.floor(gi / eth);
          if (units[u]) link({ node: units[u].id, port: ledOut, index: gi % eth }, { node: wall.id, port: 'in-led-b', index: i });
        }
      });
      // Reservas (redundância): controladoras prontas a trocar, sem cabos ao LED.
      const sp = res.spares.processor ?? proc;
      for (let u = 0; u < res.spares.count; u++) {
        node({ kind: 'device', device: sp.id, label: `${sp.model} (reserva${res.spares.count > 1 ? ` #${u + 1}` : ''}) — ${item.name}`, x: 360, y: yProc });
        yProc += NODE_HEAD + 4 * NODE_ROW + NODE_PAD + 24;
      }
    }
    y = Math.max(y + NODE_HEAD + ports * NODE_ROW + NODE_PAD + 24, yProc);
  }
  return d;
}
