// Modelo de dados do projeto (.ssim.json). Tudo em metros e graus.
import type { Vec3 } from './math';
import type { DbDevice } from './db';
import type { MeshData } from './mesh';
import type { Warp } from './warp';
import type { Orient } from './orient';
import type { LedPattern } from './ledpattern';
import type { LedCanvasCfg } from './ledcanvas';
import type { LedProject } from './ledproject';
import type { PowerCfg } from './power';
import type { ShowCfg } from './show';
import type { LedRig } from './rigging';

export interface Meta {
  name: string;
  client: string;
  venue: string;
  author: string;
  date: string; // AAAA-MM-DD
  revision: string;
  notes: string;
}

export interface Settings {
  /** Tensão da rede usada nos cálculos de corrente (V). */
  mainsVoltage: number;
  /** cos φ da carga (0,1 a 1): corrente = W ÷ (V · cos φ). Sem o campo (projetos antigos) vale 1. */
  powerFactor?: number;
  /** Luz ambiente estimada na superfície (lux), para o contraste. */
  ambientLux: number;
  /** Queda de luz nas bordas da lente (vinheta); ausente = ligada. */
  vignette?: boolean;
}

interface Base {
  id: string;
  name: string;
  pos: Vec3;
  /** [yaw, pitch, roll] em graus, ordem YXZ. */
  rot: Vec3;
  /** Escondido na vista 3D (não muda os cálculos). */
  hidden?: boolean;
  /** Trancado: não se move com o gizmo nem com as setas. */
  locked?: boolean;
  /** Grupo: os objetos com o mesmo nome de grupo selecionam-se e movem-se juntos. */
  group?: string;
}

export type SurfaceShape = 'plane' | 'cylinder' | 'dome' | 'mesh';

export interface SurfaceItem extends Base {
  type: 'surface';
  shape: SurfaceShape;
  /** Plano: largura. */
  width: number;
  /** Plano e cilindro: altura. */
  height: number;
  /** Cilindro e cúpula: raio. */
  radius: number;
  /** Cilindro: ângulo do arco. Cúpula: abertura (180 = hemisfério). */
  arcDeg: number;
  /** Projeção pelo lado de fora (coluna, esfera). */
  convex: boolean;
  /** Aceita luz pelos dois lados (tela de retroprojeção). */
  twoSided: boolean;
  /** Ganho da tela (1.0 = lambertiana). */
  gain: number;
  /** Modelo 3D importado (forma 'mesh'). */
  mesh?: MeshData;
  /** Escala adicional do modelo importado (1 = tamanho do ficheiro). */
  scale?: number;
}

export interface ProjectorItem extends Base {
  type: 'projector';
  model: string;
  lens: string;
  /** 0 = wide, 1 = tele. */
  zoom: number;
  /** Lens shift em % na convenção do fabricante. */
  shiftV: number;
  shiftH: number;
  color: string;
  on: boolean;
  /** Correção de keystone / warp feita dentro do raster. */
  warp?: Warp;
  /** Orientação do conteúdo (retrato quando o projetor está rodado 90°). Por omissão segue o roll. */
  orient?: Orient;
  /** Distância de focagem ao longo do eixo (m); 0 ou ausente = automática (centro da imagem). */
  focusM?: number;
  /** Frame de rigging do fabricante; ausente = ligado quando o modelo tem frame na base de dados. */
  frame?: boolean;
}

/** Peça de truss do catálogo (canto, box corner ou base de chão); `pos` é o centro do nó (na base, o centro no chão). */
export interface TrussPartItem extends Base {
  type: 'trusspart';
  /** Id da peça (core/trussparts.ts). */
  part: string;
}

/**
 * Estrutura de truss paramétrica: box de 4 pernas ou pórtico de 2. Gera troços, cantos e bases (core/structure.ts).
 * `pos` é o centro da implantação ao nível do chão; de `rot` só conta o yaw. Medidas pedidas, por fora.
 */
