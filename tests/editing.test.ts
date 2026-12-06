// Edição à mão: cobra de cablagem desenhada com o rato, ligações arrastadas e biblioteca de equipamento.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { defaultWiring, demoProject, parseProject } from '../src/core/model';
import { analyzeWiring, removeTile, strokeStart, strokeTo, trimChains } from '../src/core/wiring';
import { connect, generateDiagram, linkAt, nodeRows, portRow, pruneDiagram } from '../src/core/diagram';
import { checkDevice, cloneDevice, embedLibrary } from '../src/core/library';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const fresh = () => new Catalog(db);

test('cobra: arrastar sobe a coluna e preenche tiles saltados', () => {
  // Parede 4 × 3: tile = linha × 4 + coluna, linha 0 em baixo.
  const chains: number[][] = [];
  strokeStart(chains, 0, 0);
  strokeTo(chains, 0, 8, 4, 3); // salto de duas linhas de uma vez
  assert.deepEqual(chains[0], [0, 4, 8]);
  strokeTo(chains, 0, 9, 4, 3);
  strokeTo(chains, 0, 1, 4, 3);
  assert.deepEqual(chains[0], [0, 4, 8, 9, 5, 1]);
});

test('cobra: voltar atrás desfaz e não faz laços', () => {
  const chains: number[][] = [];
  strokeStart(chains, 0, 0);
  strokeTo(chains, 0, 2, 4, 3);
  strokeTo(chains, 0, 1, 4, 3); // volta por cima do tile anterior
  assert.deepEqual(chains[0], [0, 1]);
  strokeTo(chains, 0, 5, 4, 3);
  strokeTo(chains, 0, 4, 4, 3);
  strokeTo(chains, 0, 0, 4, 3); // o 0 já é da cadeia: pára
  assert.deepEqual(chains[0], [0, 1, 5, 4]);
});

test('cobra: porta nova rouba tiles a outra e recomeçar a meio corta a cadeia', () => {
  const chains = [[0, 1, 2, 3]];
  strokeStart(chains, 2, 3); // porta 3 escolhida; a 2 fica vazia
  strokeTo(chains, 2, 7, 4, 3);
  assert.deepEqual(chains, [[0, 1, 2], [], [3, 7]]);
  strokeStart(chains, 0, 1);
  assert.deepEqual(chains[0], [0, 1]);
  removeTile(chains, 7);
  assert.deepEqual(trimChains([[1], [], [], []]), [[1]]);
  assert.deepEqual(chains[2], [3]);
});

test('cobra desenhada passa pela análise como cablagem manual', () => {
  const cat = fresh();
  const p = demoProject();
  const wall = p.items.find((i) => i.type === 'ledwall')!;
  if (wall.type !== 'ledwall') throw new Error();
  const chains: number[][] = [];
  strokeStart(chains, 1, 0);
  strokeTo(chains, 1, wall.cols * (wall.rows - 1), wall.cols, wall.rows);
  wall.wiring = { ...defaultWiring(), processor: 'novastar-mctrl-r5', dataMode: 'manual', data: trimChains(chains) };
  const res = analyzeWiring(wall, cat, p.settings)!;
  assert.equal(res.data[0].tiles.length, 0);
  assert.equal(res.data[1].tiles.length, wall.rows);
  assert.equal(res.data[1].jumps, 0);
  assert.equal(res.unassignedData.length, wall.cols * wall.rows - wall.rows);
});

test('diagrama: portRow e linkAt servem para mudar uma ponta de sítio', () => {
  const cat = fresh();
  const p = demoProject();
  p.diagram = generateDiagram(p, cat);
  const d = p.diagram;
  const link = d.links[0];
  assert.equal(linkAt(d, link.to), link);
  const toNode = d.nodes.find((n) => n.id === link.to.node)!;
  assert.equal(portRow(d, toNode, p, cat, link.to.port, link.to.index)!.used, true);
  // Sem a ligação, a mesma porta fica livre e aceita outra vez a ligação.
  const trial = { nodes: d.nodes, links: d.links.filter((l) => l !== link) };
  const fromNode = d.nodes.find((n) => n.id === link.from.node)!;
  const a = portRow(trial, fromNode, p, cat, link.from.port, link.from.index)!;
  const b = portRow(trial, toNode, p, cat, link.to.port, link.to.index)!;
  assert.equal(connect(trial, { node: fromNode.id, row: a }, { node: toNode.id, row: b }), null);
  assert.equal(portRow(d, toNode, p, cat, 'nao-existe', 0), null);
});

