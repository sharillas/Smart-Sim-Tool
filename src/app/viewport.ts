// Vista 3D (three.js): desenha o projeto, trata da seleção e do gizmo de mover/rodar.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import type { Catalog } from '../core/db';
import { DEG, Vec3 } from '../core/math';
import type { Item, LedWallItem, Project, ProjectorItem, SurfaceItem } from '../core/model';
import type { Analysis } from '../core/report';
import type { LuxMap } from '../core/coverage';
import { ledColumns } from '../core/led';
import { surfaceLocal } from '../core/surface';

export type ViewMode = 'persp' | 'plan' | 'front' | 'side';
export type MapMode = 'cor' | 'lux';

export interface ViewportEvents {
  onSelect(id: string | null): void;
  /** O gizmo moveu/rodou um elemento. `done` = largou o rato. */
  onTransform(id: string, pos: Vec3, rot: Vec3, done: boolean): void;
}

const BASE: [number, number, number] = [44, 49, 58];
const RAMP: [number, [number, number, number]][] = [
  [0, [16, 22, 56]], [0.25, [31, 79, 216]], [0.5, [25, 195, 125]], [0.75, [255, 210, 61]], [1, [255, 77, 61]],
];
export const RAMP_CSS = `linear-gradient(90deg, ${RAMP.map(([t, c]) => `rgb(${c.join(',')}) ${t * 100}%`).join(', ')})`;

function ramp(t: number): [number, number, number] {
  const x = Math.min(1, Math.max(0, t));
  for (let i = 1; i < RAMP.length; i++) {
    if (x <= RAMP[i][0]) {
      const [t0, a] = RAMP[i - 1], [t1, b] = RAMP[i], k = (x - t0) / (t1 - t0);
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    }
  }
  return RAMP[RAMP.length - 1][1];
}

const hexRgb = (h: string): [number, number, number] => {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

function disposeTree(o: THREE.Object3D): void {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    m.geometry?.dispose?.();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mat of mats) {
      (mat as THREE.MeshBasicMaterial).map?.dispose?.();
      mat.dispose?.();
    }
  });
}

export class Viewport {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private persp = new THREE.PerspectiveCamera(45, 1, 0.05, 2000);
  private ortho = new THREE.OrthographicCamera(-10, 10, 10, -10, -1000, 2000);
  private camera: THREE.Camera = this.persp;
  private orbit: OrbitControls;
  private gizmo: TransformControls;
  private handles = new Map<string, THREE.Group>();
  private overlay = new THREE.Group();
  private labels: HTMLDivElement;
  private labelEls = new Map<string, HTMLDivElement>();
  private selected: string | null = null;
  private mode: ViewMode = 'persp';
  private gizmoBusy = false;
  private framed = false;

  constructor(private host: HTMLElement, private cat: Catalog, private events: ViewportEvents) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setClearColor(0x14171c);
    host.appendChild(this.renderer.domElement);
    this.labels = document.createElement('div');
    this.labels.className = 'labels';
    host.appendChild(this.labels);

    const grid = new THREE.GridHelper(80, 80, 0x3a4250, 0x232830);
    this.scene.add(grid, new THREE.AxesHelper(1.5), this.overlay);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x30343c, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(6, 12, 8);
    this.scene.add(sun);

    this.persp.position.set(14, 11, 24);
    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.target.set(0, 2.5, 4);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.12;

    this.gizmo = new TransformControls(this.camera, this.renderer.domElement);
    this.gizmo.setSize(0.8);
    this.scene.add(this.gizmo.getHelper());
    this.gizmo.addEventListener('dragging-changed', (e) => {
      const dragging = (e as unknown as { value: boolean }).value;
      this.orbit.enabled = !dragging;
      this.gizmoBusy = true;
      if (!dragging) this.emitTransform(true);
    });
    this.gizmo.addEventListener('objectChange', () => this.emitTransform(false));

