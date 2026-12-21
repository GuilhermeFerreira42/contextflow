# Captura do `reasoning_content` — 21/12/2026

Pedido do proprietário (21/12/2026): saber se o `reasoning_content` das
respostas sem texto final contém o resumo pronto ou só o raciocínio. Ele não
quer depender de desativar o raciocínio nem alterar o LiteLLM. Pediu uma
captura opcional, temporária, só para esta investigação.

- SPEC: [`docs/specs/2026-12-21-captura-do-reasoning-content.md`](../../../docs/specs/2026-12-21-captura-do-reasoning-content.md)
- Seção canônica: primeira de [`docs/estado-atual.md`](../../../docs/estado-atual.md)
- Contrato do provedor: [`docs/03-arquitetura-e-contratos.md`](../../../docs/03-arquitetura-e-contratos.md)
- Branch `arena/031ac07a-contextflow`; sem PR.

## Fatia (um commit)

1. Este commit — SPEC, motor (`resumos/captura-raciocinio.ts`,
   `provedores.ts`, `nucleo/configuracao.ts`, `aplicacao.ts`), 8 testes de
   integração, documentação e continuidade.

## O que há nesta pasta

Tudo aqui fica fora do Git, exceto este `LEIA-ME.md`.

- `evidencias/app-real-raciocinio-20261221-192331-2cf7621f.txt` — o arquivo
  gravado pelo app real (`npm run dev`, pasta de dados descartável, provedor
  HTTP controlado que devolve só raciocínio) com a captura ligada: 30 400
  bytes, texto exato da resposta.
- `evidencias/app-real-resumos.jsonl` — as duas linhas do `resumos.jsonl`
  dessas execuções (com e sem a variável): `resumo_so_raciocinio` nas duas,
  sem raciocínio e sem transcrição no arquivo.
- `evidencias/app-real-console.txt` — o console das duas execuções: com a
  variável, o aviso de captura e a criação do `.txt`; sem a variável, nenhum
  aviso e nenhum `.txt` novo.
- `evidencias/rodada-completa-2026-12-21.log` — saída da rodada de regressão
  (runner CDP e 23 suítes Playwright).

O provedor de demonstração é o de
`../diagnostico-chamadas-2026-12-21/evidencias/app-real-provedor-de-demonstracao.mjs`,
com o texto de raciocínio trocado por uma frase repetida 400 vezes; ele não
fica em `/tmp` de forma persistente.

## Resultados

- `testes/integracao/captura-raciocinio.test.ts` 8/8; `npm test` 471/471;
  `npm run typecheck` 0; `npm run verificar` "TUDO OK"; `npm run build` OK;
  runner CDP 57/57; 23 suítes Playwright com 217 cenários, 0 falhas.

## Pendências

1. O proprietário gerar uma vez com `CONTEXTFLOW_SALVAR_RACIOCINIO=1` e
   enviar o `.txt` de `%APPDATA%\ContextFlow\logs`.
2. Decidir depois, com SPEC própria: aceitar `reasoning_content` como resumo
   quando `content` vier vazio, ou uma segunda chamada pedindo o resumo final
   (contada na estimativa).
3. Decidir o que fazer com o modo verboso do registro de chamadas.
4. Aceite humano dos três pedidos de 21/12/2026.
