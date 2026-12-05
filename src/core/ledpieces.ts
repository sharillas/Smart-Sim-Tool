import type { CabinetDef } from './ledproject';

const KINDS = ['rect', 'triangle', 'quarter', 'strip'];
const pos = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
const txt = (s: unknown): s is string => typeof s === 'string' && s.trim() !== '';
const posInt = (n: unknown): n is number => pos(n) && Number.isInteger(n);

/** Cabinets do ficheiro `data/ledpieces.json`. Entradas inválidas são descartadas, sem lançar. */
export function piecesOf(json: { pieces?: unknown } | undefined): CabinetDef[] {
  const raw = Array.isArray(json?.pieces) ? (json!.pieces as Partial<CabinetDef>[]) : [];
  const out: CabinetDef[] = [];
  for (const c of raw) {
    if (!c || !txt(c.id) || !txt(c.brand) || !txt(c.model)) continue;
    if (!KINDS.includes(c.kind as string) || (c.category !== 'wall' && c.category !== 'floor')) continue;
    if (![c.w, c.h, c.d, c.pitch, c.kg].every(pos)) continue;
    if (!Array.isArray(c.res) || c.res.length !== 2 || !posInt(c.res[0]) || !posInt(c.res[1])) continue;
    const pw = c.power;
    if (!pw || !Number.isFinite(pw.max) || !Number.isFinite(pw.avg) || pw.avg < 0 || pw.max < pw.avg) continue;
    out.push(structuredClone(c) as CabinetDef);
  }
  return out;
}
