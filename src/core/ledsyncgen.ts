// Gerador de sync para o vídeo de teste dos ecrãs LED: tudo o que se desenha vem do número do frame (não do relógio),
// por isso o vídeo sai com fps constante e frames exatos. A barra dá a volta ao canvas em 1 s, o flash marca o início
// de cada segundo e os 16 bits codificam o número do frame (para ler com uma câmara em slow-motion).

export const SYNC_FPS = [24, 25, 30, 50, 60] as const;
export type SyncFps = (typeof SYNC_FPS)[number];
export const SYNC_BITS = 16;

export interface SyncPlan { fps: SyncFps; seconds: number; frames: number; w: number; h: number; frameDurationUs: number }

const even = (n: number): number => Math.max(2, Math.ceil(n / 2) * 2);

export function syncPlan(o: { fps: number; seconds: number; w: number; h: number }): SyncPlan {
  if (!(SYNC_FPS as readonly number[]).includes(o.fps)) throw new Error(`fps não suportado: ${o.fps}`);
  return { fps: o.fps as SyncFps, seconds: o.seconds, frames: Math.max(1, Math.round(o.fps * o.seconds)), w: even(o.w), h: even(o.h), frameDurationUs: Math.round(1_000_000 / o.fps) };
}

const p2 = (n: number): string => String(n).padStart(2, '0');

/** Timecode sem drop-frame (fps inteiros). */
export function timecodeOf(frame: number, fps: number): string {
  const s = Math.floor(frame / fps);
  return `${p2(Math.floor(s / 3600))}:${p2(Math.floor(s / 60) % 60)}:${p2(s % 60)}:${p2(frame % fps)}`;
}

export interface SyncFrame { index: number; timecode: string; barX: number; flash: boolean; bits: (0 | 1)[]; timestampUs: number }

export function syncFrame(i: number, plan: SyncPlan): SyncFrame {
  const bits: (0 | 1)[] = [];
  for (let b = SYNC_BITS - 1; b >= 0; b--) bits.push(((i >> b) & 1) as 0 | 1);
  return {
    index: i, timecode: timecodeOf(i, plan.fps), barX: ((i % plan.fps) / plan.fps) * plan.w, flash: i % plan.fps === 0, bits,
    // o carimbo é o do frame i exato (arredondado uma só vez, não acumulado)
    timestampUs: Math.round((i * 1_000_000) / plan.fps),
  };
}
