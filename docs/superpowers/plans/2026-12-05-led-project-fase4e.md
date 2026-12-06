# LED Project fase 4e — plano

Spec: `docs/superpowers/specs/2026-12-05-led-project-fase4e-design.md`

1. `core/ledregions.ts` + `tests/ledregions.test.ts`: `axisCuts`, `splitAxis` (bandas iguais), `signalRegions`.
2. `core/ledwiring.ts` + testes: `input: 'std4k'`, `srcW`, `srcH`, `dataDir: 'auto'`.
3. `core/ledsignal.ts` + `tests/ledsignal.test.ts`: plano por regiões, portas cheias e reequilíbrio, direção automática, backup por controladora, `limit`, `dataDir`, `usedChains`.
4. `core/diagram.ts`, `app/diagramTab.ts`: portas compactas (sem as vazias entre controladoras).
5. `core/ledview.ts` + `tests/ledview.test.ts`: `pixelScene(..., 'canvas' | 'dist')`, cotas, bordas e legendas de sinal.
6. `pdf/ledsheets.ts`, `app/ledProjectTab.ts`: folhas e vista Canvas, controlos de largura/altura e percurso automático.
7. Verificação no PC: typecheck, typecheck:app, `npm test`, build, PDF e capturas da app.
