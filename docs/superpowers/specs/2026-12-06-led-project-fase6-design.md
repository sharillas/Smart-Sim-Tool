# LED Project — Fase 6: exportações

Estado: Resolume, PNG, sync e Pixera implementados (v1.5.1, 376 testes, typecheck/typecheck:app/build limpos). NovaLCT `.scr` e VMP `.nprj` à espera de ficheiros de amostra.

## Âmbito aprovado
Cada sistema tem o seu ficheiro de configuração; para destinos genéricos mantêm-se PNG e vídeo de teste.

| Exportação | Estado |
|---|---|
| Resolume Advanced Output (XML) | feito |
| PNG por ecrã (resolução real) | feito |
| Vídeo de sync MP4, frame-exato | feito |
| Sequência PNG (zip) do sync | feito |
| Pixera: screens com os cabinets (script da API) | feito |
| NovaLCT `.scr` | **bloqueado**: precisa de um `.scr` gravado pelo NovaLCT (ideal 2×2 e 4×2 cabinets). O formato não é inventado. |
| VMP / COEX: projeto `.nprj` | **bloqueado**: precisa de um `.nprj` exportado do VMP (projeto offline, modelo de controladora real, ideal com 2×2 e 4×2 cabinets). |

## Resolume (`core/ledresolume.ts`)
- Canvas = `layoutCanvas(screens, cabs, gap)`.
- Uma slice por controladora (`k = group.base + unit.index`), sem duplicados; posição `x = sc.x - group.ox + unit.gx`, `y = sc.y + unit.gy`, tamanho `gw × gh`.
- Nome `Source <letra> #<n> - <modelo>`; XML via `resolumeXml` de `core/ledcanvas.ts`.

## Vídeo de sync (medição rigorosa de fps)
- `core/ledsyncgen.ts`: fps 24/25/30/50/60; `syncPlan`, `timecodeOf` (non-drop), `syncFrame` (contador, barra, flash a cada segundo, 16 bits do n.º do frame).
- `app/ledSyncVideo.ts`: WebCodecs (H.264 `avc1.640033`/`avc1.64003C`, fallback VP9, AV1) + `mp4-muxer` 5.2.2. Cada frame é desenhado a partir do número do frame (nunca do relógio); timestamp `round(i·1e6/fps)`; keyframe nos flashes.
- Verificado em Chrome 153 headless com `ffprobe -count_frames`: n.º de frames exato, `r_frame_rate` = fps escolhido, passo de `pts_time` constante.
- Os 16 bits e o contador permitem, na captura (câmara/analisador), detetar frames perdidos ou repetidos; o flash a cada segundo mede a deriva.
- Alternativa: sequência PNG (até 300 frames) para montar noutro programa.

## Pixera (`core/ledpixera.ts`) — decisão do utilizador: só os screens criados com os cabinets correspondentes
- Não existe ficheiro de ecrãs importável no Pixera. A via documentada é a API nativa (JSON-RPC): `Pixera.Screens.addScreen(libraryPath, name, xPos, yPos, zPos)` devolve o handle; `Screen.setSize(handle, xSize, ySize)` em metros; `Screen.setContentResolution(handle, width, height)` em px.
- `ledPixera(project, cat, mode)`: modo `screen` = um screen por ecrã do LED Project (tamanho real dos cabinets, resolução real, lado a lado com 0,5 m, base no chão); modo `cabinet` = um screen por cabinet (0,5 × 0,5 m, resolução do cabinet, posição no ecrã). Nomes únicos; ecrãs sem peças ficam de fora.
- `pixeraScript(screens, host, port)`: script Node `pixera_screens.mjs` que usa a API em JSON/TCP modo delimitador (`0xPX` após cada JSON, também nas respostas). Requer a porta em «JSON/TCP (dl)» (Settings › API) e Pixera reiniciado. Uso: `node pixera_screens.mjs [host] [porta]`.
- Testado contra um servidor TCP falso que fala o mesmo protocolo (sequência de chamadas, handles, parâmetros). **Não testado contra um Pixera real.**
- Rulings: (1) `addScreen` com `libraryPath` vazio cria o «generic flat screen»; não está confirmado que seja um objeto LED (a API só cria LED por `addScreenFromFile` com ficheiro 3D). Ajustar o tipo no Pixera se for projeção. (2) A API não expõe cabinets/tiles de LED nas funções vistas; por isso o modo `cabinet` cria um screen por cabinet. (3) Porta por defeito 1400 é só valor de partida (a doc não indica porta por defeito). Custo se errado: editar host/porta ao correr o script.
- Também documentados e não usados: pixel map `.csv`/`.pfm` (colunas não publicadas) e import de feeds por MVR.

## VMP / COEX
- `.ncp` é a biblioteca de cabinet (firmware, correção ótica e térmica) gerada pela Cabinet Tool da NovaStar; não é um ficheiro de layout e não é gerável aqui. No COEX só se importam `.ncp` e `.rcfgx`.
- `.nprj` (projeto VMP) é um zip de JSON e XML; o layout dos cabinets está no `screenConfig.json` de cada controladora. Falta resolver a atribuição de portas (`connectID`/`outputID`) e os blobs `.bin` dos cartões; o método viável é partir de um `.nprj` real exportado pelo utilizador e reescrever só o que muda. Fonte de terceiros, de um único ficheiro de amostra: tratar como hipótese até comparar com um `.nprj` do utilizador.

## UI
Painel esquerdo do separador LED Project → secção «Exportar»: Resolume (XML), Pixera (script; um screen por ecrã ou por cabinet), PNG por ecrã, fps, duração, Vídeo de sync (MP4), Sequência de PNG (zip), com progresso no botão.

## Notas
- Nova dependência: `mp4-muxer` 5.2.2 (deprecated a favor de Mediabunny; funciona; migração possível mais tarde).
- Desvio de método: teste e implementação de `ledsyncgen` escritos juntos, sem observar o vermelho.
- Próximas sub-fases (por aprovar): importar ledwalls do 3D para o LED Project; Detect (preencher área arrastada com o cabinet escolhido). Depois: fase 7 (LEDFLOOR + forma LED no 3D), fase 8 (Show Live).
