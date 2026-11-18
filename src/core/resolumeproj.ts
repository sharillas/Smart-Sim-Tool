// Advanced Output do Resolume para PROJEÇÃO: um ecrã (saída) por projetor, à resolução do projetor, com uma slice.
// A composição é o conteúdo das superfícies desenvolvidas lado a lado; a slice de cada projetor apanha a parte da
// composição que ele ilumina e o warper (grelha 5×5) leva-a ao sítio certo do raster — o mesmo mapeamento da simulação.
import type { Catalog } from './db';
import type { Project, ProjectorItem, SurfaceItem } from './model';
import { castRay, projectorsOf, surfacesOf } from './coverage';
import { pointToRaster, resolveOptics, worldRay } from './optics';
import { surfaceSize, surfaceWorld } from './surface';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const range = (name: string, min: number, max: number, v = 0) =>
  `<ParamRange name="${name}" default="${v}" value="${v}"><ValueRange name="defaultRange" min="${min}" max="${max}"/></ParamRange>`;
const f = (x: number) => (Math.round(x * 100) / 100).toString();
const quadXml = (tag: string, q: [number, number][], ind: string) =>
  [`${ind}<${tag} orientation="0">`, ...q.map(([x, y]) => `${ind}    <v x="${f(x)}" y="${f(y)}"/>`), `${ind}</${tag}>`];

export interface CompSurface { id: string; name: string; x: number; y: number; w: number; h: number }
export interface ProjSlice {
  id: string;
  name: string;
  res: [number, number];
  surface: string;
  /** Retângulo de entrada na composição (px, origem em cima à esquerda). */
  input: { x: number; y: number; w: number; h: number };
  /** Grelha N×N: posição no raster (px, origem em cima à esquerda) de cada ponto do retângulo de entrada. */
  grid: [number, number][];
  n: number;
}
export interface ResolumeProjection { size: [number, number]; surfaces: CompSurface[]; slices: ProjSlice[]; warnings: string[] }

/**
 * Composição: superfícies lado a lado, à densidade do projetor mais fino (máx. 16384 px de largura).
 * Cada projetor ligado entra na superfície que mais ilumina.
 */
export function resolumeProjection(project: Project, cat: Catalog, n = 5): ResolumeProjection {
  const surfaces = surfacesOf(project);
  const warnings: string[] = [];
  const lit: { item: ProjectorItem; surf: SurfaceItem; u0: number; u1: number; v0: number; v1: number; pxPerM: number }[] = [];
  for (const item of projectorsOf(project)) {
    if (!item.on) continue;
    const o = resolveOptics(item, cat);
    if (!o) continue;
    if (item.warp?.on) warnings.push(`${item.name}: o warp/keystone interno é ignorado (o warper do Resolume faz a correção).`);
    const votes = new Map<string, { k: number; u0: number; u1: number; v0: number; v1: number }>();
    const G = 16;
    for (let j = 0; j <= G; j++)
      for (let i = 0; i <= G; i++) {
        const h = castRay(worldRay(item, o, -1 + (2 * i) / G, -1 + (2 * j) / G), surfaces);
        if (!h) continue;
        const v = votes.get(h.surfaceId) ?? { k: 0, u0: 1, u1: 0, v0: 1, v1: 0 };
        v.k++; v.u0 = Math.min(v.u0, h.u); v.u1 = Math.max(v.u1, h.u); v.v0 = Math.min(v.v0, h.v); v.v1 = Math.max(v.v1, h.v);
        votes.set(h.surfaceId, v);
      }
    const best = [...votes].sort((a, b) => b[1].k - a[1].k)[0];
    if (!best) { warnings.push(`${item.name}: não atinge nenhuma superfície — fica de fora.`); continue; }
    const surf = surfaces.find((s) => s.id === best[0])!;
    const sz = surfaceSize(surf);
    // Densidade: píxeis do projetor sobre a largura que ele cobre.
    const pxPerM = o.projector.res[0] / Math.max(0.01, (best[1].u1 - best[1].u0) * sz.w);
    lit.push({ item, surf, u0: best[1].u0, u1: best[1].u1, v0: best[1].v0, v1: best[1].v1, pxPerM });
  }
  const used = surfaces.filter((s) => lit.some((l) => l.surf.id === s.id));
  let k = Math.max(1, ...lit.map((l) => l.pxPerM));
  const totalW = used.reduce((a, s) => a + surfaceSize(s).w, 0);
  if (totalW * k > 16384) { k = 16384 / totalW; warnings.push('Composição limitada a 16384 px de largura.'); }
  let x = 0;
  const comp: CompSurface[] = used.map((s) => {
    const { w, h } = surfaceSize(s);
    const c = { id: s.id, name: s.name, x, y: 0, w: Math.round(w * k), h: Math.round(h * k) };
    x += c.w;
    return c;
  });
  const size: [number, number] = [Math.max(1, x), Math.max(1, ...comp.map((c) => c.h))];
  const slices: ProjSlice[] = lit.map(({ item, surf, u0, u1, v0, v1 }) => {
    const o = resolveOptics(item, cat)!;
    const c = comp.find((s) => s.id === surf.id)!;
    const [rw, rh] = o.projector.res;
    const input = { x: c.x + u0 * c.w, y: c.y + (1 - v1) * c.h, w: (u1 - u0) * c.w, h: (v1 - v0) * c.h };
    const grid: [number, number][] = [];
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        // Ponto da grelha (de cima para baixo) → UV da superfície → mundo → raster do projetor.
        const u = u0 + ((u1 - u0) * i) / (n - 1), v = v1 - ((v1 - v0) * j) / (n - 1);
        const p = surfaceWorld(surf, u, v).p;
        const r = pointToRaster(item, o, p);
        grid.push(r ? [((r.u + 1) / 2) * rw, (1 - (r.v + 1) / 2) * rh] : [((i / (n - 1))) * rw, (j / (n - 1)) * rh]);
      }
    return { id: item.id, name: item.name, res: [rw, rh], surface: surf.id, input, grid, n };
  });
  if (!slices.length) warnings.push('Nenhum projetor ligado atinge uma superfície.');
  if (lit.some((l) => l.surf.shape === 'mesh')) warnings.push('Modelos 3D: o conteúdo segue a face da frente da caixa envolvente (como no OBJ exportado).');
  return { size, surfaces: comp, slices, warnings };
}

