# LED Project — fase 4g: folha Signal estilo SmartLCT e workflow de sinal

Aprovado pelo utilizador em 2026-12-05 (23:40: «sim» às 5 linhas por cabinet). Vem a seguir à 4f e antes do power IAPMEI (item 5) e da fase 5.

## Intenção
Folhas de sinal como as que o utilizador faz no SmartLCT (esquema `Configuration_LAyout_Outputs.pptx` e o screenshot «Signal Workflow» do OmegaPix 26B): cada cabinet com os seus dados, o início e o fim de cada cadeia visíveis, as controladoras separadas por contornos coloridos, e um workflow
fonte → outputs → controladoras principais e de backup, com as portas numeradas no projeto todo.

## Folha Signal (por ecrã, `signalScene`)
- **Sigla do sinal:** `S` (S1, S2…) em vez de `P`, como o utilizador já definiu (`S1·05`, etiqueta de entrada `S1 in`, backup `B·S1 in`).
- **Cinco linhas por cabinet** (quando cabem; senão só as primeiras, e nos cabinets pequenos só a etiqueta `S1·05` de sempre):
  `C:1` controladora (n.º no projeto, `group.base + unidade + 1`) · `S:1` porta da controladora · `RV:5` posição na cadeia (receiving card) · `A:0°` rotação da peça · `WH:192×192` píxeis do cabinet.
  Leitura das siglas feita sobre o screenshot do utilizador; a última linha (`WH`) foi lida como largura × altura em px (a confirmar).
- **Bolas:** início de cada cadeia a verde, fim a vermelho (como no SmartLCT); as bolas intermédias brancas ficam de fora (o percurso já tem setas).
- **Contornos:** cada controladora tem um contorno tracejado à volta das suas peças, com a cor da source (`SOURCE_COLORS`, a mesma do pixel map), e entra na legenda (`C:1`, `C:2`…).
- **Backup:** continua o percurso rosa a tracejado; os contornos das controladoras de backup (no workflow) são tracejados com a cor da principal que espelham.

## Numeração de portas por projeto (`core/portnumbering.ts`)
Todas as cadeias de sinal do projeto (todos os ecrãs e controladoras) recebem um número corrido a partir de 1, na ordem controladora a controladora, porta a porta. As cadeias de backup recebem letras na mesma ordem (A…Z, depois `za`, `zb`…, como no esquema do utilizador: principais 5…33, backup E…zh).
Função `projectPortNumbers(lp, cabs, cat, settings)` → por ecrã e cadeia: `{ number, letter }`. Usada nas folhas e no workflow.

## Workflow de sinal (diagrama, folha 11)
Fonte ou switcher (nó já existente no diagrama) → nó **Outputs** (`Output_01: 3648px / 1152px` por controladora principal) → controladoras principais (`MCTRL R5 #1 (Main)`) e de backup (`(Backup)`, contorno tracejado da cor da principal). Cada porta mostra o número (principal) ou a letra (backup) do projeto. Mantém o que a 4f já faz (controladoras do projeto, não por ecrã).

## Não-objetivos
- Importar `.pptx` ou layouts de terceiros. Barco E2 / StageBox / RX HXT-HDMI como equipamento (fica em aberto, desenho apenas).
- Power IAPMEI (item 5) e envio para 3D (fase 5).

## Abordagens consideradas
1. **Estender `signalScene` e o diagrama existentes** (escolhida): reutiliza a análise do projeto e o gerador de cena partilhado app/PDF; testável sem DOM.
2. Folha Signal nova à parte: duplica o desenho e diverge ao primeiro ajuste.

## Deixado ao construtor
Tamanhos de letra das 5 linhas (proporcionais ao cabinet), qual das linhas cai primeiro quando o cabinet é pequeno, posição das bolas.

## Implementação (feita)
- `core/ledview.ts`: `portTag` passa a `S`; `signalScene` desenha as 5 linhas por cabinet (`blockDraw`, a letra encolhe até a mais larga caber, só as linhas que cabem em altura; com menos de duas fica `S1·05`; peças não retangulares mantêm a etiqueta simples), bolas verde/vermelha (`START_COLOR`, `END_COLOR`), contorno tracejado por controladora (`SOURCE_COLORS`) e legenda `C:n`. A numeração `C:n` é `group.base + unidade + 1`, a mesma do diagrama e do pixel map.
- `core/ledroles.ts`: `SOURCE_COLORS` (movida do ledview, que a re-exporta) para o diagrama a poder usar sem dependência circular.
- `core/portnumbering.ts`: `projectPortNumbers(lp, cabs, all)` e `portLetter(k)`; cada cadeia do corte do grupo tem um só número, mesmo partilhada por dois ecrãs.
- `core/diagram.ts` (`generateDiagram`): ligações fonte → controladora com `Output_NN: W px / H px` (região de sinal da controladora, principais e depois backups); ligações controladora → ecrã com o número da cadeia no projeto (principal) ou a letra (backup); principais com `(Main)` quando há controladoras de backup; `DiagNode.tint` = cor da source (o backup repete a da principal), desenhado como contorno (tracejado no backup) na app e no PDF.
- Etiquetas dos cabos (`linkLabelPos`): número/letra junto à saída da porta, `Output_NN` junto à entrada do destino, as outras (`20 m`) a meio; controladoras e ecrãs afastados (x 470 e 790) para o `Output_NN` caber entre a fonte e a controladora.
- Testes: `ledview` (5 linhas, bolas, contornos), `portnumbering`, `diagramscreen` (outputs, números, letras, (Main), tint).

## Em aberto
- Confirmar o significado da última linha (`WH`) lida no screenshot.
- Os números e letras só aparecem nas ligações do diagrama; a folha Signal por ecrã ainda não leva os círculos pretos (início, número) e vermelhos (fim do backup, letra) do esquema do utilizador.
