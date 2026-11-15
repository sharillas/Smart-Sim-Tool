// Gera data/equipment.json a partir da db.json do MapSim (projetores + lentes), de data/led.json e de data/av.json.
// Uso: node scripts/import-mapsim-db.mjs <caminho/para/db.json do MapSim>
// A db.json está em https://github.com/NunesDanielPT/MAPSIM-releases (data/db.json).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = process.argv[2];
if (!src) {
  console.error('Indica o caminho da db.json do MapSim.');
  process.exit(1);
}
const mapsim = JSON.parse(readFileSync(src, 'utf8'));
const led = JSON.parse(readFileSync(join(root, 'data', 'led.json'), 'utf8'));
const av = JSON.parse(readFileSync(join(root, 'data', 'av.json'), 'utf8'));

const out = {
  schema: 2,
  version: new Date().toISOString().slice(0, 10).replaceAll('-', '.'),
  origin: {
    projectorsAndLenses: `MapSim db.json v${mapsim.version} (Daniel Nunes) — specs oficiais dos fabricantes`,
    led: 'Smart Sim Tool — data/led.json',
    devices: 'Smart Sim Tool — data/av.json',
  },
  sources: { ...mapsim.sources, ...led.sources, ...av.sources },
  conventions: {
    // Barco e Christie exprimem o shift em % de MEIA imagem; Panasonic e Epson em % da imagem inteira.
    shiftUnit: { barco: 'half', christie: 'half', pana: 'full', epson: 'full' },
    note: 'Convenção de lens shift por fabricante — validar com as calculadoras oficiais antes de uso em obra.',
  },
  projectors: mapsim.projectors,
  lenses: mapsim.lenses,
  led: led.led,
  devices: av.devices,
};

writeFileSync(join(root, 'data', 'equipment.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`equipment.json: ${out.projectors.length} projetores, ${out.lenses.length} lentes, ${out.led.length} painéis LED, ${out.devices.length} dispositivos AV`);
