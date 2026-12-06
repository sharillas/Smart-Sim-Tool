import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { LedScreen, cabinetList, ledProjectOf, newPiece, newScreen, setSpecialPieces } from '../src/core/ledproject';
import { analyzeLedProject } from '../src/core/ledgroup';
import { screenCircuits } from '../src/core/ledpower';
import { newBoard, powerPlan } from '../src/core/power';
import { circuitNumbers, outletIds } from '../src/core/powernumbering';

const cat = new Catalog(JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb);
setSpecialPieces(piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8'))));
const MG = 'yestech-mg10-19';
const mk = (name: string, c: number, r: number): LedScreen => {
  const s = newScreen(name);
  for (let j = 0; j < r; j++) for (let i = 0; i < c; i++) s.pieces.push(newPiece(MG, i * 500, j * 500));
  s.wiring = { processor: 'novastar-mctrl4k' };
  return s;
};
const proj = (screens: LedScreen[]) => ({ ...emptyProject(), ledProject: { screens }, power: { boards: [newBoard('b63', 1)], pins: {} } });

test('circuitNumbers: as CE numeram-se de 1 em diante no projeto todo, ecrã a ecrã', () => {
  const p = proj([mk('A', 8, 4), mk('B', 8, 4)]), lp = ledProjectOf(p), cabs = cabinetList(p, cat), all = analyzeLedProject(lp, cabs, cat, p.settings);
  const n = circuitNumbers(lp, all), loads = screenCircuits(p, cat);
  assert.equal(n.size, loads.length);
  assert.deepEqual([...n.values()].sort((a, b) => a - b), loads.map((_, i) => i + 1));
  const a = loads.filter((l) => l.wall === lp.screens[0].id).map((l) => n.get(l.key)!), b = loads.filter((l) => l.wall === lp.screens[1].id).map((l) => n.get(l.key)!);
  assert.ok(Math.max(...a) < Math.min(...b), 'o segundo ecrã continua a numeração do primeiro');
});

test('outletIds: ID.01, ID.02… por saída usada do quadro (polvo Socapex, CE…), pela ordem dos quadros e das saídas', () => {
  const p = proj([mk('A', 8, 4), mk('B', 8, 4)]), plan = powerPlan(p, screenCircuits(p, cat)), ids = outletIds(plan);
  const used = new Set(plan.circuits.filter((c) => c.slot).map((c) => `${c.slot!.board}:${c.slot!.kind}${c.slot!.outlet}`));
  assert.equal(ids.size, used.size);
  assert.deepEqual([...ids.values()].map((x) => x.id).sort(), [...used].map((_, i) => `ID.${String(i + 1).padStart(2, '0')}`));
  assert.ok([...ids.values()].some((x) => x.kind === 'soca' && x.title === 'Socapex 6CH CE'));
});
