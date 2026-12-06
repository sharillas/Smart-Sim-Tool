// Projeto do VMP COEX (.nprj) a partir de um modelo do utilizador: o modelo traz as controladoras, a biblioteca de cabinets e as
// definições; aqui só se reescreve o layout (cabinets, tamanho do canvas e das layers) de cada controladora, pela mesma ordem do LED Project.
// Os IDs dos cabinets passam de 2^53, por isso o JSON dos cabinets é escrito como texto, nunca por número do JS.
import type { Catalog } from './db';
import type { Project } from './model';
import type { CabinetDef } from './ledproject';
import { ledUnits } from './ledunits';
import { crc32 } from './zip';
import { deflateEntry, entryData, readZip, writeZip, type ZipEntry } from './zipread';
import type { ScrCabinet } from './scr';

export interface VmpResult { data: Uint8Array; devices: number; cabinets: number; warnings: string[] }

const macBig = (mac: string): bigint => {
  const p = mac.split(':').map((h) => parseInt(h, 16));
  if (p.length !== 6 || p.some((n) => Number.isNaN(n))) throw new Error(`MAC inválido no modelo: «${mac}».`);
  return (BigInt(p[3]) << 16n) | (BigInt(p[4]) << 8n) | BigInt(p[5]);
};
/** (3 últimos bytes do MAC << 32) | (placa de saída << 24) | (porta << 16) | posição na cadeia. */
const cabinetId = (mac: string, card: number, port: number, idx: number): bigint => (macBig(mac) << 32n) | (BigInt(card) << 24n) | (BigInt(port) << 16n) | BigInt(idx);
const sorted = (cabs: ScrCabinet[]): ScrCabinet[] => [...cabs].sort((a, b) => a.port - b.port || a.idx - b.idx);

export function vmpCabinets(cabs: ScrCabinet[], mac: string, card: number): string {
  return `[${sorted(cabs).map((c) => `{"cabinetID":${cabinetId(mac, card, c.port, c.idx)},"connectID":${c.idx},"outputID":${2048 + c.port},"pageID":0,"position":{"x":${c.x},"y":${c.y}},"size":{"width":${c.w},"height":${c.h}},"angle":0,"lockStatus":false}`).join(',')}]`;
}

/** rvCardData/singleCabinetConfig.json: os IDs de cada tamanho de cabinet. */
export function vmpSingleCabinetConfig(cabs: ScrCabinet[], mac: string, card: number): string {
  const groups = new Map<string, bigint[]>();
  for (const c of sorted(cabs)) {
    const k = `${c.w}x${c.h}`;
    groups.set(k, [...(groups.get(k) ?? []), cabinetId(mac, card, c.port, c.idx)]);
  }
  return `[${[...groups].map(([k, ids]) => { const [w, h] = k.split('x'); return `{"cabinetIDs":[${ids.join(',')}],"sizeInfo":{"Width":${w},"Height":${h},"Degree":0}}`; }).join(',')}]`;
}

interface Dev { path: string; mac: string; name: string }
function devicesOf(xml: string): Dev[] {
  return [...xml.matchAll(/<Device\b[^>]*>([\s\S]*?)<\/Device>/g)].map((m) => {
    const tag = (t: string): string => new RegExp(`<${t}>([^<]*)</${t}>`).exec(m[1])?.[1]?.trim() ?? '';
    return { path: tag('DeviceDataFilePath'), mac: tag('DeviceMAC'), name: tag('DeviceName') };
  }).filter((d) => d.path);
}

interface Layer { scaler?: { width: number; height: number }; sourceSize?: { width: number; height: number }; cut?: { rect: { x: number; y: number; width: number; height: number } } }
interface Canvas {
  outputCardId?: number; size: { width: number; height: number }; rectSize?: { width: number; height: number };
  cabinets: unknown; canvasInWorkingMode?: { workingMode: number; size: { width: number; height: number } }[];
}

