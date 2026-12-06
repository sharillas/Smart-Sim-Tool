// Ler e reescrever ZIP mantendo intactos (byte a byte) os ficheiros que não mudam: os projetos do VMP têm vários MB de dados binários
// que não se devem descomprimir e voltar a comprimir. Usa o diretório central, por isso aceita zips com «data descriptor».
import { crc32 } from './zip';

export interface ZipEntry { name: string; method: number; crc: number; csize: number; usize: number; raw: Uint8Array }

const u16 = (b: Uint8Array, o: number): number => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number): number => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

export function readZip(b: Uint8Array): ZipEntry[] {
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) if (u32(b, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Não é um ficheiro zip válido (falta o diretório central).');
  const n = u16(b, eocd + 10), dec = new TextDecoder();
  let p = u32(b, eocd + 16);
  const out: ZipEntry[] = [];
  for (let i = 0; i < n; i++) {
    if (u32(b, p) !== 0x02014b50) throw new Error('Zip danificado: entrada do diretório central inválida.');
    const method = u16(b, p + 10), crc = u32(b, p + 16), csize = u32(b, p + 20), usize = u32(b, p + 24);
    const nl = u16(b, p + 28), el = u16(b, p + 30), cl = u16(b, p + 32), lo = u32(b, p + 42);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nl));
    if (u32(b, lo) !== 0x04034b50) throw new Error(`Zip danificado: cabeçalho local de «${name}» inválido.`);
    const start = lo + 30 + u16(b, lo + 26) + u16(b, lo + 28);
    out.push({ name, method, crc, csize, usize, raw: b.subarray(start, start + csize) });
    p += 46 + nl + el + cl;
  }
  return out;
}

async function pipe(data: Uint8Array, t: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const w = t.writable.getWriter();
  void w.write(new Uint8Array(data)).then(() => w.close());
  return new Uint8Array(await new Response(t.readable).arrayBuffer());
}

export async function entryData(e: ZipEntry): Promise<Uint8Array> {
  if (e.method === 0) return new Uint8Array(e.raw);
  if (e.method !== 8) throw new Error(`Método de compressão ${e.method} não suportado em «${e.name}».`);
  return pipe(e.raw, new DecompressionStream('deflate-raw'));
}

export async function deflateEntry(name: string, data: Uint8Array): Promise<ZipEntry> {
  const raw = await pipe(data, new CompressionStream('deflate-raw'));
  return { name, method: 8, crc: crc32(data), csize: raw.length, usize: data.length, raw };
}

export function writeZip(entries: ZipEntry[]): Uint8Array {
  const enc = new TextEncoder(), parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.name), local = new Uint8Array(30 + name.length), lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true); lv.setUint16(8, e.method, true);
    lv.setUint32(14, e.crc, true); lv.setUint32(18, e.csize, true); lv.setUint32(22, e.usize, true); lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const cd = new Uint8Array(46 + name.length), cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true); cv.setUint16(10, e.method, true);
    cv.setUint32(16, e.crc, true); cv.setUint32(20, e.csize, true); cv.setUint32(24, e.usize, true); cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cd.set(name, 46);
    parts.push(local, e.raw); central.push(cd);
    offset += local.length + e.raw.length;
  }
  const size = central.reduce((t, c) => t + c.length, 0), end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true); ev.setUint32(12, size, true); ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + size + 22);
  let q = 0;
  for (const p of [...parts, ...central, end]) { out.set(p, q); q += p.length; }
  return out;
}
