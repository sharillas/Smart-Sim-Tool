# LED Project, fase 3 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sinal (cadeias por porta, controladoras, backup) e power (circuitos) calculados ao vivo sobre as peças do LED Project, com avisos e as cadeias desenhadas por cima das peças.

**Architecture:** Módulo de cálculo puro novo `src/core/ledsignal.ts` (mais `src/core/ledwiring.ts` para o modelo), independente de `wiring.ts` e do 3D; a interface acrescenta secções "Sinal" e "Power" ao painel direito e duas vistas de cadeias ao centro do separador.

**Tech Stack:** TypeScript, `node:test` via `tsx`, DOM direto (sem framework), SVG.

**Spec:** `docs/superpowers/specs/2026-12-05-led-project-fase3-design.md` (aprovado); contexto em `2026-12-05-led-project-design.md`.

## Global Constraints

- Arquitetura `app → pdf → core`; `core` é TypeScript puro, com testes `node:test` escritos antes do código.
- `ledProject` independente de `items`; nada em `src/app` é importado por `core`; `wiring.ts` e o código 3D não se alteram (só se importam `portCapacity`, `inputLimit`, `inputChoices`, `CIRCUIT_LOAD`, `CHAIN_COLORS` e o tipo `Corner`).
- Unidades em mm (eixo Y para cima) no modelo; píxeis só no canvas (origem em cima à esquerda).
- Cablagem do ecrã com os mesmos nomes de campo que `LedWiring`, exceto cadeias = ids de peças.
- Projetos antigos e ecrãs sem cablagem abrem como hoje. Textos da interface em português de Portugal.
- Commits só quando o utilizador pedir, sempre só com a identidade dele e sem referências ao Claude; este plano não faz `git commit`.
- Comandos: `npm run typecheck`, `npm run typecheck:app`, `npm test`, `npm run build` no PC (Windows, ver o método de trabalho); no contentor só `npx --no-install tsx --test tests/<ficheiro>`.

## Review Focus

- Ecrã vazio, ecrã com uma só peça e ecrã com peças de cabinet em falta: nada rebenta, os avisos dizem o que falta (`ledsignal.test.ts`, tarefas 3 e 4).
- Sem controladora escolhida: usa-se 650 000 px por porta e avisa-se (tarefa 3).
- Passos diferentes no mesmo ecrã: a carga usa a soma, não o retângulo, e avisa (tarefa 3).
- Peça rodada 90° e par de triângulos complementares: o retângulo e a faixa respeitam a forma real (tarefa 2 e 3).
- Cadeias guardadas à mão com ids que já não existem ou repetidos: ignoram-se sem partir (tarefa 3).

---

### Task 1: Modelo de cablagem do ecrã

**Files:**
- Create: `src/core/ledwiring.ts`, `tests/ledwiring.test.ts`
- Modify: `src/core/ledproject.ts` (`LedScreen.wiring?`, `ledProjectOf`)

**Interfaces:**
- Produces: `ScreenWiring` (campos do `LedWiring` mais `controllers: number`, `input: string`, `backup`, `backupProcessor`, `spares`, `spareProcessor`, todos obrigatórios; `data` e `power` são `string[][]`), `defaultScreenWiring(): ScreenWiring`, `screenWiringOf(s: { wiring?: Partial<ScreenWiring> }): ScreenWiring` (valores inválidos voltam ao omisso; cadeias só com strings), `LedScreen.wiring?: Partial<ScreenWiring>`.
- Consumes: `defaultWiring`, `Corner` de `model.ts`.

- [ ] **Step 1: Testes primeiro** em `tests/ledwiring.test.ts`: `screenWiringOf({})` é `{processor:'', controllers:0, input:'auto', fps:60, bitDepth:8, dataMode:'auto', dataStart:'bl', dataDir:'v', data:[], backup:'none', backupProcessor:'', spares:0, spareProcessor:'', circuitA:16, powerMode:'auto', powerStart:'bl', powerDir:'v', power:[]}`; valores inválidos (`fps:-5`, `bitDepth:12`, `dataStart:'xx'`, `circuitA:0`, `data:[['a',1,'b']]`) dão os omissos e `[['a','b']]`; `ledProjectOf` guarda a cablagem normalizada de um ecrã que a tem (`fps:50` sobrevive), não acrescenta `wiring` a um ecrã que não a tem, e devolve cópia profunda.
- [ ] **Step 2: Correr** `npx --no-install tsx --test tests/ledwiring.test.ts`. Expected: FALHA (módulo não existe).
- [ ] **Step 3: Implementar** `ledwiring.ts` (valida cada campo com listas de valores permitidos) e ligar `ledProjectOf` (importar `screenWiringOf`; manter `wiring` só se o original for um objeto).
- [ ] **Step 4: Correr** o ficheiro e `tests/ledproject.test.ts`. Expected: PASSA.

