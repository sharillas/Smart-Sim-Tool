// Quadros elétricos do projeto: escolhem-se do stock, as saídas vêm do tipo de quadro. Usado no LED Project e no Diagrama de Power.
import { BOARD_TYPES, OUTLETS, OutletKind, PHASE_COLORS, PHASE_LIMIT, PowerCfg, newBoard, powerOf, slotsOf } from '../core/power';
import { AppCtx, h, n, pick } from './dom';

const OUT_ORDER: OutletKind[] = ['soca', 'cee16', 'schuko', 'cee32', 'cee63'];
const outsText = (outs: Partial<Record<OutletKind, number>>): string =>
  OUT_ORDER.filter((k) => outs[k]).map((k) => `${outs[k]} ${OUTLETS[k].label}`).join(' · ');

/** Lista de quadros com a carga por fase, mais o botão de acrescentar um do stock. `rerender` redesenha a vista que a mostra. */
export function boardsPanel(ctx: AppCtx, rerender: () => void): HTMLElement {
  const P = ctx.project(), plan = ctx.analysis().power, V = P.settings.mainsVoltage;
  const editP = (f: (c: PowerCfg) => void) => { ctx.commit(); const c = powerOf(P); f(c); P.power = c; ctx.changed(); rerender(); };
  const cards = powerOf(P).boards.map((b, bi) => {
    const load = plan.boards.find((x) => x.board.id === b.id);
    const name = h('input', { type: 'text', value: b.name, class: 'bname' });
    name.addEventListener('change', () => editP((c) => { c.boards[bi].name = name.value || b.name; }));
    const phases = (load?.phaseA ?? [0, 0, 0]).slice(0, b.phases).map((a, i) =>
      h('span', { class: `ph${a > b.amps * PHASE_LIMIT ? ' bad' : ''}`, style: `border-color:${PHASE_COLORS[i]}` }, `L${i + 1} ${n(a, 1)} A`));
    return h('div', { class: 'board' },
      h('div', { class: 'bhead' }, name,
        pick(Object.entries(BOARD_TYPES).map(([k, t]): [string, string] => [k, t.name]), b.type, (v) => editP((c) => {
          const t = BOARD_TYPES[v]; Object.assign(c.boards[bi], { type: v, phases: t.phases, amps: t.amps, outs: { ...t.outs } });
        })),
        h('button', { class: 'mini', title: 'Apagar quadro (os circuitos escolhidos para ele ficam sem saída)', onclick: () => editP((c) => {
          c.boards.splice(bi, 1);
          for (const k of Object.keys(c.pins)) if (c.pins[k].startsWith(`${b.id}:`)) delete c.pins[k];
        }) }, '×')),
      h('small', { class: 'note' }, `${outsText(b.outs)} · ${load?.used ?? 0} de ${load?.slots ?? 0} vias de 16 A usadas`),
      h('div', { class: 'phases' }, ...phases));
  });
  let addType = 'b63';
  return h('div', {},
    ...cards,
    h('div', { class: 'inline' },
      pick(Object.entries(BOARD_TYPES).map(([k, t]): [string, string] => [k, `${t.name}${t.stock ? '' : ' (sem stock)'}`]), addType, (v) => { addType = v; }),
      h('button', { onclick: () => editP((c) => { c.boards.push(newBoard(addType, c.boards.length + 1)); }) }, '+ Quadro')),
    plan.boards.length ? h('p', { class: 'note' },
      `Total: L1 ${n(plan.totalA[0], 1)} A · L2 ${n(plan.totalA[1], 1)} A · L3 ${n(plan.totalA[2], 1)} A a ${V} V. Os circuitos ligam-se sozinhos à fase mais leve; escolhe uma saída na lista de cada circuito para a fixar.`)
      : h('p', { class: 'note' }, 'Acrescenta os quadros que vais usar (stock: 125 A, 63 A e 32 A): cada um recebe da rede a sua corrente e alimenta os circuitos CE dos ecrãs por Socapex (polvo de 6 canais), CE ou Schuko.'),
    ...plan.warnings.map((w) => h('p', { class: 'warning' }, w)));
}

/** Saída do quadro de um circuito de um ecrã: automática (mostra a escolhida), fixada à mão ou nenhuma. */
export function outletPick(ctx: AppCtx, screenId: string, i: number): HTMLElement | null {
  const P = ctx.project(), plan = ctx.analysis().power, key = `${screenId}:${i}`;
  const cfg = powerOf(P);
  if (!cfg.boards.length) return null;
  const me = plan.circuits.find((c) => c.key === key);
  const taken = new Set(plan.circuits.filter((c) => c.key !== key && c.slot).map((c) => c.slot!.id));
  const free = cfg.boards.flatMap(slotsOf).filter((x) => !taken.has(x.id));
  const value = me?.pinned ? (cfg.pins[key] || 'none') : 'auto';
  const el = pick([
    ['auto', `Auto${me?.slot && !me.pinned ? ` — ${me.slot.label}` : ' — sem saída livre'}`],
    ['none', 'Sem saída'],
    ...free.map((x): [string, string] => [x.id, x.label]),
  ], value, (v) => {
    ctx.commit();
    const c = powerOf(P);
    if (v === 'auto') delete c.pins[key]; else c.pins[key] = v === 'none' ? '' : v;
    P.power = c;
    ctx.changed();
  });
  el.classList.add('outlet');
  if (me?.slot) el.style.borderLeft = `4px solid ${PHASE_COLORS[me.slot.phase - 1]}`;
  return el;
}
