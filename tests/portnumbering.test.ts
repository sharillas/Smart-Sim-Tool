import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { emptyProject } from '../src/core/model';
import { piecesOf } from '../src/core/ledpieces';
import { LedScreen, cabinetList, ledProjectOf, newPiece, newScreen, setSpecialPieces } from '../src/core/ledproject';
import { analyzeLedProject } from '../src/core/ledgroup';
import { portLetter, projectPortNumbers } from '../src/core/portnumbering';

const cat = new Catalog(JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb);
setSpecialPieces(piecesOf(JSON.parse(readFileSync(new URL('../data/ledpieces.json', import.meta.url), 'utf8'))));
const MG = 'yestech-mg10-19', R5 = 'novastar-mctrl-r5';

const three = (backup?: 'ports') => {
  const mk = (name: string, c: number, r: number, gapMm?: number): LedScreen => {
    const s = newScreen(name);
    for (let j = 0; j < r; j++) for (let i = 0; i < c; i++) s.pieces.push(newPiece(MG, i * 500, j * 500));
    s.wiring = { processor: R5, ...(backup ? { backup } : {}) };
    if (gapMm !== undefined) s.gapMm = gapMm;
    return s;
  };
  return { ...emptyProject(), ledProject: { screens: [mk('Esquerda', 6, 4), mk('Centro', 14, 4), mk('Direita', 8, 4, 1000)] } };
};
const run = (p: ReturnType<typeof three>) => {
  const lp = ledProjectOf(p), cabs = cabinetList(p, cat), all = analyzeLedProject(lp, cabs, cat, p.settings);
  return { lp, all, nums: projectPortNumbers(lp, cabs, all) };
};

test('portLetter: A…Z e depois za, zb… como no esquema do utilizador', () => {
  assert.deepEqual([0, 1, 25, 26, 27, 51].map(portLetter), ['A', 'B', 'Z', 'za', 'zb', 'zz']);
});

test('as portas principais numeram-se de 1 em diante no projeto todo, ecrã a ecrã, sem repetir', () => {
  const { lp, nums } = run(three());
  const of = (i: number) => [...(nums.main.get(lp.screens[i].id)?.values() ?? [])].sort((a, b) => a - b);
  assert.deepEqual(of(0), [1, 2, 3]);
  assert.deepEqual(of(1), [4, 5, 6, 7, 8, 9, 10, 11]);
  assert.deepEqual(of(2), [12, 13, 14, 15]);
});

test('sem backup não há letras; com backup por portas há uma letra por cadeia, na mesma ordem dos números', () => {
  assert.equal([...run(three()).nums.backup.values()].reduce((t, m) => t + m.size, 0), 0);
  const { lp, nums } = run(three('ports'));
  const letters = lp.screens.flatMap((s) => [...(nums.backup.get(s.id)?.entries() ?? [])].sort((a, b) => a[0] - b[0]).map((e) => e[1]));
  assert.deepEqual(letters, 'ABCDEFGHIJKLMNO'.split(''));
});
