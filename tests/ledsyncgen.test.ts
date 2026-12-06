import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SYNC_FPS, syncFrame, syncPlan, timecodeOf } from '../src/core/ledsyncgen';

test('plano: n.º de frames = duração × fps, só com fps suportados e tamanho par para o codificador', () => {
  assert.equal(syncPlan({ fps: 25, seconds: 2, w: 3584, h: 1024 }).frames, 50);
  assert.equal(syncPlan({ fps: 60, seconds: 10, w: 100, h: 100 }).frames, 600);
  assert.deepEqual([...SYNC_FPS], [24, 25, 30, 50, 60]);
  const p = syncPlan({ fps: 25, seconds: 1, w: 1001, h: 51 });
  assert.deepEqual([p.w, p.h], [1002, 52]);
  assert.throws(() => syncPlan({ fps: 29.97, seconds: 1, w: 100, h: 100 }));
  assert.ok(syncPlan({ fps: 25, seconds: 0.001, w: 10, h: 10 }).frames >= 1);
});

test('timecode HH:MM:SS:FF sem drop-frame', () => {
  assert.equal(timecodeOf(0, 25), '00:00:00:00');
  assert.equal(timecodeOf(26, 25), '00:00:01:01');
  assert.equal(timecodeOf(25 * 3661 + 24, 25), '01:01:01:24');
  assert.equal(timecodeOf(59, 60), '00:00:00:59');
});

test('frame: a barra percorre o canvas em 1 s, o flash cai no 1.º frame de cada segundo, os bits são o n.º do frame', () => {
  const p = syncPlan({ fps: 25, seconds: 4, w: 1000, h: 100 });
  const f0 = syncFrame(0, p), f1 = syncFrame(1, p), fh = syncFrame(12, p), f25 = syncFrame(25, p);
  assert.equal(f0.barX, 0); assert.equal(f1.barX, 40); assert.ok(Math.abs(fh.barX - 480) < 1e-9);
  assert.equal(f25.barX, 0);
  assert.deepEqual([f0.flash, f1.flash, f25.flash, syncFrame(26, p).flash], [true, false, true, false]);
  assert.equal(f0.timecode, '00:00:00:00'); assert.equal(syncFrame(26, p).timecode, '00:00:01:01');
  assert.deepEqual(syncFrame(5, p).bits.slice(-4), [0, 1, 0, 1]);
  assert.equal(syncFrame(5, p).bits.length, 16);
  assert.equal(syncFrame(70, p).index, 70);
});

test('frame: carimbo de tempo em µs exato (i / fps) e duração de um frame', () => {
  const p = syncPlan({ fps: 24, seconds: 1, w: 100, h: 100 });
  assert.equal(syncFrame(24, p).timestampUs, 1_000_000);
  assert.equal(syncFrame(1, p).timestampUs, Math.round(1_000_000 / 24));
  assert.equal(p.frameDurationUs, Math.round(1_000_000 / 24));
});
