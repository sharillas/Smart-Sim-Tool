# Etiquetas, projetores Barco com frame e sistema de truss Prolyte — desenho

Data: 2026-11-21 · Base: Smart Sim Tool 1.0.5 · Estado: **por aprovar**

## 1. Intenção

Três alterações pedidas pelo utilizador, por ordem de entrega:

| Parte | O quê | Porquê | Versão |
|---|---|---|---|
| A | Tirar as etiquetas de nome por cima dos objetos na vista 3D | Tapam a cena; a tooltip ao passar o rato chega | 1.1.0 |
| B | Barco F80, UDM-4K22, FLM, RLM-W14 e HDX-W14 com 3D próprio, frame de rigging e só lentes compatíveis | São projetores que o utilizador usa e não estão na base de dados; o frame muda o peso e o volume a pendurar | 1.1.0 |
| C | Truss Prolyte com cantos e acessórios, estruturas prontas e peças soltas | Caso concreto: montar um box truss de 4 pernas para pendurar projetores | 1.2.0 |

## 2. Objetivos, não-objetivos e anti-objetivos

**Objetivos**
- A vista 3D fica sem etiquetas fixas; o nome continua na tooltip, na árvore da cena e no PDF.
- Ao escolher um dos projetores novos, a lista de lentes mostra só as que a Barco dá como compatíveis, com o throw ratio certo para aquele chip.
- O projetor aparece com a forma do seu chassis e com o frame; o peso do frame entra nas cargas e no material.
- Um box truss de 4 pernas cria-se num passo, com medidas, e sai com material, peso e desenho.
- A mesma estrutura pode ser desmontada em peças soltas para alterar.

**Não-objetivos (ficam de fora)**
- Cálculo estrutural: verificação de cargas admissíveis por vão, estabilidade, lastro, vento.
- Torres com motor (MPT/ST), sleeve blocks, dobradiças e book corners, coberturas, círculos.
- Cantos e acessórios Global Truss (F33/F34 continuam só como troços retos).
- CAD exato dos projetores (STEP da Barco).
- Rever as lentes das outras marcas.

**Anti-objetivos (seria um fracasso mesmo a funcionar)**
- A app dar a entender que uma estrutura é segura. Mantém-se o aviso `TRUSS_NOTE` e nada no ecrã diz "OK" sobre cargas.
- Códigos de peça ou medidas inventados. O que não tiver fonte do fabricante não entra, ou entra marcado como estimado.
- Uma lente incompatível aparecer na lista de um projetor.

## 3. Restrições

- Arquitetura atual: `app → pdf → core`; o `core` é TypeScript puro e testado com `node:test`. Todo o cálculo novo (peças, portas, encaixe, material) vive no `core`.
- `data/equipment.json` é gerado por `scripts/import-mapsim-db.mjs` a partir da db.json do MapSim (que não está no repositório) mais `data/projectors-extra.json`. Os projetores e lentes novos entram em `projectors-extra.json`.
- A app é um único `dist/SmartSim.html`; nada de ficheiros 3D grandes embutidos.
- Projetos antigos (`.ssim.json`, `version: 1`) têm de abrir sem alterações. A versão do formato não muda.
- Compilar e gerar o instalador faz-se no Windows do utilizador com o Node de `.tools/`. Os testes do `core` também correm fora do Windows.
- Commits só com a identidade do utilizador, sem qualquer menção a Claude.

## 4. Abordagens

### 3D dos projetores
1. **Modelo em código por chassis, às medidas oficiais — escolhida.** Cada família tem a sua forma, construída com primitivas como hoje, e o frame em tubo às medidas da Barco. Leve; reconhecível; não é CAD exato.
2. CAD da Barco convertido para glTF. Exato, mas pesa vários MB por modelo, obriga a ir buscar os ficheiros com login e a respeitar as condições da Barco.
3. Caixa genérica com frame genérico. Rápido, mas não distingue modelos.

### Truss
1. **Estrutura paramétrica que gera peças + peças soltas com portas de ligação — escolhida.** Uma só função gera as peças; o 3D, o material e o desenho tratam peças, venham de uma estrutura ou soltas. "Converter em peças soltas" troca a estrutura pelas peças que ela gerava.
2. Só um grupo de peças geradas. Mais simples, mas mudar uma medida obriga a apagar e gerar de novo.
3. Editor de estruturas numa aba própria. Demasiado para o que se pede.

O utilizador escolheu ter as duas coisas (estrutura pronta e peças soltas). As escolhas técnicas dentro disso são do autor deste documento.

## 5. Parte A — Etiquetas

