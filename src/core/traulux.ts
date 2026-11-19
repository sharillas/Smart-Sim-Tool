// Sistema de stack «Spider» da Traulux (T-Rent MiniLED reto e Flex), medido nos desenhos CAD do fabricante
// («CAD HERRAJES DE STACKING_v2.dwg» e «LED RETO T-RENT - SPIDER.dwg»):
//  - base de chão por baixo da 1.ª linha (a parede fica 120 mm acima do chão);
//  - por cada coluna de cabinets (a cada 500 mm), um pé traseiro de 850 mm feito de 2 tubos Ø50 (126 mm por fora)
//    com pé nivelador a 740 mm e dois encaixes (spigots) a 140 e 380 mm das costas do LED;
//  - nesses encaixes, uma torre em escada de 2 tubos Ø50 com 240 mm entre eixos, em módulos de 1040 mm (1080,5 com o spigot)
//    e travessas a 220 e 820 mm de cada módulo;
//  - um braço por linha, das costas do cabinet ao tubo da frente da torre (com meia abraçadeira), 13 mm acima de cada junta;
//  - tubos Ø50 de travamento entre torres vizinhas, com abraçadeiras giratórias.
// Os pesos das ferragens NÃO vêm nos desenhos: são estimativas (alumínio) — confirma com a Charmex.
import type { DbLed } from './db';
import type { LedWallItem } from './model';
import { ledColumns } from './led';

export const SPIDER = {
  tube: 0.05,
  /** Altura da base de chão: a 1.ª linha de cabinets fica a esta altura. */
  baseH: 0.12,
  /** Pé traseiro: comprimento, largura por fora (2 tubos), centro dos tubos acima do chão, pé nivelador. */
  legLen: 0.85,
  legW: 0.126,
  legY: 0.075,
  footAt: 0.74,
  /** Encaixes da torre a partir das costas do LED. */
  front: 0.14,
  rear: 0.38,
  /** Torre: começa 108 mm acima do chão; módulos de 1040 mm com travessas a 220 e 820 mm. */
  towerY: 0.108,
  module: 1.04,
  moduleLen: 1.0805,
  rungs: [0.22, 0.82],
  /** Braços: 13 mm acima de cada junta entre linhas (e no topo). */
  armDy: 0.013,
  /** Travamento entre torres: um tubo por módulo, a meio. */
  braceAt: 0.52,
} as const;

/** Ferragens Spider (pesos estimados). */
export const SPIDER_HW = {
  base: { name: 'Traulux Spider — base de chão 500 mm (sob a 1.ª linha)', kg: 2.5 },
  leg: { name: 'Traulux Spider — pé traseiro 850 mm (2× tubo Ø50, pé nivelador)', kg: 3.5 },
  module: { name: 'Traulux Spider — módulo de torre 1040 mm (escada Ø50, 240 mm)', kg: 3 },
  arm: { name: 'Traulux Spider — braço cabinet–torre com meia abraçadeira', kg: 0.6 },
  brace: { name: 'Tubo Ø50 de travamento entre torres', kgPerM: 1.2 },
  swivel: { name: 'Abraçadeira giratória Ø50', kg: 0.4 },
} as const;

export const SPIDER_NOTE = 'Geometria do sistema Spider medida nos desenhos CAD da Traulux; os pesos das ferragens são estimativas (não vêm nos desenhos).';

/** O painel usa o sistema Spider da Traulux? */
export const isSpider = (panel: DbLed | undefined): boolean => panel?.stack === 'traulux-spider';

export interface SpiderLayout {
  cols: number;
  rows: number;
  /** Módulos de torre por coluna. */
  modules: number;
  /** Braços por coluna (um por linha). */
  arms: number;
  /** Tubos de travamento: um por módulo entre cada par de torres vizinhas. */
  braces: number;
  /** Comprimento de cada tubo de travamento (m), pela ordem das colunas. */
  braceLen: number[];
  /** Altura do topo da torre acima do chão (m). */
  towerTop: number;
  /** Altura da 1.ª linha acima do chão (m). */
  baseH: number;
  /** Fundo total, da frente do LED ao fim do pé (m). */
  depth: number;
}

export function spiderLayout(w: LedWallItem, panel: DbLed): SpiderLayout {
  const cols = Math.max(1, Math.round(w.cols)), rows = Math.max(1, Math.round(w.rows));
  const H = rows * (panel.panel.h / 1000), pd = panel.panel.d / 1000;
  // A torre tem de chegar ao topo da parede (o último braço fica 13 mm acima).
  const need = SPIDER.baseH + H + SPIDER.armDy + 0.02 - SPIDER.towerY;
  const modules = Math.max(1, Math.ceil(need / SPIDER.module - 1e-6));
  const frames = ledColumns({ ...w, cols }, panel);
  const braceLen: number[] = [];
  for (let i = 0; i + 1 < cols; i++) {
    // Tubo de trás de cada torre (no plano da coluna, para trás das costas).
    const p = (f: (typeof frames)[number]) => {
      const a = f.yawDeg * (Math.PI / 180), back = pd / 2 + SPIDER.rear;
      return [f.center[0] - Math.sin(a) * back, f.center[2] - Math.cos(a) * back];
    };
    const a = p(frames[i]), b = p(frames[i + 1]);
    braceLen.push(Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  return {
    cols, rows, modules, arms: rows, braces: (cols - 1) * modules, braceLen,
    towerTop: SPIDER.towerY + modules * SPIDER.module, baseH: SPIDER.baseH, depth: pd + SPIDER.legLen,
  };
}
