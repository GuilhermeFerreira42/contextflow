# SPEC — Sincronização das coleções entre os módulos da interface

Data: 23/12/2026. Pedido do proprietário. Branch `arena/149091ac-contextflow`,
base `c90f8ad`; esta fatia parte do commit `0cd007e` (SPEC
`2026-12-22-ordem-da-tela-na-selecao`). Sem PR, sem merge.

Antes de começar, siga o `AGENTS.md`. Salve este arquivo em `docs/specs/`.

## 1. Pedido

"As coleções não ficam sincronizadas entre os módulos da interface sem
recarregar a página (F5)."

Coleção é a mesma informação mostrada em quatro lugares: a seção "Minhas
coleções" da árvore lateral, o filtro "Coleção" da Biblioteca, o bloco
"Coleções" da barra de seleção (destino) e a janela "Adicionar link"
(destino). Hoje cada lugar se atualiza por conta própria, e só alguns mudam
depois de cada ação.

## 2. Fatos observados no código (base `0cd007e`)

- `js/aplicacao.js`: `carregarBiblioteca()` lê a lista, as opções e as
  situações em paralelo. `criarArvore({ api, aoFiltrar, aoLimpar,
  aoAbrirVideo })` não recebe callback de coleção. Em `aoAceitar`, o vídeo
  importado é vinculado à coleção e depois chama `carregarBiblioteca()` e
  `arvoreUI.carregar()`. Não existe função compartilhada de atualização.
- `js/arvore-organizacao.js`: `criarColecao()` e `acoesDeColecao()`
  (renomear, esvaziar, excluir) terminam com `await carregar()`, que
  recarrega só a própria árvore. Ao excluir a coleção selecionada, a árvore
  limpa `selecionado` e chama `aoLimpar?.()`.
- `js/adicionar-link.js`: `atualizarColecoes()` lê `/api/colecoes` e
  `preencherColecoes()` mantém o valor de `#adicionar-colecao-destino` quando
  a opção ainda existe, mas só rodam ao clicar em `#abrir-adicionar-link`.
  O módulo devolve apenas `{ ligar, abrir, fechar }`.
- `js/biblioteca.js`: `carregarOpcoes()` preenche `#filtro-colecao` e
  `#colecao-destino` (o valor é mantido quando a opção ainda existe) e chama
  `atualizarSelecao()`. `executar()` termina com
  `Promise.all([carregar(), carregarOpcoes()])`. O envio de
  `#formulario-colecao` chama só `carregarOpcoes()`.
- `js/linhas-provisorias.js`: quando uma importação concluída é vinculada a
  uma coleção, chama `bibliotecaUI.recarregarOpcoes?.()` e
  `arvoreUI.carregar()` direto.
- A linha da grade mostra "N coleção(ões)" (`video.colecaoIds`) e a lista
  pode estar filtrada por uma coleção: esvaziar ou excluir uma coleção sem
  recarregar a lista deixa as linhas velhas.
- Motor: o CRUD de coleções já existe (`POST /api/colecoes`,
  `PATCH /api/colecoes/:id`, `DELETE /api/colecoes/:id/videos`,
  `DELETE /api/colecoes/:id`, `POST /api/colecoes/:id/videos`,
  `DELETE /api/colecoes/:id/videos/:videoId`) e `colecao_videos` tem
  `ON DELETE CASCADE`. Nada muda no motor.

## 3. Decisões

### 3.1 Fonte única

`sincronizarColecoes({ vinculos = false } = {})`, em `js/aplicacao.js`, é a
única função que atualiza as coleções na interface:

1. em paralelo, `bibliotecaUI.carregarOpcoes()`, `arvoreUI.carregar()` e
   `adicionarLinkUI.atualizarColecoes()`;
2. depois, quando `vinculos` é `true`, `bibliotecaUI.carregar()`.

Nenhum módulo de coleção chama outro módulo de coleção: quem muda uma coleção
avisa a aplicação, e a aplicação atualiza os três lugares de uma vez.

### 3.2 Gatilhos

| Módulo | Ação | Aviso |
| --- | --- | --- |
| `arvore-organizacao.js` | criar, renomear | `aoAlterarColecoes()` |
| `arvore-organizacao.js` | esvaziar, excluir | `aoAlterarColecoes({ vinculos: true })` |
| `biblioteca.js` | criar em `#formulario-colecao` | `aoAlterarColecoes()` |
| `biblioteca.js` | `executar()`: adicionar, retirar, remover, reimportar | `aoAlterarColecoes()` |
| `aplicacao.js` (`aoAceitar`) | vídeo importado vinculado a uma coleção | `sincronizarColecoes()` |
| `linhas-provisorias.js` | importação concluída e vinculada | `aoAlterarColecoes()` |

`executar()` continua recarregando a lista; por isso não pede `vinculos`. As
ações "remover" e "reimportar" passam pela mesma fonte porque remover vídeos
também muda a contagem das coleções.

Sem callback (módulo usado sozinho), árvore e linhas provisórias mantêm o
comportamento anterior: recarregam o que recarregavam.

### 3.3 Valor dos seletores

- `#colecao-destino`, `#filtro-colecao` e `#adicionar-colecao-destino`
  mantêm o valor quando a coleção ainda existe (já era assim; continua).
