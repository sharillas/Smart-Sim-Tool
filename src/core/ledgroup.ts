// LED Project: sinal sobre o canvas inteiro. Ecrãs encostados no canvas, com a mesma cablagem de sinal, formam um grupo:
// o corte em regiões iguais faz-se sobre o grupo (uma controladora pode servir partes de vários ecrãs) e depois
// devolve-se a cada ecrã a sua parte. A corrente continua a ser por ecrã.
import type { Catalog } from './db';
import type { Settings } from './model';
import { CabinetDef, LedProject, LedScreen, Piece, screenTotals } from './ledproject';
import { layoutCanvas } from './ledprojectcanvas';
import { ScreenAnalysis, ScreenUnit, analyzeScreen } from './ledsignal';
import { screenWiringOf } from './ledwiring';

/** Campos da cablagem de sinal que têm de coincidir para dois ecrãs partilharem o corte. */
const signalKey = (s: LedScreen): string => {
  const w = screenWiringOf(s);
  return JSON.stringify([w.processor, w.controllers, w.input, w.srcW, w.srcH, w.fps, w.bitDepth, w.dataStart, w.dataDir, w.backup, w.backupProcessor]);
};

/** Milímetros por píxel dos cabinets do ecrã, ou null se houver mais de um valor (passos diferentes). */
function mmPerPx(s: LedScreen, cabs: CabinetDef[]): [number, number] | null {
  const byId = new Map(cabs.map((c) => [c.id, c]));
  const set = new Set<string>();
  let out: [number, number] | null = null;
  for (const p of s.pieces) {
    const c = byId.get(p.cabinet);
    if (!c) continue;
    const r: [number, number] = [c.w / c.res[0], c.h / c.res[1]];
    set.add(`${r[0].toFixed(5)}|${r[1].toFixed(5)}`);
    out = r;
  }
  return set.size === 1 ? out : null;
}

const joinable = (s: LedScreen, cabs: CabinetDef[]): boolean => screenWiringOf(s).dataMode === 'auto' && mmPerPx(s, cabs) !== null && !screenTotals(s, cabs).mixedPitch;

/**
 * Grupos de ecrãs com peças, da esquerda para a direita; os ecrãs vazios ficam de fora. O sinal corta-se sobre o canvas inteiro,
 * por isso um espaço entre ecrãs (No Content) não separa o grupo: o que separa é a cablagem de sinal ou o passo diferentes.
 */
export function signalGroups(lp: LedProject, cabs: CabinetDef[]): LedScreen[][] {
  const L = layoutCanvas(lp.screens, cabs, lp.canvas.gap);
  const groups: LedScreen[][] = [];
  let prev: LedScreen | null = null;
  lp.screens.forEach((s, i) => {
    const l = L.screens[i];
    if (!l.w) return;
    const last = groups[groups.length - 1];
    const same = prev && last && joinable(s, cabs) && joinable(prev, cabs) && signalKey(s) === signalKey(prev)
      && mmPerPx(s, cabs)!.every((v, k) => Math.abs(v - mmPerPx(prev!, cabs)![k]) < 1e-5);
    if (same) last.push(s); else groups.push([s]);
    prev = s;
  });
  return groups;
}

/** O grupo como um único ecrã: peças com id `k~id` nas posições do canvas (alinhadas ao topo, com o espaço entre ecrãs). */
function mergeGroup(group: LedScreen[], cabs: CabinetDef[], lay: ReturnType<typeof layoutCanvas>, firstIdx: number): LedScreen {
  const byId = new Map(cabs.map((c) => [c.id, c]));
  const [rx, ry] = mmPerPx(group[0], cabs)!;
  const H = Math.max(...group.map((_, k) => lay.screens[firstIdx + k].h));
  const pieces: Piece[] = [];
  group.forEach((s, k) => {
    const found = s.pieces.filter((p) => byId.has(p.cabinet));
    const minX = Math.min(...found.map((p) => p.x)), minY = Math.min(...found.map((p) => p.y));
    const l = lay.screens[firstIdx + k], offX = l.x - lay.screens[firstIdx].x, offY = H - l.h;
    for (const p of found) pieces.push({ ...p, id: `${k}~${p.id}`, x: p.x - minX + offX * rx, y: p.y - minY + offY * ry });
  });
  return { id: 'group', name: 'group', pieces, wiring: group[0].wiring };
}

