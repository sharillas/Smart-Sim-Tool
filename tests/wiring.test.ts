import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, defaultWiring, demoProject, parseProject } from '../src/core/model';
import { inputChoices, analyzeWiring, autoChains, portCapacity } from '../src/core/wiring';
import { connect, generateDiagram, nodeRows, pruneDiagram } from '../src/core/diagram';
import { analyzeProject } from '../src/core/report';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const settings = { mainsVoltage: 230, ambientLux: 0 };
const wall = (over: Partial<LedWallItem> = {}): LedWallItem => ({
  id: 'l', type: 'ledwall', name: 'L', panel: 'traulux-trent-26-reto', cols: 8, rows: 6, curveDeg: 0, brightnessPct: 100,
  pos: [0, 0, 0], rot: [0, 0, 0], wiring: { ...defaultWiring(), processor: 'novastar-mctrl-r5' }, ...over,
});

test('BD: controladoras NovaStar, Brompton e Colorlight e painéis Traulux', () => {
  const ids = cat.ledProcessors().map((d) => d.id);
  assert.deepEqual(ids.sort(), ['brompton-tessera-m2', 'brompton-tessera-s4', 'brompton-tessera-s8', 'brompton-tessera-sx40',
    'colorlight-x16e', 'colorlight-x20', 'novastar-mctrl-r5', 'novastar-mctrl4k', 'novastar-mx40-pro']);
  assert.equal(cat.device('novastar-mctrl4k')!.led!.ethPorts, 16);
  assert.equal(cat.device('novastar-mx40-pro')!.led!.ethPorts, 20);
  for (const id of ['traulux-trent-26-reto', 'traulux-trent-26-flex', 'traulux-trent-26-canto']) assert.ok(cat.led(id), id);
  for (const d of db.devices) {
    for (const s of d.src ?? []) assert.ok(db.sources[s], `fonte em falta: ${s}`);
    assert.equal(new Set(d.ports.map((p) => p.id)).size, d.ports.length, `${d.model}: ids de porta repetidos`);
  }
});

test('serpentina: colunas a subir e a descer, sem repetir nem falhar tiles', () => {
  const chains = autoChains(4, 3, 'bl', 'v', 6);
  assert.deepEqual(chains, [[0, 4, 8, 9, 5, 1], [2, 6, 10, 11, 7, 3]]);
  assert.deepEqual(autoChains(3, 2, 'tr', 'h', 6), [[5, 4, 3, 0, 1, 2]]);
  const all = autoChains(13, 7, 'br', 'v', 20).flat();
  assert.equal(new Set(all).size, 91);
  // Uma coluna maior que a capacidade é partida.
  assert.deepEqual(autoChains(1, 5, 'bl', 'v', 2), [[0, 1], [2, 3], [4]]);
});

test('sinal: portas respeitam os 650 000 px e contam-se as controladoras', () => {
  // 192×192 = 36 864 px por tile → 17 tiles por porta → 2 colunas de 6 por porta.
  const r = analyzeWiring(wall(), cat, settings)!;
  assert.equal(r.pxPerPort, 650000);
  assert.equal(r.data.length, 4);
  assert.ok(r.data.every((c) => c.tiles.length === 12 && c.usage <= 1 && c.jumps === 0));
  assert.equal(r.processorsNeeded, 1);
  assert.equal(r.warnings.length, 0, JSON.stringify(r.warnings));
  // 10 bit reduz a capacidade para metade → 8 tiles por porta → 1 coluna por porta.
  const ten = analyzeWiring(wall({ wiring: { ...defaultWiring(), processor: 'novastar-mctrl-r5', bitDepth: 10 } }), cat, settings)!;
  assert.equal(ten.pxPerPort, 325000);
  assert.equal(ten.data.length, 8);
  // 120 Hz também reduz para metade.
  assert.equal(portCapacity(cat.device('novastar-mctrl4k')!, { ...defaultWiring(), fps: 120 }), 325000);
});

