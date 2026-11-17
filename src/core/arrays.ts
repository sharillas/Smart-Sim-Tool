// Arrays de projetores (P5), ajuste automático de um projetor ou de um grupo na truss (P7).
// O ajuste prefere lens shift a inclinar: o eixo fica horizontal e só se inclina o que o shift não alcança.
import { DEG, Vec3, add, clamp, dot, norm, scale, sub } from './math';
import type { Catalog } from './db';
import { PROJECTOR_COLORS, Project, ProjectorItem, SurfaceItem, TrussItem, newId, newProjector } from './model';
import { surfaceSize, surfaceWorld } from './surface';
import { projectorsOnTruss, trussType } from './truss';

export interface FitResult {
  lens: string;
  zoom: number;
  shiftV: number;
  shiftH: number;
  rot: Vec3;
  tr: number;
  /** A lente escolhida dá exatamente a largura pedida. */
  exact: boolean;
  /** Inclinação usada além do shift (graus). */
  tiltDeg: number;
}

const r2 = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

/** Lente e zoom para um throw ratio; `prefer` = lente atual (fica se servir). */
export function pickLens(cat: Catalog, model: string, need: number, prefer?: string): { lens: string; zoom: number; tr: number; exact: boolean } | null {
  const p = cat.projector(model);
  if (!p) return null;
  let best: { lens: string; zoom: number; tr: number; exact: boolean; score: number } | null = null;
  for (const l of cat.lensesFor(p)) {
    const [a, b] = l.tr[p.trCol];
    const tr = clamp(need, a, b), exact = Math.abs(tr - need) / need < 0.02;
    const zoom = b > a ? (tr - a) / (b - a) : 0;
    const score = (exact ? 0 : 10 + Math.abs(tr - need) / need) + Math.abs(zoom - 0.5) * 0.1 - (l.id === prefer && exact ? 1 : 0);
    if (!best || score < best.score) best = { lens: l.id, zoom, tr, exact, score };
  }
  return best && { lens: best.lens, zoom: best.zoom, tr: best.tr, exact: best.exact };
}

/**
 * Ajusta um projetor (na posição atual) para que a imagem, com largura `imgW`, fique centrada em `target`.
 * Yaw para o alvo, lente/zoom pela distância, shift vertical para a altura; inclina só o resto.
 */
export function fitProjector(item: ProjectorItem, cat: Catalog, target: Vec3, imgW: number, lens?: string, normal?: Vec3): FitResult | null {
  const p = cat.projector(item.model);
  if (!p || imgW <= 0) return null;
  const d = sub(target, item.pos);
  const zH = Math.hypot(d[0], d[2]);
  if (zH < 0.1) return null;
  const yaw = Math.atan2(-d[0], -d[2]) / DEG;
  // Superfície vista de lado: a imagem alarga 1/cos do ângulo horizontal entre o eixo e a normal.
  if (normal) {
    const nh = norm([normal[0], 0, normal[2]]), ax = norm([-d[0], 0, -d[2]]);
    const c = Math.abs(dot(nh, ax));
    if (c > 0.2) imgW *= c;
  }
  const choice = lens ? (() => {
    const l = cat.lens(lens);
    const rg = l?.tr[p.trCol];
    if (!rg) return pickLens(cat, item.model, zH / imgW);
    const tr = clamp(zH / imgW, rg[0], rg[1]);
    return { lens, zoom: rg[1] > rg[0] ? (tr - rg[0]) / (rg[1] - rg[0]) : 0, tr, exact: Math.abs(tr - zH / imgW) / (zH / imgW) < 0.02 };
  })() : pickLens(cat, item.model, zH / imgW, item.lens);
  if (!choice) return null;
  const aspect = p.res[0] / p.res[1];
  const unit = cat.shiftUnit(p) === 'half' ? 0.5 : 1;
  const l = cat.lens(choice.lens);
  const range = l ? cat.shiftRange(l, p) : null;
  // Fração da altura da imagem que o centro tem de subir/descer; o shift faz o que pode, o resto inclina.
  // Com inclinação θ e o alvo à elevação φ: fração = tan(φ − θ)·TR·aspeto.
  const phi = Math.atan2(d[1], zH), k = choice.tr * aspect;
  const frac = Math.tan(phi) * k;
  const shiftV = range ? clamp((frac / unit) * 100, range.v[0], range.v[1]) : 0;
  const fc = (shiftV / 100) * unit;
  const pitch = Math.abs(frac - fc) < 1e-6 ? 0 : (phi - Math.atan(fc / k)) / DEG;
  return {
    lens: choice.lens, zoom: r2(choice.zoom, 4), shiftV: r2(shiftV, 1), shiftH: 0,
    rot: [r2(yaw), r2(pitch), item.rot[2]], tr: choice.tr, exact: choice.exact, tiltDeg: r2(pitch),
  };
}

