# Ordem da tela na cópia e na exportação da seleção — 22/12/2026

Entrega da SPEC
[`docs/specs/2026-12-22-ordem-da-tela-na-selecao.md`](../../../docs/specs/2026-12-22-ordem-da-tela-na-selecao.md),
na branch `arena/149091ac-contextflow` (criada a partir de `c90f8ad`), sobre
o commit `d685ae0` (copiar e exportar a seleção). Sem PR, sem merge. O aceite
é do proprietário, no Windows.

## O que foi entregue

A cópia e a exportação da seleção passam a sair **na ordem da tela**: a ordem
em que os vídeos aparecem na grade quando o botão é clicado, com a ordenação
que a grade está usando.

- Vale para qualquer ordenação, inclusive "Conteúdo do resumo", "Situação do
  resumo" e "Resumo em", para "Selecionar todos os resultados" e para o que
  ainda não foi carregado pela rolagem.
- Trocar a ordenação depois de marcar muda a ordem da cópia; a seleção não é
  alterada.
- Vídeo selecionado que o filtro esconde não está na tela: vai para o fim, na
  ordem em que foi marcado.
- Com menos de dois selecionados nada é pedido ao motor. Se o pedido da ordem
  falhar, nada é copiado nem baixado e a linha de status diz o motivo.
- Nada mais mudou: mensagens, nomes de arquivo, ZIP, contagem de pulados e
  blocos de 5.000.

## Arquivos alterados

Motor:

- `platform/src/motor/src/aplicacao.ts`
- `platform/src/motor/src/modulos/biblioteca/repositorio.ts`,
  `repositorio-sqlite.ts`, `repositorio-memoria.ts`
- `platform/src/motor/src/modulos/biblioteca/servico.ts`

Interface:

- `platform/src/interface/publico/js/ordem-da-tela.js` (novo)
- `platform/src/interface/publico/js/selecao-resultados.js`
- `platform/src/interface/publico/js/biblioteca.js`

Testes e documentação:

- `platform/testes/unidade/ordem-da-tela.test.ts` (novo)
- `platform/testes/integracao/biblioteca-ids.test.ts`
- `platform/testes/interface-publica.d.ts`
- `platform/testes/e2e/exportar-selecao.mjs`
- `docs/specs/2026-12-22-ordem-da-tela-na-selecao.md` (nova)
- `docs/06b-arquitetura-da-interface.md`, `docs/estado-atual.md`

## Comportamento

| Situação | Ordem da cópia e da exportação |
|---|---|
| Marcados um a um, em qualquer ordem | A da grade no momento do clique |
| "Selecionar todos os resultados" | A da grade; com filtro, os visíveis primeiro |
| Ordenação trocada depois de marcar | A da ordenação nova |
| Selecionado fora do filtro | Depois dos visíveis, na ordem em que foi marcado |
| 1 selecionado | Ele mesmo; a ordem não é pedida ao motor |
| Pedido da ordem falha | Nada é copiado nem baixado; a linha diz o motivo |

## Números

- `npm run typecheck` 0; `npm test` 574/574 (28 novos: 10 em
  `unidade/ordem-da-tela.test.ts`, 18 em `integracao/biblioteca-ids.test.ts`);
  `npm run verificar` "TUDO OK"; `npm run build` OK.
- `npm run test:e2e:exportar-selecao` 20/20 (4 cenários novos; os 16
  anteriores ajustados à ordem da tela); `npm run test:e2e:selecao-resultados`
  15/15; `npm run test:e2e:barra-e-leitura` 21/21.
- Rodada completa de regressão: 25 suítes Playwright (256 cenários) e o
  runner CDP (57), 0 falhas, com `TZ=America/Sao_Paulo`.

## O que não foi executado

- Nada no Windows do proprietário, nem com LiteLLM ou modelos reais (não são
  usados por esta fatia).

## Roteiro de homologação no Windows

Prompt de Comando, em `platform`:

1. `git pull` e `npm run dev`.
2. Na Biblioteca, marcar três vídeos de baixo para cima (o último da tela
   primeiro) e clicar em **Copiar**: colar em um editor de texto mostra os
   blocos na ordem de cima para baixo da tela.
3. Com os mesmos vídeos marcados, clicar no cabeçalho "Vídeo" (ordena por
   título) e clicar em **Copiar** de novo: os blocos saem na ordem nova e a
   seleção continua a mesma.
4. Ordenar por "Situação do resumo" e copiar: a ordem segue a coluna.
5. Marcar um vídeo, filtrar por um canal que não o mostra e marcar outro:
   **Copiar** traz primeiro o que está na tela e depois o que ficou fora.
6. **Exportar** com vários: os arquivos dentro do ZIP seguem a ordem da tela
   (o Explorador de Arquivos lista por nome).

## Evidências (fora do Git)

- `evidencias/typecheck.log`, `npm-test.log`, `verificar.log`, `build.log`
- `evidencias/e2e-exportar-selecao.log` — a suíte de copiar e exportar depois
  do último ajuste
- `evidencias/rodada/` — uma pasta por suíte E2E e o runner CDP
- `evidencias/commit.txt` — hash do commit, branch e base
