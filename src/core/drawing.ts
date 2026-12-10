// Vistas ortográficas (planta, alçado, corte) como primitivas 2D em metros, para o PDF técnico.
import { rowSpecs } from './ledrows';
import { Vec3, add, mulMV, rotYXZ } from './math';
import { frameOf } from './db';
import type { Catalog } from './db';
import type { LedWallItem, Project, ProjectorItem, SurfaceItem } from './model';
import type { Analysis } from './report';
import { columnPieces, ledColumns } from './led';
import { shapeWorld } from './ledshape3d';
import { surfaceWorld } from './surface';
import { stageSize, stairLayout, stageWorld } from './stagedex';
import { chordOffsets, trussLocal, trussType, trussWorld } from './truss';
import { SERIES, trussPart } from './trussparts';
import { allPieces } from './structure';

export type ViewKind = 'plan' | 'front' | 'side' | 'iso';
export type P2 = [number, number];
export type Layer = 'surface' | 'led' | 'ledgrid' | 'projector' | 'beam' | 'image' | 'axis' | 'ground';

export type Prim =
  | { k: 'poly'; pts: P2[]; closed: boolean; layer: Layer; color?: string; fill?: boolean }
  | { k: 'text'; at: P2; s: string; color?: string; dyMm: number }
  | { k: 'dim'; a: P2; b: P2; offsetMm: number; s: string; /** Cota da caixa de um objeto: desenha-se por fora do conjunto. */ outer?: boolean };

export interface ViewDrawing {
  kind: ViewKind;
  title: string;
  prims: Prim[];
  min: P2;
  max: P2;
}

export const VIEW_TITLES: Record<ViewKind, string> = {
  plan: 'PLANTA',
  iso: 'VISTA 3D',
  front: 'ALÇADO FRONTAL',
  side: 'CORTE LATERAL',
};

/** Planta: X para a direita, público em baixo. Alçado: visto do público. Corte: visto de +X. */
export function projectPoint(view: ViewKind, p: Vec3): P2 {
  if (view === 'plan') return [p[0], -p[2]];
  if (view === 'front') return [p[0], p[1]];
  if (view === 'iso') {
    // Axonometria: vista de cima e inclinada, rodada 35° para se verem a frente e o lado direito.
    const a = (35 * Math.PI) / 180, e = (38 * Math.PI) / 180;
    const xr = p[0] * Math.cos(a) + p[2] * Math.sin(a), zr = -p[0] * Math.sin(a) + p[2] * Math.cos(a);
    return [xr, p[1] * Math.cos(e) - zr * Math.sin(e)];
  }
  return [-p[2], p[1]];
}

/** Cores dos objetos nos desenhos e na legenda: bem distintas e legíveis em papel. */
const ITEM_PALETTE = ['#1f77b4', '#d62728', '#2ca02c', '#9467bd', '#ff7f0e', '#17becf', '#8c564b', '#e377c2', '#4d7c0f', '#0f766e', '#b45309', '#7c3aed', '#be123c', '#0369a1', '#a16207', '#475569'];

/** Cor de cada objeto do projeto (pela ordem na lista; os escondidos não contam). */
export function itemColors(project: Project): Map<string, string> {
  const out = new Map<string, string>();
  let n = 0;
  for (const it of project.items) if (!it.hidden) out.set(it.id, ITEM_PALETTE[n++ % ITEM_PALETTE.length]);
  return out;
}

const fmt = (m: number): string => m.toFixed(2);

/** Invólucro convexo 2D (cadeia monótona). */
export function hull(pts: P2[]): P2[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cr = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: P2[] = [], up: P2[] = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return [...lo.slice(0, -1), ...up.slice(0, -1)];
}

function boxEdges(corner: (x: number, y: number, z: number) => Vec3, x: [number, number], y: [number, number], z: [number, number]): [Vec3, Vec3][] {
  const c = (i: number, j: number, k: number) => corner(x[i], y[j], z[k]);
  const e: [Vec3, Vec3][] = [];
  for (const [a, b] of [[0, 0], [0, 1], [1, 0], [1, 1]] as const) {
    e.push([c(0, a, b), c(1, a, b)], [c(a, 0, b), c(a, 1, b)], [c(a, b, 0), c(a, b, 1)]);
  }
  return e;
}