- O chip do filtro ativo é redesenhado depois de `carregarOpcoes()`: ele
  mostra o texto da opção selecionada e ficaria com o nome antigo depois de
  uma renomeação.
- Quando a coleção deixa de existir, `#colecao-destino` e
  `#adicionar-colecao-destino` voltam à primeira opção, e `#filtro-colecao`
  volta a "Todas". Como a lista foi carregada com um filtro que não existe
  mais, `carregarOpcoes()` recarrega a lista sem ele antes de devolver.
- A árvore que exclui a coleção selecionada continua limpando a seleção e os
  filtros (`aoLimpar`), como antes.

### 3.4 Lista

`vinculos: true` marca as ações que mudam quais vídeos estão em quais
coleções: esvaziar e excluir. Nessas ações a lista é relida porque as linhas
mostram "N coleção(ões)" e a lista pode estar filtrada por aquela coleção.
Criar e renomear não mudam nenhuma linha e não tocam na lista.

### 3.5 Fora do escopo

Motor, rotas, modelo de dados e `repositorio-colecoes.ts`; mensagens e
aparência; ordem e seleção de vídeos; a marcação de nó da árvore quando o
filtro muda pelo seletor da Biblioteca; a janela "Adicionar link" continua
atualizando as coleções ao abrir.

## 4. Módulos

| Arquivo | Mudança |
| --- | --- |
| `src/interface/publico/js/aplicacao.js` | `sincronizarColecoes`; callbacks em `criarBiblioteca`, `criarArvore` e `criarLinhasProvisorias`; `aoAceitar` usa a fonte única |
| `src/interface/publico/js/arvore-organizacao.js` | `aoAlterarColecoes` em criar, renomear, esvaziar e excluir |
| `src/interface/publico/js/adicionar-link.js` | exporta `atualizarColecoes` |
| `src/interface/publico/js/biblioteca.js` | `aoAlterarColecoes` em `executar` e em `#formulario-colecao`; `carregarOpcoes` redesenha o chip do filtro e recarrega a lista quando o filtro ativo some |
| `src/interface/publico/js/linhas-provisorias.js` | `aoAlterarColecoes` no vínculo da importação concluída |
| `platform/testes/e2e/sincronizacao-colecoes.mjs` (novo) | dez cenários em navegador real, sem recarregar a página |
| `platform/package.json` | `test:e2e:sincronizacao-colecoes` |

## 5. Testes

Dados descartáveis; nenhum serviço, modelo ou YouTube real.

**Navegador real** (`testes/e2e/sincronizacao-colecoes.mjs`), sem recarregar
a página entre as ações:

1. criar no bloco "Coleções" → aparece na árvore "Minhas coleções", no filtro
   e na janela "Adicionar link"; a nova coleção vira o destino;
2. criar na árvore → aparece no bloco "Coleções" e no filtro;
3. renomear na árvore → bloco, filtro, chip do filtro e janela mostram o novo
   nome, e o valor escolhido continua selecionado;
4. adicionar vídeos, retirar vídeos e esvaziar pela árvore → as contagens
   batem na árvore e no bloco "Coleções"; a lista filtrada acompanha;
5. excluir na árvore → some dos três seletores; com a coleção selecionada na
   árvore, filtro e marcação são limpos; com o filtro escolhido só pelo
   seletor, o filtro cai para "Todas" e a lista volta a mostrar tudo;
6. nenhuma exceção na página e nenhum recarregamento.

**Regressão**: `npm test`, `npm run typecheck`, `npm run verificar`,
`npm run build`, as suítes E2E que tocam coleções e, se viável, a rodada
completa.

## 6. Critérios de aceite

- Depois de qualquer ação de coleção, árvore, filtro, bloco "Coleções" e
  janela "Adicionar link" mostram o mesmo nome e a mesma contagem, sem F5.
- O valor escolhido em cada seletor é preservado enquanto a coleção existir.
- Excluir uma coleção a remove de todos os seletores e nunca deixa a lista
  filtrada por uma coleção que não existe.
- Nenhuma alteração no motor, nas rotas ou no modelo de dados.

## 7. Limites e riscos

- Cada ação de coleção faz três leituras (`/api/colecoes` para as opções da
  Biblioteca e para a janela, e as leituras da árvore). São leituras locais e
  pequenas; em troca, nenhum módulo guarda a lista de coleções para si.
- Ao excluir a coleção selecionada na árvore, `limparFiltros()` já recarrega
  a lista e a sincronização recarrega de novo; o primeiro pedido é cancelado
  se ainda estiver em andamento. Nenhum efeito visível.
- A sincronização não tem fila: duas ações seguidas geram duas sincronizações
  e a última resposta prevalece, como já acontecia com as cargas da árvore.
- A marcação do nó na árvore continua sendo a do último clique em um nó.

## 8. Entrega

Um commit, `docs/estado-atual.md` e continuidade atualizados, push para a
branch da sessão. Sem PR, sem merge. Relatório em português claro: o que
passa a valer, arquivos alterados, números dos testes, o que não foi
executado, hash do commit. O aceite final é do proprietário, no Windows; não
declarar homologado.
