# SPEC — F8, fatia 3: vídeo que já existe e notificações separadas

Data: 19/12/2026. Base: `92c59f3` (fatia 2: estado de leitura e "Resumo em").
Ramo de trabalho: `arena/031ac07a-contextflow`.

Escrita antes de qualquer mudança de comportamento, como pedem `AGENTS.md` e a
skill de execução por fatias. O que não estiver aqui não entra nesta fatia.
Decisões de produto: [`pedidos-2026-12-19.md`](../pedidos-2026-12-19.md), fatia 3.

## 1. Objetivo e escopo

Problemas 4 e 5 relatados pelo proprietário em 19/12/2026:

- **4 — notificações misturadas**: dentro das notificações está tudo junto;
  avisos de importação e avisos de resumo aparecem na mesma lista, sem
  distinção.
- **5 — falta de retorno ao adicionar um vídeo que já existe**: quando o vídeo
  já está no sistema, só aparece que foi concluído. O usuário não sabe se foi
  erro, se concluiu de verdade ou se o vídeo já estava lá; sem explicação,
  parece um bug.

Esta fatia entrega:

1. **"Já estava na Biblioteca"**: aviso antes de enfileirar na janela Adicionar
   link, aviso ao terminar com ação para abrir o vídeo, notificação e linha de
   Importações dizendo isso em vez de "adicionado", e contadores em playlist e
   lote (adicionados, já existiam, atualizados, falharam).
2. **Notificações separadas**: filtros Todas, Importações e Resumos no topo do
   painel, com contagem de não lidas por grupo (também no sino) e etiqueta com
   ícone por tipo em cada item.
3. **Texto "Sem vídeo"** no lugar de "null" no item de playlist/lote sem vídeo
   na Biblioteca (defeito observado na F7, SPEC `f7-selecao-resultados-notificacoes`,
   §9.8).

Fora do escopo: arrastar a linha inteira e o cabeçalho (fatia 4); o rodapé "1
vídeos carregados"; aviso prévio na lista colada da janela; qualquer mudança
na aceitação da F7. Nenhuma coleção é apagada; nenhum PR é aberto.

## 2. Decisões de produto

### 2.1 Vídeo que já existe

- **Aviso antes de enfileirar** (janela Adicionar link, tipo "Vídeo"): ao
  enviar, a janela pergunta ao motor se o vídeo já está na Biblioteca. Se
  estiver, **nada é enfileirado**: aparece o aviso "Este vídeo já está na
  Biblioteca: “Título”." e o botão passa a "Adicionar mesmo assim". Um segundo
  envio da mesma URL enfileira normalmente — reimportar é permitido e não
  duplica. Trocar a URL ou reabrir a janela zera o aviso. Se a consulta falhar,
  o envio segue: quem decide o resultado é a importação.
- **Aviso ao terminar** (importação pedida pela janela Adicionar link): a
  Biblioteca mostra "“Título” já estava na Biblioteca." com a ação "Abrir na
  Biblioteca", que abre o painel de leitura do vídeo, e o botão de dispensar.
  Nenhum vídeo é duplicado; a linha provisória é reconciliada com a linha que
  já existia.
- **Notificação**: continua sendo criada. Vídeo que já existia e não mudou:
  título "Já estava na Biblioteca", descrição "O vídeo já estava na Biblioteca.
  Nenhum vídeo novo foi adicionado.". Vídeo que já existia e foi completado
  agora (`atualizado`): título "Importação concluída", descrição "O vídeo já
  estava na Biblioteca e foi atualizado.". A ação "Abrir vídeo" continua.
- **Linha em Importações**: vídeo avulso que já existia mostra "Já estava na
  Biblioteca" na sub-linha, no lugar de "Concluído · Finalizado"; o atualizado
  mostra "Já estava na Biblioteca · Atualizado"; o adicionado continua como
  está. No detalhe de playlist/lote, o selo do item passa de "Já existente"
  para "Já estava na Biblioteca". O formulário de Importações diz "Já estava na
  Biblioteca — Título" como aviso.
