// Exportação MPCDI v2 (perfil 2D Media) para o WATCHOUT 7 e outros media servers:
// um ZIP (.mpcdi) com mpcdi.xml e, por projetor, o warp (geometry .pfm) e o blend (alpha .png).
// Cada superfície é um buffer (o conteúdo desenvolvido); cada projetor é uma região desse buffer.
import type { Catalog } from './db';
import type { Project, ProjectorItem, SurfaceItem } from './model';
import { analyzeProjector, blendGrid, castRay, projectorsOf, surfacesOf } from './coverage';
import { resolveOptics, worldRay } from './optics';
import { surfaceSize } from './surface';

// ── Formatos binários mínimos (sem dependências) ───────────────────────────
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(d: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const enc = (s: string) => new TextEncoder().encode(s);

/** ZIP sem compressão (stored). */
export function zipStore(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let off = 0;
  for (const f of files) {
    const name = enc(f.name), crc = crc32(f.data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true);
    h.setUint32(18, f.data.length, true); h.setUint32(22, f.data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, f.data.length, true); c.setUint32(24, f.data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    parts.push(new Uint8Array(h.buffer), name, f.data);
    central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + f.data.length;
  }
  const cSize = central.reduce((a, b) => a + b.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, cSize, true); e.setUint32(16, off, true);
  const all = [...parts, ...central, new Uint8Array(e.buffer)];
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let p = 0;
  for (const a of all) { out.set(a, p); p += a.length; }
  return out;
}

/** PNG em tons de cinzento de 8 bits, zlib com blocos sem compressão. Linhas de cima para baixo. */
export function pngGray(w: number, h: number, px: Uint8Array): Uint8Array {
  const raw = new Uint8Array((w + 1) * h);
  for (let y = 0; y < h; y++) raw.set(px.subarray(y * w, y * w + w), y * (w + 1) + 1);
  const blocks: number[] = [0x78, 0x01];
  for (let i = 0; i < raw.length; i += 65535) {
    const n = Math.min(65535, raw.length - i);
    blocks.push(i + n >= raw.length ? 1 : 0, n & 0xff, n >> 8, ~n & 0xff, (~n >> 8) & 0xff);
    for (let k = 0; k < n; k++) blocks.push(raw[i + k]);
  }
  let a = 1, b = 0;
  for (const x of raw) { a = (a + x) % 65521; b = (b + a) % 65521; }
  blocks.push((b >> 8) & 0xff, b & 0xff, (a >> 8) & 0xff, a & 0xff);
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length), v = new DataView(out.buffer);
    v.setUint32(0, data.length); out.set(enc(type), 4); out.set(data, 8);
    v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13), iv = new DataView(ihdr.buffer);
  iv.setUint32(0, w); iv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 0;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', new Uint8Array(blocks)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((s, x) => s + x.length, 0));
  let p = 0;
  for (const x of parts) { out.set(x, p); p += x.length; }
  return out;
}

/** PFM a cores (3 floats por píxel, little-endian), linhas de baixo para cima como no formato PFM. */
export function pfm(w: number, h: number, xy: Float32Array): Uint8Array {
  const head = enc(`PF\n${w} ${h}\n-1.0\n`);
  const out = new Uint8Array(head.length + w * h * 12);
  out.set(head);
  const v = new DataView(out.buffer, head.length);
  for (let k = 0; k < w * h; k++) { v.setFloat32(k * 12, xy[k * 2], true); v.setFloat32(k * 12 + 4, xy[k * 2 + 1], true); v.setFloat32(k * 12 + 8, 0, true); }
  return out;
}

// ── MPCDI ──────────────────────────────────────────────────────────────────
export interface MpcdiRegion {
  id: string;
  /** Id do projetor do projeto a que a região pertence. */
  projector: string;
  name: string;
  surface: string;
  res: [number, number];
  /** Região no buffer, normalizada (origem em cima à esquerda). */
  x: number; y: number; w: number; h: number;
  /** Grelha de warp gw×gh: coordenadas na região (0..1, origem em cima à esquerda), linha 0 em baixo. */
  gw: number; gh: number; warp: Float32Array;
  /** Alpha (blend) aw×ah, 0–255 com gama 2,2 embutido, linhas de cima para baixo. */
  aw: number; ah: number; alpha: Uint8Array;
}

