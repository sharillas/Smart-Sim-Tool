import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SECTION_COLORS, resolveStyle, sectionColor, styleForQuality } from '../src/core/visualstyle';
import type { RenderQuality } from '../src/core/visualstyle';

test('qualidade baixa: sem ambiente, sombras, juntas nem grelha', () => {
  assert.deepEqual(styleForQuality('low'), {
    env: false, envIntensity: 0, gradientBg: true, liveShadows: false, shadowMapSize: 0, jointLines: false, pixelGrid: false,
  });
});

test('qualidade média: ambiente e juntas, sem sombras ao vivo', () => {
  assert.deepEqual(styleForQuality('med'), {
    env: true, envIntensity: 0.5, gradientBg: true, liveShadows: false, shadowMapSize: 0, jointLines: true, pixelGrid: false,
  });
});

test('qualidade alta: sombras ao vivo e grelha de pixel', () => {
  assert.deepEqual(styleForQuality('high'), {
    env: true, envIntensity: 0.6, gradientBg: true, liveShadows: true, shadowMapSize: 1024, jointLines: true, pixelGrid: true,
  });
});

test('aspeto técnico desliga tudo em qualquer qualidade', () => {
  for (const q of ['low', 'med', 'high'] as RenderQuality[]) {
    const s = resolveStyle('tecnico', q);
    assert.equal(s.env, false);
    assert.equal(s.envIntensity, 0);
    assert.equal(s.gradientBg, false);
    assert.equal(s.liveShadows, false);
    assert.equal(s.shadowMapSize, 0);
    assert.equal(s.jointLines, false);
    assert.equal(s.pixelGrid, false);
  }
});

test('aspeto realista segue a qualidade', () => {
  for (const q of ['low', 'med', 'high'] as RenderQuality[]) assert.deepEqual(resolveStyle('realista', q), styleForQuality(q));
});

test('qualidade baixa nunca liga sombras ao vivo nem grelha, mesmo realista', () => {
  const s = resolveStyle('realista', 'low');
  assert.equal(s.liveShadows, false);
  assert.equal(s.pixelGrid, false);
});

test('cores das secções: 9 hex válidos e todos diferentes', () => {
  const vals = Object.values(SECTION_COLORS);
  assert.equal(vals.length, 9);
  for (const c of vals) assert.match(c, /^#[0-9a-f]{6}$/);
  assert.equal(new Set(vals).size, 9);
  assert.equal(sectionColor('sinal'), SECTION_COLORS.sinal);
});
