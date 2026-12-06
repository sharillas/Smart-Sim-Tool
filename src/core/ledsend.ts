// Enviar um ecrã do LED Project para o 3D: só a geometria (painel e grelha de cabinets). Cablagem, portas e circuitos ficam no LED Project.
import type { Catalog } from './db';
import type { LedShapeItem, LedWallItem, Project } from './model';
import { newLedWall } from './model';
import { CabinetDef, LedScreen, cabinetList, ledProjectOf, pieceBox } from './ledproject';
import { shapeGeometry } from './ledshape3d';

export type GridResult = { ok: true; panel: string; cols: number; rows: number } | { ok: false; reason: string };

const TOL = 0.5; // mm

/** O ecrã é uma grelha completa de um só modelo de parede, que o ledwall do 3D consegue representar? */
export function gridOf(scr: LedScreen, cabs: CabinetDef[], cat: Catalog): GridResult {
  if (!scr.pieces.length) return { ok: false, reason: 'o ecrã está vazio' };
  const ids = new Set(scr.pieces.map((p) => p.cabinet));
  if (ids.size > 1) return { ok: false, reason: 'tem mais do que um modelo de cabinet' };
  const cab = cabs.find((c) => c.id === scr.pieces[0].cabinet);
  if (!cab) return { ok: false, reason: 'o cabinet já não existe' };
  if (cab.category !== 'wall' || cab.kind !== 'rect') return { ok: false, reason: 'só se enviam cabinets retangulares de parede' };
  if (!cat.led(cab.id)) return { ok: false, reason: 'o cabinet não está na base de dados de LED do 3D' };
  for (const p of scr.pieces) {
    const b = pieceBox(p, cab);
    if (Math.abs(b.w - cab.w) > TOL || Math.abs(b.h - cab.h) > TOL) return { ok: false, reason: 'tem cabinets rodados 90°' };
  }
  const x0 = Math.min(...scr.pieces.map((p) => p.x)), y0 = Math.min(...scr.pieces.map((p) => p.y));
  const cells = new Set<string>();
  let cols = 0, rows = 0;
  for (const p of scr.pieces) {
    const cx = (p.x - x0) / cab.w, cy = (p.y - y0) / cab.h;
    if (Math.abs(cx - Math.round(cx)) * cab.w > TOL || Math.abs(cy - Math.round(cy)) * cab.h > TOL) return { ok: false, reason: 'os cabinets não estão alinhados em grelha' };
    const key = `${Math.round(cx)},${Math.round(cy)}`;
    if (cells.has(key)) return { ok: false, reason: 'há cabinets sobrepostos' };
    cells.add(key);
    cols = Math.max(cols, Math.round(cx) + 1); rows = Math.max(rows, Math.round(cy) + 1);
  }
  if (cols * rows !== scr.pieces.length) return { ok: false, reason: 'a grelha tem buracos' };
  return { ok: true, panel: cab.id, cols, rows };
}

export interface SendResult { ok: boolean; reason?: string; item?: LedWallItem; created: boolean }

/** Cria ou atualiza o ledwall do 3D ligado ao ecrã; reenviar mantém posição, rotação, estrutura e restantes opções do 3D. */
export function sendScreen(project: Project, cat: Catalog, screenId: string, pieces?: CabinetDef[]): SendResult {
  const scr = ledProjectOf(project).screens.find((s) => s.id === screenId);
  if (!scr) return { ok: false, reason: 'ecrã não encontrado', created: false };
  const cabs = cabinetList(project, cat, pieces);
  const g = gridOf(scr, cabs, cat);
  if (!g.ok) return { ok: false, reason: `${scr.name}: ${g.reason}`, created: false };
  const existing = project.items.find((i): i is LedWallItem => i.type === 'ledwall' && i.source?.screen === screenId);
  if (existing) {
    existing.panel = g.panel; existing.cols = g.cols; existing.rows = g.rows; existing.name = scr.name;
    return { ok: true, item: existing, created: false };
  }
  const cab = cabs.find((c) => c.id === g.panel)!, wM = (g.cols * cab.w) / 1000, hM = (g.rows * cab.h) / 1000;
  // Um ecrã só aparece no 3D uma vez: se já foi enviado como forma LED, o ledwall ocupa o lugar dela (posição e rotação).
  const shape = project.items.find((i): i is LedShapeItem => i.type === 'ledshape' && i.screen === screenId);
  let right = -Infinity;
  for (const it of project.items) {
    if (it === shape) continue;
    if (it.type === 'ledwall') { const p = cat.led(it.panel); right = Math.max(right, it.pos[0] + (p ? (it.cols * p.panel.w) / 2000 : 0)); }
    else if (it.type === 'ledshape') right = Math.max(right, it.pos[0] + (shapeGeometry(project, cat, it.screen, pieces)?.widthM ?? 1) / 2);
  }
  const item = newLedWall(project.items.filter((i) => i.type === 'ledwall').length + 1, g.panel);
  item.name = scr.name; item.cols = g.cols; item.rows = g.rows; item.source = { screen: screenId };
  item.pos = [Number.isFinite(right) ? right + 0.5 + wM / 2 : 0, hM / 2 + 0.5, 0];
  if (shape) { item.pos = [shape.pos[0], shape.pos[1] + hM / 2, shape.pos[2]]; item.rot = [...shape.rot]; project.items.splice(project.items.indexOf(shape), 1); }
  project.items.push(item);
  return { ok: true, item, created: true };
}
