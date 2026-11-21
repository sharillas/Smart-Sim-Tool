// Projetor desenhado em 3D: corpo com cantos arredondados, painel frontal, lente com anéis e vidro,
// e os detalhes do chassis (UDX/UDM, F80, FLM, RLM, HDX) ou os genéricos quando o modelo não tem chassis definido.
// O frame de rigging do fabricante desenha-se em tubo, às medidas da base de dados, à volta do corpo.
// A origem é o centro ótico da lente; o corpo fica atrás (+Z). Formas às medidas oficiais, sem pretensão de CAD exato.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { DbFrame, DbProjector } from '../core/db';

/** Cores de chassis por marca (aproximadas). */
const SHELL: Record<string, number> = { Barco: 0x2b2e33, Christie: 0x24262a, Panasonic: 0x1c1d20, Epson: 0xe6e7e9, Sony: 0xd9dbde };
/** O FLM tem a carcaça cinzenta clara dentro do quadro preto. */
const CHASSIS_SHELL: Partial<Record<NonNullable<DbProjector['chassis']>, number>> = { flm: 0x8a9199 };

const shared = new Map<string, THREE.Material>();
function mat(key: string, make: () => THREE.Material): THREE.Material {
  let m = shared.get(key);
  if (!m) { m = make(); m.userData.shared = true; shared.set(key, m); }
  return m;
}

function labelTexture(text: string, light: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(0,0,0,0)';
  g.fillRect(0, 0, 256, 64);
  g.font = '700 38px Segoe UI, Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = light ? '#3a3f47' : '#c9ced6';
  g.fillText(text.toUpperCase(), 128, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface ProjectorMesh {
  group: THREE.Group;
  /** Muda a cor de destaque (anel, LED) e o estado ligado/desligado. */
  setState(color: string, on: boolean): void;
}

interface Kit {
  g: THREE.Group;
  w: number; h: number; d: number;
  /** Z da face da frente do corpo. */
  front: number;
  shell: THREE.Material; dark: THREE.Material; metal: THREE.Material; chrome: THREE.Material; frame: THREE.Material;
  box(w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material): THREE.Mesh;
  tube(a: [number, number, number], b: [number, number, number], r: number, m: THREE.Material): THREE.Mesh;
}

const UP = new THREE.Vector3(0, 1, 0);

function makeKit(g: THREE.Group, w: number, h: number, d: number, front: number, shell: THREE.Material): Kit {
  const dark = mat('dark', () => new THREE.MeshStandardMaterial({ color: 0x0d0f12, roughness: 0.8, metalness: 0.2 }));
  const metal = mat('metal', () => new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.35, metalness: 0.8 }));
  const chrome = mat('chrome', () => new THREE.MeshStandardMaterial({ color: 0x9aa1ab, roughness: 0.25, metalness: 0.9 }));
  const frame = mat('frame', () => new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.5, metalness: 0.6 }));
  return {
    g, w, h, d, front, shell, dark, metal, chrome, frame,
    box(bw, bh, bd, x, y, z, m) {
      const o = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), m);
      o.position.set(x, y, z);
      g.add(o);
      return o;
    },
    tube(a, b, r, m) {
      const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), dir = B.clone().sub(A), len = dir.length();
      const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), m);
      o.position.copy(A).addScaledVector(dir, 0.5);
      o.quaternion.setFromUnitVectors(UP, dir.normalize());
      g.add(o);
      return o;
    },
  };
}

/** Grelha de lâminas num lado do corpo (side = ±1), entre z0 e z1 (frações da profundidade) e y0..y1 (frações da altura). */
function sideVents(k: Kit, z0: number, z1: number, y0: number, y1: number): void {
  const n = Math.max(4, Math.round(((z1 - z0) * k.d) / 0.045)), hh = (y1 - y0) * k.h;
  for (const side of [-1, 1]) {
    k.box(0.004, hh + 0.02, (z1 - z0) * k.d + 0.02, side * (k.w / 2 + 0.0005), ((y0 + y1) / 2 - 0.5) * k.h, k.front + ((z0 + z1) / 2) * k.d, k.dark);
    for (let i = 0; i < n; i++)
      k.box(0.008, hh, ((z1 - z0) * k.d) / n / 2.2, side * (k.w / 2 + 0.003), ((y0 + y1) / 2 - 0.5) * k.h, k.front + (z0 + ((i + 0.5) * (z1 - z0)) / n) * k.d, k.metal);
  }
}

