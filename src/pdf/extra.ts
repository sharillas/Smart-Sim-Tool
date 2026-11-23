// Folhas adicionais do PDF: cablagem de cada ledwall e diagrama de sinal.
import type { Catalog, Signal } from '../core/db';
import type { Project } from '../core/model';
import { CHAIN_COLORS, ChainInfo, UnitInfo, WiringResult, backupLabel, ctrlText, fiberFeedLabel, fiberText, inputLimit, unitText } from '../core/wiring';
import type { PowerPlan } from '../core/power';
import { NODE_HEAD, NODE_ROW, NODE_W, SIGNALS, linkSignal, nodeHeight, nodeRows, nodeSubtitle, portPosition, routePoints } from '../core/diagram';
import { BLACK, FRAME, GREY, LIGHT, MM, Sheet, TB, hex, int, num } from './sheet';
import { rgb } from 'pdf-lib';

const WHITE = rgb(1, 1, 1);

function viewTag(s: Sheet, x: number, y: number, index: number, title: string, sub: string): void {
  s.circle(x + 7, y + 7, 3.6);
  s.text(String(index), x + 7, y + 5.7, 9, { anchor: 'c', bold: true });
  s.text(title, x + 12.5, y + 7.4, 9, { bold: true });
  s.line(x + 12.5, y + 6.2, x + 12.5 + Math.max(34, s.width(title, 9, true)), y + 6.2, 0.35);
  s.text(sub, x + 12.5, y + 3, 6.5, { color: GREY });
}

function drawChains(s: Sheet, box: { x: number; y: number; w: number; h: number }, r: WiringResult, chains: ChainInfo[], prefix: string, aspect: number, zones: UnitInfo[] = [], reserve = 0): void {
  s.rect(box.x, box.y, box.w, box.h, 0.18);
  const availW = box.w - 24, availH = box.h - (reserve ? 27 : 30) - reserve;
  const t = Math.min(availW / r.cols, availH / (r.rows * aspect), 22), th = t * aspect;
  const x0 = box.x + (box.w - r.cols * t) / 2, y0 = box.y + 14 + reserve + (box.h - 14 - reserve - r.rows * th) / 2;
  const cx = (i: number) => x0 + (i % r.cols) * t + t / 2;
  const cy = (i: number) => y0 + Math.floor(i / r.cols) * th + th / 2;

  chains.forEach((c, k) => {
    const color = hex(CHAIN_COLORS[k % CHAIN_COLORS.length]);
    for (const i of c.tiles)
      s.polygon([[cx(i) - t / 2, cy(i) - th / 2], [cx(i) + t / 2, cy(i) - th / 2], [cx(i) + t / 2, cy(i) + th / 2], [cx(i) - t / 2, cy(i) + th / 2]], color, 0.14);
  });
  for (let c = 0; c <= r.cols; c++) s.line(x0 + c * t, y0, x0 + c * t, y0 + r.rows * th, 0.1, GREY);
  for (let j = 0; j <= r.rows; j++) s.line(x0, y0 + j * th, x0 + r.cols * t, y0 + j * th, 0.1, GREY);
  s.rect(x0, y0, r.cols * t, r.rows * th, 0.4);

  const mark = Math.min(2.6, t * 0.3);
  const ports = r.processor?.led?.ethPorts ?? 0;
  chains.forEach((c, k) => {
    if (!c.tiles.length) return;
    const color = hex(CHAIN_COLORS[k % CHAIN_COLORS.length], 0.9);
    for (let i = 1; i < c.tiles.length; i++) s.line(cx(c.tiles[i - 1]), cy(c.tiles[i - 1]), cx(c.tiles[i]), cy(c.tiles[i]), 0.5, color);
    const last = c.tiles[c.tiles.length - 1], first = c.tiles[0];
    s.rect(cx(last) - mark / 2.4, cy(last) - mark / 2.4, mark / 1.2, mark / 1.2, 0, color);
    s.disc(cx(first), cy(first), mark, color, WHITE);
    // Com várias controladoras, a etiqueta é a porta dentro da unidade (a zona diz qual é a unidade).
    const n = zones.length > 1 && ports ? (k % ports) + 1 : k + 1;
    s.text(`${prefix}${n}`, cx(first), cy(first) - mark * 0.32, Math.max(3.5, mark * 2.1), { anchor: 'c', bold: true, color: WHITE });
  });
  if (zones.length > 1) for (const u of zones) {
    if (!u.tiles) continue;
    const zx = x0 + u.col0 * t, zy = y0 + u.row0 * th, zw = (u.col1 - u.col0) * t, zh = (u.row1 - u.row0) * th;
    for (const [ax, ay, bx, by] of [[zx, zy, zx + zw, zy], [zx + zw, zy, zx + zw, zy + zh], [zx + zw, zy + zh, zx, zy + zh], [zx, zy + zh, zx, zy]]) s.line(ax, ay, bx, by, 0.6, BLACK, [2, 1.2]);
    s.text(`CTRL #${u.index + 1} · ${u.w} × ${u.h} px`, zx + zw / 2, zy + zh + 1.2, 6, { anchor: 'c', bold: true });
  }
  // Numeração de colunas e linhas, como numa grelha de montagem.
  if (t >= 4) {
    for (let c = 0; c < r.cols; c++) s.text(String(c + 1), x0 + c * t + t / 2, y0 - 3, 5, { anchor: 'c', color: GREY });
    for (let j = 0; j < r.rows; j++) s.text(String(j + 1), x0 - 2, y0 + j * th + th / 2 - 0.8, 5, { anchor: 'r', color: GREY });
  }
}

