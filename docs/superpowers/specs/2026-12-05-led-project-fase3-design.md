# LED Project, fase 3 — sinal e power ao vivo, e o que vem a seguir

Estado: **aprovado pelo utilizador** (2026-12-05), com a ordem das fases da secção 8 e o comportamento do test pattern da secção 7. A fase 3 está **implementada** (a aguardar a aprovação final do utilizador); as outras ainda não. Continua a especificação geral `2026-12-05-led-project-design.md`, secções 6 e 7.

## 1. Intenção e porquê

O LED Project passa a ser o sítio onde se **configura** o ecrã LED: peças, sinal (portas, backup, controladora) e corrente (circuitos), tudo calculado ao vivo. O que se configura aqui tem de chegar **sem retrabalho** a três sítios:

- ao **Diagrama**, para o utilizador montar depois o diagrama de fluxo do sinal com os ecrãs tal como estão no LED Project (cabinets, portas de dados e de backup);
- à **cena 3D**, como ledwalls com a mesma cablagem, mantendo o test pattern e a posição que já existem no 3D;
- ao **test pattern**, que se **edita** no LED Project e se vê lá como opção ligável: o canvas de desenho fica como está e, com o test pattern ativo, aparece só o pattern nos cabinets desenhados.

Fase 3 é só o primeiro passo (sinal e power ao vivo, só no LED Project). Diagrama, test pattern e envio ao 3D vêm nas fases seguintes (secção 8), pela ordem que o utilizador pediu.

## 2. Objetivos, não-objetivos, anti-objetivos

Objetivos (fase 3)
- Cadeias de sinal automáticas por ecrã (canto de início, por colunas ou linhas, serpentina), sobre peças livres, incluindo triângulos, quartos de círculo e tiras.
- Carga por porta, controladora(s) necessária(s), limites de entrada, backup, controladoras de reserva.
- Cadeias de corrente por circuito, com a corrente por circuito e avisos.
- Tudo recalculado a cada alteração, com avisos no mesmo painel dos totais.
- Desenho das cadeias por cima das peças (percurso, número da porta, cor por porta ou por circuito).
- Os dados de cablagem guardam-se com os mesmos nomes de campo que a cablagem do 3D (`LedWiring`), para o envio posterior ser um mapeamento e não uma reinterpretação.

Não-objetivos (por agora)
- Editar cadeias à mão peça a peça (fica para uma ronda a seguir; só o modo automático).
- Divisão automática do sinal em fatias por controladora (o utilizador diz quantas controladoras; o 3D já faz a divisão automática, mas só para grelhas).
- Fibra e conversores.
- Exportar ficheiros (VMP, CSV, Resolume, PNG, PDF) e pixel map.
- Qualquer alteração ao código da vista 3D.

Anti-objetivos
- A app não declara segura nenhuma carga, cadeia ou estrutura: mostra o cálculo e os avisos, com a fonte dos dados.
- Valores estimados ou deduzidos continuam marcados como tal.

## 3. Constrangimentos

- `app → pdf → core`; o cálculo é TypeScript puro em `core`, com testes `node:test` escritos antes do código.
- `ledProject` continua independente de `items`. O módulo novo não importa nada de `src/app` nem altera `wiring.ts`; reaproveita só funções puras: `portCapacity`, `inputLimit`, `inputChoices`, `CIRCUIT_LOAD` e o tipo `Corner`.
- Unidades em mm (eixo Y para cima) no modelo; píxeis só no canvas.
- Projetos antigos e projetos sem cablagem abrem como hoje.

## 4. Abordagens consideradas

1. **Módulo novo `ledsignal.ts` para peças livres** (escolhida pelo utilizador). Independente do 3D, sem duplicar o que não precisa.
2. Generalizar `wiring.ts` para peças livres: menos duplicação, mas mexe no 3D. Rejeitada.
3. Só avisos, sem editar as cadeias: incompleta. Rejeitada.

## 5. O desenho

### 5.1 Dados (em `LedScreen`)

`LedScreen.wiring?: Partial<ScreenWiring>`, com os campos do `LedWiring` do 3D, exceto que as cadeias guardam **ids de peças** em vez de índices de tile:

`processor`, `controllers` (0 = as necessárias), `input`, `fps`, `bitDepth`, `dataMode` ('auto'|'manual'), `dataStart`, `dataDir`, `data: string[][]`, `backup` ('none'|'ports'|'processor'), `backupProcessor`, `spares`, `spareProcessor`, `circuitA`, `powerMode`, `powerStart`, `powerDir`, `power: string[][]`.

`screenWiringOf(s)` devolve os valores por omissão (os de `defaultWiring()`); `ledProjectOf` valida e descarta o que não presta. O modo manual existe no modelo para o envio ao 3D, mas a interface da fase 3 só oferece o automático (as cadeias guardadas à mão, se existirem, são respeitadas).

### 5.2 Cadeias automáticas

1. **Linhas.** Com `dataDir = 'v'` agrupam-se as peças por faixa de coluna: peças cujos intervalos em x se sobrepõem de forma estrita ficam na mesma faixa (dois triângulos complementares ficam juntos). Com `'h'`, igual em y. As faixas ordenam-se a partir do canto de início; dentro de cada faixa as peças ordenam-se pelo outro eixo, também a partir desse canto.
2. **Serpentina.** Faixas alternadas invertem o sentido, como `autoChains` do 3D.
3. **Corte em cadeias.** Acumulam-se faixas inteiras enquanto a carga couber na capacidade da porta; uma faixa maior que a capacidade parte-se em troços. Em grelhas regulares o resultado é igual ao de `autoChains`.
4. **Corrente.** Mesmo algoritmo, com a potência máxima das peças contra `tensão da rede × circuitA × CIRCUIT_LOAD` (a tensão vem das definições do projeto).

