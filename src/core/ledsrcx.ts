// Projeto do SmartLCT (.srcx) a partir de um modelo do utilizador: um zip de XML. O modelo traz o controlador, a cor e o cabinet
// (nome, fabricante, caminho da biblioteca); aqui só se reescreve a cena (porta, ligação, posição e tamanho de cada cabinet).
// Sai um .srcx por controladora, porque o modelo conhecido tem uma só e cada porta é local à controladora.
import type { Catalog } from './db';
import type { Project } from './model';
import type { CabinetDef } from './ledproject';
import { ledUnits } from './ledunits';
import type { ScrCabinet } from './scr';
import { deflateEntry, entryData, readZip, writeZip, type ZipEntry } from './zipread';

export interface SrcxResult { files: { name: string; data: Uint8Array }[]; warnings: string[] }

const safe = (s: string): string => s.replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim();
const dec = new TextDecoder();
const SCENE = /^SceneInfo_.*\.xml$/;

function open(template: Uint8Array): ZipEntry[] {
  try { return readZip(template); } catch { throw new Error('O modelo não é um projeto do SmartLCT (.srcx): não é um ficheiro zip válido.'); }
}
const sceneIndex = (es: ZipEntry[]): number => {
  const i = es.findIndex((e) => SCENE.test(e.name));
  if (i < 0) throw new Error('O modelo não tem a cena (SceneInfo_*.xml): não parece um projeto do SmartLCT (.srcx).');
  return i;
};

/** Troca um campo do cabinet, ignorando os blocos do dispositivo, que repetem nomes parecidos. */
function setTop(block: string, tag: string, value: number): string {
  const nested: string[] = [];
  const masked = block.replace(/<(DevicePortDistribution|DeviceBaseInfo)>[\s\S]*?<\/\1>/g, (m) => { nested.push(m); return `\u0000${nested.length - 1}\u0000`; });
  const out = masked.replace(new RegExp(`<${tag}>[^<]*</${tag}>`), `<${tag}>${value}</${tag}>`);
  if (out === masked && !masked.includes(`<${tag}>`)) throw new Error(`O cabinet do modelo não tem o campo <${tag}>.`);
  return out.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => nested[+i]);
}

/** XML da cena com os cabinets dados (uma cópia do primeiro cabinet do modelo por cabinet). */
export async function srcxScene(template: Uint8Array, cabs: ScrCabinet[]): Promise<{ xml: string; name: string; size: [number, number] }> {
  const es = open(template), si = sceneIndex(es), xml = dec.decode(await entryData(es[si]));
  const first = xml.indexOf('<CabinetInfo>'), last = xml.lastIndexOf('</CabinetInfo>');
  if (first < 0 || last < 0) throw new Error('A cena do modelo não tem nenhum cabinet para servir de exemplo.');
  const end1 = xml.indexOf('</CabinetInfo>') + '</CabinetInfo>'.length;
  const base = xml.slice(first, end1), next = xml.indexOf('<CabinetInfo>', end1);
  const sep = next > 0 ? xml.slice(end1, next) : '\n ';
  const head = xml.slice(0, first), foot = xml.slice(last + '</CabinetInfo>'.length);
  const num = (t: string): number => +(new RegExp(`<${t}>(\\d+)</${t}>`).exec(base.replace(/<(DevicePortDistribution|DeviceBaseInfo)>[\s\S]*?<\/\1>/g, ''))?.[1] ?? 0);
  const blocks = [...cabs].sort((a, b) => a.port - b.port || a.idx - b.idx).map((c) => {
    let b = base;
    for (const [t, v] of [['Port', c.port], ['Connect', c.idx], ['ScenePosX', c.x], ['ScenePosY', c.y], ['Width', c.w], ['Height', c.h], ['RotationCenterX', Math.round(c.x + c.w / 2)], ['RotationCenterY', Math.round(c.y + c.h / 2)]] as [string, number][]) b = setTop(b, t, v);
    return b;
  });
  return { xml: head + blocks.join(sep) + foot, name: es[si].name, size: [num('Width'), num('Height')] };
}

export async function ledSrcx(project: Project, cat: Catalog, template: Uint8Array, pieces?: CabinetDef[]): Promise<SrcxResult> {
  const units = ledUnits(project, cat, pieces);
  if (!units.length) throw new Error('Não há peças no LED Project para exportar.');
  const es = open(template), si = sceneIndex(es), files: SrcxResult['files'] = [], sizes = new Set<string>();
  let tplSize: [number, number] = [0, 0];
  for (const u of units) {
    const sc = await srcxScene(template, u.cabs);
    tplSize = sc.size;
    const out = [...es];
    out[si] = await deflateEntry(sc.name, new TextEncoder().encode(sc.xml));
    files.push({ name: `${safe(`Controladora ${u.k + 1} ${u.model}`)}.srcx`, data: writeZip(out) });
    for (const c of u.cabs) if (c.w !== tplSize[0] || c.h !== tplSize[1]) sizes.add(`${c.w}×${c.h}`);
  }
  const warnings: string[] = [];
  if (sizes.size) warnings.push(`O cabinet do modelo tem ${tplSize[0]}×${tplSize[1]} px e o projeto tem ${[...sizes].join(', ')}: o SmartLCT mantém o cabinet do modelo (nome e biblioteca) com o tamanho do projeto. Confirme a biblioteca de cabinets.`);
  warnings.push('Só a cena foi reescrita (porta, ligação, posição): confirme no SmartLCT antes de enviar para a controladora.');
  return { files, warnings };
}
