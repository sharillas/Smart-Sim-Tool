# LED Project, fase 4b — ecrã desenhado no Diagrama e diagrama de Power

Estado: implementada (2026-12-05), à espera da aprovação do utilizador. Pedido do utilizador depois de ver a fase 4; respostas dele: o desenho é o do LED Project (não uma caixa com o nome), com as portas de sinal já calculadas; o diagrama de Power é uma **árvore gerada da cena**.

## 1. Cabos de backup (feito)

Os cabos de backup e redundância têm cor própria (`BACKUP_COLOR`, rosa `#e64980`), diferente da dos cabos principais do sinal LED (laranja): cabos que entram numa porta de backup, cabos com a etiqueta «backup» e os cabos de e para controladoras espelho (`DiagNode.backup`). A legenda e o PDF levam a entrada «Backup / redundância».

## 2. Ecrã desenhado no nó do Diagrama

- O nó `ledscreen` mostra, entre o cabeçalho e as portas, o desenho do ecrã à escala (as formas reais das peças: retângulos, triângulos, quartos, tiras), sem test pattern, com cada peça pintada pela cor da cadeia de sinal a que pertence (as mesmas cores do LED Project, `CHAIN_COLORS`), um círculo com `S1`, `S2`… na primeira peça de cada cadeia e as peças sem cadeia a cinzento.
- As portas de entrada passam a chamar-se `S1`, `S2`… e o ponto de cada uma leva a cor da sua cadeia; as de backup mantêm o rosa. Os cabos continuam laranja (principal) e rosa (backup).
- Largura do nó inalterada (`NODE_W`); o desenho ocupa a largura toda menos margens, com altura máxima de 150 unidades; o resto do diagrama não muda. **Minha decisão:** os nós `ledwall` do 3D ficam como estão (caixa com portas).
- Mesmo desenho no PDF do diagrama.

## 3. Diagrama de Power

- O separador Diagrama ganha o seletor **Sinal | Power**. O de Sinal é o atual. O de Power é uma **árvore gerada** da cena a cada desenho (não se guarda, não se arrasta): Rede → quadros elétricos → saídas → circuitos e equipamentos, em colunas.
- Nós: **Rede** (total em W e em A, e A por fase dos circuitos LED), **Quadro** (tipo, alimentação, A por fase contra 80 % do limite em barras, saídas usadas), **Circuito LED** (`Ecrã 1 · CE2`, W, A e fase) com o cabo rotulado pela saída (`Socapex 1 via 2 · L2`), e **Equipamento** (projetores, controladoras e restante equipamento do diagrama de sinal, com W e A de cada um).
- Os circuitos CE dos ecrãs do LED Project entram no mesmo plano de saídas que os dos ledwalls 3D: `powerPlan` ganha um parâmetro opcional de circuitos extra (sem alterar o resultado de quem não o usa).
- **Minha decisão:** o equipamento não ocupa saídas de quadro (não há dados de que saída usa cada um); aparece num nó à parte, ligado à Rede, com os consumos.
- Circuitos sem saída (ou sem quadros) ligam diretamente à Rede com aviso. O PDF ganha a página «Diagrama de power».

**Como ficou.** `core/powerdiagram.ts` (`buildPowerGraph`, `screenCircuits`) gera a árvore; `powerPlan` ganhou o parâmetro opcional `extra` (circuitos fora da cena 3D, chave `idEcrã:n.º`, sem alterar quem não o usa). O diagrama calcula o seu próprio plano de saídas com os circuitos dos ledwalls 3D e dos ecrãs do LED Project; o separador de corrente do 3D continua só com os ledwalls (**decisão minha**, para não mexer nos totais existentes). O equipamento vem do mesmo critério do relatório (projetores, controladoras principais, backup e reservas dos ecrãs, restante equipamento do diagrama de sinal). `app/powerView.ts` desenha a árvore em SVG (pan e zoom); o PDF ganha a folha «Diagrama de power». A linha «LED por fase» da Rede só aparece havendo quadros.

## 4. Fora desta fase

Atribuir saídas ao equipamento, ligar às fases o equipamento, e editar o diagrama de Power à mão.
