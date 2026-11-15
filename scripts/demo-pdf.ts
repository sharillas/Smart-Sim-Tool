// Gera o PDF técnico do projeto de demonstração (ou de um .ssim.json): tsx scripts/demo-pdf.ts [projeto.json] [saida.pdf]
import { readFileSync, writeFileSync } from 'node:fs';
import { Catalog, EquipmentDb } from '../src/core/db';
import { demoProject, parseProject } from '../src/core/model';
import { buildPdf } from '../src/pdf/sheet';
import { generateDiagram } from '../src/core/diagram';

const db = JSON.parse(readFileSync(new URL('../data/equipment.json', import.meta.url), 'utf8')) as EquipmentDb;
const [input, output = 'out/demo.pdf'] = process.argv.slice(2);
const project = input ? parseProject(readFileSync(input, 'utf8')) : demoProject();
const cat = new Catalog(db);
if (!project.diagram.nodes.length) project.diagram = generateDiagram(project, cat);
const bytes = await buildPdf(project, cat);
writeFileSync(output, bytes);
console.log(`${output}: ${(bytes.length / 1024).toFixed(0)} kB`);
