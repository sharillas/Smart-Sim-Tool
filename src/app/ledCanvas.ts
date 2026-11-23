// Canvas LED: o pixel map de cada ledwall no seu lugar do raster, com um sinal dinâmico por cima de tudo
// (o varrimento atravessa os ledwalls de ponta a ponta, só onde há LED).
import type { Catalog } from '../core/db';
import type { LedWallItem, Project } from '../core/model';
import { fitScale, isAnimated, phaseAt } from '../core/ledpattern';
import { LedCanvasCfg, Placed, canvasSize, canvasWalls, ledCanvasOf, placeWalls } from '../core/ledcanvas';
import { Animator, LedAnimator, LedRender, drawClock, drawSweep } from './ledPattern';
import type { OutputSource } from './ledOutput';
import { loopSeconds } from './ledOutput';

export class CanvasAnimator implements Animator {
  readonly cfg: LedCanvasCfg;
  readonly placed: Placed[];
  readonly size: [number, number];
  readonly base: LedRender | null;
  readonly fps: number;
  private walls: { p: Placed; a: LedAnimator; tmp: HTMLCanvasElement }[] = [];

  constructor(project: Project, cat: Catalog, opt: { maxSide?: number; cfg?: LedCanvasCfg } = {}) {
    this.cfg = opt.cfg ?? ledCanvasOf(project);
    this.placed = placeWalls(canvasWalls(project, cat, this.cfg), this.cfg);
    const [W, H] = (this.size = canvasSize(this.placed, this.cfg));
    const s = Math.min(fitScale(W, H), opt.maxSide ? opt.maxSide / Math.max(W, H) : 1);
    for (const p of this.placed) {
      const item = project.items.find((i) => i.id === p.id) as LedWallItem;
      const a = new LedAnimator(item, cat, project.settings, { maxSide: Math.max(1, s * Math.max(p.w, p.h)) });
      if (a.base) this.walls.push({ p, a, tmp: document.createElement('canvas') });
    }
    this.fps = this.walls[0]?.a.fps ?? 60;
    if (!this.walls.length) { this.base = null; return; }
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(W * s));
    c.height = Math.max(1, Math.round(H * s));
    const g = c.getContext('2d')!;
    g.fillStyle = '#000';
    g.fillRect(0, 0, c.width, c.height);
    for (const { p, a } of this.walls) g.drawImage(a.base!.canvas, p.x * s, p.y * s, p.w * s, p.h * s);
    this.base = { canvas: c, resX: W, resY: H, scale: s };
  }

  get animated(): boolean { return isAnimated(this.cfg.anim) || this.walls.some((w) => w.a.animated); }

  /** Ciclo completo (canvas e ledwalls), para o vídeo dar a volta sem salto. */
  get loop(): number { return loopSeconds(this.cfg.anim, ...this.walls.map((w) => w.a.P.anim)); }

  draw(dst: HTMLCanvasElement, now = Date.now()): void {
    const b = this.base;
    if (!b) return;
    if (dst.width !== b.canvas.width || dst.height !== b.canvas.height) { dst.width = b.canvas.width; dst.height = b.canvas.height; }
    const g = dst.getContext('2d')!, A = this.cfg.anim, s = b.scale, t = now / 1000;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.filter = A.hue ? `hue-rotate(${Math.round(phaseAt(t, A.period * 2) * 360)}deg)` : 'none';
    if (!this.walls.some((w) => w.a.animated)) g.drawImage(b.canvas, 0, 0);
    else {
      g.fillStyle = '#000';
      g.fillRect(0, 0, dst.width, dst.height);
      for (const { p, a, tmp } of this.walls) {
        if (a.animated) a.draw(tmp, now);
        g.drawImage(a.animated ? tmp : a.base!.canvas, p.x * s, p.y * s, p.w * s, p.h * s);
      }
    }
    g.filter = 'none';
    g.setTransform(s, 0, 0, s, 0, 0);
    if (A.sweep !== 'none') {
      // Só onde há LED: o varrimento passa pelos espaços entre ledwalls sem se desenhar.
      g.save();
      g.beginPath();
      for (const { p } of this.walls) g.rect(p.x, p.y, p.w, p.h);
      g.clip();
      drawSweep(g, A, phaseAt(t, A.period), b.resX, b.resY, s);
      g.restore();
    }
    if (A.clock) drawClock(g, A, now, this.fps, b.resX, b.resY, s);
    g.setTransform(1, 0, 0, 1, 0, 0);
  }
}

export const canvasSource = (project: () => Project, cat: Catalog): OutputSource => ({
  key: 'canvas',
  title: 'Canvas LED',
  sig: () => JSON.stringify([project().ledCanvas, project().items.filter((i) => i.type === 'ledwall'), project().settings]),
  make: (maxSide) => new CanvasAnimator(project(), cat, { maxSide }),
});
