// Saída do pixel map LED: janela em ecrã inteiro (para ligar ao processador LED por uma saída de vídeo) e
// gravação em vídeo do sinal animado.
import type { Catalog } from '../core/db';
import type { LedWallItem, Settings } from '../core/model';
import { LedAnim, ledPatternOf } from '../core/ledpattern';
import { Animator, LedAnimator } from './ledPattern';

/** Sinal a mostrar/gravar: `sig` muda quando é preciso refazer o desenho; `make` desenha-o (até `maxSide`). */
export interface OutputSource { key: string; title: string; sig(): string; make(maxSide?: number): Animator }

export const wallSource = (item: LedWallItem, cat: Catalog, settings: () => Settings): OutputSource => ({
  key: item.id,
  title: item.name,
  sig: () => JSON.stringify([item.pattern, item.name, item.panel, item.cols, item.rows, item.wiring]),
  make: (maxSide) => new LedAnimator(item, cat, settings(), { maxSide }),
});

export interface DisplayInfo { id: number; label: string; bounds: { x: number; y: number; width: number; height: number }; scaleFactor: number; primary: boolean }

/**
 * Abre a saída de uma parede numa janela própria, píxel a píxel a partir do canto superior esquerdo
 * (é o que o processador LED espera). Na app instalada abre já em ecrã inteiro no monitor escolhido;
 * no browser abre uma janela que se arrasta para o monitor do LED e clica-se para ecrã inteiro.
 * As alterações ao padrão aparecem na saída sem a fechar.
 */
export function openLedOutput(src: OutputSource, display?: DisplayInfo): Window | null {
  const b = display?.bounds;
  const features = b
    ? `left=${b.x},top=${b.y},width=${b.width},height=${b.height}`
    : 'width=1280,height=760';
  const w = window.open('', `ssout-${src.key}`, features);
  if (!w) return null;
  const d = w.document;
  d.title = `Saída LED — ${src.title}`;
  d.body.replaceChildren();
  const css = d.createElement('style');
  css.textContent = `html,body{margin:0;height:100%;background:#000;overflow:hidden;cursor:none}
canvas{position:absolute;left:0;top:0;image-rendering:pixelated}
#hint{position:fixed;right:12px;bottom:12px;font:13px Segoe UI,Arial,sans-serif;color:#ddd;background:rgba(20,20,20,.85);padding:8px 10px;border-radius:4px;cursor:default}`;
  d.head.append(css);
  const c = d.createElement('canvas');
  const hint = d.createElement('div');
  hint.id = 'hint';
  d.body.append(c, hint);
  let fit = false;
  const say = () => {
    hint.textContent = `${src.title} · ${anim.base?.resX}×${anim.base?.resY} px ${fit ? '(ajustado ao ecrã)' : '1:1 a partir do canto superior esquerdo'} — clique: ecrã inteiro · A: ajustar/1:1 · Esc: sair`;
    hint.style.display = '';
    clearTimeout(hideT);
    hideT = setTimeout(() => (hint.style.display = 'none'), 4000);
  };
  let hideT: ReturnType<typeof setTimeout> | undefined;
  let sig = '', anim!: Animator;
  const rebuild = () => {
    sig = src.sig();
    anim = src.make();
    layout();
  };
  const layout = () => {
    // Tamanho em píxeis físicos do ecrã: o canvas mede res/devicePixelRatio em CSS.
    const r = anim.base, dpr = w.devicePixelRatio || 1;
    if (!r) return;
    if (fit) {
      const k = Math.min(w.innerWidth / r.canvas.width, w.innerHeight / r.canvas.height);
      c.style.width = `${r.canvas.width * k}px`; c.style.height = `${r.canvas.height * k}px`;
    } else {
      c.style.width = `${r.canvas.width / r.scale / dpr}px`; c.style.height = `${r.canvas.height / r.scale / dpr}px`;
    }
  };
  rebuild();
  say();
  let frame = 0;
  const loop = () => {
    if (w.closed) return;
    if (++frame % 20 === 0 && src.sig() !== sig) rebuild();
    anim.draw(c);
    w.requestAnimationFrame(loop);
  };
  w.requestAnimationFrame(loop);
  w.addEventListener('resize', layout);
  d.addEventListener('click', () => { if (!d.fullscreenElement) void d.documentElement.requestFullscreen?.(); });
  d.addEventListener('mousemove', say);
  d.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !d.fullscreenElement) w.close();
    if (e.key === 'a' || e.key === 'A') { fit = !fit; layout(); say(); }
  });
  w.focus();
  return w;
}

/** Tipos de vídeo que o MediaRecorder deste browser grava, pela ordem de preferência. */
export function videoMime(): string | null {
  const list = ['video/mp4;codecs=avc1.640033', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  return typeof MediaRecorder === 'undefined' ? null : list.find((m) => MediaRecorder.isTypeSupported(m)) ?? null;
}

/**
 * Grava `seconds` do sinal animado (em tempo real) à resolução da parede, limitada a `maxSide` (encoders H.264
 * aceitam até ~4K). Devolve o vídeo e a extensão.
 */
export async function recordLed(source: OutputSource, seconds: number, onProgress: (f: number) => void, maxSide = 3840): Promise<{ data: Blob; ext: string }> {
  const mime = videoMime();
  if (!mime) throw new Error('Este browser não grava vídeo.');
  const anim = source.make(maxSide);
  const src = document.createElement('canvas');
  anim.draw(src);
  // H.264 quer lados pares: o frame é copiado para um canvas com lados pares.
  const c = document.createElement('canvas');
  c.width = Math.max(2, src.width - (src.width % 2));
  c.height = Math.max(2, src.height - (src.height % 2));
  const cg = c.getContext('2d')!;
  const paint = () => { anim.draw(src); cg.drawImage(src, 0, 0); };
  paint();
  const fps = Math.min(60, anim.fps);
  const rec = new MediaRecorder(c.captureStream(fps), { mimeType: mime, videoBitsPerSecond: 40_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise<void>((ok) => (rec.onstop = () => ok()));
  const t0 = performance.now();
  rec.start(500);
  await new Promise<void>((ok) => {
    const tick = () => {
      const f = (performance.now() - t0) / (seconds * 1000);
      paint();
      onProgress(Math.min(1, f));
      if (f >= 1) return ok();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  rec.stop();
  await done;
  return { data: new Blob(chunks, { type: mime }), ext: mime.startsWith('video/mp4') ? 'mp4' : 'webm' };
}

/** Duração de um ciclo completo da animação (o vídeo dá a volta sem salto). */
export function loopSeconds(...anims: LedAnim[]): number {
  return Math.max(2, ...anims.map((a) => (a.hue ? a.period * 2 : a.period)));
}

export const wallLoop = (item: LedWallItem): number => loopSeconds(ledPatternOf(item).anim);
