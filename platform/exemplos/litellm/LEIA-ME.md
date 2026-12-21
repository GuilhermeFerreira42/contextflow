# Contrato "Raciocínio nos resumos" — lado do proxy LiteLLM

Exemplo de configuração externa do proxy para a preferência global
**Raciocínio nos resumos → Desativar raciocínio** do ContextFlow
(SPEC `docs/specs/2026-12-21-raciocinio-nos-resumos-litellm.md`).

Esta pasta é configuração do **proxy**, fora do executável do ContextFlow.
Nenhum arquivo aqui tem chave, prompt, resposta ou dado de uso.

| Arquivo | Para quê |
| --- | --- |
| `contextflow_raciocinio.py` | Gancho do proxy: aplica a preferência ao destino e confirma na resposta. |
| `config.exemplo.yaml` | Trecho a acrescentar ao `config.yaml` (declaração por destino + registro do gancho). |
| `validar_contrato.py` | Script para validar o contrato no seu proxy real (só biblioteca padrão do Python 3). |

## O contrato em uma página

1. O ContextFlow envia a preferência **só no cabeçalho**
   `X-ContextFlow-Raciocinio: desativado`. Nenhum parâmetro vai no corpo.
   "Padrão do provedor" não envia cabeçalho nenhum.
2. Antes de qualquer chamada de geração, o ContextFlow lê `/model/info` e
   confere que **todos** os destinos do grupo declaram
   `model_info.contextflow_raciocinio.desativar.parametros`. Se faltar em
   algum, a geração é recusada sem chamar o modelo.
3. No proxy, o gancho recusa o pedido **antes de rotear** (HTTP 409) quando
   algum destino do grupo não declara o contrato; aplica ao destino
   selecionado os parâmetros declarados **como escritos**; e recusa (HTTP 409)
   quando o LiteLLM os traduziria, descartaria em silêncio (`drop_params`) ou
   recusaria. Ele nunca contorna essa verificação.
4. Toda resposta bem-sucedida a um pedido com o cabeçalho volta com
   `x-contextflow-raciocinio: desativado`. O ContextFlow só considera o
   raciocínio desativado quando vê esse cabeçalho; sem ele, nada é salvo e o
   pedido não se repete.

Sem o cabeçalho, o gancho não altera nada. Na versão 1.114.2 (verificada em
laboratório), o LiteLLM entrega os cabeçalhos reais da requisição ao gancho em
`proxy_server_request.headers`, `metadata.headers` e
`metadata.requester_metadata.headers`; um `metadata.headers` enviado no corpo
é substituído pelos cabeçalhos reais.

## Como instalar

1. Copie `contextflow_raciocinio.py` para uma pasta no caminho de importação
   do processo do proxy — a mesma pasta do `config.yaml`, iniciando o proxy a
   partir dela, é o caminho mais simples.
2. Acrescente ao `config.yaml` o trecho de `config.exemplo.yaml`: o registro
   em `litellm_settings.callbacks` e, em **cada destino de cada grupo** que
   você quiser usar com "Desativar raciocínio", a declaração
   `model_info.contextflow_raciocinio.desativar.parametros`.
3. Reinicie o proxy e rode o script de validação (abaixo).

Os parâmetros declarados são específicos de cada destino: o exemplo traz o
valor observado para o Nemotron neste projeto, que **não é universal**.
`drop_params: true` pode continuar como está: o gancho recusa o pedido em vez
de deixar o parâmetro ser descartado em silêncio.

## Como validar no seu proxy

```bash
# A chave vem de variável de ambiente; o script nunca a imprime.
export LITELLM_API_KEY=...        # opcional em proxy sem autenticação
python validar_contrato.py --base-url http://127.0.0.1:4000 --model meu-pool
python validar_contrato.py --base-url http://127.0.0.1:4000 --model meu-pool --comparar
```

O script faz uma leitura de `/model/info` e **uma** chamada de geração mínima
(prompt fixo curto, saída pequena) com o cabeçalho; com `--comparar`, faz
também uma chamada sem o cabeçalho. Não repete nada em caso de falha, não
altera configuração e não imprime chave, prompt, raciocínio nem texto de
resposta — só metadados técnicos. Redirecionamentos não são seguidos.

Saída: `0` contrato confirmado de ponta a ponta; `1` contrato não atendido;
`2` erro de uso ou de conexão. Ele também mostra a versão do proxy
(`x-litellm-version`).

Depois disso, no ContextFlow: Configurações → "Resumos por IA" → **Raciocínio
nos resumos: Desativar raciocínio**. A confirmação da geração mostra a
preferência que será aplicada.

## O que cada recusa significa

| Código / situação | Causa | O que fazer |
| --- | --- | --- |
| `contextflow_raciocinio_nao_suportado` (409) | Algum destino do grupo não declara `model_info.contextflow_raciocinio.desativar.parametros`, ou o grupo não tem destino cadastrado. | Declarar o contrato em todos os destinos do grupo, ou usar "Padrão do provedor". |
| `contextflow_raciocinio_parametro_descartado` (409) | O LiteLLM traduziria, descartaria (`drop_params`) ou recusaria os parâmetros declarados para aquele destino. | Revisar os parâmetros declarados daquele destino: eles precisam chegar ao destino como escritos. |
| `contextflow_raciocinio_valor_invalido` (400) | Valor de cabeçalho diferente de `desativado`. | Enviar `desativado` ou omitir o cabeçalho. |
| HTTP 400 do destino | Os parâmetros chegaram, mas o destino os recusou (campo desconhecido para ele). | O parâmetro declarado não é o aceito por aquele destino; conferir a documentação do provedor. |
| 200 sem `x-contextflow-raciocinio` | O gancho não está registrado no proxy (ou não é este proxy). | Registrar `callbacks: contextflow_raciocinio.instancia` e reiniciar. |
| 200 só com raciocínio, sem texto final | O modelo respondeu apenas com raciocínio. | O ContextFlow não repete o pedido e não salva. Conferir se os parâmetros declarados são os que desligam o raciocínio daquele modelo. |

Quando o destino principal falha e o LiteLLM tenta um destino de fallback sem
declaração, o cliente recebe o erro do principal com a recusa do fallback
embutida na mensagem; o ContextFlow reconhece o código do contrato e não
repete o pedido.

## O que foi verificado e o que não foi

- Verificado em laboratório contra o **LiteLLM 1.114.2** (proxy) com destino
  HTTP controlado, sem modelo real: 18 verificações do gancho, com
  `drop_params: false` e `drop_params: true`, além dos cenários de grupo
  curinga e fallback. O script `validar_contrato.py` foi exercitado contra
  esses mesmos proxies (confirmado, recusado, sem declaração, grupo
  inexistente, chave ausente, conexão recusada).
- **Não** verificado: o seu proxy e o seu destino real. A versão do LiteLLM
  do seu ambiente é desconhecida — o script mostra a que o proxy informa.
- O ContextFlow exige que o nome do modelo configurado apareça em
  `/model/info`. Grupos curinga (`*`) não são verificáveis nessa
  pré-checagem e são recusados com mensagem explicativa.
- Desativar raciocínio não promete resolver todo caso de texto longo: a
  fragmentação de aulas longas é uma evolução separada.

## Privacidade

O gancho não registra prompts, respostas, raciocínio nem credenciais. O
ContextFlow registra, por chamada, apenas metadados técnicos (duração, status
HTTP, `finish_reason`, presença e tamanho do texto final e do raciocínio, uso
informado, id de correlação, versão do proxy, destino e contagem de
retentativas/fallbacks).
