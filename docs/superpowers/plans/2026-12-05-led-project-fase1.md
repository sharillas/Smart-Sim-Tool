# LED Project — fase 1 — plano de implementação

> **Para quem executa:** REQUIRED SUB-SKILL: usar superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans para implementar este plano tarefa a tarefa. Os passos usam a sintaxe de caixa (`- [ ]`).

**Objetivo:** criar o separador **LED Project**: ecrãs LED desenhados em 2D com cabinets retangulares, canvas e totais ao vivo, cabinets genéricos editáveis e dados YES TECH (incluindo peças especiais e chão em dados), sem alterar o código da vista 3D.

**Arquitetura:** lógica pura em `src/core` (modelo, cabinets, canvas), testada com `node:test` via `tsx`; interface fina em `src/app/ledProjectTab.ts`. O modelo vive em `project.ledProject`, independente de `items`. A cablagem atual dos ledwalls do 3D continua acessível dentro do separador.

**Stack:** TypeScript, DOM/SVG sem framework (helpers `h`/`s` de `src/app/dom.ts`), esbuild, Electron.

**Especificação:** `docs/superpowers/specs/2026-12-05-led-project-design.md` (aprovada em 2026-12-05).

## Restrições globais

- Interface e mensagens em português europeu. "Ledwall" é masculino ("um ledwall").
- Unidades: milímetros no modelo do LED Project, eixo Y para cima (origem em baixo à esquerda); píxeis do canvas com origem em cima à esquerda.
- Não alterar `src/app/viewport.ts` nem o código 3D. Em `main.ts` só se mexe no encaminhamento de separadores.
- Dados com fonte (`src`) e `estimate: true` quando deduzidos; a app nunca sugere que uma estrutura, um LEDFLOOR ou uma carga é segura. A carga do chão é um dado do fabricante, mostrado como nota.
- Resolução deduzida = medida ÷ **passo real** (não o nominal), arredondada; escala-se a resolução do cabinet quadrado da mesma série (ver especificação, secção 4).
- Trabalho no espaço de trabalho `/home/claude/ssim`; `python3 /home/claude/sync.py` + `device_commit_files` para `H:\Simulator_map\...`; confirmar o início do SHA-256 no Windows. **Não fazer commit nem push sem o utilizador pedir**; commits só com a identidade `sharillas <ruperpost@hotmail.com>`, sem referências ao Claude.
- Verificação: no espaço de trabalho `npx --no-install tsx --test tests/<ficheiro>.test.ts`; no Windows (Desktop Commander, shell `cmd`, `set "PATH=H:\Simulator_map\.tools\node-v22.11.0-win-x64;%PATH%"`) `npm run typecheck`, `npm test`, `npm run build`.

## Foco da revisão

1. **Projetos antigos**: abrir um `.ssim.json` sem `ledProject` não pode falhar nem mudar nada; a cablagem atual dos ledwalls do 3D continua a abrir pelo mesmo separador.
2. **Cabinet em falta**: um cabinet genérico apagado ou importado de outro projeto deixa peças sem definição; mostram-se a vermelho, não entram nos totais e há um aviso, sem exceções.
3. **Sobreposição**: peças que se sobrepõem são sinalizadas (encostar é permitido).
4. **Ecrã vazio**: totais a zero, sem `NaN` nem divisões por zero, canvas 0 × 0 sem erro.
5. **Passos diferentes**: peças de passos diferentes no mesmo ecrã geram aviso (vários passos no mesmo canvas ficam fora desta fase), e o mesmo para peças de chão misturadas com parede.

---

### Tarefa 1: Dados MG6S e MG6S Cube na BD de LED

**Ficheiros:**
- Modificar: `data/led.json`, depois regenerar `data/equipment.json` e `data/equipment-stock.json` com `node scripts/import-mapsim-db.mjs`
- Testar: `tests/yestech.test.ts`

