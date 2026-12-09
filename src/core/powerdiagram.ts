// Diagrama de Power: árvore gerada da cena. Rede → quadros → (Socapex com o polvo de 6 canais) → circuitos LED, mais um nó
// com o equipamento e os seus consumos. Não se guarda nem se edita: desenha-se de novo a partir do projeto.
import { ampVoltage } from './powerfactor';
import type { Catalog } from './db';
import type { Project } from './model';
import { cabinetList, ledProjectOf } from './ledproject';
import { ledDevices, screenCircuits } from './ledpower';
import { analyzeScreen } from './ledsignal';
import { analyzeLedProject } from './ledgroup';
import { circuitNumbers } from './powernumbering';
import { ScreenArt, screenArt } from './ledscreenart';
import { screenRoles } from './ledroles';
import { CHAIN_COLORS } from './wiring';
import { BOARD_TYPES, OUTLETS, PHASE_COLORS, PHASE_LIMIT, SOCA_CHANNELS, Slot, powerPlan } from './power';
import type { Analysis } from './report';

export type PowerNodeKind = 'mains' | 'board' | 'soca' | 'circuit' | 'equip' | 'screen';
export interface PowerBar { label: string; a: number; limit: number; color: string }
export interface PowerRow { label: string; watts: number; amps: number }
/** Canal do polvo Socapex; `circuit` diz o circuito que o usa. */
export interface PowerChannel { label: string; phase: 1 | 2 | 3; circuit?: string }
/** Linha de um ecrã construído: o circuito CE, a cor com que se pinta no desenho e o consumo (com a fase da saída). */
export interface PowerScreenRow { label: string; color: string; text: string }
export interface PowerNode {
  id: string;
  kind: PowerNodeKind;
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  subtitle?: string;
  lines: string[];
  /** Quadros: corrente por fase contra o limite de 95 %. */
  bars?: PowerBar[];
  /** Equipamento: uma linha por modelo. */
  rows?: PowerRow[];
  /** Socapex: os 6 canais do polvo. */
  channels?: PowerChannel[];
  watts?: number;
  warn?: boolean;
  /** Ecrã: o desenho dos cabinets pintados por circuito CE e uma linha por circuito. */
  art?: ScreenArt;
  circuits?: PowerScreenRow[];
}
/** Ligação ortogonal (x1,y1) → (mx,y1) → (mx,y2) → (x2,y2); a etiqueta fica junto ao destino. */
export interface PowerLink { id: string; from: string; to: string; label: string; color: string; x1: number; y1: number; x2: number; y2: number; mx: number }
export interface PowerGraph { nodes: PowerNode[]; links: PowerLink[]; warnings: string[]; totalW: number; totalA: number; width: number; height: number }

export const PNODE_W = 250, PHEAD = 34, PROW = 18, PBAR = 22, PPAD = 10, PGAP = 22;
/** Desenho do ecrã no nó: altura máxima e margem acima e abaixo. */
export const PART_MAX_H = 150, PART_PAD = 6;
const COL = [40, 390, 710, 1070, 1400] as const;
export const MAINS_COLOR = '#adb5bd', EQUIP_COLOR = '#74c0fc', WARN_COLOR = '#e03131';

const fmtW = (w: number): string => (w >= 1000 ? `${(w / 1000).toFixed(2)} kW` : `${Math.round(w)} W`);
const fmtA = (a: number): string => `${a.toFixed(1)} A`;

/** Controladoras e restante equipamento que consome, com a quantidade (mesmo critério do relatório). */
function equipment(project: Project, cat: Catalog, analysis: Analysis): PowerRow[] {
  const rows: PowerRow[] = [];
  const V = ampVoltage(project.settings);
  const push = (label: string, watts: number) => { if (watts > 0) rows.push({ label, watts, amps: watts / V }); };
  for (const p of analysis.projectors) push(`${p.name} · ${p.model}`, p.powerW);
  for (const [id, qty] of ledDevices(project, cat)) {
    const d = cat.device(id);
    if (d?.powerW) push(`${d.brand} ${d.model}${qty > 1 ? ` × ${qty}` : ''}`, d.powerW * qty);
  }
  return rows;
}

