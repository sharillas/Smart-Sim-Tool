// Saída de uma imagem da aba «Projeção» (o panorama ou o raster de um projetor) numa janela própria, sem menus: píxel a
// píxel a partir do canto superior esquerdo, para ligar a um projetor ou processador por uma saída de vídeo.
import type { DisplayInfo } from './ledOutput';

/** Abre (ou reaproveita) a janela de saída. Chama-se logo no clique, antes de qualquer espera, senão o browser bloqueia o pop-up. */
export function openOutputWindow(): Window | null {
  return window.open('', 'ssout-projection', 'width=1280,height=760');
}

/** Desenha a imagem na janela de saída; substitui o que lá estava (sem acumular estilos nem listeners) e leva-a para o ecrã indicado. */
export function paintImageOutput(w: Window, img: HTMLCanvasElement, title: string, display?: DisplayInfo): void {
  const b = display?.bounds;
  if (b) { try { w.moveTo(b.x, b.y); w.resizeTo(b.width, b.height); } catch { /* o browser pode recusar */ } }
  const d = w.document;
  const prev = (w as unknown as { __ssAbort?: AbortController }).__ssAbort;
  prev?.abort();
  const abort = new AbortController(), on = { signal: abort.signal };
  (w as unknown as { __ssAbort?: AbortController }).__ssAbort = abort;
  d.title = `Saída de projeção — ${title}`;
  d.body.replaceChildren();
  d.head.querySelectorAll('style').forEach((x) => x.remove());
  const css = d.createElement('style');
  css.textContent = `html,body{margin:0;height:100%;background:#000;overflow:hidden;cursor:none}
canvas{position:absolute;left:0;top:0;image-rendering:pixelated}
#hint{position:fixed;right:12px;bottom:12px;font:13px Segoe UI,Arial,sans-serif;color:#ddd;background:rgba(20,20,20,.85);padding:8px 10px;border-radius:4px;cursor:default}`;
  d.head.append(css);
  const c = d.createElement('canvas'), hint = d.createElement('div');
  hint.id = 'hint';
  c.width = img.width; c.height = img.height;
  (c.getContext('2d') as CanvasRenderingContext2D).drawImage(img, 0, 0);
  d.body.append(c, hint);
  let fit = false, hideT: ReturnType<typeof setTimeout> | undefined;
  const layout = () => {
    // Píxeis físicos do ecrã: o canvas mede res/devicePixelRatio em CSS.
    if (fit) {
      const k = Math.min(w.innerWidth / c.width, w.innerHeight / c.height);
      c.style.width = `${c.width * k}px`; c.style.height = `${c.height * k}px`;
    } else {
      const dpr = w.devicePixelRatio || 1;
      c.style.width = `${c.width / dpr}px`; c.style.height = `${c.height / dpr}px`;
    }
  };
  const say = () => {
    hint.textContent = `${title} · ${c.width}×${c.height} px ${fit ? '(ajustado ao ecrã)' : '1:1 a partir do canto superior esquerdo'} — clique: ecrã inteiro · A: ajustar/1:1 · Esc: sair`;
    hint.style.display = '';
    clearTimeout(hideT);
    hideT = setTimeout(() => (hint.style.display = 'none'), 4000);
  };
  layout(); say();
  w.addEventListener('resize', layout, on);
  d.addEventListener('click', () => { if (!d.fullscreenElement) void d.documentElement.requestFullscreen?.(); }, on);
  d.addEventListener('mousemove', say, on);
  d.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !d.fullscreenElement) w.close();
    if (e.key === 'a' || e.key === 'A') { fit = !fit; layout(); say(); }
  }, on);
  w.focus();
}
