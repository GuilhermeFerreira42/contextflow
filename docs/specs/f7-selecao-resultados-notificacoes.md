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

Preenchido ao final, com os commits de cada fatia, a revisão validada e os
resultados reais.
