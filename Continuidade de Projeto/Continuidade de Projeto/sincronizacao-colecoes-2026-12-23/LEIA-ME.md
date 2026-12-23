# Sincronização das coleções entre os módulos da interface — 23/12/2026

Entrega da SPEC
[`docs/specs/2026-12-23-sincronizacao-colecoes-interface.md`](../../../docs/specs/2026-12-23-sincronizacao-colecoes-interface.md),
na branch `arena/149091ac-contextflow` (criada a partir de `c90f8ad`), sobre
o commit `0cd007e` (ordem da tela na cópia e na exportação). Sem PR, sem
merge. O aceite é do proprietário, no Windows; esta entrega não declara
homologação no Windows.

## O que foi entregue

As coleções passam a ser sincronizadas entre os quatro lugares da interface,
sem recarregar a página (F5):

- árvore lateral **Minhas coleções**;
- filtro **Coleção** da Biblioteca;
- bloco **Coleções** da barra de seleção (destino);
- janela **Adicionar link** (destino).

A aplicação passa a ter uma fonte única, `sincronizarColecoes()`, em
`aplicacao.js`. Quem muda uma coleção avisa a aplicação; nenhum módulo de
coleção chama outro. As leituras da árvore, das opções da Biblioteca e da
janela são feitas em paralelo. Esvaziar ou excluir também recarrega a grade,
porque as linhas mostram a quantidade de coleções e a lista pode estar
filtrada pela coleção.

- Criar, renomear, esvaziar e excluir pela árvore atualizam os quatro lugares.
- Criar pelo bloco **Coleções** e adicionar, retirar, remover ou reimportar
  vídeos pela ação em lote também passam pela fonte única.
- O vínculo de um vídeo importado com uma coleção, tanto na resposta imediata
  quanto na importação concluída, atualiza a árvore, as opções e a janela.
- O valor escolhido em cada seletor é preservado enquanto a coleção existir.
- Ao excluir uma coleção, ela some dos seletores. Se ela era o filtro ativo,
  o filtro volta a **Todas**, a grade é recarregada e a seleção da coleção é
  limpa quando a exclusão vem da árvore.
- O chip do filtro ativo mostra o nome novo depois de uma renomeação.
- Não há alteração no motor, nas rotas ou no modelo de dados.

## Arquivos alterados

Interface:

- `platform/src/interface/publico/js/aplicacao.js`
- `platform/src/interface/publico/js/arvore-organizacao.js`
- `platform/src/interface/publico/js/adicionar-link.js`
- `platform/src/interface/publico/js/biblioteca.js`
- `platform/src/interface/publico/js/linhas-provisorias.js`

Testes e documentação:

- `platform/testes/e2e/sincronizacao-colecoes.mjs` (novo)
- `platform/package.json` (script `test:e2e:sincronizacao-colecoes`)
- `docs/specs/2026-12-23-sincronizacao-colecoes-interface.md` (nova)
- `docs/06b-arquitetura-da-interface.md`
- `docs/estado-atual.md`
- `Continuidade de Projeto/README.md`
- `Continuidade de Projeto/Continuidade de Projeto/LEIA-ME.md`

## Comportamento

| Ação | Resultado na interface |
|---|---|
| Criar na árvore ou no bloco **Coleções** | A coleção aparece na árvore, no filtro, no bloco e em **Adicionar link** |
| Renomear pela árvore | Nome e contagem são relidos nos quatro lugares; o chip ativo mostra o nome novo |
| Adicionar ou retirar vídeos | Contagens e valores dos seletores são relidos; a grade segue o resultado da ação |
| Esvaziar pela árvore | Os vídeos saem da coleção sem serem apagados; contagens e grade são relidas |
| Excluir a coleção selecionada na árvore | A coleção some de todos os lugares; filtro e seleção da coleção são limpos |
| Excluir uma coleção escolhida só no seletor do filtro | A coleção some; o filtro volta a **Todas** e a grade é recarregada |
| Importar um vídeo vinculado a uma coleção | A árvore, as opções e a janela são sincronizadas após o vínculo |

## Números e execuções

Validação técnica feita com dados descartáveis, Chromium real e provedores
controlados; nenhum serviço, modelo ou chave real foi usado:

- `npm run typecheck` 0;
- `npm test` 574/574, 0 ignorados;
- `npm run verificar` "TUDO OK";
- `npm run build` OK;
- `npm run test:e2e:sincronizacao-colecoes` 10/10, sem recarregar a página;
- com os cinco módulos JS revertidos à versão anterior, a mesma suíte:
  2/10, saída 1 (`evidencias/e2e-antes-da-correcao.log`);
- `npm run test:e2e:selecao-resultados` 15/15 em três execuções seguidas.

Rodada final completa de regressão: **27 suítes, 0 falhas** — 26 suítes
Playwright com 266 cenários e o runner CDP com 57 cenários, com
`TZ=America/Sao_Paulo`. Os logs estão em `evidencias/rodada/`.

**Falha intermediária registrada:** uma versão anterior da correção redesenhava
os chips de todos os filtros depois de carregar as opções. Nessa versão,
`selecao-resultados` aprova 13/15: "Remover a seleção completa de um canal
apaga só aquele canal" e, em cascata, "Tela estreita (390×844)". O redesenho
foi restrito ao filtro de coleção; a versão final passa 15/15 e a rodada
completa acima passou. Os logs dessa tentativa estão em
`evidencias/rodada-interrompida/`.

## O que não foi executado

- Aceite do proprietário no Windows do proprietário; o roteiro abaixo fica
  pendente.
- LiteLLM, modelos reais ou serviços externos reais; os testes usam dados
  descartáveis e provedores controlados.
- Abertura de ZIP no Explorador de Arquivos do Windows, pendência da fatia
  anterior de cópia e exportação; esta fatia não altera ZIP.

Não há aceite humano declarado por estes testes.

## Roteiro de homologação no Windows

Prompt de Comando, em `platform`:

1. `git pull` e `npm run dev`.
2. Na Biblioteca, criar uma coleção pelo bloco **Coleções** e conferir, sem
   F5, que ela aparece na árvore, no filtro "Coleção" e em **Adicionar link**.
3. Criá-la também pela árvore e renomeá-la com a coleção escolhida no filtro:
   o nome novo aparece nos seletores, no bloco e no chip do filtro.
4. Adicionar e retirar vídeos; esvaziar a coleção pela árvore. As contagens e
   a grade filtrada acompanham a mudança.
5. Excluir a coleção selecionada na árvore e, depois, outra coleção escolhida
   só no seletor do filtro. Ela some de todos os lugares; o filtro volta a
   **Todas**, a grade é recarregada e a seleção da coleção é limpa.
6. Conferir que nenhuma ação exigiu F5 e que o console não mostrou exceção
   JavaScript.

## Evidências (fora do Git)

- `evidencias/typecheck.log`, `npm-test.log`, `verificar.log`, `build.log`
- `evidencias/e2e-sincronizacao-colecoes.log` — suíte nova após a correção
- `evidencias/e2e-antes-da-correcao.log` — mesma suíte na versão anterior
- `evidencias/capturas/` — quatro capturas dos fluxos
- `evidencias/rodada/` — rodada final completa, um log por suíte e o CDP
- `evidencias/rodada-interrompida/` — logs da rodada intermediária com falha
- `evidencias/commit.txt` — hash do commit, branch e base
