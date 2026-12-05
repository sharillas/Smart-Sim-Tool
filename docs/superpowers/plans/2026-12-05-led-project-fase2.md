# LED Project — fase 2 — plano de implementação

> **Para quem executa:** usar superpowers:executing-plans (inline) ou superpowers:subagent-driven-development. Passos com caixas (`- [ ]`).

**Objetivo:** o LED Project passa a colocar triângulos, quartos de círculo e tiras (e cabinets de chão), com rotação de 90° e espelho, sobreposição calculada pela forma real e desenho da forma no canvas.

**Arquitetura:** geometria pura em `src/core/ledshape.ts` (polígono de cada peça em mm, teste de sobreposição de polígonos convexos); `screenTotals` e `layoutCanvas` passam a usá-la; a interface desenha polígonos e deixa escolher a orientação da próxima peça. Nenhuma alteração ao código 3D.

**Stack:** TypeScript, SVG, `node:test` via `tsx`.

**Spec:** `docs/superpowers/specs/2026-12-05-led-project-design.md` (secções 2, 4, 5 e fase 2 da secção 8).

## Restrições globais

- Português europeu; mm no modelo, Y para cima; canvas em píxeis com origem em cima à esquerda.
- Sem alterar `viewport.ts` nem o código 3D. Sem commit sem pedido do utilizador; commits só com a identidade dele e sem referências ao Claude.
- A resolução guardada de peças não retangulares é a da caixa que as envolve (spec, secção 4).
- A app nunca sugere que um chão ou uma carga é seguro.
- Verificação: `npx --no-install tsx --test tests/<ficheiro>.test.ts` no espaço de trabalho; no Windows `npm run typecheck`, `npm run typecheck:app`, `npm test`, `npm run build`.

## Foco da revisão

1. **Dois triângulos que formam um quadrado** (caixas sobrepostas, formas só encostadas) não geram aviso de sobreposição; uma tira por cima de um triângulo gera.
2. **Rotar e espelhar** nunca trocam o tamanho do ecrã nem a resolução de forma errada: a caixa de um triângulo rodado 90° tem largura e altura trocadas.
3. **Quarto de círculo não quadrado** (w ≠ h) não rebenta: usa-se um quarto de elipse.
4. **Projeto da fase 1** (só retângulos) abre e dá exatamente os mesmos totais.
5. **Rotação 45°**: fora desta fase (decisão registada); a interface só oferece passos de 90°.

---

### Tarefa 1: Dados da tira MG11

**Ficheiros:** modificar `data/ledpieces.json`; testar `tests/ledpieces.test.ts`.

- [ ] Teste (falha primeiro): `by('yestech-mg11-39').kind === 'strip'`, `res` igual a `[32, 128]`, `estimate === true`.
- [ ] Entrada `yestech-mg11-39`: `kind 'strip'`, 125 × 500 × 60 mm, `res [32,128]`, passo 3.9, 2 kg, potência 26.25 / 8.75 (420/140 W/m² do MG Creative × 0,0625 m², inferência), fonte `yesCreative`, nota "ângulo recto do MG Creative-Extended; guarda-se a caixa plana 125 × 500 mm; resolução e consumo deduzidos".
- [ ] Correr o teste; esperado: passa. Correr `tests/ledpieces.test.ts`.

### Tarefa 2: Geometria das peças (`src/core/ledshape.ts`)

**Ficheiros:** criar `src/core/ledshape.ts`; testar `tests/ledshape.test.ts`.

**Interfaces:**
- Produz: `export type Pt = [number, number]`
- `export function localPolygon(cab: CabinetDef): Pt[]` — rect/strip: retângulo; triangle: ângulo recto em baixo à esquerda `(0,0),(w,0),(0,h)`; quarter: centro em `(0,0)`, arco de `(w,0)` a `(0,h)` como quarto de elipse com 16 segmentos (17 pontos mais o centro).
- `export function piecePolygon(pc: Piece, cab: CabinetDef): Pt[]` — espelho (x → w − x) antes da rotação; rotações CCW com Y para cima: 90° `(x,y) → (h − y, x)`, 180° `(w − x, h − y)`, 270° `(y, w − x)`; depois translação para `(pc.x, pc.y)`.
- `export function polygonsOverlap(a: Pt[], b: Pt[]): boolean` — polígonos convexos, SAT, **só sobreposição estrita** (tolerância 1e-6: encostar não conta).

