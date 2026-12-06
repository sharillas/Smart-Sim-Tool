// Pixera: screens com o tamanho e a resolução dos cabinets do LED Project, criados pela API nativa (JSON/TCP em modo delimitador).
// Não há ficheiro de ecrãs importável no Pixera; o que se gera é um script Node que fala com a API e cria cada screen.
import type { Catalog } from './db';
import type { Project } from './model';
import { CabinetDef, cabinetList, ledProjectOf, pieceBox, pieceRes, screenTotals } from './ledproject';

export type PixeraMode = 'screen' | 'cabinet';
/** Metros e píxeis. x,y,z é o centro do screen (y para cima, base do conjunto no chão); w,h é o tamanho. */
export interface PixeraScreen { name: string; x: number; y: number; z: number; w: number; h: number; resX: number; resY: number }

const GAP_M = 0.5;
const m = (mm: number): number => Math.round(mm) / 1000;

/** Screens do projeto: um por ecrã do LED Project ou um por cabinet. Ecrãs sem peças ficam de fora. */
export function ledPixera(project: Project, cat: Catalog, mode: PixeraMode, pieces?: CabinetDef[]): PixeraScreen[] {
  const lp = ledProjectOf(project), cabs = cabinetList(project, cat, pieces), byId = new Map(cabs.map((c) => [c.id, c]));
  const out: PixeraScreen[] = [], seen = new Map<string, number>();
  const unique = (n: string): string => { const k = (seen.get(n) ?? 0) + 1; seen.set(n, k); return k === 1 ? n : `${n} (${k})`; };
  let off = 0;
  for (const scr of lp.screens) {
    const t = screenTotals(scr, cabs);
    if (!t.pieces) continue;
    const W = m(t.widthMm), H = m(t.heightMm), name = unique(scr.name || 'LED');
    if (mode === 'screen') out.push({ name, x: off + W / 2, y: H / 2, z: 0, w: W, h: H, resX: t.resX, resY: t.resY });
    else {
      const found = scr.pieces.filter((p) => byId.has(p.cabinet)).map((p) => ({ p, cab: byId.get(p.cabinet)!, b: pieceBox(p, byId.get(p.cabinet)!) }));
      const x0 = Math.min(...found.map((f) => f.b.x)), y0 = Math.min(...found.map((f) => f.b.y));
      found.forEach((f, i) => {
        const [rx, ry] = pieceRes(f.p, f.cab);
        out.push({ name: `${name} · ${i + 1}`, x: off + m(f.b.x - x0 + f.b.w / 2), y: m(t.heightMm - (f.b.y - y0) - f.b.h / 2), z: 0, w: m(f.b.w), h: m(f.b.h), resX: rx, resY: ry });
      });
    }
    off += W + GAP_M;
  }
  return out;
}

/** Script Node (.mjs) que cria os screens no Pixera. Requer a porta da API em «JSON/TCP (dl)» (Settings › API) e o Pixera reiniciado. */
export function pixeraScript(screens: PixeraScreen[], host: string, port: number): string {
  return `// Smart Sim Tool — cria ${screens.length} screen(s) no Pixera pela API nativa.
// 1) Pixera: Settings › API: define uma porta como «JSON/TCP (dl)» e reinicia o Pixera.
// 2) node ${'pixera_screens.mjs'} [host] [porta]   (por defeito ${host} ${port})
import net from 'node:net';
const SCREENS = ${JSON.stringify(screens, null, 1)};
const host = process.argv[2] ?? ${JSON.stringify(host)}, port = Number(process.argv[3] ?? ${port});
const DELIM = '0xPX';
const sock = net.connect({ host, port });
let buf = '', id = 0;
const waiting = new Map();
sock.setEncoding('utf8');
sock.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf(DELIM)) >= 0) {
    const msg = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + DELIM.length);
    const w = waiting.get(msg.id);
    if (w) { waiting.delete(msg.id); msg.error ? w.reject(new Error(JSON.stringify(msg.error))) : w.resolve(msg.result); }
  }
});
const call = (method, params) => new Promise((resolve, reject) => {
  const n = ++id; waiting.set(n, { resolve, reject });
  sock.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + DELIM);
});
const fail = (e) => { console.error('Erro: ' + (e instanceof Error ? e.message : e)); process.exit(1); };
sock.on('error', (e) => fail('sem ligação a ' + host + ':' + port + ' (' + e.message + ')'));
sock.on('connect', async () => {
  try {
    for (const s of SCREENS) {
      const handle = await call('Pixera.Screens.addScreen', { libraryPath: '', name: s.name, xPos: s.x, yPos: s.y, zPos: s.z });
      await call('Pixera.Screens.Screen.setSize', { handle, xSize: s.w, ySize: s.h });
      await call('Pixera.Screens.Screen.setContentResolution', { handle, width: s.resX, height: s.resY });
      console.log('Criado: ' + s.name + ' — ' + s.w + ' × ' + s.h + ' m, ' + s.resX + ' × ' + s.resY + ' px');
    }
    sock.end();
  } catch (e) { fail(e); }
});
`;
}