export interface MpcdiBuffer { id: string; name: string; res: [number, number]; regions: MpcdiRegion[] }

const safeId = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, '_') || 'x';

/** Limita a resolução de um buffer ao lado e à área máximos (browsers recusam canvas maiores), mantendo a proporção. */
export function fitBuffer(res: [number, number], maxSide = 16384, maxArea = 100_000_000): { res: [number, number]; scaled: boolean } {
  const [w, h] = res;
  const fSide = maxSide / Math.max(w, h), fArea = Math.sqrt(maxArea / (w * h));
  const f = Math.min(1, fSide, fArea);
  if (f >= 1) return { res: [Math.max(1, w), Math.max(1, h)], scaled: false };
  const cut = f === fSide ? Math.round : Math.floor;
  return { res: [Math.max(1, cut(w * f)), Math.max(1, cut(h * f))], scaled: true };
}

interface Assigned {
  bySurf: Map<string, MpcdiRegion[]>;
  /** Píxeis por metro do projetor mais fino que usa cada superfície. */
  density: Map<string, number>;
  /** `surface` = superfície a que o aviso diz respeito (null = projetor sem superfície). */
  warnings: { surface: string | null; text: string }[];
}

/** Cada projetor ligado vai para a superfície que mais ocupa no raster; calcula a região (warp e blend) de cada um. */
function assignRegions(project: Project, cat: Catalog, grid: number, alphaW: number): Assigned {
  const surfaces = surfacesOf(project);
  const warnings: Assigned['warnings'] = [];
  const bySurf = new Map<string, MpcdiRegion[]>();
  const density = new Map<string, number>();
  const usedIds = new Set<string>();
  for (const item of projectorsOf(project)) {
    if (!item.on) continue;
    const o = resolveOptics(item, cat);
    if (!o) continue;
    const [rw, rh] = o.projector.res;
    const gw = grid, gh = Math.max(2, Math.min(grid, Math.round((grid * rh) / rw) + 1));
    const hits = new Array<{ u: number; v: number; s: string } | null>(gw * gh).fill(null);
    const votes = new Map<string, number>();
    for (let j = 0; j < gh; j++)
      for (let i = 0; i < gw; i++) {
        const h = castRay(worldRay(item, o, -1 + (2 * i) / (gw - 1), -1 + (2 * j) / (gh - 1)), surfaces);
        if (!h) continue;
        hits[j * gw + i] = { u: h.u, v: h.v, s: h.surfaceId };
        votes.set(h.surfaceId, (votes.get(h.surfaceId) ?? 0) + 1);
      }
    const best = [...votes].sort((a, b) => b[1] - a[1])[0];
    if (item.warp?.on) warnings.push({ surface: best?.[0] ?? null, text: `${item.name}: o warp/keystone interno é ignorado (o MPCDI descreve o raster inteiro).` });
    if (!best) { warnings.push({ surface: null, text: `${item.name}: não atinge nenhuma superfície — fica de fora.` }); continue; }
    const sid = best[0];
    const mine = hits.map((x) => (x && x.s === sid ? x : null));
    if (best[1] < mine.length * 0.98) warnings.push({ surface: sid, text: `${item.name}: parte do raster cai fora de ${surfaces.find((s) => s.id === sid)?.name}; essa parte fica a preto (alpha 0).` });
    let u0 = 1, u1 = 0, v0 = 1, v1 = 0;
    for (const x of mine) if (x) { u0 = Math.min(u0, x.u); u1 = Math.max(u1, x.u); v0 = Math.min(v0, x.v); v1 = Math.max(v1, x.v); }
    const rwN = Math.max(1e-6, u1 - u0), rhN = Math.max(1e-6, v1 - v0);
    const warp = new Float32Array(gw * gh * 2).fill(NaN);
    mine.forEach((x, k) => { if (x) { warp[k * 2] = (x.u - u0) / rwN; warp[k * 2 + 1] = (v1 - x.v) / rhN; } });
    fillHoles(warp, gw, gh);
    // Blend no raster (sem o warp interno), com gama 2,2 embutido.
    const flat: ProjectorItem = { ...item, warp: undefined };
    const others = { ...project, items: project.items.map((i) => (i.id === item.id ? flat : i)) };
    const aw = Math.min(alphaW, rw), ah = Math.max(1, Math.round((aw * rh) / rw));
    const bg = blendGrid(flat, others, cat, aw, ah);
    const alpha = new Uint8Array(aw * ah);
    for (let y = 0; y < ah; y++)
      for (let x = 0; x < aw; x++) {
        const wgt = bg[(ah - 1 - y) * aw + x];
        alpha[y * aw + x] = wgt <= 0 ? 0 : Math.round(255 * Math.pow(Math.min(1, wgt), 1 / 2.2));
      }
    let id = safeId(item.name);
    while (usedIds.has(id)) id += '_';
    usedIds.add(id);
    const list = bySurf.get(sid) ?? [];
    list.push({ id, projector: item.id, name: item.name, surface: sid, res: [rw, rh], x: u0, y: 1 - v1, w: rwN, h: rhN, gw, gh, warp, aw, ah, alpha });
    bySurf.set(sid, list);
    // Densidade do buffer: o píxel mais fino dos projetores que o usam.
    const r = analyzeProjector(item, project, cat);
    if (r.pixelMm) density.set(sid, Math.max(density.get(sid) ?? 0, 1000 / r.pixelMm.avg));
  }
  return { bySurf, density, warnings };
}