/** Preset de Advanced Output (Resolume Arena 7): um ecrã por projetor, com a slice e o warper. */
export function resolumeProjectionXml(name: string, r: ResolumeProjection): string {
  const [W, H] = r.size, I = '                        ';
  const L: string[] = [
    '<?xml version="1.0" encoding="utf-8"?>',
    `<XmlState name="${esc(name)}">`,
    '    <versionInfo name="Resolume Arena" majorVersion="7" minorVersion="0" microVersion="0" revision="0"/>',
    '    <ScreenSetup name="ScreenSetup">',
    '        <Params name="ScreenSetupParams"/>',
    '        <sizing>',
    '            <inputs>',
    `                <InputSize name="0:1" width="${W}" height="${H}"/>`,
    '            </inputs>',
    '        </sizing>',
    '        <screens>',
  ];
  r.slices.forEach((s, i) => {
    const [rw, rh] = s.res, inp = s.input;
    const inQ: [number, number][] = [[inp.x, inp.y], [inp.x + inp.w, inp.y], [inp.x + inp.w, inp.y + inp.h], [inp.x, inp.y + inp.h]];
    const outQ: [number, number][] = [[0, 0], [rw, 0], [rw, rh], [0, rh]];
    L.push(
      `            <Screen name="${esc(s.name)}" uniqueId="${30150 + i * 4000}">`,
      '                <Params name="Params">',
      `                    <Param name="Name" default="" value="${esc(s.name)}"/>`,
      '                    <Param name="Enabled" default="1" value="1"/>',
      '                    <Param name="Hidden" default="0" value="0"/>',
      '                </Params>',
      '                <Params name="Output">',
      `                    ${range('Opacity', 0, 1, 1)}`,
      ...['Brightness', 'Contrast', 'Red', 'Green', 'Blue'].map((n) => `                    ${range(n, -1, 1)}`),
      '                </Params>',
      '                <layers>',
      `                    <Slice uniqueId="${30152 + i * 4000}">`,
      `${I}<Params name="Common">`,
      `${I}    <Param name="Name" default="Layer" value="${esc(s.name)}"/>`,
      `${I}    <Param name="Enabled" default="1" value="1"/>`,
      `${I}</Params>`,
      `${I}<Params name="Input">`,
      `${I}    <ParamChoice name="Input Source" default="0:1" value="0:1" storeChoices="0"/>`,
      `${I}    <Param name="Input Opacity" default="1" value="1"/>`,
      `${I}    <Param name="Input Bypass/Solo" default="1" value="1"/>`,
      `${I}    <Param name="SoftEdgeEnable" default="0" value="0"/>`,
      `${I}</Params>`,
      `${I}<Params name="Output">`,
      `${I}    <Param name="Flip" default="0" value="0"/>`,
      ...['Brightness', 'Contrast', 'Red', 'Green', 'Blue'].map((n) => `${I}    ${range(n, -1, 1)}`),
      `${I}</Params>`,
      ...quadXml('InputRect', inQ, I),
      ...quadXml('OutputRect', outQ, I),
      `${I}<Warper>`,
      `${I}    <Params name="Warper"><ParamChoice name="Point Mode" default="PM_LINEAR" value="PM_LINEAR" storeChoices="0"/></Params>`,
      `${I}    <BezierWarper controlWidth="${s.n}" controlHeight="${s.n}">`,
      `${I}        <vertices>`, ...s.grid.map(([x, y]) => `${I}            <v x="${f(x)}" y="${f(y)}"/>`), `${I}        </vertices>`,
      `${I}    </BezierWarper>`,
      `${I}    <Homography>`,
      `${I}        <src>`, ...quadXml('q', outQ, `${I}        `).slice(1, -1), `${I}        </src>`,
      `${I}        <dst>`, ...quadXml('q', outQ, `${I}        `).slice(1, -1), `${I}        </dst>`,
      `${I}    </Homography>`,
      `${I}</Warper>`,
      '                    </Slice>',
      '                </layers>',
      '                <OutputDevice>',
      `                    <OutputDeviceVirtual name="${esc(s.name)}" deviceId="Virtual" idHash="${i}" width="${rw}" height="${rh}">`,
      '                        <Params name="Params">',
      `                            <ParamRange name="Width" default="1920" value="${rw}"><ValueRange name="defaultRange" min="1" max="32768"/></ParamRange>`,
      `                            <ParamRange name="Height" default="1080" value="${rh}"><ValueRange name="defaultRange" min="1" max="32768"/></ParamRange>`,
      '                        </Params>',
      '                    </OutputDeviceVirtual>',
      '                </OutputDevice>',
      '            </Screen>',
    );
  });
  L.push('        </screens>', '    </ScreenSetup>', '</XmlState>', '');
  return L.join('\n');
}
