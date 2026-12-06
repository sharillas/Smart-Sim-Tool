# LED Project, fase 4c — Power com as regras do stock, sinal e corrente só no LED Project

Estado: implementado e verificado (2026-12-05), à espera de aprovação. Pedido do utilizador depois de ver a fase 4b; confirmou todas as calls abaixo.

## Objetivo
1. Sinal e corrente existem só no LED Project e no Diagrama (reflexo do LED Project). A aba antiga «Cablagem LED» da cena 3D sai, e os ledwalls 3D deixam de ter cablagem, folhas de cablagem no PDF e nós no Diagrama de sinal. Na fase 5 só vai para o 3D a geometria e o test pattern.
2. Os PDFs trazem as folhas de ligações (sinal e corrente) de cada ecrã do LED Project.
3. O Power segue as regras do stock do utilizador.
4. Corrigir o troço comum das ligações na folha de power do PDF.

## Regras de Power
- Quadros trifásicos de 125, 63, 32 ou 16 A. Cada quadro recebe da Rede exatamente a sua corrente.
- Stock (1 de cada), na BD: **125 A** 6 CE, 4 Socapex, 3 Schuko, 2×32 A, 1×63 A. **63 A** 6 CE, 3 Socapex, 2 Schuko, 2×32 A. **32 A** 12 CE (4 por fase).
- Socapex: 6 canais de 16 A, **2 por fase**, no polvo identificados `L1-CH1 L1-CH2 L2-CH3 L2-CH4 L3-CH5 L3-CH6`. Cada circuito CE do ecrã ocupa um canal e daí segue em cabo CE para o 1.º cabinet.
- Calls minhas: «Chuckos» = Schuko 16 A; as CE dos quadros de 125/63 A repartem-se 2 por fase; as saídas de 32 e 63 A ficam no quadro mas não alimentam circuitos CE; o quadro de 16 A tem 3 CE (uma por fase); as saídas só se mudam trocando de quadro (sem edição à mão nem biblioteca de quadros); aviso quando o projeto usa mais quadros do que há em stock.

## Como fica
- `core/power.ts`: `BOARD_TYPES` do stock, fases por canal, `powerPlan(project, circuits)` sem cena 3D. `core/ledpower.ts`: `screenCircuits`.
- `core/report.ts`: controladoras, quadros e cabos de alimentação vêm dos ecrãs do LED Project; `analysis.wiring` desaparece.
- `core/diagram.ts`: `generateDiagram` só cria ecrãs do LED Project; nós `ledwall` antigos são retirados.
- Diagrama de Power: Rede → Quadro → nó Socapex com o polvo (6 canais) → circuito, CE/Schuko ligam direto ao circuito.
- UI: sai `wiringTab.ts`; painel «Quadros elétricos» partilhado entre o LED Project (vista Power) e o Diagrama (Power).
- PDF: por ecrã, folha de sinal e folha de corrente (formas das peças pintadas por cadeia, S/CE, tabela de portas, circuitos com quadro, saída e fase); folha «Diagrama de power».