### Task 2: Faixas e cadeias automáticas

**Files:**
- Create: `src/core/ledsignal.ts`, `tests/ledsignal.test.ts`

**Interfaces:**
- Produces: `interface SigItem { pc: Piece; cab: CabinetDef; box: Box }`, `orderedLines(items: SigItem[], start: Corner, dir: 'v' | 'h'): SigItem[][]`, `autoPieceChains(items: SigItem[], start: Corner, dir: 'v' | 'h', fits: (chain: SigItem[]) => boolean): string[][]` (ids de peças).
- Consumes: `Box`, `Piece`, `CabinetDef` de `ledproject.ts`; `autoChains` de `wiring.ts` (só nos testes).

- [ ] **Step 1: Testes primeiro:** (a) grelha 4 × 3 de peças 500 × 500 com ids `String(r*4+c)`: para os 4 cantos × `'v'`/`'h'` × capacidades 5 e 12, `autoPieceChains(..., fits = (c) => c.length <= cap)` é igual a `autoChains(4, 3, start, dir, cap)` convertido para strings; (b) quatro triângulos MG12 `yestech-mg12-26` em duas faixas de dois (esquerda: rot 0 e rot 180 em (0,0); direita: o mesmo em (500,0)) dão uma cadeia `[a, b, d, c]` com capacidade 4 (a segunda faixa vem invertida); (c) uma peça em (400, 600) a sobrepor o intervalo x de uma em (0,0) fica na mesma faixa; (d) coluna de 6 peças com capacidade 4 parte-se em `[[0,1,2,3],[4,5]]` sem inverter; (e) lista vazia dá `[]`.
- [ ] **Step 2: Correr** `npx --no-install tsx --test tests/ledsignal.test.ts`. Expected: FALHA.
- [ ] **Step 3: Implementar** as duas funções. `orderedLines`: coordenadas de percurso `p0 = fromLeft ? x : -(x+w)` e `s0 = fromBottom ? y : -(y+h)` (trocadas se `dir = 'h'`); faixas por sobreposição estrita dos intervalos `[p0, p0+w)` (tolerância 1e-6) em varrimento por `p0` crescente; dentro da faixa ordena por `s0` e depois `p0`, estável. `autoPieceChains`: o mesmo ciclo que `autoChains` (acumula faixas inteiras, serpentina por faixa dentro da cadeia, faixa que nunca cabe parte-se em troços gulosos sem inverter), com `fits` no lugar da contagem.
- [ ] **Step 4: Correr** o ficheiro. Expected: PASSA.

### Task 3: Análise do sinal (portas, controladoras, backup)

**Files:**
- Modify: `src/core/ledsignal.ts`, `tests/ledsignal.test.ts`

**Interfaces:**
- Consumes: Tasks 1 e 2; `layoutCanvas` de `ledprojectcanvas.ts` (retângulos em px por peça); `portCapacity`, `inputLimit` de `wiring.ts` (a cablagem passa como `{ bitDepth, fps } as LedWiring`); `Catalog.device`; `Settings`.
- Produces: `DataChain { pieces: string[]; load: number; sumPx: number; usage: number; jumps: number }` (`load` = área em px do retângulo que envolve as peças; `sumPx` = soma das resoluções), `ScreenUnit { index: number; chains: number[]; pieces: number; pixels: number; x: number; y: number; w: number; h: number }` (recorte em px), `ScreenAnalysis { processor: DbDevice | null; pxPerPort: number; totalPixels: number; resX: number; resY: number; data: DataChain[]; units: ScreenUnit[]; processorsNeeded: number; backup: { mode: 'none' | 'ports' | 'processor'; ports: number[]; processors: number; processor: DbDevice | null }; spares: { count: number; processor: DbDevice | null }; unassignedData: string[]; power: PowerChain[]; circuitW: number; unassignedPower: string[]; warnings: string[] }` (os campos de power só se preenchem na Task 4; aqui `power: []`, `circuitW: 0`, `unassignedPower: []`), e `analyzeScreen(s: LedScreen, cabs: CabinetDef[], cat: Catalog, settings: Settings): ScreenAnalysis`.

