// Exportações para media servers: modelo 3D da cena (OBJ com UV por superfície) e lista de projetores (CSV),
// para montar a mesma instalação no disguise, PIXERA, WATCHOUT ou outro software.
// Referencial: metros, Y para cima, +Z para a plateia (o projetor por omissão está em z > 0 a olhar para −Z).
import { wallHeightM } from './ledrows';
import type { Catalog } from './db';
import { DEG, Vec3, add, mulMV, rotYXZ } from './math';
import type { LedShapeItem, LedWallItem, Project, SurfaceItem } from './model';
import { shapeWorld } from './ledshape3d';
import type { Analysis } from './report';
import { surfaceWorld } from './surface';
import { meshBounds } from './mesh';
import { columnPieces, ledColumns } from './led';

const f = (x: number, d = 5) => (Math.abs(x) < 1e-9 ? '0' : x.toFixed(d).replace(/\.?0+$/, ''));
const safe = (s: string) => s.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'objeto';

interface ObjOut { lines: string[]; v: number; vt: number; vn: number }

/** Grelha (nu+1)×(nv+1) de pontos → quadrados com UV 0..1 de toda a superfície. */
function grid(o: ObjOut, nu: number, nv: number, at: (u: number, v: number) => { p: Vec3; n?: Vec3 }): void {
  const v0 = o.v, t0 = o.vt, n0 = o.vn;
  let hasN = true;
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const s = at(i / nu, j / nv);
      o.lines.push(`v ${f(s.p[0])} ${f(s.p[1])} ${f(s.p[2])}`, `vt ${f(i / nu, 6)} ${f(j / nv, 6)}`);
      if (s.n) o.lines.push(`vn ${f(s.n[0], 6)} ${f(s.n[1], 6)} ${f(s.n[2], 6)}`); else hasN = false;
    }
  const N = (nu + 1) * (nv + 1);
  o.v += N; o.vt += N; if (hasN) o.vn += N;
  const k = (i: number, j: number) => j * (nu + 1) + i;
  const ref = (q: number) => hasN ? `${v0 + q}/${t0 + q}/${n0 + q}` : `${v0 + q}/${t0 + q}`;
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) o.lines.push(`f ${ref(k(i, j))} ${ref(k(i + 1, j))} ${ref(k(i + 1, j + 1))} ${ref(k(i, j + 1))}`);
}

function surfaceObj(o: ObjOut, s: SurfaceItem): void {
  o.lines.push(`o ${safe(s.name)}`);
  if (s.shape === 'mesh' && s.mesh) {
    // Malha importada: UV planar de frente pela caixa envolvente (o conteúdo cobre o modelo inteiro).
    const m = s.mesh, b = meshBounds(m), k = s.scale ?? 1, R = rotYXZ(s.rot[0], s.rot[1], s.rot[2]);
    const sx = b.max[0] - b.min[0] || 1, sy = b.max[1] - b.min[1] || 1;
    const v0 = o.v, t0 = o.vt, n = m.v.length / 3;
    for (let i = 0; i < n; i++) {
      const l: Vec3 = [m.v[i * 3] * k, m.v[i * 3 + 1] * k, m.v[i * 3 + 2] * k];
      const p = add(s.pos, mulMV(R, l));
      o.lines.push(`v ${f(p[0])} ${f(p[1])} ${f(p[2])}`, `vt ${f((m.v[i * 3] - b.min[0]) / sx, 6)} ${f((m.v[i * 3 + 1] - b.min[1]) / sy, 6)}`);
    }
    for (let i = 0; i < m.f.length; i += 3) o.lines.push(`f ${[0, 1, 2].map((d) => `${v0 + m.f[i + d]}/${t0 + m.f[i + d]}`).join(' ')}`);
    o.v += n; o.vt += n;
    return;
  }
  const [nu, nv] = s.shape === 'plane' ? [1, 1] : s.shape === 'cylinder' ? [Math.max(8, Math.ceil(s.arcDeg / 3)), 1] : [64, 24];
  grid(o, nu, nv, (u, v) => surfaceWorld(s, u, v));
}

/** Ledwall: um quadrado por coluna (segue a curvatura), UV = posição no canvas do ledwall. */
function ledObj(o: ObjOut, w: LedWallItem, cat: Catalog): void {
  const panel = cat.led(w.panel);
  if (!panel) return;
  const cols = Math.max(1, Math.round(w.cols)), rows = Math.max(1, Math.round(w.rows));
  const pw = panel.panel.w / 1000, H = wallHeightM(w, cat);
  const frames = ledColumns({ ...w, cols }, panel), R = rotYXZ(w.rot[0], w.rot[1], w.rot[2]);
  // Arestas das colunas no referencial do ledwall.
  const pcs = frames.flatMap((fr) => columnPieces(fr, pw)), n = pcs.length;
  const edge = (i: number): Vec3 => {
    const pc = pcs[Math.min(i, n - 1)], sign = i < n ? -1 : 1, a = -pc.yawDeg * DEG;
    return [pc.x + (sign * pc.w / 2) * Math.cos(a), 0, pc.z + (sign * pc.w / 2) * Math.sin(a)];
  };
  const nrm = (i: number): Vec3 => { const a = -pcs[Math.min(i, n - 1)].yawDeg * DEG; return mulMV(R, [-Math.sin(a), 0, Math.cos(a)]); };
  o.lines.push(`o ${safe(w.name)}`);
  grid(o, n, 1, (u, v) => {
    const i = Math.round(u * n), e = edge(i);
    return { p: add(w.pos, mulMV(R, [e[0], (v - 0.5) * H, e[2]])), n: nrm(i) };
  });
}

