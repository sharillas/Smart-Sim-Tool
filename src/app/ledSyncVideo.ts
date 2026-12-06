// Vídeo e PNG de sync dos ecrãs LED, gerados frame a frame (WebCodecs + MP4): o frame i é desenhado pelo seu número e leva o
// carimbo de tempo i / fps, por isso o ficheiro sai com fps constante e exatamente duração × fps frames.
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { SYNC_BITS, SyncPlan, syncFrame, syncPlan } from '../core/ledsyncgen';
import { zip } from '../core/zip';

export interface SyncScreen { name: string; x: number; y: number; w: number; h: number }
export interface SyncVideoOpts { w: number; h: number; fps: number; seconds: number; screens: SyncScreen[]; title: string; onProgress?: (f: number) => void }
export interface SyncVideoResult { data: Blob; frames: number; codec: string; w: number; h: number; fps: number }

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

const mono = (px: number): string => `700 ${Math.round(px)}px ui-monospace, Menlo, Consolas, monospace`;

/** Desenha o frame i: cada ecrã com o seu nome, contador, timecode, marca de flash e bits; a barra atravessa todo o canvas. */
export function drawSyncFrame(ctx: Ctx, plan: SyncPlan, i: number, screens: SyncScreen[], title: string): void {
  const f = syncFrame(i, plan), W = plan.w, H = plan.h;
  ctx.fillStyle = '#0b0e12'; ctx.fillRect(0, 0, W, H);
  const list = screens.length ? screens : [{ name: title, x: 0, y: 0, w: W, h: H }];
  for (const s of list) {
    ctx.fillStyle = '#1a2129'; ctx.fillRect(s.x, s.y, s.w, s.h);
    ctx.strokeStyle = '#7d8a99'; ctx.lineWidth = Math.max(2, Math.min(s.w, s.h) / 300); ctx.strokeRect(s.x + 1, s.y + 1, s.w - 2, s.h - 2);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const base = Math.min(s.h * 0.2, s.w * 0.11);
    ctx.fillStyle = '#8fa2b6'; ctx.font = mono(base * 0.34); ctx.fillText(`${s.name} · ${s.w} × ${s.h} px · ${plan.fps} fps`, s.x + s.w / 2, s.y + s.h * 0.12);
    ctx.fillStyle = '#ffffff'; ctx.font = mono(base); ctx.fillText(String(i).padStart(5, '0'), s.x + s.w / 2, s.y + s.h * 0.45);
    ctx.fillStyle = '#ffd166'; ctx.font = mono(base * 0.5); ctx.fillText(f.timecode, s.x + s.w / 2, s.y + s.h * 0.68);
    // flash no 1.º frame de cada segundo
    const m = Math.max(4, Math.min(s.w, s.h) * 0.08);
    ctx.fillStyle = f.flash ? '#ffffff' : '#262e38'; ctx.fillRect(s.x + m * 0.5, s.y + m * 0.5, m, m);
    // bits do n.º do frame (MSB à esquerda)
    const bs = Math.max(3, Math.min(s.h * 0.06, (s.w * 0.8) / (SYNC_BITS * 1.4))), bw = SYNC_BITS * bs * 1.4, bx = s.x + (s.w - bw) / 2, by = s.y + s.h - bs * 2.2;
    f.bits.forEach((b, k) => { ctx.fillStyle = b ? '#ffffff' : '#000000'; ctx.fillRect(bx + k * bs * 1.4, by, bs, bs); });
  }
  // barra de movimento: passo certo por frame, a volta ao canvas em 1 s
  const bw = Math.max(4, Math.round(W / 200));
  ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(f.barX), 0, bw, H);
}

function makeCanvas(w: number, h: number): { canvas: OffscreenCanvas | HTMLCanvasElement; ctx: Ctx } {
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = canvas.getContext('2d') as Ctx | null;
  if (!ctx) throw new Error('Não foi possível criar o canvas 2D.');
  return { canvas, ctx };
}

const CODECS: { mux: 'avc' | 'vp9' | 'av1'; id: string }[] = [
  { mux: 'avc', id: 'avc1.640033' }, { mux: 'avc', id: 'avc1.64003C' }, { mux: 'vp9', id: 'vp09.00.62.08' }, { mux: 'av1', id: 'av01.0.16M.08' },
];

