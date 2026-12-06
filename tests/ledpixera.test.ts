import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { LedScreen, newPiece, newScreen, setSpecialPieces } from '../src/core/ledproject';
import { ledPixera, pixeraScript } from '../src/core/ledpixera';

const cat = new Catalog(JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb);
setSpecialPieces(piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8'))));
const MG = 'yestech-mg10-19';
const mk = (name: string, c: number, r: number): LedScreen => {
  const s = newScreen(name);
  for (let j = 0; j < r; j++) for (let i = 0; i < c; i++) s.pieces.push(newPiece(MG, i * 500, j * 500));
  return s;
};
const proj = (...s: LedScreen[]) => ({ ...emptyProject(), ledProject: { screens: s } });

test('Pixera: um screen por ecrã do LED Project, com o tamanho real em metros e a resolução em px', () => {
  const r = ledPixera(proj(mk('A', 8, 4), mk('B', 6, 4)), cat, 'screen');
  assert.equal(r.length, 2);
  assert.deepEqual([r[0].name, r[0].w, r[0].h, r[0].resX, r[0].resY], ['A', 4, 2, 2048, 1024]);
  assert.deepEqual([r[1].name, r[1].w, r[1].h, r[1].resX, r[1].resY], ['B', 3, 2, 1536, 1024]);
});

test('Pixera: os screens ficam lado a lado, 0,5 m entre eles, com a base no chão', () => {
  const r = ledPixera(proj(mk('A', 8, 4), mk('B', 6, 4)), cat, 'screen');
  assert.deepEqual([r[0].x, r[0].y, r[0].z], [2, 1, 0]);
  assert.deepEqual([r[1].x, r[1].y], [6, 1]);
});

test('Pixera: ecrãs vazios ficam de fora e nomes repetidos ganham sufixo', () => {
  const r = ledPixera(proj(newScreen('Vazio'), mk('A', 2, 2), mk('A', 2, 2)), cat, 'screen');
  assert.deepEqual(r.map((x) => x.name), ['A', 'A (2)']);
});

test('Pixera: sem peças não há screens', () => {
  assert.deepEqual(ledPixera(proj(newScreen('V')), cat, 'screen'), []);
});

test('Pixera: no modo cabinet há um screen por cabinet, 0,5 × 0,5 m, 256 × 256 px, dentro do ecrã', () => {
  const r = ledPixera(proj(mk('A', 8, 4)), cat, 'cabinet');
  assert.equal(r.length, 32);
  assert.ok(r.every((c) => c.w === 0.5 && c.h === 0.5 && c.resX === 256 && c.resY === 256));
  assert.equal(new Set(r.map((c) => c.name)).size, 32, 'nomes únicos');
  const xs = r.map((c) => c.x), ys = r.map((c) => c.y);
  assert.deepEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], [0.25, 3.75, 0.25, 1.75]);
  // o cabinet de cima à esquerda do ecrã (y de projeto = 0) fica no topo do screen no Pixera
  const first = r[0];
  assert.deepEqual([first.x, first.y], [0.25, 1.75]);
});

test('Pixera: o script fala com a API em modo delimitador 0xPX e cria cada screen (addScreen, setSize, setContentResolution)', async () => {
  const screens = ledPixera(proj(mk('A', 8, 4), mk('B', 6, 4)), cat, 'screen');
  const dir = mkdtempSync(join(tmpdir(), 'pxr-')), file = join(dir, 'pixera.mjs');
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  let next = 1000;
  const srv = createServer((sock) => {
    let buf = '';
    sock.on('data', (d) => {
      buf += d.toString('utf8');
      let i: number;
      while ((i = buf.indexOf('0xPX')) >= 0) {
        const req = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 4);
        calls.push({ method: req.method, params: req.params });
        const result = req.method.endsWith('.addScreen') ? ++next : true;
        sock.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result }) + '0xPX');
      }
    });
  });
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  const port = (srv.address() as { port: number }).port;
  writeFileSync(file, pixeraScript(screens, '127.0.0.1', port));
  const code = await new Promise<number | null>((ok) => { const p = spawn(process.execPath, [file], { stdio: 'ignore' }); p.on('exit', ok); });
  srv.close();
  assert.equal(code, 0);
  assert.deepEqual(calls.map((c) => c.method), ['Pixera.Screens.addScreen', 'Pixera.Screens.Screen.setSize', 'Pixera.Screens.Screen.setContentResolution', 'Pixera.Screens.addScreen', 'Pixera.Screens.Screen.setSize', 'Pixera.Screens.Screen.setContentResolution']);
  assert.deepEqual(calls[0].params, { libraryPath: '', name: 'A', xPos: 2, yPos: 1, zPos: 0 });
  assert.deepEqual(calls[1].params, { handle: 1001, xSize: 4, ySize: 2 });
  assert.deepEqual(calls[2].params, { handle: 1001, width: 2048, height: 1024 });
  assert.equal(calls[4].params.handle, 1002);
});

test('Pixera: o script sai com erro e mensagem quando não há ligação', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pxr-')), file = join(dir, 'pixera.mjs');
  writeFileSync(file, pixeraScript(ledPixera(proj(mk('A', 2, 2)), cat, 'screen'), '127.0.0.1', 1));
  const code = await new Promise<number | null>((ok) => { const p = spawn(process.execPath, [file], { stdio: 'ignore' }); p.on('exit', ok); });
  assert.notEqual(code, 0);
});
