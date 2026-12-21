# Arquitetura-alvo — monólito modular Node.js + TypeScript

## Forma geral

```
platform/
├── src/
│   ├── motor/            # API HTTP + regras de negócio (Node.js)
│   │   ├── nucleo/       # bootstrap, config, logging, erros, relógio
│   │   ├── modulos/      # biblioteca, ingestao, trabalhos, resumos, configuracao
│   │   ├── persistencia/ # conexão, migrações, repositórios
│   │   └── integracoes/  # ytdlp.ts (processo) · legendas.ts (normalização)
│   ├── interface/        # frontend web local (servido pelo motor)
│   │   └── publico/
│   │       ├── index.html # Biblioteca, Importações, Configurações e sobreposições
│   │       ├── js/       # módulos ES: biblioteca, leitura, árvore, importação
│   │       └── estilos/  # tema grafite escuro + azul, CSS próprio
│   └── compartilhado/    # tipos e contratos usados por motor e interface
├── testes/               # unitários, integração, E2E (CDP em navegador real)
├── scripts/              # dev, build, start, verificação por SO
├── package.json · tsconfig.json · *.config.*
└── dist/                 # build gerado; dados de execução ficam fora do Git
```

Dados: `CONTEXTFLOW_DADOS` ou padrão do sistema operacional
(`%APPDATA%/ContextFlow` no Windows; `$XDG_DATA_HOME/ContextFlow` no Linux,
com fallback `~/.local/share/ContextFlow`). SQLite via `node:sqlite`, sem ORM;
decisão final na SPEC F2. A leitura integra a Biblioteca desde a F5-UI;
detalhes da interface em `06b-arquitetura-da-interface.md`.

A F6 implementa geração por IA e configuração editável específica de resumos.
Preferências gerais do módulo Configuração seguem como alvo da F8.
`resumos/servico.ts` recebe contratos de leitura de vídeos/transcrições injetados
pela composição em `aplicacao.ts`; reutiliza a fila F4 e grava resultado/conclusão
sob o mesmo fencing. Clientes HTTP nativos em `resumos/provedores.ts`.
Migração 005 conserva versões/revisões e snapshots em `resumos_execucoes`.
Configuração não secreta em `ia/config.json`; credenciais separadas em
`ia/secrets.json`, sob a pasta de dados, protegidas por DPAPI CurrentUser no
Windows ou permissões POSIX. API nunca devolve a chave salva.

**Contrato com o provedor de resumos (implementado; registrado em 19/12/2026, revisado em 21/12/2026).**
A geração usa `POST {baseUrl}/chat/completions` com `authorization: Bearer` e
corpo `{ model, messages: [{ role: 'user', content: prompt }], stream: false,
max_tokens: maxSaida }` no provedor OpenAI compatível (`openai`:
`max_completion_tokens`; `ollama`: `POST /api/chat` com `options.num_ctx` e
`options.num_predict`; `anthropic`: `POST /messages` com `max_tokens`), sem
redirecionamento e com `timeoutSegundos` por chamada. O teste de conexão usa
`GET {baseUrl}/models` (`ollama`: `/api/tags`), uma tentativa, e não gera
resumo. Resposta não 2xx: 401/403 → `auth_invalido`; 429 → `rate_limit`; 500
ou mais → `provedor_indisponivel`; demais status (400) →
`requisicao_provedor_invalida` (HTTP 422), "O provedor recusou o pedido.
Confira modelo, contexto e limites de saída."; o corpo da resposta é
descartado — com a preferência de raciocínio ativa (abaixo), ele é lido só
para reconhecer o código do contrato. Rede e tempo limite viram
`rede_provedor` e `timeout_provedor`. Há até 3 tentativas para `rate_limit`,
`provedor_indisponivel`, `timeout_provedor` e `rede_provedor`, com espera
`max(retry-after, 250 ms × 2^(n−1))`; 400, 401 e 403 não são repetidos.
**HTTP 200 sem texto final não se repete** (21/12/2026): o provedor já
respondeu, e a falha vira `resumo_vazio`, `resumo_so_raciocinio`,
`saida_incompleta` (`length`), `resumo_recusado` ou `resposta_invalida`, sem
nova chamada. `reasoning_content`, `thinking_blocks` e `thinking` nunca viram
resumo. Um trabalho falho fica "Falhou" até `POST /api/trabalhos/:id/repetir`
e carrega `resultado.diagnostico` (metadados técnicos das chamadas). O pedido
é o mesmo desde a base `be4f903`; a verificação de 19/12/2026 está em
`estado-atual.md`.

