// Ficheiros de ecrã do NovaLCT (.scr). Um por controladora, com a lista de cabinets (receiving cards) do ecrã.
// Formato 'DSCI', little-endian. Cabeçalho de 0x14a bytes, N registos de 17 bytes e uma cauda com o JSON dos cantos.
// Registo: [porta b0][ligação b1][00][x u16][y u16][coluna u16][linha u16][w u16][h u16][f1 f2], posições em px.
//   porta   = saída Ethernet da controladora (PortIndex do topologyData.json); ligação = posição na cadeia, 0 = a primeira a partir
//   da controladora (ConnectIndex); coluna/linha = posição do cabinet no ecrã (grelha de cabinets). Os registos vão por coluna, depois por linha.
//   (Decifrado com o ecrã A8s-N 10×6 do NovaLCT 5.4.3 e o topologyData.json gravado ao lado; as amostras antigas tinham uma
//   porta por coluna, o que escondia que estes dois bytes eram porta e ligação.)
// Cabeçalho: @0x145 = n.º de colunas, @0x147 = n.º de linhas. @0x3c/@0x3e = resolução da entrada.
// Somas de verificação (u16, soma de bytes mod 65536): @4 = bytes [6, ea); @0x38 = [0x3a, 0xb6); @0xb8 = [0xba, ea); a cauda após o marcador 0x03EA soma 231.
// Comprimentos: @0xA = ea − 182; @0xD2 = ea − 250; @0x13B = ea − 387, com ea = posição do marcador 0x03EA (= tamanho − 173).
// Duas variantes de cauda: 'short' (NovaLCT 5.4.3 e TIRAS_ESQ: o último registo não tem o byte f2 e não há o bloco de 14 bytes
// antes do JSON) e 'long' (os 3 ficheiros de controlo, mais antigos).

export interface ScrCabinet {
  /** Porta da controladora (0…). */
  port: number;
  /** Posição na cadeia da porta (0 = a primeira a partir da controladora). */
  idx: number;
  x: number; y: number; w: number; h: number;
  f1?: number; f2?: number;
}
export interface ScrOptions { inputW?: number; inputH?: number; flavor?: 'short' | 'long' }

const b64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const HEADER = b64(
  'RFNDSeMZgAAAAPcAAACtAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA6QPFAAEBgAc4BAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADuAyIUAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAswAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAABKgAAAAEAAAAAAAEAAQAA'
);
const TRAILER = b64(
  '/wAAABwAAAD/AAAAAAJCAFt7InNpIjowLCJ4MSI6MCwieTEiOjAsIngyIjowLCJ5MiI6MCwieDMiOjAsInkzIjowLCJ4NCI6MCwi' +
  'eTQiOjB9XeoD5wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAQAB5AAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
);
const HEAD = 0x14a, REC = 17, TAIL = 173, PREAMBLE = 14;

const u16 = (b: Uint8Array, o: number): number => b[o] | (b[o + 1] << 8);
const put16 = (b: Uint8Array, o: number, v: number): void => { b[o] = v & 0xff; b[o + 1] = (v >> 8) & 0xff; };
const sum = (b: Uint8Array, a: number, z: number): number => { let s = 0; for (let i = a; i < z; i++) s += b[i]; return s & 0xffff; };

const rank = (v: number[]): Map<number, number> => new Map([...new Set(v)].sort((a, b) => a - b).map((x, i) => [x, i]));