- [ ] **Step 1: Testes primeiro** (catálogo de `data/equipment.json`, cabinets de `ledpieces.json`, controladora `novastar-mctrl4k`: 16 portas, 650 000 px/porta a 8 bit, 320 000 a 10 bit, 8,8 MP, 7680 de largura máxima): (a) ecrã 8 × 4 de `yestech-mg10-19` (256 px, 2048 × 1024) → 4 cadeias de 8 peças, `load` 524 288 cada, 1 controladora, `units[0]` 2048 × 1024; (b) com `bitDepth: 10` → 8 cadeias; (c) sem controladora → aviso que contém "Sem controladora" e capacidade 650 000; (d) `dataMode: 'manual'` com as 32 peças numa só cadeia → `usage > 1` e aviso que contém "Porta 1"; (e) dois triângulos `yestech-mg12-26` complementares → uma cadeia com `load` 36 864 e `sumPx` 73 728; (f) ecrã 20 × 4 com `novastar-mctrl-r5` (8 portas, 4,14 MP, largura máxima 3840) → `processorsNeeded` 2, `units[1].chains` `[8, 9]` e um aviso que contém "Largura"; (g) `backup: 'ports'` no caso (a) → `backup.ports` `[4,5,6,7]`; `backup: 'processor'` → `backup.processors` 1; (h) cabinet em falta → aviso "cabinet em falta" e a peça fora das cadeias; (i) ecrã vazio e ecrã de uma peça não rebentam (vazio: `data []`, `units []`, `processorsNeeded 0`, sem avisos); (j) `yestech-mg10-19` com `yestech-mg10-26` no mesmo ecrã → aviso de passos diferentes e `load` igual a `sumPx`; (k) cadeia manual com id inexistente e id repetido → ignorados; (l) peça `yestech-mg10-19` rodada 90° conta 256 × 256 e dois triângulos com rot 90 também formam a faixa certa.
- [ ] **Step 2: Correr.** Expected: FALHA (`analyzeScreen` não existe).
- [ ] **Step 3: Implementar** `analyzeScreen` (parte do sinal): peças com cabinet conhecido; retângulos em px vindos de `layoutCanvas([s], cabs, 0)`; capacidade `portCapacity` e `fits` pelo retângulo (com `mixedPitch`, pela soma); cadeias automáticas por `autoPieceChains` ou manuais sanitizadas; `usage = load / pxPerPort`; `jumps` = pares consecutivos cujas caixas não se tocam (partilha de aresta com tolerância 1e-6); unidades: `processorsNeeded = max(1, ceil(últimaPortaUsada / ethPorts), ceil(totalPixels / maxPixels), min(controllers || 1, nº de cadeias))`; cadeia *i* na unidade `floor(i / ethPorts)`; recorte = retângulo das peças das cadeias da unidade; avisos de entrada pelo `inputLimit` (px, largura, altura) como no 3D, de portas acima da capacidade, de saltos, de peças sem sinal, de passos mistos, de dados de controladora de fonte secundária (`verified !== 'fabricante'`) e de unidades; backup e reservas como na spec 5.4. Ecrã sem peças válidas devolve a análise vazia.
- [ ] **Step 4: Correr** o ficheiro. Expected: PASSA.

### Task 4: Análise de power (circuitos)

**Files:**
- Modify: `src/core/ledsignal.ts`, `tests/ledsignal.test.ts`

**Interfaces:**
- Produces: `PowerChain { pieces: string[]; watts: number; amps: number; usage: number; jumps: number }`; `analyzeScreen` passa a preencher `power`, `circuitW` (= `settings.mainsVoltage × circuitA × CIRCUIT_LOAD`) e `unassignedPower`.

- [ ] **Step 1: Testes primeiro** (230 V, disjuntor 16 A → 2944 W): (a) ecrã 8 × 4 de `yestech-mg10-19` (140 W cada, 4480 W) → por colunas (4 peças, 560 W cada) cabem 5 colunas por circuito: 20 + 12 peças, 2800 W e 1680 W, `usage` ≈ 0,95 e 0,57, `amps` ≈ 12,17 e 7,30; por linhas (`powerDir: 'h'`): 16 + 16 peças, 2240 W, `usage` ≈ 0,76, `amps` ≈ 9,74 (o valor original do plano estava errado: ledger abaixo); (b) `circuitA: 10` → `circuitW` 1840 e 3 circuitos; (c) cadeia manual de todas as peças → aviso que contém "Circuito 1" e `usage > 1`; (d) `powerStart: 'tr'`, `powerDir: 'h'` mudam a ordem das peças (primeira peça é a de cima à direita); (e) peças sem corrente (modo manual com parte das peças) → `unassignedPower` e aviso "sem corrente".
- [ ] **Step 2: Correr.** Expected: FALHA nos testes novos.
- [ ] **Step 3: Implementar** a parte de corrente de `analyzeScreen`, com `autoPieceChains(..., fits = soma de potências máximas <= circuitW)` e as mesmas regras de manual e saltos.
- [ ] **Step 4: Correr** `tests/ledsignal.test.ts` e depois `npm test` no PC. Expected: PASSA, sem regressões.

### Task 5: Percurso das cadeias (geometria)

**Files:**
- Modify: `src/core/ledsignal.ts`, `tests/ledsignal.test.ts`

**Interfaces:**
- Produces: `chainPath(chain: string[], s: LedScreen, cabs: CabinetDef[]): { x: number; y: number }[]` (centros das caixas em mm, na ordem da cadeia, ignorando ids desconhecidos).

