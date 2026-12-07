# Smart Sim Tool

[![versão 1.8.0](https://img.shields.io/badge/vers%C3%A3o-1.8.0-ffb020)](https://github.com/sharillas/Smart-Sim-Tool/releases/latest)
[![licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-2ea44f)](LICENSE)
![Windows](https://img.shields.io/badge/Windows-instalador-0078D4)

![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6?logo=typescript&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-ES2022-F7DF1E?logo=javascript&logoColor=black)
![HTML5](https://img.shields.io/badge/HTML5-E34F26?logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-1572B6?logo=css3&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-0.170-000000?logo=threedotjs&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-33-47848F?logo=electron&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-22-5FA04E?logo=nodedotjs&logoColor=white)

Simulação 3D de projection mapping, ledwalls e projeção imersiva, com desenho técnico em PDF.

## Capturas de ecrã

| Cena 3D — ledwalls, box truss e estrados | Projeção — modo Luz, com blend de dois projetores |
|---|---|
| ![Cena 3D com ledwalls, box truss e estrados](docs/screenshots/cena-3d.png) | ![Modo Luz com dois projetores em blend](docs/screenshots/projecao-luz.png) |
| **Cablagem LED — portas de sinal por controladora** | **Diagrama de sinal gerado a partir da cena** |
| ![Cablagem LED](docs/screenshots/cablagem-led.png) | ![Diagrama de sinal](docs/screenshots/diagrama.png) |

PDF técnico (A3), exportado pela aplicação:

| Folha 1 — apresentação | Folha 2 — vista 3D em traço |
|---|---|
| ![PDF: apresentação](docs/screenshots/pdf-apresentacao.png) | ![PDF: vista 3D em traço](docs/screenshots/pdf-vista-3d.png) |
| **Estrados — alçado, planta e lista de material** | **Cablagem LED — sinal, corrente e controladoras** |
| ![PDF: estrados](docs/screenshots/pdf-estrados.png) | ![PDF: cablagem LED](docs/screenshots/pdf-cablagem-led.png) |

## Experimentar já

Abre **`dist/SmartSim.html`** com duplo clique (Chrome ou Edge). Não precisa de instalar nada.

- Clica num elemento para o selecionar; arrasta as setas para o mover. `W` mover, `E` rodar, `F` enquadrar, `Del` apagar, `Ctrl+Z` anular.
- **Cobertura / Lux / Luz** muda o que as superfícies mostram. Em **Luz** cada projetor projeta o seu test pattern na cena, com sombras, warp e blend nas zonas partilhadas; o painel no canto escolhe o conteúdo (test pattern, branco ou cor), a exposição e o blend.
- **Cone / Feixe** mostra as linhas do cone de projeção e o feixe de luz que sai da lente.
- No modo **Luz**, o conteúdo **Grelha de alinhamento** projeta uma grelha fina na cor de cada projetor, com a zona de overlap a laranja, para acertar geometria e overlaps. Com um projetor selecionado (ou no modo Luz) aparecem as **cotas de overlap** em píxeis e em metros/centímetros, também nos Resultados.
- **Projetores em retrato**: com o projetor rodado ±90° (roll) — ou escolhendo a **Orientação do conteúdo** — o test pattern, a grelha, o overlap, o blend e as medidas em píxeis passam para retrato (por ex. 2400×3840) e ficam direitos na superfície. Botões rápidos **Retrato +90° / −90° / Paisagem**. Os test patterns exportam no raster nativo (conteúdo já rodado) ou direitos, para media servers que rodam a saída.
- **Medidas** (barra de cima): **Régua** (R) mede entre dois pontos e cola às lentes, cantos das telas e pontas das medidas (Shift = horizontal, Ctrl = vertical); o **olho** mostra/esconde medidas e cotas; **Medir ponto** (M) mostra as coordenadas, a luz e o píxel de cada projetor nesse ponto. As medidas ficam guardadas no projeto.
- **⚙ Definições** (Ctrl+,): placa gráfica e backend, qualidade, sombras, limite de FPS, unidades, intensidade dos feixes, monitor do sistema, predefinições e diagnóstico. No canto inferior esquerdo, o monitor mostra GPU, CPU, RAM, versão e as barras de utilização (GPU/CPU/RAM/FPS; na app instalada).
- **Projetor** — além de lente, zoom e shift: **Repor shift / zoom / tudo**, **Warp / Keystone** (keystone H/V ou 4 cantos, **Keystone automático** que endireita a imagem na superfície, com a resolução útil que sobra) e **Test pattern…**, que pré-visualiza e exporta o PNG à resolução nativa de cada projetor (ou todos num ZIP), com as zonas de overlap a laranja e a rampa de blend opcional.
- **Modelo 3D (OBJ)…** importa um modelo como superfície de projeção (também por arrastar o ficheiro). As unidades são detetadas pelo tamanho e corrigem-se com a escala; o modelo recebe luz pelas duas faces e faz sombra.
- **Pixel map LED** — no ledwall, **Pixel map / test pattern…** gera a imagem à resolução real do ledwall: xadrez por painel (2 a 4 cores), barras de cor, degraus de cinzento, rampa ou cor sólida para píxeis mortos; painéis numerados («coluna, linha» ou «porta·n.º»), pintados pela porta de dados ou pelo circuito, com o percurso do cabo; guias (grelha, contorno, centro, diagonais, círculos) e nome/resolução ao centro. Fica guardado com o ledwall, aparece na vista 3D e exporta em PNG (ou todos os ledwalls num ZIP).
  **Sinais dinâmicos** para testar sync e quebras de sinal: varrimento horizontal, vertical, radar (roda a partir do centro) ou círculo (abre do centro), rotação de hue e relógio HH:MM:SS:FF com contador de frames — pelo relógio do sistema, por isso várias saídas ficam em fase. **Saída em ecrã inteiro** abre o ledwall píxel a píxel no monitor ligado ao processador LED (A alterna 1:1 / ajustar) e **Gravar vídeo** grava um ciclo em MP4.
  **Canvas LED / Resolume…** (no formulário do projeto) monta todos os ledwalls num só raster — automático pela posição na sala ou arrastando na pré-visualização — com varrimento, hue e relógio no canvas inteiro, PNG, saída em ecrã inteiro, vídeo e **XML de Advanced Output para o Resolume** (uma slice por ledwall).
- **Projeção** (aba entre «Cena 3D» e «LED Project») — planeia a projeção de cada superfície (tela, cilindro, sala, modelo OBJ): a superfície desenvolvida em 2D com a imagem de cada projetor, as zonas de overlap a laranja e o que fica por cobrir a vermelho, cotas em metros e em píxeis, e uma tabela editável (modelo, lente, zoom, shift, **distância de projeção**, posição e rotação, orientação) que altera a mesma cena que a aba 3D, com anular/refazer. O **panorama** é a grelha de alinhamento em sinal (resolução automática ou manual, passo, cotas, nomes, contornos, overlaps, rampa de blend, barras de cor) e exporta-se em PNG; cada projetor tem o seu **PNG no raster nativo**, com blend já aplicado ou só o recorte, e o **ZIP** leva ainda o `projecao.json` com a posição de cada projetor no panorama. **Enviar para a saída** abre o panorama ou o raster de um projetor numa janela sem menus, a 1:1 a partir do canto superior esquerdo, para ligar a um projetor por uma saída de vídeo. Também planeia arrays de projetores sobre a superfície. O PDF leva uma folha «Projeção — <superfície>» à escala, com os contornos, overlaps hachurados e cotados, e a tabela de projetores.
- **LED Project** — ambiente 2D para planear ecrãs LED: escolhe um cabinet (YES TECH, Traulux, Unilumin… ou um genérico teu, que podes criar, copiar, importar e exportar), clica no desenho para o colocar e vê ao vivo o tamanho, a resolução, o peso, a potência e o canvas total. Além de retângulos há triângulos, quartos de círculo e tiras, com rotação e espelho. As vistas **Design**, **Canvas**, **Signal**, **Power**, **Portas** (cadeias de sinal e de power montadas à mão) e **Pixel map** mostram o ecrã, que se constrói peça a peça ou por blocos (cabinets ou metros) e se move inteiro. O sinal parte-se em regiões iguais de até 4096 × 2160 px (HDMI 2.0 / DP 1.4), uma por controladora, com as portas cheias, vertical de baixo para cima (horizontal se gastar menos portas) e tudo configurável por ecrã. Os ecrãs com a mesma cablagem de sinal partilham o corte sobre o canvas inteiro, mesmo com espaços No Content entre eles (7680 px → 2 × 3840) (o mesmo n.º de píxeis por controladora, que pode servir partes de vários ecrãs) e cada ecrã pode ter um espaço em mm antes dele. A vista **Criativos** mostra o canvas para os criativos de GFX (Resolume, Pixera), com blocos coloridos, cotas encadeadas e os intervalos como «No Content», ou no formato final, e o PDF leva as duas folhas. O **Canvas** leva as cotas em píxeis (cada ecrã, o conjunto, a altura e cada source A, B… na sua cor, com a borda da região); no Pixel map cada controladora tem a sua borda e a legenda `Source A · Controladora #1 · 4096 × 2160 px`, com a borda e a etiqueta na cor da source (A, B…), por cima das réguas. Nas restantes: no Signal cada cabinet leva `P1·05` (porta·posição), o cabo tem setas, a entrada de cada cadeia leva `P1 in` e o backup aparece a tracejado rosa com `B·P1 in`; no Power cada circuito leva `C7·01` e a etiqueta `C7 · L1` na cor da fase; o PDF leva folhas de canvas com cotas, de pixel map com a distribuição do sinal, e de sinal e corrente por ecrã, desenhadas exatamente o mesmo, sobre fundo branco. Ao arrastar, os cabinets encostam aos vizinhos sem folgas (Alt desliga o snap). O botão **Test pattern** mostra no centro só o pattern do ecrã (xadrez, barras, cinzentos, rampa, cor sólida, por porta ou por circuito, com etiquetas e percurso do cabo), recortado às formas das peças, com sinais dinâmicos (radar, círculo, barras, hue, relógio). No **Diagrama**, a lista «Do LED Project» e «Gerar a partir da cena» põem os ecrãs como nós com as portas calculadas, ligados às controladoras. Não mexe na cena 3D.
- **Sinal e corrente** (só no LED Project e no Diagrama) — cada ecrã mostra as portas de sinal e os circuitos CE sobre as suas peças reais, com controladora, backup e reservas. A cena 3D já não tem cablagem: os ledwalls do 3D são só geometria e test pattern.
- **Diagrama** — esquema de sinal. Clica num equipamento para o acrescentar e arrasta-o para o mover. Para ligar, arrasta de uma saída para uma entrada; arrastar a ponta de um cabo já ligado muda-o de porta. **Gerar a partir da cena** cria o esquema base.
- **Editar equipamento** — o ✎ na lista, ou **Editar equipamento…** no nó selecionado, muda as portas e os dados de qualquer equipamento, incluindo a capacidade das controladoras LED. **+ Novo equipamento** cria um de raiz. As alterações ficam na biblioteca deste computador e vão também dentro dos projetos que as usam. **Repor original** volta à base de dados.
- **Exportar PDF técnico** gera o desenho A3.
- **Guardar / Abrir** usa ficheiros `.ssim.json` (também podes arrastar um ficheiro para a janela).
- **Bloco A:**
  - **Lens shift trancado** à gama real da lente: valores fora são corrigidos, com aviso, ao escrever, ao trocar de lente/projetor e ao abrir projetos antigos. Há aviso quando V e H combinados passam o losango da lente.
  - **Ledwall por metros:** escreve a largura e a altura pretendidas e vê painéis, tamanho real, píxeis e peso antes de aplicar.
  - **Distâncias entre ledwalls** (base ao chão, ao ledwall da direita e por cima), nos resultados e no PDF.
  - **Ligação para o software da controladora** (Cablagem LED): CSV por painel e pela ordem do cabo, com X/Y em píxeis, nos termos do NovaLCT, Tessera, LEDVISION ou genérico.
  - **Exportar para media servers** (formulário do projeto): cena 3D em OBJ com UV (superfícies e ledwalls) e lista de projetores em CSV.
  - **Gravação automática:** o projeto volta a abrir como ficou (Definições → Predefinições).
  - **Setas movem o objeto selecionado**, relativas à vista: ← → lados, ↑ ↓ altura, Page Up/Down fundo e frente; Shift × 10, Alt fino.
  - **Botão direito na lista:** ver informação (com Copiar texto), duplicar, mudar o nome, focar, ligar/desligar, ocultar, trancar, test pattern / pixel map e apagar.
  - **🖥 3D noutro ecrã:** a vista 3D em ecrã inteiro no outro monitor, a seguir a câmara (L liga/desliga a legenda).
- **Bloco B — LED de produção:**
  - **Controladoras Brompton** (Tessera SX40, S8, S4, M2) e **Colorlight** (X20, X16E). Os dados vêm de revendedores e estão marcados como secundários, com aviso.
  - **Backup do sinal:** anel pelas portas livres da mesma controladora, ou controladora espelho. O cabo de backup liga ao último painel de cada cadeia e aparece no desenho («B»), no CSV, no PDF e na lista de material.
  - **Quadros elétricos** (LED Project → Power, e Diagrama → Power):
    - quadros trifásicos de 125, 63, 32 e 16 A, que recebem da rede exatamente a sua corrente, com as saídas do stock (125 A: 6 CE, 4 Socapex, 3 Schuko, 2×32 A, 1×63 A; 63 A: 6 CE, 3 Socapex, 2 Schuko, 2×32 A; 32 A: 12 CE, 4 por fase);
    - cada Socapex leva 6 canais de 16 A (2 por fase) no polvo L1-CH1 … L3-CH6, que seguem em cabo CE para o primeiro cabinet;
    - os circuitos CE de todos os ecrãs ligam-se sozinhos à fase mais leve, ou à saída escolhida para cada circuito; aviso se o projeto usar mais quadros do que há em stock;
    - carga por fase, com aviso acima de 80 %;
    - os quadros e os cabos entram na lista de material.
  - **PDF:** folhas de montagem grandes por ledwall:
    - sinal: porta · ordem, setas, IN e B;
    - corrente: circuito · ordem, cor da fase, quadro e saída na entrada, amperes;
    - e uma folha dos quadros, com barras de carga por fase.
  - **NDI** (só na app instalada): o botão **NDI** nas janelas de pixel map e do Canvas LED cria uma fonte NDI na rede.
    - Usa o NDI Tools ou o NDI Runtime instalado no PC, carregado com o koffi; não inclui o SDK.
    - Continua a enviar com a janela fechada, até se parar.
- **Bloco C — projeção avançada:**
  - **Truss** (Adicionar → Truss): Prolyte H30V, X30D e H40V; Global Truss F34 e F33; reta ou curva.
    - Divide-se em segmentos de catálogo e entra na lista de material e no peso.
    - Mostra os projetores pendurados (a menos de 0,8 m do eixo) e o peso deles.
    - Medidas e pesos indicativos, de revendedores: confirma no catálogo e as cargas com um rigger.
  - **Array de projetores…** (Adicionar):
    - colunas × linhas (ou colunas automáticas), overlap, stacking;
    - distância fixa, ou automática com uma distância máxima: escolhe a lente mais longa que cabe;
    - todos à mesma altura (usa lens shift) ou cada um à altura da sua imagem;
    - truss reta ou curva (no cilindro) por cima; em cúpula faz um anel no centro.
  - **Ajuste automático ⚡** na truss: divide a superfície pelos projetores pendurados e escolhe lente, zoom, shift e inclinação. Prefere shift a inclinar.
  - **Vinheta e uniformidade:**
    - a luz cai nas bordas da lente (85 % nos cantos, sem dados do fabricante), com a média dos lúmenes ANSI mantida;
    - resultados com uniformidade mín./média e densidade de píxeis;
    - desliga-se nas definições do projeto.
  - **Foco** (modo na vista 3D):
    - mostra o desfoque de cada ponto em píxeis, com foco automático no centro ou à distância escrita;
    - os resultados dão a profundidade de campo e a % nítida;
    - é uma estimativa: chip ~0,7" e lente f/2 quando não há dados.
  - **WATCHOUT (MPCDI):** ficheiro `.mpcdi` (MPCDI v2, perfil 2D) com o warp (`.pfm`, grelha até 32×32) e o blend (`.png`, gama 2,2) de cada projetor; uma superfície por buffer.
  - **PIXERA ao vivo…** (só na app instalada):
    - lê os projetores do PIXERA pela API nativa (JSON-RPC por TCP, porta 1400, `0xPX`);
    - envia posição, rotação, throw ratio, lens shift e resolução aos que têm o mesmo nome;
    - as unidades e os eixos são configuráveis porque ainda não foram confirmados num PIXERA real.
- **Bloco D — apresentação ao cliente** (botão **🎬 Show**):
  - **Conteúdo nas superfícies:** imagens, vídeos, uma demo animada ou cores aparecem através dos projetores no modo Luz, com blend, sombras, vinheta e brilho reais.
  - **Timeline:**
    - arrastar para mover, puxar as pontas para aparar;
    - encaixe (encher, caber, esticar), escala, rotação, desvio, opacidade, velocidade, fades, repetição;
    - camadas (o clip de cima tapa o de baixo) e superfície de cada clip.
  - **Ambiente:** noite, penumbra, dia ou a luz do projeto; o dia lava o contraste da projeção, como na obra.
  - **Ficheiros:** as imagens ficam guardadas no projeto (até 2048 px); os vídeos não, e ao reabrir o projeto pede-se o ficheiro outra vez.
  - **Gravar vídeo:**
    - MP4 H.264 (ou WebM se o sistema não tiver H.264), de HD a 4K, 25/30/60 fps, com qualidade escolhida;
    - câmara atual ou órbita automática, e legenda;
    - grava em tempo real, por isso a janela tem de estar visível.
- **Bloco E — estrutura dos ledwalls** (formulário do ledwall → Estrutura):
  - **Suspensa:**
    - fly bars de 0,5 ou 1 m (um ponto cada) e fixação com clamp, adaptador do fabricante ou olhal + manilha + estropo;
    - pontos livres ou pendurada numa truss, que passa a contar com a carga do LED;
    - motores automáticos (no máximo 4 m entre eles na truss) ou à mão.
    - Verifica o máximo de painéis suspensos, a WLL do elo mais fraco e a carga por motor (fator dinâmico 1,2).
  - **No chão (ground stack):**
    - base plates de 0,5 ou 1 m e stacks (escoras) a cada 2 m no máximo, com lastro;
    - verifica o derrube com a carga horizontal × 1,5 (10 kg/m² no interior por omissão) e o lastro ≥ peso do LED;
    - sugere o lastro mínimo e dá a carga por pé e por m² no chão.
  - **Veredicto:** «Estável (cálculo indicativo)», «NÃO SEGURO» ou «Por confirmar» (quando faltam os máximos do fabricante, que se escrevem à mão).
  - **Desenho e documentação:** fly bars, estropos, motores, base plates, escoras e lastro na vista 3D; folha «Estrutura» por ledwall no PDF; ferragens na lista de material.
  - **Aviso:** ferragens genéricas, com pesos e WLL típicos. É uma verificação indicativa, que não substitui o manual do fabricante, um rigger certificado / engenheiro nem as regras do local.
- **Extras (1.0):**
  - **Projeção:**
    - **Filtro de projetores:** por texto, marca, fluxo mínimo e resolução.
    - **Resolume (projeção):** um ecrã por projetor, à sua resolução, com a slice da parte do conteúdo que ilumina e um warper 5×5 calculado da simulação.
    - **Superfícies prontas:** **Sala imersiva…** (paredes, chão e teto virados para dentro) e **Fachada…** (uma superfície por andar ou uma só).
  - **LED:**
    - **Vista de frente 2D:** cotas em m e px, altura ao chão, numeração e o painel por baixo do rato (coluna, linha, intervalo de píxeis, porta).
    - **Controladoras…:** todas as controladoras do projeto, cada uma com a sua cor, e as portas pintadas pela cadeia.
    - **Biblioteca de quadros elétricos:** ★ guarda um quadro; acrescenta-se a outro projeto; exporta e importa em JSON.
    - **Numeração a partir de baixo:** «1.1 em baixo à esquerda» no pixel map.
  - **Interface:**
    - painéis laterais que se alargam a arrastar (duplo clique repõe);
    - reordenar a lista da cena a arrastar;
    - destaque e etiqueta ao passar o rato na vista 3D.
- **1.0.1:** o diagrama de sinal gerado mostra o backup. O ledwall ganha as entradas «Backup» (último painel de cada cadeia), ligadas às controladoras espelho («(backup)») ou às portas de backup da mesma controladora.
- **1.0.2:**
  - **Traulux Spider:** o ground stack dos ledwalls Traulux T-Rent MiniLED (reto e Flex) usa o sistema do fabricante, medido nos desenhos CAD:
    - base de chão de 120 mm por baixo da 1.ª linha;
    - por coluna, um pé traseiro de 850 mm (2 tubos Ø50, pé nivelador a 740 mm) e uma torre em escada Ø50 (240 mm entre tubos, módulos de 1040 mm);
    - um braço por linha e tubos de travamento entre torres;
    - no 3D, no cálculo de derrube e lastro, no material e no PDF. Os pesos das ferragens são estimativas.
  - **Traulux Flex:** dados da ficha da Charmex (7,8 kg, 80 mm, 1300 nits, 135 / 40,5 W) e aviso quando o ângulo não é um dos do fecho de curva.
  - **Interface:** barra de cima com o menu «Ficheiro» e as ferramentas da vista dentro do 3D, sem scroll horizontal; colunas laterais sem scroll horizontal.
  - **Régua:** snap a vértices, meios, centros, arestas, juntas LED e grelha (Alt = livre).
- **1.0.3:**
  - **Prolights OX:** OmegaPix 26BE / 39T e Unilumin Upad III (o mesmo chassis, novo na base de dados) usam as ferragens do fabricante, medidas nos desenhos:
    - OXHGB01 / OXHGB02 como ground bar (1.ª linha a 163 mm) e como fly bar (um olhal por coluna);
    - apoios traseiros OXCJB de 1 m com os quadros OXBS21 / OXBS41 empilhados e um ligador OXBSC por linha;
    - apoios a 1,5 m por defeito (editável: 1 a 3 m).
  - **Lastro em discos:** discos de ferro de 10 kg (Ø300) no suporte feito na casa, em cima de cada pé traseiro — Prolights, Traulux Spider e genérico. Regra: 1 m de ledwall = 2 discos, 2 m = 3, 3 m = 4…; editável ou em kg.
- **1.0.4:**
  - **Stacks de 2 em 2 m:** pé + estrutura + pesos no máximo a cada 2 m (Traulux Spider e Prolights OX), editável de 1 a 3 m.
  - **Controladoras em stock:** MX40 Pro, MCTRL4K e MCTRL R5 com os dados dos manuais NovaStar; novo conversor de fibra CVT4K-S.
  - **Backup e redundância:** controladora de backup de outro modelo e controladoras de reserva, no material, no diagrama e nos PDFs.
  - **Diagrama:** portas do ledwall editáveis; ligações retas com troços arrastáveis e dobras (duplo clique), também no PDF.
  - **Sala / pavilhão:** largura, comprimento, pé-direito, paredes e teto no 3D e nos desenhos.
  - **Estrados Prolyte StageDex:** Topline, Basicline, GM5 e GMF, com pernas, EasyRail, escada, peso, carga e material.
- **1.0.5:**
  - **Fibra:** controladora (MCTRL4K, MCTRL R5, MX40 Pro) → fibras LC duplex (SFP) → NovaStar CVT4K-S (single mode) ou CVT4K-M (multimode) → Ethernet aos painéis, com fibras de backup; no material, no diagrama e no PDF.
  - **Canto Traulux:** arco real de 90° (96 × 192 px), encaixa entre dois ledwalls retos.
  - **Traulux suspensa:** as barras Spider do chão em cima de cada coluna, com conector para manilha, estropo, cabo de aço ou clamp.
- **1.1.0:**
  - **Vista 3D sem etiquetas:** os nomes por cima dos objetos saíram; ficam na tooltip ao passar o rato (com o cadeado dos trancados), na lista da cena e no PDF.
  - **Projetores Barco:** UDM-4K22, F80 (Q7, Q9, Q12, 4K7, 4K9, 4K12), FLM-HD20, FLM-R22+, RLM-W14 e HDX-W14.
  - **Lentes compatíveis:** cada projetor só mostra as lentes que a Barco dá para ele, com o throw ratio do seu chip — GLD no F80 (0.85–1.06 a 2.12–3.18; 0.8–1.0 a 2.0–3.0 no chip de 2716×1600) e TLD+ nos restantes, incluindo a TLD+ 1.2 fixa.
  - **Frame de rigging:** UDX Frame (27 kg), UDM Multifunctional Frame (23 kg), F80 Adjustable Rigging Frame (23,2 kg) e o quadro integrado do FLM. Ligado por omissão em cada projetor; soma ao peso, à carga da truss, ao material e aparece no desenho.
  - **3D por chassis:** UDX, UDM, F80, FLM, RLM e HDX com forma própria, às medidas oficiais.
- **1.2.0:**
  - **Estrutura truss:** box de 4 pernas ou pórtico de 2 pernas em Prolyte X30V, H30V ou H40V, a partir de largura × profundidade × altura. Gera pernas, vigas, cantos (C012 / C003 ou box corner) e bases de chão; mostra as medidas reais com comprimentos de catálogo, a altura livre e o vão livre.
  - **Peças soltas:** cantos C003, C012, C016, C017 e C020, box corner com attachments e base de chão, nas séries 30V e 40V. Encaixam pelas pontas ao arrastar (Alt = livre) e cada ponta livre tem «Acrescentar aqui» para criar um troço, canto ou base já encaixado.
  - **Converter em peças soltas:** a estrutura passa a troços, cantos e bases independentes, para alterar ou acrescentar.
  - **Material e pesos:** cantos, bases, attachments e ligações (CCS6-600, CCS6-603, CCS6-605) na lista de material; peso próprio, carga pendurada e estimativa de carga no chão por perna.
  - **Truss:** X30V nova; visto «Vertical» para pernas; os ledwalls e o ajuste automático de projetores aceitam as vigas das estruturas.
  - **Sala / pavilhão:** chão, paredes e teto recebem projeção.
- **1.8.0 — LED Project: ecrãs, portas manuais e menus:**
  - **Mover o ecrã inteiro:** botão «Mover ecrã» (ou Shift+arrastar) no Design, com o canto na grelha de 50 mm e as peças sempre encostadas; posição X/Y editável e «Origem» no painel direito.
  - **Construir bloco:** por colunas × linhas ou por metros (arredonda ao cabinet inteiro mais próximo, com o tamanho real e a resolução à vista) e «Adicionar» ao ecrã ativo ou a um ecrã novo.
  - **Portas manuais:** vista «Portas» para sinal (S) e power (CE). «Editar manualmente» parte das portas automáticas; clicar ou arrastar sobre as peças junta-as, por ordem, à porta ativa (clicar numa peça da porta, ou Alt/Ctrl, tira-a). Inclui + Porta, Inverter, Apagar, Limpar e Voltar ao automático.
  - **Test pattern com sinais dinâmicos:** radar a partir do centro, círculo, barras horizontal e vertical, rotação de hue e relógio com frames, no próprio LED Project; o varrimento só passa pelas peças.
  - **Menus do LED Project:** scrollbars finas em toda a app; os títulos dos menus laterais abrem e fecham (estado guardado, com «Recolher tudo / Expandir tudo») e a barra de cima passa a duas linhas.
  - **Diagrama mais fluido:** ao arrastar um equipamento ou um troço de cabo só se refaz o que se mexe, em vez do ecrã todo.
- **1.7.0 — portas, sinal, importação e Show Live:**
  - **Portas RJ45:** cada controladora do LED Project mostra as suas portas como tomadas (principal, backup e livres, com contagem usadas/total), na aba Signal e nas folhas do PDF, e um resumo do ecrã (cabinets ligados, máximo por porta, portas usadas, acima da capacidade).
  - **Alimentação dos projetores:** um steck de 16 ou 32 A por projetor, repartidos por L1/L2/L3, com o quadro mínimo (16/32/63/125 A, fase a ≤ 95 %), na aba Projeção e na folha de PDF.
  - **Aba «Sinal»:** timings CTA-861 e CVT com blanking reduzido, carga por cabo (DVI, HDMI 1.4/2.0/2.1, DisplayPort, SDI) e EDID de 128 bytes em `.bin` ou `.txt`.
  - **Modelos 3D:** além de OBJ, importa glTF/GLB, FBX, STL, PLY e Collada (DAE) como superfície de projeção.
  - **DXF:** planta, alçado e corte em DXF (R12, metros, uma camada por tipo de objeto).
  - **Do 3D para o LED Project:** «Importar do 3D» cria um ecrã por ledwall da cena; ecrãs que não são grelhas (triângulos, quartos de círculo) vão para o 3D como «forma LED».
  - **Chão LED:** MG Dance Floor 4.8 e 5.9 (estimativas) além dos 2.9 e 3.9.
  - **Show Live:** vista no LED Project com a maqueta do canvas a correr um vídeo ou imagem, e exportação de um único HTML para o cliente, com o vídeo embebido e sem ligação à rede.
- **1.6.0 — página de Projeção:**
  - **Aba «Projeção»:** superfície desenvolvida em 2D, tabela de projetores com distância de projeção, panorama com grelha, PNG do panorama, PNG de cada projetor (raster nativo, com ou sem blend) e ZIP com `projecao.json`.
  - **Saída em ecrã inteiro** do panorama ou de cada projetor, à resolução nativa.
  - **PDF:** folha «Projeção — <superfície>» por cada superfície iluminada por projetores.
  - **NovaLCT:** o `.scr` gerado passa a seguir o mecanismo descodificado dos ficheiros do NovaLCT (registo de 17 bytes por cabinet, ordem por coluna e linha, cabeçalho com colunas e linhas), sem lanes estimadas.
- **1.5.1 — sombras na cobertura e grelha de alinhamento:**
  - **A luz pára no primeiro obstáculo:** em Cobertura, Lux e Foco, o que está atrás de uma tela, de um ledwall ou de um estrado fica à sombra (antes a cor do projetor aparecia também na parede por trás da tela). Só a luz que passa ao lado da tela chega ao que está atrás. Os resultados de cada superfície (área coberta, lux) passam a contar com essa sombra. Os objetos ocultos na vista não fazem sombra.
  - **Cobertura em cor ou em grelha:** no modo Cobertura, a caixa do canto escolhe entre «Cor do projetor» e «Grelha de alinhamento» — a grelha de cada projetor na cor dele, com a zona de overlap a laranja, o centro e a moldura da imagem, para alinhar as imagens sem passar ao modo Luz.
- **1.5.0 — PDF técnico reorganizado:**
  - **Folha 1, apresentação:** imagem 3D do projeto tirada da cena (vista de três quartos, com sombras, sem grelha nem ajudas de edição) e um resumo do projeto. Só sai quando o PDF é exportado pela aplicação.
  - **Folha 2, vista 3D em traço:** axonometria de cima, inclinada, desenhada a partir da cena 3D (truss, pernas, escadas, suportes e projetores com a forma real), sem linhas escondidas.
  - **Folhas 3 a 5:** planta, alçado e corte, cada um numa folha inteira e à maior escala que cabe, também tirados da cena 3D, com cotas nos dois eixos, linhas de chamada a tracejado, cada objeto na sua cor e os nomes na legenda.
  - **Folha da cablagem LED:** por baixo de cada ledwall aparecem as controladoras, com as portas em fila e cada porta na cor do circuito que alimenta — porta cheia = MAIN, porta com aro = BACKUP (na cor do circuito que protege), vazia = livre. Com controladoras de backup em espelho, a fila BACKUP fica na caixa da principal.
  - **Folha do sinal LED:** cada controladora com a etiqueta MAIN e, havendo controladora de backup, a de BACKUP por baixo, ligada à fonte e ao ledwall; ao lado, uma linha por circuito com a porta MAIN, a porta de BACKUP, tiles e carga.
  - **Folha de estrados** (só se houver): alçado em cima, a toda a largura, e planta por baixo, cada um à sua escala; cotas dos palcos e das escadas (largura e quanto saem do palco); a lista ao lado tem só descrição, referência e quantidade, e as pernas dos estrados passam a chamar-se «pés». **Folha de truss** (só se houver) logo a seguir. Depois vêm a cablagem LED, os quadros, o diagrama e os mapas.
  - **Desenho em traço:** cada peça leva um contorno escuro e as diagonais do truss entram no desenho, para os tubos, cantos, pés e corrimões não ficarem esbatidos.
  - **Lista de material por categorias:** Projeção, Truss, Estrados e escadas, Ledwall, Power (com os circuitos de cada ledwall) e Sinal e outros, cada uma na sua tabela.
  - **Nomenclatura:** «ledwall» (masculino) em vez de «parede LED», na aplicação e no PDF.
- **1.4.0:**
  - **Seleção múltipla e grupos:** Ctrl ou Shift + clique (na vista 3D ou na lista) junta objetos à seleção; movem-se e rodam juntos com o gizmo e com as setas, e apagam-se de uma vez. «Agrupar» guarda o conjunto: escolher um objeto do grupo escolhe o grupo todo.
  - **Truss e estruturas — peças calculadas:** ao escolher o tipo de truss e o comprimento (ou a largura, profundidade e altura de um box truss), o formulário mostra logo os troços de catálogo, cantos e bases necessários, com a cor e o peso de cada um.
  - **Estrados:** tampo em madeira ou forrado a alcatifa de uma cor (entra em m² na lista de material); estrados sem pés, assentes no chão; escada com ou sem corrimões.
- **1.3.0:**
  - **Várias controladoras por ledwall:** em «Cablagem LED» escolhe-se o n.º de controladoras e o sinal de entrada (conector da ficha — HDMI 2.0, DP, DVI, SDI — ou o limite da fonte: 4K standard ou Full HD por saída). O ledwall divide-se em fatias de colunas, uma por controladora, e cada uma mostra o recorte de imagem que tem de receber. Se o ledwall não couber na entrada de uma controladora (píxeis, largura ou altura, a contar com o frame rate), a divisão é automática.
  - **PDF — cablagem LED numa folha:** sinal e corrente de todos os ledwalls na mesma folha (mais folhas só acima de quatro ledwalls). As folhas de montagem, um ledwall por folha, passam a ser opcionais (Projeto → «PDF: juntar folhas de montagem»).
  - **PDF — sinal das fontes às controladoras:** uma linha por controladora, com a saída da fonte, a resolução e o recorte, a ocupação da entrada, as portas e a zona do ledwall.
  - **Truss por cores:** cada medida de troço e cada tipo de canto ou base tem a sua cor, igual no 3D e no PDF.
  - **Escadas dos estrados:** largura, desvio no lado e dois tipos — módulos de escada de 1 m × 20 cm empilhados até à altura do palco (profundidade do degrau de 20 a 40 cm), ou degraus feitos com estrados em pernas. Contam para o peso e para a lista de material.
  - **PDF — estrados:** folha com os palcos em planta e alçado, cada tamanho de deck na sua cor, escadas, guarda-corpos, lista de peças (decks, módulos, pernas por medida, EasyRail) e a tabela dos palcos.
  - **PDF — cotas:** nas vistas da folha 1, as cotas passam para faixas por fora do desenho (as mais curtas mais perto) e os nomes desviam-se dos textos já postos, para nada ficar sobreposto.
  - **PDF — estruturas:** folha com a truss em planta e alçado, lista de peças com a cor de cada uma, códigos, quantidades e pesos, e as cargas por perna de cada estrutura.

`docs/exemplo-desenho-tecnico.pdf` é o PDF do projeto de demonstração.

## Gerar o instalador Windows

Duplo clique em **`gerar-instalador.bat`**. Descarrega um Node.js portátil para a pasta `.tools`, instala as dependências e gera o instalador em `release\`. Tudo fica dentro desta pasta; não instala nada no disco do sistema. Se falhar, os detalhes ficam em `build-log.txt`.

## Desenvolver

Precisa de [Node.js](https://nodejs.org) 20 ou superior.

```
npm install
npm test            # testes do núcleo de cálculo
npm run build       # gera dist/SmartSim.html
npm start           # abre a app em janela (Electron)
npm run dist        # gera o instalador Windows em release/
npm run pdf         # gera out/demo.pdf a partir do projeto demo
```

`npm run typecheck` verifica o núcleo, o PDF e os testes. `npm run typecheck:app` verifica também a app e a vista 3D.

## Base de dados

**Só equipamento em stock (1.3.0).** A aplicação abre `data/equipment-stock.json`: os 17 modelos de projetor e as 20 lentes de `data/stock.json`, com a quantidade de cada um (mais as lentes incorporadas dos projetores de lente fixa). As listas mostram «stock N» e o projeto avisa quando usa mais unidades do que existem. O catálogo completo continua em `data/equipment.json` (é o que os testes usam) e não vai na aplicação. Para mudar o stock: editar `data/stock.json` e correr `npm run db`.

`data/equipment.json` — 45 projetores, 62 lentes, 12 painéis LED e 21 controladoras e equipamentos AV. Projetores e lentes vêm da db.json do MapSim, mais os de `data/projectors-extra.json` (Sony VPL-F e VPL-P com as lentes VPLL; Barco UDM, F80, FLM, RLM-W14 e HDX-W14 com as lentes GLD e TLD+, os frames de rigging e os patches às lentes TLD+ existentes); os LED estão em `data/led.json` e as controladoras e o equipamento AV em `data/av.json`. Para regenerar:

```
npm run db -- caminho/para/db.json
```

## Documentação

`docs/ESPECIFICACAO.md` — arquitetura, modelo de dados, fórmulas, layout do PDF e roadmap.

## Licença

[MIT](LICENSE). Os dados dos equipamentos (projetores, lentes, painéis LED, truss, estrados) vêm das fichas dos fabricantes e são indicativos: confirma sempre na ficha do fabricante.
