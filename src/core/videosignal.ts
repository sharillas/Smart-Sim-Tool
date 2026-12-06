// Sinal de vídeo: timings (CTA-861 e CVT-RB), carga por tipo de cabo e EDID de 128 bytes.

export interface Timing {
  w: number; h: number; fps: number;
  htotal: number; vtotal: number;
  hfp: number; hsync: number; hbp: number;
  vfp: number; vsync: number; vbp: number;
  hpos: boolean; vpos: boolean;
  /** Clock de píxel em MHz. */
  pixelClockMHz: number;
  kind: 'cta' | 'cvt-rb';
}

// [w, h, fps, htotal, hfp, hsync, vtotal, vfp, vsync] — vbp = vtotal − h − vfp − vsync, hbp idem.
const CTA: [number, number, number, number, number, number, number, number, number][] = [
  [1280, 720, 60, 1650, 110, 40, 750, 5, 5], [1280, 720, 50, 1980, 440, 40, 750, 5, 5],
  [1920, 1080, 60, 2200, 88, 44, 1125, 4, 5], [1920, 1080, 50, 2640, 528, 44, 1125, 4, 5],
  [1920, 1080, 30, 2200, 88, 44, 1125, 4, 5], [1920, 1080, 25, 2640, 528, 44, 1125, 4, 5], [1920, 1080, 24, 2750, 638, 44, 1125, 4, 5],
  [3840, 2160, 60, 4400, 176, 88, 2250, 8, 10], [3840, 2160, 50, 5280, 1056, 88, 2250, 8, 10],
  [3840, 2160, 30, 4400, 176, 88, 2250, 8, 10], [3840, 2160, 25, 5280, 1056, 88, 2250, 8, 10], [3840, 2160, 24, 5500, 1276, 88, 2250, 8, 10],
  [4096, 2160, 60, 4400, 88, 88, 2250, 8, 10], [4096, 2160, 50, 5280, 968, 88, 2250, 8, 10],
  [4096, 2160, 30, 4400, 88, 88, 2250, 8, 10], [4096, 2160, 25, 5280, 968, 88, 2250, 8, 10], [4096, 2160, 24, 5500, 1020, 88, 2250, 8, 10],
];

/** Timing de uma resolução: o da tabela CTA-861 se existir, senão CVT com blanking reduzido (v1). */
export function videoTiming(w: number, h: number, fps: number): Timing {
  const c = CTA.find((r) => r[0] === w && r[1] === h && r[2] === fps);
  if (c) {
    const [, , , ht, hfp, hs, vt, vfp, vs] = c;
    return { w, h, fps, htotal: ht, vtotal: vt, hfp, hsync: hs, hbp: ht - w - hfp - hs, vfp, vsync: vs, vbp: vt - h - vfp - vs, hpos: true, vpos: true, pixelClockMHz: (ht * vt * fps) / 1e6, kind: 'cta' };
  }
  const ratio = w / h;
  const vsync = Math.abs(ratio - 4 / 3) < 0.02 ? 4 : Math.abs(ratio - 16 / 9) < 0.02 ? 5 : Math.abs(ratio - 16 / 10) < 0.02 ? 6 : Math.abs(ratio - 5 / 4) < 0.02 ? 7 : 10;
  const hfp = 48, hs = 32, hbp = 80, vfp = 3, vbpMin = 6;
  const hperiod = (1e6 / fps - 460) / h; // µs por linha, estimado
  const vbi = Math.max(Math.floor(460 / hperiod) + 1, vfp + vsync + vbpMin);
  const vtotal = h + vbi, htotal = w + hfp + hs + hbp;
  const pixelClockMHz = Math.floor(((htotal * vtotal * fps) / 1e6) * 4) / 4;
  return { w, h, fps, htotal, vtotal, hfp, hsync: hs, hbp, vfp, vsync, vbp: vbi - vfp - vsync, hpos: true, vpos: false, pixelClockMHz, kind: 'cvt-rb' };
}

