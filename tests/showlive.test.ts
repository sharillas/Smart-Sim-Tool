import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { newPiece, newScreen } from '../src/core/ledproject';
import { LIVE_RUNTIME, liveHtml, liveModel } from '../src/core/showlive';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const special = piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8')));
const MG = 'yestech-mg10-19', TRI = 'yestech-mg12-26';

function project() {
  const p = emptyProject();
  const a = newScreen('Palco <A>'), b = newScreen('Vazio'), c = newScreen('Lado');
  a.pieces.push(newPiece(MG, 0, 0), newPiece(MG, 500, 0), newPiece(TRI, 1000, 0));
  c.pieces.push(newPiece(MG, 0, 0));
  p.ledProject = { screens: [a, b, c], customCabinets: [], canvas: { gap: 0 } };
  return p;
}

test('modelo: um ecrã por ecrã com peças (os vazios saem), em px, com o polígono de cada peça', () => {
  const m = liveModel(project(), cat, special);
  assert.deepEqual(m.screens.map((s) => s.name), ['Palco <A>', 'Lado']);
  const a = m.screens[0];
  assert.equal(a.polys.length, 3);
  assert.equal(a.polys[2].length, 3, 'o triângulo tem 3 vértices');
  assert.equal(m.screens[1].x, a.w, 'o segundo ecrã começa onde acaba o primeiro');
  assert.equal(m.w, a.w + m.screens[1].w);
  assert.ok(m.h >= a.h);
});

test('modelo: sem ecrãs com peças a tela fica vazia', () => {
  const m = liveModel(emptyProject(), cat, special);
  assert.deepEqual([m.w, m.h, m.screens.length], [0, 0, 0]);
});

test('HTML: documento completo, sem pedidos à rede, com o modelo em JSON e o título escapado', () => {
  const html = liveHtml(liveModel(project(), cat, special), null, 'Cliente </script><b>');
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(html.trimEnd().endsWith('</html>'));
  assert.ok(!/https?:\/\//.test(html), 'sem URLs externos');
  assert.ok(!html.includes('</script><b>'), 'o título não fecha o script');
  assert.ok(html.includes('&lt;/script&gt;&lt;b&gt;'));
  const m = /<script type="application\/json" id="live-model">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(m);
  const data = JSON.parse(m![1].replace(/\\u003c/g, '<'));
  assert.equal(data.screens.length, 2);
  assert.equal(data.screens[0].name, 'Palco <A>');
});

test('HTML: o nome de um ecrã com </script> não fecha o bloco JSON', () => {
  const p = project();
  p.ledProject!.screens![0].name = '</script><script>alert(1)</script>';
  const html = liveHtml(liveModel(p, cat, special), null, 't');
  assert.equal((html.match(/<script/g) ?? []).length, 3, 'só os dois JSON e o runtime');
});

test('HTML: com média embebida leva o data URL e o tipo', () => {
  const html = liveHtml(liveModel(project(), cat, special), { kind: 'video', dataUrl: 'data:video/mp4;base64,AAAA' }, 't');
  assert.ok(html.includes('data:video/mp4;base64,AAAA'));
  assert.ok(html.includes('"video"'));
});

test('runtime: desenha com um contexto falso — um clip e um traço por ecrã/peça, e a imagem cobre a tela toda', () => {
  const draw = new Function(`${LIVE_RUNTIME}; return liveDraw;`)() as (g: unknown, m: unknown, media: unknown, t: number) => void;
  const calls: string[] = [];
  const g = new Proxy({}, { get: (_t, k: string) => (k === 'canvas' ? { width: 100, height: 10 } : (...a: unknown[]) => { calls.push(`${k}`); void a; return k === 'createLinearGradient' ? { addColorStop: () => undefined } : undefined; }), set: () => true });
  const m = liveModel(project(), cat, special);
  draw(g, m, { el: {}, w: 1920, h: 1080 }, 0);
  assert.equal(calls.filter((c) => c === 'clip').length, 2);
  assert.equal(calls.filter((c) => c === 'drawImage').length, 2);
  assert.equal(calls.filter((c) => c === 'stroke').length, 4, 'um traço por peça');
  calls.length = 0;
  draw(g, m, null, 0);
  assert.equal(calls.filter((c) => c === 'drawImage').length, 0);
  assert.ok(calls.includes('fillText'), 'sem média mostra o padrão de teste com o nome do ecrã');
});

test('runtime: uma imagem que não se consegue desenhar cai no padrão de teste em vez de parar o ciclo', () => {
  const draw = new Function(`${LIVE_RUNTIME}; return liveDraw;`)() as (g: unknown, m: unknown, media: unknown, t: number) => void;
  const calls: string[] = [];
  const g = new Proxy({}, { get: (_t, k: string) => (k === 'canvas' ? { width: 100, height: 10 } : (...a: unknown[]) => { void a; if (k === 'drawImage') throw new Error('InvalidStateError'); calls.push(k); return k === 'createLinearGradient' ? { addColorStop: () => undefined } : undefined; }), set: () => true });
  assert.doesNotThrow(() => draw(g, liveModel(project(), cat, special), { el: {}, w: 10, h: 10 }, 0));
  assert.ok(calls.includes('fillText'), 'mostra o padrão de teste');
});
