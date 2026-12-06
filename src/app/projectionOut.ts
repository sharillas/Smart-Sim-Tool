// Saída de uma imagem da aba «Projeção» (o panorama ou o raster de um projetor) numa janela própria, sem menus: píxel a
// píxel a partir do canto superior esquerdo, para ligar a um projetor ou processador por uma saída de vídeo.
import type { DisplayInfo } from './ledOutput';

export function openImageOutput(img: HTMLCanvasElement, title: string, display?: DisplayInfo): Window | null {
  const b = display?.bounds;
  const w = window.open('', 'ssout-projection', b ? `left=${b.x},top=${b.y},width=${b.width},height=${b.height}` : 'width=1280,height=760');
  if (!w) return null;
  const d = w.document;
  d.title = `Saída de projeção — ${title}`;
  d.body.replaceChildren();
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
