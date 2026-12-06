import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { LedScreen, newPiece, newScreen, setSpecialPieces } from '../src/core/ledproject';
import { ledUnits } from '../src/core/ledunits';
import { ledSrcx, srcxScene } from '../src/core/ledsrcx';
import { entryData, readZip } from '../src/core/zipread';

const cat = new Catalog(JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb);
setSpecialPieces(piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8'))));
const tpl = new Uint8Array(readFileSync(new URL('./fixtures/srcx/iapmei.srcx', import.meta.url)));
const MG = 'yestech-mg10-19';
const mk = (name: string, c: number, r: number): LedScreen => {
  const s = newScreen(name);
  for (let j = 0; j < r; j++) for (let i = 0; i < c; i++) s.pieces.push(newPiece(MG, i * 500, j * 500));
  s.wiring = { processor: 'novastar-mctrl4k' };
  return s;
};
const proj = (...s: LedScreen[]) => ({ ...emptyProject(), ledProject: { screens: s } });
const dec = (b: Uint8Array): string => new TextDecoder().decode(b);
const top = (blk: string, t: string): number => +new RegExp(`<${t}>(-?\\d+)</${t}>`).exec(blk.replace(/<DevicePortDistribution>[\s\S]*?<\/DevicePortDistribution>/, '').replace(/<DeviceBaseInfo>[\s\S]*?<\/DeviceBaseInfo>/, ''))![1];
const blocks = (xml: string): string[] => [...xml.matchAll(/<CabinetInfo>[\s\S]*?<\/CabinetInfo>/g)].map((m) => m[0]);
const sceneOf = async (zip: Uint8Array): Promise<string> => { const e = readZip(zip).find((x) => /^SceneInfo_.*\.xml$/.test(x.name))!; return dec(await entryData(e)); };

test('srcx: reproduz os cabinets do SmartLCT (porta, ligação, posição) a partir dos mesmos dados', async () => {
  const orig = await sceneOf(tpl), bs = blocks(orig);
  assert.equal(bs.length, 84);
  const cabs = bs.map((b) => ({ port: top(b, 'Port'), idx: top(b, 'Connect'), x: top(b, 'ScenePosX'), y: top(b, 'ScenePosY'), w: top(b, 'Width'), h: top(b, 'Height') }));
  const out = await srcxScene(tpl, cabs);
  const key = (b: string): string => `${top(b, 'Port')}/${top(b, 'Connect')}`;
  const a = new Map(bs.map((b) => [key(b), b])), g = new Map(blocks(out.xml).map((b) => [key(b), b]));
  assert.equal(g.size, 84);
  for (const [k, b] of a) assert.equal(g.get(k), b, `cabinet ${k}`);
  assert.ok(out.xml.startsWith(orig.slice(0, orig.indexOf('<CabinetInfo>'))), 'cabeçalho igual');
  assert.ok(out.xml.endsWith(orig.slice(orig.lastIndexOf('</CabinetInfo>'))), 'rodapé igual (com as mudanças de linha do SmartLCT)');
});

test('srcx: o centro de rotação segue a posição e o tamanho do cabinet', async () => {
  const out = await srcxScene(tpl, [{ port: 2, idx: 3, x: 400, y: 600, w: 256, h: 128 }]);
  const b = blocks(out.xml)[0];
  assert.deepEqual([top(b, 'Port'), top(b, 'Connect'), top(b, 'ScenePosX'), top(b, 'ScenePosY'), top(b, 'Width'), top(b, 'Height'), top(b, 'RotationCenterX'), top(b, 'RotationCenterY')], [2, 3, 400, 600, 256, 128, 528, 664]);
});

test('srcx: ordena por porta e ligação', async () => {
  const out = await srcxScene(tpl, [{ port: 1, idx: 0, x: 0, y: 0, w: 192, h: 192 }, { port: 0, idx: 1, x: 0, y: 0, w: 192, h: 192 }, { port: 0, idx: 0, x: 0, y: 0, w: 192, h: 192 }]);
  assert.deepEqual(blocks(out.xml).map((b) => `${top(b, 'Port')}/${top(b, 'Connect')}`), ['0/0', '0/1', '1/0']);
});

test('srcx: um .srcx por controladora, com o modelo intacto e só o layout trocado', async () => {
  const p = proj(mk('A', 10, 4), mk('B', 10, 4)), us = ledUnits(p, cat), r = await ledSrcx(p, cat, tpl);
  assert.equal(r.files.length, us.length);
  assert.ok(us.length >= 2);
  const zin = readZip(tpl);
  for (let i = 0; i < us.length; i++) {
    const z = readZip(r.files[i].data);
    assert.deepEqual(z.map((e) => e.name), zin.map((e) => e.name), 'mesmos ficheiros do modelo');
    assert.equal(blocks(await sceneOf(r.files[i].data)).length, us[i].cabs.length);
    for (const name of ['Device/Device_0.xml', 'colorcfg.xml', 'BackInfo.xml']) {
      const a = z.find((e) => e.name === name)!, b = zin.find((e) => e.name === name)!;
      assert.deepEqual(a.raw, b.raw, `${name} intacto`);
    }
  }
  assert.match(r.files[0].name, /^Controladora 1[ A-Za-z0-9._-]*\.srcx$/);
});

test('srcx: avisa se o tamanho dos cabinets do projeto difere do cabinet do modelo', async () => {
  const r = await ledSrcx(proj(mk('A', 8, 4)), cat, tpl);
  assert.ok(r.warnings.some((w) => /192/.test(w) && /256/.test(w)), r.warnings.join('|'));
});

test('srcx: sem peças, ou com algo que não é um .srcx, dá erro claro', async () => {
  await assert.rejects(ledSrcx(proj(newScreen('V')), cat, tpl), /peças/i);
  await assert.rejects(ledSrcx(proj(mk('A', 8, 4)), cat, new TextEncoder().encode('não é zip')), /zip|srcx/i);
});