test('sinal: parede grande pede mais do que uma MCTRL R5', () => {
  // 12 portas, 5,3 MP: não cabe na entrada de uma R5 (4,14 MP, 3840 px), por isso o sinal divide-se por duas.
  const r = analyzeWiring(wall({ cols: 24, rows: 6 }), cat, settings)!;
  assert.equal(r.data.filter((c) => c.tiles.length).length, 12);
  assert.equal(r.processorsNeeded, 2);
  assert.ok(r.warnings.some((w) => w.includes('Sinal dividido por 2 controladoras')));
  assert.ok(!r.warnings.some((w) => w.includes('excede')));
  assert.deepEqual(r.units.map((u) => [u.col0, u.col1, u.w, u.h]), [[0, 12, 2304, 1152], [12, 24, 2304, 1152]]);
  // A cadeia i é a porta i: a segunda unidade começa na porta 9 (a R5 tem 8).
  assert.deepEqual(r.units[1].chains.slice(0, 2), [8, 9]);
  assert.ok(r.data[8].tiles.every((t) => t % 24 >= 12));
  const mx = analyzeWiring(wall({ cols: 24, rows: 6, wiring: { ...defaultWiring(), processor: 'novastar-mx40-pro' } }), cat, settings)!;
  assert.equal(mx.processorsNeeded, 1);
  assert.equal(mx.warnings.length, 0);
});

test('corrente: circuitos de 16 A a 80 %', () => {
  // 230 V × 16 A × 0,8 = 2944 W; 180 W por tile → 16 tiles → 2 colunas de 6 por circuito.
  const r = analyzeWiring(wall(), cat, settings)!;
  assert.equal(Math.round(r.circuitW), 2944);
  assert.equal(r.power.length, 4);
  assert.ok(r.power.every((c) => c.load === 12 * 180 && c.usage < 1));
  const big = analyzeWiring(wall({ wiring: { ...defaultWiring(), circuitA: 32 } }), cat, settings)!;
  assert.equal(big.power.length, 2);
});

test('manual: deteta sobrecarga, saltos e tiles por ligar', () => {
  const data = [[...Array(20).keys()], [20, 47]];
  const r = analyzeWiring(wall({ wiring: { ...defaultWiring(), processor: 'novastar-mctrl4k', dataMode: 'manual', data } }), cat, settings)!;
  assert.ok(r.data[0].usage > 1);
  assert.ok(r.warnings.some((w) => w.startsWith('Porta 1') && w.includes('excede')));
  assert.ok(r.warnings.some((w) => w.startsWith('Porta 2') && w.includes('salto')));
  assert.equal(r.unassignedData.length, 48 - 22);
});

test('diagrama: gerado a partir do projeto liga cada porta da parede à controladora', () => {
  const p = demoProject();
  p.diagram = generateDiagram(p, cat);
  const wallNode = p.diagram.nodes.find((n) => n.kind === 'ledwall')!;
  const proc = p.diagram.nodes.find((n) => n.device === 'novastar-mctrl-r5')!;
  const data = p.diagram.links.filter((l) => l.to.node === wallNode.id);
  assert.equal(data.length, 4);
  assert.ok(data.every((l) => l.from.node === proc.id && l.from.port === 'out-led'));
  assert.equal(p.diagram.nodes.filter((n) => n.kind === 'projector').length, 2);
  // A controladora mostra as 4 portas em uso e a próxima livre.
  const rows = nodeRows(proc, p.diagram, p, cat);
  assert.equal(rows.outputs.filter((r) => r.group.id === 'out-led').length, 5);
  // Guardar e abrir mantém o diagrama.
  assert.deepEqual(parseProject(JSON.stringify(p)).diagram, p.diagram);
  // A lista de material inclui a controladora e a fonte.
  const bom = analyzeProject(p, cat).bom;
  assert.ok(bom.some((b) => b.model === 'MCTRL R5' && b.qty === 1));
  assert.ok(bom.some((b) => b.model === 'Media server'));
});

