// Estrutura de ledwalls (Bloco E): suspensas (fly bars, pontos, fixação ao truss, motores) ou no chão
// (base plates, stacks e lastro), com verificação INDICATIVA de suspensão, derrube e lastro.
// Ferragens genéricas com pesos e WLL típicos: não substitui o manual do fabricante nem um rigger/engenheiro.
import type { DbLed } from './db';
import type { LedWallItem, Project } from './model';
import { allTrusses } from './structure';
import { projectorsOnTruss, trussType } from './truss';
import { SPIDER, SPIDER_HW, SPIDER_NOTE, isSpider, spiderLayout } from './traulux';
import { OX, OX_BASE_H, OX_HW, OX_NOTE, isOx, oxLayout } from './prolightsox';

export const RIG_NOTE = 'Verificação indicativa, com ferragens genéricas: confirma com o manual do fabricante do painel, um rigger certificado / engenheiro e as regras do local antes de montar.';

export type RigMode = 'none' | 'flown' | 'stack';
export type Attach = 'eyebolt' | 'clamp' | 'adapter' | 'wire';
/** Sistema de estrutura: 'auto' = o do fabricante quando a app o tem (Traulux Spider, Prolights OX), senão o genérico. */
export type StackSystem = 'auto' | 'generic';

export interface LedRig {
  mode: RigMode;
  /** Suspensa: largura da fly bar (m): 0,5 = 1 painel de 500 mm, 1 = 2 painéis. */
  barM: 0.5 | 1;
  /** Fixação de cada ponto: olhal (eyebolt) + manilha + estropo, clamp de truss ou adaptador do fabricante. */
  attach: Attach;
  /** Truss onde o ledwall fica pendurada ('' = pontos livres, cada um no seu motor). */
  truss: string;
  /** Motores: 0 = automático. */
  motors: number;
  /** WLL de cada motor (kg). */
  motorWLL: 250 | 500 | 1000 | 2000;
  /** No chão: sistema do fabricante ou genérico. */
  system: StackSystem;
  /** No chão: base plate (m de fundo) e comprimento do stack para trás (m). */
  baseM: 0.5 | 1;
  stackM: number;
  /** Lastro por stack (kg), no modo 'kg'. */
  ballastKg: number;
  /**
   * Lastro: 'discs' = discos de 10 kg no suporte de pesos (feito na casa) em cima de cada pé traseiro; 'kg' = valor livre;
   * 'auto' = discos nos sistemas do fabricante, kg no genérico.
   */
  ballastMode: 'auto' | 'discs' | 'kg';
  /** Discos de 10 kg por pé (0 = regra da casa: 1 m de ledwall = 2 discos, 2 m = 3, 3 m = 4…). */
  discs: number;
  /** Distância máxima entre stacks / apoios traseiros (m) — regra: 2 m. */
  supportM: number;
  /** Carga horizontal de cálculo (kg/m² de ledwall): interior ~10, exterior com vento muito mais. */
  hLoadKgM2: number;
  /** Máximos do fabricante quando a base de dados não os tem (0 = desconhecido). */
  maxHang: number;
  maxStack: number;
}

export const defaultRig = (): LedRig => ({
  mode: 'none', barM: 1, attach: 'eyebolt', truss: '', motors: 0, motorWLL: 1000,
  system: 'auto', baseM: 1, stackM: 1.5, ballastKg: 0, ballastMode: 'auto', discs: 0, supportM: 2, hLoadKgM2: 10, maxHang: 0, maxStack: 0,
});
export const rigOf = (w: LedWallItem): LedRig => ({ ...defaultRig(), ...w.rig });
/** O ground stack deste ledwall usa o sistema Spider da Traulux? */
export const usesSpider = (rig: LedRig, panel: DbLed | undefined): boolean => rig.mode === 'stack' && rig.system !== 'generic' && isSpider(panel);
/** Traulux suspensa: as mesmas barras do chão (Spider), com conector para manilha / estropo / cabo de aço / clamp. */
export const usesSpiderFly = (rig: LedRig, panel: DbLed | undefined): boolean => rig.mode === 'flown' && rig.system !== 'generic' && isSpider(panel);
/** Esta parede usa as ferragens Prolights OX (OXHGB / OXCJB / OXBS) — no chão e suspensa? */
export const usesOx = (rig: LedRig, panel: DbLed | undefined): boolean => rig.mode !== 'none' && rig.system !== 'generic' && isOx(panel);
/** Usa um sistema do fabricante modelado na app? */
export const manufacturerSystem = (rig: LedRig, panel: DbLed | undefined): boolean => usesSpider(rig, panel) || usesOx(rig, panel) || usesSpiderFly(rig, panel);

