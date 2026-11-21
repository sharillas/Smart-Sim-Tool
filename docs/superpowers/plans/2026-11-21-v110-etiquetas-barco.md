# Smart Sim Tool 1.1.0 — etiquetas e projetores Barco — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tirar as etiquetas de nome do 3D e acrescentar Barco F80, UDM-4K22, FLM, RLM-W14 e HDX-W14 com lentes compatíveis, frame de rigging e 3D por chassis.

**Architecture:** Dados novos em `data/projectors-extra.json`, juntos ao `equipment.json` pelo script de importação (que passa a aplicar *patches* a entradas existentes). O frame é um campo da base de dados mais um visto por projetor; o peso sai de uma única função do `core`. O 3D por chassis fica em `projectorModel.ts`.

**Tech Stack:** TypeScript, Three.js 0.170, pdf-lib, esbuild, node:test via tsx, Electron + electron-builder.

**Spec:** `docs/superpowers/specs/2026-11-21-etiquetas-barco-truss-design.md` (partes A e B). A parte C (truss) tem plano próprio, a seguir.

## Global Constraints

- `app → pdf → core`; o `core` não importa Three.js nem o DOM.
- Projetos `.ssim.json` antigos abrem sem alterações; `version` fica 1.
- Só entram dados com fonte; o que vier de revendedor fica com `verified: false` e nota.
- `lumens` é o valor ANSI, como nas entradas Barco existentes; centro e ISO vão no `lumNote`.
- Convenção de shift Barco: 100 % = meia imagem (`half`).
- Commits só com a identidade do utilizador, sem menção a Claude.
- Versão `1.1.0`; notas em `.tools/notes110.md`.

## Desvios do desenho (decididos ao confirmar os dados)

- UDM-4K22 usa a coluna `b4k` existente (mesmos TR e a mesma gama de shift na ficha UDM), sem coluna nova.
- F80 tem dois chips: 2560×1600 (Q7, Q9) → coluna `bf80`; 2716×1600 (Q12, 4K7, 4K9, 4K12) → coluna `bf80x`.
- FLD/FLD+/FLDX no F80 ficam de fora: a tabela da Barco não permitiu emparelhar com segurança cada lente com os seus TR. Entram as quatro GLD. O campo `adapter` da lente não é criado.
- Frames com fonte: UDX Frame, UDM Multifunctional Frame, F80 Adjustable Rigging Frame, FLM integrado. RLM-W14 e HDX ficam sem frame (existe, sem medidas publicadas).
- Lente nova: TLD+ 1.2 fixa (R9840775).

## Review Focus

1. Projeto antigo com um UDX: o frame passa a estar ligado por omissão e o peso sobe 27 kg — tem de aparecer como linha própria no material, não escondido no peso do projetor.
2. Projetor cuja lente guardada já não é compatível (ou modelo desconhecido): a app não rebenta e avisa.
3. Modelo sem `frame` na base de dados com `frame: true` no projeto: peso sem frame, sem erro.
4. FLM (frame integrado): `frame: false` no projeto não tira peso nem o frame.
5. Voltar a correr `npm run db` duas vezes dá o mesmo `equipment.json` (os patches não duplicam).

---

### Task 1: Etiquetas fora do 3D

**Files:** Modify `src/app/viewport.ts`, `src/app/style.css`, `src/app/main.ts` (`hoverInfo`).

- [ ] Remover `labelEls` (campo, criação em `sync`, limpeza ao apagar, bloco no fim de `sync`, ciclo em `updateLabels`) e as regras `.label` / `.label.sel` do CSS. Manter `.labels` (contentor da tooltip, régua, snap).
- [ ] `hoverInfo`: prefixo `🔒 ` quando `it.locked`.
- [ ] Verificar: `npm run typecheck:app` sem erros; na app, nenhum nome por cima dos objetos e a tooltip aparece.
- [ ] Commit `Vista 3D sem etiquetas de nome`.

### Task 2: Base de dados — importação com patches

**Files:** Modify `scripts/import-mapsim-db.mjs`, `src/core/db.ts`; Test `tests/barco.test.ts`.

**Interfaces — Produces:**
- `projectors-extra.json` ganha `lensPatches: { id, tr?, shiftBy? }[]` e `projectorPatches: { id, frame?, chassis? }[]`, fundidos nas entradas existentes (chaves novas juntam-se, iguais substituem).
- Sem argumento, o script usa `data/equipment.json` como base de projetores e lentes.
- `DbProjector.frame?: { name: string; order?: string; w: number; h: number; d: number; kg: number; integrated?: boolean; src?: string[]; note?: string }` e `DbProjector.chassis?: 'udx' | 'udm' | 'f80' | 'flm' | 'rlm' | 'hdx'`.

