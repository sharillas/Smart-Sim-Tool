# Smart Sim Tool — Especificação e arquitetura

Versão 1.0.5 · 2026-11-20

## 1. O que é

Ferramenta de desktop para planear instalações de vídeo em 3D antes de ir para obra:

- **Projection mapping** — fachadas, objetos e superfícies com vários projetores, blend e stacking.
- **Paredes LED** — planas ou curvas, com resolução, peso, consumos, dados e distâncias de visão.
- **Projeção imersiva** — salas 360°, paredes curvas e cúpulas.
- **Ecrãs clássicos** — telas frontais e de retroprojeção.

O resultado de um projeto é um **desenho técnico em PDF com características CAD** (planta, alçado, corte, cotas, legenda e mapas de equipamento) gerado a partir da mesma cena 3D, com base numa **base de dados de equipamento** com fontes identificadas.

Parte da experiência do MapSim (v0.19.1, Daniel Nunes), mas é código novo, com uma arquitetura pensada para os quatro módulos desde o início.

## 2. Plataforma

| Decisão | Escolha | Porquê |
|---|---|---|
| Linguagem | TypeScript | Um só código para cálculo, 3D e PDF |
| 3D | Three.js (WebGL) | Maduro, corre igual em Windows e Mac |
| PDF | pdf-lib (vetorial) | Linhas e texto vetoriais, sem rasterizar; corre sem servidor |
| Shell | Electron + electron-builder | Instalador NSIS para Windows agora, DMG para Mac depois, sem mudar código |
| Empacotamento | esbuild → um único `dist/SmartSim.html` | Abre com duplo clique num browser, e é o que o Electron carrega |

Windows é o alvo de agora. Nada no código depende do sistema operativo; o Mac fica a um `npm run dist:mac` de distância (precisa de ser compilado num Mac).

## 3. Arquitetura

```
src/
  core/          Núcleo de cálculo. TypeScript puro, sem dependências, testado.
    math.ts        Vetores, rotações (ordem YXZ), apontar
    model.ts       Modelo do projeto (.ssim.json) e projeto de demonstração
    db.ts          Tipos da base de dados e catálogo de consulta
    surface.ts     Superfícies: plano, cilindro, cúpula — parametrização e interseção de raios
    optics.ts      Throw ratio, lens shift, raios do raster, iluminância
    coverage.ts    Análise por projetor, mapa de luz por superfície, auto-lente, apontar
    led.ts         Paredes LED: geometria curva, resolução, peso, consumos, dados
    wiring.ts      Cablagem LED: cadeias de sinal por porta, circuitos de corrente, validação da controladora
    diagram.ts     Diagrama de sinal: portas, ligações, geometria, geração a partir da cena
    report.ts      Análise do projeto inteiro, totais elétricos, lista de material
    drawing.ts     Vistas ortográficas como primitivas 2D (linhas, cotas, texto)
  pdf/
    sheet.ts       Folhas A3: esquadria, legenda/carimbo, vistas, cotas, mapas
    extra.ts       Folhas de diagrama de sinal e de power
    ledsheets.ts   Folhas do LED Project (canvas com cotas, pixel map, sinal, corrente)
    scenepdf.ts    Desenha uma cena de core/ledview no PDF (tema claro)
  app/
    main.ts        Estado, painéis, ficheiros, anular/refazer
    viewport.ts    Cena Three.js, seleção, gizmo, mapas de cobertura/lux
    wiringTab.ts   Cablagem dos ledwalls do 3D (dentro do separador LED Project)
    ledProjectTab.ts  Separador "LED Project": ecrãs 2D, cabinets, totais, sinal e power ao vivo
    diagramTab.ts  Aba "Diagrama"
electron/main.cjs  Janela nativa
data/
  equipment.json   Base de dados (gerada)
  led.json         Painéis LED (editado à mão, com fontes)
  av.json          Controladoras LED e equipamento AV com portas (editado à mão, com fontes)
tests/             Testes do núcleo (node:test)
```

Regra de dependências: `app → pdf → core`. O `core` não conhece o ecrã, o Three.js nem o PDF, por isso os mesmos números aparecem no 3D, no painel de resultados e no desenho, e podem ser testados sem abrir a app.

### Sistema de eixos

Metros, mão direita, **Y para cima**, origem no pavimento. As superfícies olham para **+Z** (o público e os projetores ficam em +Z). Rotações em graus: yaw (Y), pitch (X), roll (Z), aplicadas na ordem YXZ — a mesma do Three.js. O eixo ótico do projetor é o −Z local.

## 4. Modelo de dados do projeto

Ficheiro `.ssim.json`:

```jsonc
{
  "format": "smartsim", "version": 1,
  "meta": { "name", "client", "venue", "author", "date", "revision", "notes" },
  "settings": { "mainsVoltage": 230, "ambientLux": 5 },
  "items": [
    { "type": "surface", "shape": "plane|cylinder|dome", "width", "height", "radius", "arcDeg",
      "convex", "twoSided", "gain", "pos": [x,y,z], "rot": [yaw,pitch,roll] },
    { "type": "projector", "model", "lens", "zoom": 0..1, "shiftV": %, "shiftH": %, "color", "on", "pos", "rot" },
    { "type": "ledwall", "panel", "cols", "rows", "curveDeg", "brightnessPct", "pos", "rot",
      "wiring": { "processor", "fps", "bitDepth",
                  "dataMode": "auto|manual", "dataStart": "bl|br|tl|tr", "dataDir": "v|h", "data": [[tile, …], …],
                  "circuitA", "powerMode", "powerStart", "powerDir", "power": [[tile, …], …] } }
  ],
  "diagram": {
    "nodes": [ { "id", "kind": "device|ledwall|projector|custom", "device", "ref", "label", "x", "y", "ports" } ],
    "links": [ { "id", "from": { "node", "port", "index" }, "to": { "node", "port", "index" }, "label" } ]
  }
}
```

O ficheiro guarda só as decisões do utilizador. Tudo o que é calculado (lux, cobertura, consumos) é recalculado ao abrir, para nunca ficar desatualizado em relação à base de dados.

## 5. Base de dados de equipamento

`data/equipment.json`, esquema 2:

- **projectors** — id, marca, modelo, série, resolução, lúmenes, corpo (m), peso, consumo (máx./típico/standby), família de lentes, coluna de throw ratio, fontes.
- **lenses** — id, marca, modelo, tipo, família, throw ratio `[wide, tele]` por coluna (o mesmo vidro dá TR diferente em chips diferentes), gama de lens shift, lúmenes efetivos por projetor quando a lente reduz o fluxo, fontes.
- **led** — id, marca, modelo, série, interior/exterior, pitch, painel (mm), resolução, peso, nits, consumo máx./médio, refresh, IP, curvatura por junta, máximo suspenso, transparência, **estado dos dados**, nota, fontes.
- **devices** — id, marca, modelo, categoria, **grupos de portas** (etiqueta, entrada/saída, tipo de sinal, quantidade), consumo, estado dos dados, nota, fontes. As controladoras LED têm ainda `led`: portas Ethernet e óticas, píxeis máximos, píxeis por porta a 8 e a 10 bit, largura e altura máximas.
- **sources** — título e URL de cada fonte.
- **conventions.shiftUnit** — como cada fabricante exprime o lens shift.

### Conteúdo atual

| Tipo | Quantidade | Origem |
|---|---|---|
| Projetores | 45 — Barco (19), Epson (10), Sony (8), Panasonic (5), Christie (3) | db.json do MapSim, specs oficiais; `data/projectors-extra.json` (Sony VPL-F/P e, desde a 1.1.0, Barco UDM-4K22, F80, FLM, RLM-W14 e HDX-W14) |
| Lentes | 62 — Barco (15), Sony (17), Panasonic (12), Epson (9), Christie (9) | idem |
| Painéis LED | 11 — Traulux (4), Unilumin (3), Prolights (2), Fabulux (2) | pesquisa própria, `data/led.json` |
| Controladoras LED | 3 — NovaStar MCTRL4K, MCTRL R5, MX40 Pro | fichas NovaStar, `data/av.json` |
| Equipamento AV | 10 — Barco E2 Gen 2 e Encore3, Blackmagic Studio Camera 4K Pro G2 e 6K Pro, ATEM 1 M/E Constellation HD, e 5 genéricos | `data/av.json` |

