// Diagrama de sinal: portas de cada nó, geometria partilhada pelo ecrã e pelo PDF, e geração a partir do projeto.
import type { Catalog, PortGroup, Signal } from './db';
import { DiagLink, DiagNode, DiagPort, Diagram, Project, newId } from './model';
import { cabinetList, ledProjectOf, screenSummary } from './ledproject';
import { analyzeLedProject, analyzeScreenIn, signalGroups } from './ledgroup';
import { usedChains } from './ledsignal';
import { ScreenArt, screenArt } from './ledscreenart';
import { SOURCE_COLORS, screenRoles } from './ledroles';
import { projectPortNumbers } from './portnumbering';
import { CHAIN_COLORS } from './wiring';

/** Ecrã do LED Project a que o nó se refere, com o catálogo de cabinets e a análise de sinal (a do projeto: o corte do sinal é sobre o canvas); null se já não existe. */
function screenInfo(node: DiagNode, project: Project, cat: Catalog) {
  const lp = ledProjectOf(project), s = lp.screens.find((x) => x.id === node.ref);
  if (!s) return null;
  const cabs = cabinetList(project, cat);
  return { s, cabs, an: analyzeScreenIn(lp, s, cabs, cat, project.settings) };
}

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

/** Cor dos cabos de backup e redundância: diferente da dos cabos principais do mesmo sinal. */
export const BACKUP_COLOR = '#e64980';

export const NODE_W = 200, NODE_HEAD = 36, NODE_ROW = 18, NODE_PAD = 8;
/** Desenho do ecrã no nó: altura máxima e margem acima e abaixo. */
export const ART_MAX_H = 150, ART_PAD = 6;

const PROJECTOR_PORTS: PortGroup[] = [
  { id: 'in-hdmi', label: 'HDMI', dir: 'in', type: 'hdmi', count: 1 },
  { id: 'in-sdi', label: 'SDI', dir: 'in', type: 'sdi', count: 1 },
  { id: 'in-dp', label: 'DisplayPort', dir: 'in', type: 'dp', count: 1 },
];

/** Grupos de portas de um nó. */
export function nodePorts(node: DiagNode, project: Project, cat: Catalog): PortGroup[] {
  if (node.kind === 'device') return cat.device(node.device ?? '')?.ports ?? [];
  if (node.kind === 'projector') return PROJECTOR_PORTS;
  if (node.kind === 'ledscreen') {
    const an = screenInfo(node, project, cat)?.an;
    const data = node.ledPorts && node.ledPorts > 0 ? node.ledPorts : Math.max(1, an ? usedChains(an).length : 1);
    const groups: PortGroup[] = [{ id: 'in-led', label: 'Porta', dir: 'in', type: 'led', count: data }];
    const bk = node.ledBackup !== undefined && node.ledBackup >= 0 ? node.ledBackup : an && an.backup.mode !== 'none' ? an.backup.ports.filter((p) => p >= 0).length : 0;
    if (bk > 0) groups.push({ id: 'in-led-b', label: 'Backup', dir: 'in', type: 'led', count: bk });
    for (const p of node.ports ?? []) groups.push(p as PortGroup);
    return groups;
  }
  return (node.ports ?? []) as PortGroup[];
}

export function nodeSubtitle(node: DiagNode, project: Project, cat: Catalog): string {
  if (node.kind === 'device') { const d = cat.device(node.device ?? ''); return d ? `${d.brand} ${d.model}` : 'Dispositivo desconhecido'; }
  if (node.kind === 'ledscreen') { const f = screenInfo(node, project, cat); return f ? `Ecrã LED · ${screenSummary(f.s, f.cabs)}` : 'Ecrã LED removido'; }
  const item = project.items.find((i) => i.id === node.ref);
  if (node.kind === 'projector') { const p = item?.type === 'projector' ? cat.projector(item.model) : undefined; return p ? `${p.brand} ${p.model}` : 'Projetor removido'; }
  return 'Personalizado';
}

/** `chain`: nas portas S de um ecrã, a cadeia de sinal que a porta leva (índice no corte do projeto; dá a cor, igual à do pixel map). */
export interface PortRow { group: PortGroup; index: number; used: boolean; label: string; chain?: number }
/** Linhas visíveis de um nó e, nos ecrãs do LED Project, o desenho que fica entre o cabeçalho e as portas. */
export interface NodeRows { inputs: PortRow[]; outputs: PortRow[]; art?: ScreenArt }

/** Altura que o desenho ocupa no nó (0 sem desenho). */
export const artBlock = (r: { art?: ScreenArt }): number => (r.art ? r.art.h + ART_PAD * 2 : 0);

