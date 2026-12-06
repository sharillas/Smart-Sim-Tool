# LED Project fase 4d — plano

Spec: docs/superpowers/specs/2026-12-05-led-project-fase4d-design.md

## Global Constraints
- `app → pdf → core`; core puro, testado com node:test via tsx. PDF testado só no PC (pdf-lib).
- Ficheiros CRLF editam-se preservando CRLF. Sem atribuição ao Claude em commits.

## Review Focus
- Ecrã com 1 só peça, com peças triangulares/quarto de círculo, com cadeias de 1 peça, com peças sem porta, sem plano de quadros, com 2 controladoras, com backup.

### Task 1: snap que encosta
Files: Create `src/core/ledsnap.ts`, `tests/ledsnap.test.ts`; Modify `src/app/ledProjectTab.ts` (`snapped`, arrasto, colocação).
Produces: `snapBox(b: Box, others: Box[], o: { grid: number; magnet: number }): { x: number; y: number; touches: Touch[] }`.
Testes: encosta a 30 mm; peças de 337,5 mm; sem vizinhos usa a grelha; sobreposição de 20 mm resolve-se; vizinho longe no outro eixo não puxa.

### Task 2: gerador de cenas
Files: Create `src/core/ledview.ts`, `tests/ledview.test.ts`.
Produces: `signalScene`, `powerScene`, `pixelScene` → `Scene | null`; tipos `Scene`, `Prim`.
Testes: etiquetas `P1·01…`, etiqueta de entrada, backup tracejado, `C7 · L1` com plano, réguas e caixa no pixel map, ecrã de 1 peça, peça sem porta a cinzento.

### Task 3: app
Files: Create `src/app/sceneSvg.ts`; Modify `ledProjectTab.ts`, `style.css`.
Botões Design / Signal / Power / Pixel map; Signal, Power e Pixel map desenham a cena; a vista Design ganha o tipo da peça e as arestas tocadas no arrasto.

### Task 4: PDF
Files: Create `src/pdf/scenepdf.ts`; Modify `src/pdf/ledsheets.ts` (usa a cena; `drawArt` sai), `tests/ledpdfsheets.test.ts`.

### Task 5: fecho
Docs (README, ESPECIFICACAO, doc do Projeto), typecheck, npm test, build, PDF de exemplo renderizado e verificado, UI verificada por screenshot.