### Estado dos dados LED

Cada painel traz um campo `verified`, e a app avisa quando não é `fabricante`:

- `fabricante` — ficha do fabricante (Prolights OmegaPix 26BE e 39T; Traulux T-Rent 2.6 Reto e Canto VR).
- `secundario` — ficha de rental ou diretório (Unilumin UpadIV via 4Wall; Fabulux via LED Wall Central).
- `parcial` — alguns valores estimados (Traulux T-Rent 3.9: profundidade e consumo médio; Traulux T-Rent 2.6 Flex: peso, consumo, brilho e profundidade copiados do Reto).

O **T-Rent 2.6 Canto (VR)** é um cabinet curvo de 250×500 mm. A app trata-o como um painel plano de 250 mm; a geometria exata do arco não está publicada. Para um canto, usa-se uma parede de 1 coluna entre duas paredes retas.

### Capacidade das controladoras

| Controladora | Portas Ethernet | Óticas | Píxeis máx. | Por porta, 8 bit | Por porta, 10 bit |
|---|---|---|---|---|---|
| NovaStar MCTRL4K | 16 | 4 | 8,8 MP | 650 000 | 320 000 |
| NovaStar MCTRL R5 | 8 | 2 | 4,14 MP | 650 000 | 325 000 |
| NovaStar MX40 Pro | 20 | 4 | 8,8 MP | 650 000 | 325 000 |

A ficha V1.1.0 da MX40 Pro refere até 9 MP; usa-se 8,8 MP. Com receiving cards A10s Pro, a MX40 Pro carrega 480 000 px por porta a 10 bit.

O E2 Gen 2 e o Encore3 são modulares: a base de dados traz a configuração máxima (E2 Gen 2) e a standard (Encore3, que a Barco ainda marca como preliminar). A configuração real depende das cartas instaladas.

### Convenção de lens shift (a validar)

| Fabricante | Unidade assumida |
|---|---|
| Barco, Christie | 100 % = **meia** imagem |
| Panasonic, Epson, Sony | 100 % = imagem **inteira** |

Esta convenção vem da prática dos fabricantes mas não foi confrontada lente a lente com as calculadoras oficiais. É o primeiro ponto a validar antes de usar valores de shift em obra.

### Atualizar a base de dados

`npm run db -- caminho/para/db.json` junta a db.json do MapSim com `data/projectors-extra.json`, `data/led.json` e `data/av.json`. Sem caminho (`npm run db`), usa o `equipment.json` atual como base e junta só o que mudou nesses ficheiros. Para acrescentar painéis ou equipamento, edita-se o ficheiro respetivo (com fonte) e volta-se a correr.

`projectors-extra.json` tem ainda `lensPatches` e `projectorPatches`: acrescentam campos a entradas da base (colunas de throw ratio e shift por projetor nas lentes; frame e chassis nos projetores) sem as substituir.

### Lentes compatíveis, frame e chassis (1.1.0)

- **Compatibilidade:** `Catalog.lensesFor(p)` devolve as lentes da mesma `family` com `tr[p.trCol]`. Uma lente só tem throw ratio numa coluna se o fabricante a der como compatível com esse projetor; é isso que filtra as listas. Colunas Barco: `bw`, `b4k` (UDX e UDM), `bhdx` (HDX), `bflmhd`, `bflmsx` (FLM HD e SXGA+), `brlm` (RLM-W14), `bf80` e `bf80x` (F80 de 2560×1600 e de 2716×1600, família `barcof`, lentes GLD).
- **Frame de rigging:** `DbProjector.frame` (nome, n.º de artigo, medidas por fora, peso, `integrated`) e `ProjectorItem.frame` (ausente = ligado). `frameOf` e `projectorKg` em `core/db.ts` dão o frame em uso e o peso a pendurar; daí saem o peso do projetor, a carga da truss e do rig, a linha «Frame de rigging» no material e o contorno no desenho. O FLM tem o frame integrado (peso já incluído).
- **Chassis:** `DbProjector.chassis` escolhe a forma em `app/projectorModel.ts` (UDX, UDM, F80, FLM, RLM, HDX); sem valor usa-se o modelo genérico. Formas às medidas oficiais, não CAD exato.
- **Por confirmar:** F80-4K7 e 4K9 (chip nativo e consumo), FLM (valor ANSI do HD20 e consumo), lens shift da TLD+ 1.2 fixa; lentes FLD/FLD+/FLDX no F80 (com adaptador) e os frames do RLM-W14 e do HDX ainda não estão na base de dados.

### Truss Prolyte: peças, encaixe e estruturas (1.2.0)

- **Peças** (`core/trussparts.ts`): séries 30V (X30V, H30V; 290 mm por fora, cantos de 0,5 m, passo de 0,25 m) e 40V (H40V; 390 mm, cantos de 0,6 m, passo de 0,5 m). Catálogo: C003 (2 vias 90°), C012 (3 vias), C016 (cruz), C017 (T), C020 (T com descida), BOX-30V / BOX-40V com attachments, BASE 30V / 40V. A X40V não existe no catálogo Prolyte. Pesos de fichas e revendedores; os marcados `est` são estimados.
- **Portas:** cada peça expõe portas (ponto + direção de saída) em coordenadas do mundo (`piecePorts`). `portSnap` devolve a translação que encaixa uma porta noutra da mesma série, virada ao contrário, a menos de 15 cm; `findJoints` conta as juntas (portas a ≤ 5 mm); `attachAt` cria um troço ou uma parte já encaixados numa porta.
- **Itens:** `TrussPartItem { type: 'trusspart', part }` e `StructureItem { type: 'structure', kind: 'box4' | 'goalpost', model, width, depth, height, corner: 'box' | 'fixed', base }`. A truss vertical é a `TrussItem` com roll de 90°.
- **Estruturas** (`core/structure.ts`): `structurePieces` gera troços e partes com ids estáveis (`<id>:viga-f`, `:perna-1`, `:canto-1`, `:base-1`…); `structureDims` ajusta as medidas pedidas (por fora) aos comprimentos de catálogo; `explodeStructure` converte em peças soltas; `allPieces` / `allTrusses` juntam as soltas e as das estruturas, e é sobre elas que trabalham a análise, o desenho, o rig das paredes LED e o ajuste automático.
- **Análise** (`core/report.ts`): `Analysis.trussParts`, `Analysis.structures` (peso próprio, carga pendurada, total e estimativa por perna: cada viga reparte o peso próprio a meias e os projetores pela posição) e `Analysis.trusses` com as vigas e pernas das estruturas. Cada projetor conta numa só viga. Material: partes, attachments e ligações — junta normal 4 × CCS6-600 + 8 × CCS6-603 + 8 × CCS6-605; junta com base ou box corner 4 cavilhas + 4 freios; também entre segmentos do mesmo troço.
- **Limites:** sem cálculo estrutural, estabilidade ou lastro; a carga por perna é uma repartição simples. Sem vigas intermédias na estrutura (acrescentam-se depois de converter). Sem torres com motor, dobradiças nem cantos Global Truss.


### Controladoras LED: sinal de entrada e divisão (1.3.0)