export interface StructureItem extends Base {
  type: 'structure';
  kind: 'box4' | 'goalpost';
  /** Id do tipo de truss (core/truss.ts). */
  model: string;
  width: number;
  /** Só no box de 4 pernas. */
  depth: number;
  height: number;
  /** Cantos: box corner com attachments ou canto fixo (C012 no box, C003 no pórtico). */
  corner: 'box' | 'fixed';
  /** Bases de chão nas pernas. */
  base: boolean;
  /** Peça usada como base (core/trussparts.ts); ausente = a base normal da série. */
  basePart?: string;
}

/** Truss: reta (raio 0) ou curva no plano horizontal; `pos` é o centro do perfil a meio do comprimento. */
export interface TrussItem extends Base {
  type: 'truss';
  /** Id do tipo de truss (core/truss.ts). */
  model: string;
  /** Comprimento ao longo do eixo (m). */
  length: number;
  /** Raio da curva (m), com sinal: 0 = reta; > 0 = côncava para +Z (como o cilindro). */
  radius: number;
}

export interface LedWallItem extends Base {
  type: 'ledwall';
  panel: string;
  cols: number;
  rows: number;
  /** Ângulo entre colunas (graus); positivo = côncavo para o público. */
  curveDeg: number;
  /** Curvatura: um ângulo fixo entre todas as colunas (por omissão) ou um ângulo por junta. */
  curveMode?: 'fixed' | 'joint';
  /** Modo por junta: ângulo de cada junta (graus, da esquerda para a direita; onde falta vale `curveDeg`). */
  joints?: number[];
  /** Modo por junta: a metade direita espelha a esquerda. */
  mirror?: boolean;
  /** Painéis Flex (T-Rent Flex): ângulo de cada metade de cabinet (2 por coluna, graus, positivo = côncavo). Sem isto vale `curveDeg` por junta. */
  halves?: number[];
  /** Cabinet de cada linha (linha 0 = a de baixo); onde falta vale `panel`. Mesma largura e pitch. */
  rowPanels?: string[];
  /** Brilho de operação em % do máximo. */
  brightnessPct: number;
  wiring?: LedWiring;
  /** Pixel map / test pattern do ledwall (também o que se vê na vista 3D). */
  pattern?: Partial<LedPattern>;
  /** Estrutura: suspensa ou no chão (ground stack). */
  rig?: Partial<LedRig>;
  /** Cabinets de canto: o LED fica do lado de dentro do canto (côncavo) em vez de fora (convexo). */
  cornerIn?: boolean;
  /** Ecrã do LED Project de onde veio (enviado para o 3D): os totais contam-no pelo LED Project, não aqui. */
  source?: { screen: string };
}

export type Corner = 'bl' | 'br' | 'tl' | 'tr';

/** Cablagem de um ledwall. Tiles numerados por linha×colunas + coluna, linha 0 em baixo, vista de frente. */
export interface LedWiring {
  /** Id da controladora na base de dados ('' = por escolher). */
  processor: string;
  /**
   * N.º de controladoras principais pelas quais se divide o sinal do ledwall (0 ou ausente = as necessárias).
   * Em encaminhamento automático, cada uma leva uma fatia de colunas seguidas e recebe só essa parte da imagem.
   */
  controllers?: number;
  /**
   * Sinal que chega a cada controladora (core/wiring.ts inputChoices: um conector da controladora ou um limite da fonte): limita o recorte que ela pode receber.
   * Ausente ou 'auto' = só os limites da própria controladora.
   */
  input?: string;
  fps: number;
  bitDepth: 8 | 10;
  dataMode: 'auto' | 'manual';
  dataStart: Corner;
  /** 'v' = sobe/desce por colunas; 'h' = corre por linhas. */
  dataDir: 'v' | 'h';
  /** Cadeias de sinal em modo manual: cada uma é uma porta. */
  data: number[][];
  /**
   * Backup do sinal: o cabo de backup entra pelo último painel de cada cadeia (anel).
   * 'ports' = portas livres da mesma controladora (a seguir às principais); 'processor' = controladora espelho.
   */
  backup?: 'none' | 'ports' | 'processor';
  /** Modelo das controladoras de backup no modo 'processor' ('' = o mesmo da principal). */
  backupProcessor?: string;
  /**
   * Fibra até ao ledwall: controladora → fibras LC duplex (SFP) → conversor (ex.: NovaStar CVT4K-S / CVT4K-M) → Ethernet aos painéis.
   * `backup` = fibras também nas OPT de backup (cópias). Comprimento de cada fibra em metros.
   */
  fiber?: { on: boolean; converter: string; lengthM: number; backup: boolean };
  /** Controladoras de reserva (redundância, sem cabos ligados): quantidade e modelo ('' = o da principal). */
  spares?: number;
  spareProcessor?: string;
  /** Disjuntor de cada circuito de corrente (A). */
  circuitA: number;
  powerMode: 'auto' | 'manual';
  powerStart: Corner;
  powerDir: 'v' | 'h';
  power: number[][];
}