**Raciocínio nos resumos (SPEC `2026-12-21-raciocinio-nos-resumos-litellm`;
implementado em 21/12/2026).** Preferência global `raciocinio: 'padrao' |
'desativar'` em `ia/config.json` (ausente → `padrao`; valor explícito inválido
→ 422; salva na hora por `somenteRaciocinio`; congelada no snapshot do
trabalho, inclusive no resumo automático aceito ao importar). A identidade de
reuso só ganha o campo quando `desativar`: com `padrao` a fórmula é a
anterior, byte a byte, e nenhum resumo antigo muda. "Desativar raciocínio" só
tem suporte verificável no provedor OpenAI compatível (proxy LiteLLM) e
expressa a preferência **só no cabeçalho** `X-ContextFlow-Raciocinio:
desativado` — nenhum parâmetro no corpo. Antes de qualquer chamada de geração
(e no aceite da importação), o motor lê `GET {baseUrl}/model/info` (ou
`/v1/model/info`) e exige que **todos** os destinos do grupo declarem
`model_info.contextflow_raciocinio.desativar.parametros` (nomes reservados do
transporte do LiteLLM são recusados); sem isso, `raciocinio_nao_suportado`
(409) com zero chamadas de geração. A resposta precisa trazer
`x-contextflow-raciocinio: desativado`; sem o cabeçalho,
`raciocinio_nao_confirmado` (502), nada é salvo e o pedido não se repete.
Códigos `contextflow_raciocinio_*` devolvidos pelo proxy viram
`raciocinio_nao_suportado` e não são repetidos; OpenAI, Anthropic e Ollama
diretos são recusados com orientação. Cada chamada registra metadados técnicos
(duração, status, `finish_reason`, presença e tamanho do texto final e do
raciocínio, uso, id de correlação, versão do proxy, destino, retentativas e
fallbacks) — nunca transcrição, prompt, raciocínio, resposta completa nem
credenciais. A estimativa expõe `raciocinio`. No proxy, a configuração é
externa: `platform/exemplos/litellm/` (gancho, trecho de configuração e script
de validação).

**Registro das chamadas ao provedor (SPEC
`2026-12-21-diagnostico-das-chamadas-ao-provedor`; implementado em
21/12/2026).** Cada chamada de geração grava uma linha JSON em
`<pasta de dados>/logs/resumos.jsonl` (`resumos/registro.ts`), com os mesmos
metadados técnicos da linha de console e mais dois campos permanentes:
`pedido` (`promptBytes`, `maxSaida`, `chamada`, `etapa`) e `formato` (nomes
das chaves da resposta e da mensagem da primeira escolha, `escolhas`,
`modeloRespondido`, `idResposta`; nomes fora de
`^[A-Za-z_][A-Za-z0-9_.-]{0,63}$` são contados em `outras`, nunca escritos).
`CONTEXTFLOW_LOG_RESUMOS` (ausente ou `verboso` — padrão temporário desta
entrega; `padrao` desliga) acrescenta `detalhe`: `formatoCompleto` (caminhos
com tipo e tamanho, sem valores; até 6 níveis, 2 itens por lista, 200
entradas), `usoCompleto` (o `usage`, só números, booleanos e `null`) e
`cabecalhos` (nomes e valores truncados em 300 caracteres; nomes que casam com
`key|token|secret|password|senha|cookie|auth` e valores que contenham a chave
configurada viram `[redigido]`). O arquivo nunca recebe transcrição, prompt,
raciocínio, texto da resposta, corpo de erro nem credenciais; falha de
escrita avisa uma vez e não interrompe a geração; ao atingir 5 MiB o arquivo
vira `resumos.jsonl.1`. O diagnóstico continua não enumerável no erro e segue
para `resultado.diagnostico` do trabalho.