/** Pega em U por cima do corpo, ao longo da profundidade, na posição lateral x. */
function topHandle(k: Kit, x: number, z0: number, z1: number, rise: number, r = 0.012): void {
  const y = k.h / 2;
  k.tube([x, y, k.front + z0 * k.d], [x, y + rise, k.front + z0 * k.d], r, k.frame);
  k.tube([x, y, k.front + z1 * k.d], [x, y + rise, k.front + z1 * k.d], r, k.frame);
  k.tube([x, y + rise, k.front + z0 * k.d], [x, y + rise, k.front + z1 * k.d], r, k.frame);
}

/** Caixa em tubo com as arestas de uma caixa w × h × d centrada em (0, cy, cz). */
function tubeCage(k: Kit, w: number, h: number, d: number, cy: number, cz: number, r: number, m: THREE.Material): void {
  const X = [-w / 2, w / 2], Y = [cy - h / 2, cy + h / 2], Z = [cz - d / 2, cz + d / 2];
  for (const y of Y) for (const z of Z) k.tube([X[0], y, z], [X[1], y, z], r, m);
  for (const x of X) for (const z of Z) k.tube([x, Y[0], z], [x, Y[1], z], r, m);
  for (const x of X) for (const y of Y) k.tube([x, y, Z[0]], [x, y, Z[1]], r, m);
  // Nós nos cantos.
  const node = new THREE.BoxGeometry(r * 3, r * 3, r * 3);
  for (const x of X) for (const y of Y) for (const z of Z) { const o = new THREE.Mesh(node, m); o.position.set(x, y, z); k.g.add(o); }
}

/** Quatro pontos de rigging (casquilhos para clamp) em cima de uma caixa de frame. */
function rigPoints(k: Kit, w: number, d: number, top: number, cz: number, m: THREE.Material): void {
  const geo = new THREE.CylinderGeometry(0.024, 0.024, 0.03, 14);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const o = new THREE.Mesh(geo, m);
    o.position.set(sx * w * 0.32, top + 0.015, cz + sz * d * 0.3);
    k.g.add(o);
  }
}

// ── Detalhes por chassis ───────────────────────────────────────────────────

/** UDX e UDM: grandes entradas de ar laterais, pegas embutidas nos quatro cantos e painel de teclas atrás. */
function udx(k: Kit, compact: boolean): void {
  sideVents(k, 0.12, 0.88, 0.14, 0.86);
  // Pegas: uma barra em cada canto, na horizontal, a meia altura.
  for (const sx of [-1, 1]) for (const z of compact ? [0.14, 0.86] : [0.1, 0.9]) {
    const x = sx * (k.w / 2 + 0.012), zz = k.front + z * k.d;
    k.tube([x, -k.h * 0.18, zz], [x, k.h * 0.18, zz], 0.011, k.chrome);
  }
  // Tampa superior com rebaixo e painel de estado atrás.
  k.box(k.w * 0.72, 0.006, k.d * 0.6, 0, k.h / 2 + 0.002, k.front + k.d * 0.5, k.dark);
  k.box(k.w * 0.34, k.h * 0.3, 0.006, compact ? k.w * 0.2 : 0, 0, k.front + k.d + 0.002, k.dark);
}

/** F80: baixo e largo, grelha contínua na frente e saída de ar a toda a largura atrás. */
function f80(k: Kit): void {
  const rows = 6;
  for (const sx of [-1, 1])
    for (let i = 0; i < rows; i++)
      k.box(k.w * 0.26, 0.007, 0.008, sx * k.w * 0.32, -k.h * 0.3 + (i * k.h * 0.6) / (rows - 1), k.front - 0.006, k.metal);
  sideVents(k, 0.3, 0.9, 0.25, 0.75);
  k.box(k.w * 0.9, k.h * 0.5, 0.006, 0, 0, k.front + k.d + 0.002, k.dark);
  // Chanfro do topo: faixa mais clara à frente.
  k.box(k.w * 0.96, 0.005, k.d * 0.12, 0, k.h / 2 + 0.001, k.front + k.d * 0.07, k.chrome);
}

