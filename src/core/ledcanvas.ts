// Canvas LED: os ledwalls do projeto montadas num único raster (como no media server), com sinais
// dinâmicos que atravessam o canvas inteiro e exportação das slices para o Advanced Output do Resolume.
import { rowSpecs, wallHeightM } from './ledrows';
import type { Catalog } from './db';
import type { LedWallItem, Project } from './model';
import { LedAnim, defaultLedPattern } from './ledpattern';

export interface LedCanvasCfg {
  /** 'auto' = pela posição das paredes na sala; 'manual' = posições escritas/arrastadas. */
  layout: 'auto' | 'manual';
  /** Espaço entre ledwalls no layout automático (px). */
  gap: number;
  /** Posições manuais (canto superior esquerdo, px). */
  place: Record<string, { x: number; y: number }>;
  /** Ledwalls deixadas de fora do canvas. */
  exclude: string[];
  /** Tamanho fixo do canvas (0 = ajusta aos ledwalls). */
  width: number;
  height: number;
  /** Sinal dinâmico aplicado ao canvas inteiro (por cima dos padrões de cada ledwall). */
  anim: LedAnim;
}

export const defaultLedCanvas = (): LedCanvasCfg => ({
  layout: 'auto', gap: 0, place: {}, exclude: [], width: 0, height: 0,
  anim: { ...defaultLedPattern().anim },
});

export function ledCanvasOf(p: Project): LedCanvasCfg {
  const d = defaultLedCanvas(), c = (p.ledCanvas ?? {}) as Partial<LedCanvasCfg>;
  return {
    ...d, ...c,
    place: { ...(c.place ?? {}) },
    exclude: Array.isArray(c.exclude) ? [...c.exclude] : [],
    anim: { ...d.anim, ...(c.anim ?? {}) },
  };
}

/** Parede vista pelo canvas: tamanho em píxeis e centro/medidas na sala (m, y para cima). */
export interface CanvasWall { id: string; name: string; w: number; h: number; cx: number; cy: number; hm: number }
export interface Placed extends CanvasWall { x: number; y: number }

export function canvasWalls(p: Project, cat: Catalog, cfg: LedCanvasCfg): CanvasWall[] {
  const out: CanvasWall[] = [];
  for (const it of p.items) {
    if (it.type !== 'ledwall' || cfg.exclude.includes(it.id)) continue;
    const w = it as LedWallItem, panel = cat.led(w.panel);
    if (!panel) continue;
    const cols = Math.max(1, Math.round(w.cols)), rows = Math.max(1, Math.round(w.rows));
    out.push({ id: w.id, name: w.name, w: cols * panel.res[0], h: rowSpecs(w, cat).reduce((a, x) => a + x.panel.res[1], 0), cx: w.pos[0], cy: w.pos[1], hm: wallHeightM(w, cat) });
  }
  return out;
}

/**
 * Layout automático: paredes à mesma altura na sala (centros a menos de meia altura) formam uma linha do canvas;
 * as linhas vão de cima para baixo e, em cada uma, os ledwalls da esquerda para a direita, encostadas (+ gap).
 */
export function autoLayout(walls: CanvasWall[], gap = 0): Record<string, { x: number; y: number }> {
  const rows: CanvasWall[][] = [];
  for (const w of [...walls].sort((a, b) => b.cy - a.cy)) {
    const row = rows.find((r) => r.some((o) => Math.abs(o.cy - w.cy) < Math.max(o.hm, w.hm) / 2));
    if (row) row.push(w); else rows.push([w]);
  }
  const out: Record<string, { x: number; y: number }> = {};
  let y = 0;
  for (const r of rows) {
    r.sort((a, b) => a.cx - b.cx);
    let x = 0;
    for (const w of r) { out[w.id] = { x, y }; x += w.w + gap; }
    y += Math.max(...r.map((w) => w.h)) + gap;
  }
  return out;
}

export function placeWalls(walls: CanvasWall[], cfg: LedCanvasCfg): Placed[] {
  const auto = autoLayout(walls, cfg.gap);
  return walls.map((w) => {
    const m = cfg.layout === 'manual' ? cfg.place[w.id] : undefined;
    const p = m ?? auto[w.id];
    return { ...w, x: Math.max(0, Math.round(p.x)), y: Math.max(0, Math.round(p.y)) };
  });
}

/** Tamanho do canvas: o que os ledwalls ocupam, ou o tamanho fixo quando é maior. */
export function canvasSize(pl: Placed[], cfg: Pick<LedCanvasCfg, 'width' | 'height'>): [number, number] {
  const W = Math.max(1, ...pl.map((p) => p.x + p.w)), H = Math.max(1, ...pl.map((p) => p.y + p.h));
  return [Math.max(W, Math.round(cfg.width) || 0), Math.max(H, Math.round(cfg.height) || 0)];
}

/** Pares de ledwalls que se sobrepõem no canvas (receberiam o mesmo conteúdo). */
export function overlaps(pl: Placed[]): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 0; i < pl.length; i++)
    for (let j = i + 1; j < pl.length; j++) {
      const a = pl[i], b = pl[j];
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) out.push([a.name, b.name]);
    }
  return out;
}

/** Encosta a posição arrastada às arestas das outros ledwalls e do canvas (a menos de `tol` px). */
export function snapPlace(p: { x: number; y: number }, w: Placed, others: Placed[], tol: number): { x: number; y: number } {
  const xs = [0, ...others.flatMap((o) => [o.x, o.x + o.w])];
  const ys = [0, ...others.flatMap((o) => [o.y, o.y + o.h])];
  const snap = (v: number, size: number, edges: number[]) => {
    let best = v, d = tol;
    for (const e of edges)
      for (const c of [e, e - size]) if (Math.abs(v - c) <= d) { d = Math.abs(v - c); best = c; }
    return Math.max(0, Math.round(best));
  };
  return { x: snap(p.x, w.w, xs), y: snap(p.y, w.h, ys) };
}

