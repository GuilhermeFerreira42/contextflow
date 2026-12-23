# Filtros exclusivos da barra lateral — fatia 2 — 23/12/2026

Entrega da [SPEC](../../../docs/specs/2026-12-23-filtro-exclusivo-lateral.md)
na branch `arena/149091ac-contextflow`, sobre o checkpoint da fatia 1
`fc590a1`. O commit desta entrega é local; sem PR, sem merge e sem push não
autorizado. O aceite humano no Windows permanece pendente.

## O que foi entregue

Ao clicar em Canais, Playlists, Data de importação ou Minhas coleções, a
Biblioteca limpa os recortes de organização anteriores antes de aplicar o novo
filtro. A navegação troca o recorte, em vez de acumulá-lo.

- `#busca`, estado, leitura, resumo, período, ordenação e seleção por IDs são
  preservados.
- Nenhum evento `change` artificial é disparado nos selects.
- Cada clique faz uma única recarga da lista com os parâmetros finais.
- “Ver todos” limpa somente os recortes da organização e desmarca o nó ativo.
- **Limpar filtros** conserva o comportamento geral: limpa também a busca e os
  demais filtros do painel.
- A exclusão de uma coleção selecionada continua usando a limpeza geral.
- Nenhuma alteração no motor, rotas ou modelo de dados.

Arquivos de implementação: `biblioteca.js`, `arvore-organizacao.js`,
`aplicacao.js` e `platform/package.json`. A nova suíte é
`platform/testes/e2e/filtro-organizacao.mjs`.

## Validação técnica

Execução em Linux, Chromium headless real, SQLite e vídeos descartáveis; nenhum
serviço, modelo ou YouTube real foi usado.

| Verificação | Resultado |
| --- | --- |
| `node --check` nos módulos e na suíte | aprovado |
| `npm run typecheck` | saída 0 |
| `npm test` | 574/574, 0 falhas |
| `npm run build` | concluído em `dist/` |
| `npm run verificar` | "TUDO OK" |
| `npm run test:e2e:filtro-organizacao` | 6/6 |
| Regressão completa | 28/28 comandos E2E |

A suíte cobre playlist → coleção → canal → data, preservação de busca, painel e
seleção, chips, parâmetros da consulta, “Ver todos”, limpeza geral e ausência
de exceções JavaScript.

## O que não foi executado

- Aceite do proprietário no Windows e validação no Chrome do proprietário.
- Serviços reais de YouTube, yt-dlp, LiteLLM ou modelos de IA.
- Implementação das fatias 3 e 4; elas permanecem fora deste commit.
- Push, PR ou merge: não autorizados.

## Roteiro de homologação no Windows

1. Em `platform`, execute `npm run dev` e abra a Biblioteca.
2. Digite uma busca e selecione um filtro do painel.
3. Clique em uma playlist e depois em uma coleção: somente a coleção deve
   permanecer entre os recortes da organização.
4. Clique em um canal e depois em um mês: o data deve substituir o canal.
5. Verifique que a busca, o filtro do painel e a seleção continuam ativos.
6. Use **Ver todos**: os recortes da árvore saem, mas a busca e os filtros do
   painel ficam.
7. Use **Limpar filtros**: a busca e os demais filtros também saem.
8. Confira que não houve F5 nem exceção no console.

## Evidências (fora do Git)

- `evidencias/comandos-e2e/` — logs das 28 suítes da regressão;
- `evidencias/typecheck.log`, `npm-test.log`, `build.log`, `verificar.log` e
  `node-check.log`;
- `evidencias/commit.txt` — hash e branch do checkpoint local.
