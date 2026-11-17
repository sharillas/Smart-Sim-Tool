// Folhas de montagem (uma por parede e por camada, em grande, para levar para o palco) e folha dos quadros elétricos.
// Sinal: cada painel mostra a porta e a ordem na cadeia, o cabo com setas e o backup no último painel.
// Corrente: cada painel mostra o circuito e a ordem, pintado com a cor da fase; a entrada diz o quadro, a saída e a corrente.
import type { Catalog } from '../core/db';
import type { Project } from '../core/model';
import { CHAIN_COLORS, WiringResult, backupLabel, portLabel } from '../core/wiring';
import { OUTLETS, PHASE_COLORS, PowerPlan, slotsOf } from '../core/power';
import { BLACK, FRAME, GREY, LIGHT, Sheet, TB, hex, num } from './sheet';
import { rgb } from 'pdf-lib';

const WHITE = rgb(1, 1, 1);

export function drawAssemblySheet(s: Sheet, project: Project, cat: Catalog, r: WiringResult, layer: 'data' | 'power', plan: PowerPlan): void {
  const wall = project.items.find((i) => i.id === r.id);
  const panel = wall?.type === 'ledwall' ? cat.led(wall.panel) : undefined;
  const aspect = panel ? panel.panel.h / panel.panel.w : 1;
  const chains = layer === 'data' ? r.data : r.power;
  const V = project.settings.mainsVoltage;

  // Área por cima do carimbo; margem para a numeração das colunas e linhas.
  const ax = FRAME.x0 + 14, ay = TB.y + TB.h + 8, aw = FRAME.x1 - FRAME.x0 - 24, ah = FRAME.y1 - ay - 14;
  const t = Math.min(aw / r.cols, ah / (r.rows * aspect), 46), th = t * aspect;
  const x0 = ax + (aw - r.cols * t) / 2, y0 = ay + (ah - r.rows * th) / 2;
  const cx = (i: number) => x0 + (i % r.cols) * t + t / 2;
  const cy = (i: number) => y0 + Math.floor(i / r.cols) * th + th / 2;
  const owner = new Map<number, [number, number]>();
  chains.forEach((c, k) => c.tiles.forEach((tile, j) => owner.set(tile, [k, j])));
  const circ = (k: number) => plan.circuits.find((c) => c.key === `${r.id}:${k}`);

  // Painéis: cor da cadeia (sinal) ou da fase (corrente).
  for (let i = 0; i < r.cols * r.rows; i++) {
    const o = owner.get(i);
    const ph = o && layer === 'power' ? circ(o[0])?.slot?.phase : undefined;
    const fill = !o ? hex('#ff4040') : ph ? hex(PHASE_COLORS[ph - 1]) : hex(CHAIN_COLORS[o[0] % CHAIN_COLORS.length]);
    s.polygon([[cx(i) - t / 2, cy(i) - th / 2], [cx(i) + t / 2, cy(i) - th / 2], [cx(i) + t / 2, cy(i) + th / 2], [cx(i) - t / 2, cy(i) + th / 2]], fill, o ? 0.16 : 0.08);
  }
  for (let c = 0; c <= r.cols; c++) s.line(x0 + c * t, y0, x0 + c * t, y0 + r.rows * th, 0.15, GREY);
  for (let j = 0; j <= r.rows; j++) s.line(x0, y0 + j * th, x0 + r.cols * t, y0 + j * th, 0.15, GREY);
  s.rect(x0, y0, r.cols * t, r.rows * th, 0.5);

  // Cabos com setas a meio de cada troço.
  const lw = Math.max(0.35, Math.min(1.1, t / 22)), ah2 = Math.max(0.9, Math.min(2.6, t * 0.09));
  chains.forEach((c, k) => {
    const color = hex(CHAIN_COLORS[k % CHAIN_COLORS.length], 0.85);
    for (let j = 1; j < c.tiles.length; j++) {
      const a = c.tiles[j - 1], b = c.tiles[j];
      const xa = cx(a), ya = cy(a), xb = cx(b), yb = cy(b);
      s.line(xa, ya, xb, yb, lw, color);
      const mx = (xa + xb) / 2, my = (ya + yb) / 2, L = Math.hypot(xb - xa, yb - ya) || 1, ux = (xb - xa) / L, uy = (yb - ya) / L;
      s.polygon([[mx + ux * ah2, my + uy * ah2], [mx - ux * ah2 - uy * ah2 * 0.7, my - uy * ah2 + ux * ah2 * 0.7], [mx - ux * ah2 + uy * ah2 * 0.7, my - uy * ah2 - ux * ah2 * 0.7]], color, 1);
    }
  });

  // Texto em cada painel: porta/circuito · ordem.
  const fs = Math.max(3.2, Math.min(9, t * 0.2));
  for (let i = 0; i < r.cols * r.rows; i++) {
    const o = owner.get(i);
    const txt = o ? `${layer === 'data' ? 'P' : 'C'}${o[0] + 1}·${o[1] + 1}` : layer === 'data' ? 'SEM SINAL' : 'SEM CORRENTE';
    s.text(s.fit(txt, o ? fs : fs * 0.6, t * 0.92, true), cx(i), cy(i) + th * 0.18, o ? fs : fs * 0.6, { anchor: 'c', bold: true, color: o ? BLACK : rgb(0.8, 0.1, 0.1) });
  }

  // Entradas: disco com a porta / o circuito; backup e saída do quadro escritos ao lado.
  const R = Math.max(1.6, Math.min(5, t * 0.16));
  chains.forEach((c, k) => {
    if (!c.tiles.length) return;
    const color = hex(CHAIN_COLORS[k % CHAIN_COLORS.length]);
    const first = c.tiles[0], last = c.tiles[c.tiles.length - 1];
    const ex = cx(first), ey = cy(first) - th * 0.16;
    s.disc(ex, ey, R, color, WHITE);
    s.text(`${layer === 'data' ? 'P' : 'C'}${k + 1}`, ex, ey - R * 0.35, R * 2, { anchor: 'c', bold: true, color: WHITE });
    const small = Math.max(2.6, fs * 0.55);
    if (layer === 'data') {
      s.text(s.fit(`IN ${portLabel(r, k)}`, small, t * 0.95), cx(first), ey - R - small * 0.55, small, { anchor: 'c', color: GREY });
      const bk = backupLabel(r, k);
      if (bk) s.text(s.fit(`B ${bk}`, small, t * 0.95, true), cx(last), ey - R - small * 0.55 + (cy(last) - cy(first)), small, { anchor: 'c', bold: true, color: hex(CHAIN_COLORS[k % CHAIN_COLORS.length]) });
    } else {
      const p = circ(k);
      const where = p?.slot ? `${p.slot.boardName} ${OUTLETS[p.slot.kind].label} ${p.slot.outlet}${OUTLETS[p.slot.kind].circuits > 1 ? `/${p.slot.via}` : ''} · L${p.slot.phase}` : 'sem quadro';
      s.text(s.fit(where, small, t * 0.95, true), cx(first), ey - R - small * 0.55, small, { anchor: 'c', bold: true });
      s.text(`${num(c.load / V, 1)} A`, cx(first), ey - R - small * 0.55 - small * 0.42, small, { anchor: 'c', color: GREY });
    }
  });

  // Numeração por fora: colunas da esquerda para a direita, linhas de baixo para cima.
  const nf = Math.max(3.5, Math.min(7, t * 0.18));
  for (let c = 0; c < r.cols; c++) s.text(String(c + 1), x0 + c * t + t / 2, y0 + r.rows * th + 2, nf, { anchor: 'c', bold: true, color: GREY });
  for (let j = 0; j < r.rows; j++) s.text(String(j + 1), x0 - 2.5, y0 + j * th + th / 2 - nf * 0.35, nf, { anchor: 'r', bold: true, color: GREY });

  // Legenda à esquerda do carimbo.
  const lx = FRAME.x0, ly = FRAME.y0, lwid = TB.x - FRAME.x0;
  s.rect(lx, ly, lwid, TB.h, 0.35);
  s.text(layer === 'data' ? 'MONTAGEM — CABOS DE SINAL' : 'MONTAGEM — CABOS DE CORRENTE', lx + 4, ly + TB.h - 6, 8.5, { bold: true });
  const L = layer === 'data' ? [
    `Vista de frente · ${r.cols} × ${r.rows} painéis · colunas da esquerda, linhas de baixo para cima.`,
    'Em cada painel: porta · ordem na cadeia. O disco é a entrada do cabo da controladora (IN), as setas seguem o cabo.',
    r.backup.mode === 'none' ? 'Sem backup.' : `Backup (B): cabo da ${r.backup.mode === 'ports' ? 'porta de backup' : 'controladora de backup'} ao último painel de cada cadeia.`,
    r.processor ? `Controladora: ${r.processorsNeeded} × ${r.processor.brand} ${r.processor.model}${r.backup.processors ? ` + ${r.backup.processors} de backup` : ''}.` : 'Controladora por escolher.',
  ] : [
    `Vista de frente · ${r.cols} × ${r.rows} painéis · circuitos de ${r.wiring.circuitA} A (80 % = ${Math.round(r.circuitW)} W).`,
    'Em cada painel: circuito · ordem. A cor do painel é a fase; o disco é a entrada da corrente, com o quadro, a saída e a corrente.',
    plan.boards.length ? 'Fases: L1 vermelho · L2 amarelo · L3 azul.' : 'Sem quadros no projeto: escolhe-os na Cablagem LED → Corrente.',
  ];
  L.forEach((tx, i) => s.text(s.fit(tx, 6.5, lwid - 8), lx + 4, ly + TB.h - 13 - i * 5, 6.5, { color: i ? GREY : BLACK }));
  if (layer === 'power' && plan.boards.length)
    PHASE_COLORS.forEach((c, i) => s.rect(lx + 4 + i * 18, ly + 4, 14, 3, 0, hex(c)));
}

