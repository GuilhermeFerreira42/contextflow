# Arquitetura da interface

> Documento de apoio. O estado vigente fica em `estado-atual.md`; a especificação
> da reformulação em `specs/f5-ui-reformulacao.md`. Este arquivo explica **como**
> a interface está montada, para quem for mexer nela.

## Princípio

A interface **nunca é dona dos dados**. Ela pede ao motor e reconcilia o que
voltou. A F6 conecta geração individual/no lote à fila persistente, com estimativa
e confirmação antes de chamar IA. `resumos.js` coordena formulário em Configurações,
estimativa e histórico; Biblioteca e painel oferecem gerar, ler e copiar.
Segredos nunca são armazenados no navegador nem devolvidos pela API.
A geração manual funciona pela confirmação de estimativa, sempre com um estilo
explícito: o padrão global ou a escolha pontual (SPEC
`f6-estilo-padrao-e-selecao-resumos.md`). Em **Adicionar link**, a
[opção de resumo ao importar](specs/f6-resumo-apos-importacao.md) — hoje válida
para vídeo, playlist e lista recolhível — autoriza enfileirar um resumo depois da
importação, com transcrição disponível, no estilo escolhido no envio.

Sem framework, sem bundler, sem etapa de build no frontend: **JS puro em
módulos ES** servido pelo próprio motor, com CSS próprio. O motivo é o mesmo
desde a F1 — o aplicativo precisa funcionar **sem rede**, e qualquer coisa
vinda de CDN quebraria isso.

## Arquivos

```
platform/src/interface/publico/
├── index.html                  estrutura das 3 telas + 2 sobreposições
├── icone.svg
├── estilos/
│   └── principal.css           tema completo, sem importação externa
└── js/
    ├── aplicacao.js            entrada: navegação, composição dos módulos, boot
    ├── biblioteca.js           tabela virtualizada, seleção, lote, colunas
    ├── selecao-resultados.js   conjunto de IDs da consulta inteira e estado da caixa do cabeçalho
    ├── notificacoes-armazenamento.js  rotas de /api/notificacoes e preferência local
    ├── notificacoes-painel.js   sino, contador e lista paginada
    ├── notificacoes-eventos.js  marcar lida, navegar e remover conforme a preferência
    ├── painel-leitura.js       painel sobreposto de leitura
    ├── arvore-organizacao.js   árvore lateral (Explorer)
    ├── adicionar-link.js       janela de importação rápida
    ├── importar-lote.js        envio de lista de links colados
    ├── importacao-ui.js        formulários de Importações, mensagens e resultado
    ├── entradas-biblioteca.js  entradas por linha, avisos de filtro e de fora da área visível, "Abrir na Biblioteca" e "Mostrar"
    ├── linhas-provisorias.js   linha provisória da janela Adicionar link
    ├── faixa-atividade.js      faixa de atividade da Biblioteca e rótulos de fase
    ├── resultados-importacao.js rótulos e contadores por resultado de importação
    ├── resumos.js              confirmação de estimativa, histórico, estilo padrão
    ├── menu-estilo.js          menu da seta do botão dividido
    ├── menu-contexto.js        menu reutilizável de vídeo e nós da lateral
    ├── trabalhos.js            tabela de Importações e itens de trabalho
    ├── acompanhamento.js       cartão de acompanhamento da fila
    ├── markdown.js             renderizador seguro de Markdown
    ├── preferencias-leitura.js preferências de fonte, leitura e formato da exportação
    ├── texto-puro.js           texto puro de Markdown sem DOM (espelho de markdown.js)
    ├── exportar-selecao.js     blocos, nomes de arquivo e mensagens da cópia e da exportação
    ├── zip.js                  ZIP armazenado (método 0), UTF-8 e CRC-32, sem dependência
    ├── menu-selecao.js         menu da seta de "Copiar" e "Exportar" (conteúdo e formato)
    ├── ordem-da-tela.js        seleção na ordem da tela para copiar e exportar
    └── redimensionamento-colunas.js  divisórias de largura das colunas
```

## Telas

| Tela | `data-tela-nome` | O que faz |
|---|---|---|
| Biblioteca | `biblioteca` | tabela virtualizada nos modos ampliado/compacto, cards no modo grade, filtros, colunas, árvore lateral, painel de leitura |
| Importações | `importacoes` | formulário de vídeo/playlist/lote, diagnóstico do yt-dlp, fila de trabalhos |
| Configurações | `configuracoes` | leitura das preferências do motor (sem expor segredos) |

A antiga tela `leitura` foi absorvida pela Biblioteca. `#leitura` na URL
redireciona para `#biblioteca` para não quebrar link salvo; não existe aba.

## Painel de Visualização

`abrir-colunas` continua sendo o ID interno do único botão, agora rotulado
Visualização. `painel-colunas` é a região horizontal antes da tabela, com
colunas/larguras, altura e fonte; container queries reorganizam três/dois/um
grupos pela largura real. Controles e persistência são os anteriores.
Fechar/Escape recolhem e devolvem foco ao acesso; estado aberto não é persistido
no reload. O restauro geral repõe campos do painel, preservando modo e leitura.
A tela Biblioteca usa coluna flexível na altura disponível; seu viewport cresce
ao recolher o painel e diminui ao expandir, sem trocar altura uniforme de linha.
SPEC: `specs/f6a-painel-visualizacao.md`.

## Virtualização: a decisão mais importante

Nos modos **Ampliado** e **Compacto**, a Biblioteca desenha **apenas a janela
visível** de linhas, com dois espaçadores (`tr[data-espacador]`) que simulam o
resto do scroll. O modo **Grade** usa um contêiner próprio (`#grade-biblioteca`)
e renderiza todos os itens já carregados em `itensVisiveis()`, sem aplicar
`intervalo()` nem criar uma segunda lista. A tabela virtualizada não é a fonte
de layout dos cards.

