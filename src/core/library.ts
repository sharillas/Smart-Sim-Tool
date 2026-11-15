// Biblioteca de equipamento do utilizador: edições aos dispositivos da base de dados e equipamento novo.
import type { Catalog, DbDevice, PortGroup } from './db';
import type { Project } from './model';

/** Dispositivos que o projeto usa: nós do diagrama e controladoras das paredes LED. */
export function usedDeviceIds(p: Project): Set<string> {
  const ids = new Set<string>();
  for (const n of p.diagram.nodes) if (n.kind === 'device' && n.device) ids.add(n.device);
  for (const i of p.items) if (i.type === 'ledwall' && i.wiring?.processor) ids.add(i.wiring.processor);
  return ids;
}

/**
 * Guarda no projeto as definições editadas do equipamento que ele usa, para o ficheiro abrir igual noutro computador.
 * Uma cópia que já vinha no projeto mantém-se; as que deixaram de ser usadas saem.
 */
export function embedLibrary(p: Project, cat: Catalog): void {
  const used = usedDeviceIds(p);
  const keep = (p.library?.devices ?? []).filter((d) => used.has(d.id));
  for (const id of used) {
    const mine = cat.userDevice(id);
    if (mine && !keep.some((d) => d.id === id)) keep.push(cloneDevice(mine));
  }
  if (keep.length) p.library = { devices: keep };
  else delete p.library;
  cat.setProjectDevices(p.library?.devices);
}

export const cloneDevice = (d: DbDevice): DbDevice => JSON.parse(JSON.stringify(d)) as DbDevice;

/** Valida e normaliza um dispositivo editado. Devolve o erro, ou null. */
export function checkDevice(d: DbDevice): string | null {
  d.brand = d.brand.trim();
  d.model = d.model.trim();
  d.category = d.category.trim() || 'Outro';
  if (!d.model) return 'O modelo não pode ficar vazio.';
  const ids = new Set<string>();
  for (const g of d.ports) {
    g.label = g.label.trim() || 'Porta';
    g.count = Math.max(1, Math.min(256, Math.round(g.count) || 1));
    if (ids.has(g.id)) return `Há duas portas com o mesmo id (${g.id}).`;
    ids.add(g.id);
  }
  if (d.led) {
    const c = d.led;
    if (!(c.ethPorts >= 1)) return 'Uma controladora LED precisa de pelo menos 1 porta Ethernet.';
    if (!(c.maxPixels > 0) || !(c.pxPerPort8 > 0) || !(c.pxPerPort10 > 0)) return 'Indica os píxeis máximos e os píxeis por porta.';
    // As portas de saída LED do diagrama acompanham o número de portas Ethernet.
    const out = d.ports.find((g) => g.dir === 'out' && g.type === 'led');
    if (out) out.count = c.ethPorts;
    else d.ports.push({ id: 'out-led', label: 'Ethernet', dir: 'out', type: 'led', count: c.ethPorts } satisfies PortGroup);
  }
  return null;
}