export function scrBuild(cabs: ScrCabinet[], opt: ScrOptions = {}): Uint8Array {
  const xs = rank(cabs.map((c) => c.x)), ys = rank(cabs.map((c) => c.y));
  const list = cabs.map((c) => ({ ...c, col: xs.get(c.x)!, row: ys.get(c.y)! })).sort((a, b) => a.col - b.col || a.row - b.row);
  const n = list.length, short = (opt.flavor ?? 'short') === 'short';
  const trailer = short ? TRAILER.subarray(PREAMBLE) : TRAILER;
  const ea = HEAD + REC * n - (short && n ? 1 : 0) + (trailer.length - TAIL);
  const out = new Uint8Array(ea + TAIL);
  out.set(HEADER, 0);
  list.forEach((c, i) => {
    const o = HEAD + REC * i;
    out[o] = c.port; out[o + 1] = c.idx; out[o + 2] = 0;
    put16(out, o + 3, c.x); put16(out, o + 5, c.y); put16(out, o + 7, c.col); put16(out, o + 9, c.row); put16(out, o + 11, c.w); put16(out, o + 13, c.h);
    out[o + 15] = c.f1 ?? 1;
    if (!(short && i === n - 1)) out[o + 16] = c.f2 ?? 0;
  });
  out.set(trailer, HEAD + REC * n - (short && n ? 1 : 0));
  put16(out, 0x145, xs.size); put16(out, 0x147, ys.size);
  if (opt.inputW) put16(out, 0x3c, opt.inputW);
  if (opt.inputH) put16(out, 0x3e, opt.inputH);
  // Os comprimentos entram nas somas, por isso escrevem-se primeiro.
  put16(out, 0xd2, ea - 250);
  put16(out, 0x13b, ea - 387);
  put16(out, 0xa, ea - 182);
  put16(out, 0x38, sum(out, 0x3a, 0xb6));
  put16(out, 0xb8, sum(out, 0xba, ea));
  put16(out, 4, sum(out, 6, ea));
  return out;
}

export type ScrParse =
  | { ok: true; inputW: number; inputH: number; cabinets: (Required<ScrCabinet> & { col: number; row: number })[]; checksumsOk: boolean }
  | { ok: false; reason: string };

export function scrParse(b: Uint8Array): ScrParse {
  if (b.length < HEAD + TAIL + 80) return { ok: false, reason: 'Ficheiro demasiado pequeno para ser um .scr do NovaLCT.' };
  if (b[0] !== 0x44 || b[1] !== 0x53 || b[2] !== 0x43 || b[3] !== 0x49) return { ok: false, reason: 'Falta a marca DSCI: não é um .scr do NovaLCT.' };
  const ea = b.length - TAIL;
  if (b[ea] !== 0xea || b[ea + 1] !== 0x03) return { ok: false, reason: 'A cauda do ficheiro não tem o formato esperado.' };
  // O JSON dos cantos ([{"si":…) marca o fim dos registos; os 2 bytes antes são o seu comprimento.
  let js = -1;
  for (let i = HEAD; i + 5 < ea; i++) if (b[i] === 0x5b && b[i + 1] === 0x7b && b[i + 2] === 0x22 && b[i + 3] === 0x73 && b[i + 4] === 0x69) { js = i; break; }
  if (js < 0) return { ok: false, reason: 'Não encontrei o fim da lista de cabinets.' };
  const region = js - 2 - HEAD, rest = region % REC;
  const n = rest === 0 ? region / REC : rest === REC - 1 ? Math.ceil(region / REC) : Math.floor(region / REC);
  const cabinets: (Required<ScrCabinet> & { col: number; row: number })[] = [];
  for (let i = 0; i < n; i++) {
    const o = HEAD + REC * i, last = o + REC > js - 2;
    cabinets.push({ port: b[o], idx: b[o + 1], x: u16(b, o + 3), y: u16(b, o + 5), col: u16(b, o + 7), row: u16(b, o + 9), w: u16(b, o + 11), h: u16(b, o + 13), f1: b[o + 15], f2: last ? 0 : b[o + 16] });
  }
  const checksumsOk = u16(b, 4) === sum(b, 6, ea) && u16(b, 0xa) === ea - 182 && u16(b, 0x38) === sum(b, 0x3a, 0xb6) && u16(b, 0xb8) === sum(b, 0xba, ea)
    && u16(b, 0xd2) === ea - 250 && u16(b, 0x13b) === ea - 387 && u16(b, ea + 2) === sum(b, ea + 4, b.length);
  return { ok: true, inputW: u16(b, 0x3c), inputH: u16(b, 0x3e), cabinets, checksumsOk };
}
