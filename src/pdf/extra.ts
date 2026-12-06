// Folhas adicionais do PDF: diagrama de sinal e diagrama de power.
import type { Catalog, Signal } from '../core/db';
import type { Project } from '../core/model';
import { PART_PAD, PBAR, PHEAD, PROW, PowerGraph } from '../core/powerdiagram';
import { PHASE_COLORS } from '../core/power';
import { ART_PAD, BACKUP_COLOR, NODE_HEAD, artBlock, linkLabelPos, rowColor, NODE_ROW, NODE_W, SIGNALS, isBackupLink, linkColor, linkSignal, portColor, nodeHeight, nodeRows, nodeSubtitle, portPosition, routePoints } from '../core/diagram';
import { BLACK, FRAME, GREY, LIGHT, MM, Sheet, TB, hex, int, num } from './sheet';
import { rgb } from 'pdf-lib';

const WHITE = rgb(1, 1, 1);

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
  let hasBackup = false;

  for (const link of d.links) {
    const a = d.nodes.find((n) => n.id === link.from.node), b = d.nodes.find((n) => n.id === link.to.node);
    const p1 = a && portPosition(a, rowsOf.get(a.id)!, link.from), p2 = b && portPosition(b, rowsOf.get(b.id)!, link.to);
    if (!p1 || !p2) continue;
    const sig = linkSignal(link, d, project, cat);
    used.add(sig.type);
    if (isBackupLink(link, d)) hasBackup = true;
    const P = routePoints(p1, p2, link.route), col = hex(linkColor(link, d, project, cat), 0.9);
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
      const lp = linkLabelPos(P, link.label);
      s.text(link.label, X(lp.x), Y(lp.y), pt(9.5), { anchor: lp.anchor, color: GREY });
    }
  }

  const tint: Record<string, [number, number, number]> = { device: [0.9, 0.91, 0.93], ledwall: [0.99, 0.91, 0.76], ledscreen: [0.99, 0.91, 0.76], projector: [0.8, 0.9, 0.97], custom: [0.9, 0.86, 0.96] };
  for (const n of d.nodes) {
    const rows = rowsOf.get(n.id)!, hgt = nodeHeight(rows);
    s.rect(X(n.x), Y(n.y + hgt), NODE_W * f, hgt * f, 0.3, WHITE);
    s.rect(X(n.x), Y(n.y + NODE_HEAD), NODE_W * f, NODE_HEAD * f, 0.3, rgb(...(tint[n.kind] ?? tint.device)));
    if (n.tint) { // contorno da cor da source; o backup a tracejado, como no esquema do utilizador
      const x0 = X(n.x), x1 = X(n.x) + NODE_W * f, y0 = Y(n.y + hgt), y1 = y0 + hgt * f, c = hex(n.tint), d = n.backup ? [2, 1.2] : undefined;
      s.line(x0, y0, x1, y0, 0.6, c, d); s.line(x1, y0, x1, y1, 0.6, c, d); s.line(x1, y1, x0, y1, 0.6, c, d); s.line(x0, y1, x0, y0, 0.6, c, d);
    }
    s.text(s.fit(n.label, pt(11.5), (NODE_W - 16) * f, true), X(n.x + 8), Y(n.y + 15), pt(11.5), { bold: true });
    s.text(s.fit(nodeSubtitle(n, project, cat), pt(9), (NODE_W - 16) * f), X(n.x + 8), Y(n.y + 28), pt(9), { color: GREY });
    if (rows.art) {
      // Desenho do ecrã do LED Project: formas das peças pintadas pela cadeia de sinal e início de cada cadeia.
      const ax = n.x + 8, ay = n.y + NODE_HEAD + ART_PAD;
      for (const p of rows.art.pieces)
        s.polygon(p.points.map(([x, y]): [number, number] => [X(ax + x), Y(ay + y)]), hex(p.color, 1), 0.85, { color: rgb(0.06, 0.07, 0.08), w: 0.12 });
      for (const t of rows.art.tags) {
        s.disc(X(ax + t.x), Y(ay + t.y), t.r * 0.9 * f, hex(t.color, 1), BLACK);
        s.text(t.text, X(ax + t.x), Y(ay + t.y - t.r * 0.37), pt(7.5 * t.r / 8), { anchor: 'c', bold: true, color: WHITE });
      }
    }
    const port = (row: (typeof rows.inputs)[number], i: number, right: boolean) => {
      const y = n.y + NODE_HEAD + artBlock(rows) + i * NODE_ROW + NODE_ROW / 2, color = hex(rowColor(n, row), 0.9);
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
  const entries: [string, string][] = [...used].map((t): [string, string] => [SIGNALS[t].label, SIGNALS[t].color]);
  if (hasBackup) entries.push(['Backup / redundância', BACKUP_COLOR]);
  entries.forEach(([label, color], i) => {
    const cx = lx + 4 + (i % 3) * 66, cy = ly + TB.h - 13 - Math.floor(i / 3) * 6;
    s.line(cx, cy + 1, cx + 12, cy + 1, 0.6, hex(color, 0.9));
    s.text(label, cx + 15, cy, 7);
  });
  s.text(`${d.nodes.length} equipamentos · ${d.links.length} ligações · tracejado = tipos de sinal diferentes (precisa de conversor)`, lx + 4, ly + 4, 6.5, { color: GREY });
}

/** Folha «Diagrama de power»: a árvore Rede → quadros → circuitos, com consumos e fases. */
export function drawPowerDiagramSheet(s: Sheet, graph: PowerGraph): void {
  const x1 = graph.width, y1 = graph.height;
  const area = { x: FRAME.x0 + 8, y: TB.y + TB.h + 8, w: FRAME.x1 - FRAME.x0 - 16, h: FRAME.y1 - TB.y - TB.h - 16 };
  const f = Math.min(area.w / x1, area.h / y1, 0.36);
  const ox = area.x + (area.w - x1 * f) / 2, oy = area.y + (area.h + y1 * f) / 2;
  const X = (x: number) => ox + x * f, Y = (y: number) => oy - y * f;
  const pt = (u: number) => u * f * MM;
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const kw = (w: number) => (w >= 1000 ? `${(w / 1000).toFixed(2)} kW` : `${Math.round(w)} W`);

  // Ligações em degraus (mais limpas em CAD do que curvas). Cada uma sai de uma altura própria e tem o troço vertical escalonado
  // (`mx`), por isso duas ligações do mesmo quadro nunca partilham traço; a etiqueta fica junto ao destino.
  for (const l of graph.links) {
    const col = hex(l.color, 0.85);
    s.line(X(l.x1), Y(l.y1), X(l.mx), Y(l.y1), 0.45, col); s.line(X(l.mx), Y(l.y1), X(l.mx), Y(l.y2), 0.45, col); s.line(X(l.mx), Y(l.y2), X(l.x2), Y(l.y2), 0.45, col);
    s.disc(X(l.x1), Y(l.y1), 0.5, col);
    if (l.label && s.width(l.label, pt(9)) < (l.mx - l.x1 - 8) * f) s.text(l.label, X(l.x1 + 4), Y(l.y1 - 3), pt(9), { color: GREY });
  }
  const tint: Record<string, [number, number, number]> = { mains: [0.88, 0.89, 0.9], board: [0.8, 0.88, 0.97], circuit: [0.99, 0.91, 0.76], soca: [0.9, 0.85, 0.97], equip: [0.8, 0.9, 0.97], screen: [0.99, 0.91, 0.76] };
  for (const n of graph.nodes) {
    s.rect(X(n.x), Y(n.y + n.h), n.w * f, n.h * f, n.warn ? 0.6 : 0.3, WHITE);
    s.rect(X(n.x), Y(n.y + PHEAD), n.w * f, PHEAD * f, 0.3, rgb(...tint[n.kind]));
    s.text(s.fit(n.title, pt(11.5), (n.w - 16) * f, true), X(n.x + 8), Y(n.y + 15), pt(11.5), { bold: true });
    if (n.subtitle) s.text(s.fit(n.subtitle, pt(9), (n.w - 16) * f), X(n.x + 8), Y(n.y + 28), pt(9), { color: GREY });
    let y = PHEAD;
    n.lines.forEach((t, i) => s.text(s.fit(t, pt(9.5), (n.w - 16) * f), X(n.x + 8), Y(n.y + y + i * PROW + 13), pt(9.5)));
    y += n.lines.length * PROW;
    for (const b of n.bars ?? []) {
      const bw = n.w - 110, fr = b.limit > 0 ? Math.min(1, b.a / b.limit) : 0;
      s.text(b.label, X(n.x + 8), Y(n.y + y + 14), pt(9.5));
      s.rect(X(n.x + 30), Y(n.y + y + 15), bw * f, 10 * f, 0.2, LIGHT);
      if (fr > 0) s.polygon([[X(n.x + 30), Y(n.y + y + 15)], [X(n.x + 30 + bw * fr), Y(n.y + y + 15)], [X(n.x + 30 + bw * fr), Y(n.y + y + 5)], [X(n.x + 30), Y(n.y + y + 5)]], b.a > b.limit + 1e-9 ? rgb(0.88, 0.19, 0.19) : hex(b.color), 0.9);
      s.text(`${b.a.toFixed(1)} / ${b.limit.toFixed(0)} A`, X(n.x + n.w - 8), Y(n.y + y + 14), pt(9), { anchor: 'r' });
      y += PBAR;
    }
    (n.channels ?? []).forEach((c, i) => {
      const cy = n.y + y + i * PROW + 13;
      s.disc(X(n.x + 12), Y(cy - 3), 1.1, hex(PHASE_COLORS[c.phase - 1]));
      s.text(c.label, X(n.x + 20), Y(cy), pt(9.5), { bold: true });
      s.text(s.fit(c.circuit ?? 'livre', pt(9), (n.w - 90) * f), X(n.x + n.w - 8), Y(cy), pt(9), { anchor: 'r', color: c.circuit ? BLACK : GREY });
    });
    if (n.art) {
      // Ecrã construído: cada cabinet com o seu contorno, pintado pelo circuito CE a que pertence, e o início de cada circuito marcado.
      const ax = n.x + 8, ay = n.y + y + PART_PAD;
      for (const p of n.art.pieces)
        s.polygon(p.points.map(([px, py]): [number, number] => [X(ax + px), Y(ay + py)]), hex(p.color, 1), 0.85, { color: rgb(0.06, 0.07, 0.08), w: 0.12 });
      for (const t of n.art.tags) {
        s.disc(X(ax + t.x), Y(ay + t.y), t.r * f, hex(t.color, 1), BLACK);
        s.text(t.text, X(ax + t.x), Y(ay + t.y - t.r * 0.37), pt(7.5 * t.r / 8), { anchor: 'c', bold: true, color: WHITE });
      }
      y += n.art.h + PART_PAD * 2;
    }
    (n.circuits ?? []).forEach((c, i) => {
      const cy = n.y + y + i * PROW + 13;
      s.disc(X(n.x + 12), Y(cy - 3), 1.1, hex(c.color));
      s.text(c.label, X(n.x + 20), Y(cy), pt(9.5), { bold: true });
      s.text(s.fit(c.text, pt(9), (n.w - 70) * f), X(n.x + n.w - 8), Y(cy), pt(9), { anchor: 'r' });
    });
    (n.rows ?? []).forEach((r, i) => {
      s.text(s.fit(r.label, pt(9.5), (n.w - 100) * f), X(n.x + 8), Y(n.y + y + i * PROW + 13), pt(9.5));
      s.text(`${kw(r.watts)} · ${r.amps.toFixed(1)} A`, X(n.x + n.w - 8), Y(n.y + y + i * PROW + 13), pt(9), { anchor: 'r' });
    });
  }
  s.text(`Total ${kw(graph.totalW)} · ${graph.totalA.toFixed(1)} A`, area.x, area.y + 2, 11, { bold: true });
  graph.warnings.slice(0, 3).forEach((w, i) => s.text(s.fit(w, 8, area.w * 0.55), area.x, area.y + 8 + i * 4.2, 8, { color: rgb(0.75, 0.15, 0.15) }));
}
