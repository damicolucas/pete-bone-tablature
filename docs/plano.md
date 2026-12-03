# App de Tablatura Pete Bone — Plano

Versão viva (editável): https://claude.ai/artifact/MCALbEDn3bXqovy94xMPvq — este arquivo é uma cópia para o repositório.

## Visão e problema

O app permite criar, ouvir e imprimir tablaturas no método de posições do Pete Bone (posição 1–7 + embocadura pela formatação do número), com o ritmo visível sem exigir leitura de partitura.

Hoje a fanfarra lê a tablatura em papel, muitas vezes recortado e preso no instrumento. Os números dizem qual nota tocar, mas não quando nem por quanto tempo. Isso pesa mais na harmonia. Sinais como `-`, `.` e `( )` são usados sem significado fixo.

**Para quem:** integrantes da fanfarra (trompete e trombone), a maioria sem formação musical. Vários montam arranjos.

**A prova de conceito validou** ([cartão de Turma do Funil](https://claude.ai/artifact/1r5h6Lr2tVQ6LkcLvLAy3P)):

- A régua de tempos acima dos números mostra o ritmo sem mudar a forma como o grupo lê as notas.
- Casas de 1ª e 2ª vez substituem os parênteses.
- O player com destaque nota a nota revela erros de escrita.
- Na intro, `a/b` não é acorde nem escolha nota a nota: são duas linhas paralelas. Quem escolhe a 1ª segue nela até o fim do trecho.

## Decisões

- A tablatura é uma *visão*: cada nota guarda altura real, início e duração; posição e embocadura são calculadas.
- Números e as 5 embocaduras ficam como o grupo usa hoje. Sinais antigos (`-`, `.`, `( )`) não são mantidos.
- O ritmo vai numa camada separada (a régua).
- Duas visões do mesmo dado: grade de edição na tela e cartão compacto para impressão.
- Trompete e trombone; várias vozes sincronizadas por música.
- Sem contas e sem servidor no início: compartilhamento por arquivo ou link.
- Entrada: importar partitura (MusicXML/MIDI, fase 2) ou escrever na mão.
- **O compasso é a unidade do modelo**, com fórmula própria (2/4, 3/4, 4/4, 6/8), herdada do anterior até mudar.

## Glossário

| Termo | Significado |
| --- | --- |
| Posição | 1–7: pistos (trompete) ou vara (trombone) |
| Embocadura | 1–5, grave → agudo: sublinhado · normal · **negrito** · contorno · contorno + barra em cima |
| Voz | Uma linha de notas de um instrumento (ex.: Trombone – melodia) |
| Régua de tempos | Ponto grande = tempo (pulso), ponto pequeno = contratempo |
| Nota segura | Traço depois do número até onde a nota termina |
| Pausa | Espaço vazio sob um ponto |
| Seção / Forma | Blocos nomeados (Intro, A, B) e a ordem em que tocam |
| Casa (1ª/2ª) | Final diferente de uma seção em cada repetição |
| Linhas alternativas `a/b` | Duas linhas paralelas no mesmo trecho: quem toca a 1ª segue na 1ª, quem toca a 2ª segue na 2ª (geralmente a mesma melodia oitavada). Todo grupo mostra as duas, mesmo iguais (`2/2`) |

## Regras dos instrumentos

Tabelas em `packages/core/src/instruments.ts` (células cinzas = alternativas).

- **Trombone:** tabela = som real + 12 (confirmado no áudio: posição 2, emb. 1 = La3 na tabela soa La2).
- **Trompete (Si♭):** tabela = som real + 2 (a confirmar com gravação do grupo).
- Mesma posição + embocadura soam com uma oitava de diferença entre os dois.

## Formato impresso

| Elemento | Como aparece |
| --- | --- |
| Número | Posição 1–7, formatado pela embocadura |
| Ponto grande | Cada pulso: 2 em 2/4, 3 em 3/4, 4 em 4/4, 2 em 6/8 (de 3 colcheias) |
| Ponto pequeno | Subdivisão (colcheia); semicolcheia só onde houver |
| Traço | Nota segura; atravessa barras |
| Vazio | Pausa |
| Barra fina + número | Fim de compasso; numeração por seção (A1…A16) |
| `‖:` `:‖` / colchete 1ª, 2ª | Repetição e casas, a 2ª alinhada sob a 1ª |
| Fórmula pequena acima | Compasso onde a fórmula muda |
| Barra dupla | Fim |

Layout: mesma largura por tempo; compassos por linha = 4 em 2/4, 3 em 3/4, 2 em 4/4, 3 em 6/8, 2 em 6/4. Coluna de anacruse reservada em todas as linhas. Seção não quebra no meio da linha. Tamanho padrão: cartão de lira = A4 em pé reduzido a 10 cm de altura (70,7 × 100 mm); 4 cartões por folha A4 com marcas de corte. A4 e meio A4 inteiros continuam como opção. Todas as vozes compartilham numeração e layout.

## Fases

| Fase | Entrega | Pronto quando |
| --- | --- | --- |
| 0 – Fundação | Modelo, tabelas, `toFingering`, validação, (de)serialização | Turma do Funil existe como JSON e passa nos testes ✅ |
| 1 – MVP | Editor em grade, vozes, player, cartão PDF, compartilhar, repertório, biblioteca offline | Um integrante monta uma música nova e imprime o cartão ✅ (falta testar no ensaio) |
| 2 – Importação | PDF de programa de partitura ✅, MusicXML ✅ (MIDI depois) e fontes de músicas (pasta, URL, Google Drive) ✅ | Partitura baixada da internet vira tablatura revisável em < 5 min |
| 3 – Educação | Partitura sincronizada ✅, nomes das notas ✅, tabela de posições, figuras de ritmo e quiz ✅ | Quem só lê tablatura identifica figuras rítmicas básicas |
| 4 – Extras | Contas/biblioteca compartilhada, OMR, edição colaborativa | Decidir após uso real |

### Histórias do MVP

1. **Escrever uma nota:** posição → notas da posição → embocadura → duração. Atalhos 1–7, ↑↓, teclas de duração.
2. **Validar o compasso:** compassos com problema ficam em vermelho e o cartão não exporta.
3. **Linhas alternativas** `a/b`: o trecho ganha uma 2ª linha; o player toca a linha escolhida; a validação avisa se alguma nota do trecho não traz as duas.
4. **Várias vozes** empilhadas e alinhadas no tempo.
5. **Ouvir:** tudo, seção, voz solo/mudo; metrônomo, andamento 50–100%, loop, destaque da nota; casas seguem a forma.
6. **Imprimir o cartão** por voz e tamanho.
7. **Compartilhar** `.pbtab.json` ou link.
8. **Biblioteca local** (IndexedDB), offline como PWA.
9. **Fórmula de compasso:** escolher ao criar e trocar a partir de qualquer compasso; notas que não couberem são apontadas, não apagadas.
10. **Repertório (ordem das músicas):** listas com nome (ex.: "Bloco 2027"), reorganizadas arrastando; uma música pode estar em várias listas; imprime os cartões de uma voz de todo o repertório, na ordem e numerados, 4 por folha A4; compartilhado como arquivo (`Setlist { id, name, items: { arrangementId }[] }`).

## Arquitetura

PWA estático, monorepo pnpm + Turborepo. `packages/core` (TS puro) no centro; editor e importação escrevem no modelo; cartão, player e biblioteca leem dele.

| Camada | Escolha |
| --- | --- |
| App | Vite + React + TS, vite-plugin-pwa |
| Estado | Zustand + undo/redo |
| Render | SVG próprio a partir de `layoutCard` |
| PDF | Impressão do navegador com `@page`; svg2pdf.js + jsPDF se precisar |
| Áudio | Tone.js + samples CC0 (verificar licença) |
| Importação | MusicXML (DOMParser) + `@tonejs/midi` |
| Partitura | OpenSheetMusicDisplay ou VexFlow (fase 3) |
| Armazenamento | IndexedDB (idb-keyval) + lz-string |
| Fonte | Barlow Condensed (OFL) |
| Testes | Vitest no core; Playwright com snapshot do cartão |

## Algoritmos

1. `toFingering` — Viterbi na voz inteira: custo = distância de posição + mudança de embocadura + penalidade de célula cinza; `fingering` manual é restrição fixa. ✅
2. `validateBars` — compasso a compasso contra a fórmula daquele compasso; sobreposição na execução real (inclui ligaduras e casas). ✅
3. `expandForm` — forma → linha do tempo: 1ª casa quando a seção se repete em seguida, senão 2ª; anacruse não toca na repetição imediata. ✅
4. `layoutCard` — modelo → primitivas de desenho por linha (régua, números, traços, barras, casas, anacruse, continuação de ligadura). ✅ Desenho em SVG em `packages/card` (`renderCardSvg`, `renderSheetSvg`). ✅
5. `importPdf` — PDF gerado por programa de partitura (Sibelius, MuseScore, Finale) → arranjo, no navegador: pdf.js extrai símbolos da fonte musical e traços; o importador reconhece pautas, barras, alturas (clave, armadura, acidentes), duração (cabeça, vigas, bandeirolas, pontos, quiálteras), ligaduras de prolongamento, fórmulas, andamentos e nomes de seção, e avisa compassos que não fecham e acordes. ✅ (`packages/pdf-import`)
6. `importMusicXml` — MusicXML (.musicxml/.xml/.mxl) → arranjo: transposição, repetições e casas viram seções e forma; acordes ficam com a nota de cima, com aviso. ✅ (`packages/musicxml`)
7. `toStaff` — voz → compassos de partitura (figuras alinhadas ao tempo, pausas, ligaduras entre compassos, tercinas, acidente só quando muda no compasso). Desenhado com VexFlow no app. ✅
8. Fontes de músicas (`apps/web/src/sources.ts`) — pasta do computador (File System Access; em outros navegadores, leitura única da pasta), endereço (página de pasta, índice JSON ou arquivo; ex.: `npx http-server --cors` numa pasta local) e pasta do Google Drive (OAuth só leitura, precisa de um Client ID). Sincronizar importa só o que é novo ou mudou. ✅

### Como está no app (dez/2026)

- Biblioteca, repertórios e fontes no IndexedDB; app instalável e funciona sem internet (PWA).
- Repertório: listas com nome, arrastar ou ↑↓ para reordenar, impressão numerada de uma voz (6 por folha deitada, ou 8 ou 4), arquivo de repertório com as músicas dentro. A tela da música não tem mais a "folha" com cópias.
- Player: conta como a regente (palavras grandes na tela) antes de entrar; agenda o áudio ~2 s à frente e as notas longas soam ligadas (pausa fixa de 30 ms entre notas).
- Cartão no estilo HONK: "x2" quando a seção toca duas vezes seguidas, frase da letra no fim da seção, "Ent:" na linha da forma.
- Aprender: como ler o cartão, tabela de posições tocável, figuras de ritmo no formato do cartão, quiz de posições; no cartão, "Nomes das notas" e "Partitura junto" (destaca junto com o cartão).
- Base da fanfarra: os cadernos (PDF do Illustrator) entram com posições, prateleiras, seções, forma, entrada e frases da letra, com ritmo provisório (uma colcheia por número); o ritmo de verdade entra pelo toque (Editar → Marcar o ritmo). Trem das Onze, Marchley e Êmorio vêm das partituras do MuseScore, com ritmo. Repertórios das saídas (2025–2026) num arquivo de biblioteca.
- Escolhas que mudaram do plano: estado com hooks do React (sem Zustand), áudio sintetizado com PeriodicWave (sem samples), IndexedDB próprio (sem idb-keyval).

## Perguntas em aberto

- [x] Medida do cartão de lira: 70,7 × 100 mm (A4 em escala). Falta testar impresso no ensaio.
- [x] "Ent:" é a contagem da regente antes de a fanfarra entrar (na cabeça ou no contratempo), diferente em cada música. No app: texto do cartão + contagem que o ▶ usa (`countIn`), e a posição de entrada é calculada pela anacruse. Falta: o que exatamente "3/4 - 5" conta na Turma do Funil.
- [x] Ritmo da HONK: parecido o bastante (dá para ajustar o andamento no player).
- [x] Tabelas conferidas com a tabela oficial da fanfarra (Caderno Bone/Tuba): trompete escrito em Si♭ (1ª posição = C4, G4, C5, E5, G5, C6), com 6ª embocadura; trombone = som real + 12.
- [x] Trombone, 7ª posição na 5ª prateleira (7 oco com chapéu): fica vazia — na 7ª posição a fanfarra usa praticamente só as duas prateleiras mais graves.
- [x] Na interface, embocadura se chama "prateleira", como na tabela da fanfarra.
- [ ] Quantas vozes por arranjo.
- [ ] Repertório: 2/4, 3/4, 4/4, 6/8 — algum outro?
- [ ] Onde publicar o app: GitHub Pages pronto no repositório (falta ativar em Settings → Pages → Source: GitHub Actions).
- [ ] Google Drive: criar o Client ID da fanfarra (passo a passo no app, em Músicas → Fontes → Google Drive).
