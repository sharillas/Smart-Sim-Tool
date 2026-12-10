// Vista 3D (three.js): desenha o projeto, trata da seleção e do gizmo de mover/rodar.
// No modo «Luz» cada projetor projeta o seu test pattern nas superfícies (com sombras e blend), como na obra.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { frameOf } from '../core/db';
import type { Catalog, DbLed } from '../core/db';
import { DEG, Vec3 } from '../core/math';
import type { Item, LedShapeItem, LedWallItem, Project, ProjectorItem, Settings, StageItem, StructureItem, SurfaceItem, TrussItem, Venue } from '../core/model';
import { partColor, segmentColor, trussRuns, chordOffsets, trussLocal, trussPath, trussType, trussWorld } from '../core/truss';
import { SERIES, findJoints, trussPart } from '../core/trussparts';
import { allPieces, allTrusses, structureLocalPieces } from '../core/structure';
import trussModels from './trussModels.json';
import { DISC, discsPerFoot, rigOf, usesDeck, usesDiscs, usesOx, usesPillars, usesSpider, usesSpiderFly } from '../core/rigging';
import { PILLAR, pillarLayout } from '../core/pillars';
import { deckBelow } from '../core/ledsupport';
import { OX, OX_BASE_H, columnJoints, oxLayout } from '../core/prolightsox';
import { LEG, RAIL, stageSize, stairLayout } from '../core/stagedex';
import { SPIDER, spiderLayout, stackColumns } from '../core/traulux';
import type { Analysis } from '../core/report';
import { LuxMap, castRay, imageToRaster, surfacesOf } from '../core/coverage';
import { isVenueId, venueSurfaces } from '../core/presets';
import { ledColumns } from '../core/led';
import { shapeGeometry } from '../core/ledshape3d';
import { surfaceLocal, surfaceWorld } from '../core/surface';
import { Measure, Overlap, fmtLen } from '../core/measure';
import { resolveOptics, worldRay } from '../core/optics';
import { warpMaps } from '../core/warp';
import type { MeshData } from '../core/mesh';
import { buildProjectorModel, ProjectorMesh } from './projectorModel';
import { renderAlignGrid, renderPattern } from './pattern';
import { LedAnimator } from './ledPattern';
import { resolveStyle } from '../core/visualstyle';
import { cabinetLinePositions, gridOpacity, pixelGridRepeat, rowLinePositions } from '../core/ledgrid';
import { rowEdgesM, rowSpecs, wallHeightM } from '../core/ledrows';
import type { Look, RenderStyle } from '../core/visualstyle';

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

/** Tipo de snap da régua: vértice, meio de aresta, centro, junta de painel, aresta, face, chão (grelha). */
export type SnapKind = 'vertex' | 'mid' | 'center' | 'grid' | 'edge' | 'face' | 'floor';
interface SnapPt { p: THREE.Vector3; kind: SnapKind; owner: string | null }
const SNAP_LABEL: Record<SnapKind, string> = { vertex: 'Vértice', mid: 'Meio', center: 'Centro', grid: 'Junta', edge: 'Aresta', face: 'Face', floor: 'Grelha' };

export interface LightOptions {
  content: LightContent;
  /** Multiplicador da exposição (1 = automático). */
  exposure: number;
  /** Blend suave nas zonas partilhadas. */
  blend: boolean;
}

export interface ViewportEvents {
  /** `additive`: Ctrl ou Shift carregado — junta à seleção em vez de a trocar. */
  onSelect(id: string | null, additive?: boolean): void;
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

interface PackedModel { min: number[]; span: number[]; p: string; i: string; i32: boolean; flat: boolean }
const partGeoCache = new Map<string, THREE.BufferGeometry>();
/** Geometria de uma peça de truss com modelo 3D real (src/app/trussModels.json), ou null. Partilhada entre instâncias. */
function partGeometry(id: string): THREE.BufferGeometry | null {
  const m = (trussModels.parts as Record<string, PackedModel>)[id];
  if (!m) return null;
  let g = partGeoCache.get(id);
  if (g) return g;
  const bytes = (s: string): ArrayBuffer => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;
  const q = new Uint16Array(bytes(m.p)), pos = new Float32Array(q.length);
  for (let i = 0; i < q.length; i++) pos[i] = m.min[i % 3] + (q[i] / 65535) * m.span[i % 3];
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(m.i32 ? new Uint32Array(bytes(m.i)) : new Uint16Array(bytes(m.i)), 1));
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.userData.shared = true;
  partGeoCache.set(id, g);
  return g;
}

/** Cor de uma peça de truss na vista 3D: a da lista de peças, um pouco puxada para o alumínio. */
const trussTint = (hexColor: string): THREE.Color => new THREE.Color(hexColor).lerp(new THREE.Color(0xb8bec8), 0.22);

