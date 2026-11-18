// Leitor do show: compõe os clips ativos num canvas por superfície (o que o media server mandaria para lá)
// e mantém os vídeos sincronizados com a timeline. A vista 3D usa estes canvases no modo Luz → Conteúdo do show.
import type { Project, SurfaceItem } from '../core/model';
import { Clip, MediaInfo, ShowCfg, activeClips, advance, fitSize, mediaTime, showOf } from '../core/show';
import { surfaceSize } from '../core/surface';

const DEG = Math.PI / 180;
const LONG = 1920;

/** Conteúdo de demonstração animado (cores, formas e o nome do projeto). */
export function drawDemo(g: CanvasRenderingContext2D, w: number, h: number, t: number, title: string): void {
  const hue = (t * 24) % 360;
  const gr = g.createLinearGradient(0, 0, w, h);
  gr.addColorStop(0, `hsl(${hue},75%,42%)`);
  gr.addColorStop(1, `hsl(${(hue + 140) % 360},70%,30%)`);
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
  const m = Math.min(w, h);
  for (let k = 0; k < 7; k++) {
    const ph = ((k * 0.173 + t * 0.06 * (k % 2 ? 1 : -1)) % 1 + 1) % 1;
    const x = ph * w, y = h * (0.2 + 0.6 * ((Math.sin(t * 0.7 + k * 1.9) + 1) / 2));
    g.beginPath();
    g.fillStyle = `hsla(${(hue + k * 50) % 360},90%,${55 + (k % 3) * 10}%,0.55)`;
    g.arc(x, y, m * (0.08 + 0.04 * (k % 3)), 0, Math.PI * 2);
    g.fill();
  }
  // Barra branca a varrer, para se ver o movimento e o blend entre projetores.
  const bx = ((t * 0.18) % 1) * (w + m * 0.2) - m * 0.1;
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.fillRect(bx, 0, m * 0.04, h);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${Math.round(m * 0.16)}px system-ui, sans-serif`;
  g.fillText(title || 'Smart Sim', w / 2, h / 2);
}

export class ShowPlayer {
  t = 0;
  playing = false;
  /** Mudou alguma coisa que obriga a redesenhar mesmo parado. */
  dirty = true;
  private canvases = new Map<string, HTMLCanvasElement>();
  private images = new Map<string, { src: string; img: HTMLImageElement }>();
  private videos = new Map<string, HTMLVideoElement>();
  private demo = document.createElement('canvas');
  private last = 0;

  constructor(private project: () => Project, private onTime?: (t: number, playing: boolean) => void) {}

  get show(): ShowCfg { return showOf(this.project().show); }

  /** Liga um ficheiro de vídeo à entrada `id` (os vídeos não ficam guardados no projeto). */
  async attachVideo(id: string, file: File): Promise<{ w: number; h: number; dur: number }> {
    const old = this.videos.get(id);
    if (old) { old.pause(); URL.revokeObjectURL(old.src); }
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
    v.src = URL.createObjectURL(file);
    await new Promise<void>((ok, bad) => { v.onloadeddata = () => ok(); v.onerror = () => bad(new Error('O browser não consegue ler este vídeo (experimenta MP4 H.264 ou WebM).')); });
    // WebM gravados no browser não trazem a duração (Infinity): pede um instante muito longe e o browser descobre-a.
    if (!Number.isFinite(v.duration)) {
      await new Promise<void>((ok) => {
        const done = () => { v.removeEventListener('durationchange', check); ok(); };
        const check = () => { if (Number.isFinite(v.duration)) done(); };
        v.addEventListener('durationchange', check);
        v.currentTime = 1e7;
        setTimeout(done, 4000);
      });
      v.currentTime = 0;
    }
    v.addEventListener('seeked', () => { this.dirty = true; });
    this.videos.set(id, v);
    this.dirty = true;
    return { w: v.videoWidth, h: v.videoHeight, dur: Number.isFinite(v.duration) ? v.duration : 0 };
  }

  hasVideo(id: string): boolean { return this.videos.has(id); }
  /** Vídeos do show sem ficheiro ligado (projeto aberto de novo). */
  missing(): MediaInfo[] { return this.show.media.filter((m) => m.kind === 'video' && !this.videos.has(m.id)); }

  play(): void { if (this.playing) return; this.playing = true; this.last = performance.now(); this.dirty = true; this.onTime?.(this.t, true); }
  pause(): void { this.playing = false; for (const v of this.videos.values()) v.pause(); this.dirty = true; this.onTime?.(this.t, false); }
  stop(): void { this.pause(); this.seek(0); }
  seek(t: number): void { this.t = Math.max(0, t); this.dirty = true; this.onTime?.(this.t, this.playing); }

  /** Canvas do conteúdo de uma superfície (proporção da superfície desenvolvida). */
  canvasFor(s: SurfaceItem): HTMLCanvasElement {
    let c = this.canvases.get(s.id);
    if (!c) { c = document.createElement('canvas'); this.canvases.set(s.id, c); }
    const { w, h } = surfaceSize(s);
    const a = w > 0 && h > 0 ? w / h : 16 / 9;
    const W = Math.max(64, Math.round(a >= 1 ? LONG : LONG * a)), H = Math.max(64, Math.round(a >= 1 ? LONG / a : LONG));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; this.dirty = true; }
    return c;
  }

  /** Avança o tempo (se a tocar) e redesenha. Devolve true se os canvases mudaram. */
  tick(now: number, surfaces: SurfaceItem[]): boolean {
    const show = this.show;
    if (this.playing) {
      const dt = Math.min(1, (now - this.last) / 1000);
      this.last = now;
      const a = advance(show, this.t, dt);
      if (a.t < this.t) for (const v of this.videos.values()) v.pause();
      this.t = a.t;
      if (a.ended) this.pause();
      this.onTime?.(this.t, this.playing);
    }
    // Vídeos parados a fazer seek também pedem um redesenho quando o frame chega.
    if (!this.playing && !this.dirty) return false;
    this.dirty = false;
    const used = new Set<string>();
    for (const s of surfaces) this.drawSurface(s, show, used);
    for (const [id, v] of this.videos) if (!used.has(id) && !v.paused) v.pause();
    return true;
  }

  private image(m: MediaInfo): HTMLImageElement | null {
    if (!m.data) return null;
    let e = this.images.get(m.id);
    if (!e || e.src !== m.data) {
      const img = new Image();
      img.onload = () => { this.dirty = true; };
      img.src = m.data;
      e = { src: m.data, img };
      this.images.set(m.id, e);
    }
    return e.img.complete && e.img.naturalWidth ? e.img : null;
  }

  private drawSurface(s: SurfaceItem, show: ShowCfg, used: Set<string>): void {
    const c = this.canvasFor(s), g = c.getContext('2d')!;
    const W = c.width, H = c.height;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    for (const { clip, alpha } of activeClips(show, s.id, this.t)) {
      const src = this.source(clip, show, W, H, used);
      if (!src) continue;
      const { w, h } = fitSize(src.w, src.h, W, H, clip.fit, clip.scale || 1);
      g.save();
      g.globalAlpha = alpha;
      g.translate(W / 2 + clip.x * W, H / 2 - clip.y * H);
      g.rotate((clip.rot || 0) * DEG);
      if (src.el) g.drawImage(src.el, -w / 2, -h / 2, w, h);
      else { g.fillStyle = clip.color || '#fff'; g.fillRect(-w / 2, -h / 2, w, h); }
      g.restore();
    }
  }

  private source(clip: Clip, show: ShowCfg, W: number, H: number, used: Set<string>): { el: CanvasImageSource | null; w: number; h: number } | null {
    if (clip.kind === 'color') return { el: null, w: W, h: H };
    if (clip.kind === 'demo') {
      if (this.demo.width !== W || this.demo.height !== H) { this.demo.width = W; this.demo.height = H; }
      drawDemo(this.demo.getContext('2d')!, W, H, (this.t - clip.start) * clip.speed, this.project().meta.name);
      return { el: this.demo, w: W, h: H };
    }
    const m = show.media.find((x) => x.id === clip.media);
    if (!m) return null;
    if (m.kind === 'image') { const img = this.image(m); return img ? { el: img, w: img.naturalWidth, h: img.naturalHeight } : null; }
    const v = this.videos.get(m.id);
    if (!v || v.readyState < 2) return null;
    used.add(m.id);
    const mt = mediaTime(clip, this.t, v.duration);
    if (this.playing) {
      v.playbackRate = Math.min(4, Math.max(0.25, clip.speed || 1));
      if (Math.abs(v.currentTime - mt) > 0.3) v.currentTime = mt;
      if (v.paused) void v.play().catch(() => { /* autoplay bloqueado: fica parado */ });
    } else {
      if (!v.paused) v.pause();
      if (Math.abs(v.currentTime - mt) > 0.04) v.currentTime = mt;
    }
    return { el: v, w: v.videoWidth, h: v.videoHeight };
  }
}

/** Lê uma imagem e reduz para guardar no projeto (lado maior ≤ 2048 px). */
export async function loadImageMedia(file: File, id: string): Promise<MediaInfo> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 2048 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const png = /png|gif|webp/i.test(file.type);
    return { id, name: file.name, kind: 'image', w: c.width, h: c.height, data: c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.9) };
  } finally { URL.revokeObjectURL(url); }
}