- **Playlist e lote**: contadores **adicionados, já existiam, atualizados,
  falharam**, nesta ordem, cada um só quando maior que zero, em todos os
  lugares que resumem o trabalho: notificação, sub-linha da tabela, selos do
  detalhe, cartão de acompanhamento e faixa de atividade. As ressalvas que já
  existiam continuam: sem legenda e cancelados. A faixa de atividade diz "N de
  M adicionados" (antes "importados", que incluía quem já existia).

Textos da notificação de playlist/lote (o total sempre aparece; os contadores,
  só os maiores que zero):

| Evento | Texto |
| --- | --- |
| concluído | "A importação da playlist terminou: 4 vídeos — 2 adicionados, 1 já existia, 1 atualizado." |
| com ressalvas | "A importação da playlist terminou com ressalvas: 4 vídeos — 2 adicionados, 1 falhou; 1 sem legenda." |
| falha total | "A importação do lote não pôde ser concluída: 2 vídeos — 2 falharam." |
| cancelada | inalterado: "A importação da playlist foi cancelada: 1 de 5 vídeos está na Biblioteca." |

### 2.2 Notificações separadas

- **Filtros no topo do painel**: Todas, Importações, Resumos. Importações =
  vídeo, playlist e lote. Resumos = resumo. O filtro fica no motor
  (`GET /api/notificacoes?grupo=`), então "Mostrar mais" pagina dentro do
  filtro.
- **Contagem de não lidas por grupo** ao lado de cada filtro, só quando maior
  que zero. No sino, o número continua sendo o total; o rótulo acessível
  (`aria-label` e `title`) traz o total e a divisão por grupo.
- **Etiqueta com ícone por tipo** em cada item: Vídeo, Playlist, Lote, Resumo.
- Marcar como lida, abrir ou excluir uma notificação atualiza na hora a
  contagem do grupo dela e o sino.
- "Limpar tudo" continua removendo todas as notificações, de todos os grupos.

### 2.3 "Sem vídeo"

No item de playlist/lote sem vídeo na Biblioteca — falhou, cancelado ou ainda
em andamento — aparece o texto "Sem vídeo" ao lado do selo, no lugar onde
antes o navegador desenhava "null" (o botão "Abrir na Biblioteca" só existe
quando há vídeo).

### 2.4 Decisões por padrão

O pedido não decidiu estes pontos; valem o padrão mais simples e consistente
com as respostas do proprietário:

- O aviso prévio vale só para o campo de vídeo da janela Adicionar link. A
  lista colada não é verificada antes: os contadores do lote dizem o resultado.
- O aviso prévio **para** o envio; o segundo clique ("Adicionar mesmo assim")
  confirma. Bloquear de vez impediria a reimportação.
- Contadores só aparecem quando maiores que zero; "sem legenda" e "cancelados"
  continuam como ressalvas, porque explicam o evento "parcial".
- Sino: total no número, divisão por grupo no rótulo acessível — um selo só
  comporta um número.
- "Limpar tudo" é global: o nome diz tudo e o comportamento não muda.
- "Sem vídeo" também no item em andamento, exatamente onde o "null" aparecia.

## 3. Contratos

### 3.1 `POST /api/ingestao/validar`

Corpo `{ url }`. Resposta 200:

```json
{ "valido": true, "youtubeId": "…", "urlNormalizada": "…",
  "jaExiste": true, "videoId": "…", "titulo": "…" }
```

`jaExiste`, `videoId` e `titulo` são novos; `videoId` e `titulo` são `null`
quando o vídeo não está na Biblioteca. A rota continua local: forma da URL e
uma leitura do banco, sem yt-dlp e sem rede. URL inválida continua 422.
`jaExiste` é um retrato do momento; o resultado da importação é a fonte da
verdade.

### 3.2 `GET /api/notificacoes`

