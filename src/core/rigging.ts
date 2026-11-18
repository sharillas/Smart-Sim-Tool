// Estrutura de paredes LED (Bloco E): suspensas (fly bars, pontos, fixação ao truss, motores) ou no chão
// (base plates, stacks e lastro), com verificação INDICATIVA de suspensão, derrube e lastro.
// Ferragens genéricas com pesos e WLL típicos: não substitui o manual do fabricante nem um rigger/engenheiro.
import type { DbLed } from './db';
import type { LedWallItem, Project, TrussItem } from './model';
import { projectorsOnTruss, trussType } from './truss';

export const RIG_NOTE = 'Verificação indicativa, com ferragens genéricas: confirma com o manual do fabricante do painel, um rigger certificado / engenheiro e as regras do local antes de montar.';

export type RigMode = 'none' | 'flown' | 'stack';
export type Attach = 'eyebolt' | 'clamp' | 'adapter';

export interface LedRig {
  mode: RigMode;
  /** Suspensa: largura da fly bar (m): 0,5 = 1 painel de 500 mm, 1 = 2 painéis. */
  barM: 0.5 | 1;
  /** Fixação de cada ponto: olhal (eyebolt) + manilha + estropo, clamp de truss ou adaptador do fabricante. */
  attach: Attach;
  /** Truss onde a parede fica pendurada ('' = pontos livres, cada um no seu motor). */
  truss: string;
  /** Motores: 0 = automático. */
  motors: number;
  /** WLL de cada motor (kg). */
  motorWLL: 250 | 500 | 1000 | 2000;
  /** No chão: base plate (m de fundo) e comprimento do stack para trás (m). */
  baseM: 0.5 | 1;
  stackM: number;
  /** Lastro por stack (kg). */
  ballastKg: number;
  /** Carga horizontal de cálculo (kg/m² de parede): interior ~10, exterior com vento muito mais. */
  hLoadKgM2: number;
  /** Máximos do fabricante quando a base de dados não os tem (0 = desconhecido). */
  maxHang: number;
  maxStack: number;
}

export const defaultRig = (): LedRig => ({
  mode: 'none', barM: 1, attach: 'eyebolt', truss: '', motors: 0, motorWLL: 1000,
  baseM: 1, stackM: 1.5, ballastKg: 0, hLoadKgM2: 10, maxHang: 0, maxStack: 0,
});
export const rigOf = (w: LedWallItem): LedRig => ({ ...defaultRig(), ...w.rig });