**Interfaces:**
- Produz: entradas `DbLed` com `brand: 'YES TECH'`, `series: 'MG6S'` ou `'MG6S Cube'`, ids `yestech-mg6s-<pitch sem ponto>` e `yestech-mg6s-cube-<pitch sem ponto>`; fontes `yesMG6S` e `yesMG6SCube` em `sources`.

- [ ] **Passo 1: Recolher os dados.** Ler `https://www.yes-led.com/product/rental-staging/mg6s-series.html`, `https://www.yes-led.com/product/rental-staging/mg6s-cube-series.html` e `https://www.yes-led.com/page2.html`: resolução, peso, brilho, consumo (W por cabinet ou W/m²), IP e curvatura por pitch. Regra: primeira variante listada por pitch; se o consumo vier em W por cabinet usa-se tal e qual (máximo), senão W/m² × área, como nas séries YES TECH já na BD. Pitches 1.9, 1.953, 2.6, 2.84, 3.9, 4.8, 5.2 só se a página der a resolução; senão ficam de fora e são listados na resposta final.
- [ ] **Passo 2: Escrever o teste que falha.** Em `tests/yestech.test.ts`, estender a lista de séries esperada com `'MG6S'` e `'MG6S Cube'` e acrescentar `test('YES TECH MG6S: resolução do P2.6 é 192 × 192 e o Cube tem a mesma resolução', ...)` com `assert.deepEqual(by('yestech-mg6s-26').res, [192, 192])` e `assert.deepEqual(by('yestech-mg6s-cube-26').res, [192, 192])`. Correr: `npx --no-install tsx --test tests/yestech.test.ts` e confirmar que falha (ids em falta).
- [ ] **Passo 3: Acrescentar as entradas** a `data/led.json` com um script Python curto (mesmo padrão do `add(...)` usado nas outras séries: `verified: 'parcial'`, nota com a regra, `src`), `curve: null`, e no Cube a nota "cabinet com aresta cortada a 45° para cantos de 90°". Regenerar com `node scripts/import-mapsim-db.mjs`.
- [ ] **Passo 4: Correr** `npx --no-install tsx --test tests/yestech.test.ts tests/core.test.ts tests/stock.test.ts` e confirmar que passa (coerência de passo e resolução incluída).
- [ ] **Passo 5: Sincronizar para o PC** `data/led.json`, `data/equipment.json`, `data/equipment-stock.json`, `tests/yestech.test.ts`.

### Tarefa 2: Dados das peças especiais e do chão (`data/ledpieces.json`)

**Ficheiros:**
- Criar: `data/ledpieces.json`, `src/core/ledpieces.ts`
- Testar: `tests/ledpieces.test.ts`

**Interfaces:**
- Consome: `CabinetDef` (Tarefa 3, definida lá).
- Produz: `data/ledpieces.json` = `{ sources: Record<string,{t:string;u:string}>, pieces: CabinetDef[] }`; `export function piecesOf(json: { pieces: CabinetDef[] }): CabinetDef[]` em `src/core/ledpieces.ts` (devolve cópias, valida e descarta entradas inválidas sem lançar).

Entradas (todas `brand: 'YES TECH'`, `estimate: true` exceto o chão):
- `yestech-mg12-26`: `kind: 'triangle'`, 500 × 500 × 73 mm (caixa), `res [192,192]` (deduzida), `kg 4.2`, `power { max 65, avg 22.5 }` (520/180 W/m² × 0,125 m², meio quadrado), fonte Ribalto.
- `yestech-mg14-26`: `kind: 'triangle'`, 250 × 500 × 73 mm, `res [96,192]`, `kg 2.5`, `power { max 26.25, avg 8.75 }` (420/140 W/m² × 0,0625 m²), fonte Ribalto.
- `yestech-mg13-39`: `kind: 'quarter'`, 500 × 500 × 79 mm (caixa), `res [128,128]`, `kg 4.9`, `power { max 94.2, avg 31.4 }` (480/160 W/m² × 0,1963 m², quarto de círculo de raio 500 mm; **o raio não vem indicado**, nota de estimativa), fonte Audio Effetti.
- `yestech-dancefloor-29` e `yestech-dancefloor-39`: `kind: 'rect'`, `category: 'floor'`, 500 × 500 × 71 mm, `res [168,168]` / `[128,128]`, `kg 6.3` / `6`, `power { max 175, avg 58.8 }`, `floor { loadKg: 4600, note: 'Dado do fabricante, com a máscara de chão; a página não indica a base da carga.' }`, fonte YES TECH.
- Resto: `category: 'wall'`, `pitch` nominal, `source` = id em `sources`, `note` com a regra da resolução.