Consulta: `limite`, `cursor` e `grupo` (`importacoes` ou `resumos`; ausente =
todas). `grupo` inválido é 422. Resposta:

```json
{ "itens": [], "proximoCursor": null, "naoLidas": 3, "total": 5,
  "naoLidasPorGrupo": { "importacoes": 2, "resumos": 1 } }
```

`naoLidas` e `total` são sempre globais (o sino mostra o total); `itens` e
`proximoCursor` respeitam o filtro. Os itens e as rotas de marcar como lida,
remover uma e remover todas não mudam.

### 3.3 Regras de notificação (motor)

| Situação | Título | Descrição |
| --- | --- | --- |
| vídeo adicionado | Importação concluída | O vídeo foi importado para a Biblioteca. |
| vídeo que já existia | Já estava na Biblioteca | O vídeo já estava na Biblioteca. Nenhum vídeo novo foi adicionado. |
| vídeo atualizado | Importação concluída | O vídeo já estava na Biblioteca e foi atualizado. |
| playlist/lote | inalterado | com os contadores da §2.1 |

`regras.ts` é a fonte única dos grupos: `importacoes` = `importacao`,
`playlist`, `lote`; `resumos` = `resumo`.

### 3.4 Interface

- `notificacoes-painel.js`: `#notificacoes-filtros` com três botões
  `data-grupo="todas" | "importacoes" | "resumos"` (`aria-pressed`), contador
  `.notificacoes-filtro-contagem` em cada um; em cada item,
  `.notificacao-tipo[data-tipo]` com ícone SVG e o rótulo do tipo; sino com
  total e rótulo por grupo; lista vazia por filtro ("Nenhuma notificação de
  importações.").
- `notificacoes-eventos.js`: `sincronizar({ substituir })` e `trocarGrupo`;
  uma resposta de outro grupo é descartada.
- `notificacoes-armazenamento.js`: `listar(cursor, grupo)`.
- `adicionar-link.js`: consulta `POST /api/ingestao/validar` antes de
  enfileirar; `#adicionar-resultado[data-tipo="aviso"]` e
  `#confirmar-adicionar[data-estado="confirmar"]`.
- `linhas-provisorias.js` e `entradas-biblioteca.js`:
  `avisarJaExistente({ videoId, titulo })` desenha o aviso em
  `#aviso-entrada-biblioteca` com a ação `#abrir-entrada-biblioteca`.
- `trabalhos.js`: sub-linha do vídeo avulso, selo do item, `.item-filho-sem-video`.
- `resultados-importacao.js`: rótulos e contadores.
- `importacao-ui.js`: `#resultado-validacao`.

## 4. Modularidade

- Motor: `modulos/notificacoes/{regras,repositorio,servico,rotas}.ts`
  (textos, grupos, filtro e contagem) e `modulos/ingestao/rotas.ts`
  (existência do vídeo, por dependência injetada em `aplicacao.ts`). Nenhum
  módulo passa a importar outro.
- Interface: um módulo por assunto, como hoje; `aplicacao.js` só liga os
  callbacks novos.
- Sem migração de banco: `notificacoes.tipo` e `videos.youtube_id` já
  existem.

## 5. Critérios de aceite

1. Janela Adicionar link, vídeo que já existe: o aviso aparece, nada é
   enfileirado e o botão diz "Adicionar mesmo assim"; o segundo envio
   enfileira; trocar a URL zera o aviso.
2. Janela Adicionar link, vídeo novo: nada de aviso; enfileira na hora.
3. Ao terminar uma importação pedida pela janela, de vídeo que já existia: a
   Biblioteca mostra "já estava na Biblioteca" com ação que abre o painel do
   vídeo; a lista não ganha linha duplicada.
4. A notificação do vídeo que já existia diz "Já estava na Biblioteca" em vez
   de "adicionado", é criada mesmo assim e tem "Abrir vídeo".
5. A linha do vídeo avulso em Importações diz "Já estava na Biblioteca"; o
   formulário de Importações diz o mesmo.
6. Playlist e lote: a notificação e a linha mostram adicionados, já existiam,
   atualizados e falharam; o selo do item que já existia diz "Já estava na
   Biblioteca".
7. Item sem vídeo na Biblioteca mostra "Sem vídeo", nunca "null".
8. O painel de notificações tem os filtros Todas, Importações e Resumos; cada
   um mostra só o seu grupo e a contagem de não lidas do grupo.
9. O sino mostra o total de não lidas e o rótulo traz a divisão por grupo.
10. Cada item tem etiqueta com ícone do seu tipo (Vídeo, Playlist, Lote,
    Resumo).
11. Marcar como lida, abrir ou excluir atualiza a contagem do grupo e o sino;
    "Limpar tudo" limpa todos os grupos.
12. "Mostrar mais" pagina dentro do filtro ativo.
13. Nenhuma exceção JavaScript; nada muda fora do escopo.

## 6. Validação

- `npx tsc --noEmit`, `npm test`, `npm run verificar`, `npm run build`.
- `node --check` nos módulos de interface tocados.
- E2E em Chromium real: suíte nova `test:e2e:duplicados-e-notificacoes` (com
  dublês de yt-dlp e de IA) e todas as 21 suítes existentes.

## 7. Registro da entrega

Validação de 19/12/2026, em Linux, Node v22.22.3, SQLite 3.51.3, Chromium
headless 158 fora do repositório, provedor de IA HTTP controlado e ingestão
simulada por dublê do yt-dlp; dados descartáveis. Nenhum serviço real.

### 7.1 Resultados

| Comando | Resultado |
| --- | --- |
| `npx tsc --noEmit` | exit 0 |
| `npm test` | 433 testes, 433 aprovados, 0 falhas, 0 ignorados (426 antes: 4 novos em `testes/unidade/notificacoes.test.ts`, 2 em `testes/integracao/notificacoes.test.ts` e 1 em `testes/integracao/rotas-ingestao.test.ts`) |
| `npm run verificar` | exit 0 ("TUDO OK") |
| `npm run build` | exit 0 (`dist/`) |
| `npm run test:e2e:duplicados-e-notificacoes` | 14/14 (nova; os treze critérios de aceite e a ausência de erro de página) |
| `npm run test:e2e` | 57/57 cenários |
| `npm run test:e2e:refinamentos` | 9/9 |
| `npm run test:e2e:resumos` | 9/9 |
| `npm run test:e2e:estilos` | 6/6 |
| `npm run test:e2e:estilo-padrao` | 9/9 |
| `npm run test:e2e:estilos-recuperacao` | 9/9 |
| `npm run test:e2e:filtro-situacao` | 9/9 |
| `npm run test:e2e:ordem-colunas` | 11/12 — falha preexistente ("Arrastar por toque em tela estreita"), idêntica na base `e8e5b76`; é o assunto da fatia 4 |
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
| `npm run test:e2e:atualizacao-biblioteca` | 9/9 (8 antes; um cenário novo, ver §7.2) |
| `npm run test:e2e:estado-leitura` | 11/11 |

São 22 execuções de E2E (256 cenários): 255 aprovados e a mesma falha
preexistente das fatias 1 e 2. Evidências em
`Continuidade de Projeto/f8-fatia3-2026-12-19/` (`e2e-logs/` com as 22 saídas e
`capturas/` com as capturas das suítes nova e de atualização da Biblioteca),
fora do Git.

Uma execução de `npm test` logo depois do lote de E2E acusou 1 falha sem a
saída capturada; as 16 execuções seguintes (3 sob carga de CPU, 8 em segundo
plano) passaram 433/433, e mais 3 na validação da fatia 4 (19/12/2026). A
falha não foi reproduzida nem identificada. Está registrada aqui como
pendência de investigação, não como resultado aprovado.

### 7.2 Defeitos encontrados na validação e corrigidos

Os dois são da fatia 1 e apareceram porque a fatia 3 mudou o tempo dos ciclos
da fila; nenhum é regressão do que esta fatia entrega.

- **"Mostrar" levava ao vídeo errado.** O aviso de vídeo novo fora da área
  visível guardava a posição que o vídeo tinha no instante em que entrou. Num
  lote anunciado em dois ciclos, o primeiro vídeo anunciado (o último da lista,
  posição 0 na época) empatava com o topo real e o "Mostrar" rolava até ele:
  a lista parava uma linha abaixo do topo e o vídeo certo ficava escondido
  atrás do cabeçalho. Agora vale a posição de agora na lista carregada
  (`bibliotecaUI.posicaoNaLista`); a guardada só serve para o que ainda não foi
  carregado. O cenário novo "lote no meio em dois ciclos: 'Mostrar' leva ao
  vídeo mais acima, não ao primeiro anunciado" (`atualizacao-biblioteca.mjs`)
  falha sem a correção e passa com ela.
- **Lista em branco depois de rolar com um quadro pendente.** O fim de
  `carregar` agenda um quadro de desenho com a posição congelada. Uma rolagem
  que chegava antes desse quadro era ignorada por `agendar()` (já havia quadro),
  o quadro pendente desenhava a janela antiga e nada mais a corrigia: com a
  rolagem no fim, as linhas do topo ficavam fora da área visível e a lista
  parecia vazia. `agendar(posicao)` passou a aceitar a posição da rolagem
  mesmo com quadro pendente. Roteiro de depuração fora do repositório
  (atrasando `requestAnimationFrame` em um quadro): sem a correção o quadro
  pendente desenha `posicao=0` com `scrollTop=4647`; com a correção desenha
  `posicao=4671`. Nos dois casos um segundo evento de rolagem (4647, depois
  que o redesenho mudou a altura) desenha o certo, de modo que o estado final
  e o código de saída do roteiro são iguais com e sem a correção: só os
  registros diferem. A suíte `estado-leitura` falhou 2 de 4 vezes antes da
  correção (e 1 de 5 sob carga de CPU) e passou 8 de 8 sob carga depois; que
  essas falhas tenham sido causadas por este defeito é plausível, mas não foi
  provado.

### 7.3 Ajustes em testes existentes

- `notificacoes.mjs`: descrição da playlist com os contadores da §2.1.
- `resultado-importacao.mjs`: contadores do lote, selo "Já estava na Biblioteca"
  e "Sem vídeo" no lugar de "null".
- `executar.mjs` e `atualizacao-biblioteca.mjs`: textos dos contadores.
- `estabilizacao-f6b.mjs`: para o vídeo que já existe (`resumoauto1`), a
  janela agora pede confirmação: espera o aviso, clica "Adicionar mesmo assim".
- `atualizacao-biblioteca.mjs`: cenário novo dos dois ciclos (§7.2).
- `estado-leitura.mjs`: `rolarParaBaixo` e `rolarParaTopo` esperam a janela
  desenhada acompanhar a rolagem; no último cenário, a linha é esperada no topo
  em vez de conferida logo depois do pedido de posição; em caso de falha a
  suíte imprime o estado da tela (rolagem, linhas desenhadas, espaçadores).
- `package.json`: script `test:e2e:duplicados-e-notificacoes`.

### 7.4 Limites

- Sem YouTube, yt-dlp ou modelo de IA reais; dublês e provedor controlado não
  homologam serviço real.
- Só Chromium headless em Linux; Windows não executado.
- A consulta prévia da janela Adicionar link vale para o tipo "Vídeo"; a lista
  colada (lote) não é conferida antes de enfileirar (fora do escopo).
- `typecheck` não cobre o JavaScript da interface; os módulos tocados passaram
  por `node --check` e pelas suítes E2E.
- A correção de `agendar` foi exercitada em Chromium headless; o comportamento
  em outros navegadores não foi medido.