- `led.inputs` em cada controladora: entradas da ficha a 60 Hz (resolução standard máxima por conector e, quando existe, o lado máximo com resoluções personalizadas). Fontes: fichas NovaStar (MCTRL4K, MX40 Pro), Brompton (SX40, S8, S4, M2) e Colorlight (X20, X16E).
- `wiring.controllers` (n.º pedido, 0 = automático) e `wiring.input` (conector, ou `std4k` / `stdhd` para o limite da fonte). `analyzeWiring` divide a parede em fatias de colunas seguidas (só em encaminhamento automático e sem backup nas portas livres): o menor número em que cada fatia cabe nos píxeis, largura e altura da entrada e nas portas da unidade. Acima de 60 Hz os píxeis da entrada reduzem na proporção 60/fps.
- `WiringResult.units`: por controladora, portas, tiles e o recorte (x, y, w, h) na imagem da parede. Uma entrada por controladora; o mosaico de duas DVI numa MCTRL4K não está modelado.

## 6. Cálculo

**Throw.** Largura da imagem = distância axial ÷ TR. O TR interpola entre wide e tele com o zoom.

**Lens shift.** Desloca a imagem no plano-imagem sem inclinar o projetor (sem keystone).

**Iluminância.** Fluxo uniforme no plano-imagem:

`E = Φ / (A₁ · z²) · cos(incidência) / cos(ângulo ao eixo)`

com `Φ` em lúmenes, `A₁` a área da imagem a 1 m e `z` a profundidade axial. Numa tela perpendicular dá `Φ / área`; em superfícies inclinadas ou curvas dá a queda real ponto a ponto. Os testes confirmam que a soma do mapa devolve os lúmenes do projetor (conservação do fluxo, erro < 1 %).

**Luminância.** `L = E · ganho / π` (tela difusa).

**Pixel na superfície.** Distância entre raios vizinhos do raster ÷ píxeis entre eles — dá mínimo, máximo e média em mm.

**Mapa de luz.** Para cada célula da superfície somam-se os projetores ligados que a veem de frente e dentro do raster. Daí saem cobertura, sobreposição (zona de blend/stack), lux médio e máximo.

**LED.** Largura, corda (se curva), resolução, píxeis, peso, consumo máximo e médio (escalado com o brilho), corrente, circuitos de 16 A a 80 %, portas de 1 Gb a 650 000 px, distância mínima (1 m por mm de pitch) e distância a que o pixel deixa de se ver (1 minuto de arco).

**Elétrica.** Potência total, corrente à tensão definida, corrente por fase em trifásico equilibrado, BTU/h.

**Cablagem LED — sinal.** Os tiles numeram-se por linha × colunas + coluna, com a linha 0 em baixo, vistos de frente. Cada cadeia é uma porta da controladora. Em automático, a cadeia arranca num canto e leva colunas (ou linhas) inteiras em serpentina enquanto couberem na capacidade da porta; uma linha maior que a capacidade é partida. A capacidade por porta vem da controladora, passa a metade com fonte de 10 bit e reduz na proporção de 60 ÷ fps acima de 60 Hz. Em manual, cada cadeia é a lista de tiles pela ordem do cabo. Validações: píxeis por porta, portas usadas contra as disponíveis, píxeis totais, largura e altura máximas, tiles sem sinal e saltos entre tiles não vizinhos. O número de controladoras é o maior entre portas ÷ portas por unidade e píxeis ÷ píxeis por unidade.

**Cablagem LED — corrente.** Mesma lógica, com a capacidade do circuito = tensão × disjuntor × 80 % e o consumo máximo de catálogo por tile.

**Fase 4c (2026-12).** Os ledwalls da cena 3D deixam de ter cablagem: sinal e corrente vivem só no LED Project (`ledsignal.ts`) e no Diagrama, que o reflete. O PDF traz uma folha de sinal com todos os ecrãs do LED Project (e as controladoras por source) e uma folha de corrente com todos os ecrãs e, por quadro elétrico, as saídas Socapex com o polvo de 6 canais, CE e Schuko (`pdf/ledsheets.ts`, `combineScenes` em `core/ledview.ts`), mais a folha «Diagrama de power». Quadros trifásicos de 125/63/32/16 A com as saídas do stock; cada Socapex tem o polvo de 6 canais (L1-CH1 … L3-CH6, 2 por fase), ver `core/power.ts`.

**Diagrama de sinal.** Cada nó tem grupos de portas; o ecrã mostra as portas em uso mais a próxima livre de cada grupo, para um E2 com 40 entradas não ocupar o ecrã inteiro. Uma ligação vai de uma saída a uma entrada; tipos de sinal diferentes ficam a tracejado (precisa de conversor). As paredes LED aparecem com uma entrada por porta da cablagem e os projetores com entradas genéricas. "Gerar a partir da cena" cria fonte → controladoras → paredes e fonte → projetores.

### Limites conhecidos

- Sem oclusão entre objetos: um projetor "atravessa" um ledwall à frente da tela.
- Lux e nits teóricos: sem perdas de blend, warp, envelhecimento da fonte de luz ou uniformidade da lente.
- Distância medida a partir do ponto nodal ideal; as fórmulas de offset por lente do MapSim (campo `formula`) estão na base de dados mas ainda não são usadas.
- Consumo LED em função do brilho é uma aproximação linear.
- Paredes LED com um só tipo de painel: ainda não se misturam Reto, Flex e Canto na mesma parede.
- Cablagem: sem redundância (backup), sem portas óticas e sem comprimentos de cabo.
- Diagrama: os projetores têm entradas genéricas (HDMI, SDI, DisplayPort), porque a base de dados de projetores ainda não tem conectores.

## 7. PDF técnico

A3 paisagem, vetorial, escala normalizada escolhida automaticamente (1:10 … 1:2000) e igual nas três vistas.

**Folha 1 — Implantação**
- Esquadria com margem de encadernação, grelha de referência alfanumérica e marcas de centragem.
- Três vistas alinhadas: planta, alçado frontal, corte lateral — cada uma com número, título, escala e barra de escala.
- Camadas com espessuras distintas: superfície, parede LED (com grelha de painéis), projetor, feixe, contorno da imagem, eixo ótico (traço-ponto), pavimento.
- Cotas com linhas de chamada e traços a 45°: distância de projeção, altura da lente, dimensões de telas e paredes.
- Legenda de traços, cor de cada projetor, resumo elétrico e notas.
- Carimbo: projeto, cliente, local, título, n.º do desenho, escala, formato, data, autor, revisão, folha.

**Folha de cablagem LED — sinal e corrente** (1.3.0: todas as paredes na mesma folha)
- Por parede, duas vistas de frente da grelha de tiles: sinal (uma cor por porta) e corrente (uma cor por circuito), com início, fim e numeração de colunas e linhas.
- Uma parede: folha inteira, com tabela de portas (controladora, tiles, píxeis, carga) e de circuitos (tiles, W, A, carga), resumo e avisos. Várias: uma faixa por parede; acima de quatro, mais folhas (quatro por folha).
- Com o sinal dividido por várias controladoras, a zona de cada uma vem a tracejado com o recorte de imagem, e as portas numeram-se dentro de cada unidade.

**Folha «Sinal — das fontes às controladoras LED»** (1.3.0)
- Uma linha por controladora principal: saída da fonte (resolução, frame rate, recorte X/Y), ligação escolhida, controladora com a ocupação da entrada em MP, portas usadas e miniatura da parede com a zona alimentada.

**Folhas de montagem por parede** (opcionais desde a 1.3.0: `settings.pdfAssembly`)

**Folha de estrados** (1.3.0, se houver palcos)
- Planta e alçado à mesma escala: cada deck na cor do seu tamanho (`deckColor` em `core/stagedex.ts`), módulos de escada, pernas, guarda-corpos e altura do tampo.
- Lista de peças (decks por tipo, módulos de escada, pernas por medida, EasyRail) e tabela dos palcos (medidas, altura, área, pernas, escada, peso, carga útil).
- Escadas (`StageItem.stair`, `stairLayout`): degraus de 20 em 20 cm a contar do chão; em módulos (1 m × 20 cm, empilhados: 1 no degrau de baixo, 2 no seguinte…) ou em estrados sobre pernas; largura em passos do módulo ou do deck e desvio ao longo do lado. Peso do módulo estimado (6 kg).

