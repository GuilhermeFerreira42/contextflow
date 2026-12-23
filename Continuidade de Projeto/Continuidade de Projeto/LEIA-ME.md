# Retomada vigente — quatro fatias de interface — 23/12/2026

Pedido do proprietário: implementar, nesta ordem e com commits separados,
(1) vídeos das coleções expandidas na lateral sem F5, (2) filtro exclusivo da
lateral preservando `#busca`, (3) menu de contexto reutilizável e (4) modo
`grade` sem nova requisição. SPECs em `docs/specs/`:
`2026-12-23-colecoes-lateral-videos.md`,
`2026-12-23-filtro-exclusivo-lateral.md`,
`2026-12-23-menu-contexto.md` e `2026-12-23-modo-grade.md`.

Branch `arena/149091ac-contextflow`, base `c9320a7`; sem PR, sem merge e sem
push não autorizado. **As fatias 3 e 4 estão implementadas, validadas
tecnicamente e com checkpoints locais criados.** O aceite humano no Windows
permanece pendente.

### Fatia 4 — modo `grade`

O contêiner `#grade-biblioteca` renderiza `itensVisiveis()` completo em cards
responsivos, sem a janela virtual nem uma segunda lista. A alternância preserva
array, cursor, filtros e seleção, sem nova requisição de lista. Cards reutilizam
miniatura, leitura confirmada, barra de lote e menu de contexto; o sentinel usa
o mesmo `carregarMais()` e a preferência é persistida em
`contextflow.biblioteca.visual`.

Validação da fatia 4: typecheck, `node --check`, `npm test` 574/574, build,
fumaça, **11/11 cenários de `modo-grade`** e **30/30 comandos E2E** passaram.
Logs em `modo-grade-2026-12-23/evidencias/`.

### Fatia 3 — menu de contexto reutilizável

O componente compartilhado `menu-contexto.js` atende grade e nós de vídeo da
lateral com itens/submenus assíncronos, tokens contra respostas antigas,
teclado, Escape com foco restaurado, retry e fechamento por clique fora,
rolagem ou redimensionamento. As ações reutilizam seleção, lote, leitura,
cópia, geração e sincronização de coleções; o menu nativo de coleções continua.

Remoção individual usa o diálogo e `POST /api/biblioteca/lote` com
`acao: 'remover'`; desvincular não apaga o vídeo. Links externos são validados
e “Abrir no YouTube” é omitido sem URL válida. A suíte nova tem 13 cenários.

Validação da fatia 3: typecheck, `node --check`, `npm test` 574/574, build,
fumaça e **29/29 comandos E2E** passaram. Logs em
`menu-contexto-2026-12-23/evidencias/`.

### Fatia 2 — filtros exclusivos da lateral

Ao clicar em um nó, a árvore limpa canal, playlist, coleção e data antes de
aplicar o novo recorte. Busca, filtros do painel, ordenação e seleção por IDs
são preservados, sem eventos `change` artificiais. “Ver todos” usa um callback
próprio e limpa somente os recortes da organização; **Limpar filtros** continua
limpando tudo. A suíte `filtro-organizacao.mjs` cobre 6 cenários e uma única
recarga por clique.

Validação da fatia 2: typecheck, `npm test` 574/574, build, fumaça e **28/28
comandos E2E** passaram. Logs em `filtro-organizacao-2026-12-23/evidencias/`.

### Fatia 1 — checkpoint `fc590a1`

`sincronizarColecoes()` chama
`arvoreUI.carregar({recarregarColecoes: true})`. Somente nós de coleção
expandidos são invalidados e relidos; nós recolhidos mantêm cache e não geram
requisição. Respostas antigas de cargas substituídas são descartadas. A suíte
`sincronizacao-colecoes.mjs` passou de 10 para 12 cenários.

Validação da fatia 1: typecheck, 574/574 testes, build, fumaça e suíte 12/12.
Duas rodadas completas anteriores tiveram 26/27 suítes cada: `resultado-importacao`
ficou 7/8 e passou 8/8 isoladamente; `resumos` ficou 8/9 e passou 9/9
isoladamente. Logs em `colecoes-lateral-videos-2026-12-23/evidencias/`.

Próxima ação: aceite humano no Windows e, somente com nova autorização, push,
PR ou merge. Aceite humano no Windows não foi executado.

---

# Retomada anterior — sincronização das coleções entre os módulos — 23/12/2026