/** Troca os cabinets e ajusta o tamanho do canvas e das layers que o seguem. */
function rewriteScreenConfig(text: string, w: number, h: number, cabs: ScrCabinet[], mac: string): string {
  const i = text.indexOf('"cabinets":[');
  if (i < 0) throw new Error('screenConfig.json do modelo sem lista de cabinets: o modelo precisa de um ecrã criado no VMP.');
  const rest = text.slice(0, i) + '"cabinets":[]' + text.slice(text.indexOf(']', i) + 1);
  const cfg = JSON.parse(rest) as { screens?: { canvases?: Canvas[]; layersInWorkingMode?: { workingMode: number; layers?: Layer[] }[] }[] };
  const scr = cfg.screens?.[0], cv = scr?.canvases?.[0];
  if (!scr || !cv) throw new Error('screenConfig.json do modelo sem ecrã/canvas: crie um ecrã no VMP antes de usar o projeto como modelo.');
  cv.size = { width: w, height: h };
  if (cv.rectSize) cv.rectSize = { width: w, height: h };
  for (const m of cv.canvasInWorkingMode ?? []) if (m.workingMode === 0) m.size = { width: w, height: h };
  for (const lm of scr.layersInWorkingMode ?? []) for (const l of lm.layers ?? []) {
    if (lm.workingMode === 0 && l.scaler) l.scaler = { width: w, height: h };
    if (l.sourceSize) l.sourceSize = { width: w, height: h };
    if (lm.workingMode !== 0 && l.cut) l.cut.rect = { x: 0, y: 0, width: w, height: h };
  }
  cv.cabinets = '__CABINETS__';
  return JSON.stringify(cfg).replace('"__CABINETS__"', vmpCabinets(cabs, mac, cv.outputCardId ?? 8));
}

const withData = async (e: ZipEntry, data: string): Promise<ZipEntry> => deflateEntry(e.name, new TextEncoder().encode(data));

export async function ledVmp(project: Project, cat: Catalog, template: Uint8Array, pieces?: CabinetDef[]): Promise<VmpResult> {
  const units = ledUnits(project, cat, pieces);
  if (!units.length) throw new Error('Não há peças no LED Project para exportar.');
  let outer: ZipEntry[];
  try { outer = readZip(template); } catch { throw new Error('O modelo não é um projeto do VMP (.nprj): não é um ficheiro zip válido.'); }
  const check = outer.find((e) => e.name === 'check.xml');
  if (!check) throw new Error('Falta o check.xml no modelo: não parece um projeto do VMP COEX (.nprj).');
  const devs = devicesOf(new TextDecoder().decode(await entryData(check)));
  if (units.length > devs.length) {
    throw new Error(`O LED Project precisa de ${units.length} controladora(s) e o modelo só tem ${devs.length}. Crie no VMP um projeto com pelo menos ${units.length} controladoras e use-o como modelo.`);
  }
  const warnings: string[] = [], missing = new Set<string>();
  let cabinets = 0;
  for (let k = 0; k < units.length; k++) {
    const u = units[k], dev = devs[k], at = outer.findIndex((e) => e.name === dev.path);
    if (at < 0) throw new Error(`O modelo não tem os dados da controladora ${dev.name || dev.path} (${dev.path}).`);
    const inner = readZip(outer[at].raw);
    const find = (suffix: string): number => inner.findIndex((e) => e.name.endsWith(suffix));
    const si = find('usrconfig/screenConfig.json');
    if (si < 0) throw new Error(`Falta o screenConfig.json na controladora ${dev.name || dev.path} do modelo.`);
    inner[si] = await withData(inner[si], rewriteScreenConfig(new TextDecoder().decode(await entryData(inner[si])), u.w, u.h, u.cabs, dev.mac));
    const sc = find('rvCardData/singleCabinetConfig.json');
    if (sc >= 0) inner[sc] = await withData(inner[sc], vmpSingleCabinetConfig(u.cabs, dev.mac, 8));
    const so = find('usrconfig/sourceConfig.json');
    if (so >= 0) {
      const t = new TextDecoder().decode(await entryData(inner[so]));
      inner[so] = await withData(inner[so], t.replace(/("InternalSource":\{[^}]*?"width":)\d+(,"height":)\d+/, `$1${u.w}$2${u.h}`));
    }
    const cc = find('customconfig/cabinetCustom.json');
    if (cc >= 0) {
      const lib = JSON.parse(new TextDecoder().decode(await entryData(inner[cc]))) as { width: number; height: number }[];
      for (const c of u.cabs) if (!lib.some((l) => l.width === c.w && l.height === c.h)) missing.add(`${c.w}×${c.h}`);
    }
    const data = writeZip(inner);
    outer[at] = { name: outer[at].name, method: 0, crc: crc32(data), csize: data.length, usize: data.length, raw: data };
    cabinets += u.cabs.length;
  }
  if (missing.size) warnings.push(`O modelo não tem na biblioteca de cabinets o tamanho ${[...missing].join(', ')} px: crie-o no VMP (biblioteca de cabinets) antes de enviar para a controladora.`);
  if (devs.length > units.length) warnings.push(`${devs.length - units.length} controladora(s) do modelo não usadas ficam como estavam.`);
  warnings.push('Só o layout foi reescrito: confirme o ecrã no VMP antes de enviar para as controladoras.');
  return { data: writeZip(outer), devices: units.length, cabinets, warnings };
}
