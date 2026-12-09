// Definições da aplicação, monitor do sistema (GPU/CPU/RAM/FPS) e janela de Definições.
// Na app instalada os dados vêm do processo principal (window.smartsimHost); no browser usa o que a página sabe.
import type { Catalog } from '../core/db';
import { h, labelled } from './dom';
import type { Quality, Units, Viewport } from './viewport';
import type { Look } from '../core/visualstyle';

declare const __APP_VERSION__: string;
export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

export interface AppSettings {
  // Só mudam depois de reiniciar (aplicadas pelo Electron ao arrancar).
  gpuPref: 'high' | 'low' | 'auto';
  angle: 'auto' | 'd3d11' | 'd3d9' | 'gl' | 'vulkan';
  hwAccel: boolean;
  // Aplicadas logo.
  monitor: boolean;
  showSys: boolean;
  quality: Quality;
  /** Aspeto da vista 3D: realista (ambiente, gradiente, sombras) ou técnico (o de sempre). */
  look: Look;
  shadowRes: number;
  fpsLimit: number;
  beamGain: number;
  units: Units;
  defProjector: string;
  defAmbientLux: number;
  defMainsV: number;
  /** Grava o projeto sozinho (para recuperar ao abrir a app). */
  autosave: boolean;
  /** Passo das setas a mover objetos (m). */
  nudgeStep: number;
}

export const SETTINGS_DEFAULTS: AppSettings = {
  gpuPref: 'high', angle: 'auto', hwAccel: true, monitor: true, showSys: true,
  quality: 'med', look: 'realista', shadowRes: 768, fpsLimit: 0, beamGain: 100, units: 'm',
  defProjector: 'pt-rq25k', defAmbientLux: 5, defMainsV: 230, autosave: true, nudgeStep: 0.05,
};
const RESTART: (keyof AppSettings)[] = ['gpuPref', 'angle', 'hwAccel'];
const KEY = 'smartsim.settings.v1';

interface Metrics { cpu: number | null; ramTotal: number; ramFree: number; appCpu: number; appMem: number; gpu: number | null; vram: number | null }
interface GpuDevice { vendorId: number; deviceId: number; active: boolean; driverVersion: string; description: string }
interface SysInfo {
  app: string; platform: string; cpuModel: string; cores: number; ramTotal: number; electron: string; chrome: string;
  featureStatus: Record<string, string>; gpuDevices: GpuDevice[]; glRenderer: string; boot: Partial<AppSettings>;
}
interface Host {
  metrics(): Promise<Metrics>;
  systemInfo(): Promise<SysInfo>;
  getSettings(): Promise<Partial<AppSettings>>;
  setSettings(s: Partial<AppSettings>): Promise<Partial<AppSettings>>;
  relaunch(): Promise<void>;
  openLogs(): Promise<void>;
  log(...a: unknown[]): void;
  displays?(): Promise<import('./ledOutput').DisplayInfo[]>;
  autosave?(json: string): Promise<boolean>;
  loadAutosave?(): Promise<string | null>;
  ndiStatus?(): Promise<{ available: boolean; error: string; runtime?: string }>;
  ndiStart?(id: string, name: string): Promise<{ ok: boolean; error?: string }>;
  ndiFrame?(id: string, w: number, h: number, fps: number, data: Uint8Array): Promise<{ ok: boolean; error?: string; connections?: number }>;
  ndiStop?(id: string): Promise<boolean>;
  pixeraCall?(host: string, port: number, calls: { method: string; params?: Record<string, unknown> }[]): Promise<{ ok: boolean; error?: string; results: { result?: unknown; error?: string }[] }>;
}
export const host: Host | undefined = (window as unknown as { smartsimHost?: Host }).smartsimHost;

const VENDOR: Record<number, string> = { 0x10de: 'NVIDIA', 0x1002: 'AMD', 0x1022: 'AMD', 0x8086: 'Intel', 0x13b5: 'ARM', 0x5143: 'Qualcomm', 0x106b: 'Apple', 0x1414: 'Microsoft' };

/** «ANGLE (AMD, AMD Radeon PRO W6800 (0x000073A3) Direct3D11 vs_5_0 ps_5_0, D3D11)» → «AMD Radeon PRO W6800». */
export function prettyGpu(s: string): string {
  const m = /ANGLE \(([^,]+),\s*(.+?)\s*(?:\(0x[0-9a-f]+\))?\s*(?:Direct3D.*|OpenGL.*|Vulkan.*)?,\s*([^)]+)\)\s*$/i.exec(s || '');
  return m ? m[2].trim() : s || '—';
}
const gb = (b: number) => `${(b / 1073741824).toLocaleString('pt-PT', { maximumFractionDigits: 1 })} GB`;