**Cotas da folha 1** (1.3.0): as cotas horizontais e verticais vão para faixas por fora do conjunto, cada uma na primeira faixa onde o texto não toca noutro; os nomes dos objetos desviam-se de textos já colocados.

**Folha de estruturas truss** (1.3.0, se houver truss)
- Planta e alçado à mesma escala, com cada peça na cor do seu tipo (`segmentColor`, `partColor` em `core/truss.ts`, as mesmas do 3D) e as pernas numeradas.
- Lista de peças (cor, código, quantidade, peso), ligações, e por estrutura: medidas reais, altura livre, peso próprio, carga e estimativa por perna. Sem cálculo estrutural.

**Folhas do LED Project** (fases 4c e 4d; só com ecrãs LED, antes das folhas de estruturas)
- **Pixel map** do projeto: todos os ecrãs lado a lado no canvas, cada cabinet pintado pela porta com `porta·posição`, réguas em px, caixa tracejada e uma borda por região de sinal (`Source A · Controladora #n · W × H px` (borda e etiqueta na cor da source, acima das réguas)). **Canvas** com cotas em px (cada ecrã e o conjunto). Regiões de sinal (`core/ledregions.ts`): bandas de cabinets inteiros, iguais, até 4096 × 2160 px (fonte omissa `std4k`, configurável por ecrã); portas à capacidade máxima e carga reequilibrada; sentido automático (vertical de baixo para cima, horizontal só se gastar menos portas); backup nas portas livres de cada controladora. **Grupos de sinal** (fase 4f, `core/ledgroup.ts`): ecrãs consecutivos (mesmo com espaços No Content entre eles: o sinal cobre o canvas inteiro), com a mesma cablagem de sinal automática e o mesmo passo, cortam o sinal em conjunto (ecrã virtual com peças `k~id`); cada ecrã recebe as suas portas e a sua parte de cada região (`units[].x y w h` locais, `gx gy gw gh` da região inteira, `group {size, ox, base}`); cada controladora conta uma vez no material e a numeração é contínua. `LedScreen.gapMm` dá o espaço antes do ecrã (mm → px ao passo). **Canvas para criativos** (`creativeScene`): blocos por ecrã com `W × H px`, cotas encadeadas, total e altura; «com offsets» (blocos No Content) e «formato final».
- Por ecrã, **sinal** (cabinets com `P1·05`, setas, entrada `P1 in`, backup a tracejado rosa com `B·P1 in`, tabela de portas com a coluna de backup, caixas das controladoras com as portas pintadas, reservas) e **corrente** (cabinets `C7·01`, percurso e etiqueta `C7 · L1` na cor da fase, tabela de circuitos com a saída do quadro). O desenho vem de `core/ledview.ts` (o mesmo da app, em tema claro).

**Folha de diagrama de sinal** (sempre que haja ecrãs LED; se o separador Diagrama nunca foi gerado, gera-se a partir do LED Project)
- Nós, portas e ligações com cor por tipo de sinal, e legenda.

**Folha de projeção** (1.6.0, uma por superfície com projetores ligados; depois da folha de estruturas truss)
- Superfície à maior escala normalizada, contorno e nome de cada projetor, zonas por cobrir a vermelho, overlaps hachurados com cota em metros e píxeis, cotas da superfície e tabela dos projetores.

**Folhas seguintes — Mapas** (paginação automática)
- Mapa de projetores, mapa de paredes LED, superfícies, lista de material, quadro elétrico, avisos.

## 8. Roadmap

### Fase 1 — Fundação (entregue na v0.1)
Núcleo de cálculo testado · base de dados · protótipo 3D · PDF A3 · shell Electron.

### Fase 2 — Projeção a sério
- Importar modelos 3D (glTF/OBJ/FBX) como superfície de mapping, com oclusão e sombras.
- Truss e estruturas; arrays de projetores com ajuste automático (como no MapSim).
- Warp/keystone com perda de raster; curvas de blend; stacking.
- Fórmulas de distância por lente (offset do ponto nodal).
- Projeção real da imagem na cena (textura/vídeo) e timeline.
- **Entregue na v0.4:** modo Luz (test pattern de cada projetor projetado na cena, com sombras, warp e blend geométrico), cone e feixe de luz, warp/keystone com keystone automático e resolução útil, test patterns exportáveis com overlap e rampa de blend, importação OBJ (BVH, oclusão, cobertura por amostras), projetor desenhado em 3D e Sony VPL-F / VPL-P com lentes VPLL.
- **Seguinte:** orientação do conteúdo (retrato ±90° e invertido, automática pelo roll) em test patterns, grelhas, overlaps, blend e medidas; grelha de alinhamento no modo Luz, cotas de overlap (px e m) por par de projetores, régua com snap e medir ponto (píxel de cada projetor), monitor GPU/CPU/RAM/FPS, janela de Definições, recuperação da perda de contexto WebGL e registo de falhas em smartsim.log.

### Fase 3 — LED a sério
- **Entregue na v0.2:** cablagem de sinal e de corrente por tile (automática e manual), controladoras NovaStar com validação de capacidade, folha de cablagem no PDF.
- **Entregue na v0.3:** cablagem desenhada com o rato (porta a porta, como no SmartLCT); controladoras necessárias contadas até à última porta usada.
- **Pixel map / test pattern LED (fase 1):** imagem à resolução real da parede (`core/ledpattern.ts` + `app/ledPattern.ts`), guardada com a parede (`LedWallItem.pattern`) e mostrada na vista 3D. Padrões: xadrez por painel (2 a 4 cores, 1/2/4 quadrados por painel), barras de cor, degraus de cinzento, rampa contínua e cor sólida (píxeis mortos). Pintura por porta de dados ou circuito, etiquetas «coluna, linha» (a contar de cima, como no media server) ou «P porta·n.º», percurso do cabo, guias (grelha de painéis, contorno, centro, diagonais, círculo central e dos cantos), nome e resolução ao centro e ficha no fundo. Exporta PNG por parede ou ZIP; acima de 16 384 px por lado é reduzido.
- **Sinais dinâmicos (fase 2):** varrimentos horizontal, vertical, ambos, radar (roda a partir do centro, das 12 h no sentido dos ponteiros) e círculo (anel a abrir do centro), com largura, cor e período; rotação de hue; relógio HH:MM:SS:FF e n.º de frame ao frame rate da cablagem. O tempo é o relógio do sistema (`Date.now()`), por isso todas as saídas e paredes ficam em fase e um atraso de processador vê-se como um salto do varrimento. `LedAnimator` desenha a imagem estática uma vez e por cima, a cada frame, o hue, o varrimento e o relógio; anima na pré-visualização, na vista 3D (textura a 30 fps) e na **saída em ecrã inteiro** (`app/ledOutput.ts`): janela píxel a píxel a partir do canto superior esquerdo, que na app instalada abre sem moldura e em ecrã inteiro no monitor escolhido (`ss:displays`, `setWindowOpenHandler` para `ssout-…`); A alterna 1:1 / ajustar. **Gravar vídeo** grava um ciclo completo em tempo real com o MediaRecorder (MP4 H.264 no Electron, WebM onde não houver), até 3840 px.
- **Canvas LED (fase 3):** todas as paredes num só raster (`core/ledcanvas.ts`, `app/ledCanvas.ts`). Layout automático pela posição na sala — paredes com centros a menos de meia altura formam uma linha, as linhas vão de cima para baixo e as paredes da esquerda para a direita, encostadas (+ espaço opcional) — ou manual, com X/Y escritos ou arrastados na pré-visualização (encaixam nas arestas a 14 px de ecrã). Paredes podem ficar de fora; tamanho fixo (HD/4K/8K) quando maior do que o que as paredes ocupam; aviso de sobreposições. `CanvasAnimator` compõe o pixel map de cada parede (com os seus sinais) e aplica por cima um sinal do canvas inteiro (varrimento recortado às áreas com LED, hue, relógio). PNG, saída em ecrã inteiro e vídeo como numa parede. **XML do Resolume:** preset de Advanced Output (Arena 7) com a composição e uma saída virtual do tamanho do canvas e uma slice por parede, entrada = saída (rects, Bezier 4×4 e homografia). Guardado no projeto em `ledCanvas`.
- **A seguir:** saída NDI (precisa do SDK nativo da NDI no Electron) e slices divididas por saídas físicas do media server.
- Editor de painéis: formas livres, e Reto + Flex + Canto na mesma parede.
- Redundância, portas óticas, comprimentos de cabo, vista de trás no PDF.
- Mais controladoras (Brompton, Colorlight, restantes NovaStar).
- Estrutura: fly bars, ground stack, cargas por ponto de suspensão.

