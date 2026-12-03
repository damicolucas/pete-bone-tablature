# Tablatura Pete Bone

PWA para criar, ouvir e imprimir tablaturas de fanfarra (trompete/trombone) no
método de posições 1–7 + 5 embocaduras. Plano completo: `docs/plano.md`.

## Regras

- A tablatura é uma VISÃO: o modelo guarda pitch real (MIDI), `start` e `dur` em ticks (480 por semínima).
- O compasso é a unidade do modelo: cada `Bar` pode ter `meter` (2/4, 3/4, 4/4, 6/8…) e `tempoBpm`; sem eles, herda do anterior.
- Notas pertencem a um compasso (`NoteEvent.bar`) e podem passar do fim dele (ligadura).
- Toda lógica musical vive em `packages/core`, TypeScript puro, sem React e sem DOM.
- Tabelas de instrumentos só em `packages/core/src/instruments.ts`.
- Trombone: tabela = som real + 12. Trompete: tabela = som real + 2.
- Embocaduras: 1 sublinhado, 2 normal, 3 negrito, 4 contorno, 5 contorno + barra em cima.
- `a/b` = linhas alternativas paralelas: cada músico escolhe UMA linha e segue nela até o fim do trecho.
  Nunca é acorde (acorde = duas vozes). Num trecho com linhas, toda nota traz todas ("2/2" quando iguais).
- Fixture de referência: `packages/core/fixtures/bocas-malditas-trombone.json`, gerada por
  `packages/core/fixtures/src/build-bocas-malditas.mjs` (editar o script, não o JSON).
- Interface, mensagens de erro e textos em português (pt-BR). Código e identificadores em inglês.
- Toda mudança no `core` vem com teste.

## Comandos

```
pnpm i
pnpm test        # todos os pacotes
pnpm typecheck
pnpm fixtures    # regenera a fixture
```
