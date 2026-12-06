// DXF (R12, ASCII) de uma vista do projeto: uma camada por tipo de objeto, polilinhas, texto e cotas, tudo em metros.
import type { Layer, Prim, ViewDrawing } from './drawing';

/** Cor AutoCAD (ACI) de cada camada. */
const LAYERS: Record<string, number> = {
  SURFACE: 5, LED: 3, LEDGRID: 8, PROJECTOR: 1, BEAM: 30, IMAGE: 4, AXIS: 9, GROUND: 8, TEXT: 7, DIM: 2,
};

/** O R12 não tem Unicode: tira os acentos e troca por «?» o que não for ASCII imprimível. */
export const dxfAscii = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[–—]/g, '-').replace(/[^\x20-\x7e]/g, '?');

const g = (code: number, v: string | number): string => `${String(code).padStart(3, ' ')}\n${v}\n`;
const f4 = (x: number): string => (Number.isFinite(x) ? x : 0).toFixed(4);
const layerName = (l: Layer): string => l.toUpperCase();
const TEXT_H = 0.12;

function line(layer: string, a: [number, number], b: [number, number]): string {
  return g(0, 'LINE') + g(8, layer) + g(10, f4(a[0])) + g(20, f4(a[1])) + g(30, '0.0') + g(11, f4(b[0])) + g(21, f4(b[1])) + g(31, '0.0');
}
function text(layer: string, at: [number, number], s: string, h = TEXT_H): string {
  return g(0, 'TEXT') + g(8, layer) + g(10, f4(at[0])) + g(20, f4(at[1])) + g(30, '0.0') + g(40, f4(h)) + g(1, dxfAscii(s));
}

function entity(p: Prim): string {
  if (p.k === 'poly') {
    if (p.pts.length < 2) return '';
    return g(0, 'POLYLINE') + g(8, layerName(p.layer)) + g(66, 1) + g(10, '0.0') + g(20, '0.0') + g(30, '0.0') + g(70, p.closed ? 1 : 0)
      + p.pts.map((q) => g(0, 'VERTEX') + g(8, layerName(p.layer)) + g(10, f4(q[0])) + g(20, f4(q[1])) + g(30, '0.0')).join('')
      + g(0, 'SEQEND') + g(8, layerName(p.layer));
  }
  if (p.k === 'text') return text('TEXT', p.at, p.s);
  // Cota: linha de medida deslocada para o lado, duas linhas de chamada e o valor ao meio.
  const dx = p.b[0] - p.a[0], dy = p.b[1] - p.a[1], len = Math.hypot(dx, dy) || 1;
  const off = Math.max(0.2, Math.abs(p.offsetMm) * 0.03), nx = (-dy / len) * off, ny = (dx / len) * off;
  const a2: [number, number] = [p.a[0] + nx, p.a[1] + ny], b2: [number, number] = [p.b[0] + nx, p.b[1] + ny];
  return line('DIM', p.a, a2) + line('DIM', p.b, b2) + line('DIM', a2, b2) + text('DIM', [(a2[0] + b2[0]) / 2, (a2[1] + b2[1]) / 2 + TEXT_H * 0.4], p.s);
}

/** Uma vista (planta, alçado…) em DXF. */
export function viewDxf(v: ViewDrawing): string {
  const head = g(0, 'SECTION') + g(2, 'HEADER') + g(9, '$ACADVER') + g(1, 'AC1009')
    + g(9, '$EXTMIN') + g(10, f4(v.min[0])) + g(20, f4(v.min[1])) + g(9, '$EXTMAX') + g(10, f4(v.max[0])) + g(20, f4(v.max[1])) + g(0, 'ENDSEC');
  const names = Object.keys(LAYERS);
  const tables = g(0, 'SECTION') + g(2, 'TABLES') + g(0, 'TABLE') + g(2, 'LAYER') + g(70, names.length)
    + names.map((n) => g(0, 'LAYER') + g(2, n) + g(70, 0) + g(62, LAYERS[n]) + g(6, 'CONTINUOUS')).join('') + g(0, 'ENDTAB') + g(0, 'ENDSEC');
  const ents = g(0, 'SECTION') + g(2, 'ENTITIES') + v.prims.map(entity).join('') + text('TEXT', [v.min[0], v.max[1] + 0.4], v.title, 0.25) + g(0, 'ENDSEC');
  return head + tables + ents + g(0, 'EOF');
}
