# Streaming visual da geração de resumo — 21/12/2026

Pedido do proprietário (21/12/2026): mostrar a geração do resumo acontecendo
ao vivo em exatamente dois lugares — a área RESUMO do painel de leitura e o
cartão de Acompanhamento —, sem barra de progresso nem porcentagem para o
resumo, sem congelar a Biblioteca, sem tela nova e sem streaming dentro da
grade.

- SPEC: [`docs/specs/2026-12-21-streaming-visual-do-resumo.md`](../../../docs/specs/2026-12-21-streaming-visual-do-resumo.md)
- Seção canônica: primeira de [`docs/estado-atual.md`](../../../docs/estado-atual.md)
- Branch `arena/149091ac-contextflow`, criada a partir de `c90f8ad` (merge da
  PR #4); sem PR.

## Fatia (um commit)

1. Este commit — SPEC, motor (`resumos/fluxo.ts`, `resumos/previa.ts`,
   `resumos/provedores.ts`, `resumos/diagnostico.ts`, `resumos/servico.ts`,
   `trabalhos/rotas.ts`, `aplicacao.ts`,
   `persistencia/repositorio-trabalhos.ts`), interface
   (`js/previa-resumo.js`, `js/painel-leitura.js`, `js/acompanhamento.js`,
   `js/trabalhos.js`, `js/faixa-atividade.js`, `js/resumos.js`,
   `js/aplicacao.js`, `index.html`, `estilos/principal.css`), 42 testes,
   documentação e continuidade.

## O que há nesta pasta

Tudo aqui fica fora do Git, exceto este `LEIA-ME.md`.

- `evidencias/01-painel-pensando.png` … `08-desempenho-escrevendo.png` —
  capturas da execução final de `npm run test:e2e:fluxo` (6/6): painel
  pensando, painel escrevendo, painel pronto, cartão, parte, falha,
  cancelamento e desempenho.
- `evidencias/rodada/` — saída de cada uma das 24 suítes Playwright e do
  runner CDP na rodada completa de regressão (`TZ=America/Sao_Paulo`), e a
  saída da execução final de `test:e2e:fluxo`.
- `evidencias/testes.log` — saída de `npm run typecheck`, `npm test`,
  `npm run verificar` e `npm run build`.
- `evidencias/rodada-utc/` — a primeira rodada completa, em UTC (logo depois
  da meia-noite de 22/12): as duas falhas descritas em «Observações» e as
  repetições que passaram.

## Resultados

- `testes/unidade/fluxo.test.ts` 10/10; `testes/unidade/previa.test.ts` 9/9;
  `testes/unidade/previa-resumo.test.ts` 14/14;
  `testes/integracao/fluxo-resumos.test.ts` 9/9; `npm test` 513/513;
  `npm run typecheck` 0; `npm run verificar` "TUDO OK"; `npm run build` OK.
- `npm run test:e2e:fluxo` 6/6 em quatro execuções seguidas;
  `npm run test:e2e:estilos` 6/6; runner CDP 57/57; 24 suítes Playwright com
  236 cenários, 0 falhas (`TZ=America/Sao_Paulo`).
- Provedor HTTP controlado que envia SSE em pedaços de 5 bytes; nenhum
  serviço, modelo, chave ou YouTube real.

## Observações

- A primeira rodada completa, em UTC, teve duas falhas que não são desta
  fatia: `estado-leitura` (depende da hora local: entre 00:00 e ~01:00 os
  grupos "hoje" e "última hora" se sobrepõem; passou 11/11 com
  `TZ=America/Sao_Paulo`) e `resumos-f6`, cenário "Repetir pelo cartão
  durante um ciclo da fila em andamento" (corrida entre o clique em
  "Repetir" e a primeira leitura do teste; passou 9/9 nas outras quatro
  execuções). Nenhuma das duas foi corrigida aqui.

## Pendências

1. Aceite do proprietário no Windows, com o LiteLLM real.
2. Decidir, com SPEC própria, o que fazer com `reasoning_content`.
3. Decidir o que fazer com o modo verboso do registro de chamadas.