/** FLM: carcaça alta dentro de um quadro tubular integrado, com pegas e quatro pontos de rigging. */
function flm(k: Kit): void {
  const r = 0.022;
  tubeCage(k, k.w - 2 * r, k.h - 2 * r, k.d - 2 * r, 0, k.front + k.d / 2, r, k.frame);
  rigPoints(k, k.w, k.d, k.h / 2, k.front + k.d / 2, k.chrome);
  // Travessas do quadro por baixo e pegas laterais.
  for (const z of [0.33, 0.67]) k.tube([-k.w / 2 + r, -k.h / 2 + r, k.front + z * k.d], [k.w / 2 - r, -k.h / 2 + r, k.front + z * k.d], r * 0.8, k.frame);
  for (const sx of [-1, 1]) k.tube([sx * (k.w / 2 - r), 0, k.front + k.d * 0.25], [sx * (k.w / 2 - r), 0, k.front + k.d * 0.75], 0.014, k.chrome);
  sideVents(k, 0.2, 0.8, 0.2, 0.8);
  // Casa da lâmpada atrás.
  k.box(k.w * 0.5, k.h * 0.55, 0.008, 0, -k.h * 0.05, k.front + k.d + 0.001, k.dark);
}

/** RLM: compacto, mais largo do que fundo, com as duas tampas de lâmpada em cima e ventilação lateral. */
function rlm(k: Kit): void {
  sideVents(k, 0.2, 0.85, 0.25, 0.75);
  for (const sx of [-1, 1]) k.box(k.w * 0.26, 0.006, k.d * 0.3, sx * k.w * 0.22, k.h / 2 + 0.002, k.front + k.d * 0.72, k.dark);
  k.box(k.w * 0.5, k.h * 0.45, 0.006, 0, 0, k.front + k.d + 0.002, k.dark);
}

/** HDX: alto e estreito, com pega de transporte em cima e ecrã LCD atrás. */
function hdx(k: Kit): void {
  sideVents(k, 0.15, 0.85, 0.2, 0.8);
  topHandle(k, 0, 0.3, 0.7, 0.045, 0.014);
  k.box(k.w * 0.4, k.h * 0.22, 0.006, 0, k.h * 0.2, k.front + k.d + 0.002, k.dark);
}

/** Sem chassis definido: grelhas simples e, nos projetores pesados, pegas de transporte. */
function generic(k: Kit, kg: number): void {
  const slats = Math.max(4, Math.round(k.d / 0.06));
  for (const side of [-1, 1])
    for (let i = 0; i < slats; i++)
      k.box(0.006, k.h * 0.5, (k.d * 0.5) / slats / 2, side * (k.w / 2 + 0.001), 0, k.front + k.d * 0.25 + ((i + 0.5) * k.d * 0.5) / slats, k.dark);
  for (const side of [-1, 1])
    for (let i = 0; i < 5; i++)
      k.box(k.w * 0.18, 0.006, 0.006, side * k.w * 0.33, -k.h * 0.28 + (i * k.h * 0.56) / 4, k.front - 0.012, k.metal);
  if (kg > 40) {
    const handle = new THREE.TorusGeometry(Math.min(0.07, k.d * 0.1), 0.012, 8, 16, Math.PI);
    for (const side of [-1, 1]) {
      const m = new THREE.Mesh(handle, k.chrome);
      m.rotation.y = Math.PI / 2;
      m.position.set(side * k.w * 0.38, k.h / 2, k.front + k.d * 0.5);
      k.g.add(m);
    }
  }
}

/** Frame de rigging do fabricante: caixa em tubo às medidas por fora, centrada no corpo, com pontos de fixação. */
function rigFrame(k: Kit, f: DbFrame): void {
  const r = 0.02, cz = k.front + k.d / 2;
  tubeCage(k, f.w - 2 * r, f.h - 2 * r, f.d - 2 * r, 0, cz, r, k.frame);
  // Travessas em cima e em baixo, onde o projetor aperta e onde se penduram os clamps.
  for (const y of [-f.h / 2 + r, f.h / 2 - r])
    for (const z of [-0.25, 0.25]) k.tube([-f.w / 2 + r, y, cz + z * f.d], [f.w / 2 - r, y, cz + z * f.d], r * 0.8, k.frame);
  rigPoints(k, f.w, f.d, f.h / 2, cz, k.chrome);
  // Apoios entre o frame e o corpo.
  for (const sx of [-1, 1]) for (const z of [-0.25, 0.25])
    k.tube([sx * k.w * 0.3, -f.h / 2 + r, cz + z * f.d], [sx * k.w * 0.3, -k.h / 2, cz + z * f.d], 0.012, k.metal);
}

