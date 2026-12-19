# SPEC — F8, fatia 2: estado de leitura por vídeo e coluna "Resumo em"

Data: 19/12/2026. Base: `b5010f7` (registro do pedido de 19/12/2026, sobre a
fatia 1 `404343e`). Ramo de trabalho: `arena/031ac07a-contextflow`.

Escrita antes de qualquer mudança de comportamento, como pedem `AGENTS.md` e a
skill de execução por fatias. O que não estiver aqui não entra nesta fatia.
Decisões de produto: [`pedidos-2026-12-19.md`](../pedidos-2026-12-19.md), fatia 2.

## 1. Objetivo e escopo

Problemas 2 e 6 relatados pelo proprietário em 19/12/2026:

- **2 — não sei o que já li**: depois de ler o conteúdo de um vídeo, não há
  como registrar que aquilo foi lido; a lista não distingue lidos de não lidos.
- **6 — me perco quando resumo muitos vídeos**: depois de resumir uma seleção
  grande, não dá para saber quais já foram resumidos e quando isso aconteceu.

Esta fatia entrega:

1. **Lido por vídeo**, marcado só manualmente, gravado no banco (data/hora da
   leitura; nulo = não lido), com botão na linha da Biblioteca e no painel de
   leitura, sinal discreto na linha e filtro "Não lidos"/"Lidos".
2. **Coluna "Resumo em"**: data e hora em que o resumo exibido na grade foi
   gerado, ordenável e filtrável por período (hoje, última hora, intervalo),
   com valor **gravado** — a ordenação não calcula nada por linha.

Fora do escopo: avisos de "já existia", contadores de playlist/lote e separação
das notificações (fatia 3); arrastar a linha inteira e o cabeçalho (fatia 4).
A aceitação da F7 continua intocada; nenhuma coleção é apagada; nenhum PR é
aberto.

## 2. Decisões de produto

### 2.1 Lido por vídeo

- **Só manual.** Botão de alternar na linha da Biblioteca e no painel de
  leitura. Abrir o painel **não** marca nada. Não há marcação em lote.
- **Vale para o vídeo.** Regerar o resumo, reimportar ou fixar outra versão
  **não** volta o vídeo para "não lido": a coluna só é escrita pela ação
  explícita. Remover o vídeo e importá-lo de novo cria um vídeo novo, não lido.
- **Sinal discreto na linha**: um ponto antes do título quando o vídeo está
  lido (`tr[data-lido="true"]`), mais o botão de alternar ao lado do título.
  O botão é o controle; o ponto é o sinal. Sem coluna "Lido" própria.
- **Filtro "Leitura"** no painel de filtros: Todos, Não lidos, Lidos. Vira chip
  removível e conta no número do botão Filtros, como os demais.
- **Com o filtro "Leitura" ativo**, alternar um vídeo que sai do conjunto
  recarrega a lista ancorada (a linha some); sem filtro, só a linha muda.

### 2.2 Coluna "Resumo em"

- **O que mostra**: o momento em que a versão do resumo **exibida na grade**
  ficou pronta — a fixada pelo usuário, se existir e estiver pronta; senão a
  pronta mais recente (texto mais longo como desempate), incluindo as linhas
  legadas ainda sem versão. É a mesma regra que decide o texto da coluna
  "Conteúdo do resumo". Sem resumo pronto: `—`.
- **Valor gravado.** `videos.resumo_em` é mantido por gatilhos do banco, então
  ordenar e filtrar leem uma coluna, sem subconsulta por linha. A migração
  preenche o acervo existente com a mesma regra.
- **Ordenação**: clique no cabeçalho, como nas demais colunas. Vídeos sem
  resumo vão para o fim nas duas direções, como já acontece com "Conteúdo do
  resumo". A posição de uma linha é calculada pelo motor também nesta
  ordenação, porque o valor é gravado.
- **Filtro por período** no painel de filtros, "Resumo em": Qualquer data,
  Hoje, Última hora, Intervalo. "Intervalo" mostra dois campos de data (De,
  Até; dias inteiros, no fuso de quem está na tela). Vídeo sem resumo nunca
  entra em um período.
- **Posição padrão**: logo depois de "Conteúdo do resumo", antes de "Situação
  do resumo" (que continua sendo a última coluna). Entra no painel
  Visualização: ordem, ocultar e redimensionar.