- [ ] **Step 1: Teste primeiro:** cadeia `[b, a]` de duas peças 500 × 500 em (0,0) e (500,0) dá `[{x:750,y:250},{x:250,y:250}]`; id desconhecido ignora-se; peça rodada 90° usa a caixa rodada.
- [ ] **Step 2: Correr.** Expected: FALHA.
- [ ] **Step 3: Implementar** `chainPath` com `pieceBox`.
- [ ] **Step 4: Correr** o ficheiro. Expected: PASSA.

### Task 6: Interface — Sinal e Power

**Files:**
- Modify: `src/app/ledProjectTab.ts`, `src/app/style.css`

**Interfaces:**
- Consumes: `analyzeScreen`, `screenWiringOf`, `chainPath`, `inputChoices`, `CHAIN_COLORS`; `ctx.project().settings`; `ctx.cat.db.devices` (dispositivos com `led`).

- [ ] **Step 1: Estado da vista:** o interruptor do centro passa a `mm | px | signal | power` ("Desenho (mm)", "Canvas (px)", "Sinal", "Power"). Nas vistas Sinal e Power desenha-se o ecrã ativo como em mm, com as peças esbatidas, e por cima um percurso por cadeia (`chainPath`, cor `CHAIN_COLORS[i % n]`, setas no sentido, rótulo "P1"/"C1" na primeira peça, troços com salto a tracejado). Nestas vistas as peças não se arrastam nem se colocam.
- [ ] **Step 2: Painel direito, secção "Sinal"** (por baixo dos totais do ecrã): controladora (só dispositivos com `led`, agrupados por marca, "—" = por escolher), controladoras mínimas, fps, profundidade de cor, entrada (`inputChoices`), canto de início, direção, backup (nenhum, portas livres, controladora), modelo de backup, reservas; tabela de portas ("P1 · 8 peças · 524 288 px · 81 %", barra de uso, vermelha acima de 100 %), unidades com o recorte, e os avisos do sinal. Cada alteração faz `edit` e fica no desfazer.
- [ ] **Step 3: Secção "Power":** disjuntor (10, 16, 32, 63 A), canto, direção, tabela de circuitos ("C1 · 16 peças · 2240 W · 9,7 A · 76 %"), avisos.
- [ ] **Step 4: Verificar** `npm run typecheck:app` e `npm run build`. Expected: sem erros.

### Task 7: Fecho

**Files:**
- Modify: `README.md`, `docs/ESPECIFICACAO.md`, `docs/superpowers/specs/2026-12-05-led-project-design.md`, `docs/superpowers/specs/2026-12-05-led-project-fase3-design.md`, o doc do Project `claude/led-project-design.md`

- [ ] **Step 1: Suite completa no PC:** `npm run typecheck`, `npm run typecheck:app`, `npm test`, `npm run build`. Expected: tudo limpo, testes todos a passar (os 175 existentes mais os novos).
- [ ] **Step 2: Verificação na interface** com o script do Electron (`.tools\ledshot3.cjs`): ecrã 8 × 4 MG10 1.9 com MCTRL4K → 4 portas, 524 288 px cada, 2 circuitos; alternar as vistas Sinal e Power; capturas das duas vistas e do painel; sem erros na consola.
- [ ] **Step 3: Documentação:** secção do README e da `ESPECIFICACAO.md`, estado das fases nas duas specs; reescrever o doc do Project (ler o ficheiro inteiro antes de o escrever).
- [ ] **Step 4: Sincronizar** com `python3 /home/claude/sync.py` e `device_commit_files` para o PC; **não** fazer `git commit` (só quando o utilizador pedir).

## Registo de decisões da execução

- Ruling: o plano calculava 2 circuitos de 16 peças para o 8 × 4 por colunas; a conta certa é 20 + 12 (5 colunas de 560 W cabem em 2944 W). O teste usa os valores certos; o caso 16 + 16 passou a ser o de `powerDir: 'h'`. Custo se errado: nenhum, só os números dos testes.
- Ruling: `ScreenAnalysis` ganhou `powerWarnings` (avisos de corrente separados dos de sinal) para a interface os mostrar em secções diferentes; os testes de avisos de corrente leem esse campo.
- Ruling: `duplicateScreen` (em `ledproject.ts`) substitui a cópia manual no botão "Duplicar", para as cadeias manuais seguirem os ids das peças novas.
- Ruling: `boxesAdjacent` exporta-se de `ledsignal.ts` para a interface desenhar a tracejado os troços com salto.
- Ruling: `controllers` é um mínimo: as cadeias enchem as unidades por ordem de porta, e uma unidade pedida a mais aparece como "sem portas".
- Revisão final: só autorrevisão, sem subagente.