export function buildProjectorModel(p: DbProjector | undefined, frame?: DbFrame): ProjectorMesh {
  const body = p?.body ?? { w: 0.5, h: 0.2, d: 0.5 };
  const brand = p?.brand ?? '';
  const chassis = p?.chassis;
  const shellColor = (chassis && CHASSIS_SHELL[chassis]) ?? SHELL[brand] ?? 0x2b2e33;
  const light = new THREE.Color(shellColor).getHSL({ h: 0, s: 0, l: 0 }).l > 0.5;
  const { w, h, d } = body;
  const g = new THREE.Group();

  const shell = mat(`shell${shellColor}`, () => new THREE.MeshStandardMaterial({ color: shellColor, roughness: 0.55, metalness: 0.25 }));
  // Corpo: começa um pouco atrás da lente. No FLM a carcaça fica dentro do quadro.
  const front = Math.min(0.06, d * 0.08);
  const k = makeKit(g, w, h, d, front, shell);
  const inset = chassis === 'flm' ? 0.05 : 0;
  const r = Math.min(w, h, d) * (chassis === 'f80' ? 0.07 : 0.12);
  const box = new THREE.Mesh(new RoundedBoxGeometry(w - inset, h - inset, d - inset, 3, r), shell);
  box.position.z = front + d / 2;
  g.add(box);

  // Painel frontal recuado e mais escuro.
  k.box((w - inset) * 0.94, (h - inset) * 0.86, 0.012, 0, 0, front + inset / 2 - 0.004, k.dark);

  if (chassis === 'udx') udx(k, false);
  else if (chassis === 'udm') udx(k, true);
  else if (chassis === 'f80') f80(k);
  else if (chassis === 'flm') flm(k);
  else if (chassis === 'rlm') rlm(k);
  else if (chassis === 'hdx') hdx(k);
  else generic(k, p?.kg ?? 0);

  // Lente: perfil torneado com anéis, saindo para a frente (−Z).
  const R = Math.min(h * 0.36, w * 0.18);
  const L = Math.max(0.08, Math.min(0.3, R * 1.6));
  const prof = [
    [R * 1.05, 0], [R * 1.05, L * 0.12], [R * 0.95, L * 0.16], [R * 0.95, L * 0.55], [R * 1.02, L * 0.58],
    [R * 1.02, L * 0.78], [R * 0.92, L * 0.82], [R * 0.92, L], [R * 0.7, L],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const barrel = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), k.metal);
  barrel.rotation.x = -Math.PI / 2;
  barrel.position.z = front;
  g.add(barrel);
  const zoomRing = new THREE.Mesh(new THREE.TorusGeometry(R * 1.0, R * 0.04, 8, 40), k.chrome);
  zoomRing.position.z = front - L * 0.58;
  g.add(zoomRing);

  const glassMat = new THREE.MeshStandardMaterial({ color: 0x0a1220, roughness: 0.05, metalness: 0.4, emissive: 0x000000 });
  const glass = new THREE.Mesh(new THREE.CircleGeometry(R * 0.72, 40), glassMat);
  glass.rotation.y = Math.PI;
  glass.position.z = front - L + 0.002;
  g.add(glass);
  const accentMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const accent = new THREE.Mesh(new THREE.TorusGeometry(R * 0.78, R * 0.035, 8, 40), accentMat);
  accent.position.z = front - L + 0.004;
  g.add(accent);

  // Faixa de estado (LED) no topo e etiqueta da marca.
  const ledMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const led = new THREE.Mesh(new THREE.BoxGeometry(w * 0.3, 0.006, 0.02), ledMat);
  led.position.set(0, (h - inset) / 2 + 0.002, front + 0.05 + inset / 2);
  g.add(led);
  if (brand) {
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.4, w * 0.1), new THREE.MeshBasicMaterial({ map: labelTexture(brand, light), transparent: true }));
    tag.rotation.x = -Math.PI / 2;
    tag.position.set(0, (h - inset) / 2 + 0.008, front + d * 0.55);
    g.add(tag);
  }

  // Pés.
  const foot = new THREE.CylinderGeometry(0.018, 0.022, 0.02, 12);
  for (const [x, z] of [[-1, 0.12], [1, 0.12], [-1, 0.88], [1, 0.88]]) {
    const m = new THREE.Mesh(foot, k.dark);
    m.position.set(x * w * 0.4, -h / 2 - 0.01, front + d * z);
    g.add(m);
  }

  if (frame && !frame.integrated) rigFrame(k, frame);

  g.traverse((o) => { (o as THREE.Mesh).castShadow = false; });
  return {
    group: g,
    setState(color: string, on: boolean) {
      accentMat.color.set(on ? color : '#444a55');
      ledMat.color.set(on ? color : '#30343b');
      glassMat.emissive.set(on ? color : '#000000');
      glassMat.emissiveIntensity = on ? 0.55 : 0;
    },
  };
}