export const defaultWiring = (): LedWiring => ({
  processor: '', fps: 60, bitDepth: 8,
  dataMode: 'auto', dataStart: 'bl', dataDir: 'v', data: [],
  circuitA: 16, powerMode: 'auto', powerStart: 'bl', powerDir: 'v', power: [],
});

export const wiringOf = (w: LedWallItem): LedWiring => ({ ...defaultWiring(), ...w.wiring });

/** Diagrama de sinal: nós (equipamento) e ligações entre portas. */
export interface DiagPort { node: string; port: string; index: number }
export interface DiagNode {
  id: string;
  /** 'device' = da base de dados; 'ledwall'/'projector' = elemento da cena; 'ledscreen' = ecrã do LED Project (ref = id do ecrã); 'custom' = portas definidas à mão. */
  kind: 'device' | 'projector' | 'ledscreen' | 'custom';
  device?: string;
  ref?: string;
  label: string;
  x: number;
  y: number;
  ports?: { id: string; label: string; dir: 'in' | 'out'; type: string; count: number }[];
  /** Ledwall ou ecrã LED: n.º de portas de dados / de backup à mão (em vez das da cablagem). */
  ledPorts?: number;
  ledBackup?: number;
  /** Controladora espelho (backup / redundância): os cabos que a ligam levam a cor de backup. */
  backup?: boolean;
  /** Cor do contorno do nó (controladoras do LED Project: a da source; o backup repete a da principal, a tracejado). */
  tint?: string;
}
/**
 * Ligação. `route` = caminho ortogonal: valores alternados x, y, x… (n.º ímpar) — sai da porta na horizontal até x1,
 * sobe/desce até y1, segue até x2… e no fim desce até à altura da entrada. Sem `route`, caminho automático.
 */
export interface DiagLink { id: string; from: DiagPort; to: DiagPort; label?: string; route?: number[] }
export interface Diagram { nodes: DiagNode[]; links: DiagLink[] }

/** Estrado Prolyte StageDex: `pos` = centro do tampo (pos[1] = altura do palco); colunas × filas de decks. */
export interface StageItem extends Base {
  type: 'stage';
  /** Id do deck (core/stagedex.ts). */
  deck: string;
  cols: number;
  rows: number;
  rails?: { front?: boolean; back?: boolean; left?: boolean; right?: boolean };
  stairs?: 'none' | 'front' | 'back' | 'left' | 'right';
  /**
   * Como é a escada (core/stagedex.ts stairLayout). 'module' = módulos de escada de 1 m × 20 cm de altura, empilhados
   * até à altura do palco e lado a lado na largura; 'deck' = degraus feitos com estrados em pernas.
   * `width` em metros (arredonda ao módulo ou ao deck), `tread` = profundidade do degrau dos módulos, `rise` = altura
   * do degrau em estrados, `deck` = estrado dos degraus, `offset` = desvio ao longo do lado (0 = ao centro).
   */
  /** Tampo forrado a alcatifa: cor em #rrggbb (ausente = madeira à vista). */
  carpet?: string;
  /** Sem pés: os decks assentam no chão e o tampo fica à altura do próprio deck. */
  noLegs?: boolean;
  stair?: { kind?: 'module' | 'deck'; width?: number; tread?: number; rise?: number; deck?: string; offset?: number; /** Corrimões dos dois lados (ausente = com corrimões). */ handrail?: boolean };
}