/** A parte de um ecrã na análise do grupo. */
function splitAnalysis(g: ScreenAnalysis, base: ScreenAnalysis, k: number, size: number, ox: number, rects: Map<string, { x: number; y: number; w: number; h: number }>): ScreenAnalysis {
  const mine = (vid: string): boolean => vid.startsWith(`${k}~`);
  const real = (vid: string): string => vid.slice(vid.indexOf('~') + 1);
  const data = g.data.map((c) => ({ ...c, pieces: c.pieces.filter(mine).map(real) }));
  const units: ScreenUnit[] = g.units.map((u) => {
    const ids = u.chains.flatMap((i) => g.data[i].pieces).filter(mine).map(real), rs = ids.map((id) => rects.get(id)!);
    if (!rs.length) return { ...u, pieces: 0, pixels: 0, x: 0, y: 0, w: 0, h: 0, gx: u.x, gy: u.y, gw: u.w, gh: u.h };
    const x0 = Math.min(...rs.map((r) => r.x)), y0 = Math.min(...rs.map((r) => r.y));
    const w = Math.max(...rs.map((r) => r.x + r.w)) - x0, h = Math.max(...rs.map((r) => r.y + r.h)) - y0;
    return { index: u.index, chains: u.chains, pieces: rs.length, pixels: w * h, x: x0, y: y0, w, h, gx: u.x, gy: u.y, gw: u.w, gh: u.h };
  });
  return {
    ...base, group: { size, ox, base: 0 }, dataDir: g.dataDir, limit: g.limit, pxPerPort: g.pxPerPort, data, units, backup: g.backup,
    unassignedData: g.unassignedData.filter(mine).map(real), warnings: g.warnings, processorsNeeded: 0,
  };
}

/** Análise de todos os ecrãs do projeto, por id, com o sinal cortado sobre o canvas e as controladoras numeradas no projeto. */
export function analyzeLedProject(lp: LedProject, cabs: CabinetDef[], cat: Catalog, settings: Settings): Map<string, ScreenAnalysis> {
  const out = new Map<string, ScreenAnalysis>();
  const lay = layoutCanvas(lp.screens, cabs, lp.canvas.gap);
  const index = new Map(lp.screens.map((s, i) => [s.id, i]));
  for (const s of lp.screens) if (!lay.screens[index.get(s.id)!].w) out.set(s.id, analyzeScreen(s, cabs, cat, settings));
  let base = 0;
  for (const group of signalGroups(lp, cabs)) {
    const first = index.get(group[0].id)!;
    const alone = group.map((s) => analyzeScreen(s, cabs, cat, settings));
    let list: ScreenAnalysis[];
    if (group.length === 1) list = alone;
    else {
      const g = analyzeScreen(mergeGroup(group, cabs, lay, first), cabs, cat, settings);
      list = group.map((s, k) => {
        const l = lay.screens[first + k];
        return splitAnalysis(g, alone[k], k, group.length, l.x - lay.screens[first].x, new Map(l.pieces.map((p) => [p.id, p.rect])));
      });
      // cada controladora conta uma vez: fica com o primeiro ecrã que tem peças nela; as de reserva do backup, com o primeiro ecrã
      g.units.forEach((u, ui) => { const k = list.findIndex((a) => a.units[ui].pieces > 0); if (k >= 0 && g.processorsNeeded) list[k].processorsNeeded++; });
      if (g.processorsNeeded > g.units.length) list[0].processorsNeeded += g.processorsNeeded - g.units.length;
    }
    let total = 0;
    list.forEach((a, k) => { a.group = { ...a.group, base }; out.set(group[k].id, a); total += a.processorsNeeded; });
    base += total;
  }
  return out;
}

/** Análise de um ecrã dentro do projeto (com o sinal partilhado com os ecrãs encostados). */
export function analyzeScreenIn(lp: LedProject, s: LedScreen, cabs: CabinetDef[], cat: Catalog, settings: Settings): ScreenAnalysis {
  return analyzeLedProject(lp, cabs, cat, settings).get(s.id) ?? analyzeScreen(s, cabs, cat, settings);
}
