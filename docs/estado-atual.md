# Estado de retomada — ContextFlow V1

> Atualizado ao fim de cada sessão. É o **primeiro** arquivo a ler, depois de
> `00-comece-aqui.md`. O que está abaixo da linha "Histórico" é registro, não
> estado vigente.

## Pedido vigente — 23/12/2026: quatro fatias de interface (fatias 3 e 4 implementadas; aceite humano pendente)

Pedido do proprietário, em quatro fatias e com commits separados:

1. vídeos das coleções expandidas na lateral, atualizados sem F5;
2. filtro exclusivo da lateral, preservando `#busca`;
3. menu de contexto reutilizável na Biblioteca e na lateral;
4. modo `grade`, reutilizando lista, paginação, filtros e seleção.

SPECs: [fatia 1](specs/2026-12-23-colecoes-lateral-videos.md),
[fatia 2](specs/2026-12-23-filtro-exclusivo-lateral.md),
[fatia 3](specs/2026-12-23-menu-contexto.md) e
[fatia 4](specs/2026-12-23-modo-grade.md). Branch
`arena/149091ac-contextflow`, sobre `c9320a7`; checkpoints locais das fatias
1–4 criados. Sem PR, sem merge e sem push não autorizado.

### Fatia 4 — modo `grade` de cartões (implementada; aceite humano pendente)

A Biblioteca ganhou o alternador `data-modo="grade"` e o contêiner
`#grade-biblioteca`. Nos modos ampliado e compacto a tabela virtualizada é
preservada; no grid, `renderizarGrade()` usa `itensVisiveis()` completo, sem
`intervalo()` nem uma segunda lista. Os cards reutilizam miniatura, dados do
vídeo, seleção, leitura confirmada e o menu de contexto da fatia 3.

O grid tem colunas automáticas, thumbnail 16:9, título limitado a duas linhas e
metadados de canal/situação, sem overflow horizontal em desktop ou viewport
estreita. A preferência `contextflow.biblioteca.visual` aceita os três modos sem
sobrescrever as demais preferências. O sentinel chama o mesmo `carregarMais()`
com o cursor atual; trocar de modo não chama `carregar()` nem gera requisição de
lista, inclusive quando o sentinel já está visível.

Arquivos: `index.html`, `biblioteca.js`, `principal.css`, `modo-grade.mjs`,
`package.json` e a SPEC da fatia 4. Validação final em Linux com Chromium,
SQLite e dados descartáveis: typecheck e `node --check` aprovados; `npm test`
**574/574**; build e `verificar` **TUDO OK**; `test:e2e:modo-grade` **11/11**;
regressão completa **30/30 comandos E2E, 0 falhas**. Aceite humano no Windows
continua pendente.

### Fatia 3 — menu de contexto reutilizável (implementada; aceite humano pendente)

`menu-contexto.js` fornece um menu fixo com itens e submenus assíncronos,
invalidação de respostas antigas, navegação por teclado, Escape com restauração
de foco, retry e fechamento por clique fora, rolagem ou redimensionamento. A
Biblioteca e os nós de vídeo da lateral reutilizam a mesma instância; o menu
nativo de coleções e as ações em lote permanecem disponíveis.

As ações de vídeo cobrem painel, YouTube válido, leitura, geração de resumo,
cópia e coleção. Remoção individual usa o diálogo e `POST /api/biblioteca/lote`
com `acao: 'remover'`; desvincular preserva o vídeo. URLs externas são
validadas e “Abrir no YouTube” é omitido quando a URL é inválida.

Arquivos: `menu-contexto.js`, `biblioteca.js`, `arvore-organizacao.js`,
`aplicacao.js`, `principal.css`, `menu-contexto.mjs` e a SPEC da fatia 3. A
suíte tem 13 cenários e passou **13/13**. Validação final: typecheck,
`node --check`, `npm test` **574/574**, build, fumaça e **29/29 comandos E2E**.
Aceite humano no Windows continua pendente.

### Fatia 2 — filtros exclusivos da barra lateral (implementada; aceite humano pendente)

A navegação entre Canais, Playlists, Data de importação e Minhas coleções agora
substitui os recortes de organização, em vez de acumulá-los. A limpeza dedicada
preserva `#busca`, os filtros do painel, a ordenação e a seleção por IDs, sem
disparar `change` artificial nos selects. “Ver todos” limpa somente os recortes
da árvore; **Limpar filtros** conserva o comportamento geral anterior.

Arquivos: `biblioteca.js`, `arvore-organizacao.js`, `aplicacao.js`,
`filtro-organizacao.mjs` e a SPEC da fatia 2. A suíte nova tem 6 cenários,
incluindo uma única recarga por clique e a diferença entre “Ver todos” e a
limpeza geral.

**Validação técnica** (Chromium real, Linux, dados descartáveis): typecheck,
`npm test` 574/574, build, fumaça e **28/28 comandos E2E** passaram. Aceite
humano no Windows continua pendente.

### Fatia 1 — vídeos expandidos das coleções (checkpoint `fc590a1`; aceite humano pendente)

`sincronizarColecoes()` agora pede `arvoreUI.carregar({recarregarColecoes: true})`.
Depois dos metadados, somente os nós de coleção com `aberto: true` são
invalidados e relidos; nós recolhidos preservam cache e não geram requisição.
Entradas de coleções excluídas são descartadas, e uma resposta de uma carga
substituída não repõe dados obsoletos. A lista mostra "Carregando vídeos…"
durante a recarga. Não há mudança no motor, rotas ou modelo de dados.

Arquivos: `arvore-organizacao.js`, `aplicacao.js`, `linhas-provisorias.js`,
a suíte `sincronizacao-colecoes.mjs` e a SPEC da fatia 1. A suíte foi estendida
de 10 para 12 cenários, incluindo adicionar, retirar, esvaziar, nó recolhido,
exclusão e resposta atrasada.

**Validação técnica** (Chromium real, Linux, dados descartáveis):

- `node --check` nos módulos e na suíte: aprovado; `npm run typecheck`: 0;
  `npm test`: 574/574, 0 ignorados; `npm run build`: OK; `npm run verificar`:
  "TUDO OK".
- `npm run test:e2e:sincronizacao-colecoes`: 12/12, sem F5 e sem exceção de
  JavaScript. Antes da correção, os cenários de lista expandida falhavam.
- Regressão completa, primeira rodada: 26 de 27 suítes passaram;
  `resultado-importacao` ficou 7/8 e passou 8/8 na repetição isolada.
- Regressão completa, segunda rodada: 26 de 27 passaram; `resumos` ficou 8/9 e
  passou 9/9 na repetição isolada. `resultado-importacao` passou 8/8 nessa
  rodada. As duas falhas são as instabilidades já documentadas; não foi
  obtida uma rodada completa sem nenhuma falha intermitente.

**Pendências.** Os checkpoints locais das fatias 1–4 foram criados. O aceite do
proprietário no Windows continua pendente; não há homologação declarada. A
próxima ação é o aceite humano e, somente com nova autorização, push, PR ou
merge.

## Pedido anterior — 23/12/2026: coleções sincronizadas entre os módulos da interface, sem F5 (implementado; aguardando aceite do proprietário)

Pedido do proprietário (23/12/2026): "As coleções não ficam sincronizadas
entre os módulos da interface sem recarregar a página (F5)." A SPEC é
[`specs/2026-12-23-sincronizacao-colecoes-interface.md`](specs/2026-12-23-sincronizacao-colecoes-interface.md).
O trabalho continua na branch da sessão `arena/149091ac-contextflow`, sobre
o commit `0cd007e` (a fatia da ordem da tela). Sem PR, sem merge.

**O que passou a valer.**

1. Depois de qualquer ação de coleção, a árvore "Minhas coleções", o filtro
   "Coleção", o bloco "Coleções" da barra de seleção e a janela "Adicionar
   link" mostram o mesmo nome e a mesma contagem, sem recarregar a página.
2. Passam pela mesma função, `sincronizarColecoes()` em `aplicacao.js`:
   criar, renomear, esvaziar e excluir pela árvore; criar pelo bloco
   "Coleções"; adicionar, retirar e remover vídeos; e o vínculo de um vídeo
   importado com uma coleção. Nenhum módulo de coleção chama outro.
3. O valor escolhido em cada seletor é preservado enquanto a coleção existir.
   Quando a coleção é excluída, os seletores voltam à primeira opção; se a
   lista estava filtrada por ela, o filtro cai para "Todas" e a lista é
   recarregada.
4. Esvaziar ou excluir uma coleção recarrega a lista: as linhas mostram
   "N coleções" e a lista pode estar filtrada por aquela coleção. Criar e
   renomear não tocam na lista.
5. O chip do filtro ativo acompanha a renomeação da coleção.

**O que mudou na interface.** `aplicacao.js`: `sincronizarColecoes({ vinculos })`
atualiza em paralelo `bibliotecaUI.carregarOpcoes()`, `arvoreUI.carregar()` e
`adicionarLinkUI.atualizarColecoes()` e, com `vinculos`, recarrega a lista;
os módulos recebem o callback `aoAlterarColecoes`. `arvore-organizacao.js`:
criar, renomear, esvaziar e excluir avisam a aplicação. `adicionar-link.js`:
exporta `atualizarColecoes`. `biblioteca.js`: `executar()` e o envio de
`#formulario-colecao` passam pela fonte única; `carregarOpcoes()` redesenha o
chip do filtro de coleção e recarrega a lista quando a coleção do filtro
deixa de existir. `linhas-provisorias.js`: o vínculo da importação concluída
passa pela fonte única. Nada mudou no motor, nas rotas ou no modelo de dados.

**Resultados medidos** (dados descartáveis; nenhum serviço, modelo ou chave
real).

- `npm run typecheck` 0; `npm test` 574/574; `npm run verificar` "TUDO OK";
  `npm run build` OK.
- `npm run test:e2e:sincronizacao-colecoes` 10/10 (Chromium real, sem
  recarregar a página). Com o código anterior à correção, a mesma suíte
  aprova 2/10.
- `npm run test:e2e:selecao-resultados` 15/15 em três execuções seguidas.
- Rodada completa de regressão: 27 suítes (26 Playwright, 266 cenários,
  e o runner CDP, 57), 0 falhas, com `TZ=America/Sao_Paulo`.
- Uma rodada intermediária teve 13/15 em `selecao-resultados` (dois
  cenários), por um redesenho amplo dos chips; ele foi restringido ao filtro
  de coleção. A rodada final, com o código entregue, passou.

**Como o proprietário usa** (Prompt de Comando, em `platform`): `git pull`;
`npm run dev`; na Biblioteca, criar, renomear, esvaziar e excluir coleções
pela árvore ou pelo bloco "Coleções" e ver os outros lugares acompanharem sem
F5.

**Limites.**

- Cada ação de coleção faz três leituras locais: `/api/colecoes` para as
  opções da Biblioteca e para a janela, e as leituras da árvore.
- Ao excluir a coleção selecionada na árvore, `limparFiltros()` já recarrega
  a lista e a sincronização recarrega de novo; o primeiro pedido é cancelado
  se ainda estiver em andamento. Nenhum efeito visível.
- A sincronização não tem fila: duas ações seguidas geram duas sincronizações
  e a última resposta prevalece.
- A marcação do nó na árvore continua sendo a do último clique em um nó.

**Pendências.**

1. Aceite do proprietário no Windows (roteiro em
   `Continuidade de Projeto/Continuidade de Projeto/sincronizacao-colecoes-2026-12-23/LEIA-ME.md`).
2. Continuam as pendências anteriores: `reasoning_content`, modo verboso do
   registro de chamadas, `estado-leitura` dependente da hora local e a
   corrida conhecida de `resumos-f6`.

## Pedido anterior — 22/12/2026: ordem da tela na cópia e na exportação da seleção (implementado; aguardando aceite do proprietário)

Pedido do proprietário (22/12/2026). Ele perguntou qual era a ordem usada
pela cópia e pela exportação da seleção e escolheu: **a ordem da tela do
usuário** — a ordem em que os vídeos aparecem na grade quando ele clica em
"Copiar" ou "Exportar", com a ordenação que a grade está usando naquele
momento. A SPEC é
[`specs/2026-12-22-ordem-da-tela-na-selecao.md`](specs/2026-12-22-ordem-da-tela-na-selecao.md).
O trabalho continua na branch da sessão `arena/149091ac-contextflow`, sobre
o commit `d685ae0` (a fatia de copiar e exportar). Sem PR, sem merge.

**O que passou a valer.**

1. A cópia e a exportação saem na ordem da grade no momento do clique: filtro
   atual mais ordenação atual, inclusive "Conteúdo do resumo", "Situação do
   resumo" e "Resumo em", e o que ainda não foi carregado pela rolagem.
2. Trocar a ordenação depois de marcar muda a ordem da cópia.
3. Vídeo selecionado que o filtro esconde não está na tela: vai para o fim, na
   ordem em que foi marcado.
4. A ordem de marcação deixou de valer para a cópia e a exportação. Nada mais
   mudou: a seleção não é alterada, e mensagens, nomes de arquivo, ZIP,
   contagem de pulados e blocos de 5.000 continuam como estão.
5. Com menos de dois selecionados nada é pedido ao motor. Se o pedido da
   ordem falhar, nada é copiado nem baixado e a linha de status diz o motivo.

**O que mudou no motor.** `GET /api/biblioteca/ids` devolve os IDs na ordem da
listagem: `listarIds` usa o mesmo `ORDER BY` de `consultar`
(`ordemDaListagem`, fonte única das duas consultas) e, sem `ordenacao`, o
padrão da listagem (`criado_em DESC, id ASC`). `ordenacao` e
`ordenacaoDirecao` são validadas em `listarIds` como na listagem (422). O
repositório em memória é o espelho (`compararVideos`).

**O que mudou na interface.** `js/ordem-da-tela.js` (novo, puro):
`ordenarPelaTela(selecionados, idsDaTela)`. `js/selecao-resultados.js`:
`idsNaOrdemDaTela()` pede ao motor os IDs do resultado atual com a ordenação
da grade e reordena a seleção. `js/biblioteca.js`: `copiarSelecao` e
`exportarSelecao` obtêm os IDs ordenados antes de ler o conteúdo;
`lerConteudoDaSelecao(ids, tipo)` recebe os IDs prontos.

**Resultados medidos** (dados descartáveis; nenhum serviço, modelo ou chave
real).

- `npm run typecheck` 0; `npm test` 574/574 (28 testes novos:
  `unidade/ordem-da-tela.test.ts` 10, `integracao/biblioteca-ids.test.ts`
  +18); `npm run verificar` "TUDO OK"; `npm run build` OK.
- `npm run test:e2e:exportar-selecao` 20/20 (Chromium real; 4 cenários novos
  e os 16 anteriores ajustados à ordem da tela);
  `npm run test:e2e:selecao-resultados` 15/15;
  `npm run test:e2e:barra-e-leitura` 21/21.
- Rodada completa de regressão: 25 suítes Playwright (256 cenários) e o
  runner CDP (57), 0 falhas, com `TZ=America/Sao_Paulo`.

**Como o proprietário usa** (Prompt de Comando, em `platform`): `git pull`;
`npm run dev`; na Biblioteca, marcar vídeos e usar "Copiar" ou "Exportar". A
ordem é a que a grade mostra.

**Limites.**

- Com dois ou mais selecionados há uma requisição a mais por cópia ou
  exportação: os IDs do resultado atual, na ordem da tela. Para as ordenações
  calculadas, o motor avalia a expressão em todas as linhas do resultado,
  como já faz para a listagem.
- A ordem é a do resultado no momento do pedido; vídeo que entrou ou saiu do
  banco depois da última carga da grade só entra na ordem se estiver no
  resultado atual.
- No ZIP, a ordem das entradas é a da tela; o Explorador de Arquivos lista os
  arquivos por nome.

**Pendências.**

1. Aceite do proprietário no Windows (roteiro em
   `Continuidade de Projeto/Continuidade de Projeto/ordem-da-tela-2026-12-22/LEIA-ME.md`).
2. Continuam as pendências anteriores: `reasoning_content`, modo verboso do
   registro de chamadas, `estado-leitura` dependente da hora local e a
   corrida conhecida de `resumos-f6`.

## Pedido anterior — 22/12/2026: copiar e exportar a seleção da Biblioteca (implementado; aguardando aceite do proprietário)

