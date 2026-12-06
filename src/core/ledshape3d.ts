// «Forma LED» no 3D: os polígonos reais das peças de um ecrã do LED Project, em metros, centrados em X e pousados em y = 0.
import type { Catalog } from './db';
import { type LedShapeItem, type LedWallItem, type Project, newId } from './model';
import { CabinetDef, cabinetList, ledProjectOf } from './ledproject';
import { piecePolygon } from './ledshape';
import { Vec3, add, mulMV, rotYXZ } from './math';

export interface ShapeGeometry {
  /** Um polígono (x, y em metros) por peça. */
  polys: [number, number][][];
  widthM: number;
  heightM: number;
}

/** Os polígonos do ecrã, ou null se não existir ou não tiver peças. */
export function shapeGeometry(project: Project, cat: Catalog, screenId: string, pieces?: CabinetDef[]): ShapeGeometry | null {
  const scr = ledProjectOf(project).screens.find((s) => s.id === screenId);
  if (!scr) return null;
  const cabs = cabinetList(project, cat, pieces);
  const raw = scr.pieces.flatMap((pc) => { const cab = cabs.find((c) => c.id === pc.cabinet); return cab ? [piecePolygon(pc, cab)] : []; });
  if (!raw.length) return null;
  const all = raw.flat(), x0 = Math.min(...all.map((q) => q[0])), x1 = Math.max(...all.map((q) => q[0]));
  const y0 = Math.min(...all.map((q) => q[1])), y1 = Math.max(...all.map((q) => q[1]));
  const cx = (x0 + x1) / 2;
  const polys = raw.map((poly) => poly.map(([x, y]): [number, number] => [(x - cx) / 1000, (y - y0) / 1000]));
  return { polys, widthM: (x1 - x0) / 1000, heightM: (y1 - y0) / 1000 };
}

/** Os polígonos da forma LED no referencial do mundo (a frente do LED olha para +Z, como no ledwall), um por peça. */
export function shapeWorld(project: Project, cat: Catalog, item: LedShapeItem, pieces?: CabinetDef[]): Vec3[][] {
  const g = shapeGeometry(project, cat, item.screen, pieces);
  if (!g) return [];
  const R = rotYXZ(item.rot[0], item.rot[1], item.rot[2]);
  return g.polys.map((poly) => poly.map(([x, y]): Vec3 => add(item.pos, mulMV(R, [x, y, 0]))));
}

export interface SendShapeResult { ok: boolean; reason?: string; item?: LedShapeItem; created: boolean }

/** Cria ou atualiza o item «forma LED» ligado ao ecrã; reenviar mantém a posição e a rotação. */
export function sendShape(project: Project, cat: Catalog, screenId: string, pieces?: CabinetDef[]): SendShapeResult {
  const scr = ledProjectOf(project).screens.find((s) => s.id === screenId);
  if (!scr) return { ok: false, reason: 'ecrã não encontrado', created: false };
  const g = shapeGeometry(project, cat, screenId, pieces);
  if (!g) return { ok: false, reason: `${scr.name}: o ecrã está vazio`, created: false };
  const existing = project.items.find((i): i is LedShapeItem => i.type === 'ledshape' && i.screen === screenId);
  if (existing) { existing.name = scr.name; return { ok: true, item: existing, created: false }; }
  // Um ecrã só aparece no 3D uma vez: se já foi enviado como ledwall, a forma ocupa o lugar dele (posição e rotação) e o ledwall sai.
  const wall = project.items.find((i): i is LedWallItem => i.type === 'ledwall' && i.source?.screen === screenId);
  const cabs = cabinetList(project, cat, pieces);
  let pos: [number, number, number] | null = null, rot: [number, number, number] = [0, 0, 0];
  if (wall) {
    const cab = cabs.find((c) => c.id === wall.panel);
    pos = [wall.pos[0], wall.pos[1] - (cab ? (wall.rows * cab.h) / 2000 : 0), wall.pos[2]];
    rot = [...wall.rot];
    project.items.splice(project.items.indexOf(wall), 1);
  }
  if (!pos) {
    let right = -Infinity;
    for (const it of project.items) {
      if (it.type === 'ledwall') { const cab = cabs.find((c) => c.id === it.panel); right = Math.max(right, it.pos[0] + (cab ? (it.cols * cab.w) / 2000 : 0.5)); }
      else if (it.type === 'ledshape') right = Math.max(right, it.pos[0] + (shapeGeometry(project, cat, it.screen, pieces)?.widthM ?? 1) / 2);
    }
    pos = [Number.isFinite(right) ? right + g.widthM / 2 + 0.5 : 0, 0.5, 0];
  }
  const item: LedShapeItem = { id: newId('ls'), type: 'ledshape', name: scr.name, screen: screenId, pos, rot };
  project.items.push(item);
  return { ok: true, item, created: true };
}
