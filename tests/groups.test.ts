import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoProject, newStage, newTruss } from '../src/core/model';
import { moveTogether, nextGroupName, selectionIds } from '../src/core/groups';
import { analyzeStage, stairLayout } from '../src/core/stagedex';

test('grupos: escolher um objeto do grupo escolhe o grupo; os outros seguem o principal', () => {
  const p = demoProject();
  const a = newTruss(1, 'prolyte-h30v'), b = newTruss(2, 'prolyte-h30v'), c = newTruss(3, 'prolyte-h30v');
  a.pos = [0, 4, 0]; b.pos = [2, 4, 0]; c.pos = [0, 4, 3];
  p.items.push(a, b, c);
  assert.equal(nextGroupName(p.items), 'Grupo 1');
  a.group = b.group = 'Grupo 1';
  assert.equal(nextGroupName(p.items), 'Grupo 2');
  assert.deepEqual(selectionIds(p.items, a.id), [a.id, b.id]);
  // Ctrl + clique junta um objeto de fora do grupo; ids que já não existem saem.
  assert.deepEqual(selectionIds(p.items, b.id, [c.id, 'apagado']), [b.id, c.id, a.id]);
  assert.deepEqual(selectionIds(p.items, null), []);

  // Translação: a mesma para todos; o trancado fica.
  c.locked = true;
  moveTogether(p.items, [a.id, b.id, c.id], a.id, [1, 5, -2], a.rot);
  a.pos = [1, 5, -2];
  assert.deepEqual(b.pos, [3, 5, -2]);
  assert.deepEqual(c.pos, [0, 4, 3]);

  // Rodar o principal 90° em yaw: o outro roda à volta dele e ganha os mesmos 90°.
  moveTogether(p.items, [a.id, b.id], a.id, a.pos, [90, 0, 0]);
  a.rot = [90, 0, 0];
  assert.deepEqual(b.pos, [1, 5, -4]);
  assert.equal(b.rot[0], 90);
});

test('estrados: alcatifa, sem pés e escada sem corrimões', () => {
  const st = newStage(1, 'topline-20x10');
  st.pos[1] = 1; st.stairs = 'front';
  assert.equal(stairLayout(st)!.handrails.length, 2);
  st.stair = { handrail: false };
  assert.equal(stairLayout(st)!.handrails.length, 0);
  st.carpet = '#a3151a';
  const r = analyzeStage(st);
  assert.ok(r.bom.some((b) => b.name === 'Alcatifa vermelha (m²)' && b.qty === Math.ceil(r.areaM2)));
  assert.ok(r.bom.some((b) => b.name.startsWith('Perna StageDex')));
  // Sem pés: tampo à altura do deck, zero pernas e sem avisos de pernas.
  st.noLegs = true; st.stairs = 'none'; st.pos[1] = r.deck.t;
  const f = analyzeStage(st);
  assert.equal(f.legs, 0);
  assert.ok(!f.bom.some((b) => b.name.startsWith('Perna')));
  assert.ok(!f.warnings.some((w) => /perna/i.test(w)));
  assert.ok(f.weightKg < r.weightKg);
});
