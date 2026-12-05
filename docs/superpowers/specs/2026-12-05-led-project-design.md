# LED Project — especificação de desenho

Estado: **proposta para aprovação** (2026-12-05). Nada deste documento está implementado.

## 1. Intenção

O separador "Cablagem LED" passa a chamar-se **LED Project** e torna-se um ambiente 2D completo para planear ecrãs LED, ao estilo do que a app LEDraw (ledraw.app) mostra na sua demo: desenhar o ecrã com peças, ver ao vivo as medidas, o canvas, o sinal, a potência e as portas, e exportar para a controladora e para o media server.

Motivo: hoje o ledwall é uma grelha de painéis iguais, ligada ao 3D. Não permite triângulos, quartos de círculo, tiras nem cabinets de chão (LEDFLOOR), e o canvas só existe num diálogo à parte.

Depois de construído, o LED Project pode **enviar os ecrãs para o projeto 3D**, para completar o projeto do evento.

## 2. Objetivos, não-objetivos e anti-objetivos

Objetivos
- Ambiente 2D independente, com modelo de dados próprio, sem alterar o código da vista 3D.
- Peças: quadrado/retângulo, triângulo (meio quadrado), quarto de círculo, tira; rotação (45°/90°) e espelho. Cabinets de chão (LEDFLOOR) como categoria.
- Ao vivo: cada peça ou ecrã novo atualiza canvas (px), cotas (cm/m), peso, potência, portas, circuitos e carga por porta.
- Todos os cálculos usam os cabinets da BD do projeto (hoje 12 painéis de parede) mais cabinets genéricos criados pelo utilizador.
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
3. Sinal, backup, Power e controladoras, com avisos.
4. Pixel map, exportações (folha VMP, CSV, Resolume, PNG) e páginas de PDF.
5. Detect por cabinet e importar ledwalls do 3D.
6. Enviar para o 3D, fase 1.
7. LEDFLOOR com dados de fabricante (depende de modelos e fichas técnicas) e fase 2 do 3D, se aprovada.
8. Mais tarde, a repensar: o **Show Live** atual, para uma construção renderizada com vídeo embutido, como maquete de apresentação ao cliente final. Terá o seu próprio brainstorm e especificação.

## 9. Pontos em aberto

- Modelos de LEDFLOOR e de peças especiais (triângulo, quarto de círculo) que usas: marca, modelo ou fichas técnicas. Até lá, só genéricos editáveis.
- Um `.nprj` exportado do VMP 1.5.0 com um layout pequeno e conhecido, para ver se o formato se consegue ler e escrever com segurança.
- Regra de carga por porta da NovaStar a confirmar no manual do VMP.
- Fase 2 do 3D (forma LED) a decidir mais tarde.

## 10. Decisões do utilizador (2026-12-05)

- Renomear o separador para **LED Project**.
- Não mexer na área 3D.
- Opção A: LED Project independente, com importação do 3D.
- Incluir triângulos, quartos de círculo e LEDFLOOR, tudo ao vivo.
- Depois de construído, enviar os LEDs para o 3D para completar o projeto do evento.
- Rever mais tarde o Show Live (render com vídeo embutido para maquete ao cliente).
