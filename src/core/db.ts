// Base de dados de equipamento (data/equipment.json) e catálogo de consulta.

export interface ShiftRange {
  v: [number, number];
  h: [number, number];
  verified?: boolean;
  note?: string;
}

/** Frame de rigging do fabricante (medidas por fora, em metros). */
export interface DbFrame {
  name: string;
  /** N.º de artigo do fabricante. */
  order?: string;
  w: number;
  h: number;
  d: number;
  /** Peso a somar ao do projetor (0 quando o peso do projetor já o inclui). */
  kg: number;
  /** Faz parte do projetor: não se pode tirar. */
  integrated?: boolean;
  note?: string;
  src?: string[];
}

export type Chassis = 'udx' | 'udm' | 'f80' | 'flm' | 'rlm' | 'hdx' | 'griffyn' | 'epsonpu' | 'panrq' | 'sonyl' | 'sonyp';

export interface DbProjector {
  id: string;
  brand: string;
  model: string;
  series?: string;
  /** Família de baioneta/lentes. */
  family: string;
  /** Coluna de throw ratio a usar em `lens.tr`. */
  trCol: string;
  res: [number, number];
  lumens: number;
  lumNote?: string;
  resNote?: string;
  /** Corpo em metros. */
  body: { w: number; h: number; d: number };
  kg: number;
  power?: { max?: number; typ?: number; stby?: number; note?: string };
  /** Uniformidade cantos/centro publicada (0–1); sem dados usa 0,85. */
  uniformity?: number;
  /** Forma do chassis na vista 3D; sem valor usa o modelo genérico. */
  chassis?: Chassis;
  /** Frame de rigging oficial deste modelo. */
  frame?: DbFrame;
  verified?: boolean;
  src?: string[];
  /** Unidades em stock (só na base de dados de stock, data/equipment-stock.json). */
  stock?: number;
}

/** Frame em uso: o do modelo, se existir e estiver ligado no projetor (ligado por omissão; o integrado está sempre). */
export function frameOf(p: DbProjector | undefined, item: { frame?: boolean }): DbFrame | undefined {
  const f = p?.frame;
  return f && (f.integrated || item.frame !== false) ? f : undefined;
}

/** Peso a pendurar: projetor mais frame em uso. */
export function projectorKg(p: DbProjector | undefined, item: { frame?: boolean }): number {
  return (p?.kg ?? 0) + (frameOf(p, item)?.kg ?? 0);
}

export interface DbLens {
  id: string;
  brand: string;
  model: string;
  type: string;
  family: string;
  /** Throw ratio [wide, tele] por coluna (família de chip). */
  tr: Record<string, [number, number]>;
  shift?: ShiftRange | null;
  shiftBy?: Record<string, ShiftRange | null>;
  /** Lúmenes efetivos por projetor quando a lente reduz o fluxo. */
  lumens?: Record<string, number>;
  /** Abertura (número f) para a profundidade de campo; sem dados usa 2,0. */
  fNumber?: number;
  src?: string[];
  /** Unidades em stock (as lentes incorporadas não têm: vão com o projetor). */
  stock?: number;
}

export interface DbLed {
  id: string;
  brand: string;
  model: string;
  series?: string;
  env: 'indoor' | 'outdoor';
  /** Pixel pitch em mm. */
  pitch: number;
  /** Painel em mm. */
  panel: { w: number; h: number; d: number };
  res: [number, number];
  kg: number;
  nits: number;
  /** Consumo por painel em W. */
  power: { max: number; avg: number };
  refresh?: number;
  ip?: string;
  /** Curvatura por junta em graus (negativo = convexo). */
  curve?: { min: number; max: number } | null;
  /** Cabinet de canto: arco de N graus (a largura `panel.w` é o comprimento do arco na face). */
  cornerDeg?: number;
  /** Ângulos que o fecho de curva permite (graus, positivos; vale para côncavo e convexo). */
  curveSteps?: number[];
  /** Cabinet que dobra em duas metades de fábrica (T-Rent Flex): ângulos possíveis de cada metade (graus, positivos; côncavo e convexo). */
  halfSteps?: number[];
  /** N.º máximo de painéis suspensos na vertical. */
  maxHang?: number;
  /** N.º máximo de painéis empilhados na vertical (ground stack). */
  maxStack?: number;
  /** Sistema de estrutura do fabricante modelado na app. */
  stack?: 'traulux-spider' | 'prolights-ox';
  transparency?: number;
  /** 'fabricante' | 'secundario' | 'parcial'. */
  verified: string;
  note?: string;
  src?: string[];
}

export type Signal = 'hdmi' | 'sdi' | 'dp' | 'dvi' | 'led' | 'fiber' | 'eth' | 'ref' | 'audio';

/** Grupo de portas iguais de um dispositivo (ex.: 16× Ethernet de saída). */
export interface PortGroup {
  id: string;
  label: string;
  dir: 'in' | 'out';
  type: Signal;
  count: number;
}