### Bloco A — produtividade (a partir da comparação com outras ferramentas)

- `core/optics.ts`:
  - `clampShift` tranca o shift a `shiftRange` da lente (lente sem shift → 0 %).
  - `shiftComboHigh` avisa quando |V|/Vmáx + |H|/Hmáx > 1. É uma aproximação conservadora; a envolvente real é a do fabricante.
- `core/led.ts` `ledSpacing`:
  - calcula a base ao chão e a distância à parede mais próxima à direita e por cima;
  - só compara paredes com a mesma orientação (yaw ±1°, sem pitch/roll) e a menos de 1 m de profundidade;
  - um valor negativo significa paredes sobrepostas.
- `core/ledexport.ts` `controllerCsv`: uma linha por painel pela ordem do cabo, com portas numeradas por unidade, X/Y/L/A em píxeis e painéis sem cabo no fim. Usa `;` e BOM, para o Excel PT.
- `core/sceneexport.ts`:
  - `sceneObj`: OBJ em metros, Y para cima, +Z para a plateia. Tem UV 0..1 por objeto; as paredes LED têm um quadrado por coluna, a seguir a curva.
  - `projectorsCsv`: posição, rotação, ótica, alvo, imagem, lux e pixel de cada projetor.
- **Gravação automática:** escreve 1,5 s depois de cada alteração e ao fechar.
  - No Electron vai para `userData/autosave.ssim.json` (escreve num `.tmp` e depois troca o nome); no browser vai para `localStorage`.
  - Ao arrancar, recupera o projeto se a opção estiver ligada.
- **Elementos:**
  - `hidden` esconde o objeto na vista 3D, sem mudar os cálculos;
  - `locked` impede de o mover com o gizmo e com as setas.
- **3D noutro ecrã:** `app/viewOutput.ts` espelha o canvas do viewport (`preserveDrawingBuffer`) numa janela `ssout-view3d`, que abre em ecrã inteiro no monitor externo.

### Bloco B — LED de produção

- **Controladoras:** Brompton Tessera SX40, S8, S4 e M2, e Colorlight X20 e X16E.
  - Capacidade por porta de 1G: 525 000 px nas Brompton e 650 000 px nas Colorlight.
  - O SX40 conta 4 XD × 10 portas.
  - `verified: 'secundario'` gera um aviso na cablagem.
- **Backup** (`LedWiring.backup`):
  - `'ports'`: a porta de backup da cadeia i é a (n.º de portas principais + i) e entra no cálculo das unidades.
  - `'processor'`: as mesmas portas numa controladora espelho; `backup.processors` entra na lista de material.
  - O cabo liga ao último painel da cadeia (anel), como no NovaLCT e no Tessera.
- **`core/power.ts`:**
  - **Quadros:** tipos `b16`, `b32`, `b63`, `b125` e `b400`, com as saídas editáveis.
  - **Saídas:** Socapex = 6 vias; CEE 16 A e Schuko = 1 via. As fases rodam L1 → L2 → L3 pelas vias.
  - **`powerPlan`:**
    1. aplica primeiro as escolhas à mão (`pins`: «parede:circuito» → via, ou '' para nenhuma);
    2. depois liga cada circuito à via livre que deixa a fase menos carregada, preferindo quadros abaixo de 95 % (`PHASE_LIMIT`, 5 % de folga);
    3. avisa quando uma fase passa de 95 % ou quando há circuitos sem saída.
- **PDF (`pdf/assembly.ts`):**
  - folhas de montagem por parede (sinal e corrente);
  - folha dos quadros;
  - a folha de cablagem ganha as colunas de backup e de saída · fase.
- **NDI (`electron/ndi.cjs`):**
  - **Runtime:** carrega o `Processing.NDI.Lib.x64.dll` (procura em `NDI_RUNTIME_DIR_V6`/`V5` ou em `Program Files\NDI`) com o koffi 3.3.6.
  - **Envio:** `NDIlib_send_create` com `clock_video = false` e `NDIlib_send_send_video_v2` em RGBA progressivo.
  - **Ritmo:** a página envia os frames por IPC, um de cada vez; 30 fps quando animado e 2 fps quando estático, até 3840 px.
  - **Empacotamento:** o `asarUnpack` tira o `.node` do asar.

### Bloco C — projeção avançada

- **Truss** (`core/truss.ts`, `TrussItem`):
  - **Geometria:** `pos` é o centro do perfil a meio do comprimento. Com `radius ≠ 0` curva no plano horizontal, com o centro em (0, 0, R) local, como o cilindro.
  - **Catálogo:** perfis quadrado e triangular, com segmentos de catálogo.
  - **`trussSegments`:** reparte do maior para o menor; o resto arredonda para o menor.
  - **Lista de material e peso:** `analysis.trusses` dá o peso e os projetores a ≤ 0,8 m do eixo.
- **Arrays** (`core/arrays.ts`):
  - **`fitProjector`:**
    - yaw para o alvo, com o eixo horizontal;
    - TR = distância horizontal / (largura × cos do ângulo com a normal);
    - lente com o zoom mais perto do meio;
    - shift vertical = tan φ · TR · aspeto, trancado à lente; o resto vira pitch.
  - **`planArray`:**
    - a altura da superfície (com as linhas) dá a largura mínima da imagem;
    - em automático usa o menor n.º de colunas com overlap ≥ ao pedido, e o overlap real reparte as imagens pela largura exata;
    - distância automática: a lente com o meio de zoom mais perto de 2:1, ou, com distância máxima, a lente mais longa que cabe;
    - na cúpula, as colunas dão a volta ao azimute.
  - **`fitTruss`:** agrupa os projetores pendurados pela ordem na truss (os empilhados a < 0,15 m partilham a imagem) e ajusta cada um à sua faixa.
- **Vinheta:**
  - `falloff = (1 − k·r²)/(1 − k/3)`, com r² = (u² + v²)/2 e k = 1 − uniformidade (0,85 por omissão);
  - média 1 no raster, por isso o fluxo conserva-se;
  - `Settings.vignette = false` desliga-a.
- **Uniformidade e densidade:** `LuxMap.uniformity` = mín./média. `pxPerM` = √(E·N/Φ), sem vinheta, do projetor mais fino.
- **Foco:**
  - D = TR × 15,5 mm / f (f/2 por omissão; `lens.fNumber`);
  - desfoque = D·|z − zf| / zf / (z·w1/resX), com z axial;
  - profundidade de campo de 1 px: near = D/(D/zf + c), far = D/(D/zf − c), com c = w1/resX;
  - `ProjectorItem.focusM` (0 = automático, no centro da imagem).