/** Suporte de pesos (invenção da casa): pino em cima do pé traseiro onde se enfiam discos de ferro de 10 kg (Ø300 × 25 mm). */
export const DISC = { kg: 10, d: 0.3, t: 0.025 } as const;
export const HOLDER = { name: 'Suporte de pesos (feito na casa) para discos de 10 kg', kg: 3 } as const;
/** Regra da casa: 1 m de ledwall = 2 discos, 2 m = 3, 3 m = 4… (por pé traseiro). */
export const discRule = (heightM: number): number => Math.max(1, Math.ceil(heightM - 1e-6)) + 1;
/** O lastro deste ledwall é em discos? */
export const usesDiscs = (rig: LedRig, panel: DbLed | undefined): boolean =>
  rig.ballastMode === 'discs' || (rig.ballastMode === 'auto' && manufacturerSystem(rig, panel));
/** Discos por pé (0 quando o lastro é em kg). */
export const discsPerFoot = (rig: LedRig, panel: DbLed | undefined, heightM: number): number =>
  usesDiscs(rig, panel) ? (rig.discs > 0 ? Math.round(rig.discs) : discRule(heightM)) : 0;
/** Lastro por pé (kg): discos + suporte, ou o valor em kg. */
export const ballastPerFoot = (rig: LedRig, panel: DbLed | undefined, heightM: number): number => {
  const n = discsPerFoot(rig, panel, heightM);
  return usesDiscs(rig, panel) ? n * DISC.kg + HOLDER.kg : rig.ballastKg;
};

/** Ferragens genéricas (peso em kg, WLL em kg). */
export const HW = {
  bar05: { name: 'Fly bar / header bar 0,5 m (código do fabricante)', kg: 4 },
  bar1: { name: 'Fly bar / header bar 1 m (código do fabricante)', kg: 7 },
  shackle: { name: 'Manilha 3,25 t', kg: 0.6, wll: 3250 },
  sling: { name: 'Estropo de aço 1 m', kg: 1.2, wll: 1000 },
  eyebolt: { name: 'Olhal (eyebolt) M12', kg: 0.3, wll: 340 },
  clamp: { name: 'Clamp de truss (half coupler)', kg: 0.7, wll: 500 },
  adapter: { name: 'Adaptador de suspensão do fabricante', kg: 1.5, wll: 500 },
  wire: { name: 'Cabo de aço Ø8 mm com olhais (WLL ~400 kg, coef. 10)', kg: 0.9, wll: 400 },
  base05: { name: 'Base plate 0,5 m', kg: 8 },
  base1: { name: 'Base plate 1 m', kg: 14 },
  stack: { name: 'Stack / escora traseira', kgPerM: 6 },
} as const;

export const DYNAMIC = 1.2;
export const OVERTURN_SF = 1.5;
export const MAX_SPAN = 2;

export interface RigLine { qty: number; name: string }