- [ ] **Passo 1: Escrever o teste que falha** (`tests/ledpieces.test.ts`): ids únicos; cada `source` existe em `sources` com URL `https://`; `kind` em `rect|triangle|quarter|strip`; `res[0] × pitch` dentro de 6 % de `w` (usar o passo real: 500/res); `by('yestech-mg14-26').res` igual a `[96,192]`; `by('yestech-mg12-26').res` igual a `[192,192]`; `by('yestech-mg13-39').estimate === true`; `by('yestech-dancefloor-29').floor.loadKg === 4600`; `piecesOf({pieces:[{id:'x'}]} as any)` devolve `[]` (inválida descartada).
- [ ] **Passo 2: Correr** `npx --no-install tsx --test tests/ledpieces.test.ts`; esperado: falha (ficheiros em falta).
- [ ] **Passo 3: Criar** `data/ledpieces.json` com as entradas acima e `src/core/ledpieces.ts` com `piecesOf` (valida: strings não vazias, `w,h,d,pitch,kg > 0`, `res` inteiros > 0, `power.max ≥ power.avg ≥ 0`).
- [ ] **Passo 4: Correr** o teste; esperado: passa. Sincronizar para o PC.

### Tarefa 3: Modelo e totais do LED Project (`src/core/ledproject.ts`)

**Ficheiros:**
- Criar: `src/core/ledproject.ts`
- Modificar: `src/core/model.ts` (campo `ledProject?: Partial<LedProject>` em `Project`, com `import type { LedProject } from './ledproject'`)
- Testar: `tests/ledproject.test.ts`

**Interfaces:**
- Produz (assinaturas exatas):
  - `export type PieceKind = 'rect' | 'triangle' | 'quarter' | 'strip'`
  - `export interface CabinetDef { id: string; brand: string; model: string; kind: PieceKind; category: 'wall' | 'floor'; w: number; h: number; d: number; res: [number, number]; pitch: number; kg: number; power: { max: number; avg: number }; source?: string; estimate?: boolean; note?: string; floor?: { loadKg?: number; note?: string } }`
  - `export interface Piece { id: string; cabinet: string; x: number; y: number; rot: 0 | 90 | 180 | 270; mirror: boolean }`
  - `export interface LedScreen { id: string; name: string; pieces: Piece[] }`
  - `export interface LedProject { screens: LedScreen[]; customCabinets: CabinetDef[]; canvas: { gap: number } }`
  - `export const defaultLedProject = (): LedProject`; `export function ledProjectOf(p: Pick<Project, 'ledProject'>): LedProject` (cópia profunda, completa o que falta, descarta o que não é lista)
  - `export function cabinetFromDb(l: DbLed): CabinetDef`
  - `export function cabinetList(p: Pick<Project, 'ledProject'>, cat: Catalog, pieces?: CabinetDef[]): CabinetDef[]` (BD + peças + genéricos, por esta ordem; ids repetidos: o último ganha)
  - `export const findCabinet = (list: CabinetDef[], id: string): CabinetDef | undefined`
  - `export interface Box { x: number; y: number; w: number; h: number }`; `export function pieceBox(pc: Piece, cab: CabinetDef): Box` (mm; 90° e 270° trocam `w` e `h`)
  - `export const boxesOverlap = (a: Box, b: Box): boolean` (só sobreposição estrita; encostar não conta)
  - `export const snapMm = (v: number, step: number): number`
  - `export interface ScreenTotals { pieces: number; missing: number; widthMm: number; heightMm: number; resX: number; resY: number; areaM2: number; kg: number; powerMaxW: number; powerAvgW: number; overlaps: [string, string][]; warnings: string[]; byCabinet: { id: string; count: number }[] }`
  - `export function screenTotals(s: LedScreen, cabs: CabinetDef[]): ScreenTotals` (kg e potências arredondados a 1 casa decimal; área = soma das áreas reais das peças em m²)
  - `export function newScreen(name: string): LedScreen` e `export function newPiece(cabinet: string, x: number, y: number): Piece` (ids com `newId` de `model.ts`: prefixos `scr` e `pc`)