Pedido do proprietário (22/12/2026): dois botões ao lado das ações da seleção,
no mesmo padrão do botão dividido "Gerar resumos". **Copiar**: texto puro do
resumo (padrão, marcado) ou da transcrição de todos os vídeos selecionados,
cada bloco começando com o título e separado por uma linha em branco, sem
Markdown. **Exportar**: menu com Resumo (padrão) / Transcrição e um rádio
TXT / MD; o formato marcado vira o padrão persistido (TXT inicial); escolher
o conteúdo exporta, marcar o rádio não. 1 selecionado → arquivo único; mais
de 1 → ZIP com um arquivo por vídeo. Vale a seleção inteira (inclusive o que
está fora da tela e do filtro; quem não tem o conteúdo é pulado e o resultado
diz quantos entraram, quantos foram pulados e por quê. A ordem, que era a dos
IDs enviados, passou a ser a da tela (ver o pedido anterior de 22/12 logo
abaixo). A SPEC é
[`specs/2026-12-22-copiar-exportar-selecao.md`](specs/2026-12-22-copiar-exportar-selecao.md).

O texto do proprietário nomeia `arena/031ac07a-contextflow`; essa branch já
foi unida em `contextflow_node` pelo commit `c90f8ad`. O trabalho foi feito
na branch da sessão `arena/149091ac-contextflow`, criada a partir de
`c90f8ad`. Sem PR, sem merge.

**O que mudou no motor.**

1. **Rota nova** `POST /api/biblioteca/conteudo` (`{ids, tipo}` →
   `{tipo, total, incluidos, pulados, itens}`), só leitura: nenhuma escrita,
   nenhum trabalho, nenhuma chamada ao provedor, nenhuma linha de registro.
   Teto de 5.000 IDs por requisição (422 "Selecione no máximo 5.000 vídeos
   por vez."); a interface envia blocos de 5.000. `motivo` de quem ficou de
   fora: `sem_resumo`, `sem_transcricao` ou `nao_encontrado`.
2. **Versão exibida em lote** (`repositorio-resumos-leitura.ts`,
   `porVideos`): a fixada pronta; senão a primeira da união de versões e
   linhas legadas, na mesma ordem de `porVideo`. Empate (mesmo estado, data
   e comprimento) cai na leitura por vídeo, para lote e grade nunca
   divergirem.
3. **Transcrição em lote** (`repositorio-transcricoes.ts`, `porVideos`): a
   mesma escolha de `porVideoSincrono`, com os segmentos em uma consulta.
4. **Títulos em lote** (`titulosPorIds`, nos repositórios da Biblioteca):
   uma consulta, sem filtro; IDs desconhecidos ficam de fora.
5. **Contrato** (`compartilhado/src/contratos.ts`): `ConteudoSelecao`,
   `MotivoSemConteudo`, `ItemConteudoSelecao`, `ConteudoDaSelecao`.

**O que mudou na interface.**

1. **Botões**: "Copiar" e "Exportar", botões divididos depois de "Leitura" e
   antes de "Remover". Clique principal = resumo; seta = menu. Sem seleção o
   grupo some; durante uma operação tudo fica desativado e nenhum menu fica
   órfão.
2. **Menus** (`js/menu-selecao.js`, novo): "Resumo (padrão)", "Transcrição"
   e, no Exportar, "Formato" com TXT e MD (`menuitemradio`, `aria-checked`).
   Setas, `Home`/`End`, `Tab` fecha, `Escape` fecha e devolve o foco à seta,
   clique fora fecha. Marcar o formato grava `formatoExportacao` em
   `contextflow.biblioteca.visual` e não exporta.
3. **Texto puro sem DOM** (`js/texto-puro.js`, novo): espelho de
   `markdown.js`; o teste de equivalência compara com o caminho real
   (`textoPlano`) em 97 casos fixos e 1 200 documentos gerados.
4. **Montagem** (`js/exportar-selecao.js`, novo): blocos, tempo legível
   (`[12:34]`, `[1:12:34]` acima de uma hora), nomes seguros para Windows
   com colisão ` (2)`, nome do ZIP (`contextflow-resumos-AAAAMMDD-HHMM.zip`,
   `contextflow-transcricoes-…`) e as frases da linha de status.
5. **ZIP** (`js/zip.js`, novo): armazenado (método 0), nomes em UTF-8,
   CRC-32, data/hora em formato DOS, sem dependência. O download é do
   navegador (Blob + link); nenhum arquivo no servidor, sem pedir pasta.
6. **Resultado** em `#resultado-biblioteca`: "Copiados 3 de 5 vídeos. 2 sem
   resumo foram pulados."; sem ninguém com conteúdo, "Nenhum dos 5 vídeos
   selecionados tem resumo. Nada foi copiado." — e nada é copiado nem
   baixado. A seleção não é alterada. Falha da área de transferência ou do
   motor nunca é mostrada como sucesso.

**Resultados medidos** (dados descartáveis; nenhum serviço, modelo ou chave
real).

- `npm run typecheck` 0; `npm test` 546/546 (33 testes novos:
  `integracao/biblioteca-conteudo-selecao.test.ts` 9,
  `unidade/texto-puro.test.ts` 4, `unidade/exportar-selecao.test.ts` 13,
  `unidade/zip.test.ts` 4, `unidade/preferencias-leitura.test.ts` 3);
  `npm run verificar` "TUDO OK"; `npm run build` OK.
- `npm run test:e2e:exportar-selecao` 16/16 em duas execuções seguidas
  (Chromium real); `npm run test:e2e:barra-e-leitura` 21/21.
- No motor, 133 vídeos em uma requisição: resumos 6,0 ms (103 incluídos),
  transcrições 7,5 ms (129 incluídos). Na interface, 5.067 selecionados em
  dois blocos (5.000 + 67), sem criar nenhum nó para o texto.
- ZIP conferido por leitura própria, por `python -m zipfile` e por
  `unzip -t`, com nomes com acento e emoji e CRC de cada entrada.
- Rodada completa de regressão: 25 suítes Playwright (252 cenários) e o runner
  CDP (57), 0 falhas, com `TZ=America/Sao_Paulo`.
- **Observações da rodada.** Na primeira rodada, três suítes falharam
  (`filtro-situacao` 8/9, `ordenacao-titulo` 4/5, `revisao` 8/10): liam o
  contador por `innerText` e, com os dois botões, a barra chegou ao nível 4,
  que esconde "· N resultados". As três passaram a ler `textContent` e a
  rodada final teve 0 falhas. `estado-leitura` (11 cenários) passou com
  `TZ=America/Sao_Paulo`, fora da janela de meia-noite local; `resumos-f6`
  passou 9/9 (a corrida conhecida no cenário "Repetir pelo cartão" não
  apareceu).

**Como o proprietário usa** (Prompt de Comando, em `platform`): `git pull`;
`npm run dev`; na Biblioteca, marcar vídeos e usar "Copiar" ou "Exportar".

**Limites.**

- A abertura do ZIP no Explorador de Arquivos do Windows não foi feita aqui:
  o arquivo é conferido por leitura própria e por ferramenta independente; a
  abertura no Windows é do aceite.
- A barra ganhou dois controles e compacta antes. Com seleção, a medição
  mudou de 1920 → 0, 1600 → 1, 1440 → 3, 1366 → 4, 1280 → 4, 1024 → 5,
  768 → 5, 390 → 6 para 1920 → 1, 1600 → 3, 1440 → 4, 1366 → 5, 1280 → 5,
  1024 → 6, 768 → 6, 390 → 6. No nível 4 o contador fica sem
  "· N resultados" e "Visualização" só com o ícone; no nível 6 a linha rola.
  Nenhuma ação some e Coleções continua alcançável. Três suítes E2E que
  liam o contador por `innerText` passaram a ler `textContent` (o valor
  continua no texto).
- O conteúdo inteiro fica em memória no navegador; acima de 5.000
  selecionados são duas ou mais requisições.
- A área de transferência depende de permissão do navegador; a falha é dita
  como falha.
- `texto-puro.js` é um espelho de `markdown.js`: se o renderizador mudar, o
  espelho precisa acompanhar — é o que o teste de equivalência denuncia.
- A linha de resultado ocupa espaço quando tem texto, como nas outras ações
  de lote: a grade desce 28 px quando a mensagem aparece.
- Nome de arquivo com acento depende do locale do navegador: no Linux sem
  locale UTF-8 o Chromium troca o nome por "download" (o E2E sobe o Chromium
  com `LANG=C.utf8`). No Windows o nome é o do título.

**Pendências.**

1. Aceite do proprietário no Windows (roteiro em
   `Continuidade de Projeto/Continuidade de Projeto/copiar-exportar-selecao-2026-12-22/LEIA-ME.md`).
2. Continuam as pendências anteriores: `reasoning_content`, modo verboso do
   registro de chamadas, `estado-leitura` dependente da hora local e a
   corrida conhecida de `resumos-f6`.

## Pedido vigente — 21/12/2026 (4): streaming visual da geração de resumo (implementado; aguardando aceite do proprietário)

Pedido do proprietário (21/12/2026): mostrar a geração do resumo acontecendo
ao vivo em **exatamente dois lugares** — a área RESUMO do painel de leitura do
vídeo e o cartão de Acompanhamento já existente. Sem barra de progresso e sem
porcentagem para o resumo; sem congelar a Biblioteca; sem tela nova, sem
cartão genérico novo e sem streaming dentro da grade da Biblioteca. A SPEC é
[`specs/2026-12-21-streaming-visual-do-resumo.md`](specs/2026-12-21-streaming-visual-do-resumo.md).

O texto do proprietário nomeia `arena/031ac07a-contextflow`; essa branch já
foi unida em `contextflow_node` pelo commit `c90f8ad` (PR #4, 21/12/2026). O
trabalho foi feito na branch da sessão `arena/149091ac-contextflow`, criada a
partir de `c90f8ad`. Sem PR, sem merge.

**O que mudou no motor.**

1. **Pedido ao provedor**: `stream: true` somente nos formatos OpenAI e
   OpenAI compatível. Nenhum parâmetro novo no corpo: as chaves continuam
   `model`, `messages`, `stream` e `max_tokens`/`max_completion_tokens`.
   Anthropic e Ollama nativo continuam sem streaming (a interface mostra a
   etapa e o tempo; o resumo só aparece quando fica pronto).
2. **Leitura do fluxo** (`resumos/fluxo.ts`, novo): eventos SSE `data:` em
   pedaços, com cortes no meio da linha, do evento e de caractere UTF-8;
   raciocínio e texto final acumulados separadamente. A resposta acumulada
   passa pela mesma classificação e pelos mesmos erros de hoje; HTTP 200 sem
   texto final continua sem repetição; cancelar interrompe a leitura.
3. **Prévia efêmera** (`resumos/previa.ts`, novo): só em memória, por
   trabalho; etapa, parte, modo (`aguardando`, `gerando`, `pensando`,
   `escrevendo`), tempo da etapa, cauda de 600 caracteres e — só na chamada
   final — o texto parcial. É removida quando o trabalho termina, falha ou é
   cancelado. Nunca vai para banco, histórico, Biblioteca, log ou área de
   transferência.
4. **Transporte**: `GET /api/trabalhos/:id/previa?desde=<versao>`, lido a
   cada 200 ms enquanto o trabalho está em execução e o lugar está visível;
   `{ ativa: false }`, `semMudanca` ou o retrato completo; 404 para trabalho
   inexistente. A Biblioteca nunca consulta esta rota.
5. **Sem progresso para resumo**: o motor deixa de gravar `progresso`
   estimado para `gerar-resumo`; ele fica nulo mesmo quando o trabalho
   termina.

**O que mudou na interface.**

1. **Painel de leitura**: com geração em andamento no estilo da aba aberta,
   um bloco de prévia aparece acima do resumo já pronto, que continua na
   tela. O bloco mostra a etapa e o tempo, uma faixa fixa de duas linhas com
   o texto mais recente e — só na consolidação ou na chamada única — o resumo
   sendo escrito em texto puro; o Markdown é renderizado uma única vez,
   quando fica pronto. Pedir uma nova geração para o estilo da aba faz a aba
   acompanhar a nova versão. Quando a prévia acaba, o bloco some e o seu
   texto é apagado.
2. **Cartão de Acompanhamento**: para resumo, sem barra e sem porcentagem;
   a situação mostra a etapa e o tempo e a faixa mostra o trecho mais
   recente. Leitor de tela recebe só a mudança de etapa e o fim.
3. **Tabela de Importações e faixa de atividade da Biblioteca**: sem barra e
   sem `%` para resumo. Os demais tipos de trabalho continuam como estão.
4. **Nada é redesenhado por pedaço**: grade, abas, transcrição e resumo
   anterior ficam intactos, inclusive na passagem "na fila → em execução".

**Resultados medidos** (dados descartáveis; provedor HTTP controlado que
envia SSE em pedaços de 5 bytes; nenhum serviço, modelo ou chave real).

- `npm run typecheck` 0; `npm test` 513/513 (42 testes novos:
  `unidade/fluxo.test.ts` 10, `unidade/previa.test.ts` 9,
  `unidade/previa-resumo.test.ts` 14, `integracao/fluxo-resumos.test.ts` 9);
  `npm run verificar` "TUDO OK"; `npm run build` OK.
- `npm run test:e2e:fluxo` 6/6 em quatro execuções seguidas; `npm run
  test:e2e:estilos` 6/6; runner CDP 57/57.
- Rodada completa de regressão: 24 suítes Playwright (236 cenários) e o
  runner CDP (57), 0 falhas, com `TZ=America/Sao_Paulo` — fora da janela de
  meia-noite local em que `estado-leitura` falha pelo próprio desenho do
  teste.
- **Observações da rodada** (não são desta fatia e não foram corrigidas
  aqui): (a) `estado-leitura` (11 cenários) falha quando roda entre 00:00 e
  ~01:00 do fuso local — os grupos "hoje" (00:01) e "última hora" (dez
  minutos atrás) se sobrepõem; na primeira rodada, em UTC, ela falhou por
  isso e passou 11/11 com `TZ=America/Sao_Paulo`; (b) `resumos-f6`, cenário
  "Repetir pelo cartão durante um ciclo da fila em andamento", falhou uma
  vez em cinco execuções — o teste lê o trabalho logo após clicar em
  "Repetir" e pode lê-lo antes de o motor processar o pedido; passou 9/9 nas
  outras quatro.

**Como o proprietário usa** (Prompt de Comando, em `platform`): `git pull`;
`npm run dev`; gerar um resumo e acompanhar no painel e no cartão. O resumo
pronto anterior continua na tela e só é trocado quando o novo fica pronto.

**Limites.**

- O LiteLLM e os modelos reais do proprietário não foram executados aqui: o
  comportamento de `stream: true` no proxy real ainda não foi observado.
- `stream_options` não é enviado: provedores que só informam uso quando
  perguntam deixam de informar tokens de saída, e o motor estima.
- Anthropic e Ollama nativo seguem sem streaming.
- A prévia é perdida se o processo do motor reiniciar.
- Sem `[DONE]` nem `finish_reason`, o fim limpo do fluxo é aceito como
  resposta completa; corte de conexão durante o fluxo é erro de rede e se
  repete.

**Pendências.**

1. Aceite do proprietário no Windows.
2. Decidir, com SPEC própria, o que fazer com `reasoning_content` (seção
   anterior).
3. Decidir o que fazer com o modo verboso do registro de chamadas.
4. A suíte `estado-leitura` depende da hora local (ver acima); não foi
   corrigida nesta fatia.

**Correção de registro** (seção anterior, captura do `reasoning_content`): o
proprietário usa o Prompt de Comando (cmd). A variável se define com `set
CONTEXTFLOW_SALVAR_RACIOCINIO=1` antes de `npm run dev` e vale para aquela
janela; para voltar ao normal, feche a janela ou use `set
CONTEXTFLOW_SALVAR_RACIOCINIO=`.

## Pedido vigente — 21/12/2026 (3): captura do `reasoning_content` (implementado; aguardando o arquivo do proprietário)

Seguimento do registro das chamadas (seção abaixo). As linhas reais do
proprietário (21/12, Windows 11, `npm run dev`, LiteLLM 1.81.10) mostraram
três respostas HTTP 200 só com raciocínio: `finish_reason: "stop"`,
`content` nulo, `reasoning_content` de 3 717, 7 607 e 5 581 bytes, com a
preferência "Padrão do provedor". Ele não quer depender de desativar o
raciocínio nem alterar o LiteLLM, e quer saber se esse campo contém o resumo
pronto ou só o raciocínio. Pediu uma captura opcional e temporária, só para
esta investigação. A SPEC é
[`specs/2026-12-21-captura-do-reasoning-content.md`](specs/2026-12-21-captura-do-reasoning-content.md).

**O que mudou.**

1. **Variável** `CONTEXTFLOW_SALVAR_RACIOCINIO`: liga somente com o valor
   exato `1`; ausente ou com qualquer outro valor, nada muda.
2. **Arquivo** (`resumos/captura-raciocinio.ts`): com a variável ligada, cada
   resposta classificada `so_raciocinio` grava um arquivo em
   `<pasta de dados>/logs/raciocinio-<AAAAMMDD-HHMMSS UTC>-<8 hex>.txt` com o
   texto de `choices[0].message.reasoning_content` — ou, se esse campo não
   vier, de `message.reasoning` — sem alteração, em UTF-8 (pasta 0700,
   arquivo 0600). Um arquivo por chamada.
3. **Privacidade**: o arquivo recebe só esse texto — nunca prompt,
   transcrição enviada, cabeçalhos, chaves nem corpo de erro. A chave
   configurada, se aparecer no texto, é trocada por `[redigido]`. O arquivo
   pode conter trechos da transcrição e fica fora do Git.
4. **Sem mudança de comportamento**: classificação, erro
   (`resumo_so_raciocinio`), repetições e o que vai para a Biblioteca
   continuam iguais; `resumos.jsonl` continua sem conteúdo. Falha de escrita
   só registra um aviso e devolve o mesmo erro de antes.
5. **Aviso ao iniciar**: com a variável ligada, o console avisa que o
   raciocínio será salvo e em qual pasta.

**Resultados medidos** (dados descartáveis; provedor HTTP controlado que
devolve só raciocínio).

- `testes/integracao/captura-raciocinio.test.ts` 8/8: desligada → nenhum
  `.txt`; ligada com resposta só de raciocínio → um `.txt` com o texto exato,
  erro `resumo_so_raciocinio`, nada salvo; texto final ou resposta totalmente
  vazia → nenhum `.txt`; chave no texto → redigida; falha de escrita → mesmo
  erro de antes; um arquivo por chamada e `message.reasoning` como alternativa;
  aviso ao iniciar; leitura da variável, extração do texto e nome do arquivo.
- `npm test` 471/471; `npm run typecheck` 0; `npm run verificar` "TUDO OK";
  `npm run build` OK; runner CDP 57/57; 23 suítes Playwright com 217
  cenários, 0 falhas.
- App real (`npm run dev`, pasta de dados descartável): com a variável
  ligada, a geração terminou em `resumo_so_raciocinio` e criou um `.txt` de
  30 400 bytes com o texto exato; sem a variável, a mesma falha não criou
  nenhum `.txt` e não imprimiu o aviso. Em ambas, `resumos.jsonl` ficou sem
  raciocínio e sem transcrição.

**Como o proprietário usa** (PowerShell, em `platform`): `git pull`;
`$env:CONTEXTFLOW_SALVAR_RACIOCINIO="1"`; `npm run dev`. Gerar o resumo uma
vez e enviar o `.txt` de `%APPDATA%\ContextFlow\logs`. A variável vale só
para o terminal em que foi definida; para voltar ao normal, feche o terminal
ou use `Remove-Item Env:CONTEXTFLOW_SALVAR_RACIOCINIO`.

**Limites.**

- O provedor real do proprietário não foi executado aqui: os testes e a
  demonstração usam provedor HTTP controlado; o `.txt` dele é a primeira
  observação real do campo.
- A chave só é redigida quando tem 4 caracteres ou mais; uma "chave" menor
  seria trocada em tantos lugares que destruiria o texto.
- Formas fora do escopo não são capturadas: `message.thinking` (Ollama) e
  blocos de raciocínio da Anthropic.
- Nada decide ainda o que fazer com o campo: aceitar `reasoning_content` como
  resumo e fazer uma segunda chamada são decisões posteriores, com SPEC
  própria. Limpar `<think>` dentro de `content` continua fora do escopo.
- Sem PR; branch `arena/031ac07a-contextflow`.

**Evidências (fora do Git).**
`Continuidade de Projeto/Continuidade de Projeto/captura-raciocinio-2026-12-21/`
— `evidencias/` com o `.txt` e o `resumos.jsonl` do app real, o console das
duas execuções e o log da rodada completa.

---

## Pedido anterior — 21/12/2026 (2): registro das chamadas ao provedor de resumos (implementado; investigação em andamento)

Seguimento no mesmo dia: captura do `reasoning_content` (seção acima).

Depois da entrega da preferência "Raciocínio nos resumos", o proprietário
gerou de novo o resumo de um vídeo de 42 min (1 065 trechos) e recebeu
`resumo_vazio`: HTTP 200 sem texto final e sem raciocínio reconhecido — caso
diferente do de dezembro (`resumo_so_raciocinio`). Pediu um log para saber o
que está acontecendo e escolheu a opção **(c)**: acrescentar o formato da
resposta e os dados do pedido, com arquivo de log, mais um modo temporário
mais verboso, só para esta investigação. A SPEC é
[`specs/2026-12-21-diagnostico-das-chamadas-ao-provedor.md`](specs/2026-12-21-diagnostico-das-chamadas-ao-provedor.md).
Na entrega, ficaram sem resposta: onde o app roda e qual preferência estava
ativa na tentativa; por isso a entrega usa arquivo (não depende do console) e
registra a preferência de cada chamada. Depois se soube: Windows 11, terminal
com `npm run dev`, preferência "Padrão do provedor".

**O que mudou.**

1. **Arquivo de registro** (`resumos/registro.ts`): uma linha JSON por chamada
   ao provedor em `<pasta de dados>/logs/resumos.jsonl` (a mesma pasta do
   banco), com os metadados técnicos que já iam para o console. Rotação em
   5 MiB (`.1`); falha de escrita avisa uma vez e não interrompe a geração.
2. **Campos permanentes novos** no diagnóstico: `pedido` (bytes do prompt,
   limite de saída, ordem da chamada e etapa — `Gerando resumo`,
   `Resumindo parte i/n`, `Consolidando resumo`) e `formato` (nomes das chaves
   da resposta e da mensagem, quantidade de escolhas, modelo e id respondidos;
   nomes fora do padrão são contados, não escritos).
3. **Modo de investigação (temporário)**: `CONTEXTFLOW_LOG_RESUMOS`. Ausente
   ou `verboso` — padrão nesta entrega — acrescenta `detalhe` com
   `formatoCompleto` (caminhos com tipo e tamanho, sem valores), `usoCompleto`
   (o `usage`, só números) e `cabecalhos` (nomes e valores, sensíveis
   redigidos). `padrao` grava só o diagnóstico permanente.
4. **Privacidade**: o arquivo nunca recebe transcrição, prompt, raciocínio,
   texto da resposta, corpo de erro nem credenciais.
5. Nenhuma mudança de comportamento de geração: classificação, repetição,
   tempo limite, fallback, preferência e interface continuam iguais.

**Resultados medidos** (dados descartáveis; provedor HTTP controlado que imita
o proxy).

- `testes/integracao/registro-chamadas.test.ts` 8/8; `npm test` 463/463;
  `npm run typecheck` 0; `npm run verificar` "TUDO OK"; `npm run build` OK;
  runner CDP 57/57; 23 suítes Playwright com 217 cenários, 0 falhas.
- App real (`npm run dev`, pasta de dados descartável): as três formas
  produziram uma linha por chamada, sem conteúdo no arquivo — 200 sem texto
  com o conteúdo em campo desconhecido (`resumo_vazio`;
  `$.choices[0].message.analise: texto(31000)`), 200 só com raciocínio
  (`resumo_so_raciocinio`) e 200 com texto (22 partes e consolidação).

**Como o proprietário usa.** Reproduzir a falha e enviar o arquivo
`<pasta de dados>/logs/resumos.jsonl` (ou só as linhas da tentativa que
falhou). A linha mostra onde o texto foi parar, se o destino gastou tokens em
raciocínio e qual destino do proxy respondeu.

**Limites.**

- O destino real do proprietário foi observado pelas linhas do console de
  21/12 (três `resumo_so_raciocinio`, LiteLLM 1.81.10, preferência
  "Padrão do provedor"); o conteúdo do campo é o que a captura da seção
  acima vai mostrar.
- O modo verboso é temporário: depois da investigação, o padrão volta a
  `padrao` ou o `detalhe` é removido. Decisão a tomar com o proprietário.
- Nomes de chave que parecem nomes de campo são escritos como nomes (é o que
  torna o formato útil); valor de campo nunca é escrito.
- `formatoCompleto` mostra os dois primeiros itens de cada lista; listas com
  muitos blocos aparecem parcialmente.
- Sem botão de exportação na interface e sem leitura do log do proxy LiteLLM
  do proprietário.

**Evidências (fora do Git).**
`Continuidade de Projeto/Continuidade de Projeto/diagnostico-chamadas-2026-12-21/`
— `evidencias/app-real-2026-12-21-resumos.jsonl` (25 linhas do app real) e o
provedor de demonstração usado.

---

## Pedido anterior — 21/12/2026: raciocínio nos resumos e contrato com o proxy LiteLLM (implementado; aceite humano pendente)

Seguimento no mesmo dia: registro das chamadas ao provedor (seção acima).

Em 21/12/2026 o proprietário pediu: preferência global **"Raciocínio nos
resumos"** com "Padrão do provedor" e "Desativar raciocínio"; contrato
explícito e validado com o proxy LiteLLM; classificação correta das respostas
do provedor; implementação modular; 11 testes obrigatórios e Playwright em
navegador real; exemplo sanitizado do proxy; e um script para ele validar a
integração real. A SPEC é
[`specs/2026-12-21-raciocinio-nos-resumos-litellm.md`](specs/2026-12-21-raciocinio-nos-resumos-litellm.md)
(fatos, decisões, contrato, tabela de diagnóstico, módulos, interface, os 11
testes, entrega, fora do escopo e limites declarados).

**Estado.** As quatro fatias estão implementadas e com validação técnica. O
aceite humano é do proprietário e está pendente. Não há PR. Branch
`arena/031ac07a-contextflow`.

| Fatia | O que entregou | Commit |
| --- | --- | --- |
| SPEC | investigação antes de mudar; contrato e limites | `78c7db4` |
| 1 | motor: preferência, contrato, diagnóstico, 11 testes de integração | `9be3441` |
| 2 | interface: seletor em Configurações, estimativa, Playwright | `3a0c32d` |
| — | correção de corrida na suíte `resumos-f6` (só teste) | `5feb3c6` |
| 3 | exemplo LiteLLM, script de validação, documentação e continuidade | este commit |

**O que mudou.**

1. **Preferência.** `raciocinio: 'padrao' | 'desativar'` em `ia/config.json`
   (`resumos/configuracao.ts`): ausente → `padrao`; valor explícito inválido →
   422; salva na hora (`somenteRaciocinio`); congelada no snapshot do trabalho,
   inclusive no resumo automático aceito ao importar. A identidade de reuso só
   ganha o campo quando `desativar`: com `padrao` a fórmula é a anterior, byte
   a byte — os resumos já prontos continuam reutilizáveis e nenhum resumo
   antigo muda de identidade.
2. **Contrato com o proxy** (`resumos/raciocinio.ts`, `resumos/provedores.ts`,
   `resumos/servico.ts`). "Desativar raciocínio" só tem suporte verificável no
   provedor OpenAI compatível (proxy LiteLLM): a preferência vai **só no
   cabeçalho** `X-ContextFlow-Raciocinio: desativado`, sem parâmetro no corpo.
   Antes de qualquer chamada de geração, o motor lê `/model/info` (ou
   `/v1/model/info`) e exige que todos os destinos do grupo declarem
   `model_info.contextflow_raciocinio.desativar.parametros`; sem isso,
   `raciocinio_nao_suportado` (409) com zero chamadas. A resposta precisa
   trazer `x-contextflow-raciocinio: desativado`; sem ele,
   `raciocinio_nao_confirmado` (502), nada é salvo e o pedido não se repete.
   Códigos `contextflow_raciocinio_*` do proxy viram `raciocinio_nao_suportado`
   e não são repetidos; OpenAI, Anthropic e Ollama diretos são recusados com
   orientação.
3. **Diagnóstico** (`resumos/diagnostico.ts`). HTTP 200 sem texto final **não
   se repete** mais: o provedor já respondeu. Resposta só com raciocínio ganha
   `resumo_so_raciocinio` (o caso que o proprietário observou: 200 em ~32 s,
   `finish_reason: "stop"`, só `reasoning_content`, nenhum texto final);
   `reasoning_content`, `thinking_blocks` e `thinking` nunca viram resumo; sem
   troca silenciosa de modelo nem aumento de limite. Cada chamada registra
   metadados técnicos (duração, status, `finish_reason`, presença e tamanho do
   texto final e do raciocínio, uso, id de correlação, versão do proxy,
   destino, retentativas e fallbacks) — nunca transcrição, prompt, raciocínio,
   resposta completa nem credenciais. `rate_limit`, `provedor_indisponivel`,
   `timeout_provedor` e `rede_provedor` continuam com até 3 tentativas.
4. **Interface.** Configurações → "Resumos por IA": seletor **Raciocínio nos
   resumos** com as duas opções, salvo na hora, com nota que explica a
   exigência do contrato no proxy; sem provedor salvo, ou com motor anterior, o
   seletor fica bloqueado e diz o motivo; falha ao salvar devolve o seletor ao
   último valor confirmado. A confirmação da geração mostra a preferência que
   será aplicada. Não existe "Forçar raciocínio ativado".
5. **Proxy (configuração externa).** `platform/exemplos/litellm/`:
   `contextflow_raciocinio.py` (gancho), `config.exemplo.yaml` (trecho sem
   chaves), `validar_contrato.py` (script de validação, só biblioteca padrão)
   e `LEIA-ME.md`. O gancho recusa antes de rotear (409) quando algum destino
   do grupo não declara o contrato, aplica os parâmetros declarados como
   escritos, recusa (409) quando o LiteLLM os traduziria, descartaria
   (`drop_params`) ou recusaria, e acrescenta o cabeçalho de confirmação.

**Resultados medidos** (app real, Chromium headless real, dados descartáveis;
provedor HTTP controlado que imita o proxy; ingestão simulada).

- `npm run typecheck` 0; `npm test` 455/455 (11 testes novos em
  `testes/integracao/raciocinio-resumos.test.ts`; três cenários de
  `resumos-f6.test.ts` atualizados para a regra nova); `npm run verificar`
  "TUDO OK"; `npm run build` OK; runner CDP 57/57; 23 suítes Playwright com
  217 cenários, 0 falhas.
- `test:e2e:raciocinio` 6/6: configuração (recarga, teclado, reinício do
  motor), geração individual, em lote e após importação, recusa de destino sem
  declaração sem nenhuma chamada de geração, motor anterior e recusa ao salvar.
  A preferência é conferida no que o provedor controlado recebeu (cabeçalho,
  corpo e leituras de `/model/info`), não no rótulo da tela.
- Laboratório com **LiteLLM 1.114.2** (proxy real em loopback, destino HTTP
  controlado, sem modelo real): 18 de 18 verificações do gancho com
  `drop_params: false` e com `drop_params: true`; cenários de grupo curinga e
  de fallback sem declaração (o cliente recebe o erro do destino principal com
  a recusa do fallback embutida; o motor reconhece o código e não repete). O
  script `validar_contrato.py` foi exercitado contra esses proxies:
  confirmado, recusado, sem declaração, grupo inexistente, chave ausente e
  conexão recusada.
- Rodada completa de 21/12/2026: a primeira passou em 22 de 23 suítes; a
  falha (`resumos-f6`, `0 !== 2`) era uma corrida da própria suíte — ler a
  fila antes da resposta de `/api/resumos/gerar` —, reproduzida com atraso no
  POST e corrigida em `5feb3c6`; a segunda rodada passou em 23 de 23.

**Como o proprietário valida a integração real.**

1. Copiar `contextflow_raciocinio.py` para junto do `config.yaml` do proxy e
   acrescentar o trecho de `config.exemplo.yaml` (registro do gancho e
   declaração em cada destino do grupo). Reiniciar o proxy.
2. Rodar `python validar_contrato.py --base-url http://127.0.0.1:4000 --model
   meu-pool` (com `LITELLM_API_KEY` no ambiente, se o proxy exigir chave).
   Saída `0`: contrato confirmado de ponta a ponta; `1`: não atendido; `2`:
   erro de uso ou de conexão. O script mostra a versão do proxy.
3. No ContextFlow, Configurações → "Resumos por IA" → **Desativar
   raciocínio**, e gerar um resumo.

**Limites.**

- A integração real **não** é homologada por dublês: os testes usam provedor
  controlado; o contrato foi validado contra o LiteLLM 1.114.2 com destino
  controlado; o destino real do proprietário é validado pelo script entregue;
  a versão do LiteLLM do proprietário é desconhecida.
- Os parâmetros que desligam o raciocínio são por destino e não são
  universais: o exemplo traz o valor observado para o Nemotron
  (`chat_template_kwargs: {enable_thinking: false}`). O gancho entrega os
  parâmetros como escritos e recusa quando o mapeamento do LiteLLM não
  confirma a entrega literal.
- O ContextFlow exige que o nome do modelo apareça em `/model/info`; grupos
  curinga (`*`) não são verificáveis na pré-checagem e são recusados com
  mensagem explicativa.
- Fora do escopo: nova estratégia de fragmentação para aulas longas (evolução
  separada; desativar raciocínio não promete resolver todo texto longo),
  "Forçar raciocínio ativado", cadastros por modelo, alterações em
  importações, biblioteca ou notificações.
- Só Chromium headless em Linux; yt-dlp e provedor de IA dublês.

**Evidências (fora do Git).**
`Continuidade de Projeto/Continuidade de Projeto/raciocinio-litellm-2026-12-21/`
— `laboratorio/` (gancho validado, destino controlado, configurações e
verificações do LiteLLM 1.114.2) e `evidencias/` (log da rodada completa,
verificações 18/18, saídas do script de validação e capturas do seletor, da
estimativa e da recusa do contrato).

## Pedido anterior — 20/12/2026: barra de ferramentas e ações de leitura (implementado; aceite humano pendente)

Em 20/12/2026 o proprietário pediu seis grupos de mudanças na Biblioteca:
(1) barra de ferramentas em uma linha; (2) "Copiar" ao lado de "ver resumo
completo"; (3) marcar como lido sem piscar; (4) leitura em lote com um
controle compacto "Leitura"; (5) remoção da frase "As ações incluem todos os
IDs selecionados, inclusive fora do filtro atual."; (6) implementação nos
módulos adequados, testes em navegador real com dados descartáveis, capturas
comparáveis, resultados reais, limitações, roteiro de homologação,
documentação e um commit por fatia. A SPEC é
[`specs/2026-12-20-barra-de-ferramentas-e-acoes-de-leitura.md`](specs/2026-12-20-barra-de-ferramentas-e-acoes-de-leitura.md)
(texto do pedido, decisões de produto, contratos, fatias e critérios A1–A10).

**Estado.** As cinco fatias estão implementadas e com validação técnica. O
aceite humano é do proprietário e está pendente. Não há PR. Branch
`arena/031ac07a-contextflow`.

| Fatia | O que entregou | Commit |
| --- | --- | --- |
| SPEC | investigação antes de mudar; contratos e critérios | `e934389` |
| 1 | barra em uma linha (níveis 0 a 6) e remoção da frase (grupos 1 e 5) | `7f091b3` |
| 2 | "Copiar" na linha do resumo: texto integral da versão exibida (grupo 2) | `a573de9` |
| 3 | marcar como lido sem piscar; falha reconciliada; aviso flutuante (grupo 3) | `4873fd1` |
| — | correção de medição na suíte `duplicados-e-notificacoes` (só teste) | `3cbb8f7` |
| 4 | leitura em lote: `POST /api/biblioteca/lido` e menu "Leitura" (grupo 4) | `20cddbc` |
| 5 | esta documentação, a continuidade e o roteiro de homologação (grupo 6) | este commit |

**O que mudou, por grupo.**

1. **Barra em uma linha.** `barra-ferramentas.js` mede a linha e aplica o menor
   nível que cabe (0 a 6): 1 leva as coleções para o painel do botão
   "Coleções" (os mesmos elementos de antes); 2 encurta "Selecionar todos os
   resultados"; 3 deixa a densidade só com ícone; 4 deixa "Visualização" só
   com o ícone e o contador sem o total; 5 deixa as ações de vídeo só com
   ícone; 6 é a rolagem horizontal, o limite declarado. Nenhum controle é
   removido. "Gerar resumos" e "Reimportar" continuam diretos.
2. **Copiar.** `copiar-texto.js` extrai o texto puro do resumo já renderizado
   e grava na área de transferência; o botão confirma "Copiado" ou diz
   "Falha ao copiar" com o motivo. O painel de leitura passou a usar o mesmo
   módulo.
3. **Marcar como lido.** `leitura.js` grava e só devolve sucesso com a
   confirmação do motor; a grade (`biblioteca.js`) atualiza só o indicador da
   linha. Com filtro que tira o vídeo do conjunto, a lista é relida de forma
   silenciosa (mesma consulta, mesma âncora; as linhas que não mudaram
   continuam os mesmos nós). Em falha, o indicador é reconciliado com o que o
   motor tem gravado e o aviso flutuante `#aviso-leitura` aparece sobre a
   grade, sem deslocá-la.
4. **Leitura em lote.** Na barra, com seleção, o botão "Leitura" abre o menu
   "Marcar como lidos" / "Marcar como não lidos". O estado pedido vale para
   todos os selecionados, inclusive fora da área visível e das páginas
   carregadas; seleção mista não inverte ninguém; a seleção fica congelada
   durante a operação e é preservada inteira depois. No motor,
   `POST /api/biblioteca/lido` usa a mesma expressão SQL e a mesma
   idempotência da rota individual, em uma transação por requisição: ID
   inexistente é falha daquele ID; erro inesperado desfaz o bloco inteiro e
   responde 500; corpo inválido é 422. A interface envia blocos de 5.000 IDs,
   aplica o confirmado e, quando algo não pôde ser confirmado, relê a lista
   em silêncio. O menu não agrupa os demais comandos.
5. **Frase removida.** O texto e o espaço reservado a ele não existem mais; a
   seleção continua valendo para o conjunto inteiro.

**Resultados medidos** (app real, Chromium headless real, dados descartáveis;
vídeos, transcrições e resumos inseridos direto no banco; provedor de IA e
yt-dlp dublês).

- **Barra** (60 vídeos; `relatorio-antes.json`, `relatorio-depois-fatia1.json`,
  `relatorio-depois-lote.json`): antes, sem seleção, a barra já media 33 px de
  1920 a 1280 px (70 px em 1024 px); com seleção, passava a 82 px em 1920 e
  1600 px, 118 px em 1440, 1366 e 1280 px e 193 px em 1024 px, e a frase
  acrescentava 17 px — o espaço até a grade ia de 45 px para 135/170/245 px.
  Depois: 33 px de 1920 a 768 px e 37 px em 390 px, com e sem seleção, uma
  linha, sem sobreposição e sem transbordo de página; o espaço até a grade é
  45 px com e sem seleção (49 px em 390 px). Níveis livre/com seleção, já com
  o controle "Leitura": 1920 0/0, 1600 0/1, 1440 0/3, 1366 0/4, 1280 0/4,
  1024 2/5, 768 2/5, 390 6/6. Em 390 px a linha rola horizontalmente (na
  medição da fatia 1: 395 px de conteúdo sem seleção e 660 px com seleção em
  354 px de área). O menu "Leitura" (240×84 px; 240×88 em 390 px) cabe na
  janela em todas as larguras.
- **Copiar** (`relatorio-copia.json`): 80 medições (Ampliado e Compacto, 1440
  e 390 px, fonte de 11 a 20 px, alturas 64/88/136 px, resumo longo e curto),
  0 problemas, 0 erros de página.
- **Marcar como lido** (`relatorio-antes.json`, `relatorio-depois-lido.json`):
  antes, sem filtro, a linha, a região de rolagem, a miniatura e o botão eram
  substituídos e a seleção de texto e o foco se perdiam; com o filtro "Não
  lidos", marcar o último vídeo recarregava a lista (0 de 7 linhas
  sobreviventes). Depois: sem filtro, os mesmos nós, rolagem interna (1912),
  seleção e foco mantidos, 0 pedidos extras; com o filtro, a linha sai, 6 de
  7 linhas desenhadas continuam as mesmas e a lista fica no fim; em falha,
  aviso sobre a grade, grade no mesmo lugar (topo em 110 px), indicador igual
  ao estado persistido.
- **Lote** (`relatorio-depois-lote.json`; suíte com 620 e 5.020 vídeos): 60
  selecionados, sem filtro → 1 `POST /api/biblioteca/lido`, nenhuma releitura,
  "60 vídeos marcados como lidos.", as 24 linhas desenhadas lidas e os mesmos
  nós, seleção preservada; com filtro "Lidos" → 1 POST e 1 releitura
  silenciosa, todas as linhas saem e a seleção fica ("60 selecionados · 0
  resultados"); falha parcial → "59 de 60 vídeos marcados como lidos. 1 não
  pôde ser marcado: Vídeo inexistente: inv-059."; sem resposta do motor →
  "Não foi possível confirmar a leitura de 60 vídeos: Falha simulada." e uma
  releitura silenciosa. Com 5.020 selecionados, dois blocos (5.000 e 20) e
  resultado somado.

**Validação** (no código de `20cddbc`, mais este commit de documentação):
`npm run typecheck` 0; `npm test` 444/444 (11 testes novos de integração do
lote); `npm run verificar` "TUDO OK"; `npm run build` OK; runner CDP 57/57; 22 suítes
Playwright com 211 cenários, 0 falhas (23 suítes e 268 aprovações no total,
somando o runner CDP), com `test:e2e:barra-e-leitura` 21/21 (barra, cópia,
leitura individual e lote) e `test:e2e:duplicados-e-notificacoes` 14/14.

**Limites e não executados.**

- Só Chromium headless em Linux; Windows não executado. No nível 6, a barra
  de rolagem clássica do Windows acrescenta a altura dela abaixo da linha
  (limite declarado na SPEC; não medido aqui).
- Sem serviço real: yt-dlp e provedor de IA são dublês.
- A cópia depende de contexto seguro (`127.0.0.1`/`localhost`) e da permissão
  do navegador; o texto copiado é texto puro, sem marcação e sem o endereço
  dos links.
- Com seleção, 1366 e 1280 px passaram para o nível 4 (contador sem o total e
  "Visualização" só com o ícone) depois que o controle "Leitura" foi
  acrescentado: antes dele, 1366 px estava no nível 2 e 1280 px no nível 3.
- O lote é uma transação por requisição (bloco de 5.000): um bloco que falha
  de forma inesperada é desfeito por inteiro e relatado como "não foi
  possível confirmar". O aviso mostra o motivo da primeira falha.
- Com filtro ativo e seleção, a releitura silenciosa pode fazer a seleção
  buscar de novo os IDs do resultado em segundo plano (comportamento que já
  existia quando o conjunto muda).
- A releitura silenciosa depende de o motor devolver os mesmos dados para as
  linhas que não mudaram; se devolver algo diferente, a linha é refeita —
  nunca pior que o comportamento anterior.
- O `painel-leitura.js` continua gravando por conta própria e chamando
  `bibliotecaUI.aplicarLido`; o controle individual do painel não mudou, como
  a SPEC pede.
- A largura necessária por nível não é mensurável a partir do nível 1 (a
  sonda satura na largura disponível).
- Tab a partir do último botão do painel de coleções leva o foco ao botão
  "Coleções" com o painel aberto; a suíte afirma essa ordem e o caso não foi
  decidido contra a SPEC.

**Evidências (fora do Git).**
`Continuidade de Projeto/Continuidade de Projeto/barra-e-leitura-2026-12-20/`:
`REGISTRO.txt` (investigação e fatias 1 a 4), `investigacao/` (roteiros de
medição e relatórios JSON) e `capturas/` (barra nas oito larguras com e sem
seleção, menu "Leitura", cópia, marcar como lido e lote).

**Roteiro de homologação.**
[`roteiro-homologacao-2026-12-20.md`](roteiro-homologacao-2026-12-20.md).

## Pedido vigente — 19/12/2026

> Em 20/12/2026 chegou um pedido novo (barra de ferramentas e ações de
> leitura), implementado na seção acima. O pedido de 19/12/2026 continua
> entregue e com aceite pendente; o vídeo de pré-homologação da F8 também.

Os sete problemas relatados pelo proprietário, o texto original e as decisões
de produto das quatro fatias estão em
[`pedidos-2026-12-19.md`](pedidos-2026-12-19.md) — leia esse arquivo antes de
qualquer fatia. Resumo: as quatro fatias foram entregues em 19/12/2026 — 1
(problemas 3 e 7), 2 (2 e 6), 3 (4 e 5) e 4 (1). Sem PR; a aceitação da F7 não
é tocada; coleções não são apagadas; sem perguntas ao proprietário. Depois das
quatro fatias o proprietário relatou falha na geração de resumos; a
verificação do sistema inteiro e o diagnóstico estão na seção seguinte. Em
20/12/2026 o proprietário pediu o vídeo de pré-homologação dos 14 itens, com a
gravação autorizada; está entregue na seção "Vídeo de pré-homologação da F8" e
o aceite continua pendente.

## Vídeo de pré-homologação da F8 (20/12/2026; nenhuma mudança de código)

Em 20/12/2026 o proprietário pediu um vídeo para assistir e conferir os 14
itens das quatro fatias da F8 e autorizou a gravação. O vídeo foi gravado e
montado. Não é aceite: a decisão de aceitar a F8 continua sendo do
proprietário, e nada muda no produto.

- **Arquivo** (fora do Git):
  `Continuidade de Projeto/prehomologacao-f8-2026-12-20/gravacao/prehomologacao-contextflow-f8-2026-12-20.mp4`
  — 52.078.341 bytes, 9:20, 1440×1000, 25 fps, H.264 High yuv420p, faststart,
  14 capítulos, sha256
  `f3c0e8901013f208b5fd4e54c137896c28e5c4a5439117bed6f2d7ee270415d3`.
- **Revisão demonstrada**: `efefd22` (branch `arena/031ac07a-contextflow`),
  build de produção de 20/12/2026; nenhuma alteração local fora da pasta de
  gravação. O código do produto é o da fatia 4 (`a5acd5b`).
- **Placar**: 14 de 14 capítulos gravados sem falha, 290 verificações, 0 erros
  de página, 0 diálogos nativos. A conferência automática do MP4 (decodificação,
  capítulos, duração, resolução, fps, `moov` antes de `mdat`) passou em 12 de
  12 testes.
- **Índice e evidências** (na mesma pasta): `indice-capitulos.txt`,
  `conferencia.json`, `conferencia-folha.jpg`, `conferencia-quadros/`,
  `roteiro.md`, `LEIA-ME.txt`, `gravacao/gravacao.mjs` e
  `gravacao/montar.py`.
- **Ambiente**: Linux, Node v22.22.3, Playwright 1.56.1, Chromium 158 headless;
  yt-dlp e provedor de IA são dublês; dados descartáveis. O capítulo 14 usa
  toque emulado pelo Chrome DevTools Protocol e não prova o Chrome no Windows
  do proprietário.
- **Correções durante a gravação, só no gravador**: na tentativa 1 o capítulo
  09 falhou porque os itens da playlist do dublê nasceram no mesmo milissegundo
  e a fila do motor os processou em outra ordem; o gravador passou a espaçar os
  itens em 3 ms. A tentativa 2 (14/14) foi substituída porque o medidor do
  capítulo 03 estava cortado na faixa de legendas e o anel do dedo deixava
  rastro no deslize do capítulo 14. A tentativa 3 é a entregue.
- **Observações registradas, não alteradas**: (a) ao colar uma URL de playlist
  na janela Adicionar link, o seletor de tipo muda para "Playlist", mas o
  rótulo do botão continua "Adicionar" — "Adicionar playlist" só aparece quando
  o tipo é escolhido à mão; (b) o contador do sino é sincronizado a cada 15 s
  ou ao abrir o painel; (c) itens de playlist criados no mesmo milissegundo
  são processados em ordem que muda a cada execução, sem mudar a ordem exibida
  nem as contagens; (d) na suíte `duplicados-e-notificacoes.mjs` o ID
  `vidDindisp01` tem 12 caracteres, então o item falha pela validação da URL
  antes de o dublê ser chamado — a suíte só verifica a classificação "falhou" e
  continua passando.
- **Próxima ação**: o proprietário assiste ao vídeo e confere os 14 itens. No
  Windows, repetir o item 14 com toque real e a validação com yt-dlp e provedor
  reais.

## Verificação do sistema inteiro e diagnóstico da falha de resumos (19/12/2026; nenhuma mudança de código)

Depois das quatro fatias, o proprietário clonou a branch
`arena/031ac07a-contextflow` no Windows 11 e relatou "regressão": o vídeo
adicionado em 19/12/2026 ficou com o resumo "Falhou" e a mensagem "O provedor
recusou o pedido. Confira modelo, contexto e limites de saída.", enquanto
Configurações dizia "Conexão aceita pelo endpoint. Nenhum resumo foi
solicitado. Modelos: meu-pool.". Ele enviou o log do LiteLLM
(`C:\Users\Usuario\LiteLLM-NVIDIA\NVIDIA\nemotron-3-ultra-550b-a55b`, proxy em
`0.0.0.0:4000`) e pediu a verificação do sistema inteiro. Nenhum código mudou
nesta rodada: a última mudança de código é `a5acd5b` (fatia 4) e este registro
entra em um commit só de documentação.

**Conclusão.** O sistema está funcionando e a falha não é regressão do código:
o provedor recusou o pedido. O 400 vem da NVIDIA (função em estado DEGRADED) e
o LiteLLM o repassa sem tentar outro deployment.

**Validação do sistema inteiro** (19/12/2026; Linux, Node v22.22.3, Chromium
headless 158, provedor HTTP controlado, dados descartáveis):

| Comando | Resultado |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npm test` | 433 testes, 433 aprovados, 0 falhas |
| `npm run verificar` | exit 0 ("TUDO OK") |
| `npm run build` | exit 0 (`dist/`) |
| 22 suítes E2E (`test:e2e` e `test:e2e:<nome>`) | 260 cenários, 260 aprovados, 0 falhas |

Por suíte: `base` 57/57, `resumos` 9/9, `resultado-importacao` 8/8,
`ordem-colunas` 16/16, `estado-leitura` 11/11, `atualizacao-biblioteca` 9/9,
`duplicados-e-notificacoes` 14/14, `notificacoes` 13/13, `refinamentos` 9/9,
`estilos` 6/6, `estilo-padrao` 9/9, `estilos-recuperacao` 9/9,
`filtro-situacao` 9/9, `ordenacao-titulo` 5/5, `revisao` 10/10, `leitura`
12/12, `pos-f6` 13/13, `miniatura` 4/4, `capas` 3/3, `visualizacao` 4/4,
`estabilizacao` 15/15, `selecao-resultados` 15/15.

Limites desta rodada: a Arena não alcança o LiteLLM, a NVIDIA nem o banco do
proprietário; os testes usam provedor HTTP controlado, não o modelo real. A
instabilidade conhecida de `resultado-importacao` não apareceu. O teste de
mouse real não foi refeito (foi feito na entrega da fatia 4, no mesmo commit,
11/11).

**O que o log do LiteLLM mostra.**

- `POST /chat/completions` devolveu 400 às 19:42:50 e às 19:44:31, com
  `{'status': 400, 'title': 'Bad Request', 'detail': "Function id
  '948fe171-ce7a-4332-8bc0-5e14e90259f9': DEGRADED function cannot be
  invoked"}`, `Received Model Group=meu-pool` e
  `Available Model Group Fallbacks=None`.
- `GET /models` devolveu 200 duas vezes. O teste de conexão do ContextFlow
  só lista modelos; por isso "Conexão aceita".
- O roteador do LiteLLM decidiu não repetir (`should_retry_this_error`) e não
  há fallback. A configuração registra quatro entradas `meu-pool`.
- Segundo o fórum de desenvolvedores da NVIDIA, cada modelo hospedado é uma
  "função" da NVIDIA Cloud Functions com um estado; quando está DEGRADED, o
  roteador bloqueia as novas invocações com 400. Outro usuário registrou em
  19/12/2026 o mesmo function id e o mesmo modelo
  (`nvidia/nemotron-3-ultra-550b-a55b`) com o mesmo erro.

**Por que não é regressão.**

- `platform/src/motor/src/modulos/resumos/provedores.ts`, o cliente que monta
  o pedido, está idêntico à base da branch `be4f903`
  (`git diff be4f903..HEAD -- platform/src/motor/src/modulos/resumos/provedores.ts`
  é vazio). Os commits da F8 (`b5010f7..a5acd5b`) não tocaram
  `platform/src/motor/src/modulos/resumos/`.
- Reprodução com as respostas exatas do log, usando o código atual:
  `/models` 200 → "Conexão aceita pelo endpoint. Nenhum resumo foi solicitado.
  Modelos: meu-pool."; `/chat/completions` 400 → erro de domínio
  `requisicao_provedor_invalida`, "O provedor recusou o pedido. Confira
  modelo, contexto e limites de saída.", em uma única chamada;
  `/chat/completions` 200 → texto do resumo. O pedido enviado é
  `{"model":"meu-pool","messages":[{"role":"user","content":"…"}],"stream":false,"max_tokens":809600}`.
  As duas telas do proprietário são a resposta prevista a essas duas
  respostas.
- Não há teste automatizado que devolva 400 do provedor (o servidor de teste
  usa 200, 401, 429 e 503); a reprodução acima foi feita com um cliente de
  teste nesta sessão, com o roteiro em "Como reproduzir".

**Contrato com o provedor** (o que o pool precisa atender; código em
`resumos/provedores.ts` e `resumos/configuracao.ts`):

- **Geração**: `POST {baseUrl}/chat/completions`, `content-type:
  application/json`, `authorization: Bearer <chave>`, sem redirecionamento,
  tempo limite `timeoutSegundos` (90 s na configuração do proprietário). Corpo
  no provedor OpenAI compatível: `{ model, messages: [{ role: 'user', content:
  prompt }], stream: false, max_tokens: maxSaida }`; no `openai`:
  `max_completion_tokens`; no `ollama`: `POST /api/chat` com `options.num_ctx`
  e `options.num_predict`; no `anthropic`: `POST /messages` com `max_tokens`.
- **Teste de conexão**: `GET {baseUrl}/models` (`ollama`: `/api/tags`), 15 s,
  uma tentativa; não gera resumo.
- **Configuração**: `ia/config.json` na pasta de dados
  (`CONTEXTFLOW_DADOS`, ou `%APPDATA%/ContextFlow` no Windows); a chave fica
  em `ia/secrets.json`, protegida por DPAPI CurrentUser no Windows. Campos:
  `provedor`, `modelo`, `baseUrl`, `prompt`, `versaoPrompt`, `contexto` (2.048
  a 1.000.000), `maxSaida` (128 a 1.000.000), `concorrencia` (1 a 4),
  `timeoutSegundos` (1 a 300), `precoEntrada`, `precoSaida`, `estiloPadrao`.
  O endpoint precisa ser HTTPS, ou HTTP em loopback, sem credenciais nem
  parâmetros na URL.

| Resposta do provedor | O que o ContextFlow faz |
|---|---|
| 401, 403 | `auth_invalido`; sem nova tentativa |
| 429 | `rate_limit`; até 3 tentativas |
| 500 ou mais | `provedor_indisponivel`; até 3 tentativas |
| outros status (400) | `requisicao_provedor_invalida` (HTTP 422 no app); sem nova tentativa |
| rede, tempo limite | `rede_provedor`, `timeout_provedor`; até 3 tentativas |

O corpo de uma resposta não 2xx é descartado, então o `detail` do provedor
não chega à tela. Nova tentativa: até 3 chamadas, com espera
`max(retry-after, 250 ms × 2^(n−1))` (250 ms e 500 ms). Um trabalho que falha
fica "Falhou" até "Repetir" (`POST /api/trabalhos/:id/repetir`).

**Roteiro para o pool e para a investigação local** (o proprietário conduz,
com um agente na própria máquina; a Arena não executou nenhum destes passos):

1. Confirmar o provedor sem o ContextFlow: uma chamada direta à NVIDIA com o
   mesmo modelo e a mesma chave do LiteLLM. Se vier o mesmo 400, está
   confirmado que a falha é da função da NVIDIA.
2. Ler o `config.yaml` do LiteLLM: as quatro entradas `meu-pool` apontam para
   o mesmo modelo? para a mesma chave? Se todas forem a mesma função da
   NVIDIA, não há para onde desviar.
3. Fazer o pool sobreviver a uma função degradada: tirar o deployment
   degradado do pool, ou configurar fallback para outro grupo de modelos, ou
   fazer o roteador tratar esse erro como transitório e tentar outro
   deployment. O LiteLLM tratou o 400 como erro do pedido e não repetiu;
   conferir na documentação da versão instalada quais regras valem para 400.
4. Com o pool respondendo, clicar em "Repetir" no ContextFlow: o trabalho é
   enfileirado de novo e não é preciso salvar a configuração de novo.
5. Observar se aparece outro 400 depois que a função voltar: a configuração
   do proprietário envia `max_tokens: 809600` ("Saída máxima"), acima do que
   as fontes consultadas registram para o modelo (65.536 em um guia de
   terceiros; 235.929 no OpenRouter; a documentação da NVIDIA registra
   262.144 de contexto nativo, com 1M apenas mediante configuração do
   servidor). Não é a causa de agora; se o novo 400 mencionar `max_tokens`,
   reduzir esse limite.
6. Trazer para a Arena: o `config.yaml` sem a chave, a resposta da chamada
   direta e o log do LiteLLM com detalhe.

**Como reproduzir** (a partir de `platform/`, Node ≥ 22.5; arquivo temporário,
fora do Git):

```js
import { ClienteProvedor } from './src/motor/src/modulos/resumos/provedores.ts';
import { validarConfig } from './src/motor/src/modulos/resumos/configuracao.ts';
const c = validarConfig({ provedor: 'compativel', modelo: 'meu-pool', baseUrl: 'http://127.0.0.1:4000/v1', maxSaida: 809600, contexto: 1000000, timeoutSegundos: 90 });
const corpo400 = { status: 400, title: 'Bad Request', detail: "Function id '948fe171-ce7a-4332-8bc0-5e14e90259f9': DEGRADED function cannot be invoked" };
const cliente = new ClienteProvedor(async () => new Response(JSON.stringify(corpo400), { status: 400 }));
try { await cliente.completar(c, 'chave', 'prompt', AbortSignal.timeout(90000), () => {}); }
catch (e) { console.log(e.codigo, '|', e.message); }
// requisicao_provedor_invalida | O provedor recusou o pedido. Confira modelo, contexto e limites de saída.
```

**Melhorias possíveis no ContextFlow (não feitas; dependem de decisão do
proprietário):** mostrar o `detail` do provedor na falha; tratar esse 400 como
transitório, com nova tentativa; teste de conexão que faça uma geração
mínima.

**Fontes consultadas em 19/12/2026** (externas; não são documentação do
projeto):

- <https://forums.developer.nvidia.com/t/status-400-title-bad-request/375165> — estado DEGRADED de função na NVIDIA Cloud Functions.
- <https://github.com/Alishahryar1/free-claude-code/issues/2758> — mesmo function id e mesmo modelo com o mesmo erro em 19/12/2026.
- <https://docs.nvidia.com/nim/large-language-models/2.0.8/day-0/get-started-nemotron-3-ultra.html> — contexto nativo de 262.144 tokens; 1M exige configuração do servidor.
- <https://asadwebs.com/blog/nvidia-nemotron-3-ultra-setup-guide> e <https://byteexplained.com/research/ai-observatory/models/nvidia-nemotron-3-ultra-550b-a55b/> — limites de saída de terceiros (65.536; 235.929 no OpenRouter).

**Próxima ação:** o proprietário vai ajustar o pool do LiteLLM e investigar
a função da NVIDIA com um agente na própria máquina, a partir desta seção.
O aceite das quatro fatias e o da F7 continua pendente. Nenhuma mudança de
código foi feita nesta rodada.

## Entrega — F8, fatia 4: arrastar a linha inteira e o cabeçalho para reordenar colunas (19/12/2026; implementada; aceite humano pendente)

Última das quatro fatias autorizadas pelo proprietário em 19/12/2026 (problema
1). A [SPEC](specs/f8-arrastar-colunas.md) foi escrita antes de qualquer
mudança de comportamento e implementada sobre `49812df` (fatia 3). A aceitação
da F7 continua intocada; não há PR.

| Commit | Conteúdo |
|---|---|
| este | SPEC, interface, testes, validação, documentação e continuidade |

**O que mudou.**

- **Painel Visualização**: o arrasto começa em qualquer ponto da linha, exceto
  sobre a caixa de marcar e os botões de subir/descer. A alça continua; o texto
  do rótulo e as áreas vazias também arrastam.
- **Cabeçalho da tabela**: o arrasto começa em qualquer ponto do cabeçalho.
  Clique sem movimento continua ordenando; um movimento de até 6 px ainda é
  clique; acima disso é arrasto e o clique seguinte é descartado. A borda
  direita continua redimensionando e não inicia arrasto de coluna. A coluna de
  seleção não se move.
- **Durante o arrasto do cabeçalho** a nova ordem é aplicada na hora: cabeçalho,
  linhas, lista do painel e preferência ficam de acordo. Escape,
  `pointercancel` e perda da captura devolvem a ordem inicial.
- **Toque**: a linha do painel e o cabeçalho têm `touch-action: none`; o dedo
  arrasta e não rola a página por engano. A posição de soltar é reavaliada no
  `pointerup`.
- **Cenário E2E do toque** ("Arrastar por toque em tela estreita (390×844)"),
  que falhava no Chrome do proprietário (11/12), foi corrigido: a expectativa
  do teste estava errada (o toque no botão de subir de "canal" deixa
  `titulo, duracao, canal, …`), não o arrasto.
- Nada muda no motor, nas rotas, no formato da preferência gravada nem em
  `redimensionamento-colunas.js`.

**Validação** (Linux, Node v22.22.3, Chromium headless 158 fora do repositório
para as suítes E2E, dados descartáveis; 19/12/2026):

| Comando | Resultado |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npm test` | 433 testes, 433 aprovados, 0 falhas (3 execuções) |
| `npm run verificar` | exit 0 ("TUDO OK") |
| `npm run build` | exit 0 (`dist/`) |
| `npm run test:e2e:ordem-colunas` | 16/16 (12 antes; 4 cenários novos e 2 reescritos) |
| `npm run test:e2e` | 57/57 cenários |
| `npm run test:e2e:visualizacao` | 4/4 |
| `npm run test:e2e:ordenacao-titulo` | 5/5 |
| `npm run test:e2e:revisao` | 10/10 |
| `npm run test:e2e:leitura` | 12/12 |
| `npm run test:e2e:estado-leitura` | 11/11 |
| `npm run test:e2e:atualizacao-biblioteca` | 9/9 |
| `npm run test:e2e:duplicados-e-notificacoes` | 14/14 |
| `npm run test:e2e:notificacoes` | 13/13 |
| `npm run test:e2e:resultado-importacao` | 8/8 (7/8 na primeira execução; ver abaixo) |
| `npm run test:e2e:refinamentos` | 9/9 |
| `npm run test:e2e:resumos` | 9/9 |
| `npm run test:e2e:estilos` | 6/6 |
| `npm run test:e2e:estilo-padrao` | 9/9 |
| `npm run test:e2e:estilos-recuperacao` | 9/9 |
| `npm run test:e2e:filtro-situacao` | 9/9 |
| `npm run test:e2e:pos-f6` | 13 cenários, 0 falhas |
| `npm run test:e2e:miniatura` | 4/4 |
| `npm run test:e2e:capas` | 3/3 |
| `npm run test:e2e:estabilizacao` | 15/15 |
| `npm run test:e2e:selecao-resultados` | 15/15 |
| mouse real (Xvfb `:99` + XTEST) | 11/11 (ver abaixo) |

São 22 execuções de E2E (260 cenários): 259 aprovados na primeira passada. A
falha foi `resultado-importacao` 7/8, no cenário "importação que conclui antes
do primeiro ciclo da fila ainda mostra o resultado". A suíte não é tocada por
esta fatia: em 10 execuções com a fatia 4 aplicada falhou 2 vezes (7/8) e em 10
execuções na base `49812df` falhou 1 vez (7/8), sempre o mesmo cenário. É
instabilidade preexistente, não causada por esta fatia, e não foi investigada.

**Mouse real.** O critério 12 da SPEC foi cumprido: 11/11 cenários com eventos
de ponteiro do sistema (XTEST em um display virtual X, o mesmo mecanismo do
xdotool), em uma janela real do QtWebEngine 6.140.1 (Chromium 140) sobre Xvfb
`:99`. Passaram: calibração, clique real abrindo o painel, arrasto pelo texto
do rótulo, arrasto pela alça, ida e volta sem mudança, clique na caixa de
marcar e no botão de mover, arrasto pelo cabeçalho, clique que ordena (4 px
ainda é clique), borda direita que redimensiona, Escape que cancela e ausência
de exceções. O Chromium do Playwright não serviu: o binário instalado é o
"headless shell", sem X11, e com `headless: false` continuou em
`--headless=old` — a primeira tentativa falhou na calibração porque nenhuma
janela foi aberta. Só o mouse foi exercitado com entrada real; o toque continua
coberto por eventos de toque via CDP na suíte E2E. Roteiro e evidências em
`Continuidade de Projeto/Continuidade de Projeto/f8-fatia4-2026-12-19/`
(fora do Git).

**Limites e não executados.**

- Nenhum serviço real: vídeos e resumos entram direto no banco.
- Só Linux; Windows não executado. O problema foi relatado no Chrome do
  proprietário em Windows 11; a correção usa eventos de ponteiro padrão, mas
  isso não foi medido lá.
- `typecheck` não cobre o JavaScript da interface; os módulos tocados passaram
  por `node --check` e pelas suítes E2E.
- Com o painel aberto em tela pequena, a rolagem do painel começa fora das
  linhas; a rolagem horizontal da tabela começa nas linhas (consequência aceita
  do `touch-action: none`).
- Sem PR. Testes são pré-homologação; o aceite humano está pendente.

**Pendências de investigação.**

- A falha de `npm test` sem saída capturada, anotada na fatia 3, continua sem
  reprodução (mais 3 execuções 433/433 nesta fatia).
- A instabilidade de `resultado-importacao` (acima), preexistente.

**Próxima ação:** as quatro fatias do pedido de 19/12/2026 estão entregues e
enviadas ao GitHub; falta o aceite do proprietário. A verificação do sistema
inteiro de 19/12/2026 e o diagnóstico da falha de resumos estão na seção
acima. Nada mais foi autorizado.

> A seção abaixo (F8, fatia 3) passa a ser registro. A situação vigente é a
> desta seção.

## Entrega — F8, fatia 3: vídeo que já existe e notificações separadas (19/12/2026; implementada; aceite humano pendente)

Terceira das quatro fatias autorizadas pelo proprietário em 19/12/2026
(problemas 4 e 5). A
[SPEC](specs/f8-duplicado-e-notificacoes-separadas.md) foi escrita antes de
qualquer mudança de comportamento e implementada sobre `92c59f3` (fatia 2). A
aceitação da F7 continua intocada; não há PR.

| Commit | Conteúdo |
|---|---|
| `49812df` | SPEC, motor, interface, testes, validação, documentação e continuidade |

**O que mudou.**

- **Aviso antes de enfileirar** (janela Adicionar link, tipo "Vídeo"): a janela
  pergunta ao motor (`POST /api/ingestao/validar`) se o vídeo já está na
  Biblioteca. Se estiver, nada é enfileirado: aparece "Este vídeo já está na
  Biblioteca: “Título”." e o botão passa a "Adicionar mesmo assim". Um segundo
  envio enfileira; trocar a URL ou reabrir a janela zera o aviso; se a consulta
  falhar, o envio segue.
- **Aviso ao terminar** uma importação pedida pela janela, de vídeo que já
  existia: a Biblioteca mostra "“Título” já estava na Biblioteca." com a ação
  "Abrir na Biblioteca" (abre o painel de leitura do vídeo). Nenhuma linha
  duplicada.
- **Notificação** do vídeo que já existia: título "Já estava na Biblioteca" e
  descrição "O vídeo já estava na Biblioteca. Nenhum vídeo novo foi adicionado.";
  quando o vídeo foi completado agora, "Importação concluída" e "O vídeo já
  estava na Biblioteca e foi atualizado.". A ação "Abrir vídeo" continua.
- **Importações**: a linha do vídeo avulso e o formulário dizem "Já estava na
  Biblioteca" ("Já estava na Biblioteca · Atualizado" quando foi completado); o
  selo do item de playlist/lote diz "Já estava na Biblioteca"; a notificação e a
  linha do lote mostram adicionados, já existiam, atualizados e falharam (só os
  maiores que zero); a faixa de atividade mostra "N de M adicionados"; item sem
  vídeo na Biblioteca mostra "Sem vídeo" no lugar de "null".
- **Notificações separadas**: filtros Todas, Importações e Resumos no topo do
  painel, com a contagem de não lidas de cada grupo (zero não mostra número); o
  sino mostra o total e o rótulo traz a divisão por grupo; cada item tem
  etiqueta com ícone do seu tipo (Vídeo, Playlist, Lote, Resumo); "Limpar tudo"
  limpa todos os grupos; "Mostrar mais" pagina dentro do filtro ativo.
- **Motor**: `notificacoes/regras.ts` (grupos e textos coletivos),
  `repositorio.ts` (`listar({ limite, cursor, grupo })` e
  `contarNaoLidasPorGrupo()`), `servico.ts` (grupo inválido → 422;
  `naoLidasPorGrupo`), `ingestao/rotas.ts` (`/api/ingestao/validar`, com
  dependência injetada em `aplicacao.ts`) e `trabalhos/classificacao.ts`
  (`efeito`: `adicionado`, `atualizado`, `ja-existente`). Sem migração de banco.

**Validação** (Linux, Node v22.22.3, SQLite 3.51.3, Chromium headless 158 fora
do repositório, provedor de IA HTTP controlado, ingestão simulada por dublê do
yt-dlp, dados descartáveis; 19/12/2026):

| Comando | Resultado |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npm test` | 433 testes, 433 aprovados, 0 falhas, 0 ignorados (426 antes: 4 novos em unidade/notificacoes, 2 em integração/notificacoes, 1 em integração/rotas-ingestao) |
| `npm run verificar` | exit 0 ("TUDO OK") |
| `npm run build` | exit 0 (`dist/`) |
| `npm run test:e2e:duplicados-e-notificacoes` | 14/14 (nova; os treze critérios da SPEC) |
| `npm run test:e2e` | 57/57 cenários |
| `npm run test:e2e:refinamentos` | 9/9 |
| `npm run test:e2e:resumos` | 9/9 |
| `npm run test:e2e:estilos` | 6/6 |
| `npm run test:e2e:estilo-padrao` | 9/9 |
| `npm run test:e2e:estilos-recuperacao` | 9/9 |
| `npm run test:e2e:filtro-situacao` | 9/9 |
| `npm run test:e2e:ordem-colunas` | 11/12 (falha preexistente; ver abaixo) |
| `npm run test:e2e:ordenacao-titulo` | 5/5 |
| `npm run test:e2e:revisao` | 10/10 |
| `npm run test:e2e:leitura` | 12/12 |
| `npm run test:e2e:pos-f6` | 13 cenários, 0 falhas |
| `npm run test:e2e:miniatura` | 4/4 |
| `npm run test:e2e:capas` | 3/3 |
| `npm run test:e2e:visualizacao` | 4/4 |
| `npm run test:e2e:estabilizacao` | 15/15 |
| `npm run test:e2e:resultado-importacao` | 8/8 |
| `npm run test:e2e:selecao-resultados` | 15/15 |
| `npm run test:e2e:notificacoes` | 13/13 |
| `npm run test:e2e:atualizacao-biblioteca` | 9/9 (8 antes; um cenário novo) |
| `npm run test:e2e:estado-leitura` | 11/11 |

São 22 execuções de E2E (256 cenários): 255 aprovados e a mesma falha
preexistente das fatias 1 e 2, "Arrastar por toque em tela estreita (390×844)"
em `ordem-colunas` — é o assunto da fatia 4. Evidências em
`Continuidade de Projeto/f8-fatia3-2026-12-19/` (22 saídas e capturas das
suítes nova, de atualização da Biblioteca e de estado de leitura), fora do Git.

**Defeitos encontrados na validação e corrigidos** (os dois são da fatia 1;
apareceram porque a fatia 3 mudou o tempo dos ciclos da fila):

- **"Mostrar" levava ao vídeo errado.** O aviso de vídeo novo fora da área
  visível guardava a posição que o vídeo tinha quando entrou; vídeos que
  entraram depois, acima dele, a mudavam. Num lote anunciado em dois ciclos, o
  "Mostrar" rolava até o primeiro anunciado (o último da lista) e o vídeo do
  topo ficava escondido atrás do cabeçalho. Agora vale a posição de agora na
  lista carregada (`posicaoNaLista`). Cenário novo e determinístico em
  `atualizacao-biblioteca.mjs` cobre o caso.
- **Lista em branco depois de rolar com um quadro pendente.** O fim de
  `carregar` agenda um quadro de desenho com a posição congelada; uma rolagem
  que chegava antes desse quadro era ignorada, o quadro pendente desenhava a
  janela antiga e nada mais a corrigia — com a rolagem no fim, a lista parecia
  vazia. `agendar(posicao)` passou a aceitar a posição da rolagem mesmo com
  quadro pendente. A suíte `estado-leitura` falhou 2 de 4 vezes antes da
  correção (e 1 de 5 sob carga de CPU) e passou 8 de 8 sob carga depois; que
  essas falhas tenham sido causadas por este defeito é plausível, mas não foi
  provado (SPEC da fatia 3, §7.2).

**Testes existentes ajustados** (expectativas que a própria fatia mudou):
`notificacoes` (descrição da playlist com os contadores), `resultado-importacao`
(contadores, selo e "Sem vídeo"), `executar` e `atualizacao-biblioteca` (textos
dos contadores), `estabilizacao-f6b` (segundo envio "Adicionar mesmo assim"
para o vídeo que já existe), `atualizacao-biblioteca` (cenário novo dos dois
ciclos) e `estado-leitura` (espera a janela desenhada acompanhar a rolagem e a
linha chegar ao topo; imprime o estado da tela quando falha).

**Limites e não executados.**

- Nenhum serviço real: sem YouTube real, sem yt-dlp no ambiente, sem modelo de
  IA. Dublês e provedor controlado não homologam serviço real.
- Só Chromium headless em Linux; Windows não executado.
- A consulta prévia da janela Adicionar link vale para o tipo "Vídeo"; a lista
  colada (lote) não é conferida antes de enfileirar (fora do escopo).
- `typecheck` não cobre o JavaScript da interface; os módulos tocados passaram
  por `node --check` e pelas suítes E2E.
- Sem PR. Testes são pré-homologação; o aceite humano está pendente.

**Pendência de investigação.** Uma execução de `npm test` logo depois do lote
de E2E acusou 1 falha sem a saída capturada; as execuções seguintes passaram
433/433 (16 até o fim da fatia 3 e mais 3 na validação da fatia 4) e a falha
não foi reproduzida nem identificada. Não muda o resultado registrado acima;
continua aberta.

**Próxima ação:** fatia 4 (problema 1: arrastar a linha inteira e o cabeçalho
para reordenar colunas), na mesma branch e sem pausar. A fatia 4 precisa
tentar entrada de mouse real (xdotool/Xvfb ou equivalente) e dizer com clareza
se não for possível.

> A seção abaixo (F8, fatia 2) passa a ser registro. A situação vigente é a
> desta seção.

## Entrega — F8, fatia 2: estado de leitura por vídeo e coluna "Resumo em" (19/12/2026; implementada; aceite humano pendente)

Segunda das quatro fatias autorizadas pelo proprietário em 19/12/2026
(problemas 2 e 6). A
[SPEC](specs/f8-estado-de-leitura-e-resumo-em.md) foi escrita antes de qualquer
mudança de comportamento e implementada sobre `b5010f7` (registro do pedido),
sobre a fatia 1 `404343e`. A aceitação da F7 continua intocada; não há PR.

| Commit | Conteúdo |
|---|---|
| `92c59f3` | SPEC, migração 9, motor, interface, testes, validação, documentação e continuidade |

**O que mudou.**

- **Lido por vídeo, só manual.** `videos.lido_em` (migração 9; `NULL` = não
  lido). Botão de alternar ao lado do título na linha da Biblioteca e botão
  "Marcar como lido" nas ações do painel de leitura; abrir o painel não marca
  nada. Ponto discreto antes do título quando o vídeo está lido.
  `PATCH /api/biblioteca/:id/lido` com `{ "lido": true | false }` →
  `{ videoId, lido, lidoEm }` (404 para vídeo inexistente, 422 para corpo
  inválido, idempotente). Regerar o resumo, reimportar ou fixar outra versão
  não volta o vídeo para "não lido".
- **Filtro "Leitura"** no painel de filtros: Todos, Não lidos, Lidos; vira chip
  removível e conta no número do botão Filtros. Com o filtro ativo, alternar
  um vídeo que sai do conjunto recarrega a lista ancorada.
- **Coluna "Resumo em"**: data e hora (`dd/mm/aaaa hh:mm`) em que o resumo
  exibido na grade ficou pronto; `—` quando não há resumo pronto. O valor é
  **gravado** em `videos.resumo_em` por gatilhos do banco (a mesma regra que
  decide o texto de "Conteúdo do resumo": versão fixada pronta, senão a pronta
  mais recente, texto mais longo como desempate, mais as linhas legadas sem
  versão), então ordenar e filtrar leem uma coluna. A migração preenche o
  acervo existente.
- **Ordenação e filtro por período.** Ordenar por "Resumo em" põe os mais
  recentes primeiro (o inverso no segundo clique), com os sem resumo no fim nas
  duas direções; a posição de uma linha é calculada pelo motor também nesta
  ordenação. Filtro "Resumo em": Qualquer data, Hoje, Última hora, Intervalo
  (dois campos de data, dias inteiros), com limites calculados na interface no
  fuso de quem está na tela e enviados como intervalo ISO semiaberto.
- **Posição e preferência salva.** A coluna entra logo depois de "Conteúdo do
  resumo" (decisão do proprietário) e no painel Visualização (ordem, ocultar,
  redimensionar). Quem já tem ordem gravada recebe a coluna nova nesse lugar,
  sem desmontar a ordem; as demais colunas que faltarem continuam indo para o
  fim, como antes.
- **Resumo concluído com a grade ordenada por "Resumo em"** move a linha pela
  posição que o motor informa, sem recarregar a lista; com filtro de situação
  ou de período ativo, a lista é recarregada de forma ancorada.

**Validação** (Linux, Node v22.22.3, Chromium headless 158.0.8127.0 fora do
repositório, provedor de IA HTTP controlado, ingestão simulada por dublê do
yt-dlp, dados descartáveis; 19/12/2026):

| Comando | Resultado |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm test` | 426 testes, 426 aprovados, 0 falhas, 0 ignorados (412 antes; 12 novos e 2 do laço sobre `CAMPOS_ORDENACAO`) |
| `npm run build` | exit 0 (`dist/`) |
| `npm run verificar` | exit 0 ("TUDO OK") |
| `npm run test:e2e:estado-leitura` | 11/11 (nova; os onze critérios da SPEC) |
| `npm run test:e2e` | 57/57 cenários CDP |
| `npm run test:e2e:refinamentos` | 9/9 |
| `npm run test:e2e:resumos` | 9/9 |
| `npm run test:e2e:estilos` | 6/6 |
| `npm run test:e2e:estilo-padrao` | 9/9 |
| `npm run test:e2e:estilos-recuperacao` | 9/9 |
| `npm run test:e2e:filtro-situacao` | 9/9 |
| `npm run test:e2e:ordenacao-titulo` | 5/5 |
| `npm run test:e2e:revisao` | 10/10 |
| `npm run test:e2e:leitura` | 12/12 |
| `npm run test:e2e:pos-f6` | 13 cenários, 0 falhas |
| `npm run test:e2e:miniatura` | 4/4 |
| `npm run test:e2e:capas` | 3/3 |
| `npm run test:e2e:visualizacao` | 4/4 |
| `npm run test:e2e:estabilizacao` | 15/15 |
| `npm run test:e2e:resultado-importacao` | 8/8 |
| `npm run test:e2e:selecao-resultados` | 15/15 |
| `npm run test:e2e:notificacoes` | 13/13 |
| `npm run test:e2e:atualizacao-biblioteca` | 8/8 |
| `npm run test:e2e:ordem-colunas` | 11/12 (falha preexistente; ver abaixo) |

São 21 suítes E2E (241 cenários): 240 aprovados e uma falha preexistente,
"Arrastar por toque em tela estreita (390×844)" em `ordem-colunas`. Ela também
ocorre na base `e8e5b76` neste ambiente (11/12, mesmo erro) e na máquina do
proprietário; é o assunto da fatia 4.

**Defeitos encontrados na validação e corrigidos.**

- Na ordenação `resumo_em`, a posição entre vídeos sem resumo vinha um a
  menos: o desempate comparava com `=` um valor `NULL`. Passou a comparar com
  `IS`.
- `definirLido` sobrescrevia `lido_em` a cada chamada; passou a ser idempotente
  (`COALESCE(lido_em, agora)` ao marcar, `NULL` ao desmarcar).
- `Date.parse('2026-02-30')` vira 02/03; `instanteIso` confere ano, mês e dia
  antes de aceitar uma data.
- A data e hora da célula saía com vírgula em alguns ICU ("19/12/2026, 17:28");
  `dataHora()` monta `dd/mm/aaaa hh:mm` à mão.
- A primeira regra para ordem gravada punha toda coluna que faltava depois da
  antecessora padrão, mudando a regra da F6 ("o que falta volta ao fim");
  corrigida para valer só para a coluna nova. Um roteiro de depuração fora do
  repositório mostrou em seguida a coluna nova duplicada na ordem; a lista de
  "falta" passou a excluir `COLUNAS_NOVAS`.

**Testes existentes ajustados** (expectativas que a própria fatia mudou):
`biblioteca-revisao.test.ts` (ordem esperada de `resumo_em` no laço sobre
`CAMPOS_ORDENACAO`), `repositorio-sqlite.test.ts` (a leitura traz `lidoEm` e
`resumoEm`), `ordem-colunas` (ordem padrão, contagens do painel e listas
esperadas), `painel-visualizacao` (teto de altura do painel, uma linha a mais),
`revisao-biblioteca` (`resumo_em` na lista de cabeçalhos e no laço de
ordenação), `filtro-situacao` (seis seletores no painel de filtros) e
`ordenacao-titulo` (ordem do cabeçalho).

**Limites e não executados.**

- Nenhum serviço real: sem YouTube real, sem yt-dlp no ambiente, sem modelo de
  IA. Dublês e provedor controlado não homologam serviço real.
- Só Chromium headless em Linux; Windows não executado. A suíte nova não cobre
  tela estreita.
- `typecheck` não cobre o JavaScript da interface; os módulos tocados passaram
  por `node --check` e pelas suítes E2E.
- **Em janelas estreitas a coluna "Resumo em" fica fora da área visível.** Com
  as larguras padrão, a tabela tem 1.404 px de conteúdo; em 1440×1000 a área
  visível tem 1.146 px e a coluna fica à direita, alcançável pela rolagem
  horizontal da tabela (que já existia: antes desta fatia, a última coluna já
  ficava fora da tela nessa largura). Sem rolagem horizontal, tudo cabe a
  partir de cerca de 1.700 px de largura de janela. A posição da coluna foi
  decisão do proprietário; quem quiser vê-la antes pode ocultar ou reordenar
  colunas no painel Visualização.
- Sem PR. Testes são pré-homologação; o aceite humano está pendente.

**Próxima ação:** fatia 3 (problemas 4 e 5: "Já estava na Biblioteca",
contadores de playlist/lote, aviso antes de enfileirar, separação das
notificações), depois a fatia 4 (problema 1), na mesma branch e sem pausar. A
fatia 4 precisa tentar entrada de mouse real (xdotool/Xvfb ou equivalente) e
dizer com clareza se não for possível.

> A seção abaixo (F8, fatia 1) passa a ser registro. A situação vigente é a
> desta seção.

## Entrega — F8, fatia 1: a Biblioteca se atualiza por linha (19/12/2026; implementada; aceite humano pendente)

Em 19/12/2026 o proprietário autorizou a execução autônoma, em quatro fatias,
dos sete problemas que relatou: problemas 3 e 7 nesta fatia, 2 e 6 na fatia 2,
4 e 5 na fatia 3, 1 na fatia 4. Cada fatia tem SPEC escrita antes de qualquer
mudança de comportamento, implementação, testes novos, suíte completa, este
arquivo atualizado e um commit enviado à branch `arena/031ac07a-contextflow`.
A [SPEC](specs/f8-atualizacao-biblioteca-por-linha.md) desta fatia foi
implementada sobre `e8e5b76` (entrega do vídeo da F7). A aceitação da F7
continua intocada; não há PR.

| Commit | Conteúdo |
|---|---|
| `404343e` | SPEC, motor, interface, testes, validação, documentação e continuidade |

**O que mudou.**

- **Vídeo novo entra por linha.** `GET /api/biblioteca/posicao` informa, para
  cada vídeo pedido, a posição dele no conjunto filtrado e ordenado que a lista
  mostra (os mesmos filtros e ordenação da listagem) e devolve o vídeo
  completo; `posicao` é `null` quando o filtro atual o esconde. A interface
  insere a linha no lugar, sem recarregar a lista, sem mexer em filtro,
  ordenação, seleção ou posição de leitura: na área visível, com destaque de
  fundo por 2,6 s; acima da área visível, compensando a rolagem interna para o
  conteúdo ficar parado e com o aviso "N vídeos novos entraram na Biblioteca,
  fora da área visível." e a ação **"Mostrar"**; abaixo, só o aviso; escondido
  pelo filtro, o aviso que já existia com "Abrir na Biblioteca".
- **Lote aos poucos.** Cada item de playlist ou lote entra assim que termina de
  gravar, enquanto os demais continuam processando. A faixa de atividade mostra
  os números do lote ("3 de 6 importados, 1 já existia") e, quando o último
  trabalho ativo termina, fica mais 6 s com os números finais e sai.
- **Resumo concluído atualiza só a linha do vídeo**: uma leitura do vídeo e uma
  do resumo dele; as outras linhas não são recriadas e a árvore lateral não é
  relida. A lista só é recarregada (ancorada, sem "Carregando vídeos…") quando
  a ordenação é por um campo que o resumo muda, quando há filtro de situação
  ativo, ou quando um vídeo já presente sai da página carregada.
- **Leitura do resumo mais leve.** `GET /api/biblioteca/:id/resumo` só carrega
  a transcrição quando o cliente pede `?desatualizado=1`; a grade nunca pede, o
  painel de leitura continua pedindo.

**Validação** (Linux, Node v22.22.3, Chromium headless 158.0.8127.0 fora do
repositório, provedor de IA HTTP controlado, ingestão simulada por dublê do
yt-dlp, dados descartáveis; 19/12/2026):

| Comando | Resultado |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm test` | 412 testes, 412 aprovados, 0 falhas, 0 ignorados (390 antes; 22 novos) |
| `npm run build` | exit 0 (`dist/`) |
| `npm run verificar` | exit 0 ("TUDO OK") |
| `npm run test:e2e:atualizacao-biblioteca` | 8/8 (nova; os oito critérios da SPEC) |
| `npm run test:e2e` | 57/57 cenários CDP |
| `npm run test:e2e:resultado-importacao` | 8/8 |
| `npm run test:e2e:estabilizacao` | 15/15 |
| `npm run test:e2e:pos-f6` | 13 cenários, 0 falhas |
| `npm run test:e2e:notificacoes` | 13/13 |
| `npm run test:e2e:selecao-resultados` | 15/15 |
| `npm run test:e2e:ordenacao-titulo` | 5/5 |
| `npm run test:e2e:filtro-situacao` | 9/9 |
| `npm run test:e2e:revisao` | 10/10 |
| `npm run test:e2e:leitura` | 12/12 |
| `npm run test:e2e:refinamentos` | 9/9 |
| `npm run test:e2e:resumos` | 9/9 |
| `npm run test:e2e:estilos` | 6/6 |
| `npm run test:e2e:estilo-padrao` | 9/9 |
| `npm run test:e2e:estilos-recuperacao` | 9/9 |
| `npm run test:e2e:miniatura` | 4/4 |
| `npm run test:e2e:capas` | 3/3 |
| `npm run test:e2e:visualizacao` | 4/4 |
| `npm run test:e2e:ordem-colunas` | 11/12 (falha preexistente; ver abaixo) |

São 20 suítes E2E (230 cenários): 229 aprovados e uma falha preexistente,
"Arrastar por toque em tela estreita (390×844)" em `ordem-colunas`. Ela
também ocorre na base `e8e5b76` neste ambiente (11/12, mesmo erro) e na
máquina do proprietário; é o assunto da fatia 4.

**Medição antes/depois** (1.200 vídeos, dublês, build de produção; nenhuma
tarefa longa em nenhuma fase; "opções" são as leituras de canais, playlists,
situações, coleções e meses):

| Fase | Pedidos à API | Lista | Opções | "Carregando vídeos…" |
|---|---|---|---|---|
| Lote de 6, lista no topo | 48 → 28 | 11 (131 ms) → 1 (2 ms) | 21 (751 ms) → 8 (23 ms) | 4× → 0 |
| 5 resumos manuais | 73 → 28 | 10 (214 ms) → 0 | 40 (1.634 ms) → 0 | 5× → 0 |
| Lote de 3, lista a 2.720 px | 37 → 26 | 7 (93 ms) → 1 (2 ms) | 17 (395 ms) → 8 (28 ms) | 3× → 0 |

Com a lista no meio, o primeiro vídeo visível continua o mesmo e na mesma
posição em pixels (rolagem interna 2.720 → 3.128) e o aviso oferece "Mostrar".

**Defeitos encontrados na validação e corrigidos.**

- "Mostrar" podia chegar à linha sem destaque quando já havia um quadro
  agendado: a janela era desenhada na posição antiga e a linha de destino não
  estava na tela. `irParaVideo` cancela o quadro pendente e desenha em torno da
  posição nova; o destaque passou a ser lembrado por id, para que uma linha
  recriada nos 2,6 s seguintes continue destacada.
- A faixa de atividade não saía quando a fila ficava vazia: o polling de
  trabalhos para e ninguém mais a redesenhava. A faixa ganhou um temporizador
  próprio para a permanência de 6 s.

**Testes existentes ajustados** (expectativas que a própria fatia mudou):
`resultado-importacao` passou a esperar "1 de 3 importados" na faixa, e
`leitura-grade` passou a interceptar também a URL do painel de leitura, que
agora leva `?desatualizado=1`.

**Limites e não executados.**

- Nenhum serviço real: sem YouTube real, sem yt-dlp no ambiente, sem modelo de
  IA. Dublês e provedor controlado não homologam serviço real.
- Só Chromium headless em Linux; Windows não executado. A suíte nova não cobre
  tela estreita.
- `typecheck` não cobre o JavaScript da interface; os módulos tocados passaram
  por `node --check` e pelas suítes E2E.
- A medição mostra este ambiente, não a máquina do proprietário.
- Sem PR. Testes e medição são pré-homologação; o aceite humano está pendente.
- Fora do escopo desta fatia e **não** alterados: o texto "null" em item de
  playlist/lote sem vídeo na Biblioteca (fatia 3) e o rodapé "1 vídeos
  carregados" com um único resultado.

**Próxima ação:** fatia 2 (estado por vídeo: problemas 2 e 6), depois as
fatias 3 e 4, na mesma branch e sem pausar. A fatia 4 precisa tentar entrada
de mouse real (xdotool/Xvfb ou equivalente) e dizer com clareza se não for
possível.

> A seção abaixo (F7) passa a ser registro. A situação vigente é a desta
> seção.

## Entrega — F7 do pedido: "Selecionar todos os resultados", subtítulo, notificações persistentes e modularização (18/12/2026; implementada; aceite humano pendente)

Em 18/12/2026, sobre a entrega dos ajustes da revisão F6 (`6ce8dcb`), o
proprietário pediu quatro itens sem perder o que estava entregue: (1) "Selecionar
todos os resultados" sobre o conjunto inteiro da consulta; (2) remoção do
subtítulo da Biblioteca; (3) notificações persistentes com sino logo após a
busca; (4) organização modular. A
[SPEC](specs/f7-selecao-resultados-notificacoes.md) foi escrita antes de
qualquer mudança de comportamento e implementada na branch
`arena/031ac07a-contextflow`, enviada ao GitHub; não há PR. O rótulo "F7" deste
pedido **não** é a "F7 — Leitura avançada" do plano mestre, que continua não
iniciada. F8 e sincronização entre dispositivos continuam fora do escopo.

| Commit | Conteúdo |
|---|---|
| `3bfbc90` | SPEC |
| `2beb8bf` | item 2: remoção do subtítulo |
| `3120426` | item 1: "Selecionar todos os resultados" (motor, interface, testes) |
| `d80d151` | item 3 no motor: migração 8, regras, repositório, serviço e rotas |
| `34fd0d7` | alinhamento de testes de notificações e da Biblioteca |
| `9e66b0d` | item 3 na interface e item 4: sino, painel, preferência e módulos |
| `c892de3` | testes: remoção assíncrona em `notificacoes`; cabeçalho sem subtítulo |
| `cdb4a8f` | documentação: contratos e arquitetura da interface |
| `1463204` | teste: `revisao-biblioteca` espera a lista nova depois de remover o vídeo |
| `164629b` | documentação: entrada, plano, handoff e README |
| `e8e5b76` | validação completa, vídeo, registro da entrega e continuidade |

**Item 1 — "Selecionar todos os resultados".** A caixa do cabeçalho passou a
selecionar o conjunto inteiro da consulta atual, não as linhas desenhadas. O
motor ganhou `GET /api/biblioteca/ids`, que devolve `{ ids, total }` para os
mesmos filtros da listagem (busca, filtros e recorte da barra lateral), sem
ordenação, cursor nem limite, e responde 422 a filtro inválido. A seleção não
carrega linhas, miniaturas nem resumos; contador e caixa mostram marcado,
desmarcado e indeterminado; trocar o filtro mantém os IDs já selecionados e não
seleciona resultados novos; as ações em lote recebem os IDs reais, em blocos
quando passam do teto de uma requisição; a busca mostra progresso e, em falha,
a seleção não muda e o motivo aparece; uma resposta de consulta que mudou
durante a busca é descartada. "Limpar" continua limpando a seleção.

**Item 2 — Subtítulo.** O texto "Seus vídeos, transcrições e resumos organizados
em um só lugar." saiu do cabeçalho da Biblioteca. O cabeçalho ficou sem vão
entre o título e as ações, conferido em navegador real (título e ações com a
mesma altura, título centralizado).

**Item 3 — Notificações persistentes.** O sino fica logo após a busca, antes
dos demais controles, com contador de não lidas. O painel lista as
notificações com descrição, data/hora, identificação e marca de não lida;
clicar marca como lida e abre o destino sem excluir; "Ver trabalho" abre
Importações com a linha destacada. A preferência "Manter após abrir" (padrão)
ou "Remover após abrir" fica em `localStorage`; a remoção só acontece depois
que a navegação termina com sucesso, e falha de navegação não exclui. Vídeo
removido: a notificação explica a indisponibilidade e mantém o restante.
Excluir uma notificação e "Limpar tudo" não apagam vídeos, resumos, coleções
nem histórico. No motor, a migração 8 cria a tabela `notificacoes` (chave
única, sem chaves estrangeiras; nenhuma notificação guarda chave, comando,
transcrição ou resumo); a notificação é criada na mesma transação da transição
terminal do trabalho, uma por trabalho raiz ou por grupo de resumos; playlist e
lote geram uma notificação com as contagens e os itens não geram. A API é
`GET /api/notificacoes`, `POST /api/notificacoes/:id/ler`,
`DELETE /api/notificacoes/:id` e `DELETE /api/notificacoes`. A interface
sincroniza após carregar a Biblioteca, ao abrir, a cada 15 s enquanto a aba
está visível e ao voltar para a aba.

**Item 4 — Modularização.** Persistência e regras
(`notificacoes-armazenamento.js`), apresentação do painel
(`notificacoes-painel.js`) e integração com eventos
(`notificacoes-eventos.js`) ficaram em módulos separados; `painel-leitura.js`
e `entradas-biblioteca.js` passaram a devolver um booleano que diz se a
navegação terminou bem; `aplicacao.js` só coordena.

**Validação** (Linux, Node v22.22.3, Chromium headless 141 fora do repositório,
provedor HTTP controlado, ingestão simulada por dublê do yt-dlp, dados
descartáveis; 18/12/2026, 19:48–19:55 UTC, sobre `164629b`, árvore limpa):

| Comando | Resultado |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm test` | 390 testes, 390 aprovados, 0 falhas, 0 ignorados |
| `npm run build` | exit 0 (`dist/`) |
| `npm run verificar` | exit 0 ("TUDO OK") |
| `npm run test:e2e:selecao-resultados` | 15/15 (nova) |
| `npm run test:e2e:notificacoes` | 13/13 (nova) |
| `npm run test:e2e:revisao` | 10/10 |
| `npm run test:e2e` | 57/57 cenários CDP |
| `npm run test:e2e:ordem-colunas` | 12/12 |
| `npm run test:e2e:ordenacao-titulo` | 5/5 |
| `npm run test:e2e:filtro-situacao` | 9/9 |
| `npm run test:e2e:leitura` | 12/12 |
| `npm run test:e2e:resultado-importacao` | 8/8 |
| `npm run test:e2e:estilos-recuperacao` | 9/9 |
| `npm run test:e2e:resumos` | 9/9 |
| `npm run test:e2e:estabilizacao` | 15/15 |
| `npm run test:e2e:pos-f6` | 13 cenários, 0 falhas |
| `npm run test:e2e:estilo-padrao` | 9/9 |
| `npm run test:e2e:refinamentos` | 9/9 |
| `npm run test:e2e:estilos` | 6/6 |
| `npm run test:e2e:miniatura` | 4/4 |
| `npm run test:e2e:capas` | 3/3 |
| `npm run test:e2e:visualizacao` | 4/4 |

São 19 suítes E2E (222 cenários), todas aprovadas; as duas suítes novas
conferem que não houve exceção de JavaScript na página. A validação completa foi
executada duas vezes seguidas sobre `164629b` (19:48–19:55 e 19:55–20:02 UTC),
com os mesmos resultados; na segunda, a única alteração local era a edição de
`platform/README.md` em andamento. Cada critério C1–C18 tem prova automática; o mapa
está na SPEC (§9.3).

**Falhas encontradas e corrigidas.**

- Produto: o painel de notificações perdia o foco ao marcar uma notificação
  como lida (a lista era refeita e o foco ia para o `body`). Corrigido em
  `9e66b0d`, com prova na suíte `notificacoes`.
- Validação #1 (`9e66b0d`): `notificacoes` 7/13. O teste lia o total antes de a
  interface excluir a notificação; não era defeito do produto (prova isolada:
  0/25 leituras adiantadas em três baterias). Corrigido no teste em `c892de3`;
  8/8 execuções depois.
- Validação #2 (`cdb4a8f`): `revisao-biblioteca` 9/10. O teste lia a linha antes
  de a lista nova chegar depois de remover o vídeo; o motor já respondia sem o
  vídeo. Corrigido no teste em `1463204`; 6/6 execuções depois.

**Limites e não executados.**

- Nenhum serviço real: sem YouTube real, sem yt-dlp no ambiente, sem modelo de
  IA. Dublês e provedor controlado não homologam serviço real.
- Só Chromium headless 141 em Linux. Windows não executado. Tela estreita
  testada por viewport (390×844) no mesmo navegador, não em dispositivo.
- `typecheck` não cobre o JavaScript da interface; os módulos tocados passaram
  por `node --check` e pelas suítes E2E.
- Sem PR. Testes e vídeo são pré-homologação; o aceite humano está pendente.
- Fora dos quatro itens, dois comportamentos anteriores a esta entrega foram
  observados e **não** alterados: (a) em Importações, o item de playlist/lote
  sem vídeo na Biblioteca (o caso observado é um item que falhou) mostra o
  texto "null" ao lado do selo — causa e correção proposta na SPEC (§9.8); (b)
  o rodapé da Biblioteca diz "1 vídeos carregados" quando há um único
  resultado.

**Evidências (fora do Git):** `Continuidade de Projeto/prehomologacao-f7-2026-12-18/`
— `prehomologacao-contextflow-f7-2026-12-18.mp4` (13 capítulos, 5:22, sha256
`0b503461…b08601c0`), `indice-capitulos.txt`, `conferencia.json`,
`conferencia-folha.jpg`, `conferencia-quadros/` e `gravacao/` (placar, revisão,
roteiro de gravação e montagem). A pasta de trabalho, com os clipes de cada
capítulo, é `/home/user/pre-homologacao-contextflow-2026-12-18/`. O primeiro
MP4 (5:59, sha256 `f27f852e…bde20e40`) e as pastas `validacao-final-*`,
`repeticoes/` e `observacoes/` se perderam com a recriação do ambiente em
18/12/2026 e não foram regenerados; o vídeo foi regravado no mesmo dia sobre
`b80743c` (mesmo código da F7) e os resultados da validação continuam
registrados na SPEC da F7 (§9).

**Próxima ação:** aceite do proprietário sobre a branch
`arena/031ac07a-contextflow`; decidir sobre PR; decidir sobre o texto "null"
descrito na SPEC (§9.8).

> As seções abaixo registram cada entrega na sua data. Na época dos ajustes da
> revisão F6 a branch não estava enviada ao GitHub e F7/F8 não tinham sido
> iniciadas; a situação vigente é a da seção acima.

## Entrega — Ajustes da revisão F6: ordem das colunas, ordenação por título e filtro "Situação do resumo" (18/12/2026; implementada; aceite humano pendente)

Em 18/12/2026, sobre a entrega da F6 (`1dff9fe`), o proprietário pediu três
ajustes sem perder o que estava entregue: (1) ordem das colunas no painel
Visualização; (2) ordenação por título no cabeçalho "Vídeo"; (3) filtro
"Situação do resumo" no lugar do filtro "Resumo". A
[SPEC](specs/f6-ajustes-ordem-ordenacao-situacao.md) foi escrita antes de
qualquer mudança de comportamento e implementada na branch
`arena/031ac07a-contextflow`. F7, F8, sincronização entre dispositivos e vídeo
de pré-homologação continuam fora do escopo. A branch **não foi enviada ao
GitHub**: não há PR.

| Commit | Conteúdo |
|---|---|
| `1ec532c` | SPEC dos três ajustes |
| `e9985d1` | fatia 1: ordem das colunas — o cartão sai da frente do painel; duas provas novas |
| `54fe00f` | fatia 2: ordenação por título — o cabeçalho inteiro ordena; suíte nova |
| `7d4d9b8` | fatia 3: filtro "Situação do resumo" no lugar do filtro "Resumo" |
| este | fatia 4: validação completa, documentação, continuidade e relatório |

**Item 1 — ordem das colunas.** A entrega da F6 já trazia arraste e botões
"mover para cima/baixo", coluna de seleção fixa, persistência na navegação, no
recarregamento e ao reabrir o painel, ocultar/mostrar preservando posição e
largura e "Restaurar ordem padrão" restaurando só a ordem; tudo isso foi
reconferido, sem alteração. O defeito encontrado: com um trabalho ativo, o
cartão de acompanhamento flutuava por cima do painel Visualização e, em
390×844, cobria controles do painel (25 a 27 dos 44 controles, conforme a
execução). Correção: enquanto `#painel-filtros` ou `#painel-colunas` está
aberto, o cartão é oculto por CSS (`:has()`, seletor já usado no arquivo) e
volta ao mesmo estado quando o painel fecha. Sem estado novo e sem mudança no
módulo do cartão. `ordem-colunas` passou de 10 para 12 cenários: preservação de
seleção, posição da lista, virtualização, leitura e modos; e cartão com
trabalho ativo em 1440×1000 e 390×844.

**Item 2 — ordenação por título.** O motor já ordenava por título o conjunto
filtrado inteiro antes de paginar e o cabeçalho já alternava A–Z/Z–A com seta e
`aria-sort` corretos. O defeito, reproduzido em Chromium real: só os cerca de
50 px da palavra "Vídeo" respondiam ao clique — o resto da célula mostrava
cursor de clique e não fazia nada — e havia uma faixa morta de 6 px ao lado da
divisória de redimensionamento. Correção (CSS): o botão de ordenação de cada
cabeçalho ocupa a célula até onde começa a divisória; a divisória continua
redimensionando e não ordena. O motor não mudou. Suíte nova
`test:e2e:ordenacao-titulo` (5 cenários): qualquer ponto da célula ordena
(mouse, Enter, Espaço e toque); clique na divisória não ordena; seta e
`aria-sort` nas duas direções; ordem conferida de 20 em 20 linhas contra a
ordem completa da API com o filtro de canal (520 resultados, mais de uma
página); seleção e filtros preservados; independência entre ordenar, mover
coluna e redimensionar, com recarregamento; 390×844 sem sobreposição nem
rolagem horizontal.

**Item 3 — filtro "Situação do resumo".** O seletor "Resumo" (Com resumo / Sem
resumo) saiu do painel e a interface deixou de enviar `temResumo`; a API
continua aceitando o parâmetro. O filtro oferece "Todos" mais as situações que
a coluna usa — Pronto, Gerando, Falhou, Sem resumo — pelo catálogo do motor, o
mesmo do selo e da ordenação. "Todos" é o estado sem situação marcada: fica
marcado exatamente quando nenhuma situação está, marcá-lo desmarca as
situações, marcar uma situação o desmarca, desmarcar a última devolve "Todos";
sem situação marcada, a consulta não leva `situacoes`. O chip passou a dizer
"Situação do resumo: …"; "Estado" (do vídeo) continua um filtro separado.
Contador, chips e "Limpar filtros" seguem o conjunto marcado; a seleção é
preservada. Sem catálogo (motor anterior ou falha), as situações somem,
"Todos" permanece, o motivo fica visível e há "Tentar de novo".

**Validação** (Linux, Node v22.22.3, Chromium headless 141 fora do repositório,
provedor HTTP controlado, ingestão simulada por dublê do yt-dlp, dados
descartáveis; 18/12/2026, sobre a árvore final):

| Comando | Resultado |
|---|---|
| `npm run typecheck` | aprovado |
| `npm test` | 351 testes, 351 aprovados, 0 falhas, 0 ignorados |
| `npm run build` | concluído (`dist/`) |
| `npm run verificar` | "TUDO OK" |
| `npm run test:e2e` | 57/57 cenários CDP |
| `npm run test:e2e:ordem-colunas` | 12/12 |
| `npm run test:e2e:ordenacao-titulo` | 5/5 (novo) |
| `npm run test:e2e:filtro-situacao` | 9/9 |
| `npm run test:e2e:revisao` | 10/10 |
| `npm run test:e2e:leitura` | 12/12 (8 execuções seguidas) |
| `npm run test:e2e:resultado-importacao` | 8/8 |
| `npm run test:e2e:estilos-recuperacao` | 9/9 |
| `npm run test:e2e:resumos` | 9/9 |
| `npm run test:e2e:estabilizacao` | 15/15 |
| `npm run test:e2e:pos-f6` | 13 cenários, 0 falhas |
| `npm run test:e2e:estilo-padrao` | 9/9 |
| `npm run test:e2e:refinamentos` | 9/9 |
| `npm run test:e2e:estilos` | 6/6 |
| `npm run test:e2e:miniatura` | 4/4 |
| `npm run test:e2e:capas` | 3/3 |
| `npm run test:e2e:visualizacao` | 4/4 |

São 16 suítes E2E (137 cenários) e a suíte CDP (57 cenários), todas aprovadas,
sem exceção de JavaScript na página.

**Limites e não executados.**

- Nenhum serviço real: sem YouTube real, sem yt-dlp no ambiente, sem modelo de
  IA. Dublês e provedor controlado não homologam serviço real.
- Só Chromium headless 141 em Linux. Windows não executado. Tela estreita
  testada por viewport (390×844) no mesmo navegador, não em dispositivo.
- `typecheck` não cobre o JavaScript da interface (o `tsconfig` exclui a
  interface); os módulos tocados passaram por `node --check` e pelas suítes E2E.
- Branch local, sem PR. Aceite humano pendente. O vídeo de pré-homologação não
  foi produzido: depende de autorização.
- Fora dos três itens, dois comportamentos anteriores a esta entrega foram
  observados e **não** alterados: (a) o virtualizador congela a posição no
  primeiro evento que agenda o redesenho — se um redesenho já agendado é
  ultrapassado pelo último scroll do mesmo quadro, a janela fica na posição
  anterior até o próximo evento de scroll; (b) a linha da grade fica 1 px mais
  alta por um quadro quando a miniatura é refeita. Os testes novos medem o
  estado assentado. `leitura-grade.mjs` foi ajustado por isso: a medição da
  altura passou a esperar a linha assentar e a procurar a linha a cada quadro
  (a referência antiga ficava solta quando uma nova consulta refazia as
  linhas).

**Evidências (fora do Git):** `Continuidade de Projeto/revisao-f6-ajustes-2026-12-18/`
— `capturas/` (113 arquivos, incluindo `ordem-colunas-06-cartao-390.png`,
`ordenacao-titulo-01-asc.png` e `filtro-situacao-02-multipla.png`),
`typecheck.log`, `npm-test.log`, `build.log`, `verificar.log`,
`validacao-resumo.txt`, `e2e-resumo.txt`, `e2e-<suíte>.log` e
`relatorio-entrega.md`.

**Próxima ação:** aceite do proprietário sobre a branch
`arena/031ac07a-contextflow`; decidir sobre envio ao GitHub e PR; autorizar ou
não o vídeo de pré-homologação. F7 e F8 não foram iniciadas e exigem SPEC
própria.

## Entrega — SPEC F6: estilos, filtros, colunas, resultado de playlist/lote e appearance progressiva (18/12/2026; implementada; aceite humano pendente)

Em 18/12/2026, o proprietário pediu a regressão das opções de estilo
(prioridade 0) e cinco itens: filtro de situação do resumo, ordem das colunas,
resultado de playlist/lote, appearance progressiva e organização modular. A
[SPEC](specs/f6-regressao-estilos-filtros-colunas-importacoes.md) foi escrita
antes de qualquer mudança de comportamento e implementada na branch
`arena/031ac07a-contextflow`, sobre `be4f903` (`contextflow_node`, PR #3). F7,
F8 e sincronização continuam fora do escopo. A branch **não foi enviada ao
GitHub**: não há PR.

| Commit | Conteúdo |
|---|---|
| `1dff9fe` | SPEC e fatias 1 a 6: prioridade 0, filtro de situação, ordem de colunas, resultado de playlist/lote, appearance progressiva, corridas da interface, organização modular, validação, documentação e continuidade |

Registro corrigido em 18/12/2026: o ambiente foi recriado no meio do trabalho.
Neste clone os commits individuais (`1a9ee48`, `1171e4e`, `bcf9780`,
`a0449d7`) e os logs de E2E da primeira sessão não existem; as mudanças
estavam preservadas na árvore de trabalho e foram regravadas em `1dff9fe`,
revalidadas sem navegador (typecheck, `npm test`, build e fumaça). A validação
em navegador real é a da árvore completa.

**Prioridade 0 — as opções de estilo não podem desaparecer.** Duas causas,
ambas reproduzidas em Chromium real: (1) a interface é lida do disco a cada
requisição e o motor é o processo em memória — um motor iniciado antes de
16/12 não devolve `estiloPadrao`; (2) a leitura da configuração salva valida o
arquivo com as regras de hoje e recusa um arquivo aceito pela regra anterior, o
que derrubava catálogo, lista de provedores e o próprio salvamento. Correção:
`garantirEstilos()` distingue catálogo indisponível (erro recuperável com
"Tentar de novo"; nada é gerado) de preferência indisponível (as nove opções
continuam visíveis, nenhuma marcada como padrão, com aviso e "Tentar de novo";
a ação que depende do padrão global fica bloqueada até escolha explícita); o
motor injeta `<meta name="contextflow-contrato">` no HTML servido e
`GET /api/resumos/estilos` devolve `contratoEstilos`, e a interface mostra uma
faixa pedindo reinício quando os contratos diferem; `GET
/api/resumos/configuracao` nunca falha por configuração salva inválida
(`configuracaoInvalida` com motivo e `estiloPadrao` resolvido pela regra
tolerante). Suíte nova `test:e2e:estilos-recuperacao` (9/9) e
`estilos-recuperacao.test.ts`.

**Item 1 — filtro de situação do resumo.** `GET /api/biblioteca` aceita
`situacoes` (ids separados por vírgula); o catálogo vem de `GET
/api/biblioteca/situacoes-resumo`; cada vídeo traz `situacaoResumo` e
`situacaoResumoId`, e a grade exibe esse valor. A regra é única:
`sqlSituacaoResumo` (SQLite) e seu espelho `rotuloSituacaoResumo` (memória)
decidem o rótulo, e filtro e ordenação usam a mesma expressão. Combina com os
demais filtros, vale para o conjunto inteiro antes da paginação, atualiza
contador e chips e preserva a seleção. Suíte nova `test:e2e:filtro-situacao`
(9/9) e `filtro-situacao.test.ts`.

**Item 2 — ordem das colunas.** No painel Visualização, cada coluna tem alça
de arraste e botões "mover para cima/baixo" (teclado e toque); a coluna de
seleção fica fixa e todas as demais são reordenáveis. A ordem persiste na
navegação, no recarregamento e ao reabrir o painel
(`contextflow.biblioteca.visual.ordemColunas`); ocultar uma coluna preserva
posição e largura, e "Restaurar ordem padrão" restaura só a ordem. Sem arraste
de cabeçalho. Suíte nova `test:e2e:ordem-colunas` (10/10).

**Item 3 — resultado de playlist e lote.** Cada item é classificado pelo
resultado real (`classificarTrabalho`): `na-fila`, `executando`, `adicionado`,
`ja-existente`, `atualizado`, `sem-legenda`, `falhou`, `cancelado`. Vídeo já
existente nunca é falha; vídeo gravado sem legenda é `sem-legenda`, com motivo
e "Repetir". `contadores` tem as oito categorias e `total` é a soma delas;
`concluidos` é "itens com vídeo na Biblioteca". Enquanto a playlist está sendo
lida, `descoberto` é falso e a interface mostra "Lendo playlist · N itens
encontrados", sem percentual. O resumo automático tem resultado próprio
(`resumoAutomatico`) e nunca transforma importação bem-sucedida em falha.
`GET /api/trabalhos/:id/itens` aceita `resultado` e `ordem=finalizados` (valores
inválidos: 422). Suíte nova `test:e2e:resultado-importacao` (8/8, desktop e
tela estreita), `resultado-importacao.test.ts` (10) e `classificacao.test.ts` (8).

**Item 4 — appearance progressiva.** Cada vídeo entra na Biblioteca assim que
sua gravação termina; a lista é recarregada ancorada no primeiro item visível,
sem mexer em filtro, ordenação, seleção ou posição. Vídeo sem transcrição
aparece com estado parcial e motivo (`Video.transcricao` na consulta). Se o
filtro atual esconde o vídeo novo, a interface avisa e oferece "Abrir na
Biblioteca" sem limpar filtros (`GET /api/biblioteca?videoId=`, combinado aos
demais filtros). Mesma suíte do item 3.

**Item 5 — organização modular.** Só extração, sem mudança de regra: no motor,
`trabalhos/processar-importacao.ts`, `trabalhos/rotas.ts` e
`ingestao/rotas.ts` (`aplicacao.ts` de 684 para 547 linhas); na interface,
`importacao-ui.js`, `entradas-biblioteca.js`, `linhas-provisorias.js` e
`faixa-atividade.js` (`aplicacao.js` de 1268 para 877 linhas). Sem segunda
fila nem catálogo paralelo.

**Corridas da interface (em `1dff9fe`), fora do escopo da SPEC.** (1) Repetir um
trabalho pelo cartão de acompanhamento com um ciclo da fila em andamento: a
leitura que chegava era a de antes do clique, o acompanhamento parava e a
conclusão passava despercebida (prévia do resumo desatualizada até recarregar).
(2) Trabalho que termina antes de o primeiro ciclo da fila o ver em andamento
(importação instantânea, vídeo já existente): a conclusão não era reconciliada
e o resultado ficava em "Adicionado à fila". As duas têm cenário de E2E que
falha sem a correção.

**Validação** (Linux, Node v22.22.3, Chromium headless 141 fora do repositório,
provedor HTTP controlado, ingestão simulada por dublê do yt-dlp, dados
descartáveis; 18/12/2026, sobre a árvore final):

| Comando | Resultado |
|---|---|
| `npm run typecheck` | aprovado |
| `npm test` | 351 testes, 351 aprovados, 0 falhas, 0 ignorados |
| `npm run build` | concluído (`dist/`) |
| `npm run verificar` | 9/9, "TUDO OK" |
| `npm run test:e2e` | 57/57 cenários CDP |
| `npm run test:e2e:resultado-importacao` | 8/8 (novo) |
| `npm run test:e2e:estilos-recuperacao` | 9/9 (novo) |
| `npm run test:e2e:filtro-situacao` | 9/9 (novo) |
| `npm run test:e2e:ordem-colunas` | 10/10 (novo) |
| `npm run test:e2e:resumos` | 9/9 |
| `npm run test:e2e:estabilizacao` | 15/15 |
| `npm run test:e2e:revisao` | 10/10 |
| `npm run test:e2e:leitura` | 12/12 |
| `npm run test:e2e:pos-f6` | 13 cenários, 0 falhas |
| `npm run test:e2e:estilo-padrao` | 9/9 |
| `npm run test:e2e:refinamentos` | 9/9 |
| `npm run test:e2e:estilos` | 6/6 |
| `npm run test:e2e:miniatura` | 4/4 |
| `npm run test:e2e:capas` | 3/3 |
| `npm run test:e2e:visualizacao` | 4/4 |

São 16 suítes E2E e 187 cenários, todos aprovados, sem exceção de JavaScript
na página.

**Limites e não executados.**

- Nenhum serviço real: sem YouTube real, sem yt-dlp no ambiente, sem modelo de
  IA. Dublês e provedor controlado não homologam serviço real.
- Só Chromium headless 141 em Linux. Windows não executado. Tela estreita
  testada por viewport (390×844) no mesmo navegador, não em dispositivo.
- `typecheck` não cobre o JavaScript da interface (o `tsconfig` exclui a
  interface); os módulos novos passaram por `node --check` e pelas suítes E2E.
- Carga paralela não repetida depois da correção das corridas: antes dela, com
  duas suítes `test:e2e:resumos` em paralelo em dois núcleos, 1 de 12
  execuções falhou por tempo. Nas execuções sequenciais seguintes, 9/9.
- Branch local, sem PR. Aceite humano pendente. O vídeo de pré-homologação
  (item 8 do pedido) não foi produzido: depende de autorização.

**Evidências (fora do Git):** a pasta `Continuidade de Projeto/revisao-f6-2026-12-18/`
**não existe neste ambiente** (perdida na recriação; ver o registro corrigido
acima). A validação da F6 foi repetida em 18/12/2026 sobre `1dff9fe`, antes dos
ajustes: typecheck, 351 testes, build, fumaça, `ordem-colunas` 10/10 e
`filtro-situacao` 9/9; depois deles, as 16 suítes e a suíte CDP passam de novo
(evidências em `revisao-f6-ajustes-2026-12-18/`).

**Próxima ação:** aceite do proprietário sobre a branch
`arena/031ac07a-contextflow`; decidir sobre envio ao GitHub e PR; autorizar ou
não o vídeo de pré-homologação. F7 e F8 não foram iniciadas e exigem SPEC
própria.

## Entrega anterior — revisão da Biblioteca e de Importações (17/12/2026; aceite humano pendente)

Em 17/12/2026, o proprietário pediu cinco correções pontuais sobre a entrega de
16/12/2026 (base `e4dd546`, já integrada em `contextflow_node` pelo PR #2). A
[SPEC](specs/f6-revisao-biblioteca-importacoes.md) foi implementada na branch
`arena/db2acea9-contextflow`: `1e6bd10` (SPEC), `6c99999` (motor), `a516f77`
(proteção do estilo padrão), `1d285f3` (interface), `81447a9` (testes) e
`3468453` (documentação). A branch foi enviada ao GitHub e integrada em
`contextflow_node` pelo PR #3. F7, F8 e sincronização continuam fora do escopo.

**Item 1 — estilo padrão não era salvo na prévia ao vivo.** Com processo limpo
sobre `e4dd546`, salvar Tópicos, recarregar e clicar em **Gerar resumo** usa
`bullets` nos três pontos (salvo, exibido, enviado). Na prévia ao vivo a
gravação era recusada ("Provedor de resumos inválido.") e o fluxo seguia em
Personalizado sem avisar. Causa confirmada: o motor da prévia tinha sido
iniciado em 14/12, antes da entrega, e seguia em memória com o código anterior
(`GET /api/resumos/configuracao` sem `estiloPadrao`, `POST` sem
`somenteEstilo`), enquanto a interface, servida do disco, já era a nova. Depois
de reiniciar a instância — mesma pasta de dados, mesmo proxy, mesmo provedor de
demonstração — a mesma gravação é aceita e persistida. Correção (`a516f77`):
sem `estiloPadrao` na leitura, a interface mostra erro recuperável que pede o
reinício do aplicativo e bloqueia a ação dependente; só a leitura mais recente
de catálogo e preferência escreve no cache; salvar só aceita estilo que existe
no catálogo.

**Item 2 — filtro de resumo** (`6c99999`, `1d285f3`). A caixa "Com resumo" virou
seletor: Todos, Com resumo, Sem resumo. "Sem resumo" é todo vídeo sem versão
pronta em nenhum estilo e sem linha legada pronta; pendente, em geração e com
falha contam como sem resumo. O filtro vale para o conjunto inteiro (total antes
da paginação) e combina com os demais.

**Item 3 — Limpar filtros** (`1d285f3`). O botão fica ao lado de "Filtros" e
aparece com qualquer filtro ativo: painel, recorte da barra lateral com o
painel fechado, ou busca preenchida. O clique limpa filtros, recorte e busca,
devolve a lista completa e mantém a seleção de vídeos.

**Item 4 — ordenação** (`6c99999`, `1d285f3`). Os sete cabeçalhos de dados
ordenam (Vídeo, Canal, Duração, Adicionado, Estado, Conteúdo do resumo e
Situação do resumo); a coluna de seleção continua só selecionando. A direção
aparece em um triângulo desenhado por CSS e em `aria-sort`. A ordenação vale
para todos os resultados filtrados antes da paginação (cursor sobre o valor
ordenado, desempate por data e ID). "Conteúdo do resumo" ordena pelo texto
visível da versão exibida (fixada, senão a pronta mais recente, senão a
legada), com células vazias no fim nas duas direções; "Situação do resumo"
ordena pelo rótulo exibido (Pronto, Gerando, Falhou, Sem resumo).

**Item 5 — Abrir na Biblioteca** (`6c99999`, `1d285f3`). Em Importações, a ação
entra nas ações do vídeo individual e de cada item de playlist ou lote que já
está na Biblioteca, com ou sem resumo. O motor informa `videoIdBiblioteca` em
`GET /api/trabalhos/:id` e em `/itens`; a interface abre o painel por esse ID,
sem limpar filtros nem busca e sem rolar a lista.

**Validação** (Linux, Node v22.22.3, provedor HTTP controlado, dados
descartáveis; Chromium headless 141 fora do repositório; 17/12/2026, sobre o
código de `81447a9`):

| Comando | Resultado |
|---|---|
| `npm run typecheck` | aprovado |
| `npm test` | 322 testes, 322 aprovados, 0 falhas, 0 ignorados (5 em `texto-visivel.test.ts`, 19 em `biblioteca-revisao.test.ts`) |
| `npm run build` | concluído (`dist/`) |
| `npm run verificar` | 9/9, "TUDO OK" |
| `npm run test:e2e:revisao` | 10/10 (novo) |
| `npm run test:e2e` | 57/57 cenários CDP |
| `npm run test:e2e:refinamentos` | 9/9 |
| `npm run test:e2e:resumos` | 8/8 |
| `npm run test:e2e:estilos` | 6/6 |
| `npm run test:e2e:estilo-padrao` | 9/9 |
| `npm run test:e2e:leitura` | 12/12 |
| `npm run test:e2e:pos-f6` | 13 cenários, 0 falhas |
| `npm run test:e2e:miniatura` | 4/4 |
| `npm run test:e2e:capas` | 3/3 |
| `npm run test:e2e:visualizacao` | 4/4 |
| `npm run test:e2e:estabilizacao` | 15/15 |

`npm run test:e2e:revisao` (`platform/testes/e2e/revisao-biblioteca.mjs`) sobe
aplicação e SQLite descartáveis, provedor HTTP controlado e ingestão simulada;
cobre os cinco itens, confirmação/histórico/versão fixada, Adicionar link
começando no padrão e a leitura de estilos mais recente. Na prévia ao vivo
reiniciada, uma conferência somente leitura em Chromium real encontrou os sete
cabeçalhos ordenáveis, o seletor de resumo (11 com resumo e 2 sem, de 13
vídeos), "Limpar filtros" visível só com filtro e "Abrir na Biblioteca" nos 25
trabalhos, sem erro de página.

Evidências fora do Git: `Continuidade de Projeto/revisao-biblioteca-f6/` (logs
`00-resumo-validacao.log`, `01`–`06` e `e2e-*.log`; capturas em `evidencias/`).

**Limitações registradas.**

- Provedor controlado e ingestão simulada: nenhum modelo, serviço ou YouTube real foi chamado. A aceitação do comportamento é do proprietário.
- Medido apenas no Chromium 141. `typecheck` não cobre `src/interface/publico` (fora do `tsconfig.json`): erros de JavaScript da interface só aparecem no `node --check` e nos E2E.
- A causa do item 1 é da instância que estava no ar (processo antigo), não do motor de `e4dd546`: o mesmo commit, com processo limpo, grava e usa a preferência. O que o código de `e4dd546` fazia de errado era aceitar a ausência de `estiloPadrao` em silêncio; isso foi fechado em `a516f77`.
- `test:e2e:leitura` tem uma falha intermitente anterior a esta entrega ("Falha de leitura…", `137 !== 136` em `platform/testes/e2e/leitura-grade.mjs:350`); passou 12/12 nesta rodada.
- Em janela estreita (390×844), o cartão "Acompanhamento" cobre os botões inferiores do painel até ser fechado (registrado antes, não alterado).
- Rótulo do botão de envio em "Adicionar link": não acompanha a detecção pela URL (comportamento anterior, não alterado).

**Próximo passo.** Aceite do proprietário. Não há outra implementação autorizada nesta branch.

## Entrega anterior — estilo padrão e escolha na geração (16/12/2026; aceite humano pendente)

Em 16/12/2026, o proprietário aprovou a preferência global e a escolha pontual de estilo na Biblioteca, no painel do vídeo e em Adicionar link. A [SPEC](specs/f6-estilo-padrao-e-selecao-resumos.md) foi implementada na branch `arena/db2acea9-contextflow`, sobre `contextflow_node` em `eb14dd9` (que contém `4c1d302`). Validação técnica concluída em 16/12/2026; o aceite visual do proprietário é posterior.

**Fatia 1 — motor (`dd762c8`).**

- Preferência global `estiloPadrao` nas configurações existentes, validada contra o catálogo; ausência, valor salvo que deixou de existir ou cliente antigo resolve para Personalizado; ID explícito inválido é recusado antes de enfileirar.
- `GET /api/configuracoes` devolve `estiloPadraoResumo`; salvar a configuração inteira sem o campo mantém o padrão guardado.
- Importação com resumo aceita `estilo`; configuração e estilo são congelados no aceite e valem para os itens descobertos depois (playlist e lote). O resultado de cada item registra `resumoAutomatico` com o trabalho do resumo ou o motivo (sem transcrição, falha, cancelamento).
- Reuso por vídeo, estilo e fonte; outra versão é geração distinta; histórico, resultados prontos e versão fixada preservados.
- 9 testes de integração em `estilo-padrao-importacao.test.ts`.

**Fatia 2 — interface (`5ad6e4f`).**

- Configurações: seletor "Estilo padrão de resumo", salvo no motor na hora; o comando editável continua só no estilo Personalizado.
- Biblioteca e painel: botão dividido, com nomes acessíveis próprios. A ação principal confirma com o padrão; a seta abre o catálogo com o padrão identificado e a escolha pontual abre a mesma confirmação. Aplica a toda a seleção, inclusive fora do filtro.
- Aba vazia do painel: "Gerar resumo em [estilo]"; "Gerar outra versão" continua explícito. A confirmação mostra estilo, contagem (selecionados, elegíveis, reaproveitados, inelegíveis) e estimativa.
- "Adicionar link": "Gerar resumo com IA ao importar" começa desmarcada, com aviso de cobrança; marcado, mostra o padrão vigente e aceita troca, para vídeo, playlist e lista recolhível. Falha de leitura mostra erro e "Tentar de novo" e bloqueia o envio com resumo.
- Sem catálogo e preferência legidos, as ações dependentes mostram erro recuperável e só agem depois de nova leitura (menu, painel e Configurações).
- Menu novo (`menu-estilo.js`): setas, Home/End, Tab sai, Escape fecha e devolve o foco à seta; posição fixa calculada, cabe em janela estreita.

**Fatia 3 — validação Playwright (`c4425de`).**

- `npm run test:e2e:estilo-padrao` (`platform/testes/e2e/estilo-padrao-selecao.mjs`): aplicação e SQLite descartáveis, provedor HTTP controlado e ingestão simulada. Confere interface, trabalhos e instruções recebidas pelo provedor nos oito cenários da SPEC, e que não houve exceção JavaScript na página.

**Validação** (Linux, Node v22.22.3, provedor HTTP controlado, dados descartáveis; Chromium headless 141 fora do repositório; 16/12/2026):

| Comando | Resultado |
|---|---|
| `npm run typecheck` | aprovado |
| `npm test` | 298 testes, 298 aprovados, 0 falhas, 0 ignorados (9 em `estilo-padrao-importacao.test.ts`) |
| `npm run build` | concluído (`dist/`) |
| `npm run verificar` | 9/9, "TUDO OK" |
| `npm run test:e2e:estilo-padrao` | 9/9 (novo) |
| `npm run test:e2e` | 57/57 cenários CDP |
| `npm run test:e2e:estilos` | 6/6 |
| `npm run test:e2e:resumos` | 8/8 |
| `npm run test:e2e:leitura` | 12/12 |
| `npm run test:e2e:pos-f6` | 13 cenários, 0 falhas |
| `npm run test:e2e:estabilizacao` | 15/15 |
| `npm run test:e2e:refinamentos` | 9/9 |
| `npm run test:e2e:miniatura` | 4/4 |
| `npm run test:e2e:capas` | 3/3 |
| `npm run test:e2e:visualizacao` | 4/4 |

Evidências fora do Git: `Continuidade de Projeto/estilo-padrao-f6/` (logs `fatia2-*.log` e capturas em `fatia2-evidencias/`).

**Limitações registradas.**

- Provedor controlado e ingestão simulada: nenhum modelo, serviço ou YouTube real foi chamado. A aceitação do comportamento é do proprietário.
- Destino de coleção: verificado no fluxo individual (o vídeo entra na coleção). Em playlist, o destino escolhido é preservado na janela, mas os itens não são vinculados à coleção; na lista recolhível o destino não é aplicado. Comportamento anterior a esta entrega, não alterado.
- `test:e2e:leitura` tem uma falha intermitente anterior a esta entrega ("Falha de leitura…", `137 !== 136` em `platform/testes/e2e/leitura-grade.mjs:350`): a altura é medida sem esperar a linha assentar. Reproduz na base `dd762c8` sem as mudanças desta entrega (2 de 4 execuções); nas execuções finais passou 12/12. A correção sugerida é usar `esperarEstabilidade(idDe(4))`, que já existe no arquivo.
- Em janela estreita (390×844), o cartão "Acompanhamento" cobre os botões inferiores do painel até ser fechado (registrado antes, não alterado).
- Rótulo do botão de envio em "Adicionar link": acompanha a troca manual de tipo, mas não a detecção pela URL, e volta a "Adicionar" depois de um erro (comportamento anterior, não alterado).
- Menu e seletores foram medidos no Chromium 141; outros navegadores não foram testados.

**Próximo passo (na época).** Aceite visual do proprietário. Registro superado pela entrega de 17/12/2026, no topo deste arquivo.

## Base anterior — estilos de resumo e leitura integral na Biblioteca

**Base.** Branch de revisão `arena/db2acea9-contextflow`, criada sobre
`c660124` ("docs: adiciona roteiro para agentes na raiz"), que é filho direto de
`f652987` ("docs: especifica estilos de resumo e leitura integral na
biblioteca") — conferido na API do GitHub (`compare/f652987...c660124`:
1 commit à frente, 0 atrás). A árvore local contém a SPEC
[`f6-presets-e-rolagem-resumos.md`](specs/f6-presets-e-rolagem-resumos.md).
Sincronização entre máquinas ([SPEC própria](specs/sincronizacao-dois-dispositivos.md))
está fora desta entrega.

**Fatia 1 — identidade, migração e geração por estilo (concluída).**

- Catálogo `resumos/estilos.ts`: Personalizado (comando das Configurações) e
  oito presets com instrução própria e revisão; Parágrafo é o texto corrido.
- Migração 007: `resumos_versoes` (imutável quando pronta), `resumos_selecoes`
  e carga legada como Personalizado, sem inferir estilo pelo corpo e sem
  cruzar vídeos de mesmo título. `resumos` segue como projeção legada.
- Estimativa, identidade de reuso e snapshot passam a incluir estilo, revisão
  do preset e da transcrição; `novaVersao` exige estimativa própria; cliente
  sem estilo equivale a Personalizado; a mesma chave não cria dois trabalhos.
- Rotas novas: `GET /api/resumos/estilos`, `POST/DELETE
  /api/resumos/:videoId/selecao`; `GET /api/resumos/:videoId` devolve
  `versoes`; `GET /api/biblioteca/:id/resumo` devolve `versaoId`, `estilo` e
  `fixada`.

**Fatia 2 — abas, seleção e histórico (concluída).**

- Painel abre na versão da grade (Personalizado quando não há resumo) com nove
  abas operáveis por teclado; cada aba mostra a versão pronta mais recente do
  estilo; a faixa fica presa ao topo enquanto o corpo do resumo rola.
- "Gerar neste estilo" abre a estimativa com estilo e vídeo explícitos e só
  enfileira após a confirmação; "Gerar outra versão" usa estimativa própria.
  Estado pendente ou com erro aparece acima do texto anterior, sem apagá-lo.
- "Exibir na Biblioteca" fixa a versão aberta; a fixação sobrevive a reload e
  não é substituída por geração em outra aba; "Voltar ao automático" remove.
- Histórico filtra por estilo, mostra data, modelo e transcrição atualizada, e
  permite abrir uma versão anterior. Trocar de aba, histórico, copiar e fixar
  não chamam o provedor.
- Lote manual e resumo automático ao importar continuam em Personalizado.
  Estimativa recusada por mudança entre estimar e confirmar é refeita.

**Fatia 3 — leitura integral na grade (concluída).**

- No Ampliado, a célula "Conteúdo do resumo" é uma região de rolagem vertical
  nativa com o conteúdo integral da versão exibida, sem corte de linhas. A
  altura da linha e o dimensionamento da tabela não mudam; a região só entra
  na tabulação quando há conteúdo para rolar; seleção de texto e "ver resumo
  completo" continuam.
- Rolagem nativa, sem cancelar eventos: com o ponteiro sobre o texto, roda,
  touchpad e toque percorrem a célula enquanto há conteúdo na direção pedida;
  no começo ou no fim, a Biblioteca continua; fora da célula, a Biblioteca rola
  normalmente.
- Só as linhas da janela virtual são buscadas (uma requisição por vídeo à rota
  integral, em paralelo); o texto fica em cache por vídeo; a posição da
  rolagem é guardada por vídeo + versão — a mesma versão volta onde estava,
  outra versão começa no topo, e um nó reciclado não herda texto nem rolagem.
- Resposta atrasada não sobrescreve a linha atual. Falha de leitura mostra erro
  recuperável ("tentar de novo" ou "abrir painel"). `invalidarResumos(ids)`
  marca a leitura como obsoleta e relê só a janela; o texto anterior fica na
  tela até a nova leitura chegar.
- Compacto mantém a prévia com corte e o acesso ao painel. `previaPorVideo`
  (lote, sem uso pelas rotas atuais) passou a seguir a versão fixada, como
  `porVideo`.

**Validação das fatias 1, 2 e 3** (Linux, Node v22.22.3, provedor HTTP
controlado, dados descartáveis; navegador Chromium headless 141 fora do
repositório):

| Comando | Resultado |
|---|---|
| `npm run typecheck` | aprovado |
| `npm run build` | concluído (`dist/`) |
| `npm test` | 289 testes, 289 aprovados, 0 falhas (10 em `resumos-estilos.test.ts`) |
| `npm run verificar` | 9/9, "TUDO OK" |
| `npm run test:e2e` | 57/57 cenários CDP |
| `npm run test:e2e:leitura` | 12/12 (novo: roda, teclado, toque, posição, versão, compacto, falha, resposta atrasada, janela, janela estreita) |
| `npm run test:e2e:estilos` | 6/6 |
| `npm run test:e2e:resumos` | 8/8 |
| `npm run test:e2e:pos-f6` | 13/13 |
| `npm run test:e2e:visualizacao` | 4/4 |
| `npm run test:e2e:estabilizacao` | 15/15 |
| `npm run test:e2e:miniatura` | 4/4 |
| `npm run test:e2e:capas` | 3/3 |
| `npm run test:e2e:refinamentos` | 9/9 |

Evidências visuais da fatia 3 (fora do Git, em `Continuidade de
Projeto/estilos-resumo-f6/fatia3-evidencias/`): fim do resumo na célula,
posição restaurada, Compacto com painel, falha recuperável e janela estreita.

**Limitações registradas.**

- Provedor controlado: nenhum modelo ou serviço real foi chamado. A aceitação
  do comportamento da Biblioteca é separada do sucesso dos testes.
- A reversão da migração 007 é recusada quando há versão nova ou seleção
  (restaure o backup anterior). A carga legada não é fixada: a versão exibida é
  preservada pela mesma ordenação de leitura de antes.
- A faixa de abas (`sticky`) e o encadeamento da rolagem da célula foram
  medidos no Chromium 141; outros navegadores não foram testados.
- Toque verificado com eventos sintetizados via CDP
  (`Input.dispatchTouchEvent`); `Input.synthesizeScrollGesture` com fonte de
  toque não moveu nada neste Chromium. Trackpad e aparelhos reais não foram
  testados.
- A coluna do título refaz a miniatura ao redesenhar a linha e, por um quadro,
  a linha fica cerca de 1px mais alta (comportamento anterior a esta fatia); a
  medição de altura nos testes espera a linha assentar.
- Em janela estreita (390×844), o cartão "Acompanhamento" cobre os botões
  inferiores do painel até ser fechado (registrado na fatia 2, não alterado).
- A leitura integral renderiza o Markdown completo de cada linha visível (a
  prévia anterior vinha cortada em 700 caracteres); com resumos muito longos,
  isso pesa mais na memória da sessão.

## Histórico — estado vigente anterior (estilos de resumo, fatias 1 e 2)


**Base.** Branch de revisão `arena/db2acea9-contextflow`, criada sobre
`c660124` ("docs: adiciona roteiro para agentes na raiz"), que é filho direto de
`f652987` ("docs: especifica estilos de resumo e leitura integral na
biblioteca") — conferido na API do GitHub (`compare/f652987...c660124`:
1 commit à frente, 0 atrás). A árvore local contém a SPEC
[`f6-presets-e-rolagem-resumos.md`](specs/f6-presets-e-rolagem-resumos.md).
Sincronização entre máquinas ([SPEC própria](specs/sincronizacao-dois-dispositivos.md))
está fora desta entrega.

**Fatia 1 — identidade, migração e geração por estilo (concluída).**

- Catálogo `resumos/estilos.ts`: Personalizado (comando das Configurações) e
  oito presets com instrução própria e revisão; Parágrafo é o texto corrido.
- Migração 007: `resumos_versoes` (imutável quando pronta), `resumos_selecoes`
  e carga legada como Personalizado, sem inferir estilo pelo corpo e sem
  cruzar vídeos de mesmo título. `resumos` segue como projeção legada.
- Estimativa, identidade de reuso e snapshot passam a incluir estilo, revisão
  do preset e da transcrição; `novaVersao` exige estimativa própria; cliente
  sem estilo equivale a Personalizado; a mesma chave não cria dois trabalhos.
- Rotas novas: `GET /api/resumos/estilos`, `POST/DELETE
  /api/resumos/:videoId/selecao`; `GET /api/resumos/:videoId` devolve
  `versoes`; `GET /api/biblioteca/:id/resumo` devolve `versaoId`, `estilo` e
  `fixada`.

**Fatia 2 — abas, seleção e histórico (concluída).**

- Painel abre na versão da grade (Personalizado quando não há resumo) com nove
  abas operáveis por teclado; cada aba mostra a versão pronta mais recente do
  estilo; a faixa fica presa ao topo enquanto o corpo do resumo rola.
- "Gerar neste estilo" abre a estimativa com estilo e vídeo explícitos e só
  enfileira após a confirmação; "Gerar outra versão" usa estimativa própria.
  Estado pendente ou com erro aparece acima do texto anterior, sem apagá-lo.
- "Exibir na Biblioteca" fixa a versão aberta; a fixação sobrevive a reload e
  não é substituída por geração em outra aba; "Voltar ao automático" remove.
- Histórico filtra por estilo, mostra data, modelo e transcrição atualizada, e
  permite abrir uma versão anterior. Trocar de aba, histórico, copiar e fixar
  não chamam o provedor.
- Lote manual e resumo automático ao importar continuam em Personalizado.
  Estimativa recusada por mudança entre estimar e confirmar é refeita.

**Validação das fatias 1 e 2** (Linux, Node v22.22.3, provedor HTTP controlado,
dados descartáveis; navegador Chromium headless 141 fora do repositório):

| Comando | Resultado |
|---|---|
| `npm run typecheck` | aprovado |
| `npm test` | 289 testes, 289 aprovados, 0 falhas (10 novos em `resumos-estilos.test.ts`) |
| `npm run verificar` | 9/9, "TUDO OK" |
| `npm run test:e2e` | 57/57 cenários CDP |
| `npm run test:e2e:estilos` | 6/6 (novo: abas, estimativa por estilo, histórico, fixação, rolagem, janela estreita) |
| `npm run test:e2e:resumos` | 8/8 |
| `npm run test:e2e:pos-f6` | 13/13 |
| `npm run test:e2e:visualizacao` | 4/4 |
| `npm run test:e2e:estabilizacao` | 15/15 |
| `npm run test:e2e:miniatura` | 4/4 |
| `npm run test:e2e:capas` | 3/3 |
| `npm run test:e2e:refinamentos` | 9/9 |

**Limitações registradas.** Provedor controlado: nenhum modelo ou serviço
real foi chamado. A reversão da migração 007 é recusada quando há versão nova
ou seleção (restaure o backup anterior). A carga legada não é fixada: a versão
exibida é preservada pela mesma ordenação de leitura de antes. A faixa de
abas usa `position: sticky` medido no Chromium 141; outros navegadores não
foram testados. `previaPorVideo` (lote, sem uso pelas rotas atuais) ainda não
considera a versão fixada.

## Histórico — estado vigente anterior (revisão documental sobre `8031902`)

A branch `contextflow_node` inclui a configuração visual de cookies
do YouTube (`21b6347`) e o tratamento de formato indisponível (`8031902`).
O último ajuste classifica a mensagem do yt-dlp como `formato_indisponivel`
e inclui um caso de teste unitário. Esta revisão documental não repetiu
os testes nem a homologação com YouTube real.

A [SPEC de sincronização entre duas máquinas](specs/sincronizacao-dois-dispositivos.md)
fica disponível como proposta para a Arena. A descrição da base inspecionada
na SPEC é histórica. Não há implementação de sincronização nesta revisão.

## Histórico — 30/11/2026 — configuração visual de cookies do YouTube na interface

Base `contextflow_node` em `556332b` + commit desta sessão. Em resposta à solicitação
do proprietário para simplificar a configuração de autenticação do YouTube e trazê-la
para dentro da interface visual (sem necessidade de variáveis de terminal).

**Correções e funcionalidades entregues** ([SPEC](specs/f3c-ui-cookies-youtube.md)):

1. **Interface visual em Configurações (`index.html` e `aplicacao.js`):**
   - Nova seção "Autenticação no YouTube (Cookies)".
   - Seletor do navegador (Desativado, Google Chrome, Microsoft Edge, Mozilla Firefox, Brave, Opera, Chromium).
   - Campo opcional para colar conteúdo de `cookies.txt` e opção de remover cookies salvos.
   - Salvamento automático ao trocar o navegador, ou explícito com feedback textual.
   - Botão "Testar conexão" que verifica se o yt-dlp consegue ler a sessão do navegador e orienta o usuário (ex: fechando o navegador se o arquivo SQLite estiver travado no Windows).
2. **Backend e persistência (`modulos/configuracao/youtube.ts` e `aplicacao.ts`):**
   - Gravação segura em `pastaDados/youtube-config.json` e `pastaDados/youtube-cookies.txt` (permissões 0600, fora do Git).
   - Novas rotas `GET /api/configuracoes/youtube`, `POST /api/configuracoes/youtube` e `POST /api/configuracoes/youtube/testar`.
   - Propagação dinâmica para o executor `Ytdlp` em tempo de execução via `obterCookiesDinamicos`, dispensando reinício do motor.
3. **Validação:**
   - 278 testes: 272 aprovados, 6 ignorados (scripts Windows), 0 falhas.
   - Novos testes de integração cobrindo leitura, gravação, remoção e teste de cookies.
   - `npm run build` aprovado.

## Histórico — 30/11/2026 — correção de falso positivo de autenticação YouTube

Base `contextflow_node` em `f0f3bc6` + commit desta sessão. Vídeos públicos
recebiam a mensagem "O YouTube pediu autenticação (vídeo privado, de membros ou
com verificação)" quando o YouTube bloqueava o yt-dlp como bot (mensagem
"Sign in to confirm you're not a bot"). Era um falso positivo.

**Correções entregues** ([SPEC](specs/f3b-cookies-bot-detection.md)):

1. `traduzirErroYtdlp`: detecção de bot-detection (`sign in to confirm you're
   not a bot`, `confirm you're not a bot`) agora retorna código `limite_youtube`
   / 503 com mensagem orientativa sobre `CONTEXTFLOW_YTDLP_COOKIES_BROWSER`.
   O erro de vídeo privado/membros (`video_indisponivel` / 502) permanece para
   os demais casos com "sign in" genérico.
2. Suporte a cookies via variável de ambiente:
   - `CONTEXTFLOW_YTDLP_COOKIES_BROWSER` (ex.: `chrome`, `firefox`, `edge`) →
     injeta `--cookies-from-browser <valor>` em todos os métodos do yt-dlp.
   - `CONTEXTFLOW_YTDLP_COOKIES_FILE` → injeta `--cookies <caminho>`.
3. Retry automático: quando bot-detection ocorre **sem cookies** configurados,
   `inspecionar` retenta automaticamente com
   `--extractor-args youtube:player_client=mweb`. Se o retry falhar, propaga
   o erro original. Com cookies configurados, não retenta (cookie deve resolver).

**Validação** (`npm test` em Windows/Node 24.16.0):

| Comando | Resultado |
|---|---|
| `npm run build` | typecheck e build aprovados |
| `npm test` | 273 testes: 267 aprovados, 6 ignorados (scripts shell Windows), 0 falhas |

11 testes novos em `testes/unidade/ytdlp.test.ts` cobrem todos os cenários da
SPEC: bot-detection, privado/membros, sign-in genérico, cookies-from-browser,
cookies-from-file, retry mweb (sucesso e falha), sem retry com cookies, e
navegador inválido sem crash.

Aceite humano pendente. Sem migração, sem mudança de banco, sem dependências novas.
Configuração de cookies: definir `CONTEXTFLOW_YTDLP_COOKIES_BROWSER=chrome`
(ou outro navegador) antes de iniciar o ContextFlow para resolver o bloqueio.

## Histórico — 24/11/2026 — filtro de itens com o motor em execução

Base `contextflow_node` em `f0f3bc6`. O navegador já servia o JavaScript
novo, mas o motor havia sido iniciado antes do filtro da API. A consulta
com `estado=concluido` devolvia os mesmos 50 itens com falha.

A interface agora confirma o estado de cada item e preenche a página
com resultados das páginas seguintes quando o motor ignora o parâmetro.
O cursor conserva a parte ainda não exibida, sem perder nem duplicar
itens. O motor atualizado continua filtrando normalmente.
[SPEC](specs/f4-lote-resultado-e-rolagem.md).

Chrome no Windows confirmou no lote real, com o processo antigo ainda
em execução, 67 concluídos únicos (50 + 17), zero falhas no filtro.
Consulta em leitura, sem repetir importações ou reiniciar o serviço.
Build aprovado e 15/15 cenários Playwright de estabilização aprovados,
incluindo paginação com o filtro ignorado pela API controlada.
Recarregar a página para carregar a revisão.

## Histórico — 24/11/2026 — resultados mistos e rolagem em Importações

Base `contextflow_node` em `440bf3d`. A consulta local confirmou que o
lote tinha 37 concluídos, dos quais três sem legenda, e 93 falhas. Os
primeiros 50 itens eram falhas. A tela agora mostra **Parcial**, com barra
em verde e vermelho, contagens no detalhe e filtro por resultado. O estado
gravado e as regras de repetição foram preservados.

O polling mantém as páginas carregadas e reaproveita as linhas do histórico
e dos detalhes. A posição da lista e da tabela permanece ao atualizar.
A API de itens ganhou filtro opcional por estado, sem migração.
[SPEC](specs/f4-lote-resultado-e-rolagem.md).

Windows: 257 testes aprovados, seis ignorados, 57/57 no CDP e 15/15 na
estabilização Playwright. As primeiras execuções apontaram ajuste de largura
ao reduzir a janela e uma asserção que usava o nome errado do selo individual.
A prova final abrangeu 130 itens, 37 selos verdes pelo filtro e rolagem da
página, da tabela e da lista durante o polling, com dados controlados.

Reabrir o motor e recarregar a página para usar o filtro novo.

## Histórico — 24/11/2026 — layout dos itens em Importações

Base `contextflow_node` em `95f7bd9`. O botão **Itens** dos lotes e
playlists abre uma linha que ocupa a tabela abaixo do trabalho.
Ela tem rolagem própria, exibe falhas por item e mantém páginas carregadas
quando a fila é atualizada. Em largura estreita o painel acompanha a parte
visível da tabela. O cartão flutuante fica na Biblioteca e deixa de cobrir
as ações em Importações. A preferência de Estado da Biblioteca não interfere
em Importações. [SPEC](specs/f4-layout-itens-importacoes.md).

Playwright no Windows reproduziu a falha antes da correção. A primeira
versão do ajuste também mostrou sobreposição do cartão em largura estreita.
Na versão final, 14/14 cenários de estabilização e 8/8 de resumos passaram,
incluindo expansão, três páginas de um lote de 130 itens, atualização e
recolhimento a 390 px. Os 57 cenários CDP, incluindo playlist, e o build
também passaram. Serviços e dados controlados.
Sem migração ou mudança na fila. Recarregar a interface para usar a revisão.

## Histórico — 24/11/2026 — importação em lote de texto colado

Base `contextflow_node` em `961cb25`. **Adicionar link** na Biblioteca
oferece **Importar vários vídeos** com preferência própria de expansão.
O mesmo campo em Importações passa a aceitar texto misto. O motor normaliza
links de vídeos e elimina duplicatas. As interfaces informam quantos vídeos
entraram na fila, linhas sem vídeo e links repetidos. Em erro, o texto
permanece no formulário. A entrada legada por array continua estrita.
[SPEC](specs/f4-lote-texto-colado.md).

O extrator novo reconheceu 130 vídeos únicos e 40 linhas sem vídeo no anexo
do proprietário. Nenhuma importação pessoal foi acionada. Build aprovado;
257 testes aprovados, seis ignorados por scripts de shell no Windows.
Navegador: 57/57 CDP e 13/13 Playwright na estabilização, incluindo as duas entradas, texto inválido
e restauração de expansão. A primeira execução da suíte do motor revelou
uma asserção que supunha ordem de execução em caso de empate no agendamento.
A validação final verifica a ordem dos links gravados e o conjunto executado.

Reiniciar o motor e recarregar a interface para usar a mudança.
Vídeos do lote chegam à Biblioteca principal. Geração automática e destino
por coleção seguem disponíveis nos modos anteriores. Sem migração.

## Histórico — 24/11/2026 — resumo ao importar e acompanhamento após F5

Base `main` em `a8d6aad`, árvore inicialmente limpa. O proprietário confirmou
que os resumos voltaram a funcionar após recarregar a página. O adaptador
LiteLLM permanece como nessa revisão.

Em **Adicionar link**, a opção por vídeo autoriza o resumo ao concluir a
importação e avisa sobre cobrança. A fila guarda a configuração sem chave
ao aceitar e cria ou reutiliza o trabalho de resumo na mesma transação que
conclui a importação. Vídeo sem transcrição exibe o motivo. Playlists e
geração manual conservam seus fluxos.

Após F5, a Biblioteca restaura a faixa de atividade, o cartão e os trabalhos
seguidos a partir da fila. Também reconcilia o destino de coleção das
importações em andamento. Ocultar permanece uma escolha da aba.
[SPEC da entrega](specs/f6-resumo-apos-importacao.md).

Windows/Node 24.16.0: 255 testes aprovados, seis ignorados por scripts de
shell, zero falhas. Build aprovado. Navegador: 57/57 CDP, Playwright
11/11 estabilização, 8/8 resumos e 13/13 pós-F6, com provedores controlados.
O navegador confirmou o mesmo ID
após F5, uma chamada à IA, a persistência do resumo, a ausência de chamada
sem legenda ou com resumo pronto e a preservação da coleção após recarga.

Próximo passo: reabrir o motor pessoal para disponibilizar a mudança.
YouTube, LiteLLM pessoal e aceite humano desta entrega permanecem pendentes.
Sem migração. Coleções preservadas. F7 não iniciada.

## Histórico — 24/11/2026 — respostas HTTP 200 do LiteLLM

Base `main` em `d74e3a9`, árvore inicialmente limpa. A captura do usuário
mostra HTTP 200 no LiteLLM e falha de extração no ContextFlow. O corpo da
resposta original não foi capturado. A SPEC
[Respostas sem texto no LiteLLM](specs/f6-resposta-lite-llm.md) registra o escopo.

O adaptador compatível aceita texto em blocos e repete a chamada que
volta com conteúdo vazio, dentro do teto existente de três tentativas
por chamada. Recusa, filtro, limite de saída, ferramenta e estrutura
inválida encerram sem repetição. Resposta vazia persistente tem erro específico.
Sem migração ou reinício do serviço pessoal.

Windows, Node 24.16.0: `npm test` com 255 aprovados, seis ignorados porque
os testes usam scripts de shell que não rodam no Windows, zero falhas.
`npm run build` aprovado após corrigir duas verificações de tipo na nova
asserção. `npm run test:e2e:resumos`: 8/8 Playwright com provedor controlado.
Integração cobre recuperação e persistência, teto conjunto com 429,
vazio persistente, falhas definitivas e cancelamento.

Próximo passo operacional: reabrir o ContextFlow e repetir o trabalho escolhido
na interface. Geração no LiteLLM real e confirmação da causa original
continuam pendentes. Coleções preservadas e F7 fora do escopo.

## Histórico — 23/11/2026 — estabilização F6-B validada no Windows

Base real: `main`, `6c7fdef`, árvore inicialmente limpa. Entrega da Arena
A/B/C/D-1/D-2 incorporada e preservada, incluindo a paleta neutra e a árvore.
**Coleções permanecem integrais**, por correção explícita do proprietário.
**F7 não iniciada.** SPEC anterior ao código: `specs/f6b-estabilizacao-fluxos.md`.

### Correções entregues

1. **Comando personalizado (`59aedf2`).** Salvamento automático após pausa de
   750 ms ou saída do campo, quando já existe configuração. O POST existente
   aceita `somentePrompt:true`: merge serializado sobre a configuração atual,
   sem alterar outros campos ou segredos. Save manual aguarda autosave pendente;
   resposta atrasada não repõe texto antigo; erro conserva edição e informa
   que não salvou. Não há outro arquivo/localStorage de prompt. Confirmar
   “Comando salvo automaticamente” antes de fechar a aplicação. Primeira
   configuração e demais campos continuam usando Salvar.
2. **Adicionar/acompanhamento/espaço (`484bfda`).** Modal usa `/api/trabalhos`
   e fecha no aceite 202, antes de metadados/legenda. Destino de coleção é
   capturado antes do envio e vinculado quando o vídeo existe. Sessão antiga
   não interfere em formulário reaberto. Cartão com mais largura, nomes em
   duas linhas e sem scroll horizontal; scroll vertical apenas quando houver
   muitos itens. **Limpar finalizados** retira somente a apresentação de
   concluídos/falhas/cancelados, preservando ativos e todo o histórico.
   Ocultar remove o cartão inteiro, não cancela e polling não reabre;
   nova ação explícita pode abrir. Margens menores liberam área de leitura;
   aviso de fila sai após reconciliação. Corrigida a sobreposição dos botões
   em telas estreitas, inclusive com ações de coleção visíveis. Modo, altura,
   fonte, larguras e seleção continuam preservados; linhas não são esticadas
   para ocupar artificialmente o vazio de uma lista curta.
3. **Legendas alternativas (commit desta atualização).** Primeira preferência
   manual/automática mantida. Falha pode tentar outra faixa anunciada; pistas
   `-orig` priorizam o idioma de áudio informado pelo YouTube. Máximo de três
   tentativas; após 429, somente uma alternativa `-orig`. Sem varrer traduções,
   cookies, Whisper ou download de mídia. Idioma/origem exatos são persistidos;
   faixa vazia nunca vira pronta. Cancelamento/restrições interrompem o fluxo,
   temporários são removidos e argumentos continuam em array com shell:false.

### Prova real e limites

O comando pessoal já estava íntegro no arquivo e na API (igualdade conferida
sem divulgar conteúdo); não foi substituído pelo padrão. A correção cobre o
fluxo de edição/ack de gravação. Persistência após encerrar uma requisição
antes da confirmação não é prometida.

Os vídeos `cL25NruYopo` e `zF1ZdfSTG_w` estavam parciais por **429**, não por
inexistência de legenda. O adaptador atualizado baixou `es-orig` com 223 e 390
segmentos. Reimportação real, sequencial, pela fila do app em execução com
idioma explícito deixou **ambos prontos**, transcrição automática em espanhol
persistida e motivo de indisponibilidade removido. Configuração de IA
conferida antes/depois e preservada. Não foi solicitada geração paga.
`-orig` pode corresponder a áudio dublado; não afirmar que sempre é o idioma
original. Não há garantia de sucesso futuro diante de limitação externa.

O processo pessoal em `127.0.0.1:4780` não foi reiniciado nesta rodada. Reabrir
ContextFlow para carregar o motor atualizado; os testes abaixo iniciaram
aplicações isoladas com o código novo. Reparo dos dois registros já foi feito
pela API antiga, sem acesso direto ao banco pessoal.

### Validações executadas nesta rodada

| Comando em platform/ | Resultado real |
|---|---|
| `npm test` (base recebida) | 248 testes: 242 passaram, 6 skips Windows, 0 falhas |
| `npm test` (final) | 258 testes: 252 passaram, 6 skips Windows, 0 falhas |
| `npm run test:e2e` | 57/57 cenários CDP |
| `npm run test:e2e:resumos` | 8/8 Playwright, provedor HTTP controlado |
| `npm run test:e2e:pos-f6` | 13/13 Playwright |
| `npm run test:e2e:refinamentos` | 9/9 Playwright, incluindo 5.000 vídeos |
| `npm run test:e2e:visualizacao` | 4/4 Playwright |
| `npm run test:e2e:estabilizacao` | 9/9 Playwright novos |
| `npm run build` | typecheck e build concluídos |
| `npm run verificar` | TUDO OK |

A nova suíte cobre autosave/reload/erro/concorrência com Save manual; aceite
com executor bloqueado; coleção vinculada ao concluir; limpar preservando
ativos/histórico; ocultar sem reabrir; sessão antiga após reabertura; barra
em 1440/768/390/320 px, com e sem seleção. Nove testes do adaptador exercitam
alternativa real no disco, 429 limitado, preferência manual, privado,
cancelamento, vazio, ausência, três tentativas e regex exata de idioma.

Evidências externas: `Continuidade de Projeto/estabilizacao-f6b-6c7fdef/`
(pasta irmã do repositório): logs, capturas e LEIA-ME. Sem dados pessoais no
Git. Homologação humana da interface e de geração em provedor real continua
pendente; não confundir testes de IA controlada com geração real.
Próxima ação: reabrir app, conferir visualmente os fluxos corrigidos e aguardar
nova autorização de escopo; coleções ficam para discussão futura.

### Referência da entrega Arena recebida (histórico da base)

Os detalhes e contagens abaixo registram a entrega recebida, não substituem
as novas execuções descritas acima.

## Entrega recebida — F6-B, partes A, B, C, D-1 e D-2

Branch de trabalho do Arena (`arena/735d302d-contextflow`), base `e11a748`,
HEAD local `c3e8286` + os commits desta sessão. **F7 não iniciada.** As quatro
alterações do proprietário (`adb6c57`, `bd41a13`, `51ba4a9`, `c3e8286`) estão
preservadas; as specs `f6a-*` continuam valendo e não foram contraditadas.

Comando em execução: `specs/f6b-refinamento-visual-e-funcional.md` — refinamento
funcional, organização e identidade visual antes da F7, em quatro partes
(A estados/feedback, B Importações, C organização, D confiabilidade/acabamento).

### C — organização: árvore com vídeos, chips e coleções completas (aplicada)

**Árvore lateral (`js/arvore-organizacao.js` reescrito, 520 linhas).**
Cada nó (canal, playlist, mês, coleção) lista seus vídeos com **carregamento
progressivo de 50 em 50** por `/api/biblioteca` — nada é persistido para
navegação. Botão próprio de expandir por nó (○/▸) sem disparar o filtro; a
lista recua com guia vertical. Vídeos fora da página caem na busca por título.
Os quatro grupos originais continuam sendo quatro: a seção **Todos os vídeos**
tem classe própria (`.secao-todos`), porque é navegação e não eixo de
organização — e um cenário F5-UI conta `#arvore-grupos .grupo-arvore`.

**Todos os vídeos.** Primeira seção: busca própria na lateral, "Selecionar" (marca
na Biblioteca os ids listados) e "Ver todos" (limpa filtros). Abre com o
primeiro bloco; cresce por "Ver mais (50 de N)".

**Chips de filtro.** `#chips-filtros` mostra `Canal: Alejavi Rivera ×` por filtro
ativo, com remoção individual que **preserva busca, ordenação e os demais
filtros**; "Limpar todos" aparece a partir de dois. O rótulo vem do texto da
opção, sem a contagem `(N)` que existe no menu.

**Coleções completas.** Novas rotas, todas sem tocar em `videos`:
`PATCH /api/colecoes/:id` (renomear), `DELETE /api/colecoes/:id` (excluir),
`DELETE /api/colecoes/:id/videos` (esvaziar), `GET /api/colecoes/:id`. Menu `⋯`
por coleção na árvore (renomear/esvaziar/excluir) com confirmação que diz, por
extenso, que os vídeos continuam na biblioteca. Botão `+` no cabeçalho do grupo
cria coleção. Trio de rotas testado em `biblioteca-f5.test.ts` (renomear
preserva vínculos; excluir deixa vídeos/resumos e zero vínculos órfãos;
esvaziar é idempotente).

**Defeito real corrigido:** `#adicionar-colecao` existia **duas vezes** (botão da
barra de seleção da Biblioteca e `<select>` do diálogo "Adicionar link"). O
módulo do diálogo lia o primeiro elemento do DOM — o botão — e o destino da
coleção ficava sempre vazio. O select passou a ser `#adicionar-colecao-destino`.
Mesma família de correção: `input[type="search"]` e `.botao-mini` (22×22, só
ícone) usados por engano em controles de texto.

**Validação:** `npm test` 245/245 (3 novos de coleção) · `test:e2e` 57/57 ·
`pos-f6` 13/13 · `refinamentos` 9/9 · `visualizacao` 4/4 · `resumos` 8/8 ·
`npm run build` verde. Ciclo de coleção exercitado no navegador com 6 vídeos
preservados antes e depois da exclusão (evidências 14–18).

### D-1 — tokens e identidade visual (aplicada)

Paleta neutra centralizada em `principal.css`: fundo `#0b0b0b`, lateral
`#101012`, superfícies `#151517`, campos `#1c1c1f`, bordas `#272727`/`#3f3f46`,
textos `#f4f4f5`/`#e4e4e7`/`#a1a1aa`, ação primária clara `#e4e4e7` com texto
`#18181b`, sucesso `#22c55e`, atenção `#f59e0b`, informação `#3b82f6`, erro
`#ef4444`. **Nomes de token preservados** (`--grafite-*`, `--azul*`, `--texto*`,
`--sucesso`, `--alerta`, `--erro`) para não quebrar as regras que os usam.
Novos: `--texto-sobre-primario`, `--azul-forte-hover`, `--trilho`,
`--progresso-info/andamento/ok`.

Correções de causa: `.botao-primario`, `.pular-conteudo` e o contador de
filtros passaram a usar `--texto-sobre-primario` (o primário virou claro);
`.nav-item.ativo` usa azul translúcido + barra interna, sem gradiente;
`.marca-simbolo` sem gradiente/sombra; `accent-color`, focos e barras de
progresso passaram de `--azul-forte` (agora claro) para `--azul`; selos de
estado refeitos com `color-mix` sobre os tokens e **texto sempre presente**
(nenhum estado depende só de cor). Nenhum hex fora do `:root`.

Defeito encontrado e corrigido: o selo "Concluído" aparecia como bolha de
58 px porque, sendo flex item de uma coluna `auto`, herdava `stretch`. Agora
`width: fit-content` + `align-self: center` → 22 px.

### A — importação e resumo sem abandonar a tela (aplicada)

**Janela "Adicionar link".** Fecha no aceite do backend (formato da resposta), sem
os 900 ms antigos. Contrato real de `POST /api/ingestao/importar` conferido no
motor: a rota **aguarda** a ingestão e devolve `{video, transcricao, criado}` —
não um trabalho. Com vídeo, o fluxo é síncrono e a linha entra já definitiva;
com 202 + trabalho, a janela mostra "Na fila" e fecha em 2,2 s (timer cancelável)
enquanto a Biblioteca acompanha.

**Linha provisória na Biblioteca.** `bibliotecaUI.adicionarProvisoria` mantém
uma camada **de apresentação** (nada gravado): estado vem do mesmo registro de
trabalhos, título/miniatura/videoId chegam pelo polling, e a reconciliação é por
`videoId` — a provisória sai quando o vídeo real aparece, sem duplicar. Falha
remove a provisória, avisa na tela e deixa o registro em Importações. Não há
segunda fila: `acompanhamentoProvisorio` só guarda `trabalhoId -> chave`.

**Cartão de acompanhamento** (`js/acompanhamento.js`, não-modal). Confirmar
resumo **não navega mais** para Importações: o cartão mostra fila/execução/
progresso, permite cancelar e repetir por item, exibe erro e oferece
"Ir para Importações" como **opção**. A Biblioteca se atualiza sozinha quando
cada trabalho termina.

**Contrato de coleção corrigido.** O vínculo manda `{ videoIds: [id] }` (a rota
valida array) e a falha é reportada em vez de engolida por `catch` vazio. O
vínculo acontece quando o `videoId` existe — no fluxo síncrono, imediatamente;
no assíncrono, na reconciliação.

**Defeitos encontrados e corrigidos no caminho**

| Defeito | Causa | Correção |
|---|---|---|
| "Na fila" virava bloco verde | `--sucesso` como fundo do botão, sobra da paleta antiga | azul translúcido + texto azul |
| Fase aparecia como `metadados` cru | eu inventei chaves de fase (`buscando-metadados`) | tabela copiada do motor: `metadados`, `legenda`, `gravacao`, `descobrindo`, `aguardando-itens`, `finalizado` |
| Itens de playlist não apareciam | `<details>` em linha separada, fora do contrato `.trabalho details` | `<details>` dentro da `<td>` de ações, com `estado.expandidos` como fonte única |
| Rolagem virtualizada para o índice 3.000 falhava | identidade de linha trocada por `videoId` instável | `chaveLinha` estável separada do `id` |
| Polling parava depois de "Repetir" | nada entrava em `estado.pendentes` | `trabalhosUI.possuiAtivo()` no laço |
| `#limpar-selecao` e `input[type=search]` duplicados | ids/seletores colidiam com a Biblioteca | `#limpar-selecao-trabalhos`, `type="text" role="searchbox"` |

**Testes adaptados de propósito (F6-A → F6-B).** `testes/e2e/resumos-f6.mjs`
esperava `waitForURL('**/#importacoes')` em quatro pontos. O comando da F6-B
proíbe navegação automática, então os quatro passaram a verificar o contrato
NOVO — que é mais forte: tela continua `biblioteca`, cartão visível com o item,
cancelar/repetir pelo cartão e "Ir para Importações" como botão.
`testes/e2e/executar.mjs` guardava o fundo `rgb(8,11,18)` e a presença de
gradiente na marca; agora guarda `rgb(11,11,11)` e `background-image: none`,
com comentário explicando a troca de paleta.

**Validação (Linux/Node, saídas 0):** `npm test` 242/242 · `test:e2e` 57/57 ·
`pos-f6` 13/13 · `refinamentos` 9/9 · `visualizacao` 4/4 · `resumos` 8/8.
Evidências em `Continuidade de Projeto/f6b-refinamento/07..13`.

### B — Importações como tabela compacta (aplicada)

`js/trabalhos.js` (novo, ~470 linhas) assume a tabela: colunas
nome/tipo/data/progresso/estado/ações, checkbox por linha, cabeçalho com
"selecionar todos" (indeterminate), pesquisa por nome/URL/erro, filtros de tipo
e estado, ordenação (recentes/antigos/nome), barra de ações em lote (cancelar
ativos, repetir falhos/cancelados, remover terminais) e detalhe expansível com
os itens filhos. Ação em lote desabilita o que não se aplica ao conjunto.

Barra + `%` só com número finito em [0,1]; sem número confiável, o texto diz
"processando" ou "interrompido". Nunca se inventa percentual.

Backend: `DELETE /api/trabalhos/:id` (`removerDoHistorico`) remove **só o
registro** — vídeos, transcrições, resumos e coleções ficam. Trabalho ativo é
recusado com 409 `trabalho_ativo`. A limpeza por categoria foi refatorada para
reaproveitar `#apagarTrabalhos` (ordem de DELETE num só lugar). Rota literal
`/historico` declarada antes de `/:id` — a suíte pegou o 404 quando estava na
ordem inversa.

Defeito encontrado e corrigido: ao repetir um trabalho pela tabela, nada entrava
em `estado.pendentes`, então o polling só atualizava em Importações e a linha
nunca saía de "Na fila". Agora `trabalhosUI.possuiAtivo()` alimenta o polling.

Defeito encontrado e corrigido: a classe `.trabalho` (legada, `display:grid`)
foi para a `<tr>` e colapsava as células sobrepostas. O item filho passou a usar
`.item-filho`; a classe na `<tr>` é mantida porque é o seletor dos E2E.

**Validação (Linux/Node, saídas 0):**

| Comando | Resultado |
|---|---|
| `npm test` | 242/242 (238 anteriores + 4 de remoção individual) |
| `npm run test:e2e:pos-f6` | 13 cenários, zero falhas |
| `npm run test:e2e:refinamentos` | 9/9 |
| `npm run test:e2e:visualizacao` | 4/4 |
| `npm run test:e2e:resumos` | 8/8 |
| Playwright manual (`testes/.tmp`) | tabela, filtros, lote, remoção com confirmação e biblioteca preservada |

Evidências: `Continuidade de Projeto/f6b-refinamento/01..06`. Os E2E do
proprietário rodaram **sem alteração**; duas colisões de seletor que eu havia
introduzido foram corrigidas do meu lado (`input[type="search"]` →
`type="text" role="searchbox"`; `#limpar-selecao` → `#limpar-selecao-trabalhos`).

Pendente: partes A (estados/feedback na Biblioteca), C (árvore com vídeos,
chips de filtro, coleções CRUD + correção `videoIds`) e D-2 (reparo em lote de
miniaturas). Homologação humana pendente.

### D-2 — reparo em lote de miniaturas (aplicada)

**Problema real medido na base do proprietário:** os seis vídeos estavam com
`miniaturas.falha` preenchida e `tentativas = 2`, nenhum com arquivo. Cinco
apareciam com capa na tela apenas porque `videos.miniatura_url` apontava para
`/miniaturas-teste/thumbN.png` — caminho **relativo**, servido pela própria
interface. O sexto não tinha nem isso. Como a F6-A só derivava candidatos do
CDN quando a URL existente já era do `ytimg.com`, um caminho relativo nunca
produzia candidato: `new URL()` lançava, e o vídeo ficava sem capa para sempre,
com motivo "URL de miniatura inválida".

**Correção na derivação de candidatos (`modulos/miniaturas/servico.ts`).**
Passa a derivar quando a URL existente é do `ytimg.com` **ou não é absoluta**
(caminho local não é fonte: não há host que possa responder). URL absoluta de
outro host continua com uma tentativa só — a spec da F6-A proíbe inventar
candidatos para fonte arbitrária, e isso não mudou.

**Serviço de reparo (`modulos/miniaturas/reparo.ts`, novo).** `reparar({forcar})`
varre os ids em páginas e tenta, **em série**, só quem está sem cópia local;
`forcar` inclui quem já carregou (decisão explícita para arte trocada na
origem). Não cria tabela nem fila: o estado vem do repositório de miniaturas
que já existe. Reutiliza `garantir()` — logo herda o teto de três tentativas, a
deduplicação de buscas simultâneas e a validação de host.

**`POST /api/miniaturas/reparar`** devolve `{total, recuperados, falhas[]}`.
`total` é o número de analisados, `falhas` são `{videoId, motivo}` — falha é
relatada com motivo, nunca omitida nem convertida em sucesso. Detalhe de
comportamento aprendido no teste: `garantir(id, {forcar:false})` retorna cedo
`{ok:true}` quando já existe arquivo, então o reparo usa `temCopiaLocal()` para
decidir quem entra, em vez de comparar `ok`.

**Novo `ServicoMiniaturas.temCopiaLocal(videoId)`** — distingue "tem arquivo"
de `urlPublica()`, que devolve `null` também quando não há registro.

**UI (Configurações → Miniaturas).** Botão "Reparar miniaturas faltantes" com
checkbox "Refazer também as que já carregaram". Durante a operação o botão fica
desabilitado e a tela não muda — nada arranca o usuário do lugar. O relatório é
texto com números ("0 capas recuperadas de 6 vídeos analisados; 6 sem
recuperação") seguido dos motivos **agrupados e traduzidos**: `fetch failed`
virou "sem conexão com o servidor de imagens do YouTube", `sem candidatos` virou
"origem sem candidatos conhecidos para a capa". Motivo desconhecido passa direto,
sem inventar causa.

**Testes (`testes/integracao/reparo-miniaturas.test.ts`, 3 cenários, CDN local).**
Recupera o que falta e serve pela própria origem; não rebaixa quem já tem cópia
sem `forcar`; respeita o teto (nenhum pedido novo, contador intacto) e `forcar`
destrava.

**Limitação do ambiente, registrada:** este sandbox só alcança GitHub, npm e
PyPI. Contra o YouTube real a chamada termina em `fetch failed` — o teste com CDN
local cobre a regra; a validação contra a internet fica para a homologação do
proprietário. Nada de URL é inventado: o relatório declarou a falha.

Suítes após D-2: `npm test` **248/248** · `test:e2e` **57/57** · `pos-f6`
**13/13** · `refinamentos` **9/9** · `visualizacao` **4/4** · `resumos` **8/8** ·
`build` ok.

## Estado vigente — 22/11/2026 — painel horizontal de Visualização

Base `51ba4a9`, main limpa. Pedido específico do proprietário: substituir a
configuração vertical da Biblioteca por painel horizontal compacto/recolhível.
SPEC prévia: `specs/f6a-painel-visualizacao.md`. Mockup separado não veio anexado;
foi usada a composição textual, sem alegar comparação com imagem indisponível.
F7 não iniciada. Produção: somente HTML/CSS/JS da Biblioteca, sem backend,
banco, contrato, dependência ou armazenamento novos.

**Entrega:** botão único Visualização à direita da barra, junto de
Ampliado/Compacto; seleção/ações à esquerda. IDs internos anteriores mantidos,
sem botão Colunas redundante. Região imediatamente acima da tabela, cabeçalho
com título, Restaurar padrões e fechar; corpo com Colunas visíveis, Altura das
linhas e Fonte do resumo. Três grupos em desktop; dois/um conforme largura
efetiva do painel. Descrições longas fora do fluxo visual, sem retirar rótulos.

Mesmos controles e donos de estado: checkboxes, larguras arrastáveis, slider
64–600/padrão136, fonte11–20/padrão13, modo atual. Ajustes imediatos e persistidos
nas chaves existentes. Restauros individuais e geral disponíveis. O geral
redefine colunas/larguras/altura/fonte; preserva modo, seleção, filtros,
ordenação e preferências da transcrição. Painel recolhido após reload, valores
conservados. Fechar/Escape devolvem foco ao botão. Tabela usa espaço flexível
restante e recupera a altura cedida ao painel, sem mudar a altura das linhas
ou o cálculo de janela virtual.

**Validação Windows/Node v22.12.0, saídas0:**

| Comando | Resultado |
|---|---|
| `npm run test:e2e:visualizacao` | 4/4 grupos, teclado/fechar/Escape, todos os controles, arraste, navegação/reload/novo contexto com storage salvo, restauros e larguras1440/1280/1024/768/390/320 |
| `npm run test:e2e` | 57/57 CDP |
| `npm run test:e2e:refinamentos` | 9/9, incluindo 5.000 vídeos e âncora/seleção em alturas extremas |
| `npm run test:e2e:pos-f6` | 13 cenários, zero falhas |
| `npm test` | 238 testes: 232 aprovados, seis ignorados, zero falhas |
| `npm run build` | typecheck e compilação aprovados |
| `npm run verificar` | nove OK, TUDO OK |

Desktop e celular inspecionados visualmente; medidas aberto/recolhido no log
de Playwright e capturas comparáveis. Desktop1440: painel161,25px; tabela597,5px
aberta e770,75px recolhida (173,25px recuperados). Nenhuma exceção JavaScript nos fluxos
testados. Uma falha intermitente antiga da suíte F4 foi corrigida **no teste**:
verifica-se que a intenção está no banco no início da chamada externa, em vez
de supor que o executor não começou quando o cliente termina de ler o202.
Nenhuma alteração na fila de produção. Log intermediário preservado.

Evidências fora do Git: `../Continuidade de Projeto/painel-visualizacao-51ba4a9/`,
índice `LEIA-ME.md`, logs e `capturas/` (desktop aberto/recolhido e painel em
1280/1024/768/390/320). Dados descartáveis. Não executados: regressão Linux,
homologação humana ou nova geração em IA real. As correções anteriores de
prompt/capa foram entregues separadamente em `51ba4a9` (resumos8/8,capas3/3,
imagem no painel real1280×720), não repetidas como funcionalidades novas aqui.

**Próxima ação:** proprietário recarregar a página para carregar o frontend,
conferir visualmente e homologar. Não avançar F7 por inferência. Commit desta
reformulação contém este registro; localizar com `git log -1`.

## Estado anterior — comando personalizado e imagem do painel

Base `bd41a13`, main limpa. Pedido: comando personalizado não permanecia e a
capa não aparecia no painel. SPEC: `specs/f6a-prompt-persistente-painel.md`.
Uma solicitação subsequente autoriza reformular o painel horizontal de
Visualização, separadamente; não iniciar F7.

**Diagnóstico:** a API aberta retornava prompt padrão (texto personalizado
anterior não disponível). Era rejeitado qualquer comando sem `{transcricao}`.
Não se presume essa como única causa do relato. A lista trazia capa local,
mas o detalhe ainda trazia URL antiga no processo aberto.

**Correção:** prompt não vazio sem marcador recebe a transcrição automaticamente
uma única vez, no frontend e na validação do backend. Instruções não são trocadas
pelo padrão; limites continuam valendo. Formulário mostra edição não salva e
fica bloqueado durante carga/salvamento/teste para evitar resposta atrasada
sobrescrever o texto. POST retornado atualiza a tela; falha preserva a edição.
Salvamento continua explícito; nenhuma chave/prompt em armazenamento paralelo.

Painel busca primeiro a capa local por ID, mesmo com resposta antiga do detalhe;
se faltar, tenta recuperação uma vez e fonte original como último recurso.
Respostas de outro vídeo/painel fechado não são aplicadas. Prova na aplicação
real: painel exibiu capa local1280×720. Prompt/credenciais pessoais não foram
alterados para testar; o texto anterior não salvo não foi recuperado.

**Windows/Node v22.12.0, saída0:** `npm test`238 testes,232 aprovados,seis ignorados;
integração resumos16/16, Playwright F6 **8/8**, capas **3/3** simulando detalhe
antigo com URL remota404; build/typecheck e fumaça noveOK/TUDO OK.
Prompt personalizado persistiu após reload e reabertura real do motor de teste,
e chegou ao HTTP controlado junto da fonte. Falha de gravação preservou edição;
carga atrasada manteve campos bloqueados até carregar. Nenhuma IA paga foi usada.
Evidências: `../Continuidade de Projeto/prompt-painel-bd41a13/`, logs e capturas;
`painel-real.log`/`painel-real.png` comprovam imagem do painel na aplicação aberta.
Não executados: Linux, gravação de prompt pessoal, IA real, nova regressão CDP
completa nesta rodada (será exercitada na reformulação de Visualização).

**Próxima ação autorizada:** SPEC e implementação do painel horizontal compacto
de Visualização, frontend apenas, reutilizando colunas/altura/fonte/modos e
persistência. Mockup separado não veio anexado à solicitação; seguir composição
textual de três grupos. Commit deste registro encerra somente as duas correções
anteriores; a reformulação deverá ter commit e evidência próprios.

## Estado anterior — recuperação de capa importada

Base `adb6c57`, `main` limpa antes do pedido. O proprietário relatou vídeo
importado sem imagem e autorizou conversão se necessária. SPEC anterior ao
código: `specs/f6a-recuperacao-miniaturas.md`. F7 não iniciada.

**Diagnóstico real:** a URL localizada `/vi_lc/<id>/maxresdefault_en-US.jpg`
retornava HTTP404; o cache havia guardado três falhas e a listagem passou a
devolver imagem nula. As variantes JPEG padrão maxres/hq do mesmo ID responderam
200. Não era incompatibilidade de formato; não adicionar conversor/dependência.

**Entrega:** serviço tenta URL original + JPEG maxres/hq para CDN YouTube/ID
válido, sem duplicatas e com orçamento automático de três falhas. Fontes
arbitrárias não recebem candidatos inventados. Recuperação simultânea continua
deduplicada. O fallback oferece botão Tentar carregar miniatura, usando o POST
existente com `forcar:true`, desabilitado durante a busca e sem laço automático.
Isso permite recuperar cache esgotado e renovar arquivo já existente. Leitura e
seleção continuam independentes; a imagem recuperada não intercepta seu botão.

Downloads limitados a 4 MB mesmo sem Content-Length; corpos rejeitados são
cancelados. Biblioteca e detalhe usam a mesma cópia local. A rota estável da
imagem usa ETag/revalidação em vez de immutable por uma semana, permitindo
atualizar capas sem congelar o cache do navegador. Sem migração ou dependências.

**Reparo do caso relatado executado:** serviço corrigido recuperou um JPEG de
138445 bytes; API local respondeu 200. Playwright abriu a Biblioteca real e
confirmou imagem decodificada de **1280×720**, servida pela própria origem;
captura inspecionada visualmente. Foram gravados somente metadados da tabela
`miniaturas` e arquivo no cache autorizado; vídeo, transcrição e resumo não
foram alterados e o banco pessoal não foi copiado para as evidências. O processo
aberto já enxerga a capa recuperada no cache; reiniciar ContextFlow/recarregar
é necessário para carregar a política nova do backend nas próximas falhas.

**Validação Windows, Node v22.12.0, comandos com saída 0:**

| Comando/prova | Resultado |
|---|---|
| `npm test` | 237 testes: 231 aprovados, seis ignorados, zero falhas |
| `npm run test:e2e:capas` | 3/3: localizada404 → padrão; tentativa manual com cache esgotado; leitura/seleção/reload; falha sem laço |
| `npm run test:e2e:miniatura` | 4/4: layout adaptativo preservado |
| `npm run test:e2e` | 57/57 CDP |
| `npm run build` | typecheck/build aprovados |
| `npm run verificar` | nove OK, TUDO OK |
| Vídeo real, API e navegador | JPEG público recuperado e decodificado na Biblioteca |

Cinco testes novos de integração cobrem variantes/limites/deduplicação, cache e
arquivo apagado, atualização explícita e stream acima do limite. Teste anterior
que exigia immutable foi atualizado para revalidação com ETag. Uma rodada sob
carga também expôs uma asserção temporal antiga da fila; não se alterou a fila
para esse efeito. A rodada final sem falhas está separada dos logs intermediários.

Evidências: `../Continuidade de Projeto/recuperacao-miniaturas-adb6c57/`, índice
`LEIA-ME.md`; `recuperacao-real.log`, `navegador-real.log`, `capa-real.png`, logs
finais e capturas de teste. Não executados nesta rodada: Linux, importação de
novo vídeo pelo yt-dlp, geração real de IA e repetição completa dos roteiros
pós-F6/refinamentos/resumos (aprovados na rodada anterior). Houve prova real de
download/serviço de imagem, não de importação completa.

Próxima ação: o proprietário conferir a capa já recuperada após recarregar a
Biblioteca; reiniciar o motor para ativar as correções gerais. Commit contém
este registro, localizar com `git log -1`. Preservar F6 e não iniciar F7.

## Estado anterior — correção da miniatura adaptativa

Branch `main`; base `76e57d1`, árvore limpa antes deste pedido. O proprietário
trouxe a entrega atualizada da Arena e pediu corrigir miniatura/título (item 8),
usando o comando pós-F6 e a captura como contexto. Os demais sete ajustes foram
preservados. SPEC prévia: `specs/f6a-miniatura-adaptativa.md`. F7 não iniciada.

**Investigação:** a base recebida já retirava o antigo teto de 420 px, e seu
cenário de linha 600/coluna 700 já empilhava. Ainda havia uma falha reproduzida
com controles reais: subir a linha de 296 para 304 px fazia a imagem encolher
de 484 para 423 px ao empilhar. A troca usava uma reserva fixa de 66 px e não
comparava a imagem possível em cada disposição. Não atribuir a captura antiga
ao comportamento integral do HEAD recebido nem declarar o teste antigo suficiente.

**Correção:** `biblioteca.js` compara os espaços viáveis lateral/empilhado;
mede título e subtexto na largura da coluna, reservando sua altura natural.
Agrupa medidas/escritas na janela virtual e retira o limite de altura apenas
durante a medição, sem pintar o estado intermediário. Essa retirada evita medir
texto comprimido em zero nas linhas mínimas. O empilhado só é escolhido quando
permite imagem maior; Compacto permanece lateral. CSS mantém 16:9 e padding,
sem teto fixo de imagem ou reserva fixa para o texto. Nenhuma mudança de banco,
backend, preferências, dependências ou dados pessoais.

**Prova executada no Windows, Node v22.12.0, dados descartáveis:**

| Comando | Resultado, saída 0 |
|---|---|
| `npm test` | 232 testes: 226 aprovados, seis ignorados, zero falhas |
| `npm run test:e2e:miniatura` | 4/4 novos grupos Playwright; imagem crescente, título abaixo/sem sobreposição, arraste/slider reais, larguras 180–1100, alturas 64/136/600, título longo/curto, fallback, Compacto, seleção e reload |
| `npm run test:e2e:pos-f6` | 13 cenários, zero falhas |
| `npm run test:e2e:refinamentos` | 9/9, incluindo 5.000 vídeos e conservação da posição/seleção ao mudar altura |
| `npm run test:e2e:resumos` | 7/7, provedor HTTP controlado |
| `npm run test:e2e` | 57/57 CDP |
| `npm run build` | typecheck e build aprovados |
| `npm run verificar` | nove verificações OK, TUDO OK |

Com linha 600 px e coluna 1100 px, mediu-se imagem **905×509 px**, título abaixo
e bloco inteiro dentro da linha. Coluna 700 usa **678×381 px**: depois de atingir
a largura útil da coluna, a imagem precisa parar de crescer para manter 16:9.
Isso é limite geométrico, não teto artificial. Captura após reload inspecionada
visualmente. O novo teste falhou antes da correção pela diminuição da imagem.

O roteiro pós-F6 tinha caminho Linux escolhido sem conferir existência; agora
seleciona um executável existente também no Windows. Seu limite fixo de imagem
maior que 120 px numa linha de 200 foi substituído pela ausência de sobreposição:
nessa coluna, imagem maior cortaria o título/subtexto. A matriz nova exige
crescimento, proporção e limites reais, sem relaxar esses critérios.

Evidências fora do Git em `../Continuidade de Projeto/miniatura-adaptativa-76e57d1/`:
`LEIA-ME.md`, logs finais, `antes/` e `depois/` (capturas e `medidas.json`). Logs
intermediários com falha são diagnóstico, não resultado final.
Não executados: nova regressão Linux, YouTube/LLM reais, alteração do banco pessoal
ou homologação humana. O texto de contexto relata F6 funcionando em uso real;
isso é relato do proprietário, não uma nova geração real nesta rodada.

**Próxima ação:** conferir visualmente na instalação do proprietário após
recarregar a página (ou reconstruir/reiniciar se estiver usando `dist/`), incluindo
seu par altura/largura. Preservar os oito ajustes e não iniciar F7 por inferência.
O commit desta correção contém este registro; consultar `git log -1`.

## Entrega anterior recebida — F6-A da Arena (histórico)

**Branch de trabalho:** `arena/735d302d-contextflow` (a partir de `e11a748d`).
Base local antes desta rodada: `71b64b4`. F7 **não iniciada**, por instrução.

Os oito ajustes pedidos no comando pós-F6 foram implementados com SPEC prévia
em `docs/specs/f6a-ajustes-pos-f6.md`. Nenhum módulo funcional foi reescrito;
uma migração nova (6) entrou só para metadados de cache de miniatura.

| # | Ajuste | Onde |
|---|---|---|
| 1 | Feedback de carregamento | `adicionar-link.js` (estado do botão, `aria-busy`, trava de clique repetido), faixa `#atividade-biblioteca` em `aplicacao.js` |
| 2 | Limpeza do histórico | `DELETE /api/trabalhos/historico` + `GET .../historico/resumo`; painel em Importações |
| 3 | Preferências de leitura | `js/preferencias-leitura.js`, usado pelo painel e pela Biblioteca |
| 4 | Miniaturas | migração 6, `modulos/miniaturas/`, `integracoes/miniaturas.ts`, `GET/POST /api/miniaturas/:id` |
| 5 | Markdown nos resumos | `js/markdown.js` (renderizador próprio, sem HTML), linha e painel |
| 6 | Fonte do resumo | `#diminuir-fonte`/`#aumentar-fonte`/`#restaurar-fonte`, 11–20 px, `--fonte-resumo` |
| 7 | Organização dos controles | grupos seleção / lote / aparência, sem remover botão |
| 8 | Miniatura adaptativa | `data-layout` das medidas reais; sem teto fixo de 420px/55%; lateral ↔ empilhado |

**Decisões que precisam sobreviver à retomada:**

- Limpar histórico **não apaga vídeo, transcrição, resumo nem coleção** — só a
  entrada de fila. Trabalho ativo é recusado (422). O estado "excluído" não
  existe no domínio e não foi inventado.
- "Duplicado" no histórico significa *reimportação da mesma origem*, contada
  por `trabalhos` + `youtube_id`; não é vídeo duplicado (o banco deduplica).
- Miniaturas: o motor continua com `--skip-download`. O que mudou é que a
  **capa** é baixada uma vez, guardada em `<dados>/miniaturas/` e servida por
  `/api/miniaturas/:id`. Sem rede/CDN, o substituto continua sendo a resposta.
- Markdown é conteúdo não confiável: o renderizador nunca usa `innerHTML`.
  HTML do resumo aparece como texto; `javascript:`/`data:` são descartados.
- O layout da miniatura é decidido por medida (`largura da coluna` ×
  `largura que a imagem quer ocupar`), não por breakpoint de tela.

### Correção do item 8 depois do teste do proprietário

O primeiro teste no navegador não reproduziu o cenário real: a coluna de vídeo
estava estreita. Com linha alta e coluna larga, a miniatura parava em 420px
(teto do `clamp`) e, como `55% + gap + texto` sempre cabia, o modo empilhado
nunca era alcançado — sobrava vazio e o título ficava ao lado.

Corrigido: o CSS não impõe mais teto (consome `--miniatura-largura` do JS) e o
JS compara o espaço vertical real com o lateral. Medido: 71→199→348→491→629→758
de largura conforme a linha cresce, empilhando quando o lado a lado limitaria.
O cenário Playwright novo falha com a lógica antiga nos quatro sintomas
relatados e passa com a correção (13 cenários no total).

**Validação desta rodada (Linux, comandos executados e saída 0):**
`npm test` **232 testes, 232 aprovados** (198 anteriores + 34 novos);
Playwright pós-F6 **13/13**; CDP **57/57**; refinamentos **9/9**; resumos F6
**7/7**; `npm run build` e `npm run verificar` (nove OK/TUDO OK) aprovados.
Um teste de integração externo (cache de miniaturas com CDN dublê e limpeza de
histórico com reinício) também passa: 9/9.

**Pendências de homologação (Windows/proprietário):** repetir a matriz acima
na máquina do proprietário; conferir em rede real de YouTube se a cópia local
da capa aparece após a primeira falha de CDN; validar a limpeza de histórico
com o banco pessoal (o teste usa dados descartáveis). O defeito de abertura do
sistema relatado antes **continua sem homologação** e não foi tratado aqui.

---

## Estado anterior — 22/11/2026 — F6

### Correção vigente — LiteLLM local e limites de saída

Base `8434a25`, `main` limpa antes do pedido do proprietário. A captura mostrou
endpoint `http://0.0.0.0:4000`, chave vazia e saída 8192/contexto 16384.
Havia três bloqueios do aplicativo: endereço de escuta rejeitado, exigência de
chave mesmo em proxy sem autenticação e teto de saída 8192/um terço do contexto.

Correção conforme adendo da SPEC F6: normalizar `0.0.0.0` para `127.0.0.1`,
permitir chave opcional em OpenAI compatível, salvar formulário atual antes do
teste de conexão, listar/sugerir modelos e avisar se o nome não consta. OpenAI e
Anthropic oficiais seguem exigindo chave; proxy com autenticação ainda devolve
401/403. HTTP remoto segue rejeitado. Não adicionar `/v1` automaticamente:
preservar o caminho da base informada, compatível com a raiz do LiteLLM consultado.

Saída de 128 a 1.000.000 tokens na UI/API, limitada ao contexto com reserva
`bytes UTF-8 do prompt + 1024` para entrada/margem. Não garante que o modelo
aceite esse valor: usar seus limites reais. Resposta HTTP limitada a 32 MB para
acomodar saídas longas. Sem migração, dependência nova ou mudança nas chaves salvas.

**Prova real executada:** cliente corrigido consultou `/models` no LiteLLM do
PC em loopback, sem chave, e confirmou a lista/modelo `meu-pool`; configuração
em memória com contexto 200000/saída 131072 aceita. Nenhuma geração real foi
solicitada nem configuração pessoal foi substituída. O app já aberto precisa
ser reiniciado e a página recarregada para carregar o backend/JS corrigidos.

Validação desta rodada: `npm test` 198 testes, **192 aprovados, seis ignorados,
zero falhas**; Playwright F6 **7/7** (novo cenário LiteLLM sem chave, normalização,
modelo ausente, sugestões, salvar/testar formulário, reload e geração controlada
com saída 131072). Dois novos testes de integração comprovam limites e auth.
Regressão CDP **57/57**, build/typecheck aprovados e fumaça **nove OK/TUDO OK**;
todos os comandos desta rodada encerraram com saída 0.
Os nove grupos de refinamentos da grade passaram na entrega `8434a25`; não
foram repetidos nesta correção de configuração. Evidências desta rodada em
`../Continuidade de Projeto/f6-litellm-8434a25/`; conexão real separada da geração
com proxy controlado. Geração no LiteLLM real e Linux continuam não executados.

Configuração confirmada para retomar: provedor OpenAI compatível, endpoint
`http://127.0.0.1:4000`, modelo `meu-pool` (ou outro nome listado pelo proxy),
chave vazia no proxy atual sem auth. Clicar Salvar e testar conexão. Informar
contexto/saída conforme o limite real do modelo, sem inferir capacidade do alias.

### Entrega inicial F6 — registro de `8434a25`

**F6 implementada e validada tecnicamente com provedores HTTP controlados no
Windows. Geração em conta/modelo real e homologação humana não executadas.**
Branch `main`; base `9094137` (dimensões da grade já commitadas). A entrega F6
é o commit que contém este registro; localizar com `git log -1` após o commit.

**Autorização:** o proprietário pediu comitar e avançar à próxima fatia, seguido
de continuar. Isso autoriza a F6 e supera a proibição anterior dessa fase.
SPEC fechada antes do código: `specs/f6-resumos.md`, substituindo o rascunho antigo.
Não houve implementação de F7/F8 como fatias completas nem alteração do original
Python. Layout, barra de altura e divisórias redimensionáveis preservados.

### Entrega e decisões

- Configurações de OpenAI, Anthropic, Ollama e OpenAI compatível: modelo,
  endpoint, prompt/versão, contexto/saída, concorrência, timeout e preços opcionais.
  HTTP nativo, sem dependência de produção nova. HTTPS remoto, HTTP só loopback;
  chave vinculada ao provedor/endpoint; redirects proibidos.
- Credencial separada em `ia/secrets.json`, sob a pasta de dados; DPAPI
  CurrentUser no Windows (executado com chave sintética). Configuração comum em
  `ia/config.json`. API não devolve chave, navegador não a persiste. POSIX usa
  0700/0600; essa execução Linux não foi realizada. Segredos/bancos pessoais
  não foram lidos nem adicionados ao Git.
- Seleção na Biblioteca ou vídeo no painel → estimativa conservadora → confirmação
  → fila persistente F4. Sem transcrição: motivo explícito, sem geração fictícia.
  Sem preços: custo desconhecido, não zero. Estimativa inclui até três tentativas
  por chamada; não representa fatura. Mudança de conteúdo/configuração invalida
  confirmação antiga. Geração automática ao importar continua desabilitada,
  orientando usar a Biblioteca para confirmar custos.
- Migração 005, com backup automático antes da alteração: versões/revisões
  preservadas em `resumos`; fonte/configuração imutáveis por trabalho em
  `resumos_execucoes`, sem chave. Resultado/conclusão sob fencing da fila.
  Rollback recusa perda de histórico/trabalhos F6: restaurar o backup anterior.
- Texto longo: divisão por orçamento conservador UTF-8, resumos parciais e
  consolidação com limite de chamadas; falha explícita se não reduzir. HTTP429,
  5xx, rede/timeout: até três tentativas canceláveis; 401/403 não retentam
  automaticamente. Retry manual conserva fonte/modelo aprovados. Reabertura
  recupera snapshot persistido; chamadas podem repetir após interrupção.
- Grade/painel mostram resultado; histórico, cópia e revisão desatualizada.
  Falha nova preserva resumo anterior. Prévia é invalidada após término, evitando
  resumo antigo na grade até reload. Preferências em janela estreita agora
  quebram linhas, sem cortar caminhos/prompt. Configuração geral F8 segue pendente.

### Evidência executada

Windows, Node v22.12.0; dados descartáveis e provedores locais de teste.

| Comando | Resultado real |
|---|---|
| `npm test` | 196 testes: 190 aprovados, seis ignorados, zero falhas; saída 0 |
| `npm run test:e2e` | 57/57 cenários CDP; saída 0 |
| `npm run test:e2e:refinamentos` | 9/9 grupos Playwright; saída 0 |
| `npm run test:e2e:resumos` | 6/6 grupos Playwright F6; saída 0 |
| `npm run build` | typecheck e compilação aprovados; saída 0 |
| `npm run verificar` | nove verificações OK, TUDO OK; saída 0 |

Os 13 testes F6 de integração exercitam contratos HTTP, DPAPI, migração/backup,
confirmação/idempotência, revisão/histórico, map/reduce, timeout/429/5xx/401,
resposta inválida, cancelamento/backoff/retry, concorrência e reabertura do motor.
Playwright usa navegador real com servidor HTTP controlado, **não um LLM real**.
Capturas de estimativa e Configurações estreita também inspecionadas visualmente.
Regressão mantém os 5.000 vídeos sintéticos e controles de dimensão.

Correções durante validação: o teste antigo de migração F5 tinha duas contagens
fixas incompatíveis com a nova migração; ajustadas para as migrações pendentes.
Agregação de filhos da fila limitada a playlist/lote, evitando tratar geração
como importação pai; versão pronta mais recente ganha prioridade na leitura.
Mensagens de cancelamento agora se referem a trabalho, também válidas para IA;
o teste de fencing verifica o código de domínio em vez do gênero da mensagem.
Falha intermediária e resultados finais estão separados nos logs.

Evidências fora do Git: `../Continuidade de Projeto/f6-resumos-9094137/`.
`LEIA-ME.md` identifica logs finais e capturas. Não foi necessário instalar
dependências novas. Não executados: chamadas reais OpenAI/Anthropic/compatível,
modelo Ollama real (sem ambiente/credenciais configurados para esta validação),
regressão Linux, novo YouTube real e homologação humana. Não equivalem a teste
aprovado; continuidade técnica da F6 não encerra esses aceites.

**Próxima ação:** homologar manualmente a interface e, nas Configurações locais,
configurar um provedor/modelo real, testar conexão e gerar um resumo após conferir
estimativa; nunca compartilhar chave no chat. Depois, fechar SPEC da F7 antes
de implementá-la. F7/F8/F9 não foram iniciadas nesta entrega.

## Histórico — estado de 21/11/2026 (superado pelo registro acima)

**F5-UI (reformulação da interface) implementada, testada e commitada.
Homologação humana pendente.** A F6 (IA para resumos) está somente especificada
e é a próxima na sequência do plano, mas o proprietário determinou que
**não** fosse iniciada nesta etapa.

### Rodada vigente — altura deslizante e larguras redimensionáveis

Pedido explícito do proprietário sobre `main`, base `027c7df`, árvore limpa.
Implementação pelo Codex, limitada a dimensões da grade; F6 não iniciada.
SPEC: `specs/f5-ui-dimensoes-grade.md`.

- Altura ampliada de **64 a 600 px**, passo de 1 px, por barra deslizante no
  painel Colunas; padrão 136 px restaurável. Compacto mantém 64 px. Miniatura
  e quantidade de resumo acompanham altura e largura disponíveis.
- Divisórias arrastáveis nos cabeçalhos de dados, com captura de ponteiro,
  setas/Home/End pelo teclado, Escape para cancelar e duplo clique para restaurar
  uma coluna. Botão Restaurar larguras para voltar ao dimensionamento automático.
  Seleção permanece fixa em 46 px. Larguras salvas no objeto de preferências
  visuais existente, compatível com valores anteriores e com colunas ocultas.
- Módulo novo `redimensionamento-colunas.js` cuida apenas dos controles;
  Biblioteca continua dona das medidas/preferências. Sem dependências novas,
  alteração de banco, backend ou conteúdo. Após medidas manuais, a tabela
  respeita essas medidas e pode rolar horizontalmente dentro do viewport.
- Ajustar altura longe do topo mantém o vídeo/posição lógica e a seleção.
  Para isso, os espaçadores da tabela agora atualizam altura da linha e célula,
  e a âncora é preservada durante o reflow. Dados estreitos não esticam as linhas.

**Verificações executadas no Windows (Node v22.12.0):**

| Comando | Resultado |
|---|---|
| `npm test` | 183 testes: 177 aprovados, 6 ignorados, zero falhas; saída 0 |
| `npm run test:e2e` | 57/57 cenários CDP; saída 0 |
| `npm run test:e2e:refinamentos` | 9/9 grupos Playwright; saída 0 |
| `npm run build` | build e typecheck aprovados; saída 0 |
| `npm run verificar` | nove verificações OK, TUDO OK; saída 0 |

Playwright exercitou ponteiro e teclado na barra, extremos 64/600, padrão,
arraste de colunas, limites 80/1200 de apoio, Escape, reload, ocultar/restaurar,
duplo clique, ordenação após resize, leitura e navegação. Rolagem com 5.000
vídeos conservou o vídeo 3.000 no recorte ao alternar alturas, incluindo
64→600 e 600→64. Fixture: 1/5/29 linhas visíveis de resumo em 64/136/600 px,
com imagem proporcional. Dados sintéticos, sem banco pessoal ou serviços externos.

Evidências: `../Continuidade de Projeto/dimensoes-grade-027c7df/`:
`playwright-final.log`, `npm-e2e-final.log`, `npm-test.log`, `npm-build.log`,
`npm-verificar.log`; capturas em `capturas/`. Logs de diagnóstico e `falha-*`
são tentativas intermediárias, não resultado final. Não executados: YouTube real,
provedores de IA e regressão Linux. Nenhuma nova instalação necessária.

**Próxima ação:** homologação humana do controle deslizante e das divisórias.
Outras funcionalidades e F6 exigem nova autorização. Rodadas abaixo são histórico.

### Rodada anterior — refinamentos sobre a entrega atualizada da Arena

**Autorização:** após trazer o repositório atualizado, o proprietário pediu ao
Codex que implementasse os refinamentos combinados. Esse pedido substitui,
para esta tarefa, a atuação apenas documental anterior. F6 continua fora.

Base conferida: `main`, `da4cf1b` (sobre `ef51be9`), sem alterações locais
preexistentes. A entrega da Arena agora está presente, inclusive opções de
transcrição, tratamento de miniaturas, gaveta e controle de altura. Foi
preservada; os ajustes atuais complementam essa entrega.

**O que mudou e por quê:**
- Seleção fixa em 46 px e vídeo logo a seguir: corrigidas as larguras da
  tabela e o `colSpan` dos espaçadores, que ainda declarava oito colunas
  mesmo quando várias estavam ocultas. Uma coluna de leitura absorve a sobra.
- Altura de 88–200 px realmente amplia a leitura: miniaturas de 104–222 px
  de largura, sempre 16:9; resumo cresce de duas para oito linhas visíveis.
  Compacto permanece com 64 px de altura. Nada foi alterado no conteúdo salvo.
- Recolher voltou ao topo junto da marca. Recolhida, a logo é o alvo de
  expansão (36×36 px); hover/foco troca a logo pelo ícone, sem deslocamento.
  Clique, Enter, Espaço, toque e restauração após reload exercitados.
- Corrigido o deslocamento de rolagem por ancoragem nativa no viewport
  virtualizado; teste alcança o vídeo 3.000 em três alturas, preservando seleção.
- Eventos de modo limitados aos botões: o seletor anterior também capturava
  a raiz e redesenhava a grade ao receber cliques de outros controles.

**Validação executada no Windows, Node v22.12.0:**

| Comando | Resultado |
|---|---|
| `npm install` | saída 0; 12 pacotes auditados, zero vulnerabilidades |
| `npm test` | saída 0; 183 testes, 177 aprovados, 6 ignorados, zero falhas |
| `npm run test:e2e` | saída 0; 57/57 cenários CDP |
| `npm run test:e2e:refinamentos` | saída 0; 7/7 grupos Playwright, cliques reais, teclado e toque |
| `npm run verificar` | saída 0; nove verificações aprovadas, `TUDO OK` |
| `npm run build` | saída 0; inclui typecheck sem erros |

Playwright cobre seleção/colunas/espaçadores, crescimento de imagem/texto em
88/136/200 px, compacto, dez ciclos de lateral e reload, hover/foco, rolagem
com 5.000 vídeos, navegação nas três telas, larguras 390/768/960/1366/1920 px,
estados aberto/recolhido no desktop, gaveta e toque. Zero exceções JavaScript.
As falhas iniciais reproduzidas e as capturas comparativas ficam fora do Git em
`../Continuidade de Projeto/refinamentos-ui-da4cf1b/`. Provas finais:
`playwright-final.log`, `npm-e2e-final.log`, `npm-test.log`, `npm-build.log`,
`npm-verificar.log` e capturas em `depois/`. A primeira reprodução conserva
as falhas que motivaram esta fatia; não representa o resultado após as correções.

SPEC: `specs/f5-ui-refinamentos-leitura.md`. Teste Playwright versionado em
`platform/testes/e2e/refinamentos-ui.mjs`, com servidor e banco descartáveis.
Nenhuma dependência nova, migração ou alteração de backend. O banco pessoal
não foi usado. Não executados nesta rodada: YouTube real, provedores de IA e
regressão Linux; fixtures não são prova desses serviços.

**Próxima ação:** homologação visual humana destes refinamentos. Não iniciar
F6 nem outras funcionalidades sem nova autorização. Registros abaixo são
históricos das rodadas anteriores e não redefinem este limite.

### Registro anterior — atualização documental de 21/11/2026

**Novo pedido preparado para a Arena:** o proprietário solicitou um arquivo
de texto para encaminhar, com correções da barra lateral que não reabre,
responsividade/largura, altura ajustável no modo Ampliado, colunas, miniaturas
e duas opções independentes de transcrição (tempos e texto corrido). O arquivo
está na raiz da pasta entregue: `../PEDIDO-PARA-ARENA-CORRECOES-INTERFACE.txt`.
As três imagens fornecidas foram copiadas para
`../Continuidade de Projeto/pedido-correcao-ui-2026-11-21/`.
Playwright em navegador real foi solicitado explicitamente para validar essa
tarefa, complementando a suíte CDP existente. A Arena deve escrever a SPEC
antes de implementar, trabalhar dentro da pasta entregue e seguir suas skills.
**Status:** pedido redigido para envio pelo proprietário; não enviado pelo
Codex, não implementado e não validado. F6 continua fora do escopo.

- **Pedido atual:** manter documentação e continuidade conforme o estado real.
  Codex atua como parceiro de raciocínio; comandos de implementação serão
  preparados com o proprietário para a Arena. Não refazer a revisão visual
  enviada apenas como contexto e não iniciar F6.
- **Relato do proprietário:** a Arena já concluiu a revisão visual/funcional
  descrita no texto anexado, incluindo o pedido de corrigir a barra lateral.
  Isso registra o relato, sem transformar o texto do pedido em evidência de aceite.
- **Fato local:** branch `main`, base desta atualização `2c98678`; não há nova
  alteração local em `platform/` nem commit adicional da Arena identificado
  nesta retomada. A regressão disponível é a da base `0fdf6e8`, abaixo.
  A conclusão da Arena não foi homologada nem revalidada aqui.
- **Correções documentais:** README atualizado de F1 para F5-UI; navegação de
  três telas e decisão SQLite/sem ORM reconciliadas com decisões já registradas;
  arquitetura física, matriz de aceite e limite da F6 alinhados. Nenhuma nova
  funcionalidade ou mudança de escopo foi decidida.
- **Limites da prova:** os 57 E2E não comprovam o acesso real ao botão da barra
  após recolher, pois o teste usa `.click()` programático. A tentativa posterior
  com Agent Browser foi interrompida após o esclarecimento do proprietário e
  seus comandos de reprodução falharam; não comprova defeito nem correção.
  Detalhes em `../Continuidade de Projeto/qualidade-ui-2026-11-21/LEIA-ME.md`.
- **Validação desta alteração documental:** conferência de referências locais,
  confronto com código e logs existentes, `git diff --check`. Suítes não
  reexecutadas: nenhum código, teste, dependência ou contrato foi alterado.
- **Alterações preexistentes preservadas:** ZIP removido da raiz do Git;
  `LEIA-ME.md`, `ESTADO-DA-ENTREGA-19-11-2026.md` e `iniciar.bat` avulsos,
  não versionados. A orientação vigente está nos documentos versionados.
- **Próxima ação:** incorporar a revisão e o relatório da Arena quando
  disponíveis, identificando commit, cenários e evidências; então preparar
  juntos o próximo comando de implementação. Homologação humana pendente.

| Fase | Situação | Commit | Evidência |
|---|---|---|---|
| F1 — fundação | homologada | `9fb9f32` | 38/38 na época |
| F2 — persistência | homologada | — | migrações 001–003 |
| F3 — ingestão real | corrigida no Windows, **aceite humano pendente** | `c6b7db5` | teste real com YouTube |
| F4 — fila persistente | implementada e testada | `5a13b3c` | SIGKILL, lease, fencing |
| F5 — Biblioteca | implementada e testada | `7b58f32` | virtualização, filtros, lote, coleções |
| **F5-UI** — reformulação | **implementada, aguardando homologação** | `9e7ce02`, `3db2e48`, `909843a`, `6d571c3`, `0b9a9bd`, `978401d` | **57/57 E2E** |
| F6 — IA para resumos | especificada, **não implementada** | `d9ef6a6` (spec) | — |

### Revisão local — Windows, base `0fdf6e8`

Repositório conferido em `Desktop/projeto/contextflow2`, branch `main`.
Revisão documental e regressão executadas após a reformulação; nenhum código
do produto ou layout foi alterado nesta revisão. F6 permanece sem implementação.

| Comando executado | Resultado real (Node v22.12.0, Windows) |
|---|---|
| `npm install` | saída 0; dependências atualizadas, 10 pacotes auditados, zero vulnerabilidades |
| `npm test` | saída 0; 183 testes: 177 aprovados, 6 ignorados, zero falhas |
| `npm run test:e2e` | saída 0; 57/57 cenários aprovados em navegador real |
| `npm run verificar` | saída 0; nove verificações OK, `TUDO OK` |
| `npm run build` | saída 0; inclui `npm run typecheck`, sem erros |

Os seis testes ignorados usam scripts de shell/shebang incompatíveis com Windows;
não são seis aprovações. Volume exercitado no E2E: 5.004 vídeos, 23 linhas no DOM;
120 quadros com mediana 16,7 ms, p95 16,8 ms e máximo de 27 linhas.
Dados descartáveis em `platform/testes/.tmp`, sem uso do banco pessoal.

Evidências externas: `../Continuidade de Projeto/revisao-f5-ui-0fdf6e8/`
contém os cinco logs completos e capturas geradas pela suíte. São provas da
revisão indicada, não de futuras alterações. Importações contra YouTube real
**não executadas nesta revisão**: a regressão usa processos/fixtures controlados;
a prova anterior da F3 não foi repetida. Homologações humanas continuam pendentes.

**Divergências encontradas na retomada:**
- `LEIA-ME.md` avulso, não versionado, aponta para `~/contextflow/`, caminho
  inexistente nesta máquina. Não seguir esse redirecionamento nem alterar o
  original Python em `Desktop/contextflow`. O arquivo foi preservado.
- A pasta de continuidade só continha evidências anteriores à F5-UI; a revisão
  acima e o índice externo agora identificam a base atual.
- Na revisão anterior, o escopo canônico enumerava quatro telas e banco/ORM a definir; a SPEC
  F5-UI e a implementação usam três telas, leitura integrada e SQLite já decidido.
  Divergência reconciliada na atualização documental atual com as decisões
  já registradas, sem retirar capacidades de leitura previstas para V1.
- A descrição antiga das capturas em `docs/mockups/evidencia/` afirma 5.000
  vídeos e 1.667 resumos, mas `biblioteca-com-resumos.png` exibe seis resultados.
  Essa captura não comprova o volume anunciado. O volume foi comprovado
  separadamente no E2E desta revisão; as métricas históricas de 1.667 resumos
  não foram reproduzidas.

As próximas ações vigentes estão no início deste documento. F6 não deve ser
iniciada; a sequência do plano mestre não constitui nova autorização.

### Registro anterior — Linux, Node v22

```
npm test          183/183
npm run test:e2e   57/57
npm run verificar TUDO OK
npm run build     OK
npm run typecheck  0 erros
npm run build      OK
```

Os antigos 157 testes e 26 cenários do Windows correspondem à F4, não à
suíte atual. A contagem Windows desta revisão está registrada acima.

### O que a F5-UI mudou

Reformulação centrada na Biblioteca, a partir dos dois mockups do proprietário
(guardados em `docs/mockups/`, com as capturas PNG). A spec está em
`docs/specs/f5-ui-reformulacao.md`.

- **Biblioteca** vira a área de trabalho: linhas de 136 px com miniatura de
  148×83 e **resumo legível na própria linha**, com limite de linhas e "ver
  mais". Alterna para 64 px no modo compacto.
- **Colunas configuráveis** (canal, duração, adicionado, estado, resumo,
  estado do resumo), persistidas em `localStorage`. Colunas são distintas de
  filtros e de ordenação — o painel diz isso explicitamente.
- **Painel sobreposto** de leitura, aberto só por botão explícito na miniatura
  (nunca ao selecionar linha). Traz título, miniatura, canal, duração, datas,
  coleções, link original, resumo completo e transcrição com timestamps
  clicáveis. Fechar devolve ao mesmo contexto.
- **Árvore lateral** (Canais, Playlists, Data de importação, Minhas coleções)
  com contadores e seleção que filtra pelas mesmas rotas. A barra recolhe de
  256 px para 56 px.
- **Janela "Adicionar link"** com validação local e envio para a importação
  que já existia — não há segundo mecanismo.
- **A tela "Leitura" deixou de existir** como aba: foi absorvida pela linha e
  pelo painel. `#leitura` redireciona para `#biblioteca`, para link antigo
  não quebrar.

### Adições ao backend (todas aditivas)

| Rota / campo | Por quê |
|---|---|
| `GET /api/biblioteca/:id/resumo` | a interface precisa **exibir** resumo; o contrato só expunha `temResumo`. Leitura pura: a F6 é quem escreve. |
| `GET /api/biblioteca/meses` | agrupar por mês no banco; derivar de uma página de 500 itens daria contagem errada. |
| `importadoDe` / `importadoAte` em `GET /api/biblioteca` | recorte real por data para a árvore. Quem não passa continua vendo tudo. |

### Defeitos encontrados e corrigidos nesta etapa

1. **Interface destruída no working tree.** A entrega anterior do Codex
   removeu 24 elementos que o JS consome e a própria tag
   `<script type="module" src="/js/aplicacao.js">`. Medido: 5/27 cenários E2E.
   As alterações foram descartadas e a árvore voltou a verde.
2. **Virtualizador calculando a janela errada.** A altura da linha estava
   copiada em JS (168 px) e no CSS (136 px). As duas fontes divergiram e a
   lista pulava ao rolar. A altura agora é **lida da variável CSS**
   `--altura-linha`.
3. **Janela limitada pelo total da consulta**, não pela quantidade já
   paginada: o render pedia índices inexistentes e a lista embaralhava.
4. **`hidden` sem efeito** em elementos com `display: grid/flex` declarado —
   o painel e a janela apareciam por cima da tela. Regra `[hidden]` global.
5. **Canal duplicado** na linha e resumo aparecendo em duas colunas ao mesmo
   tempo. Cada informação tem um lugar só.

### Pendências conhecidas

- **Homologação humana da F5-UI** e da F3 (teste real de YouTube no Windows).
- F6 (resumos por IA) especificada, não implementada. O botão "Gerar resumo"
  aparece **desabilitado com o motivo visível**.
- Drag-and-drop na árvore: deliberadamente fora (futuro).
- Os mockups em HTML usam Tailwind via CDN e **não abrem sem rede**; os PNG
  são a referência confiável e foram gerados compilando o Tailwind localmente.

## Comandos (a partir de `platform/`)

| Comando | Para quê |
|---|---|
| `npm install` | dependências de desenvolvimento |
| `npm run dev` | servidor de desenvolvimento |
| `npm run build` | typecheck + `dist` |
| `npm start` | execução do build |
| `npm test` | unidade + integração (183; 6 ignorados no Windows) |
| `npm run test:e2e` | navegador real via CDP (57) |
| `npm run verificar` | fumaça de endpoints e estáticos |
| `npm run typecheck` | só tipos |

`CONTEXTFLOW_PORTA`, `CONTEXTFLOW_HOST`, `CONTEXTFLOW_DADOS` e
`CONTEXTFLOW_YTDLP` controlam o motor. Ver `docs/03-arquitetura-e-contratos.md`
e `platform/src/motor/src/nucleo/configuracao.ts`.

## Rodada de 21/11/2026 — correções pontuais pedidas pelo proprietário

**Implementadas e validadas tecnicamente. Homologação humana pendente.**
SPEC: `docs/specs/f5-ui-correcoes-2026-11-21.md`. Pedido de origem:
`Continuidade de Projeto/PEDIDO-PARA-ARENA-CORRECOES-INTERFACE.txt`.

| # | Defeito | Causa raiz | Correção |
|---|---|---|---|
| 1 | Barra recolhe e não reabre | botão dentro de `.marca` era empurrado para x=49 numa barra de 56 px, fora da área visível; rótulo era texto solto, impossível de ocultar | botão no pé da barra, visível nos dois estados, com `aria-expanded`; rótulo em `<span>` |
| 2 | Faixa morta à direita | `.tela` com `max-width` sem centralização | `margin-inline: auto` |
| 3 | Sem ajuste de altura | não existia | controle no painel de colunas, 88–200 px, fonte única na variável CSS |
| 4 | "Resumo" aparecia desmarcado; vazio de 218 px | `resumo-estado` ausente da lista de colunas ocultas; `table-layout: fixed` distribuía a sobra no checkbox | seletor incluído; `.col-selecao` com largura fixa; piso da tabela acompanha as colunas visíveis |
| 5 | Transcrição em faixa estreita | coluna de tempo fixa, sem leitura contínua | duas opções independentes; nada do conteúdo muda |
| 6 | Miniatura quebrada | sem tratamento de `error` | fallback com proporção preservada na lista e no painel |
| 7 | **Achado na validação:** sem navegação abaixo de 900 px | CSS previa `data-barra-mobile`, nada o definia; não havia botão | botão de menu, véu, Esc e fechamento ao escolher a tela |

**Números desta máquina (Linux, Node v22.22.3):**

```
npm test            183/183
npm run test:e2e     57/57
npm run verificar    TUDO OK
npm run typecheck    0 erros
npm run build        OK
```

Mais 6 suítes Playwright desta tarefa (barra, transcrição, altura, miniatura,
gaveta, responsividade geral) — todas OK. O detalhamento está na SPEC §3–§4.

**Ressalvas registradas:** as miniaturas foram exercitadas com respostas
controladas por `page.route` (dublê), não contra o YouTube real; a importação
real segue não executada nesta máquina; a homologação visual é do proprietário.

Playwright entrou como **dependência de desenvolvimento** (`1.56.1`), a pedido
explícito do proprietário. Não há dependência nova de produção.

## Histórico

### Sessões anteriores a 21/11/2026

Base documental: ZIP `ContextFlow_Pacote_Execucao_V1 (1).zip` (18/11/2026).
O projeto original em `../contextflow/` permanece **intacto e somente
leitura** — nenhuma escrita foi feita nele.

| Fase | Commit | O que entregou |
|---|---|---|
| F1 | `9fb9f32` | monólito modular, contratos, servidor HTTP, UI mínima |
| F2 | — | SQLite com `node:sqlite`, migrações 001–003 |
| F3 | `c6b7db5` | yt-dlp, transcrições com tempo, leitor |
| F4 | `5a13b3c` | fila persistente, lease, fencing, retry, playlist |
| F5 | `7b58f32` | Biblioteca com virtualização, filtros, lote, coleções |
| F6 | `d9ef6a6` | apenas a especificação |

Ambiente do proprietário: Windows/PowerShell, Node v22.12.0, yt-dlp 2026.03.17,
Chrome real via CDP. Nenhum login, cookie, chave ou token foi usado nas
validações.

**Decisões que continuam valendo:** monólito modular; `node:sqlite` (o
`better-sqlite3` não instala em árvore limpa); sem etapa de build no frontend
(JS puro em módulos ES servido pelo motor); sem Whisper na V1; chat/RAG só na
V2.