- Remover os elementos `.label` por objeto em `viewport.ts` (criação em `sync`, posicionamento em `updateLabels`, mapa `labelEls`) e as regras `.label` em `style.css`.
- Ficam: tooltip (`hovertip`), etiquetas da régua e de sobreposição, marcas de snap, etiquetas da sala (`venuelabel`), nome no pixel map da parede LED.
- O cadeado, que hoje aparece na etiqueta, passa para a tooltip (`🔒` antes do nome) — já aparece na árvore da cena.
- Sem opção para voltar a ligar as etiquetas.

## 6. Parte B — Projetores Barco, lentes e frames

### 6.1 Projetores a acrescentar

Valores já confirmados em fontes da Barco; o resto confirma-se na ficha de cada modelo durante a implementação e fica com `src`.

| Modelo | Chip / resolução | Luz | Corpo L×C×A (mm) | Peso | Lentes | Coluna TR |
|---|---|---|---|---|---|---|
| UDM-4K22 | 3× 0,9" · 3840×2400 | 20 000 lm centro (22 000 ISO) | 540×725×339 | 48 kg | TLD+ | nova `budm` (TR iguais a `b4k`) |
| F80-4K12 | 1× 0,67" · 3840×2400 | 11 300 lm centro (12 000 ISO) | 480×680×227 | 26,8 kg | GLD; FLD/FLD+ com adaptador | nova `bf80` |
| F80-Q12, F80-4K9, F80-Q9, F80-4K7, F80-Q7 | a confirmar | a confirmar | mesmo chassis | a confirmar | idem | `bf80` |
| FLM-HD20 | 3× 0,95" · 1920×1080 | 20 000 lm centro | 707×1025×548 (com pega e pontos de rigging) | 99 kg | TLD+ | nova `bflmhd` |
| FLM-R22+ | 3× 0,95" · 1400×1050 | a confirmar | mesmo chassis | 99 kg | TLD+ | nova `bflmsx` |
| RLM-W14 | 3× 0,96" · 1920×1200 | 14 500 lm centro | 631×504×270 | 33,5 kg | TLD+ | nova `brlm` |
| HDX-W14 | 3× 0,96" · 1920×1200 | 14 000 lm centro | 475×725×382 | 50 kg | TLD+ | `bhdx` (existente) |

Notas:
- O valor de `lumens` segue a convenção que as entradas UDX já usam na base de dados (ver o `lumNote` delas) e o `lumNote` de cada modelo novo diz que valor é.
- "W14" é ambíguo, por isso entram o RLM-W14 e o HDX-W14.
- FLM-HD18 e FLM-R20+ não entram agora (mesmo chassis; acrescentam-se a pedido).
- Colunas novas mesmo quando os TR coincidem com uma existente, porque o lens shift é diferente por projetor e `shiftBy` é indexado pela coluna.

### 6.2 Lentes e compatibilidade

O mecanismo existente mantém-se: `Catalog.lensesFor(p)` devolve as lentes da mesma `family` que têm `tr[p.trCol]`. Uma lente só recebe TR numa coluna se a Barco a der como compatível com esse projetor. É isto que garante "só lentes compatíveis" no formulário do projetor, no diálogo de arrays e na lente automática.

| Projetor | Lentes compatíveis |
|---|---|
| UDM-4K22 | TLD+ 0.38 UST, 0.65–0.85 UST, 0.8–1.16, 1.25–1.6, 1.5–2.0, 2.0–2.8, 2.8–4.5, 4.5–7.5, 7.5–11.5 (TR da coluna WQ/4K UHD) |
| F80 (todos) | GLD 0.85–1.06, 1.06–1.43, 1.43–2.12, 2.12–3.18; FLD 3.8–6.5 (EN16) e as FLD+ que a Barco lista para o F80, com a marca "precisa de adaptador" |
| FLM-HD20, FLM-R22+ | TLD+ 0.73, 1.2, 1.25–1.6, 1.5–2.0, 2.0–2.8, 2.8–4.5, 4.5–7.5, 7.5–11.5 (sem as UST 90°) |
| RLM-W14 | TLD+ 0.73, 1.2, 1.25–1.6 (1.16–1.5 em WUXGA), 1.5–2.0, 2.0–2.8, 2.8–4.5, 4.5–7.5, 7.5–11.5; as UST só se a ficha Barco as confirmar |
| HDX-W14 | as mesmas do HDX-W20 FLEX |

