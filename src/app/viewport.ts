// Vista 3D (three.js): desenha o projeto, trata da seleção e do gizmo de mover/rodar.
// No modo «Luz» cada projetor projeta o seu test pattern nas superfícies (com sombras e blend), como na obra.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import type { Catalog } from '../core/db';
import { DEG, Vec3 } from '../core/math';
import type { Item, LedWallItem, Project, ProjectorItem, Settings, SurfaceItem, TrussItem } from '../core/model';
import { chordOffsets, trussType, trussWorld } from '../core/truss';
import { rigOf } from '../core/rigging';
import type { Analysis } from '../core/report';
import { LuxMap, castRay, imageToRaster, surfacesOf } from '../core/coverage';
import { ledColumns } from '../core/led';
import { surfaceLocal, surfaceWorld } from '../core/surface';
import { Measure, Overlap, fmtLen } from '../core/measure';
import { resolveOptics, worldRay } from '../core/optics';
import { warpMaps } from '../core/warp';
import type { MeshData } from '../core/mesh';
import { buildProjectorModel, ProjectorMesh } from './projectorModel';
import { renderAlignGrid, renderPattern } from './pattern';
import { LedAnimator } from './ledPattern';

export type ViewMode = 'persp' | 'plan' | 'front' | 'side';
export type MapMode = 'cor' | 'lux' | 'luz' | 'foco';
export type LightContent = 'pattern' | 'grid' | 'white' | 'color' | 'media';

/** Fonte do conteúdo do show (canvases por superfície). */
export interface MediaSource { tick(now: number, surfaces: SurfaceItem[]): boolean; canvasFor(s: SurfaceItem): HTMLCanvasElement }
export type MeasureMode = 'off' | 'ruler' | 'point';
export type Units = 'm' | 'cm' | 'mm';
export type Quality = 'low' | 'med' | 'high';

export interface MeasureState {
  list: Measure[];
  overlaps: Overlap[];
  /** Mostrar/esconder todas as medidas. */
  visible: boolean;
  /** Cotas de overlap (no modo Luz ou com um projetor selecionado). */
  showOverlaps: boolean;
  units: Units;
  /** Só os overlaps deste projetor (null = todos). */
  focus: string | null;
}

/** Ponto escolhido na cena (régua e medir ponto). */
export interface PickPoint { p: Vec3; n: Vec3 | null; itemId: string | null }

export interface LightOptions {
  content: LightContent;
  /** Multiplicador da exposição (1 = automático). */
  exposure: number;
  /** Blend suave nas zonas partilhadas. */
  blend: boolean;
}

export interface ViewportEvents {
  onSelect(id: string | null): void;
  /** O gizmo moveu/rodou um elemento. `done` = largou o rato. */
  onTransform(id: string, pos: Vec3, rot: Vec3, done: boolean): void;
  /** Régua: segundo ponto escolhido. */
  onMeasure?(a: Vec3, b: Vec3): void;
  /** Medir ponto: ponto clicado. */
  onPoint?(pt: PickPoint): void;
  onDeleteMeasure?(id: string): void;
  /** A placa gráfica perdeu (true) ou recuperou (false) o contexto WebGL. */
  onContextLost?(lost: boolean): void;
  /** Texto da etiqueta ao passar o rato por um objeto (null = sem etiqueta). */
  onHoverInfo?(id: string): string | null;
}

const BASE: [number, number, number] = [44, 49, 58];
const RAMP: [number, [number, number, number]][] = [
  [0, [16, 22, 56]], [0.25, [31, 79, 216]], [0.5, [25, 195, 125]], [0.75, [255, 210, 61]], [1, [255, 77, 61]],
];
export const RAMP_CSS = `linear-gradient(90deg, ${RAMP.map(([t, c]) => `rgb(${c.join(',')}) ${t * 100}%`).join(', ')})`;

// Foco: verde (nítido) → amarelo (1 px) → vermelho (≥ 2 px de desfoque).
const FOCUS: [number, [number, number, number]][] = [[0, [40, 190, 90]], [0.25, [120, 210, 80]], [0.5, [255, 210, 61]], [1, [235, 60, 50]]];
export const FOCUS_CSS = `linear-gradient(90deg, ${FOCUS.map(([t, c]) => `rgb(${c.join(',')}) ${t * 100}%`).join(', ')})`;

function ramp(t: number, R = RAMP): [number, number, number] {
  const x = Math.min(1, Math.max(0, t));
  for (let i = 1; i < R.length; i++) {
    if (x <= R[i][0]) {
      const [t0, a] = R[i - 1], [t1, b] = R[i], k = (x - t0) / (t1 - t0);
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    }
  }
  return R[R.length - 1][1];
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
      if (mat.userData.shared) continue;
      (mat as THREE.MeshBasicMaterial).map?.dispose?.();
      mat.dispose?.();
    }
  });
}

/** Identificador estável de uma malha, para não serializar os vértices em cada atualização. */
const meshIds = new WeakMap<MeshData, number>();
let meshSeq = 0;
const meshId = (m: MeshData | undefined) => {
  if (!m) return 0;
  let id = meshIds.get(m);
  if (!id) { id = ++meshSeq; meshIds.set(m, id); }
  return id;
};

// ── Luz projetada ─────────────────────────────────────────────────────────
const MAXP = 16;
const DEPTH_W = 768, DEPTH_H = 480, PAT_W = 1024, PAT_H = 640;
const NEAR = 0.05, FAR = 400;
/** Camada dos objetos que fazem sombra à luz dos projetores. */
const OCCLUDER = 1;

const LIGHT_VERT = /* glsl */ `
  varying vec3 vW; varying vec3 vN; varying vec2 vUv;
  void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w; }`;

const LIGHT_FRAG = /* glsl */ `
  precision highp sampler2DArray;
  varying vec3 vW; varying vec3 vN; varying vec2 vUv;
  uniform sampler2D uMedia; uniform float uHasMedia; uniform float uAmb;
  uniform int uCount; uniform int uContent; uniform float uRef; uniform float uBlend; uniform float uTwoSided; uniform float uGain;
  uniform int uMode; uniform float uMax;
  uniform mat4 uPV[${MAXP}]; uniform vec3 uPos[${MAXP}]; uniform vec4 uPrm[${MAXP}]; uniform mat3 uH[${MAXP}]; uniform vec3 uCol[${MAXP}];
  uniform sampler2D uDepth; uniform vec2 uAtlas; uniform sampler2DArray uPat;
  vec3 srgb(float r, float g, float b){ return pow(vec3(r, g, b) / 255.0, vec3(2.2)); }
  vec3 ramp(float t){ t = clamp(t, 0.0, 1.0);
    vec3 c0 = srgb(16.,22.,56.), c1 = srgb(31.,79.,216.), c2 = srgb(25.,195.,125.), c3 = srgb(255.,210.,61.), c4 = srgb(255.,77.,61.);
    return t < 0.25 ? mix(c0, c1, t / 0.25) : t < 0.5 ? mix(c1, c2, (t - 0.25) / 0.25) : t < 0.75 ? mix(c2, c3, (t - 0.5) / 0.25) : mix(c3, c4, (t - 0.75) / 0.25); }
  void main(){
    vec3 N = normalize(vN);
    vec3 acc = vec3(0.0); float wsum = 0.0; vec3 sum = vec3(0.0); float n = 0.0; float luxT = 0.0; vec3 csum = vec3(0.0);
    for (int i = 0; i < ${MAXP}; i++) {
      if (i >= uCount) break;
      if (uPrm[i].w < 0.5) continue;
      vec4 cp = uPV[i] * vec4(vW, 1.0);
      if (cp.w <= 0.0) continue;
      vec2 ndc = cp.xy / cp.w;
      if (abs(ndc.x) > 1.0 || abs(ndc.y) > 1.0) continue;
      vec2 uv = ndc * 0.5 + 0.5;
      vec3 hq = uH[i] * vec3(uv, 1.0);
      if (hq.z <= 0.0) continue;
      vec2 cu = hq.xy / hq.z;
      if (cu.x < 0.0 || cu.x > 1.0 || cu.y < 0.0 || cu.y > 1.0) continue;
      vec3 toP = uPos[i] - vW; float d = length(toP);
      float cosT = dot(N, toP / d);
      if (cosT < 0.0) { if (uTwoSided > 0.5) cosT = -cosT; else continue; }
      // Atlas de profundidade: um bloco por projetor; guarda 1/(1+d) (0 = nada à frente).
      vec2 tile = vec2(mod(float(i), uAtlas.x), floor(float(i) / uAtlas.x));
      float enc = texture(uDepth, (tile + clamp(uv, 0.001, 0.999)) / uAtlas).r;
      float stored = enc > 0.0 ? 1.0 / enc - 1.0 : 1e9;
      if (d > stored + 0.03 + 0.004 * d) continue;
      float z = cp.w; float cosA = z / d;
      float lux = uPrm[i].z / (uPrm[i].x * uPrm[i].y * z * z) * cosT / cosA;
      vec3 c = uContent == 0 ? texture(uPat, vec3(cu, float(i))).rgb : uContent == 1 ? vec3(1.0) : uContent == 3 ? (uHasMedia > 0.5 ? texture(uMedia, vUv).rgb : vec3(0.0)) : uCol[i];
      vec3 e = c * lux;
      vec2 m = min(cu, 1.0 - cu) * 2.0; float w = pow(max(min(m.x, m.y), 1e-4), 1.5);
      acc += e * w; wsum += w; sum += e; n += 1.0; luxT += lux; csum += pow(uCol[i], vec3(1.0));
    }
    if (uMode == 1 || uMode == 2) {
      // Cobertura e Lux calculados por píxel (modelos importados), com as mesmas cores da análise.
      vec3 shade = vec3(0.55 + 0.45 * abs(dot(N, normalize(vec3(0.35, 0.8, 0.45)))));
      vec3 o2 = srgb(44., 49., 58.);
      if (n > 0.5) o2 = uMode == 2 ? ramp(luxT / uMax) : (n > 1.5 ? min(csum / n + vec3(0.06), vec3(1.0)) : csum * 0.6);
      gl_FragColor = vec4(o2 * shade, 1.0);
      #include <colorspace_fragment>
      return;
    }
    vec3 L = n < 0.5 ? vec3(0.0) : (uBlend > 0.5 ? acc / wsum : sum);
    vec3 base = vec3(0.035, 0.038, 0.045) * (0.6 + 0.4 * abs(N.y));
    // Luz ambiente (noite / penumbra / dia): ilumina a tela de branco e tira contraste à projeção.
    vec3 o = base + (1.0 - exp(-(L + vec3(uAmb)) * uGain / uRef * 1.6));
    gl_FragColor = vec4(o, 1.0);
    #include <colorspace_fragment>
  }`;

