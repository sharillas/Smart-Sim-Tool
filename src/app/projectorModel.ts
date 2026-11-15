// Projetor desenhado em 3D: corpo com cantos arredondados, painel frontal, lente com anéis e vidro,
// grelhas de ventilação, pés e pegas nos modelos grandes. A origem é o centro ótico da lente; o corpo fica atrás (+Z).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { DbProjector } from '../core/db';

/** Cores de chassis por marca (aproximadas). */
const SHELL: Record<string, number> = { Barco: 0x2b2e33, Christie: 0x24262a, Panasonic: 0x1c1d20, Epson: 0xe6e7e9, Sony: 0xd9dbde };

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

export function buildProjectorModel(p: DbProjector | undefined): ProjectorMesh {
  const body = p?.body ?? { w: 0.5, h: 0.2, d: 0.5 };
  const brand = p?.brand ?? '';
  const shellColor = SHELL[brand] ?? 0x2b2e33;
  const light = new THREE.Color(shellColor).getHSL({ h: 0, s: 0, l: 0 }).l > 0.5;
  const { w, h, d } = body;
  const g = new THREE.Group();

  const shell = mat(`shell${shellColor}`, () => new THREE.MeshStandardMaterial({ color: shellColor, roughness: 0.55, metalness: 0.25 }));
  const dark = mat('dark', () => new THREE.MeshStandardMaterial({ color: 0x0d0f12, roughness: 0.8, metalness: 0.2 }));
  const metal = mat('metal', () => new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.35, metalness: 0.8 }));
  const chrome = mat('chrome', () => new THREE.MeshStandardMaterial({ color: 0x9aa1ab, roughness: 0.25, metalness: 0.9 }));

  // Corpo: começa um pouco atrás da lente.
  const front = Math.min(0.06, d * 0.08);
  const r = Math.min(w, h, d) * 0.12;
  const box = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), shell);
  box.position.z = front + d / 2;
  g.add(box);

  // Painel frontal recuado e mais escuro.
  const face = new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, h * 0.86, 0.012), dark);
  face.position.z = front - 0.004;
  g.add(face);

  // Grelhas de ventilação nos lados e na frente.
  const slats = Math.max(4, Math.round(d / 0.06));
  const slat = new THREE.BoxGeometry(0.006, h * 0.5, (d * 0.5) / slats / 2);
  for (const side of [-1, 1])
    for (let i = 0; i < slats; i++) {
      const m = new THREE.Mesh(slat, dark);
      m.position.set(side * (w / 2 + 0.001), 0, front + d * 0.25 + ((i + 0.5) * d * 0.5) / slats);
      g.add(m);
    }
  const fs = new THREE.BoxGeometry(w * 0.18, 0.006, 0.006);
  for (const side of [-1, 1])
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(fs, metal);
      m.position.set(side * w * 0.33, -h * 0.28 + (i * h * 0.56) / 4, front - 0.012);
      g.add(m);
    }

  // Lente: perfil torneado com anéis, saindo para a frente (−Z).
  const R = Math.min(h * 0.36, w * 0.18);
  const L = Math.max(0.08, Math.min(0.3, R * 1.6));
  const prof = [
    [R * 1.05, 0], [R * 1.05, L * 0.12], [R * 0.95, L * 0.16], [R * 0.95, L * 0.55], [R * 1.02, L * 0.58],
    [R * 1.02, L * 0.78], [R * 0.92, L * 0.82], [R * 0.92, L], [R * 0.7, L],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const barrel = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), metal);
  barrel.rotation.x = -Math.PI / 2;
  barrel.position.z = front;
  g.add(barrel);
  const ringGeo = new THREE.TorusGeometry(R * 1.0, R * 0.04, 8, 40);
  const zoomRing = new THREE.Mesh(ringGeo, chrome);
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
  led.position.set(0, h / 2 + 0.002, front + 0.05);
  g.add(led);
  if (brand) {
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.4, w * 0.1), new THREE.MeshBasicMaterial({ map: labelTexture(brand, light), transparent: true }));
    tag.rotation.x = -Math.PI / 2;
    tag.position.set(0, h / 2 + 0.003, front + d * 0.55);
    g.add(tag);
  }

  // Pés.
  const foot = new THREE.CylinderGeometry(0.018, 0.022, 0.02, 12);
  for (const [x, z] of [[-1, 0.12], [1, 0.12], [-1, 0.88], [1, 0.88]]) {
    const m = new THREE.Mesh(foot, dark);
    m.position.set(x * w * 0.4, -h / 2 - 0.01, front + d * z);
    g.add(m);
  }

  // Pegas de transporte nos projetores pesados (> 40 kg).
  if ((p?.kg ?? 0) > 40) {
    const handle = new THREE.TorusGeometry(Math.min(0.07, d * 0.1), 0.012, 8, 16, Math.PI);
    for (const side of [-1, 1]) {
      const m = new THREE.Mesh(handle, chrome);
      m.rotation.y = Math.PI / 2;
      m.position.set(side * w * 0.38, h / 2, front + d * 0.5);
      g.add(m);
    }
  }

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