**Captura do raciocínio (SPEC `2026-12-21-captura-do-reasoning-content`;
implementado em 21/12/2026).** Exceção opcional e opt-in à regra de
privacidade acima: com `CONTEXTFLOW_SALVAR_RACIOCINIO=1` (só o valor exato
`1`), `ClienteProvedor.completar` grava, logo depois de classificar a
resposta como `so_raciocinio` e sem mudar classe, erro, repetições nem o que
vai para a Biblioteca, um arquivo por chamada em
`<pasta de dados>/logs/raciocinio-<AAAAMMDD-HHMMSS UTC>-<8 hex>.txt`
(`resumos/captura-raciocinio.ts`; pasta 0700, arquivo 0600) com o texto de
`choices[0].message.reasoning_content` ou, na ausência dele, de
`message.reasoning`, sem alteração e em UTF-8. Só esse texto é gravado — nunca
prompt, transcrição enviada, cabeçalhos, chaves ou corpo de erro; a chave
configurada, se aparecer no texto, vira `[redigido]` (só quando tem 4
caracteres ou mais). Falha de escrita registra aviso e devolve o mesmo erro
de antes; ao iniciar com a captura ligada, o console avisa e informa a pasta.
`message.thinking` (Ollama) e blocos da Anthropic ficam fora do escopo. O
arquivo pode conter trechos da transcrição e fica fora do Git; `resumos.jsonl`
continua sem conteúdo.

**Estilos e versões (SPEC `f6-presets-e-rolagem-resumos`).** Uma aba do painel é
um *estilo* estável (`resumos/estilos.ts`); uma geração concluída é uma *versão*
distinta e imutável. A migração 007 cria `resumos_versoes` (ID estável, estilo,
revisão das instruções, texto, revisão da transcrição, modelo, provedor, datas;
gatilho de imutabilidade para versões prontas) e `resumos_selecoes` (vínculo
vídeo → versão fixada na Biblioteca, validado por vídeo e por estado pronto).
`resumos` continua como projeção legada: alimenta `tem_resumo`/`resumo_estado` e
os leitores antigos, sem nunca sobrescrever um pronto. A carga anterior vira
Personalizado sem inferir estilo pelo corpo. Estilo, revisão do preset e revisão
da transcrição entram na estimativa, na identidade de reuso e no snapshot do
trabalho; cliente sem estilo equivale a Personalizado. Rotas: `GET
/api/resumos/estilos`, `POST /api/resumos/:videoId/selecao` e `DELETE
/api/resumos/:videoId/selecao`; `estimar`/`gerar` aceitam `estilo` e
`novaVersao`; `GET /api/resumos/:videoId` acrescenta `versoes` e `selecionada`;
`GET /api/biblioteca/:id/resumo` acrescenta `versaoId`, `estilo` e `fixada`.
A prévia em lote `previaPorVideo` (sem uso pelas rotas atuais) resolve a mesma
versão que `porVideo`: a fixada, se existir. Ler, trocar de aba, abrir
histórico e fixar versão não passam pelo provedor.

