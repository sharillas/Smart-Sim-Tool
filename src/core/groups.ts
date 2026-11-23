// Seleção de vários objetos e grupos: quem se move junto e como.
import type { Item } from './model';
import type { Vec3 } from './math';

/**
 * Objetos a tratar em conjunto: o principal primeiro, depois os outros escolhidos, e ainda todos os que estão
 * no mesmo grupo de algum deles (escolher um objeto de um grupo escolhe o grupo inteiro).
 */
export function selectionIds(items: Item[], primary: string | null, extra: Iterable<string> = []): string[] {
  const picked = [...(primary ? [primary] : []), ...extra].filter((id) => items.some((i) => i.id === id));
  const groups = new Set(picked.map((id) => items.find((i) => i.id === id)?.group).filter((g): g is string => !!g));
  const out = [...new Set(picked)];
  for (const i of items) if (i.group && groups.has(i.group) && !out.includes(i.id)) out.push(i.id);
  return out;
}

/**
 * Leva os outros objetos atrás do principal: a mesma translação e, se ele rodou em yaw, a mesma rotação à volta
 * dele. Chama-se antes de gravar a nova posição no principal. Os trancados ficam onde estão.
 */
export function moveTogether(items: Item[], ids: string[], primaryId: string, newPos: Vec3, newRot: Vec3): void {
  const main = items.find((i) => i.id === primaryId);
  if (!main) return;
  const dyaw = newRot[0] - main.rot[0], a = (dyaw * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const r4 = (x: number) => Math.round(x * 10000) / 10000;
  for (const it of items) {
    if (it.id === primaryId || !ids.includes(it.id) || it.locked) continue;
    const rx = it.pos[0] - main.pos[0], rz = it.pos[2] - main.pos[2];
    it.pos = [r4(newPos[0] + rx * c + rz * s), r4(it.pos[1] + newPos[1] - main.pos[1]), r4(newPos[2] - rx * s + rz * c)];
    if (Math.abs(dyaw) > 1e-9) it.rot = [Math.round((it.rot[0] + dyaw) * 100) / 100, it.rot[1], it.rot[2]];
  }
}

/** Nome livre para um grupo novo: «Grupo 1», «Grupo 2»… */
export function nextGroupName(items: Item[]): string {
  const used = new Set(items.map((i) => i.group).filter(Boolean));
  let n = 1;
  while (used.has(`Grupo ${n}`)) n++;
  return `Grupo ${n}`;
}
