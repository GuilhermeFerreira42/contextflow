# SPEC — F7: "Selecionar todos os resultados", subtítulo da Biblioteca e notificações persistentes

Data: 18/12/2026. Base: `1dd93a9` (skill de vídeo disponível) sobre `6ce8dcb`
(ajustes da revisão F6). Ramo de trabalho: `arena/031ac07a-contextflow`.

Escrita antes de qualquer mudança de comportamento, como pedem `AGENTS.md` e a
skill de execução por fatias. O que não estiver aqui não entra nesta entrega.

## 1. Objetivo e escopo

Quatro pedidos do proprietário sobre a Biblioteca, preservando coleções e tudo
o que já foi entregue:

1. **"Selecionar todos os resultados"** cobrindo todo o conjunto de resultados
   da consulta atual, sem depender das linhas desenhadas.
2. **Remoção do subtítulo** "Seus vídeos, transcrições e resumos organizados em
   um só lugar." do cabeçalho da Biblioteca.
3. **Notificações persistentes** com sino ao lado da busca: importação,
   playlist/lote e geração de resumo — conclusão, conclusão parcial, falha e
   cancelamento.
4. **Organização modular**: persistência/regras, apresentação do painel e
   integração com eventos separados; o arquivo principal só coordena.

Validação completa (testes automáticos e Playwright em navegador real), vídeo
de pré-homologação e pacote de entrega fazem parte do pedido; o vídeo e seus
artefatos ficam fora do Git. Fora do escopo: F7/F8 do plano mestre,
sincronização entre dispositivos, provedores reais de IA/YouTube e qualquer
mudança no comportamento de importação além do necessário para notificar.

## 2. Decisões de produto

### 2.1 Selecionar todos os resultados

- O botão **"Selecionar visíveis"** e a caixa do cabeçalho passam a ter o
  mesmo escopo — todo o conjunto de resultados da consulta atual (busca,
  filtros do painel e recortes da barra lateral) — e o rótulo
  **"Selecionar todos os resultados"**. A caixa do cabeçalho recebe o mesmo
  `aria-label`. A ação "Selecionar" da barra lateral, que marca os vídeos
  listados ali, continua como está.
- A seleção continua sendo um **conjunto explícito de IDs**, não um predicado.
  Por isso: sobrevive à rolagem e à ordenação; mantém o comportamento já
  entregue de que as ações incluem IDs fora do filtro atual; e **nunca
  auto-seleciona** resultados novos depois de uma troca de filtro.
- O contador mostra `N selecionados · M resultados`.
- Estados da caixa do cabeçalho: **marcada** (todos os resultados da consulta
  estão selecionados), **desmarcada** (nenhum) e **indeterminada** (alguns).
  Clicar quando marcada desmarca os resultados da consulta atual e preserva a
  seleção de fora do filtro; clicar nos outros estados seleciona todos os
  resultados.
- Os IDs vêm do servidor; **nenhuma** linha, miniatura ou resumo é carregado no
  DOM por causa da seleção.
- Durante a busca dos IDs: o botão fica desabilitado e o contador mostra
  "Selecionando todos os resultados…". Se a busca falhar, a seleção não é
  alterada e o motivo aparece na linha de resultado da Biblioteca.
- Se a consulta mudar durante a busca, a resposta é **descartada**: a seleção
  antiga não se aplica ao resultado novo e nada é apresentado como concluído.
- As ações em lote recebem os IDs reais. Acima de 5.000 IDs (limite de corpo
  de 1 MB do servidor) o envio é feito em blocos de 5.000, com o resultado
  somado.

### 2.2 Subtítulo

Remove apenas o parágrafo `Seus vídeos, transcrições e resumos organizados em
um só lugar.` do cabeçalho da Biblioteca. `h1` e pílula de contador
permanecem; o espaçamento do cabeçalho é ajustado para não deixar vão.

### 2.3 Notificações

- O sino fica **imediatamente após o campo de busca** da Biblioteca, antes de
  Filtros, Limpar filtros e Adicionar. Um contador mostra as não lidas.
- O painel mostra, por notificação: descrição compreensível, data e hora,
  identificação do vídeo ou do trabalho, indicação de não lida, **Abrir
  vídeo** (quando o vídeo existe), **Ver trabalho** (sempre que o trabalho
  existe — é onde estão os detalhes de falha), **Excluir** (individual) e
  **Limpar tudo**.