- **Quem já tem ordem gravada**: a coluna nova entra no lugar padrão — logo
  depois de "Conteúdo do resumo" — sem mudar a ordem relativa das colunas já
  salvas. As demais colunas que faltarem numa ordem gravada continuam indo
  para o fim, na ordem padrão (regra da F6): a exceção vale só para a coluna
  nova (`COLUNAS_NOVAS`, em `biblioteca.js`).
- **Resumo concluído com a grade ordenada por "Resumo em"**: a linha muda de
  lugar pela posição que o motor informa, sem recarregar a lista. Com filtro de
  situação ou de período ativo, a lista é recarregada de forma ancorada,
  porque o conjunto muda.

### 2.3 Decisões por padrão

Não houve pergunta ao proprietário (regra de 19/12/2026: decidir pelo padrão
mais simples e consistente com as respostas e registrar aqui).

| Tema | Decisão |
| --- | --- |
| Marcação em lote | Não existe nesta fatia: o pedido diz "só manualmente". |
| Onde fica o botão na linha | Ao lado do título, na célula "Vídeo"; fica sempre visível, inclusive no modo Compacto. |
| Linha provisória de importação | Sem botão (ainda não há vídeo); "Resumo em" mostra `—`. |
| Filtro "Leitura" | Um `<select>` no painel de filtros, como Estado/Canal/Playlist/Coleção. |
| "Hoje" e "Última hora" | Calculados na interface a cada consulta, no fuso local de quem está na tela, e enviados como intervalo ISO semiaberto `[de, até)`. |
| "Intervalo" | Dois campos de data, dias inteiros; ao escolher "Intervalo", os dois campos já vêm com a data de hoje. |
| "Última hora" | `resumoDe` = agora − 1 h, sem limite superior. |
| Qual carimbo de tempo é o "Resumo em" | `atualizado_em` da versão exibida: o instante em que ela ficou pronta. |
| Vídeos sem resumo na ordenação | No fim, nas duas direções. |
| Índice dedicado em `resumo_em`/`lido_em` | Não: a ordenação passa a ler coluna gravada, e o custo de escrita dos gatilhos não se paga com um índice de baixa seletividade. |
| Campos novos em `Video` | Opcionais no contrato compartilhado; sempre presentes na consulta da Biblioteca. |

## 3. Contratos

### 3.1 Banco — migração 9 (`lido_em`, `resumo_em`)

- `ALTER TABLE videos ADD COLUMN lido_em TEXT` — ISO-8601; `NULL` = não lido.
- `ALTER TABLE videos ADD COLUMN resumo_em TEXT` — ISO-8601 do resumo exibido;
  `NULL` = sem resumo pronto.
- Preenchimento: `UPDATE videos SET resumo_em = <regra do resumo exibido>`.
- Gatilhos `AFTER INSERT/UPDATE/DELETE` em `resumos_versoes`,
  `resumos_selecoes` e `resumos` recalculam `resumo_em` do vídeo afetado. A
  expressão é a mesma de `sqlTextoResumoExibido`, trocando o texto por
  `atualizado_em` (`sqlResumoExibidoEm`, em `persistencia/resumo-exibido-sql.ts`).
- Reversão: remove os gatilhos e as duas colunas.
- O backup da base anterior é o de `Banco.migrar()` (VACUUM INTO), como em
  toda migração.

### 3.2 Motor

- `Video`: `lidoEm?: string | null`, `resumoEm?: string | null`.
- `FiltroBiblioteca`: `lido?: boolean`, `resumoDe?: string`, `resumoAte?: string`;
  `ordenacao` ganha `'resumo_em'` (`CAMPOS_ORDENACAO`).
- `GET /api/biblioteca`, `/api/biblioteca/ids`, `/api/biblioteca/posicao`:
  `lido=1` (lidos) / `lido=0` (não lidos); `resumoDe` e `resumoAte` (ISO-8601,
  semiaberto). Valor inválido → 422.
- `PATCH /api/biblioteca/:id/lido` com `{ "lido": true | false }` →
  `{ videoId, lido, lidoEm }`. Vídeo inexistente → 404; corpo inválido → 422.
  A ação é idempotente: informa o estado desejado, não alterna.
- `RepositorioBiblioteca.definirLido(id, lido)` nas duas implementações
  (SQLite e memória). A memória espelha os novos filtros e a ordenação.
- Ordenação `resumo_em`: `resumo_em DIREÇÃO, criado_em DESC, id ASC`, com os
  sem resumo no fim; o cursor paginado e o cálculo de posição seguem a mesma
  regra (a posição continua recusada para `resumo` e `resumo_estado`, que são
  calculados por linha).