/** Uma folha com os quadros: saídas usadas, circuito ligado e carga por fase. */
export function drawBoardsSheet(s: Sheet, project: Project, plan: PowerPlan): void {
  const V = project.settings.mainsVoltage;
  const colW = 124, gap = 8, top = FRAME.y1 - 8, bottom = TB.y + TB.h + 6;
  let col = 0, y = top;
  const H = 4.6;
  for (const b of plan.boards) {
    const x = FRAME.x0 + 6 + col * (colW + gap);
    const rows = plan.circuits.filter((c) => c.slot?.board === b.board.id).sort((p, q) => slotsOf(b.board).findIndex((z) => z.id === p.slot!.id) - slotsOf(b.board).findIndex((z) => z.id === q.slot!.id));
    s.rect(x, y - 9, colW, 9, 0.3, LIGHT);
    s.text(`${b.board.name} — ${b.board.amps} A ${b.board.phases === 3 ? 'trifásico' : 'monofásico'}`, x + 3, y - 6, 8.5, { bold: true });
    const outs = (Object.keys(OUTLETS) as (keyof typeof OUTLETS)[]).filter((k) => b.board.outs[k]).map((k) => `${b.board.outs[k]}× ${OUTLETS[k].label}`).join(' · ');
    s.text(s.fit(`Saídas: ${outs} · ${b.used} de ${b.slots} vias usadas`, 6, colW - 6), x + 3, y - 13, 6, { color: GREY });
    // Barras de carga por fase.
    let by = y - 20;
    b.phaseA.slice(0, b.board.phases).forEach((a, i) => {
      const k = Math.min(1, a / b.board.amps), bad = a > b.board.amps * 0.8;
      s.text(`L${i + 1}`, x + 3, by - 2.6, 6.5, { bold: true });
      s.rect(x + 12, by - 3.4, colW - 48, 3.4, 0.2);
      s.rect(x + 12, by - 3.4, (colW - 48) * k, 3.4, 0, hex(PHASE_COLORS[i]));
      s.line(x + 12 + (colW - 48) * 0.8, by - 4.2, x + 12 + (colW - 48) * 0.8, by + 0.8, 0.3, GREY);
      s.text(`${num(a, 1)} A (${Math.round((a / b.board.amps) * 100)} %)`, x + colW - 3, by - 2.6, 6.5, { anchor: 'r', bold: bad, color: bad ? rgb(0.8, 0.1, 0.1) : BLACK });
      by -= 5.4;
    });
    // Tabela das vias ligadas.
    const heads: [string, number][] = [['Saída', 40], ['Fase', 10], ['Parede · circuito', 50], ['A', 18]];
    let ty = by - 2;
    s.rect(x, ty - H, colW, H, 0.3, LIGHT);
    let hx = x;
    heads.forEach(([h, w], i) => { s.text(h, i === 3 ? hx + w - 2 : hx + 2, ty - H + 1.4, 5.5, { bold: true, anchor: i === 3 ? 'r' : 'l' }); hx += w; });
    ty -= H;
    for (const c of rows) {
      if (ty - H < bottom) { s.text('…', x + 2, ty - H + 1.4, 6); break; }
      const sl = c.slot!;
      const cells = [`${OUTLETS[sl.kind].label} ${sl.outlet}${OUTLETS[sl.kind].circuits > 1 ? ` via ${sl.via}` : ''}`, `L${sl.phase}`, `${c.wallName} · C${c.index + 1}${c.pinned ? ' ✎' : ''}`, num(c.amps, 1)];
      s.line(x, ty - H, x + colW, ty - H, 0.08, GREY);
      hx = x;
      heads.forEach(([, w], i) => {
        s.text(s.fit(cells[i], 6, w - 3), i === 3 ? hx + w - 2 : hx + 2, ty - H + 1.4, 6, { anchor: i === 3 ? 'r' : 'l', color: i === 1 ? hex(PHASE_COLORS[sl.phase - 1]) : BLACK, bold: i === 1 });
        hx += w;
      });
      ty -= H;
    }
    if (!rows.length) s.text('Nenhum circuito ligado a este quadro.', x + 2, ty - H + 1.4, 6, { color: GREY });
    col++;
    if (col * (colW + gap) + colW > FRAME.x1 - FRAME.x0 - 6) { col = 0; y = Math.min(y, ty) - 10; }
  }
  // Resumo e avisos à esquerda do carimbo.
  const lx = FRAME.x0, ly = FRAME.y0, lw = TB.x - FRAME.x0;
  s.rect(lx, ly, lw, TB.h, 0.35);
  s.text('DISTRIBUIÇÃO DE CORRENTE — PAREDES LED', lx + 4, ly + TB.h - 6, 8.5, { bold: true });
  s.text(`Total por fase: L1 ${num(plan.totalA[0], 1)} A · L2 ${num(plan.totalA[1], 1)} A · L3 ${num(plan.totalA[2], 1)} A a ${V} V. ✎ = saída escolhida à mão.`, lx + 4, ly + TB.h - 13, 6.5);
  const free = plan.circuits.filter((c) => !c.slot).length;
  [...plan.warnings, ...(free && !plan.warnings.some((w) => w.includes('sem saída')) ? [`${free} circuito(s) sem saída.`] : [])].slice(0, 5)
    .forEach((w, i) => s.text(s.fit(`! ${w}`, 6.2, lw - 8), lx + 4, ly + TB.h - 20 - i * 4.8, 6.2, { color: rgb(0.75, 0.1, 0.1) }));
}
