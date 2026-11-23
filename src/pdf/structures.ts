// Folha de estruturas: truss em planta e alçado com cada peça na cor do seu tipo, lista de peças e cargas por perna.
import type { Project } from '../core/model';
import type { Vec3 } from '../core/math';
import type { Analysis } from '../core/report';
import { allPieces } from '../core/structure';
import { SERIES, piecePorts, trussPart } from '../core/trussparts';
import { TRUSS_NOTE, partColor, segmentColor, trussRuns, trussType, trussWorld } from '../core/truss';
import { BLACK, FRAME, GREY, LIGHT, Sheet, TB, drawDim, hex, int, num } from './sheet';
import { rgb } from 'pdf-lib';

type P2 = [number, number];
interface Shape { kind: 'bar' | 'box'; a: Vec3; b: Vec3; size: number; color: string; tick?: boolean; label?: string }

/** Peças do projeto como barras (troços e braços dos cantos) e caixas (nós e chapas), em metros. */
function shapesOf(project: Project): Shape[] {
  const out: Shape[] = [];
  for (const p of allPieces(project)) {
    if (p.type === 'truss') {
      const T = trussType(p.model);
      const runs = trussRuns(T, p.length);
      runs.forEach((run, i) => {
        const steps = p.radius ? Math.max(1, Math.ceil((run.s1 - run.s0) / 0.5)) : 1;
        for (let k = 0; k < steps; k++) {
          const s0 = run.s0 + ((run.s1 - run.s0) * k) / steps, s1 = run.s0 + ((run.s1 - run.s0) * (k + 1)) / steps;
          out.push({ kind: 'bar', a: trussWorld(p, s0).p, b: trussWorld(p, s1).p, size: T.size, color: segmentColor(run.len), tick: k === steps - 1 && i < runs.length - 1 });
        }
      });
      const leg = /:perna-(\d+)$/.exec(p.id);
      if (leg) out[out.length - 1].label = leg[1];
    } else {
      const type = trussPart(p.part), k = SERIES[type.series], color = partColor(p.part);
      if (type.id.startsWith('base')) {
        const plate = type.plate ?? k.plate;
        out.push({ kind: 'box', a: [p.pos[0] - plate / 2, p.pos[1], p.pos[2] - plate / 2], b: [p.pos[0] + plate / 2, p.pos[1] + k.baseTop, p.pos[2] + plate / 2], size: plate, color });
        continue;
      }
      for (const port of piecePorts(p)) out.push({ kind: 'bar', a: p.pos, b: port.p, size: k.outer, color });
      const h = k.outer / 2;
      out.push({ kind: 'box', a: [p.pos[0] - h, p.pos[1] - h, p.pos[2] - h], b: [p.pos[0] + h, p.pos[1] + h, p.pos[2] + h], size: k.outer, color });
    }
  }
  return out;
}

function drawView(s: Sheet, box: { x: number; y: number; w: number; h: number }, shapes: Shape[], proj: (p: Vec3) => P2, sc: number, labels: boolean): void {
  const pts = shapes.flatMap((sh) => [proj(sh.a), proj(sh.b)]);
  const minU = Math.min(...pts.map((p) => p[0])), maxU = Math.max(...pts.map((p) => p[0]));
  const minV = Math.min(...pts.map((p) => p[1])), maxV = Math.max(...pts.map((p) => p[1]));
  const ox = box.x + box.w / 2 - ((minU + maxU) / 2) * sc, oy = box.y + (box.h - 12) / 2 + 2 - ((minV + maxV) / 2) * sc;
  const at = (p: Vec3): P2 => { const q = proj(p); return [ox + q[0] * sc, oy + q[1] * sc]; };
  const square = (c: P2, half: number, color: string) => {
    s.rect(c[0] - half, c[1] - half, half * 2, half * 2, 0, hex(color));
  };
  // Caixas primeiro (chapas das bases por baixo), depois as barras por cima.
  for (const sh of shapes.filter((x) => x.kind === 'box')) {
    const a = at(sh.a), b = at(sh.b);
    const w = Math.max(0.5, Math.abs(b[0] - a[0])), h = Math.max(0.5, Math.abs(b[1] - a[1]));
    s.rect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), w, h, 0.1, hex(sh.color));
  }
  for (const sh of shapes.filter((x) => x.kind === 'bar')) {
    const a = at(sh.a), b = at(sh.b), len = Math.hypot(b[0] - a[0], b[1] - a[1]), w = Math.max(0.6, sh.size * sc);
    if (len < w * 0.5) square([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], w / 2, sh.color);
    else {
      s.line(a[0], a[1], b[0], b[1], w, hex(sh.color));
      if (sh.tick) { const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len; s.line(b[0] - nx * w / 2, b[1] - ny * w / 2, b[0] + nx * w / 2, b[1] + ny * w / 2, 0.3, rgb(1, 1, 1)); }
    }
    if (labels && sh.label) s.text(sh.label, (a[0] + b[0]) / 2 + w / 2 + 1.2, (a[1] + b[1]) / 2 + w / 2 + 0.8, 8, { bold: true });
  }
}