/**
 * Controladoras de um ledwall, desenhadas por baixo da grelha do sinal: uma caixa por unidade com as portas em fila,
 * cada porta na cor do circuito que alimenta. Porta cheia = MAIN; porta com aro = BACKUP (a cor é a do circuito que
 * protege); porta vazia = livre. Com controladoras de backup em espelho, a fila BACKUP fica na caixa da principal
 * a que corresponde. `h` é a altura que a faixa ocupa (0 se a controladora não tem portas conhecidas); `k` aumenta tudo.
 */
function ctrlStrip(s: Sheet, r: WiringResult, maxW: number, k = 1): { h: number; draw: (x: number, y: number, w: number) => void } {
  const ports = r.processor?.led?.ethPorts ?? 0;
  if (!ports || !r.processor) return { h: 0, draw: () => undefined };
  const PORT = 4.2 * k, ROW = 4.5 * k, HEAD = 4.4 * k, GAP = 4, TAG = 11.5 * k, F = 5.5 * k;
  interface Port { n: number; color?: string; backup: boolean }
  interface Unit { label: string; rows: { tag: string; ports: Port[] }[]; w: number; h: number }
  const colorOf = (c: number) => CHAIN_COLORS[c % CHAIN_COLORS.length];
  const backedBy = (g: number) => r.backup.ports.findIndex((bp, c) => bp === g && !!r.data[c]?.tiles.length);
  const mk = (label: string, rows: Unit['rows']): Unit => ({
    label, rows, h: HEAD + rows.length * ROW + 1.2 * k,
    w: Math.max(TAG + Math.max(...rows.map((x) => x.ports.length)) * PORT + 2.5 * k, s.width(label, F, true) + 4 * k),
  });
  const nMain = Math.max(1, r.processorsNeeded), mirror = r.backup.mode === 'processor';
  const bp = mirror ? r.backup.processor ?? r.processor : null, bPorts = bp?.led?.ethPorts ?? ports, nB = mirror ? Math.max(1, r.backup.processors) : 0;
  const backupRow = (u: number): Port[] => Array.from({ length: bPorts }, (_, i): Port => {
    const c = backedBy(u * bPorts + i);
    return c >= 0 ? { n: i + 1, color: colorOf(c), backup: true } : { n: i + 1, backup: false };
  });
  const units: Unit[] = [];
  for (let u = 0; u < nMain; u++) {
    const list = Array.from({ length: ports }, (_, i): Port => {
      const g = u * ports + i, c = r.backup.mode === 'ports' ? backedBy(g) : -1;
      if (r.data[g]?.tiles.length) return { n: i + 1, color: colorOf(g), backup: false };
      return c >= 0 ? { n: i + 1, color: colorOf(c), backup: true } : { n: i + 1, backup: false };
    });
    const rows = [{ tag: 'MAIN', ports: list }];
    // Espelho com o mesmo n.º de unidades: a de backup #n fica na caixa da principal #n.
    if (mirror && nB === nMain) rows.push({ tag: 'BACKUP', ports: backupRow(u) });
    const twin = rows.length > 1 && bp && bp.model !== r.processor.model ? ` + ${bp.model}` : '';
    units.push(mk(`${r.processor.brand} ${r.processor.model}${twin}${nMain > 1 ? ` #${u + 1}` : ''}`, rows));
  }
  if (mirror && nB !== nMain && bp) for (let u = 0; u < nB; u++) units.push(mk(`${bp.brand} ${bp.model}${nB > 1 ? ` #${u + 1}` : ''} (backup)`, [{ tag: 'BACKUP', ports: backupRow(u) }]));
  // Em linha, lado a lado; passam à linha seguinte quando não cabem na largura.
  const lines: Unit[][] = [[]];
  let used = 0;
  for (const u of units) {
    const cur = lines[lines.length - 1];
    if (cur.length && used + GAP + u.w > maxW) { lines.push([u]); used = u.w; } else { used += (cur.length ? GAP : 0) + u.w; cur.push(u); }
  }
  const lineH = lines.map((l) => Math.max(...l.map((u) => u.h)));
  return {
    h: lineH.reduce((a, b) => a + b + 2, 0),
    draw: (x, y, w) => {
      let top = y + lineH.reduce((a, b) => a + b + 2, 0) - 2;
      lines.forEach((line, li) => {
        const total = line.reduce((a, u) => a + u.w, 0) + GAP * (line.length - 1);
        let bx = x + (w - total) / 2;
        for (const u of line) {
          const by = top - u.h;
          s.rect(bx, by, u.w, u.h, 0.3);
          s.text(u.label, bx + 1.6 * k, top - HEAD + 1.1 * k, F, { bold: true });
          u.rows.forEach((row, ri) => {
            const py = top - HEAD - (ri + 1) * ROW + 0.5 * k, S = PORT - 0.7 * k;
            s.text(row.tag, bx + 1.6 * k, py + S / 2 - 0.75 * k, 4.6 * k, { bold: true, color: GREY });
            row.ports.forEach((pt, i) => {
              const px = bx + TAG + i * PORT;
              if (pt.color && !pt.backup) s.rect(px, py, S, S, 0, hex(pt.color));
              else if (pt.color) { s.rect(px, py, S, S, 0, hex(pt.color)); s.rect(px + 0.7 * k, py + 0.7 * k, S - 1.4 * k, S - 1.4 * k, 0, WHITE); }
              else s.rect(px, py, S, S, 0.1);
              s.text(String(pt.n), px + S / 2, py + S / 2 - 0.75 * k, (pt.n > 9 ? 4 : 4.6) * k, { anchor: 'c', bold: !!pt.color, color: pt.color && !pt.backup ? WHITE : pt.color ? BLACK : GREY });
            });
          });
          bx += u.w + GAP;
        }
        top -= lineH[li] + 2;
      });
    },
  };
}

function chainTable(s: Sheet, x: number, top: number, title: string, heads: [string, number][], rows: { color: string; cells: string[]; over: boolean }[], maxRows: number): void {
  const H = 4.6, W = heads.reduce((a, [, w]) => a + w, 0);
  s.text(title, x, top, 8, { bold: true });
  let y = top - 3;
  s.rect(x, y - H, W, H, 0.3, LIGHT);
  let cx = x;
  heads.forEach(([label, w], i) => { s.text(label, i ? cx + w - 1 : cx + 5, y - H + 1.4, 5.5, { bold: true, anchor: i ? 'r' : 'l' }); cx += w; });
  y -= H;
  const shown = rows.length > maxRows ? rows.slice(0, maxRows - 1) : rows;
  for (const row of shown) {
    s.line(x, y - H, x + W, y - H, 0.08, GREY);
    s.rect(x + 1, y - H + 1.2, 2.4, 2.4, 0, hex(row.color));
    cx = x;
    heads.forEach(([, w], i) => {
      s.text(s.fit(row.cells[i], 6, w - 2), i ? cx + w - 1 : cx + 5, y - H + 1.4, 6, { anchor: i ? 'r' : 'l', bold: i === 0, color: row.over && i === heads.length - 1 ? rgb(0.8, 0.1, 0.1) : BLACK });
      cx += w;
    });
    y -= H;
  }
  if (shown.length < rows.length) s.text(`… e mais ${rows.length - shown.length} (ver ficheiro do projeto)`, x + 5, y - H + 1.4, 6, { color: GREY });
}

function drawWiringSheet(s: Sheet, project: Project, cat: Catalog, r: WiringResult, plan?: PowerPlan): void {
  const wall = project.items.find((i) => i.id === r.id);
  const panel = wall?.type === 'ledwall' ? cat.led(wall.panel) : undefined;
  const aspect = panel ? panel.panel.h / panel.panel.w : 1;
  const split = 132, mid = (FRAME.x0 + FRAME.x1) / 2;
  const boxes = [
    { x: FRAME.x0, y: split, w: mid - FRAME.x0, h: FRAME.y1 - split },
    { x: mid, y: split, w: FRAME.x1 - mid, h: FRAME.y1 - split },
  ];
  const strip = ctrlStrip(s, r, boxes[0].w - 16, 1.35);
  drawChains(s, boxes[0], r, r.data, 'P', aspect, r.units, strip.h ? strip.h + 3 : 0);
  strip.draw(boxes[0].x, boxes[0].y + 11.5, boxes[0].w);
  viewTag(s, boxes[0].x, boxes[0].y, 1, 'SINAL', `Vista de frente · ${r.cols} × ${r.rows} tiles · círculo = início, quadrado = fim · em baixo: portas das controladoras na cor de cada circuito`);
  drawChains(s, boxes[1], r, r.power, 'C', aspect);
  viewTag(s, boxes[1].x, boxes[1].y, 2, 'CORRENTE', `Vista de frente · circuitos de ${r.wiring.circuitA} A a 80 %`);

  // Tabelas de portas e circuitos.
  s.rect(FRAME.x0, FRAME.y0, TB.x - FRAME.x0, split - FRAME.y0, 0.35);
  const ports = r.processor?.led?.ethPorts ?? 0, volts = project.settings.mainsVoltage;
  const maxRows = Math.floor((split - FRAME.y0 - 14) / 4.6);
  const bk = r.backup.mode !== 'none', fb = !!r.fiber;
  chainTable(s, FRAME.x0 + 4, split - 6, 'PORTAS DE SINAL', [['Porta', 20], ['Ctrl.', 10], ['Tiles', 10], ['Píxeis', 20], ['Carga', 12], ...(fb ? [['Fibra → conversor', 26] as [string, number]] : []), ...(bk ? [['Backup', 20] as [string, number]] : [])],
    r.data.map((c, i) => ({ c, i })).filter(({ c }) => c.tiles.length).map(({ c, i }) => ({
      color: CHAIN_COLORS[i % CHAIN_COLORS.length], over: c.usage > 1.0001,
      cells: [`P${i + 1}${ports ? ` · porta ${(i % ports) + 1}` : ''}`, ports ? `#${Math.floor(i / ports) + 1}` : '—', String(c.tiles.length), int(c.load), `${Math.round(c.usage * 100)} %`, ...(fb ? [fiberFeedLabel(r, i) ?? ''] : []), ...(bk ? [backupLabel(r, i) ?? ''] : [])],
    })), maxRows);
  const slotOf = (i: number) => plan?.circuits.find((c) => c.key === `${r.id}:${i}`)?.slot;
  const withSlots = !!plan?.boards.length;
  chainTable(s, FRAME.x0 + (bk ? 98 : 80), split - 6, 'CIRCUITOS DE CORRENTE', [['Circuito', 14], ['Tiles', 10], ['W', 14], ['A', 12], ['Carga', 12], ...(withSlots ? [['Saída · fase', 36] as [string, number]] : [])],
    r.power.map((c, i) => {
      const sl = slotOf(i);
      return {
        color: CHAIN_COLORS[i % CHAIN_COLORS.length], over: c.usage > 1.0001,
        cells: [`C${i + 1}`, String(c.tiles.length), int(c.load), num(c.load / volts, 1), `${Math.round(c.usage * 100)} %`,
          ...(withSlots ? [sl ? `${sl.boardName} ${sl.kind === 'soca' ? `Soca ${sl.outlet}/${sl.via}` : sl.kind === 'cee16' ? `CEE ${sl.outlet}` : `Schuko ${sl.outlet}`} L${sl.phase}` : 'sem saída'] : [])],
      };
    }), maxRows);

  // Resumo por cima do carimbo.
  const bx = TB.x, by = TB.y + TB.h, bh = split - by;
  s.rect(bx, by, TB.w, bh, 0.35);
  s.text('RESUMO', bx + 4, by + bh - 6, 8, { bold: true });
  const totalW = r.power.reduce((a, c) => a + c.load, 0);
  const used = r.data.filter((c) => c.tiles.length).length;
  const lines: [string, string][] = [
    ['Painel', panel ? `${panel.brand} ${panel.model}` : '—'],
    ['Matriz / resolução', `${r.cols} × ${r.rows} tiles · ${r.resX} × ${r.resY} px (${num(r.totalPixels / 1e6, 2)} MP)`],
    ['Controladoras', ctrlText(r)],
    ['Backup', r.backup.mode === 'none' ? 'sem backup' : r.backup.mode === 'ports' ? 'anel — portas livres, cabo ao último painel' : `controladora espelho (${(r.backup.processor ?? r.processor)?.model ?? '—'}), cabo ao último painel`],
    ...(r.fiber ? [['Fibra', fiberText(r) ?? '']] as [string, string][] : []),
    ['Capacidade por porta', `${int(r.pxPerPort)} px a ${r.wiring.fps} Hz, ${r.wiring.bitDepth} bit`],
    ...(r.units.length > 1 ? r.units.map((u): [string, string] => [`Entrada da #${u.index + 1}`, unitText(u)]) : []),
    ['Portas usadas', ports ? `${used} de ${ports * Math.max(1, r.processorsNeeded)}` : String(used)],
    ['Potência máxima', `${int(totalW)} W · ${r.power.length} circuitos de ${r.wiring.circuitA} A`],
    ['Encaminhamento', `sinal ${r.wiring.dataMode === 'manual' ? 'manual' : 'automático'} · corrente ${r.wiring.powerMode === 'manual' ? 'manual' : 'automático'}`],
  ];
  lines.forEach(([k, v], i) => {
    const y = by + bh - 12 - i * 4.6;
    s.text(k, bx + 4, y, 6.5, { color: GREY });
    s.text(s.fit(v, 6.5, TB.w - 52, true), bx + 46, y, 6.5, { bold: true });
  });
  const wy = by + bh - 12 - lines.length * 4.6 - 1;
  r.warnings.slice(0, Math.max(0, Math.floor((wy - by - 2) / 4.2))).forEach((w, i) =>
    s.text(s.fit(`! ${w}`, 6, TB.w - 8), bx + 4, wy - i * 4.2, 6, { color: rgb(0.75, 0.1, 0.1) }));
}

/** Ledwalls por folha quando há mais do que uma: sinal e corrente lado a lado, um ledwall por faixa. */
const WALLS_PER_SHEET = 4;

/**
 * Cablagem de todos os ledwalls: sinal e corrente na mesma folha. Um ledwall ocupa a folha inteira, com as
 * tabelas de portas e circuitos; várias repartem a folha em faixas, e só com mais de quatro se passa a outra folha.
 */
export function drawLedWiringSheets(walls: WiringResult[], newSheet: (title: string) => Sheet, project: Project, cat: Catalog, plan?: PowerPlan): void {
  if (!walls.length) return;
  if (walls.length === 1) { drawWiringSheet(newSheet(`Cablagem LED — sinal e corrente — ${walls[0].name}`), project, cat, walls[0], plan); return; }
  // Com controladoras de backup (ou muitas principais) a faixa das controladoras é mais alta: aí cabem três ledwalls por folha.
  const cap = walls.some((w) => w.backup.mode === 'processor' || w.processorsNeeded > 2) ? 3 : WALLS_PER_SHEET;
  const pages = Math.ceil(walls.length / cap), per = Math.ceil(walls.length / pages);
  for (let p = 0; p < pages; p++) {
    const group = walls.slice(p * per, (p + 1) * per);
    const s = newSheet(`Cablagem LED — sinal e corrente${pages > 1 ? ` (${p + 1}/${pages})` : ''}`);
    const bottom = TB.y + TB.h, rowH = (FRAME.y1 - bottom) / group.length, mid = (FRAME.x0 + FRAME.x1) / 2;
    group.forEach((r, k) => {
      const y = FRAME.y1 - (k + 1) * rowH;
      const wall = project.items.find((i) => i.id === r.id);
      const panel = wall?.type === 'ledwall' ? cat.led(wall.panel) : undefined;
      const aspect = panel ? panel.panel.h / panel.panel.w : 1;
      const used = r.data.filter((c) => c.tiles.length).length;
      const strip = ctrlStrip(s, r, mid - FRAME.x0 - 16);
      drawChains(s, { x: FRAME.x0, y, w: mid - FRAME.x0, h: rowH }, r, r.data, 'P', aspect, r.units, strip.h ? strip.h + 3 : 0);
      strip.draw(FRAME.x0, y + 11.5, mid - FRAME.x0);
      viewTag(s, FRAME.x0, y, k * 2 + 1, s.fit(`${r.name} — SINAL`, 9, mid - FRAME.x0 - 20, true),
        s.fit(`${r.cols} × ${r.rows} tiles · ${r.resX} × ${r.resY} px · ${ctrlText(r)} · ${used} portas${r.backup.mode !== 'none' ? ' · com backup' : ''}`, 6.5, mid - FRAME.x0 - 18));
      drawChains(s, { x: mid, y, w: FRAME.x1 - mid, h: rowH }, r, r.power, 'C', aspect);
      const totalW = r.power.reduce((a, c) => a + c.load, 0);
      viewTag(s, mid, y, k * 2 + 2, s.fit(`${r.name} — CORRENTE`, 9, FRAME.x1 - mid - 20, true),
        s.fit(`${r.power.length} circuitos de ${r.wiring.circuitA} A a 80 % · ${int(totalW)} W máx.${panel ? ` · ${panel.brand} ${panel.model}` : ''}`, 6.5, FRAME.x1 - mid - 18));
    });
    // Legenda e avisos ao lado do carimbo.
    s.rect(FRAME.x0, FRAME.y0, TB.x - FRAME.x0, TB.h, 0.35);
    s.text('LEGENDA', FRAME.x0 + 4, bottom - 6, 8, { bold: true });
    const legend = ['Vistas de frente. Círculo = entrada do cabo (P = porta da controladora, C = circuito); quadrado = fim da cadeia.',
      'Cada cor é uma cadeia. Tracejado = zona de cada controladora, com o recorte de imagem que ela recebe.',
      'Por baixo de cada ledwall: as controladoras, com cada porta na cor do circuito que alimenta. Porta cheia = MAIN; porta com aro = BACKUP, na cor do circuito que protege; vazia = livre.',
      'Píxeis por porta e saídas dos quadros: ver «Sinal — das fontes às controladoras» e «Quadros elétricos».'];
    legend.forEach((l, i) => s.text(s.fit(l, 6.5, TB.x - FRAME.x0 - 8), FRAME.x0 + 4, bottom - 11 - i * 4.2, 6.5, { color: GREY }));
    const warns = group.flatMap((r) => r.warnings.map((w) => `${r.name}: ${w}`));
    const room = Math.floor((bottom - 11 - legend.length * 4.2 - FRAME.y0 - 2) / 4);
    warns.slice(0, room).forEach((w, i) => s.text(s.fit(`! ${i === room - 1 && warns.length > room ? `e mais ${warns.length - room + 1} avisos (ver a aplicação)` : w}`, 6, TB.x - FRAME.x0 - 8), FRAME.x0 + 4, bottom - 12 - legend.length * 4.2 - i * 4, 6, { color: rgb(0.75, 0.1, 0.1) }));
  }
}

/** Linhas por folha no caminho do sinal: uma por controladora principal. */
const UNITS_PER_SHEET = 8;

/**
 * Caminho do sinal: de cada saída da fonte (processador de vídeo ou media server) à entrada de cada controladora,
 * e daí às portas e à zona do ledwall que ela alimenta. Uma linha por controladora principal.
 */
export function drawLedWorkflowSheets(walls: WiringResult[], newSheet: (title: string) => Sheet, project: Project, cat: Catalog): void {
  const rows = walls.flatMap((r) => (r.units.length ? r.units : [null]).map((u) => ({ r, u })));
  if (!rows.length) return;
  // Altura de cada linha: o que as portas dessa controladora precisam (duas colunas de portas), no mínimo 26 mm.
  const PORT_PITCH = 4.2;
  const need = (x: (typeof rows)[number]) => Math.max(x.r.backup.mode === 'processor' ? 40 : 26, (x.u?.chains.length ?? 0) * PORT_PITCH + 18 + (x.r.backup.mode !== 'none' || x.r.fiber ? 4 : 0));
  const room = FRAME.y1 - 12 - (TB.y + TB.h) - 4;
  const groups: (typeof rows)[] = [[]];
  let usedH = 0;
  for (const x of rows) {
    const g = groups[groups.length - 1];
    if (g.length && (usedH + need(x) > room || g.length >= UNITS_PER_SHEET)) { groups.push([x]); usedH = need(x); }
    else { g.push(x); usedH += need(x); }
  }
  const pages = groups.length;
  for (let p = 0; p < pages; p++) {
    const group = groups[p];
    const s = newSheet(`Sinal — das fontes às controladoras LED${pages > 1 ? ` (${p + 1}/${pages})` : ''}`);
    const bottom = TB.y + TB.h, top = FRAME.y1 - 12;
    const heights = group.map(need), tops = heights.map((_, i) => top - heights.slice(0, i).reduce((a, b) => a + b, 0));
    const X = { src: FRAME.x0 + 6, ctrl: FRAME.x0 + 112, wall: FRAME.x0 + 232, info: FRAME.x0 + 318 }, BW = 70;
    const heads: [string, number][] = [['FONTE DE VÍDEO (processador ou media server)', X.src], ['CONTROLADORA LED', X.ctrl], ['ZONA DO LEDWALL', X.wall], ['CIRCUITOS — MAIN E BACKUP', X.info]];
    for (const [h, x] of heads) s.text(h, x, FRAME.y1 - 7, 7, { bold: true });
    s.line(FRAME.x0, top, FRAME.x1, top, 0.35);
    const arrow = (x1: number, x2: number, y: number, upper: string, lower: string) => {
      s.line(x1, y, x2, y, 0.5);
      s.polygon([[x2, y], [x2 - 2.6, y + 1.3], [x2 - 2.6, y - 1.3]], BLACK, 1);
      s.text(s.fit(upper, 6, x2 - x1 - 3, true), (x1 + x2) / 2, y + 1.6, 6, { anchor: 'c', bold: true });
      s.text(s.fit(lower, 5.5, x2 - x1 - 3), (x1 + x2) / 2, y - 3.4, 5.5, { anchor: 'c', color: GREY });
    };
    group.forEach(({ r, u }, k) => {
      // Com controladora de backup, a principal sobe um pouco para a de backup caber por baixo, na mesma linha.
      const twin = r.backup.mode === 'processor';
      const rowH = heights[k], bh = Math.min(22, rowH - (twin ? 17 : 5)), yc = tops[k] - rowH / 2 + (twin ? 5.5 : 0), y0 = yc - bh / 2;
      if (k) s.line(FRAME.x0, tops[k], FRAME.x1, tops[k], 0.08, GREY);
      const color = hex(CHAIN_COLORS[(u?.index ?? 0) % CHAIN_COLORS.length]);
      const link = inputLimit(r.processor, r.wiring.input), cap = r.processor?.led;
      const n = rows.findIndex((x) => x.r === r && x.u === u) + 1;
      // Fonte: uma saída por controladora, com a resolução que tem de dar.
      s.rect(X.src, y0, BW, bh, 0.3, LIGHT);
      s.text(`Saída ${n}`, X.src + 3, y0 + bh - 5, 8, { bold: true });
      s.text(u?.tiles ? `${u.w} × ${u.h} px @ ${r.wiring.fps} Hz · ${r.wiring.bitDepth} bit` : '—', X.src + 3, y0 + bh - 9.6, 6.5);
      if (u?.tiles && r.units.length > 1) s.text(s.fit(`recorte da imagem do ledwall: X ${u.x}, Y ${u.y}`, 6, BW - 6), X.src + 3, y0 + bh - 13.6, 6, { color: GREY });
      else if (u?.tiles) s.text('imagem inteira do ledwall', X.src + 3, y0 + bh - 13.6, 6, { color: GREY });
      arrow(X.src + BW, X.ctrl, yc, link.id === 'auto' ? 'vídeo' : link.label.split(' — ')[0], link.id === 'auto' ? 'entrada: ver ficha' : `máx. ${link.w} × ${link.h}`);
      // Controladora: modelo, unidade e quanto da entrada fica ocupado.
      s.rect(X.ctrl, y0, BW, bh, 0.3);
      s.rect(X.ctrl, y0, 2.2, bh, 0, color);
      s.text('MAIN', X.ctrl + BW - 2, y0 + bh - 4.4, 6.5, { anchor: 'r', bold: true, color: GREY });
      if (r.backup.mode === 'processor') {
        const bp = r.backup.processor ?? r.processor, byb = y0 - 10.5, DASH = [1.4, 1.1];
        s.rect(X.ctrl, byb, BW, 8, 0.3, LIGHT);
        // A de backup recebe a mesma imagem e fecha o anel pelo último painel de cada circuito.
        s.line(X.src + BW, byb + 4, X.ctrl, byb + 4, 0.3, GREY, DASH);
        s.text('mesma imagem (2.ª saída ou splitter)', (X.src + BW + X.ctrl) / 2, byb + 5.2, 5.5, { anchor: 'c', color: GREY });
        s.line(X.ctrl + BW, byb + 4, X.wall, byb + 4, 0.3, GREY, DASH);
        s.polygon([[X.wall, byb + 4], [X.wall - 2.2, byb + 5.1], [X.wall - 2.2, byb + 2.9]], GREY, 1);
        s.text('backup: entra pelo último painel de cada circuito', (X.ctrl + BW + X.wall) / 2, byb + 5.2, 5.5, { anchor: 'c', color: GREY });
        s.text(s.fit(`${bp ? `${bp.brand} ${bp.model}` : 'Controladora'}${r.units.length > 1 ? ` #${(u?.index ?? 0) + 1}` : ''}`, 7, BW - 22, true), X.ctrl + 5, byb + 2.6, 7, { bold: true });
        s.text('BACKUP', X.ctrl + BW - 2, byb + 2.6, 6.5, { anchor: 'r', bold: true, color: GREY });
      }
      s.text(s.fit(r.processor ? `${r.processor.brand} ${r.processor.model}${r.units.length > 1 ? ` #${(u?.index ?? 0) + 1}` : ''}` : 'Controladora por escolher', 8, BW - 8, true), X.ctrl + 5, y0 + bh - 5, 8, { bold: true });
      s.text(s.fit(r.name, 6.5, BW - 8), X.ctrl + 5, y0 + bh - 9.6, 6.5);
      if (u?.tiles && cap) {
        const limit = Math.floor(Math.min(cap.maxPixels, link.px) * Math.min(1, 60 / Math.max(1, r.wiring.fps)));
        const pct = Math.round((u.pixels / limit) * 100);
        s.text(`entrada: ${num(u.pixels / 1e6, 2)} de ${num(limit / 1e6, 2)} MP (${pct} %)`, X.ctrl + 5, y0 + bh - 13.6, 6, { color: pct > 100 ? rgb(0.8, 0.1, 0.1) : GREY });
      }
      const ports = cap?.ethPorts ?? 0, mine = u?.chains ?? [];
      const first = mine.length ? (ports ? (mine[0] % ports) + 1 : mine[0] + 1) : 0, last = mine.length ? (ports ? (mine[mine.length - 1] % ports) + 1 : mine[mine.length - 1] + 1) : 0;
      arrow(X.ctrl + BW, X.wall, yc, mine.length ? `portas ${first}–${last}` : 'sem portas', r.fiber ? 'fibra + conversor → rede' : 'cabo de rede (Ethernet)');
      // Miniatura do ledwall com a zona desta controladora.
      const mw = 72, mh = bh - 4, sc = Math.min(mw / r.cols, mh / r.rows), wx = X.wall + 2, wy = yc - (r.rows * sc) / 2 + 1.5;
      s.rect(wx, wy, r.cols * sc, r.rows * sc, 0.3, LIGHT);
      if (u?.tiles) s.rect(wx + u.col0 * sc, wy + u.row0 * sc, (u.col1 - u.col0) * sc, (u.row1 - u.row0) * sc, 0.3, color);
      s.text(s.fit(u?.tiles ? `colunas ${u.col0 + 1}–${u.col1} de ${r.cols} · linhas ${u.row0 + 1}–${u.row1} de ${r.rows}` : `${r.cols} × ${r.rows} tiles`, 5.5, 80), wx, wy - 3, 5.5, { color: GREY });
      // Circuitos: uma linha por circuito de sinal, com a porta MAIN e a porta de BACKUP que o alimentam, tiles e carga.
      const infoW = FRAME.x1 - X.info - 3;
      let ty = tops[k] - 6;
      s.text(s.fit(`${mine.length} circuitos${ports ? ` · controladora de ${ports} portas` : ''} · ${u?.tiles ?? 0} tiles`, 7, infoW, true), X.info, ty, 7, { bold: true });
      ty -= 4.4;
      const CX = { circ: X.info + 3.2, main: X.info + 17, bkp: X.info + 31, tiles: X.info + 56, load: X.info + infoW };
      s.text('Circuito', CX.circ, ty, 6, { bold: true, color: GREY }); s.text('MAIN', CX.main, ty, 6, { bold: true, color: GREY });
      s.text('BACKUP', CX.bkp, ty, 6, { bold: true, color: GREY }); s.text('Tiles', CX.tiles, ty, 6, { anchor: 'r', bold: true, color: GREY });
      s.text('Carga', CX.load, ty, 6, { anchor: 'r', bold: true, color: GREY });
      s.line(X.info, ty - 1.2, X.info + infoW, ty - 1.2, 0.1, GREY);
      ty -= PORT_PITCH + 0.4;
      // O n.º do circuito conta só as cadeias com painéis, pela ordem das portas do ledwall.
      const order = r.data.map((c, i) => (c.tiles.length ? i : -1)).filter((i) => i >= 0);
      const bProc = r.backup.mode === 'processor' ? r.backup.processor ?? r.processor : r.processor, bPorts = bProc?.led?.ethPorts ?? 0;
      mine.forEach((ci, i) => {
        const c = r.data[ci], pn = ports ? (ci % ports) + 1 : ci + 1, pct = Math.round(c.usage * 100), bp = r.backup.mode === 'none' ? undefined : r.backup.ports[ci];
        const bUnit = bp !== undefined && bPorts ? Math.floor(bp / bPorts) : 0;
        const bk = bp === undefined ? '—' : `P${bPorts ? (bp % bPorts) + 1 : bp + 1}${bUnit !== (u?.index ?? 0) ? ` #${bUnit + 1}` : ''}`;
        const y = ty - i * PORT_PITCH, col = pct > 100 ? rgb(0.8, 0.1, 0.1) : BLACK, n = order.indexOf(ci) + 1 || ci + 1;
        s.rect(X.info, y - 0.2, 2.2, 2.2, 0, hex(CHAIN_COLORS[ci % CHAIN_COLORS.length]));
        s.text(`C${n}`, CX.circ, y, 6.5, { bold: true, color: col }); s.text(`P${pn}`, CX.main, y, 6.5, { color: col });
        s.text(bk, CX.bkp, y, 6.5, { color: col }); s.text(String(c.tiles.length), CX.tiles, y, 6.5, { anchor: 'r', color: col });
        s.text(`${pct} %`, CX.load, y, 6.5, { anchor: 'r', color: col });
      });
      const tail = [
        r.backup.mode === 'ports' ? 'backup: portas livres, cabo ao último painel' : r.backup.mode === 'processor' ? `backup: ${(r.backup.processor ?? r.processor)?.model ?? ''} em espelho, cabo ao último painel` : '',
        r.fiber ? fiberText(r) ?? '' : '',
      ].filter(Boolean);
      const by = ty - mine.length * PORT_PITCH - 0.4;
      tail.forEach((l, i) => s.text(s.fit(l, 6, infoW), X.info, by - i * 3.6, 6, { color: GREY }));
    });
    // Resumo por ledwall e avisos de sinal, ao lado do carimbo.
    s.rect(FRAME.x0, FRAME.y0, TB.x - FRAME.x0, TB.h, 0.35);
    s.text('LEDWALLS E CONTROLADORAS', FRAME.x0 + 4, bottom - 6, 8, { bold: true });
    const shown = [...new Set(group.map((g) => g.r))];
    const sum = shown.map((r) => `${r.name}: ${r.resX} × ${r.resY} px (${num(r.totalPixels / 1e6, 2)} MP) — ${ctrlText(r)}`);
    const notes = shown.flatMap((r) => r.warnings.filter((w) => /controladora|excede|MP|unidades|Largura|Altura|largura|altura/i.test(w)).map((w) => `! ${r.name}: ${w}`));
    const room = Math.floor((TB.h - 10) / 4);
    [...sum, ...notes].slice(0, room).forEach((l, i) => s.text(s.fit(l, 6, TB.x - FRAME.x0 - 8), FRAME.x0 + 4, bottom - 11 - i * 4, 6, { color: l.startsWith('!') ? rgb(0.75, 0.1, 0.1) : BLACK, bold: !l.startsWith('!') }));
  }
}

export function drawDiagramSheet(s: Sheet, project: Project, cat: Catalog): void {
  const d = project.diagram;
  const rowsOf = new Map(d.nodes.map((n) => [n.id, nodeRows(n, d, project, cat)]));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of d.nodes) {
    x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y);
    x1 = Math.max(x1, n.x + NODE_W); y1 = Math.max(y1, n.y + nodeHeight(rowsOf.get(n.id)!));
  }
  const area = { x: FRAME.x0 + 8, y: TB.y + TB.h + 8, w: FRAME.x1 - FRAME.x0 - 16, h: FRAME.y1 - TB.y - TB.h - 16 };
  const f = Math.min(area.w / (x1 - x0), area.h / (y1 - y0), 0.36); // mm por unidade do diagrama
  const ox = area.x + (area.w - (x1 - x0) * f) / 2, oy = area.y + (area.h + (y1 - y0) * f) / 2;
  const X = (x: number) => ox + (x - x0) * f, Y = (y: number) => oy - (y - y0) * f;
  const pt = (u: number) => u * f * MM; // tamanho de letra em pontos
  const used = new Set<Signal>();

  for (const link of d.links) {
    const a = d.nodes.find((n) => n.id === link.from.node), b = d.nodes.find((n) => n.id === link.to.node);
    const p1 = a && portPosition(a, rowsOf.get(a.id)!, link.from), p2 = b && portPosition(b, rowsOf.get(b.id)!, link.to);
    if (!p1 || !p2) continue;
    const sig = linkSignal(link, d, project, cat);
    used.add(sig.type);
    const P = routePoints(p1, p2, link.route), col = hex(SIGNALS[sig.type].color, 0.9);
    for (let i = 1; i < P.length; i++) {
      const a = P[i - 1], b = P[i], len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1e-6) continue;
      if (!sig.mismatch) { s.line(X(a.x), Y(a.y), X(b.x), Y(b.y), 0.4, col); continue; }
      // Tracejado: traços de 6 unidades.
      const n = Math.max(1, Math.round(len / 12));
      for (let k = 0; k < n; k++) {
        const t0 = k / n, t1 = (k + 0.5) / n;
        s.line(X(a.x + (b.x - a.x) * t0), Y(a.y + (b.y - a.y) * t0), X(a.x + (b.x - a.x) * t1), Y(a.y + (b.y - a.y) * t1), 0.4, col);
      }
    }
    if (link.label) {
      const m = P[Math.floor(P.length / 2)], m0 = P[Math.floor(P.length / 2) - 1] ?? m;
      s.text(link.label, X((m.x + m0.x) / 2), Y((m.y + m0.y) / 2 - 5), pt(9.5), { anchor: 'c', color: GREY });
    }
  }

  const tint: Record<string, [number, number, number]> = { device: [0.9, 0.91, 0.93], ledwall: [0.99, 0.91, 0.76], projector: [0.8, 0.9, 0.97], custom: [0.9, 0.86, 0.96] };
  for (const n of d.nodes) {
    const rows = rowsOf.get(n.id)!, hgt = nodeHeight(rows);
    s.rect(X(n.x), Y(n.y + hgt), NODE_W * f, hgt * f, 0.3, WHITE);
    s.rect(X(n.x), Y(n.y + NODE_HEAD), NODE_W * f, NODE_HEAD * f, 0.3, rgb(...(tint[n.kind] ?? tint.device)));
    s.text(s.fit(n.label, pt(11.5), (NODE_W - 16) * f, true), X(n.x + 8), Y(n.y + 15), pt(11.5), { bold: true });
    s.text(s.fit(nodeSubtitle(n, project, cat), pt(9), (NODE_W - 16) * f), X(n.x + 8), Y(n.y + 28), pt(9), { color: GREY });
    const port = (row: (typeof rows.inputs)[number], i: number, right: boolean) => {
      const y = n.y + NODE_HEAD + i * NODE_ROW + NODE_ROW / 2, color = hex(SIGNALS[row.group.type].color, 0.9);
      // Portas ligadas a cheio; a próxima livre de cada grupo fica a cinzento, como no ecrã.
      s.disc(X(right ? n.x + NODE_W : n.x), Y(y), 3.6 * f, row.used ? color : WHITE, row.used ? undefined : GREY);
      s.text(s.fit(row.label, pt(9.5), (NODE_W / 2 - 12) * f), X(right ? n.x + NODE_W - 9 : n.x + 9), Y(y + 3.4), pt(9.5), { anchor: right ? 'r' : 'l', color: row.used ? BLACK : GREY });
    };
    rows.inputs.forEach((r, i) => port(r, i, false));
    rows.outputs.forEach((r, i) => port(r, i, true));
  }

  // Legenda de sinais.
  const lx = FRAME.x0, ly = FRAME.y0, lw = TB.x - FRAME.x0;
  s.rect(lx, ly, lw, TB.h, 0.35);
  s.text('LEGENDA DE SINAIS', lx + 4, ly + TB.h - 6, 8, { bold: true });
  [...used].forEach((t, i) => {
    const cx = lx + 4 + (i % 3) * 66, cy = ly + TB.h - 13 - Math.floor(i / 3) * 6;
    s.line(cx, cy + 1, cx + 12, cy + 1, 0.6, hex(SIGNALS[t].color, 0.9));
    s.text(SIGNALS[t].label, cx + 15, cy, 7);
  });
  s.text(`${d.nodes.length} equipamentos · ${d.links.length} ligações · tracejado = tipos de sinal diferentes (precisa de conversor)`, lx + 4, ly + 4, 6.5, { color: GREY });
}
