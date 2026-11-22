# Smart Sim Tool 1.2.0 — sistema de truss Prolyte — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cantos, box corners e bases Prolyte 30V/40V como peças soltas que encaixam, e estruturas prontas (box de 4 pernas, pórtico) que se podem converter em peças soltas.

**Architecture:** Uma estrutura paramétrica gera peças (troços `TrussItem` e partes `TrussPartItem`) por uma função pura do `core`. Tudo o resto — 3D, material, pesos, desenho — trata peças, venham de uma estrutura ou estejam soltas. O encaixe faz-se por portas (ponto + direção de saída).

**Tech Stack:** TypeScript, Three.js, pdf-lib, node:test via tsx.

**Spec:** `docs/superpowers/specs/2026-11-21-etiquetas-barco-truss-design.md`, parte C.

## Global Constraints

- `app → pdf → core`; cálculo todo no `core`, testado.
- Projetos antigos abrem sem alterações; `version` fica 1.
- Códigos de peça reais (catálogo Prolyte); pesos de revendedor ficam marcados como estimados (`est`).
- A app nunca diz que uma estrutura é segura; `TRUSS_NOTE` aparece sempre que há truss ou estruturas.
- Versão `1.2.0`; notas em `.tools/notes120.md`; commits só com a identidade do utilizador.

## Desvios do desenho (decididos ao confirmar os dados)

- **X40V não existe** no catálogo Prolyte (os cantos quadrados são X30V, H30V e H40V): entra a X30V; a série 40V serve só a H40V.
- Peças: C003 (2 vias 90°), C012 (3 vias), C016 (cruz de 4 vias), C017 (T de 3 vias), C020 (4 vias: T + descida), BOX-30V / BOX-40V com attachments, BASE 30V / BASE 40V.
- Ligações no material: CCS6-600 (acoplador cónico), CCS6-603 (cavilha), CCS6-605 (freio). Junta normal: 4 + 8 + 8. Junta com base ou box corner (meios acopladores já montados): 4 cavilhas + 4 freios.

## Dados

| Série | Truss | Por fora | Do centro do nó à porta | Passo de comprimento |
|---|---|---|---|---|
| 30V | X30V (5,1 kg/m), H30V (5,3 kg/m) | 0,29 m | 0,355 m (canto de 0,5 m) | 0,25 m |
| 40V | H40V (7,2 kg/m) | 0,39 m | 0,405 m (canto de 0,6 m) | 0,5 m |

| Peça | 30V kg | 40V kg | Portas (local) |
|---|---|---|---|
| C003 | 5,1 | 6,6 | +X, +Z |
| C012 | 7,0 (est.) | 9,1 (est.) | +X, +Z, −Y |
| C016 | 9,5 (est.) | 12,3 (est.) | ±X, ±Z |
| C017 | 9,0 (est.) | 11,6 (est.) | ±X, +Z |
| C020 | 10,7 (est.) | 13,8 (est.) | ±X, +Z, −Y |
| BOX | 9,9 vazio; 12,2 / 13,5 / 14,8 / 16,1 / 17,4 com 2–6 vias (1 via: 11,0 est.) | 11,5; 14,1 / 15,4 / 16,7 / 18,0 / 19,3 (1 via: 12,8 est.) | ±X, ±Y, ±Z |
| BASE | 1,86 | 2,82 | +Y, a 0,045 m do chão (est.) |

## Review Focus

1. Estrutura com medidas impossíveis (largura menor que dois cantos, altura 0, negativos): gera a estrutura mínima montável, sem NaN nem peças de comprimento ≤ 0.
2. Modelo de truss sem série de peças (X30D, Global Truss) numa estrutura ou peça: não rebenta; a estrutura usa a série 30V da H30V e avisa.
3. Estrutura rodada (yaw ≠ 0) e deslocada: as portas continuam a coincidir e o material é o mesmo.
4. Projetor perto de um canto: conta numa só viga para a carga por perna (não duplica o peso total).
5. Projeto antigo sem estruturas nem peças: análise e material iguais aos de antes.

---

### Task 1: Catálogo de peças, portas e encaixe (`src/core/trussparts.ts`)

**Produces:**
- `type Series = '30V' | '40V'`; `seriesOf(trussModelId: string): Series | null`; `SERIES: Record<Series, { outer: number; reach: number; step: number; baseTop: number }>`.
- `interface TrussPartType { id: string; series: Series; code: string; name: string; kind: 'corner' | 'box' | 'base'; kg: number; est?: boolean; ports: Port[] }`; `TRUSS_PARTS`; `trussPart(id)`.
- `interface Port { p: Vec3; dir: Vec3 }`; `interface WorldPort extends Port { owner: string; index: number; series: Series | null; kind: 'truss' | 'corner' | 'box' | 'base' }`.
- `piecePorts(it: TrussItem | TrussPartItem): WorldPort[]`.
- `portSnap(moving: WorldPort[], others: WorldPort[], tol = 0.15, angDeg = 10): Vec3 | null`.
- `findJoints(pieces): { a: WorldPort; b: WorldPort; mixed: boolean; half: boolean }[]` (portas a ≤ 5 mm, sentidos opostos, cada porta numa só junta).
- `boxKg(series, ways)`.
- `attachAt(port: WorldPort, what: { part: string } | { length: number }, model: string, n: number): TrussItem | TrussPartItem` — peça nova encaixada e orientada nessa porta.

