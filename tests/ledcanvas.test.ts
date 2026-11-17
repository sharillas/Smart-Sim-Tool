import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, emptyProject, parseProject } from '../src/core/model';
import { autoLayout, canvasSize, canvasWalls, ledCanvasOf, overlaps, placeWalls, resolumeXml, snapPlace } from '../src/core/ledcanvas';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const wall = (id: string, x: number, y: number, cols = 4, rows = 3): LedWallItem => ({
  id, type: 'ledwall', name: id, panel: 'traulux-trent-26-reto', cols, rows, curveDeg: 0, brightnessPct: 100, pos: [x, y, 0], rot: [0, 0, 0],
});
const proj = (...ws: LedWallItem[]) => { const p = emptyProject(); p.items = ws; return p; };

test('Canvas LED: layout automático pela posição na sala', () => {
  // Painel de 192×192 px, 0,5 m: parede 4×3 = 768×576 px, 1,5 m de altura.
  const p = proj(wall('dir', 5, 2), wall('esq', -5, 2), wall('cima', 0, 6, 8, 2));
  const C = ledCanvasOf(p);
  const ws = canvasWalls(p, cat, C);
  assert.deepEqual(ws.find((w) => w.id === 'esq'), { id: 'esq', name: 'esq', w: 768, h: 576, cx: -5, cy: 2, hm: 1.5 });
  const L = autoLayout(ws, 0);
  assert.deepEqual(L.cima, { x: 0, y: 0 }, 'a mais alta fica na primeira linha');
  assert.deepEqual(L.esq, { x: 0, y: 384 });
  assert.deepEqual(L.dir, { x: 768, y: 384 }, 'da esquerda para a direita, encostadas');
  assert.deepEqual(autoLayout(ws, 10).dir, { x: 778, y: 394 });
  const pl = placeWalls(ws, C);
  assert.deepEqual(canvasSize(pl, C), [1536, 960]);
  assert.deepEqual(canvasSize(pl, { width: 1920, height: 1080 }), [1920, 1080]);
  assert.deepEqual(canvasSize(pl, { width: 1000, height: 0 }), [1536, 960], 'tamanho fixo menor é ignorado');
  assert.equal(overlaps(pl).length, 0);
});

test('Canvas LED: posições manuais, exclusões, sobreposições e encaixe', () => {
  const p = proj(wall('a', 0, 2), wall('b', 9, 2));
  p.ledCanvas = { layout: 'manual', place: { a: { x: 100, y: 0 }, b: { x: 500, y: 50 } } };
  const C = ledCanvasOf(p);
  assert.equal(C.gap, 0, 'o resto vem por omissão');
  const pl = placeWalls(canvasWalls(p, cat, C), C);
  assert.deepEqual(pl.map((w) => [w.x, w.y]), [[100, 0], [500, 50]]);
  assert.deepEqual(overlaps(pl), [['a', 'b']]);
  // Parede sem posição manual cai no automático; excluída sai do canvas.
  const q = proj(wall('a', 0, 2), wall('b', 9, 2), wall('c', 20, 2));
  q.ledCanvas = { layout: 'manual', place: { a: { x: 0, y: 0 } }, exclude: ['c'] };
  const qc = ledCanvasOf(q);
  assert.deepEqual(placeWalls(canvasWalls(q, cat, qc), qc).map((w) => [w.id, w.x]), [['a', 0], ['b', 768]]);
  // Encaixe: a 5 px da aresta direita da outra parede, encosta.
  const [a, b] = pl;
  assert.deepEqual(snapPlace({ x: 873, y: 3 }, b, [a], 10), { x: 868, y: 0 });
  assert.deepEqual(snapPlace({ x: 900, y: 40 }, b, [a], 10), { x: 900, y: 40 });
  // Gravado e lido com o projeto.
  const r = parseProject(JSON.stringify(p));
  assert.deepEqual(ledCanvasOf(r).place.b, { x: 500, y: 50 });
});

test('Canvas LED: XML do Resolume com uma slice por parede', () => {
  const p = proj(wall('esq', -5, 2), wall('dir & <1>', 5, 2));
  const C = ledCanvasOf(p);
  const pl = placeWalls(canvasWalls(p, cat, C), C);
  const xml = resolumeXml('Show "A"', canvasSize(pl, C), pl);
  assert.match(xml, /^<\?xml version="1.0" encoding="utf-8"\?>/);
  assert.match(xml, /<XmlState name="Show &quot;A&quot;">/);
  assert.match(xml, /<InputSize name="0:1" width="1536" height="576"\/>/);
  assert.match(xml, /<OutputDeviceVirtual name="Virtual" deviceId="Virtual" idHash="0" width="1536" height="576">/);
  assert.equal(xml.match(/<Slice /g)?.length, 2);
  assert.match(xml, /value="dir &amp; &lt;1&gt;"/, 'nomes escapados');
  // Segunda parede: entrada = saída em x 768..1536.
  const second = xml.slice(xml.lastIndexOf('<Slice '));
  for (const tag of ['InputRect', 'OutputRect']) {
    const blk = second.slice(second.indexOf(`<${tag}`), second.indexOf(`</${tag}>`));
    assert.deepEqual([...blk.matchAll(/<v x="(\d+)" y="(\d+)"\/>/g)].map((m) => [+m[1], +m[2]]), [[768, 0], [1536, 0], [1536, 576], [768, 576]]);
  }
  assert.equal(second.match(/<v /g)?.length, 4 + 4 + 16 + 8, 'rects, bezier 4×4 e homografia');
  // Bem formado: todas as tags abertas fecham.
  const open = [...xml.matchAll(/<([A-Za-z]+)[^>]*?(\/?)>/g)].filter((m) => !m[2]).map((m) => m[1]);
  const close = [...xml.matchAll(/<\/([A-Za-z]+)>/g)].map((m) => m[1]);
  assert.deepEqual(open.sort(), close.sort());
});