- [ ] **Passo 1: Escrever os testes que falham** (`tests/ledproject.test.ts`, mesmo arranque que `tests/ledcanvas.test.ts`):
  - `ledProjectOf(emptyProject())` devolve `{ screens: [], customCabinets: [], canvas: { gap: 0 } }` e `parseProject` de um JSON sem `ledProject` continua a funcionar; `JSON.parse(JSON.stringify(...))` preserva o campo.
  - `cabinetList(emptyProject(), cat)` contém `yestech-mg10-19` com `w 500`, `h 500`, `res [256,256]`, `kg 6.6`, `power { max: 140, avg: 47.5 }`, `kind 'rect'`.
  - Ecrã 4 × 2 de `yestech-mg10-19` (peças em `x = i × 500`, `y = j × 500`): `screenTotals` dá `pieces 8`, `widthMm 2000`, `heightMm 1000`, `resX 1024`, `resY 512`, `areaM2 2`, `kg 52.8`, `powerMaxW 1120`, `powerAvgW 380`, `byCabinet [{ id: 'yestech-mg10-19', count: 8 }]`.
  - `pieceBox` de um 250 × 500 a 90° dá `w 500`, `h 250`; `boxesOverlap` de duas peças de 500 em `x 0` e `x 250` é `true`, em `x 0` e `x 500` é `false`; `screenTotals` lista o par em `overlaps`.
  - Cabinet em falta: peça com `cabinet: 'nao-existe'` → `missing 1`, não conta em `pieces`, não lança e `warnings` tem uma frase com "em falta".
  - Ecrã vazio: tudo `0`, sem `NaN` (`Number.isFinite` em todos os números).
  - Passos diferentes (`yestech-mg10-19` + `yestech-mg10-26`) → algum aviso contém "passos"; chão + parede (`yestech-mg9-39` + um cabinet `category: 'floor'` criado no teste) → algum aviso contém "chão".
- [ ] **Passo 2: Correr** `npx --no-install tsx --test tests/ledproject.test.ts`; esperado: falha (módulo em falta).
- [ ] **Passo 3: Implementar** `src/core/ledproject.ts` com as assinaturas acima. Resolução do ecrã = extensão da caixa em píxeis, calculada com `res/w` e `res/h` de cada cabinet (`round(mm × res / w)`); a área real usa `w × h` das peças `rect` e metade para `triangle` e `π/4` para `quarter` (fator estimado, só informativo).
- [ ] **Passo 4: Acrescentar** o campo `ledProject?: Partial<LedProject>` a `Project` em `src/core/model.ts`.
- [ ] **Passo 5: Correr** `npx --no-install tsx --test tests/ledproject.test.ts tests/core.test.ts`; esperado: passa. Sincronizar para o PC.

### Tarefa 4: Cabinets genéricos — validar, importar e exportar (`src/core/ledcabinet.ts`)

**Ficheiros:**
- Criar: `src/core/ledcabinet.ts`
- Testar: `tests/ledcabinet.test.ts`