export function hasStructures(project: Project): boolean {
  return allPieces(project).length > 0;
}

export function drawStructuresSheet(s: Sheet, project: Project, a: Analysis): void {
  const shapes = shapesOf(project);
  const splitX = TB.x - 2, midY = FRAME.y0 + (FRAME.y1 - FRAME.y0) * 0.5;
  const plan = { x: FRAME.x0, y: midY, w: splitX - FRAME.x0, h: FRAME.y1 - midY };
  const front = { x: FRAME.x0, y: FRAME.y0, w: splitX - FRAME.x0, h: midY - FRAME.y0 };
  const planP = (p: Vec3): P2 => [p[0], -p[2]], frontP = (p: Vec3): P2 => [p[0], p[1]];
  const ext = (f: (p: Vec3) => P2, i: 0 | 1) => { const v = shapes.flatMap((sh) => [f(sh.a)[i], f(sh.b)[i]]); return Math.max(0.5, Math.max(...v) - Math.min(...v)) + 0.6; };
  // Milímetros de papel por metro: a mesma escala nas duas vistas.
  const sc = Math.min((plan.w - 16) / ext(planP, 0), (plan.h - 22) / ext(planP, 1), (front.w - 16) / ext(frontP, 0), (front.h - 22) / ext(frontP, 1));
  // Nome e medidas reais de cada estrutura, por cima dela na planta.
  {
    const us = shapes.flatMap((sh) => [planP(sh.a), planP(sh.b)]);
    const cu = (Math.min(...us.map((p) => p[0])) + Math.max(...us.map((p) => p[0]))) / 2, cv = (Math.min(...us.map((p) => p[1])) + Math.max(...us.map((p) => p[1]))) / 2;
    const ox = plan.x + plan.w / 2 - cu * sc, oy = plan.y + (plan.h - 12) / 2 + 2 - cv * sc;
    for (const st of a.structures) {
      const it = project.items.find((i) => i.id === st.id);
      if (!it) continue;
      const q = planP([it.pos[0], 0, it.pos[2] - st.dims.depth / 2]);
      // Sem nomes no desenho: o número de cada estrutura é o da tabela «ESTRUTURAS» ao lado.
      const bx = ox + q[0] * sc, by = oy + (-(it.pos[2])) * sc, tag = String(a.structures.indexOf(st) + 1);
      s.rect(bx - 3.4, by - 3.4, 6.8, 6.8, 0.3, rgb(1, 1, 1));
      s.text(tag, bx, by - 1.5, 10, { anchor: 'c', bold: true });
      // Cotas nos dois eixos da planta (largura e profundidade) e do alçado (largura e altura), com a estrutura alinhada aos eixos.
      if (Math.abs(it.rot[0] % 90) < 0.5) {
        const hw = st.dims.width / 2, hd = st.dims.depth / 2, X0 = ox + (it.pos[0] - hw) * sc, X1 = ox + (it.pos[0] + hw) * sc;
        const Yt = oy - (it.pos[2] - hd) * sc, Yb = oy - (it.pos[2] + hd) * sc;
        drawDim(s, [X0, Yt], [X1, Yt], 5, num(st.dims.width, 2));
        if (st.dims.depth >= 0.3) drawDim(s, [X0, Yb], [X0, Yt], 5, num(st.dims.depth, 2));
        const fu = shapes.flatMap((sh) => [frontP(sh.a), frontP(sh.b)]);
        const fcu = (Math.min(...fu.map((p) => p[0])) + Math.max(...fu.map((p) => p[0]))) / 2, fcv = (Math.min(...fu.map((p) => p[1])) + Math.max(...fu.map((p) => p[1]))) / 2;
        const fx = front.x + front.w / 2 - fcu * sc, fy = front.y + (front.h - 12) / 2 + 2 - fcv * sc;
        const G = fy + it.pos[1] * sc, FX0 = fx + (it.pos[0] - hw) * sc, FX1 = fx + (it.pos[0] + hw) * sc;
        drawDim(s, [FX0, G], [FX1, G], -5, num(st.dims.width, 2));
        drawDim(s, [FX1, G], [FX1, G + st.dims.height * sc], -5, num(st.dims.height, 2));
      }
    }
  }
  for (const [box, proj, n, title, sub] of [[plan, planP, 1, 'PLANTA', 'Vista de cima · a frente (+Z) fica em baixo · os números são as pernas'], [front, frontP, 2, 'ALÇADO', 'Vista de frente']] as const) {
    s.rect(box.x, box.y, box.w, box.h, 0.18);
    drawView(s, box, shapes, proj, sc, n === 1);
    s.circle(box.x + 7, box.y + 7, 3.6);
    s.text(String(n), box.x + 7, box.y + 5.7, 9, { anchor: 'c', bold: true });
    s.text(title, box.x + 12.5, box.y + 7.4, 9, { bold: true });
    s.text(`${sub} · escala 1:${Math.round(1000 / sc)}`, box.x + 12.5, box.y + 2.6, 7.5, { color: GREY });
  }

  // ── Lista de peças, com a cor de cada tipo ──────────────────────────────
  const X = TB.x + 2, W = FRAME.x1 - X - 2, H = 6.4;
  s.rect(TB.x - 2, TB.y + TB.h, FRAME.x1 - TB.x + 2, FRAME.y1 - TB.y - TB.h, 0.35);
  interface Row { color?: string; label: string; code: string; qty: number; kg: number; est?: boolean }
  const rows = new Map<string, Row>();
  const add = (key: string, r: Row) => { const e = rows.get(key); if (e) e.qty += r.qty; else rows.set(key, r); };
  for (const p of allPieces(project)) {
    if (p.type === 'truss') {
      const T = trussType(p.model);
      for (const run of trussRuns(T, p.length))
        add(`${T.id}:${run.len}`, { color: segmentColor(run.len), label: `${T.brand} ${T.model} — troço de ${num(run.len, 2)} m`, code: T.brand === 'Prolyte' ? `${T.model}-L${String(Math.round(run.len * 100)).padStart(3, '0')}` : '—', qty: 1, kg: run.len * T.kgPerM });
    } else {
      const r = a.trussParts.find((x) => x.id === p.id);
      add(`${p.part}:${r?.label ?? ''}`, { color: partColor(p.part), label: r?.label ?? trussPart(p.part).id, code: r?.code ?? '—', qty: 1, kg: r?.kg ?? 0, est: r?.est });
    }
  }
  // Troços primeiro (maiores em cima), depois cantos e bases.
  const list = [...rows.entries()].sort(([ka, p], [kb, q]) => Number(/troço/.test(q.label)) - Number(/troço/.test(p.label)) || q.kg - p.kg || ka.localeCompare(kb)).map(([, r]) => r);
  const small = a.bom.filter((b) => b.kind === 'Truss' && /CCS6|Attachment/.test(b.model));
  const cols: [string, number, 'l' | 'r'][] = [['Peça', W - 88, 'l'], ['Código', 34, 'l'], ['Qtd', 13, 'r'], ['kg un.', 19, 'r'], ['kg total', 22, 'r']];
  let y = FRAME.y1 - 6;
  const head = (title: string, cs: [string, number, 'l' | 'r'][]) => {
    s.text(title, X, y, 10, { bold: true });
    y -= 3;
    s.rect(X, y - H, W, H, 0.3, LIGHT);
    let cx = X;
    cs.forEach(([label, w, al], i) => { s.text(label, al === 'r' ? cx + w - 1 : cx + (i ? 1 : 6), y - H + 1.9, 7.5, { bold: true, anchor: al }); cx += w; });
    y -= H;
  };
  const line = (cs: [string, number, 'l' | 'r'][], cells: string[], color?: string) => {
    s.line(X, y - H, X + W, y - H, 0.08, GREY);
    if (color) s.rect(X + 1, y - H + 1.2, 4.4, 3.8, 0.1, hex(color));
    let cx = X;
    cs.forEach(([, w, al], i) => { s.text(s.fit(cells[i], 8, w - (i ? 2 : 8)), al === 'r' ? cx + w - 1 : cx + (i ? 1 : 7), y - H + 1.9, 8, { anchor: al, bold: i === 0 }); cx += w; });
    y -= H;
  };
  head('LISTA DE PEÇAS — TRUSS (a cor é a da peça nas vistas e no 3D)', cols);
  let total = 0;
  for (const r of list) { total += r.kg * r.qty; line(cols, [r.label, r.code, String(r.qty), `${r.est ? '~ ' : ''}${num(r.kg, 1)}`, num(r.kg * r.qty, 1)], r.color); }
  for (const b of small) line(cols, [b.model, '', String(b.qty), '', '']);
  s.text(`Peso do material de truss: ${num(total, 1)} kg${list.some((r) => r.est) ? ' (~ = peso estimado, por confirmar)' : ''}`, X, y - 5, 8.5, { bold: true });
  y -= 13;

  // ── Estruturas montadas: medidas e cargas ───────────────────────────────
  if (a.structures.length) {
    const sc2: [string, number, 'l' | 'r'][] = [['N.º', 13, 'l'], ['Estrutura', 22, 'l'], ['L × P × A (m)', 38, 'l'], ['Livre m', 15, 'r'], ['Próprio kg', 21, 'r'], ['Carga kg', 18, 'r'], ['Total kg', 17, 'r'], ['Por perna (kg)', W - 144, 'r']];
    head('ESTRUTURAS (o número é o do desenho)', sc2);
    a.structures.forEach((st, i) =>
      line(sc2, [String(i + 1), st.name, `${num(st.dims.width, 2)} × ${num(st.dims.depth, 2)} × ${num(st.dims.height, 2)}`, num(st.dims.clearHeight, 2), int(st.selfKg), int(st.loadKg), int(st.totalKg), st.legKg.map((k) => int(k)).join(' / ')]));
    y -= 4;
  }
  const notes = [...new Set([...a.structures.flatMap((st) => st.warnings), 'Carga por perna: distribuição simples pelos apoios, não é cálculo estrutural.', TRUSS_NOTE])];
  for (const n of notes) {
    if (y < TB.y + TB.h + 6) break;
    // Parte o aviso em linhas que caibam na coluna.
    const words = n.split(' ');
    let cur = '! ';
    for (const w of words) {
      if (s.width(cur + w, 7.5) > W - 2 && cur.length > 2) { s.text(cur, X, y, 7.5, { color: rgb(0.75, 0.1, 0.1) }); y -= 4.4; cur = '  '; }
      cur += w + ' ';
    }
    s.text(cur, X, y, 7.5, { color: rgb(0.75, 0.1, 0.1) });
    y -= 5.4;
  }
  void BLACK;
}
