// Folha de estrutura de um ledwall: vista de lado e de frente com pontos / stacks, números, veredicto e material.
import type { Catalog } from '../core/db';
import type { LedWallItem, Project } from '../core/model';
import { RIG_NOTE, RigResult, VERDICT_LABEL, rigOf } from '../core/rigging';
import { rowEdgesM } from '../core/ledrows';
import { SPIDER } from '../core/traulux';
import { OX, OX_BASE_H } from '../core/prolightsox';
import { PILLAR, pillarLayout } from '../core/pillars';
import { curveExtent, deckBelow } from '../core/ledsupport';
import { columnPieces, ledColumns } from '../core/led';
import { trussType } from '../core/truss';
import { BLACK, FRAME, GREY, LIGHT, Sheet, TB, hex, num } from './sheet';
import { rgb } from 'pdf-lib';

const RED = rgb(0.75, 0.1, 0.1), GREEN = rgb(0.1, 0.5, 0.25), AMBER = rgb(0.7, 0.45, 0.05);

export function drawRigSheet(s: Sheet, project: Project, cat: Catalog, r: RigResult): void {
  const w = project.items.find((i): i is LedWallItem => i.type === 'ledwall' && i.id === r.id)!;
  const panel = cat.led(w.panel)!;
  const rig = rigOf(w);
  const cols = Math.round(w.cols), rows = Math.round(w.rows);
  // Linhas mistas: fronteiras reais das linhas (de baixo para cima).
  const edges = rowEdgesM(w, cat);
  const pw = panel.panel.w / 1000, W = cols * pw, H = edges[edges.length - 1];
  const flown = r.mode === 'flown', spider = r.system === 'spider', ox = r.system === 'ox', pillars = r.system === 'pillars', deck = r.system === 'deck';
  const PL = pillars ? pillarLayout(w, panel, rig, edges) : null;
  // Vista de cima (ledwall curvo ou com pilares): reserva uma faixa por baixo dos desenhos.
  const withPlan = pillars || curveExtent(w, panel).sagM > 0.01;
  const planH = withPlan ? 46 : 0;

  // Desenhos à esquerda (frente) e ao meio (lado), na mesma escala.
  const ay = TB.y + TB.h + 14 + planH, ah = FRAME.y1 - ay - 16;
  const extraUp = flown ? 1.8 : spider || ox ? Math.max(0.3, r.towerTop - H) : 0.3;
  const extraBack = flown ? 0.6 : spider ? SPIDER.legLen + 0.4 : ox ? OX.cjbLen + 0.4 : pillars ? rig.armM + 0.9 : deck ? 1.3 : rig.baseM + rig.stackM + 0.4;
  const k = Math.min(200 / (W + 1), ah / (H + extraUp + 0.5), 110 / (extraBack + 0.6));
  const gy = ay + (flown ? 8 : 22); // chão / base
  const fx = FRAME.x0 + 10, fw = W * k;
  s.text('VISTA DE FRENTE', fx, FRAME.y1 - 8, 7.5, { bold: true });
  // Painéis.
  const wy = flown ? gy + 0.4 * k : spider ? gy + SPIDER.baseH * k : ox ? gy + OX_BASE_H * k : gy;
  for (let c = 0; c < cols; c++) for (let j = 0; j < rows; j++) s.rect(fx + c * pw * k, wy + edges[j] * k, pw * k, (edges[j + 1] - edges[j]) * k, 0.1, LIGHT);
  s.rect(fx, wy, fw, H * k, 0.35);
  s.text(`${num(W, 2)} m · ${cols} painéis`, fx + fw / 2, flown ? wy - 5 : gy - 17, 6.5, { anchor: 'c' });
  s.text(`${num(H, 2)} m`, fx - 2, wy + (H * k) / 2, 6.5, { anchor: 'r' });
  if (flown) {
    const per = Math.max(1, Math.round(rig.barM / pw)), bars = Math.ceil(cols / per);
    const top = wy + H * k;
    for (let b = 0; b < bars; b++) {
      const c0 = b * per, c1 = Math.min(cols, c0 + per), cx = fx + ((c0 + c1) / 2) * pw * k;
      s.rect(fx + c0 * pw * k + 0.5, top, (c1 - c0) * pw * k - 1, 1.6, 0.2, hex('#9aa1ab'));
      s.line(cx, top + 1.6, cx, top + 1.3 * k, 0.3);
      s.text(`${b + 1}`, cx, top + 1.3 * k + 1.5, 6, { anchor: 'c', bold: true });
    }
    s.text(`${bars} pontos · ${num(r.pointKg, 1)} kg cada`, fx + fw / 2, top + 1.3 * k + 6, 6.5, { anchor: 'c', color: GREY });
    if (r.trussName) { s.line(fx - 3, top + 1.3 * k, fx + fw + 3, top + 1.3 * k, 1.2, GREY); s.text(r.trussName, fx + fw + 4, top + 1.3 * k - 1, 6.5); }
  } else if (ox) {
    s.line(fx - 4, gy, fx + fw + 4, gy, 0.3, GREY);
    s.rect(fx, gy + OX.footH * k, fw, OX.barH * k, 0.2, hex('#24272c'));
    r.supports.forEach((j, i) => {
      const x = fx + j * pw * k;
      s.line(x, gy - 1, x, gy - 4, 0.6, hex('#8a7a2a'));
      s.text(`A${i + 1}`, x, gy - 6.5, 5.5, { anchor: 'c', bold: true });
    });
    s.text(`Prolights: ${r.bases} ground bars OXHGB · ${r.stacks} apoios OXCJB + ${r.frames.map((f) => `OXBS${f}`).join(' + ')} (a ${num(r.spanM, 2)} m)`, fx + fw / 2, gy - 11.5, 6.5, { anchor: 'c', color: GREY });
  } else if (spider) {
    s.line(fx - 4, gy, fx + fw + 4, gy, 0.3, GREY);
    s.rect(fx, gy, fw, SPIDER.baseH * k, 0.2, hex('#3a3f47'));
    r.supports.forEach((c, i) => {
      const x = fx + (c + 0.5) * pw * k;
      s.line(x, gy - 1, x, gy - 4, 0.6, hex('#8a7a2a'));
      s.text(`S${i + 1}`, x, gy - 6.5, 5.5, { anchor: 'c', bold: true });
    });
    s.text(`Traulux Spider: ${r.stacks} stacks (pé + torre + pesos) a ${num(r.spanM, 2)} m · ${r.modules} módulo(s) de 1040 mm`, fx + fw / 2, gy - 11.5, 6.5, { anchor: 'c', color: GREY });
  } else if (pillars && PL) {
    s.line(fx - 4, gy, fx + fw + 4, gy, 0.3, GREY);
    const tw0 = trussType(PL.truss).size * k;
    PL.cols.forEach((c, i) => {
      const x = fx + (c + 0.5) * pw * k;
      s.rect(x - tw0 / 2, gy, tw0, Math.min(PL.heightM * k, ah), 0.2, hex('#b9c0c9'));
      s.text(`P${i + 1}`, x, gy - 6.5, 5.5, { anchor: 'c', bold: true });
    });
    if (PL.bumperM > 0) s.line(fx, gy + 0.6, fx + fw, gy + 0.6, 1, hex('#6b7280'));
    s.text(`${r.stacks} pilares de truss ${trussType(PL.truss).brand} ${trussType(PL.truss).model} de ${num(PL.heightM, 2)} m · a ${num(r.spanM, 2)} m${PL.bumperM > 0 ? ' · bumper no chão' : ''}`, fx + fw / 2, gy - 11.5, 6.5, { anchor: 'c', color: GREY });
  } else if (deck) {
    s.line(fx - 4, gy, fx + fw + 4, gy, 0.3, GREY);
    for (let i = 0; i < r.stacks; i++) {
      const x = fx + (W * i * k) / Math.max(1, r.stacks - 1);
      s.line(x, gy, x, gy + H * k * 0.8, 0.8, hex('#6b7280'));
      s.text(`E${i + 1}`, x, gy - 6.5, 5.5, { anchor: 'c', bold: true });
    }
    s.text(`${r.stacks} escoras Ø50 com diagonal ao tampo do estrado · a ${num(r.spanM, 2)} m`, fx + fw / 2, gy - 11.5, 6.5, { anchor: 'c', color: GREY });
  } else {
    s.line(fx - 4, gy, fx + fw + 4, gy, 0.3, GREY);
    for (let i = 0; i < r.stacks; i++) {
      const x = fx + (W * i * k) / Math.max(1, r.stacks - 1);
      s.line(x, gy - 1, x, gy - 4, 0.6, hex('#8a7a2a'));
      s.text(`S${i + 1}`, x, gy - 6.5, 5.5, { anchor: 'c', bold: true });
    }
    s.text(`${r.stacks} stacks · troço ${num(r.spanM, 2)} m · ${r.bases} base plates de ${num(rig.baseM, 1)} m`, fx + fw / 2, gy - 11.5, 6.5, { anchor: 'c', color: GREY });
  }

  // Vista de lado (frente do ledwall à esquerda).
  const sx = fx + fw + 26, sd = (panel.panel.d / 1000) * k;
  s.text('VISTA DE LADO', sx, FRAME.y1 - 8, 7.5, { bold: true });
  s.rect(sx, wy, Math.max(0.8, sd), H * k, 0.35, LIGHT);
  if (flown) {
    s.rect(sx - 1, wy + H * k, sd + 2, 1.6, 0.2, hex('#9aa1ab'));
    s.line(sx + sd / 2, wy + H * k + 1.6, sx + sd / 2, wy + H * k + 1.3 * k, 0.3);
    if (!r.trussName) s.rect(sx + sd / 2 - 1.5, wy + H * k + 1.3 * k, 3, 4, 0.2, hex('#2b2f36'));
  } else if (ox) {
    const M = (m: number) => m * k, bk = hex('#3a3f47'), st = hex('#6b7280');
    const zc = sx + sd / 2, zF = zc + M(OX.barW / 2);
    s.line(sx - 6, gy, zF + M(OX.cjbLen) + 8, gy, 0.3, GREY);
    s.rect(zc - M(OX.barW / 2), gy + M(OX.footH), M(OX.barW), M(OX.barH), 0.2, bk);
    s.rect(zF, gy + M(OX.cjbTop - OX.cjbH), M(OX.cjbLen), M(OX.cjbH), 0.2, bk);
    for (const f of OX.cjbFeet) s.rect(zF + M(f) - 1.2, gy, 2.4, M(OX.cjbTop - OX.cjbH), 0.2, st);
    let y = gy + M(OX.cjbTop);
    const a = zF + M(OX.plate0), b = a + M(OX.bsDepth);
    for (const f of r.frames) {
      const fh = M(f === 41 ? OX.bs41 : OX.bs21);
      s.rect(a, y, Math.max(0.4, M(OX.bsTube)), fh, 0.2, bk);
      s.rect(b - M(OX.bsTube), y, Math.max(0.4, M(OX.bsTube)), fh, 0.2, bk);
      for (const ry of [0.02, ...(f === 41 ? OX.rungs41 : OX.rungs21)]) s.line(a, y + M(ry), b, y + M(ry), 0.4, bk);
      s.text(`OXBS${f}`, b + 1.5, y + fh / 2, 5.5, { color: GREY });
      y += fh;
    }
    for (let j = 0; j < rows; j++) { const yy = wy + M((edges[j] + edges[j + 1]) / 2); s.line(sx + sd, yy, a, yy, 0.6, st); }
    if (r.discs) {
      const dx = zF + M(OX.ballastAt), dy = gy + M(OX.cjbTop);
      s.rect(dx - M(0.15), dy, M(0.3), Math.max(1, M(r.discs * 0.025)), 0.2, hex('#4d5158'));
      s.text(`${r.discs} × 10 kg`, dx, dy + M(r.discs * 0.025) + 2.5, 6, { anchor: 'c' });
    }
    const dyy = gy - 4;
    s.line(zF, dyy, zF + M(OX.cjbLen), dyy, 0.15, GREY);
    s.text('OXCJB 1000', zF + M(OX.cjbLen) / 2, dyy - 3, 5.5, { anchor: 'c', color: GREY });
    s.text(`${Math.round(OX_BASE_H * 1000)}`, sx - 1, gy + M(OX_BASE_H) / 2 - 1, 5.5, { anchor: 'r', color: GREY });
    s.line(sx - 14, wy + (H * k) / 2, sx - 2, wy + (H * k) / 2, 0.5, RED);
    s.text(`${rig.hLoadKgM2} kg/m² × 1,5`, sx - 15, wy + (H * k) / 2 + 2, 6, { anchor: 'r', color: RED });
  } else if (spider) {
    const bx = sx + sd, M = (m: number) => m * k, al = hex('#9aa1ab'), st = hex('#6b7280');
    s.line(sx - 6, gy, bx + M(SPIDER.legLen) + 8, gy, 0.3, GREY);
    s.rect(sx, gy, sd, M(SPIDER.baseH), 0.2, hex('#3a3f47'));
    // Pé traseiro (tubo Ø50) e pé nivelador.
    s.rect(bx, gy + M(SPIDER.legY - SPIDER.tube / 2), M(SPIDER.legLen), Math.max(0.4, M(SPIDER.tube)), 0.2, al);
    s.rect(bx + M(SPIDER.footAt) - 1.2, gy, 2.4, Math.max(0.5, M(SPIDER.legY - SPIDER.tube / 2)), 0.2, st);
    // Torre em escada.
    const t0 = gy + M(SPIDER.towerY), t1 = gy + M(r.towerTop);
    for (const z of [SPIDER.front, SPIDER.rear]) s.rect(bx + M(z - SPIDER.tube / 2), t0, Math.max(0.4, M(SPIDER.tube)), t1 - t0, 0.2, al);
    for (let m = 0; m < r.modules; m++) {
      const y0 = t0 + M(m * SPIDER.module);
      s.line(bx + M(SPIDER.front) - 1.5, y0, bx + M(SPIDER.rear) + 1.5, y0, 0.25, st);
      for (const ry of SPIDER.rungs) s.line(bx + M(SPIDER.front), y0 + M(ry), bx + M(SPIDER.rear), y0 + M(ry), 0.5, al);
    }
    // Braços: um por linha.
    for (let j = 1; j <= rows; j++) { const y = wy + M(edges[j] + SPIDER.armDy); s.line(sx + sd, y, bx + M(SPIDER.front), y, 0.5, st); }
    // Cotas.
    const dy = gy - 4;
    s.line(bx, dy, bx + M(SPIDER.legLen), dy, 0.15, GREY);
    s.text('850', bx + M(SPIDER.legLen) / 2, dy - 3, 5.5, { anchor: 'c', color: GREY });
    s.text(`140 / 240 · torre ${num(r.towerTop, 2)} m`, bx + M(SPIDER.rear) + 2, t1 - 2, 5.5, { color: GREY });
    s.text(`${Math.round(SPIDER.baseH * 1000)}`, sx - 1, gy + M(SPIDER.baseH) / 2 - 1, 5.5, { anchor: 'r', color: GREY });
    const perFoot = r.stacks ? r.ballastKg / r.stacks : 0;
    if (r.discs) { const dy = gy + M(SPIDER.legY + SPIDER.tube / 2); s.rect(bx + M(SPIDER.footAt - 0.15), dy, M(0.3), Math.max(1, M(r.discs * 0.025)), 0.2, hex('#4d5158')); s.text(`${r.discs} × 10 kg`, bx + M(SPIDER.footAt), dy + M(r.discs * 0.025) + 2.5, 6, { anchor: 'c' }); }
    else if (perFoot > 0) { s.rect(bx + M(SPIDER.footAt) - 4, gy + M(SPIDER.legY + SPIDER.tube / 2), 6, 3, 0.2, hex('#c9b458')); s.text(`${num(perFoot, 0)} kg`, bx + M(SPIDER.footAt) - 1, gy + M(SPIDER.legY) + 6.5, 6, { anchor: 'c' }); }
    s.line(sx - 14, wy + (H * k) / 2, sx - 2, wy + (H * k) / 2, 0.5, RED);
    s.text(`${rig.hLoadKgM2} kg/m² × 1,5`, sx - 15, wy + (H * k) / 2 + 2, 6, { anchor: 'r', color: RED });
  } else if (pillars && PL) {
    const tt = trussType(PL.truss), M = (m: number) => m * k, ax = sx + sd + M(PL.armM);
    s.line(sx - 6, gy, ax + M(0.6), gy, 0.3, GREY);
    s.rect(ax - M(0.3), gy, M(0.6), 0.8, 0.2, hex('#3a3f47'));
    s.rect(ax - M(tt.size / 2), gy, M(tt.size), Math.min(M(PL.heightM), ah), 0.25, hex('#b9c0c9'));
    for (const ah2 of PL.armHeights) s.line(sx + sd, wy + M(ah2), ax - M(tt.size / 2), wy + M(ah2), 1, hex('#6b7280'));
    if (PL.bumperM > 0) s.rect(ax - M(0.3), gy + 0.8, M(0.6), 1.2, 0.2, hex('#6b7280'));
    if (r.discs) { s.rect(ax + M(0.1), gy + 0.8, M(0.3), Math.max(1, M(r.discs * 0.025)), 0.2, hex('#4d5158')); s.text(`${r.discs} × 10 kg`, ax + M(0.25), gy + 0.8 + M(r.discs * 0.025) + 2.5, 6, { anchor: 'c' }); }
    s.text(`${tt.brand} ${tt.model} · ${num(PL.heightM, 2)} m`, ax, gy - 4, 5.5, { anchor: 'c', color: GREY });
    s.text(`${num(PL.armM, 2)} m`, (sx + sd + ax) / 2, gy + M(PL.armHeights[0]) + 2, 5.5, { anchor: 'c', color: GREY });
    s.line(sx - 14, wy + (H * k) / 2, sx - 2, wy + (H * k) / 2, 0.5, RED);
    s.text(`${rig.hLoadKgM2} kg/m² × 1,5`, sx - 15, wy + (H * k) / 2 + 2, 6, { anchor: 'r', color: RED });
  } else if (deck) {
    const M = (m: number) => m * k, bx = sx + sd, found = deckBelow(project, w, H, panel.panel.d / 1000, 5), tubeH = H * 0.8;
    s.line(sx - 6, gy, bx + M(1.2), gy, 0.3, GREY);
    if (found) { s.rect(sx - M(0.6), gy - 1.5, M(0.6) + M(Math.min(1.2, found.rearM)), 1.5, 0.2, hex('#8a6a3a')); s.text(found.stage.name, sx - M(0.6), gy - 5, 5.5, { color: GREY }); }
    s.line(bx + M(0.04), gy, bx + M(0.04), gy + M(tubeH), 1, hex('#6b7280'));
    s.line(bx + M(0.04), gy + M(tubeH), bx + M(0.84), gy, 1, hex('#6b7280'));
    s.text('Ø50 · H × 0,8', bx + M(0.1), gy + M(tubeH) + 2, 5.5, { color: GREY });
    s.line(sx - 14, wy + (H * k) / 2, sx - 2, wy + (H * k) / 2, 0.5, RED);
    s.text(`${rig.hLoadKgM2} kg/m² × 1,5`, sx - 15, wy + (H * k) / 2 + 2, 6, { anchor: 'r', color: RED });
  } else {
    const half = (rig.baseM / 2) * k, back = sx + sd / 2 + half, end = back + rig.stackM * k;
    s.line(sx - 6, gy, end + 8, gy, 0.3, GREY);
    s.rect(sx + sd / 2 - half, gy - 0.8, rig.baseM * k, 0.8, 0.2, hex('#9aa1ab'));
    s.line(sx + sd, gy + H * k * 0.8, end, gy, 0.5, hex('#6b7280'));
    s.line(back, gy, end, gy, 0.5, hex('#6b7280'));
    if (rig.ballastKg > 0) { s.rect(end - 4, gy, 4, 3, 0.2, hex('#c9b458')); s.text(`${rig.ballastKg} kg`, end - 2, gy + 4.5, 6, { anchor: 'c' }); }
    s.text(`base ${num(rig.baseM, 1)} m + stack ${num(rig.stackM, 2)} m`, sx, gy - 5, 6.5, { color: GREY });
    // Carga horizontal a meia altura.
    s.line(sx - 14, gy + (H * k) / 2, sx - 2, gy + (H * k) / 2, 0.5, RED);
    s.text(`${rig.hLoadKgM2} kg/m² × 1,5`, sx - 15, gy + (H * k) / 2 + 2, 6, { anchor: 'r', color: RED });
  }

  // Números, veredicto e material à direita.
  const tx = FRAME.x1 - 150, tw = 146;
  let y = FRAME.y1 - 8;
  const col = r.verdict === 'ok' ? GREEN : r.verdict === 'unsafe' ? RED : AMBER;
  s.rect(tx, y - 10, tw, 10, 0.5, r.verdict === 'ok' ? rgb(0.88, 0.96, 0.9) : r.verdict === 'unsafe' ? rgb(0.99, 0.88, 0.87) : rgb(1, 0.95, 0.85));
  s.text(VERDICT_LABEL[r.verdict].toUpperCase(), tx + tw / 2, y - 7, 9, { anchor: 'c', bold: true, color: col });
  y -= 15;
  const rowsT: [string, string][] = [
    ['Montagem', flown ? `Suspensa${r.trussName ? ` na ${r.trussName}` : ' (pontos livres)'}` : spider ? 'No chão — Traulux Spider' : ox ? 'No chão — Prolights OXHGB / OXCJB / OXBS' : pillars ? 'No chão — Pilares de truss' : deck ? 'No chão — Estrado' : 'No chão (ground stack)'],
    ['Painel', `${panel.brand} ${panel.model} · ${num(panel.kg, 1)} kg`],
    ['Peso do LED', `${num(r.ledKg, 0)} kg (${num(r.columnKg, 1)} kg/coluna)`],
    ['Ferragens', `${num(r.hardwareKg, 1)} kg`],
    ...(flown ? [
      ['Pontos', `${r.points} × ${num(r.pointKg, 1)} kg (WLL ${r.pointWLL} kg)`],
      ['Motores', `${r.motors} × ${rig.motorWLL} kg · ~${num(r.motorKg, 0)} kg cada (× 1,2)`],
      ['Máx. suspensos', panel.maxHang ? `${panel.maxHang} painéis` : rig.maxHang ? `${rig.maxHang} (manual)` : 'desconhecido'],
    ] as [string, string][] : [
      ['Lastro', `${num(r.ballastKg, 0)} kg${r.discs ? ` (${r.discs} discos/pé)` : ''} · mín. ${r.ballastNeedKg} kg/${spider || ox ? 'pé' : pillars ? 'pilar' : 'stack'}`],
      ['Derrube × 1,5', `${num(r.overturnKgm, 0)} kg·m`],
      ['Estabilizador', `${num(r.restoreKgm, 0)} kg·m`],
      ['Carga por pé', `${num(r.footKg, 0)} kg · ${num(r.floorKgM2, 0)} kg/m²`],
      ['Máx. empilhados', rig.maxStack ? `${rig.maxStack} (manual)` : panel.maxStack ? `${panel.maxStack} painéis` : 'desconhecido'],
    ] as [string, string][]),
  ];
  for (const [a, b] of rowsT) {
    s.line(tx, y - 5, tx + tw, y - 5, 0.08, GREY);
    s.text(a, tx + 1, y - 3.6, 6.5, { color: GREY });
    s.text(s.fit(b, 6.5, tw - 44), tx + tw - 1, y - 3.6, 6.5, { anchor: 'r', bold: true });
    y -= 5;
  }
  y -= 4;
  for (const p of [...r.problems, ...r.warnings].slice(0, 9)) {
    const lines = wrap(s, `${r.problems.includes(p) ? 'X' : '!'} ${p}`, 6, tw);
    for (const l of lines) { s.text(l, tx, y - 3, 6, { color: r.problems.includes(p) ? RED : GREY }); y -= 3.8; }
    y -= 0.8;
  }
  y -= 3;
  s.text('MATERIAL DE ESTRUTURA', tx, y - 3, 7, { bold: true });
  y -= 7;
  for (const l of r.bom) { if (y < TB.y + TB.h + 6) break; s.text(s.fit(`${l.qty} × ${l.name}`, 6.2, tw), tx, y - 3, 6.2); y -= 4.2; }

  // Vista de cima: cabinets (seguem a curva) e, com pilares, a posição de cada um numerada e o bumper.
  if (withPlan) {
    const px0 = FRAME.x0 + 10, py0 = TB.y + TB.h + 6, pwid = 230, phei = planH - 12;
    s.text('VISTA DE CIMA', px0, py0 + phei + 6, 7.5, { bold: true });
    const fr = ledColumns({ ...w, cols }, panel), pd = panel.panel.d / 1000;
    const quad = (cx: number, cz: number, yawDeg: number, a: number, b: number): [number, number][] => {
      const t = (yawDeg * Math.PI) / 180, u = [Math.cos(t), -Math.sin(t)], n = [Math.sin(t), Math.cos(t)];
      return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [cx + u[0] * i * a / 2 + n[0] * j * b / 2, cz + u[1] * i * a / 2 + n[1] * j * b / 2]);
    };
    const cab = fr.flatMap((f) => columnPieces(f, pw)).map((q) => quad(q.x, q.z, q.yawDeg, q.w, pd));
    const pil = PL ? PL.frames.map((f) => quad(f.x, f.z, f.yawDeg, 0.3, 0.3)) : [];
    const all = [...cab, ...pil].flat();
    const xs = all.map((p) => p[0]), zs = all.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const kp = Math.min(pwid / Math.max(0.5, x1 - x0), phei / Math.max(0.3, z1 - z0), 40);
    // z para a frente (público) desenha-se para baixo.
    const P = (p: [number, number]): [number, number] => [px0 + (p[0] - x0) * kp, py0 + (z1 - p[1]) * kp - (phei - (z1 - z0) * kp) / 2 * 0];
    const poly = (q: [number, number][], lw: number, c = BLACK) => q.forEach((a, i) => { const A = P(a), B = P(q[(i + 1) % q.length]); s.line(A[0], A[1], B[0], B[1], lw, c); });
    cab.forEach((q) => poly(q, 0.25));
    if (PL) {
      PL.bumperRuns.forEach((b) => { const A = P([b.x0, b.z0]), B = P([b.x1, b.z1]); s.line(A[0], A[1], B[0], B[1], 0.9, hex('#6b7280')); });
      pil.forEach((q, i) => { poly(q, 0.6, RED); const c = P([PL.frames[i].x, PL.frames[i].z]); s.text(`P${i + 1}`, c[0], c[1] - 5, 5.5, { anchor: 'c', bold: true }); });
    }
    const e = curveExtent(w, panel);
    s.text(`corda ${num(e.chordM, 2)} m · flecha ${num(e.sagM, 2)} m · arco ${num(e.arcM, 2)} m · público em baixo`, px0 + 60, py0 + phei + 6, 6, { color: GREY });
  }

  // Legenda à esquerda do carimbo.
  const lx = FRAME.x0, ly = FRAME.y0, lw = TB.x - FRAME.x0;
  s.rect(lx, ly, lw, TB.h, 0.35);
  s.text(`ESTRUTURA — ${w.name}`, lx + 4, ly + TB.h - 6, 8.5, { bold: true });
  wrap(s, RIG_NOTE, 6.5, lw - 8).forEach((l, i) => s.text(l, lx + 4, ly + TB.h - 13 - i * 4.6, 6.5, { color: BLACK }));
  s.text(ox ? 'Prolights OXHGB / OXCJB / OXBS: medidas dos desenhos do fabricante; pesos estimados. Lastro: discos de 10 kg no suporte da casa.'
    : spider ? 'Spider: medidas dos desenhos CAD da Traulux; pesos das ferragens estimados. Derrube com a carga horizontal × 1,5.'
    : pillars ? 'Pilares de truss atrás do ledwall (um a cada coluna escolhida, com a rotação da coluna), braços Ø50 e bumper; pesos estimados. Derrube × 1,5.'
    : deck ? 'Escoras Ø50 sobre o estrado; o estrado conta como contrapeso (assumido ancorado). Derrube com a carga horizontal × 1,5.'
    : 'Fator dinâmico 1,2 nos pontos e motores; derrube com a carga horizontal × 1,5; troço máximo sem stack 2 m; lastro >= peso do LED.', lx + 4, ly + 6, 6, { color: GREY });
}

function wrap(s: Sheet, text: string, size: number, max: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const word of text.split(' ')) {
    const t = cur ? `${cur} ${word}` : word;
    if (s.fit(t, size, max) !== t && cur) { out.push(cur); cur = word; } else cur = t;
  }
  if (cur) out.push(cur);
  return out;
}