/** Ferragens genéricas (peso em kg, WLL em kg). */
export const HW = {
  bar05: { name: 'Fly bar / header bar 0,5 m (código do fabricante)', kg: 4 },
  bar1: { name: 'Fly bar / header bar 1 m (código do fabricante)', kg: 7 },
  shackle: { name: 'Manilha 3,25 t', kg: 0.6, wll: 3250 },
  sling: { name: 'Estropo de aço 1 m', kg: 1.2, wll: 1000 },
  eyebolt: { name: 'Olhal (eyebolt) M12', kg: 0.3, wll: 340 },
  clamp: { name: 'Clamp de truss (half coupler)', kg: 0.7, wll: 500 },
  adapter: { name: 'Adaptador de suspensão do fabricante', kg: 1.5, wll: 500 },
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
  /** No chão. */
  stacks: number;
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

export function analyzeRig(w: LedWallItem, panel: DbLed | undefined, project: Project, projectorKg: (id: string) => number = () => 0): RigResult {
  const rig = rigOf(w);
  const cols = Math.max(1, Math.round(w.cols)), rows = Math.max(1, Math.round(w.rows));
  const kg = panel?.kg ?? 0, pw = (panel?.panel.w ?? 500) / 1000, ph = (panel?.panel.h ?? 500) / 1000;
  const ledKg = cols * rows * kg;
  const width = cols * pw, height = rows * ph;
  const base: RigResult = {
    id: w.id, name: w.name, mode: rig.mode, ledKg, hardwareKg: 0, columnKg: rows * kg, points: 0, pointKg: 0, pointWLL: 0,
    motors: 0, motorKg: 0, trussName: null, stacks: 0, bases: 0, spanM: 0, ballastKg: 0, ballastNeedKg: 0,
    overturnKgm: 0, restoreKgm: 0, footKg: 0, floorKgM2: 0, verdict: 'none', problems: [], warnings: [], bom: [],
  };
  if (rig.mode === 'none' || !panel) return base;
  const problems: string[] = [], warnings: string[] = [], bom: RigLine[] = [];
  const add = (qty: number, name: string) => { if (qty > 0) bom.push({ qty, name }); };
  if (Math.abs(w.curveDeg) > 0.01) warnings.push('Parede curva: o cálculo trata-a como reta (pontos e stacks ao longo da corda).');
  if (Math.abs(w.rot[1]) > 0.5 || Math.abs(w.rot[2]) > 0.5) warnings.push('A parede está inclinada (pitch/roll): o cálculo assume-a na vertical.');

  if (rig.mode === 'flown') {
    // Fly bars: cada uma leva round(barM / largura do painel) colunas e tem um ponto de suspensão.
    const per = Math.max(1, Math.round(rig.barM / pw));
    const bars = Math.ceil(cols / per);
    const bar = rig.barM === 1 ? HW.bar1 : HW.bar05;
    const at = HW[rig.attach];
    const hwPerPoint = bar.kg + HW.shackle.kg * 2 + HW.sling.kg + at.kg;
    const pointKg = per * rows * kg + hwPerPoint;
    const pointWLL = Math.min(HW.shackle.wll, HW.sling.wll, at.wll);
    const hardwareKg = bars * hwPerPoint;
    add(bars, bar.name); add(bars * 2, HW.shackle.name); add(bars, HW.sling.name); add(bars, at.name);
    const maxHang = panel.maxHang ?? rig.maxHang;
    if (!maxHang) warnings.push(`O ${panel.model} não tem máximo de painéis suspensos na base de dados: escreve o valor do manual do fabricante.`);
    else if (rows > maxHang) problems.push(`${rows} painéis suspensos na vertical: o máximo é ${maxHang}.`);
    if (pointKg * DYNAMIC > pointWLL) problems.push(`Cada ponto leva ${r1(pointKg)} kg (× ${DYNAMIC} = ${r1(pointKg * DYNAMIC)} kg): acima da WLL do elo mais fraco (${pointWLL} kg — ${pointWLL === at.wll ? at.name : HW.sling.name}).`);
    // Motores: no truss (com o peso dele e dos projetores) ou um por ponto.
    let total = ledKg + hardwareKg, span = width;
    const t = rig.truss ? project.items.find((i): i is TrussItem => i.type === 'truss' && i.id === rig.truss) : undefined;
    if (rig.truss && !t) warnings.push('A truss escolhida já não existe: os pontos ficam livres.');
    if (t) {
      const tt = trussType(t.model);
      const projKg = projectorsOnTruss(project, t).reduce((a, x) => a + projectorKg(x.item.id), 0);
      total += tt.kgPerM * t.length + projKg;
      span = t.length;
      base.trussName = t.name;
      if (rig.attach === 'eyebolt') warnings.push('Na truss usa clamps ou o adaptador do fabricante (o olhal é para pontos no teto / motores).');
      if (width > t.length + 0.01) problems.push(`A parede (${r1(width)} m) é mais larga do que a truss (${r1(t.length)} m).`);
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
  } else {
    // No chão: base plates por baixo das colunas e stacks (escoras) para trás, com lastro no fim de cada stack.
    const per = Math.max(1, Math.round(rig.baseM / pw));
    const bases = Math.ceil(cols / per);
    const plate = rig.baseM === 1 ? HW.base1 : HW.base05;
    const stacks = Math.max(2, Math.ceil(width / MAX_SPAN) + 1);
    const spanM = width / (stacks - 1);
    const stackKg = HW.stack.kgPerM * rig.stackM;
    const hardwareKg = bases * plate.kg + stacks * stackKg;
    const ballastKg = stacks * rig.ballastKg;
    add(bases, plate.name); add(stacks, `${HW.stack.name} ${rig.stackM} m`);
    if (rig.ballastKg > 0) add(stacks, `Lastro ${rig.ballastKg} kg (por stack)`);
    const maxStack = rig.maxStack;
    if (!maxStack) warnings.push(`Sem máximo de painéis empilhados para o ${panel.model}: escreve o valor do manual do fabricante.`);
    else if (rows > maxStack) problems.push(`${rows} painéis empilhados: o máximo é ${maxStack}.`);
    // Derrube (por parede inteira): carga horizontal × 1,5 a meia altura (mais a altura da base ao chão).
    const H = rig.hLoadKgM2 * width * height;
    const yBase = Math.max(0, w.pos[1] - height / 2);
    const overturn = OVERTURN_SF * H * (yBase + height / 2);
    // Para a frente roda sobre a frente da base plate (parede ao meio da base); para trás, sobre o fim dos stacks.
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
      stacks, bases, spanM, ballastKg, ballastNeedKg, overturnKgm: overturn, restoreKgm: restore, hardwareKg,
      footKg: total / feet, floorKgM2: total / (width * (rig.baseM + rig.stackM)),
    });
    if (w.pos[1] - height / 2 > 0.05) warnings.push(`A parede está ${r1(w.pos[1] - height / 2)} m acima do chão: o ground stack assume-a pousada no chão (ou num praticável).`);
  }
  if (panel.env === 'outdoor' && rig.hLoadKgM2 < 30) warnings.push('Painel de exterior: a carga horizontal de vento costuma ser muito maior do que 10 kg/m² — usa o valor do engenheiro.');
  const unknown = warnings.some((x) => /não tem máximo|Sem máximo/.test(x));
  base.verdict = problems.length ? 'unsafe' : unknown ? 'unknown' : 'ok';
  return { ...base, problems, warnings, bom };
}

export const VERDICT_LABEL: Record<RigResult['verdict'], string> = {
  ok: 'Estável (cálculo indicativo)', unsafe: 'NÃO SEGURO', unknown: 'Por confirmar (faltam dados do fabricante)', none: 'Sem estrutura definida',
};