export class SystemPanel {
  settings: AppSettings = { ...SETTINGS_DEFAULTS };
  private info: SysInfo | null = null;
  private last: Partial<Metrics> & { ram?: number | null; fps?: number } = {};
  private timer = 0;
  private onApply: (s: AppSettings) => void = () => {};

  constructor(private box: HTMLElement, private view: Viewport, private cat: Catalog) {}

  async load(onApply: (s: AppSettings) => void): Promise<void> {
    this.onApply = onApply;
    let saved: Partial<AppSettings> = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { /* sem armazenamento */ }
    if (host) { try { saved = { ...saved, ...(await host.getSettings()) }; } catch { /* ignora */ } }
    this.settings = { ...SETTINGS_DEFAULTS, ...saved };
    if (host) host.systemInfo().then((i) => { this.info = i; this.render(); }).catch(() => {});
    this.apply();
    this.poll();
  }

  async save(patch: Partial<AppSettings>): Promise<void> {
    this.settings = { ...this.settings, ...patch };
    try { localStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* ignora */ }
    if (host) { try { await host.setSettings(this.settings); } catch { /* ignora */ } }
    this.apply();
  }

  /** Mudou alguma definição que só vale depois de reiniciar? */
  needsRestart(): boolean {
    const b = this.info?.boot;
    return !!host && !!b && RESTART.some((k) => b[k] !== undefined && b[k] !== this.settings[k]);
  }

  private apply(): void {
    const s = this.settings;
    this.view.setQuality(s.quality);
    this.view.setLook(s.look);
    this.view.setFpsLimit(s.fpsLimit);
    this.view.setShadowRes(s.shadowRes);
    this.view.setBeamGain(s.beamGain / 100);
    this.box.hidden = !s.showSys;
    this.onApply(s);
    this.render();
  }

  private async poll(): Promise<void> {
    clearTimeout(this.timer);
    let m: Partial<Metrics> = {};
    if (host) { try { m = await host.metrics(); } catch { /* ignora */ } }
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
    this.last = {
      ...m,
      ram: m.ramTotal ? 100 * (1 - (m.ramFree ?? 0) / m.ramTotal) : mem ? (100 * mem.usedJSHeapSize) / mem.jsHeapSizeLimit : null,
      fps: this.view.fps(),
    };
    this.render();
    this.timer = window.setTimeout(() => void this.poll(), 1000);
  }

  private render(): void {
    if (this.box.hidden) return;
    const m = this.last, i = this.info;
    const gpu = i?.gpuDevices.find((d) => d.active);
    const gpuName = gpu?.description ? `${VENDOR[gpu.vendorId] ?? ''} ${gpu.description}`.trim() : prettyGpu(i?.glRenderer || this.view.gpuName());
    const nav = navigator as Navigator & { deviceMemory?: number };
    const bar = (label: string, v: number | null | undefined, unit = '%', max = 100, extra = '') => {
      const pct = v == null ? 0 : Math.min(100, (v / max) * 100);
      const cls = label === 'FPS' ? (pct < 40 ? 'crit' : pct < 75 ? 'hot' : '') : pct > 90 ? 'crit' : pct > 75 ? 'hot' : '';
      return [h('span', {}, label), h('div', { class: 'bar' }, h('i', { class: cls, style: `width:${pct}%` })),
        h('span', { title: extra }, v == null ? 'n/d' : `${Math.round(v)}${unit}`)];
    };
    this.box.replaceChildren(
      h('div', { class: 'sysinfo' },
        h('div', { title: gpuName }, h('b', {}, 'GPU '), gpuName),
        h('div', { title: i?.cpuModel ?? '' }, h('b', {}, 'CPU '), i ? `${i.cpuModel} (${i.cores} núcleos)` : `${navigator.hardwareConcurrency} núcleos`),
        h('div', {}, h('b', {}, 'RAM '), i ? gb(i.ramTotal) : nav.deviceMemory ? `≥ ${nav.deviceMemory} GB` : '—'),
        h('div', { class: 'ver' }, `Smart Sim Tool v${APP_VERSION} · BD ${this.cat.db.version}`)),
      h('div', { class: 'mon' },
        ...bar('GPU', m.gpu, '%', 100, m.vram != null ? `VRAM ${m.vram} MB` : 'Só na app instalada (contadores do Windows)'),
        ...bar('CPU', m.cpu, '%', 100, m.appCpu != null ? `Smart Sim: ${Math.round(m.appCpu)} %` : 'Só na app instalada'),
        ...bar(host ? 'RAM' : 'Mem.', m.ram, '%', 100, m.appMem ? `Smart Sim: ${gb(m.appMem)}` : host ? '' : 'Memória JavaScript da página'),
        ...bar('FPS', m.fps, '', 60)),
    );
  }

