// Gera data/equipment.json a partir da db.json do MapSim (projetores + lentes), de data/led.json e de data/av.json.
// Uso: node scripts/import-mapsim-db.mjs [caminho/para/db.json do MapSim]
// Sem caminho, usa o data/equipment.json atual como base de projetores e lentes (para juntar só o que mudou
// em data/projectors-extra.json, data/led.json e data/av.json).
// Escreve também data/equipment-stock.json: o mesmo catálogo só com os projetores e lentes de data/stock.json.
// A db.json está em https://github.com/NunesDanielPT/MAPSIM-releases (data/db.json).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = process.argv[2];
const current = JSON.parse(readFileSync(join(root, 'data', 'equipment.json'), 'utf8'));
const mapsim = src ? JSON.parse(readFileSync(src, 'utf8')) : current;
const led = JSON.parse(readFileSync(join(root, 'data', 'led.json'), 'utf8'));
const av = JSON.parse(readFileSync(join(root, 'data', 'av.json'), 'utf8'));
// Projetores e lentes que o Smart Sim Tool acrescenta (ex.: Sony VPL-F e VPL-P).
const extra = JSON.parse(readFileSync(join(root, 'data', 'projectors-extra.json'), 'utf8'));
// Junta por id: o que já existe é substituído no mesmo sítio, o que é novo vai para o fim.
const merge = (base, add) => [...base.map((x) => add.find((y) => y.id === x.id) ?? x), ...add.filter((y) => !base.some((x) => x.id === y.id))];
// Patches: acrescentam campos a entradas que vêm da base (colunas de throw ratio, shift por projetor, frame, chassis).
// Objetos fundem-se chave a chave; o resto substitui. Correr duas vezes dá o mesmo resultado.
const patch = (list, patches = []) => list.map((x) => {
  const p = patches.find((y) => y.id === x.id);
  if (!p) return x;
  const out = { ...x };
  for (const [k, v] of Object.entries(p)) {
    if (k === 'id') continue;
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && x[k] && typeof x[k] === 'object' ? { ...x[k], ...v } : v;
  }
  return out;
});

const out = {
  schema: 2,
  version: new Date().toISOString().slice(0, 10).replaceAll('-', '.'),
  origin: {
    projectorsAndLenses: src ? `MapSim db.json v${mapsim.version} (Daniel Nunes) — specs oficiais dos fabricantes` : current.origin.projectorsAndLenses,
    extra: 'Smart Sim Tool — data/projectors-extra.json',
    led: 'Smart Sim Tool — data/led.json',
    devices: 'Smart Sim Tool — data/av.json',
  },
  sources: { ...mapsim.sources, ...extra.sources, ...led.sources, ...av.sources },
  conventions: {
    // Barco e Christie exprimem o shift em % de MEIA imagem; Panasonic, Epson e Sony em % da imagem inteira.
    shiftUnit: { barco: 'half', christie: 'half', pana: 'full', epson: 'full', ...extra.shiftUnit },
    note: 'Convenção de lens shift por fabricante — validar com as calculadoras oficiais antes de uso em obra.',
  },
  projectors: patch(merge(mapsim.projectors, extra.projectors), extra.projectorPatches),
  lenses: patch(merge(mapsim.lenses, extra.lenses), extra.lensPatches),
  // Sem a db.json do MapSim, o que só existe no equipment.json atual (ex.: controladoras acrescentadas à mão) mantém-se.
  led: src ? led.led : merge(current.led, led.led),
  devices: src ? av.devices : merge(current.devices ?? [], av.devices),
};

writeFileSync(join(root, 'data', 'equipment.json'), JSON.stringify(out, null, 1) + '\n');

// Base de dados da aplicação: só os projetores e as lentes em stock (data/stock.json), com a quantidade de cada um.
// O catálogo completo fica em data/equipment.json (é o que os testes usam); painéis LED e dispositivos AV não mudam.
const stock = JSON.parse(readFileSync(join(root, 'data', 'stock.json'), 'utf8'));
const pick = (list, qty, extraIds = []) => {
  const missing = Object.keys(qty).filter((id) => !list.some((x) => x.id === id));
  if (missing.length) throw new Error(`stock.json: ids que não existem no catálogo: ${missing.join(', ')}`);
  return list.filter((x) => x.id in qty || extraIds.includes(x.id)).map((x) => (x.id in qty ? { ...x, stock: qty[x.id] } : x));
};
const stockDb = { ...out, origin: { ...out.origin, stock: 'Só equipamento em stock — data/stock.json' }, projectors: pick(out.projectors, stock.projectors), lenses: pick(out.lenses, stock.lenses, stock.builtin) };
writeFileSync(join(root, 'data', 'equipment-stock.json'), JSON.stringify(stockDb, null, 1) + '\n');
console.log(`equipment-stock.json: ${stockDb.projectors.length} projetores, ${stockDb.lenses.length} lentes`);
console.log(`equipment.json: ${out.projectors.length} projetores, ${out.lenses.length} lentes, ${out.led.length} painéis LED, ${out.devices.length} dispositivos AV`);