/** Resolução automática do buffer de uma superfície: o tamanho desenvolvido na densidade do projetor mais fino. */
function autoRes(s: SurfaceItem, density: Map<string, number>): [number, number] {
  const { w, h } = surfaceSize(s);
  const k = density.get(s.id) ?? 1000;
  return [Math.round(w * k), Math.round(h * k)];
}

/**
 * Calcula buffers e regiões. Cada projetor ligado vai para a superfície que mais ocupa no raster.
 * A grelha de warp tem no máximo 32×32 (nível 1 de geometria, o que o WATCHOUT aceita).
 */
export function mpcdiData(project: Project, cat: Catalog, grid = 32, alphaW = 480): { buffers: MpcdiBuffer[]; warnings: string[] } {
  const surfaces = surfacesOf(project);
  const { bySurf, density, warnings: tagged } = assignRegions(project, cat, grid, alphaW);
  const warnings = tagged.map((w) => w.text);
  const buffers: MpcdiBuffer[] = [];
  for (const [sid, regions] of bySurf) {
    const s = surfaces.find((x) => x.id === sid) as SurfaceItem;
    const fit = fitBuffer(autoRes(s, density), 16384, Infinity);
    if (fit.scaled) warnings.push(`${s.name}: buffer limitado a 16384 px.`);
    buffers.push({ id: safeId(s.name), name: s.name, res: fit.res, regions });
  }
  if (!buffers.length) warnings.push('Nenhum projetor ligado atinge uma superfície.');
  return { buffers, warnings };
}

/**
 * O buffer de uma só superfície (a mesma atribuição de projetores do MPCDI), ou null se nenhum projetor ligado cai nela.
 * `opts.res` substitui a resolução automática; em ambos os casos o resultado respeita 16 384 px de lado e 100 Mpx de área.
 */
