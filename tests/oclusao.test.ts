// Oclusão da luz: o que está atrás de uma tela, de um ledwall ou de um estrado fica à sombra.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog } from '../src/core/db';
import { demoProject, newLedWall, newStage, newSurface } from '../src/core/model';
import type { LedWallItem, Project, SurfaceItem } from '../src/core/model';
import { surfaceLuxMap } from '../src/core/coverage';
import { blocked, occludersOf } from '../src/core/occlusion';
import { analyzeProject } from '../src/core/report';
import { DECKS } from '../src/core/stagedex';

let ledPanel = '';
const cat = new Catalog(JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')));

/** Tela de 4 × 2,25 m em z = 0 e uma parede de 12 × 6 m dois metros atrás, com um projetor de frente. */
function scene(): { p: Project; screen: SurfaceItem; wall: SurfaceItem } {
  const p = demoProject();
  const proj = p.items.find((i) => i.type === 'projector')!;
  ledPanel = (p.items.find((i) => i.type === 'ledwall') as LedWallItem).panel;
  p.items = [proj];
  if (proj.type === 'projector') { proj.pos = [0, 1.5, 9]; proj.rot = [0, 0, 0]; proj.shiftV = 0; proj.shiftH = 0; }
  const screen = { ...newSurface('plane', 1), id: 'tela', width: 4, height: 2.25, pos: [0, 1.5, 0] as [number, number, number], rot: [0, 0, 0] as [number, number, number] };
  const wall = { ...newSurface('plane', 2), id: 'parede', width: 12, height: 6, pos: [0, 3, -2] as [number, number, number], rot: [0, 0, 0] as [number, number, number] };
  p.items.push(screen, wall);
  return { p, screen, wall };
}

/** Lux no ponto (x, y) de uma superfície plana de frente, pelo mapa. */
const at = (s: SurfaceItem, map: { nu: number; nv: number; lux: Float32Array }, x: number, y: number): number => {
  const i = Math.min(map.nu - 1, Math.max(0, Math.floor(((x - s.pos[0]) / s.width + 0.5) * map.nu)));
  const j = Math.min(map.nv - 1, Math.max(0, Math.floor(((y - s.pos[1]) / s.height + 0.5) * map.nv)));
  return map.lux[j * map.nu + i];
};

test('Oclusão: a parede atrás da tela fica à sombra da tela', () => {
  const { p, screen, wall } = scene();
  const alone = surfaceLuxMap(wall, { ...p, items: p.items.filter((i) => i.id !== 'tela') }, cat);
  assert.ok(at(wall, alone, 0, 1.5) > 0, 'sem a tela, o centro da parede recebe luz');
  const map = surfaceLuxMap(wall, p, cat);
  assert.equal(at(wall, map, 0, 1.5), 0, 'atrás do centro da tela não chega luz');
  assert.equal(at(wall, map, 1.2, 2), 0, 'nem atrás de outro ponto da tela');
  assert.ok(surfaceLuxMap(screen, p, cat).coverage > 0.5, 'a tela continua iluminada');
  assert.ok(map.coverage < alone.coverage, 'a parede tem menos área iluminada do que sem a tela');
});

test('Oclusão: a luz que passa ao lado da tela continua a chegar à parede', () => {
  const { p, wall } = scene();
  const proj = p.items.find((i) => i.type === 'projector')!;
  // Tela estreita: a imagem é mais larga do que ela e o excesso vai para a parede.
  const screen = p.items.find((i) => i.id === 'tela') as SurfaceItem;
  screen.width = 1;
  const map = surfaceLuxMap(wall, p, cat), a = analyzeProject(p, cat);
  const half = (a.projectors[0].imageWidth ?? 4) / 2;
  assert.ok(half > 1, `a imagem tem ${half * 2} m de largura`);
  assert.equal(at(wall, map, 0, 1.5), 0, 'atrás da tela: sombra');
  assert.ok(at(wall, map, Math.min(half * 0.8, 5), 1.5) > 0, 'ao lado da tela: luz');
  void proj;
});

test('Oclusão: uma tela de uma só face também tapa a luz que lhe chega por trás', () => {
  const { p, wall } = scene();
  const screen = p.items.find((i) => i.id === 'tela') as SurfaceItem;
  screen.rot = [180, 0, 0]; screen.twoSided = false;
  assert.equal(at(wall, surfaceLuxMap(wall, p, cat), 0, 1.5), 0);
});

test('Oclusão: ledwalls e estrados tapam a luz; os ocultos não', () => {
  const { p, wall } = scene();
  p.items = p.items.filter((i) => i.id !== 'tela');
  const led = { ...newLedWall(1, ledPanel), pos: [0, 1.5, 0] as [number, number, number], rot: [0, 0, 0] as [number, number, number], cols: 8, rows: 6 };
  p.items.push(led);
  assert.ok(cat.led(led.panel), 'o painel de exemplo existe na base de dados');
  assert.equal(at(wall, surfaceLuxMap(wall, p, cat), 0, 1.5), 0, 'atrás do ledwall: sombra');
  led.hidden = true;
  assert.ok(at(wall, surfaceLuxMap(wall, p, cat), 0, 1.5) > 0, 'ledwall oculto não faz sombra');
  // Estrado de 2 × 1 m a 1 m de altura: o chão por baixo dele não recebe luz de um projetor por cima.
  const stage = { ...newStage(1, DECKS[0].id), pos: [0, 1, 4] as [number, number, number], rot: [0, 0, 0] as [number, number, number], cols: 1, rows: 1, stairs: 'none' as const };
  const occ = occludersOf({ ...p, items: [stage] }, cat);
  assert.equal(occ.boxes.length >= 1, true);
  assert.equal(blocked(occ, [0, 5, 4], [0, 0, 4]), true, 'por cima do estrado para o chão: tapado');
  assert.equal(blocked(occ, [0, 5, 4], [3, 0, 4]), false, 'ao lado do estrado: livre');
  assert.equal(blocked(occ, [0, 5, 4], [0, 1, 4]), false, 'o próprio tampo não se tapa a si mesmo');
});

test('Oclusão: o cálculo continua rápido com sala, telas e vários projetores', () => {
  const p = demoProject();
  p.venue = { on: true, w: 22, d: 24, h: 7, x: 0, z: 6, walls: { front: true, back: true, left: true, right: true }, ceiling: true, receive: true };
  const t0 = performance.now();
  const a = analyzeProject(p, cat);
  const ms = performance.now() - t0;
  assert.ok(a.surfaces.length >= 6);
  assert.ok(ms < 1500, `análise em ${Math.round(ms)} ms`);
  // A parede do fundo, atrás da tela, tem sombra: menos cobertura do que a área da imagem projetada.
  const back = a.surfaces.find((s) => s.id === 'venue-front')!;
  assert.ok(back.map.coverage < 0.35, `cobertura da parede do fundo: ${back.map.coverage}`);
});
