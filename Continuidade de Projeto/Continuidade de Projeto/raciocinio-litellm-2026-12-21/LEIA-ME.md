# Raciocínio nos resumos e contrato com o proxy LiteLLM — 21/12/2026

Pedido do proprietário (21/12/2026): preferência global **"Raciocínio nos
resumos"** com "Padrão do provedor" e "Desativar raciocínio"; contrato
explícito e validado com o proxy LiteLLM; classificação correta das respostas
do provedor; implementação modular; 11 testes obrigatórios e Playwright em
navegador real; exemplo sanitizado do proxy; script para o proprietário
validar a integração real.

- SPEC: [`docs/specs/2026-12-21-raciocinio-nos-resumos-litellm.md`](../../../docs/specs/2026-12-21-raciocinio-nos-resumos-litellm.md)
- Seção canônica: primeira de [`docs/estado-atual.md`](../../../docs/estado-atual.md)
- Contrato do provedor: [`docs/03-arquitetura-e-contratos.md`](../../../docs/03-arquitetura-e-contratos.md)
- Exemplo do proxy: `platform/exemplos/litellm/` (gancho, trecho de
  configuração, script de validação e `LEIA-ME.md`)
- Branch `arena/031ac07a-contextflow`; sem PR; **aceite humano pendente**.

## Fatias (um commit cada)

1. `78c7db4` — SPEC.
2. `9be3441` — motor: preferência, contrato com o proxy, diagnóstico, 11
   testes de integração; três cenários de `resumos-f6.test.ts` atualizados
   (200 sem texto não se repete; trabalho falho carrega diagnóstico).
3. `3a0c32d` — interface: seletor em Configurações, preferência na
   confirmação da geração, `testes/e2e/raciocinio-resumos.mjs` (6 cenários).
4. `5feb3c6` — só teste: `resumos-f6` espera a resposta de
   `/api/resumos/gerar` antes de ler a fila (corrida reproduzida).
5. Este commit — exemplo LiteLLM, script de validação, documentação e
   continuidade.

## O que há nesta pasta

Tudo aqui fica fora do Git, exceto este `LEIA-ME.md`.

- `laboratorio/` — o que foi usado contra o **LiteLLM 1.114.2** em loopback,
  sem modelo real: `contextflow_raciocinio.validado-no-lab.py` (cópia do
  gancho entregue, idêntica byte a byte), `upstream.py` (destino HTTP
  controlado), `config*.yaml` (grupos de teste; a chave `lab` é descartável),
  `verificar_gancho.py` (18 verificações), `probe*.py` e capturas `*.jsonl`.
- `evidencias/rodada-completa-2026-12-21.log` — saída da rodada final
  (runner CDP e 23 suítes Playwright).
- `evidencias/laboratorio-verificacao-4013.txt` e `-4014.txt` — 18/18 com
  `drop_params: false` e `drop_params: true`.
- `evidencias/laboratorio-script-validacao.txt` — saídas de
  `validar_contrato.py` (confirmado, recusado, sem declaração, grupo
  inexistente, conexão recusada).
- `evidencias/capturas/` — seletor em Configurações, confirmação da geração
  com a preferência e recusa do contrato.

## Como repetir o laboratório

O ambiente em `/tmp/cf-litellm` não é persistente; para recriar:

```bash
python3 -m venv /tmp/cf-litellm/venv
/tmp/cf-litellm/venv/bin/pip install 'litellm[proxy]==1.114.2'
cd "Continuidade de Projeto/Continuidade de Projeto/raciocinio-litellm-2026-12-21/laboratorio"
# destino controlado (porta 4101) e proxy (4013 = drop_params false; 4014 = true)
LITELLM_MASTER_KEY=<descartável> /tmp/cf-litellm/venv/bin/litellm --config config4.yaml --host 127.0.0.1 --port 4013
/tmp/cf-litellm/venv/bin/python verificar_gancho.py 4013
python3 ../../../../platform/exemplos/litellm/validar_contrato.py --base-url http://127.0.0.1:4013 --model pool-ok --comparar
```

## Resultados

- `npm run typecheck` 0; `npm test` 455/455; `npm run verificar` "TUDO OK";
  `npm run build` OK; runner CDP 57/57; 23 suítes Playwright com 217
  cenários, 0 falhas (segunda rodada; a primeira teve uma falha de corrida
  em `resumos-f6`, corrigida em `5feb3c6`).
- `testes/integracao/raciocinio-resumos.test.ts` 11/11;
  `test:e2e:raciocinio` 6/6.
- Gancho: 18/18 no LiteLLM 1.114.2 com destino controlado.

## Pendências

1. O proprietário validar a integração no proxy e destino reais com
   `platform/exemplos/litellm/validar_contrato.py` e, depois, escolher
   "Desativar raciocínio" no ContextFlow.
2. Aceite humano do pedido.
3. Evoluções separadas, fora deste pedido: fragmentação de aulas longas;
   "Forçar raciocínio ativado"; cadastros por modelo.
