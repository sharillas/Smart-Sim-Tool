# LED Project — fase 4f: sinal sobre o canvas e canvas para criativos

## Intenção
Ecrãs que estão juntos no canvas (sem separação) partilham o corte do sinal: o mesmo número de píxeis por controladora, como se fossem um só
(ex.: 7296 px → 3648 + 3648). Os criativos de GFX (Resolume, Pixera) precisam de um canvas em px com os intervalos («No Content») e do formato final.

## Regras (decididas; as duas dúvidas por responder assumem o omisso e ficam configuráveis)
- **Grupo de sinal:** ecrãs consecutivos, encostados ou com espaço No Content (o sinal cobre o canvas inteiro: 7680 px → 2 × 3840), com a mesma cablagem de sinal automática
  (controladora, entrada, largura/altura, fps, bit, início, sentido, backup, n.º de controladoras) e o mesmo passo. Ecrãs vazios não separam.
- **Corte:** `analyzeScreen` corre sobre um ecrã virtual do grupo (peças `k~id` nas posições do canvas, alinhadas ao topo); cada ecrã recebe
  a sua parte: `data` (portas globais do grupo, só as suas peças), `units` (parte local `x y w h` e região inteira `gx gy gw gh`), `group {size, ox, base}`.
- **Limite do sinal:** continua retangular e configurável (`srcW/srcH`); uma controladora pode servir partes de vários ecrãs.
- **Material:** cada controladora conta uma vez (fica com o primeiro ecrã com peças nela; as extras do backup com o primeiro). Numeração `Controladora #n` contínua no projeto (`group.base`).
- **Corrente:** continua por ecrã.
- **Espaço por ecrã:** `LedScreen.gapMm` (mm, convertido ao passo do cabinet; vazio = intervalo global em px).
- **Canvas para criativos:** bloco colorido por ecrã com nome e `W × H px`, cotas encadeadas por cima (ecrãs e intervalos), total por cima e altura à esquerda.
  «Com offsets»: intervalos como blocos **No Content**; «formato final»: ecrãs encostados.

## Saídas
App: vista **Criativos** (com offsets / formato final) e campo «Espaço antes do ecrã (mm)». PDF: folha com offsets (só se há intervalos) e folha de formato final
(se há intervalos ou mais de um ecrã); o pixel map desenha cada região uma vez, com a região inteira.

## Fora de âmbito (4g em diante)
Numeração de portas por projeto (números/letras), diagrama de workflow de sinal, folha Signal estilo SmartLCT, folha de power IAPMEI, envio para 3D.
O diagrama de sinal continua por ecrã (não parte controladoras partilhadas).

## Implementação
`core/ledgroup.ts` (`signalGroups`, `analyzeLedProject`, `analyzeScreenIn`), `core/ledprojectcanvas.ts` (`gapPx`), `core/ledview.ts` (`creativeScene`, pixel map por grupo),
`core/ledsignal.ts` (`group`, `gx…gh`), `pdf/ledsheets.ts` (`creativeSheet`), `app/ledProjectTab.ts`; consumidores de material e avisos usam a análise do projeto.

## Ajustes (15:18)
- Folhas do PDF: primeiro o sinal de todos os ecrãs, depois a corrente de todos.
- Pixel map: cada source (A, B…) com cor própria na borda e na etiqueta; etiquetas acima das réguas (sem tapar cabinets); caixa do canvas tracejada só em cinzento.
- Canvas (cotas): além dos ecrãs e do total, uma cota por source (`Source A · 3840 px`) na cor da source e a borda da região; uma só cota de altura (as dos ecrãs só se a altura difere).

## Folhas combinadas (16:02)