export const applyFit = (item: ProjectorItem, f: FitResult): void => {
  item.lens = f.lens; item.zoom = f.zoom; item.shiftV = f.shiftV; item.shiftH = f.shiftH; item.rot = f.rot;
};

export interface ArrayOpts {
  surface: string;
  model: string;
  /** '' = escolher pela distância. */
  lens: string;
  /** 0 = automático (pela forma da superfície). */
  cols: number;
  rows: number;
  /** Sobreposição entre imagens vizinhas (fração da imagem, 0–0,5). */
  overlap: number;
  /** Distância à superfície (m); 0 = automática (lente mais longa até `maxDist`). */
  distance: number;
  maxDist: number;
  /** Montagem: 'axis' = à altura de cada imagem; 'height' = todos à mesma altura (centro do projetor). */
  mount: 'axis' | 'height';
  height: number;
  /** Projetores empilhados por posição (stacking), 1–4. */
  stack: number;
  /** Tipo de truss a criar por cima dos projetores (só com altura fixa); '' = sem truss. */
  truss: string;
  prefix: string;
}

export interface ArrayPlan {
  projectors: ProjectorItem[];
  truss: TrussItem | null;
  cols: number;
  rows: number;
  imgW: number;
  imgH: number;
  distance: number;
  /** Sobreposição horizontal real. */
  overlap: number;
  warnings: string[];
}

/** N.º de imagens com sobreposição o que cobrem `span` com imagens de tamanho `img`: n·img − (n−1)·o·img ≥ span. */
const countFor = (span: number, img: number, o: number) => Math.max(1, Math.ceil((span - o * img) / ((1 - o) * img) - 1e-9));
/** Tamanho de cada imagem para n imagens cobrirem `span` exatamente. */
const sizeFor = (span: number, n: number, o: number) => span / (n - (n - 1) * o);
/** Sobreposição real quando n imagens de tamanho `img` cobrem `span` exatamente (0 com uma só). */
const overlapFor = (span: number, n: number, img: number) => (n > 1 ? Math.max(0, (n * img - span) / ((n - 1) * img)) : 0);