### 3.3 Interface

- Linha: `tr[data-lido="true"]`; botão `.alternar-lido` com `aria-pressed` e
  rótulo "Marcar como lido"/"Marcar como não lido"; ponto no título por CSS.
- Painel de leitura: botão `#painel-lido` em Ações, com o mesmo estado; abrir
  o painel não marca; alternar no painel atualiza a linha da Biblioteca.
- Filtros: `#filtro-leitura` (`nao-lidos` | `lidos`), `#filtro-resumo-periodo`
  (`hoje` | `ultima-hora` | `intervalo`), `#filtro-resumo-de`,
  `#filtro-resumo-ate` dentro de `#filtro-resumo-intervalo`.
- Coluna: `th[data-coluna="resumo-em"][data-ordenacao="resumo_em"]`,
  `td[data-coluna="resumo-em"]` com data e hora (`dd/mm/aaaa hh:mm`) ou `—`.
- Fixar ou desafixar uma versão no painel atualiza a linha (texto e
  "Resumo em"), porque a versão exibida muda.

## 4. Modularidade

- O motor decide: o que é "lido", qual resumo está exibido e quando ele ficou
  pronto, a ordem e os filtros. A interface mostra e alterna.
- A regra do resumo exibido continua em um lugar só
  (`persistencia/resumo-exibido-sql.ts`); a migração e a consulta usam a mesma
  expressão.
- Nenhum módulo novo: a fatia estende `videos`, o repositório da Biblioteca, o
  serviço, a aplicação, a grade, o painel de leitura e os filtros.

## 5. Critérios de aceite

1. Marcar um vídeo como lido na linha mostra o ponto no título e o botão
   pressionado; desmarcar volta ao estado anterior.
2. Abrir o painel de leitura não marca nada; o botão do painel marca e
   desmarca, e a linha da Biblioteca acompanha.
3. Recarregar a página mantém o estado (gravado no banco).
4. Regerar o resumo de um vídeo lido não o torna não lido.
5. Filtro "Não lidos" mostra só não lidos; "Lidos", só lidos; o chip remove o
   filtro sem mexer nos outros.
6. A coluna "Resumo em" aparece logo depois de "Conteúdo do resumo", com data
   e hora do resumo exibido e `—` para quem não tem resumo.
7. Ordenar por "Resumo em" põe os mais recentes primeiro (e o inverso no
   segundo clique), com os sem resumo no fim nas duas direções; a ordem
   paginada do motor e a da grade coincidem.
8. Filtro "Hoje", "Última hora" e "Intervalo" restringem a lista ao período.
9. A coluna pode ser ocultada, reordenada e redimensionada pelo painel
   Visualização; quem tem ordem salva recebe a coluna nova no lugar padrão,
   sem perder a ordem.
10. Resumo concluído com a grade ordenada por "Resumo em" move a linha sem
    recarregar a lista.
11. Suíte completa verde: tipos, unidade, integração, build, `verificar` e
    todos os E2E, incluindo a suíte nova desta fatia.

## 6. Validação

- `npm run typecheck`, `npm test`, `npm run verificar`, `npm run build`.
- Integração nova: `testes/integracao/biblioteca-leitura-resumo.test.ts` —
  migração e gatilhos (incluindo carga existente e reversão), acordo entre
  `resumo_em` e a leitura do resumo exibido, filtros, ordenação com cursor,
  posição, `PATCH /lido`, repositório em memória.
- E2E novo: `npm run test:e2e:estado-leitura` — os onze critérios de aceite na
  interface real, com Chromium headless, dados descartáveis e dublês.
- Todas as 20 suítes E2E existentes continuam passando.

## 7. Registro da entrega

Validação de 19/12/2026, em Linux, Node v22.22.3, Chromium headless
158.0.8127.0 fora do repositório, provedor de IA HTTP controlado e ingestão
simulada por dublê do yt-dlp; dados descartáveis. Nenhum serviço real.

### 7.1 Resultados