- **MPCDI** (`core/mpcdi.ts`):
  - **Ficheiro:** ZIP sem compressão com o `mpcdi.xml` (profile 2d, geometry 1, versão 2.0), escrito sem dependências.
  - **Buffers e regiões:**
    - cada superfície é um buffer, com a densidade do projetor mais fino;
    - cada projetor é a região que ocupa na superfície (UV normalizado, origem em cima à esquerda).
  - **Warp:**
    - grelha de raios no raster inteiro, sem o warp interno;
    - PFM com as coordenadas na região e as linhas de baixo para cima;
    - os buracos ficam com o vizinho.
  - **Alpha:** o `blendGrid` com gama 2,2 embutido, em PNG de 8 bits.
- **PIXERA** (`core/pixera.ts` e `electron/pixera.cjs`):
  - **Ligação:** JSON-RPC 2.0 por TCP com o delimitador `0xPX`; uma ligação por pedido, com as chamadas em sequência e cada resposta esperada pelo id.
  - **Métodos:**
    - `Pixera.Projectors.getProjectorNames` e `getProjectorWithName` (dá o handle);
    - `Pixera.Projectors.Projector.setPosition`, `setRotation`, `setResolution`, `setThrowRatio`, `setHorizontalLensShift` e `setVerticalLensShift`.
  - **Segurança:** o IPC só aceita métodos `Pixera.*` e o anfitrião e a porta escritos pelo utilizador.

### Realismo, curva por junta, linhas mistas e suporte traseiro (1.9.0)

- **Aspeto da vista 3D** (`core/visualstyle.ts`): «Realista» (por omissão) ou «Técnico», resolvido com a qualidade gráfica: ambiente PMREM, fundo em gradiente, sombras e sombra de contacto, linhas de junta entre cabinets e grelha de píxel por proximidade. Sem neblina nem tone mapping, para os mapas de Cobertura, Lux e Foco manterem as cores. O Técnico fica como antes.
- **Interface por cores** (`section` em `app/dom.ts`, `core/inspector.ts`): secções recolhíveis com a cor da categoria (estado em `localStorage`) e cartão de inspetor no topo. **Catálogo** (`app/catalogTab.ts`, `core/catalogview.ts`): projetores do stock em 3D por marca, com filtro, pesquisa e visita; liberta o renderer ao sair do separador.
- **Projetores** (`core/projectoroptics.ts`, `app/projectorModel.ts`): chassis por família e óticas pela lente (normal, UST, UST 90°, espelho).
- **Curvatura por junta** (`core/ledcurve.ts`): modo «Mesmo ângulo» ou «Um ângulo por junta», com simetria; positivo = côncavo, negativo = convexo; o rumo de cada coluna é a soma cumulativa das juntas menos a média.
- **Linhas com cabinets diferentes** (`core/ledrows.ts`): cada linha com o seu modelo (mesma largura, resolução horizontal e pitch); atravessa análise, cablagem, BOM, desenho, pixel map, 3D, rigging e PDF. Linha incompatível cai no cabinet base com aviso.
- **Fator de potência** (`core/powerfactor.ts`): `ampVoltage = tensão × cos φ` em toda a conversão W→A; projetos antigos ficam com cos φ 1, novos com 0,9.
- **Sending card**: «Pintar painéis por → Sending card», etiqueta `MCTRL nn` e legenda em quadrados de cor (`controllerLegend`, `legendChips`). **Hot Backup**: arrastar a saída primária para uma porta livre (`movePrimary`).
- **Suporte traseiro** (`core/ledsupport.ts`, `core/pillars.ts`): seletor `system` (automático, escoras simples, pilares de truss, estrado). Spider e OX usam as alturas reais das linhas; `curveExtent` dá corda, flecha e avanço do centro de massa para a estabilidade de ledwalls curvos. **Pilares** ligados ao ledwall (série Prolyte à escolha, espaçamento, braços que seguem a curva, bumper, discos, derrube, lista de material). **Estrado** (`deckBelow`): tubos com diagonais ao estrado por baixo, com aviso se não existir. Folha de estrutura do PDF com vistas de frente e de lado e «Vista de cima». Os valores são indicativos: confirmar com o manual do fabricante e um rigger.

### LED Project: ecrãs, portas manuais e menus (1.8.0)

- **Mover ecrã:** `moveScreen`, `placeScreenAt` e `screenBox` (`core/ledscreenedit.ts`); o desenho move todas as peças o mesmo e o canto da caixa cai na grelha de 50 mm (Alt = livre), por isso os cabinets ficam encostados.
- **Construir bloco:** `gridForMetres` (arredonda ao cabinet inteiro, mínimo 1 × 1), `gridForCabinets` e `fillGrid`; num ecrã com peças o bloco junta-se à direita, pela base; teto de 5000 cabinets por operação.
- **Portas manuais:** `core/ledmanual.ts` (`startManual`, `appendToChain`, `removePiece`, `addChain`, `removeChain`, `reverseChain`, `clearChains`) sobre `ScreenWiring.data`/`power` com `dataMode`/`powerMode = 'manual'`. Uma peça só está numa cadeia de cada tipo e as portas vazias mantêm o número. A vista «Portas» trabalha numa cópia durante o arrasto e grava uma vez ao largar.
- **Test pattern dinâmico:** `ScreenAnimator` (`app/ledScreenPattern.ts`) usa `LedPattern.anim` (varrimento h/v/ambos, radar, círculo, hue, relógio) com o tempo do relógio do sistema; o varrimento é recortado às peças.
- **Diagrama:** durante o arrasto só se atualiza o nó e a camada de ligações (as linhas de cada nó ficam em cache); o ecrã inteiro só se refaz ao largar.
- **Menus:** títulos recolhíveis (`localStorage` `ssim.ledproject.collapsed`) e scrollbars finas.

### Portas, sinal, importação e Show Live (1.7.0)

- **Portas** (`core/ledports.ts`): `portPanels(analysis)` dá, por controladora principal, de backup e reserva, as portas como `free`, `primary` (cadeia, peças, píxeis, ocupação) ou `backup` (cadeia protegida); `screenSummary` dá cabinets ligados e sem ligação, máximo por porta, portas usadas/total e portas acima da capacidade. A aba Signal e as folhas do PDF (`unitCard` desenha cada porta como uma tomada RJ45) usam o mesmo modelo.
- **Alimentação dos projetores** (`core/projpower.ts`): um circuito por projetor ligado com potência no catálogo; steck 16 A até 16 A, senão 32 A (acima disso avisa); fases pelo menor total, do maior para o menor; quadro mínimo = o menor de 16/32/63/125 A cuja fase mais carregada fica a ≤ 95 % (`PHASE_LIMIT`).
- **Sinal de vídeo** (`core/videosignal.ts`): `videoTiming` usa a tabela CTA-861 (720p, 1080p, UHD e 4096 × 2160) e, fora dela, CVT com blanking reduzido (blanking horizontal de 160 px, clock em passos de 0,25 MHz); `linkFit` compara o clock TMDS (DVI, HDMI 1.4/2.0) ou o débito (HDMI 2.1, DP 1.2/1.4/2.1, SDI) com cada cabo, para a cor e a subamostragem escolhidas (SDI só 4:2:2 até 10 bit); `edid` gera um EDID 1.3 de 128 bytes com o timing detalhado, o nome do monitor e os limites de frequência (clock máximo de 655,35 MHz num descritor).
- **Modelos 3D** (`core/mesh.ts`, `app/modelImport.ts`): `meshFromTriangles` põe os triângulos de qualquer formato no chão, centrados em X e com a frente em z = 0; glTF/GLB, FBX, STL, PLY e Collada passam pelos carregadores do three.js com as transformações da cena aplicadas; o OBJ mantém o seu leitor. Limite de 150 000 triângulos; as unidades adivinham-se pelo tamanho (m, cm ou mm). STL e PLY não são rodados (muitos vêm com Z para cima).
- **DXF** (`core/dxf.ts`): R12 ASCII em metros, uma camada por tipo (superfície, LED, projetor, feixe…, texto, cotas), polilinhas, texto sem acentos e cotas como linhas e texto.
- **Do 3D para o LED Project** (`core/ledimport.ts`): `importLedwalls` cria um ecrã por ledwall ainda sem ligação (grelha cols × rows, de baixo para cima) e liga o ledwall ao ecrã (`source.screen`), por isso os totais contam só pelo LED Project; a curvatura fica só no 3D. **Forma LED** (`core/ledshape3d.ts`, item `ledshape`): desenha no 3D os polígonos reais das peças do ecrã; é o destino de «Enviar para o 3D» quando o ecrã não é uma grelha de um só modelo.
- **Show Live** (`core/showlive.ts`): `liveModel` dá o canvas em píxeis com o polígono de cada peça; `LIVE_RUNTIME` é o desenho de um fotograma (o mesmo na pré-visualização e no HTML); `liveHtml` gera um único ficheiro sem pedidos à rede, com o vídeo ou a imagem em base64 (máximo de 60 MB), JSON seguro dentro do `<script>`, repetição e ecrã inteiro com duplo clique. O conteúdo cobre o canvas todo e cada ecrã mostra a sua parte.

