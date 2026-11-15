# Smart Sim Tool

Simulação 3D de projection mapping, paredes LED e projeção imersiva, com desenho técnico em PDF.

## Experimentar já

Abre **`dist/SmartSim.html`** com duplo clique (Chrome ou Edge). Não precisa de instalar nada.

- Clica num elemento para o selecionar; arrasta as setas para o mover. `W` mover, `E` rodar, `F` enquadrar, `Del` apagar, `Ctrl+Z` anular.
- **Cobertura / Lux** muda o que as superfícies mostram.
- **Cablagem LED** — escolhe a controladora, o frame rate e os bits; vê as portas de sinal e os circuitos de corrente tile a tile. Em **Manual**, clica nos tiles pela ordem do cabo.
- **Diagrama** — esquema de sinal. Clica num equipamento para o acrescentar, arrasta para mover, e liga clicando numa saída e depois numa entrada. **Gerar a partir da cena** cria o esquema base.
- **Exportar PDF técnico** gera o desenho A3.
- **Guardar / Abrir** usa ficheiros `.ssim.json` (também podes arrastar um ficheiro para a janela).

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

`npm run typecheck` verifica o núcleo e o PDF. `npm run typecheck:app` verifica também a vista 3D (ainda não foi corrido com os tipos do three.js — pode pedir pequenos ajustes).

## Base de dados

`data/equipment.json` — 26 projetores, 40 lentes, 11 painéis LED, 3 controladoras LED e 10 equipamentos AV. Projetores e lentes vêm da db.json do MapSim; os LED estão em `data/led.json` e as controladoras e o equipamento AV em `data/av.json`. Para regenerar:

```
npm run db -- caminho/para/db.json
```

## Documentação

`docs/ESPECIFICACAO.md` — arquitetura, modelo de dados, fórmulas, layout do PDF e roadmap.
