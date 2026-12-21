# SPEC — "Raciocínio nos resumos" e contrato com o proxy LiteLLM (pedido de 21/12/2026)

Data: 21/12/2026. Base: `dcead5d` (último commit; entrega de 20/12/2026 já
enviada). Ramo de trabalho: `arena/031ac07a-contextflow`. Sem PR. As entregas
anteriores e os seus aceites pendentes não são tocados.

Escrita antes de qualquer mudança de comportamento, como pedem `AGENTS.md` e a
skill de execução por fatias. O que não estiver aqui não entra.

## 1. Objetivo

1. Preferência global **"Raciocínio nos resumos"** com duas opções: **Padrão do
   provedor** e **Desativar raciocínio**.
2. Contrato explícito e validado com o proxy LiteLLM: o ContextFlow expressa a
   preferência; o proxy aplica o parâmetro certo ao destino configurado.
3. Diagnóstico correto das respostas do provedor (texto final válido, vazia,
   apenas raciocínio, saída cortada, tempo limite, parâmetro de raciocínio não
   suportado).
4. Implementação modular, 11 testes obrigatórios e Playwright em navegador real.
5. Exemplo saneado de configuração do proxy e script para o proprietário validar
   a integração real.

## 2. Fatos que sustentam o desenho

**Observação do proprietário (21/12/2026).** Transcrição de ~42 min (1.065
segmentos, ~50 mil caracteres) atrás do LiteLLM: (a) configuração original,
raciocínio padrão → HTTP 200 em ~32 s, `finish_reason: "stop"`, apenas
`reasoning_content`, sem `message.content` utilizável; (b) 8.192 tokens de
saída, raciocínio padrão → 200 em ~26 s, só raciocínio; (c) 8.192 tokens,
raciocínio desativado → 200 em ~24 s, 4.501 caracteres de texto final. Baixar
só o limite de saída não resolveu; desativar o raciocínio resolveu nesta
comparação. Parâmetro que funcionou com o Nemotron:
`{"chat_template_kwargs": {"enable_thinking": false}}` — não é universal. Não é
prova para todos os modelos nem para aulas de 3 horas.

**Código atual.** `provedores.ts` trata HTTP 200 sem texto no provedor
`compativel` como `resumo_vazio` e **repete o pedido até 3 vezes**; nunca lê
`reasoning_content`. O snapshot do trabalho congela a configuração inteira no
aceite e a assinatura da estimativa é o hash da configuração inteira; a
identidade de reuso (`versao`) lista campos explicitamente.

**LiteLLM (documentação pública e laboratório local, sem geração real).** A
versão do proprietário é desconhecida. O contrato foi validado contra
**LiteLLM 1.114.2** (última do PyPI em 19/12/2026) com destino HTTP controlado:

| Verificado | Resultado |
| --- | --- |
| `GET /v1/model/info` (e `/model/info`) | devolve `model_info` de cada destino, inclusive campos próprios; `litellm_params` sai sem `api_key` |
| `async_pre_call_hook` | roda antes do roteamento; vê os cabeçalhos da requisição; enumerar o grupo (`llm_router.get_model_list`) devolve todos os destinos com seu `model_info`; recusar com `HTTPException` **não chama nenhum destino** |
| `async_pre_call_deployment_hook` | roda por tentativa, depois da escolha do destino; `kwargs.model_info` é o do destino escolhido; parâmetros injetados chegam ao corpo enviado ao destino |
| `nvidia_nim` + `chat_template_kwargs` no topo | chega ao corpo do destino (validado com destino controlado) |
| `reasoning_effort` em `nvidia_nim` | `UnsupportedParamsError` (HTTP 400): o LiteLLM **não** traduz; com `drop_params: true` seria descartado em silêncio |
| Cabeçalhos de resposta | `x-litellm-version`, `x-litellm-model-id`, `x-litellm-model-name`, `x-litellm-model-group`, `x-litellm-call-id`, `x-litellm-attempted-retries`, `x-litellm-attempted-fallbacks`; cabeçalhos devolvidos pelo gancho são acrescentados |
| Fallback para grupo sem declaração | o gancho do destino recusa: nenhum pedido chega ao destino sem declaração |
| Proxy sem `master_key` | 1.114.2 recusa iniciar |

Grupo curinga (`model_name: "*"`) também é enumerado. O LiteLLM 1.114.2 exige
`master_key` para iniciar; o script de validação não depende disso.

## 3. Decisões

### 3.1 Preferência

- Campo `raciocinio: 'padrao' | 'desativar'` em `ConfigResumo`, no mesmo
  `ia/config.json`. Ausente (instalação ou configuração antiga) → `padrao`.
  Valor inválido → 422. Gravação completa sem o campo mantém o valor salvo
  (cliente antigo não apaga a preferência), como no estilo padrão.