**Estilo padrão e escolha na geração (SPEC `f6-estilo-padrao-e-selecao-resumos`).**
A preferência global é o ID estável `estiloPadrao` dentro da configuração não
secreta de resumos (`ia/config.json`), validado contra o catálogo no módulo
`resumos`; ausência, valor que deixou de existir ou cliente antigo resolve para
Personalizado, e ID explícito inválido é recusado antes de enfileirar. `GET
/api/resumos/configuracao` devolve `estiloPadrao` e `GET /api/configuracoes`
devolve `estiloPadraoResumo`. `POST /api/resumos/configuracao` aceita
`{ somenteEstilo: true, estiloPadrao }` (exige configuração já salva); um
salvamento completo sem o campo mantém o padrão guardado. Na importação, `POST
/api/trabalhos` e `POST /api/ingestao/lote` aceitam `resumirAoImportar` e
`estilo` no escopo. O módulo de trabalhos valida o ID antes de criar qualquer
trabalho, congela configuração e estilo no aceite (`resumoAutomatico` no escopo
do pai) e os repassa aos itens de lote na criação e aos de playlist na
descoberta: mudar a preferência depois não altera itens já aceitos. Ao concluir
cada item, `resumos.enfileirarAoImportar` devolve `{ trabalhoId }` ou
`{ mensagem }`, gravado em `resultado.resumoAutomatico`; a identidade de reuso
continua por vídeo, estilo e fonte. A interface faz uma leitura única de
catálogo e preferência (`garantirEstilos`), não guarda falha em cache e bloqueia
a ação dependente até uma nova leitura.

**Revisão da Biblioteca e de Importações (SPEC `f6-revisao-biblioteca-importacoes`).**
`GET /api/biblioteca` aceita `temResumo=1|0` — versão pronta em `resumos_versoes`
ou linha legada pronta sem versão; pendente, em geração e com falha contam como
sem resumo — e `ordenacao` por `criado_em`, `titulo`, `canal`, `duracao`,
`estado`, `resumo` ou `resumo_estado`, com `ordenacaoDirecao` `asc`/`desc`
(padrão `desc` para `criado_em`; `asc` nos demais) e `limite` de 1 a 500 (padrão
50). O filtro vale para o conjunto inteiro e o cursor acompanha o valor
ordenado, com desempate `criado_em DESC, id ASC`. Em `resumo`, a chave é o texto
visível da versão exibida (`cf_texto_visivel(sqlTextoResumoExibido('videos.id'))
COLLATE NOCASE`, na mesma prioridade da leitura: fixada, pronta mais recente,
legada) e células vazias ficam no fim nas duas direções; em `resumo_estado`, a
chave é o rótulo `Pronto`, `Gerando`, `Falhou` ou `Sem resumo`. `GET
/api/trabalhos/:id` e `GET /api/trabalhos/:id/itens` devolvem `videoIdBiblioteca`
(ID do vídeo na Biblioteca, ou `null`), o que habilita "Abrir na Biblioteca" sem
consultar a lista. `GET /api/resumos/configuracao` sempre devolve `estiloPadrao`;
a interface trata a ausência como falha recuperável.

