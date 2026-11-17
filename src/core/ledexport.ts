// Folha de ligação para o software da controladora LED (NovaLCT / SmartLCT, Brompton Tessera, Colorlight
// LEDVISION / iSet): uma linha por painel, pela ordem do cabo de cada porta, com a posição em píxeis no canvas.
// É a informação que se introduz no «Screen Connection» / mapa de painéis; os nomes das colunas seguem cada marca.
import { WiringResult, backupLabel } from './wiring';
import { tileRect } from './ledpattern';

export type CsvFlavour = 'novastar' | 'brompton' | 'colorlight' | 'generic';

export const CSV_FLAVOURS: [CsvFlavour, string][] = [
  ['novastar', 'NovaStar — NovaLCT / SmartLCT'],
  ['brompton', 'Brompton — Tessera'],
  ['colorlight', 'Colorlight — LEDVISION / iSet'],
  ['generic', 'Genérico'],
];

/** Formato pela marca da controladora escolhida. */
export function flavourOf(brand: string | undefined): CsvFlavour {
  const b = (brand ?? '').toLowerCase();
  return b.includes('nova') ? 'novastar' : b.includes('brompton') ? 'brompton' : b.includes('colorlight') ? 'colorlight' : 'generic';
}

const HEAD: Record<CsvFlavour, string[]> = {
  novastar: ['Controladora', 'Porta Ethernet', 'Receiving card n.º', 'Cabinet (col,lin)', 'X', 'Y', 'Largura', 'Altura', 'Backup'],
  brompton: ['Processador', 'Saída (Output)', 'Painel n.º na cadeia', 'Painel (col,lin)', 'X', 'Y', 'Largura', 'Altura', 'Backup'],
  colorlight: ['Controlador', 'Porta', 'Receiver n.º', 'Cabinet (col,lin)', 'X', 'Y', 'Largura', 'Altura', 'Backup'],
  generic: ['Controladora', 'Porta', 'Ordem', 'Painel (col,lin)', 'X', 'Y', 'Largura', 'Altura', 'Backup'],
};

const cell = (v: string | number) => {
  const s = String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * CSV (separador «;» e BOM UTF-8, abre direto no Excel em português). Portas numeradas por unidade quando são
 * precisas várias controladoras (unidade 2 começa outra vez na porta 1). Painéis sem cabo vão no fim, sem porta.
 */
export function controllerCsv(res: WiringResult, tileRes: [number, number], flavour: CsvFlavour): string {
  const ports = res.processor?.led?.ethPorts || Infinity;
  const proc = res.processor ? `${res.processor.brand} ${res.processor.model}` : '—';
  const label = (t: number) => `${(t % res.cols) + 1},${res.rows - Math.floor(t / res.cols)}`;
  const rows: (string | number)[][] = [];
  res.data.forEach((ch, ci) => {
    const unit = Number.isFinite(ports) ? Math.floor(ci / ports) : 0, port = Number.isFinite(ports) ? (ci % ports) + 1 : ci + 1;
    const name = res.processorsNeeded > 1 ? `${proc} #${unit + 1}` : proc;
    ch.tiles.forEach((t, i) => {
      const r = tileRect(t, res.cols, res.rows, tileRes);
      // A porta de backup entra pelo último painel: fica indicada nessa linha.
      const bk = i === ch.tiles.length - 1 ? backupLabel(res, ci) ?? '' : '';
      rows.push([name, flavour === 'brompton' ? `Output ${port}` : `P${port}`, i + 1, label(t), r.x, r.y, r.w, r.h, bk]);
    });
  });
  for (const t of res.unassignedData) {
    const r = tileRect(t, res.cols, res.rows, tileRes);
    rows.push([proc, 'sem cabo', '', label(t), r.x, r.y, r.w, r.h, '']);
  }
  const lines = [
    `# ${res.name} · ${res.resX} × ${res.resY} px · ${res.cols} × ${res.rows} painéis de ${tileRes[0]} × ${tileRes[1]} px · ${res.wiring.fps} Hz ${res.wiring.bitDepth} bit`,
    HEAD[flavour].join(';'),
    ...rows.map((r) => r.map(cell).join(';')),
  ];
  return '﻿' + lines.join('\r\n') + '\r\n';
}
