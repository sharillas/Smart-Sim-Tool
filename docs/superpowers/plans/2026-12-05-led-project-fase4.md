# LED Project, fase 4 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ecrãs do LED Project como nós do Diagrama (com cabinets e portas) e test pattern editável por ecrã no LED Project, ligável e desligável.

**Architecture:** `core` ganha o registo de peças especiais, os dados do pattern por ecrã, as regras do pattern (cores, posições, etiquetas) e os nós `ledscreen` do diagrama; `app` ganha o desenho do pattern em canvas e os controlos. Nada na vista 3D muda.

**Tech Stack:** TypeScript, `node:test` via `tsx`, canvas 2D, SVG.

**Spec:** `docs/superpowers/specs/2026-12-05-led-project-fase4-design.md`; contexto em `2026-12-05-led-project-fase3-design.md` (secções 6 e 7).

## Global Constraints

- Arquitetura `app → pdf → core`; `core` puro, com testes `node:test` escritos antes do código; `wiring.ts`, `ledpattern.ts` e o código 3D não se alteram (só se importam funções e tipos).
- Cablagem do ecrã em `LedScreen.wiring` (fase 3); siglas: sinal S1, S2…, power CE1, CE2….
- Projetos antigos e ecrãs sem `pattern` ou sem `wiring` abrem como hoje. Textos em português de Portugal.
- Commits só quando o utilizador pedir, só com a identidade dele e sem referências ao Claude; este plano não faz `git commit`.
- Comandos no PC: `npm run typecheck`, `npm run typecheck:app`, `npm test`, `npm run build`; no contentor só `npx --no-install tsx --test tests/<ficheiro>`.

## Review Focus

- Ecrã sem peças, com cabinet em falta e sem controladora: o nó do diagrama e o pattern não rebentam (tarefas 3 e 5).
- Apagar um ecrã que está no diagrama: o nó fica "removido" e as ligações caem em vez de partir (tarefa 3).
- Pattern com uma só peça e com triângulos: etiquetas e cores coerentes (tarefa 2).
- Projeto sem `ledProject` abre e gera o diagrama como antes (tarefa 3).

---

### Task 1: Peças especiais registadas e dados do pattern

**Files:**
- Modify: `src/core/ledproject.ts`, `src/app/main.ts`
- Test: `tests/ledproject.test.ts`

**Interfaces:**
- Produces: `setSpecialPieces(list: CabinetDef[]): void` (registo do módulo; `cabinetList(p, cat, pieces = special)` usa-o por omissão); `LedScreen.pattern?: Partial<LedPattern>`, `LedScreen.patternOn?: boolean`; `screenSummary(s: LedScreen, cabs: CabinetDef[]): string` (ex.: `MG10 1.9 × 8 · MG12 2.6 (triângulo) × 2`; vazio = `sem peças`).
- Consumes: `ledPatternOf` de `ledpattern.ts`.

- [ ] **Step 1: Testes primeiro:** `ledProjectOf` mantém `pattern` normalizado (`ledPatternOf`: falta `colors` → 2 cores) e `patternOn` só se for `true`; ecrã sem `pattern` não ganha o campo; `duplicateScreen` copia ambos; `cabinetList(emptyProject(), cat)` sem 3.º argumento contém `yestech-mg12-26` depois de `setSpecialPieces(special)` e não antes (limpar com `setSpecialPieces([])`); `screenSummary` de 2 MG10 1.9 + 1 triângulo MG12 dá `MG10 1.9 × 2 · MG12 2.6 (triângulo) × 1` e de um ecrã vazio `sem peças`.
- [ ] **Step 2: Correr** `npx --no-install tsx --test tests/ledproject.test.ts`. Expected: FALHA.
- [ ] **Step 3: Implementar** os quatro pontos; `main.ts` chama `setSpecialPieces(piecesOf(ledPieces))` ao arrancar, antes de criar os separadores.
- [ ] **Step 4: Correr** o ficheiro. Expected: PASSA.

### Task 2: Regras do pattern

**Files:**
- Create: `src/core/ledscreenpattern.ts`, `tests/ledscreenpattern.test.ts`