- [ ] Implementar e correr `node scripts/import-mapsim-db.mjs` duas vezes; `git diff --stat data/equipment.json` igual entre as duas (Review Focus 5).

### Task 3: Dados Barco

**Files:** Modify `data/projectors-extra.json`; gerar `data/equipment.json`; Test `tests/barco.test.ts`.

Projetores (família `barco` salvo F80 = `barcof`; `lumens` ANSI):

| id | res | lumens | corpo w×h×d (m) | kg | W máx | trCol | chassis |
|---|---|---|---|---|---|---|---|
| udm-4k22 | 3840×2400 | 19000 | 0.54×0.339×0.725 | 48 | 2200 | b4k | udm |
| f80-q7 | 2560×1600 | 6600 | 0.48×0.227×0.68 | 25.5 | 850 | bf80 | f80 |
| f80-q9 | 2560×1600 | 8500 | idem | 25.5 | 1100 | bf80 | f80 |
| f80-q12 | 2716×1600 | 10700 | idem | 26.8 | 1200 | bf80x | f80 |
| f80-4k7 | 3840×2400 | 6600 | idem | 25.5 | 850 | bf80x | f80 |
| f80-4k9 | 3840×2400 | 8500 | idem | 25.5 | 1100 | bf80x | f80 |
| f80-4k12 | 3840×2400 | 10700 | idem | 26.8 | 1200 | bf80x | f80 |
| flm-hd20 | 1920×1080 | 20000 (centro) | 0.707×0.548×1.025 | 99 | 3700 | bflmhd | flm |
| flm-r22 | 1400×1050 | 21000 | idem | 99 | 3700 | bflmsx | flm |
| rlm-w14 | 1920×1200 | 13500 | 0.631×0.27×0.504 | 33.5 | 1230 | brlm | rlm |
| hdx-w14 | 1920×1200 | 13000 | 0.475×0.382×0.725 | 50 | 2600 | bhdx | hdx |

Lentes GLD (família `barcof`), TR `bf80` / `bf80x`, shift `bf80` (base) / `bf80x` (`shiftBy`):

| id | bf80 | bf80x | shift V/H bf80 | shift V/H bf80x |
|---|---|---|---|---|
| R9801724 | 0.85–1.06 | 0.8–1.0 | ±110 / ±53 | ±102 / ±45 |
| R9801722 | 1.06–1.43 | 1.0–1.35 | ±120 / ±53 | ±112 / ±50 |
| R9801719 | 1.43–2.12 | 1.35–2.0 | ±105 / ±53 | ±100 / ±45 |
| R9801721 | 2.12–3.18 | 2.0–3.0 | ±120 / ±53 | ±112 / ±50 |

Patches às TLD+ existentes (TR `bflmhd` = `brlm` = WU/HD; `bflmsx` = SXGA+), `shiftBy` zoom: `bflmhd` e `bflmsx` V −10…+110, H ±50; `brlm` V −70…+130, H ±30:

| id | WU/HD | SXGA+ |
|---|---|---|
| R9862000 (fixa) | 0.67 | 0.73 |
| R9862005 | 1.17–1.5 | 1.25–1.6 |
| R9862010 | 1.39–1.89 | 1.5–2.0 |
| R9862020 | 1.89–2.55 | 2.0–2.8 |
| R9862030 | 2.56–4.13 | 2.8–4.5 |
| R9862040 | 4.12–6.97 | 4.5–7.5 |
| R9829997 | 6.92–10.21 | 7.5–11.2 |

Mais: `R9801414` ganha `bhdx: [0.85, 1.24]`; lente nova `R9840775` TLD+ 1.2 fixa com `bhdx`, `bflmhd`, `brlm` = 1.14 e `bflmsx` = 1.23, `shift: null`.

Frames (`projectorPatches` para os UDX existentes; no próprio registo para os novos):

| Projetores | name | order | w×h×d (m) | kg |
|---|---|---|---|---|
| udx-* | UDX Frame | R9801194 | 0.844×0.445×1.018 | 27 |
| udm-4k22 | UDM Multifunctional Frame | R9801970 | 0.711×0.463×0.889 | 23 |
| f80-* | F80 Adjustable Rigging Frame | R9802230 | 0.644×0.373×0.763 | 23.2 |
| flm-* | Frame integrado | — | corpo | 0, `integrated: true` |

