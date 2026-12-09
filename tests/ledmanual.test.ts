import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultScreenWiring } from '../src/core/ledwiring';
import { addChain, appendToChain, clearChains, removeChain, removePiece, reverseChain, startManual, chainOfPiece } from '../src/core/ledmanual';

const W = () => defaultScreenWiring();

test('startManual: passa a manual e parte das cadeias automáticas atuais (cópia, sem alterar a origem)', () => {
  const w = W();
  const auto = [['a', 'b'], ['c']];
  startManual(w, 'data', auto);
  assert.equal(w.dataMode, 'manual');
  assert.deepEqual(w.data, [['a', 'b'], ['c']]);
  w.data[0].push('x');
  assert.deepEqual(auto, [['a', 'b'], ['c']]);
});

test('startManual: no power mexe em powerMode e power', () => {
  const w = W();
  startManual(w, 'power', [['a']]);
  assert.equal(w.powerMode, 'manual');
  assert.equal(w.dataMode, 'auto');
  assert.deepEqual(w.power, [['a']]);
});

test('startManual: cadeias vazias do automático são descartadas', () => {
  const w = W();
  startManual(w, 'data', [[], ['a'], []]);
  assert.deepEqual(w.data, [['a']]);
});

test('appendToChain: acrescenta no fim da porta pedida', () => {
  const w = W();
  w.data = [['a'], []];
  appendToChain(w, 'data', 1, 'b');
  appendToChain(w, 'data', 1, 'c');
  assert.deepEqual(w.data, [['a'], ['b', 'c']]);
});

test('appendToChain: uma peça só pode estar numa cadeia — sai da anterior ao ser atribuída a outra', () => {
  const w = W();
  w.data = [['a', 'b', 'c'], ['d']];
  appendToChain(w, 'data', 1, 'b');
  assert.deepEqual(w.data, [['a', 'c'], ['d', 'b']]);
});

test('appendToChain: a mesma peça outra vez na mesma cadeia passa para o fim, sem duplicar', () => {
  const w = W();
  w.data = [['a', 'b', 'c']];
  appendToChain(w, 'data', 0, 'a');
  assert.deepEqual(w.data, [['b', 'c', 'a']]);
});

test('appendToChain: cria as cadeias que faltam até à porta pedida', () => {
  const w = W();
  appendToChain(w, 'data', 2, 'a');
  assert.deepEqual(w.data, [[], [], ['a']]);
});

test('appendToChain: dados e power são independentes', () => {
  const w = W();
  w.data = [['a']];
  appendToChain(w, 'power', 0, 'a');
  assert.deepEqual(w.data, [['a']]);
  assert.deepEqual(w.power, [['a']]);
});

test('removePiece: tira a peça da cadeia onde estiver e mantém as portas (mesmo vazias)', () => {
  const w = W();
  w.data = [['a'], ['b', 'c']];
  removePiece(w, 'data', 'a');
  assert.deepEqual(w.data, [[], ['b', 'c']]);
  removePiece(w, 'data', 'inexistente');
  assert.deepEqual(w.data, [[], ['b', 'c']]);
});

test('addChain: acrescenta uma porta vazia e devolve o seu índice', () => {
  const w = W();
  w.data = [['a']];
  assert.equal(addChain(w, 'data'), 1);
  assert.deepEqual(w.data, [['a'], []]);
});

test('removeChain: apaga a porta e as seguintes sobem um lugar', () => {
  const w = W();
  w.data = [['a'], ['b'], ['c']];
  removeChain(w, 'data', 1);
  assert.deepEqual(w.data, [['a'], ['c']]);
  removeChain(w, 'data', 9);
  assert.deepEqual(w.data, [['a'], ['c']]);
});

test('reverseChain: inverte o sentido da cadeia', () => {
  const w = W();
  w.data = [['a', 'b', 'c']];
  reverseChain(w, 'data', 0);
  assert.deepEqual(w.data, [['c', 'b', 'a']]);
});

test('clearChains: esvazia tudo mas deixa o modo manual', () => {
  const w = W();
  startManual(w, 'data', [['a']]);
  clearChains(w, 'data');
  assert.deepEqual(w.data, []);
  assert.equal(w.dataMode, 'manual');
});

test('chainOfPiece: índice da cadeia da peça, ou -1', () => {
  assert.equal(chainOfPiece([['a'], ['b', 'c']], 'c'), 1);
  assert.equal(chainOfPiece([['a']], 'z'), -1);
});

import { movePrimary } from '../src/core/ledmanual';
test('movePrimary: a cadeia da porta 0 vai para a livre 3, a origem fica vazia e o ecrã passa a manual', () => {
  const w = W();
  const ok = movePrimary(w, 0, 3, [['a', 'b'], ['c']]);
  assert.equal(ok, true);
  assert.equal(w.dataMode, 'manual');
  assert.deepEqual(w.data, [[], ['c'], [], ['a', 'b']]);
});
test('movePrimary: em modo manual usa as cadeias do ecrã', () => {
  const w = W();
  w.dataMode = 'manual'; w.data = [['a'], ['b']];
  assert.equal(movePrimary(w, 1, 5), true);
  assert.deepEqual(w.data, [['a'], [], [], [], [], ['b']]);
});
test('movePrimary: destino ocupado, origem vazia ou índices inválidos devolvem false e não mudam nada', () => {
  const w = W();
  w.dataMode = 'manual'; w.data = [['a'], ['b'], []];
  const before = JSON.stringify(w);
  assert.equal(movePrimary(w, 0, 1), false);   // ocupado
  assert.equal(movePrimary(w, 2, 0), false);   // origem vazia
  assert.equal(movePrimary(w, 0, 0), false);   // mesmo sítio
  assert.equal(movePrimary(w, 0, -1), false);
  assert.equal(movePrimary(w, 9, 3), false);
  assert.equal(movePrimary(w, 0, 1.5), false);
  assert.equal(JSON.stringify(w), before);
});
