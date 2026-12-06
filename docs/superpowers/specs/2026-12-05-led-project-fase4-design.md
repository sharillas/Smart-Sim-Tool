# LED Project, fase 4 — Diagrama e test pattern

Estado: **implementada**, a aguardar a aprovação do utilizador (2026-12-05). Parte do que o utilizador aprovou na secção 6 e 7 de `2026-12-05-led-project-fase3-design.md`; as escolhas de pormenor abaixo são minhas e estão marcadas.

## 1. Intenção

1. **Diagrama:** os ecrãs do LED Project passam a existir como nós do Diagrama, com os cabinets que têm e as portas de dados e de backup calculadas no LED Project, para depois se montar o diagrama de fluxo do sinal (fonte → controladora → ecrã).
2. **Test pattern:** edita-se no LED Project, por ecrã, com um interruptor ligar/desligar. O desenho (mm e px) fica como está; com o pattern ligado, o centro mostra só o pattern, desenhado nas formas reais das peças. No 3D o pattern será só ligar/desligar (fase 5, ao enviar).

## 2. Não-objetivos

- Sinais dinâmicos (varrimento, hue, relógio) no LED Project: ficam guardados no modelo mas só se editam e vêem no 3D (fase 5).
- Exportar o pattern para PNG, folha de ligação e PDF (fase 6).
- Fibra e conversores no diagrama dos ecrãs.
- Qualquer alteração ao código da vista 3D.

## 3. Diagrama

- `DiagNode.kind` ganha `'ledscreen'`, com `ref` = id do ecrã do LED Project. Os nós `ledwall` do 3D ficam como estão.
- Portas: entrada "Porta" com uma por cadeia de sinal (S1, S2…) e "Backup" com as portas de backup, vindas de `analyzeScreen`; `ledPorts` e `ledBackup` do nó continuam a poder ultrapassar o automático, e as portas à mão (fibra, loop) também.
- Subtítulo: `Ecrã LED · MG10 1.9 × 8 · MG12 2.6 (triângulo) × 2` (o nome do modelo já traz «(triângulo)»).
- "Gerar a partir da cena" cria também, depois dos ledwalls do 3D, um nó por ecrã com peças, com as controladoras (unidades, backup por portas ou por controladora, reservas), ligadas como nos ledwalls, e a fonte a alimentá-las. *(Minha decisão.)*
- A lista "Da cena" ganha "Do LED Project", com os ecrãs que ainda não estão no diagrama.
- Os nós usam o catálogo de cabinets com as peças especiais; como `core` não lê ficheiros de dados, a aplicação regista essas peças ao arrancar (`setSpecialPieces`) e `cabinetList` usa-as por omissão.

## 4. Test pattern

- Dados: `LedScreen.pattern?: Partial<LedPattern>` (as mesmas opções do 3D) e `LedScreen.patternOn?: boolean`; normalizados por `ledProjectOf`.
- Xadrez: a cor de cada peça vem de uma coloração gulosa do grafo de peças vizinhas (arestas partilhadas), com as 2 a 4 cores escolhidas; numa grelha dá o xadrez. "Quadrados por painel" > 1 subdivide cada peça. *(Minha decisão.)*
- Pintar por porta de dados (cores S) ou circuito (cores CE), como no 3D.
- Etiquetas: nenhuma, "coluna,linha" (linha 1 em cima), "coluna.linha" (1.1 em baixo) ou, no modo "porta", `S1·3` (ou `CE1·3` se pintar por circuito). Colunas e linhas contam-se pelas posições distintas das peças.
- Outros modos: barras, cinzentos, rampa e cor sólida cobrem o ecrã inteiro, recortadas pelas formas das peças.
- Guias: contorno das peças, contorno do ecrã, linhas centrais, diagonais, círculo e círculos nos cantos, tudo recortado às peças.
- Percurso do cabo com o número da porta; nome e resolução ao centro. A ficha do fundo não se aplica.
- Interface: botão "Test pattern" no cabeçalho do centro (liga/desliga) e secção "Test pattern" no painel direito com as opções. Nesta fase o pattern é estático.

## 5. Decisões minhas (a rever)

- Gerar também os ecrãs no diagrama base.
- Coloração gulosa para o xadrez em peças livres.
- Etiqueta "porta" segue a cor escolhida (S ou CE).
- Sem animação nem exportação do pattern nesta fase.
