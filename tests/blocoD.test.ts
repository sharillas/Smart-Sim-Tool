import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyProject, parseProject } from '../src/core/model';
import { AMBIENT_LUX, MAX_SHOW, activeClips, advance, ambientLux, clipAlpha, defaultShow, fitSize, mediaTime, newClip, showLength, showOf } from '../src/core/show';

const near = (a: number, b: number, tol: number, msg?: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} esperado ${b} ± ${tol}, obtido ${a}`);

test('Show: fades, camadas e superfície de cada clip', () => {
  const c = newClip('image', { start: 2, dur: 4, fadeIn: 1, fadeOut: 2, opacity: 0.8 });
  assert.equal(clipAlpha(c, 1.9), 0, 'antes do início');
  near(clipAlpha(c, 2.5), 0.4, 1e-9, 'a meio do fade-in');
  near(clipAlpha(c, 3.5), 0.8, 1e-9, 'opacidade cheia');
  near(clipAlpha(c, 5), 0.4, 1e-9, 'a meio do fade-out');
  assert.equal(clipAlpha(c, 6.01), 0, 'depois do fim');
  const s = defaultShow();
  s.clips = [newClip('demo', { start: 0, dur: 10, fadeIn: 0 }), newClip('color', { start: 1, dur: 3, target: 'b', fadeIn: 0 })];
  assert.deepEqual(activeClips(s, 'a', 2).map((x) => x.clip.kind), ['demo'], 'o clip de cor é só da superfície b');
  assert.deepEqual(activeClips(s, 'b', 2).map((x) => x.clip.kind), ['demo', 'color'], 'o último da lista fica por cima');
  assert.equal(showLength(s), 10);
});

test('Show: tempo do vídeo com corte, velocidade e repetição; avanço da timeline', () => {
  const c = newClip('video', { start: 10, dur: 30, in: 2, speed: 2, loop: true });
  near(mediaTime(c, 11), 4, 1e-9, 'corte + 1 s a velocidade 2');
  near(mediaTime(c, 14, 8), 2 + ((8) % 6), 1e-9, 'repete entre o corte e o fim do ficheiro');
  near(mediaTime({ ...c, loop: false }, 30, 8), 7.99, 1e-9, 'sem repetir fica no último frame');
  const s = defaultShow();
  s.clips = [newClip('demo', { start: 0, dur: 5 })];
  assert.deepEqual(advance(s, 4.5, 1), { t: 0.5, ended: false });
  s.loop = false;
  assert.deepEqual(advance(s, 4.5, 1), { t: 5, ended: true });
  // Duração infinita (vídeo sem metadados) não rebenta a timeline.
  s.clips.push(newClip('video', { dur: Infinity }));
  assert.ok(Number.isFinite(showLength(s)) && showLength(s) <= MAX_SHOW);
});

test('Show: encaixe do conteúdo, ambiente e gravação no projeto', () => {
  const f = fitSize(1920, 1080, 1000, 1000, 'fit');
  near(f.w, 1000, 1e-9); near(f.h, 562.5, 1e-9);
  assert.deepEqual(fitSize(1920, 1080, 1000, 1000, 'fill'), { w: 1920 * (1000 / 1080), h: 1000 });
  assert.deepEqual(fitSize(1920, 1080, 1000, 500, 'stretch', 0.5), { w: 500, h: 250 });
  const s = showOf({ ambient: 'day' });
  assert.equal(ambientLux(s, 5), AMBIENT_LUX.day);
  assert.equal(ambientLux({ ...s, ambient: 'project' }, 5), 5);
  const p = emptyProject();
  p.show = { ...defaultShow(), clips: [newClip('color', { color: '#ff0000' })], media: [{ id: 'm', name: 'a.mp4', kind: 'video', w: 1920, h: 1080, dur: 12 }] };
  const back = parseProject(JSON.stringify(p));
  assert.equal(showOf(back.show).clips[0].color, '#ff0000');
  assert.equal(showOf(back.show).media[0].data, undefined, 'os vídeos ficam só com o nome');
  assert.deepEqual(showOf(undefined).clips, [], 'projetos antigos sem show');
});