**Interfaces:**
- Consumes: `SigItem`, `boxesAdjacent` de `ledsignal.ts`.
- Produces: `colorIndexes(items: SigItem[], n: number): Map<string, number>` (coloração gulosa; vizinhas com cores diferentes sempre que `n` o permita); `gridPositions(items: SigItem[]): Map<string, { col: number; row: number }>` (posição pelos valores distintos de x e de y, tolerância 1e-6; `row` 0 = a de baixo); `pieceLabel(kind: LedPattern['labels'], grid: { col: number; row: number }, rows: number, chain?: { chain: number; index: number }, colorBy?: LedPattern['colorBy']): string`.

- [ ] **Step 1: Testes primeiro:** grelha 3 × 3 de peças 500 × 500 com 2 cores → vizinhas horizontais e verticais diferem e o canto inferior esquerdo tem índice 0; grelha 2 × 2 com 4 cores → índices 0,1,2,3 todos usados ou vizinhas diferentes; uma só peça → índice 0; `gridPositions` de 4 × 2 → `p0` `{col:0,row:0}` e `p7` `{col:3,row:1}`; de peças desalinhadas em y (0 e 250) → 2 linhas; `pieceLabel('colrow', {col:1,row:0}, 2)` = `2,2`; `'colrowUp'` = `2.1`; `'none'` = ``; `'port'` com `{chain:0,index:2}` = `S1·3`, com `colorBy:'circuit'` = `CE1·3`; `'port'` sem cadeia = `—`.
- [ ] **Step 2: Correr** `npx --no-install tsx --test tests/ledscreenpattern.test.ts`. Expected: FALHA.
- [ ] **Step 3: Implementar** as três funções (coloração gulosa por ordem de y crescente e x crescente, escolhendo o menor índice livre entre vizinhas; se esgotar, o menor em uso).
- [ ] **Step 4: Correr** o ficheiro. Expected: PASSA.

### Task 3: Nós `ledscreen` no Diagrama (núcleo)

**Files:**
- Modify: `src/core/model.ts` (só `DiagNode.kind`), `src/core/diagram.ts`
- Test: `tests/diagramscreen.test.ts`

**Interfaces:**
- Consumes: `analyzeScreen`, `ledProjectOf`, `cabinetList`, `screenSummary`.
- Produces: `nodePorts` e `nodeSubtitle` tratam `kind: 'ledscreen'`; `generateDiagram` cria nós `ledscreen` (ref = id do ecrã) com controladoras e ligações.

- [ ] **Step 1: Testes primeiro** (catálogo de `equipment.json`, `setSpecialPieces(special)`): (a) ecrã 8 × 4 de `yestech-mg10-19` com `novastar-mctrl4k`: `nodePorts` do nó dá `in-led` com 4 e nenhum `in-led-b`; com `backup: 'ports'` dá também `in-led-b` com 4; `ledPorts: 6` no nó dá 6; (b) `nodeSubtitle` = `Ecrã LED · MG10 1.9 × 32`; (c) ecrã apagado → subtítulo `Ecrã LED removido` e `pruneDiagram` retira as ligações a esse nó; (d) `generateDiagram` de um projeto só com esse ecrã: 1 nó `ledscreen`, 1 controladora `novastar-mctrl4k`, a fonte, e 4 ligações `out-led` → `in-led` pelos índices 0 a 3; (e) ecrã sem peças não gera nó; (f) ecrã sem controladora gera só o nó e a fonte sem ligações de dados; (g) projeto sem `ledProject` gera o mesmo diagrama que antes (nº de nós e ligações do projeto de demonstração igual ao de `generateDiagram` com `ledProject` vazio).
- [ ] **Step 2: Correr** `npx --no-install tsx --test tests/diagramscreen.test.ts`. Expected: FALHA.
- [ ] **Step 3: Implementar:** `kind` ganha `'ledscreen'`; `nodePorts` calcula portas de dados e de backup com `analyzeScreen` e `ledProjectOf(project)` (mais as portas à mão do nó); `nodeSubtitle`; `generateDiagram` percorre os ecrãs com peças depois dos ledwalls, com a mesma lógica de unidades, backup por portas ou por controladora e reservas que os ledwalls, sem fibra, reutilizando `node`, `link`, `feed` e `y`.
- [ ] **Step 4: Correr** o ficheiro e `npm test`. Expected: PASSA, sem regressões.