- Salva na hora em que muda (`somenteRaciocinio: true`), para que a tela nunca
  pareça pronta com uma preferência que o motor não tem.
- Vale para geração individual, em lote e automática após importação. Fica
  congelada no snapshot do trabalho no aceite: mudar depois não altera trabalho
  aceito.
- **Identidade de reuso:** o hash de `versao` só acrescenta
  `raciocinio: 'desativar'` quando a preferência é essa. Com `padrao` a fórmula
  é idêntica à anterior — resumos antigos continuam sendo reutilizados e
  nenhum histórico muda; um resumo feito sob uma preferência não é reutilizado
  sob a outra. A assinatura da estimativa já inclui a configuração inteira:
  estimativa feita antes da troca é recusada.
- Não existe "Forçar raciocínio ativado" nesta entrega.

### 3.2 Contrato com o proxy

**O que é código do ContextFlow** (passo 1, 2 e 5) e **o que é configuração
externa obrigatória** (passos 3 e 4):

1. **Preferência expressa por cabeçalho.** Com "Desativar raciocínio", o
   ContextFlow envia `X-ContextFlow-Raciocinio: desativado` em
   `POST {baseUrl}/chat/completions`. Nenhum parâmetro é acrescentado ao corpo.
   Com "Padrão do provedor" não envia cabeçalho nem parâmetro.
2. **Verificação antes de qualquer chamada** (somente leitura):
   `GET {baseUrl}/model/info` (ou `{baseUrl}/v1/model/info`). Todos os
   destinos cujo `model_name` é o modelo configurado precisam declarar
   `model_info.contextflow_raciocinio.desativar.parametros` (objeto não
   vazio). Se o endpoint não responder, a chave não puder ler, o modelo não
   aparecer ou algum destino não declarar → erro recuperável
   `raciocinio_nao_suportado`, **sem nenhuma chamada de geração**. Resultado
   positivo vale por 60 s por destino; é descartado ao salvar a configuração.
3. **Declaração por destino, no proxy** (configuração externa):
   ```yaml
   model_info:
     contextflow_raciocinio:
       desativar:
         parametros:
           chat_template_kwargs:
             enable_thinking: false
   ```
4. **Gancho registrado no proxy** (configuração externa):
   `litellm_settings.callbacks: contextflow_raciocinio.instancia`. Regras:
   sem o cabeçalho, não altera nada; com `desativado`, confere **todos** os
   destinos do grupo antes do roteamento e recusa com HTTP 409
   (`contextflow_raciocinio_nao_suportado`) se algum não declarar; aplica ao
   destino escolhido os parâmetros declarados, exatamente como escritos, e
   recusa com HTTP 409 (`contextflow_raciocinio_parametro_descartado`) se o
   mapeamento do LiteLLM os traduzisse ou descartasse; em destino de fallback
   sem declaração, recusa; toda resposta bem-sucedida recebe
   `x-contextflow-raciocinio: desativado`.
5. **Confirmação na resposta.** Com a preferência ativa, o ContextFlow só
   aceita a resposta se ela trouxer `x-contextflow-raciocinio: desativado`;
   sem o cabeçalho → `raciocinio_nao_confirmado`, sem salvar resumo. Código do
   contrato devolvido pelo proxy → `raciocinio_nao_suportado`. Nenhum desses
   casos é repetido automaticamente.

O contrato só existe para o provedor **OpenAI compatível** (proxy LiteLLM).
Com OpenAI, Anthropic ou Ollama diretos, "Desativar raciocínio" é recusado com
`raciocinio_nao_suportado` e orientação — nenhum parâmetro é enviado às cegas.
Não há catálogo de modelos no ContextFlow.

### 3.3 Diagnóstico das respostas

| Situação | Código | Repetição automática |
| --- | --- | --- |
| Texto final válido | — (resumo salvo) | — |
| HTTP 200 totalmente vazio | `resumo_vazio` | não |
| HTTP 200 apenas com raciocínio (`reasoning_content`, `thinking_blocks`, bloco `thinking`, `message.thinking`) | `resumo_so_raciocinio` | não |
| Saída cortada (`length`, `max_tokens`) | `saida_incompleta` | não |
| Tempo limite | `timeout_provedor` | até 3 |
| Cancelamento | `trabalho_cancelado` | — |
| Preferência sem suporte verificável / recusada pelo proxy | `raciocinio_nao_suportado` | não |
| Preferência não confirmada na resposta | `raciocinio_nao_confirmado` | não |
| Destino recusa o pedido (4xx) com a preferência ativa | `requisicao_provedor_invalida` (mensagem acrescenta a orientação) | não |

