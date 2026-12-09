// Cartão-resumo do objeto selecionado, no topo do painel de definições.
import { rowSpecs } from './ledrows';
import type { Catalog } from './db';
import type { Item } from './model';

export interface InspectorCard { title: string; subtitle: string; stats: { label: string; value: string }[] }

const pt = (n: number): string => Math.round(n).toLocaleString('pt-PT');

/** Resumo de um ledwall ou de um projetor; os outros tipos não têm cartão. */
export function inspectorCard(item: Item, cat: Catalog): InspectorCard | null {
  if (item.type === 'ledwall') {
    const panel = cat.led(item.panel);
    const stats: { label: string; value: string }[] = [];
    if (panel) stats.push({ label: 'Resolução', value: `${pt(item.cols * panel.res[0])} × ${pt(rowSpecs(item, cat).reduce((a, x) => a + x.panel.res[1], 0))} px` });
    stats.push({ label: 'Painéis', value: `${item.cols} × ${item.rows}` }, { label: 'Brilho', value: `${pt(item.brightnessPct)} %` });
    return { title: item.name, subtitle: panel ? `${panel.brand} ${panel.model}` : '', stats };
  }
  if (item.type === 'projector') {
    const p = cat.projector(item.model);
    if (!p) return { title: item.name, subtitle: '', stats: [] };
    return {
      title: item.name,
      subtitle: `${p.brand} ${p.model}`,
      stats: [
        { label: 'Resolução', value: `${p.res[0]} × ${p.res[1]}` },
        { label: 'Lúmenes', value: `${pt(p.lumens)} lm` },
      ],
    };
  }
  return null;
}