/** Forma LED: cada peça é uma face (em leque), com UV = posição no invólucro da forma. */
function shapeObj(o: ObjOut, item: LedShapeItem, project: Project, cat: Catalog): void {
  const polys = shapeWorld(project, cat, item);
  if (!polys.length) return;
  const R = rotYXZ(item.rot[0], item.rot[1], item.rot[2]), n = mulMV(R, [0, 0, 1]);
  const loc = polys.map((poly) => poly.map((q) => [q[0] - item.pos[0], q[1] - item.pos[1]] as [number, number]));
  const xs = loc.flat().map((q) => q[0]), ys = loc.flat().map((q) => q[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  o.lines.push(`o ${safe(item.name)}`);
  polys.forEach((poly, k) => {
    const v0 = o.v, t0 = o.vt, n0 = o.vn;
    poly.forEach((q, i) => {
      const [lx, ly] = loc[k][i];
      o.lines.push(`v ${f(q[0])} ${f(q[1])} ${f(q[2])}`, `vt ${f((lx - x0) / ((x1 - x0) || 1), 6)} ${f((ly - y0) / ((y1 - y0) || 1), 6)}`, `vn ${f(n[0], 6)} ${f(n[1], 6)} ${f(n[2], 6)}`);
    });
    o.v += poly.length; o.vt += poly.length; o.vn += poly.length;
    for (let i = 1; i < poly.length - 1; i++) o.lines.push(`f ${v0}/${t0}/${n0} ${v0 + i}/${t0 + i}/${n0 + i} ${v0 + i + 1}/${t0 + i + 1}/${n0 + i + 1}`);
  });
}

export function sceneObj(project: Project, cat: Catalog): string {
  const o: ObjOut = {
    lines: [`# Smart Sim Tool — ${project.meta.name}`, '# Unidades: metros · Y para cima · +Z para a plateia', '# Cada superfície, ledwall e forma LED é um objeto com UV 0..1 (o conteúdo cobre o objeto inteiro).'],
    v: 1, vt: 1, vn: 1,
  };
  for (const it of project.items) {
    if (it.type === 'surface') surfaceObj(o, it);
    else if (it.type === 'ledwall') ledObj(o, it, cat);
    else if (it.type === 'ledshape') shapeObj(o, it, project, cat);
  }
  return o.lines.join('\n') + '\n';
}

/** Lista de projetores com posição, rotação, ótica e imagem na superfície (separador «,», decimais com ponto). */
export function projectorsCsv(project: Project, cat: Catalog, a: Analysis): string {
  const head = ['Nome', 'Marca', 'Modelo', 'Lente', 'Res_X', 'Res_Y', 'Lumens', 'Throw_ratio', 'Shift_H_%', 'Shift_V_%', 'Shift_unidade',
    'X_m', 'Y_m', 'Z_m', 'Yaw_graus', 'Pitch_graus', 'Roll_graus', 'Alvo_X_m', 'Alvo_Y_m', 'Alvo_Z_m', 'Distancia_m', 'Imagem_L_m', 'Imagem_A_m',
    'Lux_medio', 'Pixel_mm', 'Ligado'];
  const q = (s: string) => (/[,"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const rows = project.items.filter((i) => i.type === 'projector').map((p) => {
    if (p.type !== 'projector') return '';
    const r = a.projectors.find((x) => x.id === p.id), m = cat.projector(p.model), l = cat.lens(p.lens);
    const hit = r?.centerHit?.p;
    return [q(p.name), q(m?.brand ?? ''), q(m?.model ?? p.model), q(l?.model ?? ''), m?.res[0] ?? '', m?.res[1] ?? '', r?.lumens ?? '', f(r?.tr ?? 0, 4),
      f(p.shiftH, 2), f(p.shiftV, 2), m && cat.shiftUnit(m) === 'half' ? 'meia_imagem' : 'imagem_inteira',
      f(p.pos[0], 4), f(p.pos[1], 4), f(p.pos[2], 4), f(p.rot[0], 3), f(p.rot[1], 3), f(p.rot[2], 3),
      hit ? f(hit[0], 4) : '', hit ? f(hit[1], 4) : '', hit ? f(hit[2], 4) : '', r?.throwDistance != null ? f(r.throwDistance, 3) : '',
      r?.imageWidth != null ? f(r.imageWidth, 3) : '', r?.imageHeight != null ? f(r.imageHeight, 3) : '', r ? Math.round(r.luxAvg) : '',
      r?.pixelMm ? f(r.pixelMm.avg, 2) : '', p.on ? 1 : 0].join(',');
  });
  return [head.join(','), ...rows].join('\r\n') + '\r\n';
}
