import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateEntry, entryData, readZip, writeZip } from '../src/core/zipread';

const sample = new Uint8Array(readFileSync(new URL('./fixtures/zip/sample.zip', import.meta.url)));
const txt = (b: Uint8Array): string => new TextDecoder().decode(b);

test('zipread: lê os nomes e o conteúdo de um zip com e sem compressão', async () => {
  const es = readZip(sample);
  assert.deepEqual(es.map((e) => e.name), ['a/um.json', 'dois.txt', 'stored.bin']);
  assert.equal(txt(await entryData(es[0])), '{"x":1}'.repeat(200));
  assert.equal(txt(await entryData(es[1])), 'olá mundo');
  assert.deepEqual(await entryData(es[2]), new Uint8Array(Array.from({ length: 256 }, (_, i) => i)));
});

test('zipread: reescrever sem mexer mantém os bytes comprimidos e o zip volta a abrir', async () => {
  const es = readZip(sample), again = readZip(writeZip(es));
  assert.deepEqual(again.map((e) => [e.name, e.crc, e.usize, e.csize]), es.map((e) => [e.name, e.crc, e.usize, e.csize]));
  for (let i = 0; i < es.length; i++) assert.deepEqual(again[i].raw, es[i].raw);
});

test('zipread: substituir um ficheiro comprime-o e deixa os outros como estavam', async () => {
  const es = readZip(sample);
  es[1] = await deflateEntry('dois.txt', new TextEncoder().encode('novo texto '.repeat(50)));
  const back = readZip(writeZip(es));
  assert.equal(txt(await entryData(back[1])), 'novo texto '.repeat(50));
  assert.ok(back[1].csize < back[1].usize, 'ficou comprimido');
  assert.deepEqual(back[0].raw, readZip(sample)[0].raw);
});

test('zipread: o CRC-32 guardado é o do conteúdo', async () => {
  const e = await deflateEntry('x', new TextEncoder().encode('123456789'));
  assert.equal(e.crc, 0xcbf43926);
});

test('zipread: algo que não é um zip dá erro claro', () => {
  assert.throws(() => readZip(new Uint8Array([1, 2, 3, 4])), /zip/i);
});
