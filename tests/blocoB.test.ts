import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, defaultWiring, emptyProject } from '../src/core/model';
import { analyzeWiring, backupLabel, portLabel } from '../src/core/wiring';
import { controllerCsv } from '../src/core/ledexport';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const S = { mainsVoltage: 230, ambientLux: 0 };
const wall = (id: string, over: Partial<LedWallItem> = {}): LedWallItem => ({
  id, type: 'ledwall', name: id, panel: 'traulux-trent-26-reto', cols: 8, rows: 6, curveDeg: 0, brightnessPct: 100, pos: [0, 1.5, 0], rot: [0, 0, 0],
  wiring: { ...defaultWiring(), processor: 'novastar-mctrl-r5' }, ...over,
});

test('Controladoras Brompton e Colorlight na base de dados', () => {
  for (const id of ['brompton-tessera-sx40', 'brompton-tessera-s8', 'brompton-tessera-s4', 'brompton-tessera-m2', 'colorlight-x20', 'colorlight-x16e']) {
    const d = cat.device(id);
    assert.ok(d?.led, id);
    assert.equal(d!.verified, 'secundario', `${id}: dados de revendedores`);
    for (const s of d!.src ?? []) assert.ok(db.sources[s], `${id}: fonte ${s}`);
  }
  assert.ok(cat.ledProcessors().some((d) => d.brand === 'Brompton'));
  const r = analyzeWiring(wall('A', { wiring: { ...defaultWiring(), processor: 'brompton-tessera-s8' } }), cat, S)!;
  assert.equal(r.pxPerPort, 525_000);
  assert.ok(r.warnings.some((w) => /fontes secundárias/.test(w)));
});

test('Backup: anel nas portas livres ou controladora espelho', () => {
  const none = analyzeWiring(wall('A'), cat, S)!;
  assert.equal(none.backup.mode, 'none');
  assert.equal(backupLabel(none, 0), null);
  const main = none.data.filter((c) => c.tiles.length).length;
  // Anel: a porta de backup da cadeia i vem a seguir às principais.
  const ring = analyzeWiring(wall('A', { wiring: { ...defaultWiring(), processor: 'novastar-mctrl-r5', backup: 'ports' } }), cat, S)!;
  assert.deepEqual(ring.backup.ports, [...Array(main).keys()].map((i) => main + i));
  assert.equal(backupLabel(ring, 0), `P${main + 1}`);
  assert.equal(ring.backup.processors, 0);
  // Espelho: mesmas portas na controladora de backup, que entra na lista de material.
  const mirror = analyzeWiring(wall('A', { wiring: { ...defaultWiring(), processor: 'novastar-mctrl-r5', backup: 'processor' } }), cat, S)!;
  assert.equal(mirror.backup.processors, 1);
  assert.equal(backupLabel(mirror, 1), 'P2 · backup');
  assert.equal(portLabel(mirror, 9), 'P2 #2');
  // CSV: a porta de backup aparece no último painel de cada cadeia.
  const csv = controllerCsv(ring, [192, 192], 'novastar').trim().split('\r\n');
  const lastOfP1 = ring.data[0].tiles.length + 1;
  assert.match(csv[lastOfP1], new RegExp(`;P${main + 1}$`));
});