const slotLinkLabel = (s: Slot): string => (s.kind === 'soca' ? `${OUTLETS.soca.label} ${s.outlet}` : `${OUTLETS[s.kind].label} ${s.outlet} · L${s.phase}`);

export function buildPowerGraph(project: Project, cat: Catalog, analysis: Analysis): PowerGraph {
  const V = project.settings.mainsVoltage;
  const plan = powerPlan(project, screenCircuits(project, cat));
  const equip = equipment(project, cat, analysis);
  const equipW = equip.reduce((t, r) => t + r.watts, 0);
  const ledW = plan.circuits.reduce((t, c) => t + c.watts, 0);
  const totalW = ledW + equipW;
  const nodes: PowerNode[] = [], links: PowerLink[] = [];
  const warnings = [...plan.warnings];
  const byId = new Map<string, PowerNode>();
  const add = (n: PowerNode) => { nodes.push(n); byId.set(n.id, n); return n; };
  /** Fica por ligar às posições dos nós depois do desenho todo. */
  const pending: { id: string; from: string; to: string; label: string; color: string; row?: number; toY?: number }[] = [];

  const mains = add({
    id: 'mains', kind: 'mains', x: COL[0], y: PGAP, w: PNODE_W, h: 0, title: 'Rede', watts: totalW, subtitle: `${V} V`,
    lines: [`Total ${fmtW(totalW)} · ${fmtA(totalW / ampVoltage(project.settings))}`, ...(plan.boards.length && plan.circuits.length ? [`LED por fase: ${plan.totalA.map((a, i) => `L${i + 1} ${fmtA(a)}`).join(' · ')}`] : [])],
  });
  mains.h = PHEAD + mains.lines.length * PROW + PPAD;

  // Equipamento por baixo da Rede.
  if (equip.length) {
    const n = add({
      id: 'equip', kind: 'equip', x: COL[0], y: mains.y + mains.h + PGAP, w: PNODE_W, h: PHEAD + equip.length * PROW + PPAD, title: 'Equipamento',
      subtitle: `${fmtW(equipW)} · ${fmtA(equipW / V)}`, lines: [], rows: equip, watts: equipW,
    });
    pending.push({ id: 'l-equip', from: mains.id, to: n.id, label: fmtW(equipW), color: EQUIP_COLOR });
  }

  // Quadros: cada um com os seus Socapex usados e circuitos diretos, de cima para baixo.
  let cy = PGAP;
  const placed = new Set<string>();
  const lp = ledProjectOf(project), cabs = lp.screens.length ? cabinetList(project, cat) : [], roles = screenRoles(lp, cabs);
  /** Nome do ecrã nas folhas: o da posição (Screen Left…), ou o do utilizador se o ecrã já não tem largura no canvas. */
  const wallTitle = (c: { wall: string; wallName: string }): string => roles.get(c.wall) ?? c.wallName;
  const numbers = circuitNumbers(lp, lp.screens.length ? analyzeLedProject(lp, cabs, cat, project.settings) : new Map()), ce = (c: { key: string; index: number }): string => `CE${numbers.get(c.key) ?? c.index + 1}`;
  const circuitNode = (c: (typeof plan.circuits)[number], y: number): PowerNode => add({
    id: `circ:${c.key}`, kind: 'circuit', x: COL[3], y, w: PNODE_W, h: PHEAD + 2 * PROW + PPAD, watts: c.watts, warn: !c.slot,
    title: `${wallTitle(c)} · ${ce(c)}`,
    lines: [`${fmtW(c.watts)} · ${fmtA(c.amps)}`, c.slot ? c.slot.label : 'Sem saída de quadro'],
  });
  for (const b of plan.boards) {
    const over = b.phaseA.some((a) => a > b.board.amps * PHASE_LIMIT + 1e-9);
    const mine = plan.circuits.filter((c) => c.slot?.board === b.board.id);
    const board = add({
      id: `board:${b.board.id}`, kind: 'board', x: COL[1], y: cy, w: PNODE_W, h: PHEAD + PROW + 3 * PBAR + PPAD, warn: over,
      title: b.board.name, subtitle: BOARD_TYPES[b.board.type]?.feed,
      lines: [`${b.board.phases === 1 ? 'Monofásico' : 'Trifásico'} ${b.board.amps} A · saídas ${b.used}/${b.slots}`],
      bars: b.phaseA.map((a, i) => ({ label: `L${i + 1}`, a, limit: b.board.amps * PHASE_LIMIT, color: PHASE_COLORS[i] })),
    });
    pending.push({ id: `l-${board.id}`, from: mains.id, to: board.id, label: `${b.board.amps} A`, color: MAINS_COLOR });
    let y = cy;
    // Socapex usados, por ordem de saída.
    const socas = [...new Set(mine.filter((c) => c.slot!.kind === 'soca').map((c) => c.slot!.outlet))].sort((p, q) => p - q);
    for (const o of socas) {
      const use = mine.filter((c) => c.slot!.kind === 'soca' && c.slot!.outlet === o);
      const sn = add({
        id: `soca:${b.board.id}:${o}`, kind: 'soca', x: COL[2], y, w: PNODE_W, h: PHEAD + 6 * PROW + PPAD,
        title: `${OUTLETS.soca.label} ${o}`, subtitle: `${b.board.name} · polvo 6 × CE 16 A`, lines: [],
        channels: SOCA_CHANNELS.map((label, i): PowerChannel => ({ label, phase: (Math.ceil((i + 1) / 2)) as 1 | 2 | 3, circuit: use.find((c) => c.slot!.via === i + 1)?.key })),
      });
      pending.push({ id: `l-${sn.id}`, from: board.id, to: sn.id, label: `${OUTLETS.soca.label} ${o}`, color: MAINS_COLOR });
      let ey = y;
      for (const c of use.sort((p, q) => p.slot!.via - q.slot!.via)) {
        const cn = circuitNode(c, ey); placed.add(c.key);
        sn.channels![c.slot!.via - 1].circuit = cn.title;
        pending.push({ id: `l-${cn.id}`, from: sn.id, to: cn.id, label: 'cabo CE', color: PHASE_COLORS[c.slot!.phase - 1], row: c.slot!.via - 1 });
        ey += cn.h + 8;
      }
      y = Math.max(y + sn.h, ey) + PGAP;
    }
    for (const c of mine.filter((q) => q.slot!.kind !== 'soca')) {
      const cn = circuitNode(c, y); placed.add(c.key);
      pending.push({ id: `l-${cn.id}`, from: board.id, to: cn.id, label: slotLinkLabel(c.slot!), color: PHASE_COLORS[c.slot!.phase - 1] });
      y += cn.h + 8;
    }
    cy = Math.max(cy + board.h, y) + PGAP;
  }
  // Circuitos sem saída ligam à Rede.
  for (const c of plan.circuits.filter((q) => !placed.has(q.key))) {
    const cn = circuitNode(c, cy);
    pending.push({ id: `l-${cn.id}`, from: mains.id, to: cn.id, label: 'sem quadro', color: WARN_COLOR });
    cy += cn.h + 8;
  }
  // Ecrãs construídos à direita dos circuitos, na ordem do LED Project: cabinets pintados por circuito CE, uma linha por circuito.
  let sy = PGAP;
  for (const scr of lp.screens) {
    const mine = plan.circuits.filter((c) => c.wall === scr.id).sort((p, q) => p.index - q.index);
    if (!mine.length) continue;
    const an = analyzeScreen(scr, cabs, cat, project.settings);
    const art = screenArt(scr, cabs, an, PNODE_W - 16, PART_MAX_H, 'power', numbers) ?? undefined, artH = art ? art.h + PART_PAD * 2 : 0;
    const top = Math.max(sy, Math.min(...mine.map((c) => byId.get(`circ:${c.key}`)?.y ?? sy)));
    const node = add({
      id: `screen:${scr.id}`, kind: 'screen', x: COL[4], y: top, w: PNODE_W, h: PHEAD + artH + mine.length * PROW + PPAD, title: wallTitle(mine[0]),
      subtitle: `${mine.length} ${mine.length === 1 ? 'circuito' : 'circuitos'} · ${fmtW(mine.reduce((t, c) => t + c.watts, 0))}`, lines: [], watts: mine.reduce((t, c) => t + c.watts, 0),
      ...(art ? { art } : {}),
      circuits: mine.map((c) => ({ label: ce(c), color: CHAIN_COLORS[c.index % CHAIN_COLORS.length], text: `${fmtW(c.watts)} · ${fmtA(c.amps)}${c.slot ? ` · L${c.slot.phase}` : ''}` })),
    });
    mine.forEach((c, i) => pending.push({ id: `l-scr-${c.key}`, from: `circ:${c.key}`, to: node.id, label: '', color: CHAIN_COLORS[c.index % CHAIN_COLORS.length], toY: node.y + PHEAD + artH + i * PROW + PROW / 2 }));
    sy = node.y + node.h + PGAP;
  }
  if (!plan.boards.length && plan.circuits.length) warnings.push(`${plan.circuits.length} circuito(s) LED sem quadro elétrico: acrescenta um quadro.`);

  // Ligações: a saída de cada ligação reparte-se pela aresta direita da origem e o troço vertical escalona-se em «faixas», para as
  // ligações da mesma origem não se sobreporem nem se cruzarem: quem desce e parte mais acima vira mais longe; quem sobe, o contrário.
  const bySource = new Map<string, typeof pending>();
  for (const l of pending) bySource.set(l.from, [...(bySource.get(l.from) ?? []), l]);
  for (const [fromId, group] of bySource) {
    const a = byId.get(fromId)!;
    group.sort((p, q) => byId.get(p.to)!.y - byId.get(q.to)!.y);
    const x1 = a.x + a.w;
    const ends = group.map((l, k) => {
      const b = byId.get(l.to)!;
      const y1 = l.row !== undefined ? a.y + PHEAD + l.row * PROW + PROW / 2
        : group.length === 1 ? a.y + a.h / 2 : a.y + PHEAD + ((k + 1) * (a.h - PHEAD)) / (group.length + 1);
      return { l, b, y1, y2: l.toY ?? b.y + PHEAD / 2 };
    });
    const down = ends.filter((e) => e.y2 >= e.y1).sort((p, q) => p.y1 - q.y1), up = ends.filter((e) => e.y2 < e.y1).sort((p, q) => p.y1 - q.y1);
    const lane = (i: number, n: number, e: (typeof ends)[number]): number => x1 + (e.b.x - x1) * ((i + 1) / (n + 1)) * 0.7 + (e.b.x - x1) * 0.1;
    [...down.map((e, i) => ({ e, mx: lane(down.length - 1 - i, down.length, e) })), ...up.map((e, i) => ({ e, mx: lane(i, up.length, e) }))].forEach(({ e, mx }) =>
      links.push({ id: e.l.id, from: e.l.from, to: e.l.to, label: e.l.label, color: e.l.color, x1, y1: e.y1, x2: e.b.x, y2: e.y2, mx }));
  }

  const width = (nodes.some((n) => n.kind === 'screen') ? COL[4] : COL[3]) + PNODE_W + 40;
  const height = Math.max(cy, ...nodes.map((n) => n.y + n.h + PGAP));
  return { nodes, links, warnings, totalW, totalA: totalW / V, width, height };
}