- Clicar na notificação marca como lida e abre o destino; **não exclui** por
  padrão. A preferência em Configurações → Notificações decide:
  **"Manter após abrir"** (padrão) ou **"Remover após abrir"**, persistida.
  Com "Remover após abrir", a exclusão só acontece **depois que a navegação
  termina com sucesso**; se ela falhar, a notificação fica.
- Se o vídeo foi removido, a notificação explica a indisponibilidade e mantém
  os demais detalhes (descrição, data, trabalho).
- Limpar notificações **não** apaga vídeos, resumos, coleções nem histórico de
  trabalhos. Remover vídeo ou limpar o histórico também não apaga a
  notificação.
- Persistem à navegação, ao recarregamento e ao reinício do aplicativo.
- O histórico é paginado (20 por vez, "Mostrar mais"), sem desenhar uma lista
  sem limite.

## 3. Contratos

### 3.1 `GET /api/biblioteca/ids`

Mesmos parâmetros de filtro de `GET /api/biblioteca` (`busca`, `estado`,
`canalId`, `colecaoId`, `playlistId`, `temResumo`, `situacoes`, `importadoDe`,
`importadoAte`); `ordenacao`, `ordenacaoDirecao`, `cursor` e `limite` são
ignorados. Resposta: `{ ids: string[], total: number }`, sem repetição, com
`total === ids.length`. Os erros são os mesmos da listagem (422 para situação
inválida). A rota é literal e vem antes de `/api/biblioteca/:id`. A condição
de filtro é montada por uma função única, usada pelas duas rotas.

### 3.2 Notificações — dados (migração 8)

Tabela `notificacoes`: `id`, `chave` (única), `tipo`, `evento`, `trabalho_id`,
`video_id`, `titulo`, `descricao`, `referencia`, `detalhe`, `lida`,
`criado_em`, `lido_em`. Sem chave estrangeira para `videos` nem para
`trabalhos`: a ligação é por id e a disponibilidade é resolvida na leitura.

### 3.3 Regras de evento

| Origem | Quando o trabalho termina | Evento | Texto | Destino |
|---|---|---|---|---|
| Importação de vídeo (raiz `importar-video`) | `concluido` | concluído | Importação concluída | vídeo |
| | `falhou` com vídeo gravado sem legenda | parcial | Vídeo importado sem legenda | vídeo e trabalho |
| | `falhou` sem vídeo | falhou | Falha na importação | trabalho |
| | `cancelado` | cancelado | Importação cancelada | vídeo (se houver) e trabalho |
| Playlist / lote (raiz com itens) | `concluido` sem item sem legenda | concluído | Playlist/lote importado | trabalho |
| | `concluido` com algum item sem legenda | parcial | Importação concluída com ressalvas | trabalho |
| | `falhou` com algum item não falho | parcial | Importação parcial | trabalho |
| | `falhou` com todos os itens falhos, ou falha na descoberta | falhou | Falha na importação | trabalho |
| | `cancelado` | cancelado | Importação cancelada | trabalho |
| Item (filho) de playlist/lote | qualquer | — | **nunca notifica** | — |
| Resumo (`gerar-resumo`) de um vídeo | `concluido` / `falhou` / `cancelado` | concluído / falhou / cancelado | Resumo concluído / Falha ao gerar resumo / Geração cancelada | vídeo e trabalho |
| Lote de resumos ou resumos automáticos de uma importação | último trabalho do grupo termina | concluído (todos concluídos), parcial (mistura), falhou (todos falharam), cancelado (todos cancelados) | Resumos concluídos / Resumos concluídos parcialmente / Falha ao gerar resumos / Geração cancelada | trabalho (e vídeo, quando o grupo tem um só vídeo) |

