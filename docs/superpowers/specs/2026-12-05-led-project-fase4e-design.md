# LED Project — fase 4e: regiões de sinal, canvas com cotas e pixel map de distribuição

## Intenção
Cada controladora recebe um sinal HDMI 2.0 / DP 1.4 de, no máximo, 4096 × 2160 px. O LED Project passa a cortar o canvas
nessas regiões, a encher as portas à capacidade máxima e a mostrar o resultado (cotas e distribuição) no ecrã e no PDF.

## Regras (decididas com o utilizador)
- **Fonte omissa 4096 × 2160** (`input: 'std4k'`); por ecrã pode mudar-se o sinal de entrada e a largura/altura máximas (`srcW`, `srcH`; 0 = as do sinal escolhido).
- **Regiões iguais:** colunas e linhas de cabinets inteiros, a maior banda a mais pequena possível (5120 px → 2 × 2560). Cada região = uma controladora. Sobe o n.º de regiões se uma região precisar de mais cadeias do que portas, passar os píxeis da controladora ou se o utilizador pedir mais controladoras.
- **Portas:** primeiro o mínimo de portas à capacidade máxima de cada uma; com esse número, a carga reequilibra-se (12 × 1 → 6 + 6, não 9 + 3). Linhas inteiras não se partem se couberem.
- **Sentido:** automático = vertical, de baixo para cima; passa a horizontal só se gastar menos portas (`dataDir: 'auto'`, resolvido em `analysis.dataDir`).
- **Backup nas portas livres:** o de cada cadeia vai para uma porta livre da mesma controladora; o que sobra vai para controladoras a mais (aviso). Portas vazias entre controladoras ficam com `-1` em `backup.ports`.
- Cadeias manuais mantêm o comportamento antigo.

## Saídas
- App: vistas Design, **Canvas** (cotas em px por ecrã e do conjunto), Signal, Power, **Pixel map** (borda grossa por controladora e etiqueta `Sinal n · Controladora #n · W × H px`).
- PDF: folha **Canvas em píxeis (cotas)** e folha **Pixel map e distribuição de sinal**, antes das folhas de sinal e corrente de cada ecrã.

## Fora de âmbito
Cortes que não sigam colunas/linhas de cabinets inteiros; regiões em L com recortes não retangulares (usa-se o retângulo que as envolve).

## Implementação
`core/ledregions.ts` (bandas e regiões), `core/ledsignal.ts` (plano, backup, `limit`, `dataDir`), `core/ledview.ts` (`pixelScene(..., 'canvas'|'dist')`), `pdf/ledsheets.ts`, `app/ledProjectTab.ts`; `diagram.ts` compacta as portas vazias (`usedChains`).
