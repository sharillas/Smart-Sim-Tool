// Utilitários de DOM partilhados pelas abas.
import type { Catalog } from '../core/db';
import type { Project } from '../core/model';
import type { Analysis } from '../core/report';
import { sectionColor } from '../core/visualstyle';
import type { SectionCat } from '../core/visualstyle';

type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v !== null && v !== undefined) el.setAttribute(k, String(v));
  }
  for (const c of kids) if (c) el.append(c);
  return el;
}

const SVG = 'http://www.w3.org/2000/svg';
export function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, unknown> = {}, ...kids: (Node | string | null | false)[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (v !== false && v !== null && v !== undefined) el.setAttribute(k, String(v));
  }
  for (const c of kids) if (c) el.append(c);
  return el;
}

/** <select> simples a partir de pares valor/etiqueta. */
export function pick(options: [string, string][], value: string, onChange: (v: string) => void): HTMLSelectElement {
  const el = h('select', {}, ...options.map(([v, label]) => h('option', { value: v }, label)));
  el.value = value;
  el.addEventListener('change', () => onChange(el.value));
  return el;
}

/** Legenda de cores (um quadrado de cor e a etiqueta): mapas por controladora, porta ou circuito. */
export function legendChips(items: { label: string; color: string }[]): HTMLElement {
  if (!items.length) return h('div', { class: 'legend-chips' }, 'Sem controladora escolhida: escolha uma no separador Sinal para ver as cores.');
  return h('div', { class: 'legend-chips' }, ...items.map((i) => h('span', { class: 'chip' }, h('i', { style: `background:${i.color}` }), i.label)));
}

export function labelled(label: string, control: HTMLElement, hint?: string): HTMLElement {
  return h('label', { class: 'field' }, h('span', {}, label), control, hint ? h('small', {}, hint) : null);
}

/** Botões mutuamente exclusivos. */
export function toggle(options: [string, string][], value: string, onPick: (v: string) => void): HTMLElement {
  return h('div', { class: 'seg' }, ...options.map(([v, label]) =>
    h('button', { class: v === value ? 'on' : '', onclick: () => onPick(v) }, label)));
}

export const n = (x: number, d = 2): string => (Number.isFinite(x) ? x.toFixed(d) : '—');
export const big = (x: number): string => Math.round(x).toLocaleString('pt-PT');

/** O que as abas precisam da aplicação. */
export interface AppCtx {
  cat: Catalog;
  project(): Project;
  analysis(): Analysis;
  /** Guarda o estado para anular; chamar antes de alterar o projeto. */
  commit(): void;
  /** Recalcula e redesenha tudo. */
  changed(): void;
  toast(msg: string, bad?: boolean): void;
  /** Grava a biblioteca de equipamento do utilizador (neste computador). */
  saveLibrary(): void;
  /** Descarrega um ficheiro gerado. */
  download(name: string, data: BlobPart, type: string): void;
  /** Objeto selecionado na cena e forma de o mudar (a seleção é a mesma em todas as abas). */
  selected?(): string | null;
  select?(id: string | null): void;
}

export interface Tab {
  render(): void;
  deleteSelected?(): boolean;
  /** Chamado quando se abre outro projeto: larga o que o separador guardou só em memória (ficheiros carregados, seleções). */
  reset?(): void;
  /** Chamado ao sair do separador: liberta recursos pesados (renderers WebGL); volta a construir ao regressar. */
  dispose?(): void;
}

const secKey = (cat: SectionCat, title: string): string => `ssim.sec.${cat}.${title}`;
const secShut = (cat: SectionCat, title: string): boolean => { try { return localStorage.getItem(secKey(cat, title)) === '0'; } catch { return false; } };

/**
 * Secção do painel de definições: barra de título preenchida com a cor da categoria e corpo que se recolhe.
 * Devolve o corpo, onde se acrescentam os campos. O estado aberto/fechado fica guardado por categoria e título.
 */
export function section(parent: HTMLElement, cat: SectionCat, title: string): HTMLElement {
  const body = h('div', { class: 'sec-b' });
  const wrap = h('div', { class: 'sec', style: `--sec:${sectionColor(cat)}` });
  const head = h('button', { class: 'sec-h', type: 'button', 'aria-expanded': 'true' }, h('span', { class: 'sec-t' }, title), h('span', { class: 'sec-c' }, '▾'));
  const set = (open: boolean) => { wrap.classList.toggle('shut', !open); head.setAttribute('aria-expanded', String(open)); };
  set(!secShut(cat, title));
  head.addEventListener('click', () => {
    const open = wrap.classList.contains('shut');
    set(open);
    try { localStorage.setItem(secKey(cat, title), open ? '1' : '0'); } catch { /* sem armazenamento */ }
  });
  wrap.append(head, body);
  parent.append(wrap);
  return body;
}