O PDF deixa de ter uma folha de sinal e uma de corrente por ecrã: há **uma folha de sinal com todos os ecrãs** (cada ecrã com o título `Nome · W × H px`, tabela de cadeias com a coluna do ecrã, controladoras agrupadas por source e avisos) e **uma folha de corrente com todos os ecrãs** (circuitos e, por quadro, caixas com as saídas usadas: Socapex com as 6 vias do polvo L1-CH1 … L3-CH6, CE e Schuko, com a fase pintada). As cenas dos ecrãs juntam-se com `combineScenes(items, aspect)`, que escolhe a grelha que melhor enche a folha; os quadros dispõem-se em filas lado a lado e só descem abaixo do carimbo até à sua borda. A ordem do PDF mantém-se: sinal antes de corrente.

## Cotas em metros no canvas (17:25)

A folha «canvas em píxeis (cotas)» passa a ter também as medidas físicas: uma fila encadeada com a largura de cada ecrã e o espaço entre eles em metros (`3,00 m · 1,00 m · 7,00 m`, o espaço em cinzento), o total do conjunto (`Canvas 15,00 m`) e, à direita, uma cota de altura por cada altura diferente com os px e os metros por baixo (`1024 px / 2,00 m`). O espaço vem de `gapMm` do ecrã ou, sem ele, do intervalo global em px convertido ao passo do cabinet. Se o valor não cabe no segmento (ecrãs estreitos), passa para baixo em filas escalonadas, sem sobrepor. As alturas iguais partilham uma só cota (antes havia uma por ecrã).

## Canvas em px sem sources, com bordas por ecrã (17:46)

Na folha «canvas em píxeis (cotas)» (e na vista Canvas da app) sai a divisão por source (cotas `Source A · …` e bordas das regiões; ficam só no pixel map). Cada ecrã construído leva uma borda de cor própria (paleta das cadeias, a mesma dos criativos), desenhada por cima da caixa tracejada do canvas. A etiqueta de cada ecrã segue a posição, da esquerda para a direita (`screenRoleName`): `Screen` (um), `Left / Right Screen` (dois), `Left / Center / Right Screen` (três) e, com mais, `Screen 01`, `Screen 02`… (tiras). Formato: `Left Screen · 25 cabinets (Traulux T-Rent 2.6 MiniLED Reto) · 1536 × 1024 px`; o tipo é «Marca Modelo» sem o código entre parênteses e, com mais de um tipo no ecrã, `3 × A, 1 × B`. O nome que o utilizador dá ao ecrã continua a aparecer nas outras folhas.

## Canvas em px: cores das cotas, nomes em várias linhas, chamadas tracejadas (18:07)

As cotas em px (azul) e em metros (âmbar) têm cores diferentes; a altura passa a ter uma cota em px e outra em metros lado a lado. O nome de cada ecrã sai do centro do topo e quebra em várias linhas (nome, `N cabinets`, `(tipo)`, resolução), à largura do ecrã; se uma palavra não cabe, a letra encolhe (até 55 % do tamanho base), por isso o texto nunca toca nos ecrãs vizinhos (`wrapWords`). `Screen 01` e `N cabinets` não se partem. Em todas as cotas (px, metros, criativos) as linhas de chamada, desde os pontos medidos, são tracejadas e finas. O pixel map mantém as suas etiquetas por baixo.

## Pixel map (folha 8): legendas ao centro, nomes ao centro do fundo, bordas afastadas (18:19)

