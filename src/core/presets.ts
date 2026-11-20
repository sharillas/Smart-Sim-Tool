// Superfícies prontas: sala imersiva (paredes, chão e teto virados para dentro) e fachada de edifício por andares.
import type { Vec3 } from './math';
import { Project, SurfaceItem, newId } from './model';

const plane = (name: string, width: number, height: number, pos: Vec3, rot: Vec3): SurfaceItem => ({
  id: newId('s'), type: 'surface', name, shape: 'plane', width, height, radius: 0, arcDeg: 0,
  convex: false, twoSided: false, gain: 1, pos, rot,
});

export interface RoomOpts {
  /** Largura (X), fundo (Z) e altura (Y), em metros. */
  width: number;
  depth: number;
  height: number;
  walls: { front: boolean; left: boolean; right: boolean; back: boolean; floor: boolean; ceiling: boolean };
  name: string;
}

/** Sala com o centro do chão na origem; cada superfície tem a face útil virada para dentro. */
export function immersiveRoom(o: RoomOpts): SurfaceItem[] {
  const { width: W, depth: D, height: H } = o, n = o.name || 'Sala';
  const out: SurfaceItem[] = [];
  if (o.walls.front) out.push(plane(`${n} — frente`, W, H, [0, H / 2, -D / 2], [0, 0, 0]));
  if (o.walls.left) out.push(plane(`${n} — esquerda`, D, H, [-W / 2, H / 2, 0], [90, 0, 0]));
  if (o.walls.right) out.push(plane(`${n} — direita`, D, H, [W / 2, H / 2, 0], [-90, 0, 0]));
  if (o.walls.back) out.push(plane(`${n} — trás`, W, H, [0, H / 2, D / 2], [180, 0, 0]));
  if (o.walls.floor) out.push(plane(`${n} — chão`, W, D, [0, 0, 0], [0, -90, 0]));
  if (o.walls.ceiling) out.push(plane(`${n} — teto`, W, D, [0, H, 0], [0, 90, 0]));
  return out;
}

export interface FacadeOpts {
  width: number;
  /** N.º de andares acima do rés-do-chão (0 = só o R/C). */
  floors: number;
  groundH: number;
  floorH: number;
  /** Uma superfície por andar (conteúdo por andar) ou uma só para a fachada inteira. */
  split: boolean;
  /** Distância da fachada à origem (a fachada fica em z = −distância, virada para +Z). */
  distance: number;
  name: string;
}

export function facade(o: FacadeOpts): SurfaceItem[] {
  const n = o.name || 'Fachada', z = -Math.max(0, o.distance);
  const total = o.groundH + Math.max(0, Math.round(o.floors)) * o.floorH;
  if (!o.split) return [plane(n, o.width, total, [0, total / 2, z], [0, 0, 0])];
  const out = [plane(`${n} — R/C`, o.width, o.groundH, [0, o.groundH / 2, z], [0, 0, 0])];
  for (let k = 1; k <= Math.round(o.floors); k++) {
    const y0 = o.groundH + (k - 1) * o.floorH;
    out.push(plane(`${n} — ${k}.º andar`, o.width, o.floorH, [0, y0 + o.floorH / 2, z], [0, 0, 0]));
  }
  return out;
}

/**
 * Superfícies da sala / pavilhão (chão, paredes e teto virados para dentro), com ids fixos para receberem projeção.
 * Não estão em `project.items`: nascem das medidas da sala.
 */
export function venueSurfaces(project: Project): SurfaceItem[] {
  const v = project.venue;
  if (!v?.on || v.receive === false) return [];
  const keys: [string, boolean][] = [['front', v.walls.back], ['left', v.walls.left], ['right', v.walls.right], ['back', v.walls.front], ['floor', true], ['ceiling', v.ceiling]];
  const room = immersiveRoom({
    width: v.w, depth: v.d, height: v.h, name: 'Sala',
    walls: { front: v.walls.back, left: v.walls.left, right: v.walls.right, back: v.walls.front, floor: true, ceiling: v.ceiling },
  });
  const ids = keys.filter(([, on]) => on).map(([k]) => k);
  const names: Record<string, string> = { front: 'Sala — parede do fundo', back: 'Sala — parede da frente', left: 'Sala — parede esquerda', right: 'Sala — parede direita', floor: 'Sala — chão', ceiling: 'Sala — teto' };
  return room.map((s, i) => ({ ...s, id: `venue-${ids[i]}`, name: names[ids[i]], locked: true, pos: [s.pos[0] + v.x, s.pos[1], s.pos[2] + v.z] }));
}

export const isVenueId = (id: string): boolean => id.startsWith('venue-');
