// Linhas de um ledwall com cabinets de alturas diferentes (mesma largura, mesma resolução horizontal e mesmo pitch).
import type { Catalog, DbLed } from './db';
import type { LedWallItem } from './model';

export interface RowSpec { panel: DbLed; /** Altura da base da linha (m), a contar de baixo. */ y0: number; /** Altura da linha (m). */ h: number }

/** Dois cabinets cabem na mesma coluna se tiverem a mesma largura, resolução horizontal e pitch. */
export function rowCompatible(base: DbLed, other: DbLed): boolean {
  return base.panel.w === other.panel.w && base.res[0] === other.res[0] && base.pitch === other.pitch;
}

/** Cabinet escolhido para a linha `i` e o motivo, se a escolha não serve. */
function pick(item: LedWallItem, cat: Catalog, base: DbLed, i: number): { panel: DbLed; issue?: string } {
  const id = item.rowPanels?.[i];
  if (!id || id === base.id) return { panel: base };
  if (base.cornerDeg) return { panel: base };
  const p = cat.led(id);
  if (!p) return { panel: base, issue: `Linha ${i + 1}: cabinet desconhecido (${id}); usa-se ${base.model}.` };
  if (!rowCompatible(base, p))
    return { panel: base, issue: `Linha ${i + 1}: ${p.model} não tem a mesma largura, resolução horizontal e pitch que ${base.model}; usa-se ${base.model}.` };
  return { panel: p };
}

/** Uma entrada por linha (de baixo para cima); linhas em falta, desconhecidas ou incompatíveis caem no cabinet do ledwall. */
export function rowSpecs(item: LedWallItem, cat: Catalog): RowSpec[] {
  const base = cat.led(item.panel);
  if (!base) return [];
  const rows = Math.max(1, Math.round(item.rows));
  const out: RowSpec[] = [];
  let y = 0;
  for (let i = 0; i < rows; i++) {
    const { panel } = pick(item, cat, base, i);
    const h = panel.panel.h / 1000;
    out.push({ panel, y0: y, h });
    y += h;
  }
  return out;
}

/** Avisos das escolhas por linha. */
export function rowIssues(item: LedWallItem, cat: Catalog): string[] {
  const base = cat.led(item.panel);
  if (!base || !item.rowPanels?.length) return [];
  if (base.cornerDeg) return ['Cabinets de canto não têm linhas mistas: todas as linhas usam o mesmo cabinet.'];
  const rows = Math.max(1, Math.round(item.rows)), out: string[] = [];
  for (let i = 0; i < rows; i++) { const r = pick(item, cat, base, i).issue; if (r) out.push(r); }
  return out;
}

/** Altura total do ledwall (m): soma das alturas das linhas. */
export function wallHeightM(item: LedWallItem, cat: Catalog): number {
  return rowSpecs(item, cat).reduce((a, r) => a + r.h, 0);
}

/** Fronteiras entre linhas (m, de baixo para cima): [0, h1, h1+h2, …, altura total]. */
export function rowEdgesM(item: LedWallItem, cat: Catalog): number[] {
  const out = [0];
  for (const r of rowSpecs(item, cat)) out.push(out[out.length - 1] + r.h);
  return out;
}

/** Escolhe o cabinet da linha `i` (0 = em baixo). Sem diferenças em relação ao cabinet do ledwall, o campo desaparece. */
export function setRowPanel(item: LedWallItem, i: number, id: string): void {
  const rows = Math.max(1, Math.round(item.rows));
  if (i < 0 || i >= rows) return;
  const list = Array.from({ length: rows }, (_, k) => item.rowPanels?.[k] ?? item.panel);
  list[i] = id;
  if (list.every((x) => x === item.panel)) delete item.rowPanels; else item.rowPanels = list;
}
