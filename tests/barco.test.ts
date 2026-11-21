import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb, frameOf, projectorKg } from '../src/core/db';
import { emptyProject, newProjector } from '../src/core/model';
import { analyzeProject } from '../src/core/report';
import { buildView } from '../src/core/drawing';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const ids = (model: string) => cat.lensesFor(cat.projector(model)!).map((l) => l.id).sort();

const TLD_UDM = ['R9801414', 'R9801661', 'R9829997', 'R9862001', 'R9862005', 'R9862010', 'R9862020', 'R9862030', 'R9862040'];
const GLD = ['R9801719', 'R9801721', 'R9801722', 'R9801724'];
const TLD_FLM = ['R9829997', 'R9840775', 'R9862000', 'R9862005', 'R9862010', 'R9862020', 'R9862030', 'R9862040'];
const F80 = ['f80-q7', 'f80-q9', 'f80-q12', 'f80-4k7', 'f80-4k9', 'f80-4k12'];

test('Barco: lentes compatíveis por projetor novo', () => {
  assert.deepEqual(ids('udm-4k22'), TLD_UDM);
  for (const m of F80) assert.deepEqual(ids(m), GLD, m);
  for (const m of ['flm-hd20', 'flm-r22', 'rlm-w14']) assert.deepEqual(ids(m), TLD_FLM, m);
  assert.deepEqual(ids('hdx-w14'), ids('hdx-w20'));
  assert.ok(ids('hdx-w14').includes('R9801414') && ids('hdx-w14').includes('R9840775'));
  // Nenhuma lente de outra baioneta: as GLD não aparecem nos TLD+ e vice-versa.
  for (const g of GLD) assert.ok(!ids('udm-4k22').includes(g) && !ids('flm-hd20').includes(g));
});

test('Barco: throw ratio e lens shift por chip', () => {
  const gld = cat.lens('R9801724')!;
  assert.deepEqual(gld.tr[cat.projector('f80-q9')!.trCol], [0.85, 1.06]);
  assert.deepEqual(gld.tr[cat.projector('f80-4k12')!.trCol], [0.8, 1.0]);
  assert.deepEqual(cat.shiftRange(gld, cat.projector('f80-q9')!)!.v, [-110, 110]);
  assert.deepEqual(cat.shiftRange(gld, cat.projector('f80-4k12')!)!.v, [-102, 102]);
  const z = cat.lens('R9862005')!;
  assert.deepEqual(cat.shiftRange(z, cat.projector('flm-hd20')!)!.v, [-10, 110]);
  assert.deepEqual(cat.shiftRange(z, cat.projector('rlm-w14')!)!.h, [-30, 30]);
  assert.deepEqual(z.tr[cat.projector('flm-r22')!.trCol], [1.25, 1.6]);
  assert.equal(cat.shiftUnit(cat.projector('f80-q9')!), 'half');
});

test('Base de dados: nenhum projetor fica sem lentes e todas as fontes existem', () => {
  for (const p of db.projectors) {
    assert.ok(cat.lensesFor(p).length > 0, `${p.id} sem lentes`);
    for (const s of [...(p.src ?? []), ...(p.frame?.src ?? [])]) assert.ok(db.sources[s], `fonte ${s} de ${p.id}`);
  }
  for (const l of db.lenses) for (const s of l.src ?? []) assert.ok(db.sources[s], `fonte ${s} de ${l.id}`);
});

test('Frame de rigging: peso com e sem frame, integrado e modelo sem frame', () => {
  const udx = cat.projector('udx-4k22')!;
  assert.equal(projectorKg(udx, {}), 87.5 + 27);
  assert.equal(projectorKg(udx, { frame: false }), 87.5);
  assert.equal(projectorKg(cat.projector('udm-4k22'), {}), 48 + 23);
  const flm = cat.projector('flm-hd20')!;
  assert.equal(projectorKg(flm, { frame: false }), 99);
  assert.ok(frameOf(flm, { frame: false })?.integrated);
  assert.equal(projectorKg(cat.projector('rlm-w14'), { frame: true }), 33.5);
  assert.equal(frameOf(cat.projector('rlm-w14'), { frame: true }), undefined);
  assert.equal(projectorKg(undefined, {}), 0);
});

test('Frame de rigging: linha própria no material, peso no resultado e contorno no desenho', () => {
  const project = emptyProject();
  const p = newProjector(1, 'udm-4k22', 'R9862010');
  project.items.push(p);
  let a = analyzeProject(project, cat);
  const line = a.bom.find((l) => l.kind === 'Frame de rigging');
  assert.ok(line && line.qty === 1 && line.model.includes('UDM Multifunctional Frame'));
  assert.equal(a.projectors[0].weightKg, 71);
  assert.equal(a.projectors[0].frameKg, 23);
  const withFrame = buildView(project, a, cat, 'plan').prims.length;
  p.frame = false;
  a = analyzeProject(project, cat);
  assert.equal(a.bom.find((l) => l.kind === 'Frame de rigging'), undefined);
  assert.equal(a.projectors[0].weightKg, 48);
  assert.equal(a.projectors[0].frameName, '');
  assert.equal(withFrame - buildView(project, a, cat, 'plan').prims.length, 12);
  // Frame integrado (FLM) não gera linha de material.
  project.items.push(newProjector(2, 'flm-hd20', 'R9862010'));
  assert.equal(analyzeProject(project, cat).bom.find((l) => l.kind === 'Frame de rigging'), undefined);
});

test('Lente incompatível avisa; modelo desconhecido não rebenta', () => {
  const project = emptyProject();
  project.items.push(newProjector(1, 'f80-q9', 'R9862005'));
  const a = analyzeProject(project, cat);
  assert.ok(a.warnings.some((w) => w.text.includes('não é compatível')));
  project.items.push(newProjector(2, 'modelo-que-nao-existe', 'R9862005'));
  assert.doesNotThrow(() => analyzeProject(project, cat));
});
