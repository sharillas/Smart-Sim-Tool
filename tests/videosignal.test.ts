import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LINKS, edid, edidHex, edidIssues, linkFit, videoTiming } from '../src/core/videosignal';

test('timing: 1080p60 é o CTA-861 (2200 × 1125, 148,5 MHz)', () => {
  const t = videoTiming(1920, 1080, 60);
  assert.deepEqual([t.htotal, t.vtotal, t.pixelClockMHz, t.kind], [2200, 1125, 148.5, 'cta']);
  assert.deepEqual([t.hfp, t.hsync, t.hbp, t.vfp, t.vsync, t.vbp], [88, 44, 148, 4, 5, 36]);
});

test('timing: 4K UHD 30/60 e 4096 × 2160 60 (CTA-861)', () => {
  assert.equal(videoTiming(3840, 2160, 60).pixelClockMHz, 594);
  assert.equal(videoTiming(3840, 2160, 30).pixelClockMHz, 297);
  const d = videoTiming(4096, 2160, 60);
  assert.deepEqual([d.htotal, d.vtotal, d.pixelClockMHz], [4400, 2250, 594]);
});

test('timing: 1080p24 usa 2750 × 1125 (74,25 MHz)', () => {
  assert.equal(videoTiming(1920, 1080, 24).pixelClockMHz, 74.25);
});

test('timing: resolução fora da tabela usa CVT-RB, com blanking horizontal 160 e clock em passos de 0,25 MHz', () => {
  const t = videoTiming(2048, 1024, 60);
  assert.equal(t.kind, 'cvt-rb');
  assert.equal(t.htotal, 2048 + 160);
  assert.equal(t.hfp + t.hsync + t.hbp, 160);
  assert.equal(t.vtotal, 1024 + t.vfp + t.vsync + t.vbp);
  assert.ok(Math.abs(t.pixelClockMHz - (t.htotal * t.vtotal * 60) / 1e6) < 0.25); // CVT arredonda para baixo ao passo
  assert.equal((t.pixelClockMHz * 4) % 1, 0);
});

test('cabos: 4K60 8 bit 4:4:4 cabe em HDMI 2.0 e DP 1.2, não em HDMI 1.4 nem DVI', () => {
  const fit = linkFit(videoTiming(3840, 2160, 60), 8, '444');
  const ok = (id: string) => fit.find((f) => f.link.id === id)!.ok;
  assert.equal(ok('hdmi20'), true);
  assert.equal(ok('dp12'), true);
  assert.equal(ok('hdmi14'), false);
  assert.equal(ok('dvi-dual'), false);
});

test('cabos: 4K60 10 bit 4:4:4 já não cabe em HDMI 2.0 (742,5 MHz TMDS) mas cabe em HDMI 2.1', () => {
  const fit = linkFit(videoTiming(3840, 2160, 60), 10, '444');
  assert.equal(fit.find((f) => f.link.id === 'hdmi20')!.ok, false);
  assert.equal(fit.find((f) => f.link.id === 'hdmi21')!.ok, true);
});

test('cabos: 4K60 4:2:0 8 bit cabe em HDMI 2.0; SDI 12G leva 4K60 4:2:2 mas não 4:4:4', () => {
  assert.equal(linkFit(videoTiming(3840, 2160, 60), 8, '420').find((f) => f.link.id === 'hdmi20')!.ok, true);
  assert.equal(linkFit(videoTiming(3840, 2160, 60), 10, '422').find((f) => f.link.id === 'sdi12')!.ok, true);
  assert.equal(linkFit(videoTiming(3840, 2160, 60), 10, '444').find((f) => f.link.id === 'sdi12')!.ok, false);
  assert.ok(LINKS.length >= 9);
});

test('cabos: a carga em % e Gbps vêm no resultado', () => {
  const f = linkFit(videoTiming(1920, 1080, 60), 8, '444').find((x) => x.link.id === 'dp12')!;
  assert.ok(f.gbps > 0 && f.usage > 0 && f.usage < 1);
});

test('EDID: 128 bytes, cabeçalho, checksum e timing detalhado de 1080p60', () => {
  const e = edid(videoTiming(1920, 1080, 60), { name: 'SMART SIM', widthMm: 1600, heightMm: 900 });
  assert.equal(e.length, 128);
  assert.deepEqual([...e.slice(0, 8)], [0, 255, 255, 255, 255, 255, 255, 0]);
  assert.equal(e.reduce((t, b) => t + b, 0) % 256, 0);
  assert.equal(e[54] | (e[55] << 8), 14850);
  assert.equal(e[56] | ((e[58] >> 4) << 8), 1920);
  assert.equal(e[59] | ((e[61] >> 4) << 8), 1080);
  assert.equal(e[126], 0);
});

test('EDID: nome do monitor (≤ 13 caracteres) e 16 bytes por linha no texto', () => {
  const e = edid(videoTiming(1920, 1080, 60), { name: 'NOME MUITO GRANDE DEMAIS' });
  const name = String.fromCharCode(...e.slice(77, 90)).trim();
  assert.equal(name, 'NOME MUITO GR');
  const txt = edidHex(e);
  assert.equal(txt.trim().split('\n').length, 8);
  assert.ok(txt.startsWith('00 FF FF FF FF FF FF 00'));
});

test('EDID: o que não cabe nos campos do bloco base é recusado, não gravado errado', () => {
  assert.deepEqual(edidIssues(videoTiming(1920, 1080, 60)), []);
  assert.ok(edidIssues(videoTiming(4096, 2160, 60)).length > 0, '4096 de largura não cabe em 12 bits');
  assert.ok(edidIssues(videoTiming(3840, 2160, 50)).length > 0, 'front porch de 1056 não cabe em 10 bits');
  assert.throws(() => edid(videoTiming(3840, 2160, 24)), /EDID/);
});

test('EDID: descritor de limites sem GTF secundário e nome só em ASCII', () => {
  const e = edid(videoTiming(1920, 1080, 60), { name: 'ÉCRÃ 1' });
  assert.equal(e[93], 0xfd);
  assert.equal(e[100], 0, 'sem curva GTF secundária');
  assert.equal(e[101], 0x0a);
  assert.ok([...e.slice(77, 90)].every((x) => x < 128));
});

test('timing CVT-RB: o clock arredonda para baixo ao passo de 0,25 MHz', () => {
  assert.equal(videoTiming(1920, 1200, 60).pixelClockMHz, 154);
  assert.equal(videoTiming(2560, 1440, 60).pixelClockMHz, 241.5);
});