- [ ] Teste `lentes compatíveis por projetor Barco novo` em `tests/barco.test.ts`: para cada id, `cat.lensesFor(p).map(l => l.id).sort()` é igual a:
  - `udm-4k22`: R9801414, R9801661, R9829997, R9862001, R9862005, R9862010, R9862020, R9862030, R9862040
  - todos os `f80-*`: R9801719, R9801721, R9801722, R9801724
  - `flm-hd20`, `flm-r22`, `rlm-w14`: R9829997, R9840775, R9862000, R9862005, R9862010, R9862020, R9862030, R9862040
  - `hdx-w14`: os mesmos de `hdx-w20`, e inclui R9801414 e R9840775
- [ ] Teste `TR por chip`: `cat.lens('R9801724').tr[cat.projector('f80-q9').trCol]` = [0.85, 1.06] e com `f80-4k12` = [0.8, 1.0]; `cat.shiftRange(R9862005, flm-hd20).v` = [−10, 110].
- [ ] Teste `nenhum projetor fica sem lentes`: todos os projetores da base de dados têm `lensesFor(p).length > 0`.
- [ ] Preencher os dados, gerar, correr os testes, commit `Barco F80, UDM-4K22, FLM, RLM-W14 e HDX-W14 com lentes GLD e TLD+`.

### Task 4: Frame nos cálculos

**Files:** Modify `src/core/db.ts`, `src/core/model.ts`, `src/core/coverage.ts`, `src/core/report.ts`, `src/core/drawing.ts`; Test `tests/barco.test.ts`.

**Interfaces — Produces:**
- `ProjectorItem.frame?: boolean`.
- `frameOf(p: DbProjector | undefined, item: { frame?: boolean }): DbProjector['frame'] | undefined` em `db.ts` — devolve o frame quando o modelo o tem e (`integrated` ou `item.frame !== false`).
- `projectorKg(p: DbProjector | undefined, item: { frame?: boolean }): number` em `db.ts` — corpo + frame.
- `ProjectorResult.frameName?: string` e `frameKg: number`; `weightKg` passa a incluir o frame.

- [ ] Testes: `udx-4k22` sem campo → 87,5 + 27; com `frame: false` → 87,5; `flm-hd20` com `frame: false` → 99 e `frameOf` definido; `rlm-w14` com `frame: true` → 33,5 (Review Focus 3 e 4).
- [ ] Teste do material: projeto com um `udm-4k22` tem uma linha de material com `UDM Multifunctional Frame`, quantidade 1 (Review Focus 1); com `frame: false` não tem.
- [ ] Teste do aviso: projetor `f80-q9` com `lens: 'R9862005'` gera um aviso que contém `não é compatível` (Review Focus 2); com modelo inexistente, `analyzeProject` não lança.
- [ ] Implementar: `coverage.ts` usa `projectorKg`; `report.ts` usa-o nas cargas de truss e de rig, acrescenta a linha de material e o aviso; `drawing.ts` desenha o contorno do frame (retângulo `frame.w × frame.d` em planta, `w × h` de frente, `d × h` de lado, centrado no corpo) na camada `projector`.
- [ ] Correr `npm test`; commit `Frame de rigging no peso, no material e no desenho`.

### Task 5: 3D por chassis e frame; painéis

**Files:** Modify `src/app/projectorModel.ts`, `src/app/viewport.ts` (`buildProjector`), `src/app/main.ts` (formulário, tooltip, resultados).

**Interfaces:** `buildProjectorModel(p: DbProjector | undefined, frame?: DbProjector['frame']): ProjectorMesh`.

- [ ] Um construtor de detalhes por `chassis` sobre o corpo comum (origem = centro ótico): `udx`/`udm` com entradas de ar grandes laterais e pegas nos quatro cantos; `f80` baixo e largo, grelha frontal contínua; `flm` alto, com o quadro tubular integrado e pontos de rigging; `rlm` compacto e claro; `hdx` alto e estreito com pega superior. Sem `chassis`, o modelo atual.
- [ ] Frame: tubos de 40 mm nas 12 arestas de uma caixa `frame.w × frame.h × frame.d` centrada no corpo, cantos reforçados e quatro pontos de fixação em cima.
- [ ] Formulário do projetor: visto «Frame de rigging» com o nome e o peso; escondido sem frame, fixo e desativado quando `integrated`.
- [ ] Tooltip e resultados: peso com frame e nome do frame.
- [ ] Verificar na app: os cinco chassis distinguem-se; ligar e desligar o frame muda o 3D e o peso.
- [ ] Commit `Projetores Barco em 3D por chassis, com frame`.

### Task 6: Versão

- [ ] `package.json` → `1.1.0`; `.tools/notes110.md`; `README.md` e `docs/ESPECIFICACAO.md` atualizados (projetores, lentes, frame, etiquetas).
- [ ] `npm test`, `npm run typecheck`, `npm run typecheck:app`, `npm run build`, experimentar a app, `gerar-instalador.bat`.
- [ ] Commit `Versão 1.1.0`.