export type Chroma = '444' | '422' | '420';
export interface Link { id: string; label: string; family: 'hdmi' | 'dp' | 'dvi' | 'sdi' }
export const LINKS: Link[] = [
  { id: 'dvi-single', label: 'DVI single-link (165 MHz)', family: 'dvi' },
  { id: 'dvi-dual', label: 'DVI dual-link (330 MHz)', family: 'dvi' },
  { id: 'hdmi14', label: 'HDMI 1.4 (340 MHz TMDS)', family: 'hdmi' },
  { id: 'hdmi20', label: 'HDMI 2.0 (600 MHz TMDS)', family: 'hdmi' },
  { id: 'hdmi21', label: 'HDMI 2.1 (FRL 48 Gbps)', family: 'hdmi' },
  { id: 'dp12', label: 'DisplayPort 1.2 (HBR2, 17,28 Gbps)', family: 'dp' },
  { id: 'dp14', label: 'DisplayPort 1.4 (HBR3, 25,92 Gbps)', family: 'dp' },
  { id: 'dp21', label: 'DisplayPort 2.1 (UHBR20, 77,58 Gbps)', family: 'dp' },
  { id: 'sdi3', label: '3G-SDI (2,97 Gbps)', family: 'sdi' },
  { id: 'sdi6', label: '6G-SDI (5,94 Gbps)', family: 'sdi' },
  { id: 'sdi12', label: '12G-SDI (11,88 Gbps)', family: 'sdi' },
];

const TMDS_MAX: Record<string, number> = { 'dvi-single': 165, 'dvi-dual': 330, hdmi14: 340, hdmi20: 600 };
const GBPS_MAX: Record<string, number> = { hdmi21: 48 * 16 / 18, dp12: 17.28, dp14: 25.92, dp21: 77.58, sdi3: 2.97, sdi6: 5.94, sdi12: 11.88 };

export interface LinkFit { link: Link; ok: boolean; /** Dados do sinal em Gbps. */ gbps: number; /** Carga face à capacidade (clock TMDS ou Gbps), 0–… */ usage: number; note: string }

/** Se o sinal cabe em cada tipo de cabo, para a profundidade de cor e a subamostragem escolhidas. */
export function linkFit(t: Timing, depth: 8 | 10 | 12, chroma: Chroma): LinkFit[] {
  const bpp = chroma === '444' ? 3 * depth : chroma === '422' ? 2 * depth : 1.5 * depth;
  const gbps = (t.pixelClockMHz * bpp) / 1000;
  // Clock TMDS: 4:2:2 viaja sempre em 24 bit; 4:2:0 gasta metade do clock; mais bits = clock × depth/8.
  const tmds = chroma === '420' ? (t.pixelClockMHz / 2) * (depth / 8) : chroma === '422' ? t.pixelClockMHz : t.pixelClockMHz * (depth / 8);
  return LINKS.map((link): LinkFit => {
    if (link.family === 'sdi') {
      const sdiGbps = (t.pixelClockMHz * 2 * depth) / 1000;
      const max = GBPS_MAX[link.id];
      const ok = chroma !== '444' && depth <= 10 && sdiGbps <= max + 1e-9;
      return { link, ok, gbps: sdiGbps, usage: sdiGbps / max, note: chroma === '444' ? 'SDI só leva 4:2:2' : '' };
    }
    if (TMDS_MAX[link.id] !== undefined) {
      const max = TMDS_MAX[link.id];
      const dvi = link.family === 'dvi';
      const ok = tmds <= max + 1e-9 && (!dvi || (depth === 8 && chroma === '444'));
      return { link, ok, gbps, usage: tmds / max, note: dvi && !(depth === 8 && chroma === '444') ? 'DVI só 8 bit 4:4:4' : `clock TMDS ${tmds.toFixed(1)} MHz` };
    }
    const max = GBPS_MAX[link.id];
    return { link, ok: gbps <= max + 1e-9, gbps, usage: gbps / max, note: '' };
  });
}

export interface EdidOpts { name?: string; widthMm?: number; heightMm?: number; manufacturer?: string; product?: number }

/** O que não cabe nos campos do descritor de timing de um EDID base (largura e blanking 12 bit, porches e sync 10/6 bit). */
export function edidIssues(t: Timing): string[] {
  const out: string[] = [];
  const hb = t.htotal - t.w, vb = t.vtotal - t.h;
  if (t.w > 4095 || t.h > 4095) out.push(`a resolução ${t.w} × ${t.h} passa os 12 bits do bloco base (máx. 4095)`);
  if (hb > 4095 || vb > 4095) out.push('o blanking passa os 12 bits do bloco base');
  if (t.hfp > 1023 || t.hsync > 1023) out.push(`o front porch ou o sync horizontal (${t.hfp} / ${t.hsync}) passa os 10 bits do bloco base (máx. 1023)`);
  if (t.vfp > 63 || t.vsync > 63) out.push('o front porch ou o sync vertical passa os 6 bits do bloco base');
  return out;
}