  // ── Janela de Definições ────────────────────────────────────────────────
  async open(tab: 'gfx' | 'ui' | 'def' | 'about' = 'gfx'): Promise<void> {
    if (host) { try { this.info = await host.systemInfo(); } catch { /* ignora */ } }
    const S = this.settings;
    const back = h('div', { class: 'modal-back' });
    const close = () => { back.remove(); window.removeEventListener('keydown', onKey, true); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    window.addEventListener('keydown', onKey, true);
    back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });

    const restart = h('div', { class: 'restart', hidden: !this.needsRestart() },
      'A placa gráfica, o backend e a aceleração só mudam depois de reiniciar o Smart Sim. ',
      h('button', { class: 'primary', onclick: () => void host?.relaunch() }, 'Reiniciar agora'));
    const set = async (patch: Partial<AppSettings>) => { await this.save(patch); restart.hidden = !this.needsRestart(); };
    const sel = <K extends keyof AppSettings>(key: K, opts: [string, string][], conv: (v: string) => AppSettings[K] = (v) => v as AppSettings[K]) => {
      const el = h('select', {}, ...opts.map(([v, t]) => h('option', { value: v }, t)));
      el.value = String(S[key]);
      el.addEventListener('change', () => void set({ [key]: conv(el.value) } as Partial<AppSettings>));
      return el;
    };
    const chk = (key: 'hwAccel' | 'monitor' | 'showSys' | 'autosave', label: string, disabled = false) => {
      const el = h('input', { type: 'checkbox', disabled });
      el.checked = S[key];
      el.addEventListener('change', () => void set({ [key]: el.checked }));
      return h('label', { class: 'check' }, el, label);
    };
    const num = (key: 'defAmbientLux' | 'defMainsV' | 'nudgeStep', step = 1) => {
      const el = h('input', { type: 'number', step, value: S[key] });
      el.addEventListener('change', () => { const v = parseFloat(el.value); if (Number.isFinite(v)) void set({ [key]: v }); });
      return el;
    };
    const beam = h('input', { type: 'range', min: 0, max: 300, step: 5, value: S.beamGain });
    const beamV = h('b', {}, `${S.beamGain} %`);
    beam.addEventListener('input', () => { beamV.textContent = `${beam.value} %`; void set({ beamGain: +beam.value }); });

