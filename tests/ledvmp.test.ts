import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { LedScreen, newPiece, newScreen, setSpecialPieces } from '../src/core/ledproject';
import { ledUnits } from '../src/core/ledunits';
import { ledVmp, vmpCabinets, vmpSingleCabinetConfig } from '../src/core/ledvmp';
import { deflateEntry, entryData, readZip, writeZip, type ZipEntry } from '../src/core/zipread';

const cat = new Catalog(JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb);
setSpecialPieces(piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8'))));
const fx = (n: string): string => readFileSync(new URL(`./fixtures/vmp/${n}`, import.meta.url), 'utf8');
const MG = 'yestech-mg10-19';
const mk = (name: string, c: number, r: number): LedScreen => {
  const s = newScreen(name);
  for (let j = 0; j < r; j++) for (let i = 0; i < c; i++) s.pieces.push(newPiece(MG, i * 500, j * 500));
  s.wiring = { processor: 'novastar-mctrl4k' };
  return s;
};
const proj = (...s: LedScreen[]) => ({ ...emptyProject(), ledProject: { screens: s } });
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const dec = (b: Uint8Array): string => new TextDecoder().decode(b);

// Cabinets do VMP tal como o VMP os gravou (QSP_2026, MX40 Pro): texto cru, porque os IDs passam de 2^53.
const rawCabinets = (name: string): string => { const t = fx(name), i = t.indexOf('"cabinets":['); return t.slice(i + 11, t.indexOf(']', i) + 1); };
const fromTemplate = (name: string) => [...rawCabinets(name).matchAll(/"connectID":(\d+),"outputID":(\d+),"pageID":0,"position":\{"x":(\d+),"y":(\d+)\},"size":\{"width":(\d+),"height":(\d+)\}/g)]
  .map((m) => ({ port: +m[2] - 2048, idx: +m[1], x: +m[3], y: +m[4], w: +m[5], h: +m[6] }));

test('vmp: reproduz exatamente os cabinets que o VMP gravou (MX40 Pro da esquerda e do centro)', () => {
  for (const [file, mac] of [['qsp_left_screenConfig.json', '00:11:22:33:38:11'], ['qsp_cl_screenConfig.json', '00:11:22:33:38:12']]) {
    const cabs = fromTemplate(file);
    assert.ok(cabs.length > 90);
    assert.equal(vmpCabinets(cabs, mac, 8), rawCabinets(file), file);
  }
});

test('vmp: cabinetID = MAC (3 últimos bytes) << 32 | placa de saída << 24 | porta << 16 | posição na cadeia, sem perder bits', () => {
  const t = vmpCabinets([{ port: 3, idx: 5, x: 10, y: 20, w: 192, h: 192 }], '00:11:22:33:38:11', 8);
  assert.ok(t.includes(`"cabinetID":${(0x333811n << 32n) | (8n << 24n) | (3n << 16n) | 5n}`));
  assert.ok(t.includes('"outputID":2051') && t.includes('"connectID":5') && t.includes('"position":{"x":10,"y":20}'));
});

test('vmp: ordena por saída e posição na cadeia, como o VMP', () => {
  const t = vmpCabinets([{ port: 1, idx: 0, x: 0, y: 0, w: 1, h: 1 }, { port: 0, idx: 1, x: 0, y: 0, w: 1, h: 1 }, { port: 0, idx: 0, x: 0, y: 0, w: 1, h: 1 }], '00:11:22:33:38:11', 8);
  assert.deepEqual([...t.matchAll(/"outputID":(\d+),"pageID"/g)].map((m) => +m[1]), [2048, 2048, 2049]);
  assert.deepEqual([...t.matchAll(/"connectID":(\d+)/g)].map((m) => +m[1]), [0, 1, 0]);
});

test('vmp: singleCabinetConfig agrupa os IDs por tamanho, como o VMP', () => {
  const cabs = fromTemplate('qsp_left_screenConfig.json');
  assert.equal(vmpSingleCabinetConfig(cabs, '00:11:22:33:38:11', 8).replace(/\[[\d,]+\]/, (m) => `[${m.slice(1, -1).split(',').length}]`), fx('qsp_left_singleCabinetConfig.json').replace(/\[[\d,]+\]/, (m) => `[${m.slice(1, -1).split(',').length}]`));
  const ids = (s: string): bigint[] => (s.match(/\[([\d,]+)\]/)![1].split(',').map(BigInt)).sort((a, b) => (a < b ? -1 : 1));
  assert.deepEqual(ids(vmpSingleCabinetConfig(cabs, '00:11:22:33:38:11', 8)), ids(fx('qsp_left_singleCabinetConfig.json')));
  const mixed = vmpSingleCabinetConfig([{ port: 0, idx: 0, x: 0, y: 0, w: 192, h: 192 }, { port: 0, idx: 1, x: 0, y: 0, w: 128, h: 128 }], '00:11:22:33:38:11', 8);
  assert.equal((mixed.match(/"sizeInfo"/g) ?? []).length, 2);
});

// Modelo mínimo com a estrutura do VMP: check.xml + um zip por controladora com screenConfig, singleCabinetConfig, sourceConfig e dados binários.
async function template(n: number, sizes: number[] = [192, 128]): Promise<{ bytes: Uint8Array; bin: Uint8Array }> {
  const bin = new Uint8Array(5000).map((_, i) => (i * 7) & 255);
  const dev = (i: number): string => `<Device><DeviceDataFilePath>10.0.0.${i}_project_</DeviceDataFilePath><Screens><Screen name="S"/></Screens><DeviceName>MX${i}</DeviceName><DeviceMAC>00:11:22:33:38:${(0x11 + i).toString(16)}</DeviceMAC></Device>`;
  const check = `<ProjectConfig><Devices DeviceNumber="${n}">${Array.from({ length: n }, (_, i) => dev(i)).join('')}</Devices></ProjectConfig>`;
  const entries: ZipEntry[] = [await deflateEntry('check.xml', enc(check))];
  for (let i = 0; i < n; i++) {
    const inner = writeZip([
      await deflateEntry('controller3.1/usrconfig/screenConfig.json', enc(fx('qsp_left_screenConfig.json'))),
      await deflateEntry('rvCardData/singleCabinetConfig.json', enc(fx('qsp_left_singleCabinetConfig.json'))),
      await deflateEntry('controller3.1/usrconfig/sourceConfig.json', enc('{"InternalSource":{"type":0,"id":0,"width":2880,"height":1728,"refreshrate":50}}')),
      await deflateEntry('customconfig/cabinetCustom.json', enc(JSON.stringify(sizes.map((w, id) => ({ id: id + 1, width: w, height: w }))))),
      await deflateEntry('rvCardData/cards/1customBase.bin', bin),
    ]);
    entries.push({ name: `10.0.0.${i}_project_`, method: 0, crc: 0, csize: inner.length, usize: inner.length, raw: inner });
  }
  return { bytes: writeZip(entries), bin };
}
const openDev = async (data: Uint8Array, i: number): Promise<Map<string, Uint8Array>> => {
  const e = readZip(data).find((x) => x.name === `10.0.0.${i}_project_`)!;
  return new Map(await Promise.all(readZip(e.raw).map(async (x): Promise<[string, Uint8Array]> => [x.name, await entryData(x)])));
};

test('vmp: reescreve o layout de cada controladora do modelo e deixa o resto intacto', async () => {
  const p = proj(mk('A', 8, 4)), [u] = ledUnits(p, cat), t = await template(2);
  const r = await ledVmp(p, cat, t.bytes);
  assert.equal(r.cabinets, 32);
  const d0 = await openDev(r.data, 0), sc = dec(d0.get('controller3.1/usrconfig/screenConfig.json')!);
  assert.equal((sc.match(/"cabinetID"/g) ?? []).length, 32);
  assert.ok(sc.includes(`"size":{"width":${u.w},"height":${u.h}}`), 'canvas com o tamanho da região');
  assert.ok(sc.includes('"screenID":"{a7bb2794-d549-4113-97c1-08b28551f366}"'), 'mantém o ecrã do modelo');
  assert.ok(sc.includes(`"cabinetID":${(0x333811n << 32n) | (8n << 24n)}`), 'ID do primeiro cabinet com o MAC da controladora 0');
  assert.deepEqual(d0.get('rvCardData/cards/1customBase.bin'), t.bin, 'dados binários intactos');
  assert.ok(dec(d0.get('controller3.1/usrconfig/sourceConfig.json')!).includes(`"width":${u.w},"height":${u.h}`), 'fonte interna com o tamanho do canvas');
  assert.equal((dec(d0.get('rvCardData/singleCabinetConfig.json')!).match(/\d{12,}/g) ?? []).length, 32);
});

test('vmp: a segunda controladora do modelo recebe a segunda do projeto, com o seu MAC', async () => {
  const p = proj(mk('A', 10, 4), mk('B', 10, 4)), us = ledUnits(p, cat), t = await template(us.length);
  assert.ok(us.length >= 2);
  const r = await ledVmp(p, cat, t.bytes);
  const d1 = dec((await openDev(r.data, 1)).get('controller3.1/usrconfig/screenConfig.json')!);
  assert.equal((d1.match(/"cabinetID"/g) ?? []).length, us[1].cabs.length);
  assert.ok(d1.includes(`"cabinetID":${(0x333812n << 32n) | (8n << 24n)}`));
});

test('vmp: com mais controladoras do que o modelo tem dá erro que diz quantas faltam', async () => {
  const p = proj(mk('A', 10, 4), mk('B', 10, 4)), us = ledUnits(p, cat), t = await template(1);
  await assert.rejects(ledVmp(p, cat, t.bytes), (e: Error) => e.message.includes(String(us.length)) && e.message.includes('1'));
});

test('vmp: controladoras a mais no modelo ficam como estão, com aviso', async () => {
  const p = proj(mk('A', 8, 4)), t = await template(3), r = await ledVmp(p, cat, t.bytes);
  assert.ok(r.warnings.some((w) => /não usadas|sobram|a mais/i.test(w)));
  const d2 = await openDev(r.data, 2), orig = await openDev(t.bytes, 2);
  assert.deepEqual(d2.get('controller3.1/usrconfig/screenConfig.json'), orig.get('controller3.1/usrconfig/screenConfig.json'));
});

test('vmp: avisa quando o tamanho de um cabinet não existe na biblioteca do modelo', async () => {
  const p = proj(mk('A', 8, 4)), t = await template(1), r = await ledVmp(p, cat, t.bytes);
  assert.ok(r.warnings.some((w) => /biblioteca|cabinetCustom|tamanho/i.test(w)), r.warnings.join('|'));
});

test('vmp: não avisa quando o tamanho do cabinet existe na biblioteca do modelo', async () => {
  const p = proj(mk('A', 8, 4)), r = await ledVmp(p, cat, (await template(1, [192, 256])).bytes);
  assert.ok(!r.warnings.some((w) => /biblioteca|cabinetCustom|tamanho/i.test(w)), r.warnings.join('|'));
});

test('vmp: sem peças ou com um ficheiro que não é projeto do VMP dá erro claro', async () => {
  const t = await template(1);
  await assert.rejects(ledVmp(proj(newScreen('V')), cat, t.bytes), /peças/i);
  await assert.rejects(ledVmp(proj(mk('A', 8, 4)), cat, enc('isto não é um zip')), /zip|nprj/i);
  await assert.rejects(ledVmp(proj(mk('A', 8, 4)), cat, writeZip([await deflateEntry('x.txt', enc('x'))])), /check\.xml/);
});
