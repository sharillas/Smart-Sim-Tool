import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { DiagNode, LedWallItem, defaultWiring, emptyProject } from '../src/core/model';
import { analyzeWiring, ctrlText, portLabel } from '../src/core/wiring';
import { addBend, autoRoute, generateDiagram, nodePorts, routePoints } from '../src/core/diagram';
import { analyzeProject } from '../src/core/report';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const wall = (w: Partial<ReturnType<typeof defaultWiring>> = {}): LedWallItem => ({
  id: 'L', type: 'ledwall', name: 'LED', panel: 'traulux-trent-26-reto', cols: 16, rows: 8, curveDeg: 0, brightnessPct: 100,
  pos: [0, 2, 0], rot: [0, 0, 0], wiring: { ...defaultWiring(), processor: 'novastar-mx40-pro', ...w },
});

test('Controladoras em stock: dados das fichas e o CVT4K-S', () => {
  const mx = cat.device('novastar-mx40-pro')!;
  assert.equal(mx.powerW, 95);
  assert.equal(mx.kg, 7.5);
  assert.ok(mx.stock);
  assert.equal(cat.device('novastar-mctrl-r5')!.kg, 4.3);
  const cvt = cat.device('novastar-cvt4k-s')!;
  assert.equal(cvt.ports.find((p) => p.dir === 'out')!.count, 16);
  assert.equal(cvt.ports.find((p) => p.dir === 'in')!.count, 4);
});

test('Backup com outro modelo de controladora e controladoras de reserva', () => {
  const r = analyzeWiring(wall({ backup: 'processor', backupProcessor: 'novastar-mctrl4k', spares: 1 }), cat, emptyProject().settings)!;
  assert.equal(r.backup.processor?.id, 'novastar-mctrl4k');
  assert.ok(r.backup.processors >= 1);
  assert.equal(r.spares.count, 1);
  assert.equal(r.spares.processor?.id, 'novastar-mx40-pro');
  assert.match(ctrlText(r), /MX40 Pro .*MCTRL4K de backup.*MX40 Pro de reserva/);
  // As portas de backup usam as portas do modelo de backup (16 na MCTRL4K).
  assert.equal(portLabel(r, 17, true), 'P2 · backup #2');
  // O material conta cada modelo.
  const p = { ...emptyProject(), items: [wall({ backup: 'processor', backupProcessor: 'novastar-mctrl4k', spares: 2, spareProcessor: 'novastar-mctrl-r5' })] };
  const a = analyzeProject(p, cat);
  const devs = JSON.stringify(a);
  assert.ok(devs.includes('novastar-mctrl4k') && devs.includes('novastar-mctrl-r5'));
  // Diagrama: unidade de backup do outro modelo e reservas sem cabos.
  const d = generateDiagram(p, cat);
  assert.ok(d.nodes.some((n) => n.device === 'novastar-mctrl4k' && /backup/.test(n.label)));
  const spares = d.nodes.filter((n) => /reserva/.test(n.label));
  assert.equal(spares.length, 2);
  assert.ok(spares.every((n) => !d.links.some((l) => l.from.node === n.id || l.to.node === n.id)));
});

test('Diagrama: portas da parede LED editáveis', () => {
  const w = wall({ backup: 'ports' });
  const p = { ...emptyProject(), items: [w] };
  const node: DiagNode = { id: 'n', kind: 'ledwall', ref: 'L', label: 'LED', x: 0, y: 0 };
  const auto = nodePorts(node, p, cat);
  assert.ok(auto.find((g) => g.id === 'in-led')!.count > 1);
  node.ledPorts = 3; node.ledBackup = 0;
  node.ports = [{ id: 'x', label: 'Fibra', dir: 'in', type: 'fiber', count: 2 }];
  const ed = nodePorts(node, p, cat);
  assert.equal(ed.find((g) => g.id === 'in-led')!.count, 3);
  assert.equal(ed.find((g) => g.id === 'in-led-b'), undefined);
  assert.equal(ed.find((g) => g.id === 'x')!.count, 2);
});

test('Ligações retas: só troços horizontais e verticais, editáveis', () => {
  const a = { x: 0, y: 0 }, b = { x: 300, y: 120 };
  const pts = routePoints(a, b);
  for (let i = 1; i < pts.length; i++) assert.ok(pts[i].x === pts[i - 1].x || pts[i].y === pts[i - 1].y, 'ortogonal');
  assert.deepEqual(pts[pts.length - 1], b);
  // Entrada atrás da saída: contorna.
  assert.equal(autoRoute({ x: 300, y: 0 }, { x: 0, y: 100 }).length, 3);
  // Uma dobra a mais continua ortogonal e acaba na entrada.
  const r = addBend(a, b, undefined, 1);
  assert.equal(r.length, 3);
  const p2 = routePoints(a, b, r);
  for (let i = 1; i < p2.length; i++) assert.ok(p2[i].x === p2[i - 1].x || p2[i].y === p2[i - 1].y);
  assert.deepEqual(p2[p2.length - 1], b);
});