    const info = this.info;
    const gpus = (info?.gpuDevices ?? []).map((d) => h('div', {}, `${d.active ? '● em uso' : '○'} ${VENDOR[d.vendorId] ?? 'GPU'} ${d.description || (d.active ? prettyGpu(info?.glRenderer ?? '') : d.vendorId === 0x1414 ? 'Basic Render (software)' : '')} · driver ${d.driverVersion || '—'}`));
    const panes: Record<string, [string, HTMLElement]> = {
      gfx: ['Gráfica e desempenho', h('div', { class: 'body' },
        h('div', { class: 'grid2' },
          labelled('Placa gráfica usada', sel('gpuPref', [['high', 'Alto desempenho (dedicada) — recomendado'], ['low', 'Baixo consumo (integrada)'], ['auto', 'Automático (o Windows decide)']]), host ? '' : 'Só na app instalada'),
          labelled('Backend gráfico', sel('angle', [['auto', 'Automático'], ['d3d11', 'Direct3D 11'], ['d3d9', 'Direct3D 9 (compatibilidade)'], ['gl', 'OpenGL'], ['vulkan', 'Vulkan (experimental)']]), 'Muda se houver falhas da gráfica'),
          labelled('Qualidade do viewport', sel('quality', [['low', 'Baixa (portáteis)'], ['med', 'Média'], ['high', 'Alta (resolução total)']])),
          labelled('Aspeto da vista 3D', sel('look', [['realista', 'Realista (ambiente, sombras e detalhe)'], ['tecnico', 'Técnico (o de sempre)']])),
          labelled('Resolução das sombras (por projetor)', sel('shadowRes', [['512', '512 px'], ['768', '768 px (equilíbrio)'], ['1024', '1024 px'], ['2048', '2048 px (GPU forte)']], (v) => +v)),
          labelled('Limite de FPS', sel('fpsLimit', [['0', 'Sem limite (sincroniza com o monitor)'], ['30', '30 FPS (poupa energia)'], ['60', '60 FPS']], (v) => +v)),
          h('div', {}, chk('hwAccel', 'Aceleração por hardware', !host))),
        restart,
        h('h3', {}, 'A processar o 3D agora'),
        h('div', { class: 'kvs' },
          h('div', {}, h('b', {}, 'Renderer WebGL: '), prettyGpu(this.view.gpuName())),
          h('div', {}, h('b', {}, 'Projetores simulados em simultâneo: '), `até ${this.view.maxProjectors()}`),
          info ? h('div', {}, h('b', {}, 'WebGL / composição: '), `${info.featureStatus.webgl2 ?? '—'} / ${info.featureStatus.gpu_compositing ?? '—'}`) : null),
        gpus.length ? h('h3', {}, 'Placas detetadas') : null, ...gpus,
        h('p', { class: 'note' }, 'Em portáteis com duas placas também podes forçar a dedicada no Windows: Definições → Sistema → Ecrã → Gráficos → Smart Sim Tool → Alto desempenho.'))],
      ui: ['Interface', h('div', { class: 'body' },
        h('div', { class: 'grid2' },
          labelled('Unidades das medidas', sel('units', [['m', 'Metros (cm abaixo de 1 m)'], ['cm', 'Centímetros'], ['mm', 'Milímetros']])),
          h('label', { class: 'field' }, h('span', {}, 'Intensidade dos feixes'), h('div', { class: 'inline' }, beam, beamV))),
        chk('showSys', 'Mostrar o monitor do sistema (canto inferior esquerdo)'),
        chk('monitor', 'Medir a utilização da GPU (contadores de desempenho do Windows)', !host),
        h('p', { class: 'note' }, 'GPU = utilização do motor 3D somada por todos os programas, como no Gestor de Tarefas. CPU e RAM = sistema inteiro; ao passar o rato vês o consumo do Smart Sim.'))],
      def: ['Predefinições', h('div', { class: 'body' },
        h('div', { class: 'grid2' },
          labelled('Projetor para os novos', sel('defProjector', this.cat.db.projectors.map((p) => [p.id, `${p.brand} ${p.model}`] as [string, string]))),
          labelled('Luz ambiente nos projetos novos (lux)', num('defAmbientLux')),
          labelled('Tensão da rede nos projetos novos (V)', num('defMainsV')),
          labelled('Passo das setas a mover objetos (m)', num('nudgeStep', 0.01), 'Shift × 10 · Alt ÷ 5')),
        h('p', { class: 'note' }, 'Aplica-se a projetores e projetos novos.'),
        h('h3', {}, 'Ficheiros'),
        chk('autosave', 'Gravação automática: o projeto fica guardado neste computador a cada alteração e volta a abrir na próxima vez'),
        h('p', { class: 'note' }, host ? 'Fica em autosave.ssim.json, na pasta de registos (Sobre → Abrir pasta de registos). Para levar o projeto para outro PC usa Guardar.' : 'No browser fica guardado nesta página (armazenamento local). Para levar o projeto para outro PC usa Guardar.'))],
      about: ['Sobre', h('div', { class: 'body' },
        h('div', { class: 'about' },
          h('div', {}, h('div', { class: 'aname' }, 'SMART SIM TOOL'), h('div', { class: 'note' }, 'Simulação de projeção, LED e sinal'),
            h('div', { class: 'mono' }, `Versão ${APP_VERSION} · Base de dados ${this.cat.db.version}`))),
        h('div', { class: 'kvs' },
          info ? h('div', {}, h('b', {}, 'Sistema: '), info.platform) : null,
          info ? h('div', {}, h('b', {}, 'Electron / Chrome: '), `${info.electron} / ${info.chrome}`) : null,
          h('div', {}, h('b', {}, 'Base de dados: '), `${this.cat.db.projectors.length} projetores, ${this.cat.db.lenses.length} lentes, ${this.cat.db.led.length} painéis LED`),
          h('div', {}, h('b', {}, 'Tecnologia: '), 'Three.js (MIT), pdf-lib (MIT), Electron (MIT)')),
        h('div', { class: 'actions' },
          host ? h('button', { onclick: () => void host?.openLogs() }, 'Abrir pasta de registos') : null,
          h('button', { onclick: () => {
            const txt = JSON.stringify({ app: APP_VERSION, db: this.cat.db.version, webgl: this.view.gpuName(), ...(info ?? {}) }, null, 2);
            void navigator.clipboard?.writeText(txt);
          } }, 'Copiar diagnóstico')),
        h('p', { class: 'note' }, 'Os valores calculados são uma ajuda ao planeamento; confirma sempre no local e nas especificações do fabricante.'))],
    };
    const tabs = h('div', { class: 'stabs seg' });
    const body = h('div', { class: 'spanes' });
    const show = (k: string) => {
      tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === k));
      body.replaceChildren(panes[k][1]);
    };
    for (const [k, [t]] of Object.entries(panes)) tabs.append(h('button', { 'data-k': k, onclick: () => show(k) }, t));
    back.append(h('div', { class: 'modal wide settings' },
      h('h2', {}, 'Definições'), tabs, body,
      h('div', { class: 'foot' }, h('span', { class: 'spacer' }), h('button', { onclick: close }, 'Fechar'))));
    document.body.append(back);
    show(tab);
  }
}
