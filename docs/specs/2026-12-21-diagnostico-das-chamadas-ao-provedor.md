# SPEC — Registro das chamadas ao provedor de resumos (diagnóstico de "HTTP 200 sem texto final")

Data: 21/12/2026. Pedido do proprietário, na sequência da SPEC
[`2026-12-21-raciocinio-nos-resumos-litellm.md`](2026-12-21-raciocinio-nos-resumos-litellm.md).
Branch `arena/031ac07a-contextflow`.

## 1. Fatos

- Em 21/12/2026, depois da entrega da preferência "Raciocínio nos resumos", o
  proprietário gerou de novo o resumo de um vídeo de 42 min (1 065 trechos) e
  recebeu: **"O provedor respondeu com sucesso HTTP, mas não devolveu texto
  final para o resumo."** (`resumo_vazio`). É a classe `vazia`: HTTP 200, sem
  texto final e **sem raciocínio reconhecido** pela leitura atual. Difere do
  caso de dezembro (`resumo_so_raciocinio`, em que o raciocínio vinha em
  `reasoning_content`).
- Duas hipóteses continuam abertas: (a) a resposta veio realmente vazia; (b) o
  texto ou o raciocínio chegaram em um campo que o motor não lê.
- O motor já registra metadados técnicos por chamada (console e
  `resultado.diagnostico` do trabalho), mas **não** registra o formato da
  resposta, os dados do pedido nem os cabeçalhos do proxy. Sem isso não é
  possível distinguir (a) de (b).
- O proprietário respondeu a três perguntas: escolheu a opção **(c)** —
  acrescentar formato da resposta e dados do pedido, com arquivo de log, **mais
  um modo temporário mais verboso, só para esta investigação**. Ficaram sem
  resposta: onde o app roda (terminal ou serviço) e qual preferência estava
  ativa na tentativa. Por isso a entrega usa **arquivo** (não depende do
  console) e o registro inclui a preferência de cada chamada.

## 2. Decisões

1. **Registro permanente em arquivo**: uma linha JSON por chamada ao provedor
   em `<pasta de dados>/logs/resumos.jsonl` (`CONTEXTFLOW_DADOS`, ou a pasta
   padrão do SO), com os mesmos metadados técnicos já existentes.
2. **Campos permanentes novos** no diagnóstico de cada chamada:
   - `pedido`: `{ promptBytes, maxSaida, chamada, etapa }` — tamanho do prompt
     em bytes UTF-8, limite de saída configurado, ordem da chamada na geração
     e a etapa (`Gerando resumo`, `Resumindo parte i/n`, `Consolidando resumo`);
   - `formato`: `{ chaves, outras, mensagem, mensagemOutras, escolhas,
     modeloRespondido, idResposta }` — nomes das chaves da resposta e da
     mensagem da primeira escolha, sem valores; nomes fora do padrão
     `^[A-Za-z_][A-Za-z0-9_.-]{0,63}$` são contados em `outras`, nunca
     escritos; `model` e `id` da resposta entram como identificadores
     truncados em 120 caracteres.
3. **Modo de investigação (temporário)**: `CONTEXTFLOW_LOG_RESUMOS`. Ausente
   ou `verboso` → cada linha ganha `detalhe`; `padrao` → só o diagnóstico
   permanente. Nesta entrega o padrão é `verboso` para o teste do
   proprietário não depender de configuração. `detalhe` traz:
   - `formatoCompleto`: caminhos da resposta com tipo e tamanho (strings em
     bytes, listas e objetos em quantidade de itens), sem valores; até 6
     níveis, 2 itens por lista e 200 entradas;
   - `usoCompleto`: o objeto `usage` como devolvido, só números, booleanos e
     `null`; strings viram `texto(N)`; chaves fora do padrão são omitidas;
   - `cabecalhos`: nomes e valores dos cabeçalhos da resposta, truncados em
     300 caracteres; nomes que casam com `key|token|secret|password|senha|
     cookie|auth` (sem distinção de maiúsculas) e valores que contenham a
     chave configurada viram `[redigido]`.