export function planArray(project: Project, cat: Catalog, opts: ArrayOpts): ArrayPlan | string {
  const s = project.items.find((i): i is SurfaceItem => i.type === 'surface' && i.id === opts.surface);
  if (!s) return 'Escolhe uma superfície.';
  const p = cat.projector(opts.model);
  if (!p) return 'Modelo de projetor desconhecido.';
  const warnings: string[] = [];
  const o = clamp(opts.overlap, 0, 0.5);
  const rows = Math.max(1, Math.round(opts.rows));
  const aspect = p.res[0] / p.res[1];
  const { w: W, h: H } = surfaceSize(s);
  const dome = s.shape === 'dome';
  // Cúpula: as colunas dão a volta toda (azimute) e cada imagem cobre 1/cols do anel, mais a sobreposição.
  let cols: number, imgW: number, imgH: number;
  if (dome) {
    imgH = sizeFor(H, rows, o);
    cols = opts.cols > 0 ? Math.round(opts.cols) : Math.max(3, Math.ceil((W / (imgH * aspect)) * (1 + o)));
    imgW = (W / cols) * (1 + o);
  } else {
    // A altura (com as linhas) dá a largura mínima de cada imagem; em automático usa-se o menor n.º de
    // colunas que cobre a largura com pelo menos o overlap pedido.
    const minW = sizeFor(H, rows, o) * aspect;
    cols = opts.cols > 0 ? Math.round(opts.cols) : countFor(W, minW, o);
    imgW = Math.max(sizeFor(W, cols, o), minW);
    imgH = imgW / aspect;
  }
  // Sobreposição real em cada direção (pode ficar maior do que a pedida para cobrir a altura).
  const oH = dome ? o : cols > 1 ? overlapFor(W, cols, imgW) : 0;
  const oV = rows > 1 ? overlapFor(H, rows, imgH) : 0;
  if (!dome && cols > 1 && oH > o + 0.02) warnings.push(`Para cobrir a altura, as imagens sobrepõem-se ${Math.round(oH * 100)} % na horizontal (pediste ${Math.round(o * 100)} %).`);
  if (!dome && cols === 1 && imgW > W + 1e-6) warnings.push(`A imagem sai ${((imgW - W) / 2).toFixed(2)} m de cada lado da superfície.`);
  if (cols * rows * Math.max(1, opts.stack) > 64) return 'Mais de 64 projetores: reduz colunas, linhas ou stacking.';

  // Distância: a pedida, ou a lente mais longa que cabe até à distância máxima (com o zoom no meio, se der).
  let distance = opts.distance;
  let lens = opts.lens;
  if (!(distance > 0)) {
    const maxD = opts.maxDist > 0 ? opts.maxDist : Infinity;
    // Sem limite: a lente cujo meio de zoom fica mais perto de TR 2:1 (lente «normal»).
    // Com limite (espaço disponível): a lente mais longa que ainda cabe.
    let best: { lens: string; d: number; score: number } | null = null;
    for (const l of cat.lensesFor(p)) {
      if (opts.lens && l.id !== opts.lens) continue;
      const [a, b] = l.tr[p.trCol];
      if (a * imgW > maxD) continue;
      const d = Math.min(maxD, ((a + b) / 2) * imgW);
      const score = Number.isFinite(maxD) ? -d : Math.abs(Math.log((a + b) / 2 / 2));
      if (!best || score < best.score) best = { lens: l.id, d, score };
    }
    if (!best) return `Nenhuma lente cabe em ${maxD.toFixed(1)} m para imagens de ${imgW.toFixed(2)} m: aumenta a distância máxima ou o n.º de projetores.`;
    distance = best.d; lens = best.lens;
  }
  if (dome && distance > s.radius * 0.95) { distance = s.radius * 0.6; warnings.push(`Na cúpula os projetores ficam dentro: distância limitada a ${distance.toFixed(2)} m.`); }

  const stack = clamp(Math.round(opts.stack || 1), 1, 4);
  const T = opts.truss && opts.mount === 'height' ? trussType(opts.truss) : null;
  const items: ProjectorItem[] = [];
  const first = project.items.filter((i) => i.type === 'projector').length;
  const vSpan = rows > 1 ? H : imgH;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      let u: number, v: number;
      if (dome) { u = (i + 0.5) / cols; v = (imgH / 2 + j * (1 - o) * imgH) / H; }
      else {
        const hSpan = cols > 1 ? W : imgW;
        u = ((W - hSpan) / 2 + imgW / 2 + i * (1 - oH) * imgW) / W;
        v = ((H - vSpan) / 2 + imgH / 2 + j * (1 - oV) * imgH) / H;
      }
      const t = surfaceWorld(s, clamp(u, 0, 1), clamp(v, 0, 1));
      const n = s.shape === 'mesh' ? [0, 0, 1] as Vec3 : t.n;
      const nh = norm([n[0], 0, n[2]]);
      const base: Vec3 = opts.mount === 'height' && !dome
        ? [t.p[0] + nh[0] * distance, opts.height, t.p[2] + nh[2] * distance]
        : add(t.p, scale(n, distance));
      for (let k = 0; k < stack; k++) {
        const it = newProjector(first + items.length + 1, p.id, lens || cat.lensesFor(p)[0]?.id || '');
        it.id = newId('p');
        it.name = `${opts.prefix || 'P'}${first + items.length + 1}`;
        it.color = PROJECTOR_COLORS[(first + items.length) % PROJECTOR_COLORS.length];
        // Stacking: empilhados para baixo quando pendurados na truss, para cima no chão.
        const dy = k * (p.body.h + 0.05) * (T ? -1 : 1);
        it.pos = [r2(base[0], 3), r2(base[1] + dy, 3), r2(base[2], 3)];
        const f = fitProjector(it, cat, t.p, imgW, lens || undefined, n);
        if (f) {
          applyFit(it, f);
          if (!f.exact && !warnings.some((w) => w.startsWith('Nenhuma lente'))) warnings.push(`Nenhuma lente dá o throw ratio exato a ${distance.toFixed(2)} m: a imagem fica com ${(Math.hypot(t.p[0] - it.pos[0], t.p[2] - it.pos[2]) / f.tr).toFixed(2)} m.`);
          if (Math.abs(f.tiltDeg) > 0.05 && !warnings.some((w) => w.startsWith('O shift'))) warnings.push('O shift não chega para todas as alturas: alguns projetores ficam inclinados (keystone).');
        }
        items.push(it);
      }
    }

  let truss: TrussItem | null = null;
  if (T) {
    const yTruss = r2(opts.height + p.body.h / 2 + T.size / 2 + 0.05, 3);
    const xs = items.map((it) => it.pos);
    const yaw = items[0]?.rot[0] ?? 0;
    if (s.shape === 'cylinder' && !s.convex && s.radius > distance) {
      // Truss curva concêntrica com o cilindro, a meio do arco usado.
      const R = s.radius - distance;
      const ang = Math.max(W, imgW) / s.radius;
      const mid = surfaceWorld(s, 0.5, 0.5);
      truss = {
        id: newId('t'), type: 'truss', name: `Truss ${opts.prefix || 'P'}`, model: T.id, length: r2(ang * R + 1, 2), radius: r2(R, 3),
        pos: [r2(mid.p[0] + mid.n[0] * distance, 3), yTruss, r2(mid.p[2] + mid.n[2] * distance, 3)], rot: [s.rot[0], 0, 0],
      };
    } else {
      const c = xs.reduce((a, q) => add(a, q), [0, 0, 0] as Vec3).map((x) => x / xs.length) as Vec3;
      const ax: Vec3 = [Math.cos(yaw * DEG), 0, -Math.sin(yaw * DEG)];
      const ext = xs.map((q) => dot(sub(q, c), ax));
      const len = Math.max(...ext) - Math.min(...ext) + 1;
      truss = {
        id: newId('t'), type: 'truss', name: `Truss ${opts.prefix || 'P'}`, model: T.id, length: Math.ceil(len * 2) / 2, radius: 0,
        pos: [r2(c[0], 3), yTruss, r2(c[2], 3)], rot: [r2(yaw), 0, 0],
      };
    }
  } else if (opts.truss && opts.mount !== 'height') warnings.push('A truss só se cria com os projetores todos à mesma altura.');
  if (opts.truss && dome) { truss = null; warnings.push('Cúpula: a truss não é criada (os projetores ficam em anel no centro).'); }

  return { projectors: items, truss, cols, rows, imgW, imgH, distance, overlap: oH, warnings };
}