/** Ecrã de LED de forma livre (triângulos, quartos de círculo…): mostra no 3D os polígonos de um ecrã do LED Project. */
export interface LedShapeItem extends Base {
  type: 'ledshape';
  /** Ecrã do LED Project que desenha. */
  screen: string;
}

export type Item = SurfaceItem | ProjectorItem | LedWallItem | TrussItem | StageItem | TrussPartItem | StructureItem | LedShapeItem;

/** Distância medida com a régua (pontos em metros). */
export interface Measure { id: string; a: Vec3; b: Vec3 }

export interface Project {
  format: 'smartsim';
  version: 1;
  meta: Meta;
  settings: Settings;
  items: Item[];
  diagram: Diagram;
  /** Equipamento editado pelo utilizador que o projeto usa, guardado com ele. */
  library?: { devices: DbDevice[] };
  /** Medidas da régua, guardadas com o projeto. */
  measures?: Measure[];
  /** Canvas LED: ledwalls montadas num raster, sinais em todo o canvas e saída para o media server. */
  ledCanvas?: Partial<LedCanvasCfg>;
  /** LED Project: ecrãs LED desenhados em 2D e cabinets genéricos (independente de `items`). */
  ledProject?: Partial<LedProject>;
  /** Quadros elétricos e ligação dos circuitos LED às saídas. */
  power?: Partial<PowerCfg>;
  /** Show para o cliente: timeline de conteúdo nas superfícies e ambiente. */
  show?: Partial<ShowCfg>;
  /** Sala / pavilhão onde decorre o evento (só referência: não recebe projeção). */
  venue?: Venue;
}

/** Sala / pavilhão: caixa de largura (X) × comprimento (Z) × altura, com o centro do chão em (x, 0, z). */
export interface Venue {
  on: boolean;
  w: number;
  d: number;
  h: number;
  x: number;
  z: number;
  /** Paredes a mostrar (frente = +Z, fundo = −Z). */
  walls: { front: boolean; back: boolean; left: boolean; right: boolean };
  ceiling: boolean;
  /** O chão, as paredes e o teto recebem projeção (entram no cálculo de luz como superfícies). */
  receive?: boolean;
}
export const defaultVenue = (): Venue => ({ on: true, w: 30, d: 50, h: 10, x: 0, z: 0, walls: { front: false, back: true, left: true, right: true }, ceiling: false });

export const PROJECTOR_COLORS = ['#ff8a3d', '#3db8ff', '#7ddc5a', '#e85ad6', '#ffd23d', '#5af0d0', '#ff5a6e', '#a78bfa'];

let seq = 0;
export const newId = (prefix: string): string =>
  `${prefix}-${Date.now().toString(36)}${(seq++).toString(36)}`;

export function newSurface(shape: SurfaceShape, n: number): SurfaceItem {
  const base = {
    id: newId('s'), type: 'surface' as const, convex: false, twoSided: false, gain: 1,
    rot: [0, 0, 0] as Vec3,
  };
  if (shape === 'cylinder')
    return { ...base, name: `Curva ${n}`, shape, width: 0, height: 4, radius: 6, arcDeg: 120, pos: [0, 2.5, 0] };
  if (shape === 'dome')
    return { ...base, name: `Cúpula ${n}`, shape, width: 0, height: 0, radius: 5, arcDeg: 180, pos: [0, 0, 0] };
  return { ...base, name: `Tela ${n}`, shape, width: 8, height: 4.5, radius: 0, arcDeg: 0, pos: [0, 3, 0] };
}

export function newProjector(n: number, model: string, lens: string): ProjectorItem {
  return {
    id: newId('p'), type: 'projector', name: `P${n}`, model, lens, zoom: 0.5, shiftV: 0, shiftH: 0,
    color: PROJECTOR_COLORS[(n - 1) % PROJECTOR_COLORS.length], on: true,
    pos: [0, 3, 12], rot: [0, 0, 0],
  };
}