test('biblioteca: edição sobrepõe-se à base de dados e vai dentro do projeto', () => {
  const cat = fresh();
  const p = demoProject();
  p.diagram = generateDiagram(p, cat);
  p.diagram.nodes.push({ id: 'r5', kind: 'device', device: 'novastar-mctrl-r5', label: 'MCTRL R5', x: 0, y: 0 });
  const r5 = cloneDevice(cat.device('novastar-mctrl-r5')!);
  r5.led!.ethPorts = 4;
  r5.model = 'MCTRL R5 (4 portas)';
  assert.equal(checkDevice(r5), null);
  assert.equal(r5.ports.find((g) => g.id === 'out-led')!.count, 4, 'saídas LED acompanham as portas Ethernet');
  cat.saveUserDevice(r5);
  assert.equal(cat.device('novastar-mctrl-r5')!.led!.ethPorts, 4);
  assert.equal(cat.builtinDevice('novastar-mctrl-r5')!.led!.ethPorts, 8);
  assert.ok(cat.ledProcessors().some((d) => d.model === 'MCTRL R5 (4 portas)'));

  embedLibrary(p, cat);
  assert.deepEqual(p.library!.devices.map((d) => d.id), ['novastar-mctrl-r5']);

  // Noutro computador, sem a biblioteca local, o projeto abre com a versão editada.
  const other = fresh();
  const reopened = parseProject(JSON.stringify(p));
  embedLibrary(reopened, other);
  assert.equal(other.device('novastar-mctrl-r5')!.led!.ethPorts, 4);
  pruneDiagram(reopened, other);
  const ctrl = reopened.diagram.nodes.find((n) => n.device === 'novastar-mctrl-r5')!;
  assert.ok(nodeRows(ctrl, reopened.diagram, reopened, other).outputs.every((r) => r.index < 4));

  // Repor o original tira a edição da biblioteca e do projeto.
  cat.removeUserDevice('novastar-mctrl-r5');
  p.library = undefined;
  embedLibrary(p, cat);
  assert.equal(cat.device('novastar-mctrl-r5')!.led!.ethPorts, 8);
  assert.equal(p.library, undefined);
});

test('biblioteca: equipamento novo aparece na lista e é validado', () => {
  const cat = fresh();
  const dev = { id: 'user-x', brand: ' Marca ', model: '', category: '', verified: 'utilizador',
    ports: [{ id: 'a', label: '', dir: 'in' as const, type: 'hdmi' as const, count: 0 }] };
  assert.match(checkDevice(dev)!, /modelo/);
  dev.model = 'Conversor';
  assert.equal(checkDevice(dev), null);
  assert.equal(dev.brand, 'Marca');
  assert.equal(dev.category, 'Outro');
  assert.equal(dev.ports[0].count, 1);
  cat.saveUserDevice(dev);
  assert.equal(cat.devices().at(-1)!.id, 'user-x');
  assert.equal(cat.devices().length, db.devices.length + 1);
});

test('controladoras: uma porta da segunda unidade conta mesmo com portas livres antes', () => {
  const cat = fresh();
  const p = demoProject();
  const wall = p.items.find((i) => i.type === 'ledwall')!;
  if (wall.type !== 'ledwall') throw new Error();
  // MCTRL R5 tem 8 portas: só a 9.ª (índice 8) ligada.
  const data: number[][] = Array.from({ length: 9 }, () => []);
  data[8] = [0, 1];
  wall.wiring = { ...defaultWiring(), processor: 'novastar-mctrl-r5', dataMode: 'manual', data };
  const res = analyzeWiring(wall, cat, p.settings)!;
  assert.equal(res.processorsNeeded, 2);
  assert.ok(res.warnings.some((w) => w.includes('até à porta 9')));
});