### Task 4: Diagrama na interface e no PDF

**Files:**
- Modify: `src/app/diagramTab.ts`
- Check: `src/pdf/*` (o PDF usa `nodePorts` e `nodeSubtitle`; confirmar que não tem ramos só para `ledwall`)

- [ ] **Step 1:** em `palette()`, lista "Do LED Project" com os ecrãs com peças que ainda não estão no diagrama (`addNode({ kind: 'ledscreen', ref, label })`), com `screenSummary` como legenda.
- [ ] **Step 2:** em `inspector()`, o ramo de portas de dados e de backup e o de portas à mão valem também para `ledscreen`, com o texto "Portas deste ecrã: vazio = as calculadas no LED Project (sinal)".
- [ ] **Step 3: Verificar** `npm run typecheck:app`, `npm run build` e, na interface, gerar o diagrama de um projeto com um ecrã e ver o nó, as ligações e o subtítulo. Expected: sem erros.

### Task 5: Test pattern no LED Project

**Files:**
- Create: `src/app/ledScreenPattern.ts`
- Modify: `src/app/ledProjectTab.ts`, `src/app/style.css`

**Interfaces:**
- Consumes: `layoutCanvas`, `analyzeScreen`, `colorIndexes`, `gridPositions`, `pieceLabel`, `ledPatternOf`, `checkerIndex`, `COLOR_BARS`, `fitScale`.
- Produces: `renderScreenPattern(s: LedScreen, cabs: CabinetDef[], cat: Catalog, settings: Settings, maxSide?: number): { canvas: HTMLCanvasElement; resX: number; resY: number; scale: number } | null` (null sem peças).

- [ ] **Step 1: `renderScreenPattern`:** canvas à resolução do ecrã (escala `fitScale` e `maxSide`); fundo por modo (xadrez por peça, por porta ou por circuito; barras, cinzentos, rampa e cor sólida recortadas pelo conjunto das formas); grelha de peças como contorno de cada forma; percurso do cabo e número da porta (S); etiquetas no centro de cada forma; guias do ecrã recortadas às peças; nome e resolução ao centro; cor sólida sem guias nem texto.
- [ ] **Step 2: Interface:** botão "Test pattern" no cabeçalho do centro (aceso quando `patternOn`) que liga e desliga o pattern do ecrã ativo; com o pattern ligado, o centro mostra o canvas ajustado à área (em vez do desenho); o desenho (mm e px) e as vistas Sinal e Power ficam como estão quando desligado. Secção "Test pattern" no painel direito: Ativo, modo, cores (2 a 4) e quadrados por painel, orientação e degraus, cor sólida com amostras, pintar por (padrão, porta, circuito), etiqueta, guias, cor e espessura das guias, percurso, nome e resolução. Cada alteração vai por `edit` (desfazer/refazer).
- [ ] **Step 3: Verificar** `npm run typecheck:app` e `npm run build`. Expected: sem erros.

### Task 6: Fecho

**Files:**
- Modify: `README.md`, `docs/ESPECIFICACAO.md`, as specs e o doc do Project; `.tools/ledshot4.cjs` (verificação)

- [ ] **Step 1: Suite completa no PC:** `npm run typecheck`, `npm run typecheck:app`, `npm test`, `npm run build`. Expected: tudo limpo.
- [ ] **Step 2: Verificação na interface** (`ledshot4.cjs`): ecrã 8 × 4 MG10 1.9 + MCTRL4K; Diagrama → "Gerar a partir da cena" mostra o nó do ecrã com 4 portas e a controladora ligada; Test pattern ligado com xadrez, por porta e com etiquetas S; ecrã de triângulos com pattern; capturas e consola sem erros.
- [ ] **Step 3: Documentação** (README, `ESPECIFICACAO.md`, estado nas specs) e atualização dos docs do Project (ler o ficheiro inteiro antes de escrever).
- [ ] **Step 4: Sincronizar** com `python3 /home/claude/sync.py` e `device_commit_files`; **não** fazer `git commit`.