### 5.3 Carga por porta

A carga de uma cadeia é o **retângulo que envolve** as peças da cadeia, em píxeis do canvas (regra do LEDraw, **a confirmar no VMP**), e mostra-se também a soma dos píxeis das peças. O aviso dispara pelo retângulo. Capacidade por porta = `portCapacity(processor, wiring)`; sem controladora usa-se o valor típico de 650 000 px e avisa-se.

Com passos diferentes no mesmo ecrã (`mixedPitch`) não há retângulo em píxeis fiável: usa-se a soma e avisa-se.

### 5.4 Controladoras e backup

- Unidades principais = o maior entre `ceil(última porta usada ÷ ethPorts)`, `ceil(píxeis totais ÷ maxPixels)` e `controllers` pedido.
- A cadeia *i* ocupa a porta *i* do sistema. Cada unidade recebe o recorte formado pelas peças das suas cadeias; avisa-se se o recorte excede píxeis, largura ou altura de entrada (`inputLimit`).
- Backup 'ports': a cadeia *i* ganha a porta de backup `(nº de portas principais + i)`; 'processor': controladora espelho, com o aviso de capacidade se o modelo for outro. Reservas: só contam e listam.

### 5.5 Resultado (`analyzeScreen`)

Devolve por ecrã: cadeias de sinal (peças, carga em px pelo retângulo, soma, uso, saltos), cadeias de corrente (peças, W, A, uso, saltos), unidades (recorte e pixels), backup, reservas e avisos separados: `warnings` (sinal e gerais) e `powerWarnings` (circuitos). Saltos = peças consecutivas que não se tocam. Avisos: porta acima da capacidade, circuito acima da capacidade, peça sem sinal ou sem corrente, saltos, falta de controladora, entrada acima do limite, dados de controladora de fonte secundária, peças com cabinet em falta.

### 5.6 Interface (separador LED Project)

- A vista do centro ganha as opções "Sinal" e "Power", que desenham o percurso das cadeias, com setas, número da porta ou do circuito e cor por cadeia, por cima do desenho em mm.
- O painel da direita ganha "Sinal" (controladora, fps, bits, entrada, canto, direção, backup, reservas, tabela de portas com barra de uso) e "Power" (disjuntor, canto, direção, tabela de circuitos). Os avisos juntam-se aos que já existem.
- Tudo atualiza a cada alteração e entra no desfazer/refazer do projeto.

## 6. Ligação ao Diagrama (fase seguinte)

Novo tipo de nó `ledscreen`, ligado a um ecrã do LED Project (não a um item da cena): rótulo com os cabinets (`MG10 1.9 × 8 · MG12 × 2`), portas de dados e de backup vindas de `analyzeScreen`. Aparece na lista de elementos para acrescentar e entra no diagrama base (fonte → controladora → ecrã). Os nós `ledwall` do 3D continuam como estão.

## 7. Test pattern e envio ao 3D (fases seguintes)

- **Test pattern no LED Project** (decisão do utilizador): é aqui que o pattern se edita, com as mesmas opções do `LedPattern` do 3D (xadrez, barras, cinzentos, gradiente, cor por porta ou circuito, etiquetas), e tem um interruptor ligar/desligar. O canvas de desenho mantém-se como hoje; com o pattern ligado, o centro mostra apenas o pattern, desenhado nas formas reais das peças. No 3D o test pattern é só ligar/desligar: mostra o pattern configurado no LED Project para esse ledwall, sem edição própria (o editor atual do 3D passa a ler o do LED Project nos ledwalls enviados).
- **Enviar para o 3D (só grelhas, confirmado):** cada zona retangular de peças iguais torna-se um ledwall do 3D (`panel`, `cols`, `rows`) com a cablagem mapeada de ids para índices de tile e o pattern copiado. Reenviar mantém posição e rotação do 3D. O que o ledwall do 3D não representa — **triângulos, quartos de círculo, tiras, chão** e ecrãs que se partem em várias zonas — fica num relatório como "não enviado". Enviar essas formas **exatamente** exige o item novo "forma LED" no 3D, que mexe no código do 3D e só se faz com aprovação expressa.

## 8. Ordem das fases (confirmada pelo utilizador)

3. Sinal e power ao vivo no LED Project (este documento).
4. Diagrama (nós `ledscreen`) e test pattern no LED Project.
5. Enviar para o 3D (retângulos), com relatório do que não foi enviado.
6. Detect, importar do 3D, pixel map e exportações, LEDFLOOR, "forma LED" no 3D (se aprovado), Show Live.

## 9. Decisões minhas (a rever)

- Só modo automático na interface da fase 3; o manual fica para depois.
- Faixas de peças agrupadas por sobreposição estrita dos intervalos; peças fora de alinhamento fundem faixas.
- Divisão por controladoras manual (número pedido), sem fatias automáticas nem fibra.
- Retângulo envolvente como regra de carga, com a soma ao lado, até confirmar no VMP.
- Nó `ledscreen` entra no diagrama base e na lista de nós.

## 10. O que fica ao construtor

Nomes internos, estrutura dos ficheiros (`src/core/ledsignal.ts` mais testes), disposição exata dos controlos, cores das cadeias (reaproveitar `CHAIN_COLORS`). Testes mínimos: grelha regular igual ao `autoChains`; peças complementares na mesma faixa; ecrã vazio; uma peça; sem controladora; cabinet em falta; passos mistos; peça rodada 90°; porta acima da capacidade; circuito acima da capacidade; várias unidades.
