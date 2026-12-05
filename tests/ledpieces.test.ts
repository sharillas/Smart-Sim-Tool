import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { piecesOf } from '../src/core/ledpieces';

const json = JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8'));
const list = piecesOf(json);
const by = (id: string) => list.find((c) => c.id === id)!;

test('Peças LED: ids únicos, tipos válidos e fonte com URL', () => {
  assert.equal(list.length, json.pieces.length, 'nenhuma entrada foi descartada');
  assert.equal(new Set(list.map((c) => c.id)).size, list.length);
  for (const c of list) {
    assert.ok(['rect', 'triangle', 'quarter', 'strip'].includes(c.kind), c.id);
    assert.ok(json.sources[c.source ?? '']?.u?.startsWith('https://'), `${c.id}: fonte`);
  }
});

test('Peças LED: a resolução bate com a medida pelo passo real (500 ÷ res)', () => {
  for (const c of list) {
    assert.ok(Math.abs(c.w / c.res[0] - c.pitch) / c.pitch < 0.06, `${c.id} largura`);
    assert.ok(Math.abs(c.h / c.res[1] - c.pitch) / c.pitch < 0.06, `${c.id} altura`);
  }
});

test('Peças LED: valores deduzidos do MG12, MG14 e MG13 e dados do chão', () => {
  assert.deepEqual(by('yestech-mg12-26').res, [192, 192]);
  assert.deepEqual(by('yestech-mg14-26').res, [96, 192]);
  assert.equal(by('yestech-mg13-39').kind, 'quarter');
  assert.equal(by('yestech-mg13-39').estimate, true);
  assert.deepEqual(by('yestech-mg14-26').power, { max: 26.25, avg: 8.75 });
  assert.equal(by('yestech-dancefloor-29').category, 'floor');
  assert.equal(by('yestech-dancefloor-29').floor?.loadKg, 4600);
  assert.deepEqual(by('yestech-dancefloor-39').res, [128, 128]);
});

test('Peças LED: entradas inválidas são descartadas sem lançar', () => {
  assert.deepEqual(piecesOf({ pieces: [{ id: 'x' }] } as never), []);
  assert.deepEqual(piecesOf({} as never), []);
});

test('Peças LED: a tira MG11 (125 × 500 mm) é uma estimativa com 32 × 128 px', () => {
  const c = by('yestech-mg11-39');
  assert.equal(c.kind, 'strip');
  assert.deepEqual(c.res, [32, 128]);
  assert.equal(c.estimate, true);
});
