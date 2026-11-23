// Folha de estrados: palcos em planta e alçado com cada tamanho de deck na sua cor, escadas, lista de peças e cargas.
import type { Project, StageItem } from '../core/model';
import type { Analysis } from '../core/report';
import { LEG, RAIL, STAGE_NOTE, STAIR_MODULE, STAIR_MODULE_COLOR, StageBox, carpetName, deckColor, isStage, stageBoxes, stageSize, stageWorld } from '../core/stagedex';
import { FRAME, GREY, LIGHT, Sheet, TB, hex, int, num } from './sheet';
import { rgb } from 'pdf-lib';

type P2 = [number, number];
const colorOf = (b: StageBox): string => (b.kind === 'module' ? STAIR_MODULE_COLOR : deckColor(b.deck!));
const DARK = rgb(0.15, 0.17, 0.2);

export function drawStagesSheet(s: Sheet, project: Project, a: Analysis): void {
  const stages = project.items.filter(isStage);
  const all = stages.map((st) => ({ st, boxes: stageBoxes(st), size: stageSize(st), H: Math.max(0, st.pos[1]) }));
  const corners = (st: StageItem, b: StageBox, y: number) => [[b.x0, b.z0], [b.x1, b.z0], [b.x1, b.z1], [b.x0, b.z1]].map(([x, z]) => stageWorld(st, x, y, z));
  const pts = all.flatMap(({ st, boxes }) => boxes.flatMap((b) => corners(st, b, b.y1)));
  const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[2]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
  const maxY = Math.max(...all.map((x) => x.H + (Object.values(x.st.rails ?? {}).some(Boolean) ? RAIL.h : 0)), 0.5);

  const splitX = TB.x - 2, planH = (FRAME.y1 - FRAME.y0) * 0.62;
  const plan = { x: FRAME.x0, y: FRAME.y1 - planH, w: splitX - FRAME.x0, h: planH };
  const front = { x: FRAME.x0, y: FRAME.y0, w: splitX - FRAME.x0, h: FRAME.y1 - planH - FRAME.y0 };
  // Milímetros de papel por metro, igual nas duas vistas.
  const sc = Math.min((plan.w - 30) / Math.max(1, maxX - minX), (plan.h - 34) / Math.max(1, maxZ - minZ), (front.w - 30) / Math.max(1, maxX - minX), (front.h - 26) / Math.max(0.5, maxY));
  const px = (x: number, box: { x: number; w: number }) => box.x + box.w / 2 + (x - (minX + maxX) / 2) * sc;
  const planY = (z: number) => plan.y + (plan.h - 12) / 2 + 9 - (z - (minZ + maxZ) / 2) * sc;
  const groundY = front.y + 16, frontY = (y: number) => groundY + y * sc;
  const outline = (q: P2[], w = 0.2, color = DARK) => q.forEach((p, i) => { const n = q[(i + 1) % q.length]; s.line(p[0], p[1], n[0], n[1], w, color); });

  s.rect(plan.x, plan.y, plan.w, plan.h, 0.18);
  s.rect(front.x, front.y, front.w, front.h, 0.18);
  s.line(front.x + 6, groundY, front.x + front.w - 6, groundY, 0.35);
  for (let x = front.x + 8; x < front.x + front.w - 6; x += 3) s.line(x, groundY, x - 1.6, groundY - 1.6, 0.1, GREY);

  for (const { st, boxes, size, H } of all) {
    // Planta: só o piso de cada peça (tampos e o módulo de cima de cada degrau).
    for (const b of boxes.filter((x) => x.cap)) {
      const q = corners(st, b, b.y1).map((p): P2 => [px(p[0], plan), planY(p[2])]);
      s.polygon(q, hex(colorOf(b)), b.kind === 'deck' ? 0.5 : 0.75);
      outline(q);
    }
    // Guarda-corpos: traço grosso do lado onde estão.
    const r = st.rails ?? {}, w = size.w, d = size.d;
    const sides: [boolean | undefined, number, number, number, number][] = [[r.front, -w / 2, d / 2, w / 2, d / 2], [r.back, -w / 2, -d / 2, w / 2, -d / 2], [r.left, -w / 2, -d / 2, -w / 2, d / 2], [r.right, w / 2, -d / 2, w / 2, d / 2]];
    for (const [on, ax, az, bx, bz] of sides) {
      if (!on) continue;
      const p = stageWorld(st, ax, H, az), q = stageWorld(st, bx, H, bz);
      s.line(px(p[0], plan), planY(p[2]), px(q[0], plan), planY(q[2]), 0.9, DARK);
    }
    const c = stageWorld(st, 0, H, 0);
    s.text(st.name, px(c[0], plan), planY(c[2]) + 1, 8, { anchor: 'c', bold: true });
    s.text(`${num(w, 2)} × ${num(d, 2)} m · tampo a ${num(H, 2)} m${st.noLegs ? ' · sem pés' : ''}`, px(c[0], plan), planY(c[2]) - 3, 6.5, { anchor: 'c' });
    if (st.carpet) s.text(`alcatifa ${carpetName(st.carpet)}`, px(c[0], plan), planY(c[2]) - 6.4, 6, { anchor: 'c', color: GREY });
    const res = a.stages.find((x) => x.id === st.id);
    if (res?.stair?.steps) {
      const lay = res.stair, v = lay.run + 0.25, u = lay.offset;
      const at: P2 = lay.side === 'front' ? [u, d / 2 + v] : lay.side === 'back' ? [-u, -d / 2 - v] : lay.side === 'left' ? [-w / 2 - v, u] : [w / 2 + v, -u];
      const p = stageWorld(st, at[0], 0, at[1]);
      // O texto fica para lá do fim da escada: por baixo, por cima ou ao lado, conforme o lado onde ela está.
      const yaw0 = Math.abs(st.rot[0] % 360) < 1;
      s.text(`Escada: ${lay.steps} degraus × ${num(lay.width, 2)} m`, px(p[0], plan), planY(p[2]) - (lay.side === 'front' ? 2.5 : lay.side === 'back' ? -1 : 0.8), 6,
        { anchor: !yaw0 || lay.side === 'front' || lay.side === 'back' ? 'c' : lay.side === 'right' ? 'l' : 'r', color: GREY });
    }

    // Alçado: todas as peças de frente, com as pernas até ao chão.
    for (const b of boxes) {
      const cx = corners(st, b, b.y1).map((p) => px(p[0], front));
      const x0 = Math.min(...cx), x1 = Math.max(...cx);
      s.rect(x0, frontY(b.y0), Math.max(0.3, x1 - x0), Math.max(0.3, (b.y1 - b.y0) * sc), 0.12, hex(colorOf(b)));
      if (b.kind !== 'module' && b.y0 > 0.01) for (const lx of [x0 + 0.07 * sc, x1 - 0.07 * sc]) s.line(lx, groundY, lx, frontY(b.y0), Math.max(0.2, LEG.d * sc), GREY);
    }
    const ex = [stageWorld(st, -w / 2, H, -d / 2), stageWorld(st, w / 2, H, -d / 2), stageWorld(st, w / 2, H, d / 2), stageWorld(st, -w / 2, H, d / 2)].map((p) => px(p[0], front));
    const fx0 = Math.min(...ex), fx1 = Math.max(...ex);
    if (Object.values(r).some(Boolean)) {
      for (const y of [RAIL.h, RAIL.h / 2]) s.line(fx0, frontY(H + y), fx1, frontY(H + y), 0.25, DARK);
      for (const x of [fx0, fx1]) s.line(x, frontY(H), x, frontY(H + RAIL.h), 0.25, DARK);
    }
    s.text(`${st.name} · ${num(H, 2)} m`, (fx0 + fx1) / 2, frontY(H + (Object.values(r).some(Boolean) ? RAIL.h : 0)) + 1.6, 6.5, { anchor: 'c', bold: true });
  }
  for (const [box, n, title, sub] of [[plan, 1, 'PLANTA', 'Vista de cima · a frente (+Z) fica em baixo · traço grosso = guarda-corpos'], [front, 2, 'ALÇADO', 'Vista de frente']] as const) {
    s.circle(box.x + 7, box.y + 7, 3.6);
    s.text(String(n), box.x + 7, box.y + 5.7, 9, { anchor: 'c', bold: true });
    s.text(title, box.x + 12.5, box.y + 7.4, 9, { bold: true });
    s.text(`${sub} · escala 1:${Math.round(1000 / sc)}`, box.x + 12.5, box.y + 3, 6.5, { color: GREY });
  }

  // ── Lista de peças com a cor de cada tamanho ────────────────────────────
  const X = TB.x + 2, W = FRAME.x1 - X - 2, RH = 4.6;
  s.rect(TB.x - 2, TB.y + TB.h, FRAME.x1 - TB.x + 2, FRAME.y1 - TB.y - TB.h, 0.35);
  interface Row { color?: string; label: string; code: string; qty: number; kg: number; est?: boolean }
  const rows = new Map<string, Row>();
  const add = (key: string, r: Row) => { const e = rows.get(key); if (e) e.qty += r.qty; else rows.set(key, r); };
  let railM = 0;
  // Decks de palcos sem pés não levam pernas (as caixas ficam assentes no chão, mas confirma-se pelo palco).
  const noLegsIds = new Set<StageBox>(all.filter((x) => x.st.noLegs).flatMap((x) => x.boxes.filter((b) => b.kind === 'deck')));
  for (const { boxes } of all) for (const b of boxes) {
    if (b.kind === 'module') {
      const cm = (x: number) => Math.round(x * 100), depth = Math.min(b.x1 - b.x0, b.z1 - b.z0);
      add(`m:${cm(depth)}`, { color: STAIR_MODULE_COLOR, label: `Módulo de escada ${cm(STAIR_MODULE.w)} × ${cm(b.y1 - b.y0)} × ${cm(depth)} cm`, code: '—', qty: 1, kg: STAIR_MODULE.kg, est: true });
    } else {
      const dk = b.deck!;
      add(`d:${dk.id}`, { color: deckColor(dk), label: `StageDex ${dk.line} ${num(dk.w, 1)} × ${num(dk.d, 1)} m`, code: dk.code || '—', qty: 1, kg: dk.kg, est: !dk.official });
      const len = Math.round(b.y0 * 100);
      if (len > 0 && !(b.kind === 'deck' && noLegsIds.has(b)))  add(`l:${len}`, { label: `Perna StageDex Ø48 — ${len} cm`, code: '—', qty: 4, kg: (len / 100) * LEG.kgPerM, est: true });
    }
  }
  for (const { st, size } of all) if (st.carpet) add(`c:${st.carpet}`, { color: st.carpet, label: `Alcatifa ${carpetName(st.carpet)} (m²)`, code: '—', qty: Math.ceil(size.w * size.d), kg: 0 });
  for (const r of a.stages) railM += r.railM;
  if (railM) add('rail', { label: 'EasyRail — guarda-corpos (m)', code: '—', qty: Math.ceil(railM), kg: RAIL.kgPerM, est: true });
  const order = (r: Row) => (r.color ? 0 : 1);
  const list = [...rows.values()].sort((p, q) => order(p) - order(q) || q.kg - p.kg);
  type Col = [string, number, 'l' | 'r'];
  const cols: Col[] = [['Peça', W - 84, 'l'], ['Código', 34, 'l'], ['Qtd', 12, 'r'], ['kg un.', 18, 'r'], ['kg total', 20, 'r']];
  let y = FRAME.y1 - 6;
  const head = (title: string, cs: Col[]) => {
    s.text(title, X, y, 8, { bold: true });
    y -= 3;
    s.rect(X, y - RH, W, RH, 0.3, LIGHT);
    let cx = X;
    cs.forEach(([label, w, al], i) => { s.text(label, al === 'r' ? cx + w - 1 : cx + (i ? 1 : 6), y - RH + 1.4, 5.5, { bold: true, anchor: al }); cx += w; });
    y -= RH;
  };
  const line = (cs: Col[], cells: string[], color?: string) => {
    s.line(X, y - RH, X + W, y - RH, 0.08, GREY);
    if (color) s.rect(X + 1, y - RH + 0.9, 3.4, 2.8, 0.1, hex(color));
    let cx = X;
    cs.forEach(([, w, al], i) => { s.text(s.fit(cells[i], 6, w - (i ? 2 : 7)), al === 'r' ? cx + w - 1 : cx + (i ? 1 : 6), y - RH + 1.4, 6, { anchor: al, bold: i === 0 }); cx += w; });
    y -= RH;
  };
  head('LISTA DE PEÇAS — ESTRADOS (a cor é a do tamanho nas vistas)', cols);
  let total = 0;
  for (const r of list) { total += r.kg * r.qty; line(cols, [r.label, r.code, String(r.qty), `${r.est ? '~ ' : ''}${num(r.kg, 1)}`, num(r.kg * r.qty, 1)], r.color); }
  s.text(`Peso do material: ${num(total, 1)} kg (~ = peso estimado, por confirmar)`, X, y - 4, 6.5, { bold: true });
  y -= 11;

  const pc: Col[] = [['Palco', 26, 'l'], ['L × P (m)', 24, 'l'], ['Altura', 13, 'r'], ['m²', 12, 'r'], ['Decks', 12, 'r'], ['Pernas', 13, 'r'], ['Guarda m', 15, 'r'], ['Escada', W - 153, 'l'], ['Peso kg', 16, 'r'], ['Carga útil kg', 22, 'r']];
  head('PALCOS', pc);
  for (const r of a.stages)
    line(pc, [r.name, `${num(r.widthM, 2)} × ${num(r.depthM, 2)}`, num(r.heightM, 2), num(r.areaM2, 1), String(r.decks), String(r.legs), r.railM ? num(r.railM, 1) : '—',
      r.stair?.steps ? `${r.stair.steps} × ${num(r.stair.width, 1)} m, ${r.stair.kind === 'module' ? 'módulos' : 'estrados'}` : '—', int(r.weightKg), int(r.loadKg)]);
  y -= 4;
  for (const n of [...new Set([...a.stages.flatMap((r) => r.warnings.map((w) => `${r.name}: ${w}`)), STAGE_NOTE])]) {
    if (y < TB.y + TB.h + 6) break;
    let cur = '! ';
    for (const w of n.split(' ')) {
      if (s.width(cur + w, 6) > W - 2 && cur.length > 2) { s.text(cur, X, y, 6, { color: rgb(0.75, 0.1, 0.1) }); y -= 3.6; cur = '  '; }
      cur += w + ' ';
    }
    s.text(cur, X, y, 6, { color: rgb(0.75, 0.1, 0.1) });
    y -= 4.4;
  }
}