/**
 * Ajuste automático do grupo pendurado numa truss (P7): divide a largura da superfície pelos projetores
 * (empilhados = mesma imagem), por ordem ao longo da truss, e ajusta lente, zoom, shift e inclinação de cada um.
 */
export function fitTruss(project: Project, cat: Catalog, truss: TrussItem, surfaceId: string, overlap: number): { fits: Map<string, FitResult>; warnings: string[] } | string {
  const s = project.items.find((i): i is SurfaceItem => i.type === 'surface' && i.id === surfaceId);
  if (!s) return 'Escolhe uma superfície.';
  const on = projectorsOnTruss(project, truss).filter((x) => !x.item.locked);
  if (!on.length) return 'Não há projetores pendurados nesta truss (a menos de 0,8 m do eixo).';
  // Empilhados: projetores a menos de 0,15 m ao longo da truss partilham a imagem.
  on.sort((a, b) => a.s - b.s);
  const groups: ProjectorItem[][] = [];
  let lastS = -Infinity;
  for (const x of on) { if (x.s - lastS > 0.15) groups.push([]); groups[groups.length - 1].push(x.item); lastS = x.s; }
  const o = clamp(overlap, 0, 0.5);
  const { w: W, h: H } = surfaceSize(s);
  const n = groups.length;
  const pr = cat.projector(groups[0][0].model);
  const aspect = pr ? pr.res[0] / pr.res[1] : 16 / 10;
  const imgW = Math.max(sizeFor(W, n, o), H * aspect);
  const oEff = n > 1 ? overlapFor(W, n, imgW) : 0;
  // A ordem na superfície segue a ordem na truss; se a truss estiver «ao contrário», inverte.
  const a0 = surfaceWorld(s, 0, 0.5).p, a1 = surfaceWorld(s, 1, 0.5).p;
  const sAxis = sub(a1, a0);
  const first = groups[0][0].pos, last = groups[n - 1][0].pos;
  if (n > 1 && dot(sub(last, first), sAxis) < 0) groups.reverse();
  const fits = new Map<string, FitResult>();
  const warnings: string[] = [];
  groups.forEach((g, i) => {
    const u = n > 1 ? (imgW / 2 + i * (1 - oEff) * imgW) / W : 0.5;
    const t = surfaceWorld(s, clamp(u, 0, 1), 0.5);
    for (const it of g) {
      const f = fitProjector(it, cat, t.p, imgW, undefined, t.n);
      if (!f) { warnings.push(`${it.name}: não foi possível ajustar (modelo desconhecido ou demasiado perto).`); continue; }
      if (!f.exact) warnings.push(`${it.name}: nenhuma lente dá o throw ratio exato (${f.tr.toFixed(2)}:1).`);
      if (Math.abs(f.tiltDeg) > 0.05) warnings.push(`${it.name}: inclinado ${f.tiltDeg.toFixed(1)}° (o shift não chega).`);
      fits.set(it.id, f);
    }
  });
  if (n > 1 && oEff > o + 0.02) warnings.push(`Para cobrir a altura as imagens sobrepõem-se ${Math.round(oEff * 100)} % (pediste ${Math.round(o * 100)} %).`);
  if (imgW > W + 1e-6 && n === 1) warnings.push('Um só projetor: a imagem sai dos lados para cobrir a altura.');
  return { fits, warnings };
}
