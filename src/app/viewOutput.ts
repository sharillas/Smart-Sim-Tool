// Vista 3D noutro ecrã: espelha o canvas do viewport numa janela própria — sem menus, em ecrã inteiro no monitor
// escolhido (na app instalada) — para mostrar a simulação ao cliente enquanto se trabalha no ecrã principal.
import type { DisplayInfo } from './ledOutput';

export function openViewOutput(src: HTMLCanvasElement, display: DisplayInfo | undefined, caption: () => string): Window | null {
  const b = display?.bounds;
  const w = window.open('', 'ssout-view3d', b ? `left=${b.x},top=${b.y},width=${b.width},height=${b.height}` : 'width=1280,height=760');
  if (!w) return null;
  const d = w.document;
  d.title = 'Smart Sim Tool — vista 3D';
  d.body.replaceChildren();
  const css = d.createElement('style');
  css.textContent = `html,body{margin:0;height:100%;background:#000;overflow:hidden}
canvas{position:absolute;inset:0;width:100%;height:100%}
#cap{position:fixed;left:18px;bottom:14px;font:600 18px Segoe UI,Arial,sans-serif;color:#fff;text-shadow:0 1px 4px #000;opacity:.85}
#hint{position:fixed;right:12px;bottom:12px;font:13px Segoe UI,Arial,sans-serif;color:#ddd;background:rgba(20,20,20,.85);padding:8px 10px;border-radius:4px}`;
  d.head.append(css);
  const c = d.createElement('canvas'), cap = d.createElement('div'), hint = d.createElement('div');
  cap.id = 'cap'; hint.id = 'hint';
  hint.textContent = 'Segue a vista do Smart Sim — clique: ecrã inteiro · L: legenda · Esc: fechar';
  d.body.append(c, cap, hint);
  let showCap = true, hideT: ReturnType<typeof setTimeout> | undefined;
  const say = () => { hint.style.display = ''; clearTimeout(hideT); hideT = setTimeout(() => (hint.style.display = 'none'), 3500); };
  say();
  const g = c.getContext('2d')!;
  const loop = () => {
    if (w.closed) return;
    const dpr = w.devicePixelRatio || 1, W = Math.round(w.innerWidth * dpr), H = Math.round(w.innerHeight * dpr);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    if (src.width && src.height) {
      // Enche o ecrã sem deformar (corta o que sobra, como numa câmara).
      const k = Math.max(W / src.width, H / src.height), sw = W / k, sh = H / k;
      g.imageSmoothingQuality = 'high';
      g.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, W, H);
    }
    cap.textContent = showCap ? caption() : '';
    w.requestAnimationFrame(loop);
  };
  w.requestAnimationFrame(loop);
  d.addEventListener('click', () => { if (!d.fullscreenElement) void d.documentElement.requestFullscreen?.(); });
  d.addEventListener('mousemove', say);
  d.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !d.fullscreenElement) w.close();
    if (e.key === 'l' || e.key === 'L') showCap = !showCap;
  });
  return w;
}