- Lente nova: TLD+ 1.2 fixa. Lentes GLD e FLD/FLD+ são entradas novas, `family: 'barcof'` (a do F80).
- Campo novo opcional em `DbLens`: `adapter?: string` (nome do adaptador). Aparece no rótulo da lente e gera uma linha no material.
- Lens shift por lente: o da ficha ou manual do projetor. Quando só houver o máximo do projetor, aplica-se esse e fica `verified: false`.
- `conventions.shiftUnit` ganha `barcof: 'half'`.
- Projeto aberto com uma lente que não é compatível com o projetor: aviso "Lente não compatível com este projetor" (confirmar se já existe; se não, acrescentar em `report.ts`).
- `scripts/import-mapsim-db.mjs` passa a poder correr sem a db.json do MapSim, usando o `equipment.json` atual como base de projetores e lentes.

### 6.3 Frame de rigging

- Campo novo opcional em `DbProjector`: `frame?: { name; order?; w; h; d; kg; integrated?: boolean; src }` (metros; `kg` é o peso a somar).
- Campo novo opcional em `ProjectorItem`: `frame?: boolean`. Ausente = ligado quando o modelo tem frame na base de dados.
- Dados já confirmados: UDX Frame 1018×844×445 mm, 27 kg (aplica-se também aos UDX existentes); UDM Multifunctional Frame R9801970 889×711×463 mm, 23 kg (há uma ficha alemã que diz 36 kg — usar 23 kg e anotar a divergência). FLM: frame integrado, `integrated: true`, `kg: 0` (os 99 kg já o incluem), sem visto.
- F80, RLM-W14 e HDX: procurar o frame oficial e os seus dados. Sem fonte da Barco, o modelo fica sem frame e isso é dito ao utilizador no fim.
- Efeitos do frame ligado: aparece no 3D; soma ao `weightKg` do projetor, à carga da truss e ao peso total; linha própria no material; aparece na tooltip e no painel de resultados; contorno a tracejado nas três vistas do PDF.

### 6.4 3D por chassis

- Campo novo opcional em `DbProjector`: `chassis?: 'udx' | 'udm' | 'f80' | 'flm' | 'rlm' | 'hdx'`. Sem campo, usa-se o modelo genérico atual.
- `projectorModel.ts` passa a ter um construtor por chassis, com as medidas do corpo da base de dados, e um construtor de frame (tubos e cantos às medidas `frame.w/h/d`, centrado no corpo).
- A origem continua a ser o centro ótico da lente, para não mexer em nenhum cálculo. A posição da lente no painel frontal segue o desenho dimensional da Barco quando existir.
- Critério de aceitação: lado a lado, UDM, F80, FLM, RLM e HDX distinguem-se pela forma e proporção; não se exige fidelidade de CAD.

## 7. Parte C — Truss Prolyte

### 7.1 Catálogo

- Tipos de truss: acrescentar X30V e X40V aos H30V, X30D e H40V que já existem. Se a Prolyte não tiver X40V em catálogo, não entra.
- Peças por série (30V serve X30V e H30V; 40V serve X40V e H40V), com código Prolyte, medidas, peso e fonte:
  - cantos fixos: 2 vias 90° (C003), 3 vias, T, cruz de 4 vias — os códigos exatos confirmam-se no catálogo Prolyte (C012, C016, C017, C020…);
  - box corner BOX-30V e BOX-40V com attachments (peso por número de vias já confirmado: 30V 9,9 kg vazio, 12,2 / 13,5 / 14,8 / 16,1 / 17,4 kg com 2 a 6 vias; 40V 11,5 kg vazio, 14,1 a 19,3 kg);
  - base de chão (baseplate) de cada série;
  - ligações: conjunto por junta (acopladores cónicos, cavilhas e freios) — só entra no material.
- Medidas já confirmadas: cantos X/H30V com 500 mm do centro à ponta e H40V com 600 mm; X30V com 290 mm por fora e 239 mm entre eixos.
- Cada peça define as suas **portas**: ponto e direção de saída em coordenadas locais.

### 7.2 Modelo de dados

```ts
// Já existe; não muda. Portas nas duas pontas. Vertical = roll de 90°.
interface TrussItem { type: 'truss'; model; length; radius }

// Novo: canto, box corner ou base.
interface TrussPartItem extends Base { type: 'trusspart'; part: string; model: string }

// Novo: estrutura paramétrica.
interface StructureItem extends Base {
  type: 'structure';
  kind: 'box4' | 'goalpost';
  model: string;            // tipo de truss
  width: number; depth: number; height: number;   // medidas por fora; depth só no box4
  corner: 'box' | 'fixed';  // box corner ou canto fixo
  base: boolean;            // bases de chão nas pernas
}
```