    this.bindPicking();
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    const loop = () => {
      this.orbit.update();
      this.renderer.render(this.scene, this.camera);
      this.updateLabels();
      requestAnimationFrame(loop);
    };
    loop();
  }

  private emitTransform(done: boolean): void {
    const o = this.gizmo.object;
    if (!o) return;
    const r = o.rotation;
    this.events.onTransform(o.userData.id, [o.position.x, o.position.y, o.position.z], [r.y / DEG, r.x / DEG, r.z / DEG], done);
  }

  private bindPicking(): void {
    const dom = this.renderer.domElement;
    let down: { x: number; y: number } | null = null;
    dom.addEventListener('pointerdown', (e) => {
      down = { x: e.clientX, y: e.clientY };
      this.gizmoBusy = this.gizmo.dragging || this.gizmo.axis !== null;
    });
    dom.addEventListener('pointerup', (e) => {
      if (!down || this.gizmoBusy || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      const rect = dom.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, this.camera);
      const hit = ray.intersectObjects([...this.handles.values()], true).find((h) => (h.object as THREE.Mesh).isMesh);
      let o: THREE.Object3D | null = hit?.object ?? null;
      while (o && !o.userData.id) o = o.parent;
      this.events.onSelect(o ? o.userData.id : null);
    });
  }

  private resize(): void {
    const w = Math.max(50, this.host.clientWidth), h = Math.max(50, this.host.clientHeight);
    this.renderer.setSize(w, h);
    this.persp.aspect = w / h;
    this.persp.updateProjectionMatrix();
    const half = (this.ortho.top - this.ortho.bottom) / 2;
    this.ortho.left = -half * (w / h);
    this.ortho.right = half * (w / h);
    this.ortho.updateProjectionMatrix();
  }

  setGizmoMode(mode: 'translate' | 'rotate'): void {
    this.gizmo.setMode(mode);
    this.gizmo.setSpace(mode === 'rotate' ? 'local' : 'world');
  }

  private bounds(): THREE.Box3 {
    const box = new THREE.Box3();
    for (const h of this.handles.values()) box.expandByObject(h);
    if (box.isEmpty()) box.set(new THREE.Vector3(-5, 0, -5), new THREE.Vector3(5, 5, 5));
    return box;
  }

  setView(mode: ViewMode): void {
    this.mode = mode;
    const box = this.bounds(), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const radius = Math.max(4, size.length() / 2);
    if (mode === 'persp') {
      this.camera = this.persp;
      this.persp.up.set(0, 1, 0);
      this.persp.position.copy(c).add(new THREE.Vector3(0.55, 0.45, 1).normalize().multiplyScalar(radius * 2.3));
      this.orbit.enableRotate = true;
    } else {
      this.camera = this.ortho;
      const dir = mode === 'plan' ? new THREE.Vector3(0, 1, 0) : mode === 'front' ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
      this.ortho.up.set(0, mode === 'plan' ? 0 : 1, mode === 'plan' ? -1 : 0);
      this.ortho.position.copy(c).add(dir.multiplyScalar(500));
      const aspect = this.host.clientWidth / Math.max(1, this.host.clientHeight);
      const spanX = mode === 'side' ? size.z : size.x, spanY = mode === 'plan' ? size.z : size.y;
      const half = Math.max(spanY / 2, spanX / 2 / aspect, 2) * 1.25;
      this.ortho.top = half; this.ortho.bottom = -half; this.ortho.left = -half * aspect; this.ortho.right = half * aspect;
      this.ortho.zoom = 1;
      this.ortho.updateProjectionMatrix();
      this.orbit.enableRotate = false;
    }
    this.orbit.object = this.camera;
    this.orbit.target.copy(c);
    this.gizmo.camera = this.camera;
    this.camera.lookAt(c);
    this.orbit.update();
  }

  /** Atualiza a cena a partir do projeto e da análise. */
  sync(project: Project, analysis: Analysis, selected: string | null, mapMode: MapMode): void {
    this.selected = selected;
    const alive = new Set(project.items.map((i) => i.id));
    for (const [id, h] of this.handles) {
      if (alive.has(id)) continue;
      if (this.gizmo.object === h) this.gizmo.detach();
      this.scene.remove(h);
      disposeTree(h);
      this.handles.delete(id);
      this.labelEls.get(id)?.remove();
      this.labelEls.delete(id);
    }

    const colors = project.items.filter((i): i is ProjectorItem => i.type === 'projector').map((p) => hexRgb(p.color));
    const luxScale = Math.max(1, ...analysis.surfaces.map((s) => s.map.maxLux));

    for (const item of project.items) {
      let h = this.handles.get(item.id);
      if (!h) {
        h = new THREE.Group();
        h.userData.id = item.id;
        h.rotation.order = 'YXZ';
        this.scene.add(h);
        this.handles.set(item.id, h);
        const el = document.createElement('div');
        el.className = 'label';
        this.labels.appendChild(el);
        this.labelEls.set(item.id, el);
      }
      h.position.set(item.pos[0], item.pos[1], item.pos[2]);
      h.rotation.set(item.rot[1] * DEG, item.rot[0] * DEG, item.rot[2] * DEG);
      const { pos: _p, rot: _r, name: _n, wiring: _w, ...shape } = item as Item & Record<string, unknown>;
      const sig = JSON.stringify(shape);
      if (h.userData.sig !== sig) {
        for (const c of [...h.children]) { h.remove(c); disposeTree(c); }
        if (item.type === 'surface') this.buildSurface(h, item);
        else if (item.type === 'projector') this.buildProjector(h, item);
        else this.buildLedWall(h, item);
        h.userData.sig = sig;
      }
      if (item.type === 'surface') {
        const map = analysis.surfaces.find((s) => s.id === item.id)?.map;
        if (map) this.paint(h, map, mapMode, colors, luxScale);
      }
      const el = this.labelEls.get(item.id)!;
      el.textContent = item.name;
      el.classList.toggle('sel', item.id === selected);
      el.style.borderColor = item.type === 'projector' ? item.color : '';
    }

    const sel = selected ? this.handles.get(selected) : undefined;
    if (sel && this.gizmo.object !== sel) this.gizmo.attach(sel);
    if (!sel && this.gizmo.object) this.gizmo.detach();

    this.rebuildOverlay(project, analysis);
    if (!this.framed && project.items.length) { this.framed = true; this.setView(this.mode); }
  }

  frame(): void { this.setView(this.mode); }

  private buildSurface(h: THREE.Group, s: SurfaceItem): void {
    const nu = s.shape === 'plane' ? 1 : 64, nv = s.shape === 'dome' ? 24 : 1;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const { p } = surfaceLocal(s, i / nu, j / nv);
        pos.push(p[0], p[1], p[2]);
        uv.push(i / nu, j / nv);
      }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
        idx.push(a, b, d, a, d, c);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const canvas = document.createElement('canvas');
    canvas.width = 96; canvas.height = 54;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    h.add(mesh, new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), new THREE.LineBasicMaterial({ color: 0x8a94a6 })));
    h.userData.canvas = canvas;
    h.userData.tex = tex;
  }

  private paint(h: THREE.Group, map: LuxMap, mode: MapMode, colors: [number, number, number][], luxScale: number): void {
    const canvas = h.userData.canvas as HTMLCanvasElement, tex = h.userData.tex as THREE.CanvasTexture;
    if (canvas.width !== map.nu || canvas.height !== map.nv) { canvas.width = map.nu; canvas.height = map.nv; }
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(map.nu, map.nv);
    for (let j = 0; j < map.nv; j++)
      for (let i = 0; i < map.nu; i++) {
        const k = j * map.nu + i, o = ((map.nv - 1 - j) * map.nu + i) * 4;
        let c: [number, number, number] = BASE;
        if (map.count[k] > 0) {
          if (mode === 'lux') c = ramp(map.lux[k] / luxScale);
          else {
            let r = 0, g = 0, b = 0, n = 0;
            for (let p = 0; p < colors.length && p < 32; p++)
              if (map.mask[k] & (1 << p)) { r += colors[p][0]; g += colors[p][1]; b += colors[p][2]; n++; }
            const boost = n > 1 ? 1.0 : 0.72;
            c = n ? [Math.min(255, (r / n) * boost + (n > 1 ? 60 : 0)), Math.min(255, (g / n) * boost + (n > 1 ? 60 : 0)), Math.min(255, (b / n) * boost + (n > 1 ? 60 : 0))] : BASE;
          }
        }
        img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
      }
    ctx.putImageData(img, 0, 0);
    tex.needsUpdate = true;
  }

  private buildProjector(h: THREE.Group, p: ProjectorItem): void {
    const body = this.cat.projector(p.model)?.body ?? { w: 0.5, h: 0.2, d: 0.5 };
    const box = new THREE.Mesh(new THREE.BoxGeometry(body.w, body.h, body.d), new THREE.MeshLambertMaterial({ color: p.on ? 0xc9ced8 : 0x5a606b }));
    box.position.z = body.d / 2;
    const r = Math.min(body.h, body.w) * 0.32;
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.08, 24), new THREE.MeshBasicMaterial({ color: p.on ? p.color : '#444a55' }));
    lens.rotation.x = Math.PI / 2;
    lens.position.z = -0.04;
    h.add(box, lens);
  }

  private buildLedWall(h: THREE.Group, w: LedWallItem): void {
    const panel = this.cat.led(w.panel);
    if (!panel) return;
    const cols = Math.max(1, Math.round(w.cols)), rows = Math.max(1, Math.round(w.rows));
    const pw = panel.panel.w / 1000, ph = panel.panel.h / 1000, pd = panel.panel.d / 1000, H = rows * ph;
    // Imagem de teste para a parede inteira, com a grelha de painéis.
    const canvas = document.createElement('canvas');
    const pxPerPanel = Math.max(8, Math.min(48, Math.floor(1536 / Math.max(cols, rows))));
    canvas.width = cols * pxPerPanel; canvas.height = Math.round(rows * pxPerPanel * (ph / pw));
    const ctx = canvas.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    const k = Math.max(0.25, Math.min(1, w.brightnessPct / 100));
    g.addColorStop(0, `rgb(${20 * k},${70 * k},${190 * k})`);
    g.addColorStop(0.55, `rgb(${20 * k},${170 * k},${190 * k})`);
    g.addColorStop(1, `rgb(${150 * k},${220 * k},${170 * k})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= cols; i++) { ctx.beginPath(); ctx.moveTo(i * pxPerPanel + 0.5, 0); ctx.lineTo(i * pxPerPanel + 0.5, canvas.height); ctx.stroke(); }
    for (let j = 0; j <= rows; j++) { const y = (j * canvas.height) / rows + 0.5; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke(); }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const front = new THREE.MeshBasicMaterial({ map: tex });
    const side = new THREE.MeshLambertMaterial({ color: 0x23272e });

    ledColumns({ ...w, cols }, panel).forEach((f, i) => {
      const geo = new THREE.BoxGeometry(pw, H, pd);
      const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
      for (let v = 16; v < 20; v++) uv.setX(v, (i + uv.getX(v)) / cols); // face +Z
      const m = new THREE.Mesh(geo, [side, side, side, side, front, side]);
      const pivot = new THREE.Group();
      pivot.position.set(f.center[0], f.center[1], f.center[2]);
      pivot.rotation.y = f.yawDeg * DEG;
      m.position.z = -pd / 2;
      pivot.add(m);
      h.add(pivot);
    });
  }

  private rebuildOverlay(project: Project, analysis: Analysis): void {
    for (const c of [...this.overlay.children]) { this.overlay.remove(c); disposeTree(c); }
    const V = (p: Vec3) => new THREE.Vector3(p[0], p[1], p[2]);
    for (const item of project.items) {
      if (item.type !== 'projector' || !item.on) continue;
      const r = analysis.projectors.find((x) => x.id === item.id);
      if (!r) continue;
      const lens = V(item.pos);
      // Afasta 1 cm da superfície, na direção do projetor, para não coincidir com a malha.
      const lift = (p: Vec3) => { const v = V(p); return v.add(lens.clone().sub(v).normalize().multiplyScalar(0.01)); };
      const beam: THREE.Vector3[] = [];
      for (const c of r.corners) if (c) beam.push(lens, lift(c));
      if (beam.length)
        this.overlay.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(beam), new THREE.LineBasicMaterial({ color: item.color, transparent: true, opacity: 0.55 })));
      const outline: THREE.Vector3[] = [];
      const pts = [...r.outline, r.outline[0] ?? null];
      for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i], b = pts[i + 1]; if (a && b) outline.push(lift(a), lift(b)); }
      if (outline.length)
        this.overlay.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(outline), new THREE.LineBasicMaterial({ color: item.color })));
      if (r.centerHit) {
        const axis = new THREE.Line(new THREE.BufferGeometry().setFromPoints([lens, V(r.centerHit.p)]), new THREE.LineDashedMaterial({ color: 0x9aa3b2, dashSize: 0.3, gapSize: 0.18, transparent: true, opacity: 0.7 }));
        axis.computeLineDistances();
        this.overlay.add(axis);
      }
    }
    const sel = this.selected ? this.handles.get(this.selected) : undefined;
    if (sel) this.overlay.add(new THREE.BoxHelper(sel, 0xffb020));
  }

  private updateLabels(): void {
    const w = this.host.clientWidth, h = this.host.clientHeight, v = new THREE.Vector3();
    for (const [id, el] of this.labelEls) {
      const o = this.handles.get(id);
      if (!o) continue;
      const box = new THREE.Box3().setFromObject(o);
      v.set((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2).project(this.camera);
      const visible = v.z > -1 && v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
      el.style.display = visible ? '' : 'none';
      if (visible) el.style.transform = `translate(-50%, -100%) translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h - 6}px)`;
    }
  }

  /** Imagem PNG da vista atual. */
  snapshot(): string { return this.renderer.domElement.toDataURL('image/png'); }
}