Três regras que precisam ser mantidas juntas, porque cada uma já causou defeito:

1. **Altura uniforme por modo.** Ampliado ajustável de 64 a 600 px (padrão
   136 px), compacto 64 px. Miniatura e quantidade visível de resumo acompanham
   o ajuste; a altura não varia por conteúdo nem por linha. Texto longo usa
   `-webkit-line-clamp` + botão "ver mais", nunca altura livre.

   A miniatura compara espaço lateral e empilhado, medindo altura natural do
   título/subtexto na largura real da coluna. Empilha somente se isso permitir
   imagem maior; respeita 16:9, padding e altura uniforme. Diminuir a linha pode
   restaurar o lateral; Compacto é lateral. Sem teto fixo de miniatura ou reserva
   fixa de 66 px. Leitura/escrita de medidas é agrupada por janela virtual;
   o estado temporário usado para medir o texto não é pintado.

2. **A altura vem do CSS, não de uma constante em JS.** O JS lê
   `--altura-linha` de `.aplicativo`. Uma cópia em JS já divergiu do CSS e fez a
   lista pular ao rolar — o virtualizador calculava a janela com o número errado.

3. **A janela é limitada por `itens.length`, não por `total`.** `total` é quantos
   registros a consulta tem; `itens` é o que já foi paginado para memória. Pedir
   índice acima de `itens.length` fazia a janela sair vazia.

A posição de scroll é capturada **no evento** e passada ao render. Lida dentro
do `requestAnimationFrame`, ela já pode ter avançado — outro defeito real que
apareceu na implementação.

Os espaçadores usam `colSpan` igual à quantidade de colunas visíveis. O seletor
fica em 46 px e uma coluna de leitura permanece flexível para absorver a sobra;
larguras e piso são recalculados ao mudar colunas ou redimensionar o viewport.
`redimensionamento-colunas.js` implementa as divisórias por ponteiro/teclado;
medidas manuais permanecem na Biblioteca e no objeto visual do localStorage.
Sem medidas manuais, as colunas de leitura absorvem a sobra. Com ambas
dimensionadas manualmente, respeita-se a soma das larguras, com rolagem interna.
Espaçadores têm altura explícita na linha e célula; uma âncora lógica atravessa
o reflow ao mover a barra deslizante, preservando o vídeo que estava no recorte.
`overflow-anchor: none` no viewport impede a ancoragem nativa de deslocar o
índice virtual durante a paginação. A Biblioteca usa toda a largura disponível,
inclusive acima de 1600 px; as demais telas preservam seu limite anterior.

O controle da lateral fica no topo da marca. Recolhida, seu alvo de 36×36 px
exibe a logo em repouso e ícone de expansão no hover/foco, com ativação nativa
por clique, teclado ou toque. A gaveta até 900 px continua independente.

### Modo Grade

O alternador aceita `ampliado`, `compacto` e `grade`; a preferência é gravada em
`contextflow.biblioteca.visual` sem apagar as demais preferências. Trocar de
modo só muda a apresentação: não chama `carregar()` e mantém `itens`, cursor,
filtros e seleção em memória. Os cards reutilizam os controles e callbacks das
linhas para seleção, leitura confirmada e menu de contexto.

O grid tem colunas automáticas, thumbnail 16:9 e não usa altura fixa de linha.
Seu sentinel chama o mesmo `carregarMais()` com os parâmetros e cursor atuais;
a página seguinte entra no mesmo array. A interseção isoladamente não pagina
apenas porque o modo mudou: na grade, a rolagem habilita o sentinel, e na
tabela a paginação automática fica suspensa durante a transição até rolagem ou
nova consulta.

### Resumo na linha

A rota de lista devolve `temResumo` (booleano), não o texto. Cada linha da
**janela virtual** com `temResumo` e sem leitura em cache faz uma requisição à
rota integral `/api/biblioteca/:id/resumo` — uma por vídeo, em paralelo, sem
esperar as anteriores (`carregarResumosDaJanela()`, chamada a cada desenho da
janela). Linha fora da janela não é buscada. A rota resolve a versão fixada ou
a pronta mais recente: **a mesma que o painel abre**. O texto fica em memória
na sessão, por vídeo, e é desenhado pelo renderizador seguro de Markdown.

No modo **Ampliado**, a célula "Conteúdo do resumo" é uma região de rolagem
vertical **nativa** (`.resumo-linha.resumo-rolagem`) com o conteúdo integral da
versão exibida, sem corte de linhas. O bloco continua limitado a
`altura da linha - 20px`, então a altura da linha e o dimensionamento da tabela
não mudam. A região só entra na ordem de tabulação (`tabindex="0"`,
`role="region"`, rótulo com o título do vídeo) quando há conteúdo para rolar;
"ver resumo completo" continua abrindo o painel, sem esticar a linha. Nada é
cancelado: com o ponteiro sobre o texto, roda, touchpad e toque percorrem a
célula enquanto há conteúdo na direção pedida; no começo ou no fim, a rolagem
continua na Biblioteca; fora da célula, a Biblioteca rola normalmente. O evento
de rolagem da célula não borbulha, então rolar a célula não aciona o
virtualizador.

No modo **Compacto** a prévia continua com corte de linhas, e o painel continua
acessível pelos botões da linha.