**Interfaces:**
- Consome: `CabinetDef` (Tarefa 3).
- Produz:
  - `export function deriveRes(w: number, h: number, pitch: number): [number, number]` (arredonda, mínimo 1)
  - `export function validateCabinet(c: Partial<CabinetDef>): string[]` (mensagens em português; vazio = válido). Regras: campos de texto não vazios; `w,h,d,kg,pitch > 0`; `res` inteiros > 0; `power.max ≥ power.avg ≥ 0`; aviso "passo" se `w / res[0]` difere do `pitch` mais de 6 %.
  - `export function newCustomCabinet(over?: Partial<CabinetDef>): CabinetDef` (id `custom-…`, `brand 'Genérico'`, `kind 'rect'`, `category 'wall'`, `estimate: true`)
  - `export const CABINET_FILE = 'smartsim-cabinets'`; `export function cabinetsToJson(list: CabinetDef[]): string`
  - `export function cabinetsFromJson(text: string): { cabinets: CabinetDef[]; errors: string[] }` (ids em falta ficam `custom-<n>`; ids repetidos no ficheiro recebem sufixo; cabinets inválidos saltam-se e ficam em `errors`; JSON ilegível devolve `errors` e lista vazia, sem lançar)

- [ ] **Passo 1: Escrever os testes que falham:** `deriveRes(500, 500, 1.953)` igual a `[256, 256]`; `deriveRes(500, 250, 2.604)` igual a `[192, 96]`; `validateCabinet` de um cabinet com `res [263,263]` e `pitch 1.953` devolve uma mensagem que contém "passo"; um cabinet completo e coerente devolve `[]`; ida e volta `cabinetsFromJson(cabinetsToJson(x)).cabinets` igual a `x`; entrada inválida entre duas válidas → 2 cabinets e 1 erro; texto `"{"` → lista vazia e 1 erro; ids repetidos no ficheiro ficam únicos.
- [ ] **Passo 2: Correr** `npx --no-install tsx --test tests/ledcabinet.test.ts`; esperado: falha.
- [ ] **Passo 3: Implementar** `src/core/ledcabinet.ts`.
- [ ] **Passo 4: Correr** o teste; esperado: passa. Sincronizar para o PC.

### Tarefa 5: Canvas ao vivo (`src/core/ledprojectcanvas.ts`)

**Ficheiros:**
- Criar: `src/core/ledprojectcanvas.ts`
- Testar: `tests/ledprojectcanvas.test.ts`

**Interfaces:**
- Consome: `LedScreen`, `CabinetDef`, `screenTotals`, `pieceBox` (Tarefa 3).
- Produz:
  - `export interface PxRect { x: number; y: number; w: number; h: number }`
  - `export function pieceBoxPx(pc: Piece, cab: CabinetDef, screenResY: number): PxRect` (píxeis do ecrã, origem em cima à esquerda; `y = screenResY − round((y + h) × res/h)`)
  - `export interface CanvasLayout { w: number; h: number; screens: { id: string; x: number; y: number; w: number; h: number; pieces: { id: string; rect: PxRect }[] }[] }`
  - `export function layoutCanvas(screens: LedScreen[], cabs: CabinetDef[], gap: number): CanvasLayout` (ecrãs da esquerda para a direita, alinhados ao topo, separados por `gap` px; ecrãs vazios ocupam 0 × 0 e não contam no `gap`; o canvas cresce com cada peça)

- [ ] **Passo 1: Escrever os testes que falham:** uma peça `yestech-mg10-19` em `(0,0)` → `layoutCanvas` dá `w 256`, `h 256` e `rect { x 0, y 0, w 256, h 256 }`; acrescentar uma segunda em `(500,0)` → `w 512`, `h 256`; peças em `(0,0)` e `(0,500)` → `h 512`, a de cima em `y 0` e a de baixo em `y 256`; dois ecrãs de uma peça com `gap 64` → `w 576` e o segundo ecrã em `x 320`; ecrã vazio → `w 0`, `h 0`.
- [ ] **Passo 2: Correr** `npx --no-install tsx --test tests/ledprojectcanvas.test.ts`; esperado: falha.
- [ ] **Passo 3: Implementar** `src/core/ledprojectcanvas.ts`.
- [ ] **Passo 4: Correr** o teste; esperado: passa. Sincronizar para o PC.

