# LED Project — fase 4d: vistas Signal / Power / Pixel map e snap dos cabinets

Aprovado pelo utilizador em 2026-12-05. Vem a seguir à 4c e antes da fase 5 (enviar para o 3D).

## Intenção
O utilizador quer as vistas do LED Project desenhadas como na sua referência (cada cabinet com `P1·40`, entrada `P1 in`, backup a tracejado `B·P1 in`, circuitos `C7·01` e etiqueta `C7 · L1` com a cor da fase, réguas em píxeis), exportadas **exatamente iguais** para o PDF, sobre **fundo branco**. Mantém-se a grelha cinzenta suave que já existe. E, ao desenhar, os cabinets têm de **encostar** de verdade.

## Objetivos
- Quatro vistas no LED Project: **Design**, **Signal**, **Power**, **Pixel map** (o Pixel map substitui o «Canvas (px)»).
- Um só gerador do desenho (`core/ledview.ts`), sem SVG nem PDF lá dentro: devolve polígonos, linhas, textos e etiquetas. A app desenha-o em SVG (tema escuro), o PDF em pdf-lib (tema claro). O PDF fica igual ao ecrã por construção.
- PDF: por ecrã, folhas de Pixel map / Sinal / Power com o mesmo desenho (mais as tabelas e as caixas das controladoras da 4c); o canvas do projeto é o Pixel map com todos os ecrãs.
- Snap que encosta: arrastar e colocar um cabinet fá-lo tocar nos vizinhos (aresta com aresta, sem folga nem sobreposição), mesmo com medidas que não são múltiplas da grelha.

## Não-objetivos
- Não se reescreve a vista Design (continua interativa em mm, com arrasto); só ganha a etiqueta do tipo (TR50…) e o novo snap.
- Sem exportar PNG/SVG avulso.

## Convenções de etiquetas (decisão minha, a corrigir se não servir)
- Cabinet no Signal e no Pixel map: `P{porta}·{posição na cadeia}`, posição com 2 dígitos (`P1·05`). Com mais de uma controladora a porta leva a unidade: `P1/2`.
- Entrada: etiqueta `P1 in` fora do ecrã, ligada à primeira peça por uma linha pontilhada.
- Backup: caminho a tracejado a rosa (`BACKUP_COLOR`) e etiqueta tracejada `B·P1 in` junto à última peça da cadeia.
- Power: `C{circuito}·{posição}`; peças e percurso na cor da fase (L1 vermelho, L2 âmbar, L3 azul, as cores do plano de quadros); etiqueta `C7 · L1` no início do circuito. Sem plano de quadros, usa a cor da cadeia e a etiqueta `C7`.
- Peças que não são retângulos levam o tipo por baixo do número (TR50, QT50…).
- Pixel map: peças pintadas pela porta, réguas em px (topo e esquerda), caixa do canvas tracejada, sem percurso.

## Abordagens consideradas
1. **Um gerador partilhado, dois desenhadores** (escolhida): igual por construção, testável sem DOM.
2. Dois desenhos à mão (SVG e PDF): diverge ao primeiro ajuste.
3. Rasterizar o SVG para o PDF: perde o traço vetorial e os textos pesquisáveis.

## Snap (`core/ledsnap.ts`)
Por eixo, candidatos de contacto (aresta com aresta) só com vizinhos que estejam ao lado no outro eixo (dentro do íman); alinhamentos só entre vizinhos em contacto. O contacto ganha à grelha sempre que está dentro do íman; sem candidatos usa a grelha de 50 mm. O íman mede-se em píxeis do ecrã (10 px, convertido para mm, entre 40 e 250 mm). Depois resolve sobreposições pequenas empurrando a peça para o contacto. Alt livre = sem snap. Devolve também as arestas tocadas para o desenho mostrar.

## Deixado ao construtor
Tamanhos de letra e de traço (proporcionais ao cabinet mais pequeno típico), passos das réguas, posição das etiquetas de entrada quando se sobrepõem.