`reasoning_content` nunca vira resumo; HTTP 200 sem texto nunca vira resumo
pronto. A mudança em relação ao código atual: **200 sem texto deixou de ser
repetido** (antes `resumo_vazio` era repetido até 3 vezes, o que custaria três
chamadas reais para uma resposta que o provedor já deu). `rate_limit`,
`provedor_indisponivel`, `timeout_provedor` e `rede_provedor` continuam com até
3 tentativas. Sem troca automática de modelo e sem aumento silencioso de limite.

### 3.4 Metadados técnicos

Por chamada, o motor registra e devolve no resultado do trabalho: duração,
status HTTP, `finish_reason`, presença e tamanho do texto final e do
raciocínio, uso informado, id de correlação (`x-litellm-call-id` ou
`x-request-id`), versão do proxy, destino (`x-litellm-model-id`,
`-name`, `-group`) e contagem de retentativas/fallbacks. Nunca registra
transcrição, prompt, raciocínio, resposta completa nem credenciais.

### 3.5 Organização

- `resumos/raciocinio.ts` — regras do contrato no lado do ContextFlow:
  cabeçalhos, validade da declaração, leitura de `/model/info`, confirmação.
- `resumos/diagnostico.ts` — classificação da resposta e metadados técnicos.
- `resumos/provedores.ts` — cliente HTTP: usa os dois; não repete 200 sem
  texto; registra metadados.
- `resumos/configuracao.ts` — campo `raciocinio` e `somenteRaciocinio`.
- `resumos/servico.ts` — identidade, snapshot, estimativa, aceite.
- `resumos.js` / `index.html` — seletor na tela Configurações.
- `platform/exemplos/litellm/` — gancho, trecho de configuração e script de
  validação (configuração externa, fora do executável).

## 4. Interface

Em Configurações → "Resumos por IA": seletor **Raciocínio nos resumos** com
"Padrão do provedor" e "Desativar raciocínio", salvo na hora, com nota
explicando que a segunda opção exige o contrato no proxy LiteLLM. A estimativa
mostra a preferência que será aplicada. Sem "Forçar raciocínio ativado".

## 5. Testes

Obrigatórios, com provedor controlado e dados descartáveis
(`testes/integracao/raciocinio-resumos.test.ts`):

1. Configurações antigas continuam compatíveis (e a identidade de reuso não muda).
2. Preferência persiste após recarregar e após reiniciar o motor.
3. "Padrão do provedor" não envia cabeçalho nem parâmetro extra.
4. "Desativar raciocínio" com destino explicitamente compatível: cabeçalho
   enviado, confirmação recebida, resumo salvo.
5. Destino desconhecido/incompatível recusado de forma compreensível, sem
   chamada de geração.
6. Pool com destinos heterogêneos: sem aplicação parcial nem troca silenciosa.
7. Preferência alterada com o trabalho na fila: o snapshot é preservado.
8. Reuso, versões e resumos anteriores preservados.
9. HTTP 200 apenas com raciocínio reproduzindo o erro observado: uma única
   chamada, `resumo_so_raciocinio`, nada salvo.
10. Texto final válido, vazio, limite de saída, tempo limite e cancelamento.
11. Diagnóstico sem conteúdo pessoal nem credenciais.

Playwright em navegador real (`testes/e2e/raciocinio-resumos.mjs`):
configuração (com recarga e reinício), geração individual, em lote e resumo
após importação; a preferência é conferida **no que o provedor controlado
recebeu**, não no rótulo da tela.

## 6. Entrega

Uma fatia por commit: (1) SPEC; (2) motor — contrato, diagnóstico, provedor,
configuração, serviço e testes de integração; (3) interface e Playwright; (4)
exemplo LiteLLM, script de validação, documentação canônica e continuidade.
Regressão completa (`npm test`, `verificar`, `build`, suítes E2E) antes de
fechar. O exemplo não tem chaves e é um trecho a acrescentar, não uma
configuração completa.

## 7. Fora do escopo

- Nova estratégia de fragmentação para aulas longas: registrada como evolução
  separada. Não se promete que desativar o raciocínio resolva todo caso de
  texto longo.
- "Forçar raciocínio ativado"; cadastros por modelo; segundo catálogo de
  modelos; qualquer alteração em importações, biblioteca ou notificações.

## 8. Limites declarados

- A integração real **não** é homologada por dublês: os testes usam provedor
  controlado; o contrato foi validado contra o LiteLLM 1.114.2 com destino
  controlado; o destino real do proprietário é validado pelo script entregue.
- A versão do LiteLLM do proprietário é desconhecida; o script lê
  `x-litellm-version`.
- O gancho entrega parâmetros como escritos. Para provedores cujo mapeamento do
  LiteLLM não confirme a entrega literal, ele recusa em vez de presumir.
