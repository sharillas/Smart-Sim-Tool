// Separador «Catálogo»: todos os projetores da base de dados em 3D, por marca, com lente e frame, e uma visita guiada.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { frameOf } from '../core/db';
import type { DbProjector } from '../core/db';
import { catalogCamera, catalogLabel, catalogLayout } from '../core/catalogview';
import type { CatalogSlot } from '../core/catalogview';
import { lensOptics } from '../core/projectoroptics';
import { sectionColor } from '../core/visualstyle';
import { AppCtx, Tab, h } from './dom';
import { buildProjectorModel } from './projectorModel';

const TOUR_MS = 14000;
const OPTICS_NAME = { standard: '', ust: ' · ótica UST', ust90: ' · ótica UST 90°', mirror: ' · ótica de espelho' } as const;

export function createCatalogTab(host: HTMLElement, ctx: AppCtx): Tab {
  let built = false;
  let renderer: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, controls: OrbitControls;
  let stage: HTMLElement, list: HTMLElement, label: HTMLElement, empty: HTMLElement, countEl: HTMLElement;
  let models: THREE.Group;
  let slots: CatalogSlot[] = [];
  let brand = '', query = '';
  let tourStart = 0;
  let raf = 0;

  const lensOf = (p: DbProjector) => { const ls = ctx.cat.lensesFor(p); return ls[Math.floor(ls.length / 2)]; };
  const shown = (): DbProjector[] => {
    const q = query.trim().toLowerCase();
    return ctx.cat.db.projectors.filter((p) => (!brand || p.brand === brand) && (!q || `${p.brand} ${p.model} ${p.series ?? ''}`.toLowerCase().includes(q)));
  };

  function setLabel(p: DbProjector | undefined): void {
    if (!p) { label.hidden = true; return; }
    const l = lensOf(p), { title, sub } = catalogLabel(p.brand, p.model, l ? `${l.model}${OPTICS_NAME[lensOptics(l.type)]}` : '');
    label.replaceChildren(h('b', {}, title), h('span', {}, sub));
    label.hidden = false;
  }

  function focusOn(slot: CatalogSlot): void {
    tourStart = 0;
    controls.target.set(slot.x, 0.25, slot.z);
    cam.position.set(slot.x + 0.6 + slot.w * 0.6, 0.9 + slot.w * 0.4, slot.z + 1.8 + slot.w * 1.6);
    controls.update();
    setLabel(ctx.cat.projector(slot.id));
  }

  /** Reconstrói as peças pelo filtro atual. */
  function rebuild(): void {
    for (const c of [...models.children]) {
      models.remove(c);
      c.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); });
    }
    const ps = shown();
    slots = catalogLayout(ps.map((p) => ({ id: p.id, brand: p.brand, body: p.body, frame: frameOf(p, {}) ? { w: frameOf(p, {})!.w, d: frameOf(p, {})!.d } : undefined })));
    for (const s of slots) {
      const p = ps.find((x) => x.id === s.id)!;
      const m = buildProjectorModel(p, frameOf(p, {}), lensOf(p));
      m.setState('#3fb6ff', true);
      m.group.position.set(s.x, p.body.h / 2 + 0.02, s.z);
      models.add(m.group);
    }
    empty.hidden = ps.length > 0;
    countEl.textContent = `${ps.length} de ${ctx.cat.db.projectors.length} projetores`;
    list.replaceChildren(...slots.map((s) => {
      const p = ps.find((x) => x.id === s.id)!;
      return h('button', { class: 'cg-item', onclick: () => focusOn(s) }, h('b', {}, p.model), h('small', {}, `${p.brand} · ${p.lumens.toLocaleString('pt-PT')} lm · ${p.res[0]}×${p.res[1]}`));
    }));
    if (slots.length) { const first = [...slots].sort((a, b) => a.row - b.row || a.x - b.x)[0]; focusOn(first); } else setLabel(undefined);
  }

  function tick(): void {
    raf = requestAnimationFrame(tick);
    if (!host.offsetParent) return;  // separador escondido: não desenha
    const w = stage.clientWidth, hgt = stage.clientHeight;
    if (w && hgt && (renderer.domElement.width !== Math.round(w * renderer.getPixelRatio()) || renderer.domElement.height !== Math.round(hgt * renderer.getPixelRatio()))) {
      renderer.setSize(w, hgt, false);
      cam.aspect = w / hgt;
      cam.updateProjectionMatrix();
    }
    if (tourStart) {
      const t = (performance.now() - tourStart) / TOUR_MS;
      if (t >= 1) tourStart = 0;
      else {
        const c = catalogCamera(t, slots);
        cam.position.set(c.pos[0] + 0.5, c.pos[1] + 0.3, c.pos[2]);
        controls.target.set(c.target[0], 0.25, c.target[2]);
        const near = slots.filter((s) => s.row === 0).sort((a, b) => Math.abs(a.x - c.target[0]) - Math.abs(b.x - c.target[0]))[0];
        if (near) setLabel(ctx.cat.projector(near.id));
      }
    }
    controls.update();
    renderer.render(scene, cam);
  }

  function build(): void {
    const brands = [...new Set(ctx.cat.db.projectors.map((p) => p.brand))];
    const search = h('input', { type: 'search', placeholder: 'Procurar marca ou modelo' }) as HTMLInputElement;
    search.addEventListener('input', () => { query = search.value; rebuild(); });
    const sel = h('select', {}, h('option', { value: '' }, 'Todas as marcas'), ...brands.map((b) => h('option', { value: b }, b))) as HTMLSelectElement;
    sel.addEventListener('change', () => { brand = sel.value; rebuild(); });
    countEl = h('small', {});
    list = h('div', { class: 'cg-list' });
    const tour = h('button', { class: 'primary', onclick: () => { if (slots.length) tourStart = performance.now(); } }, 'Visita');
    host.replaceChildren(
      h('aside', { class: 'cg-side', style: `--sec:${sectionColor('projetor')}` },
        h('h3', {}, 'Catálogo de projetores'),
        h('div', { class: 'field pfilter' }, search, sel, countEl),
        h('div', { class: 'actions' }, tour),
        list),
      stage = h('div', { class: 'cg-stage' }));
    label = h('div', { class: 'cg-label' });
    empty = h('div', { class: 'cg-empty' }, 'Nenhum projetor corresponde ao filtro.');
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    stage.append(renderer.domElement, label, empty);
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x151922);
    scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.7;
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(-3, 5, 6);
    scene.add(sun);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x1b2029, roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor, new THREE.GridHelper(60, 120, 0x2a3340, 0x1f2530));
    models = new THREE.Group();
    scene.add(models);
    cam = new THREE.PerspectiveCamera(40, 1, 0.05, 200);
    controls = new OrbitControls(cam, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI / 2 - 0.02;
    controls.addEventListener('start', () => { tourStart = 0; });
    built = true;
    rebuild();
    tick();
  }

  return {
    render() { if (!built) build(); },
    reset() { /* o catálogo não guarda nada do projeto */ },
    /** Ao sair do separador: liberta o renderer, o ambiente (PMREM), as geometrias e os materiais; volta a construir ao regressar. */
    dispose() {
      if (!built) return;
      cancelAnimationFrame(raf);
      controls.dispose();
      for (const c of [...models.children]) {
        models.remove(c);
        c.traverse((o) => {
          const m = o as THREE.Mesh;
          m.geometry?.dispose?.();
          for (const mat of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) mat.dispose();
        });
      }
      scene.environment?.dispose();
      scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); (m.material as THREE.Material | undefined)?.dispose?.(); });
      renderer.dispose();
      renderer.forceContextLoss();
      host.replaceChildren();
      built = false;
    },
  };
}
