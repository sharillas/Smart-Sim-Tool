// Nomes dos ecrãs por posição, iguais em todas as folhas do PDF e no diagrama de sinal: Screen / Screen Left·Right / Screen Left·Center·Right / Screen 01….
import { CabinetDef, LedProject } from './ledproject';
import { layoutCanvas } from './ledprojectcanvas';

/** Nome do ecrã `i` (a contar da esquerda) entre `n` ecrãs com conteúdo. */
export function screenRoleName(i: number, n: number): string {
  if (n === 1) return 'Screen';
  if (n === 2) return i === 0 ? 'Screen Left' : 'Screen Right';
  if (n === 3) return ['Screen Left', 'Screen Center', 'Screen Right'][i];
  return `Screen ${String(i + 1).padStart(2, '0')}`;
}

/** Nome por posição de cada ecrã do projeto com largura no canvas (id → nome). */
export function screenRoles(lp: LedProject, cabs: CabinetDef[]): Map<string, string> {
  const Lay = layoutCanvas(lp.screens, cabs, lp.canvas.gap), live = lp.screens.filter((_, i) => Lay.screens[i].w), roles = new Map<string, string>();
  live.forEach((s, i) => roles.set(s.id, screenRoleName(i, live.length)));
  return roles;
}

/** Cores das sources / controladoras (A, B, C…): saturadas, para a borda e a etiqueta de cada região se distinguirem das portas pastel. */
export const SOURCE_COLORS = ['#d62828', '#1d4ed8', '#15803d', '#9333ea', '#ea580c', '#0e7490', '#a21caf', '#854d0e'];