export interface RigResult {
  id: string;
  name: string;
  mode: RigMode;
  /** Peso dos painéis e das ferragens (kg). */
  ledKg: number;
  hardwareKg: number;
  columnKg: number;
  /** Suspensa. */
  points: number;
  pointKg: number;
  /** WLL do elo mais fraco por ponto. */
  pointWLL: number;
  motors: number;
  /** Carga por motor com fator dinâmico (kg), assumindo distribuição uniforme. */
  motorKg: number;
  trussName: string | null;
  /** No chão: 'spider' = sistema Traulux (um pé e uma torre por coluna); 'ox' = Prolights OXHGB + OXCJB + OXBS. */
  system: 'generic' | 'spider' | 'ox' | null;
  stacks: number;
  /** Spider: módulos de torre por coluna e topo da torre (m acima do chão). */
  modules: number;
  towerTop: number;
  /** Discos de 10 kg por pé (0 = lastro em kg). */
  discs: number;
  /** Prolights OX: posições dos apoios traseiros (índice de junta) e quadros por apoio. */
  supports: number[];
  frames: (21 | 41)[];
  bases: number;
  spanM: number;
  ballastKg: number;
  /** Lastro mínimo por stack para passar (kg). */
  ballastNeedKg: number;
  /** Momentos (kg·m): derrubador × 1,5 e estabilizador (o lado mais desfavorável). */
  overturnKgm: number;
  restoreKgm: number;
  footKg: number;
  floorKgM2: number;
  /** Veredicto indicativo. */
  verdict: 'ok' | 'unsafe' | 'unknown' | 'none';
  problems: string[];
  warnings: string[];
  bom: RigLine[];
}

const r1 = (x: number) => Math.round(x * 10) / 10;

function ballastBom(add: (q: number, n: string) => void, feet: number, discs: number, perFoot: number, where: string): void {
  if (discs > 0) {
    add(feet, `${HOLDER.name} (${where})`);
    add(feet * discs, `Disco de ferro 10 kg Ø300 (${discs} por pé)`);
  } else if (perFoot > 0) add(feet, `Lastro ${perFoot} kg (${where})`);
}