A rolagem interna é guardada por **vídeo + versão**: a mesma versão volta onde
estava quando a linha sai e retorna da janela; outra versão começa no topo; um
nó reciclado nunca herda texto nem rolagem de outro vídeo. Resposta atrasada é
descartada (geração da lista + token do vídeo), então não sobrescreve a linha
atual. Falha de leitura mostra um erro recuperável ("tentar de novo" ou "abrir
painel"). `invalidarResumos(ids)` marca a leitura como obsoleta e volta a ler
só as linhas da janela; o texto anterior fica na tela até a nova leitura
chegar, e a rolagem só volta ao topo quando a versão muda.

## Painel de leitura

Abre **só** por ação explícita: `<button class="abrir-painel">` sobre a
miniatura. Selecionar a linha **nunca** abre o painel — isso é critério de
aceite e tem teste.

O painel carrega o vídeo (`/api/biblioteca/:id`), o resumo (`.../resumo`) e a
transcrição (`.../transcricao`) em paralelo. Ao fechar, não recarrega lista nem
toca em busca/filtros/ordenação — o contexto fica intacto porque o painel é uma
camada sobre a mesma página.

`Esc`, clique no fundo e o botão ✕ fecham. O foco volta ao elemento que abriu.
O foco fica preso dentro do painel enquanto ele está aberto.

### Resumo por estilo (SPEC `f6-presets-e-rolagem-resumos`)

O painel abre na **versão que a grade mostra** (Personalizado quando não há
resumo). `#painel-resumo-abas` é um grupo de abas (`role="tablist"`, setas,
`Home`/`End` e `tabindex` móvel) com os nove estilos; cada aba mostra a versão
pronta mais recente do seu estilo. A faixa é `sticky` dentro da seção do
resumo: continua visível enquanto o corpo rola e sai junto quando a seção
termina. Por isso o espaçamento superior fica na primeira seção, não no
contêiner rolante — o `top: 0` de um filho `sticky` é medido a partir da caixa
de conteúdo do contêiner.

Trocar de aba, abrir o histórico, copiar e fixar são ações de leitura ou
seleção: **nenhuma chama o provedor de IA**. A ação da aba ("Gerar resumo em
[estilo]" quando não há versão pronta) abre a estimativa existente com estilo e
vídeo explícitos e só enfileira depois da confirmação; "Gerar outra versão" pede
uma estimativa própria. Estado pendente
ou com erro aparece **acima** do texto anterior, nunca no lugar dele; enquanto
há geração em andamento o painel relê o histórico (leitura) e descarta
respostas de outro vídeo. "Exibir na Biblioteca" fixa a versão aberta
(`POST /api/resumos/:id/selecao`) e a grade marca a leitura como obsoleta e
volta a ler, mantendo o texto anterior até a nova chegar;
"Voltar ao automático" remove a fixação. O histórico filtra por estilo, mostra
data, modelo e marca de transcrição atualizada, e "Abrir esta versão" exibe a
versão escolhida sem alterar a fixação. O Markdown continua no renderizador
seguro compartilhado, agora em um contêiner próprio (`.resumo-corpo`), porque o
renderizador limpa o alvo ao começar.

### Estilo padrão e escolha pontual (SPEC `f6-estilo-padrao-e-selecao-resumos`)

`resumos.js` faz **uma** leitura de catálogo e preferência (`garantirEstilos`:
`GET /api/resumos/estilos` + `GET /api/resumos/configuracao`) e a compartilha com
Configurações, Adicionar link, Biblioteca e painel. Sucesso fica em cache; falha
não — quem depende dela mostra erro recuperável e só age depois de nova leitura.

- **Configurações**: `#ia-estilo-padrao` salva no motor na hora
  (`{ somenteEstilo: true, estiloPadrao }`); salvar a configuração inteira em
  seguida não troca a preferência.
- **Biblioteca e painel**: botão dividido (`.botao-dividido`) com dois botões de
  verdade e nomes acessíveis próprios. A ação principal confirma com o padrão; a
  seta abre `menu-estilo.js`, que marca o padrão, navega por setas, `Home` e
  `End`, fecha com `Tab` ou `Escape` (o foco volta à seta) e devolve a escolha
  pontual para a mesma confirmação. O menu vive no `body`, em posição fixa
  calculada a cada abertura e redimensionamento, sem transição.
- **Aba vazia do painel**: o botão diz "Gerar resumo em [estilo]" e abre a
  confirmação com aquele estilo; "Gerar outra versão" continua sendo só a ação
  da aba.
- **Confirmação**: mostra estilo, contagem (selecionados, elegíveis,
  reaproveitados, inelegíveis) e estimativa; o que é exibido é o que é enviado.
- **Adicionar link**: `#adicionar-resumir` começa desmarcado, com aviso de
  cobrança; marcado, `#adicionar-estilo-bloco` mostra o padrão vigente e aceita
  troca. O mesmo estilo vale para vídeo, playlist e lista recolhível; sem leitura
  válida, o envio com resumo fica bloqueado.

### Revisão da Biblioteca e de Importações (SPEC `f6-revisao-biblioteca-importacoes`)

- **Filtro de resumo** (17/12/2026): era `#filtro-resumo`, um `<select>` (Todos,
  Com resumo, Sem resumo) que enviava `temResumo=1|0`. **Substituído em
  18/12/2026** pelo filtro de situação do resumo (abaixo); a interface não
  envia mais `temResumo`.
- **Limpar filtros**: `#limpar-filtros` fica ao lado de `#abrir-filtros`, começa
  oculto e aparece sempre que `temFiltroAtivo()` é verdadeiro — painel, recorte
  da barra lateral (com o painel fechado) ou busca preenchida. `limparFiltros()`
  zera busca, selects, situações do resumo e intervalo de datas, chama `aoLimparFiltros`
  (que limpa a marcação da árvore) e recarrega a lista; a seleção de vídeos
  fica.
- **Ordenação**: os sete cabeçalhos de dados são `th[data-ordenacao]` com um
  `button` e um `span.seta-ordenacao` (triângulo desenhado por CSS,
  `aria-hidden`); a direção fica em `aria-sort` e em `data-ordenacao-direcao`. A
  coluna de seleção não tem `data-ordenacao`. Desde 18/12/2026 o `button` ocupa
  a célula até a divisória de redimensionamento (10 px na borda direita):
  qualquer ponto da célula ordena e a divisória redimensiona sem ordenar.
- **Abrir na Biblioteca**: `trabalhos.js` mostra
  `button.botao-abrir-biblioteca[data-acao="biblioteca"][data-video-id]` nas
  ações do trabalho e dentro de `.item-filho-lado` quando o item traz
  `videoIdBiblioteca`. `entradas-biblioteca.js` (`abrirNaBiblioteca`) troca para
  a Biblioteca, abre o painel pelo ID e espera a lista, sem limpar filtros.

### Regressão de estilos, filtros, colunas e importações (SPEC `f6-regressao-estilos-filtros-colunas-importacoes`)

- **Opções de estilo (prioridade 0).** `resumos.js` (`garantirEstilos`) distingue
  catálogo indisponível de preferência indisponível; `motorDesatualizado()` compara
  o `<meta name="contextflow-contrato">` do HTML servido com `CONTRATO_ESTILOS`, e
  `aplicacao.js` mostra `#aviso-versao` quando diferem. Os quatro pontos de entrada
  (Biblioteca, painel, Configurações, Adicionar link) mostram erro recuperável com
  "Tentar de novo" em vez de perder as opções.
- **Filtro de situação do resumo.** `#filtro-situacoes-opcoes` traz "Todos"
  (fixo no HTML, `#filtro-situacoes-todos`) mais as situações de `GET
  /api/biblioteca/situacoes-resumo`; a grade exibe `video.situacaoResumo` no
  selo da coluna "Situação do resumo" e não classifica por conta própria. Cada
  situação marcada vira chip "Situação do resumo: …" em "Filtros ativos" e entra
  no contador; "Todos" fica marcado exatamente quando nenhuma situação está e,
  sem situação marcada, a consulta não leva `situacoes`.
- **Ordem das colunas.** Em `biblioteca.js`, `ordemColunas` é a ordem das células e
  do cabeçalho; `ligarArraste` trata ponteiro, teclado e toque (pela alça
  `.coluna-alca` até a fatia 3; pela linha inteira desde a fatia 4, ver abaixo),
  `moverColuna` trata os botões, e `definirOrdem` redesenha e grava em
  `contextflow.biblioteca.visual`. "Restaurar ordem padrão" mexe só na ordem.
  Com `#painel-filtros` ou `#painel-colunas` aberto, o cartão de acompanhamento
  é oculto por CSS e volta ao fechar (ajuste de 18/12/2026).
- **Resultado de playlist/lote.** `resultados-importacao.js` é a fonte única de
  rótulos e contadores; `trabalhos.js` desenha a sub-linha do pai ("Lendo playlist ·
  N itens encontrados" enquanto `descoberto` é falso; depois `${terminados}/${total}`
  e as categorias), os selos filtráveis e o "Repetir" de `falhou`, `cancelado` e
  `sem-legenda`; `acompanhamento.js` e `faixa-atividade.js` não mostram percentual
  durante a descoberta.
- **Appearance progressiva.** `entradas-biblioteca.js` anuncia à Biblioteca cada
  item de playlist/lote que termina. Desde 19/12/2026 (SPEC
  `f8-atualizacao-biblioteca-por-linha`, fatia 1) a linha entra no lugar que a
  ordenação manda, sem recarregar a lista — ver "Atualização por linha".
  `linhas-provisorias.js` acompanha a importação da janela Adicionar link e, ao
  concluir, troca a provisória pela linha real.
- **Organização.** `aplicacao.js` ficou com estado da sessão, navegação, costura
  entre módulos e boot; `importacao-ui.js` responde pelos formulários de Importações
  e pela mensagem de resultado do último trabalho pedido ali.

### Ajustes da revisão F6 (SPEC `f6-ajustes-ordem-ordenacao-situacao`)

- **Ordem das colunas.** Em relação à entrega da F6 mudou o cartão de
  acompanhamento: `body:has(#painel-filtros:not([hidden])) .cartao-acompanhamento,
  body:has(#painel-colunas:not([hidden])) .cartao-acompanhamento { display: none }`.
  Em tela estreita o cartão cobria controles do painel Visualização. É só CSS:
  lê o `hidden` real dos painéis, não cria atributo nem estado paralelo.
- **Ordenação por título.** O motor já ordenava o conjunto filtrado antes de
  paginar e o cabeçalho já alternava A–Z/Z–A com seta e `aria-sort`. O que
  mudou: o botão de ordenação passou a ocupar a célula até a divisória
  (`width: calc(100% + 16px)`, `margin-left: -10px`, `padding: 0 0 0 10px`,
  `height: 100%`, `min-height: 38px`). Antes só a palavra respondia ao clique,
  embora a célula inteira mostrasse cursor de clique, e havia uma faixa morta
  de 6 px ao lado da divisória.
- **Filtro "Situação do resumo".** O `<select id="filtro-resumo">` saiu do HTML
  e `temResumo` deixou de ser enviado (a API continua aceitando). O campo
  `#filtro-situacoes` traz "Todos" mais o catálogo do motor;
  `sincronizarTodos()` mantém "Todos" marcado exatamente quando nenhuma
  situação está; marcar "Todos" desmarca as situações, marcar uma situação
  desmarca "Todos" e desmarcar a última devolve "Todos". Sem catálogo, as
  situações somem, "Todos" fica e o motivo aparece com "Tentar de novo".

### Notificações persistentes e seleção de todos os resultados (SPEC `f7-selecao-resultados-notificacoes`)

- **Sino e painel.** O sino `#abrir-notificacoes` fica dentro de `.topo-acoes`,
  logo após o campo de busca e antes de Filtros, Limpar filtros e Adicionar. O
  contador `#notificacoes-contador` some quando não há não lidas e mostra `99+`
  acima de 99. O painel `#painel-notificacoes` é absoluto sob a linha de ações
  (`top: calc(100% + 8px)`, `right: 0`, `width: min(420px, 100%)`,
  `max-height: min(60dvh, 560px)`): não cobre a busca nem o sino, inclusive em
  390×844. Escape ou `pointerdown` fora fecha; o foco volta ao sino.
- **Um módulo por responsabilidade.** `notificacoes-armazenamento.js` fala com
  as rotas de `/api/notificacoes` e guarda só a preferência
  (`localStorage['contextflow.notificacoes.preferencia']`, `manter` por padrão);
  `notificacoes-painel.js` desenha sino, contador e lista paginada de 20 com
  "Mostrar mais" e "Limpar tudo"; `notificacoes-eventos.js` decide o que fazer
  ao clicar. `aplicacao.js` liga os três e chama `sincronizar()` ao iniciar,
  depois de carregar a Biblioteca, a cada 15 s com a página visível e em
  `visibilitychange`. A lista vem sempre do motor; a interface nunca cria
  notificação.
- **Abrir uma notificação.** O clique marca como lida e chama `abrirVideo` ou
  `abrirTrabalho`, que devolvem `true` só quando a navegação termina bem:
  `painel-leitura.abrir()` e `entradas-biblioteca.abrirNaBiblioteca()` passaram
  a devolver booleano, e `trabalhos.revelar(id)` abre Importações, limpa os
  filtros e destaca a linha. Com "Remover após abrir", a exclusão só acontece
  depois desse `true`; se a navegação falhar, a notificação fica, marcada como
  lida, e o motivo aparece no painel. Redesenhar a lista mantém o foco no botão
  do mesmo item.
- **Vídeo removido.** Sem `videoDisponivel`, o item mostra "O vídeo foi removido
  da Biblioteca." no lugar de "Abrir vídeo" e mantém descrição, data e
  identificação.
- **Selecionar todos os resultados.** `selecao-resultados.js` guarda o conjunto
  explícito de IDs, busca `GET /api/biblioteca/ids` e calcula o estado da caixa
  do cabeçalho (`desmarcado`, `marcado`, `indeterminado`). O botão
  `#selecionar-visiveis` e a caixa do cabeçalho têm o mesmo escopo — todo o
  conjunto da consulta atual — e o mesmo rótulo. Se a consulta mudar durante a
  busca, a resposta é descartada. As ações em lote enviam os IDs reais em blocos
  de 5.000.
- **Subtítulo.** O parágrafo do cabeçalho da Biblioteca foi removido;
  `.topo-tela-sem-descricao` ajusta o espaçamento.

### Atualização por linha (SPEC `f8-atualizacao-biblioteca-por-linha`, fatia 1)

- **Entrada por linha.** `biblioteca.js` (`inserirVideos` → `aplicarEntradas`)
  pergunta ao motor a posição de cada vídeo novo (`GET /api/biblioteca/posicao`,
  mesmos filtros e ordenação da lista) e insere a linha no lugar, sem recarregar
  a lista. As inserções são enfileiradas: duas respostas ao mesmo tempo se
  aplicariam sobre listas diferentes. Linha na área visível ganha destaque de
  fundo por 2,6 s (`data-destaque`, lembrado por id, para sobreviver a uma
  linha recriada); linha acima da área visível soma a altura dela ao `scrollTop`
  interno, para o conteúdo ficar parado, e vai para o aviso; linha abaixo só vai
  para o aviso; vídeo que o filtro esconde não mexe na lista. Vídeo já presente
  que sai da página carregada, ordenação por `resumo`/`resumo_estado` e filtro
  de situação com resumo concluído continuam recarregando, ancorados e sem
  "Carregando vídeos…".
- **Avisos.** `entradas-biblioteca.js` (`registrarVideos`, `anunciarEntradas`)
  acumula em `#aviso-entrada-biblioteca` os vídeos novos ainda não vistos:
  "N vídeos novos entraram na Biblioteca, fora da área visível." com
  **"Mostrar"** (`mostrarForaDaTela` → `irParaVideo`, que carrega até a posição
  quando ela está além da página carregada) e, para o vídeo que o filtro
  esconde, "… mas o filtro atual não o mostra." com "Abrir na Biblioteca". O
  aviso sai sozinho quando todos ficam visíveis (rolagem ou "Mostrar") ou quando
  é dispensado.
- **Resumo concluído.** `atualizarAposResumo(videoId)` lê o vídeo e o resumo
  dele e redesenha só aquela linha; a árvore lateral e as opções de filtro só
  são relidas quando vídeos entram (`agendarArvore`, uma vez por rajada).
- **Faixa de atividade.** `faixa-atividade.js` mostra os números do lote
  (`numerosDoLote`, em `resultados-importacao.js`) e guarda o resultado final
  por 6 s depois do último trabalho ativo, com temporizador próprio — o polling
  de trabalhos para quando a fila fica vazia.
- **Leitura do resumo.** A grade pede `GET /api/biblioteca/:id/resumo` sem
  `desatualizado`; só `painel-leitura.js` pede `?desatualizado=1`.

### Estado de leitura e coluna "Resumo em" (SPEC `f8-estado-de-leitura-e-resumo-em`, fatia 2)

- **Lido na linha.** `biblioteca.js` desenha o botão `.alternar-lido` ao lado
  do título (`aria-pressed`, rótulo "Marcar como lido"/"Marcar como não
  lido") e marca a linha com `tr[data-lido="true"]`; o ponto antes do título é
  desenhado por CSS. `definirLido` chama `PATCH /api/biblioteca/:id/lido` e
  `aplicarLido` atualiza a linha — ou recarrega a lista, ancorada, quando o
  vídeo sai do filtro "Leitura" ativo.
- **Lido no painel.** `painel-leitura.js` mostra `#painel-lido` nas ações, com
  o mesmo estado; abrir o painel não marca nada. `aplicacao.js` liga
  `aoMudarLido` do painel a `bibliotecaUI.aplicarLido` e `aoFixar` a
  `bibliotecaUI.atualizarAposResumo` (fixar ou desafixar uma versão troca o
  resumo exibido e, com ele, o "Resumo em" da linha).
- **Filtros.** `#filtro-leitura` (`nao-lidos` | `lidos`) e
  `#filtro-resumo-periodo` (`hoje` | `ultima-hora` | `intervalo`, com
  `#filtro-resumo-de` e `#filtro-resumo-ate` em `#filtro-resumo-intervalo`).
  `intervaloResumo()` calcula o intervalo semiaberto no fuso de quem está na
  tela e o envia como `resumoDe`/`resumoAte`; os dois viram chips removíveis.
- **Coluna.** `th[data-coluna="resumo-em"][data-ordenacao="resumo_em"]`,
  `td[data-coluna="resumo-em"]` com `dataHora()` (`dd/mm/aaaa hh:mm`, montado
  à mão, sem depender de ICU) ou `—`. Entra em `ORDEM_PADRAO` logo depois de
  `resumo` e em `COLUNAS_NOVAS`: quem tem ordem gravada sem ela a recebe nesse
  lugar, sem desmontar a ordem; as demais colunas que faltarem continuam indo
  para o fim. Com a grade ordenada por `resumo_em`, o resumo concluído move a
  linha pela posição que o motor informa (`inserirVideos`), sem recarregar a
  lista; com filtro de situação ou de período ativo, a lista é recarregada.

### Vídeo que já existe e notificações separadas (SPEC `f8-duplicado-e-notificacoes-separadas`, fatia 3)

- **Aviso antes de enfileirar.** `adicionar-link.js` consulta
  `POST /api/ingestao/validar` ao enviar o tipo "Vídeo". Com `jaExiste`, nada é
  enfileirado: `#adicionar-resultado[data-tipo="aviso"]` mostra "Este vídeo já
  está na Biblioteca: “Título”." e `#confirmar-adicionar[data-estado="confirmar"]`
  passa a "Adicionar mesmo assim". O segundo envio da mesma URL enfileira;
  trocar a URL ou o tipo, ou reabrir a janela, zera o aviso; se a consulta
  falhar, o envio segue.
- **Aviso ao terminar.** `linhas-provisorias.js` chama
  `entradasUI.avisarJaExistente({ videoId, titulo })` quando a classificação do
  trabalho é `ja-existente`; `entradas-biblioteca.js` desenha em
  `#aviso-entrada-biblioteca` "“Título” já estava na Biblioteca." com a ação
  `#abrir-entrada-biblioteca`, que abre o painel de leitura do vídeo.
- **Notificações.** `notificacoes-painel.js`: `#notificacoes-filtros
  [data-grupo]` (Todas, Importações, Resumos) com
  `.notificacoes-filtro-contagem` (oculto quando zero);
  `.notificacao-tipo[data-tipo]` com ícone e rótulo do tipo; sino com o total e
  `aria-label` "Notificações: N não lidas (Importações: a, Resumos: b)";
  "Limpar tudo" usa o total global; "Mostrar mais" pagina dentro do filtro
  ativo. `notificacoes-eventos.js`: `sincronizar({ substituir })` e
  `trocarGrupo`; `notificacoes-armazenamento.js`: `listar(cursor, grupo)`.
- **Importações.** `resultados-importacao.js` é a fonte única dos rótulos
  (`RESULTADOS` com `ja-existente`: "Já estava na Biblioteca", "já existia",
  "já existiam") e dos contadores (`numerosDoLote`); `trabalhos.js` desenha a
  sub-linha do vídeo avulso, o selo do item e `.item-filho-sem-video`
  ("Sem vídeo"); `importacao-ui.js` mostra "Importado", "Já estava na
  Biblioteca · Atualizado" ou "Já estava na Biblioteca" (`data-tipo` `ok` |
  `aviso`).
- **Ajustes da fatia 1 achados na validação da fatia 3.** `mostrarForaDaTela`
  escolhe o alvo pela posição de agora na lista
  (`bibliotecaUI.posicaoNaLista`), não pela posição guardada quando o vídeo
  entrou; `agendar(posicao)` aceita a posição da rolagem mesmo quando já há um
  quadro de desenho pendente. Ver a SPEC, §7.2.

### Arrastar a linha e o cabeçalho (SPEC `f8-arrastar-colunas`, fatia 4)

- **Limiar.** `LIMIAR_ARRASTE = 6` px, em qualquer direção: até 6 px nada se
  move e o clique passa (ordena no cabeçalho, marca a caixa no painel); acima
  disso o arrasto começa e o clique que viria depois é descartado em fase de
  captura. A marca do descarte é zerada no `pointerdown` ou `keydown` seguinte.
- **Lista do painel.** `ligarArraste(item, lista)` ouve `pointerdown` na linha
  inteira, menos sobre `input` e `button`; a captura é da lista (a linha se
  move e não pode perder o ponteiro); a posição de soltar é reavaliada no
  `pointerup`; Escape e `pointercancel` desfazem. `lostpointercapture` só
  encerra quando o alvo é a própria lista.
- **Cabeçalho.** `ligarArrasteCabecalho()` ouve `pointerdown` em
  `th[data-coluna]` fora de `.redimensionar-coluna`; a captura é da linha do
  cabeçalho; a coluna visível mais próxima do ponteiro decide antes/depois e
  `definirOrdem` é aplicada na hora (cabeçalho, linhas, lista do painel e
  preferência). A coluna de seleção não tem `data-coluna` e nunca se move.
- **Toque.** `touch-action: none` na linha e em `th[data-coluna]`: o dedo
  arrasta e não rola. Com o painel aberto em tela pequena, a rolagem do painel
  começa fora das linhas; a rolagem horizontal da tabela começa nas linhas.

### Copiar e exportar a seleção (SPEC `2026-12-22-copiar-exportar-selecao`)

Dois botões divididos em `.grupo-videos`, depois de "Leitura" e antes de
"Remover", com o mesmo ciclo de vida das outras ações de lote (o grupo some
sem seleção; tudo desativado durante uma operação; nenhum menu órfão).

- **Clique principal** copia ou exporta o **resumo** (padrão). **A seta** abre
  `menu-selecao.js`: "Resumo (padrão)" e "Transcrição"; no Exportar há também o
  grupo "Formato" com `menuitemradio` TXT e MD. Escolher conteúdo age; marcar
  o formato só grava a preferência (`formatoExportacao` em
  `contextflow.biblioteca.visual`, TXT inicial) e não fecha o menu.
- **Conteúdo**: uma leitura em lote (`POST /api/biblioteca/conteudo`, blocos de
  5.000 IDs) da seleção inteira, na ordem da tela (SPEC
  `2026-12-22-ordem-da-tela-na-selecao`, abaixo). Resumo = a versão exibida
  (fixada, senão a pronta mais recente); transcrição = segmentos na ordem, com
  o tempo legível (`[12:34]`, `[1:12:34]` acima de uma hora). Quem não tem o
  conteúdo é pulado e a linha de status diz quantos entraram, quantos foram
  pulados e por quê; sem ninguém com conteúdo, nada é copiado nem baixado.
- **Formato**: cada bloco começa com o título. TXT e cópia são texto puro
  (`texto-puro.js`, sem DOM, equivalente ao "Copiar" da linha); MD mantém o
  Markdown original com `# Título` e a transcrição com `**[12:34]**`.
- **Arquivos**: 1 selecionado → arquivo único; mais de 1 → ZIP (`zip.js`) com
  um arquivo por vídeo, nomes seguros para Windows e colisão ` (2)`, ` (3)`.
  O download é do navegador (Blob + link); nenhum arquivo no servidor.
- Nada é gerado, nenhum provedor é chamado, nenhuma versão muda; a seleção
  não é alterada; a falha da área de transferência nunca é mostrada como
  sucesso.

### Ordem da tela na cópia e na exportação (SPEC `2026-12-22-ordem-da-tela-na-selecao`)

A cópia e a exportação seguem a ordem em que a grade mostra os vídeos no
momento do clique: filtro atual mais ordenação atual, inclusive as colunas
calculadas ("Conteúdo do resumo", "Situação do resumo", "Resumo em") e o que
ainda não foi carregado pela rolagem. Trocar a ordenação depois de marcar muda
a ordem da cópia. Vídeo selecionado que o filtro esconde não está na tela: vai
para o fim, na ordem em que foi marcado. Com menos de dois selecionados nada é
pedido ao motor.

- `ordem-da-tela.js` (puro, sem DOM): `ordenarPelaTela(selecionados,
  idsDaTela)` devolve os selecionados na ordem da tela; quem não está em
  `idsDaTela` vai para o fim, na ordem de entrada. Não altera as entradas.
- `selecao-resultados.js`: `idsNaOrdemDaTela()` pede a
  `GET /api/biblioteca/ids` os IDs do resultado atual com a ordenação da grade
  e reordena a seleção. `buscarIds` continua tirando a ordenação, que não muda
  o conjunto.
- `biblioteca.js`: `copiarSelecao` e `exportarSelecao` obtêm os IDs ordenados
  antes de ler o conteúdo; `lerConteudoDaSelecao(ids, tipo)` recebe os IDs
  prontos. Se o pedido da ordem falhar, nada é copiado nem baixado e a linha
  de status diz o motivo.
- No motor, `listarIds` (SQLite e memória) devolve os IDs na mesma ordem de
  `consultar`: `ordemDaListagem` é a fonte única do `ORDER BY` das duas
  consultas. Sem `ordenacao`, vale o padrão da listagem
  (`criado_em DESC, id ASC`). `ordenacao` e `ordenacaoDirecao` são validadas
  em `listarIds` como na listagem.

### Sincronização das coleções (SPEC `2026-12-23-sincronizacao-colecoes-interface`)

Coleção aparece em quatro lugares: "Minhas coleções" na árvore, o filtro
"Coleção", o bloco "Coleções" da barra de seleção e a janela "Adicionar link".
Nenhum módulo de coleção chama outro: quem muda uma coleção avisa a aplicação,
e `sincronizarColecoes()` (em `aplicacao.js`) atualiza os três de uma vez —
`bibliotecaUI.carregarOpcoes()`,
`arvoreUI.carregar({recarregarColecoes: true})` e
`adicionarLinkUI.atualizarColecoes()` em paralelo.

- Gatilhos: árvore (criar, renomear, esvaziar, excluir); `biblioteca.js`
  (criar em `#formulario-colecao`, `executar()`); `aplicacao.js` (`aoAceitar`)
  e `linhas-provisorias.js` (vínculo de uma importação concluída).
- `vinculos: true` (esvaziar, excluir) pede também `bibliotecaUI.carregar()`:
  as linhas mostram "N coleções" e a lista pode estar filtrada por aquela
  coleção. Criar e renomear não tocam na lista.
- `carregarOpcoes()` mantém o valor dos seletores enquanto a coleção existe,
  redesenha o chip do filtro e, quando a coleção do filtro some, recarrega a
  lista sem aquele filtro.
- `adicionar-link.js` exporta `atualizarColecoes`; a janela continua
  atualizando as coleções ao abrir.
- Sem callback (módulo usado sozinho), árvore e linhas provisórias usam a mesma
  recarga de coleções.
- `recarregarColecoes` invalida somente as entradas de `colecoes` com
  `aberto: true` e refaz a primeira página deles. Nós recolhidos mantêm cache
  e não são consultados; entradas de coleções excluídas são removidas. A
  identidade do estado impede que uma resposta antiga sobrescreva uma carga
  nova. Os demais grupos não são alterados.

## Árvore lateral

Quatro grupos, cada um alimentado por uma rota própria:

| Grupo | Rota | Ação ao selecionar |
|---|---|---|
| Canais | `GET /api/biblioteca/canais` | `canalId` na consulta |
| Playlists | `GET /api/biblioteca/playlists` | `playlistId` |
| Data de importação | `GET /api/biblioteca/meses` | `importadoDe`/`importadoAte` |
| Minhas coleções | `GET /api/colecoes` | `colecaoId` |

Todas usam os **mesmos filtros** que o painel de filtros. Não há segundo
mecanismo de filtragem: a árvore escreve no `<select>` correspondente e dispara
o mesmo `carregar()`.

Os quatro recortes da organização formam um grupo exclusivo (SPEC
`2026-12-23-filtro-exclusivo-lateral`): ao selecionar um nó,
`limparRecortesOrganizacao()` zera canal, playlist, coleção e `intervaloData`
antes de aplicar o novo recorte. `#busca`, estado, leitura, resumo, período,
ordenação e seleção por IDs são preservados, sem eventos `change` artificiais.
“Ver todos” usa `aoLimparOrganizacao`, limpa somente esse grupo e remove a
marcação do nó. O botão geral **Limpar filtros** continua usando
`limparFiltros()`, que também limpa a busca e os filtros do painel. A exclusão
de uma coleção selecionada conserva esse comportamento geral.

## Menu de contexto reutilizável

`menu-contexto.js` é a única instância compartilhada pela grade e pela lateral
(SPEC `2026-12-23-menu-contexto`). O chamador fornece itens ou uma função
assíncrona; submenus têm o mesmo contrato. Tokens de geração descartam respostas
de aberturas anteriores, e uma falha de carga não habilita ações falsas.

O menu usa posição fixa, `role="menu"`/`menuitem`, separadores e submenu de
coleções. Setas, `Home`/`End`, `Escape` e `Tab` controlam o foco; `Escape`
restaura a origem quando ela continua existente. Clique fora, rolagem da página,
redimensionamento e seleção fecham o menu. Links externos exigem HTTPS válido e
recebem `target="_blank"` com `noopener noreferrer`; URLs inválidas não geram
navegação, e “Abrir no YouTube” é omitido quando a URL não é válida.

A Biblioteca e os nós de vídeo usam os callbacks e as rotas existentes. Remoção
individual passa pelo diálogo e `POST /api/biblioteca/lote` com
`acao: 'remover'`; desvincular de coleção remove somente o vínculo. O menu
nativo de coleções continua disponível junto às ações de renomear, esvaziar e
excluir.

Sem drag-and-drop — está fora por decisão, é trabalho futuro.

## Três coisas diferentes que costumam ser confundidas

| | O que muda | Onde fica |
|---|---|---|
| **Filtro** | quais vídeos aparecem | painel "Filtros" e árvore |
| **Ordenação** | em que ordem aparecem | cabeçalho da tabela (clicável) |
| **Coluna** | quais informações aparecem na linha | painel "Colunas" |

O painel de colunas diz isso em texto para não deixar dúvida. Filtro e
ordenação vão para o motor (a consulta muda); coluna é só aparência e fica em
`localStorage`.

## Preferências de visualização

| Chave | Onde | Por quê |
|---|---|---|
| `contextflow.biblioteca.ordem` | `sessionStorage` | ordem é da sessão, como antes da F5-UI |
| `contextflow.biblioteca.visual` | `localStorage` | colunas, modo, fonte, leitura e `formatoExportacao` (TXT/MD da exportação) sobrevivem ao fechar |
| `contextflow.biblioteca.barra` | `localStorage` | barra recolhida é preferência de espaço |
| `contextflow.arvore.aberto` | `localStorage` | grupos expandidos |

São preferência de apresentação por navegador, não dado do produto — por isso
não entram no banco. A F8 é quem trata preferências persistidas de verdade.

## Contrato com os testes

`testes/e2e/` depende de IDs e classes estáveis. A lista completa está na SPEC
(`specs/f5-ui-reformulacao.md` §7). Antes de renomear qualquer coisa, rode
`npm run test:e2e` — os 57 cenários são a rede de proteção — e as suítes
Playwright que usam os mesmos controles, em especial
`npm run test:e2e:estilo-padrao`, `npm run test:e2e:estilos`,
`npm run test:e2e:leitura`, `npm run test:e2e:revisao`,
`npm run test:e2e:resultado-importacao`, `npm run test:e2e:filtro-situacao`,
`npm run test:e2e:ordem-colunas` e `npm run test:e2e:estilos-recuperacao`.

## Acessibilidade

- Link "Pular para o conteúdo" no topo.
- Foco visível em tudo (`:focus-visible` com contorno azul).
- Painel e janela são `role="dialog"` com `aria-modal`, foco preso e `Esc`.
- A tabela expõe `aria-rowcount`, `aria-rowindex` e `aria-sort` nas colunas
  ordenáveis.
- Estados vazios e carregamento usam `role="status"` / `aria-live="polite"`.
- O botão dividido expõe dois nomes acessíveis: a ação principal e "Escolher
  estilo…". O menu é `role="menu"` com `role="menuitem"` e foco visível; com o
  menu aberto, `Escape` fecha só o menu e devolve o foco à seta.
- `prefers-reduced-motion` desliga animações; o menu de estilos não tem transição
  de posição.
- Os menus de "Copiar" e "Exportar" seguem o mesmo padrão do menu de estilos:
  `aria-haspopup`, `aria-expanded`, `aria-controls`, `role="menu"`, setas,
  `Home`/`End`, `Tab` fecha, `Escape` fecha só o menu e devolve o foco à seta,
  clique fora fecha. O formato usa `role="menuitemradio"` com `aria-checked`.
