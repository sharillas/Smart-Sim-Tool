# LED Project — especificação de desenho

Estado: especificação aprovada (2026-12-05). **Fases 1 a 4 implementadas** (as fases 1 e 2 já estão em commit local; as fases 3 e 4 aguardam a aprovação do utilizador): separador LED Project com modelo, cabinets genéricos, canvas 2D ao vivo e totais, mais triângulos, quartos de círculo e tiras com rotação de 90° e espelho (a rotação de 45° ficou fora da fase 2), sinal e power ao vivo (fase 3), e nós de ecrã no Diagrama com test pattern por ecrã (fase 4). As fases 5 a 8 ainda não.

## 1. Intenção

O separador "Cablagem LED" passa a chamar-se **LED Project** e torna-se um ambiente 2D completo para planear ecrãs LED, ao estilo do que a app LEDraw (ledraw.app) mostra na sua demo: desenhar o ecrã com peças, ver ao vivo as medidas, o canvas, o sinal, a potência e as portas, e exportar para a controladora e para o media server.

Motivo: hoje o ledwall é uma grelha de painéis iguais, ligada ao 3D. Não permite triângulos, quartos de círculo, tiras nem cabinets de chão (LEDFLOOR), e o canvas só existe num diálogo à parte.

Depois de construído, o LED Project pode **enviar os ecrãs para o projeto 3D**, para completar o projeto do evento.

## 2. Objetivos, não-objetivos e anti-objetivos

Objetivos
- Ambiente 2D independente, com modelo de dados próprio, sem alterar o código da vista 3D.
- Peças: quadrado/retângulo, triângulo (meio quadrado), quarto de círculo, tira; rotação (45°/90°) e espelho. Cabinets de chão (LEDFLOOR) como categoria.
- Ao vivo: cada peça ou ecrã novo atualiza canvas (px), cotas (cm/m), peso, potência, portas, circuitos e carga por porta.
- Todos os cálculos usam os cabinets da BD do projeto (hoje 43 painéis de parede, 31 deles da YES TECH rental) mais cabinets genéricos criados pelo utilizador.
- Detect só por cabinet escolhido: arrastar uma área e preenchê-la com esse modelo.
- Saídas: folha de ligação para o VMP (COEX), CSV de ligação existente, XML do Resolume, pixel map PNG, páginas de PDF técnico.
- Importar ledwalls do 3D como cópia para o LED Project.
- Enviar ecrãs do LED Project para o 3D (secção 7).

Não-objetivos (por agora)
- Enviar configuração para a controladora pela rede e ler de volta (o LEDraw faz isto).
- Gerar projetos `.nprj` ou bibliotecas `.ncp` do VMP.
- Reconhecimento automático de esboços ou fotografias.
- Ecrãs curvos e cilíndricos no LED Project (o 3D atual já trata a curvatura nos ledwalls retangulares).
- Vários pixel pitches no mesmo canvas.

Anti-objetivos
- A app nunca sugere que uma estrutura, um LEDFLOOR ou uma carga é segura. A carga admissível do chão é um dado do fabricante, mostrado com fonte.
- Dados sem fonte são marcados como estimativa, como no resto da app.

## 3. Fontes de referência

- LEDraw (ledraw.app, FAQ e demo de 7 passos): fluxo Sketch, Detect, Design, Signal, Power, Pixel map, Send; carga de porta pelo retângulo que envolve os cabinets; backup por cadeia; slices por controladora.
- NovaStar COEX / VMP: o VMP configura o ecrã adicionando tiles ao canvas, por porta Ethernet, com carga por porta; aceita `.nprj`, `.rcfgx`; não descreve importar layouts de terceiros. A biblioteca `.ncp` vem da NovaStar e não é editável.

## 4. Modelo de dados (proposta)

Novo campo no projeto, `ledProject`, independente de `items`:

- `LedProject { screens: LedScreen[]; customCabinets: CabinetDef[]; canvas: { gap, width, height, layout } }`
- `LedScreen { id, name, pieces: Piece[], wiring, controller, links }`, em que `links` guarda a que ledwalls do 3D foi enviado.
- `Piece { id, cabinet, x, y, rot, mirror }` com `x,y` em mm (origem em baixo à esquerda, Y para cima, como a app).
- `CabinetDef { id, brand, model, kind: 'square'|'rect'|'triangle'|'quarter'|'strip', category: 'wall'|'floor', size mm, res px, weight, power { max, avg }, source, estimate, floor?: { loadKgM2 } }`.

Os cabinets da BD atual são lidos como `CabinetDef` de `kind` retangular. Os genéricos vivem em `ledProject.customCabinets` e podem exportar-se e importar-se em JSON.

**Resolução das peças especiais (regra do utilizador, com um ajuste).** Quando o fabricante não dá os píxeis de um triângulo, setor ou outra peça, calcula-se a partir da medida e do passo, arredondando para inteiros: píxeis = medida ÷ passo. O ajuste é usar o **passo real** da série, e não o nominal: o P1.9 de 500 mm tem 256 px (passo real 1,953 mm), e não 263 como dá 500 ÷ 1,9; o P2.9 tem 168 px (2,976 mm), e não 172. Na prática, escala-se a resolução do cabinet quadrado da mesma série e passo pela razão das medidas (ex.: 250 × 500 mm no P2.6 de 192 px por 500 mm → 96 × 192 px). Estes valores ficam marcados como **deduzidos**, a substituir pelos da ficha quando existirem. Nas peças não retangulares (triângulo, quarto de círculo) a resolução guardada é a da caixa que as envolve, que é o que a controladora conta.