test('diagrama: regras de ligação e limpeza', () => {
  const p = demoProject();
  p.diagram = generateDiagram(p, cat);
  const d = p.diagram;
  const cam = { id: 'cam', kind: 'device' as const, device: 'bmd-studio-4k-pro-g2', label: 'Cam 1', x: 0, y: 0 };
  const e2 = { id: 'e2', kind: 'device' as const, device: 'barco-e2-gen2', label: 'E2', x: 0, y: 0 };
  d.nodes.push(cam, e2);
  const out = nodeRows(cam, d, p, cat).outputs.find((r) => r.group.type === 'sdi')!;
  const into = nodeRows(e2, d, p, cat).inputs.find((r) => r.group.type === 'sdi')!;
  assert.equal(connect(d, { node: 'cam', row: out }, { node: 'cam', row: out }), 'Não se liga um equipamento a si próprio.');
  assert.equal(connect(d, { node: 'e2', row: into }, { node: 'cam', row: out }), null); // ordem indiferente
  assert.match(connect(d, { node: 'cam', row: nodeRows(cam, d, p, cat).outputs[0] }, { node: 'e2', row: { ...into, used: true } })!, /ocupada/);
  // A segunda entrada SDI do E2 fica disponível.
  assert.equal(nodeRows(e2, d, p, cat).inputs.filter((r) => r.group.id === 'in-sdi').map((r) => r.index).join(), '0,1');
  // Se a parede passar a ter menos portas, as ligações a mais desaparecem.
  const wallItem = p.items.find((i) => i.type === 'ledwall') as LedWallItem;
  wallItem.cols = 4;
  pruneDiagram(p, cat);
  assert.equal(d.links.filter((l) => l.to.port === 'in-led').length, 2);
});

test('sinal: várias controladoras a pedido e limite do sinal de entrada', () => {
  // 16 m de UpAD a 2,6 mm: 32 × 6 tiles = 6144 × 1152 px (7,08 MP). Cabe numa MCTRL4K com resolução personalizada.
  const big = (w: Partial<ReturnType<typeof defaultWiring>>) =>
    analyzeWiring(wall({ cols: 32, rows: 6, wiring: { ...defaultWiring(), processor: 'novastar-mctrl4k', ...w } }), cat, settings)!;
  const one = big({});
  assert.equal(one.processorsNeeded, 1);
  assert.equal(one.units[0].w, 6144);
  // Pedidas 2: metade das colunas para cada uma, e cada uma recebe o seu recorte.
  const two = big({ controllers: 2 });
  assert.equal(two.processorsNeeded, 2);
  assert.deepEqual(two.units.map((u) => [u.x, u.w, u.h]), [[0, 3072, 1152], [3072, 3072, 1152]]);
  assert.ok(two.warnings.some((w) => w.includes('Sinal dividido por 2 controladoras')));
  assert.equal(two.unassignedData.length, 0);
  // Fonte que só dá 4K standard por saída: 6144 px não cabem em 4096, divide-se sozinho.
  const std = big({ input: 'std4k' });
  assert.equal(std.processorsNeeded, 2);
  assert.ok(std.units.every((u) => u.w <= 4096 && u.h <= 2160));
  // DVI da MCTRL4K: 3840 px de lado e 3840 × 1080 por conector.
  const dvi = big({ input: 'dvi' });
  assert.ok(dvi.processorsNeeded >= 2);
  assert.ok(dvi.units.every((u) => u.pixels <= 3840 * 1080));
  // A 120 Hz a mesma entrada leva metade dos píxeis.
  assert.ok(big({ fps: 120 }).processorsNeeded >= 2);
  // Escolhas de entrada vêm da ficha da controladora.
  const ids = inputChoices(cat.device('novastar-mctrl4k')!).map((l) => l.id);
  assert.deepEqual(ids, ['auto', 'dp', 'hdmi', 'dvi', 'std4k', 'stdhd']);
});

test('sinal: em manual ou com backup nas portas livres não há divisão automática, só o aviso', () => {
  const r = analyzeWiring(wall({ cols: 32, rows: 6, wiring: { ...defaultWiring(), processor: 'novastar-mctrl4k', input: 'std4k', backup: 'ports' } }), cat, settings)!;
  assert.ok(r.warnings.some((w) => w.includes('excede')));
});