export function surfaceBuffer(project: Project, cat: Catalog, surfaceId: string, opts: { grid?: number; alphaW?: number; res?: [number, number] } = {}): { buffer: MpcdiBuffer | null; warnings: string[]; elsewhere: { id: string; name: string; surface: string }[] } {
  const s = surfacesOf(project).find((x) => x.id === surfaceId);
  const { bySurf, density, warnings: tagged } = assignRegions(project, cat, opts.grid ?? 32, opts.alphaW ?? 480);
  const warnings = tagged.filter((w) => w.surface === surfaceId || w.surface === null).map((w) => w.text);
  const elsewhere = [...bySurf].filter(([sid]) => sid !== surfaceId).flatMap(([sid, rs]) => rs.map((r) => ({ id: r.projector, name: r.name, surface: sid })));
  const regions = bySurf.get(surfaceId);
  if (!s || !regions) return { buffer: null, warnings, elsewhere };
  const fit = fitBuffer(opts.res ?? autoRes(s, density));
  if (fit.scaled) warnings.push(`${s.name}: resolução do panorama reduzida para ${fit.res[0]}×${fit.res[1]} (máximo 16384 px de lado e 100 Mpx).`);
  return { buffer: { id: safeId(s.name), name: s.name, res: fit.res, regions }, warnings, elsewhere };
}

/** Preenche células sem superfície com o vizinho válido mais próximo (o warp não pode ter buracos). */
function fillHoles(xy: Float32Array, w: number, h: number): void {
  for (let pass = 0; pass < w + h; pass++) {
    let missing = false;
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const k = j * w + i;
        if (!Number.isNaN(xy[k * 2])) continue;
        missing = true;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const a = i + di, b = j + dj;
          if (a < 0 || b < 0 || a >= w || b >= h) continue;
          const q = b * w + a;
          if (!Number.isNaN(xy[q * 2])) { xy[k * 2] = xy[q * 2]; xy[k * 2 + 1] = xy[q * 2 + 1]; break; }
        }
      }
    if (!missing) return;
  }
  for (let k = 0; k < w * h; k++) if (Number.isNaN(xy[k * 2])) { xy[k * 2] = 0; xy[k * 2 + 1] = 0; }
}

const fx = (x: number) => x.toFixed(6);
const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function mpcdiXml(buffers: MpcdiBuffer[], date = new Date().toISOString().slice(0, 10)): string {
  const L: string[] = ['<?xml version="1.0" encoding="UTF-8"?>', `<MPCDI profile="2d" geometry="1" color="1" version="2.0" date="${date}">`, '  <display>'];
  for (const b of buffers) {
    L.push(`    <buffer id="${xmlEsc(b.id)}" xResolution="${b.res[0]}" yResolution="${b.res[1]}">`);
    for (const r of b.regions)
      L.push(`      <region id="${xmlEsc(r.id)}" x="${fx(r.x)}" y="${fx(r.y)}" xSize="${fx(r.w)}" ySize="${fx(r.h)}" xResolution="${r.res[0]}" yResolution="${r.res[1]}"/>`);
    L.push('    </buffer>');
  }
  L.push('  </display>', '  <files>');
  for (const b of buffers)
    for (const r of b.regions)
      L.push(`    <fileset region="${xmlEsc(r.id)}">`,
        `      <geometryWarpFile><path>${xmlEsc(r.id)}_geometry.pfm</path><interpolation>linear</interpolation><originOf2DData>topLeft</originOf2DData></geometryWarpFile>`,
        `      <alphaMap><path>${xmlEsc(r.id)}_alpha.png</path><componentDepth>1</componentDepth><bitDepth>8</bitDepth><gammaEmbedded>2.2</gammaEmbedded></alphaMap>`,
        '    </fileset>');
  L.push('  </files>', '</MPCDI>', '');
  return L.join('\n');
}

/** Ficheiro .mpcdi completo. */
export function mpcdiFile(project: Project, cat: Catalog): { data: Uint8Array; buffers: MpcdiBuffer[]; warnings: string[] } {
  const { buffers, warnings } = mpcdiData(project, cat);
  const files: { name: string; data: Uint8Array }[] = [{ name: 'mpcdi.xml', data: enc(mpcdiXml(buffers)) }];
  for (const b of buffers)
    for (const r of b.regions)
      files.push({ name: `${r.id}_geometry.pfm`, data: pfm(r.gw, r.gh, r.warp) }, { name: `${r.id}_alpha.png`, data: pngGray(r.aw, r.ah, r.alpha) });
  return { data: zipStore(files), buffers, warnings };
}