Última mudança de código: esta fatia (interface: `sincronizarColecoes` e os
callbacks dos módulos da Biblioteca, árvore, linhas provisórias e "Adicionar
link"; nova suíte E2E com 10 cenários). Branch `arena/149091ac-contextflow`,
criada a partir de `c90f8ad` (merge da PR #4); sobre o commit `0cd007e` (a
fatia da ordem da tela); sem PR, sem merge. A SPEC é
[`docs/specs/2026-12-23-sincronizacao-colecoes-interface.md`](../../docs/specs/2026-12-23-sincronizacao-colecoes-interface.md);
a seção canônica é a primeira de
[`docs/estado-atual.md`](../../docs/estado-atual.md).

Pedido do proprietário (23/12/2026): "As coleções não ficam sincronizadas
entre os módulos da interface sem recarregar a página (F5)." As coleções são
a mesma informação na árvore "Minhas coleções", no filtro "Coleção", no bloco
"Coleções" da barra de seleção e na janela "Adicionar link". Criar, renomear,
esvaziar, excluir e adicionar ou retirar vídeos deve atualizar esses lugares
sem F5.

O que existe: `sincronizarColecoes()` em `aplicacao.js` é a fonte única. Ela
lê as opções da Biblioteca, a árvore e a janela "Adicionar link" em paralelo;
com `vinculos: true` (esvaziar ou excluir), recarrega também a grade. Os
seletores preservam a coleção enquanto ela existe e voltam à primeira opção
quando ela some. Se a lista estava filtrada por uma coleção excluída, o filtro
cai para "Todas" e a grade é recarregada. O chip do filtro ativo acompanha o
nome novo depois de uma renomeação. Não há mudança no motor, nas rotas ou no
modelo de dados.

Validação no código desta fatia (dados descartáveis; provedores controlados;
nenhum serviço, modelo ou chave real):

- `npm run typecheck` 0; `npm test` 574/574, 0 ignorados; `npm run verificar`
  "TUDO OK"; `npm run build` OK.
- `npm run test:e2e:sincronizacao-colecoes` 10/10 em Chromium real, sem
  recarregar a página. Com os cinco módulos JS anteriores à correção, a mesma
  suíte aprova 2/10.
- `npm run test:e2e:selecao-resultados` 15/15 em três execuções seguidas.
- Rodada final completa: 27 suítes — 26 Playwright (266 cenários) e o runner
  CDP (57) —, 0 falhas, com `TZ=America/Sao_Paulo`.

Uma rodada intermediária, com uma versão mais ampla do redesenho dos chips,
teve 13/15 em `selecao-resultados` (dois cenários). O redesenho foi
restringido ao filtro de coleção; a rodada final acima é a do código
entregue. Os logs dessa tentativa ficam em
`evidencias/rodada-interrompida/`.

Pendências: (1) aceite do proprietário no Windows, com o roteiro abaixo; (2)
as pendências anteriores continuam — `reasoning_content`, modo verboso do
registro de chamadas, `estado-leitura` dependente da hora local e a corrida
conhecida de `resumos-f6`. Fora desta fatia, o anel de foco claro e espesso
em "Resumo (padrão)" a 1440 px e sua ausência a 390 px continua sem causa
estabelecida; a exclusão das branches `arena` já mescladas e o envio do
`.txt` capturado anteriormente também continuam pendentes.

Roteiro de homologação no Windows (Prompt de Comando, em `platform`):

1. `git pull` e `npm run dev`.
2. Na Biblioteca, criar uma coleção pelo bloco **Coleções** e conferir, sem
   F5, que ela aparece na árvore, no filtro "Coleção" e em **Adicionar link**.
3. Criá-la também pela árvore e renomeá-la com a coleção escolhida no filtro:
   o nome novo aparece nos seletores, no bloco e no chip do filtro.
4. Adicionar e retirar vídeos; esvaziar a coleção pela árvore. As contagens e
   a grade filtrada acompanham a mudança.
5. Excluir a coleção selecionada na árvore e, depois, outra coleção escolhida
   só no seletor do filtro. Ela some de todos os lugares; o filtro volta a
   **Todas**, a grade é recarregada e a seleção da coleção é limpa.
6. Conferir que nenhuma ação exigiu F5 e que o console não mostrou exceção
   JavaScript.

Evidências (fora do Git):
`Continuidade de Projeto/Continuidade de Projeto/sincronizacao-colecoes-2026-12-23/`.

---

# Retomada anterior — ordem da tela na cópia e na exportação — 22/12/2026

Última mudança de código: este commit (motor: `GET /api/biblioteca/ids` na
ordem da listagem; interface: `ordem-da-tela.js` e `idsNaOrdemDaTela`; 28
testes). Branch `arena/149091ac-contextflow`, criada a partir de `c90f8ad`
(merge da PR #4); sem PR. A SPEC é
[`docs/specs/2026-12-22-ordem-da-tela-na-selecao.md`](../../docs/specs/2026-12-22-ordem-da-tela-na-selecao.md);
a seção canônica é a primeira de
[`docs/estado-atual.md`](../../docs/estado-atual.md).

Pedido do proprietário (22/12/2026): a cópia e a exportação da seleção devem
seguir **a ordem da tela** — a ordem em que os vídeos aparecem na grade
quando ele clica, com a ordenação que a grade está usando. Trocar a ordenação
depois de marcar muda a ordem da cópia. Vídeo selecionado que o filtro
esconde não está na tela: vai para o fim, na ordem em que foi marcado. Com
menos de dois selecionados nada é pedido ao motor; se o pedido da ordem
falhar, nada é copiado nem baixado e a linha de status diz o motivo.

O que existe: no motor, `listarIds` (SQLite e memória) devolve os IDs na
mesma ordem de `consultar` (`ordemDaListagem`, fonte única do `ORDER BY`),
com `ordenacao` e `ordenacaoDirecao` validadas; na interface,
`ordem-da-tela.js` (puro), `idsNaOrdemDaTela()` em `selecao-resultados.js` e
`copiarSelecao`/`exportarSelecao` em `biblioteca.js` enviando os IDs na ordem
da tela.

Validação no código deste commit: `npm run typecheck` 0; `npm test` 574/574
(28 testes novos); `npm run verificar` "TUDO OK"; `npm run build` OK; `npm run
test:e2e:exportar-selecao` 20/20; `npm run test:e2e:selecao-resultados` 15/15;
`npm run test:e2e:barra-e-leitura` 21/21. Rodada completa de regressão: 25
suítes Playwright (256 cenários) e o runner CDP (57), 0 falhas, com
`TZ=America/Sao_Paulo`.

Pendências: (1) aceite do proprietário no Windows, com o roteiro abaixo; (2)
as pendências anteriores continuam — `reasoning_content`, modo verboso do
registro de chamadas, `estado-leitura` dependente da hora local e a corrida
conhecida de `resumos-f6` no cenário "Repetir pelo cartão".

Roteiro de homologação no Windows (Prompt de Comando, em `platform`):

1. `git pull` e `npm run dev`.
2. Na Biblioteca, marcar três vídeos de baixo para cima (o último da tela
   primeiro) e clicar em **Copiar**: colar em um editor de texto mostra os
   blocos na ordem de cima para baixo da tela.
3. Com os mesmos vídeos marcados, clicar no cabeçalho "Vídeo" (ordena por
   título) e clicar em **Copiar** de novo: os blocos saem na ordem nova e a
   seleção continua a mesma.
4. Ordenar por "Situação do resumo" e copiar: a ordem segue a coluna.
5. Marcar um vídeo, filtrar por um canal que não o mostra e marcar outro:
   **Copiar** traz primeiro o que está na tela e depois o que ficou fora.
6. **Exportar** com vários: os arquivos dentro do ZIP seguem a ordem da tela
   (o Explorador de Arquivos lista por nome).

Evidências (fora do Git):
`Continuidade de Projeto/Continuidade de Projeto/ordem-da-tela-2026-12-22/`.

---

# Retomada anterior — copiar e exportar a seleção da Biblioteca — 22/12/2026

Última mudança de código: este commit (motor: leitura em lote do conteúdo da
seleção; interface: botões "Copiar" e "Exportar", menus, texto puro sem DOM,
ZIP próprio; 33 testes). Branch `arena/149091ac-contextflow`, criada a partir
de `c90f8ad` (merge da PR #4); sem PR. A SPEC é
[`docs/specs/2026-12-22-copiar-exportar-selecao.md`](../../docs/specs/2026-12-22-copiar-exportar-selecao.md);
a seção canônica é a primeira de
[`docs/estado-atual.md`](../../docs/estado-atual.md).

Pedido do proprietário (22/12/2026): dois botões divididos ao lado das ações
da seleção, no padrão de "Gerar resumos". "Copiar" copia o texto puro do
resumo (padrão) ou da transcrição de todos os selecionados, cada bloco com o
título e separado por uma linha em branco. "Exportar" oferece Resumo /
Transcrição e um rádio TXT / MD (o marcado vira o padrão persistido; marcar
não exporta); 1 selecionado gera um arquivo, mais de 1 geram um ZIP com um
arquivo por vídeo. Vale a seleção inteira; quem não tem o conteúdo é pulado e
o resultado diz quantos entraram, quantos foram pulados e por quê. A ordem,
que era a dos IDs, passou a ser a da tela (ver a retomada vigente acima).

O que existe: `POST /api/biblioteca/conteudo` (só leitura, teto de 5.000 IDs
por requisição); `porVideos` nos repositórios de resumos e de transcrições e
`titulosPorIds` no da Biblioteca; na interface, `texto-puro.js`,
`exportar-selecao.js`, `zip.js` e `menu-selecao.js`, ligados em
`biblioteca.js`; `formatoExportacao` em `contextflow.biblioteca.visual`.

Validação no código deste commit: `npm run typecheck` 0; `npm test` 546/546
(33 testes novos); `npm run verificar` "TUDO OK"; `npm run build` OK; `npm run
test:e2e:exportar-selecao` 16/16 em duas execuções; `npm run
test:e2e:barra-e-leitura` 21/21. Rodada completa de regressão: 25 suítes Playwright (252 cenários) e o runner CDP (57), 0 falhas, com `TZ=America/Sao_Paulo`.

Pendências: (1) aceite do proprietário no Windows, com o roteiro abaixo; (2)
as pendências anteriores continuam — `reasoning_content`, modo verboso do
registro de chamadas, `estado-leitura` dependente da hora local e a corrida
conhecida de `resumos-f6` no cenário "Repetir pelo cartão".

Roteiro de homologação no Windows (Prompt de Comando, em `platform`):

1. `git pull` e `npm run dev`.
2. Na Biblioteca, marcar 1 vídeo com resumo e clicar em **Copiar**: a linha
   de status diz "Copiado 1 vídeo."; colar em um editor de texto mostra o
   título, uma linha em branco e o resumo em texto puro, sem marcação.
3. Clicar na seta de **Copiar** e escolher **Transcrição**: o texto colado
   tem uma linha por trecho, com `[mm:ss]` (ou `[h:mm:ss]` acima de uma
   hora).
4. Marcar 3 vídeos, sendo 1 sem resumo, e clicar em **Exportar**: baixa
   `contextflow-resumos-AAAAMMDD-HHMM.zip`; a linha diz "Exportados 2 de 3
   vídeos. 1 sem resumo foi pulado."; abrir o ZIP no Explorador de Arquivos
   e conferir um arquivo por vídeo, com o título no começo.
5. Com 1 vídeo marcado, abrir a seta de **Exportar**, marcar **MD** (o menu
   não fecha e nada baixa) e clicar em **Exportar**: baixa
   `Titulo do video - resumo.md`, com `# Título` e o Markdown original.
   Recarregar a página: MD continua marcado.
6. Marcar só vídeos sem resumo e clicar em **Copiar** ou **Exportar**: nada
   é copiado nem baixado e a linha explica o motivo.

Evidências (fora do Git):
`Continuidade de Projeto/Continuidade de Projeto/copiar-exportar-selecao-2026-12-22/`.

---

# Retomada vigente — streaming visual da geração de resumo — 21/12/2026

Última mudança de código: este commit (motor: leitura em fluxo e prévia
efêmera; interface: bloco de prévia no painel e faixa no cartão; 42 testes).
Branch `arena/149091ac-contextflow`, criada a partir de `c90f8ad` (merge da
PR #4); sem PR. A SPEC é
[`docs/specs/2026-12-21-streaming-visual-do-resumo.md`](../../docs/specs/2026-12-21-streaming-visual-do-resumo.md);
a seção canônica é a primeira de
[`docs/estado-atual.md`](../../docs/estado-atual.md).

Pedido do proprietário (21/12/2026): mostrar a geração do resumo acontecendo
ao vivo em exatamente dois lugares — a área RESUMO do painel de leitura e o
cartão de Acompanhamento —, sem barra de progresso nem porcentagem para o
resumo, sem congelar a Biblioteca, sem tela nova e sem streaming dentro da
grade da Biblioteca.

O que existe: `stream: true` só nos formatos OpenAI e compatível; leitura do
fluxo em `resumos/fluxo.ts`; prévia efêmera em memória por trabalho
(`resumos/previa.ts`), lida por `GET /api/trabalhos/:id/previa?desde=`; o
motor não grava mais `progresso` para resumo. No painel, um bloco de prévia
acima do resumo já pronto (etapa e tempo, faixa fixa de duas linhas, texto
final em texto puro só na consolidação ou na chamada única; Markdown só
quando pronto). No cartão, faixa e situação com etapa e tempo, sem barra e
sem porcentagem, com anúncios de leitor de tela só para mudança de etapa e
fim. Tabela de Importações e faixa da Biblioteca sem barra para resumo.
Grade, abas, transcrição e resumo anterior não são redesenhados por pedaço.

Validação no código deste commit: `npm run typecheck` 0; `npm test` 513/513
(42 testes novos); `npm run verificar` "TUDO OK"; `npm run build` OK; `npm run
test:e2e:fluxo` 6/6 em quatro execuções seguidas; `npm run test:e2e:estilos`
6/6; runner CDP 57/57. Rodada completa de regressão: 24 suítes Playwright
(236 cenários) e o runner CDP (57), 0 falhas, com `TZ=America/Sao_Paulo` (a
`estado-leitura` depende da hora local).

Pendências: (1) aceite do proprietário no Windows; (2) decidir, com SPEC
própria, o que fazer com `reasoning_content`; (3) decidir o que fazer com o
modo verboso do registro de chamadas; (4) a suíte `estado-leitura` depende da
hora local e a `resumos-f6` tem uma corrida conhecida no cenário "Repetir
pelo cartão" — nenhuma das duas foi corrigida nesta fatia.

Evidências (fora do Git):
`Continuidade de Projeto/Continuidade de Projeto/streaming-visual-resumo-2026-12-21/`.

---

# Retomada vigente — captura do `reasoning_content` — 21/12/2026

Última mudança de código: este commit (motor: captura opcional do texto de
raciocínio; 8 testes de integração); a anterior é `078460c` (documentação do
registro de chamadas) e `ad34f87` (motor do registro). Branch
`arena/031ac07a-contextflow`; sem PR. A SPEC é
[`docs/specs/2026-12-21-captura-do-reasoning-content.md`](../../docs/specs/2026-12-21-captura-do-reasoning-content.md);
a seção canônica é a primeira de
[`docs/estado-atual.md`](../../docs/estado-atual.md).

Pedido do proprietário (21/12/2026): saber se o `reasoning_content` das
respostas sem texto final contém o resumo pronto ou só o raciocínio. Ele não
quer depender de desativar o raciocínio nem alterar o LiteLLM. Pediu uma
captura opcional, temporária, só para esta investigação.

O que existe: `CONTEXTFLOW_SALVAR_RACIOCINIO=1` liga a captura; qualquer
outro valor, ou a ausência da variável, deixa tudo como antes. Com ela
ligada, cada resposta classificada `so_raciocinio` grava
`<pasta de dados>/logs/raciocinio-<AAAAMMDD-HHMMSS UTC>-<8 hex>.txt` com o
texto de `message.reasoning_content` (ou `message.reasoning`) sem alteração;
a chave configurada, se aparecer, vira `[redigido]`; o console avisa ao
iniciar. Classificação, erro, repetições, Biblioteca e `resumos.jsonl` não
mudam.

Validação no código deste commit: `npm run typecheck` 0; `npm test` 471/471
(8 testes novos em `testes/integracao/captura-raciocinio.test.ts`); `npm run
verificar` "TUDO OK"; `npm run build` OK; runner CDP 57/57; 23 suítes
Playwright com 217 cenários, 0 falhas. App real (`npm run dev`, pasta de
dados descartável, provedor HTTP controlado): com a variável, um `.txt` de
30 400 bytes com o texto exato e erro `resumo_so_raciocinio`; sem a
variável, nenhum `.txt` e nenhum aviso.

Pendências: (1) o proprietário gerar uma vez com a variável ligada e enviar
o `.txt` de `%APPDATA%\ContextFlow\logs`; (2) decidir depois, com SPEC
própria, se o campo passa a ser aceito como resumo ou se haverá uma segunda
chamada; (3) decidir o que fazer com o modo verboso do registro; (4) aceite
humano dos três pedidos de 21/12/2026.

Evidências (fora do Git):
`Continuidade de Projeto/Continuidade de Projeto/captura-raciocinio-2026-12-21/`.

---

# Retomada anterior — registro das chamadas ao provedor de resumos — 21/12/2026

Seguimento no mesmo dia: captura do `reasoning_content` (seção acima).

Última mudança de código: `ad34f87` (motor: registro em arquivo das chamadas
ao provedor, com `pedido` e `formato`; 8 testes de integração); a anterior é
`5ac2e1d` (SPEC) e, antes dela, `a85b351` (exemplo LiteLLM, script de
validação, documentação e continuidade do pedido de "Raciocínio nos resumos").
Branch `arena/031ac07a-contextflow`; sem PR. A SPEC é
[`docs/specs/2026-12-21-diagnostico-das-chamadas-ao-provedor.md`](../../docs/specs/2026-12-21-diagnostico-das-chamadas-ao-provedor.md);
a seção canônica é a primeira de
[`docs/estado-atual.md`](../../docs/estado-atual.md).

Pedido do proprietário (21/12/2026, depois de a falha `resumo_vazio` se
repetir em um vídeo de 42 min): gerar um log para saber o que está
acontecendo. Escolheu a opção (c): formato da resposta e dados do pedido, com
arquivo de log, mais um modo temporário mais verboso, só para esta
investigação. Na entrega, ficaram sem resposta: onde o app roda e qual
preferência estava ativa na tentativa (depois se soube: Windows 11, terminal
com `npm run dev`, preferência "Padrão do provedor").

O que existe: `<pasta de dados>/logs/resumos.jsonl`, uma linha JSON por
chamada ao provedor, com os metadados técnicos do console mais `pedido`
(bytes do prompt, limite de saída, ordem e etapa) e `formato` (nomes das
chaves da resposta e da mensagem, modelo e id respondidos).
`CONTEXTFLOW_LOG_RESUMOS` ausente ou `verboso` (padrão nesta entrega)
acrescenta `detalhe` com o formato completo da resposta (caminhos com tipo e
tamanho, sem valores), o `usage` e os cabeçalhos; `padrao` grava só o
diagnóstico. O arquivo nunca recebe transcrição, prompt, raciocínio, texto da
resposta, corpo de erro nem credenciais.

Validação no código de `ad34f87`: `npm run typecheck` 0; `npm test` 463/463
(8 testes novos em `testes/integracao/registro-chamadas.test.ts`); `npm run
verificar` "TUDO OK"; `npm run build` OK; runner CDP 57/57; 23 suítes
Playwright com 217 cenários, 0 falhas. App real (`npm run dev`, pasta de dados
descartável, provedor HTTP controlado): uma linha por chamada nas três formas
(200 sem texto com conteúdo em campo desconhecido, 200 só com raciocínio, 200
com texto), sem conteúdo no arquivo.

Evidências (fora do Git):
`Continuidade de Projeto/Continuidade de Projeto/diagnostico-chamadas-2026-12-21/`.

Pendências: (1) o proprietário gerar uma vez com a captura ligada e enviar o
`.txt` (seção acima); (2) decidir o que fazer com o modo verboso depois da
investigação (padrão volta a `padrao` ou o `detalhe` é removido); (3) aceite
humano dos pedidos de 21/12/2026.

---

# Retomada anterior — raciocínio nos resumos e contrato com o proxy LiteLLM — 21/12/2026

Última mudança de código: `5feb3c6` (só teste: `resumos-f6` espera a resposta
de `/api/resumos/gerar` antes de ler a fila); a anterior é `3a0c32d`
(interface e Playwright) e `9be3441` (motor). Branch
`arena/031ac07a-contextflow`; sem PR; aceite humano pendente. A SPEC é
[`docs/specs/2026-12-21-raciocinio-nos-resumos-litellm.md`](../../docs/specs/2026-12-21-raciocinio-nos-resumos-litellm.md);
a seção canônica, com resultados medidos e limites, é a primeira de
[`docs/estado-atual.md`](../../docs/estado-atual.md).

Pedido do proprietário (21/12/2026): preferência global "Raciocínio nos
resumos" com "Padrão do provedor" e "Desativar raciocínio"; contrato
explícito e validado com o proxy LiteLLM; classificação correta das respostas
do provedor; implementação modular; 11 testes obrigatórios e Playwright em
navegador real; exemplo sanitizado do proxy; script para o proprietário
validar a integração real.

Fatias (um commit cada): SPEC `78c7db4`; motor `9be3441`; interface e
Playwright `3a0c32d`; `5feb3c6` (só teste); este commit (exemplo LiteLLM,
script de validação, documentação e continuidade).

Validação no código de `5feb3c6`: `npm run typecheck` 0; `npm test` 455/455
(11 testes novos de integração); `npm run verificar` "TUDO OK"; `npm run
build` OK; runner CDP 57/57; 23 suítes Playwright com 217 cenários, 0
falhas. `test:e2e:raciocinio` 6/6. Laboratório com LiteLLM 1.114.2 e destino
HTTP controlado: 18/18 verificações do gancho com `drop_params: false` e
`true`.

Evidências (fora do Git):
`Continuidade de Projeto/Continuidade de Projeto/raciocinio-litellm-2026-12-21/`
— `laboratorio/` (gancho validado, destino controlado, configurações e
verificações) e `evidencias/` (log da rodada completa, verificações 18/18,
saídas do script de validação e capturas).

Limites: os testes usam provedor controlado; o contrato foi validado contra o
LiteLLM 1.114.2 com destino controlado; o destino real do proprietário é
validado pelo script entregue (`platform/exemplos/litellm/validar_contrato.py`);
a versão do LiteLLM do proprietário é desconhecida; os parâmetros que desligam
o raciocínio são por destino e não são universais; grupos curinga (`*`) não
são verificáveis na pré-checagem. A lista completa está na seção canônica.

---

# Retomada anterior — barra de ferramentas e ações de leitura — 20/12/2026

Última mudança de código: `20cddbc` (leitura em lote, fatia 4 do pedido de
20/12/2026); esta atualização é só de documentação (fatia 5). Branch
`arena/031ac07a-contextflow`, enviada ao GitHub; sem PR. A SPEC é
[`docs/specs/2026-12-20-barra-de-ferramentas-e-acoes-de-leitura.md`](../../docs/specs/2026-12-20-barra-de-ferramentas-e-acoes-de-leitura.md);
a seção canônica, com resultados medidos e limites, é a primeira de
[`docs/estado-atual.md`](../../docs/estado-atual.md); o roteiro de
homologação é
[`docs/roteiro-homologacao-2026-12-20.md`](../../docs/roteiro-homologacao-2026-12-20.md).

Pedido do proprietário (20/12/2026), em seis grupos: barra de ferramentas em
uma linha; "Copiar" ao lado de "ver resumo completo"; marcar como lido sem
piscar; leitura em lote com um controle compacto "Leitura"; remoção da frase
"As ações incluem todos os IDs selecionados, inclusive fora do filtro atual.";
e a validação com dados descartáveis, capturas, resultados reais, limitações,
roteiro de homologação, documentação e um commit por fatia.

Fatias (um commit cada): SPEC `e934389`; fatia 1 `7f091b3` (barra em uma
linha, níveis 0 a 6, e remoção da frase — grupos 1 e 5); fatia 2 `a573de9`
("Copiar" na linha do resumo — grupo 2); fatia 3 `4873fd1` (marcar como lido
sem piscar, falha reconciliada, aviso flutuante — grupo 3); `3cbb8f7` (só
teste: a suíte `duplicados-e-notificacoes` passou a esperar o fechamento do
painel de notificações em vez de conferir um único instante); fatia 4
`20cddbc` (`POST /api/biblioteca/lido` e menu "Leitura" — grupo 4); fatia 5
(documentação, este registro e o roteiro — grupo 6).

Validação no código de `20cddbc`: `npm run typecheck` 0; `npm test` 444/444
(11 testes novos de integração do lote); `npm run verificar` "TUDO OK";
`npm run build` OK; runner CDP 57/57; 22 suítes Playwright com 211 cenários,
0 falhas (23 suítes e 268 aprovações no total); `test:e2e:barra-e-leitura`
21/21 e `test:e2e:duplicados-e-notificacoes` 14/14.

Evidências (fora do Git):
`Continuidade de Projeto/Continuidade de Projeto/barra-e-leitura-2026-12-20/`
— `REGISTRO.txt` (investigação e fatias 1 a 4), `investigacao/` (roteiros de
medição e relatórios JSON) e `capturas/` (barra nas oito larguras com e sem
seleção, menu "Leitura", cópia, marcar como lido e lote).

Limites: só Chromium headless em Linux; yt-dlp e provedor de IA dublês; a
cópia depende de contexto seguro (`127.0.0.1`/`localhost`); com seleção, 1366
e 1280 px ficam no nível 4 da barra desde que o controle "Leitura" foi
acrescentado; o lote é uma transação por requisição (bloco de 5.000). A
lista completa está na seção canônica.

Próxima ação: o proprietário roda o roteiro de homologação e dá o aceite dos
seis grupos. O aceite da F8 (quatro fatias) e o da F7 continua pendente; no
Windows, repetir o item 14 do vídeo da F8 com toque real e a validação com
yt-dlp e provedor reais.

---

> Registro de 20/12/2026 (fim do dia): a situação vigente é a do topo deste arquivo (barra de ferramentas e ações de leitura). A seção abaixo (vídeo de pré-homologação da F8) passa a ser registro: o vídeo continua disponível e o aceite da F8 segue pendente.

# Registro — vídeo de pré-homologação da F8 — 20/12/2026

Código inalterado: a última mudança de código é `a5acd5b` (F8, fatia 4) e o
último commit é `efefd22` (documentação), branch
`arena/031ac07a-contextflow`; sem PR. Em 20/12/2026 o proprietário pediu um
vídeo para assistir e conferir os 14 itens das quatro fatias da F8 e autorizou
a gravação. O vídeo foi gravado e montado; este registro e a seção canônica em
[`docs/estado-atual.md`](../../docs/estado-atual.md) entram em um commit só de
documentação.

Entrega (fora do Git):
`Continuidade de Projeto/prehomologacao-f8-2026-12-20/gravacao/prehomologacao-contextflow-f8-2026-12-20.mp4`
— 9:20, 1440×1000, 25 fps, 14 capítulos, sha256
`f3c0e8901013f208b5fd4e54c137896c28e5c4a5439117bed6f2d7ee270415d3`. Placar: 14
de 14 capítulos, 290 verificações, 0 erros de página; conferência automática do
MP4 em 12 de 12 testes. Ao lado: `indice-capitulos.txt`, `conferencia.json`,
`conferencia-folha.jpg`, `conferencia-quadros/`, `roteiro.md`, `LEIA-ME.txt`,
`gravacao/gravacao.mjs` e `gravacao/montar.py`.

Ambiente: Linux, Node v22.22.3, Chromium headless 158, yt-dlp e provedor de IA
simulados, dados descartáveis. O capítulo 14 usa toque emulado e não prova o
Chrome no Windows do proprietário.

Durante a gravação só o gravador foi corrigido (tentativa 1: 13/14, ordem dos
itens da playlist no capítulo 09; tentativa 2: 14/14, substituída por dois
ajustes visuais nos capítulos 03 e 14; tentativa 3: entregue). As observações
não alteradas estão na seção canônica.

Próxima ação: o proprietário assiste ao vídeo e confere os 14 itens; o aceite
das quatro fatias e o da F7 continua pendente. No Windows, repetir o item 14
com toque real e a validação com yt-dlp e provedor reais.

---

> Registro de 20/12/2026: a situação vigente é a do topo deste arquivo (vídeo de pré-homologação da F8); a seção abaixo (verificação do sistema inteiro e diagnóstico da falha de resumos) passa a ser registro.

# Retomada vigente — verificação do sistema inteiro e diagnóstico da falha de resumos — 19/12/2026

Código inalterado: a última mudança de código é `a5acd5b` (F8, fatia 4), branch
`arena/031ac07a-contextflow`, enviada ao GitHub; sem PR. O proprietário clonou
a branch no Windows 11, viu o resumo do vídeo de 19/12/2026 como "Falhou" ("O
provedor recusou o pedido…") enquanto Configurações dizia "Conexão aceita pelo
endpoint… Modelos: meu-pool.", enviou o log do LiteLLM e pediu a verificação do
sistema inteiro. Este registro e a seção canônica em
[`docs/estado-atual.md`](../../docs/estado-atual.md) entram em um commit só de
documentação.

Conclusão: o sistema está funcionando e não há regressão no código. O 400 vem
da NVIDIA (`Function id '948fe171-…': DEGRADED function cannot be invoked`,
função em estado DEGRADED na NVIDIA Cloud Functions; o mesmo function id e o
mesmo modelo `nvidia/nemotron-3-ultra-550b-a55b` foram relatados por outro
usuário em 19/12/2026). O LiteLLM não repetiu (`should_retry_this_error`) e
não tem fallback. O ContextFlow recebe 400, marca o trabalho como falho com
"O provedor recusou o pedido…" e oferece "Repetir", sem nova tentativa
automática; o teste de conexão só lista modelos (`GET /models`).

Validação em Linux (Node v22.22.3, Chromium headless 158, provedor HTTP
controlado): typecheck, 433 testes, fumaça e build OK; 22 suítes E2E com 260
de 260 cenários aprovados. Limites: a Arena não alcança o LiteLLM, a NVIDIA nem
o banco do proprietário; o mouse real não foi refeito nesta rodada.

`provedores.ts` está idêntico à base `be4f903` e a F8 não tocou
`modulos/resumos/`. Não há teste automatizado que devolva 400 do provedor; a
reprodução com o corpo exato do log está na seção canônica.

Próxima ação: o proprietário ajusta o pool do LiteLLM (`meu-pool`) e investiga
a função da NVIDIA com um agente na própria máquina; o roteiro, o contrato do
ContextFlow com o provedor e as fontes estão na seção "Verificação do sistema
inteiro e diagnóstico da falha de resumos" de `docs/estado-atual.md`. O aceite
das quatro fatias e o da F7 continua pendente.

---

> Registro de 19/12/2026: a situação vigente é a do topo deste arquivo (verificação do sistema inteiro e diagnóstico da falha de resumos); a seção abaixo (F8, fatia 4) passa a ser registro.

# Retomada vigente — F8, fatia 4: arrastar a linha inteira e o cabeçalho para reordenar colunas — 19/12/2026

Base `49812df` (fatia 3), branch `arena/031ac07a-contextflow`, enviada ao
GitHub; sem PR. Última das quatro fatias autorizadas pelo proprietário
(problema 1). A [SPEC da fatia 4](../../docs/specs/f8-arrastar-colunas.md) foi
escrita antes de qualquer mudança de comportamento; implementação, testes,
validação, documentação canônica e este registro entram em um único commit.

O que mudou: no painel Visualização o arrasto começa em qualquer ponto da
linha, exceto sobre a caixa de marcar e os botões; no cabeçalho da tabela
começa em qualquer ponto, com limiar de 6 px separando clique (continua
ordenando) de arrasto, e a borda direita continua só redimensionando. Durante
o arrasto do cabeçalho a ordem é aplicada na hora (cabeçalho, linhas, lista e
preferência); Escape, `pointercancel` e perda da captura devolvem a ordem
inicial. A linha e o cabeçalho têm `touch-action: none`. O cenário E2E do
toque em tela estreita, que falhava no Chrome do proprietário, foi corrigido:
era expectativa errada do teste.

Validação em Linux (Node v22.22.3, Chromium headless 158): 433 testes
aprovados e nenhum ignorado, 22 execuções de E2E com 259 de 260 cenários
aprovados na primeira passada (`ordem-colunas` 16/16, era 11/12); typecheck,
build e fumaça OK. A única falha, `resultado-importacao` 7/8, é instabilidade
preexistente (2 falhas em 10 execuções com esta fatia; 1 em 10 na base
`49812df`, mesmo cenário) e não foi investigada.

Mouse real: 11/11 cenários com eventos de ponteiro do sistema (XTEST em Xvfb
`:99`), em uma janela do QtWebEngine 6.140.1 (Chromium 140). O Chromium do
Playwright não tem X11 ("headless shell"), por isso a troca. Só o mouse foi
exercitado com entrada real; o toque segue coberto por CDP na suíte E2E.

Limitações: nenhum serviço real; só Linux, Windows não executado; o
navegador do mouse real não é o Chrome do proprietário; `typecheck` não cobre
o JavaScript da interface; com o painel aberto em tela pequena, a rolagem do
painel começa fora das linhas.

Evidências (fora do Git): `f8-fatia4-2026-12-19/` — `e2e-logs/` (saída das 22
execuções e das falhas de `resultado-importacao`), `testes/` (saídas de
`npm test`, fumaça e build) e `mouse-real/` (roteiro, log e duas fotos do
display).

Próxima ação: as quatro fatias do pedido de 19/12/2026 estão entregues; falta
o aceite do proprietário. A aceitação da F7 continua pendente e intocada.

---

# Retomada vigente — F8, fatia 3: vídeo que já existe e notificações separadas — 19/12/2026

Base `92c59f3` (fatia 2), branch `arena/031ac07a-contextflow`, enviada ao
GitHub; sem PR. Terceira das quatro fatias autorizadas pelo proprietário
(problemas 4 e 5). A
[SPEC da fatia 3](../../docs/specs/f8-duplicado-e-notificacoes-separadas.md) foi
escrita antes de qualquer mudança de comportamento; implementação, testes,
validação, documentação canônica e este registro entram em um único commit.

O que mudou: a janela Adicionar link (tipo "Vídeo") avisa antes de enfileirar
quando o vídeo já está na Biblioteca ("Este vídeo já está na Biblioteca:
“Título”." e botão "Adicionar mesmo assim"; o segundo envio enfileira); ao
terminar, a Biblioteca mostra "“Título” já estava na Biblioteca." com "Abrir na
Biblioteca" e não duplica linha; a notificação diz "Já estava na Biblioteca"
("O vídeo já estava na Biblioteca. Nenhum vídeo novo foi adicionado.") ou, se o
vídeo foi completado agora, "Importação concluída" ("O vídeo já estava na
Biblioteca e foi atualizado."); em Importações, a linha e o selo dizem "Já
estava na Biblioteca", com contadores de adicionados, já existiam, atualizados
e falharam em playlist e lote, e "Sem vídeo" no lugar de "null". O painel de
notificações tem filtros Todas, Importações e Resumos, com não lidas por grupo
(também no rótulo do sino) e etiqueta com ícone por tipo.

Validação em Linux (Node v22.22.3, SQLite 3.51.3, Chromium headless 158,
provedor HTTP controlado, ingestão simulada): 433 testes aprovados e nenhum
ignorado (7 novos), 22 execuções de E2E com 255 de 256 cenários aprovados — a
única falha é "Arrastar por toque em tela estreita" em `ordem-colunas`, que
também ocorre na base `e8e5b76` e na máquina do proprietário (assunto da fatia
4); typecheck, build e fumaça OK. Uma execução de `npm test` logo depois do
lote de E2E acusou 1 falha sem a saída capturada; as execuções seguintes
passaram 433/433 e a falha não foi reproduzida nem identificada (pendência de
investigação).

Dois defeitos da fatia 1 apareceram na validação e foram corrigidos: "Mostrar"
levava ao vídeo errado quando um lote era anunciado em dois ciclos (a posição
guardada ficava velha); e a lista ficava em branco quando uma rolagem chegava
com um quadro de desenho pendente (a janela antiga era desenhada e nada mais a
corrigia). O primeiro tem cenário que falha sem a correção; o segundo, um
roteiro de depuração cujos registros diferem com e sem a correção (o estado
final e o código de saída são os mesmos). Detalhes no
[estado canônico](../../docs/estado-atual.md) e na SPEC (§7.2).

Limitações: nenhum serviço real; só Chromium headless em Linux; Windows não
executado; a consulta prévia da janela Adicionar link vale para o tipo "Vídeo"
(a lista colada não é conferida antes de enfileirar); `typecheck` não cobre o
JavaScript da interface.

Evidências (fora do Git): `f8-fatia3-2026-12-19/` — `capturas/` (suítes nova,
de atualização da Biblioteca e de estado de leitura), `e2e-logs/` (saída das 22
execuções) e `depuracao/` (roteiro que comprova a correção da janela virtual e
o log da falha sob carga antes do ajuste do teste).

Próxima ação: fatia 4 (problema 1), na mesma branch e sem pausar. A fatia 4
precisa tentar entrada de mouse real (xdotool/Xvfb ou equivalente) e dizer com
clareza se não for possível. A aceitação da F7 continua pendente e intocada.

---

> Registro de 19/12/2026: a situação vigente é a do topo deste arquivo (F8, fatia 4); a seção abaixo (F8, fatia 3) passa a ser registro.

# Retomada vigente — F8, fatia 2: estado de leitura e coluna "Resumo em" — 19/12/2026

Base `b5010f7` (registro do pedido de 19/12/2026), sobre a fatia 1 `404343e`,
branch `arena/031ac07a-contextflow`, enviada ao GitHub; sem PR. Segunda das
quatro fatias autorizadas pelo proprietário (problemas 2 e 6). A
[SPEC da fatia 2](../../docs/specs/f8-estado-de-leitura-e-resumo-em.md) foi
escrita antes de qualquer mudança de comportamento; implementação, testes,
validação, documentação canônica e este registro entram em um único commit.

O que mudou: cada vídeo tem estado de leitura gravado (`videos.lido_em`,
migração 9), marcado só manualmente pelo botão da linha ou do painel de
leitura (`PATCH /api/biblioteca/:id/lido`, idempotente; abrir o painel não
marca), com ponto discreto no título e filtro "Leitura" (Não lidos / Lidos). A
coluna "Resumo em" mostra a data e a hora em que o resumo exibido ficou pronto,
com valor gravado em `videos.resumo_em` por gatilhos do banco (a mesma regra
que decide o texto de "Conteúdo do resumo"), ordenável (sem resumo no fim nas
duas direções, com posição calculada pelo motor) e filtrável por período
(Hoje, Última hora, Intervalo). A coluna entra logo depois de "Conteúdo do
resumo" (decisão do proprietário) e no painel Visualização; quem já tem ordem
gravada recebe a coluna nova nesse lugar, sem desmontar a ordem, e as demais
colunas que faltarem continuam indo para o fim.

Validação em Linux (Node v22.22.3, Chromium headless 158.0.8127.0, provedor
HTTP controlado, ingestão simulada): 426 testes aprovados e nenhum ignorado (12
novos e 2 do laço sobre `CAMPOS_ORDENACAO`), 21 suítes E2E com 240 de 241
cenários aprovados — a única falha é "Arrastar por toque em tela estreita" em
`ordem-colunas`, que também ocorre na base `e8e5b76` neste ambiente e na
máquina do proprietário (assunto da fatia 4); typecheck, build e fumaça OK.

Limitações: nenhum serviço real; só Chromium headless em Linux; Windows não
executado; a suíte nova não cobre tela estreita; `typecheck` não cobre o
JavaScript da interface; em 1440×1000 a coluna "Resumo em" fica fora da área
visível (tabela de 1.404 px em 1.146 px visíveis; a rolagem horizontal já
existia nessa largura) e tudo cabe sem rolagem a partir de cerca de 1.700 px
de janela. Detalhes no [estado canônico](../../docs/estado-atual.md) e na SPEC
(§7).

Evidências (fora do Git): `f8-fatia2-2026-12-19/` — `capturas/` (oito capturas
da suíte nova) e `e2e-logs/` (saída das 21 suítes).

Próxima ação: fatia 3 (problemas 4 e 5), depois a fatia 4 (problema 1), na
mesma branch e sem pausar. A fatia 4 precisa tentar entrada de mouse real
(xdotool/Xvfb ou equivalente) e dizer com clareza se não for possível. A
aceitação da F7 continua pendente e intocada.

---

> Registro de 19/12/2026: a situação vigente é a da seção acima (F8, fatia 2).

# Retomada vigente — F8, fatia 1: a Biblioteca se atualiza por linha — 19/12/2026

Base `e8e5b76` (entrega do vídeo da F7), branch `arena/031ac07a-contextflow`,
enviada ao GitHub; sem PR. Em 19/12/2026 o proprietário autorizou a execução
autônoma, em quatro fatias, dos sete problemas que relatou: 3 e 7 nesta fatia,
2 e 6 na fatia 2, 4 e 5 na fatia 3, 1 na fatia 4. A
[SPEC da fatia 1](../../docs/specs/f8-atualizacao-biblioteca-por-linha.md) foi
escrita antes de qualquer mudança de comportamento; implementação, testes,
validação, documentação canônica e este registro entram em um único commit.

O que mudou: o vídeo novo entra na posição que a ordenação manda, sem
recarregar a lista (`GET /api/biblioteca/posicao`, mesmos filtros e ordenação
da listagem), com destaque de 2,6 s quando está na área visível, aviso com
"Mostrar" quando está fora dela e o aviso "Abrir na Biblioteca" quando o
filtro o esconde; cada item de playlist ou lote entra assim que termina; a
faixa de atividade mostra os números do lote ("3 de 6 importados, 1 já
existia") e sai 6 s depois do último trabalho ativo; resumo concluído
atualiza só a linha do vídeo; a grade deixa de carregar a transcrição ao ler
o resumo (`?desatualizado=1` só no painel de leitura).

Validação em Linux (Node v22.22.3, Chromium headless 158.0.8127.0, provedor
HTTP controlado, ingestão simulada): 412 testes aprovados e nenhum ignorado
(22 novos), 20 suítes E2E com 229 de 230 cenários aprovados — a única falha é
"Arrastar por toque em tela estreita" em `ordem-colunas`, que também ocorre
na base `e8e5b76` neste ambiente e na máquina do proprietário (assunto da fatia
4); typecheck, build e fumaça OK. Medição com 1.200 vídeos: lote de 6 passou
de 48 para 28 pedidos à API e de 4 para 0 recargas da lista; 5 resumos, de 73
para 28 pedidos e de 5 para 0 recargas; lote com a lista no meio, de 37 para
26, sem mover o vídeo que estava em leitura.

Limitações: nenhum serviço real; medido só no Chromium headless em Linux;
Windows não executado; `typecheck` não cobre o JavaScript da interface; a
medição mostra este ambiente, não a máquina do proprietário. Detalhes no
[estado canônico](../../docs/estado-atual.md) e na SPEC (§7).

Evidências (fora do Git): `f8-fatia1-2026-12-19/` — `capturas/` (quatro
capturas da suíte nova), `e2e-logs/` (saída das 20 suítes) e `medicao/`
(`medicao-antes.json`, `medicao-depois.json`, `medir.mjs`).

Próxima ação: fatia 2 (estado por vídeo: problemas 2 e 6), depois as fatias 3
e 4, na mesma branch e sem pausar. A fatia 4 precisa tentar entrada de mouse
real (xdotool/Xvfb ou equivalente) e dizer com clareza se não for possível. A
aceitação da F7 continua pendente e intocada.

---

> Registro de 19/12/2026: a situação vigente é a da seção acima (F8, fatia 1).

# Retomada vigente — F7 do pedido: selecionar todos os resultados, subtítulo, notificações e modularização — 18/12/2026

Base `6ce8dcb` (ajustes da revisão F6), branch `arena/031ac07a-contextflow`,
enviada ao GitHub; sem PR. A
[SPEC F7](../../docs/specs/f7-selecao-resultados-notificacoes.md) foi
implementada em `3bfbc90` (SPEC), `2beb8bf` (subtítulo), `3120426` (seleção),
`d80d151` (notificações no motor), `34fd0d7` (alinhamento de testes), `9e66b0d`
(notificações na interface e módulos), `c892de3` e `1463204` (testes); a
documentação canônica e este registro entram no commit da entrega.

O que mudou: a caixa do cabeçalho seleciona o conjunto inteiro da consulta
(`GET /api/biblioteca/ids`), sem carregar linhas; o subtítulo da Biblioteca saiu
e o cabeçalho ficou sem vão; há notificações persistentes (migração 8) com sino
logo após a busca, painel com contador de não lidas, "Ver trabalho" com a linha
destacada, preferência "Manter/Remover após abrir" e remoção só depois de
navegar com sucesso; persistência, painel e eventos de notificação estão em
módulos separados e `aplicacao.js` só coordena.

Validação em Linux (Node v22.22.3, Chromium headless 141, provedor HTTP
controlado, ingestão simulada), sobre `164629b`, duas execuções completas
seguidas: 390 testes aprovados e nenhum ignorado, 19 suítes E2E aprovadas (222
cenários), entre elas `selecao-resultados` 15/15 e `notificacoes` 13/13;
typecheck, build e fumaça OK.

Limitações: nenhum serviço real; medido só no Chromium 141 em Linux; Windows
não executado; `typecheck` não cobre o JavaScript da interface; dois
comportamentos anteriores não foram alterados (o texto "null" em item de
playlist/lote sem vídeo na Biblioteca e "1 vídeos carregados" com um único
resultado). Detalhes no [estado canônico](../../docs/estado-atual.md) e na SPEC
(§9).

Evidências (fora do Git): `../prehomologacao-f7-2026-12-18/` — MP4 de
pré-homologação (13 capítulos, 5:59), `indice-capitulos.txt`,
`conferencia.json`, `gravacao/`, `validacao-final-1-falha-notificacoes/`,
`validacao-final-2-cdb4a8f/`, `validacao-final-3-164629b-a/` e `-b/`,
`repeticoes/` e `observacoes/`.

Próxima ação: aceite do proprietário; decidir sobre PR; decidir sobre o texto
"null" (SPEC, §9.8). A "F7 — Leitura avançada" do plano mestre e a F8 continuam
não iniciadas.

---

# Histórico — ajustes da revisão F6: ordem, título e situação do resumo — 18/12/2026

> Registro de 18/12/2026: na época a branch não estava enviada ao GitHub e F7/F8
> não tinham sido iniciadas. A situação vigente está na seção acima.

Base `1dff9fe` (entrega da F6, sobre `be4f903`, PR #3), branch
`arena/031ac07a-contextflow`, **não enviada ao GitHub**. A
[SPEC dos ajustes](../../docs/specs/f6-ajustes-ordem-ordenacao-situacao.md) foi
implementada em `1ec532c` (SPEC), `e9985d1` (ordem das colunas), `54fe00f`
(ordenação por título) e `7d4d9b8` (filtro "Situação do resumo"); a validação
completa, a documentação canônica e este registro entram no commit da fatia 4.

O que mudou: o cartão de acompanhamento sai da frente enquanto o painel
Filtros ou Visualização está aberto (em tela estreita ele cobria controles do
painel); o cabeçalho "Vídeo" inteiro ordena por título, sem faixa morta ao lado
da divisória de redimensionamento; o filtro "Resumo" (Com resumo / Sem resumo)
saiu e no lugar fica "Situação do resumo", com "Todos" mais Pronto, Gerando,
Falhou e Sem resumo, o mesmo critério do selo e da ordenação, e chip
"Situação do resumo: …". O motor não mudou; a API continua aceitando
`temResumo`, mas nenhuma tela o envia.

Validação em Linux (Node v22.22.3, Chromium headless 141, provedor HTTP
controlado, ingestão simulada), sobre a árvore final: 351 testes aprovados e
nenhum ignorado, 57/57 CDP e 16 suítes E2E aprovadas (137 cenários); typecheck,
build e fumaça OK.

Limitações: nenhum serviço real; medido só no Chromium 141 em Linux;
`typecheck` não cobre o JavaScript da interface; dois comportamentos anteriores
não foram alterados (o virtualizador congela a posição no primeiro evento que
agenda o redesenho; a linha fica 1 px mais alta por um quadro quando a
miniatura é refeita). Detalhes no
[estado canônico](../../docs/estado-atual.md).

Evidências (fora do Git): `../revisao-f6-ajustes-2026-12-18/` — `capturas/`,
`typecheck.log`, `npm-test.log`, `build.log`, `verificar.log`,
`validacao-resumo.txt`, `e2e-resumo.txt`, `e2e-<suíte>.log` e
`relatorio-entrega.md`.

Próxima ação: aceite do proprietário; decidir sobre envio ao GitHub e PR;
autorizar ou não o vídeo de pré-homologação. F7 e F8 não foram iniciadas.

---

# Histórico — regressão de estilos, filtros, colunas e importações — 18/12/2026

Base `contextflow_node` em `be4f903` (PR #3), branch `arena/031ac07a-contextflow`,
**não enviada ao GitHub**. A
[SPEC F6](../../docs/specs/f6-regressao-estilos-filtros-colunas-importacoes.md)
foi implementada e está toda em `1dff9fe` neste clone. Registro corrigido em
18/12/2026: os commits `1a9ee48`, `1171e4e`, `bcf9780` e `a0449d7` citados
antes não existem aqui (o ambiente foi recriado no meio do trabalho).

O que mudou: opções de estilo que não desaparecem com motor antigo ou
configuração salva inválida; filtro de situação do resumo com regra única; ordem
das colunas no painel Visualização; resultado de playlist/lote por categoria
real, com "Lendo playlist · N itens encontrados" sem percentual e resumo
automático com resultado próprio; appearance progressiva na Biblioteca, com
aviso quando o filtro esconde o vídeo novo; e extração dos módulos de
importação, entradas, linhas provisórias e faixa de atividade.

As fatias 1 a 3 estão em um único commit: o ambiente foi recriado no meio do
trabalho e os commits e logs de E2E da primeira sessão não existem neste clone.
As mudanças estavam preservadas na árvore de trabalho.

Validação em Linux (Node v22.22.3, Chromium headless 141, provedor HTTP
controlado, ingestão simulada), sobre a árvore final: 351 testes aprovados e
nenhum ignorado, 57/57 CDP e 16 suítes E2E aprovadas (187 cenários); typecheck,
build e fumaça OK.

Limitações: nenhum serviço real; medido só no Chromium 141 em Linux;
`typecheck` não cobre o JavaScript da interface; carga paralela não repetida
depois da correção das corridas (antes dela, 1 de 12 execuções de
`test:e2e:resumos` falhou com duas suítes em paralelo). Detalhes no
[estado canônico](../../docs/estado-atual.md).

Evidências (fora do Git): a pasta `../revisao-f6-2026-12-18/` **não existe
neste ambiente** (perdida na recriação). A validação foi repetida sobre
`1dff9fe` antes dos ajustes (typecheck, 351 testes, build, fumaça,
`ordem-colunas` 10/10 e `filtro-situacao` 9/9) e de novo depois deles, com as
16 suítes e a suíte CDP aprovadas — evidências em
`../revisao-f6-ajustes-2026-12-18/`.

Próxima ação: aceite do proprietário; decidir sobre envio ao GitHub e PR;
autorizar ou não o vídeo de pré-homologação. F7 e F8 não foram iniciadas.

---

# Histórico — revisão da Biblioteca e de Importações — 17/12/2026

Base `contextflow_node` em `a49a506` (contém `e4dd546`), branch
`arena/db2acea9-contextflow`, integrada em `contextflow_node` pelo PR #3. A
[SPEC da revisão](../../docs/specs/f6-revisao-biblioteca-importacoes.md) foi
implementada em quatro fatias de código: motor (`6c99999`), proteção do estilo
padrão (`a516f77`), interface (`1d285f3`) e testes (`81447a9`); a SPEC está em
`1e6bd10` e a documentação em `3468453`.

O que mudou: seletor de resumo (Todos, Com resumo, Sem resumo) que vale para o
conjunto inteiro; "Limpar filtros" ao lado de "Filtros", visível com qualquer
filtro ativo e sem perder a seleção; ordenação nos sete cabeçalhos de dados, com
indicador desenhado por CSS; "Abrir na Biblioteca" nas ações de Importações; e,
quando o motor não informa o estilo padrão, erro recuperável em vez de gerar em
Personalizado sem avisar.

Causa do item 1 (estilo padrão não salvo na prévia ao vivo), confirmada: o motor
da prévia tinha sido iniciado em 14/12, antes da entrega de 16/12, e seguia com
o código anterior em memória. Depois de reiniciar a instância, a mesma gravação
é aceita e persistida.

Validação em Linux (Node v22.22.3, Chromium headless 141, provedor HTTP
controlado, ingestão simulada), sobre o código de `81447a9`: 322 testes
aprovados e nenhum ignorado, 57/57 CDP, Playwright 10/10 em
`test:e2e:revisao` e todas as suítes existentes aprovadas; typecheck, build e
fumaça OK.

Limitações: nenhum serviço real; medido só no Chromium 141; `typecheck` não
cobre o JavaScript da interface; `test:e2e:leitura` tem falha intermitente
anterior a esta entrega. Detalhes no
[estado canônico](../../docs/estado-atual.md).

Evidências (fora do Git): `../revisao-biblioteca-f6/` — resumo em
`00-resumo-validacao.log`, logs `01`–`06` e `e2e-*.log`, capturas em
`evidencias/`. Registro de leitura:
`revisao-biblioteca-f6-81447a9/LEIA-ME.md`.

Próxima ação: aceite do proprietário. F7 e F8 não foram iniciadas.

---

# Histórico — estilo padrão e escolha de resumo — 16/12/2026

Base `contextflow_node` em `eb14dd9` (contém `4c1d302`), branch
`arena/db2acea9-contextflow`. A [SPEC de estilo padrão e escolha de resumo](../../docs/specs/f6-estilo-padrao-e-selecao-resumos.md)
foi implementada em três fatias: motor (`dd762c8`), interface (`5ad6e4f`) e
validação Playwright (`c4425de`); a documentação foi atualizada em `7f0d873` e
nos commits seguintes desta rodada.

O que mudou: preferência global de estilo em Configurações; botão dividido na
Biblioteca e no painel (ação principal com o padrão, seta com o catálogo);
checkbox e seletor de estilo em "Adicionar link", válidos para vídeo, playlist e
lista recolhível; erro recuperável quando catálogo ou preferência não carregam.

Validação em Linux (Node v22.22.3, Chromium headless 141, provedor HTTP
controlado, ingestão simulada): 298 testes aprovados, 57/57 CDP, Playwright 9/9
em `test:e2e:estilo-padrao` e todas as suítes existentes aprovadas; typecheck,
build e fumaça OK.

Limitações: nenhum serviço real; o destino de coleção não vincula itens de
playlist nem da lista recolhível (anterior, não alterado); `test:e2e:leitura`
tem falha intermitente anterior a esta entrega. Detalhes no
[estado canônico](../../docs/estado-atual.md).

Evidências (fora do Git): `../estilo-padrao-f6/` — logs `fatia2-*.log` e
capturas em `fatia2-evidencias/`.

Próxima ação: aceite visual do proprietário. F7 e F8 não foram iniciadas.

---

# Histórico — revisão documental sobre `8031902`

A branch tem configuração visual de cookies e tradução de erro de formato
indisponível. A [SPEC de sincronização](../../docs/specs/sincronizacao-dois-dispositivos.md)
é uma proposta para a Arena. O [estado canônico](../../docs/estado-atual.md)
registra a base conferida e os limites da verificação documental.

---

# Histórico — filtro de itens com motor em execução — 24/11/2026

Base `contextflow_node` em `f0f3bc6`. O motor antigo ignorava o filtro,
mesmo com a interface atualizada. A interface confere os estados e
completa as páginas. Chrome no lote real mostrou 67 concluídos únicos
e zero falhas sob o filtro, com o motor antigo, em leitura.
[Estado canônico](../../docs/estado-atual.md).

---

# Histórico — resultados mistos e rolagem em Importações — 24/11/2026

Base `contextflow_node` em `440bf3d`. Lotes mistos mostram Parcial,
contagens e filtro dos itens. O polling mantém as páginas carregadas e a
rolagem. Build, 257 testes (seis ignorados no Windows), CDP 57/57 e
Playwright 15/15 com lote controlado de 130 itens. Reabrir o motor.
[Estado canônico](../../docs/estado-atual.md) e
[SPEC](../../docs/specs/f4-lote-resultado-e-rolagem.md).

---

# Histórico — layout dos itens em Importações — 24/11/2026

Base `contextflow_node` em `95f7bd9`. **Itens** abre uma linha de largura
total abaixo do lote ou da playlist. Paginação e rolagem da lista foram
verificadas no navegador com um lote controlado de 130 itens, inclusive em
390 px. Playwright 14/14 estabilização, 8/8 resumos e build aprovados.
Recarregar a interface. [Estado canônico](../../docs/estado-atual.md)
e [SPEC](../../docs/specs/f4-layout-itens-importacoes.md).

---

# Histórico — importação em lote de texto colado — 24/11/2026

Base `contextflow_node` em `961cb25`. Biblioteca e Importações aceitam
texto misto no lote, normalizam vídeos e descartam links repetidos.
A seção recolhível guarda a preferência em cada tela. O anexo conferido
localmente rendeu 130 vídeos e 40 linhas sem vídeo. Nenhum lote pessoal
foi enviado. Build aprovado, 257 testes aprovados e seis ignorados no
Windows, Playwright 13/13. Reiniciar o motor para carregar a entrega.
Estado e SPEC em [docs/estado-atual.md](../../docs/estado-atual.md)
e [SPEC de lote](../../docs/specs/f4-lote-texto-colado.md).

---

# Histórico — resumo após importar e acompanhamento após F5 — 24/11/2026

Base `main` em `a8d6aad`. Importação de vídeo pode agendar resumo depois da
transcrição. A Biblioteca restaura os trabalhos seguidos após F5 e conserva
o destino de coleção. No Windows: 255 testes aprovados, seis ignorados por
scripts de shell, build aprovado, 57/57 CDP, Playwright 11/11 estabilização,
8/8 resumos e 13/13 pós-F6 com provedores controlados.
Reabrir o motor para disponibilizar a entrega.
Estado e SPEC em `../contextflow2/docs/estado-atual.md` e
`../contextflow2/docs/specs/f6-resumo-apos-importacao.md`.

---

# Histórico — respostas do LiteLLM — 24/11/2026

Base `main` em `d74e3a9`. O adaptador aceita blocos de texto e repete
respostas vazias compatíveis dentro do teto existente. Windows: 255 testes
aprovados, seis ignorados por scripts de shell, build aprovado e 8/8 Playwright
com provedor controlado. Reabrir ContextFlow antes de repetir a geração.
Prova no LiteLLM real pendente. Estado e SPEC em
`../contextflow2/docs/estado-atual.md` e `../contextflow2/docs/specs/f6-resposta-lite-llm.md`.

---

# Histórico — estabilização F6-B — 23/11/2026

Base main 6c7fdef; entrega d74e3a9, com 59aedf2 e 484bfda por fatia.
Comando com autosave isolado, modal fecha no aceite da fila, acompanhamento
limpável/ocultável sem apagar histórico, barra responsiva e mais área útil.
Coleções preservadas integralmente por decisão do proprietário; F7 fora.
Dois vídeos reais antes parciais reparados em es-orig: 223 e 390 segmentos,
ambos prontos. Configuração pessoal preservada; não houve geração paga.
252 testes passaram, seis skips Windows, zero falhas; 57 CDP;
Playwright 8 resumos + 13 pós-F6 + 9 refinamentos + 4 visualização + 9 estabilização.
Build/typecheck/verificação funcional aprovados. Reabrir aplicativo pessoal
para carregar motor novo. Homologação humana ainda pendente.
Estado canônico: ../contextflow2/docs/estado-atual.md.
Evidências: estabilizacao-f6b-6c7fdef/LEIA-ME.md, logs e capturas.
Os registros abaixo são históricos.

---
# Retomada vigente — Visualização horizontal — 22/11/2026

Base51ba4a9,main. Painel compacto/recolhível com três grupos e acesso único;
preferências/controles reutilizados, sem backend/banco novos. Colunas/larguras,
altura e fonte restauráveis, mantendo modo/filtros/seleção/leitura.
232 testes aprovados,seis ignorados;57 CDP;Playwright4 Visualização,9 refinamentos,
13 pós-F6;build/fumaça OK. Desktop recupera173px ao recolher. F7 não iniciada.
Estado canônico:../contextflow2/docs/estado-atual.md. Evidências:
painel-visualizacao-51ba4a9/LEIA-ME.md. Homologação humana pendente.
Antes desta tarefa, prompt e capa do painel corrigidos em51ba4a9; prova real da
capa e testes de persistência em prompt-painel-bd41a13/. Prompt pessoal não alterado.
Os registros abaixo são históricos.

---
# Retomada vigente — recuperação de capa importada — 22/11/2026

Base adb6c57, main. Capa localizada404 com cache esgotado; variantes JPEG públicas
funcionavam. Serviço agora tenta alternativas, fallback oferece tentativa manual,
cache usa revalidação e detalhe/listagem compartilham a cópia local.
Caso real reparado: imagem1280×720 já vista na Biblioteca, sem conversão.
Gravação autorizada só no cache de capas/tabela miniaturas; demais dados preservados.
231 testes aprovados,seis ignorados;57 CDP;Playwright3 recuperação e4 layout;
build/fumaça OK. Próximas falhas requerem reinício para carregar backend novo.
Estado: ../contextflow2/docs/estado-atual.md. Evidências:
recuperacao-miniaturas-adb6c57/LEIA-ME.md. Registros anteriores abaixo são históricos.

---
# Retomada vigente — miniatura adaptativa pós-F6 — 22/11/2026

Base main 76e57d1, após incorporação da entrega da Arena. Corrigidos apenas
layout/medição de miniatura e título; outros sete ajustes preservados, F7 fora.
Estado canônico: ../contextflow2/docs/estado-atual.md. Evidências completas:
miniatura-adaptativa-76e57d1/LEIA-ME.md. Reprodução falhou antes e passou depois.
226 testes aprovados, seis ignorados; 57 CDP; Playwright 4 miniatura, 13 pós-F6,
9 refinamentos, 7 resumos; build e fumaça OK. Homologação humana pendente.
Registros anteriores abaixo são históricos.

---
# Atualização vigente — correção LiteLLM local

Sobre 8434a25: corrigidos endpoint de escuta, chave opcional no proxy compatível,
salvar/testar formulário atual e teto de saída. 192 testes aprovados, seis
ignorados; 57 CDP, sete grupos Playwright F6, build/typecheck/fumaça aprovados.
Conexão real do LiteLLM e modelos confirmados sem gerar; geração com proxy
controlado aprovada. Evidências: f6-litellm-8434a25/LEIA-ME.md.
Reiniciar ContextFlow e recarregar a página para carregar o código corrigido.
Estado canônico: ../contextflow2/docs/estado-atual.md.
Os cabeçalhos anteriores abaixo são histórico.

---
# Retomada vigente — 22/11/2026 — F6

Repositório: C:\Users\Usuario\Desktop\projeto\contextflow2, branch main.
A entrega anterior de dimensões foi commitada em 9094137. O proprietário pediu
avançar à próxima fatia: F6 autorizada, especificada, implementada e validada com
provedores HTTP controlados. A restrição anterior de não iniciar F6 foi superada.
Código e interface editados pelo Codex dentro do escopo autorizado; F7 não iniciada.

Estado canônico: ../contextflow2/docs/estado-atual.md.
Evidências: f6-resumos-9094137/LEIA-ME.md. 190 testes aprovados, seis ignorados;
57 CDP, nove grupos Playwright de refinamentos e seis F6; build/verificar OK.
Geração em provedor/modelo real, regressão Linux e aceite humano não executados.
Próxima ação: homologação humana e provedor real pelas Configurações; depois
SPEC F7 antes de implementação. Nenhum segredo deve ser passado no chat/Git.

Os registros abaixo são históricos e não prevalecem sobre este cabeçalho.

---
# Continuidade operacional — ContextFlow

Estado principal: `../contextflow2/docs/estado-atual.md`.
Pasta local: `C:\Users\Usuario\Desktop\projeto\contextflow2`.
Branch: main. Base da atualização documental: 2c98678 (21/11/2026).
O commit documental seguinte pode ser encontrado com `git log -1`.

## Direção vigente

O proprietário informou que a Arena já realizou a revisão visual/funcional.
O texto enviado ao Codex descreve aquela tarefa: é contexto, não novo comando
para repeti-la. A entrega adicional e suas provas ainda não foram identificadas
na árvore local. Não declarar aprovação nem nova regressão dessa entrega.
Codex atua como parceiro de raciocínio e mantém documentação; proprietário e
Codex preparam juntos comandos para a Arena. F6 não deve ser iniciada.

F1–F5 e F5-UI implementadas na árvore disponível. Homologação humana da F3 e
F5-UI pendente. README, escopo, arquitetura, plano, critérios e estado foram
reconciliados com as decisões já documentadas. Nenhum código foi alterado.
Próximo passo: incorporar commit/relatório/evidências da Arena quando disponíveis
para preparar o próximo comando sobre a versão correta.

## Evidências executadas

`revisao-f5-ui-0fdf6e8/` guarda a regressão Windows na base indicada:
- npm-install.log: saída 0, 10 pacotes auditados, zero vulnerabilidades.
- npm-test.log: saída 0, 183 testes, 177 aprovados, 6 ignorados, zero falhas.
- npm-e2e.log: saída 0, 57/57 cenários em navegador real.
- npm-verificar.log: saída 0, nove verificações OK, TUDO OK.
- npm-build.log: saída 0, incluindo typecheck.
- interface-biblioteca-f5.png: captura gerada pelo E2E.
Essas provas não cobrem uma eventual revisão diferente da Arena.
YouTube real não foi repetido nessa regressão.

`qualidade-ui-2026-11-21/` contém tentativa interrompida do Codex.
Ler seu LEIA-ME: o clique de reprodução não executou. Capturas/vídeo não provam
que a barra recolheu nem que foi corrigida. O E2E existente mede largura com
clique programático; não comprova acessibilidade pelo ponteiro após recolher.
Nenhum teste novo foi executado nesta atualização exclusivamente documental.

Pastas validacao-f3*, validacao-f4* e validacao-f5* são históricas.
A captura versionada biblioteca-com-resumos.png mostra seis resultados;
a descrição histórica de 1.667 resumos não foi reproduzida.

## Preservação e referências

Original Python: Desktop/contextflow, somente leitura. Nenhum segredo nas notas.
O LEIA-ME.md avulso da raiz do repositório aponta para ~/contextflow/, inexistente
nesta máquina; foi preservado, mas não é o estado vigente desta árvore.
Também preservados: ZIP excluído localmente, ESTADO-DA-ENTREGA-19-11-2026.md e
iniciar.bat não versionados. Conferir git status antes de qualquer implementação.

## Pedido preparado para encaminhar à Arena

Arquivo: ../PEDIDO-PARA-ARENA-CORRECOES-INTERFACE.txt (na raiz de projeto).
Inclui barra lateral, responsividade, altura ampliada ajustável, colunas,
miniaturas e transcrição com tempos opcionais/texto corrido.
O proprietário pediu Playwright explicitamente; a suíte CDP permanece.
Imagens: pedido-correcao-ui-2026-11-21/01-painel-transcricao.png,
02-colunas-miniaturas.png e 03-barra-responsividade.png.
Status: texto preparado, sem envio pelo Codex e sem implementação/validação.
O proprietário copiará e enviará para a Arena. F6 fora do escopo.

## Rodada vigente: refinamentos implementados sobre a entrega atualizada

O proprietário trouxe main em da4cf1b e autorizou implementação pelo Codex.
A entrega da Arena agora está presente. Não seguir a antiga nota de ausência
como se fosse estado atual. Evidências: refinamentos-ui-da4cf1b/LEIA-ME.md.
Estado e SPEC: contextflow2/docs/estado-atual.md e specs/f5-ui-refinamentos-leitura.md.
Ajustes: seleção estreita, colunas sem sobras, grade larga, miniatura e resumo
crescem com a altura, lateral no topo com expansão pela logo e rolagem estável.
Validar pela execução final identificada nos logs, não pelas capturas de falha
intermediárias. Homologação humana pendente; F6 continua fora do escopo.

## Rodada vigente: dimensões da grade (base 027c7df)

Implementação autorizada ao Codex: altura deslizante 64–600 px e colunas de
largura redimensionável. Especificação: docs/specs/f5-ui-dimensoes-grade.md.
Provas finais e capturas: dimensoes-grade-027c7df/LEIA-ME.md.
9 grupos Playwright, 57 CDP, 177 testes aprovados e 6 ignorados no Windows;
build/typecheck e fumaça aprovados. Dados descartáveis, sem banco pessoal.
Próximo passo: homologação humana. F6 não iniciada nem autorizada.


Registro final da F6 (22/11/2026): commit 8434a25, main limpa. Consulte o cabeçalho vigente e f6-resumos-9094137/LEIA-ME.md.


Correção LiteLLM commitada em 1c7ccae; main limpa. Cabeçalho vigente e evidências f6-litellm-8434a25/.

Incidente de execução após 1c7ccae: motor da porta 4780 foi iniciado antes da correção, enquanto o frontend novo já era servido. Tentativa de reinício automático foi rejeitada pela revisão de segurança (blocked by policy); não foi executada. Reinício manual do ContextFlow e reload permanecem necessários. Contexto/saída ambos em 1000000 também são inválidos por falta de reserva de entrada. Nenhuma configuração pessoal foi alterada nesta investigação.


Correção vigente da miniatura commitada em adb6c57; main limpa. Consulte o cabeçalho e miniatura-adaptativa-76e57d1/LEIA-ME.md.


Recuperação de capas commitada em bd41a13; main limpa. Caso real já reparado no cache. Consulte o cabeçalho e recuperacao-miniaturas-adb6c57/LEIA-ME.md.


Entrega final: c3e8286 (Visualização), precedida por51ba4a9 (prompt/capa). Main limpa; F7 não iniciada.