- `pos` da estrutura = centro da implantação ao nível do chão; `rot` só usa o yaw.
- `structurePieces(s)` devolve as peças (troços e partes) em coordenadas do mundo, com ids estáveis derivados (`<id>:viga-frente`, `<id>:perna-1`…). Com ids estáveis, as vigas de uma estrutura servem para tudo o que as truss já servem: carga dos projetores a menos de 0,8 m, "ajuste automático do grupo" e "pendurada em" das paredes LED.
- Medidas: cada troço tem de se montar com comprimentos de catálogo. As medidas pedidas ajustam-se à medida montável mais próxima; o painel mostra as medidas reais por fora, a altura livre por baixo das vigas e o vão livre entre pernas.
- Box corner: os attachments contam-se pelas portas ligadas.
- "Converter em peças soltas": substitui a estrutura pelos `TrussItem` e `TrussPartItem` que ela gerava, com nomes legíveis ("Box 1 · Perna 1"). Um passo, com anular.
- O box4 da primeira versão não tem vigas intermédias; acrescentam-se depois de converter em peças soltas.

### 7.3 Peças soltas e encaixe

- Botão "Peça de truss" na barra de acrescentar, com escolha da peça e da série.
- Com uma peça selecionada, o painel lista as suas pontas livres com "acrescentar aqui": troço (com comprimento), canto, box corner ou base. A peça nova nasce já encaixada e orientada.
- Ao arrastar com o gizmo de translação, uma porta que chegue a menos de 0,15 m de uma porta livre de outra peça, da mesma série e virada em sentido contrário (até 10°), encaixa. Alt = livre, como na régua.
- A função de encaixe é pura e fica no `core` (`portSnap`).
- Formulário da truss reta ganha o visto "Vertical".

### 7.4 Cálculo e avisos

- Cada troço reto, solto ou de estrutura, é analisado como hoje (segmentos de catálogo, peso, projetores pendurados).
- Juntas: duas portas coincidentes (até 5 mm) contam uma junta e um conjunto de ligação no material.
- Resultado de uma estrutura: peso próprio, carga pendurada, peso total, e **estimativa** de carga no chão por perna (distribuição simples das cargas pelos apoios), etiquetada como estimativa.
- Avisos: séries diferentes na mesma junta; perna sem base; medida ajustada ao catálogo; e sempre `TRUSS_NOTE`.

### 7.5 3D e PDF

- 3D: os troços usam o `buildTruss` atual; cantos em tubo; box corner como cubo com as vias montadas; base como chapa.
- PDF: peças e estruturas nas três vistas (camada própria), com cota de largura, profundidade e altura da estrutura; material com códigos Prolyte no mapa de material.

## 8. Testes e verificação

- A: teste manual na app (sem etiquetas; tooltip com cadeado).
- B: para cada projetor novo, `lensesFor` devolve exatamente a lista esperada; nenhuma lente de outra baioneta; peso com e sem frame; projeto antigo abre igual.
- C: `structurePieces` de um box 4×3×3,5 m dá 4 pernas, 4 vigas, 4 cantos e 4 bases com as portas coincidentes; medidas reais dentro do catálogo; material igual antes e depois de converter em peças soltas; `portSnap` encaixa e recusa nos casos certos; juntas contadas.
- Em cada versão: `npm test`, `npm run typecheck`, `npm run typecheck:app`, `npm run build`, abrir a app e experimentar, gerar o instalador, notas da versão em `.tools/notes110.md` e `notes120.md`, e atualizar `README.md` e `docs/ESPECIFICACAO.md`.

## 9. Decisões tomadas por quem escreveu (para o utilizador confirmar)

1. Entram RLM-W14 e HDX-W14 para cobrir "W14".
2. FLM: entram HD20 e R22+; HD18 e R20+ ficam para depois.
3. F80: entram os seis modelos (Q7, Q9, Q12, 4K7, 4K9, 4K12).
4. Frame ligado por omissão; no FLM é fixo.
5. Modelos sem frame com fonte Barco ficam sem frame.
6. Sem opção para repor as etiquetas.
7. Estruturas: box de 4 pernas e pórtico de 2 pernas; sem vigas intermédias na primeira versão.
8. A altura da estrutura é a total, por fora.
9. Fora: cálculo estrutural, torres com motor, dobradiças, Global Truss.

## 10. Fica ao critério de quem implementa

- Forma exata de cada chassis e do frame, dentro do critério de 6.4.
- Organização dos ficheiros novos no `core` (por exemplo `trussparts.ts`, `structure.ts`).
- Texto e disposição dos campos novos nos painéis, seguindo o estilo atual.
- Camadas e espessuras de traço das peças novas no PDF.