/** EDID 1.3 de 128 bytes com um timing detalhado, o nome do monitor e os limites de frequência. */
export function edid(t: Timing, o: EdidOpts = {}): Uint8Array {
  const issues = edidIssues(t);
  if (issues.length) throw new Error(`EDID impossível no bloco base: ${issues.join('; ')}`);
  const b = new Uint8Array(128);
  b.set([0, 255, 255, 255, 255, 255, 255, 0]);
  const mfg = (o.manufacturer ?? 'SSM').toUpperCase().padEnd(3, 'A').slice(0, 3);
  const id = ((mfg.charCodeAt(0) - 64) << 10) | ((mfg.charCodeAt(1) - 64) << 5) | (mfg.charCodeAt(2) - 64);
  b[8] = id >> 8; b[9] = id & 255;
  const prod = o.product ?? 1; b[10] = prod & 255; b[11] = (prod >> 8) & 255;
  b[16] = 1; b[17] = 34; // semana 1 de 2024
  b[18] = 1; b[19] = 3;
  const wmm = o.widthMm ?? Math.round(t.w * 0.2646), hmm = o.heightMm ?? Math.round(t.h * 0.2646);
  b[20] = 0x80; b[21] = Math.min(255, Math.round(wmm / 10)); b[22] = Math.min(255, Math.round(hmm / 10));
  b[23] = 0x78; b[24] = 0x0a;
  b.set([0xee, 0x91, 0xa3, 0x54, 0x4c, 0x99, 0x26, 0x0f, 0x50, 0x54], 25);
  for (let i = 38; i < 54; i += 2) { b[i] = 1; b[i + 1] = 1; }
  // Descritor 1 — timing detalhado.
  const pc = Math.min(65535, Math.round(t.pixelClockMHz * 100)), hb = t.htotal - t.w, vb = t.vtotal - t.h;
  b[54] = pc & 255; b[55] = pc >> 8;
  b[56] = t.w & 255; b[57] = hb & 255; b[58] = ((t.w >> 8) << 4) | (hb >> 8);
  b[59] = t.h & 255; b[60] = vb & 255; b[61] = ((t.h >> 8) << 4) | (vb >> 8);
  b[62] = t.hfp & 255; b[63] = t.hsync & 255; b[64] = ((t.vfp & 15) << 4) | (t.vsync & 15);
  b[65] = ((t.hfp >> 8) << 6) | ((t.hsync >> 8) << 4) | ((t.vfp >> 4) << 2) | (t.vsync >> 4);
  b[66] = wmm & 255; b[67] = hmm & 255; b[68] = ((wmm >> 8) << 4) | (hmm >> 8);
  b[71] = 0x18 | (t.vpos ? 4 : 0) | (t.hpos ? 2 : 0);
  // Descritor 2 — nome do monitor.
  b.set([0, 0, 0, 0xfc, 0], 72);
  const name = (o.name ?? 'SMART SIM').normalize('NFD').replace(/[^\x20-\x7e]/g, '').toUpperCase().slice(0, 13);
  for (let i = 0; i < 13; i++) b[77 + i] = i < name.length ? name.charCodeAt(i) : i === name.length ? 0x0a : 0x20;
  // Descritor 3 — limites de frequência.
  const hk = Math.round((t.pixelClockMHz * 1000) / t.htotal);
  b.set([0, 0, 0, 0xfd, 0, Math.max(1, Math.min(255, Math.floor(t.fps) - 1)), Math.min(255, Math.ceil(t.fps) + 1), Math.max(1, Math.min(255, hk - 1)), Math.min(255, hk + 1), Math.min(255, Math.ceil(t.pixelClockMHz / 10)), 0, 10, 32, 32, 32, 32, 32, 32], 90);
  // Descritor 4 — fictício.
  b.set([0, 0, 0, 0x10, 0], 108);
  b[126] = 0;
  b[127] = (256 - (b.slice(0, 127).reduce((s, x) => s + x, 0) % 256)) % 256;
  return b;
}

/** O EDID em texto, 16 bytes por linha, em hexadecimal maiúsculo. */
export function edidHex(e: Uint8Array): string {
  const lines: string[] = [];
  for (let i = 0; i < e.length; i += 16) lines.push([...e.slice(i, i + 16)].map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' '));
  return lines.join('\n') + '\n';
}
