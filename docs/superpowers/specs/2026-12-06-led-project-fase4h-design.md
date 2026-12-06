# LED Project — Fase 4h: folha de corrente ao estilo IAPMEI

Data: 2026-12-06 · Estado: implementada (aprovada pelo utilizador às 00:06, «concordo, podemos avançar»).

## Intenção
O técnico que recebe o diagrama de corrente deve identificar de relance cada circuito, o polvo/saída que o alimenta e o quadro de onde vem, como nas folhas de referência IAPMEI.

## Decisões
- **Marcadores quadrados, não círculos** (pedido do utilizador às 00:02): crachá quadrado, número branco sobre preto, no início de cada circuito CE; na folha de sinal, a letra de backup é branca sobre vermelho.
- **Numeração contínua em todo o projeto**: CE1…n atravessa os ecrãs pela ordem do LED Project (`core/powernumbering.ts`, `circuitNumbers`). As portas e letras de backup do sinal seguem a mesma ideia (`core/portnumbering.ts`). Com um só ecrã a saída fica igual à anterior.
- **Contorno tracejado por saída** (polvo Socapex ou tomada), colorido, com etiqueta `ID.nn` (`outletIds`, ordenado por quadro, tipo e saída). O título da caixa na folha é `ID.nn · Socapex 6CH CE` (ou `ID.nn · CE 1` para outras saídas) e lista os CE que leva.
- **Título `QUADRO nnn A`** por cima dos polvos que o quadro alimenta, com corrente por fase.
- **Sem folha de resumo própria** (pedido do utilizador às 00:18: «a página 11 não era precisa, já devia estar na 14»): a lista de material e o resumo do quadro elétrico, no fim do PDF, passam a incluir o LED Project — tiles por modelo («Painel LED»), só os quadros em uso, e totais de potência, corrente (W / V e por fase), área, peso e painéis somados aos ecrãs do LED Project (`core/report.ts`).
- Margem por fase de 5 % (limite 95 %), como em 4f.

## Fora de âmbito (fases seguintes)
Enviar o ecrã LED para o 3D (5), detetar/importar/exportar (6), LEDFLOOR (7), Show Live (8).

## Em aberto
- Redundância face ao R5 não é imposta como aviso.
- Se Barco E2 / StageBox MTP24 / RX HXT-HDMI passam a equipamento da BD.
- O bloco de notas (resolução, tensão, peso, área, potência) não está em nenhuma folha de LED.

## Verificação
`typecheck`, `typecheck:app`, testes, build e PDF de exemplo verificados no PC (ver relatório da sessão).