### Tarefa 6: Interface — canvas 2D ao vivo (`src/app/ledProjectTab.ts`, parte 1)

**Ficheiros:**
- Criar: `src/app/ledProjectTab.ts`

**Interfaces:**
- Consome: `Tab`, `AppCtx`, `h`, `s` de `src/app/dom.ts`; `ledProjectOf`, `cabinetList`, `newPiece`, `newScreen`, `screenTotals`, `boxesOverlap`, `snapMm`, `pieceBox`; `layoutCanvas`; `piecesOf`.
- Produz: `export function createLedProjectTab(host: HTMLElement, ctx: AppCtx, pieces: CabinetDef[]): Tab`.

- [ ] **Passo 1: Implementar o esqueleto do separador:** três colunas (`.lp-left`, `.lp-stage`, `.lp-right`); estado local `activeScreen` e `activeCabinet`; ler sempre o projeto por `ctx.project()` e guardar por `ctx.commit()` antes de cada alteração seguida de `project.ledProject = structuredClone(lp)` e `ctx.changed()`.
- [ ] **Passo 2: Desenhar o ecrã ativo em SVG** (escala automática para caber): peças `rect` como retângulos com etiqueta `P1-01` (número por ordem de criação), cotas totais largura e altura em cm/m com linhas de cota, grelha de snap de 50 mm, contorno do canvas em píxeis com a legenda `largura × altura px`; peças sem cabinet a vermelho; peças sobrepostas com contorno de aviso.
- [ ] **Passo 3: Interação:** clicar na área vazia coloca o cabinet ativo (encaixado com `snapMm` e a encostar às peças vizinhas); arrastar uma peça move-a com `snapMm`; `Delete` apaga a peça selecionada (`deleteSelected()` do `Tab`); botões "Rodar 90°" e "Espelhar" na peça selecionada.
- [ ] **Passo 4: Verificar** `npm run typecheck` no Windows (esperado: sem erros). O comportamento visual verifica-se na Tarefa 8.

### Tarefa 7: Interface — painéis de cabinets e totais (parte 2)

**Ficheiros:**
- Modificar: `src/app/ledProjectTab.ts`

**Interfaces:**
- Consome: `validateCabinet`, `newCustomCabinet`, `deriveRes`, `cabinetsToJson`, `cabinetsFromJson` (Tarefa 4); `screenTotals` (Tarefa 3).

- [ ] **Passo 1: Painel esquerdo:** lista de ecrãs (criar, renomear, apagar, duplicar); escolha do cabinet por marca e série (BD, peças e genéricos; os de chão sob "Chão" com a nota do fabricante, sem frases de segurança); só os `kind: 'rect'` ficam colocáveis nesta fase, os restantes aparecem desativados com a legenda "fase 2".
- [ ] **Passo 2: Editor de cabinet genérico:** formulário (marca, modelo, largura, altura, profundidade, passo real, resolução com botão "Calcular pelo passo" que usa `deriveRes`, peso, potência máxima e média, categoria parede/chão) com as mensagens de `validateCabinet`; botões "Guardar", "Duplicar a partir da BD", "Apagar"; exportar e importar `.json` (`cabinetsToJson`/`cabinetsFromJson`, mostrando os erros); apagar um genérico em uso pede confirmação e deixa as peças como "em falta".
- [ ] **Passo 3: Painel direito:** totais ao vivo de `screenTotals` (tamanho em cm e m, resolução, peças, peso, potência máx./média, área, contagem por cabinet), canvas total de `layoutCanvas` (todos os ecrãs) e a lista de avisos (em falta, sobreposições, passos diferentes, chão misturado com parede); tudo recalculado a cada alteração.
- [ ] **Passo 4: Verificar** `npm run typecheck` no Windows (esperado: sem erros).