/** Nos ecrãs do LED Project as portas de dados chamam-se S1, S2… (as cadeias do separador Sinal). */
const rowLabelFor = (node: DiagNode, group: PortGroup, index: number, fallback: string): string =>
  node.kind === 'ledscreen' && group.id === 'in-led' ? `S${index + 1}` : fallback;

/** Cor do ponto de uma linha: a da cadeia nas portas S de um ecrã, senão a da porta. */
export const rowColor = (node: DiagNode, row: PortRow): string =>
  node.kind === 'ledscreen' && row.group.id === 'in-led' ? CHAIN_COLORS[(row.chain ?? row.index) % CHAIN_COLORS.length] : portColor(row.group);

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

/**
 * Onde se escreve a etiqueta de um cabo: o número/letra de uma porta (até 3 caracteres) logo à saída da porta, «Output_NN: …» à entrada do destino
 * (ambos para não cair em cima do feixe de cabos a meio), e as outras (ex.: «20 m») a meio do caminho.
 */
export function linkLabelPos(pts: Pt[], label: string): { x: number; y: number; anchor: 'l' | 'c' | 'r' } {
  const a = pts[0], z = pts[pts.length - 1];
  if (label.length <= 3) return { x: a.x + 14, y: a.y - 3, anchor: 'l' };
  if (/^Output_/.test(label)) return { x: z.x - 10, y: z.y - 4, anchor: 'r' };
  const m = pts[Math.floor(pts.length / 2)], m0 = pts[Math.floor(pts.length / 2) - 1] ?? m;
  return { x: (m.x + m0.x) / 2, y: (m.y + m0.y) / 2 - 5, anchor: 'c' };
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
export function nodeRows(node: DiagNode, diagram: Diagram, project: Project, cat: Catalog): NodeRows {
  const inputs: PortRow[] = [], outputs: PortRow[] = [];
  const info = node.kind === 'ledscreen' ? screenInfo(node, project, cat) : null, live = info ? usedChains(info.an) : [];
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
      const label = rowLabelFor(node, group, index, group.count === 1 ? group.label : `${group.label} ${index + 1}${isFree && left > 1 ? ` +${left - 1}` : ''}`);
      (group.dir === 'in' ? inputs : outputs).push({ group, index, used: !isFree, label, ...(node.kind === 'ledscreen' && group.id === 'in-led' && live[index] !== undefined ? { chain: live[index] } : {}) });
    }
  }
  if (info) {
    const art = info.s.pieces.length ? screenArt(info.s, info.cabs, info.an, NODE_W - 16, ART_MAX_H) : null;
    if (art) return { inputs, outputs, art };
  }
  return { inputs, outputs };
}

export const nodeHeight = (rows: NodeRows): number =>
  NODE_HEAD + artBlock(rows) + Math.max(1, rows.inputs.length, rows.outputs.length) * NODE_ROW + NODE_PAD;

/** Posição (no espaço do diagrama) de uma porta; null se a linha não existir. */
export function portPosition(node: DiagNode, rows: NodeRows, p: DiagPort): { x: number; y: number } | null {
  for (const [list, x] of [[rows.inputs, node.x], [rows.outputs, node.x + NODE_W]] as const) {
    const i = list.findIndex((r) => r.group.id === p.port && r.index === p.index);
    if (i >= 0) return { x, y: node.y + NODE_HEAD + artBlock(rows) + i * NODE_ROW + NODE_ROW / 2 };
  }
  return null;
}

/** Cabo de backup ou redundância: entra numa porta de backup, tem a etiqueta «backup» ou liga uma controladora espelho. */
export function isBackupLink(link: DiagLink, diagram: Diagram): boolean {
  if (link.to.port === 'in-led-b' || /^backup$/i.test(link.label ?? '')) return true;
  return diagram.nodes.some((n) => n.backup && (n.id === link.from.node || n.id === link.to.node));
}

/** Cor do ponto de uma porta: a do sinal, ou a de backup nas portas de backup do LED. */
export const portColor = (g: PortGroup): string => (g.id === 'in-led-b' ? BACKUP_COLOR : SIGNALS[g.type].color);

