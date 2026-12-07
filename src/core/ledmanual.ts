// Cablagem manual do LED Project: o utilizador monta as cadeias de sinal (portas) e de power (circuitos) peça a peça.
// Funções sobre `ScreenWiring`; uma peça só pode estar numa cadeia de cada tipo e as portas vazias mantêm o seu número.
import type { ScreenWiring } from './ledwiring';

export type ChainField = 'data' | 'power';
const modeKey = (f: ChainField): 'dataMode' | 'powerMode' => (f === 'data' ? 'dataMode' : 'powerMode');

/** Passa a manual, partindo das cadeias que o modo automático acabou de calcular (sem portas vazias). */
export function startManual(w: ScreenWiring, field: ChainField, auto: string[][]): void {
  w[modeKey(field)] = 'manual';
  w[field] = auto.filter((c) => c.length).map((c) => [...c]);
}

/** Índice da cadeia que tem a peça, ou -1. */
export const chainOfPiece = (chains: string[][], id: string): number => chains.findIndex((c) => c.includes(id));

/** Tira a peça da cadeia onde estiver. */
export function removePiece(w: ScreenWiring, field: ChainField, id: string): void {
  w[field] = w[field].map((c) => c.filter((x) => x !== id));
}

/** Põe a peça no fim da cadeia `ci` (cria as que faltam); sai antes da cadeia onde estava. */
export function appendToChain(w: ScreenWiring, field: ChainField, ci: number, id: string): void {
  removePiece(w, field, id);
  while (w[field].length <= ci) w[field].push([]);
  w[field][ci].push(id);
}

/** Acrescenta uma porta vazia e devolve o seu índice. */
export function addChain(w: ScreenWiring, field: ChainField): number {
  w[field].push([]);
  return w[field].length - 1;
}

/** Apaga a cadeia `ci`; as seguintes sobem um lugar. */
export function removeChain(w: ScreenWiring, field: ChainField, ci: number): void {
  if (ci >= 0 && ci < w[field].length) w[field].splice(ci, 1);
}

export function reverseChain(w: ScreenWiring, field: ChainField, ci: number): void {
  if (w[field][ci]) w[field][ci].reverse();
}

/** Esvazia todas as cadeias; o modo manual mantém-se. */
export function clearChains(w: ScreenWiring, field: ChainField): void {
  w[field] = [];
}