| Comando | Resultado |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm test` | 426 testes, 426 aprovados, 0 falhas, 0 ignorados (412 antes: 12 novos em `testes/integracao/biblioteca-leitura-resumo.test.ts` e 2 do laço sobre `CAMPOS_ORDENACAO` em `biblioteca-revisao.test.ts`, que passou a cobrir `resumo_em`) |
| `npm run build` | exit 0 (`dist/`) |
| `npm run verificar` | exit 0 ("TUDO OK") |
| `npm run test:e2e:estado-leitura` | 11/11 (nova; os onze critérios de aceite) |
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
| `npm run test:e2e:ordem-colunas` | 11/12 — falha preexistente ("Arrastar por toque em tela estreita"), idêntica na base `e8e5b76` neste ambiente e na máquina do proprietário; é o assunto da fatia 4 |

São 21 suítes E2E (241 cenários): 240 aprovados e a mesma falha preexistente da
fatia 1. Evidências em
`Continuidade de Projeto/f8-fatia2-2026-12-19/` (`e2e-logs/` com as 21 saídas e
`capturas/` com oito capturas da suíte nova), fora do Git.

### 7.2 Defeitos encontrados na validação e corrigidos

- **Posição errada entre vídeos sem resumo.** Na ordenação `resumo_em`, o
  desempate comparava com `=` um valor `NULL` e a posição vinha um a menos.
  Passou a comparar com `IS` (`desempateSemTexto`).
- **`definirLido` não era idempotente.** Cada chamada sobrescrevia `lido_em`.
  Agora marcar usa `COALESCE(lido_em, agora)` e desmarcar grava `NULL`.
- **Data inválida aceita.** `Date.parse('2026-02-30')` vira 02/03. `instanteIso`
  confere ano, mês e dia antes de aceitar.
- **Data e hora com vírgula.** `toLocaleString` com `dateStyle`/`timeStyle`
  imprimia "19/12/2026, 17:28" em alguns ICU. `dataHora()` monta
  `dd/mm/aaaa hh:mm` à mão.
- **Ordem gravada.** A primeira versão punha *toda* coluna que faltava depois
  da antecessora padrão, o que mudava a regra da F6 ("o que falta volta ao
  fim"); corrigida para valer só para a coluna nova. Um roteiro de depuração
  fora do repositório mostrou em seguida a coluna nova duplicada na ordem
  (entrava duas vezes: no fim e no lugar padrão); a lista de "falta" passou a
  excluir `COLUNAS_NOVAS`.

### 7.3 Ajustes em testes existentes

- `biblioteca-revisao.test.ts` (integração): o laço sobre `CAMPOS_ORDENACAO`
  ganhou a ordem esperada de `resumo_em` (sem resumo por último).
- `repositorio-sqlite.test.ts` (unidade): a leitura do vídeo agora traz
  `lidoEm: null` e `resumoEm: null`.
- `ordem-colunas` (E2E): ordem padrão com a coluna nova; 7 caixas, 8 alças e
  16 botões no painel; listas esperadas depois de cada movimento; na
  preferência corrompida, "Resumo em" entra logo depois de "Conteúdo do
  resumo" e as demais colunas continuam no fim.
- `painel-visualizacao` (E2E): o teto de altura do painel passou de 310 para
  336 px (uma linha a mais, 26 px).
- `revisao-biblioteca` (E2E): `resumo_em` entrou na lista de cabeçalhos e no
  laço de ordenação; os instantes dos resumos semeados passaram a variar por
  vídeo; o texto esperado da célula é calculado por `Intl` no fuso da página.
- `filtro-situacao` (E2E): o painel de filtros tem seis seletores (Estado,
  Canal, Playlist, Coleção, Leitura, Resumo em) e nenhum chamado "Resumo".
- `ordenacao-titulo` (E2E): ordem do cabeçalho com a coluna nova.

### 7.4 Limites

- Sem YouTube, yt-dlp ou modelo de IA reais; dublês e provedor controlado não
  homologam serviço real.
- Só Chromium headless em Linux; Windows não executado. A suíte nova não cobre
  tela estreita.
- `typecheck` não cobre o JavaScript da interface; os módulos tocados passaram
  por `node --check` e pelas suítes E2E.
- **Em janelas estreitas a coluna fica fora da área visível.** Com as larguras
  padrão, a tabela tem 1.404 px de conteúdo; em 1440×1000 a área visível tem
  1.146 px e "Resumo em" fica à direita, alcançável pela rolagem horizontal da
  tabela (que já existia: antes desta fatia, a última coluna já ficava fora da
  tela nessa largura). Sem rolagem horizontal, tudo cabe a partir de cerca de
  1.700 px de largura de janela. A posição da coluna foi decisão do
  proprietário; quem quiser vê-la antes pode ocultar ou reordenar colunas no
  painel Visualização.
- A suíte nova fixa o relógio da página no início da execução e confere as
  datas contra o `resumoEm` devolvido pela API; não é prova de fuso horário
  diferente do da máquina de teste.
- Aceite humano pendente; sem PR.