### Página de Projeção (1.6.0)

- **Núcleo** (`core/projplan.ts`, sobre `core/mpcdi.ts`): `projectionPlan(project, cat, surfaceId, {res})` dá, por superfície, o panorama (`fitBuffer`: máx. 16 384 px de lado e 100 Mpx), a região de cada projetor (`MpcdiRegion`: retângulo no panorama, grelha de warp, alpha de blend, raster nativo), os overlaps (`measure.ts`), a fração por cobrir (`1 − lux.coverage`) e os avisos. `surfaceBuffer` é a atribuição do MPCDI (`assignRegions`) a uma só superfície: a página de Projeção e o MPCDI nunca divergem.
- **Recorte** (`sliceProjector`): para cada píxel do raster do projetor procura, pelo warp, o ponto do panorama que ele ilumina (bilinear) e multiplica pelo alpha (gama 2,2). Warp 0..1 com origem em cima à esquerda, linha 0 em baixo; alpha de cima para baixo. O PNG de cada projetor é o raster nativo, antes do warp interno do projetor.
- **Distância** (`setThrowDistance`): move o projetor ao longo do eixo ótico até o plano da imagem ficar à distância pedida (secante, tolerância 1 mm); se a imagem deixa de atingir a superfície, repõe a posição e avisa.
- **Grelha** (`gridModel`, `renderPanorama`): no máximo 500 linhas por eixo, marca maior de 5 em 5; passo em metros ou em píxeis.
- **Exportação:** `panorama.png`, um PNG por projetor ligado (nomes únicos, só letras, dígitos, espaço e `._-`) e `projecao.json` (superfície, panorama, projetores com `rectPx`, resolução, TR, distância, overlaps), em PNG soltos ou em ZIP.
- **Saída:** `openImageOutput` (`app/projectionOut.ts`), janela sem menus, 1:1 a partir do canto superior esquerdo, clique = ecrã inteiro, A = ajustar/1:1.
- **PDF** (`pdf/projection.ts`): uma folha por superfície com projetores ligados, depois das folhas de estruturas truss; escala normalizada, contornos, zonas por cobrir, overlaps hachurados e cotados (m e px), cotas da superfície e tabela (projetor, modelo, lente, TR, distância, imagem, píxel, raster, posição no panorama, overlaps; máx. 18 linhas).
- **Limites:** o panorama tem no máximo 16 384 px de lado e 100 Mpx (superfícies enormes à densidade do projetor mais fino ficam com menos píxeis por metro e o plano avisa); a folha de PDF lista até 18 projetores por superfície.

### Bloco D — apresentação ao cliente

- **`core/show.ts`** (`Project.show`):
  - **Clips:** imagem, vídeo, demo ou cor, com início, duração, corte, encaixe, escala, rotação, desvio, opacidade, velocidade, fades, repetição e superfície ('' = todas).
  - **Camadas:** a ordem da lista é a ordem das camadas.
  - **Funções:** `clipAlpha` (fades lineares), `mediaTime` (corte + tempo × velocidade, com repetição entre o corte e o fim do ficheiro), `fitSize` e `advance`.
  - **Limites:** `showLength` ≤ 3600 s e ignora durações infinitas.
  - **Ambiente:** noite = 1 lux, penumbra = 40, dia = 1500, ou a luz ambiente do projeto.
- **`app/show.ts` (`ShowPlayer`):**
  - **Composição:** compõe os clips ativos num canvas por superfície, com a proporção da superfície desenvolvida e o lado maior de 1920 px.
  - **Vídeos:** são elementos `<video>` sem som. A tocar, corrige-se o tempo quando o atraso passa de 0,3 s; parado, faz-se seek para o frame certo.
  - **Duração:** num WebM sem duração, pede-se um instante distante para a descobrir.
- **Vista 3D:**
  - **Conteúdo:** no modo Luz → «Conteúdo do show», o shader de luz usa a textura da superfície (`uMedia`, pelo UV da superfície; UV planar de frente nos modelos importados) como cor de cada projetor; o blend, as sombras e a vinheta mantêm-se.
  - **Ambiente:** `uAmb` soma a luz ambiente branca antes da exposição, e o fundo e a luz da sala acompanham.
- **Gravação:**
  - `Viewport.beginCapture(w, h)` desenha o 3D a w×h até `end()`, que repõe a câmara;
  - `afterRender` copia cada frame para um canvas com a legenda;
  - `MediaRecorder` grava em MP4 (avc1) se existir, senão em WebM;
  - a órbita roda a câmara à volta do alvo.

### Bloco E — estrutura das paredes LED

- **`core/rigging.ts`** (`LedWallItem.rig`):
  - **Ferragens (`HW`):** genéricas, com peso e WLL (manilha 3,25 t, estropo 1 t, olhal M12 340 kg, clamp 500 kg, adaptador 500 kg).
  - **Suspensa:**
    - cada fly bar leva round(largura da bar / largura do painel) colunas e tem um ponto;
    - carga do ponto = colunas × linhas × peso do painel + ferragens; × 1,2 tem de ficar ≤ WLL do elo mais fraco;
    - linhas ≤ `maxHang` (da base de dados ou escrito à mão);
    - **numa truss:** carga = LED + ferragens + truss + projetores pendurados; motores automáticos = máx(2, ⌈vão/4⌉ + 1, ⌈carga × 1,2 / WLL⌉); carga por motor uniforme;
    - **com pontos livres:** um motor por ponto;
    - `analysis.trusses[].loadKg` soma o LED pendurado.
  - **No chão:**
    - stacks = máx(2, ⌈largura/2⌉ + 1), por isso o troço sem stack fica ≤ 2 m;
    - derrubador = 1,5 × q × largura × altura × (altura da base + altura/2);
    - estabilizador = o menor entre rodar para a frente (sobre a frente da base plate: LED e base a meia base, lastro no fim do stack) e para trás (sobre o fim dos stacks);
    - lastro mínimo por stack = máx(o que falta para a frente, peso do LED) / stacks;
    - carga por pé: 2 pés por base plate e 1 por stack.
  - **Veredicto:** 'unsafe' se houver algum problema; 'unknown' se faltarem os máximos do fabricante; senão 'ok'.
- **PDF (`pdf/rigsheet.ts`):** vista de frente com pontos ou stacks, vista de lado, quadro com o veredicto, números, problemas e material de estrutura.

### Extras da 1.0

- **`core/resolumeproj.ts`:**
  - **Composição:** as superfícies iluminadas lado a lado, à densidade do projetor mais fino (≤ 16384 px).
  - **Ecrãs:** cada projetor ligado é um `Screen` com uma `OutputDeviceVirtual` à resolução dele.
  - **Slice:** `InputRect` = caixa UV da parte da superfície que o projetor ilumina; `OutputRect` = raster inteiro.
  - **Warper:** `BezierWarper` 5×5 com a posição no raster (`pointToRaster`) de cada ponto da caixa, em linear.
