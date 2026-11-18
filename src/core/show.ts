// Show para o cliente (Bloco D): timeline de clips (imagem, vídeo, demo, cor) mostrada nas superfícies
// através dos projetores, com ambiente noite / penumbra / dia. Parte pura: tempos, fades, encaixe e camadas.

export type ClipKind = 'image' | 'video' | 'demo' | 'color';
export type ClipFit = 'fit' | 'fill' | 'stretch';

export interface Clip {
  id: string;
  name: string;
  kind: ClipKind;
  /** Id do ficheiro em `ShowCfg.media` (imagem ou vídeo). */
  media?: string;
  /** Cor (clip de cor). */
  color?: string;
  /** Superfície onde aparece; '' = todas. */
  target: string;
  /** Início e duração na timeline (s). */
  start: number;
  dur: number;
  /** Corte no início do ficheiro de vídeo (s). */
  in: number;
  fit: ClipFit;
  /** Escala (1 = encaixe), rotação (°), deslocamento em fração do canvas. */
  scale: number;
  rot: number;
  x: number;
  y: number;
  opacity: number;
  /** Velocidade do vídeo / da demo. */
  speed: number;
  fadeIn: number;
  fadeOut: number;
  /** O vídeo volta ao início quando acaba antes do clip. */
  loop: boolean;
}

export interface MediaInfo {
  id: string;
  name: string;
  kind: 'image' | 'video';
  w: number;
  h: number;
  /** Duração do vídeo (s). */
  dur?: number;
  /** Imagens: guardadas no projeto (data URL, reduzidas). Vídeos: só o nome; volta-se a escolher o ficheiro. */
  data?: string;
}

export type Ambient = 'night' | 'dusk' | 'day' | 'project';

export interface ShowCfg {
  clips: Clip[];
  media: MediaInfo[];
  ambient: Ambient;
  /** Repetir a timeline. */
  loop: boolean;
}

/** Luz ambiente na superfície (lux) por preset; 'project' usa a das definições do projeto. */
export const AMBIENT_LUX: Record<Exclude<Ambient, 'project'>, number> = { night: 1, dusk: 40, day: 1500 };
export const AMBIENT_LABEL: Record<Ambient, string> = { night: 'Noite', dusk: 'Penumbra', day: 'Dia', project: 'Do projeto' };

export const defaultShow = (): ShowCfg => ({ clips: [], media: [], ambient: 'night', loop: true });
export const showOf = (s: Partial<ShowCfg> | undefined): ShowCfg => {
  const d = defaultShow();
  return { ...d, ...s, clips: Array.isArray(s?.clips) ? s!.clips : [], media: Array.isArray(s?.media) ? s!.media : [] };
};

export const ambientLux = (show: ShowCfg, projectLux: number): number => (show.ambient === 'project' ? projectLux : AMBIENT_LUX[show.ambient]);

let seq = 0;
export function newClip(kind: ClipKind, over: Partial<Clip> = {}): Clip {
  return {
    id: `c-${Date.now().toString(36)}${(seq++).toString(36)}`, name: { image: 'Imagem', video: 'Vídeo', demo: 'Demo', color: 'Cor' }[kind],
    kind, target: '', start: 0, dur: 10, in: 0, fit: 'fill', scale: 1, rot: 0, x: 0, y: 0, opacity: 1, speed: 1,
    fadeIn: 0.5, fadeOut: 0.5, loop: true, color: kind === 'color' ? '#3d7dff' : undefined, ...over,
  };
}

/** Duração da timeline: o fim do último clip (mínimo 1 s). */
export const showLength = (show: ShowCfg): number =>
  Math.min(MAX_SHOW, Math.max(1, ...show.clips.map((c) => (Number.isFinite(c.start + c.dur) ? c.start + c.dur : 1))));
/** Duração máxima da timeline (s). */
export const MAX_SHOW = 3600;

/** Opacidade do clip no instante t (0 fora dele), com fade-in e fade-out lineares. */
export function clipAlpha(c: Clip, t: number): number {
  const lt = t - c.start;
  if (lt < 0 || lt > c.dur || c.dur <= 0) return 0;
  let a = c.opacity;
  if (c.fadeIn > 0 && lt < c.fadeIn) a *= lt / c.fadeIn;
  const left = c.dur - lt;
  if (c.fadeOut > 0 && left < c.fadeOut) a *= left / c.fadeOut;
  return Math.max(0, Math.min(1, a));
}

/** Tempo dentro do ficheiro de vídeo no instante t da timeline (com corte, velocidade e repetição). */
export function mediaTime(c: Clip, t: number, mediaDur?: number): number {
  const x = c.in + Math.max(0, t - c.start) * c.speed;
  if (!mediaDur || mediaDur <= 0) return x;
  if (c.loop) { const span = Math.max(0.01, mediaDur - Math.min(c.in, mediaDur - 0.01)); return Math.min(c.in, mediaDur - 0.01) + ((x - c.in) % span); }
  return Math.min(x, Math.max(0, mediaDur - 0.01));
}

/** Clips visíveis numa superfície no instante t, por ordem de desenho (o último da lista fica por cima). */
export function activeClips(show: ShowCfg, surfaceId: string, t: number): { clip: Clip; alpha: number }[] {
  return show.clips
    .filter((c) => !c.target || c.target === surfaceId)
    .map((clip) => ({ clip, alpha: clipAlpha(clip, t) }))
    .filter((x) => x.alpha > 0);
}

/** Tamanho do conteúdo (srcW×srcH) encaixado em dstW×dstH. */
export function fitSize(srcW: number, srcH: number, dstW: number, dstH: number, fit: ClipFit, scale = 1): { w: number; h: number } {
  if (fit === 'stretch' || srcW <= 0 || srcH <= 0) return { w: dstW * scale, h: dstH * scale };
  const k = fit === 'fit' ? Math.min(dstW / srcW, dstH / srcH) : Math.max(dstW / srcW, dstH / srcH);
  return { w: srcW * k * scale, h: srcH * k * scale };
}

/** Tempo da timeline depois de avançar dt, com ou sem repetição. Devolve também se chegou ao fim. */
export function advance(show: ShowCfg, t: number, dt: number): { t: number; ended: boolean } {
  const L = showLength(show);
  const n = t + dt;
  if (n < L) return { t: n, ended: false };
  return show.loop ? { t: n % L, ended: false } : { t: L, ended: true };
}
