// Vista de catálogo: projetores por marca em filas, lado a lado, e o caminho da câmara que os percorre.
export interface CatalogSlot { id: string; brand: string; row: number; x: number; z: number; w: number; d: number }

interface CatalogInput { id: string; brand: string; body: { w: number; d: number }; frame?: { w: number; d: number } }

/** Espaço entre filas, em metros, além da profundidade da peça mais funda. */
const ROW_GAP = 1.2;

/**
 * Uma fila por marca (pela ordem de aparição). Dentro da fila as peças ficam lado a lado, com `gap` entre elas
 * e a largura do frame de rigging quando existe; cada fila fica centrada em x = 0. A fila 0 está em z = 0 e as
 * seguintes afastam-se para trás (z negativo).
 */
export function catalogLayout(ps: CatalogInput[], gap = 0.25): CatalogSlot[] {
  const brands: string[] = [];
  for (const p of ps) if (!brands.includes(p.brand)) brands.push(p.brand);
  const out: CatalogSlot[] = [];
  let z = 0;
  brands.forEach((brand, row) => {
    const items = ps.filter((p) => p.brand === brand).map((p) => ({ p, w: p.frame?.w ?? p.body.w, d: p.frame?.d ?? p.body.d }));
    const total = items.reduce((a, b) => a + b.w, 0) + gap * Math.max(0, items.length - 1);
    let x = -total / 2;
    for (const it of items) {
      out.push({ id: it.p.id, brand, row, x: x + it.w / 2, z: -z, w: it.w, d: it.d });
      x += it.w + gap;
    }
    z += Math.max(...items.map((i) => i.d)) + ROW_GAP;
  });
  return out;
}

export function catalogLabel(brand: string, model: string, lens?: string): { title: string; sub: string } {
  return { title: `${brand} ${model}`, sub: lens ?? '' };
}

/** Câmara na posição t (0 a 1) ao longo da fila da frente: o alvo desliza de uma ponta à outra. */
export function catalogCamera(t: number, slots: CatalogSlot[]): { pos: [number, number, number]; target: [number, number, number] } {
  const k = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 0;
  const front = slots.filter((s) => s.row === 0);
  if (!front.length) return { pos: [0, 0.9, 2.2], target: [0, 0, 0] };
  const x0 = Math.min(...front.map((s) => s.x - s.w / 2)), x1 = Math.max(...front.map((s) => s.x + s.w / 2));
  const x = x0 + (x1 - x0) * k;
  return { pos: [x, 0.9, 2.2], target: [x, 0, 0] };
}