A descrição traz a contagem quando há itens ("8 de 10 vídeos importados; 2
falharam"). O motivo de falha vem de um catálogo fixo por código de erro; a
mensagem bruta do erro não é copiada.

### 3.4 Vínculo evento ↔ trabalho ↔ vídeo

- `trabalhoId`: o trabalho raiz da importação, ou o primeiro trabalho do grupo
  de resumos. `videoId`: o id interno do vídeo quando o evento é de um vídeo
  só; `null` para playlist, lote e grupos com vários vídeos.
- Na leitura, a API informa `videoDisponivel` e `trabalhoDisponivel` (existem
  agora). Sem os dois, o painel explica e mantém o restante.
- O grupo de resumos é gravado no escopo do trabalho: `lote:<chave da
  requisição>` para o pedido em lote e `auto:<id da raiz da importação>` para o
  resumo automático. Trabalho antigo, sem grupo, é tratado como grupo de um.

### 3.5 Prevenção de duplicatas

- A notificação nasce **no servidor**, na mesma transação da transição
  terminal do trabalho, nunca a partir do polling da interface. Progresso,
  fase e porcentagem não geram notificação.
- Cada transição terminal genuína de um trabalho raiz — ou o fim de um grupo
  de resumos — cria **no máximo uma** notificação. `chave` única:
  `trabalho:<id>:<n>` (`n` = notificações já existentes para o trabalho + 1) ou
  `grupo:<grupo>`; o banco recusa a repetição.
- Repetir um trabalho que termina de novo é uma nova transição: gera uma nova
  notificação. Grupo de resumos que já notificou e tem um trabalho repetido:
  o trabalho repetido notifica sozinho.

### 3.6 Playlists, lotes e grupos grandes

- **Uma notificação por trabalho raiz**, ao terminar, com as contagens,
  qualquer que seja o tamanho. Itens nunca notificam.
- Resumos automáticos de uma importação: **uma** notificação por importação.
- Lote de resumos: **uma** notificação por lote (o pedido já é limitado a 100
  vídeos).
- O contador do sino mostra as não lidas; a lista é paginada.

### 3.7 API de notificações

- `GET /api/notificacoes?limite=20&cursor=<id>` → `{ itens, proximoCursor,
  naoLidas, total }`, do mais novo para o mais antigo; `limite` de 1 a 100.
- `POST /api/notificacoes/:id/ler` → marca como lida; 404 se não existir.
- `DELETE /api/notificacoes/:id` → remove uma; 404 se não existir.
- `DELETE /api/notificacoes` → remove todas; `{ removidas }`.

Item: `{ id, tipo, evento, titulo, descricao, referencia, detalhe, trabalhoId,
videoId, videoDisponivel, trabalhoDisponivel, lida, criadoEm, lidoEm }`.
Nenhuma rota toca vídeos, resumos, coleções ou trabalhos.

### 3.8 Preferência e privacidade

- Preferência em `localStorage['contextflow.notificacoes.preferencia']`:
  `manter` (padrão) ou `remover`.
- A notificação guarda somente tipo, evento, título e descrição do catálogo,
  identificação (título do vídeo ou do trabalho, até 200 caracteres), motivo
  de falha do catálogo, ids e datas. **Nunca** guarda chave de provedor,
  comando ou prompt personalizado, transcrição, texto de resumo, endpoint nem
  mensagem bruta de erro. O detalhe completo continua no trabalho, em
  Importações.

## 4. Modularidade

| Camada | Onde | Responsabilidade |
|---|---|---|
| Regras | `motor/modulos/notificacoes/regras.ts` | evento, textos e motivo por código |
| Persistência | `motor/modulos/notificacoes/repositorio.ts`, `persistencia/migracao-8-notificacoes.ts` | tabela, chave única, paginação |
| Integração com eventos | `motor/modulos/notificacoes/servico.ts`, gancho `aoTerminal` em `persistencia/repositorio-trabalhos.ts` | criar a notificação na transição terminal |
| Rotas | `motor/modulos/notificacoes/rotas.ts` | HTTP |
| Seleção | `interface/js/selecao-resultados.js` | conjunto de IDs, busca de IDs, estados do cabeçalho |
| Persistência (interface) | `interface/js/notificacoes-armazenamento.js` | API e preferência |
| Apresentação | `interface/js/notificacoes-painel.js` | sino, contador, lista paginada |
| Integração (interface) | `interface/js/notificacoes-eventos.js` | sincronizar, marcar lida, navegar, remover conforme a preferência |
| Coordenação | `interface/js/aplicacao.js`, `interface/js/biblioteca.js` | ligar os módulos; nenhuma regra nova |

A fila, os contratos e a navegação existentes são reutilizados; coleções e
funcionalidades entregues não mudam de comportamento.

## 5. Critérios de aceite

- **C1** "Selecionar todos os resultados" com 300 resultados filtrados e 3
  visíveis seleciona 300; sem filtros, seleciona a Biblioteca inteira;
  respeita busca, filtros e recortes da lateral.
- **C2** A seleção não depende das linhas desenhadas; rolar e ordenar não a
  alteram; o DOM não recebe linhas, miniaturas ou resumos por causa dela.
- **C3** Contador e caixa do cabeçalho refletem marcado, desmarcado e
  indeterminado; desselecionar um item leva a indeterminado; Limpar leva a
  desmarcado.
- **C4** Trocar o filtro mantém os IDs já selecionados e não seleciona
  resultados novos; a caixa do cabeçalho volta ao estado correto.
- **C5** As ações em lote recebem os IDs reais (efeito conferido no servidor).
- **C6** A busca de IDs mostra progresso; em falha, a seleção não muda e o
  motivo aparece; se a consulta mudar durante a busca, a resposta é descartada.
- **C7** O subtítulo não existe mais e o cabeçalho não ficou com vão.
- **C8** O sino fica logo após a busca, antes dos demais controles.
- **C9** Cada evento da tabela 3.3 cria a notificação correspondente, uma vez;
  polling e porcentagem não criam nenhuma.
- **C10** A notificação traz descrição, data/hora, identificação e indicação
  de não lida; clicar marca como lida e abre o destino sem excluir.
- **C11** Notificações persistem à navegação, ao recarregamento e ao reinício.
- **C12** "Manter após abrir" é o padrão; "Remover após abrir" exclui só depois
  que a navegação termina com sucesso; a preferência persiste.
- **C13** Vídeo removido: a notificação explica e mantém o restante; falha de
  navegação não exclui.
- **C14** Excluir uma notificação e Limpar tudo não apagam vídeos, resumos,
  coleções nem histórico de trabalhos.
- **C15** Nenhuma notificação contém chave, comando, transcrição ou resumo.
- **C16** Playlist/lote com resultados progressivos e falhas parciais gera uma
  notificação com as contagens; itens não geram notificação.
- **C17** Em tela estreita, o painel não cobre o sino nem a busca e fecha com
  Escape ou clique fora.
- **C18** O arquivo principal só coordena; coleções e entregas anteriores
  continuam funcionando (suítes existentes verdes).

## 6. Validação

Primeiro o ambiente (dependências, navegador, dados descartáveis). Depois:

- **Motor**: `npm run typecheck`, `npm test`, `npm run build`, `npm run verificar`.
- **Navegador real (Playwright)**: suítes novas `selecao-resultados` e
  `notificacoes`, mais todas as suítes existentes — seleção além da janela e
  além de uma página; busca e filtros combinados; desselecionar e limpar;
  ações em lote sobre a seleção completa; colunas (visibilidade, ordem,
  arraste e teclado, redimensionar, restaurar); altura da linha, fonte,
  Ampliado/Compacto; ordenação nas duas direções; todos os filtros e
  combinações, Limpar filtros; nove estilos de resumo, confirmação e
  recuperação de falha; notificações (criação, ausência de duplicatas,
  contador, leitura, navegação, limpeza, persistência, preferências, destino
  indisponível, falha de navegação); playlist/lote com falhas parciais;
  desktop e tela estreita.
- Os testes conferem **efeitos reais** (API, banco, DOM após recarregar), não
  só existência ou clicabilidade. Falha encontrada é corrigida e a prova
  repetida; o que não rodar é registrado como não executado.

## 7. Vídeo de pré-homologação

Depois de corrigir e validar, seguir
`Continuidade de Projeto/SKILL(pre-homologacao-video-playwright).md`: cursor
visível, clique indicado, legendas legíveis, pausas, capítulos por
funcionalidade, sucesso, falha controlada, recuperação e persistência,
identificação dos dados descartáveis e dos serviços simulados, conferência do
arquivo final e índice de capítulos. Defeito encontrado durante a gravação:
evidência preservada, correção dentro do escopo, testes repetidos e nova
gravação. O vídeo fica fora do Git.

## 8. Entrega

Código e commits por fatia; revisão exata validada; esta SPEC, a documentação
canônica e a continuidade atualizadas; resultados reais dos testes (incluindo
falhas, pulados e não executados); MP4 com capítulos e limites da evidência;
instruções para rodar e homologar no Windows. Testes e vídeo são
pré-homologação; o aceite final é do proprietário.

## 9. Registro da entrega

Preenchido em 18/12/2026, depois da validação completa e da gravação do vídeo.

### 9.1 Commits por fatia

Branch `arena/031ac07a-contextflow`, sobre `6ce8dcb` (entrega dos ajustes da
revisão F6). Enviada ao GitHub em 18/12/2026; sem PR.

| Commit | Fatia |
|---|---|
| `3bfbc90` | esta SPEC, escrita antes das mudanças |
| `2beb8bf` | item 2 — remoção do subtítulo da Biblioteca |
| `3120426` | item 1 — "Selecionar todos os resultados": rota `GET /api/biblioteca/ids`, interface e testes |
| `d80d151` | item 3 no motor — migração 8, regras, repositório, serviço e rotas de notificações |
| `34fd0d7` | alinhamento de testes de notificações e da Biblioteca |
| `9e66b0d` | item 3 na interface e item 4 — sino, painel, preferência e módulos de notificação |
| `c892de3` | testes — espera da remoção assíncrona em `notificacoes`; cenário do cabeçalho sem subtítulo |
| `cdb4a8f` | documentação — contratos e arquitetura da interface |
| `1463204` | teste — `revisao-biblioteca` espera a lista nova depois de remover o vídeo |
| `164629b` | documentação — entrada, plano, handoff e README |
| este | registro da entrega, estado atual, critérios de aceite e continuidade |

### 9.2 Revisão validada

`164629b` — último commit de código e de testes. Os commits seguintes alteram
somente documentação: `git diff 164629b..HEAD -- platform/src platform/testes
platform/scripts` não mostra nenhuma diferença. O vídeo foi gravado sobre
`164629b`.

### 9.3 Resultados reais

Validação completa de 18/12/2026 (primeira execução: 19:48–19:55 UTC), em
Linux, Node v22.22.3, Chromium headless 141, provedor HTTP controlado, ingestão
simulada por dublê do yt-dlp, dados descartáveis. Árvore limpa no início
(`git status` vazio).

| Comando | Resultado |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm test` | 390 testes, 390 aprovados, 0 falhas, 0 ignorados |
| `npm run build` | exit 0 (`dist/`) |
| `npm run verificar` | exit 0 ("TUDO OK") |
| `npm run test:e2e:selecao-resultados` | 15/15 |
| `npm run test:e2e:notificacoes` | 13/13 |
| outras 17 suítes E2E | todas exit 0 |

19 suítes E2E, 222 cenários, todos aprovados: `estabilizacao-f6b` 15/15,
`estilo-padrao-selecao` 9/9, `estilos-recuperacao` 9/9, `estilos-resumo` 6/6,
`filtro-situacao` 9/9, `leitura-grade` 12/12, `miniatura-adaptativa` 4/4,
`notificacoes` 13/13, `executar` 57/57, `ordem-colunas` 12/12,
`ordenacao-titulo` 5/5, `painel-visualizacao` 4/4, `pos-f6` 13/13,
`recuperacao-miniaturas` 3/3, `refinamentos-ui` 9/9, `resultado-importacao`
8/8, `resumos-f6` 9/9, `revisao-biblioteca` 10/10, `selecao-resultados` 15/15.

A validação completa rodou duas vezes seguidas sobre `164629b` (19:48–19:55 e
19:55–20:02 UTC), com os mesmos resultados. Na segunda, a única alteração local
era a edição de `platform/README.md` em andamento (documentação); nenhum arquivo
de código, teste ou script diferia de `164629b`.

Cada critério de aceite tem prova automática:

| Critério | Onde é conferido |
|---|---|
| C1, C2 | `selecao-resultados`: "Seleciona a Biblioteca inteira além da janela e além de uma página, sem carregar linhas, miniaturas ou resumos"; "Filtro com 300 resultados e poucas linhas visíveis"; "Busca combinada com filtro"; "Recorte da barra lateral (canal e mês)" |
| C3 | `selecao-resultados`: "Caixa do cabeçalho exata além da página carregada"; "A caixa do cabeçalho tem o mesmo escopo e preserva a seleção de fora do filtro" |
| C4 | `selecao-resultados`: "trocar o filtro não auto-seleciona e a caixa acompanha"; "preserva a seleção de fora do filtro" |
| C5 | `selecao-resultados`: "Ação em lote sobre a seleção completa recebe os IDs reais (efeito conferido no banco)"; "Remover a seleção completa de um canal apaga só aquele canal" |
| C6 | `selecao-resultados`: "Busca de IDs mostra progresso; em falha, a seleção não muda e o motivo aparece"; "Consulta que muda durante a busca: a resposta antiga é descartada" |
| C7 | `selecao-resultados`: "Cabeçalho da Biblioteca sem subtítulo e sem vão entre título e ações" |
| C8 | `notificacoes`: "O sino fica logo após a busca, antes dos demais controles" |
| C9 | `notificacoes` (unidade e integração): "regras: cada linha da tabela 3.3 dá o evento e o título correspondentes"; "uma notificação por evento terminal; polling" |
| C10 | `notificacoes`: "Importação concluída pelo formulário…"; "Clicar marca como lida e abre o vídeo, sem excluir a notificação" |
| C11 | `notificacoes`: "Persistência: as notificações sobrevivem a recarregar e a reiniciar o motor" |
| C12 | `notificacoes`: "Preferência 'Remover após abrir': persiste e exclui só depois de navegar com sucesso" |
| C13 | `notificacoes`: "Falha de navegação não exclui…"; "Vídeo removido: a notificação explica a indisponibilidade e mantém o restante" |
| C14 | `notificacoes`: "Excluir uma e Limpar tudo não apagam vídeos, resumos, coleções nem histórico" |
| C15 | `notificacoes` (integração): "nenhuma notificação guarda chave" |
| C16 | `notificacoes`: "Playlist: uma notificação com as contagens; itens não geram notificação" |
| C17 | `notificacoes`: "Tela estreita (390×844): o painel não cobre o sino nem a busca e fecha com Escape ou clique fora" |
| C18 | módulos `notificacoes-{armazenamento,painel,eventos}.js`; as 17 suítes anteriores continuam verdes |

### 9.4 Falhas encontradas durante a validação

1. **O painel de notificações perdia o foco** (defeito do produto). Marcar uma
   notificação como lida redesenhava a lista e o foco ia para o `body`.
   Corrigido em `9e66b0d`; a suíte `notificacoes` confere que o foco volta ao
   mesmo item.
2. **Validação #1 (`9e66b0d`): `notificacoes` 7/13.** O teste lia o total de
   notificações logo depois de abrir o painel de leitura, antes de a interface
   excluir a notificação — a exclusão só ocorre depois que a navegação termina
   com sucesso. Não era defeito do produto: a prova isolada não reproduziu
   (0/25 leituras adiantadas em três baterias). Corrigido no teste em `c892de3`
   (espera a resposta do `DELETE`); 8/8 execuções depois.
3. **Validação #2 (`cdb4a8f`): `revisao-biblioteca` 9/10.** Depois de remover o
   vídeo pelo lote, o teste abria Importações e lia a linha antes de a lista
   nova chegar, vendo a ação "Abrir na Biblioteca" que já não existia. O motor
   respondia sem o vídeo (conferido na lista e no detalhe). Corrigido no teste
   em `1463204`; 6/6 execuções depois.

### 9.5 Não executados e limites

- **Windows:** nenhum comando foi executado no Windows.
- **Nenhum serviço real:** sem YouTube, sem yt-dlp e sem modelo de IA; dublês e
  provedor controlado não homologam serviço real.
- **Navegador:** só Chromium headless 141 em Linux. A tela estreita é um
  viewport de 390×844 no mesmo navegador, não um dispositivo.
- **Interface:** `typecheck` não cobre o JavaScript da interface; os módulos
  tocados passaram por `node --check` e pelas suítes E2E.
- **Dados:** todos os testes usaram pastas descartáveis; o banco do
  proprietário não foi tocado.
- **Processo:** sem PR. Testes e vídeo são pré-homologação; o aceite final é do
  proprietário.

### 9.6 Vídeo de pré-homologação

- MP4: `Continuidade de Projeto/prehomologacao-f7-2026-12-18/prehomologacao-contextflow-f7-2026-12-18.mp4`
  (cópia de entrega, fora do Git). Pasta de trabalho:
  `/home/user/pre-homologacao-contextflow-2026-12-18/`.
- **Gravação vigente (18/12/2026, sobre `b80743c`):** 13 capítulos (A–M),
  5:22 (322,40 s), 1400×900, 25 fps, H.264 High, 31.418.054 bytes, sha256
  `0b50346116e6382a19ce31f671e7abaf2907e9d02f05d39f5ac18b29b08601c0`, 0 erros
  de decodificação; capítulos embutidos no arquivo. 13/13 capítulos gravados
  sem falha e 0 erros de página, em Chromium 158 (Playwright 1.56.1), com
  dublês de yt-dlp e IA e o selo "DADOS DESCARTÁVEIS · yt-dlp e IA simulados"
  na tela.
- Esta gravação substitui a primeira (18/12/2026, sobre `164629b`, 5:59,
  359,48 s, sha256 `f27f852e…bde20e40`), perdida com a recriação do ambiente
  no mesmo dia. O código da F7 é o mesmo: `b80743c` só acrescenta este registro
  documental. O produto não mudou; só o roteiro de gravação foi corrigido.
- Índice de capítulos, placar e limites: `indice-capitulos.txt` na mesma pasta.
- O que o vídeo não comprova: Windows, serviços reais, dispositivo móvel e
  banco do proprietário. A falha do capítulo F é provocada (resposta 500
  simulada) e está identificada na tela. O capítulo M mostra controles da
  revisão anterior, não desta entrega.
- Na regravação, as duas primeiras tentativas ficaram em 11/13 por
  expectativas erradas do roteiro de gravação (capítulos I e K; F e J),
  corrigidas no roteiro; a terceira fechou em 13/13.
- Na primeira entrega, a primeira tentativa foi descartada (o capítulo G levou
  465,9 s e o clipe ficou incompleto; a causa não foi estabelecida e não voltou
  a ocorrer) e o capítulo M só entrou na quarta gravação, pelo mesmo tipo de
  erro (contagem de vídeos, leitura do primeiro título e seletor do cabeçalho).

### 9.7 Como rodar e homologar no Windows

Não executado neste ambiente. Passos previstos, os mesmos do `platform/README.md`:

```powershell
cd platform
npm install
npm test                 # 6 testes são pulados no Windows (esperado)
npm run verificar
npm run build
npm start                # depois, abrir http://127.0.0.1:4780
npm run test:e2e:selecao-resultados
npm run test:e2e:notificacoes
```

- Requisitos: Node ≥ 22.5, npm ≥ 10, Chrome/Chromium/Edge instalado
  (`CHROME_BIN` se não for encontrado).
- Para importação real: `winget install yt-dlp`.
- A migração 8 cria a tabela `notificacoes` no primeiro início; o SQLite faz
  snapshot em `backups/` dentro da pasta de dados antes de migrar.

### 9.8 Observado fora do escopo e não alterado

- **Texto "null" em item de playlist/lote sem vídeo na Biblioteca.** Em
  `platform/src/interface/publico/js/trabalhos.js`, `itemFilho()` acrescenta
  `botaoAbrirBiblioteca(filho)` com `append`; quando o item não tem vídeo na
  Biblioteca, a função devolve `null` e o navegador desenha o texto "null" ao
  lado do selo. No caso observado, o item tinha falhado; pelo código, o mesmo
  caminho serve a itens cancelados ou em andamento. O defeito já existia em
  `6ce8dcb` (não veio desta entrega) e não foi alterado, porque não está entre
  os quatro itens. Correção proposta, se o proprietário autorizar: guardar o
  retorno e acrescentar só quando existir, como a linha principal já faz
  (`if (abrirBiblioteca) acoes.append(abrirBiblioteca)`). Evidência:
  `Continuidade de Projeto/prehomologacao-f7-2026-12-18/observacoes/importacoes-item-sem-video-null.png`
  (a imagem se perdeu com a recriação do ambiente em 18/12/2026 e não foi
  regenerada; a regravação do vídeo não reproduziu o caso).
- **"1 vídeos carregados"** no rodapé da Biblioteca com um único resultado
  (texto anterior a esta entrega; aparece no capítulo G do vídeo).