/** Capacidade de uma controladora LED. */
export interface LedCapacity {
  ethPorts: number;
  optPorts: number;
  maxPixels: number;
  /** Píxeis por porta a 60 Hz com fonte de 8 bit e de 10 bit. */
  pxPerPort8: number;
  pxPerPort10: number;
  maxWidth: number | null;
  maxHeight: number | null;
  /**
   * Entradas de vídeo da ficha, a 60 Hz: resolução standard máxima (w × h) por conector. Com `maxWidth`/`maxHeight`
   * o conector aceita resoluções personalizadas até esses lados, dentro de `maxPixels` (ou w × h se faltar).
   */
  inputs?: { id: string; label: string; w: number; h: number; maxPixels?: number; maxWidth?: number; maxHeight?: number; src?: string }[];
  /** Saídas de fibra: portas Ethernet por OPT principal, n.º de OPT principais e de OPT de backup (cópias). */
  fiber?: { perOpt: number; main: number; backup: number };
}

export interface DbDevice {
  id: string;
  brand: string;
  model: string;
  category: string;
  ports: PortGroup[];
  led?: LedCapacity;
  powerW?: number;
  /** Peso (kg) e medidas L × P × A (mm) da ficha. */
  kg?: number;
  sizeMm?: [number, number, number];
  /** Conversor de fibra: 'SM' = single mode, 'MM' = multimode. */
  fiberMode?: 'SM' | 'MM';
  /** Equipamento que existe em stock (aparece primeiro nas listas). */
  stock?: boolean;
  /** 'fabricante' | 'secundario' | 'generico'. */
  verified: string;
  note?: string;
  src?: string[];
}

export interface EquipmentDb {
  schema: number;
  version: string;
  sources: Record<string, { t: string; u: string }>;
  conventions: { shiftUnit: Record<string, 'half' | 'full'>; note?: string };
  projectors: DbProjector[];
  lenses: DbLens[];
  led: DbLed[];
  devices: DbDevice[];
}

export class Catalog {
  private pm = new Map<string, DbProjector>();
  private lm = new Map<string, DbLens>();
  private dm = new Map<string, DbLed>();
  private vm = new Map<string, DbDevice>();
  /** Equipamento editado ou criado pelo utilizador (biblioteca local deste computador). */
  private userDev = new Map<string, DbDevice>();
  /** Definições guardadas dentro do projeto aberto; têm prioridade para o ficheiro abrir igual noutro computador. */
  private projDev = new Map<string, DbDevice>();

  constructor(public readonly db: EquipmentDb) {
    for (const p of db.projectors) this.pm.set(p.id, p);
    for (const l of db.lenses) this.lm.set(l.id, l);
    for (const d of db.led) this.dm.set(d.id, d);
    for (const d of db.devices ?? []) this.vm.set(d.id, d);
  }

  projector(id: string): DbProjector | undefined { return this.pm.get(id); }
  lens(id: string): DbLens | undefined { return this.lm.get(id); }
  led(id: string): DbLed | undefined { return this.dm.get(id); }
  device(id: string): DbDevice | undefined { return this.projDev.get(id) ?? this.userDev.get(id) ?? this.vm.get(id); }
  /** Versão original da base de dados (sem edições). */
  builtinDevice(id: string): DbDevice | undefined { return this.vm.get(id); }
  userDevice(id: string): DbDevice | undefined { return this.userDev.get(id); }
  userDevices(): DbDevice[] { return [...this.userDev.values()]; }
  /** O utilizador alterou ou criou este equipamento. */
  isEdited(id: string): boolean { return this.userDev.has(id) || this.projDev.has(id); }

  setUserDevices(list: DbDevice[]): void {
    this.userDev = new Map(list.filter((d) => d?.id).map((d) => [d.id, d]));
  }
  setProjectDevices(list: DbDevice[] | undefined): void {
    this.projDev = new Map((list ?? []).filter((d) => d?.id).map((d) => [d.id, d]));
  }
  saveUserDevice(d: DbDevice): void { this.userDev.set(d.id, d); if (this.projDev.has(d.id)) this.projDev.set(d.id, d); }
  removeUserDevice(id: string): void { this.userDev.delete(id); this.projDev.delete(id); }

  /** Todos os dispositivos com as edições aplicadas: os da base de dados pela ordem original e os novos no fim. */
  devices(): DbDevice[] {
    const ids = [...this.vm.keys()];
    for (const id of [...this.userDev.keys(), ...this.projDev.keys()]) if (!ids.includes(id)) ids.push(id);
    return ids.map((id) => this.device(id)!);
  }
  /** Controladoras LED (dispositivos com capacidade de píxeis). */
  ledProcessors(): DbDevice[] { return this.devices().filter((d) => d.led); }

  /** Lentes com throw ratio publicado para este projetor. */
  lensesFor(p: DbProjector): DbLens[] {
    return this.db.lenses.filter((l) => l.family === p.family && l.tr[p.trCol] !== undefined);
  }

  /** Gama de lens shift (em % do fabricante) desta lente neste projetor. */
  shiftRange(l: DbLens, p: DbProjector): ShiftRange | null {
    if (l.shiftBy && p.trCol in l.shiftBy) return l.shiftBy[p.trCol];
    return l.shift ?? null;
  }

  /** 'half': 100 % = meia imagem (Barco, Christie). 'full': 100 % = imagem inteira (Panasonic, Epson). */
  shiftUnit(p: DbProjector): 'half' | 'full' {
    return this.db.conventions.shiftUnit[p.family] ?? 'full';
  }
}