export function analyzeRig(w: LedWallItem, panel: DbLed | undefined, project: Project, projectorKg: (id: string) => number = () => 0): RigResult {
  const rig = rigOf(w);
  const cols = Math.max(1, Math.round(w.cols)), rows = Math.max(1, Math.round(w.rows));
  const kg = panel?.kg ?? 0, pw = (panel?.panel.w ?? 500) / 1000, ph = (panel?.panel.h ?? 500) / 1000;
  const ledKg = cols * rows * kg;
  const width = cols * pw, height = rows * ph;
  const base: RigResult = {
    id: w.id, name: w.name, mode: rig.mode, ledKg, hardwareKg: 0, columnKg: rows * kg, points: 0, pointKg: 0, pointWLL: 0,
    motors: 0, motorKg: 0, trussName: null, system: null, stacks: 0, modules: 0, towerTop: 0, discs: 0, supports: [], frames: [], bases: 0, spanM: 0, ballastKg: 0, ballastNeedKg: 0,
    overturnKgm: 0, restoreKgm: 0, footKg: 0, floorKgM2: 0, verdict: 'none', problems: [], warnings: [], bom: [],
  };
  if (rig.mode === 'none' || !panel) return base;
  const problems: string[] = [], warnings: string[] = [], bom: RigLine[] = [];
  const add = (qty: number, name: string) => { if (qty > 0) bom.push({ qty, name }); };
  if (Math.abs(w.curveDeg) > 0.01) warnings.push('Ledwall curvo: o cálculo trata-o como reto (pontos e stacks ao longo da corda).');
  if (Math.abs(w.rot[1]) > 0.5 || Math.abs(w.rot[2]) > 0.5) warnings.push('O ledwall está inclinado (pitch/roll): o cálculo assume-o na vertical.');

  if (rig.mode === 'flown') {
    const at = HW[rig.attach];
    const pointWLL = Math.min(HW.shackle.wll, HW.sling.wll, at.wll);
    let bars: number, pointKg: number, hardwareKg: number;
    if (usesOx(rig, panel)) {
      // Prolights: OXHGB02 (2 colunas, 2 olhais) e OXHGB01 (1 coluna, 1 olhal) — um ponto por coluna.
      const L = oxLayout(w, panel, rig.supportM);
      const n2 = L.bars.filter((b) => b.n === 2).length, n1 = L.bars.length - n2;
      const barKg = n2 * OX_HW.bar2.kg + n1 * OX_HW.bar1.kg;
      const rigPerPoint = HW.shackle.kg * 2 + HW.sling.kg + at.kg;
      bars = cols;
      hardwareKg = barKg + cols * rigPerPoint;
      pointKg = rows * kg + barKg / cols + rigPerPoint;
      add(n2, OX_HW.bar2.name); add(n1, OX_HW.bar1.name);
      add(cols * 2, HW.shackle.name); add(cols, HW.sling.name); add(cols, at.name);
      warnings.push(OX_NOTE);
    } else if (usesSpiderFly(rig, panel)) {
      // Traulux: a barra de 500 mm do Spider vai em cima de cada coluna, já com o conector de suspensão (um ponto por coluna).
      const rigPerPoint = HW.shackle.kg * 2 + HW.sling.kg + at.kg;
      bars = cols;
      hardwareKg = cols * (SPIDER_HW.base.kg + rigPerPoint);
      pointKg = rows * kg + SPIDER_HW.base.kg + rigPerPoint;
      add(cols, 'Traulux Spider — barra 500 mm (base / flybar) com conector de suspensão');
      add(cols * 2, HW.shackle.name); add(cols, HW.sling.name); add(cols, at.name);
      warnings.push('Traulux suspensa: as mesmas barras do ground stack, em cima de cada coluna, com o conector para manilha, estropo, cabo de aço ou clamp de motor. Pesos estimados.');
    } else {
      // Fly bars: cada uma leva round(barM / largura do painel) colunas e tem um ponto de suspensão.
      const per = Math.max(1, Math.round(rig.barM / pw));
      bars = Math.ceil(cols / per);
      const bar = rig.barM === 1 ? HW.bar1 : HW.bar05;
      const hwPerPoint = bar.kg + HW.shackle.kg * 2 + HW.sling.kg + at.kg;
      pointKg = per * rows * kg + hwPerPoint;
      hardwareKg = bars * hwPerPoint;
      add(bars, bar.name); add(bars * 2, HW.shackle.name); add(bars, HW.sling.name); add(bars, at.name);
    }
    const maxHang = panel.maxHang ?? rig.maxHang;
    if (!maxHang) warnings.push(`O ${panel.model} não tem máximo de painéis suspensos na base de dados: escreve o valor do manual do fabricante.`);
    else if (rows > maxHang) problems.push(`${rows} painéis suspensos na vertical: o máximo é ${maxHang}.`);
    if (pointKg * DYNAMIC > pointWLL) problems.push(`Cada ponto leva ${r1(pointKg)} kg (× ${DYNAMIC} = ${r1(pointKg * DYNAMIC)} kg): acima da WLL do elo mais fraco (${pointWLL} kg — ${pointWLL === at.wll ? at.name : HW.sling.name}).`);
    // Motores: no truss (com o peso dele e dos projetores) ou um por ponto.
    let total = ledKg + hardwareKg, span = width;
    const t = rig.truss ? allTrusses(project).find((i) => i.id === rig.truss) : undefined;
    if (rig.truss && !t) warnings.push('A truss escolhida já não existe: os pontos ficam livres.');
    if (t) {
      const tt = trussType(t.model);
      const projKg = projectorsOnTruss(project, t).reduce((a, x) => a + projectorKg(x.item.id), 0);
      total += tt.kgPerM * t.length + projKg;
      span = t.length;
      base.trussName = t.name;
      if (rig.attach === 'eyebolt') warnings.push('Na truss usa clamps ou o adaptador do fabricante (o olhal é para pontos no teto / motores).');
      if (width > t.length + 0.01) problems.push(`O ledwall (${r1(width)} m) é mais largo do que a truss (${r1(t.length)} m).`);
    }
    const auto = t ? Math.max(2, Math.ceil(span / 4) + 1, Math.ceil((total * DYNAMIC) / rig.motorWLL)) : bars;
    const motors = rig.motors > 0 ? rig.motors : auto;
    const motorKg = (total * DYNAMIC) / motors;
    if (motorKg > rig.motorWLL) problems.push(`Cada motor leva ~${r1(motorKg)} kg (com × ${DYNAMIC}): acima da WLL de ${rig.motorWLL} kg. Usa mais motores ou motores maiores.`);
    if (t && span / Math.max(1, motors - 1) > 4.01) warnings.push(`Motores a mais de 4 m uns dos outros na truss (${r1(span / (motors - 1))} m): confirma a flecha e a carga da truss na tabela do fabricante.`);
    add(motors, `Motor de corrente ${rig.motorWLL} kg (D8+ ou D8 conforme o local)`);
    if (t) add(motors, `${HW.sling.name} + 2× ${HW.shackle.name} (motor ao truss)`);
    warnings.push('Cargas por motor assumem distribuição uniforme; cargas reais dependem da posição dos pontos.');
    Object.assign(base, { points: bars, pointKg, pointWLL, motors, motorKg, hardwareKg });
  } else if (usesSpider(rig, panel)) {
    // Traulux Spider: base de chão e pé traseiro com torre em escada por cada coluna; braço por linha; travamento entre torres.
    const L = spiderLayout(w, panel, rig.supportM);
    const pd = panel.panel.d / 1000, T = L.towers.length;
    const braceM = L.braceLen.reduce((a, b) => a + b, 0) * L.modules;
    const towerKg = L.modules * SPIDER_HW.module.kg + rows * SPIDER_HW.arm.kg;
    const legKg = SPIDER_HW.leg.kg, baseKg = SPIDER_HW.base.kg;
    const braceKg = braceM * SPIDER_HW.brace.kgPerM + L.braces * 2 * SPIDER_HW.swivel.kg;
    const hardwareKg = cols * baseKg + T * (legKg + towerKg) + braceKg;
    const stacks = T, perFoot = ballastPerFoot(rig, panel, height), ballastKg = stacks * perFoot, discs = discsPerFoot(rig, panel, height);
    add(cols, SPIDER_HW.base.name); add(T, SPIDER_HW.leg.name); add(T * L.modules, SPIDER_HW.module.name);
    add(T * rows, SPIDER_HW.arm.name);
    if (L.braces) { add(L.braces, `${SPIDER_HW.brace.name} (~${r1(braceM / L.braces * 100) / 100} m)`); add(L.braces * 2, SPIDER_HW.swivel.name); }
    ballastBom(add, stacks, discs, perFoot, 'por pé traseiro, sobre o pé nivelador');
    if (!rig.maxStack) warnings.push(`Sem máximo de painéis empilhados para o ${panel.model}: os desenhos da Traulux não o dão — escreve o valor do manual / da Charmex.`);
    else if (rows > rig.maxStack) problems.push(`${rows} painéis empilhados: o máximo é ${rig.maxStack}.`);
    // Derrube por coluna somado ao ledwall: pivô à frente na face do LED; para trás, no pé nivelador.
    const H = rig.hLoadKgM2 * width * height;
    const yBase = Math.max(0, w.pos[1] - height / 2);
    const overturn = OVERTURN_SF * H * (yBase + height / 2);
    // Braços a partir do centro do cabinet (z = 0): frente a pd/2; tubos da torre a pd/2 + 0,14 / 0,38; pé a pd/2 + 0,74.
    const front = pd / 2, towerArm = pd / 2 + (SPIDER.front + SPIDER.rear) / 2, legArm = pd / 2 + SPIDER.legLen / 2, foot = pd / 2 + SPIDER.footAt;
    const braceArm = pd / 2 + SPIDER.rear;
    const fixedFwd = ledKg * front + cols * baseKg * front + T * towerKg * (front + towerArm) + T * legKg * (front + legArm) + braceKg * (front + braceArm);
    const fwd = fixedFwd + ballastKg * (front + foot);
    const back = (ledKg + cols * baseKg) * foot + T * towerKg * (foot - towerArm) + T * legKg * (foot - legArm) + braceKg * (foot - braceArm);
    const restore = Math.min(fwd, back);
    const needFwd = Math.max(0, (overturn - fixedFwd) / (front + foot));
    const ballastNeedKg = Math.ceil(needFwd / stacks);
    if (restore < overturn) problems.push(`Derrube: momento estabilizador ${r1(restore)} kg·m < derrubador ${r1(overturn)} kg·m (carga horizontal ${rig.hLoadKgM2} kg/m² × ${OVERTURN_SF}).${discs ? ` Precisa de ~${Math.ceil(Math.max(0, ballastNeedKg - HOLDER.kg) / DISC.kg)} discos por pé.` : ''}`);
    if (L.towerTop < SPIDER.baseH + height) problems.push('As torres não chegam ao topo do ledwall.');
    const total = ledKg + hardwareKg + ballastKg;
    // Cada coluna assenta na base (frente) e no pé nivelador (trás).
    Object.assign(base, {
      system: 'spider', stacks, bases: cols, supports: L.towers, modules: L.modules, towerTop: L.towerTop, discs,
      spanM: T > 1 ? Math.max(...L.towers.slice(1).map((c, i) => (c - L.towers[i]) * pw)) : 0, ballastKg, ballastNeedKg,
      overturnKgm: overturn, restoreKgm: restore, hardwareKg, footKg: total / (cols + T), floorKgM2: total / (width * L.depth),
    });
    const off = (w.pos[1] - height / 2) - SPIDER.baseH;
    if (Math.abs(off) > 0.02) warnings.push(`Com o Spider a 1.ª linha fica ${Math.round(SPIDER.baseH * 100)} cm acima do chão (base de chão); o ledwall está a ${r1((w.pos[1] - height / 2) * 100)} cm.`);
    warnings.push(SPIDER_NOTE);
  } else if (usesOx(rig, panel)) {
    // Prolights OX: ground bars OXHGB por baixo da 1.ª linha; apoios traseiros OXCJB com quadros OXBS e ligadores OXBSC.
    const L = oxLayout(w, panel, rig.supportM);
    const pd = panel.panel.d / 1000;
    const n2 = L.bars.filter((b) => b.n === 2).length, n1 = L.bars.length - n2;
    const sup = L.supports.length;
    const n41 = L.frames.filter((f) => f === 41).length, n21 = L.frames.length - n41;
    const barKg = n2 * OX_HW.bar2.kg + n1 * OX_HW.bar1.kg;
    const supKg = OX_HW.cjb.kg + n41 * OX_HW.bs41.kg + n21 * OX_HW.bs21.kg + L.connectors * OX_HW.bsc.kg;
    const hardwareKg = barKg + sup * supKg;
    const perFoot = ballastPerFoot(rig, panel, height), discs = discsPerFoot(rig, panel, height), ballastKg = sup * perFoot;
    add(n2, OX_HW.bar2.name); add(n1, OX_HW.bar1.name); add(sup, OX_HW.cjb.name);
    add(sup * n41, OX_HW.bs41.name); add(sup * n21, OX_HW.bs21.name); add(sup * L.connectors, OX_HW.bsc.name);
    ballastBom(add, sup, discs, perFoot, 'por apoio OXCJB, no fim do apoio');
    const maxStack = rig.maxStack || panel.maxStack || 0;
    if (!maxStack) warnings.push(`Sem máximo de painéis empilhados para o ${panel.model}: escreve o valor do manual do fabricante.`);
    else if (rows > maxStack) problems.push(`${rows} painéis empilhados: o máximo é ${maxStack}.`);
    // Derrube: para a frente roda sobre a frente da ground bar; para trás, sobre o pé de trás do OXCJB.
    const H = rig.hLoadKgM2 * width * height;
    const yBase = Math.max(0, w.pos[1] - height / 2);
    const overturn = OVERTURN_SF * H * (yBase + height / 2);
    const front = OX.barW / 2, zF = OX.barW / 2; // frente do OXCJB = costas da barra
    const cjbArm = zF + OX.cjbLen / 2, frameArm = zF + OX.plate0 + OX.bsDepth / 2, ballArm = zF + OX.ballastAt, rear = zF + OX.cjbFeet[1];
    const frKg = n41 * OX_HW.bs41.kg + n21 * OX_HW.bs21.kg + L.connectors * OX_HW.bsc.kg;
    const fixedFwd = (ledKg + barKg) * front + sup * (OX_HW.cjb.kg * (front + cjbArm) + frKg * (front + frameArm));
    const fwd = fixedFwd + ballastKg * (front + ballArm);
    const back = (ledKg + barKg) * rear + sup * (OX_HW.cjb.kg * (rear - cjbArm) + frKg * (rear - frameArm)) - ballastKg * Math.max(0, ballArm - rear);
    const restore = Math.min(fwd, back);
    const ballastNeedKg = Math.ceil(Math.max(0, (overturn - fixedFwd) / (front + ballArm)) / sup);
    if (restore < overturn) problems.push(`Derrube: momento estabilizador ${r1(restore)} kg·m < derrubador ${r1(overturn)} kg·m (carga horizontal ${rig.hLoadKgM2} kg/m² × ${OVERTURN_SF}).${discs ? ` Precisa de ~${Math.ceil(Math.max(0, ballastNeedKg - HOLDER.kg) / DISC.kg)} discos por apoio.` : ''}`);
    const pw2 = pw, gaps = L.supports.slice(1).map((k, i) => (k - L.supports[i]) * pw2);
    const spanM = gaps.length ? Math.max(...gaps) : 0;
    if (spanM > rig.supportM + 1e-6) problems.push(`Apoios a ${r1(spanM)} m uns dos outros (máximo ${rig.supportM} m).`);
    if (L.frameTop < OX_BASE_H + height - 0.15 - 1e-6) problems.push('Os quadros OXBS não chegam ao topo do ledwall.');
    const total = ledKg + hardwareKg + ballastKg;
    // Apoios no chão: pés das barras (2 ou 3 cada) e 2 pés por OXCJB.
    const feet = n1 * 2 + n2 * 3 + sup * 2;
    Object.assign(base, {
      system: 'ox', stacks: sup, bases: L.bars.length, supports: L.supports, frames: L.frames, towerTop: L.frameTop, discs, spanM,
      ballastKg, ballastNeedKg, overturnKgm: overturn, restoreKgm: restore, hardwareKg, footKg: total / feet,
      floorKgM2: total / (width * (pd / 2 + OX.barW / 2 + OX.cjbLen)),
    });
    const off = (w.pos[1] - height / 2) - OX_BASE_H;
    if (Math.abs(off) > 0.02) warnings.push(`Com a ground bar OXHGB a 1.ª linha fica ${Math.round(OX_BASE_H * 1000)} mm acima do chão; o ledwall está a ${Math.round((w.pos[1] - height / 2) * 1000)} mm.`);
    warnings.push(OX_NOTE);
  } else {
    // No chão: base plates por baixo das colunas e stacks (escoras) para trás, com lastro no fim de cada stack.
    const per = Math.max(1, Math.round(rig.baseM / pw));
    const bases = Math.ceil(cols / per);
    const plate = rig.baseM === 1 ? HW.base1 : HW.base05;
    const stacks = Math.max(2, Math.ceil(width / MAX_SPAN) + 1);
    const spanM = width / (stacks - 1);
    const stackKg = HW.stack.kgPerM * rig.stackM;
    const hardwareKg = bases * plate.kg + stacks * stackKg;
    const perFoot = ballastPerFoot(rig, panel, height), discs = discsPerFoot(rig, panel, height);
    const ballastKg = stacks * perFoot;
    add(bases, plate.name); add(stacks, `${HW.stack.name} ${rig.stackM} m`);
    ballastBom(add, stacks, discs, perFoot, 'por stack');
    const maxStack = rig.maxStack || panel.maxStack || 0;
    if (!maxStack) warnings.push(`Sem máximo de painéis empilhados para o ${panel.model}: escreve o valor do manual do fabricante.`);
    else if (rows > maxStack) problems.push(`${rows} painéis empilhados: o máximo é ${maxStack}.`);
    // Derrube (por parede inteira): carga horizontal × 1,5 a meia altura (mais a altura da base ao chão).
    const H = rig.hLoadKgM2 * width * height;
    const yBase = Math.max(0, w.pos[1] - height / 2);
    const overturn = OVERTURN_SF * H * (yBase + height / 2);
    // Para a frente roda sobre a frente da base plate (ledwall ao meio da base); para trás, sobre o fim dos stacks.
    const half = rig.baseM / 2;
    const fwd = ledKg * half + bases * plate.kg * half + stacks * stackKg * (half + rig.stackM / 2) + ballastKg * (half + rig.stackM);
    const back = (ledKg + bases * plate.kg) * (half + rig.stackM) + stacks * stackKg * (rig.stackM / 2);
    const restore = Math.min(fwd, back);
    // Lastro mínimo: estabilidade para a frente e lastro ≥ peso do LED.
    const needFwd = Math.max(0, (overturn - (ledKg * half + bases * plate.kg * half + stacks * stackKg * (half + rig.stackM / 2))) / (half + rig.stackM));
    const ballastNeedKg = Math.ceil(Math.max(needFwd, ledKg) / stacks);
    if (restore < overturn) problems.push(`Derrube: momento estabilizador ${r1(restore)} kg·m < derrubador ${r1(overturn)} kg·m (carga horizontal ${rig.hLoadKgM2} kg/m² × ${OVERTURN_SF}).`);
    if (ballastKg < ledKg) problems.push(`Lastro total ${r1(ballastKg)} kg < peso do LED ${r1(ledKg)} kg: põe pelo menos ${ballastNeedKg} kg por stack.`);
    if (spanM > MAX_SPAN + 1e-6) problems.push(`Troço sem stack de ${r1(spanM)} m (máximo ${MAX_SPAN} m).`);
    const total = ledKg + hardwareKg + ballastKg;
    // Cada base plate assenta em 2 pés; os stacks têm 1 pé cada.
    const feet = bases * 2 + stacks;
    Object.assign(base, {
      system: 'generic', stacks, bases, discs, spanM, ballastKg, ballastNeedKg, overturnKgm: overturn, restoreKgm: restore, hardwareKg,
      footKg: total / feet, floorKgM2: total / (width * (rig.baseM + rig.stackM)),
    });
    if (w.pos[1] - height / 2 > 0.05) warnings.push(`O ledwall está ${r1(w.pos[1] - height / 2)} m acima do chão: o ground stack assume-o pousado no chão (ou num praticável).`);
  }
  if (panel.env === 'outdoor' && rig.hLoadKgM2 < 30) warnings.push('Painel de exterior: a carga horizontal de vento costuma ser muito maior do que 10 kg/m² — usa o valor do engenheiro.');
  const unknown = warnings.some((x) => /não tem máximo|Sem máximo/.test(x));
  base.verdict = problems.length ? 'unsafe' : unknown ? 'unknown' : 'ok';
  return { ...base, problems, warnings, bom };
}

export const VERDICT_LABEL: Record<RigResult['verdict'], string> = {
  ok: 'Estável (cálculo indicativo)', unsafe: 'NÃO SEGURO', unknown: 'Por confirmar (faltam dados do fabricante)', none: 'Sem estrutura definida',
};
