import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { DiagNode, emptyProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { LedScreen, cabinetList, ledProjectOf, newPiece, newScreen, setSpecialPieces } from '../src/core/ledproject';
import { analyzeLedProject } from '../src/core/ledgroup';
import type { ScreenWiring } from '../src/core/ledwiring';
import {
  ART_PAD, BACKUP_COLOR, NODE_HEAD, NODE_PAD, NODE_ROW, SIGNALS, generateDiagram, isBackupLink, linkColor, linkLabelPos, nodeHeight, nodePorts, nodeRows, nodeSubtitle, portPosition, pruneDiagram, rowColor,
} from '../src/core/diagram';
import { CHAIN_COLORS } from '../src/core/wiring';
import { SOURCE_COLORS } from '../src/core/ledroles';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
setSpecialPieces(piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8'))));
const MG = 'yestech-mg10-19', CTRL = 'novastar-mctrl4k';

const screen = (cols: number, rows: number, wiring: Partial<ScreenWiring> = { processor: CTRL }): LedScreen => {
  const s = newScreen('Ecrã A');
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) s.pieces.push(newPiece(MG, i * 500, j * 500));
  s.wiring = wiring;
  return s;
};
const proj = (...screens: LedScreen[]) => ({ ...emptyProject(), ledProject: { screens } });
const nodeOf = (s: LedScreen, extra: Partial<DiagNode> = {}): DiagNode => ({ id: 'n', kind: 'ledscreen', ref: s.id, label: s.name, x: 0, y: 0, ...extra });

test('Diagrama: nó de ecrã LED Project leva as portas de dados e de backup da cablagem do ecrã', () => {
  const s = screen(8, 4), p = proj(s);
  const g = nodePorts(nodeOf(s), p, cat);
  assert.equal(g.find((x) => x.id === 'in-led')!.count, 4);
  assert.equal(g.find((x) => x.id === 'in-led-b'), undefined);
  s.wiring = { processor: CTRL, backup: 'ports' };
  assert.equal(nodePorts(nodeOf(s), p, cat).find((x) => x.id === 'in-led-b')!.count, 4);
  assert.equal(nodePorts(nodeOf(s, { ledPorts: 6, ledBackup: 0 }), p, cat).find((x) => x.id === 'in-led')!.count, 6);
  assert.equal(nodePorts(nodeOf(s, { ledBackup: 0 }), p, cat).find((x) => x.id === 'in-led-b'), undefined);
  const extra = nodePorts(nodeOf(s, { ports: [{ id: 'x', label: 'Fibra', dir: 'in', type: 'fiber', count: 2 }] }), p, cat);
  assert.equal(extra.find((x) => x.id === 'x')!.count, 2, 'portas à mão acrescentam-se');
});

test('Diagrama: subtítulo do nó de ecrã e ecrã removido', () => {
  const s = screen(8, 4), p = proj(s);
  assert.equal(nodeSubtitle(nodeOf(s), p, cat), 'Ecrã LED · MG10 1.9 × 32');
  const gone = { ...p, ledProject: { screens: [] as LedScreen[] } };
  assert.equal(nodeSubtitle(nodeOf(s), gone, cat), 'Ecrã LED removido');
  assert.equal(nodePorts(nodeOf(s), gone, cat).find((x) => x.id === 'in-led')!.count, 1, 'sem ecrã fica 1 porta');
  gone.diagram = { nodes: [nodeOf(s)], links: [{ id: 'k', from: { node: 'src', port: 'o', index: 0 }, to: { node: 'n', port: 'in-led', index: 3 } }] };
  pruneDiagram(gone, cat);
  assert.equal(gone.diagram.links.length, 0, 'a ligação à porta que já não existe cai');
});

test('Diagrama base: ecrã do LED Project gera nó, controladora e 4 ligações de dados', () => {
  const s = screen(8, 4), d = generateDiagram(proj(s), cat);
  const node = d.nodes.find((n) => n.kind === 'ledscreen')!;
  assert.ok(node);
  assert.equal(node.ref, s.id);
  const ctrl = d.nodes.filter((n) => n.device === CTRL);
  assert.equal(ctrl.length, 1);
  const data = d.links.filter((l) => l.to.node === node.id);
  assert.equal(data.length, 4);
  assert.deepEqual(data.map((l) => l.to.index).sort(), [0, 1, 2, 3]);
  assert.ok(data.every((l) => l.from.node === ctrl[0].id && l.to.port === 'in-led'));
  assert.ok(d.nodes.some((n) => n.device === 'generic-media-server'));
  assert.ok(d.links.some((l) => l.to.node === ctrl[0].id), 'a fonte alimenta a controladora');
});

test('Diagrama base: backup por portas liga as portas de backup às controladoras principais', () => {
  const s = screen(8, 4, { processor: CTRL, backup: 'ports' });
  const d = generateDiagram(proj(s), cat), node = d.nodes.find((n) => n.kind === 'ledscreen')!;
  assert.equal(d.links.filter((l) => l.to.node === node.id && l.to.port === 'in-led-b').length, 4);
  const sp = screen(8, 4, { processor: CTRL, spares: 1 });
  const d2 = generateDiagram(proj(sp), cat);
  const spare = d2.nodes.filter((n) => /reserva/.test(n.label));
  assert.equal(spare.length, 1);
  assert.ok(!d2.links.some((l) => l.from.node === spare[0].id || l.to.node === spare[0].id));
});

test('Diagrama base: ecrã sem peças não gera nó; sem controladora gera só o nó', () => {
  assert.equal(generateDiagram(proj(newScreen('v')), cat).nodes.filter((n) => n.kind === 'ledscreen').length, 0);
  const d = generateDiagram(proj(screen(2, 2, { processor: 'nao-existe' })), cat);
  assert.equal(d.nodes.filter((n) => n.kind === 'ledscreen').length, 1);
  assert.equal(d.nodes.filter((n) => n.kind === 'device' && n.device !== 'generic-media-server').length, 0);
  assert.equal(d.links.length, 0);
});

test('Diagrama base: projeto sem ecrãs do LED Project gera o mesmo que antes', () => {
  const a = generateDiagram(emptyProject(), cat), b = generateDiagram({ ...emptyProject(), ledProject: { screens: [] } }, cat);
  assert.deepEqual([b.nodes.length, b.links.length], [a.nodes.length, a.links.length]);
});

test('Diagrama: cabos de backup e redundância têm cor própria, diferente dos principais', () => {
  const p = proj(screen(8, 4, { processor: CTRL, backup: 'ports' }));
  const d = generateDiagram(p, cat), wall = d.nodes.find((n) => n.kind === 'ledscreen')!;
  const main = d.links.filter((l) => l.to.node === wall.id && l.to.port === 'in-led');
  const bk = d.links.filter((l) => l.to.node === wall.id && l.to.port === 'in-led-b');
  assert.equal(main.length, 4);
  assert.equal(bk.length, 4);
  for (const l of main) { assert.equal(isBackupLink(l, d), false); assert.equal(linkColor(l, d, p, cat), SIGNALS.led.color); }
  for (const l of bk) { assert.equal(isBackupLink(l, d), true); assert.equal(linkColor(l, d, p, cat), BACKUP_COLOR); }
  assert.notEqual(BACKUP_COLOR, SIGNALS.led.color);
});

test('Diagrama: com controladora espelho, o cabo que a alimenta e os que saem dela também são de backup', () => {
  const p = proj(screen(8, 4, { processor: CTRL, backup: 'processor' }));
  const d = generateDiagram(p, cat);
  const mirror = d.nodes.filter((n) => n.backup);
  assert.ok(mirror.length >= 1, 'controladoras espelho marcadas');
  assert.ok(mirror.every((n) => /backup/.test(n.label)));
  for (const m of mirror) {
    const ls = d.links.filter((l) => l.from.node === m.id || l.to.node === m.id);
    assert.ok(ls.length > 0);
    assert.ok(ls.every((l) => isBackupLink(l, d)));
  }
  const main = d.nodes.find((n) => n.device === CTRL && !n.backup)!;
  assert.ok(d.links.filter((l) => l.from.node === main.id).every((l) => !isBackupLink(l, d)));
});

test('Diagrama: etiqueta «backup» numa ligação (fibra) também conta como backup', () => {
  const d = { nodes: [], links: [] };
  assert.equal(isBackupLink({ id: 'k', from: { node: 'a', port: 'o', index: 0 }, to: { node: 'b', port: 'i', index: 0 }, label: 'backup' }, d), true);
  assert.equal(isBackupLink({ id: 'k', from: { node: 'a', port: 'o', index: 0 }, to: { node: 'b', port: 'i', index: 0 }, label: '20 m' }, d), false);
});

test('Diagrama: o nó do ecrã tem o desenho entre o cabeçalho e as portas, e as portas chamam-se S1…Sn com a cor da cadeia', () => {
  const s = screen(8, 4), p = proj(s), node = nodeOf(s);
  const lk = (i: number) => ({ id: `k${i}`, from: { node: 'src', port: 'o', index: i }, to: { node: 'n', port: 'in-led', index: i } });
  const d = { nodes: [node], links: [lk(0), lk(1)] };
  const rows = nodeRows(node, d, p, cat);
  assert.ok(rows.art, 'tem desenho');
  assert.equal(rows.art!.tags.length, 4);
  assert.deepEqual(rows.inputs.map((r) => r.label), ['S1', 'S2', 'S3']);
  const block = rows.art!.h + ART_PAD * 2;
  assert.equal(nodeHeight(rows), NODE_HEAD + block + rows.inputs.length * NODE_ROW + NODE_PAD);
  const at = portPosition(node, rows, { node: 'n', port: 'in-led', index: 1 })!;
  assert.equal(at.y, node.y + NODE_HEAD + block + 1 * NODE_ROW + NODE_ROW / 2);
  assert.equal(at.x, node.x);
  assert.equal(rowColor(node, rows.inputs[1]), CHAIN_COLORS[1]);
});

test('Diagrama: nó de ecrã sem peças ou removido não tem desenho; os outros nós ficam como estavam', () => {
  const s = newScreen('v'), p = proj(s);
  assert.equal(nodeRows(nodeOf(s), { nodes: [], links: [] }, p, cat).art, undefined);
  const gone = nodeOf(screen(2, 2));
  const r = nodeRows(gone, { nodes: [], links: [] }, p, cat);
  assert.equal(r.art, undefined);
  assert.equal(nodeHeight(r), NODE_HEAD + 1 * NODE_ROW + NODE_PAD);
  const d: DiagNode = { id: 'x', kind: 'device', device: 'generic-media-server', label: 'm', x: 0, y: 0 };
  assert.equal(nodeRows(d, { nodes: [d], links: [] }, p, cat).art, undefined);
});

test('Diagrama gerado: os nós dos ecrãs LED empilham-se sem se sobrepor (a altura inclui o desenho do ecrã)', () => {
  const a = screen(8, 4), b = screen(14, 4), c = screen(6, 2);
  a.name = 'Esquerda'; b.id = 'b'; b.name = 'Centro'; c.id = 'c'; c.name = 'Direita';
  const p = proj(a, b, c), d = generateDiagram(p, cat);
  const walls = d.nodes.filter((n) => n.kind === 'ledscreen').sort((u, v) => u.y - v.y);
  assert.equal(walls.length, 3);
  for (let i = 0; i + 1 < walls.length; i++) {
    const h = nodeHeight(nodeRows(walls[i], d, p, cat));
    assert.ok(walls[i + 1].y >= walls[i].y + h, `${walls[i].label} (altura ${h}) sobrepõe-se a ${walls[i + 1].label}: ${walls[i + 1].y - walls[i].y}`);
  }
});

const R5 = 'novastar-mctrl-r5';
/** Esquerda 6×4, Centro 14×4 e Direita 8×4 (com espaço): a mesma montagem do PDF de exemplo; o sinal corta-se sobre o canvas inteiro. */
const three = () => {
  const mk = (name: string, c: number, r: number, gapMm?: number): LedScreen => {
    const s = newScreen(name);
    for (let j = 0; j < r; j++) for (let i = 0; i < c; i++) s.pieces.push(newPiece(MG, i * 500, j * 500));
    s.wiring = { processor: R5 };
    if (gapMm !== undefined) s.gapMm = gapMm;
    return s;
  };
  return proj(mk('Esquerda', 6, 4), mk('Centro', 14, 4), mk('Direita', 8, 4, 1000));
};

test('Diagrama gerado: os ecrãs levam o nome por posição (Screen Left / Center / Right) como nas folhas do PDF', () => {
  const d = generateDiagram(three(), cat);
  assert.deepEqual(d.nodes.filter((n) => n.kind === 'ledscreen').sort((u, v) => u.y - v.y).map((n) => n.label), ['Screen Left', 'Screen Center', 'Screen Right']);
  const one = generateDiagram(proj(screen(4, 2)), cat);
  assert.deepEqual(one.nodes.filter((n) => n.kind === 'ledscreen').map((n) => n.label), ['Screen']);
});

test('Diagrama gerado: as controladoras são as do projeto, partilhadas pelos ecrãs que cortam o mesmo sinal (2 e não 3)', () => {
  const p = three(), d = generateDiagram(p, cat);
  const ctrl = d.nodes.filter((n) => n.device === R5 && !n.backup).sort((u, v) => u.y - v.y);
  assert.equal(ctrl.length, 2);
  assert.deepEqual(ctrl.map((n) => n.label), ['MCTRL R5 #1', 'MCTRL R5 #2']);
  const wallOf = (id: string) => d.nodes.find((n) => n.id === id)!.label;
  const serves = (c: DiagNode) => [...new Set(d.links.filter((l) => l.from.node === c.id && wallOf(l.to.node).startsWith('Screen')).map((l) => wallOf(l.to.node)))].sort();
  assert.deepEqual(serves(ctrl[0]), ['Screen Center', 'Screen Left']);
  assert.deepEqual(serves(ctrl[1]), ['Screen Center', 'Screen Right']);
  const walls = d.nodes.filter((n) => n.kind === 'ledscreen');
  assert.deepEqual(walls.map((w) => d.links.filter((l) => l.to.node === w.id && l.to.port === 'in-led').length).sort(), [3, 4, 8].sort(), 'uma ligação por cadeia usada de cada ecrã');
  assert.equal(new Set(d.links.filter((l) => ctrl.some((c) => c.id === l.from.node)).map((l) => `${l.from.node}:${l.from.index}`)).size, 15, 'cada saída da controladora leva uma só cadeia');
  const rows = (n: DiagNode) => nodeHeight(nodeRows(n, d, p, cat));
  for (let i = 0; i + 1 < ctrl.length; i++) assert.ok(ctrl[i + 1].y >= ctrl[i].y + rows(ctrl[i]), 'as controladoras não se sobrepõem');
});

test('Diagrama gerado: a controladora de backup e as de reserva contam-se uma vez por grupo de ecrãs, com o modelo escolhido no ecrã', () => {
  const p = three();
  for (const s of p.ledProject.screens) s.wiring = { processor: CTRL, backup: 'processor', backupProcessor: 'novastar-mx40-pro', spares: 1 };
  const d = generateDiagram(p, cat);
  const lp = ledProjectOf(p), an = analyzeLedProject(lp, cabinetList(p, cat), cat, p.settings), main = [...an.values()].reduce((t, a) => t + a.processorsNeeded, 0);
  assert.equal(d.nodes.filter((n) => n.device === CTRL && !n.backup && !/reserva/.test(n.label)).length, main, 'as principais são as do corte do projeto');
  assert.ok(d.nodes.filter((n) => n.backup).every((n) => n.device === 'novastar-mx40-pro' && /\(backup\)/.test(n.label)));
  assert.equal(d.nodes.filter((n) => n.backup).length, [...an.values()][0].backup.processors, 'as de backup são as do grupo todo, não de cada ecrã');
  assert.equal(d.nodes.filter((n) => /reserva/.test(n.label)).length, 1, 'uma reserva por grupo, não por ecrã');
  assert.ok(d.links.filter((l) => l.to.port === 'in-led-b').length > 0, 'o backup liga às portas de backup dos ecrãs');
});

test('Diagrama gerado: no ecrã do meio o desenho e as portas S1…Sn dizem o mesmo e têm as cores do corte do projeto (pixel map)', () => {
  const p = three(), d = generateDiagram(p, cat), centro = d.nodes.find((n) => n.label === 'Screen Center')!;
  const r = nodeRows(centro, d, p, cat), ports = r.inputs.filter((x) => x.group.id === 'in-led' && x.used);
  assert.deepEqual(ports.map((x) => x.label), ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8']);
  assert.deepEqual(r.art!.tags.map((t) => t.text), ports.map((x) => x.label), 'a etiqueta no desenho é a da porta');
  assert.deepEqual(r.art!.tags.map((t) => t.color), ports.map((x) => rowColor(centro, x)), 'a cor da porta é a da cadeia no desenho');
  assert.equal(ports[0].chain, 3, 'a primeira porta do meio é a cadeia 4 do corte (P4 no pixel map)');
  assert.equal(rowColor(centro, ports[0]), CHAIN_COLORS[3]);
});

test('Diagrama gerado: as bolas de início de cadeia encolhem com os cabinets, para não se taparem umas às outras', () => {
  const p = three(), d = generateDiagram(p, cat);
  const rOf = (label: string) => nodeRows(d.nodes.find((n) => n.label === label)!, d, p, cat).art!.tags.map((t) => t.r);
  assert.ok(rOf('Screen Left').every((r) => r === 8), 'cabinets grandes: bola inteira');
  const c = rOf('Screen Center');
  assert.ok(c.every((r) => r >= 3 && r < 8), `cabinets pequenos: bola mais pequena (${c})`);
});

test('Diagrama gerado: as ligações dos outputs levam «Output_NN: W px / H px» e as das portas levam o número do projeto', () => {
  const p = three(), d = generateDiagram(p, cat), ctrl = d.nodes.filter((n) => n.device === R5 && !n.backup).sort((u, v) => u.y - v.y);
  const feeds = ctrl.map((c) => d.links.find((l) => l.to.node === c.id && !d.nodes.find((n) => n.id === l.from.node && n.device === R5))!);
  const an = analyzeLedProject(ledProjectOf(p), cabinetList(p, cat), cat, p.settings), units = [...an.values()][0].units;
  assert.deepEqual(feeds.map((l) => l.label), units.map((q, i) => `Output_${String(i + 1).padStart(2, '0')}: ${q.gw}px / ${q.gh}px`));
  const labels = d.links.filter((l) => ctrl.some((c) => c.id === l.from.node)).map((l) => Number(l.label)).sort((a, b) => a - b);
  assert.deepEqual(labels, Array.from({ length: 15 }, (_, i) => i + 1), 'números 1…15 nas 15 cadeias do projeto');
});

test('Diagrama gerado: com redundância as principais passam a «(Main)», cada backup tem o seu output e as portas de backup levam letras', () => {
  const p = three();
  for (const s of p.ledProject.screens) s.wiring = { processor: CTRL, backup: 'processor', backupProcessor: 'novastar-mx40-pro' };
  const d = generateDiagram(p, cat);
  assert.ok(d.nodes.filter((n) => n.device === CTRL && !n.backup).every((n) => /\(Main\)$/.test(n.label)));
  const mirrors = d.nodes.filter((n) => n.backup), outs = d.links.filter((l) => /^Output_\d+:/.test(l.label ?? ''));
  assert.equal(outs.length, d.nodes.filter((n) => n.device && n.device !== 'generic-media-server' && !/reserva/.test(n.label)).length, 'um output por controladora, principal ou backup');
  assert.deepEqual(outs.map((l) => l.label!.slice(0, 9)), outs.map((_, i) => `Output_${String(i + 1).padStart(2, '0')}`));
  const letters = d.links.filter((l) => l.to.port === 'in-led-b').map((l) => l.label);
  assert.ok(letters.length > 0 && letters.every((t) => /^[A-Z]$|^z[a-z]$/.test(t ?? '')));
  assert.ok(mirrors.length > 0);
  const mains = d.nodes.filter((n) => n.device === CTRL && !n.backup && !/reserva/.test(n.label)).sort((u, v) => u.y - v.y);
  assert.deepEqual(mains.map((n) => n.tint), mains.map((_, i) => SOURCE_COLORS[i]), 'cada principal tem a cor da sua source');
  assert.ok(mirrors.every((m) => mains.some((n) => n.tint === m.tint)), 'o backup repete a cor de uma principal');
});

test('etiquetas dos cabos: o número/letra da porta sai junto à saída, o Output junto ao destino e as outras a meio', () => {
  const pts = [{ x: 100, y: 50 }, { x: 150, y: 50 }, { x: 150, y: 90 }, { x: 300, y: 90 }];
  const num = linkLabelPos(pts, '5'), out = linkLabelPos(pts, 'Output_01: 3840px / 1024px'), mid = linkLabelPos(pts, '20 m');
  assert.deepEqual([num.anchor, out.anchor, mid.anchor], ['l', 'r', 'c']);
  assert.ok(num.x > 100 && num.x < 130 && num.y < 50, 'à saída da porta, acima do cabo');
  assert.ok(out.x < 300 && out.y < 90, 'à entrada do destino, acima do cabo');
  assert.equal(mid.x, 150);
});