// ── Resolume Arena: Advanced Output ──────────────────────────────────────────

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rect = (tag: string, x: number, y: number, w: number, h: number, ind: string) =>
  [`${ind}<${tag} orientation="0">`, `${ind}    <v x="${x}" y="${y}"/>`, `${ind}    <v x="${x + w}" y="${y}"/>`,
    `${ind}    <v x="${x + w}" y="${y + h}"/>`, `${ind}    <v x="${x}" y="${y + h}"/>`, `${ind}</${tag}>`];
const range = (name: string, min: number, max: number, v = 0) =>
  `<ParamRange name="${name}" default="${v}" value="${v}"><ValueRange name="defaultRange" min="${min}" max="${max}"/></ParamRange>`;

/**
 * Preset de Advanced Output do Resolume (Arena 7): composição e saída virtual do tamanho do canvas e uma slice
 * por ledwall, com a mesma área à entrada e à saída (o canvas sai píxel a píxel para o processador LED).
 * Importa-se em Output › Advanced Output › Presets, ou copia-se para Documentos\Resolume Arena\Presets\Advanced Output.
 */
export function resolumeXml(name: string, size: [number, number], pl: Placed[]): string {
  const [W, H] = size, I = '                        ';
  const L: string[] = [
    '<?xml version="1.0" encoding="utf-8"?>',
    `<XmlState name="${esc(name)}">`,
    '    <versionInfo name="Resolume Arena" majorVersion="7" minorVersion="0" microVersion="0" revision="0"/>',
    '    <ScreenSetup name="ScreenSetup">',
    '        <Params name="ScreenSetupParams"/>',
    '        <sizing>',
    '            <inputs>',
    `                <InputSize name="0:1" width="${W}" height="${H}"/>`,
    '            </inputs>',
    '        </sizing>',
    '        <screens>',
    '            <Screen name="LED" uniqueId="14150">',
    '                <Params name="Params">',
    '                    <Param name="Name" default="" value="LED"/>',
    '                    <Param name="Enabled" default="1" value="1"/>',
    '                    <Param name="Hidden" default="0" value="0"/>',
    '                </Params>',
    '                <Params name="Output">',
    `                    ${range('Opacity', 0, 1, 1)}`,
    ...['Brightness', 'Contrast', 'Red', 'Green', 'Blue'].map((n) => `                    ${range(n, -1, 1)}`),
    '                </Params>',
    '                <layers>',
  ];
  pl.forEach((p, i) => {
    const bez: string[] = [];
    for (let j = 0; j < 4; j++)
      for (let k = 0; k < 4; k++) bez.push(`${I}            <v x="${Math.round(p.x + (p.w * k) / 3)}" y="${Math.round(p.y + (p.h * j) / 3)}"/>`);
    const quad = (ind: string) => rect('q', p.x, p.y, p.w, p.h, ind).slice(1, -1);
    L.push(
      `                    <Slice uniqueId="${2150 + i * 2000}">`,
      `${I}<Params name="Common">`,
      `${I}    <Param name="Name" default="Layer" value="${esc(p.name)}"/>`,
      `${I}    <Param name="Enabled" default="1" value="1"/>`,
      `${I}</Params>`,
      `${I}<Params name="Input">`,
      `${I}    <ParamChoice name="Input Source" default="0:1" value="0:1" storeChoices="0"/>`,
      `${I}    <Param name="Input Opacity" default="1" value="1"/>`,
      `${I}    <Param name="Input Bypass/Solo" default="1" value="1"/>`,
      `${I}    <Param name="SoftEdgeEnable" default="0" value="0"/>`,
      `${I}</Params>`,
      `${I}<Params name="Output">`,
      `${I}    <Param name="Flip" default="0" value="0"/>`,
      ...['Brightness', 'Contrast', 'Red', 'Green', 'Blue'].map((n) => `${I}    ${range(n, -1, 1)}`),
      `${I}</Params>`,
      ...rect('InputRect', p.x, p.y, p.w, p.h, I),
      ...rect('OutputRect', p.x, p.y, p.w, p.h, I),
      `${I}<Warper>`,
      `${I}    <Params name="Warper"><ParamChoice name="Point Mode" default="PM_LINEAR" value="PM_LINEAR" storeChoices="0"/></Params>`,
      `${I}    <BezierWarper controlWidth="4" controlHeight="4">`,
      `${I}        <vertices>`, ...bez, `${I}        </vertices>`,
      `${I}    </BezierWarper>`,
      `${I}    <Homography>`,
      `${I}        <src>`, ...quad(`${I}        `), `${I}        </src>`,
      `${I}        <dst>`, ...quad(`${I}        `), `${I}        </dst>`,
      `${I}    </Homography>`,
      `${I}</Warper>`,
      '                    </Slice>',
    );
  });
  L.push(
    '                </layers>',
    '                <OutputDevice>',
    `                    <OutputDeviceVirtual name="Virtual" deviceId="Virtual" idHash="0" width="${W}" height="${H}">`,
    '                        <Params name="Params">',
    `                            <ParamRange name="Width" default="1920" value="${W}"><ValueRange name="defaultRange" min="1" max="32768"/></ParamRange>`,
    `                            <ParamRange name="Height" default="1080" value="${H}"><ValueRange name="defaultRange" min="1" max="32768"/></ParamRange>`,
    '                        </Params>',
    '                    </OutputDeviceVirtual>',
    '                </OutputDevice>',
    '            </Screen>',
    '        </screens>',
    '    </ScreenSetup>',
    '</XmlState>',
    '',
  );
  return L.join('\n');
}
