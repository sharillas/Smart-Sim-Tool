// Fator de potência (cos φ): a corrente é W ÷ (V · cos φ) e um circuito de A amperes só dá V · A · carga · cos φ watts.
// Ambos se resolvem com uma «tensão para ampères» V · cos φ. Sem o campo (projetos antigos) vale 1 e nada muda.
import type { Settings } from './model';

export const DEFAULT_POWER_FACTOR = 0.9;

export function powerFactor(s: Pick<Settings, 'powerFactor'>): number {
  const f = s.powerFactor;
  if (typeof f !== 'number' || !Number.isFinite(f)) return 1;
  return Math.min(1, Math.max(0.1, f));
}

/** Tensão a usar em W → A e na capacidade dos circuitos (V · cos φ). */
export function ampVoltage(s: Pick<Settings, 'mainsVoltage' | 'powerFactor'>): number {
  return s.mainsVoltage * powerFactor(s);
}

/** «230 V» ou «230 V · cos φ 0,9» para legendas de corrente. */
export function voltageLabel(s: Pick<Settings, 'mainsVoltage' | 'powerFactor'>): string {
  const f = powerFactor(s);
  return f < 1 ? `${s.mainsVoltage} V · cos φ ${String(Math.round(f * 100) / 100).replace('.', ',')}` : `${s.mainsVoltage} V`;
}
