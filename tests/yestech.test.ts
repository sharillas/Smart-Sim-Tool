import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EquipmentDb } from '../src/core/db';

const load = (f: string) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const full = load('equipment.json') as EquipmentDb, stock = load('equipment-stock.json') as EquipmentDb, led = load('led.json');
const yes = full.led.filter((l) => l.brand === 'YES TECH');

test('YES TECH: séries rental na base de dados, com fonte e sem entradas repetidas', () => {
  assert.deepEqual([...new Set(yes.map((l) => l.series))].sort(), ['MAir', 'MG10', 'MG6S', 'MG6S Cube', 'MG9', 'MT II', 'MU', 'Mega', 'Rubik', 'Xtra']);
  assert.equal(new Set(full.led.map((l) => l.id)).size, full.led.length);
  assert.equal(stock.led.filter((l) => l.brand === 'YES TECH').length, yes.length);
  for (const l of yes) {
    assert.ok(l.src?.length, l.id);
    for (const s of l.src ?? []) assert.ok(led.sources[s]?.u?.startsWith('https://www.yes-led.com/'), `${l.id}: fonte ${s}`);
    assert.ok(l.power.max > l.power.avg && l.power.avg > 0, l.id);
    assert.ok(l.kg > 0 && l.nits > 0, l.id);
  }
});

test('YES TECH: o passo e a resolução batem com a medida do cabinet (a altura do MT II não, porque o píxel é de 3,9 × 7,8 mm)', () => {
  for (const l of yes) {
    assert.ok(Math.abs(l.res[0] * l.pitch - l.panel.w) / l.panel.w < 0.06, `${l.id} largura`);
    if (l.series !== 'MT II') assert.ok(Math.abs(l.res[1] * l.pitch - l.panel.h) / l.panel.h < 0.06, `${l.id} altura`);
  }
});

test('YES TECH: consumo por cabinet = W/m² da página × área (ex.: Xtra 2,9 mm → 175 / 58,8 W; MAir 1 m² → 500 / 167 W)', () => {
  const by = (id: string) => yes.find((l) => l.id === id)!;
  assert.deepEqual(by('yestech-xtra-29').power, { max: 175, avg: 58.8 });
  assert.deepEqual(by('yestech-mair-595-mesh').power, { max: 500, avg: 167 });
  assert.deepEqual(by('yestech-mu-26-1000').res, [192, 384]);
  assert.equal(by('yestech-xtra-29').curve?.max, 45);
});

test('YES TECH MG6S e MG6S Cube: resolução e consumo por cabinet (P2.6 → 192 × 192 px, 112,5 / 37,5 W; o Cube tem a mesma resolução)', () => {
  const by = (id: string) => yes.find((l) => l.id === id)!;
  assert.deepEqual(by('yestech-mg6s-26').res, [192, 192]);
  assert.deepEqual(by('yestech-mg6s-cube-26').res, [192, 192]);
  assert.deepEqual(by('yestech-mg6s-19').res, [256, 256]);
  assert.deepEqual(by('yestech-mg6s-26').power, { max: 112.5, avg: 37.5 });
  assert.equal(by('yestech-mg6s-cube-39').kg, 5.8);
  assert.equal(yes.filter((l) => l.series === 'MG6S').length, 6);
  assert.equal(yes.filter((l) => l.series === 'MG6S Cube').length, 6);
});