export function newLedWall(n: number, panel: string): LedWallItem {
  return {
    id: newId('l'), type: 'ledwall', name: `LED ${n}`, panel, cols: 8, rows: 5, curveDeg: 0, brightnessPct: 100,
    pos: [0, 1.75, 0], rot: [0, 0, 0],
  };
}

export function newTruss(n: number, model: string): TrussItem {
  return { id: newId('t'), type: 'truss', name: `Truss ${n}`, model, length: 6, radius: 0, pos: [0, 6, 8], rot: [0, 0, 0] };
}

export function newTrussPart(n: number, part: string): TrussPartItem {
  return { id: newId('tp'), type: 'trusspart', name: `Peça ${n}`, part, pos: [0, 4, 8], rot: [0, 0, 0] };
}

export function newStructure(n: number, model: string): StructureItem {
  return { id: newId('st'), type: 'structure', name: `Box ${n}`, kind: 'box4', model, width: 4, depth: 4, height: 4, corner: 'fixed', base: true, pos: [0, 0, 6], rot: [0, 0, 0] };
}

export function newStage(n: number, deck: string): StageItem {
  return { id: newId('st'), type: 'stage', name: `Estrado ${n}`, deck, cols: 4, rows: 3, pos: [0, 0.6, 4], rot: [0, 0, 0], rails: { back: true, left: true, right: true }, stairs: 'front' };
}

export function emptyProject(): Project {
  return {
    format: 'smartsim', version: 1,
    meta: { name: 'Novo projeto', client: '', venue: '', author: '', date: new Date().toISOString().slice(0, 10), revision: 'A', notes: '' },
    settings: { mainsVoltage: 230, powerFactor: 0.9, ambientLux: 5 },
    items: [],
    diagram: { nodes: [], links: [] },
  };
}

/** Projeto de demonstração: tela 10×3,5 m com blend de 2 projetores e um ledwall lateral. */
export function demoProject(projector = 'pt-rq25k', lens = 'ET-D75LE20'): Project {
  const p = emptyProject();
  p.meta = { ...p.meta, name: 'Demo — Auditório', client: 'Cliente exemplo', venue: 'Sala principal', author: 'Smart Sim Tool' };
  p.items = [
    { id: 's-tela', type: 'surface', name: 'Tela principal', shape: 'plane', width: 10, height: 3.5, radius: 0, arcDeg: 0,
      convex: false, twoSided: false, gain: 1, pos: [0, 3.25, 0], rot: [0, 0, 0] },
    { id: 'p-1', type: 'projector', name: 'P1', model: projector, lens, zoom: 0.5556, shiftV: -50, shiftH: 0,
      color: PROJECTOR_COLORS[0], on: true, pos: [-2.2, 5, 14], rot: [0, 0, 0] },
    { id: 'p-2', type: 'projector', name: 'P2', model: projector, lens, zoom: 0.5556, shiftV: -50, shiftH: 0,
      color: PROJECTOR_COLORS[1], on: true, pos: [2.2, 5, 14], rot: [0, 0, 0] },
    { id: 'l-1', type: 'ledwall', name: 'LED lateral', panel: 'unilumin-upad4-26', cols: 8, rows: 6, curveDeg: 0, brightnessPct: 100,
      pos: [8.2, 1.5, 1.2], rot: [-25, 0, 0], wiring: { ...defaultWiring(), processor: 'novastar-mctrl-r5' } },
  ];
  return p;
}

export function parseProject(json: string): Project {
  const p = JSON.parse(json) as Project;
  if (p?.format !== 'smartsim' || !Array.isArray(p.items)) throw new Error('Ficheiro não é um projeto Smart Sim.');
  const d = emptyProject();
  p.meta = { ...d.meta, ...p.meta };
  p.settings = { ...d.settings, ...p.settings };
  p.diagram = { nodes: p.diagram?.nodes ?? [], links: p.diagram?.links ?? [] };
  p.measures = Array.isArray(p.measures) ? p.measures.filter((m) => Array.isArray(m?.a) && Array.isArray(m?.b)) : [];
  return p;
}
