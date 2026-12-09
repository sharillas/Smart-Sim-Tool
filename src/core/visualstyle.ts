// Aspeto visual da vista 3D (técnico ou realista) e cores das categorias do painel de definições.
// Lógica pura: o desenho em Three.js e o DOM só leem estes valores.

export type RenderQuality = 'low' | 'med' | 'high';
/** `tecnico` é o aspeto de sempre; `realista` junta ambiente, gradiente, sombras e detalhe nos LED. */
export type Look = 'tecnico' | 'realista';

export interface RenderStyle {
  /** Mapa de ambiente (reflexo suave nos materiais standard). */
  env: boolean;
  envIntensity: number;
  /** Fundo em gradiente vertical em vez de cor lisa. */
  gradientBg: boolean;
  /** Sombras do sol e sombra de contacto no chão. */
  liveShadows: boolean;
  shadowMapSize: number;
  /** Linhas escuras entre cabinets nas paredes LED. */
  jointLines: boolean;
  /** Grelha de pixel a aparecer ao aproximar da parede LED. */
  pixelGrid: boolean;
}

const OFF: RenderStyle = { env: false, envIntensity: 0, gradientBg: false, liveShadows: false, shadowMapSize: 0, jointLines: false, pixelGrid: false };

/** O estilo realista para cada qualidade do viewport. */
export function styleForQuality(q: RenderQuality): RenderStyle {
  if (q === 'low') return { ...OFF, gradientBg: true };
  if (q === 'med') return { ...OFF, env: true, envIntensity: 0.5, gradientBg: true, jointLines: true };
  return { env: true, envIntensity: 0.6, gradientBg: true, liveShadows: true, shadowMapSize: 1024, jointLines: true, pixelGrid: true };
}

export function resolveStyle(look: Look, q: RenderQuality): RenderStyle {
  return look === 'tecnico' ? { ...OFF } : styleForQuality(q);
}

export type SectionCat = 'cabinet' | 'curvatura' | 'estrutura' | 'sinal' | 'potencia' | 'imagem' | 'projetor' | 'lente' | 'posicao';

/** Uma cor por categoria de definições. */
export const SECTION_COLORS: Record<SectionCat, string> = {
  cabinet: '#f5a524',
  curvatura: '#4cc3ff',
  estrutura: '#8bc34a',
  sinal: '#b678ff',
  potencia: '#ff7a59',
  imagem: '#2dd4bf',
  projetor: '#f472b6',
  lente: '#60a5fa',
  posicao: '#94a3b8',
};

export const sectionColor = (c: SectionCat): string => SECTION_COLORS[c];
