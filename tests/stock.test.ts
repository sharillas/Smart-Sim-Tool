import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { demoProject } from '../src/core/model';
import { analyzeProject } from '../src/core/report';
import { resolveOptics } from '../src/core/optics';

const load = (f: string) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const db = load('equipment-stock.json') as EquipmentDb, full = load('equipment.json') as EquipmentDb, stock = load('stock.json');
const cat = new Catalog(db);

test('stock: a base de dados da aplicação só tem os projetores e lentes em stock', () => {
  assert.deepEqual(db.projectors.map((p) => p.id).sort(), Object.keys(stock.projectors).sort());
  assert.equal(db.projectors.length, 17);
  assert.deepEqual(db.lenses.map((l) => l.id).sort(), [...Object.keys(stock.lenses), ...stock.builtin].sort());
  for (const p of db.projectors) assert.equal(p.stock, stock.projectors[p.id], p.model);
  for (const l of db.lenses) assert.equal(l.stock, stock.lenses[l.id], l.model);
  // Painéis LED e dispositivos AV não mudam; o catálogo completo continua a existir.
  assert.equal(db.led.length, full.led.length);
  assert.equal(db.devices.length, full.devices.length);
  assert.ok(full.projectors.length > db.projectors.length);
});

test('stock: todos os projetores têm lente compatível e todas as lentes servem em algum projetor', () => {
  const used = new Set<string>();
  for (const p of db.projectors) {
    const ls = cat.lensesFor(p);
    assert.ok(ls.length >= 1, `${p.model} sem lentes`);
    for (const l of ls) { used.add(l.id); const [a, b] = l.tr[p.trCol]; assert.ok(a > 0 && b >= a, `${p.model} / ${l.model}`); }
    for (const s of p.src ?? []) assert.ok(db.sources[s], `fonte em falta: ${s}`);
  }
  assert.deepEqual(db.lenses.filter((l) => !used.has(l.id)).map((l) => l.id), []);
  for (const l of db.lenses) for (const s of l.src ?? []) assert.ok(db.sources[s], `fonte em falta: ${s}`);
  // Lente fixa: o projetor só aceita a sua; série F500: as motorizadas e as manuais, por modelo.
  assert.deepEqual(cat.lensesFor(cat.projector('vpl-phz10')!).map((l) => l.id), ['VPL-PHZ10-FIX']);
  const ids = (id: string) => cat.lensesFor(cat.projector(id)!).map((l) => l.id).sort();
  assert.ok(ids('vpl-fh500l').includes('VPLL-ZP41') && !ids('vpl-fhz700l').includes('VPLL-ZP41'));
  // As quatro lentes manuais servem no FHZ700L (a ZM32 por indicação do utilizador).
  for (const l of ['VPLL-ZM32', 'VPLL-ZM42', 'VPLL-ZM102', 'VPLL-FM22']) assert.ok(ids('vpl-fhz700l').includes(l), l);
  assert.deepEqual(cat.lens('VPLL-Z4019')!.tr.s5fx, [2.67, 3.42]);
  assert.deepEqual(ids('f80-4k12'), ['EN16', 'EN44', 'EN62', 'R9801719', 'R9801721']);
});

test('stock: o exemplo usa equipamento em stock e o projeto avisa quando passa o stock', () => {
  const p = demoProject('udm-4k22', 'R9862010');
  for (const it of p.items) if (it.type === 'projector') assert.ok(resolveOptics(it, cat), 'ótica resolvida');
  assert.ok(!analyzeProject(p, cat).warnings.some((w) => w.item === 'Stock'));
  // Terceiro UDM-4K22 com a mesma lente: há 2 projetores e 2 lentes em stock.
  const third = { ...p.items.find((i) => i.type === 'projector')!, id: 'p-3', name: 'P3' };
  p.items.push(third);
  const w = analyzeProject(p, cat).warnings.filter((x) => x.item === 'Stock').map((x) => x.text);
  assert.ok(w.some((t) => t.includes('UDM-4K22: 3 no projeto e 2 em stock')));
  assert.ok(w.some((t) => t.includes('R9862010') && t.includes('3 no projeto e 2 em stock')));
});
