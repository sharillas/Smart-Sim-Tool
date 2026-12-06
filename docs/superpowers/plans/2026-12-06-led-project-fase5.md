# Fase 5 — enviar ecrã LED para o 3D — Plano

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** botão por ecrã que cria/atualiza um ledwall do 3D (painel + cols × rows), sem dupla contagem nos totais e com a estrutura na lista de material.
**Architecture:** `core/ledsend.ts` puro (grelha + envio), campo `source` no `LedWallItem`, ajuste em `core/report.ts`, botão em `app/ledProjectTab.ts`.
**Tech Stack:** TypeScript, node:test via tsx.
**Spec:** `docs/superpowers/specs/2026-12-06-led-project-fase5-design.md`

## Global Constraints
- `app → pdf → core`; core puro, sem DOM. Ficheiros src em LF. Nada de commit git (o utilizador pede).
- Texto de interface e avisos em português de Portugal.

## Review Focus
- Ecrã vazio, com 1 peça, com peça rodada 90° (rect não quadrado), com buraco, com dois modelos, com cabinet sem entrada na BD de LED, com cabinet de chão: nenhum cria ledwall e todos dão motivo.
- Reenviar com o ecrã alterado mantém pos/rot/rig do ledwall; reenviar com o ledwall apagado cria outro.
- Ledwall enviado com estrutura: tiles contam uma vez, a «Estrutura LED» entra na lista.

### Task 1: `core/ledsend.ts` (grelha e envio)
**Files:** Create `src/core/ledsend.ts`, `tests/ledsend.test.ts`; Modify `src/core/model.ts` (`LedWallItem.source?: { screen: string }`).
**Interfaces:**
- Produces: `gridOf(scr: LedScreen, cabs: CabinetDef[], cat: Catalog): { ok: true; panel: string; cols: number; rows: number } | { ok: false; reason: string }`; `sendScreen(project: Project, cat: Catalog, screenId: string, pieces?: CabinetDef[]): { ok: boolean; reason?: string; item?: LedWallItem; created: boolean }` (muta `project.items`).
- [ ] Escrever os testes (tests/ledsend.test.ts): grelha 8×4 de `yestech-mg10-19` → `{panel,cols:8,rows:4}`; ecrã vazio, buraco, dois modelos, 1 peça (cols 1 rows 1 ok), cabinet inexistente na BD de LED, rot 90 de rect não quadrado → `ok:false` com `reason` não vazia; `sendScreen` cria ledwall com `name` do ecrã, `source.screen`, `panel/cols/rows`, `curveDeg 0`; um 2.º envio de outro ecrã fica à direita (pos[0] maior que o 1.º + largura/2) sem sobrepor; reenviar após alterar o ecrã (acrescentar uma coluna) atualiza cols e mantém `pos`, `rot` e `rig` alterados à mão; ledwall apagado → `created:true` de novo.
- [ ] Correr: `npx --no-install tsx --test tests/ledsend.test.ts` → FAIL (módulo em falta).
- [ ] Implementar `gridOf`/`sendScreen` em `src/core/ledsend.ts`: caixa da peça via `pieceBox`; grelha por células `round((x-x0)/w)`, `round((y-y0)/h)` com tolerância 0,5 mm, células únicas e `cols*rows === pieces.length`; cabinet tem de ter `category 'wall'`, `kind 'rect'` e `cat.led(id)`; nome via `ledProjectOf`; posição nova: x = máximo de `pos[0] + cols·w/2` dos ledwalls existentes + 0,5 + largura/2 (0 se não há), y = linhas·h/2 + 0,5.
- [ ] Correr o ficheiro → PASS. 

### Task 2: sem dupla contagem e estrutura no material (`core/report.ts`)
**Files:** Modify `src/core/report.ts`, `tests/ledreport.test.ts`.
**Interfaces:** Consumes `LedWallItem.source`. Produces: totais e BOM «Painel LED» ignoram ledwalls com `source`; `rigs` mantêm-se.
- [ ] Testes: projeto com ecrã 8×4 enviado (via `sendScreen`) → `totals.ledPanels === 32` (não 64), a linha «Painel LED» do MG10 tem qty 32, `totals.powerMaxW` igual ao do projeto sem o ledwall enviado; com `rig` de ground stack no ledwall enviado há linha de kind «Estrutura LED» no `bom`.
- [ ] Correr → FAIL; implementar filtro `!source` em `ledPanels`, `ledAreaM2`, `powerMaxW`, `weightKg` (parte dos ledWalls) e no `push('Painel LED')`; correr → PASS.

### Task 3: botão «Enviar para o 3D» (`app/ledProjectTab.ts`)
**Files:** Modify `src/app/ledProjectTab.ts`.
- [ ] Botão no cabeçalho do canvas (`lp-head`), ativo com o ecrã escolhido: `ctx.commit()`, `sendScreen(ctx.project(), ctx.cat, scr.id, pieces)`, `ctx.changed()`, `ctx.toast` com «Enviado para o 3D: <nome>» (criado ou atualizado) ou o motivo (aviso).
- [ ] Verificar no PC: typecheck, typecheck:app, testes, build, PDF; escrever spec no Projeto.