Projetos antigos abrem sem `ledProject` (ecrã vazio). Os ledwalls do 3D continuam a gerar as folhas atuais de PDF até serem importados.

## 5. Ambiente (UI)

Abas: Design · Sinal · Power · Pixel map · Controladoras · Cabinets · Exportar.
Esquerda: lista de ecrãs. Centro: canvas 2D ao vivo, com cotas e labels P1-01, rotação, espelho, snap. Direita: totais ao vivo (tamanho, peso, potência, portas, circuitos) e painel de avisos (portas acima da carga, circuitos acima de 80 %, sobreposições).
Visual no tema escuro atual da app, inspirado na organização do LEDraw, sem copiar o aspeto.

## 6. Cálculo

- Portas: carga = píxeis do **retângulo que envolve** os cabinets da cadeia, buracos incluídos. Regra tirada do LEDraw; **a confirmar** no VMP antes de a afirmar como regra da NovaStar.
- Cadeias: automático (canto de início, por colunas ou linhas, serpentina) sobre o grafo de peças vizinhas; manual por desenho; backup por cadeia (inverso, portas livres, 2.ª controladora), reaproveitando a lógica atual de `wiring.ts`.
- Circuitos: potência por circuito com o fator de carga atual (`CIRCUIT_LOAD`) e corrente por fase.
- Controladoras: BD atual (inclui MX40 Pro, MCTRL4K, MCTRL R5, Tessera, Colorlight).

## 7. Ligação ao 3D (a ressalva)

Opção "Enviar para o 3D" no LED Project:
1. Fase 1: as zonas retangulares de cada ecrã são decompostas em retângulos máximos e criadas como ledwalls do 3D (cols × rows, painel), com nome do ecrã. Peças não retangulares e LEDFLOOR ficam listadas num relatório do envio como "não enviadas". Reenviar atualiza painel, cols e rows e **mantém posição e rotação** definidas no 3D.
2. Fase 2 (só com aprovação): novo item 3D "forma LED" para triângulos, quartos de círculo e chão. Isto toca no 3D e fica fora desta especificação.

**Minha decisão, a confirmares:** a ligação é de envio manual, de uma só direção, e não uma sincronização contínua.

## 8. Fases

1. Modelo, cabinet genérico (criar, editar, importar e exportar JSON) e canvas 2D ao vivo com totais, para peças retangulares.
2. Triângulo, quarto de círculo, tira; rotação e espelho; snap.
3. Sinal, backup, Power e controladoras, com avisos, ao vivo (`2026-12-05-led-project-fase3-design.md`).
4. Diagrama (nós de ecrã do LED Project, com cabinets e portas) e test pattern editável no LED Project, ligável e desligável (no 3D é só ligar/desligar).
5. Enviar para o 3D, fase 1: só grelhas retangulares, cablagem mapeada, relatório do que não foi enviado.
6. Pixel map, exportações (folha VMP, CSV, Resolume, PNG) e páginas de PDF; Detect por cabinet e importar ledwalls do 3D.
7. LEDFLOOR com dados de fabricante (depende de modelos e fichas técnicas) e fase 2 do 3D ("forma LED"), se aprovada.
8. Mais tarde, a repensar: o **Show Live** atual, para uma construção renderizada com vídeo embutido, como maquete de apresentação ao cliente final. Terá o seu próprio brainstorm e especificação.

## 9. Pontos em aberto

- Fabricante de referência: **YES TECH rental**. Dados já na BD de LED: MG9, MG10, MU, Mega, MAir, MT II, Xtra, Rubik, MG6S e MG6S Cube (P1.953 do MG6S fica de fora: sem peso nem consumo publicados). As peças especiais e o chão vivem em `data/ledpieces.json`, lido só pelo LED Project (para não aparecerem como painéis de parede no 3D): MG12, MG14 e MG13 com resolução deduzida pela regra da secção 4 (o raio do MG13 é estimado: 500 mm) e o MG Dance Floor P2.9 e P3.9 (500 × 500 × 71 mm, 4,6 t de carga do fabricante, consumo estimado). O MG11 (ângulo recto, guardado como tira 125 × 500 mm com valores deduzidos) já entrou; MG15 e MG17 ficam por entrar; falta confirmar o raio do setor e a forma dos triângulos no manual.
- O `.nprj` do VMP 1.5.0 já foi recebido e analisado (zip de JSONs por controladora, com posição, porta e ordem de cada cabinet). Falta decidir se se tenta uma exportação experimental com o ficheiro do utilizador como molde.
- Regra de carga por porta da NovaStar a confirmar no manual do VMP.
- Fase 2 do 3D (forma LED) a decidir mais tarde.

## 10. Decisões do utilizador (2026-12-05)

- Renomear o separador para **LED Project**.
- Não mexer na área 3D.
- Opção A: LED Project independente, com importação do 3D.
- Incluir triângulos, quartos de círculo e LEDFLOOR, tudo ao vivo.
- Depois de construído, enviar os LEDs para o 3D para completar o projeto do evento.
- Rever mais tarde o Show Live (render com vídeo embutido para maquete ao cliente).
