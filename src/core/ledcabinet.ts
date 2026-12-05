import type { CabinetDef } from './ledproject';
import { newId } from './model';
import { piecesOf } from './ledpieces';

export const CABINET_FILE = 'smartsim-cabinets';

/** Resolução da caixa pelo passo real (medida ÷ passo, arredondada, mínimo 1 px). */
export const deriveRes = (w: number, h: number, pitch: number): [number, number] =>
  [Math.max(1, Math.round(w / pitch)), Math.max(1, Math.round(h / pitch))];

const pos = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** Mensagens em português; lista vazia = cabinet válido. A de incoerência do passo (tolerância de 1 %) é só um aviso: o passo é o real, medida ÷ resolução. */
export function validateCabinet(c: Partial<CabinetDef>): string[] {
  const m: string[] = [];
  if (!c.brand?.trim()) m.push('Falta a marca.');
  if (!c.model?.trim()) m.push('Falta o modelo.');
  for (const [k, label] of [['w', 'largura'], ['h', 'altura'], ['d', 'profundidade'], ['kg', 'peso'], ['pitch', 'passo']] as const)
    if (!pos(c[k])) m.push(`A ${label} tem de ser maior que zero.`);
  const r = c.res;
  if (!Array.isArray(r) || r.length !== 2 || !Number.isInteger(r[0]) || !Number.isInteger(r[1]) || r[0] < 1 || r[1] < 1) m.push('A resolução tem de ser em píxeis inteiros, maior que zero.');
  const p = c.power;
  if (!p || !Number.isFinite(p.max) || !Number.isFinite(p.avg) || p.avg < 0 || p.max < p.avg) m.push('A potência máxima tem de ser maior ou igual à média, e não negativa.');
  if (m.length === 0 && Array.isArray(r) && pos(c.w) && pos(c.h) && pos(c.pitch)) {
    for (const [mm, px] of [[c.w, r[0]], [c.h, r[1]]] as const)
      if (Math.abs(mm / px - c.pitch) / c.pitch > 0.01) { m.push(`O passo não bate com a resolução: ${mm} mm ÷ ${px} px dá ${(mm / px).toFixed(3)} mm, não ${c.pitch} mm (usa o passo real).`); break; }
  }
  return m;
}

export const newCustomCabinet = (over: Partial<CabinetDef> = {}): CabinetDef => ({
  id: newId('custom'), brand: 'Genérico', model: 'Novo cabinet', kind: 'rect', category: 'wall',
  w: 500, h: 500, d: 70, res: [128, 128], pitch: 3.9, kg: 6, power: { max: 100, avg: 35 }, estimate: true, ...over,
});

export const cabinetsToJson = (list: CabinetDef[]): string =>
  JSON.stringify({ format: CABINET_FILE, version: 1, cabinets: list }, null, 2);

export function cabinetsFromJson(text: string): { cabinets: CabinetDef[]; errors: string[] } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { cabinets: [], errors: ['O ficheiro não é um JSON legível.'] }; }
  const list = (raw as { cabinets?: unknown })?.cabinets;
  if (!Array.isArray(list)) return { cabinets: [], errors: ['O ficheiro não tem a lista de cabinets.'] };
  const cabinets: CabinetDef[] = [], errors: string[] = [], seen = new Set<string>();
  list.forEach((c: Partial<CabinetDef>, i) => {
    const id0 = typeof c?.id === 'string' && c.id.trim() ? c.id : newId('custom');
    const one = piecesOf({ pieces: [{ ...c, id: id0 }] });
    const msgs = c && typeof c === 'object' ? validateCabinet(one[0] ?? c) : ['não é um objeto'];
    if (!one.length || msgs.length) { errors.push(`Cabinet ${i + 1}${c?.model ? ` (${c.model})` : ''}: ${msgs[0] ?? 'dados em falta'}`); return; }
    let id = id0;
    for (let n = 2; seen.has(id); n++) id = `${id0}-${n}`;
    seen.add(id);
    cabinets.push({ ...one[0], id });
  });
  return { cabinets, errors };
}
