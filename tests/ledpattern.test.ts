import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { LedWallItem, defaultWiring, parseProject } from '../src/core/model';
import { analyzeWiring } from '../src/core/wiring';
import {
  barFront, checkerIndex, circleRadius, fitScale, frameNumber, isAnimated, ledPatternOf, phaseAt, radarAngle, tileChains, tileLabel, tileRect, timecode,
} from '../src/core/ledpattern';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const cat = new Catalog(db);
const wall = (over: Partial<LedWallItem> = {}): LedWallItem => ({
  id: 'l', type: 'ledwall', name: 'L', panel: 'traulux-trent-26-reto', cols: 4, rows: 3, curveDeg: 0, brightnessPct: 100,
  pos: [0, 0, 0], rot: [0, 0, 0], wiring: { ...defaultWiring(), processor: 'novastar-mctrl-r5' }, ...over,
});

test('Pixel map: painéis em píxeis, linha 0 em baixo', () => {
  const res: [number, number] = [192, 192];
  assert.deepEqual(tileRect(0, 4, 3, res), { x: 0, y: 384, w: 192, h: 192, col: 0, row: 0 });
  assert.deepEqual(tileRect(11, 4, 3, res), { x: 576, y: 0, w: 192, h: 192, col: 3, row: 2 });
  // «coluna, linha» como no media server: linha 1 em cima.
  assert.equal(tileLabel(0, 4, 3, 'colrow'), '1,3');
  assert.equal(tileLabel(11, 4, 3, 'colrow'), '4,1');
  assert.equal(tileLabel(0, 4, 3, 'none'), '');
});

test('Pixel map: xadrez sem vizinhos da mesma cor, com 2 a 4 cores', () => {
  for (const n of [2, 3, 4])
    for (let r = 0; r < 6; r++)
      for (let c = 0; c < 6; c++) {
        const k = checkerIndex(c, r, n);
        assert.ok(k >= 0 && k < n);
        assert.notEqual(k, checkerIndex(c + 1, r, n), `n=${n} horizontal`);
        assert.notEqual(k, checkerIndex(c, r + 1, n), `n=${n} vertical`);
      }
});

test('Pixel map: porta e posição de cada painel vêm da cablagem', () => {
  const w = analyzeWiring(wall(), cat, { mainsVoltage: 230, ambientLux: 0 })!;
  const ch = tileChains(w, 'data');
  assert.equal(ch.length, 12);
  assert.ok(ch.every((c) => c.chain >= 0), 'todos os painéis têm sinal');
  const first = w.data[0].tiles[0];
  assert.deepEqual(ch[first], { chain: 0, index: 0 });
  assert.equal(tileLabel(first, 4, 3, 'port', ch), 'P1·1');
  // Painel sem cadeia em modo manual.
  const m = analyzeWiring(wall({ wiring: { ...defaultWiring(), dataMode: 'manual', data: [[0, 1]] } }), cat, { mainsVoltage: 230, ambientLux: 0 })!;
  const mc = tileChains(m, 'data');
  assert.equal(tileLabel(1, 4, 3, 'port', mc), 'P1·2');
  assert.equal(tileLabel(5, 4, 3, 'port', mc), '—');
});

test('Pixel map: opções por omissão, gravação e escala para paredes enormes', () => {
  const p = ledPatternOf(wall({ pattern: { mode: 'gray', guides: { circle: false } as never, colors: ['#fff'] } }));
  assert.equal(p.mode, 'gray');
  assert.equal(p.guides.circle, false);
  assert.equal(p.guides.border, true, 'guias em falta ficam por omissão');
  assert.equal(p.colors.length, 2, 'menos de 2 cores volta ao padrão');
  const proj = parseProject(JSON.stringify({ format: 'smartsim', version: 1, items: [wall({ pattern: { mode: 'solid', solid: '#ff0000' } })] }));
  assert.equal(ledPatternOf(proj.items[0] as LedWallItem).solid, '#ff0000');
  assert.equal(fitScale(3840, 2160), 1);
  assert.ok(fitScale(40000, 2000) < 0.42 && fitScale(40000, 2000) > 0.4);
});

test('Sinais dinâmicos: fase, radar, círculo, barra e relógio', () => {
  assert.equal(phaseAt(0, 4), 0);
  assert.equal(phaseAt(5, 4), 0.25);
  assert.equal(phaseAt(-1, 4), 0.75, 'tempo negativo continua na volta');
  // Radar começa às 12 h e anda no sentido dos ponteiros (canvas com y para baixo).
  assert.equal(radarAngle(0), -Math.PI / 2);
  assert.ok(Math.abs(radarAngle(0.25)) < 1e-12, '3 h ao fim de um quarto de volta');
  assert.equal(circleRadius(1, 300, 400), 250, 'chega ao canto');
  assert.equal(barFront(0, 1000, 100), 0);
  assert.equal(barFront(1, 1000, 100), 1100, 'a barra sai inteira');
  assert.equal(timecode(new Date(2026, 0, 1, 9, 5, 7, 500), 50), '09:05:07:25');
  assert.equal(frameNumber(1.5, 60), 90);
  assert.equal(frameNumber(86400 + 1, 60), 60, 'volta à meia-noite');
  const a = ledPatternOf(wall({ pattern: { anim: { sweep: 'radar' } as never } })).anim;
  assert.equal(a.sweep, 'radar');
  assert.equal(a.period, 4, 'o resto vem por omissão');
  assert.equal(isAnimated(a), true);
  assert.equal(isAnimated(ledPatternOf(wall()).anim), false);
});