**Regressão de estilos, filtros, colunas e importações (SPEC
`f6-regressao-estilos-filtros-colunas-importacoes`).** A leitura de catálogo e
preferência de estilos distingue catálogo indisponível de preferência
indisponível: `GET /api/resumos/estilos` devolve `contratoEstilos` e `GET
/api/resumos/configuracao` nunca falha por configuração salva inválida — devolve
`configuracao: null`, `configuracaoInvalida: { motivo }` e `estiloPadrao`
resolvido por `estiloPadraoSalvo`; `somenteEstilo` e `somentePrompt` devolvem
409 quando o arquivo salvo é inválido. O HTML servido leva `<meta
name="contextflow-contrato" content="N">` (`CONTRATO_ESTILOS`) para a interface
comparar com a própria constante. `GET /api/biblioteca` aceita `situacoes` (ids
do catálogo de `GET /api/biblioteca/situacoes-resumo`, separados por vírgula; id
desconhecido é 422) e `videoId` (`^[A-Za-z0-9_-]{1,150}$`, combinado aos demais
filtros); cada vídeo traz `situacaoResumo`/`situacaoResumoId` e, quando a
transcrição não está pronta, `transcricao: { estado, motivo, codigoMotivo }`. A
situação do resumo é decidida por uma regra única (`sqlSituacaoResumo` e o
espelho `rotuloSituacaoResumo`). `GET /api/trabalhos/:id` e `/itens` trazem
`contadores` com as oito categorias (`total = naFila + executando + adicionados
+ jaExistentes + atualizados + semLegenda + falhos + cancelados`; `concluidos` é
a quantidade de itens com vídeo na Biblioteca), `classificacao` (só em
`importar-video`), `descoberto` (falso apenas no pai de playlist ainda em
leitura) e `resumoAutomatico` (resultado próprio, com `estado`, `trabalhoId` e
`mensagem`). `GET /api/trabalhos/:id/itens` aceita `resultado` (uma das oito
categorias) e `ordem=finalizados`; valor inválido é 422. `POST
/api/trabalhos/:id/repetir` devolve 202 só quando o trabalho volta à fila (200
com o trabalho inalterado nos demais casos) e, em item `sem-legenda`, força nova
busca de legenda. A classificação (`trabalhos/classificacao.ts`) é do motor; a
interface exibe. As rotas de `/api/trabalhos` e `/api/ingestao` e a execução de
um item de importação vivem em `trabalhos/rotas.ts`, `ingestao/rotas.ts` e
`trabalhos/processar-importacao.ts`; `aplicacao.ts` compõe.

**Ajustes da revisão F6 (SPEC `f6-ajustes-ordem-ordenacao-situacao`).** Nenhuma
rota, parâmetro ou contrato muda. `GET /api/biblioteca?temResumo=` continua
aceito e testado, mas nenhuma tela o envia: a interface usa `situacoes` (ids do
catálogo de `GET /api/biblioteca/situacoes-resumo`) e não envia `situacoes`
quando nada está marcado ("Todos"). A ordenação por título continua no motor
(`ORDER BY` sobre o conjunto filtrado, cursor por `(expressão, criado_em, id)`,
preferência em `sessionStorage` `contextflow.biblioteca.ordem`); mudou apenas o
CSS do botão de ordenação, que ocupa a célula até a divisória de
redimensionamento. A ordem das colunas continua em `localStorage`
(`contextflow.biblioteca.visual`); o cartão de acompanhamento é oculto por CSS
enquanto `#painel-filtros` ou `#painel-colunas` está aberto.

**Seleção de todos os resultados e notificações (SPEC
`f7-selecao-resultados-notificacoes`).** `GET /api/biblioteca/ids` devolve
`{ ids, total }` do conjunto filtrado inteiro: aceita os mesmos filtros de
`GET /api/biblioteca` (`busca`, `estado`, `canalId`, `colecaoId`, `playlistId`,
`temResumo`, `situacoes`, `importadoDe`, `importadoAte`) e ignora ordenação,
cursor e limite; a condição de filtro é montada por uma função única usada
pelas duas rotas; id de situação desconhecido é 422; a rota é literal e vem
antes de `/api/biblioteca/:id`. O módulo `notificacoes` tem quatro arquivos:
`regras.ts` (evento, textos e motivo por código de erro), `repositorio.ts`
(tabela, chave única, paginação), `servico.ts` (criação na transição terminal) e
`rotas.ts` (HTTP). A migração 8 cria a tabela `notificacoes` sem chave
estrangeira; a ligação com vídeo e trabalho é por id e a disponibilidade é
resolvida na leitura. A notificação nasce no fim da transição terminal do
trabalho, dentro da mesma transação (`definirObservadorTerminal` em
`persistencia/repositorio-trabalhos.ts`), uma por trabalho raiz ou por grupo de
resumos (`lote:<chave da requisição>`, `auto:<id da raiz>`); item de
playlist/lote nunca notifica e o polling da interface não cria notificação.
Rotas: `GET /api/notificacoes?limite=&cursor=` (1 a 100, padrão 20; cursor
inválido é 422) → `{ itens, proximoCursor, naoLidas, total }`, `POST
/api/notificacoes/:id/ler`, `DELETE /api/notificacoes/:id` e `DELETE
/api/notificacoes`; id desconhecido é 404. Nenhuma delas toca vídeos, resumos,
coleções ou trabalhos, e a notificação não guarda chave de provedor, comando,
transcrição, texto de resumo, endpoint nem mensagem bruta de erro.