/** Primeiro codec que o computador consegue codificar neste tamanho e fps. */
async function pickCodec(w: number, h: number, fps: number, bitrate: number): Promise<{ mux: 'avc' | 'vp9' | 'av1'; id: string } | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  for (const c of CODECS) {
    try {
      const r = await VideoEncoder.isConfigSupported({ codec: c.id, width: w, height: h, bitrate, framerate: fps });
      if (r.supported) return c;
    } catch { /* tenta o seguinte */ }
  }
  return null;
}

export async function encodeSyncVideo(o: SyncVideoOpts): Promise<SyncVideoResult> {
  const plan = syncPlan(o), bitrate = Math.round(Math.min(120e6, Math.max(8e6, plan.w * plan.h * plan.fps * 0.25)));
  const codec = await pickCodec(plan.w, plan.h, plan.fps, bitrate);
  if (!codec) throw new Error(`Este computador não codifica vídeo de ${plan.w} × ${plan.h} px. Reduz o canvas ou usa a sequência de PNG.`);
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, video: { codec: codec.mux, width: plan.w, height: plan.h, frameRate: plan.fps }, fastStart: 'in-memory', firstTimestampBehavior: 'strict' });
  let failure: Error | null = null;
  const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { failure = e instanceof Error ? e : new Error(String(e)); } });
  enc.configure({ codec: codec.id, width: plan.w, height: plan.h, bitrate, framerate: plan.fps, latencyMode: 'quality' });
  const { canvas, ctx } = makeCanvas(plan.w, plan.h);
  for (let i = 0; i < plan.frames; i++) {
    if (failure) throw failure;
    drawSyncFrame(ctx, plan, i, o.screens, o.title);
    const t = syncFrame(i, plan), vf = new VideoFrame(canvas, { timestamp: t.timestampUs, duration: plan.frameDurationUs });
    enc.encode(vf, { keyFrame: t.flash });
    vf.close();
    if (enc.encodeQueueSize > 4) await new Promise<void>((ok) => enc.addEventListener('dequeue', () => ok(), { once: true }));
    if (i % 5 === 0) { o.onProgress?.(i / plan.frames); await new Promise<void>((ok) => setTimeout(ok, 0)); }
  }
  await enc.flush();
  if (failure) throw failure;
  muxer.finalize();
  enc.close();
  o.onProgress?.(1);
  return { data: new Blob([target.buffer], { type: 'video/mp4' }), frames: plan.frames, codec: codec.id, w: plan.w, h: plan.h, fps: plan.fps };
}

/** Sequência de PNG numerada (sync_00000.png…) num zip, para quem monta o vídeo noutro programa. */
export async function syncPngZip(o: SyncVideoOpts, maxFrames = 300): Promise<{ data: Blob; frames: number }> {
  const plan = syncPlan(o);
  if (plan.frames > maxFrames) throw new Error(`A sequência de PNG vai até ${maxFrames} frames (pediste ${plan.frames}). Reduz a duração ou usa o vídeo.`);
  const { canvas, ctx } = makeCanvas(plan.w, plan.h), files: { name: string; data: Uint8Array }[] = [];
  for (let i = 0; i < plan.frames; i++) {
    drawSyncFrame(ctx, plan, i, o.screens, o.title);
    const blob = canvas instanceof OffscreenCanvas ? await canvas.convertToBlob({ type: 'image/png' }) : await new Promise<Blob | null>((ok) => (canvas as HTMLCanvasElement).toBlob(ok, 'image/png'));
    if (!blob) throw new Error('Não foi possível gerar o PNG.');
    files.push({ name: `sync_${String(i).padStart(5, '0')}.png`, data: new Uint8Array(await blob.arrayBuffer()) });
    if (i % 5 === 0) { o.onProgress?.(i / plan.frames); await new Promise<void>((ok) => setTimeout(ok, 0)); }
  }
  o.onProgress?.(1);
  return { data: new Blob([new Uint8Array(zip(files))], { type: 'application/zip' }), frames: plan.frames };
}
