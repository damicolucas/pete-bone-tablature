# Bonepetite

Tablatura Pete Bone para fanfarra (trombone e trompete).

App para criar, ouvir e imprimir tablaturas de fanfarra no método de posições do Pete Bone (trompete e trombone), com o ritmo visível numa régua de tempos acima dos números.

- Plano: [`docs/plano.md`](docs/plano.md)

## Estado

| Fase | Situação |
| --- | --- |
| 0 – Fundação (`packages/core`) | ✅ modelo por compasso, tabelas, escolha de posição, validação, forma |
| 1 – MVP | ✅ cartão de lira (`packages/card`), editor, player, folha A4, repertórios, link e arquivo, biblioteca offline (PWA) |
| 2 – Importação | ✅ PDF gerado por programa de partitura (`packages/pdf-import`), MusicXML (`packages/musicxml`), fontes de músicas (pasta, URL, Google Drive) |
| 3 – Educação | ✅ partitura sincronizada (VexFlow), nomes das notas, tabela de posições, figuras de ritmo, quiz |

## Desenvolvimento

Requer Node 22 e pnpm 10.

```
pnpm i
pnpm test
pnpm --filter @pbtab/web dev     # app em http://localhost:5173
```

### Fonte de músicas numa pasta do computador

Qualquer navegador: dentro da pasta, rode `npx http-server --cors` e adicione `http://localhost:8080/` em Músicas → Fontes → Endereço. No Chrome/Edge do computador dá para escolher a pasta direto (“+ Pasta do computador”).

### Google Drive

Precisa de um Client ID OAuth (tipo “Aplicativo da Web”, com a origem do app autorizada e a Google Drive API ativa). Cole no app ou defina `VITE_GOOGLE_CLIENT_ID` no build.

O app é publicado no GitHub Pages a cada push na `main` (ative em Settings → Pages → Source: GitHub Actions).
