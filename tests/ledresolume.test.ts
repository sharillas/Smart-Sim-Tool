import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { LedScreen, cabinetList, newPiece, newScreen, setSpecialPieces } from '../src/core/ledproject';
import { layoutCanvas } from '../src/core/ledprojectcanvas';
import { ledResolume, ledResolumeXml } from '../src/core/ledresolume';

const cat = new Catalog(JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb);
setSpecialPieces(piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8'))));
const MG = 'yestech-mg10-19';
const mk = (name: string, c: number, r: number): LedScreen => {
  const s = newScreen(name);
  for (let j = 0; j < r; j++) for (let i = 0; i < c; i++) s.pieces.push(newPiece(MG, i * 500, j * 500));
  s.wiring = { processor: 'novastar-mctrl4k' };
  return s;
};
const proj = (...s: LedScreen[]) => ({ ...emptyProject(), ledProject: { screens: s } });

test('Resolume: o canvas tem o tamanho do canvas do LED Project e cada slice cabe nele', () => {
  const p = proj(mk('A', 8, 4), mk('B', 6, 4));
  const r = ledResolume(p, cat)!;
  const lay = layoutCanvas(p.ledProject.screens, cabinetList(p, cat), 0);
  assert.deepEqual(r.size, [lay.w, lay.h]);
  assert.equal(r.slices.length, 1, 'cabem numa só controladora (3584 px)');
  for (const s of r.slices) assert.ok(s.x >= 0 && s.y >= 0 && s.w > 0 && s.h > 0 && s.x + s.w <= r.size[0] && s.y + s.h <= r.size[1], s.name);
});

test('Resolume: uma slice por controladora, nomeada com a fonte e a controladora', () => {
  const p = proj(mk('A', 8, 4));
  const r = ledResolume(p, cat)!;
  assert.equal(r.slices.length, 1);
  assert.ok(/^Source A #1/.test(r.slices[0].name), r.slices[0].name);
  assert.deepEqual([r.slices[0].x, r.slices[0].y, r.slices[0].w, r.slices[0].h], [0, 0, 2048, 1024]);
});

test('Resolume: quando o canvas passa o sinal da controladora há uma slice por controladora, lado a lado', () => {
  const p = proj(mk('A', 10, 4), mk('B', 10, 4)), r = ledResolume(p, cat)!;
  assert.equal(r.size[0], 5120);
  assert.ok(r.slices.length >= 2, `${r.slices.length}`);
  const sorted = [...r.slices].sort((a, b) => a.x - b.x);
  assert.equal(sorted[0].x, 0);
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i].x >= sorted[i - 1].x + sorted[i - 1].w - 1e-9, 'sem sobreposição');
  assert.equal(sorted.reduce((t, x) => t + x.w, 0), 5120);
});

test('Resolume: sem peças não há preset', () => {
  assert.equal(ledResolume(proj(newScreen('V')), cat), null);
});

test('Resolume: o XML leva o canvas, uma Slice por região e escapa o nome', () => {
  const p = proj(mk('A', 8, 4), mk('B', 6, 4)), r = ledResolume(p, cat)!;
  const xml = ledResolumeXml('Show <1>', r);
  assert.ok(xml.includes(`<InputSize name="0:1" width="${r.size[0]}" height="${r.size[1]}"/>`));
  assert.equal((xml.match(/<Slice /g) ?? []).length, r.slices.length);
  assert.ok(xml.includes('Show &lt;1&gt;') && !xml.includes('Show <1>'));
});