**Atualização da Biblioteca por linha (SPEC `f8-atualizacao-biblioteca-por-linha`,
fatia 1).** `GET /api/biblioteca/posicao` aceita os MESMOS filtros e ordenação de
`GET /api/biblioteca`, mais `videoIds` (1 a 100 ids separados por vírgula), e
devolve `{ total, itens: [{ videoId, posicao, video }] }`: `posicao` é o índice
base zero no conjunto filtrado e ordenado, com o mesmo desempate da listagem
(`criado_em` e `id`), e vem `null` quando o filtro esconde o vídeo ou ele não
existe (`video` vem `null` quando não existe). Ordenar por `resumo` ou
`resumo_estado` é 422 — a interface recarrega a lista, ancorada. A rota é
literal e vem antes de `/api/biblioteca/:id`. A expressão SQL da ordenação é
uma função única (`expressaoDaOrdenacao`), usada pela listagem e pelo cálculo
de posição. `GET /api/biblioteca/:id/resumo` só carrega a transcrição (para
calcular `desatualizado`) quando o cliente pede `?desatualizado=1`; sem o
parâmetro, a resposta não traz esse campo. Nenhuma migração.

**Estado de leitura e "Resumo em" (SPEC `f8-estado-de-leitura-e-resumo-em`,
fatia 2).** Migração 9: `videos.lido_em` e `videos.resumo_em` (ISO-8601;
`NULL` = não lido, sem resumo pronto). `resumo_em` é o `atualizado_em` do
resumo exibido — versão fixada pronta, senão a pronta mais recente (texto mais
longo como desempate), mais as linhas legadas sem versão —, a mesma expressão
de `sqlTextoResumoExibido` trocando o texto pelo instante
(`sqlResumoExibidoEm`); a migração preenche o acervo e nove gatilhos em
`resumos_versoes`, `resumos_selecoes` e `resumos` mantêm o valor. `Video` ganha
`lidoEm?` e `resumoEm?`; `FiltroBiblioteca` ganha `lido?`, `resumoDe?` e
`resumoAte?`; `CAMPOS_ORDENACAO` ganha `resumo_em`. `GET /api/biblioteca`,
`/api/biblioteca/ids` e `/api/biblioteca/posicao` aceitam `lido=1|0`,
`resumoDe` e `resumoAte` (ISO-8601, semiaberto `[de, até)`; valor inválido é
422). `PATCH /api/biblioteca/:id/lido` com `{ "lido": true | false }` →
`{ videoId, lido, lidoEm }`; vídeo inexistente é 404, corpo inválido é 422; a
ação é idempotente (informa o estado desejado, não alterna) e é a única coisa
que escreve `lido_em`. Ordenação `resumo_em`: `resumo_em DIREÇÃO, criado_em
DESC, id ASC`, com os sem resumo no fim nas duas direções, no cursor
paginado, no cálculo de posição e no repositório em memória.