A legenda de cada source sai do centro do topo da região e diz `Source A - MCTRL R5 #1 - 3840 × 1024 px` (modelo da controladora do ecrã em vez de «Controladora #1»; sem modelo, `Controladora`; se não cabe na largura, `Source A #1 - 3840 × 1024`); legendas que se tocam sobem de fila, com linha de chamada tracejada ao centro. As bordas das sources afastam-se do ecrã um pouco (0,16 × corpo de letra) em cima e em baixo, para se distinguirem das bordas dos cabinets. O nome de cada ecrã fica ao centro do fundo desse ecrã, em várias linhas (nome, resolução) e com a letra a encolher até 55 % para não tocar nos vizinhos (função `caption`, partilhada com o canvas). O texto dentro de cada cabinet (nome da peça e, por baixo, o tipo) fica centrado no cabinet.

## Pixel map (folha 8): legendas das sources em baixo, nomes dos ecrãs em cima (18:43)

Inversão do 18:19: o nome de cada ecrã passa para cima, ao centro do topo e por cima das réguas, no formato `Screen Left (1536 × 1024 px)`, `Screen Center (…)`, `Screen Right (…)` (um ecrã: `Screen`; dois: Left/Right; mais de três: `Screen 01`, `Screen 02`…). O nome dado pelo utilizador deixa de aparecer nesta folha. A resolução não se parte; só quando nem com a letra no tamanho mínimo cabe (tiras estreitas) quebra nos espaços (espaço `U+2009` em `caption`). As legendas das sources (`Source A - MCTRL R5 #1 - 3840 × 1024 px`) passam para baixo do ecrã, ao centro da região, numa caixa da cor da source com uma seta para cima até à borda (como no esquema E2 do utilizador); legendas que se tocam descem uma fila.

Referência do utilizador (`Configuration_LAyout_Outputs.pptx`, 8 slides): composição do canvas por output do Barco E2 (Output 01/02/03 3840x1152@50Hz, área de interesse 1728x1152), configuração por output, formato custom (H Total 4000, H Active 3840, V Active 1152…) com e sem offset 5568 px, layout E2, distribuição de outputs por controladora (ID.01/02/03 NovaStar MCTRL 4K, cadeias coloridas), power 63A trifásico (Power 01…21 → CE 01…06 L1/L2/L3 → Polvo/Socapex), portas de sinal (A1…G8 por Screen_1…7 e MCTRL 4K_ID) e diagrama de fluxo (controladoras ← RX HXT-HDMI ← StageBox MTP24 ← fibra 150 m ← Barco E2 ← Pixera Quad) com legenda de cabos. Serve de alvo para as folhas da fase 4g e seguintes.

## Corrente com o mínimo de quadros, diagrama sem sobreposição, nomes por posição em todas as folhas (18:54)

- **Corrente (folha 10):** o exemplo é uma simulação real (`powerPlan`), mas o planeador equilibrava a carga por todos os quadros do projeto (125 + 63 + 32 A), por isso usava quadros a mais. Agora tenta primeiro um só quadro, depois dois… (do mais pequeno para o maior) e fica com o primeiro conjunto em que todos os circuitos têm saída e nenhuma fase passa de 80 % da corrente do quadro; só se nenhum chegar usa todos (com os avisos). Quadros com circuitos fixados à mão entram sempre. O PDF só mostra os quadros em uso (`N de M quadro(s) em uso` no resumo). No exemplo (15 680 W, L1 21,9 A · L2 21,9 A · L3 24,3 A) basta o quadro de 32 A a 76 %; quem quiser mais folga fixa as saídas à mão ou tira o quadro de 32 A do projeto.
- **Diagrama de sinal (folha 11):** o cartão de cada ecrã LED tem o desenho do ecrã entre o cabeçalho e as portas, e o gerador não contava essa altura ao empilhar os ecrãs (cartões sobrepostos, portas S1…S7 fora do cartão). Agora o ecrã seguinte começa abaixo da altura real (`nodeHeight(nodeRows(...))`).
- **Nomes por posição:** `screenRoleName` passa a `Screen Left / Screen Center / Screen Right` (um ecrã: `Screen`; dois: Left/Right; mais de três: `Screen 01`…) e `screenRoles(lp, cabs)` dá o papel de cada ecrã com peças. Usa-se no canvas (folha 5), criativos (6 e 7), pixel map (8), sinal (9: títulos, tabela e lista de sources) e corrente (10: títulos e quadros). A folha 11 e os diagramas de corrente (12, 13) ainda usam o nome dado pelo utilizador.

## Títulos centrados nas folhas combinadas e texto sem fundo nos criativos (19:10)

Nas folhas de sinal (9) e de corrente (10) o título de cada ecrã (`Screen Left (1536 × 1024 px)`, `Screen Left · 3360 W`) fica ao centro do topo do desenho do ecrã (centro das peças, não o da cena, que leva margens e etiquetas), em `combineScenes`; se o título for mais largo do que a cena quebra em duas linhas, centradas. Nos criativos (6 e 7) o nome dentro de cada ecrã deixa de ter halo branco: o texto fica diretamente sobre a cor do ecrã.

## (19:33) Diagrama de sinal (pág. 11) e diagrama de power (pág. 12) a condizer com o que se constrói na tool

- **Nomes por posição também nos diagramas.** Os nós dos ecrãs do diagrama de sinal e os títulos do diagrama de power usam `screenRoleName` (Screen / Screen Left·Right / Screen Left·Center·Right / Screen 01…), tal como as páginas 5–10. A função passou para `src/core/ledroles.ts` (re-exportada por `ledview.ts`) para o diagrama a poder importar sem dependência circular.
- **Controladoras do projeto, não uma por ecrã.** `generateDiagram` usa `analyzeLedProject`/`signalGroups` (o mesmo corte do pixel map): cada grupo de ecrãs com o mesmo sinal cria uma só vez as suas controladoras principais (`MCTRL R5 #1`, `#2`, numeradas como as sources A, B… do pixel map), as de backup espelho (`… (backup)`) e as de reserva. Uma controladora liga a todos os ecrãs a que dá sinal (no exemplo: #1 → Screen Left + Screen Center, #2 → Screen Center + Screen Right). O modelo é o escolhido no ecrã (se o utilizador pôr redundância por controladora e escolher 4K ou MX40 Pro, é esse que aparece, tanto nas principais como nas de backup).
- **`screenInfo` do diagrama usa a análise do projeto** (`analyzeScreenIn`), por isso o número de portas S de cada ecrã é o do corte do projeto (Screen Center: 8 cadeias, como no pixel map). `PortRow.chain` diz a cadeia do corte que cada porta S leva e dá-lhe a cor (igual à do pixel map); as etiquetas S1…Sn contam as cadeias com peças no ecrã, no desenho e nas portas.
- **Quadrículas de cabinets.** Cada cabinet do desenho do ecrã (diagrama de sinal e de power) sai com contorno escuro (`Sheet.polygon(…, outline)`), por isso lê-se a grelha real construída; as bolas de início de cadeia encolhem com o cabinet (`ArtTag.r`, 3 a 8) para não se taparem.
- **Diagrama de power com os ecrãs construídos.** Nova coluna à direita dos circuitos: um nó `screen` por ecrã com o desenho dos cabinets pintados por circuito CE (etiquetas CE1…, mesma cor das linhas) e uma linha por circuito (`CE1 · 2,80 kW · 12,2 A · L3`); cada nó de circuito liga à linha do seu circuito (`PowerLink` chega com `toY` à linha). Os títulos dos circuitos passam a usar o nome por posição (`Screen Left · CE1`); `screenCircuits` mantém o nome do utilizador.
- **Testes:** `diagramscreen` (nomes por posição, controladoras partilhadas 2 e não 3, backup/reserva por grupo, etiquetas S = portas, bolas), `powerdiagram` (nós de ecrã, ligação à linha certa, sem sobreposição). 332 testes.

## (23:25) Folga do planeador de quadros: 5 % por fase

O limite por fase passa de 80 % para **95 %** da corrente do quadro (constante `PHASE_LIMIT` em `core/power.ts`, usada pelo planeador, pelo aviso `acima de 95 % de N A`, pelas barras do diagrama de power e pela lista de quadros da app). A regra dos 80 % do circuito individual de 16 A (cablagem LED) não muda. No exemplo continua a bastar o quadro de 32 A (24,3 A na pior fase = 76 %).