### Tarefa 8: Integração na aplicação e verificação

**Ficheiros:**
- Modificar: `src/app/index.html`, `src/app/style.css`, `src/app/main.ts`, `docs/ESPECIFICACAO.md`, `README.md`
- Criar (opcional): `.tools/ledproject-demo.ssim.json` para a captura

**Interfaces:**
- Consome: `createLedProjectTab` (Tarefa 6) e `data/ledpieces.json` importado em `main.ts` (`import ledPieces from '../../data/ledpieces.json'` e `piecesOf(ledPieces)`).

- [ ] **Passo 1: `index.html`:** o botão `data-v="wiring"` passa a `data-v="ledproject"` com o texto **LED Project**; nova `<section id="ledproject" class="tabview"></section>`; a secção `#wiring` mantém-se.
- [ ] **Passo 2: `style.css`:** `#app[data-tab=ledproject] #ledproject { display: grid; grid-template-columns: 250px minmax(0, 1fr) 316px; }`, mais as regras `.lp-*` mínimas (SVG a ocupar o palco, painéis com rolagem) e o caso estreito já usado por `#wiring`.
- [ ] **Passo 3: `main.ts`:** o tipo `tab` ganha `'ledproject'`; o encaminhamento dos separadores (procurar o handler de `#tabs` e `data-tab`) passa a tratar `ledproject`; `update()` chama `ledProjectTab.render()` quando `tab === 'ledproject'`. No separador há o botão "Cablagem dos ledwalls do 3D" que muda para `tab = 'wiring'` (a vista atual, intacta) e nessa vista um botão "← LED Project" de regresso; o botão de topo "LED Project" fica ativo nas duas.
- [ ] **Passo 4: Texto das aplicações:** onde a interface diz "Cablagem LED" (`extras.ts:174`, `deviceEditor.ts:67`, `diagramTab.ts:152`) mantém-se a referência à cablagem dos ledwalls do 3D, passando a "LED Project → Cablagem dos ledwalls do 3D"; em `docs/ESPECIFICACAO.md` e `README.md` acrescentar uma secção curta "LED Project" (sem apagar o texto existente).
- [ ] **Passo 5: Verificação completa no Windows:** `npm run typecheck`, `npm test` (esperado: tudo passa, incluindo os testes novos) e `npm run build`.
- [ ] **Passo 6: Verificação visual** (Electron no PC, `.tools/shot.cjs` como modelo): abrir o separador, criar um ecrã, colocar 4 × 2 peças de `YES TECH MG10 1.9` e confirmar 2000 × 1000 mm, 1024 × 512 px, 52,8 kg e 1120 W; criar um cabinet genérico e importar/exportar o JSON; abrir um projeto antigo e confirmar que a cablagem dos ledwalls do 3D abre como antes. Registar o resultado e guardar uma captura feita no PC.
- [ ] **Passo 7: Sincronizar** tudo para o PC e **parar**: pedir ao utilizador autorização para o commit (só com a identidade do utilizador).

---

## Revisão do plano (autoverificação)

- **Cobertura da especificação (fase 1):** modelo, cabinet genérico (criar, editar, importar, exportar), canvas 2D ao vivo com totais, dados YES TECH (MG6S, peças, chão), separador renomeado sem tocar no 3D. Ficam para as fases seguintes: peças não retangulares no editor (fase 2), sinal/power/controladoras (3), exportações e PDF (4), Detect e importar do 3D (5), enviar para o 3D (6), LEDFLOOR completo e forma LED no 3D (7).
- **Consistência de tipos:** `CabinetDef`, `Piece`, `LedScreen` e `LedProject` definidos na Tarefa 3 e usados com os mesmos nomes nas Tarefas 2, 4, 5, 6 e 7.
- **Proporção:** o plano descreve decisões e testes; os corpos das funções ficam ao executor.
