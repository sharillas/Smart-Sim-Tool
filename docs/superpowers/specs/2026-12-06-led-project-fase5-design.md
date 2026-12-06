# LED Project — Fase 5: enviar o ecrã para o 3D

Data: 2026-12-06 · Estado: aprovada pelo utilizador às 00:33 («sim avança, aprovado»). Continua `2026-12-05-led-project-design.md` §7.

## Intenção
O utilizador desenha e calcula o ecrã no LED Project e quer vê-lo na cena 3D/CAD para o posicionar. O envio é **por ecrã** e leva **só a geometria**: o painel e a grelha de cabinets. Sinal, portas, circuitos e controladoras ficam no LED Project.

## Decisões (do utilizador)
- Envio por ecrã, só painel, colunas e linhas (sem cablagem, sem portas, sem pattern).
- As estruturas (stack ou suspensão) configuram-se no 3D e têm de constar da lista de material dos PDFs.

## Decisões minhas (a rever)
- **Só se envia uma grelha completa de um só modelo** de parede com dados na BD de LED, sem peças rodadas 90°/270° (salvo cabinets quadrados), sem buracos nem sobreposições. O resto fica por enviar e a resposta diz qual ecrã e porquê (opção A; a partição em zonas fica para quando houver a «forma LED», fase 7).
- **Ligação:** `LedWallItem.source?: { screen: string }` guarda o id do ecrã. Reenviar atualiza `panel`, `cols`, `rows` e `name` do mesmo ledwall e **mantém** posição, rotação, curva, brilho, estrutura e pattern do 3D.
- **Posição do ledwall novo:** à direita dos ledwalls já existentes, com 0,5 m de intervalo, base a 0,5 m do chão; o utilizador move-o depois.
- **Sem contar duas vezes:** um ledwall com `source` não conta para tiles (lista de material), potência, peso nem área nos totais, porque o ecrã já conta pelo LED Project. A estrutura dele (peso e lista «Estrutura LED») continua a contar.
- Apagar o ecrã não apaga o ledwall do 3D: sem ecrã de origem, o ledwall passa a contar pelos seus próprios totais (tiles, potência, peso, área).
- Verificado em código (v. testes): se o ecrã de origem já não existe, a ligação `source` é ignorada.

## Fora de âmbito
Partir ecrãs em zonas; formas LED no 3D (triângulos, quartos de círculo, chão); copiar cablagem ou pattern; sincronização contínua; importar do 3D (fase 6).

## Verificação
Testes de `core/ledsend.ts` (grelha, rejeições, envio, reenvio, posição) e de `report.ts` (sem dupla contagem, estrutura na lista de material); `typecheck`, `typecheck:app`, testes completos (360) e build verificados no PC.