**Vídeo que já existe e notificações separadas (SPEC
`f8-duplicado-e-notificacoes-separadas`, fatia 3).** Sem migração.
`POST /api/ingestao/validar` (validação local, sem rede) passa a responder também
`{ jaExiste, videoId, titulo }`: leitura do banco por `youtube_id`, por
dependência injetada (`videoExistente` em `aplicacao.ts`, sobre
`porYoutubeIdSincrono`). É um retrato do momento; quem decide o resultado é a
importação. `GET /api/notificacoes` aceita `grupo=importacoes|resumos` (outro
valor é 422; sem o parâmetro, todas) e a resposta ganha
`naoLidasPorGrupo: { importacoes, resumos }`; `naoLidas` e `total` continuam
globais. Os grupos saem de `regras.ts` (`TIPOS_POR_GRUPO`, `grupoDoTipo`):
`importacoes` = `importacao`, `playlist`, `lote`; `resumos` = `resumo`. Textos:
vídeo que já existia e não mudou → "Já estava na Biblioteca" / "O vídeo já
estava na Biblioteca. Nenhum vídeo novo foi adicionado."; vídeo completado
agora (classificação `atualizado`) → "Importação concluída" / "O vídeo já
estava na Biblioteca e foi atualizado."; playlist e lote →
"…terminou: N vídeos — 2 adicionados, 1 já existia, 1 atualizado." (só os
contadores maiores que zero, na ordem adicionados, já existiam, atualizados,
falharam; "sem legenda" e "cancelados" seguem como ressalvas). A classificação
`adicionado` | `atualizado` | `ja-existente` é do motor
(`trabalhos/classificacao.ts`) e é a única fonte dessa decisão.

**Arrastar a linha e o cabeçalho para reordenar colunas (SPEC
`f8-arrastar-colunas`, fatia 4).** Nenhuma rota, parâmetro, contrato ou
migração muda. A ordem das colunas continua em `localStorage`
(`contextflow.biblioteca.visual`, campo `ordemColunas`), sem mudança de
formato. Muda só a interface: o arrasto começa na linha inteira do painel
(exceto caixa de marcar e botões) e em qualquer ponto do cabeçalho (exceto a
faixa de redimensionamento), com um limiar de 6 px que separa clique de
arrasto.

**Uma única fonte de verdade por dado.** Nenhum módulo importa detalhes internos de
outro: a comunicação passa por contratos explícitos exportados pela API pública do módulo.

## Fronteiras (módulos e responsabilidades)

| Módulo | Responsabilidade | Não faz |
|---|---|---|
| `biblioteca` | vídeos, canais, playlists/coleções, marcações, filtros, consulta paginada | não baixa nada, não chama IA |
| `ingestao` | aceitar links, inspecionar vídeo/playlist, metadados, obter legenda, normalizar segmentos | não grava direto; devolve dados ao módulo dono |
| `trabalhos` | fila **persistente**, estados, concorrência limitada, cancelamento, retry idempotente | não conhece regra de negócio de vídeo |
| `resumos` | orquestra prompts/modelos, proveniência, status, custos estimados | não renderiza, não lê tela |
| `configuracao` | preferências, endpoints, credenciais de forma segura | não expõe segredo em log/exportação |
| `notificacoes` | avisos de término de trabalho: regras de evento, textos do catálogo, leitura paginada, marcação e remoção | não toca vídeos, resumos, coleções nem trabalhos; não guarda segredo, transcrição, resumo nem mensagem bruta |
| `persistencia` | repositórios e migrações, transações | não contém regra de negócio |
| `interface` | renderização virtualizada, seleção, leitura, busca, preservação de estado de navegação | **não é dona dos dados**; não executa yt-dlp nem acessa chaves |

## Modelo de dados conceitual (não é SQL final)

- `Video(id interno imutável, youtubeId, title, channelId/nome, duration, url, thumbnail, playlistRefs, createdAt, ...)`
- `Transcript(videoId, language, source = manual|auto|importado, status, segments:[{startMs,endMs,text}], rawArtifact?)`
- `Summary(videoId, provider, model, promptVersion, transcriptRevision, text, status, error, timestamps)`
- `Job(id, type, scope, status, attempts, progress, error, timestamps)`
- `Collection(id, title, videoIds)`
- `Notification(id, chave única, tipo, evento, trabalhoId, videoId, titulo, descricao, referencia, detalhe, lida, criadoEm, lidoEm)` — sem chave estrangeira; a existência do vídeo e do trabalho é resolvida na leitura
- `Preferences` e `Secrets` armazenados **separadamente** (segredo nunca junto de preferência comum)

