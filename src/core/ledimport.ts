// Do 3D para o LED Project: cada ledwall da cena ainda sem ecrã vira um ecrã com a mesma grelha de cabinets.
import { isCurved, curveSummary } from './ledcurve';
import { rowSpecs } from './ledrows';
import type { Catalog } from './db';
import type { LedWallItem, Project } from './model';
import type { ScreenWiring } from './ledwiring';
import { CabinetDef, LedProject, cabinetList, ledProjectOf, newPiece, newScreen } from './ledproject';

/** Os ledwalls da cena que ainda não estão ligados a um ecrã do LED Project; com o catálogo, só os de painel conhecido (os outros não se conseguem importar). */
export function detectLedwalls(project: Project, cat?: Catalog, pieces?: CabinetDef[]): LedWallItem[] {
  const known = cat ? new Set(cabinetList(project, cat, pieces).map((c) => c.id)) : null;
  return project.items.filter((i): i is LedWallItem => i.type === 'ledwall' && !i.source && (!known || known.has(i.panel)));
}

/** Da cablagem do ledwall para a do ecrã: a controladora e as opções automáticas; as cadeias manuais numeram-se de outra forma e não passam. */
function wiringOfWall(w: NonNullable<LedWallItem['wiring']>): Partial<ScreenWiring> {
  const out: Partial<ScreenWiring> = {
    processor: w.processor, controllers: w.controllers ?? 0, fps: w.fps, bitDepth: w.bitDepth, dataStart: w.dataStart, dataDir: w.dataDir,
    backup: w.backup ?? 'none', backupProcessor: w.backupProcessor ?? '', spares: w.spares ?? 0, spareProcessor: w.spareProcessor ?? '',
    circuitA: w.circuitA, powerStart: w.powerStart, powerDir: w.powerDir, dataMode: 'auto', powerMode: 'auto',
  };
  if (w.input) out.input = w.input;
  return out;
}

export interface ImportResult { added: number; skipped: string[]; notes: string[] }

/**
 * Cria um ecrã por ledwall detetado (grelha cols × rows de cabinets, a partir de baixo à esquerda) e liga o ledwall ao ecrã,
 * para os totais contarem só pelo LED Project. A cablagem fica por definir.
 */
export function importLedwalls(project: Project, cat: Catalog, pieces?: CabinetDef[]): ImportResult {
  const cabs = cabinetList(project, cat, pieces);
  const lp: LedProject = ledProjectOf(project);
  const out: ImportResult = { added: 0, skipped: [], notes: [] };
  for (const wall of detectLedwalls(project)) {
    const cab = cabs.find((c) => c.id === wall.panel);
    if (!cab) { out.skipped.push(`${wall.name}: o painel ${wall.panel} não existe no catálogo.`); continue; }
    const cols = Math.max(1, Math.round(wall.cols)), rows = Math.max(1, Math.round(wall.rows));
    const scr = newScreen(wall.name);
    const rowList = rowSpecs({ ...wall, rows }, cat);
    rowList.forEach((row, r) => {
      const rc = cabs.find((c) => c.id === row.panel.id) ?? cab;
      for (let c = 0; c < cols; c++) scr.pieces.push(newPiece(rc.id, c * cab.w, Math.round(row.y0 * 1000)));
    });
    if (wall.wiring) {
      scr.wiring = wiringOfWall(wall.wiring);
      if (wall.wiring.dataMode === 'manual' || wall.wiring.powerMode === 'manual') out.notes.push(`${wall.name}: as cadeias manuais de sinal/corrente não passam (o ecrã começa em encaminhamento automático).`);
    }
    lp.screens.push(scr);
    wall.source = { screen: scr.id };
    out.added++;
    if (isCurved(wall)) out.notes.push(`${wall.name}: a curvatura (${curveSummary(wall)}) fica só no 3D; o LED Project desenha o ecrã plano.`);
  }
  if (out.added) project.ledProject = lp;
  return out;
}
