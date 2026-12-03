# Tablatura Pete Bone

App para criar, ouvir e imprimir tablaturas de fanfarra no método de posições do Pete Bone (trompete e trombone), com o ritmo visível numa régua de tempos acima dos números.

- Plano: [`docs/plano.md`](docs/plano.md)

## Estado

| Fase | Situação |
| --- | --- |
| 0 – Fundação (`packages/core`) | ✅ modelo por compasso, tabelas, escolha de posição, validação, forma |
| 1 – MVP | 🟡 cartão de lira (`packages/card`) e app web de testes (`apps/web`: cartão, player, folha A4, importar/exportar). Próximos: editor e repertório |
| 2 – Importação | 🟡 PDF gerado por programa de partitura (`packages/pdf-import`). Próximo: MusicXML |

## Desenvolvimento

Requer Node 22 e pnpm 10.

```
pnpm i
pnpm test
pnpm --filter @pbtab/web dev     # app em http://localhost:5173
```

O app é publicado no GitHub Pages a cada push na `main` (ative em Settings → Pages → Source: GitHub Actions).