const DEPTH_MAT = new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  uniforms: { uEye: { value: new THREE.Vector3() } },
  vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
  fragmentShader: 'uniform vec3 uEye; varying vec3 vW; void main(){ gl_FragColor = vec4(1.0 / (1.0 + length(vW - uEye)), 0.0, 0.0, 1.0); }',
});

const BEAM_FRAG = /* glsl */ `
  uniform vec3 uC; uniform float uK; varying float vt; varying float vd;
  void main(){ float f = uK * (0.30 / (1.0 + pow(vd / 4.0, 2.0)) + 0.015) * (1.0 - 0.6 * vt);
    gl_FragColor = vec4(uC * f, 1.0); }`;
const BEAM_VERT = /* glsl */ `
  attribute float t; uniform vec3 uO; varying float vt; varying float vd;
  void main(){ vt = t; vec4 w = modelMatrix * vec4(position, 1.0); vd = length(w.xyz - uO); gl_Position = projectionMatrix * viewMatrix * w; }`;

interface ProjRT { cam: THREE.PerspectiveCamera; sig: string }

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
  private beams = new THREE.Group();
  private labels: HTMLDivElement;
  private labelEls = new Map<string, HTMLDivElement>();
  private selected: string | null = null;
  private mode: ViewMode = 'persp';
  private gizmoBusy = false;
  private framed = false;
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private grid: THREE.GridHelper;

  private mapMode: MapMode = 'cor';
  private light: LightOptions = { content: 'pattern', exposure: 1, blend: true };
  private showFrustum = true;
  private showBeam = true;
  private lightMat: THREE.ShaderMaterial;
  private depthRT: THREE.WebGLRenderTarget | null = null;
  private atlas: [number, number] = [1, 1];
  private patTex: THREE.DataArrayTexture | null = null;
  private patSig: string[] = [];
  private projRT = new Map<string, ProjRT>();
  private lightDirty = true;
  private last: { project: Project; analysis: Analysis } | null = null;
  private patTime = 0;
  private patTimer = 0;
  private depthW = DEPTH_W;
  private depthH = DEPTH_H;
  private beamGain = 1;
  private fpsLimit = 0;
  private lastFrame = 0;
  private frames: number[] = [];
  private lost = false;

  // Medidas
  private measureMode: MeasureMode = 'off';
  private measureA: THREE.Vector3 | null = null;
  private measureGroup = new THREE.Group();
  private preview = new THREE.Group();
  private mLabels: { el: HTMLDivElement; p: THREE.Vector3 }[] = [];
  private pvLabel: HTMLDivElement;
  private pointMark = new THREE.Group();
  private measures: MeasureState = { list: [], overlaps: [], visible: true, showOverlaps: false, units: 'm', focus: null };

  constructor(private host: HTMLElement, private cat: Catalog, private events: ViewportEvents) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setClearColor(0x14171c);
    host.appendChild(this.renderer.domElement);
    this.labels = document.createElement('div');
    this.labels.className = 'labels';
    host.appendChild(this.labels);
    this.pvLabel = document.createElement('div');
    this.pvLabel.className = 'mlabel preview';
    this.pvLabel.style.display = 'none';
    this.labels.appendChild(this.pvLabel);
    // A placa gráfica pode reiniciar (driver, outra aplicação a mudar de GPU…): recupera em vez de ficar preto.
    const cv = this.renderer.domElement;
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; this.events.onContextLost?.(true); });
    cv.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      this.depthRT = null;
      this.patTex = null;
      this.patSig = [];
      for (const h of this.handles.values()) h.userData.sig = undefined;
      if (this.last) this.sync(this.last.project, this.last.analysis, this.selected, this.mapMode);
      this.lightDirty = true;
      this.events.onContextLost?.(false);
    });

    this.grid = new THREE.GridHelper(80, 80, 0x3a4250, 0x232830);
    this.scene.add(this.grid, new THREE.AxesHelper(1.5), this.overlay, this.beams, this.measureGroup, this.preview, this.pointMark);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x30343c, 1.6);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.4);
    this.sun.position.set(6, 12, 8);
    this.scene.add(this.sun);

    const U: Record<string, THREE.IUniform> = {
      uCount: { value: 0 }, uContent: { value: 0 }, uRef: { value: 300 }, uBlend: { value: 1 }, uTwoSided: { value: 0 }, uGain: { value: 1 },
      uMode: { value: 0 }, uMax: { value: 300 },
      uPV: { value: [...Array(MAXP)].map(() => new THREE.Matrix4()) },
      uPos: { value: [...Array(MAXP)].map(() => new THREE.Vector3()) },
      uPrm: { value: [...Array(MAXP)].map(() => new THREE.Vector4()) },
      uH: { value: [...Array(MAXP)].map(() => new THREE.Matrix3()) },
      uCol: { value: [...Array(MAXP)].map(() => new THREE.Color()) },
      uDepth: { value: null }, uAtlas: { value: new THREE.Vector2(1, 1) }, uPat: { value: null },
      uMedia: { value: null }, uHasMedia: { value: 0 }, uAmb: { value: 0 },
    };
    this.lightMat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: LIGHT_VERT, fragmentShader: LIGHT_FRAG, side: THREE.DoubleSide });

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
    const loop = (t: number) => {
      requestAnimationFrame(loop);
      if (this.lost) return;
      if (this.fpsLimit && t - this.lastFrame < 1000 / this.fpsLimit - 2) return;
      this.lastFrame = t;
      this.frames.push(t);
      while (this.frames.length && this.frames[0] < t - 1000) this.frames.shift();
      this.orbit.update();
      this.animateLed(t);
      if (this.lightDirty && (this.mapMode === 'luz' || this.hasMesh())) this.updateLight();
      this.tickMedia(t);
      this.hoverBox?.update();
      this.renderer.render(this.scene, this.camera);
      this.updateLabels();
      this.afterRender?.();
    };
    requestAnimationFrame(loop);
  }

  // ── Conteúdo do show, ambiente e captura de vídeo ─────────────────────
  private media: MediaSource | null = null;
  private mediaTex = new Map<string, THREE.CanvasTexture>();
  private ambLux = 0;
  /** Chamado depois de cada frame desenhado (gravação de vídeo). */
  afterRender: (() => void) | null = null;

  setMediaSource(src: MediaSource | null): void { this.media = src; }

  /** Luz ambiente na superfície (lux) para o modo Luz; muda também o fundo da cena. */
  setAmbient(lux: number): void {
    this.ambLux = Math.max(0, lux);
    this.lightMat.uniforms.uAmb.value = this.ambLux;
  }

  private tickMedia(t: number): void {
    if (!this.media || !this.last || this.mapMode !== 'luz' || this.light.content !== 'media') return;
    const surfaces = this.last.project.items.filter((i): i is SurfaceItem => i.type === 'surface');
    const changed = this.media.tick(t, surfaces);
    for (const s of surfaces) {
      const h = this.handles.get(s.id);
      const mat = (h?.userData.surf as THREE.Mesh | undefined)?.material as THREE.ShaderMaterial | undefined;
      if (!mat?.uniforms?.uMedia) continue;
      const c = this.media.canvasFor(s);
      let tex = this.mediaTex.get(s.id);
      if (tex && (tex.image !== c || tex.userData.w !== c.width || tex.userData.h !== c.height)) { tex.dispose(); tex = undefined; }
      if (!tex) {
        tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.LinearFilter;
        tex.generateMipmaps = false;
        tex.userData = { w: c.width, h: c.height };
        this.mediaTex.set(s.id, tex);
      }
      if (mat.uniforms.uMedia.value !== tex) { mat.uniforms.uMedia.value = tex; mat.uniforms.uHasMedia.value = 1; }
      if (changed) tex.needsUpdate = true;
    }
  }

  /**
   * Prepara a gravação: o canvas do 3D passa a desenhar a w×h (o ecrã mostra-o esticado) até `end()`.
   * Devolve o canvas a capturar.
   */
  beginCapture(w: number, h: number): { canvas: HTMLCanvasElement; end(): void } {
    const ratio = this.renderer.getPixelRatio();
    // A órbita automática mexe na câmara: no fim volta a onde estava.
    const camPos = this.camera.position.clone(), camQ = this.camera.quaternion.clone(), target = this.orbit.target.clone();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.persp.aspect = w / h;
    this.persp.updateProjectionMatrix();
    const half = (this.ortho.top - this.ortho.bottom) / 2;
    this.ortho.left = -half * (w / h); this.ortho.right = half * (w / h);
    this.ortho.updateProjectionMatrix();
    return {
      canvas: this.renderer.domElement,
      end: () => {
        this.renderer.setPixelRatio(ratio);
        this.resize();
        this.camera.position.copy(camPos); this.camera.quaternion.copy(camQ); this.orbit.target.copy(target); this.orbit.update();
      },
    };
  }

  /** Roda a câmara à volta do ponto de órbita (graus, eixo vertical). */
  orbitBy(deg: number): void {
    const tg = this.orbit.target, p = this.camera.position.clone().sub(tg);
    p.applyAxisAngle(new THREE.Vector3(0, 1, 0), deg * DEG);
    this.camera.position.copy(tg).add(p);
    this.camera.lookAt(tg);
  }

  private lastLedFrame = 0;
  /** Paredes LED com sinais dinâmicos: redesenha a textura (no máximo 30 vezes por segundo). */
  private animateLed(t: number): void {
    if (t - this.lastLedFrame < 33) return;
    this.lastLedFrame = t;
    for (const h of this.handles.values()) {
      const a = h.userData.ledAnim as { paint(): void; tex: THREE.Texture } | undefined;
      if (a) { a.paint(); a.tex.needsUpdate = true; }
    }
  }

  private hasMesh(): boolean {
    for (const h of this.handles.values()) if (h.userData.isMesh) return true;
    return false;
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
    dom.addEventListener('pointermove', (e) => {
      if (this.measureMode === 'ruler' && this.measureA) this.rulerPreview(e);
      this.hover(e);
    });
    dom.addEventListener('pointerleave', () => this.setHover(null));
    dom.addEventListener('pointerup', (e) => {
      if (!down || this.gizmoBusy || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      if (this.measureMode !== 'off') return this.measureClick(e);
      const rect = dom.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, this.camera);
      const hit = ray.intersectObjects([...this.handles.values()].filter((g) => g.visible), true).find((h) => (h.object as THREE.Mesh).isMesh);
      let o: THREE.Object3D | null = hit?.object ?? null;
      while (o && !o.userData.id) o = o.parent;
      this.events.onSelect(o ? o.userData.id : null);
    });
  }

  // ── Destaque ao passar o rato ──────────────────────────────────────────
  private hoverId: string | null = null;
  private hoverBox: THREE.BoxHelper | null = null;
  private hoverTip: HTMLDivElement | null = null;
  private hoverAt = 0;

  private hover(e: PointerEvent): void {
    if (e.buttons || this.gizmo.dragging || this.measureMode !== 'off') return this.setHover(null);
    const now = performance.now();
    if (now - this.hoverAt < 40) { this.moveTip(e); return; }
    this.hoverAt = now;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hit = ray.intersectObjects([...this.handles.values()].filter((g) => g.visible), true).find((x) => (x.object as THREE.Mesh).isMesh);
    let o: THREE.Object3D | null = hit?.object ?? null;
    while (o && !o.userData.id) o = o.parent;
    this.setHover(o ? (o.userData.id as string) : null);
    this.moveTip(e);
  }

  private setHover(id: string | null): void {
    if (id === this.hoverId) return;
    this.hoverId = id;
    if (this.hoverBox) { this.scene.remove(this.hoverBox); this.hoverBox.geometry.dispose(); this.hoverBox = null; }
    const g = id ? this.handles.get(id) : undefined;
    const text = id ? this.events.onHoverInfo?.(id) ?? null : null;
    if (g && id !== this.selected) {
      this.hoverBox = new THREE.BoxHelper(g, 0x7fd1ff);
      (this.hoverBox.material as THREE.LineBasicMaterial).depthTest = false;
      this.hoverBox.renderOrder = 10;
      this.scene.add(this.hoverBox);
    }
    if (!this.hoverTip) { this.hoverTip = document.createElement('div'); this.hoverTip.className = 'hovertip'; this.labels.appendChild(this.hoverTip); }
    this.hoverTip.style.display = g && text ? '' : 'none';
    if (text) this.hoverTip.textContent = text;
    this.renderer.domElement.style.cursor = g ? 'pointer' : '';
  }

  private moveTip(e: PointerEvent): void {
    if (!this.hoverTip || this.hoverTip.style.display === 'none') return;
    const r = this.host.getBoundingClientRect();
    const x = e.clientX - r.left + 14, y = e.clientY - r.top + 16;
    this.hoverTip.style.transform = `translate(${Math.min(x, r.width - this.hoverTip.offsetWidth - 6)}px, ${Math.min(y, r.height - this.hoverTip.offsetHeight - 6)}px)`;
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

  /** Cone (linhas do frustum) e feixe de luz visíveis. */
  setCone(frustum: boolean, beam: boolean): void {
    this.showFrustum = frustum;
    this.showBeam = beam;
    if (this.last) this.rebuildOverlay(this.last.project, this.last.analysis);
  }

  setLight(opt: Partial<LightOptions>): void {
    this.light = { ...this.light, ...opt };
    this.lightDirty = true;
  }

  // ── Definições de desempenho ────────────────────────────────────────────
  setQuality(q: Quality): void {
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(q === 'low' ? Math.min(1, dpr) * 0.75 : q === 'med' ? Math.min(1.5, dpr) : Math.min(2, dpr));
    this.resize();
  }
  setFpsLimit(fps: number): void { this.fpsLimit = fps > 0 ? fps : 0; }
  setBeamGain(k: number): void {
    this.beamGain = Math.max(0, k);
    if (this.last) this.rebuildOverlay(this.last.project, this.last.analysis);
  }
  /** Resolução de cada bloco do mapa de sombras (largura; a altura é 5/8). */
  setShadowRes(w: number): void {
    this.depthW = Math.max(256, Math.min(4096, Math.round(w)));
    this.depthH = Math.round((this.depthW * 5) / 8);
    this.depthRT?.dispose();
    this.depthRT = null;
    this.lightDirty = true;
  }
  fps(): number { return this.frames.length; }
  gpuName(): string {
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  }
  maxProjectors(): number { return MAXP; }

  // ── Régua e medir ponto ─────────────────────────────────────────────────
  setMeasureMode(m: MeasureMode): void {
    this.measureMode = m;
    this.measureA = null;
    this.clearPreview();
    this.renderer.domElement.style.cursor = m === 'off' ? '' : 'crosshair';
    if (m !== 'point') this.setPointMark(null);
  }
  /** Cancela o primeiro ponto da régua. Devolve true se havia um. */
  cancelRuler(): boolean {
    const had = !!this.measureA;
    this.measureA = null;
    this.clearPreview();
    return had;
  }

  private clearPreview(): void {
    for (const c of [...this.preview.children]) { this.preview.remove(c); disposeTree(c); }
    this.pvLabel.style.display = 'none';
  }

  private ndc(e: PointerEvent): THREE.Vector2 {
    const rect = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  }

  /** Pontos a que a régua «cola»: lentes, cantos das telas e pontas das medidas. */
  private snapPoints(): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    for (const it of this.last?.project.items ?? []) {
      if (it.type === 'projector') out.push(new THREE.Vector3(...it.pos));
      else if (it.type === 'surface' && it.shape === 'plane')
        for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0.5]]) out.push(new THREE.Vector3(...surfaceWorld(it, u, v).p));
    }
    for (const m of this.measures.list) out.push(new THREE.Vector3(...m.a), new THREE.Vector3(...m.b));
    return out;
  }

  private pick(e: PointerEvent): PickPoint | null {
    const ndc = this.ndc(e);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    const A = this.measureA;
    if (A && (e.shiftKey || e.ctrlKey)) {
      // Shift = na horizontal (mesma altura); Ctrl = na vertical (mesmo X e Z).
      if (e.shiftKey) {
        const p = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -A.y), new THREE.Vector3());
        return p ? { p: [p.x, p.y, p.z], n: null, itemId: null } : null;
      }
      const P = new THREE.Vector3();
      ray.ray.distanceSqToSegment(new THREE.Vector3(A.x, -1000, A.z), new THREE.Vector3(A.x, 1000, A.z), undefined, P);
      return { p: [P.x, P.y, P.z], n: null, itemId: null };
    }
    let best: THREE.Vector3 | null = null, bd = 14;
    for (const s of this.snapPoints()) {
      const q = s.clone().project(this.camera);
      if (q.z < -1 || q.z > 1) continue;
      const d = Math.hypot(((q.x - ndc.x) / 2) * rect.width, ((q.y - ndc.y) / 2) * rect.height);
      if (d < bd) { bd = d; best = s; }
    }
    if (best && this.measureMode === 'ruler') return { p: [best.x, best.y, best.z], n: null, itemId: null };
    const hit = ray.intersectObjects([...this.handles.values()], true).find((h) => (h.object as THREE.Mesh).isMesh);
    if (hit) {
      let o: THREE.Object3D | null = hit.object;
      while (o && !o.userData.id) o = o.parent;
      const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : null;
      if (n && n.dot(ray.ray.direction) > 0) n.negate();
      return { p: [hit.point.x, hit.point.y, hit.point.z], n: n ? [n.x, n.y, n.z] : null, itemId: o?.userData.id ?? null };
    }
    const floor = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    return floor ? { p: [floor.x, 0, floor.z], n: [0, 1, 0], itemId: null } : null;
  }

  private measureClick(e: PointerEvent): void {
    const pt = this.pick(e);
    if (!pt) return;
    if (this.measureMode === 'point') { this.setPointMark(pt.p); this.events.onPoint?.(pt); return; }
    const p = new THREE.Vector3(...pt.p);
    if (!this.measureA) { this.measureA = p; this.rulerPreview(e); return; }
    const a = this.measureA;
    this.measureA = null;
    this.clearPreview();
    if (a.distanceTo(p) > 1e-4) this.events.onMeasure?.([a.x, a.y, a.z], pt.p);
  }

  private rulerPreview(e: PointerEvent): void {
    const a = this.measureA;
    const pt = a && this.pick(e);
    for (const c of [...this.preview.children]) { this.preview.remove(c); disposeTree(c); }
    if (!a || !pt) return;
    const b = new THREE.Vector3(...pt.p);
    this.preview.add(this.segment(a, b, 0xffffff, 0.9), this.dot(a, 0xffffff), this.dot(b, 0xffffff));
    this.pvLabel.textContent = this.lenText(a, b);
    this.pvLabel.style.display = '';
    this.pvLabel.dataset.x = String((a.x + b.x) / 2);
    this.pvLabel.dataset.y = String((a.y + b.y) / 2);
    this.pvLabel.dataset.z = String((a.z + b.z) / 2);
  }

  private lenText(a: THREE.Vector3, b: THREE.Vector3): string {
    const u = this.measures.units, d = a.distanceTo(b);
    const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y), dz = Math.abs(b.z - a.z);
    const parts = [dx, dy, dz].map((x, i) => (x > 0.005 ? `${'XYZ'[i]} ${fmtLen(x, u)}` : '')).filter(Boolean);
    return parts.length > 1 ? `${fmtLen(d, u)}  (${parts.join(' · ')})` : fmtLen(d, u);
  }

  private segment(a: THREE.Vector3, b: THREE.Vector3, color: number, opacity = 1): THREE.Line {
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: false }));
    l.renderOrder = 20;
    return l;
  }
  private dot(p: THREE.Vector3, color: number): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), new THREE.MeshBasicMaterial({ color, depthTest: false }));
    m.position.copy(p);
    m.renderOrder = 21;
    return m;
  }

  setPointMark(p: Vec3 | null): void {
    for (const c of [...this.pointMark.children]) { this.pointMark.remove(c); disposeTree(c); }
    if (!p) return;
    const c = new THREE.Vector3(...p), k = 0.35;
    for (const d of [new THREE.Vector3(k, 0, 0), new THREE.Vector3(0, k, 0), new THREE.Vector3(0, 0, k)])
      this.pointMark.add(this.segment(c.clone().sub(d), c.clone().add(d), 0x5af0d0));
    this.pointMark.add(this.dot(c, 0x5af0d0));
  }

  /** Medidas da régua e cotas de overlap. `focus` = só os overlaps deste projetor. */
  setMeasures(opt: Partial<MeasureState>): void {
    this.measures = { ...this.measures, ...opt };
    for (const c of [...this.measureGroup.children]) { this.measureGroup.remove(c); disposeTree(c); }
    for (const l of this.mLabels) l.el.remove();
    this.mLabels = [];
    const { list, overlaps, visible, focus, showOverlaps } = this.measures;
    this.measureGroup.visible = visible;
    if (!visible) return;
    const label = (p: THREE.Vector3, cls: string) => {
      const el = document.createElement('div');
      el.className = `mlabel ${cls}`;
      this.labels.appendChild(el);
      this.mLabels.push({ el, p });
      return el;
    };
    for (const m of list) {
      const a = new THREE.Vector3(...m.a), b = new THREE.Vector3(...m.b);
      this.measureGroup.add(this.segment(a, b, 0xffd23d), this.dot(a, 0xffd23d), this.dot(b, 0xffd23d));
      const el = label(a.clone().add(b).multiplyScalar(0.5), 'ruler');
      el.append(document.createTextNode(this.lenText(a, b)));
      const x = document.createElement('button');
      x.textContent = '×';
      x.title = 'Apagar medida';
      x.onclick = () => this.events.onDeleteMeasure?.(m.id);
      el.append(x);
    }
    if (!showOverlaps) return;
    for (const o of overlaps) {
      if (focus && o.a !== focus && o.b !== focus) continue;
      const k = o.dir === 'H' ? 0 : 1, span = o.dir === 'H' ? o.spanH : o.spanV;
      const pxa = o.pxA[k], pxb = o.pxB[k];
      let mid = new THREE.Vector3(...o.center);
      if (span) {
        const a = new THREE.Vector3(...span[0]), b = new THREE.Vector3(...span[1]);
        this.measureGroup.add(this.segment(a, b, 0xff8a3d), this.dot(a, 0xff8a3d), this.dot(b, 0xff8a3d));
        mid = a.clone().add(b).multiplyScalar(0.5);
      }
      const el = label(mid, 'overlap');
      const t = document.createElement('b');
      t.textContent = `${o.aName} ↔ ${o.bName}`;
      el.append(t, document.createElement('br'), document.createTextNode(`${pxa === pxb ? pxa : `${pxa} / ${pxb}`} px · ${fmtLen(o.m[k], this.measures.units)}`));
    }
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
    this.last = { project, analysis };
    const modeChanged = this.mapMode !== mapMode;
    this.mapMode = mapMode;
    const dark = mapMode === 'luz';
    // No modo Luz o fundo e a luz da sala seguem o ambiente (noite escuro, dia claro).
    const amb = dark ? Math.min(1, Math.log10(1 + this.ambLux) / 3.2) : 0;
    this.renderer.setClearColor(dark ? new THREE.Color(0x07080a).lerp(new THREE.Color(0x9aa3ad), amb) : new THREE.Color(0x14171c));
    this.hemi.intensity = dark ? 0.35 + 1.4 * amb : 1.6;
    this.sun.intensity = dark ? 0.25 : 1.4;
    (this.grid.material as THREE.Material).opacity = dark ? 0.35 : 1;
    (this.grid.material as THREE.Material).transparent = dark;

    const alive = new Set(project.items.map((i) => i.id));
    for (const [id, h] of this.handles) {
      if (alive.has(id)) continue;
      if (this.gizmo.object === h) this.gizmo.detach();
      this.scene.remove(h);
      disposeTree(h);
      this.handles.delete(id);
      this.labelEls.get(id)?.remove();
      this.labelEls.delete(id);
      this.projRT.delete(id);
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
      const { pos: _p, rot: _r, name: _n, wiring: _w, mesh: _m, color: _c, on: _o, warp: _wp, orient: _or, hidden: _hd, locked: _lk, ...shape } = item as Item & Record<string, unknown>;
      // O pixel map da parede LED mostra o nome e pode mostrar as portas da cablagem.
      // A estrutura suspensa numa truss depende da altura dessa truss.
      const tr = item.type === 'ledwall' && item.rig?.truss ? project.items.find((i) => i.id === item.rig!.truss) : undefined;
      const led = item.type === 'ledwall' ? [item.name, item.wiring, project.settings.mainsVoltage, tr ? [tr.pos, (tr as TrussItem).model] : 0] : 0;
      const sig = JSON.stringify({ ...shape, mesh: item.type === 'surface' ? meshId(item.mesh) : 0, led });
      if (h.userData.sig !== sig) {
        for (const c of [...h.children]) { h.remove(c); disposeTree(c); }
        if (item.type === 'surface') this.buildSurface(h, item);
        else if (item.type === 'projector') this.buildProjector(h, item);
        else if (item.type === 'truss') this.buildTruss(h, item);
        else { this.buildLedWall(h, item, project.settings); this.buildRig(h, item, project); }
        h.userData.sig = sig;
        h.userData.mode = undefined;
      }
      if (item.type === 'projector') (h.userData.model as ProjectorMesh | undefined)?.setState(item.color, item.on);
      if (item.type === 'surface') {
        if (h.userData.mode !== mapMode || modeChanged) this.applySurfaceMode(h, item);
        const map = analysis.surfaces.find((s) => s.id === item.id)?.map;
        if (h.userData.isMesh) {
          const u = ((h.userData.surf as THREE.Mesh).material as THREE.ShaderMaterial).uniforms;
          if (u?.uMax) { u.uMax.value = luxScale; u.uGain.value = item.gain; }
        } else if (map && mapMode !== 'luz') this.paint(h, map, mapMode, colors, luxScale);
      }
      h.visible = !item.hidden;
      const el = this.labelEls.get(item.id)!;
      el.textContent = item.locked ? `🔒 ${item.name}` : item.name;
      el.classList.toggle('sel', item.id === selected);
      el.style.borderColor = item.type === 'projector' ? item.color : '';
    }

    const selItem = project.items.find((i) => i.id === selected);
    const sel = selected && !selItem?.locked && !selItem?.hidden ? this.handles.get(selected) : undefined;
    if (sel && this.gizmo.object !== sel) this.gizmo.attach(sel);
    if (!sel && this.gizmo.object) this.gizmo.detach();

    this.rebuildOverlay(project, analysis);
    this.lightDirty = true;
    if (!this.framed && project.items.length) { this.framed = true; this.setView(this.mode); }
  }

  frame(): void { this.setView(this.mode); }

  /** Canvas do 3D (para espelhar noutra janela). */
  get canvas(): HTMLCanvasElement { return this.renderer.domElement; }

  /**
   * Eixos do ecrã para mover com as setas: «direita» e «fundo» (afastar da câmara) no plano do chão e «cima».
   * Na planta, cima/baixo do ecrã é o fundo/frente da sala e a altura passa para Page Up/Down.
   */
  screenAxes(): { right: Vec3; up: Vec3; depth: Vec3; plan: boolean } {
    const q = this.camera.quaternion;
    const flat = (v: THREE.Vector3): Vec3 => {
      v.y = 0;
      if (v.lengthSq() < 1e-8) return [0, 0, 0];
      v.normalize();
      // Encosta ao eixo mais próximo quando quase alinhado (vistas de frente/lado).
      if (Math.abs(v.x) > 0.97) return [Math.sign(v.x), 0, 0];
      if (Math.abs(v.z) > 0.97) return [0, 0, Math.sign(v.z)];
      return [v.x, 0, v.z];
    };
    const right = flat(new THREE.Vector3(1, 0, 0).applyQuaternion(q));
    const fwd = flat(new THREE.Vector3(0, 0, -1).applyQuaternion(q));
    if (this.mode === 'plan') return { right, up: flat(new THREE.Vector3(0, 1, 0).applyQuaternion(q)), depth: [0, 1, 0], plan: true };
    return { right, up: [0, 1, 0], depth: fwd, plan: false };
  }

  /** Centra a câmara num objeto (sem mudar a direção). */
  focusOn(id: string): void {
    const h = this.handles.get(id);
    if (!h) return;
    const box = new THREE.Box3().expandByObject(h), c = box.getCenter(new THREE.Vector3());
    const r = Math.max(1.5, box.getSize(new THREE.Vector3()).length() / 2);
    const dir = this.camera.position.clone().sub(this.orbit.target).normalize();
    this.orbit.target.copy(c);
    if (this.camera === this.persp) this.persp.position.copy(c).addScaledVector(dir, r * 2.4);
    else { this.ortho.position.copy(c).addScaledVector(dir, 500); this.ortho.zoom = Math.max(0.2, (this.ortho.top - this.ortho.bottom) / (r * 3)); this.ortho.updateProjectionMatrix(); }
    this.camera.lookAt(c);
    this.orbit.update();
  }

  // ── Superfícies ─────────────────────────────────────────────────────────
  private buildSurface(h: THREE.Group, s: SurfaceItem): void {
    if (s.shape === 'mesh') return this.buildMesh(h, s);
    const nu = s.shape === 'plane' ? 1 : 64, nv = s.shape === 'dome' ? 24 : s.shape === 'plane' ? 1 : 1;
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const { p, n } = surfaceLocal(s, i / nu, j / nv);
        pos.push(p[0], p[1], p[2]);
        nor.push(n[0], n[1], n[2]);
        uv.push(i / nu, j / nv);
      }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
        idx.push(a, b, d, a, d, c);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const canvas = document.createElement('canvas');
    canvas.width = 96; canvas.height = 54;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    mesh.layers.enable(OCCLUDER);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), new THREE.LineBasicMaterial({ color: 0x8a94a6 }));
    h.add(mesh, edges);
    Object.assign(h.userData, { canvas, tex, surf: mesh, basic: mesh.material, edges });
  }

  /** Modelo importado: triângulos soltos (normal da face) para pintar cada um com a sua cor. */
  private buildMesh(h: THREE.Group, s: SurfaceItem): void {
    const m = s.mesh;
    if (!m) return;
    const nt = m.f.length / 3, pos = new Float32Array(nt * 9), nor = new Float32Array(nt * 9);
    const V = m.v;
    for (let t = 0; t < nt; t++) {
      const a = m.f[t * 3] * 3, b = m.f[t * 3 + 1] * 3, c = m.f[t * 3 + 2] * 3;
      const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2];
      const wx = V[c] - V[a], wy = V[c + 1] - V[a + 1], wz = V[c + 2] - V[a + 2];
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      [a, b, c].forEach((q, k) => {
        const o = t * 9 + k * 3;
        pos[o] = V[q]; pos[o + 1] = V[q + 1]; pos[o + 2] = V[q + 2];
        nor[o] = nx; nor[o + 1] = ny; nor[o + 2] = nz;
      });
    }
    // UV planar de frente pela caixa envolvente (o conteúdo do show cobre o modelo inteiro, como no OBJ exportado).
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < V.length; i += 3) { x0 = Math.min(x0, V[i]); x1 = Math.max(x1, V[i]); y0 = Math.min(y0, V[i + 1]); y1 = Math.max(y1, V[i + 1]); }
    const uvs = new Float32Array(nt * 6);
    for (let k = 0; k < nt * 3; k++) { uvs[k * 2] = (pos[k * 3] - x0) / (x1 - x0 || 1); uvs[k * 2 + 1] = (pos[k * 3 + 1] - y0) / (y1 - y0 || 1); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    // Os modelos são pintados sempre pelo shader de luz (cobertura, lux ou luz real, com sombras).
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x2c313a, side: THREE.DoubleSide }));
    mesh.scale.setScalar(s.scale ?? 1);
    mesh.layers.enable(OCCLUDER);
    h.add(mesh);
    let edges: THREE.LineSegments | null = null;
    if (nt <= 40000) {
      edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), new THREE.LineBasicMaterial({ color: 0x5d6675, transparent: true, opacity: 0.6 }));
      edges.scale.setScalar(s.scale ?? 1);
      h.add(edges);
    }
    Object.assign(h.userData, { surf: mesh, basic: mesh.material, edges, isMesh: true });
  }

  private applySurfaceMode(h: THREE.Group, s: SurfaceItem): void {
    const mesh = h.userData.surf as THREE.Mesh | undefined;
    if (!mesh) return;
    if (this.mapMode === 'luz' || h.userData.isMesh) {
      // Cada superfície tem o seu material (lados e ganho) mas todos partilham as matrizes dos projetores.
      const m = this.lightMat.clone();
      m.uniforms = {
        ...this.lightMat.uniforms, uTwoSided: { value: s.twoSided || s.shape === 'mesh' ? 1 : 0 }, uGain: { value: s.gain },
        uMode: { value: { luz: 0, cor: 1, lux: 2, foco: 1 }[this.mapMode] }, uMax: { value: 300 },
        uMedia: { value: this.mediaTex.get(s.id) ?? null }, uHasMedia: { value: this.mediaTex.has(s.id) ? 1 : 0 },
      };
      if (mesh.material !== h.userData.basic) (mesh.material as THREE.Material).dispose();
      mesh.material = m;
    } else if (mesh.material !== h.userData.basic) {
      (mesh.material as THREE.Material).dispose();
      mesh.material = h.userData.basic;
    }
    const edges = h.userData.edges as THREE.LineSegments | null;
    if (edges) {
      const em = edges.material as THREE.LineBasicMaterial;
      em.transparent = true;
      em.opacity = this.mapMode === 'luz' ? 0.25 : h.userData.isMesh ? 0.6 : 1;
    }
    h.userData.mode = this.mapMode;
  }

  private cellColor(map: LuxMap, k: number, mode: MapMode, colors: [number, number, number][], luxScale: number): [number, number, number] {
    if (map.count[k] <= 0) return BASE;
    if (mode === 'lux') return ramp(map.lux[k] / luxScale);
    if (mode === 'foco') return map.blur.length ? ramp(map.blur[k] / 2, FOCUS) : BASE;
    let r = 0, g = 0, b = 0, n = 0;
    for (let p = 0; p < colors.length && p < 32; p++)
      if (map.mask[k] & (1 << p)) { r += colors[p][0]; g += colors[p][1]; b += colors[p][2]; n++; }
    if (!n) return BASE;
    const boost = n > 1 ? 1.0 : 0.72, add = n > 1 ? 60 : 0;
    return [Math.min(255, (r / n) * boost + add), Math.min(255, (g / n) * boost + add), Math.min(255, (b / n) * boost + add)];
  }

  private paint(h: THREE.Group, map: LuxMap, mode: MapMode, colors: [number, number, number][], luxScale: number): void {
    const canvas = h.userData.canvas as HTMLCanvasElement, tex = h.userData.tex as THREE.CanvasTexture;
    if (canvas.width !== map.nu || canvas.height !== map.nv) { canvas.width = map.nu; canvas.height = map.nv; }
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(map.nu, map.nv);
    for (let j = 0; j < map.nv; j++)
      for (let i = 0; i < map.nu; i++) {
        const k = j * map.nu + i, o = ((map.nv - 1 - j) * map.nu + i) * 4;
        const c = this.cellColor(map, k, mode, colors, luxScale);
        img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
      }
    ctx.putImageData(img, 0, 0);
    tex.needsUpdate = true;
  }

  // ── Projetores e LED ────────────────────────────────────────────────────
  private buildProjector(h: THREE.Group, p: ProjectorItem): void {
    const model = buildProjectorModel(this.cat.projector(p.model));
    model.setState(p.color, p.on);
    h.add(model.group);
    h.userData.model = model;
  }

  private buildLedWall(h: THREE.Group, w: LedWallItem, settings: Settings): void {
    const panel = this.cat.led(w.panel);
    if (!panel) return;
    const cols = Math.max(1, Math.round(w.cols)), rows = Math.max(1, Math.round(w.rows));
    const pw = panel.panel.w / 1000, ph = panel.panel.h / 1000, pd = panel.panel.d / 1000, H = rows * ph;
    // O pixel map da parede (o mesmo que se exporta), reduzido; o brilho escurece a imagem.
    // Com sinais dinâmicos (varrimento, hue, relógio) a textura é redesenhada no ciclo de render.
    const anim = new LedAnimator(w, this.cat, settings, { maxSide: 2048 });
    const canvas = document.createElement('canvas');
    const k = Math.max(0.25, Math.min(1, w.brightnessPct / 100));
    const paint = () => {
      anim.draw(canvas);
      if (k < 1) {
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = `rgba(0,0,0,${1 - k})`;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
    };
    paint();
    const tex = new THREE.CanvasTexture(canvas);
    if (anim.animated) h.userData.ledAnim = { paint, tex };
    else delete h.userData.ledAnim;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    tex.colorSpace = THREE.SRGBColorSpace;
    const front = new THREE.MeshBasicMaterial({ map: tex });
    const side = new THREE.MeshLambertMaterial({ color: 0x23272e });

    ledColumns({ ...w, cols }, panel).forEach((f, i) => {
      const geo = new THREE.BoxGeometry(pw, H, pd);
      const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
      for (let v = 16; v < 20; v++) uv.setX(v, (i + uv.getX(v)) / cols); // face +Z
      const m = new THREE.Mesh(geo, [side, side, side, side, front, side]);
      m.layers.enable(OCCLUDER);
      const pivot = new THREE.Group();
      pivot.position.set(f.center[0], f.center[1], f.center[2]);
      pivot.rotation.y = f.yawDeg * DEG;
      m.position.z = -pd / 2;
      pivot.add(m);
      h.add(pivot);
    });
  }

  /** Estrutura da parede LED: fly bars, estropos e motores, ou base plates, stacks e lastro (coordenadas locais). */
  private buildRig(h: THREE.Group, w: LedWallItem, project: Project): void {
    const panel = this.cat.led(w.panel);
    const rig = rigOf(w);
    if (!panel || rig.mode === 'none') return;
    const cols = Math.max(1, Math.round(w.cols)), rows = Math.max(1, Math.round(w.rows));
    const pw = panel.panel.w / 1000, pd = panel.panel.d / 1000, H = rows * (panel.panel.h / 1000), W = cols * pw;
    const steel = new THREE.MeshLambertMaterial({ color: 0x9aa1ab });
    const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number, mat: THREE.Material = steel, yaw = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
      m.position.set(x, y, z); m.rotation.y = yaw;
      h.add(m);
      return m;
    };
    const lines: THREE.Vector3[] = [];
    const frames = ledColumns({ ...w, cols }, panel);
    if (rig.mode === 'flown') {
      const per = Math.max(1, Math.round(rig.barM / pw));
      const t = rig.truss ? project.items.find((i): i is TrussItem => i.type === 'truss' && i.id === rig.truss) : undefined;
      // Altura do fundo da truss em coordenadas da parede (sem pitch/roll).
      const topY = t ? t.pos[1] - trussType(t.model).size / 2 - w.pos[1] : H / 2 + 1.6;
      for (let b = 0; b < Math.ceil(cols / per); b++) {
        const fs = frames.slice(b * per, b * per + per);
        const cx = fs.reduce((a, f) => a + f.center[0], 0) / fs.length, cz = fs.reduce((a, f) => a + f.center[2], 0) / fs.length - pd / 2;
        box(fs.length * pw * 0.98, 0.06, 0.1, cx, H / 2 + 0.03, cz, steel, fs[0].yawDeg * DEG);
        lines.push(new THREE.Vector3(cx, H / 2 + 0.06, cz), new THREE.Vector3(cx, topY, cz));
        if (!t) box(0.26, 0.38, 0.26, cx, topY + 0.19, cz, new THREE.MeshLambertMaterial({ color: 0x2b2f36 }));
      }
    } else {
      const per = Math.max(1, Math.round(rig.baseM / pw));
      const y0 = -H / 2;
      for (let b = 0; b < Math.ceil(cols / per); b++) {
        const fs = frames.slice(b * per, b * per + per);
        const cx = fs.reduce((a, f) => a + f.center[0], 0) / fs.length, cz = fs.reduce((a, f) => a + f.center[2], 0) / fs.length - pd / 2;
        box(fs.length * pw * 0.96, 0.03, rig.baseM, cx, y0 - 0.015, cz, steel, fs[0].yawDeg * DEG);
      }
      const n = Math.max(2, Math.ceil(W / 2) + 1);
      const back = -pd / 2 - rig.baseM / 2;
      for (let i = 0; i < n; i++) {
        const x = -W / 2 + (W * i) / (n - 1);
        // Escora: do topo (a 80 % da altura) até ao chão atrás, mais a barra no chão.
        lines.push(new THREE.Vector3(x, y0 + H * 0.8, -pd), new THREE.Vector3(x, y0, back - rig.stackM),
          new THREE.Vector3(x, y0, back), new THREE.Vector3(x, y0, back - rig.stackM));
        if (rig.ballastKg > 0) box(0.4, 0.25, 0.3, x, y0 + 0.125, back - rig.stackM + 0.15, new THREE.MeshLambertMaterial({ color: 0x8a7a2a }));
      }
    }
    if (lines.length) h.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lines), new THREE.LineBasicMaterial({ color: 0xc3c9d2 })));
  }

  /** Truss: tubos principais e diagonais em zigue-zague, em coordenadas locais do grupo. */
  private buildTruss(h: THREE.Group, t: TrussItem): void {
    const T = trussType(t.model);
    const offs = chordOffsets(T);
    const inv = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(t.rot[1] * DEG, t.rot[0] * DEG, t.rot[2] * DEG, 'YXZ')).invert();
    // Ponto local de um tubo (lateral a, vertical b) na posição s ao longo do eixo.
    const at = (s: number, a: number, b: number): THREE.Vector3 => {
      const w = trussWorld(t, s);
      const lat = new THREE.Vector3(-w.tan[2], 0, w.tan[0]).normalize();
      const p = new THREE.Vector3(w.p[0], w.p[1], w.p[2]).addScaledVector(lat, a).add(new THREE.Vector3(0, b, 0));
      return p.sub(new THREE.Vector3(...t.pos)).applyMatrix4(inv);
    };
    const n = Math.max(1, t.radius ? Math.ceil(t.length / 0.25) : 1);
    const mat = new THREE.MeshLambertMaterial({ color: 0xb8bec8 });
    for (const [a, b] of offs) {
      const pts = Array.from({ length: n + 1 }, (_, i) => at(-t.length / 2 + (t.length * i) / n, a, b));
      const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), Math.max(1, n), T.tube / 2, 8, false);
      const m = new THREE.Mesh(geo, mat);
      m.layers.enable(OCCLUDER);
      h.add(m);
    }
    // Diagonais: em cada face, de tubo para tubo, a cada «size» metros.
    const segs: THREE.Vector3[] = [];
    const steps = Math.max(1, Math.round(t.length / T.size));
    for (let f = 0; f < offs.length; f++) {
      const A = offs[f], B = offs[(f + 1) % offs.length];
      for (let i = 0; i < steps; i++) {
        const s0 = -t.length / 2 + (t.length * i) / steps, s1 = -t.length / 2 + (t.length * (i + 1)) / steps;
        const [p, q] = i % 2 ? [A, B] : [B, A];
        segs.push(at(s0, p[0], p[1]), at(s1, q[0], q[1]));
      }
    }
    const lg = new THREE.BufferGeometry().setFromPoints(segs);
    h.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x8d949e })));
    // Caixa invisível para se poder clicar na truss.
    const pick = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: n + 1 }, (_, i) => at(-t.length / 2 + (t.length * i) / n, 0, 0))), Math.max(1, n), T.size * 0.7, 6, false),
      new THREE.MeshBasicMaterial({ visible: false }));
    h.add(pick);
  }

  // ── Cone, feixe e contorno ─────────────────────────────────────────────
  private rebuildOverlay(project: Project, analysis: Analysis): void {
    for (const c of [...this.overlay.children]) { this.overlay.remove(c); disposeTree(c); }
    for (const c of [...this.beams.children]) { this.beams.remove(c); disposeTree(c); }
    const V = (p: Vec3) => new THREE.Vector3(p[0], p[1], p[2]);
    const surfaces = surfacesOf(project);
    const real = this.mapMode === 'luz';
    for (const item of project.items) {
      if (item.type !== 'projector' || !item.on) continue;
      const r = analysis.projectors.find((x) => x.id === item.id);
      const o = resolveOptics(item, this.cat);
      if (!r || !o) continue;
      const lens = V(item.pos);
      // Afasta 1 cm da superfície, na direção do projetor, para não coincidir com a malha.
      const lift = (p: Vec3) => { const v = V(p); return v.add(lens.clone().sub(v).normalize().multiplyScalar(0.01)); };

      // Contorno da imagem, com ponto final no sítio onde cada raio acaba (superfície ou à distância de projeção).
      const toR = imageToRaster(item), fallback = r.throwDistance ?? 10;
      const end = (u: number, v: number): THREE.Vector3 => {
        const q = toR(u, v), ray = worldRay(item, o, q[0], q[1]), hit = castRay(ray, surfaces);
        return hit ? lift(hit.p) : V([ray.o[0] + ray.d[0] * fallback, ray.o[1] + ray.d[1] * fallback, ray.o[2] + ray.d[2] * fallback]);
      };
      const N = 16, ring: THREE.Vector3[] = [];
      const edge = (f: (t: number) => [number, number]) => { for (let k = 0; k < N; k++) ring.push(end(...f(k / N))); };
      edge((t) => [-1 + 2 * t, -1]); edge((t) => [1, -1 + 2 * t]); edge((t) => [1 - 2 * t, 1]); edge((t) => [-1, 1 - 2 * t]);

      if (this.showFrustum) {
        const lines: THREE.Vector3[] = [];
        for (const k of [0, N, 2 * N, 3 * N]) lines.push(lens, ring[k]);
        this.overlay.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lines), new THREE.LineBasicMaterial({ color: item.color, transparent: true, opacity: 0.6 })));
      }
      const outline: THREE.Vector3[] = [];
      for (let k = 0; k < ring.length; k++) outline.push(ring[k], ring[(k + 1) % ring.length]);
      this.overlay.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(outline), new THREE.LineBasicMaterial({ color: item.color, transparent: real, opacity: real ? 0.5 : 1 })));

      if (this.showBeam && this.beamGain > 0) {
        const pos: number[] = [], t: number[] = [];
        for (let k = 0; k < ring.length; k++) {
          const a = ring[k], b = ring[(k + 1) % ring.length];
          pos.push(lens.x, lens.y, lens.z, a.x, a.y, a.z, b.x, b.y, b.z);
          t.push(0, 1, 1);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('t', new THREE.Float32BufferAttribute(t, 1));
        const k = Math.min(3, Math.max(0.3, o.lumens / 20000)) * (real ? 1 : 0.6) * this.beamGain;
        const mat = new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
          uniforms: { uC: { value: new THREE.Color(real ? '#fff6ea' : item.color) }, uK: { value: k }, uO: { value: lens.clone() } },
          vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG,
        });
        const beam = new THREE.Mesh(geo, mat);
        beam.frustumCulled = false;
        this.beams.add(beam);
      }
      if (r.centerHit && !real) {
        const axis = new THREE.Line(new THREE.BufferGeometry().setFromPoints([lens, V(r.centerHit.p)]), new THREE.LineDashedMaterial({ color: 0x9aa3b2, dashSize: 0.3, gapSize: 0.18, transparent: true, opacity: 0.7 }));
        axis.computeLineDistances();
        this.overlay.add(axis);
      }
    }
    const sel = this.selected ? this.handles.get(this.selected) : undefined;
    if (sel) this.overlay.add(new THREE.BoxHelper(sel, 0xffb020));
  }

  // ── Luz projetada: profundidade por projetor e test patterns ───────────
  private updateLight(): void {
    this.lightDirty = false;
    if (!this.last) return;
    const { project } = this.last;
    const projs = project.items.filter((i): i is ProjectorItem => i.type === 'projector').slice(0, MAXP);
    const U = this.lightMat.uniforms;
    const n = Math.max(1, projs.length);
    const cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols);
    const DW = this.depthW, DH = this.depthH;
    if (!this.depthRT || this.atlas[0] !== cols || this.atlas[1] !== rows) {
      this.depthRT?.dispose();
      this.depthRT = new THREE.WebGLRenderTarget(cols * DW, rows * DH, { type: THREE.HalfFloatType, depthBuffer: true });
      this.depthRT.texture.minFilter = this.depthRT.texture.magFilter = THREE.NearestFilter;
      this.depthRT.texture.generateMipmaps = false;
      this.atlas = [cols, rows];
    }
    this.updatePatterns(project, projs);

    const prevTarget = this.renderer.getRenderTarget();
    const prevClear = this.renderer.getClearColor(new THREE.Color()), prevAlpha = this.renderer.getClearAlpha();
    // Preto = nada à frente do projetor (distância infinita).
    this.renderer.setClearColor(0x000000, 1);
    this.scene.overrideMaterial = DEPTH_MAT;
    const bg = this.scene.background;
    this.scene.background = null;
    projs.forEach((p, i) => {
      const o = resolveOptics(p, this.cat);
      let pr = this.projRT.get(p.id);
      if (!pr) { pr = { cam: new THREE.PerspectiveCamera(), sig: '' }; pr.cam.layers.set(OCCLUDER); this.projRT.set(p.id, pr); }
      const cam = pr.cam;
      cam.position.set(p.pos[0], p.pos[1], p.pos[2]);
      cam.rotation.set(p.rot[1] * DEG, p.rot[0] * DEG, p.rot[2] * DEG, 'YXZ');
      cam.updateMatrixWorld(true);
      if (o) {
        const l = (-0.5 + o.shiftH) * o.w1 * NEAR, r = (0.5 + o.shiftH) * o.w1 * NEAR;
        const b = (-0.5 + o.shiftV) * o.h1 * NEAR, t = (0.5 + o.shiftV) * o.h1 * NEAR;
        cam.projectionMatrix.makePerspective(l, r, t, b, NEAR, FAR);
        cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      }
      DEPTH_MAT.uniforms.uEye.value.copy(cam.position);
      const rt = this.depthRT!;
      rt.viewport.set((i % cols) * DW, Math.floor(i / cols) * DH, DW, DH);
      rt.scissor.copy(rt.viewport);
      rt.scissorTest = true;
      this.renderer.setRenderTarget(rt);
      this.renderer.clear();
      this.renderer.render(this.scene, cam);
      (U.uPV.value as THREE.Matrix4[])[i].multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      (U.uPos.value as THREE.Vector3[])[i].copy(cam.position);
      (U.uPrm.value as THREE.Vector4[])[i].set(o?.w1 ?? 1, o?.h1 ?? 1, o?.lumens ?? 0, p.on && o ? 1 : 0);
      (U.uCol.value as THREE.Color[])[i].set(p.color);
      const m = warpMaps(p.warp), H = (U.uH.value as THREE.Matrix3[])[i];
      // three.js Matrix3.set recebe por linhas, como a homografia.
      if (m) H.set(...(m.toImage as [number, number, number, number, number, number, number, number, number]));
      else H.identity();
    });
    this.scene.overrideMaterial = null;
    this.scene.background = bg;
    this.renderer.setRenderTarget(prevTarget);
    this.renderer.setClearColor(prevClear, prevAlpha);

    U.uCount.value = projs.length;
    U.uDepth.value = this.depthRT.texture;
    (U.uAtlas.value as THREE.Vector2).set(cols, rows);
    U.uPat.value = this.patTex;
    U.uContent.value = { pattern: 0, grid: 0, white: 1, color: 2, media: 3 }[this.light.content];
    U.uBlend.value = this.light.blend ? 1 : 0;
    // Exposição automática: o branco corresponde à iluminância média das superfícies iluminadas.
    const avg = this.last.analysis.surfaces.map((s) => s.map.luxAvg).filter((x) => x > 0);
    const ref = avg.length ? Math.max(...avg) : 300;
    U.uRef.value = Math.max(1, ref / Math.max(0.05, this.light.exposure));
  }

  private updatePatterns(project: Project, projs: ProjectorItem[]): void {
    const n = Math.max(1, projs.length);
    const content = this.light.content;
    if (this.patTex && this.patTex.image.depth === n && (content === 'white' || content === 'color' || content === 'media')) return;
    // A zona de overlap desenhada no conteúdo depende de toda a cena: muda quando qualquer projetor ou superfície muda.
    const scene = JSON.stringify(project.items.map((i) => i.type === 'projector'
      ? [i.pos, i.rot, i.model, i.lens, i.zoom, i.shiftH, i.shiftV, i.warp, i.on, i.orient]
      : i.type === 'surface' ? [i.pos, i.rot, i.shape, i.width, i.height, i.radius, i.arcDeg, i.scale, i.twoSided, meshId(i.mesh)] : 0));
    const sigs = projs.map((p) => JSON.stringify([content, p.name, p.color, project.meta.name, scene]));
    if (this.patTex && this.patTex.image.depth === n && sigs.every((s, i) => s === this.patSig[i])) return;
    // Enquanto se arrasta, o overlap do conteúdo só é redesenhado de 0,4 em 0,4 s.
    const now = performance.now();
    if (this.patTex && this.patTex.image.depth === n && now - this.patTime < 400) {
      clearTimeout(this.patTimer);
      this.patTimer = window.setTimeout(() => { this.lightDirty = true; }, 420 - (now - this.patTime));
      return;
    }
    this.patTime = now;
    const layer = PAT_W * PAT_H * 4;
    let data: Uint8Array<ArrayBuffer>;
    if (!this.patTex || this.patTex.image.depth !== n) {
      this.patTex?.dispose();
      data = new Uint8Array(layer * n);
      this.patTex = new THREE.DataArrayTexture(data, PAT_W, PAT_H, n);
      this.patTex.colorSpace = THREE.SRGBColorSpace;
      this.patTex.minFilter = THREE.LinearFilter;
      this.patTex.magFilter = THREE.LinearFilter;
      this.patTex.generateMipmaps = false;
      this.patSig = [];
    } else data = this.patTex.image.data as Uint8Array<ArrayBuffer>;
    const c = document.createElement('canvas');
    c.width = PAT_W; c.height = PAT_H;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    projs.forEach((p, i) => {
      if (this.patSig[i] === sigs[i]) return;
      const po = { width: 1600, overlap: true, gridRes: [64, 40] as [number, number] };
      const pat = content === 'grid' ? renderAlignGrid(p, project, this.cat, po) : renderPattern(p, project, this.cat, po);
      g.drawImage(pat, 0, 0, PAT_W, PAT_H);
      const img = g.getImageData(0, 0, PAT_W, PAT_H).data;
      // As texturas de dados não viram na vertical: a linha 0 tem de ser a de baixo.
      for (let y = 0; y < PAT_H; y++) data.set(img.subarray((PAT_H - 1 - y) * PAT_W * 4, (PAT_H - y) * PAT_W * 4), i * layer + y * PAT_W * 4);
    });
    this.patSig = sigs;
    this.patTex.needsUpdate = true;
  }

  private updateLabels(): void {
    const w = this.host.clientWidth, h = this.host.clientHeight, v = new THREE.Vector3();
    const place = (el: HTMLDivElement, p: THREE.Vector3) => {
      v.copy(p).project(this.camera);
      const visible = v.z > -1 && v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
      el.style.display = visible ? '' : 'none';
      if (visible) el.style.transform = `translate(-50%, -50%) translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`;
    };
    if (this.measures.visible) for (const l of this.mLabels) place(l.el, l.p);
    if (this.measureA && this.pvLabel.dataset.x) {
      const d = this.pvLabel.dataset;
      place(this.pvLabel, new THREE.Vector3(+d.x!, +d.y!, +d.z!));
    }
    for (const [id, el] of this.labelEls) {
      const o = this.handles.get(id);
      if (!o) continue;
      if (!o.visible) { el.style.display = 'none'; continue; }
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
