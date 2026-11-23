// Folha de estrados: palcos em planta e alçado com cada tamanho de deck na sua cor, escadas, lista de peças e cargas.
import type { Project, StageItem } from '../core/model';
import type { Analysis } from '../core/report';
import { LEG, RAIL, STAGE_NOTE, STAIR_MODULE, STAIR_MODULE_COLOR, StageBox, carpetName, deckColor, isStage, stageBoxes, stageSize, stageWorld } from '../core/stagedex';
import { FRAME, GREY, LIGHT, Sheet, TB, drawDim, hex, int, num } from './sheet';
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

  // A lista (só quantidade, descrição e código) é estreita, à direita; o resto da folha é para o desenho.
  // O alçado fica em cima, a toda a largura (é a largura que lhe limita a escala); a planta fica por baixo, ao lado do carimbo.
  const LW = 118, listX = FRAME.x1 - LW, fullH = FRAME.y1 - FRAME.y0, frontW = listX - FRAME.x0;
  const frontH = Math.min(fullH * 0.42, Math.max(70, 48 + (Math.max(0.5, maxY) * (frontW - 40)) / Math.max(1, maxX - minX)));
  const front = { x: FRAME.x0, y: FRAME.y1 - frontH, w: frontW, h: frontH };
  const plan = { x: FRAME.x0, y: FRAME.y0, w: TB.x - 2 - FRAME.x0, h: fullH - frontH };
  // Milímetros de papel por metro, igual nas duas vistas.
  // Milímetros de papel por metro: cada vista usa a maior escala que lhe cabe (o alçado fica maior do que a planta).
  const scP = Math.min((plan.w - 40) / Math.max(1, maxX - minX), (plan.h - 44) / Math.max(1, maxZ - minZ));
  const scF = Math.min((front.w - 40) / Math.max(1, maxX - minX), (front.h - 46) / Math.max(0.5, maxY));
  const scOf = (box: { x: number }) => (box === plan ? scP : scF);
  const px = (x: number, box: { x: number; w: number }) => box.x + box.w / 2 + (x - (minX + maxX) / 2) * scOf(box);
  const planY = (z: number) => plan.y + (plan.h - 12) / 2 + 9 - (z - (minZ + maxZ) / 2) * scP;
  const groundY = front.y + 26, frontY = (y: number) => groundY + y * scF;
  const outline = (q: P2[], w = 0.2, color = DARK) => q.forEach((p, i) => { const n = q[(i + 1) % q.length]; s.line(p[0], p[1], n[0], n[1], w, color); });

  s.rect(plan.x, plan.y, plan.w, plan.h, 0.18);
  s.rect(front.x, front.y, front.w, front.h, 0.18);
  s.line(front.x + 6, groundY, front.x + front.w - 6, groundY, 0.35);
  for (let x = front.x + 8; x < front.x + front.w - 6; x += 3) s.line(x, groundY, x - 1.6, groundY - 1.6, 0.1, GREY);

  const balloon = (bx: number, by: number, t: string) => {
    s.rect(bx - 3.4, by - 3.4, 6.8, 6.8, 0.3, rgb(1, 1, 1));
    s.text(t, bx, by - 1.5, 10, { anchor: 'c', bold: true });
  };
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
    // Cotas nos dois eixos: largura por cima e profundidade à esquerda (planta); largura e altura (alçado).
    if (Math.abs(st.rot[0] % 90) < 0.5) {
      const cs = [stageWorld(st, -w / 2, H, -d / 2), stageWorld(st, w / 2, H, -d / 2), stageWorld(st, w / 2, H, d / 2), stageWorld(st, -w / 2, H, d / 2)];
      const xa = Math.min(...cs.map((p) => px(p[0], plan))), xb = Math.max(...cs.map((p) => px(p[0], plan)));
      const ya = Math.min(...cs.map((p) => planY(p[2]))), yb = Math.max(...cs.map((p) => planY(p[2])));
      drawDim(s, [xa, yb], [xb, yb], 5, num((xb - xa) / scP, 2), true);
      drawDim(s, [xa, ya], [xa, yb], 5, num((yb - ya) / scP, 2), true);
      // Escada: largura e quanto sai do palco, cotadas do lado de fora.
      const sb = boxes.filter((b) => b.kind !== 'deck' && b.cap).flatMap((b) => corners(st, b, b.y1));
      if (sb.length) {
        const sxa = Math.min(...sb.map((p) => px(p[0], plan))), sxb = Math.max(...sb.map((p) => px(p[0], plan)));
        const sya = Math.min(...sb.map((p) => planY(p[2]))), syb = Math.max(...sb.map((p) => planY(p[2])));
        drawDim(s, [sxa, sya], [sxb, sya], -5, num((sxb - sxa) / scP, 2), true);
        drawDim(s, [sxb, sya], [sxb, syb], -5, num((syb - sya) / scP, 2), true);
      }
      const fa = Math.min(...cs.map((p) => px(p[0], front))), fb = Math.max(...cs.map((p) => px(p[0], front)));
      // No alçado os palcos podem ficar uns à frente dos outros: cada um leva a sua cota de largura numa linha própria.
      drawDim(s, [fa, groundY], [fb, groundY], -(5 + 4.5 * all.findIndex((x) => x.st === st)), num((fb - fa) / scF, 2), true);
      // Altura do palco: do lado contrário ao da escada, para a cota não ficar por cima dos degraus.
      const stairX = boxes.filter((b) => b.kind !== 'deck').flatMap((b) => corners(st, b, b.y1).map((p) => px(p[0], front)));
      const onRight = stairX.length > 0 && Math.max(...stairX) > fb + 0.5;
      if (H >= 0.15) { if (onRight) drawDim(s, [fa, groundY], [fa, frontY(H)], 5, num(H, 2), true); else drawDim(s, [fb, groundY], [fb, frontY(H)], -5, num(H, 2), true); }
    }
    const c = stageWorld(st, 0, H, 0);
    // Sem nomes no desenho: cada palco leva o seu número, que é o da tabela «PALCOS» ao lado.
    const tag = String(all.findIndex((x) => x.st === st) + 1);
    balloon(px(c[0], plan), planY(c[2]), tag);

    // Alçado: todas as peças de frente, com as pernas até ao chão.
    for (const b of boxes) {
      const cx = corners(st, b, b.y1).map((p) => px(p[0], front));
      const x0 = Math.min(...cx), x1 = Math.max(...cx);
      s.rect(x0, frontY(b.y0), Math.max(0.3, x1 - x0), Math.max(0.3, (b.y1 - b.y0) * scF), 0.12, hex(colorOf(b)));
      if (b.kind !== 'module' && b.y0 > 0.01) for (const lx of [x0 + 0.07 * scF, x1 - 0.07 * scF]) s.line(lx, groundY, lx, frontY(b.y0), Math.max(0.2, LEG.d * scF), GREY);
    }
    const ex = [stageWorld(st, -w / 2, H, -d / 2), stageWorld(st, w / 2, H, -d / 2), stageWorld(st, w / 2, H, d / 2), stageWorld(st, -w / 2, H, d / 2)].map((p) => px(p[0], front));
    const fx0 = Math.min(...ex), fx1 = Math.max(...ex);
    if (Object.values(r).some(Boolean)) {
      for (const y of [RAIL.h, RAIL.h / 2]) s.line(fx0, frontY(H + y), fx1, frontY(H + y), 0.25, DARK);
      for (const x of [fx0, fx1]) s.line(x, frontY(H), x, frontY(H + RAIL.h), 0.25, DARK);
    }
    balloon((fx0 + fx1) / 2, frontY(H + (Object.values(r).some(Boolean) ? RAIL.h : 0)) + 4.5, tag);
  }
  for (const [box, n, title, sub] of [[plan, 1, 'PLANTA', 'Vista de cima · a frente (+Z) fica em baixo · traço grosso = guarda-corpos'], [front, 2, 'ALÇADO', 'Vista de frente · pés até ao chão']] as const) {
    s.circle(box.x + 7, box.y + 7, 3.6);
    s.text(String(n), box.x + 7, box.y + 5.7, 9, { anchor: 'c', bold: true });
    s.text(title, box.x + 12.5, box.y + 7.4, 9, { bold: true });
    s.text(`${sub} · escala 1:${Math.round(1000 / scOf(box))}`, box.x + 12.5, box.y + 2.6, 7.5, { color: GREY });
  }

  // ── Lista de peças com a cor de cada tamanho ────────────────────────────
  const X = listX + 2, W = LW - 4, RH = 6.4;
  s.rect(listX, TB.y + TB.h, LW, FRAME.y1 - TB.y - TB.h, 0.35);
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
      if (len > 0 && !(b.kind === 'deck' && noLegsIds.has(b)))  add(`l:${len}`, { label: `Pé StageDex Ø48 — ${len} cm`, code: '—', qty: 4, kg: (len / 100) * LEG.kgPerM, est: true });
    }
  }
  for (const { st, size } of all) if (st.carpet) add(`c:${st.carpet}`, { color: st.carpet, label: `Alcatifa ${carpetName(st.carpet)} (m²)`, code: '—', qty: Math.ceil(size.w * size.d), kg: 0 });
  for (const r of a.stages) railM += r.railM;
  if (railM) add('rail', { label: 'EasyRail — guarda-corpos (m)', code: '—', qty: Math.ceil(railM), kg: RAIL.kgPerM, est: true });
  const order = (r: Row) => (r.color ? 0 : 1);
  const list = [...rows.values()].sort((p, q) => order(p) - order(q) || q.kg - p.kg);
  type Col = [string, number, 'l' | 'r'];
  const cols: Col[] = [['Descrição', W - 48, 'l'], ['Ref. / código', 34, 'l'], ['Qtd', 14, 'r']];
  let y = FRAME.y1 - 6;
  const head = (title: string, cs: Col[]) => {
    s.text(title, X, y, 10, { bold: true });
    y -= 3;
    s.rect(X, y - RH, W, RH, 0.3, LIGHT);
    let cx = X;
    cs.forEach(([label, w, al], i) => { s.text(label, al === 'r' ? cx + w - 1 : cx + (i ? 1 : 6), y - RH + 1.9, 7.5, { bold: true, anchor: al }); cx += w; });
    y -= RH;
  };
  const line = (cs: Col[], cells: string[], color?: string, nameCol = false) => {
    s.line(X, y - RH, X + W, y - RH, 0.08, GREY);
    if (color) s.rect(X + 1, y - RH + 1.2, 4.4, 3.8, 0.1, hex(color));
    let cx = X;
    cs.forEach(([, w, al], i) => { s.text(s.fit(cells[i], 8, w - (i ? 2 : 8)), al === 'r' ? cx + w - 1 : cx + (i ? 1 : 7), y - RH + 1.9, 8, { anchor: al, bold: i === 0 || (nameCol && i === 1) }); cx += w; });
    y -= RH;
  };
  head('ESTRADOS E ESCADAS — material', cols);
  for (const r of list) line(cols, [r.label, r.code, String(r.qty)], r.color);
  void num; void int;
  y -= 13;

  const pc: Col[] = [['N.º', 13, 'l'], ['Palco', 25, 'l'], ['L × P (m)', 24, 'l'], ['Tampo', 13, 'r'], ['Pés cm', 13, 'r'], ['Escada', W - 88, 'l']];
  head('PALCOS (n.º do desenho)', pc);
  a.stages.forEach((r, i) => {
    const st = stages.find((x) => x.id === r.id);
    line(pc, [String(i + 1), `${r.name}${st?.carpet ? ` · alcatifa ${carpetName(st.carpet)}` : ''}`, `${num(r.widthM, 2)} × ${num(r.depthM, 2)}`, num(r.heightM, 2), st?.noLegs || r.legLen <= 0 ? '—' : String(Math.round(r.legLen * 100)),
      r.stair?.steps ? `${r.stair.steps} degr. × ${num(r.stair.width, 1)} m` : '—'], undefined, true);
  });
  y -= 4;
  for (const n of [...new Set([...a.stages.flatMap((r) => r.warnings.map((w) => `${r.name}: ${w}`)), STAGE_NOTE])]) {
    if (y < TB.y + TB.h + 6) break;
    let cur = '! ';
    for (const w of n.split(' ')) {
      if (s.width(cur + w, 7.5) > W - 2 && cur.length > 2) { s.text(cur, X, y, 7.5, { color: rgb(0.75, 0.1, 0.1) }); y -= 4.4; cur = '  '; }
      cur += w + ' ';
    }
    s.text(cur, X, y, 7.5, { color: rgb(0.75, 0.1, 0.1) });
    y -= 5.4;
  }
}
