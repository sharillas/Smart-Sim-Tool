import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { dot, mulMV, rotYXZ } from '../src/core/math';
import { ProjectorItem, SurfaceItem, emptyProject } from '../src/core/model';
import { facade, immersiveRoom } from '../src/core/presets';
import { resolumeProjection, resolumeProjectionXml } from '../src/core/resolumeproj';
import { analyzeProjector } from '../src/core/coverage';
import { surfaceSize, surfaceWorld } from '../src/core/surface';
import { tileLabel } from '../src/core/ledpattern';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const near = (a: number, b: number, tol: number, msg?: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} esperado ${b} ± ${tol}, obtido ${a}`);

test('Sala imersiva: todas as superfícies viradas para o centro da sala', () => {
  const room = immersiveRoom({ width: 12, depth: 8, height: 4, name: 'S', walls: { front: true, left: true, right: true, back: true, floor: true, ceiling: true } });
  assert.equal(room.length, 6);
  const center = [0, 2, 0];
  for (const s of room) {
    const n = mulMV(rotYXZ(s.rot[0], s.rot[1], s.rot[2]), [0, 0, 1]);
    const toC = [center[0] - s.pos[0], center[1] - s.pos[1], center[2] - s.pos[2]] as [number, number, number];
    assert.ok(dot(n, toC) > 0, `${s.name} virada para dentro`);
  }
  // Os cantos encontram-se: a parede esquerda vai do fundo (z = −4) à frente (z = +4).
  const left = room.find((s) => s.name.endsWith('esquerda'))!;
  const zs = [0, 1].map((u) => surfaceWorld(left, u, 0.5).p[2]).sort((a, b) => a - b);
  near(zs[0], -4, 1e-9); near(zs[1], 4, 1e-9);
  const floor = room.find((s) => s.name.endsWith('chão'))!;
  near(surfaceWorld(floor, 0.5, 0.5).p[1], 0, 1e-9);
});

test('Fachada: um plano por andar, empilhados sem folgas', () => {
  const f = facade({ width: 20, floors: 3, groundH: 4, floorH: 3, split: true, distance: 2, name: 'F' });
  assert.equal(f.length, 4);
  let top = 0;
  for (const s of f) {
    near(s.pos[1] - s.height / 2, top, 1e-9, `${s.name} começa onde acaba o de baixo`);
    top = s.pos[1] + s.height / 2;
    near(s.pos[2], -2, 1e-9);
  }
  near(top, 13, 1e-9);
  assert.equal(facade({ width: 20, floors: 3, groundH: 4, floorH: 3, split: false, distance: 0, name: 'F' })[0].height, 13);
});

test('Resolume (projeção): ecrã por projetor e warper que leva o conteúdo ao raster', () => {
  const s: SurfaceItem = { id: 's', type: 'surface', name: 'Tela', shape: 'plane', width: 10, height: 3.5, radius: 0, arcDeg: 0, convex: false, twoSided: false, gain: 1, pos: [0, 3.25, 0], rot: [0, 0, 0] };
  const p: ProjectorItem = { id: 'p', type: 'projector', name: 'P1', model: 'pt-rq25k', lens: 'ET-D75LE20', zoom: 0.5, shiftV: 0, shiftH: 0, color: '#fff', on: true, pos: [0, 3.25, 14], rot: [0, 0, 0] };
  const proj = { ...emptyProject(), items: [s, p] };
  const r = resolumeProjection(proj, cat);
  assert.equal(r.slices.length, 1);
  near(r.size[0] / r.size[1], surfaceSize(s).w / surfaceSize(s).h, 0.01, 'composição com a proporção da tela');
  const sl = r.slices[0], a = analyzeProjector(p, proj, cat);
  // A imagem (≈ 7 m) cabe na tela de 10 m: a entrada é a faixa do meio, com a altura toda da tela.
  near(sl.input.w / r.size[0], a.imageWidth! / 10, 0.07);
  // O centro da grelha cai no centro do raster; os cantos da entrada caem perto dos cantos da imagem (em X).
  const c = sl.grid[Math.floor(sl.grid.length / 2)];
  near(c[0], sl.res[0] / 2, sl.res[0] * 0.01); near(c[1], sl.res[1] / 2, sl.res[1] * 0.01);
  near(sl.grid[0][0], 0, sl.res[0] * 0.07);
  const xml = resolumeProjectionXml('T', r);
  assert.match(xml, /<Screen name="P1"/);
  assert.match(xml, /<BezierWarper controlWidth="5" controlHeight="5">/);
  assert.match(xml, new RegExp(`OutputDeviceVirtual name="P1" deviceId="Virtual" idHash="0" width="${sl.res[0]}" height="${sl.res[1]}"`));
});

test('Numeração dos painéis a partir de baixo (1.1 em baixo à esquerda)', () => {
  assert.equal(tileLabel(0, 4, 3, 'colrowUp'), '1.1');
  assert.equal(tileLabel(4 * 2 + 3, 4, 3, 'colrowUp'), '4.3');
  assert.equal(tileLabel(0, 4, 3, 'colrow'), '1,3', 'a convenção antiga conta de cima');
});