function disposeTree(o: THREE.Object3D): void {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.geometry?.userData?.shared) m.geometry?.dispose?.();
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
    vec3 acc = vec3(0.0); float wsum = 0.0; vec3 sum = vec3(0.0); float n = 0.0; float luxT = 0.0; vec3 csum = vec3(0.0); vec3 gsum = vec3(0.0);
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
      if (uMode == 3) gsum = max(gsum, texture(uPat, vec3(cu, float(i))).rgb);
    }
    if (uMode == 3) {
      // Cobertura em grelha: as linhas de alinhamento de cada projetor, na cor dele, sobre um fundo escuro com um véu da cor.
      vec3 shade3 = vec3(0.55 + 0.45 * abs(dot(N, normalize(vec3(0.35, 0.8, 0.45)))));
      vec3 o3 = srgb(44., 49., 58.) * shade3;
      if (n > 0.5) o3 = srgb(20., 23., 29.) + (csum / n) * 0.10 + gsum;
      gl_FragColor = vec4(min(o3, vec3(1.0)), 1.0);
      #include <colorspace_fragment>
      return;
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

/** Primitivas para ferragens: tubo entre dois pontos, caixa e discos de lastro. */
function rigKit(parent: THREE.Object3D) {
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 16), cube = new THREE.BoxGeometry(1, 1, 1);
  const mats = {
    alu: new THREE.MeshLambertMaterial({ color: 0xb9c0c9 }),
    dark: new THREE.MeshLambertMaterial({ color: 0x3a3f47 }),
    steel: new THREE.MeshLambertMaterial({ color: 0x8a9099 }),
    black: new THREE.MeshLambertMaterial({ color: 0x6a717c }),
    iron: new THREE.MeshLambertMaterial({ color: 0x8b8f96 }),
  };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const box = (g: THREE.Object3D, sx: number, sy: number, sz: number, x: number, y: number, z: number, m: THREE.Material) => {
    const o = new THREE.Mesh(cube, m); o.scale.set(sx, sy, sz); o.position.set(x, y, z); g.add(o); return o;
  };
  const tube = (g: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) => {
    const d = b.clone().sub(a), len = d.length();
    const o = new THREE.Mesh(cyl, m);
    o.scale.set(r, len, r);
    o.position.copy(a).addScaledVector(d, 0.5);
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    g.add(o);
    return o;
  };
  /** Suporte de pesos (feito na casa) com n discos de ferro de 10 kg (Ø300 × 25), pousado em y0 no ponto (x, z). */
  const discs = (g: THREE.Object3D, n: number, x: number, y0: number, z: number) => {
    if (n <= 0) return;
    box(g, 0.12, 0.008, 0.12, x, y0 + 0.004, z, mats.steel);
    tube(g, V(x, y0 + 0.008, z), V(x, y0 + 0.02 + n * DISC.t + 0.05, z), 0.015, mats.steel);
    for (let i = 0; i < n; i++) tube(g, V(x, y0 + 0.01 + i * DISC.t, z), V(x, y0 + 0.01 + (i + 1) * DISC.t - 0.002, z), DISC.d / 2, mats.iron);
  };
  void parent;
  return { mats, V, box, tube, discs };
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
  private beams = new THREE.Group();
  private labels: HTMLDivElement;
  private selected: string | null = null;
  /** Outros objetos selecionados (além do principal, que tem o gizmo): ganham uma caixa de contorno. */
  private extraSel: string[] = [];
  private extraBoxes: THREE.BoxHelper[] = [];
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
  private coverGrid = false;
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
  /** Aspeto realista/técnico, a qualidade e o estilo que daí resulta (ambiente, fundo, sombras). */
  private look: Look = 'realista';
  private quality: Quality = 'med';
  private style: RenderStyle = resolveStyle('realista', 'med');
  private dark = false;
  private envTex: THREE.Texture | null = null;
  private bgTex: THREE.Texture | null = null;
  private catcher: THREE.Mesh | null = null;
  /** Assinatura do detalhe das paredes LED (juntas e grelha): quando muda, reconstroem-se. */
  private detailSig = '';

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
      this.envTex = null;
      this.patTex = null;
      this.patSig = [];
      for (const h of this.handles.values()) h.userData.sig = undefined;
      if (this.last) this.sync(this.last.project, this.last.analysis, this.selected, this.mapMode);
      this.applyStyle();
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
    this.applyStyle();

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
      this.updateGrids();
      if (this.lightDirty && (this.mapMode === 'luz' || this.hasMesh() || this.gridCover)) this.updateLight();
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
  /** Ledwalls com sinais dinâmicos: redesenha a textura (no máximo 30 vezes por segundo). */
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
      else if (this.measureMode !== 'off' && !e.buttons) this.pick(e);
      else this.showSnap(null, null);
      this.hover(e);
    });
    dom.addEventListener('pointerleave', () => { this.setHover(null); this.showSnap(null, null); });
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
      const additive = e.ctrlKey || e.shiftKey || e.metaKey;
      // Clique no vazio com Ctrl/Shift não desfaz a seleção.
      if (o || !additive) this.events.onSelect(o ? o.userData.id : null, additive);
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

  /** Cobertura: mostra a grelha de alinhamento de cada projetor (true) ou a cor cheia (false). */
  setCoverGrid(on: boolean): void {
    if (this.coverGrid === on) return;
    this.coverGrid = on;
    this.lightDirty = true;
    // Obriga cada superfície a trocar de material na próxima sincronização.
    for (const h of this.handles.values()) if (h.userData.surf) h.userData.mode = undefined;
  }
  private get gridCover(): boolean { return this.coverGrid && this.mapMode === 'cor'; }

  /** Aspeto da vista: `tecnico` é o de sempre; `realista` junta ambiente, fundo em gradiente e sombras. */
  setLook(look: Look): void {
    this.look = look;
    this.applyStyle();
  }

  private applyStyle(): void {
    const st = (this.style = resolveStyle(this.look, this.quality)), r = this.renderer;
    if (st.env && !this.envTex) {
      const pm = new THREE.PMREMGenerator(r);
      this.envTex = pm.fromScene(new RoomEnvironment(), 0.04).texture;
      pm.dispose();
    }
    if (st.gradientBg && !this.bgTex) {
      const c = document.createElement('canvas');
      c.width = 2; c.height = 256;
      const g = c.getContext('2d')!, grad = g.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, '#1d222b'); grad.addColorStop(1, '#0e1014');
      g.fillStyle = grad; g.fillRect(0, 0, 2, 256);
      this.bgTex = new THREE.CanvasTexture(c);
      this.bgTex.colorSpace = THREE.SRGBColorSpace;
    }
    // Sombras ao vivo: o sol e uma sombra de contacto no chão.
    r.shadowMap.enabled = st.liveShadows;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.sun.castShadow = st.liveShadows;
    if (st.liveShadows) {
      if (this.sun.shadow.mapSize.x !== st.shadowMapSize) {
        this.sun.shadow.mapSize.set(st.shadowMapSize, st.shadowMapSize);
        this.sun.shadow.map?.dispose();
        this.sun.shadow.map = null;
      }
      const sc = this.sun.shadow.camera as THREE.OrthographicCamera;
      sc.left = -30; sc.right = 30; sc.top = 30; sc.bottom = -30; sc.near = 0.5; sc.far = 90; sc.updateProjectionMatrix();
      this.sun.shadow.bias = -0.0005; this.sun.shadow.normalBias = 0.02;
      if (!this.catcher) {
        this.catcher = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ opacity: 0.35, depthWrite: false }));
        this.catcher.rotation.x = -Math.PI / 2;
        this.catcher.position.y = 0.001;
        this.catcher.receiveShadow = true;
        this.catcher.raycast = () => {};
        this.catcher.name = 'catcher';
      }
      if (!this.catcher.parent) this.scene.add(this.catcher);
    } else if (this.catcher?.parent) this.scene.remove(this.catcher);
    this.applyBackdrop();
    this.markCasters();
    const detail = `${st.jointLines}|${st.pixelGrid}`;
    if (detail !== this.detailSig) {
      this.detailSig = detail;
      for (const hnd of this.handles.values()) if (hnd.userData.isLed) hnd.userData.sig = undefined;
      if (this.last) this.sync(this.last.project, this.last.analysis, this.selected, this.mapMode);
    }
    this.lightDirty = true;
  }

  /** Fundo e ambiente: no modo Luz seguem a luz da sala e o ambiente fica desligado. */
  private applyBackdrop(): void {
    const st = this.style;
    this.scene.background = !this.dark && st.gradientBg ? this.bgTex : null;
    this.scene.environment = !this.dark && st.env ? this.envTex : null;
    this.scene.environmentIntensity = st.envIntensity;
  }

  /** Quem faz sombra ao vivo: as superfícies sólidas dos objetos (não as transparentes nem as dos mapas). */
  private markCasters(): void {
    const on = this.style.liveShadows;
    for (const hnd of this.handles.values()) hnd.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = m.material as THREE.Material | THREE.Material[];
      const solid = !Array.isArray(mat) && !mat.transparent && mat.visible && ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial || (mat as THREE.MeshLambertMaterial).isMeshLambertMaterial);
      m.castShadow = on && solid;
    });
  }

  setLight(opt: Partial<LightOptions>): void {
    this.light = { ...this.light, ...opt };
    this.lightDirty = true;
  }

  // ── Definições de desempenho ────────────────────────────────────────────
  setQuality(q: Quality): void {
    this.quality = q;
    this.applyStyle();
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
    this.showSnap(null, null);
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

  // ── Snap da régua e do medir ponto ─────────────────────────────────────
  private snapCache: { key: unknown; n: number; pts: SnapPt[]; segs: [THREE.Vector3, THREE.Vector3][] } | null = null;
  private snapEl: HTMLDivElement | null = null;
  lastSnap: SnapKind | null = null;

  /** Pontos (cantos, meios, centros) e arestas de todos os objetos, recalculados só quando o projeto muda. */
  private venueGroup = new THREE.Group();
  private venueSig = '';
  /** Sala / pavilhão: chão, paredes semitransparentes (duas faces) e arestas, com as medidas escritas. */
  private syncVenue(v: Venue | undefined): void {
    const sig = JSON.stringify(v?.on ? v : null);
    if (sig === this.venueSig) return;
    this.venueSig = sig;
    for (const c of [...this.venueGroup.children]) { this.venueGroup.remove(c); disposeTree(c); }
    if (!this.venueGroup.parent) this.scene.add(this.venueGroup);
    this.labels.querySelectorAll('.venuelabel').forEach((e) => e.remove());
    if (!v?.on) return;
    const { w, d, h: H, x, z } = v;
    const g = this.venueGroup;
    g.position.set(x, 0, z);
    // Quando recebe projeção, o chão, as paredes e o teto são superfícies (desenhadas como as outras); aqui ficam só as arestas.
    const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w, H, d)), new THREE.LineBasicMaterial({ color: 0x9aa3ae }));
    box.position.y = H / 2;
    g.add(box);
    if (v.receive !== false) return;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshLambertMaterial({ color: 0x3b4048, side: THREE.DoubleSide }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -0.002;
    g.add(floor);
    const wallMat = new THREE.MeshLambertMaterial({ color: 0x8a919c, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false });
    const wall = (len: number, px: number, pz: number, ry: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(len, H), wallMat);
      m.position.set(px, H / 2, pz); m.rotation.y = ry; g.add(m);
    };
    if (v.walls.back) wall(w, 0, -d / 2, 0);
    if (v.walls.front) wall(w, 0, d / 2, Math.PI);
    if (v.walls.left) wall(d, -w / 2, 0, Math.PI / 2);
    if (v.walls.right) wall(d, w / 2, 0, -Math.PI / 2);
    if (v.ceiling) { const c = new THREE.Mesh(new THREE.PlaneGeometry(w, d), wallMat); c.rotation.x = Math.PI / 2; c.position.y = H; g.add(c); }
  }

  private snapGeometry(): { pts: SnapPt[]; segs: [THREE.Vector3, THREE.Vector3][] } {
    // Cada sincronização cria um `last` novo: a cache segue as alterações da cena (mover, redimensionar…).
    const project = this.last?.project, key = this.last;
    const n = this.measures.list.length;
    if (this.snapCache && this.snapCache.key === key && this.snapCache.n === n) return this.snapCache;
    const pts: SnapPt[] = [], segs: [THREE.Vector3, THREE.Vector3][] = [];
    const V = (p: Vec3) => new THREE.Vector3(p[0], p[1], p[2]);
    const pt = (p: Vec3 | THREE.Vector3, kind: SnapKind, owner: string | null) => pts.push({ p: p instanceof THREE.Vector3 ? p : V(p), kind, owner });
    const poly = (list: THREE.Vector3[], closed: boolean, owner: string | null, mids = true) => {
      for (let i = 0; i < list.length - (closed ? 0 : 1); i++) {
        const a = list[i], b = list[(i + 1) % list.length];
        segs.push([a, b]);
        if (mids) pts.push({ p: a.clone().add(b).multiplyScalar(0.5), kind: 'mid', owner });
      }
    };
    pt([0, 0, 0], 'center', null);
    for (const it of project?.items ?? []) {
      if (it.hidden) continue;
      if (it.type === 'surface') {
        const at = (u: number, v: number) => V(surfaceWorld(it, u, v).p);
        if (it.shape === 'plane') {
          const c = [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];
          c.forEach((q) => pt(q, 'vertex', it.id));
          poly(c, true, it.id);
          pt(at(0.5, 0.5), 'center', it.id);
        } else if (it.shape === 'cylinder') {
          const N = 32;
          for (const v of [0, 1]) poly(Array.from({ length: N + 1 }, (_, i) => at(i / N, v)), false, it.id, false);
          for (const u of [0, 1]) poly([at(u, 0), at(u, 1)], false, it.id);
          for (const u of [0, 0.25, 0.5, 0.75, 1]) for (const v of [0, 0.5, 1]) pt(at(u, v), u === 0 || u === 1 ? (v === 0.5 ? 'mid' : 'vertex') : v === 0.5 && u === 0.5 ? 'center' : 'mid', it.id);
        } else if (it.shape === 'dome') {
          const N = 48;
          poly(Array.from({ length: N + 1 }, (_, i) => at(i / N, 0)), false, it.id, false);
          for (let k = 0; k < 8; k++) pt(at(k / 8, 0), 'vertex', it.id);
          pt(at(0, 1), 'center', it.id);
        }
      } else if (it.type === 'projector') {
        pt(it.pos, 'center', it.id);
      } else if (it.type === 'truss') {
        const path = trussPath(it).map(V);
        poly(path, false, it.id, false);
        pt(path[0], 'vertex', it.id); pt(path[path.length - 1], 'vertex', it.id);
        pt(V(trussWorld(it, 0).p), 'mid', it.id);
      } else if (it.type === 'ledwall') {
        const panel = this.cat.led(it.panel);
        if (!panel) continue;
        const cols = Math.max(1, Math.round(it.cols)), rows = Math.max(1, Math.round(it.rows));
        const pw = panel.panel.w / 1000, H = wallHeightM(it, this.cat);
        const M = new THREE.Matrix4().compose(V(it.pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(it.rot[1] * DEG, it.rot[0] * DEG, it.rot[2] * DEG, 'YXZ')), new THREE.Vector3(1, 1, 1));
        // Cantos dos painéis na face da frente (juntas de coluna × juntas de linha).
        const frames = ledColumns({ ...it, cols }, panel);
        const joint = (c: number, y: number) => {
          const f = frames[Math.min(c, cols - 1)], side = c === cols ? 1 : -1;
          if (f.ends) { const e = f.ends[c === cols ? 1 : 0]; return new THREE.Vector3(e[0], y, e[1]).applyMatrix4(M); }
          const yaw = f.yawDeg * DEG;
          return new THREE.Vector3(f.center[0] + Math.cos(yaw) * side * pw / 2, y, f.center[2] - Math.sin(yaw) * side * pw / 2).applyMatrix4(M);
        };
        const ys = [-H / 2, ...rowSpecs(it, this.cat).map((r) => -H / 2 + r.y0 + r.h)];
        for (let c = 0; c <= cols; c++) {
          const colPts = ys.map((y) => joint(c, y));
          colPts.forEach((q, r) => pt(q, (c === 0 || c === cols) && (r === 0 || r === rows) ? 'vertex' : 'grid', it.id));
          poly(colPts, false, it.id, false);
        }
        for (let r = 0; r <= rows; r++) poly(Array.from({ length: cols + 1 }, (_, c) => joint(c, ys[r])), false, it.id, false);
        pt(new THREE.Vector3(0, 0, 0).applyMatrix4(M), 'center', it.id);
      }
    }
    for (const m of this.measures.list) { pt(m.a, 'vertex', null); pt(m.b, 'vertex', null); }
    this.snapCache = { key, n, pts, segs };
    return this.snapCache;
  }

  /** Marca do snap junto ao cursor (tipo e cor), na camada das etiquetas. */
  private showSnap(e: PointerEvent | null, kind: SnapKind | null, at?: THREE.Vector3): void {
    if (!this.snapEl) { this.snapEl = document.createElement('div'); this.snapEl.className = 'snapmark'; this.labels.appendChild(this.snapEl); }
    this.lastSnap = kind;
    if (!e || !kind || !at) { this.snapEl.style.display = 'none'; return; }
    const r = this.host.getBoundingClientRect();
    const q = at.clone().project(this.camera);
    const x = ((q.x + 1) / 2) * r.width, y = ((1 - q.y) / 2) * r.height;
    this.snapEl.style.display = '';
    this.snapEl.dataset.k = kind;
    this.snapEl.style.transform = `translate(${x}px, ${y}px)`;
    this.snapEl.textContent = SNAP_LABEL[kind];
  }

  private pick(e: PointerEvent): PickPoint | null {
    const ndc = this.ndc(e);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    const A = this.measureA;
    if (A && (e.shiftKey || e.ctrlKey)) {
      // Shift = na horizontal (mesma altura); Ctrl = na vertical (mesmo X e Z).
      this.showSnap(null, null);
      if (e.shiftKey) {
        const p = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -A.y), new THREE.Vector3());
        return p ? { p: [p.x, p.y, p.z], n: null, itemId: null } : null;
      }
      const P = new THREE.Vector3();
      ray.ray.distanceSqToSegment(new THREE.Vector3(A.x, -1000, A.z), new THREE.Vector3(A.x, 1000, A.z), undefined, P);
      return { p: [P.x, P.y, P.z], n: null, itemId: null };
    }
    const toPx = (v: THREE.Vector3) => {
      const q = v.clone().project(this.camera);
      if (q.z < -1 || q.z > 1) return Infinity;
      return Math.hypot(((q.x - ndc.x) / 2) * rect.width, ((q.y - ndc.y) / 2) * rect.height);
    };
    const hit = ray.intersectObjects([...this.handles.values()].filter((g) => g.visible), true).find((h) => (h.object as THREE.Mesh).isMesh && (h.object as THREE.Mesh).material && ((h.object as THREE.Mesh).material as THREE.Material).visible !== false);
    let owner: string | null = null;
    if (hit) { let o: THREE.Object3D | null = hit.object; while (o && !o.userData.id) o = o.parent; owner = o?.userData.id ?? null; }
    const normal = hit?.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : null;
    if (normal && normal.dot(ray.ray.direction) > 0) normal.negate();
    const nArr = normal ? [normal.x, normal.y, normal.z] as Vec3 : null;
    // Alt = sem snap (ponto livre na face ou no chão).
    if (!e.altKey) {
      const g = this.snapGeometry();
      const extra: SnapPt[] = [];
      // Modelos 3D: os vértices do triângulo apontado também colam.
      if (hit?.face && (hit.object as THREE.Mesh).geometry && owner && this.last?.project.items.find((i) => i.id === owner && i.type === 'surface' && i.shape === 'mesh')) {
        const pos = (hit.object as THREE.Mesh).geometry.getAttribute('position');
        for (const k of [hit.face.a, hit.face.b, hit.face.c]) extra.push({ p: new THREE.Vector3().fromBufferAttribute(pos, k).applyMatrix4(hit.object.matrixWorld), kind: 'vertex', owner });
      }
      // Pontos primeiro (vértice > meio/centro > junta), depois arestas, com raios em píxeis.
      const RANK: Record<SnapKind, number> = { vertex: 0, center: 1, mid: 1, grid: 2, edge: 3, face: 4, floor: 5 };
      let best: { p: THREE.Vector3; kind: SnapKind; owner: string | null; d: number } | null = null;
      for (const c of [...extra, ...g.pts]) {
        const d = toPx(c.p);
        if (d > 13) continue;
        if (!best || RANK[c.kind] < RANK[best.kind] || (RANK[c.kind] === RANK[best.kind] && d < best.d)) best = { ...c, d };
      }
      if (!best) {
        const P = new THREE.Vector3();
        for (const [a, b] of g.segs) {
          ray.ray.distanceSqToSegment(a, b, undefined, P);
          const d = toPx(P);
          if (d < 8 && (!best || d < best.d)) best = { p: P.clone(), kind: 'edge', owner: null, d };
        }
      }
      if (best) { this.showSnap(e, best.kind, best.p); return { p: [best.p.x, best.p.y, best.p.z], n: null, itemId: best.owner ?? owner }; }
    }
    if (hit) {
      this.showSnap(e, 'face', hit.point);
      return { p: [hit.point.x, hit.point.y, hit.point.z], n: nArr, itemId: owner };
    }
    const floor = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    if (!floor) { this.showSnap(null, null); return null; }
    if (!e.altKey) {
      // Grelha do chão: passo conforme a distância da câmara (10 cm perto, 25 cm, 50 cm longe).
      const dCam = this.camera.position.distanceTo(floor);
      const step = dCam < 8 ? 0.1 : dCam < 30 ? 0.25 : 0.5;
      floor.set(Math.round(floor.x / step) * step, 0, Math.round(floor.z / step) * step);
      this.showSnap(e, 'floor', floor);
      this.snapEl!.textContent = `Grelha ${step < 0.25 ? '10 cm' : step < 0.5 ? '25 cm' : '50 cm'}`;
    } else this.showSnap(e, 'face', floor);
    return { p: [floor.x, 0, floor.z], n: [0, 1, 0], itemId: null };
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
  /** Objetos selecionados além do principal; vale a partir do próximo `sync`. */
  setExtraSelection(ids: string[]): void { this.extraSel = ids; }

  sync(project: Project, analysis: Analysis, selected: string | null, mapMode: MapMode): void {
    this.selected = selected;
    this.last = { project, analysis };
    const modeChanged = this.mapMode !== mapMode;
    this.mapMode = mapMode;
    const dark = mapMode === 'luz';
    // No modo Luz o fundo e a luz da sala seguem o ambiente (noite escuro, dia claro).
    const amb = dark ? Math.min(1, Math.log10(1 + this.ambLux) / 3.2) : 0;
    this.renderer.setClearColor(dark ? new THREE.Color(0x07080a).lerp(new THREE.Color(0x9aa3ad), amb) : new THREE.Color(0x14171c));
    this.dark = dark;
    this.applyBackdrop();
    this.hemi.intensity = dark ? 0.35 + 1.4 * amb : 1.6;
    this.sun.intensity = dark ? 0.25 : 1.4;
    (this.grid.material as THREE.Material).opacity = dark ? 0.35 : 1;
    (this.grid.material as THREE.Material).transparent = dark;

    this.syncVenue(project.venue);

    const items: Item[] = [...project.items, ...venueSurfaces(project)];
    const alive = new Set(items.map((i) => i.id));
    for (const [id, h] of this.handles) {
      if (alive.has(id)) continue;
      if (this.gizmo.object === h) this.gizmo.detach();
      this.scene.remove(h);
      disposeTree(h);
      this.handles.delete(id);
      this.projRT.delete(id);
    }

    const colors = project.items.filter((i): i is ProjectorItem => i.type === 'projector').map((p) => hexRgb(p.color));
    const luxScale = Math.max(1, ...analysis.surfaces.map((s) => s.map.maxLux));

    // Portas ligadas de cada peça solta (o box corner só mostra as vias montadas).
    const ways = new Map<string, number[]>();
    if (items.some((i) => i.type === 'trusspart'))
      for (const j of findJoints(allPieces(project))) for (const p of [j.a, j.b]) ways.set(p.owner, [...(ways.get(p.owner) ?? []), p.index]);
    for (const item of items) {
      let h = this.handles.get(item.id);
      if (!h) {
        h = new THREE.Group();
        h.userData.id = item.id;
        h.rotation.order = 'YXZ';
        this.scene.add(h);
        this.handles.set(item.id, h);
      }
      h.position.set(item.pos[0], item.pos[1], item.pos[2]);
      h.rotation.set(item.rot[1] * DEG, item.rot[0] * DEG, item.rot[2] * DEG);
      const { pos: _p, rot: _r, name: _n, wiring: _w, mesh: _m, color: _c, on: _o, warp: _wp, orient: _or, hidden: _hd, locked: _lk, ...shape } = item as Item & Record<string, unknown>;
      // O pixel map do ledwall mostra o nome e pode mostrar as portas da cablagem.
      // A estrutura suspensa numa truss depende da altura dessa truss.
      const tr = item.type === 'ledwall' && item.rig?.truss ? allTrusses(project).find((i) => i.id === item.rig!.truss) : undefined;
      const led = item.type === 'ledwall' ? [item.name, item.wiring, project.settings.mainsVoltage, tr ? [tr.pos, tr.model] : 0] : 0;
      const shapeGeo = item.type === 'ledshape' ? shapeGeometry(project, this.cat, item.screen) : null;
      const sig = JSON.stringify({ ...shape, mesh: item.type === 'surface' ? meshId(item.mesh) : 0, led, ways: item.type === 'trusspart' ? ways.get(item.id) : 0, shapeGeo });
      if (h.userData.sig !== sig) {
        for (const c of [...h.children]) { h.remove(c); disposeTree(c); }
        if (item.type === 'surface') this.buildSurface(h, item);
        else if (item.type === 'projector') this.buildProjector(h, item);
        else if (item.type === 'truss') this.buildTruss(h, item);
        else if (item.type === 'stage') this.buildStage(h, item);
        else if (item.type === 'trusspart') this.buildTrussPart(h, item.part, ways.get(item.id) ?? []);
        else if (item.type === 'structure') this.buildStructure(h, item);
        else if (item.type === 'ledshape') this.buildLedShape(h, item, shapeGeo);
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
        } else if (map && mapMode !== 'luz' && !(this.coverGrid && mapMode === 'cor')) this.paint(h, map, mapMode, colors, luxScale);
      }
      h.visible = !item.hidden;
    }

    const selItem = project.items.find((i) => i.id === selected);
    const sel = selected && !selItem?.locked && !selItem?.hidden ? this.handles.get(selected) : undefined;
    if (sel && this.gizmo.object !== sel) this.gizmo.attach(sel);
    if (!sel && this.gizmo.object) this.gizmo.detach();
    for (const b of this.extraBoxes) { this.scene.remove(b); b.geometry.dispose(); (b.material as THREE.Material).dispose(); }
    this.extraBoxes = [];
    for (const id of this.extraSel) {
      const hnd = this.handles.get(id);
      if (!hnd || !hnd.visible) continue;
      const b = new THREE.BoxHelper(hnd, 0xffb000);
      this.scene.add(b);
      this.extraBoxes.push(b);
    }

    this.rebuildOverlay(project, analysis);
    this.markCasters();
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
    if (this.mapMode === 'luz' || h.userData.isMesh || this.gridCover) {
      // Cada superfície tem o seu material (lados e ganho) mas todos partilham as matrizes dos projetores.
      const m = this.lightMat.clone();
      m.uniforms = {
        ...this.lightMat.uniforms, uTwoSided: { value: s.twoSided || s.shape === 'mesh' ? 1 : 0 }, uGain: { value: s.gain },
        uMode: { value: this.gridCover ? 3 : { luz: 0, cor: 1, lux: 2, foco: 1 }[this.mapMode] }, uMax: { value: 300 },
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
    const dbp = this.cat.projector(p.model);
    const model = buildProjectorModel(dbp, frameOf(dbp, p), this.cat.lens(p.lens));
    model.setState(p.color, p.on);
    h.add(model.group);
    h.userData.model = model;
  }

  private buildLedWall(h: THREE.Group, w: LedWallItem, settings: Settings): void {
    const panel = this.cat.led(w.panel);
    if (!panel) return;
    const cols = Math.max(1, Math.round(w.cols)), rows = Math.max(1, Math.round(w.rows));
    const pw = panel.panel.w / 1000, pd = panel.panel.d / 1000, rowList = rowSpecs(w, this.cat), H = wallHeightM(w, this.cat);
    // O pixel map do ledwall (o mesmo que se exporta), reduzido; o brilho escurece a imagem.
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
      if (this.style.jointLines) {
        // Juntas entre cabinets: linhas escuras finas por cima do pixel map.
        const ctx = canvas.getContext('2d')!, { xs } = cabinetLinePositions(cols, rows, canvas.width, canvas.height);
        const ys = rowLinePositions(rowList.map((x) => x.h).reverse(), canvas.height);
        const t = Math.max(1, Math.round(Math.min(canvas.width / cols, canvas.height / (H / (rowList[0]?.h || 1))) / 48));
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        for (const x of xs) ctx.fillRect(x - t / 2, 0, t, canvas.height);
        for (const y of ys) ctx.fillRect(0, y - t / 2, canvas.width, t);
      }
    };
    paint();
    const tex = new THREE.CanvasTexture(canvas);
    if (anim.animated) h.userData.ledAnim = { paint, tex };
    else delete h.userData.ledAnim;
    h.userData.isLed = true;
    delete h.userData.grid;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    tex.colorSpace = THREE.SRGBColorSpace;
    const front = new THREE.MeshBasicMaterial({ map: tex });
    const side = new THREE.MeshLambertMaterial({ color: 0x23272e });

    ledColumns({ ...w, cols }, panel).forEach((f, i) => {
      if (f.arcDeg && f.radius) {
        // Cabinet de canto: o arco em K fatias, cada uma com a sua parte do pixel map.
        const K = 12, th = Math.abs(f.arcDeg) * DEG, R = f.radius, convex = f.arcDeg < 0;
        const pivot = new THREE.Group();
        pivot.position.set(f.center[0], f.center[1], f.center[2]);
        pivot.rotation.y = f.yawDeg * DEG;
        h.add(pivot);
        const zc = R * Math.cos(th / 2) * (convex ? -1 : 1);
        for (let j = 0; j < K; j++) {
          const phi = -th / 2 + ((j + 0.5) * th) / K, segW = 2 * R * Math.sin(th / (2 * K)) + 0.0015;
          const geo = new THREE.BoxGeometry(segW, H, pd);
          const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
          for (let v = 16; v < 20; v++) uv.setX(v, (i + (j + uv.getX(v)) / K) / cols);
          const m = new THREE.Mesh(geo, [side, side, side, side, front, side]);
          m.layers.enable(OCCLUDER);
          const seg = new THREE.Group();
          if (convex) { seg.position.set(R * Math.sin(phi), 0, zc + R * Math.cos(phi)); seg.rotation.y = phi; }
          else { seg.position.set(R * Math.sin(phi), 0, zc - R * Math.cos(phi)); seg.rotation.y = -phi; }
          m.position.z = -pd / 2;
          seg.add(m);
          pivot.add(seg);
        }
        return;
      }
      if (f.slices) {
        // T-Rent Flex: cada metade do cabinet é um arco; as fatias seguem-no, cada uma com a sua parte do pixel map.
        for (const sl of f.slices) {
          const g = new THREE.BoxGeometry(sl.w + 0.0015, H, pd);
          const u = g.getAttribute('uv') as THREE.BufferAttribute;
          for (let v = 16; v < 20; v++) u.setX(v, (i + sl.u0 + (sl.u1 - sl.u0) * u.getX(v)) / cols);
          const mm = new THREE.Mesh(g, [side, side, side, side, front, side]);
          mm.layers.enable(OCCLUDER);
          const pv = new THREE.Group();
          pv.position.set(sl.center[0], f.center[1], sl.center[1]);
          pv.rotation.y = sl.yawDeg * DEG;
          mm.position.z = -pd / 2;
          pv.add(mm);
          h.add(pv);
        }
        return;
      }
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
      if (this.style.pixelGrid) {
        // Grelha de pixel: um ladrilho por píxel do ecrã, visível só de perto (a opacidade segue a distância da câmara).
        if (!h.userData.grid) {
          const c = document.createElement('canvas');
          c.width = 8; c.height = 8;
          const g = c.getContext('2d')!;
          g.fillStyle = 'rgba(0,0,0,0.6)';
          g.fillRect(7, 0, 1, 8); g.fillRect(0, 7, 8, 1);
          const gt = new THREE.CanvasTexture(c);
          gt.wrapS = gt.wrapT = THREE.RepeatWrapping;
          gt.magFilter = THREE.NearestFilter;
          const [rx] = pixelGridRepeat(1, rows, panel.res), ry = rowList.reduce((a, x) => a + x.panel.res[1], 0);
          gt.repeat.set(rx, ry);
          h.userData.grid = { mat: new THREE.MeshBasicMaterial({ map: gt, transparent: true, opacity: 0, depthWrite: false }), pitch: panel.pitch, h: H };
        }
        const gp = new THREE.Mesh(new THREE.PlaneGeometry(pw, H), (h.userData.grid as { mat: THREE.Material }).mat);
        gp.position.z = -pd / 2 + pd / 2 + 0.0006;
        pivot.add(gp);
      }
      h.add(pivot);
    });
  }

  /** A grelha de pixel de cada ledwall aparece à medida que a câmara se aproxima. */
  private updateGrids(): void {
    for (const hnd of this.handles.values()) {
      const gr = hnd.userData.grid as { mat: THREE.MeshBasicMaterial; pitch: number; h: number } | undefined;
      if (!gr) continue;
      const d = this.camera === this.persp ? Math.max(0, this.camera.position.distanceTo(hnd.position) - gr.h / 2) : 1e6;
      const o = gridOpacity(d, gr.pitch);
      if (Math.abs(gr.mat.opacity - o) > 0.01) gr.mat.opacity = o;
    }
  }

  /** Estrutura do ledwall: fly bars, estropos e motores, ou base plates, stacks e lastro (coordenadas locais). */
  /**
   * Sistema Spider da Traulux, à medida dos desenhos do fabricante: base de chão, pé traseiro de 2 tubos Ø50 com pé nivelador,
   * torre em escada (módulos de 1040 mm), braço por linha e tubos de travamento entre torres. O chão fica 120 mm abaixo da 1.ª linha.
   */
  private buildSpider(h: THREE.Group, w: LedWallItem, panel: DbLed, frames: ReturnType<typeof ledColumns>): void {
    const L = spiderLayout(w, panel, rigOf(w).supportM, rowEdgesM(w, this.cat));
    const pw = panel.panel.w / 1000, ph = panel.panel.h / 1000, pd = panel.panel.d / 1000, H = wallHeightM(w, this.cat);
    const kit = rigKit(h), nDiscs = discsPerFoot(rigOf(w), panel, H);
    const floor = -H / 2 - SPIDER.baseH, R = SPIDER.tube / 2;
    const alu = new THREE.MeshLambertMaterial({ color: 0xb9c0c9 });
    const dark = new THREE.MeshLambertMaterial({ color: 0x3a3f47 });
    const steel = new THREE.MeshLambertMaterial({ color: 0x8a9099 });
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 14), cube = new THREE.BoxGeometry(1, 1, 1);
    const box = (g: THREE.Object3D, sx: number, sy: number, sz: number, x: number, y: number, z: number, m: THREE.Material) => {
      const o = new THREE.Mesh(cube, m); o.scale.set(sx, sy, sz); o.position.set(x, y, z); g.add(o); return o;
    };
    // Tubo de a a b (raio r).
    const tube = (g: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) => {
      const d = b.clone().sub(a), len = d.length();
      const o = new THREE.Mesh(cyl, m);
      o.scale.set(r, len, r);
      o.position.copy(a).addScaledVector(d, 0.5);
      o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
      g.add(o);
      return o;
    };
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const zb = -pd / 2, zf = zb - SPIDER.front, zr = zb - SPIDER.rear, foot = zb - SPIDER.footAt;
    const legX = (SPIDER.legW - SPIDER.tube) / 2, legY = floor + SPIDER.legY;
    const t0 = floor + SPIDER.towerY, t1 = floor + L.towerTop;
    for (const f of frames) {
      const g = new THREE.Group();
      g.position.set(f.center[0], 0, f.center[2]);
      g.rotation.y = f.yawDeg * DEG;
      h.add(g);
      // Base de chão por baixo da 1.ª linha.
      box(g, pw * 0.985, SPIDER.baseH - 0.004, pd + 0.008, 0, floor + SPIDER.baseH / 2, 0, dark);
      if (!L.towers.includes(frames.indexOf(f))) continue;
      // Pé traseiro: 2 tubos, ferragem de ligação à base, pé nivelador.
      for (const sx of [-legX, legX]) tube(g, V(sx, legY, zb), V(sx, legY, zb - SPIDER.legLen), R, alu);
      box(g, SPIDER.legW, 0.08, 0.03, 0, legY, zb - 0.015, steel);
      box(g, SPIDER.legW, 0.012, 0.07, 0, legY - R - 0.006, foot, steel);
      kit.discs(g, nDiscs, 0, legY + R, foot);
      tube(g, V(0, floor + 0.012, foot), V(0, legY - R - 0.012, foot), 0.008, steel);
      tube(g, V(0, floor, foot), V(0, floor + 0.012, foot), 0.036, dark);
      // Encaixes da torre e torre em escada.
      for (const z of [zf, zr]) {
        box(g, SPIDER.legW, 0.012, 0.075, 0, legY + R + 0.006, z, steel);
        tube(g, V(0, t0, z), V(0, t1, z), R, alu);
        tube(g, V(0, t1, z), V(0, t1 + 0.035, z), 0.018, steel);
        for (let m = 0; m <= L.modules; m++) tube(g, V(0, t0 + m * SPIDER.module - 0.02, z), V(0, t0 + m * SPIDER.module + 0.02, z), R + 0.004, steel);
      }
      for (let m = 0; m < L.modules; m++)
        for (const ry of SPIDER.rungs) box(g, 0.028, 0.06, SPIDER.rear - SPIDER.front - SPIDER.tube, 0, t0 + m * SPIDER.module + ry, (zf + zr) / 2, alu);
      // Braços: um por linha, 13 mm acima de cada junta, das costas do cabinet à meia abraçadeira no tubo da frente.
      for (const ah of L.armHeights) {
        const y = -H / 2 + ah;
        box(g, 0.03, 0.03, SPIDER.front - R, 0, y, zb - (SPIDER.front - R) / 2, steel);
        tube(g, V(0, y - 0.025, zf), V(0, y + 0.025, zf), R + 0.008, dark);
      }
    }
    // Travamento entre torres vizinhas: no tubo de trás, a meio de cada módulo, com abraçadeiras giratórias.
    const rearOf = (f: (typeof frames)[number], y: number) => {
      const a = f.yawDeg * DEG;
      return V(f.center[0] + Math.sin(a) * zr, y, f.center[2] + Math.cos(a) * zr);
    };
    for (let t = 0; t + 1 < L.towers.length; t++)
      for (let m = 0; m < L.modules; m++) {
        const y = t0 + m * SPIDER.module + SPIDER.braceAt;
        const a = rearOf(frames[L.towers[t]], y), b = rearOf(frames[L.towers[t + 1]], y);
        tube(h, a, b, R * 0.96, alu);
        for (const p of [a, b]) tube(h, V(p.x, p.y - 0.03, p.z), V(p.x, p.y + 0.03, p.z), R + 0.01, dark);
      }
  }

  /**
   * Ferragens Prolights OX (OmegaPix / Upad III), à medida dos desenhos do fabricante. Suspensa: OXHGB em cima com um olhal por
   * coluna. No chão: OXHGB por baixo da 1.ª linha; nos apoios, OXCJB no chão com o quadro OXBS em cima, ligadores OXBSC por linha
   * e o suporte de pesos com discos no fim do OXCJB.
   */
  private buildOx(h: THREE.Group, w: LedWallItem, panel: DbLed, project: Project): void {
    const rig = rigOf(w);
    const L = oxLayout(w, panel, rig.supportM, rowEdgesM(w, this.cat));
    const kit = rigKit(h), { V, box, tube, mats } = kit;
    const pw = panel.panel.w / 1000, ph = panel.panel.h / 1000, pd = panel.panel.d / 1000, H = wallHeightM(w, this.cat);
    const frames = ledColumns({ ...w, cols: L.cols }, panel);
    const flown = rig.mode === 'flown';
    // Barras OXHGB (no topo se suspensa, por baixo se no chão).
    for (const b of L.bars) {
      const fs = frames.slice(b.col0, b.col0 + b.n);
      const g = new THREE.Group();
      g.position.set(fs.reduce((a, f) => a + f.center[0], 0) / fs.length, 0, fs.reduce((a, f) => a + f.center[2], 0) / fs.length);
      g.rotation.y = fs[0].yawDeg * DEG;
      h.add(g);
      const len = b.n === 2 ? OX.bar2 : OX.bar1;
      if (flown) {
        const y = H / 2 + OX.barH / 2;
        box(g, len - 0.012, OX.barH, OX.barW, 0, y, 0, mats.black);
        for (const ex of b.n === 2 ? OX.eyes2 : OX.eyes1) tube(g, V(ex, H / 2 + OX.barH, 0), V(ex, H / 2 + OX.barH + 0.05, 0), 0.02, mats.steel);
      } else {
        const y0 = -H / 2 - OX_BASE_H;
        box(g, len - 0.012, OX.barH, OX.barW, 0, y0 + OX.footH + OX.barH / 2, 0, mats.black);
        for (const fx of b.n === 2 ? OX.feet2 : OX.feet1) {
          tube(g, V(fx, y0, 0), V(fx, y0 + 0.008, 0), OX.footD / 2, mats.black);
          tube(g, V(fx, y0 + 0.008, 0), V(fx, y0 + OX.footH, 0), 0.009, mats.steel);
        }
      }
    }
    if (flown) {
      // Estropos até à truss ou a um motor por ponto.
      const t = rig.truss ? allTrusses(project).find((i) => i.id === rig.truss) : undefined;
      const topY = t ? t.pos[1] - trussType(t.model).size / 2 - w.pos[1] : H / 2 + 1.6;
      const pts: THREE.Vector3[] = [];
      for (const f of frames) {
        pts.push(V(f.center[0], H / 2 + OX.barH + 0.05, f.center[2]), V(f.center[0], topY, f.center[2]));
        if (!t) box(h, 0.26, 0.38, 0.26, f.center[0], topY + 0.19, f.center[2], mats.dark);
      }
      h.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xc3c9d2 })));
      return;
    }
    // Apoios traseiros.
    const joints = columnJoints({ ...w, cols: L.cols }, panel);
    const floor = -H / 2 - OX_BASE_H;
    const nDiscs = discsPerFoot(rig, panel, H);
    for (const k of L.supports) {
      const j = Number.isInteger(k) ? joints[k] : { x: frames[Math.floor(k)].center[0], z: frames[Math.floor(k)].center[2], yawDeg: frames[Math.floor(k)].yawDeg };
      const g = new THREE.Group();
      g.position.set(j.x, 0, j.z);
      g.rotation.y = j.yawDeg * DEG;
      h.add(g);
      const zF = -OX.barW / 2, zEnd = zF - OX.cjbLen;
      // OXCJB: perfil 50 × 73 com topo a 160 mm, pés Ø100.
      box(g, OX.cjbW, OX.cjbH, OX.cjbLen, 0, floor + OX.cjbTop - OX.cjbH / 2, (zF + zEnd) / 2, mats.black);
      for (const fz of OX.cjbFeet) {
        tube(g, V(0, floor, zF - fz), V(0, floor + 0.008, zF - fz), OX.footD / 2, mats.black);
        tube(g, V(0, floor + 0.008, zF - fz), V(0, floor + OX.cjbTop - OX.cjbH, zF - fz), 0.009, mats.steel);
      }
      box(g, 0.1, 0.012, OX.bsDepth, 0, floor + OX.cjbTop + 0.006, zF - OX.plate0 - OX.bsDepth / 2, mats.steel);
      // Quadros OXBS empilhados: 2 montantes de 50 mm a 300 mm de fundo, travessas.
      const zA = zF - OX.plate0 - OX.bsTube / 2, zB = zF - OX.plate0 - OX.bsDepth + OX.bsTube / 2;
      let y = floor + OX.cjbTop + 0.012;
      for (const f of L.frames) {
        const fh = f === 41 ? OX.bs41 : OX.bs21;
        for (const z of [zA, zB]) box(g, OX.bsTube, fh - 0.004, OX.bsTube, 0, y + fh / 2, z, mats.black);
        for (const ry of [0.02, ...(f === 41 ? OX.rungs41 : OX.rungs21), fh - 0.02]) box(g, OX.bsTube * 0.9, 0.04, OX.bsDepth - OX.bsTube, 0, y + ry, (zA + zB) / 2, mats.black);
        y += fh;
      }
      // OXBSC: um ligador por linha, das costas do cabinet ao montante da frente do quadro.
      for (const rm of L.rowMids) {
        const yy = -H / 2 + rm;
        tube(g, V(0, yy, -pd / 2), V(0, yy, zA + OX.bsTube / 2), 0.0175, mats.steel);
        tube(g, V(-0.035, yy, zA), V(0.035, yy, zA), 0.032, mats.dark);
      }
      // Lastro: suporte de pesos com discos no fim do OXCJB.
      kit.discs(g, nDiscs, 0, floor + OX.cjbTop, zF - OX.ballastAt);
    }
    void pw;
  }

  /**
   * Pilares de truss atrás do ledwall: um por coluna escolhida, com a rotação dessa coluna (seguem a curva), base plate,
   * secção de truss com travessas e diagonais, braços Ø50 até às costas do cabinet, bumper no chão e discos de lastro.
   */
  private buildPillars(h: THREE.Group, w: LedWallItem, panel: DbLed): void {
    const rig = rigOf(w), H = wallHeightM(w, this.cat);
    const L = pillarLayout(w, panel, rig, rowEdgesM(w, this.cat));
    const kit = rigKit(h), { V, box, tube, mats } = kit;
    const tt = trussType(L.truss), ch = chordOffsets(tt), R = tt.tube / 2;
    const floor = -H / 2, y0 = floor + 0.012, nDiscs = discsPerFoot(rig, panel, H);
    for (const f of L.frames) {
      const g = new THREE.Group();
      g.position.set(f.x, 0, f.z);
      g.rotation.y = f.yawDeg * DEG;
      h.add(g);
      box(g, 0.6, 0.012, 0.6, 0, floor + 0.006, 0, mats.dark);
      // Banzos (tubos principais), travessas e diagonais a cada metro.
      for (const [cx, cz] of ch) tube(g, V(cx, y0, cz), V(cx, y0 + L.heightM, cz), R, mats.alu);
      const levels = Math.max(1, Math.round(L.heightM / 1));
      for (let k = 0; k <= levels; k++) {
        const y = y0 + (L.heightM * k) / levels;
        for (let c = 0; c < ch.length; c++) {
          const a = ch[c], b = ch[(c + 1) % ch.length];
          tube(g, V(a[0], y, a[1]), V(b[0], y, b[1]), R * 0.4, mats.alu);
          if (k < levels) tube(g, V(a[0], y, a[1]), V(b[0], y0 + (L.heightM * (k + 1)) / levels, b[1]), R * 0.35, mats.alu);
        }
      }
      // Braços horizontais até às costas do cabinet (o +z do pilar aponta para o ledwall).
      for (const ah of L.armHeights) {
        const y = -H / 2 + ah;
        tube(g, V(0, y, tt.size / 2), V(0, y, L.armM), PILLAR.armTube / 2, mats.steel);
        box(g, 0.07, 0.07, 0.05, 0, y, L.armM, mats.dark);
        tube(g, V(-0.04, y, tt.size / 2), V(0.04, y, tt.size / 2), 0.032, mats.dark);
      }
      kit.discs(g, nDiscs, 0, floor + 0.012, -0.2);
    }
    // Bumper: tubo Ø50 no chão entre os pés dos pilares.
    for (const r of L.bumperRuns) tube(h, V(r.x0, floor + 0.04, r.z0), V(r.x1, floor + 0.04, r.z1), PILLAR.armTube / 2, mats.steel);
  }

  /** Escoras Ø50 atrás do ledwall com diagonal ao tampo do estrado onde assenta. */
  private buildDeckBrace(h: THREE.Group, w: LedWallItem, panel: DbLed, project: Project): void {
    const rig = rigOf(w), H = wallHeightM(w, this.cat), pd = panel.panel.d / 1000, pw = panel.panel.w / 1000;
    const kit = rigKit(h), { V, box, tube, mats } = kit;
    const found = deckBelow(project, w, H, pd, 5);
    const floor = found ? found.topY - w.pos[1] : -H / 2;
    const frames = ledColumns({ ...w, cols: Math.max(1, Math.round(w.cols)) }, panel);
    const tubeH = H * 0.8, foot = 0.8, back = pd / 2 + 0.04;
    for (const i of stackColumns(frames.length, pw, rig.supportM)) {
      const f = frames[Math.min(i, frames.length - 1)];
      const g = new THREE.Group();
      g.position.set(f.center[0], 0, f.center[2]);
      g.rotation.y = f.yawDeg * DEG;
      h.add(g);
      tube(g, V(0, floor + 0.01, -back), V(0, floor + tubeH, -back), PILLAR.armTube / 2, mats.steel);
      tube(g, V(0, floor + tubeH, -back), V(0, floor + 0.01, -back - foot), PILLAR.armTube / 2, mats.steel);
      box(g, 0.14, 0.01, 0.14, 0, floor + 0.005, -back, mats.dark);
      box(g, 0.14, 0.01, 0.14, 0, floor + 0.005, -back - foot, mats.dark);
      for (const y of [floor + 0.15, floor + tubeH]) tube(g, V(-0.04, y, -back), V(0.04, y, -back), 0.034, mats.dark);
      tube(g, V(0, floor + tubeH, -back), V(0, floor + tubeH, -pd / 2), 0.012, mats.steel);
    }
  }

  private buildRig(h: THREE.Group, w: LedWallItem, project: Project): void {
    const panel = this.cat.led(w.panel);
    const rig = rigOf(w);
    if (!panel || rig.mode === 'none') return;
    const cols = Math.max(1, Math.round(w.cols)), rows = Math.max(1, Math.round(w.rows));
    const pw = panel.panel.w / 1000, pd = panel.panel.d / 1000, H = wallHeightM(w, this.cat), W = cols * pw;
    const steel = new THREE.MeshLambertMaterial({ color: 0x9aa1ab });
    const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number, mat: THREE.Material = steel, yaw = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
      m.position.set(x, y, z); m.rotation.y = yaw;
      h.add(m);
      return m;
    };
    const lines: THREE.Vector3[] = [];
    const frames = ledColumns({ ...w, cols }, panel);
    if (usesPillars(rig)) return this.buildPillars(h, w, panel);
    if (usesDeck(rig)) return this.buildDeckBrace(h, w, panel, project);
    if (usesSpider(rig, panel)) return this.buildSpider(h, w, panel, frames);
    if (usesOx(rig, panel)) return this.buildOx(h, w, panel, project);
    if (usesSpiderFly(rig, panel)) {
      // Traulux suspensa: barra Spider de 500 mm em cima de cada coluna, com o conector de suspensão.
      const t = rig.truss ? allTrusses(project).find((i) => i.id === rig.truss) : undefined;
      const topY = t ? t.pos[1] - trussType(t.model).size / 2 - w.pos[1] : H / 2 + 1.6;
      const kit = rigKit(h);
      for (const f of frames) {
        const g = new THREE.Group();
        g.position.set(f.center[0], 0, f.center[2]);
        g.rotation.y = f.yawDeg * DEG;
        h.add(g);
        kit.box(g, pw * 0.985, SPIDER.baseH - 0.004, pd + 0.008, 0, H / 2 + SPIDER.baseH / 2, 0, kit.mats.dark);
        kit.tube(g, kit.V(0, H / 2 + SPIDER.baseH, 0), kit.V(0, H / 2 + SPIDER.baseH + 0.05, 0), 0.02, kit.mats.steel);
        lines.push(new THREE.Vector3(f.center[0], H / 2 + SPIDER.baseH + 0.05, f.center[2]), new THREE.Vector3(f.center[0], topY, f.center[2]));
        if (!t) box(0.26, 0.38, 0.26, f.center[0], topY + 0.19, f.center[2], new THREE.MeshLambertMaterial({ color: 0x2b2f36 }));
      }
    } else if (rig.mode === 'flown') {
      const per = Math.max(1, Math.round(rig.barM / pw));
      const t = rig.truss ? allTrusses(project).find((i) => i.id === rig.truss) : undefined;
      // Altura do fundo da truss em coordenadas do ledwall (sem pitch/roll).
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
      // Escoras: ao longo das colunas (seguem a curva), cada uma na direção das costas da sua coluna.
      const n = Math.max(2, Math.ceil(W / 2) + 1), dBack = pd / 2 + rig.baseM / 2;
      for (let i = 0; i < n; i++) {
        const f = frames[Math.min(frames.length - 1, Math.round((i * (frames.length - 1)) / (n - 1)))];
        const a = f.yawDeg * DEG, at = (d: number, y: number) => new THREE.Vector3(f.center[0] - Math.sin(a) * d, y, f.center[2] - Math.cos(a) * d);
        // Escora: do topo (a 80 % da altura) até ao chão atrás, mais a barra no chão.
        lines.push(at(pd, y0 + H * 0.8), at(dBack + rig.stackM, y0), at(dBack, y0), at(dBack + rig.stackM, y0));
        const end = at(dBack + rig.stackM - 0.2, y0);
        if (usesDiscs(rig, panel)) rigKit(h).discs(h, discsPerFoot(rig, panel, H), end.x, y0, end.z);
        else if (rig.ballastKg > 0) box(0.4, 0.25, 0.3, end.x, y0 + 0.125, end.z, new THREE.MeshLambertMaterial({ color: 0x8a7a2a }));
      }
    }
    if (lines.length) h.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lines), new THREE.LineBasicMaterial({ color: 0xc3c9d2 })));
  }

  /**
   * Canto, box corner ou base de chão. O canto desenha um braço de truss do nó a cada porta;
   * o box corner é um cubo com os attachments só nas vias ligadas (`used`); a base é a chapa com os meios acopladores.
   */
  private buildTrussPart(h: THREE.Object3D, partId: string, used: number[]): void {
    const type = trussPart(partId), k = SERIES[type.series];
    // Peça com modelo 3D real (convertido dos blocos do fabricante): usa-se a malha; as outras desenham-se em tubo.
    const real = partGeometry(partId);
    if (real) {
      const steel = type.kind === 'base';
      // Mesma cor dos troços retos; as bases de aço num cinzento médio, para se verem sobre o chão escuro.
      // Duas faces: os modelos SketchUp nem sempre têm as faces todas viradas para fora.
      const mesh = new THREE.Mesh(real, new THREE.MeshLambertMaterial({ color: trussTint(partColor(partId)), flatShading: steel, side: THREE.DoubleSide }));
      mesh.layers.enable(OCCLUDER);
      h.add(mesh);
      if (steel) {
        // Meios acopladores por cima da chapa, onde encaixa a perna.
        const c = k.outer / 2 - 0.025, pin = new THREE.CylinderGeometry(0.02, 0.02, k.baseTop - 0.02, 10);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          const o = new THREE.Mesh(pin, new THREE.MeshLambertMaterial({ color: 0xb8bec8 }));
          o.position.set(sx * c, 0.02 + (k.baseTop - 0.02) / 2, sz * c);
          h.add(o);
        }
      }
      const bb = real.boundingBox!;
      const pick = new THREE.Mesh(new THREE.BoxGeometry(bb.max.x - bb.min.x, Math.max(0.08, bb.max.y - bb.min.y), bb.max.z - bb.min.z), new THREE.MeshBasicMaterial({ visible: false }));
      pick.position.set((bb.max.x + bb.min.x) / 2, (bb.max.y + bb.min.y) / 2, (bb.max.z + bb.min.z) / 2);
      h.add(pick);
      return;
    }
    const tubeR = 0.024, c = k.outer / 2 - tubeR;
    const mat = new THREE.MeshLambertMaterial({ color: trussTint(partColor(partId)) });
    const dark = new THREE.MeshLambertMaterial({ color: 0x6f7680 });
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const tube = (a: THREE.Vector3, b: THREE.Vector3, r = tubeR, m: THREE.Material = mat): void => {
      const dir = b.clone().sub(a), len = dir.length();
      if (len < 1e-6) return;
      const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), m);
      o.position.copy(a).addScaledVector(dir, 0.5);
      o.quaternion.setFromUnitVectors(V(0, 1, 0), dir.normalize());
      o.layers.enable(OCCLUDER);
      h.add(o);
    };
    const pickBox = (w: number, hh: number, d: number, y = 0): void => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), new THREE.MeshBasicMaterial({ visible: false }));
      m.position.y = y;
      h.add(m);
    };
    if (type.kind === 'base') {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(k.plate, 0.01, k.plate), dark);
      plate.position.y = 0.005;
      plate.layers.enable(OCCLUDER);
      h.add(plate);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) tube(V(sx * c, 0.01, sz * c), V(sx * c, k.baseTop, sz * c), 0.02);
      pickBox(k.plate, 0.08, k.plate, 0.04);
      return;
    }
    // Nó: as 12 arestas de um cubo entre os eixos dos tubos.
    const S = [-c, c];
    for (const a of S) for (const b of S) { tube(V(-c, a, b), V(c, a, b)); tube(V(a, -c, b), V(a, c, b)); tube(V(a, b, -c), V(a, b, c)); }
    if (type.kind === 'box') {
      // Box corner: faces em chapa.
      const plateM = new THREE.Mesh(new THREE.BoxGeometry(k.outer * 0.86, k.outer * 0.86, k.outer * 0.86), dark);
      plateM.layers.enable(OCCLUDER);
      h.add(plateM);
    }
    // Braços: quatro tubos do cubo à porta, com diagonais, em cada porta (no box corner só nas ligadas).
    const lines: THREE.Vector3[] = [];
    type.ports.forEach((pt, i) => {
      if (type.kind === 'box' && !used.includes(i)) return;
      const d = V(pt.dir[0], pt.dir[1], pt.dir[2]);
      const u = Math.abs(d.y) > 0.5 ? V(1, 0, 0) : V(0, 1, 0), w = d.clone().cross(u);
      const corner = (a: number, b: number, t: number) => d.clone().multiplyScalar(t).addScaledVector(u, a).addScaledVector(w, b);
      const ring: [number, number][] = [[-c, -c], [c, -c], [c, c], [-c, c]];
      for (const [a, b] of ring) tube(corner(a, b, c), corner(a, b, k.reach));
      ring.forEach(([a, b], n) => {
        const [a2, b2] = ring[(n + 1) % 4];
        tube(corner(a, b, k.reach), corner(a2, b2, k.reach), 0.012);
        lines.push(corner(a, b, c), corner(a2, b2, k.reach));
      });
    });
    if (lines.length) h.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lines), new THREE.LineBasicMaterial({ color: 0x8d949e })));
    pickBox(k.outer, k.outer, k.outer);
  }

  /** Estrutura paramétrica: um grupo por peça gerada, em coordenadas locais da estrutura. */
  private buildStructure(h: THREE.Group, st: StructureItem): void {
    const pieces = structureLocalPieces(st);
    const ways = new Map<string, number[]>();
    for (const j of findJoints(pieces)) for (const p of [j.a, j.b]) ways.set(p.owner, [...(ways.get(p.owner) ?? []), p.index]);
    for (const p of pieces) {
      const g = new THREE.Group();
      g.rotation.order = 'YXZ';
      g.position.set(p.pos[0], p.pos[1], p.pos[2]);
      g.rotation.set(p.rot[1] * DEG, p.rot[0] * DEG, p.rot[2] * DEG);
      if (p.type === 'truss') this.buildTruss(g, p);
      else this.buildTrussPart(g, p.part, ways.get(p.id) ?? []);
      h.add(g);
    }
  }

  /** Estrado StageDex: tampo de contraplacado com aro de alumínio por deck, 4 pernas Ø48 por deck, EasyRail e escada. */
  /** Ecrã de LED de forma livre: um polígono por peça do LED Project, de frente para +Z, com o contorno de cada peça. */
  private buildLedShape(h: THREE.Group, _it: LedShapeItem, geo: ReturnType<typeof shapeGeometry>): void {
    if (!geo) return;
    const fill = new THREE.MeshBasicMaterial({ color: 0x16283f, side: THREE.DoubleSide });
    const edge = new THREE.LineBasicMaterial({ color: 0x5aa9ff });
    for (const poly of geo.polys) {
      const shape = new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, y)));
      const g = new THREE.ShapeGeometry(shape);
      const mesh = new THREE.Mesh(g, fill);
      mesh.layers.enable(OCCLUDER);
      const pts = [...poly, poly[0]].map(([x, y]) => new THREE.Vector3(x, y, 0.002));
      h.add(mesh, new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), edge));
    }
  }

  private buildStage(h: THREE.Group, st: StageItem): void {
    const { w, d, deck } = stageSize(st);
    const cols = Math.max(1, Math.round(st.cols)), rows = Math.max(1, Math.round(st.rows));
    const H = Math.max(0, st.pos[1]);
    const kit = rigKit(h), { V, box, tube, mats } = kit;
    // Tampo: madeira à vista ou a cor da alcatifa.
    const top = new THREE.MeshLambertMaterial({ color: st.carpet ? new THREE.Color(st.carpet) : 0x5b4632 });
    const frame = new THREE.MeshLambertMaterial({ color: 0xa9b0ba });
    for (let c = 0; c < cols; c++)
      for (let r = 0; r < rows; r++) {
        const x = -w / 2 + (c + 0.5) * deck.w, z = -d / 2 + (r + 0.5) * deck.d;
        const m = box(h, deck.w - 0.006, 0.018, deck.d - 0.006, x, -0.009, z, top);
        m.layers.enable(OCCLUDER);
        box(h, deck.w - 0.004, deck.t - 0.018, deck.d - 0.004, x, -0.018 - (deck.t - 0.018) / 2, z, frame);
        if (!st.noLegs && H > deck.t + 0.01)
          for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
            const lx = x + sx * (deck.w / 2 - 0.07), lz = z + sz * (deck.d / 2 - 0.07);
            tube(h, V(lx, -H, lz), V(lx, -deck.t, lz), LEG.d / 2, mats.steel);
            tube(h, V(lx, -H, lz), V(lx, -H + 0.012, lz), 0.045, mats.dark);
          }
      }
    // EasyRail: postes a ≤ 1 m e corrimão em cima e a meio.
    const rail = (ax: number, az: number, bx: number, bz: number) => {
      const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len - 1e-6));
      for (let i = 0; i <= n; i++) { const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t; tube(h, V(x, 0, z), V(x, RAIL.h, z), 0.024, mats.alu); }
      for (const y of [RAIL.h, RAIL.h / 2]) tube(h, V(ax, y, az), V(bx, y, bz), 0.02, mats.alu);
    };
    const rs = st.rails ?? {};
    if (rs.front) rail(-w / 2, d / 2, w / 2, d / 2);
    if (rs.back) rail(-w / 2, -d / 2, w / 2, -d / 2);
    if (rs.left) rail(-w / 2, -d / 2, -w / 2, d / 2);
    if (rs.right) rail(w / 2, -d / 2, w / 2, d / 2);
    // Escada: módulos empilhados ou estrados em pernas, pelas caixas do cálculo (alturas a contar do chão).
    const lay = stairLayout(st);
    if (lay) {
      for (const b of lay.boxes) {
        const bw = b.x1 - b.x0, bd = b.z1 - b.z0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
        if (b.cap) box(h, bw - 0.006, 0.018, bd - 0.006, cx, b.y1 - H - 0.009, cz, top);
        box(h, bw - 0.008, b.y1 - b.y0 - (b.cap ? 0.018 : 0) - 0.004, bd - 0.008, cx, (b.y0 + b.y1 - (b.cap ? 0.018 : 0)) / 2 - H, cz, frame);
        if (b.kind === 'stairDeck' && b.y0 > 0.01)
          for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
            const lx = cx + sx * (bw / 2 - 0.07), lz = cz + sz * (bd / 2 - 0.07);
            tube(h, V(lx, -H, lz), V(lx, b.y0 - H, lz), LEG.d / 2, mats.steel);
          }
      }
      for (const [p, q] of lay.handrails) tube(h, V(p[0], p[1] - H, p[2]), V(q[0], q[1] - H, q[2]), 0.02, mats.alu);
    }
  }

  private buildTruss(h: THREE.Object3D, t: TrussItem): void {
    const T = trussType(t.model);
    const offs = chordOffsets(T);
    // Ponto local de um tubo (lateral a, vertical b) na posição s ao longo do eixo. Em coordenadas locais,
    // para o perfil rodar com a peça (uma perna é a mesma truss na vertical).
    const at = (s: number, a: number, b: number): THREE.Vector3 => {
      const l = trussLocal(t, s);
      return new THREE.Vector3(l.p[0] - l.tan[2] * a, l.p[1] + b, l.p[2] + l.tan[0] * a);
    };
    const n = Math.max(1, t.radius ? Math.ceil(t.length / 0.25) : 1);
    // Cada troço de catálogo tem a sua cor (a mesma da lista de peças do PDF).
    for (const run of trussRuns(T, t.length)) {
      const mat = new THREE.MeshLambertMaterial({ color: trussTint(segmentColor(run.len)) });
      const nr = Math.max(1, t.radius ? Math.ceil((run.s1 - run.s0) / 0.25) : 1);
      for (const [a, b] of offs) {
        const pts = Array.from({ length: nr + 1 }, (_, i) => at(run.s0 + ((run.s1 - run.s0) * i) / nr, a, b));
        const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), nr, T.tube / 2, 8, false);
        const m = new THREE.Mesh(geo, mat);
        m.layers.enable(OCCLUDER);
        h.add(m);
      }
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
    // Na cobertura em grelha, a textura de cada projetor é a grelha de alinhamento, seja qual for o conteúdo do modo Luz.
    const content = this.gridCover ? 'grid' : this.light.content;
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
  }

  /** Imagem PNG da vista atual. */
  snapshot(): string { return this.renderer.domElement.toDataURL('image/png'); }

  /**
   * Desenho em traço da cena para o PDF (PNG): vista ortográfica com as faces a claro e as arestas na cor de cada
   * objeto, sem linhas escondidas. Usa as mesmas coordenadas das vistas de `core/drawing.ts` (`min`/`max` em metros),
   * para as cotas vetoriais do PDF caírem em cima da imagem.
   */
  renderTechnical(kind: 'iso' | 'plan' | 'front' | 'side', min: [number, number], max: [number, number], colors: Map<string, string>, maxPx = 2600): string | null {
    const du = max[0] - min[0], dv = max[1] - min[1];
    if (!(du > 0 && dv > 0)) return null;
    const r = this.renderer, LAYER = 7, k = Math.min(maxPx / du, 1800 / dv, 400), W = Math.max(64, Math.round(du * k)), H = Math.max(64, Math.round(dv * k));
    const outline = 1.15 / k; // espessura do contorno: pouco mais de um píxel, em metros
    const cam = new THREE.OrthographicCamera(min[0], max[0], max[1], min[1], 0.1, 4000);
    if (kind === 'plan') { cam.position.set(0, 1000, 0); cam.up.set(0, 0, -1); }
    else if (kind === 'front') { cam.position.set(0, 0, 1000); cam.up.set(0, 1, 0); }
    else if (kind === 'side') { cam.position.set(1000, 0, 0); cam.up.set(0, 1, 0); }
    else {
      // A mesma axonometria de projectPoint('iso'): direita R, cima U, câmara ao longo de R × U.
      const a = (35 * Math.PI) / 180, e = (38 * Math.PI) / 180;
      const R = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), U = new THREE.Vector3(Math.sin(a) * Math.sin(e), Math.cos(e), -Math.cos(a) * Math.sin(e));
      cam.position.copy(new THREE.Vector3().crossVectors(R, U).multiplyScalar(1000)); cam.up.copy(U);
    }
    cam.lookAt(0, 0, 0);
    cam.layers.set(LAYER);
    const saved: { m: THREE.Mesh; mat: THREE.Material | THREE.Material[]; mask: number }[] = [], added: THREE.Object3D[] = [], mats: THREE.Material[] = [];
    const edges = new Map<THREE.BufferGeometry, THREE.EdgesGeometry>();
    const savedLines: { l: THREE.Line; mat: THREE.Material; mask: number }[] = [];
    const keep = { ratio: r.getPixelRatio(), clear: r.getClearColor(new THREE.Color()).getHex(), tone: r.toneMapping };
    const white = new THREE.Color(0xffffff);
    try {
      for (const [id, hnd] of this.handles) {
        if (!hnd.visible) continue;
        const base = new THREE.Color(colors.get(id) ?? '#555555');
        const fill = new THREE.MeshBasicMaterial({ color: base.clone().lerp(white, 0.84), polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, side: THREE.DoubleSide });
        const line = new THREE.LineBasicMaterial({ color: base.clone().multiplyScalar(0.42) });
        // Contorno: as faces de trás, um pouco «inchadas» pela normal, deixam um fio da cor do traço à volta de cada peça.
        // É o que dá leitura aos tubos e cantos redondos, que não têm arestas vivas para a EdgesGeometry apanhar.
        const hull = new THREE.MeshBasicMaterial({ color: base.clone().multiplyScalar(0.42), side: THREE.BackSide });
        hull.onBeforeCompile = (sh) => {
          sh.uniforms.uOut = { value: outline };
          sh.vertexShader = 'uniform float uOut;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed += normalize(normal) * uOut;');
        };
        mats.push(fill, line, hull);
        const meshes: THREE.Mesh[] = [];
        hnd.traverse((o) => {
          const m = o as THREE.Mesh, mat = m.material as THREE.Material | THREE.Material[] | undefined;
          // Só sólidos: os feixes e as ajudas (transparentes, invisíveis) ficam de fora. Uma peça com vários materiais
          // (ledwall: face e lados) conta se algum for sólido.
          if (m.isMesh && mat && (Array.isArray(mat) ? mat : [mat]).some((x) => x.visible && (!x.transparent || x.opacity >= 0.5))) meshes.push(m);
        });
        // Linhas sólidas do próprio objeto (diagonais do truss, por exemplo) entram no desenho, na cor do traço.
        hnd.traverse((o) => {
          const l = o as THREE.Line, mat = l.material as THREE.Material | undefined;
          if ((l.isLine || (l as unknown as { isLineSegments?: boolean }).isLineSegments) && mat && !Array.isArray(mat) && mat.visible && !mat.transparent) {
            savedLines.push({ l, mat, mask: l.layers.mask });
            l.material = line; l.layers.set(LAYER);
          }
        });
        for (const m of meshes) {
          saved.push({ m, mat: m.material, mask: m.layers.mask });
          m.material = fill; m.layers.set(LAYER);
          if ((m as unknown as { isInstancedMesh?: boolean }).isInstancedMesh) continue;
          let eg = edges.get(m.geometry);
          if (!eg) { eg = new THREE.EdgesGeometry(m.geometry, 28); edges.set(m.geometry, eg); }
          const ls = new THREE.LineSegments(eg, line);
          ls.layers.set(LAYER);
          m.add(ls); added.push(ls);
          if (m.geometry.getAttribute('normal')) {
            const hm = new THREE.Mesh(m.geometry, hull);
            hm.layers.set(LAYER);
            m.add(hm); added.push(hm);
          }
        }
      }
      r.toneMapping = THREE.NoToneMapping;
      r.setClearColor(0xffffff);
      r.setPixelRatio(1); r.setSize(W, H, false);
      r.render(this.scene, cam);
      return r.domElement.toDataURL('image/png');
    } finally {
      for (const ls of added) ls.parent?.remove(ls);
      for (const s of saved) { s.m.material = s.mat; s.m.layers.mask = s.mask; }
      for (const s of savedLines) { s.l.material = s.mat; s.l.layers.mask = s.mask; }
      for (const eg of edges.values()) eg.dispose();
      for (const m of mats) m.dispose();
      r.toneMapping = keep.tone; r.setClearColor(keep.clear); r.setPixelRatio(keep.ratio);
      this.resize();
    }
  }

  /**
   * Imagem de apresentação do projeto (JPEG): vista de três quartos a enquadrar tudo, com sombras e sem as ajudas
   * de edição (grelha, gizmo, caixas de seleção). É a mesma cena da vista 3D, não um render fotográfico.
   */
  renderPresentation(width: number, height: number): string {
    const r = this.renderer, box = new THREE.Box3();
    // Enquadra pelos sólidos (corpos, ledwalls, truss, palcos); os feixes e as ajudas transparentes não contam.
    for (const hnd of this.handles.values()) if (hnd.visible) hnd.traverse((o) => {
      const m = o as THREE.Mesh, mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (m.isMesh && mat && (Array.isArray(mat) ? mat : [mat]).some((x) => x.visible && !x.transparent)) box.expandByObject(m);
    });
    if (box.isEmpty()) box.set(new THREE.Vector3(-3, 0, -3), new THREE.Vector3(3, 3, 3));
    const center = box.getCenter(new THREE.Vector3()), radius = Math.max(2, box.getSize(new THREE.Vector3()).length() / 2);
    const cam = new THREE.PerspectiveCamera(34, width / height, 0.1, radius * 40);
    const az = (32 * Math.PI) / 180, el = (20 * Math.PI) / 180, dist = (radius / Math.sin((34 * Math.PI) / 360)) * 0.78;
    cam.position.set(center.x + dist * Math.sin(az) * Math.cos(el), Math.max(1.2, center.y + dist * Math.sin(el)), center.z + dist * Math.cos(az) * Math.cos(el));
    cam.lookAt(center.x, center.y * 0.9, center.z);
    // Estado a repor no fim.
    const keep = { ratio: r.getPixelRatio(), clear: r.getClearColor(new THREE.Color()).getHex(), grid: this.grid.visible, obj: this.gizmo.object, tone: r.toneMapping, expo: r.toneMappingExposure,
      shadows: r.shadowMap.enabled, sunCast: this.sun.castShadow, sunPos: this.sun.position.clone(),
      bg: this.scene.background, env: this.scene.environment, catcher: this.catcher?.visible ?? false, mapSize: this.sun.shadow.mapSize.x };
    const touched: { m: THREE.Mesh; cast: boolean; recv: boolean }[] = [];
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(radius * 30, radius * 30), new THREE.MeshLambertMaterial({ color: 0x2b2f36 }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(center.x, -0.004, center.z); floor.receiveShadow = true;
    const refresh = () => this.scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined; for (const x of Array.isArray(m) ? m : m ? [m] : []) x.needsUpdate = true; });
    try {
      this.grid.visible = false;
      // A fotografia tem o seu próprio aspeto: sem fundo em gradiente, ambiente nem sombra de contacto.
      this.scene.background = null; this.scene.environment = null;
      if (this.catcher) this.catcher.visible = false;
      if (keep.obj) this.gizmo.detach();
      for (const b of this.extraBoxes) b.visible = false;
      this.scene.add(floor);
      this.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || m === floor) return;
        const mat = m.material as THREE.Material;
        const solid = !Array.isArray(mat) && !mat.transparent && mat.opacity >= 1 && mat.visible && (mat as THREE.MeshLambertMaterial).isMeshLambertMaterial === true;
        touched.push({ m, cast: m.castShadow, recv: m.receiveShadow });
        m.castShadow = solid; m.receiveShadow = solid;
      });
      r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
      this.sun.castShadow = true;
      this.sun.position.set(center.x + radius * 0.9, radius * 2.2 + center.y, center.z + radius * 1.3);
      this.sun.target.position.copy(center); this.sun.target.updateMatrixWorld();
      const sc = this.sun.shadow.camera as THREE.OrthographicCamera;
      sc.left = -radius * 1.6; sc.right = radius * 1.6; sc.top = radius * 1.6; sc.bottom = -radius * 1.6; sc.near = 0.1; sc.far = radius * 8; sc.updateProjectionMatrix();
      this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0015;
      r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15;
      r.setClearColor(0x191c21);
      r.setPixelRatio(1); r.setSize(width, height, false);
      refresh();
      r.render(this.scene, cam);
      return r.domElement.toDataURL('image/jpeg', 0.9);
    } finally {
      this.scene.remove(floor); floor.geometry.dispose(); (floor.material as THREE.Material).dispose();
      for (const t of touched) { t.m.castShadow = t.cast; t.m.receiveShadow = t.recv; }
      r.shadowMap.enabled = keep.shadows; this.sun.castShadow = keep.sunCast; this.sun.position.copy(keep.sunPos);
      this.sun.target.position.set(0, 0, 0); this.sun.target.updateMatrixWorld();
      r.toneMapping = keep.tone; r.toneMappingExposure = keep.expo; r.setClearColor(keep.clear);
      this.scene.background = keep.bg; this.scene.environment = keep.env;
      if (this.catcher) this.catcher.visible = keep.catcher;
      if (this.sun.shadow.mapSize.x !== keep.mapSize) { this.sun.shadow.mapSize.set(keep.mapSize, keep.mapSize); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
      this.applyStyle();
      this.grid.visible = keep.grid;
      for (const b of this.extraBoxes) b.visible = true;
      if (keep.obj) this.gizmo.attach(keep.obj);
      r.setPixelRatio(keep.ratio);
      refresh();
      this.resize();
    }
  }
}