- **`core/presets.ts`:**
  - **Sala:** `immersiveRoom` cria planos virados para dentro (yaw ±90/180, pitch ∓90).
  - **Fachada:** `facade` empilha planos por andar em z = −distância.
- **Pixel map:** a etiqueta `colrowUp` dá «coluna.linha» a contar de baixo.
- **Biblioteca de quadros:** `localStorage['smartsim.boards.v1']`; exporta como `{ format: 'smartsim-boards', boards }`.
- **Interface:**
  - **Painéis:** `--lw`/`--rw` no grid de `#app`, guardados em `smartsim.panels.v1`.
  - **Lista da cena:** arrastar dentro do mesmo tipo muda a ordem em `project.items`.
  - **Vista 3D:** `onHoverInfo` dá o texto da tooltip, com `BoxHelper` à volta do objeto. Desde a 1.1.0 não há etiquetas de nome fixas por cima dos objetos.

### Fase 3b — Diagrama de sinal
- **Entregue na v0.2:** aba de diagrama com equipamento da base de dados, elementos da cena, ligações por tipo de sinal, geração a partir da cena e folha no PDF.
- **Entregue na v0.3:** ligações arrastadas de porta para porta (e mudança de ponta), editor de equipamento com biblioteca do utilizador guardada também nos projetos.
- Mais equipamento: matrizes, conversores, fibra, mesas de mistura, media servers, com conectores reais dos projetores.
- Cablagem em ângulo reto, grupos/racks, lista de cabos com comprimentos, vários diagramas por projeto (vídeo, rede, sincronismo).

### Fase 4 — Imersivo
- Salas com chão + paredes; cúpulas inclinadas e fulldome com fisheye.
- Sombras do público e zonas mortas; ponto de vista do espectador.
- Exportar para servidores de média (PIXERA, Disguise, Resolume): posições, lentes e malhas.

### Fase 5 — Produto
- PDF: A1/A0, folhas por zona, vistas de pormenor, camadas PDF, DXF/DWG.
- Linhas de visão da plateia; ecrãs clássicos com formatos normalizados.
- Atualização automática da app e da base de dados; licenças.
- Inglês e outras línguas; versão Mac assinada.

## 9. Questões em aberto

1. **Dados do MapSim.** Os projetores e lentes vêm da db.json do Daniel Nunes. Convém acordar com ele o uso e a manutenção partilhada.
2. **Convenção de lens shift** por fabricante — validar com as calculadoras oficiais.
3. **Fabulux e Traulux** — pedir fichas técnicas oficiais; os dados atuais não são do fabricante.
4. **Licenciamento** — a app vai ser comercial como o MapSim, ou de uso interno?

**LED Project (separador).** Ambiente 2D independente da cena 3D: `project.ledProject` guarda ecrãs (`screens`), cabinets genéricos (`customCabinets`) e o intervalo entre ecrãs no canvas. Unidades em milímetros, origem em baixo à esquerda e Y para cima; o canvas em píxeis tem origem em cima à esquerda. Cada peça tem cabinet, posição, rotação e espelho. Fase 1: só cabinets retangulares (BD de LED, genéricos criados, copiados ou importados por JSON); o desenho encosta as peças às vizinhas a 100 mm e à grelha de 50 mm; os totais (tamanho, resolução, cabinets, área, peso, potência máxima e média) e o canvas total recalculam-se a cada alteração. Peças sobrepostas (encostar é permitido), cabinets em falta, passos diferentes e chão misturado com parede geram avisos. A resolução de peças especiais deduz-se por medida ÷ passo real, arredondada (`data/ledpieces.json`, valores marcados como deduzidos). Fase 2: além de retângulos, as peças podem ser triângulos (meio quadrado, ângulo recto em baixo à esquerda antes de rodar), quartos de círculo (quarto de elipse se a caixa não for quadrada) e tiras, com rotação de 90° em 90° e espelho (aplicado antes da rotação); a sobreposição calcula-se pela forma real (dois meios quadrados complementares só encostam) e a resolução guardada é a da caixa que envolve a forma. Fase 3: cada ecrã tem `wiring` (`core/ledwiring.ts`, os campos do `LedWiring` do 3D com as cadeias em ids de peças) e `core/ledsignal.ts` calcula, sem tocar em `wiring.ts`, as faixas de peças (intervalos que se sobrepõem de forma estrita ficam juntos), as cadeias automáticas de sinal e de corrente em serpentina (iguais às do 3D em grelha regular), a carga por porta como a área em píxeis do retângulo que envolve as peças da cadeia (a soma com passos diferentes; regra do LEDraw, ainda por confirmar no VMP), as controladoras necessárias (portas, píxeis, entrada), o backup (portas livres ou controladora), as reservas e os circuitos com `tensão × disjuntor × 0,8`. Os avisos de sinal e de corrente vêm separados. As vistas "Sinal" e "Power" desenham o percurso por cadeia; a interface só oferece o modo automático (o modelo já guarda cadeias manuais). Fibra, divisão automática em fatias e edição manual ficam para depois. Fase 4: o Diagrama ganha nós `ledscreen` (`DiagNode.ref` = id do ecrã), com as portas de dados e de backup calculadas pelo `analyzeScreen`, subtítulo `Ecrã LED · MG10 1.9 × 8 · …`, lista «Do LED Project» e geração das controladoras, do backup e das reservas no diagrama base (sem fibra); os nós `ledwall` da cena 3D ficam como estavam. Fase 4b: o nó `ledscreen` mostra o desenho do ecrã (`core/ledscreenart.ts`: formas reais das peças pintadas pela cadeia de sinal, círculos S1…Sn no início de cada cadeia), as portas de dados chamam-se S1…Sn com a cor da cadeia, os cabos de backup têm cor própria (`BACKUP_COLOR`) e o Diagrama tem o seletor Sinal | Power, em que Power é uma árvore gerada (`core/powerdiagram.ts`: Rede → quadros → circuitos CE, mais o equipamento com W e A; página «Diagrama de power» no PDF). Cada ecrã tem `pattern` (as opções do pattern do ledwall 3D) e `patternOn`: com o botão «Test pattern» ligado o centro mostra só o pattern à resolução do ecrã, recortado às formas das peças (xadrez por coloração gulosa das peças vizinhas, por porta S ou circuito CE, barras, cinzentos, rampa, cor sólida, etiquetas, percurso do cabo e guias); os sinais dinâmicos ficam para a vista 3D. A cablagem dos ledwalls da cena 3D continua acessível dentro do separador.

### T-Rent Flex: ângulo por metade do cabinet

O Traulux T-Rent Flex (	raulux-trent-26-flex) dobra em duas metades de 250 mm; cada metade tem um ângulo de fábrica (0, 5, 10, 15 ou 22,5°, côncavo ou convexo) e o ângulo do cabinet é a soma das duas (máx. 45°). Só este painel o faz (halfSteps na base de dados).

- Modelo: LedWallItem.halves (2 valores por coluna, positivo = côncavo; o que falta vale 0; «Simetria» espelha a metade esquerda). Sem halves o ledwall fica como antes (ângulo por junta), por isso os projetos antigos não mudam.
- Geometria (core/ledflex.ts): cada metade é um arco de 250 mm; entre cabinets a junta é reta. 8 cabinets a 22,5° + 22,5° fecham um círculo de ~1,27 m. ledColumns devolve um quadro por cabinet (centro e rumo no meio) com as pontas e as fatias do desenho.
- Interface: «Curvatura e brilho» → «Escolher o ângulo de cada metade»; seletor «Todas as metades», um par esq/dir por cabinet com a soma, simetria e «Voltar ao ângulo por junta».
- 3D, vista de cima do PDF, desenho técnico e OBJ seguem os arcos; a grelha de píxel por proximidade não é desenhada nestes cabinets. Os suportes (Spider, pilares) usam o centro e o rumo de cada cabinet.