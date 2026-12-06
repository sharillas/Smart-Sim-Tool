import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scrBuild, scrParse, type ScrCabinet } from '../src/core/scr';

const fx = (n: string): Uint8Array => new Uint8Array(readFileSync(new URL(`./fixtures/scr/${n}.scr`, import.meta.url)));
const nova = (n: string): Uint8Array => new Uint8Array(readFileSync(new URL(`./fixtures/novalct/${n}`, import.meta.url)));
/** `ports` colunas de `rows` cabinets, uma porta por coluna, com a cadeia a subir (ligação 0 em baixo), como nas amostras de controlo. */
const grid = (ports: number, rows: number): ScrCabinet[] => {
  const out: ScrCabinet[] = [];
  for (let p = 0; p < ports; p++) for (let i = 0; i < rows; i++) out.push({ port: p, idx: rows - 1 - i, x: p * 192, y: i * 192, w: 192, h: 192 });
  return out;
};

test('scr: lê as 5 amostras do NovaLCT com as somas de verificação certas', () => {
  for (const [n, b] of [['1_cabinet', fx('1_cabinet')], ['2_ports_6_cabinets', fx('2_ports_6_cabinets')], ['6_horizontal', fx('6_horizontal')], ['tiras_esq', fx('tiras_esq')], ['a8s', nova('a8s_10x6_screen.scr')]] as const) {
    const r = scrParse(b);
    assert.equal(r.ok, true, n);
    if (r.ok) assert.equal(r.checksumsOk, true, n);
  }
});

test('scr: cada cabinet guarda a porta da controladora e a ligação na cadeia; coluna e linha vêm a seguir', () => {
  const r = scrParse(nova('a8s_10x6_screen.scr'));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.cabinets.length, 60);
  assert.deepEqual([r.inputW, r.inputH], [1920, 1200]);
  // O topologyData.json que o NovaLCT grava ao lado diz a porta (PortIndex) e a ligação (ConnectIndex) de cada posição.
  const topo = JSON.parse(new TextDecoder().decode(nova('topologyData.json'))).Screens[0].Topologys as { PortIndex: number; ConnectIndex: number; X: number; Y: number }[];
  assert.equal(topo.length, 60);
  const want = new Map(topo.map((t) => [`${t.X},${t.Y}`, `${t.PortIndex}/${t.ConnectIndex}`]));
  for (const c of r.cabinets) {
    assert.equal(`${c.port}/${c.idx}`, want.get(`${c.x},${c.y}`), `cabinet em ${c.x},${c.y}`);
    assert.equal(c.col, c.x / 192);
    assert.equal(c.row, c.y / 192);
  }
});

test('scr: reproduz byte a byte o ecrã A8s-N 10×6 gravado pelo NovaLCT 5.4.3 (serpentina por duas colunas em cada porta)', () => {
  const orig = nova('a8s_10x6_screen.scr');
  const r = scrParse(orig);
  assert.ok(r.ok);
  if (!r.ok) return;
  const cabs: ScrCabinet[] = r.cabinets.map((c) => ({ port: c.port, idx: c.idx, x: c.x, y: c.y, w: c.w, h: c.h }));
  assert.deepEqual(scrBuild(cabs, { inputW: 1920, inputH: 1200 }), orig);
});

test('scr: TIRAS_ESQ reescrito é igual ao original (120 posições, cadeias de 15 em serpentina por três colunas)', () => {
  const orig = fx('tiras_esq');
  const r = scrParse(orig);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.cabinets.length, 120);
  assert.deepEqual([r.inputW, r.inputH], [1920, 1152]);
  const cabs: ScrCabinet[] = r.cabinets.map((c) => ({ port: c.port, idx: c.idx, x: c.x, y: c.y, w: c.w, h: c.h, f1: c.f1, f2: c.f2 }));
  assert.deepEqual(scrBuild(cabs, { inputW: r.inputW, inputH: r.inputH }), orig);
});

test('scr: reproduz byte a byte os 3 ficheiros de controlo (formato com bloco extra antes dos cantos)', () => {
  const six: ScrCabinet[] = [0, 1, 2, 3, 4, 5].map((i) => ({ port: 0, idx: i, x: i * 192, y: 0, w: 192, h: 192 }));
  const opt = { inputW: 1920, inputH: 1080, flavor: 'long' as const };
  assert.deepEqual(scrBuild(grid(1, 1), opt), fx('1_cabinet'));
  assert.deepEqual(scrBuild(grid(2, 3), opt), fx('2_ports_6_cabinets'));
  assert.deepEqual(scrBuild(six, opt), fx('6_horizontal'));
});

test('scr: seis cabinets em linha numa só porta são a ligação 0 a 5 da porta 0', () => {
  const r = scrParse(fx('6_horizontal'));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.cabinets.map((c) => [c.port, c.idx, c.col, c.row, c.x]), [0, 1, 2, 3, 4, 5].map((i) => [0, i, i, 0, i * 192]));
});

test('scr: uma serpentina que atravessa colunas escreve porta e ligação do cabo, e colunas e linhas no cabeçalho', () => {
  // 2 colunas × 3 linhas numa só porta: sobe a coluna 1 (ligação 0–2) e desce a coluna 0 (3–5).
  const cabs: ScrCabinet[] = [];
  for (let i = 0; i < 3; i++) cabs.push({ port: 0, idx: 2 - i, x: 192, y: i * 192, w: 192, h: 192 });
  for (let i = 0; i < 3; i++) cabs.push({ port: 0, idx: 3 + i, x: 0, y: i * 192, w: 192, h: 192 });
  const bytes = scrBuild(cabs, { inputW: 1920, inputH: 1080 });
  assert.equal(bytes[0x145], 2, 'colunas');
  assert.equal(bytes[0x147], 3, 'linhas');
  const r = scrParse(bytes);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.checksumsOk, true);
  // Gravados por coluna e depois por linha, como o NovaLCT.
  assert.deepEqual(r.cabinets.map((c) => [c.col, c.row, c.port, c.idx]), [[0, 0, 0, 3], [0, 1, 0, 4], [0, 2, 0, 5], [1, 0, 0, 2], [1, 1, 0, 1], [1, 2, 0, 0]]);
});

test('scr: a ordem em que se dão os cabinets não muda o ficheiro', () => {
  const a = grid(3, 4), b = [...a].reverse();
  assert.deepEqual(scrBuild(b), scrBuild(a));
});

test('scr: layout qualquer escreve e lê de volta', () => {
  const cabs = grid(4, 5);
  const r = scrParse(scrBuild(cabs, { inputW: 1920, inputH: 1080 }));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.checksumsOk, true);
  assert.deepEqual(r.cabinets.map((c) => [c.port, c.idx, c.x, c.y, c.w, c.h]), cabs.map((c) => [c.port, c.idx, c.x, c.y, c.w, c.h]));
});

test('scr: sem DSCI ou com poucos bytes não é um .scr', () => {
  assert.equal(scrParse(new Uint8Array([1, 2, 3])).ok, false);
  const bad = new Uint8Array(fx('1_cabinet')); bad[0] = 0x58;
  assert.equal(scrParse(bad).ok, false);
});

test('scr: uma soma de verificação estragada é detetada', () => {
  const b = new Uint8Array(fx('2_ports_6_cabinets')); b[0x150] ^= 1;
  const r = scrParse(b);
  assert.ok(r.ok);
  if (r.ok) assert.equal(r.checksumsOk, false);
});
