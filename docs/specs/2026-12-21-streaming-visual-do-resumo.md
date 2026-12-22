# SPEC — Streaming visual da geração de resumo

Data: 21/12/2026. Pedido do proprietário. Branch `arena/149091ac-contextflow`,
base `c90f8ad` (merge da PR #4; contém `ad7fe75`). Sem PR, sem merge.

O texto do proprietário nomeia `arena/031ac07a-contextflow`; essa branch foi
unida em `contextflow_node` pelo commit `c90f8ad` (PR #4, 21/12/2026), que é a
base desta sessão. O trabalho é feito na branch da sessão, que é descendente de
`ad7fe75`.

Antes de começar, siga o `AGENTS.md`. Salve este arquivo em `docs/specs/`.

## 1. Pedido

Mostrar a geração do resumo acontecendo ao vivo em **exatamente dois lugares**:

1. a área **RESUMO** do painel de leitura do vídeo;
2. o cartão de **Acompanhamento** já existente (canto inferior direito).

Sem barra de progresso e sem porcentagem para o resumo; sem congelar a
Biblioteca; sem tela nova, sem cartão genérico novo e sem streaming dentro da
grade da Biblioteca.

## 2. Fatos observados no código (base `c90f8ad`)

- `resumos/provedores.ts`: `completar` envia `stream: false` (OpenAI e
  compatível) e lê a resposta inteira com `lerJson`; `#pedir` faz até 3
  tentativas e só repete `rate_limit`, `provedor_indisponivel`,
  `timeout_provedor` e `rede_provedor`; `analisarResposta` classifica a
  resposta; `ERROS` traduz cada classe em código, mensagem e status.
- `resumos/servico.ts`: `processar` resume parte a parte e consolida; grava a
  `fase` do trabalho a cada chamada e um `progresso` estimado
  (`chamadas / limiteChamadas`).
- `painel-leitura.js`: `desenharResumo` mostra o aviso "Há uma geração em
  andamento neste estilo…" acima do texto já pronto; `recarregarVersoes` relê o
  histórico a cada 1,5 s enquanto houver versão pendente ou em processamento.
- `acompanhamento.js`: cada item tem linha de situação e barra; a lista é
  `role="status" aria-live="polite"`; `absorver` só redesenha quando um campo
  exibido muda.
- `trabalhos.js`: a coluna "Progresso" da tabela de Importações mostra barra e
  `%` para qualquer tipo de trabalho.
- `nucleo/http.ts`: toda rota `/api/*` é serializada em JSON em uma única
  resposta (`responder`); não há caminho de resposta em fluxo.
- Testes existentes que fixam o contrato do pedido: `raciocinio-resumos`
  (chaves do corpo `max_tokens`, `messages`, `model`, `stream`),
  `resumos-f6.test.ts` (`stream: false` no Ollama).

## 3. Decisões

### 3.1 Pedido ao provedor

1. `stream: true` **somente** nos formatos OpenAI e OpenAI compatível
   (`/chat/completions`). Nenhum parâmetro novo no corpo: as chaves continuam
   `model`, `messages`, `stream` e `max_tokens`/`max_completion_tokens`. Não é
   enviado `stream_options`: o laboratório de 21/12 mostrou que parâmetro não
   suportado por um destino vira HTTP 400 no proxy, e o uso passa a ser lido
   quando algum evento do fluxo o trouxer.
2. Anthropic e Ollama nativo continuam exatamente como hoje (sem streaming):
   são protocolos diferentes (eventos com blocos; NDJSON) e não há serviço real
   desses formatos neste ambiente para validar. Neles a interface mostra a
   etapa e o tempo, e o resumo só aparece quando fica pronto.
3. Provedor que responde JSON apesar de `stream: true` é lido como hoje: a
   decisão entre fluxo e JSON é pelo `content-type` e pelo início do corpo.

### 3.2 Leitura do fluxo (`resumos/fluxo.ts`, novo)

- Eventos SSE `data:`; linhas terminadas por `\n` ou `\r\n`; comentários
  (`: …`), `event:`, `id:` e `retry:` são ignorados; vários `data:` no mesmo
  evento são unidos com `\n`; `data: [DONE]` encerra; evento final sem linha em
  branco é processado no fim; cortes no meio da linha, do evento ou de um
  caractere UTF-8 são reconstituídos.
- Acumula **separadamente** o raciocínio (`delta.reasoning_content` e
  `delta.reasoning`) e o texto final (`delta.content`); guarda o último
  `finish_reason`, o `usage` quando informado, `delta.refusal` e a presença de
  `delta.tool_calls`; um evento com `error` é repassado à classificação.
- Evento que não é JSON válido, fluxo sem nenhum evento ou corpo acima de
  32 MB: `resposta_invalida` (502), sem repetição.
- A resposta acumulada é convertida no formato de uma resposta única
  (`choices[0].message`, `finish_reason`, `usage`) e passa por
  `analisarResposta`: **as mesmas classes e os mesmos erros** de hoje
  (`texto`, `vazia`, `so_raciocinio`, `limite`, `recusada`, `ferramenta`,
  `invalida`). HTTP 200 sem texto final continua sem repetição.
- O diagnóstico e o `resumos.jsonl` continuam só com metadados: `formato` traz
  os nomes das chaves vistas nos eventos (e as do `delta`), sem valores; no
  modo verboso, `formatoCompleto` descreve a resposta acumulada com tipos e
  tamanhos.
- Cancelar aborta o `AbortSignal` da requisição, o que interrompe a leitura do
  fluxo; o tempo limite continua valendo para a chamada inteira.

### 3.3 Prévia efêmera (`resumos/previa.ts`, novo)

Estado **só em memória**, por trabalho, nunca em banco, histórico, Biblioteca,
log comum ou área de transferência:

| Campo | Significado |
| --- | --- |
| `etapa` | rótulo do motor (`Gerando resumo`, `Resumindo parte i/n`, `Consolidando resumo`, `Aguardando capacidade do provedor`) |
| `parte`, `total` | números quando a etapa é uma parte; `null` na consolidação e na chamada única |
| `final` | `true` só na chamada que produz o texto final |
| `modo` | `aguardando`, `gerando`, `pensando` (chegou raciocínio), `escrevendo` (chegou texto) |
| `inicioEtapa` | instante (ms) em que a etapa atual começou: a chamada, quando há uma; a espera, enquanto não houve chamada |
| `trecho` | cauda recente (600 caracteres) do raciocínio ou do texto da chamada atual |
| `texto` | texto final parcial, **só** quando `final`; limitado a 200 000 caracteres |
| `fluxo` | `true` quando o provedor está enviando em fluxo; `false` quando respondeu sem fluxo; `null` antes da resposta |
| `versao` | revisão que sobe a cada mudança publicada (no máximo a cada 100 ms); a mudança que cai dentro do intervalo fica pendente e vira versão na leitura seguinte, depois do intervalo — o último estado nunca se perde |

- Nova chamada, retentativa ou parte zeram `trecho` e `texto`; a retentativa
  mantém o relógio da etapa. Etapa e chamada publicam na hora; só os pedaços
  de raciocínio e de texto respeitam o intervalo.
- O raciocínio sai da prévia assim que o texto começa (`modo` vira
  `escrevendo`).
- A prévia é removida quando o trabalho termina, falha ou é cancelado. Sem
  raciocínio, `trecho` fica vazio: nada é inventado.

### 3.4 Transporte

`GET /api/trabalhos/:id/previa?desde=<versao>`:

- `{ ativa: false }` quando não há prévia (na fila, terminou, não é resumo);
- `{ ativa: true, versao, semMudanca: true }` quando `desde` é a versão atual;
- `{ ativa: true, versao, etapa, parte, total, final, modo, inicioEtapa,
  trecho, texto, fluxo }` quando mudou;
- 404 para trabalho inexistente.

**Escolha: polling curto só da prévia** (200 ms enquanto o trabalho está em
execução e o lugar está visível), e não SSE. Motivo: `nucleo/http.ts` serializa
toda rota em uma única resposta JSON; SSE exigiria um caminho paralelo de
resposta, reconexão e limpeza, com superfície de teste própria, para um
payload pequeno. A Biblioteca nunca consulta esta rota.

### 3.5 Painel de leitura (área RESUMO)

- Com geração em andamento no estilo da aba aberta, um bloco de prévia aparece
  **acima** do que já existe; o resumo pronto anterior continua na tela, sem
  ser apagado.
- O bloco tem: linha de etapa em linguagem simples com tempo
  (`Pensando… · Parte 2 de 5 · há 42s`), faixa fixa de duas linhas com o
  texto mais recente subindo, e — só na consolidação ou na chamada única — o
  texto final sendo escrito em texto puro (`textContent`, sem Markdown).
- Nas partes, a faixa mostra o raciocínio e, depois dele, o trecho da parte
  sendo escrita; o resumo parcial da parte **nunca** aparece como resumo final.
- Quando a geração fica pronta: a prévia some e o RESUMO mostra só o resumo
  final, renderizado como Markdown uma única vez.
- Quando falha ou é cancelada: a prévia é limpa; o erro ou o cancelamento
  aparece em português claro; o resumo pronto anterior é preservado.
- Pedir uma nova geração **para o estilo da aba aberta** (pelo painel) faz a
  aba acompanhar a nova versão: a versão que estava aberta deixa de estar
  presa, e prévia, desfecho e novo resumo aparecem na mesma aba.
- Com a prévia na tela, a passagem "na fila → em execução" não redesenha as
  abas nem o resumo: o que a pessoa está lendo fica como está.
- Quando a prévia acaba (pronto, falha, cancelamento), o bloco é escondido e
  o seu texto é apagado do DOM: não sobra raciocínio nem texto em andamento.
- Atualizações em lote (200 ms); só `textContent`; a faixa tem altura fixa; a
  transcrição, as abas e a grade não são redesenhadas por pedaço.

### 3.6 Cartão de Acompanhamento

- Para `gerar-resumo`: **sem barra e sem porcentagem**; a situação mostra a
  etapa e o tempo; a faixa fixa de duas linhas mostra o trecho mais recente
  (raciocínio ou texto).
- Os demais tipos de trabalho continuam como estão.
- Quando a prévia acaba, a faixa sai do item e o seu texto é apagado.
- A faixa e a linha de situação ficam fora dos anúncios de leitor de tela
  (`aria-live="off"`); um texto oculto `role="status"` anuncia só a mudança de
  etapa e o fim (pronto, falha, cancelamento).

### 3.7 Tabela de Importações e motor

- A regra "sem barra de progresso nem porcentagem para o resumo" vale para
  qualquer lugar: na tabela de Importações, a linha de `gerar-resumo` mostra
  só a situação ("na fila", "em andamento"), sem trilho e sem `%`. Os demais
  tipos não mudam.
- O motor deixa de gravar `progresso` estimado para `gerar-resumo`.

### 3.8 Fora do escopo

- Aceitar `reasoning_content` como resumo; segunda chamada; limpar `<think>`.
- Mudar valores padrão de contexto/saída, prompt, estilos, divisão em partes,
  consolidação, coleções, Biblioteca, notificações ou o projeto Python.
- Migração de banco, nova dependência ou novo framework.
- Alterar a captura opcional `CONTEXTFLOW_SALVAR_RACIOCINIO` (continua
  separada e igual).
- Streaming no Anthropic e no Ollama nativo.

## 4. Módulos

| Arquivo | Mudança |
| --- | --- |
| `resumos/fluxo.ts` (novo) | acumulador SSE e resposta equivalente |
| `resumos/previa.ts` (novo) | prévia efêmera por trabalho |
| `resumos/provedores.ts` | `stream: true` nos formatos OpenAI/compatível; leitura de fluxo ou JSON; `aoDelta`, `aoIniciarTentativa`, `aoSemFluxo` |
| `resumos/diagnostico.ts` | `formatoDeNomes` reutilizado pelo fluxo |
| `resumos/servico.ts` | prévia por chamada; deixa de gravar `progresso`; a versão em andamento informa o `trabalhoId` |
| `persistencia/repositorio-trabalhos.ts` | resumo concluído não vira `progresso` 1 |
| `trabalhos/rotas.ts` | `GET /api/trabalhos/:id/previa` |
| `aplicacao.ts` | cria a prévia e a injeta no serviço e nas rotas |
| `js/previa-resumo.js` (novo) | cliente de polling, rótulos, tempo, bloco e faixa |
| `js/painel-leitura.js` | bloco de prévia na área RESUMO; acompanha a nova versão do estilo da aba |
| `js/acompanhamento.js` | faixa, sem barra/percentual para resumo, anúncios |
| `js/trabalhos.js` | célula "Progresso" sem barra para resumo |
| `js/faixa-atividade.js` | sem barra para resumo na faixa da Biblioteca |
| `js/resumos.js` | o pedido leva o estilo escolhido até quem enfileirou |
| `js/aplicacao.js` | liga o cliente de prévia aos dois lugares |
| `index.html`, `estilos/principal.css` | bloco do painel e estilos de altura fixa |

## 5. Testes

Provedor HTTP controlado, dados descartáveis.

**Unidade** (`testes/unidade/fluxo.test.ts`): cortes no meio da linha, do
evento e de caractere UTF-8; CRLF; comentários; `[DONE]`; raciocínio e texto
separados; `usage`; `refusal`; `tool_calls`; evento inválido; fluxo vazio.

**Unidade** (`testes/unidade/previa.test.ts`): ciclo de vida; raciocínio sai
quando o texto começa; `texto` só na chamada final; cauda e teto; limite de
versões com publicação pendente; `semMudanca` sem repetir o texto;
retentativa; provedor sem fluxo; remoção.

**Unidade** (`testes/unidade/previa-resumo.test.ts`, DOM mínimo): rótulos e
tempo; o que o bloco mostra em cada etapa (faixa com raciocínio, texto puro
só na chamada final, resumo de parte só na faixa, provedor sem fluxo);
limpeza quando a prévia acaba; retrato repetido não reescreve; cliente de
polling (uma leitura por ciclo, `semMudanca` não repete, `null` no fim,
falha de leitura mantém o último retrato, aba escondida não consulta).

**Integração** (`testes/integracao/fluxo-resumos.test.ts`):

1. fluxo completo com cortes → resumo salvo, classes e erros preservados
   (só raciocínio, vazia, limite, recusa, ferramenta, inválida, erro HTTP,
   tempo limite, cancelamento com leitura interrompida, retentativa sem
   duplicar a prévia), uso quando informado;
2. provedor sem raciocínio e sem streaming → situação honesta, nada inventado;
3. contrato da prévia (campos, `semMudanca`, 404, trabalho que não é resumo);
4. partes: `parte`/`total`, `final`, texto da parte fora de `texto`;
5. privacidade: nada da prévia em banco, histórico, Biblioteca ou
   `resumos.jsonl`;
6. a captura opcional continua separada: só o raciocínio da resposta sem texto
   final, em arquivo próprio.

**Navegador real** (`testes/e2e/fluxo-resumos.mjs`, `npm run test:e2e:fluxo`;
provedor que envia SSE em pedaços de 5 bytes, cortando linha, evento e
caractere UTF-8, com pontos de retenção):

1. painel: faixa enquanto pensa, raciocínio sai, texto final escrito ao vivo
   em texto puro, Markdown só quando pronto, resumo anterior preservado e
   copiável, nada sobrando da prévia no fim;
2. Acompanhamento: faixa, etapa e tempo; sem barra nem porcentagem no cartão,
   na tabela de Importações e na faixa da Biblioteca; anúncios só de etapa e
   de fim; nenhum texto parcial na grade;
3. partes: a faixa mostra a parte; o resumo da parte nunca aparece como
   resumo final;
4. falha e cancelamento: a prévia é limpa, o resumo anterior fica, nada de
   raciocínio na tela, só o resumo anterior continua pronto;
5. provedor sem fluxo: situação honesta ("Gerando…"), nada inventado;
6. desempenho: pedaços pequenos não redesenham grade, abas, transcrição nem
   resumo; faixa de altura fixa; atualizações em lote.

**Regressão**: `npm test`, `npm run typecheck`, `npm run verificar`,
`npm run build`, suítes de resumos/painel/acompanhamento e, se viável, todas
as suítes E2E.

## 6. Critérios de aceite

- A geração aparece ao vivo nos dois lugares e em nenhum outro.
- Não há barra nem porcentagem para resumo em nenhum lugar.
- O raciocínio é temporário: some quando o texto final começa, quando a
  geração termina, falha ou é cancelada; nunca é salvo nem copiado.
- O resumo pronto anterior nunca é apagado antes de o novo ficar pronto.
- Cancelar interrompe a leitura do fluxo.
- Classificação, erros, diagnóstico, registro de chamadas e preferência
  "Desativar raciocínio" (cabeçalho e confirmação) continuam como antes.
- Leitores de tela não anunciam o texto que muda rapidamente; anunciam a
  mudança de etapa e o fim.

## 7. Limites e riscos

- O LiteLLM e os modelos reais do proprietário não foram executados aqui.
- `stream_options` não é enviado: provedores que só informam uso quando
  perguntam deixam de informar tokens de saída; o motor passa a estimar.
- Sem `[DONE]` nem `finish_reason`, o fim limpo do fluxo é aceito como
  resposta completa, como hoje para um JSON válido; corte de conexão durante
  o fluxo é erro de rede e se repete.
- Anthropic e Ollama nativo seguem sem streaming.
- A prévia é perdida se o processo do motor reiniciar.

## 8. Entrega

Um commit, `docs/estado-atual.md` e continuidade atualizados, push para a
branch da sessão. Sem PR, sem merge. O aceite final é do proprietário, no
Windows; não declarar homologado.
