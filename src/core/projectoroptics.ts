// Ótica da lente e forma do chassis de cada projetor para a vista 3D. Lógica pura sobre a base de dados.
import type { Chassis, DbProjector } from './db';

/** Como a lente sai do corpo: normal, ultra-curta, ultra-curta desviada 90° ou ultra-curta com espelho. */
export type LensOptics = 'standard' | 'ust' | 'ust90' | 'mirror';

/** A partir do campo `type` da lente (ex.: «Fixa (UST 90°)»). */
export function lensOptics(type: string): LensOptics {
  const t = type.toLowerCase();
  if (t.includes('espelho')) return 'mirror';
  if (t.includes('ust 90')) return 'ust90';
  if (t.includes('ust')) return 'ust';
  return 'standard';
}

/** Chassis por família para os modelos que não definem o seu. */
const BY_FAMILY: Record<string, Chassis> = {
  christie: 'griffyn',
  epson: 'epsonpu',
  pana: 'panrq',
  sony: 'sonyl',
  sonyf: 'sonyl',
  sonyp: 'sonyp',
  sonyfix: 'sonyp',
};

/** O chassis do modelo, ou o da sua família; `undefined` cai no desenho genérico. */
export function chassisOf(p: DbProjector): Chassis | undefined {
  return p.chassis ?? BY_FAMILY[p.family];
}