- [ ] Testes (falham primeiro), com `rect`/`tri`/`quarter`/`strip` criados no teste:
  - triângulo 500 × 500 em `(0,0)` com rot 0: vértices `(0,0),(500,0),(0,500)`; rot 90: `(500,0),(500,500),(0,0)`… conferir pela fórmula e com `pieceBox(rot 90)` igual à caixa dos vértices; rot 180 e 270 idem; espelho em rot 0: `(500,0),(0,0),(500,500)`.
  - triângulo 250 × 500 a 90° tem caixa 500 × 250.
  - quarto de círculo 500 × 500 tem 18 pontos, todos com `x² + y² ≤ 500² + 1e-6` e pontos extremos `(500,0)` e `(0,500)`; um 500 × 250 (w ≠ h) não lança e a caixa é 500 × 250.
  - dois triângulos 500 × 500 complementares (um rot 0, outro rot 180 em `(0,0)`) **não** se sobrepõem; dois iguais na mesma posição sobrepõem-se.
  - retângulo 500 × 500 em `(0,0)` e triângulo 500 × 500 rot 180 em `(0,0)` (o triângulo está na metade de cima/direita): sobrepõem-se; retângulo e triângulo encostados a 500 mm não.
- [ ] Correr; esperado: falha (módulo em falta). Implementar; correr; passa.

### Tarefa 3: Sobreposição pela forma nos totais

**Ficheiros:** modificar `src/core/ledproject.ts`; testar `tests/ledproject.test.ts`.

- [ ] Testes (falham primeiro): ecrã com dois triângulos complementares (500 × 500) → `overlaps` vazio, `areaM2 0.25`, `widthMm 500`, `heightMm 500`, `resX/resY` iguais à caixa; ecrã com um retângulo e um triângulo sobrepostos → um par; um projeto da fase 1 (4 × 2 MG10) continua com os mesmos totais.
- [ ] `screenTotals`: o par candidato passa primeiro por `boxesOverlap` e, se ambas as peças forem retangulares, fica assim; se alguma não for, confirma com `polygonsOverlap(piecePolygon(...))`.
- [ ] Correr `tests/ledproject.test.ts` e `tests/ledshape.test.ts`; passa.

### Tarefa 4: Polígonos em píxeis no canvas

**Ficheiros:** modificar `src/core/ledprojectcanvas.ts`; testar `tests/ledprojectcanvas.test.ts`.

**Interfaces:** `CanvasLayout.screens[].pieces[]` ganha `poly: Pt[]` (vértices em px do ecrã, origem em cima à esquerda). Os campos existentes não mudam.

- [ ] Teste (falha primeiro): triângulo MG12 (500 × 500, res 192) em `(0,0)` → `rect { x 0, y 0, w 192, h 192 }` e `poly` com os vértices `(0,192),(192,192),(0,0)` (ângulo recto em baixo à esquerda).
- [ ] Implementar: cada vértice mm → px com os fatores `res/caixa` da peça e `y = resY − …`.
- [ ] Correr; passa.

### Tarefa 5: Interface

**Ficheiros:** modificar `src/app/ledProjectTab.ts`, `src/app/style.css` (se preciso); testar por captura (tarefa 6).

- [ ] Desenho em mm: cada peça é um `polygon` SVG a partir de `piecePolygon`; todas as espécies ficam colocáveis (tira o "fase 2" e o bloqueio de `kind`).
- [ ] Orientação da próxima peça: estado `nextRot` e `nextMirror` na secção "Cabinet a colocar", com botões "Rodar 90°" e "Espelhar" e o texto da orientação atual; as peças novas nascem com esses valores. Os botões da barra do centro continuam a atuar sobre a peça selecionada.
- [ ] Encaixe de peças não retangulares: continua pela caixa (cantos), o que cobre meios quadrados complementares.
- [ ] Vista "Canvas (px)" desenha o `poly` de cada peça.
- [ ] Formulário do cabinet genérico: seletor "Forma" (rectângulo, triângulo, quarto de círculo, tira); sem validação nova (um quarto com w ≠ h é um quarto de elipse).
- [ ] `npm run typecheck:app` no Windows; esperado: sem erros.

### Tarefa 6: Verificação e entrega

- [ ] `npm run typecheck`, `npm run typecheck:app`, `npm test`, `npm run build` no Windows; esperado: tudo passa.
- [ ] Captura automática (`.tools/ledshot.cjs` estendido, ou novo): colocar 2 triângulos MG12 complementares, um MG13 (quarto de círculo) e uma tira MG11; confirmar sem avisos de sobreposição para os complementares, totais corretos e o desenho de cada forma; abrir projeto antigo da fase 1.
- [ ] Sincronizar para o PC, atualizar a spec (estado) e o doc do Project; **parar** e mostrar ao utilizador (sem commit sem ele pedir).

---

## Autoverificação

- **Cobertura:** triângulo, quarto de círculo, tira; rotação 90° e espelho; encaixe; sobreposição pela forma; desenho em mm e px. Fora: rotação de 45° (decisão), sinal/power (fase 3).
- **Tipos:** `Pt`, `piecePolygon`, `polygonsOverlap`, `localPolygon` definidos na tarefa 2 e usados nas tarefas 3, 4 e 5 com os mesmos nomes.
- **Proporção:** 6 tarefas, sem corpos de função, só assinaturas, fórmulas e testes.