4. **Privacidade (mantida)**: nunca transcrição, prompt, raciocínio, texto da
   resposta, corpo de erro nem credenciais. O log é metadado técnico.
5. **Falha de escrita não interrompe a geração**: o registro engole o erro de
   arquivo e avisa uma vez no console.
6. **Rotação**: ao atingir 5 MiB, `resumos.jsonl` vira `resumos.jsonl.1`.
7. **Sem mudança de comportamento de geração**: nenhuma alteração em
   classificação, repetição, tempo limite, fallback, preferência ou interface.
   O diagnóstico continua não enumerável no erro e segue para
   `resultado.diagnostico`.

## 3. Módulos

| Arquivo | Mudança |
| --- | --- |
| `modulos/resumos/diagnostico.ts` | tipos `PedidoChamada` e `FormatoResposta`; `montarDiagnostico` recebe `pedido` e `formato`; funções puras `descreverFormato`, `descreverFormatoCompleto`, `usoTecnico`, `cabecalhosTecnicos` |
| `modulos/resumos/registro.ts` (novo) | `criarRegistroChamadas`, `arquivoRegistroChamadas` — arquivo JSONL, rotação, modo verboso, falha isolada |
| `modulos/resumos/provedores.ts` | `ClienteProvedor(http, registrador, registro)`; `completar(..., contexto?)` monta `pedido` e `formato` e envia o bruto ao registro |
| `modulos/resumos/servico.ts` | passa `{ chamada, etapa }` a `completar` |
| `nucleo/configuracao.ts` | `registroResumos: 'padrao' | 'verboso'` a partir de `CONTEXTFLOW_LOG_RESUMOS` |
| `aplicacao.ts` | cria o registro, informa o caminho no console e injeta no cliente |

## 4. Testes

`testes/integracao/registro-chamadas.test.ts` (provedor HTTP controlado, dados
descartáveis):

1. 200 sem texto em campo desconhecido: `resumo_vazio`, `pedido` e `formato`
   corretos, nenhum conteúdo privado no diagnóstico.
2. Modo verboso: uma linha por chamada com `detalhe` (formato completo com
   tamanhos, `usage`, cabeçalhos do proxy) e cabeçalhos sensíveis redigidos.
3. Modo padrão: linhas sem `detalhe`.
4. Mapa de chamadas: etapas `Resumindo parte i/n` e `Consolidando resumo`, com
   `chamada` em ordem.
5. Nomes de chave inesperados não entram no formato nem no formato completo.
6. Falha ao gravar o arquivo não interrompe a geração.
7. Rotação: arquivo acima do limite vira `.1`.
8. Linha do console e diagnóstico direto com `contexto` de chamada.

Regressão: `npm run typecheck`, `npm test`, `npm run verificar`, `npm run
build`, runner CDP e as 23 suítes Playwright.

## 5. Entrega

1. SPEC (este arquivo).
2. Motor, registro e testes.
3. Documentação (`docs/03-arquitetura-e-contratos.md`, `docs/estado-atual.md`,
   `platform/README.md`) e continuidade.

## 6. Fora do escopo

- Botão de exportação na interface; log do proxy LiteLLM do proprietário
  (o proxy não é acessível a partir do ambiente de desenvolvimento).
- Alterar a classificação das respostas ou a política de repetição.
- Registrar as leituras de `/model/info` (não são chamadas ao modelo).

## 7. Limites

- Os testes usam provedor controlado; o arquivo de log foi exercitado com
  respostas de 200 sem texto, só raciocínio e texto válido, não com o
  destino real do proprietário.
- O modo verboso é temporário: depois da investigação, o padrão volta a
  `padrao` ou o `detalhe` é removido. Decisão a registrar na continuidade.
- `formatoCompleto` mostra os dois primeiros itens de cada lista; listas com
  muitos blocos aparecem parcialmente.
- Nomes de chave que parecem nomes de campo (letras, números, `_`, `.`, `-`, até
  64 caracteres) são escritos como nomes — é o que torna o formato útil
  (`reasoning_content`, `analise`). O filtro só barra nomes com outros
  caracteres ou acima de 64 caracteres. Valor de campo nunca é escrito.
