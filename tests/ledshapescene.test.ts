// A «forma LED» do 3D conta nos desenhos técnicos, na sombra da luz e no OBJ exportado, como um ledwall.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject } from '../src/core/model';
import { newPiece, newScreen } from '../src/core/ledproject';
import { sendShape } from '../src/core/ledshape3d';
import { buildView } from '../src/core/drawing';
import { blocked, occludersOf } from '../src/core/occlusion';
import { analyzeProject } from '../src/core/report';
import { sceneObj } from '../src/core/sceneexport';
import { piecesOf } from '../src/core/ledpieces';

const cat = new Catalog(JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb);
const special = piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8')));
const MG = 'yestech-mg10-19', TRI = 'yestech-mg12-26';

function withShape() {
  const p = emptyProject();
  const s = newScreen('Forma');
  s.pieces.push(newPiece(MG, 0, 0), newPiece(TRI, 500, 0));
  p.ledProject = { screens: [s], customCabinets: [], canvas: { gap: 0 } };
  const r = sendShape(p, cat, s.id, special);
  assert.ok(r.ok && r.item);
  r.item!.pos = [0, 1, 0];
  return { p, item: r.item! };
}

test('desenho: a forma LED aparece no alçado e a planta não tem NaN', () => {
  const { p } = withShape();
  const before = buildView(emptyProject(), analyzeProject(emptyProject(), cat), cat, 'front').prims.length;
  for (const kind of ['plan', 'front', 'side'] as const) {
    const v = buildView(p, analyzeProject(p, cat), cat, kind);
    assert.ok(v.prims.some((q) => q.k === 'poly' && q.layer === 'led'), `${kind}: há traço de LED`);
    assert.ok(!JSON.stringify(v.prims).includes('NaN'), kind);
  }
  assert.ok(buildView(p, analyzeProject(p, cat), cat, 'front').prims.length > before);
});

test('oclusão: a forma LED tapa a luz que passa por um dos seus cabinets', () => {
  const { p } = withShape();
  const occ = occludersOf(p, cat);
  // O cabinet retangular ocupa x ∈ [-0.5, 0], y ∈ [1, 1.5] em z = 0 (centrado em X no conjunto de 1 m).
  assert.equal(blocked(occ, [-0.25, 1.25, 5], [-0.25, 1.25, -5]), true, 'o raio atravessa o cabinet');
  assert.equal(blocked(occ, [3, 1.25, 5], [3, 1.25, -5]), false, 'longe da forma: livre');
});

test('OBJ: a forma LED sai como objeto com UV', () => {
  const { p } = withShape();
  const obj = sceneObj(p, cat);
  assert.match(obj, /^o Forma$/m);
  assert.ok((obj.match(/^f /gm) ?? []).length >= 2);
});