export function buildView(project: Project, analysis: Analysis, cat: Catalog, view: ViewKind): ViewDrawing {
  const prims: Prim[] = [];
  // Cada objeto tem a sua cor (a da legenda da folha); os nomes já não vão escritos no desenho.
  const colors = itemColors(project);
  let cur: string | undefined;
  const KEEP: Layer[] = ['beam', 'image', 'axis', 'ground', 'ledgrid'];
  const rawPush = prims.push.bind(prims);
  prims.push = (...ps: Prim[]) => rawPush(...ps.map((q) => (q.k === 'poly' && cur && !KEEP.includes(q.layer) ? { ...q, color: cur } : q)));
  const pr = (p: Vec3) => projectPoint(view, p);
  const dims = new Map<string, Prim>();
  const addDim = (a: P2, b: P2, offsetMm: number, outer = false) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 0.05) return;
    const key = [a, b].flat().map((n) => n.toFixed(2)).join(',');
    dims.set(key, { k: 'dim', a, b, offsetMm, s: fmt(length), outer });
  };
  /** Cotas da caixa envolvente de um objeto nesta vista. */
  const bboxDims = (pts: P2[], far = false) => {
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    // Cotas nos dois eixos da vista (X e Y do papel); lados com menos de 30 cm não levam cota.
    const wide = x1 - x0 >= 0.3, tall = y1 - y0 >= 0.3;
    if (view === 'plan') { if (wide) addDim([x0, y1], [x1, y1], 7, true); if (tall) addDim([x0, y0], [x0, y1], 7, true); }
    if (view === 'front') { if (wide) addDim([x0, y0], [x1, y0], -7, true); if (tall) addDim([x0, y0], [x0, y1], 7, true); }
    if (view === 'side') { if (wide) addDim([x0, y0], [x1, y0], -7, true); if (tall) addDim([x1, y0], [x1, y1], far ? -15 : -7, true); }
    return { cx: (x0 + x1) / 2, y1 };
  };
  const labels = new Map<string, Prim & { k: 'text' }>();
  /** Etiquetas no mesmo sítio (ex.: dois projetores alinhados no corte) juntam-se numa só. */
  const addLabel = (at: P2, s: string, dyMm: number, color?: string) => {
    const key = `${Math.round(at[0] * 2)},${Math.round(at[1] * 2)}`;
    const prev = labels.get(key);
    if (prev) { prev.s += ` · ${s}`; prev.color = undefined; }
    else labels.set(key, { k: 'text', at, s, dyMm, color });
  };

  for (const item of project.items) {
    cur = colors.get(item.id);
    if (item.type === 'surface') {
      const s = item as SurfaceItem;
      const line = (f: (t: number) => [number, number], n: number, closed = false) => {
        const pts: P2[] = [];
        for (let i = 0; i <= n; i++) pts.push(pr(surfaceWorld(s, ...f(i / n)).p));
        if (closed) pts.pop();
        prims.push({ k: 'poly', pts, closed, layer: 'surface' });
        return pts;
      };
      let all: P2[] = [];
      if (s.shape === 'mesh') {
        // Modelo importado: contorno (invólucro convexo) dos vértices nesta vista.
        const m = s.mesh, k = s.scale ?? 1, R = rotYXZ(s.rot[0], s.rot[1], s.rot[2]);
        if (!m) continue;
        const step = Math.max(1, Math.floor(m.v.length / 3 / 20000));
        const pts: P2[] = [];
        for (let i = 0; i < m.v.length; i += 3 * step) pts.push(pr(add(s.pos, mulMV(R, [m.v[i] * k, m.v[i + 1] * k, m.v[i + 2] * k]))));
        all = hull(pts);
        prims.push({ k: 'poly', pts: all, closed: true, layer: 'surface' });
      } else if (s.shape === 'plane') {
        all = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => pr(surfaceWorld(s, u, v).p));
        prims.push({ k: 'poly', pts: all, closed: true, layer: 'surface' });
      } else if (s.shape === 'cylinder') {
        all = [...line((t) => [t, 0], 48), ...line((t) => [t, 1], 48), ...line((t) => [0, t], 1), ...line((t) => [1, t], 1)];
      } else {
        all = line((t) => [t, 0], 64, true);
        for (const u of [0, 0.25, 0.5, 0.75]) all.push(...line((t) => [u, t], 24));
        line((t) => [t, 0.5], 64, true);
      }
      const b = bboxDims(all);
      addLabel([b.cx, b.y1], s.name, view === 'plan' ? 11 : 2);
    } else if (item.type === 'ledwall') {
      const w = item as LedWallItem;
      const panel = cat.led(w.panel);
      if (!panel) continue;
      const R = rotYXZ(w.rot[0], w.rot[1], w.rot[2]);
      const pw = panel.panel.w / 1000, pd = panel.panel.d / 1000;
      const rowList = rowSpecs(w, cat);
      const H = rowList.reduce((a, x) => a + x.h, 0);
      const all: P2[] = [];
      const pieces = ledColumns({ ...w, cols: Math.max(1, Math.round(w.cols)) }, panel).flatMap((f) => columnPieces(f, pw));
      for (const f of pieces) {
        const pw = f.w, Rc = rotYXZ(f.yawDeg, 0, 0);
        const corner = (x: number, y: number, z: number): Vec3 => add(w.pos, mulMV(R, add([f.x, 0, f.z], mulMV(Rc, [x, y, z]))));
        const face: Vec3[] = view === 'plan'
          ? [corner(-pw / 2, H / 2, 0), corner(pw / 2, H / 2, 0), corner(pw / 2, H / 2, -pd), corner(-pw / 2, H / 2, -pd)]
          : [corner(-pw / 2, -H / 2, 0), corner(pw / 2, -H / 2, 0), corner(pw / 2, H / 2, 0), corner(-pw / 2, H / 2, 0)];
        prims.push({ k: 'poly', pts: face.map(pr), closed: true, layer: 'led', fill: true });
        for (const [a, b] of boxEdges(corner, [-pw / 2, pw / 2], [-H / 2, H / 2], [-pd, 0])) {
          const pa = pr(a), pb = pr(b);
          all.push(pa, pb);
          prims.push({ k: 'poly', pts: [pa, pb], closed: false, layer: 'led' });
        }
        if (view !== 'plan')
          for (const row of rowList.slice(1)) {
            const y = -H / 2 + row.y0;
            prims.push({ k: 'poly', pts: [pr(corner(-pw / 2, y, 0)), pr(corner(pw / 2, y, 0))], closed: false, layer: 'ledgrid' });
          }
      }
      const b = bboxDims(all, true);
      addLabel([b.cx, b.y1], w.name, view === 'plan' ? 11 : 2);
    } else if (item.type === 'ledshape') {
      // Forma LED: o contorno real de cada peça (a planta vê-a de topo, como um traço).
      const all: P2[] = [];
      for (const poly of shapeWorld(project, cat, item)) {
        const pts = poly.map(pr);
        all.push(...pts);
        prims.push({ k: 'poly', pts, closed: true, layer: 'led', fill: true });
      }
      if (all.length) { const b = bboxDims(all, true); addLabel([b.cx, b.y1], item.name, view === 'plan' ? 11 : 2); }
    }
  }

  // Truss: os tubos principais (contorno do perfil ao longo do eixo), dos troços soltos e dos das estruturas.
  const trussColor = '#7a828e';
  for (const item of allPieces(project)) {
    cur = colors.get(item.id.split(':')[0]);
    const M = rotYXZ(item.rot[0], item.rot[1], item.rot[2]);
    const world = (l: Vec3): P2 => pr(add(item.pos, mulMV(M, l)));
    if (item.type === 'truss') {
      const T = trussType(item.model), N = item.radius ? 32 : 1;
      for (const [a, b] of chordOffsets(T)) {
        const pts: P2[] = [];
        for (let i = 0; i <= N; i++) {
          const l = trussLocal(item, -item.length / 2 + (item.length * i) / N);
          pts.push(world([l.p[0] - l.tan[2] * a, l.p[1] + b, l.p[2] + l.tan[0] * a]));
        }
        prims.push({ k: 'poly', pts, closed: false, layer: 'surface', color: trussColor });
      }
      // Topos do troço, para se ver onde acaba cada peça.
      for (const sEnd of [-item.length / 2, item.length / 2]) {
        const l = trussLocal(item, sEnd);
        prims.push({ k: 'poly', pts: chordOffsets(T).map(([a, b]) => world([l.p[0] - l.tan[2] * a, l.p[1] + b, l.p[2] + l.tan[0] * a])), closed: true, layer: 'surface', color: trussColor });
      }
      if (!item.id.includes(':')) addLabel(pr(trussWorld(item, 0).p), item.name, view === 'plan' ? -6 : 2);
      continue;
    }
    // Canto ou box corner: um braço do nó a cada porta. Base: a chapa no chão.
    const type = trussPart(item.part), k = SERIES[type.series], h = k.outer / 2;
    const box = (x: [number, number], y: [number, number], z: [number, number]): void => {
      for (const [a, b] of boxEdges((bx, by, bz) => add(item.pos, mulMV(M, [bx, by, bz])), x, y, z))
        prims.push({ k: 'poly', pts: [pr(a), pr(b)], closed: false, layer: 'surface', color: trussColor });
    };
    const plate = type.plate ?? k.plate;
    if (type.kind === 'base') box([-plate / 2, plate / 2], [0, 0.02], [-plate / 2, plate / 2]);
    else {
      box([-h, h], [-h, h], [-h, h]);
      for (const pt of type.ports) {
        const r = (axis: number): [number, number] => (pt.dir[axis] > 0.5 ? [h, k.reach] : pt.dir[axis] < -0.5 ? [-k.reach, -h] : [-h, h]);
        if (type.kind === 'corner' || analysis.trussParts.find((x) => x.id === item.id)?.ways !== 0) box(r(0), r(1), r(2));
      }
    }
    if (!item.id.includes(':')) addLabel(pr(item.pos), item.name, view === 'plan' ? -6 : 2);
  }
  // Uma etiqueta por estrutura, com as medidas reais por fora.
  for (const st of analysis.structures) {
    const it = project.items.find((x) => x.id === st.id);
    if (it) {
      const yw = (it.rot[0] * Math.PI) / 180, cs = Math.cos(yw), sn2 = Math.sin(yw), hw = st.dims.width / 2, hd = st.dims.depth / 2;
      const K = (x: number, y: number, z: number): P2 => pr([it.pos[0] + x * cs + z * sn2, it.pos[1] + y, it.pos[2] - x * sn2 + z * cs]);
      bboxDims([-1, 1].flatMap((sx) => [-1, 1].flatMap((sz) => [K(sx * hw, 0, sz * hd), K(sx * hw, st.dims.height, sz * hd)])));
    }
    if (it) addLabel(pr([it.pos[0], it.pos[1] + st.dims.height, it.pos[2]]), `${st.name} — ${st.dims.width.toFixed(2)} × ${st.kind === 'box4' ? `${st.dims.depth.toFixed(2)} × ` : ''}${st.dims.height.toFixed(2)} m`, view === 'plan' ? -6 : 4);
  }

  // Sala / pavilhão: contorno do chão e do teto.
  const v = project.venue;
  if (v?.on) {
    const C = (x: number, y: number, z: number): P2 => pr([v.x + x, y, v.z + z]);
    for (const y of [0, v.h])
      prims.push({ k: 'poly', pts: [C(-v.w / 2, y, -v.d / 2), C(v.w / 2, y, -v.d / 2), C(v.w / 2, y, v.d / 2), C(-v.w / 2, y, v.d / 2)], closed: true, layer: 'surface', color: '#b5bcc6' });
  }

  // Estrados: contorno de cada deck no tampo e a caixa até ao chão.
  for (const item of project.items) {
    if (item.type !== 'stage') continue;
    cur = colors.get(item.id);
    const { w, d, deck } = stageSize(item);
    const yaw = item.rot[0] * Math.PI / 180, c = Math.cos(yaw), sn = Math.sin(yaw);
    const P = (x: number, y: number, z: number): P2 => pr([item.pos[0] + x * c + z * sn, y, item.pos[2] - x * sn + z * c]);
    const H = item.pos[1];
    for (let i = 0; i < Math.max(1, Math.round(item.cols)); i++)
      for (let j = 0; j < Math.max(1, Math.round(item.rows)); j++) {
        const x0 = -w / 2 + i * deck.w, z0 = -d / 2 + j * deck.d;
        prims.push({ k: 'poly', pts: [P(x0, H, z0), P(x0 + deck.w, H, z0), P(x0 + deck.w, H, z0 + deck.d), P(x0, H, z0 + deck.d)], closed: true, layer: 'surface', color: '#8a6a45' });
      }
    for (const [x, z] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]) prims.push({ k: 'poly', pts: [P(x, 0, z), P(x, H, z)], closed: false, layer: 'surface', color: '#8a6a45' });
    for (const b of stairLayout(item)?.boxes ?? []) {
      if (!b.cap) continue;
      const Q = (x: number, z: number): P2 => pr(stageWorld(item, x, b.y1, z));
      prims.push({ k: 'poly', pts: [Q(b.x0, b.z0), Q(b.x1, b.z0), Q(b.x1, b.z1), Q(b.x0, b.z1)], closed: true, layer: 'surface', color: '#8a6a45' });
    }
    addLabel(P(0, H, 0), item.name, view === 'plan' ? -6 : 2);
    bboxDims([P(-w / 2, 0, -d / 2), P(w / 2, 0, -d / 2), P(w / 2, 0, d / 2), P(-w / 2, 0, d / 2), P(-w / 2, H, -d / 2), P(w / 2, H, d / 2), P(w / 2, H, -d / 2), P(-w / 2, H, d / 2)]);
  }

  let n = 0;
  for (const item of project.items) {
    cur = colors.get(item.id);
    if (item.type !== 'projector') continue;
    const p = item as ProjectorItem;
    const res = analysis.projectors.find((r) => r.id === p.id);
    const body = cat.projector(p.model)?.body ?? { w: 0.5, h: 0.2, d: 0.5 };
    const R = rotYXZ(p.rot[0], p.rot[1], p.rot[2]);
    const corner = (x: number, y: number, z: number): Vec3 => add(p.pos, mulMV(R, [x, y, z]));
    for (const [a, b] of boxEdges(corner, [-body.w / 2, body.w / 2], [-body.h / 2, body.h / 2], [0, body.d]))
      prims.push({ k: 'poly', pts: [pr(a), pr(b)], closed: false, layer: 'projector' });
    // Frame de rigging: caixa por fora, centrada no corpo.
    const fr = frameOf(cat.projector(p.model), p);
    if (fr && !fr.integrated)
      for (const [a, b] of boxEdges(corner, [-fr.w / 2, fr.w / 2], [-fr.h / 2, fr.h / 2], [body.d / 2 - fr.d / 2, body.d / 2 + fr.d / 2]))
        prims.push({ k: 'poly', pts: [pr(a), pr(b)], closed: false, layer: 'projector', color: '#7a828e' });
    const lens = pr(p.pos);
    addLabel(pr(corner(0, body.h / 2, body.d / 2)), p.name, view === 'plan' ? -6 : 2, p.color);

    if (res && p.on) {
      for (const c of res.corners) if (c) prims.push({ k: 'poly', pts: [lens, pr(c)], closed: false, layer: 'beam', color: p.color });
      // O contorno pode ter falhas (raios perdidos): parte-se em troços contínuos.
      let run: P2[] = [];
      const flush = () => { if (run.length > 1) prims.push({ k: 'poly', pts: run, closed: false, layer: 'image', color: p.color }); run = []; };
      for (const o of [...res.outline, res.outline[0] ?? null]) (o ? run.push(pr(o)) : flush());
      flush();
      if (res.centerHit) {
        const hit = pr(res.centerHit.p);
        prims.push({ k: 'poly', pts: [lens, hit], closed: false, layer: 'axis' });
        if (view === 'plan') addDim(lens, hit, n % 2 ? -5 : 5);
        if (view === 'side') addDim([lens[0], 0], [hit[0], 0], -7 - 5 * (n % 2));
      }
    }
    if (view === 'side') addDim([lens[0], 0], lens, 6);
    n++;
  }

  cur = undefined;
  void labels;
  prims.push(...dims.values());

  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (p: P2) => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); };
  for (const q of prims) {
    if (q.k === 'poly') q.pts.forEach(grow);
    else if (q.k === 'dim') { grow(q.a); grow(q.b); }
    else grow(q.at);
  }
  if (!isFinite(x0)) { x0 = -1; x1 = 1; y0 = -1; y1 = 1; }
  // Linha do chão só no alçado e no corte (na planta e na vista 3D não faz sentido).
  if (view !== 'plan' && view !== 'iso') {
    y0 = Math.min(y0, 0);
    prims.push({ k: 'poly', pts: [[x0 - 0.5, 0], [x1 + 0.5, 0]], closed: false, layer: 'ground' });
    x0 -= 0.5; x1 += 0.5;
  }
  return { kind: view, title: VIEW_TITLES[view], prims, min: [x0, y0], max: [x1, y1] };
}