## Contratos de exemplo (não são APIs fechadas)

- `Ingestion.request(url)` → devolve ID de job; `Jobs.get(jobId)` → estado real persistido.
- `TranscriptRepository.find(videoId, language?)` → trechos ordenados com timestamps e origem.
- `Summary.request(videoIds, modelId, promptId)` → jobs rastreáveis e status.
- `Library.query({search, filters, sort, cursor, limit})` → linhas virtualizáveis com chave estável.
- A **interface** não executa yt-dlp nem acessa chaves diretamente.

## Fluxos e falhas

```
URL → validação/normalização → deduplicação → metadados (yt-dlp) → legenda (yt-dlp)
   → persistir → notificação de estado → UI
Resumo: transcrição persistida (revisão) → job → provedor → Summary + custo/erro
Importação com resumo: aceite (configuração e estilo congelados) → transcrição do item
   → job de resumo → resultado do item registra `resumoAutomatico`
Término de trabalho raiz ou de grupo de resumos → notificação na mesma transação → sino
```

- Sem legenda → estado `unavailable` explícito; **não** há Whisper compulsório.
- Queda de rede/processo → jobs recuperáveis; **nunca** duplicar vídeo.
- Cancelamento **cooperativo**; dados já concluídos são preservados.
- Notificação nasce **no servidor**, na transição terminal; a interface só lê, marca, navega e remove. Limpar notificações não apaga nada além delas.
- Chaves, dados pessoais e cookies **não saem** em logs nem em pacote.
- Servidor faz **bind local** por padrão; exposição remota exigiria decisão e autenticação.

## Integração com yt-dlp (implementada na F3)

Arquivos: `integracoes/ytdlp.ts` (processo) e `integracoes/legendas.ts` (normalização).

- Executado por `spawn` com **array de argumentos** e `shell: false` — nunca concatenar
  URL em string de shell. Há teste de injeção: uma URL com `;` e `` ` `` não executa nada.
- `--dump-single-json --skip-download` para metadados; `--write-subs` (manual) ou
  `--write-auto-subs` (automática) em diretório `mkdtemp` próprio, **removido no
  `finally`** mesmo em erro. `--sub-format vtt/json3`.
- Timeout por operação (padrão 60 s) com `SIGKILL` real no processo filho.
- Erro do yt-dlp é traduzido para erro de domínio com código estável; o texto cru vai
  apenas para o log. **A ordem das regras de tradução importa:** rede/TLS é avaliada
  antes de restrição de idade — um erro de rede contém "unable to download" e a
  palavra "page" contém "age".
- Binário: `CONTEXTFLOW_YTDLP` → `yt-dlp` no PATH. Se ausente, `503` com instrução de
  instalação; o app inteiro continua funcionando.

### Prioridade de legenda

Manual primeiro; automática só na ausência de manual. O idioma é escolhido por lista
de preferência (`CONTEXTFLOW_IDIOMAS`, padrão `pt-BR,pt,en`), com correspondência exata
antes de prefixo de idioma. A origem (`manual`/`auto`) é **persistida e exibida** —
o usuário precisa saber o que está lendo.

### Quando não há legenda

Não é erro. A transcrição fica `indisponivel` com `motivo` legível, e o vídeo fica
`parcial` (metadados valem, transcrição não). Nunca se marca `pronto` sem segmento
gravado — o escopo canônico proíbe fingir conclusão.

## Portabilidade

Node suporta Windows/Linux, mas yt-dlp, paths, permissões e instaladores **precisam** de
scripts e testes reais por SO. Não prometer instalação cross-platform sem evidência; a
F1 entrega o esqueleto reproduzível e a F9 a verificação por SO (ou limitação declarada).

## Evolução para V2 (somente previsão)

IDs de conteúdo, segmentos e revisões permitem referência de fonte. Contrato de conteúdo
consultável pode ser criado quando V2 for especificada. **Não** introduzir RAG, vetores,
sessão e memória de chat antecipadamente.