- [ ] Testes (`tests/truss2.test.ts`): portas de uma truss reta de 2 m em ±1 m; C003 com duas portas a 0,355 m; `portSnap` encaixa a 0,1 m e recusa a 0,3 m, com séries diferentes e com sentidos não opostos; `attachAt` de um troço de 1 m e de um C012 numa ponta dá uma junta; `boxKg('30V', 3)` = 13,5.

### Task 2: Estruturas (`src/core/structure.ts`, `src/core/model.ts`)

**Produces:**
- `TrussPartItem { type: 'trusspart'; part: string; model: string }`, `StructureItem { type: 'structure'; kind: 'box4' | 'goalpost'; model; width; depth; height; corner: 'box' | 'fixed'; base: boolean }`, `newTrussPart(n, part, model)`, `newStructure(n, model)` (box4 4 × 4 × 4 m, cantos fixos, com bases), ambos em `Item`.
- `structurePieces(s): (TrussItem | TrussPartItem)[]` em coordenadas do mundo, ids `<id>:viga-f|viga-t|viga-e|viga-d|perna-N|canto-N|base-N`.
- `structureLocalPieces(s)` (estrutura na origem, sem yaw) para o 3D.
- `structureDims(s): { width; depth; height; clearHeight; spanW; spanD; beamW; beamD; leg; adjusted: boolean }`.
- `explodeStructure(s): (TrussItem | TrussPartItem)[]` com ids novos e nomes `«nome» · Perna 1`.
- `allPieces(project): (TrussItem | TrussPartItem)[]` — soltas mais as das estruturas.

- [ ] Testes: box 4 × 3 × 3,5 m H30V → 4 pernas, 4 vigas, 4 cantos C012, 4 bases; 12 juntas (8 viga–canto, 4 perna–canto) mais 4 perna–base; com `corner: 'box'` os cantos são BOX-30V com 3 vias; medidas reais montáveis (vigas e pernas múltiplos de 0,25 m) e `height` real = perna + 0,045 + 0,355 + 0,145; pórtico → 2 pernas, 1 viga, 2 cantos C003, 2 bases; yaw 37° e `pos` deslocado → mesmas juntas (Review Focus 3); medidas 0 e negativas → sem NaN, comprimentos ≥ passo (Review Focus 1); `model: 'prolyte-x30d'` → não lança (Review Focus 2).

### Task 3: Análise e material (`src/core/truss.ts`, `src/core/report.ts`)

**Produces:** `Analysis.structures: StructureResult[]` (`id, name, dims, selfKg, loadKg, totalKg, legKg: number[], warnings`), `Analysis.trussParts: { id; name; code; kg; est }[]`; `Analysis.trusses` passa a incluir as vigas e pernas das estruturas (ids derivados); truss vertical não conta projetores.

- [ ] Testes: material do box 4 × 3 × 3,5 tem `C012` × 4, `BASE 30V` × 4, `CCS6-600` × 48, `CCS6-603` × 112, `CCS6-605` × 112; material igual antes e depois de `explodeStructure`; um projetor de 71 kg a meio da viga da frente → `loadKg` 71 e as duas pernas da frente com +35,5 kg cada em relação às de trás; projetor junto a um canto conta uma vez (Review Focus 4); soma de `legKg` = `totalKg`; projeto sem truss → `structures` e `trussParts` vazios e o mesmo material (Review Focus 5); aviso com séries misturadas numa junta.

### Task 4: Desenho (`src/core/drawing.ts`)

- [ ] As vistas desenham os troços de `allPieces` (como as truss de hoje) e as partes (braços do canto como caixas até à porta; base como chapa). Teste: a planta de um projeto com um box tem mais primitivas na camada da truss do que o mesmo projeto vazio, e nenhuma coordenada NaN.

### Task 5: 3D e painéis (`src/app/viewport.ts`, `src/app/main.ts`, `src/app/index.html`)

- [ ] `viewport`: construir `trusspart` (tubos do canto, cubo do box corner com as vias ligadas, chapa da base) e `structure` (um grupo com as peças de `structureLocalPieces`); encaixe ao largar o gizmo de translação numa truss ou peça solta (`portSnap`, Alt = livre).
- [ ] `main`: botões «Estrutura truss» e «Peça truss»; formulário da estrutura (tipo, modelo, medidas, cantos, bases, medidas reais, «Converter em peças soltas»); formulário da peça; pontas livres com «acrescentar aqui» (troço, canto, box corner, base) na truss e nas peças; visto «Vertical» na truss reta; tooltip, resultados e lista da cena.
- [ ] Verificar na app: criar um box, mudar a altura, converter em peças soltas, acrescentar um troço a uma ponta.

### Task 6: Versão

- [ ] `1.2.0`, notas, README, ESPECIFICACAO; `npm test`, typechecks, build, experimentar, instalador; commit.
