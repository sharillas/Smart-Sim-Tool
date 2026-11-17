// PIXERA ao vivo (P20): API nativa JSON-RPC 2.0 por TCP, mensagens terminadas por «0xPX» (porta 1400 por omissão).
// Aqui fica a parte pura (mensagens e conversão); a ligação TCP é feita no processo principal (electron/pixera.cjs).
// Métodos da documentação «API Commands» do PIXERA: Pixera.Projectors.getProjectorNames, getProjectorWithName,
// Pixera.Projectors.Projector.setPosition/setRotation/setThrowRatio/setHorizontalLensShift/setVerticalLensShift/setResolution.
import type { Catalog } from './db';
import type { ProjectorItem } from './model';
import { resolveOptics } from './optics';

export const PIXERA_DELIM = '0xPX';
export const PIXERA_PORT = 1400;

export interface RpcCall { method: string; params?: Record<string, unknown> }
export interface RpcReply { id: number; result?: unknown; error?: { code?: number; message?: string } }

export const rpcFrame = (id: number, c: RpcCall): string =>
  JSON.stringify({ jsonrpc: '2.0', id, method: c.method, ...(c.params ? { params: c.params } : {}) }) + PIXERA_DELIM;

/** Separa as mensagens completas do que ainda está a chegar. */
export function splitFrames(buf: string): { frames: string[]; rest: string } {
  const parts = buf.split(PIXERA_DELIM);
  return { frames: parts.slice(0, -1).filter((x) => x.trim()), rest: parts[parts.length - 1] };
}

/**
 * Conversão para o PIXERA. As convenções de eixos e unidades do PIXERA não estão na documentação pública que li:
 * por omissão envia metros, Y para cima, rotação em graus (x = pitch, y = yaw, z = roll) e o lens shift como fração
 * da imagem. Tudo configurável para acertar no primeiro teste.
 */
export interface PixeraConv {
  /** Fator das posições (1 = metros, 100 = centímetros). */
  scale: number;
  /** Inverte o eixo Z (se o PIXERA usar +Z para dentro do ecrã). */
  flipZ: boolean;
  /** Lens shift: 'fraction' = −1..1 da imagem; 'percent' = %. */
  shift: 'fraction' | 'percent';
}
export const defaultConv = (): PixeraConv => ({ scale: 1, flipZ: false, shift: 'fraction' });

const r = (x: number, d = 4) => Math.round(x * 10 ** d) / 10 ** d;

/** Chamadas para pôr um projetor do PIXERA (pelo handle) igual ao do Smart Sim. */
export function projectorCalls(item: ProjectorItem, cat: Catalog, handle: number | string, conv: PixeraConv = defaultConv()): RpcCall[] {
  const o = resolveOptics(item, cat);
  const z = conv.flipZ ? -1 : 1;
  const calls: RpcCall[] = [
    { method: 'Pixera.Projectors.Projector.setPosition', params: { handle, xPos: r(item.pos[0] * conv.scale), yPos: r(item.pos[1] * conv.scale), zPos: r(item.pos[2] * conv.scale * z) } },
    { method: 'Pixera.Projectors.Projector.setRotation', params: { handle, xRot: r(item.rot[1] * z, 3), yRot: r(item.rot[0] * z, 3), zRot: r(item.rot[2], 3) } },
  ];
  if (o) {
    const k = conv.shift === 'percent' ? 100 : 1;
    calls.push(
      { method: 'Pixera.Projectors.Projector.setResolution', params: { handle, x: o.projector.res[0], y: o.projector.res[1] } },
      { method: 'Pixera.Projectors.Projector.setThrowRatio', params: { handle, value: r(o.tr) } },
      { method: 'Pixera.Projectors.Projector.setHorizontalLensShift', params: { handle, value: r(o.shiftH * k) } },
      { method: 'Pixera.Projectors.Projector.setVerticalLensShift', params: { handle, value: r(o.shiftV * k) } },
    );
  }
  return calls;
}

/** Junta os projetores do Smart Sim aos do PIXERA pelo nome (sem distinguir maiúsculas nem espaços nas pontas). */
export function matchByName(ours: ProjectorItem[], theirs: string[]): { item: ProjectorItem; name: string | null }[] {
  const key = (s: string) => s.trim().toLowerCase();
  const map = new Map(theirs.map((n) => [key(n), n]));
  return ours.map((item) => ({ item, name: map.get(key(item.name)) ?? null }));
}
