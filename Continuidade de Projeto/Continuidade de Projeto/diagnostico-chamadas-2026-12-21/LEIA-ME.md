# Registro das chamadas ao provedor de resumos — 21/12/2026

Pedido do proprietário (21/12/2026, depois de a falha `resumo_vazio` se
repetir em um vídeo de 42 min): gerar um log para saber o que está
acontecendo. Escolheu a opção (c): formato da resposta e dados do pedido, com
arquivo de log, mais um modo temporário mais verboso, só para esta
investigação. Ficaram sem resposta: onde o app roda (terminal ou serviço) e
qual preferência estava ativa na tentativa.

- SPEC: [`docs/specs/2026-12-21-diagnostico-das-chamadas-ao-provedor.md`](../../../docs/specs/2026-12-21-diagnostico-das-chamadas-ao-provedor.md)
- Seção canônica: primeira de [`docs/estado-atual.md`](../../../docs/estado-atual.md)
- Contrato do provedor: [`docs/03-arquitetura-e-contratos.md`](../../../docs/03-arquitetura-e-contratos.md)
- Branch `arena/031ac07a-contextflow`; sem PR.

## Fatias (um commit cada)

1. `5ac2e1d` — SPEC.
2. `ad34f87` — motor: `resumos/registro.ts`, `pedido` e `formato` no
   diagnóstico, `CONTEXTFLOW_LOG_RESUMOS`, 8 testes de integração.
3. Este commit — documentação e continuidade.

## O que há nesta pasta

Tudo aqui fica fora do Git, exceto este `LEIA-ME.md`.

- `evidencias/app-real-2026-12-21-resumos.jsonl` — 25 linhas do app real
  (`npm run dev`, pasta de dados descartável): 200 sem texto com o conteúdo em
  campo desconhecido, 200 só com raciocínio e 200 com texto (22 partes e
  consolidação). Sem transcrição, prompt, raciocínio, resposta nem chave.
- `evidencias/app-real-provedor-de-demonstracao.mjs` — o provedor HTTP
  controlado usado nessa demonstração.
- `evidencias/rodada-completa-2026-12-21.log` — saída da rodada de regressão
  (runner CDP e 23 suítes Playwright).

## Como repetir a demonstração

```bash
cd platform
node evidencias/app-real-provedor-de-demonstracao.mjs &   # 127.0.0.1:4099
CONTEXTFLOW_DADOS=/tmp/cf-log-demo/dados CONTEXTFLOW_PORTA=4790 npm run dev
# Configurar o provedor `compativel` com baseUrl http://127.0.0.1:4099 e modelo
# `meu-pool`, inserir um vídeo com transcrição e gerar o resumo pela API ou
# pela interface. O arquivo fica em /tmp/cf-log-demo/dados/logs/resumos.jsonl.
```

O provedor de demonstração não é persistente em `/tmp`; o arquivo `.mjs` desta
pasta basta para recriá-lo.

## Resultados

- `npm run typecheck` 0; `npm test` 463/463 (8 testes novos em
  `testes/integracao/registro-chamadas.test.ts`); `npm run verificar`
  "TUDO OK"; `npm run build` OK; runner CDP 57/57; 23 suítes Playwright com
  217 cenários, 0 falhas.

## Pendências

1. O proprietário reproduzir a falha e enviar `<pasta de dados>/logs/resumos.jsonl`.
2. Decidir o que fazer com o modo verboso depois da investigação: o padrão
   volta a `padrao` ou o `detalhe` é removido.
3. Aceite humano dos dois pedidos de 21/12/2026.