/** Cor do cabo: a do sinal, ou a de backup. */
export function linkColor(link: DiagLink, diagram: Diagram, project: Project, cat: Catalog): string {
  return isBackupLink(link, diagram) ? BACKUP_COLOR : SIGNALS[linkSignal(link, diagram, project, cat).type].color;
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
  return { group, index, used, label: rowLabelFor(node, group, index, group.count === 1 ? group.label : `${group.label} ${index + 1}`) };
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

/** Remove ligações cujos nós ou portas deixaram de existir (ex.: o ledwall passou a ter menos portas). */
export function pruneDiagram(project: Project, cat: Catalog): void {
  const d = project.diagram;
  const ok = (p: DiagPort) => {
    const n = d.nodes.find((x) => x.id === p.node);
    const g = n && nodePorts(n, project, cat).find((x) => x.id === p.port);
    return !!g && p.index < g.count;
  };
  // Os ledwalls da cena 3D já não têm cablagem: os nós antigos saem (o sinal vem dos ecrãs do LED Project).
  const legacy = new Set(d.nodes.filter((n) => (n.kind as string) === 'ledwall').map((n) => n.id));
  if (legacy.size) d.nodes = d.nodes.filter((n) => !legacy.has(n.id));
  d.links = d.links.filter((l) => !legacy.has(l.from.node) && !legacy.has(l.to.node) && ok(l.from) && ok(l.to));
}

/** Cria o diagrama base a partir da cena: fonte → controladoras → ecrãs do LED Project, e fonte → projetores. */
export function generateDiagram(project: Project, cat: Catalog): Diagram {
  const d: Diagram = { nodes: [], links: [] };
  const node = (n: Omit<DiagNode, 'id'>): DiagNode => { const x = { ...n, id: newId('n') }; d.nodes.push(x); return x; };
  const link = (from: DiagPort, to: DiagPort, label?: string) => d.links.push({ id: newId('k'), from, to, ...(label ? { label } : {}) });
  const source = node({ kind: 'device', device: 'generic-media-server', label: 'Media server', x: 40, y: 40 });
  const outUsed: Record<string, number> = {};
  /** Liga a fonte a um destino, pela primeira saída livre de um tipo que o destino aceite. */
  let outNo = 0;
  const feed = (target: DiagNode, region?: { w: number; h: number }) => {
    const inputs = nodePorts(target, project, cat).filter((g) => g.dir === 'in' && g.type !== 'ref' && g.type !== 'led');
    for (const out of cat.device('generic-media-server')?.ports.filter((g) => g.dir === 'out') ?? []) {
      const into = inputs.find((g) => g.type === out.type);
      const n = outUsed[out.id] ?? 0;
      if (!into || n >= out.count) continue;
      outUsed[out.id] = n + 1;
      link({ node: source.id, port: out.id, index: n }, { node: target.id, port: into.id, index: 0 }, region ? `Output_${String(++outNo).padStart(2, '0')}: ${region.w}px / ${region.h}px` : undefined);
      return;
    }
  };

  // Projetores em cima; cada controladora fica à altura do seu ledwall, para os cabos não passarem por trás de caixas.
  let y = 40;
  for (const item of project.items) {
    if (item.type !== 'projector') continue;
    feed(node({ kind: 'projector', ref: item.id, label: item.name, x: 790, y }));
    y += NODE_HEAD + 3 * NODE_ROW + NODE_PAD + 24;
  }
  // Ecrãs do LED Project: o sinal corta-se sobre o canvas inteiro, por isso as controladoras são as do projeto (numeradas como no pixel map)
  // e uma controladora pode servir vários ecrãs. Cada grupo de ecrãs (mesmo sinal) cria as suas controladoras, de backup e de reserva uma só vez.
  const lp = ledProjectOf(project);
  const cabs = lp.screens.length ? cabinetList(project, cat) : [];
  const all = lp.screens.length ? analyzeLedProject(lp, cabs, cat, project.settings) : new Map<string, ReturnType<typeof analyzeScreenIn>>();
  const roles = screenRoles(lp, cabs);
  const members = new Map<string, string[]>(), firstOf = new Map<string, string>();
  for (const g of signalGroups(lp, cabs)) { members.set(g[0].id, g.map((x) => x.id)); for (const x of g) firstOf.set(x.id, g[0].id); }
  const nums = projectPortNumbers(lp, cabs, all);
  const totalMain = [...all.values()].reduce((t, a) => t + a.processorsNeeded, 0);
  const totalMirrors = [...members.keys()].reduce((t, id) => { const a = all.get(id); return t + (a?.backup.mode === 'processor' && a.processor?.led ? a.backup.processors : 0); }, 0);
  const mains = new Map<string, DiagNode[]>(), mirrors = new Map<string, DiagNode[]>();
  let yCtl = y;
  /** Põe uma controladora à altura `at` (ou abaixo da última); a altura conta as portas LED usadas mais uma linha por cada outro grupo de portas. */
  const place = (n: Omit<DiagNode, 'id'>, usedPorts: number, at: number): DiagNode => {
    const p = node({ ...n, y: Math.max(at, yCtl) }), ports = nodePorts(p, project, cat);
    const rows = Math.max(1, ports.filter((g) => g.dir === 'in').length, usedPorts + ports.filter((g) => g.dir === 'out').length);
    yCtl = p.y + NODE_HEAD + rows * NODE_ROW + NODE_PAD + 24;
    return p;
  };
  /** Região de sinal (px) da controladora `u` do grupo: o que o output da fonte tem de levar. */
  const regionOf = (a: ReturnType<typeof analyzeScreenIn>, u: number): { w: number; h: number } | undefined => { const q = a.units[u] ?? a.units[0]; return q ? { w: q.gw, h: q.gh } : undefined; };
  /** Controladoras do grupo (principais, de backup espelho e de reserva), à altura do primeiro ecrã que as usa. */
  const buildGroup = (key: string, at: number) => {
    const ids = members.get(key) ?? [key], first = all.get(key);
    const proc = first?.processor;
    if (!first || !proc?.led) { mains.set(key, []); mirrors.set(key, []); return; }
    const eth = proc.led.ethPorts, base = first.group.base, count = ids.reduce((t, id) => t + (all.get(id)?.processorsNeeded ?? 0), 0);
    const mu: DiagNode[] = [];
    for (let u = 0; u < count; u++) {
      const p = place({ kind: 'device', device: proc.id, label: `${totalMain > 1 ? `${proc.model} #${base + u + 1}` : proc.model}${totalMirrors > 0 ? ' (Main)' : ''}`, x: 470, y: at, tint: SOURCE_COLORS[(base + u) % SOURCE_COLORS.length] }, first.units[u]?.chains.length ?? 0, at);
      mu.push(p);
      feed(p, regionOf(first, u));
    }
    mains.set(key, mu);
    const bp = first.backup.processor ?? proc, beth = bp.led?.ethPorts ?? eth, mm: DiagNode[] = [];
    if (first.backup.mode === 'processor')
      for (let u = 0; u < first.backup.processors; u++) {
        const used = Math.max(0, Math.min(beth, first.backup.ports.length - u * beth));
        const p = place({ kind: 'device', device: bp.id, label: `${bp.model}${totalMirrors > 1 ? ` #${mirrorNo + u + 1}` : ''} (backup)`, x: 470, y: at, backup: true, tint: SOURCE_COLORS[(base + (u % Math.max(1, count))) % SOURCE_COLORS.length] }, used, at);
        mm.push(p);
        feed(p, regionOf(first, u));
      }
    mirrorNo += mm.length;
    mirrors.set(key, mm);
    const sp = first.spares.processor ?? proc;
    for (let u = 0; u < first.spares.count; u++)
      place({ kind: 'device', device: sp.id, label: `${sp.model} (reserva${first.spares.count > 1 ? ` #${u + 1}` : ''})`, x: 470, y: at }, 2, at);
  };
  let mirrorNo = 0;
  for (const s of lp.screens) {
    if (!s.pieces.length) continue;
    const an = all.get(s.id)!;
    const wall = node({ kind: 'ledscreen', ref: s.id, label: roles.get(s.id) ?? s.name, x: 790, y });
    const key = firstOf.get(s.id) ?? s.id;
    if (!mains.has(key)) buildGroup(key, y);
    const proc = an.processor;
    if (proc?.led) {
      const eth = proc.led.ethPorts, live = usedChains(an), slot = new Map(live.map((gi, j) => [gi, j]));
      const units = mains.get(key) ?? [], mir = mirrors.get(key) ?? [];
      const ledOut = proc.ports.find((g) => g.dir === 'out' && g.type === 'led')?.id ?? 'out-led';
      for (const i of live) {
        const u = units[Math.floor(i / eth)];
        if (u) link({ node: u.id, port: ledOut, index: i % eth }, { node: wall.id, port: 'in-led', index: slot.get(i)! }, String(nums.main.get(s.id)?.get(i) ?? ''));
      }
      const bp = an.backup.processor ?? proc, beth = bp.led?.ethPorts ?? eth;
      const bOut = bp.ports.find((g) => g.dir === 'out' && g.type === 'led')?.id ?? 'out-led';
      an.backup.ports.forEach((gi, i) => {
        if (gi < 0 || !slot.has(i)) return;
        if (an.backup.mode === 'processor') {
          const m = mir[Math.floor(gi / beth)];
          if (m) link({ node: m.id, port: bOut, index: gi % beth }, { node: wall.id, port: 'in-led-b', index: slot.get(i)! }, nums.backup.get(s.id)?.get(i));
        } else {
          const u = units[Math.floor(gi / eth)];
          if (u) link({ node: u.id, port: ledOut, index: gi % eth }, { node: wall.id, port: 'in-led-b', index: slot.get(i)! }, nums.backup.get(s.id)?.get(i));
        }
      });
    }
    // o ecrã seguinte começa abaixo deste nó (com o desenho do ecrã e as portas) e das controladoras já postas
    y = Math.max(y + nodeHeight(nodeRows(wall, d, project, cat)) + 24, yCtl);
  }
  return d;
}
