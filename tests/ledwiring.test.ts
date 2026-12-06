import { test } from 'node:test';
import assert from 'node:assert/strict';
import { screenWiringOf } from '../src/core/ledwiring';
import { duplicateScreen, ledProjectOf, newPiece, newScreen } from '../src/core/ledproject';

test('cablagem do ecrã: valores omissos iguais aos do 3D, mais controladoras, entrada, backup e reservas', () => {
  assert.deepEqual(screenWiringOf({}), {
    processor: '', controllers: 0, input: 'std4k', srcW: 0, srcH: 0, fps: 60, bitDepth: 8,
    dataMode: 'auto', dataStart: 'bl', dataDir: 'auto', data: [],
    backup: 'none', backupProcessor: '', spares: 0, spareProcessor: '',
    circuitA: 16, powerMode: 'auto', powerStart: 'bl', powerDir: 'v', power: [],
  });
});

test('cablagem do ecrã: o sinal de entrada omisso é a fonte 4096 × 2160 e a direção é automática', () => {
  const w = screenWiringOf({ wiring: { input: '' } });
  assert.deepEqual([w.input, w.srcW, w.srcH, w.dataDir], ['std4k', 0, 0, 'auto']);
  const c = screenWiringOf({ wiring: { input: 'hdmi', srcW: 3840, srcH: 2160, dataDir: 'h' } });
  assert.deepEqual([c.input, c.srcW, c.srcH, c.dataDir], ['hdmi', 3840, 2160, 'h']);
  assert.equal(screenWiringOf({ wiring: { dataDir: 'x' as 'v' } }).dataDir, 'auto');
});

test('cablagem do ecrã: valores inválidos voltam ao omisso e as cadeias só guardam ids', () => {
  const w = screenWiringOf({
    wiring: { fps: -5, bitDepth: 12 as 8, dataStart: 'xx' as 'bl', circuitA: 0, data: [['a', 1 as unknown as string, 'b']], backup: 'x' as 'none' },
  });
  assert.equal(w.fps, 60);
  assert.equal(w.bitDepth, 8);
  assert.equal(w.dataStart, 'bl');
  assert.equal(w.circuitA, 16);
  assert.equal(w.backup, 'none');
  assert.deepEqual(w.data, [['a', 'b']]);
});

test('cablagem do ecrã: ledProjectOf guarda a cablagem normalizada, só nos ecrãs que a têm, em cópia profunda', () => {
  const a = newScreen('com'), b = newScreen('sem');
  a.wiring = { fps: 50, processor: 'novastar-mctrl4k', data: [['p1', 'p2']] };
  const lp = ledProjectOf({ ledProject: { screens: [a, b] } });
  assert.equal(lp.screens[0].wiring?.fps, 50);
  assert.equal(lp.screens[0].wiring?.circuitA, 16, 'completa o que falta');
  assert.equal('wiring' in lp.screens[1], false);
  lp.screens[0].wiring!.data![0].push('x');
  assert.deepEqual(a.wiring!.data, [['p1', 'p2']], 'cópia profunda');
});

test('duplicar ecrã: peças novas, cablagem copiada e cadeias manuais a seguir os ids novos', () => {
  const sc = newScreen('A');
  sc.pieces = [newPiece('x', 0, 0), newPiece('x', 500, 0)];
  sc.wiring = { processor: 'novastar-mctrl4k', fps: 50, dataMode: 'manual', data: [[sc.pieces[1].id, sc.pieces[0].id]], power: [[sc.pieces[0].id, 'fantasma']] };
  const copy = duplicateScreen(sc, 'A (cópia)');
  assert.notEqual(copy.id, sc.id);
  assert.equal(copy.name, 'A (cópia)');
  assert.equal(copy.wiring?.fps, 50);
  assert.deepEqual(copy.wiring?.data, [[copy.pieces[1].id, copy.pieces[0].id]]);
  assert.deepEqual(copy.wiring?.power, [[copy.pieces[0].id]], 'ids que não existem desaparecem');
  assert.ok(copy.pieces.every((p, i) => p.id !== sc.pieces[i].id && p.x === sc.pieces[i].x));
  assert.deepEqual(sc.wiring?.data, [[sc.pieces[1].id, sc.pieces[0].id]], 'o original não muda');
});

test('duplicar ecrã: sem cablagem, a cópia também não a tem', () => {
  const sc = newScreen('A');
  sc.pieces = [newPiece('x', 0, 0)];
  assert.equal('wiring' in duplicateScreen(sc, 'B'), false);
});
