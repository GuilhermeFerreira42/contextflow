# SPEC — Revisão da Biblioteca e de Importações

**Status** — autorizada pelo proprietário em 17/12/2026, por pedido direto. Base: branch `arena/db2acea9-contextflow` em `e4dd546` (entrega de estilo padrão e escolha de resumo), já integrada em `contextflow_node` pelo PR #2. A implementação acontece na própria branch de revisão. F7, F8 e sincronização continuam fora do escopo. Implementada em 17/12/2026 (`1e6bd10`, `6c99999`, `a516f77`, `1d285f3`, `81447a9`, `3468453`) e integrada em `contextflow_node` pelo PR #3; aceite humano pendente.

## 0. Estilo padrão de resumo

### Reprodução (feita antes de alterar o código)

Passos do pedido: salvar **Tópicos** em Configurações, recarregar, clicar direto em **Gerar resumo**; conferir o estilo salvo, o estilo exibido na confirmação e o estilo enviado ao motor. Chromium real via Playwright, aplicação e SQLite descartáveis, provedor HTTP controlado.

| Ambiente | Estilo salvo | Estilo na confirmação | Estilo enviado ao motor |
|---|---|---|---|
| `e4dd546`, processo limpo | `bullets` (Tópicos) | "Estilo: Tópicos" | `bullets`; o provedor recebeu as instruções de Tópicos |
| Prévia ao vivo (motor iniciado antes da entrega) | nenhum — a gravação é recusada ("Provedor de resumos inválido") | "Estilo: Personalizado" | `custom` |

### Causa encontrada

Na prévia ao vivo, o processo do motor foi iniciado antes desta entrega e continuou em memória com o código anterior: `GET /api/resumos/configuracao` não devolve `estiloPadrao` e `POST` não conhece `somenteEstilo`. A interface, servida do disco, já era a nova. Com esse par, a preferência nunca é salva e a interface resolve a ausência como Personalizado, sem avisar. No código de `e4dd546`, com processo limpo, os três pontos conferem.

Confirmada em 17/12/2026: depois de reiniciar a instância, com a mesma pasta de dados, o mesmo proxy e o mesmo provedor de demonstração, `POST { somenteEstilo: true, estiloPadrao }` é aceito e a preferência fica persistida; o valor anterior da demonstração foi restaurado e conferido por hash (`Continuidade de Projeto/revisao-biblioteca-f6/06-preview-estilo-padrao.log`). A conferência completa em navegador real, com gravação, foi feita em processo limpo (`test:e2e:revisao`, cenário 6); na prévia ao vivo a leitura da interface foi conferida sem gravar.

### Correção

1. **Motor sem suporte explícito.** `GET /api/resumos/configuracao` sempre devolve `estiloPadrao` (string). Se o campo não vier, a interface trata como falha recuperável — mensagem que pede reinício do aplicativo — e bloqueia a ação dependente, em vez de gerar em silêncio em outro estilo.
2. **Leitura antiga não sobrescreve a nova.** Só a leitura de catálogo e preferência mais recente escreve no cache; uma leitura em voo iniciada antes de uma troca de preferência não devolve o valor anterior.
3. **Prévia reiniciada** com o código vigente (feito em 17/12/2026).

### Garantias (inalteradas)

- O clique principal usa a preferência salva na Biblioteca (inclusive em lote) e no painel do vídeo.
- Em **Adicionar link**, ao habilitar o resumo automático, o seletor começa com o padrão vigente, para vídeo, playlist e lote.
- A seta continua escolhendo outro estilo só naquela operação; a ação dentro de uma aba usa o estilo da própria aba.
- Confirmação, histórico e versão fixada na Biblioteca permanecem como estão.

## 1. Filtro de resumo

- A caixa **Com resumo** vira um seletor com **Todos**, **Com resumo** e **Sem resumo**.
- **Sem resumo** é todo vídeo que ainda não tem versão pronta em nenhum estilo — inclusive com geração pendente ou com falha. A decisão usa as versões (`resumos_versoes`) e as linhas legadas prontas (`resumos`), não a coluna projetada `tem_resumo`.
- O filtro combina com os demais e vale para o conjunto inteiro de resultados (total e paginação).

## 2. Limpar filtros

- **Limpar filtros** fica ao lado do botão **Filtros** e aparece sempre que houver filtro ativo — inclusive quando o recorte vem da barra lateral e o painel de filtros está fechado. Busca preenchida também conta como filtro ativo.
- O clique limpa os filtros do painel, o recorte da barra lateral (canal, playlist, coleção, data) e a busca; a lista volta a ser a completa. A barra lateral perde a marcação do nó.
- A seleção de vídeos é preservada: ela tem o próprio botão **Limpar**.

## 3. Ordenação

- Todos os cabeçalhos de dados ordenam: Vídeo, Canal, Duração, Adicionado, Estado, Conteúdo do resumo e Situação do resumo. A coluna de seleção continua só selecionando.
- O clique alterna crescente/decrescente; a direção fica visível no cabeçalho (seta desenhada por CSS, sem depender de glifo da fonte) e em `aria-sort`.
- A ordenação vale para todos os resultados filtrados antes da paginação (cursor sobre o valor ordenado, com desempate estável por data e ID).
- Valores: data real (`criado_em`) e duração real em segundos; texto da versão exibida para Conteúdo do resumo; rótulo exibido para Situação do resumo (Pronto, Gerando, Falhou, Sem resumo).
- Em Conteúdo do resumo, células vazias ficam no fim nas duas direções.

## 4. Abrir na Biblioteca

- Em Importações, a ação **Abrir na Biblioteca** entra nas ações de um vídeo individual e de cada item de lote ou playlist que já exista na Biblioteca — mesmo sem resumo.
- A ação localiza pelo ID do vídeo e abre o painel correspondente. Filtros, busca ou ordenação anteriores não impedem o acesso: o painel é aberto por ID, sem limpar o que o usuário tinha na lista.
- O motor informa `videoIdBiblioteca` (ID do vídeo na Biblioteca, ou `null`) no detalhe do trabalho e nos itens; a ação só aparece quando o vídeo existe.

## Prova

Chromium real via Playwright, aplicação e SQLite descartáveis, provedor HTTP controlado e ingestão simulada. Suíte `npm run test:e2e:revisao`, com os cenários:

1. Filtro de resumo: seletor Todos / Com resumo / Sem resumo — pendente e falha contam; combina com outro filtro; vale para o conjunto inteiro.
2. Limpar filtros: ao lado de Filtros com o painel fechado; limpa recorte da barra lateral e busca; preserva a seleção.
3. Coluna de seleção só seleciona: clicar no cabeçalho não ordena.
4. Ordenação: todos os cabeçalhos, nas duas direções, sobre o conjunto inteiro (mais de uma página); indicador visível; vazias no fim.
5. Importações: Abrir na Biblioteca em vídeo individual, item de playlist e item de lote — com filtro que esconderia o vídeo, e sem resumo.
6. Estilo padrão: salvar Tópicos, recarregar e reiniciar o motor; clique principal na Biblioteca (lote) e no painel; seta pontual; estilo recebido pelo provedor.
7. Estilo padrão: confirmação, histórico e versão fixada permanecem.
8. Adicionar link: o seletor de resumo automático começa no padrão vigente — vídeo, playlist e lote.
9. Motor sem `estiloPadrao`: erro recuperável bloqueia a ação dependente, sem gerar em outro estilo.
10. Leitura de estilos: só a mais recente escreve no cache; leitura em voo substituída não devolve o valor anterior.

Além da suíte nova: `typecheck`, `npm test`, `build`, `verificar`, `test:e2e` (CDP) e todas as suítes Playwright existentes.

## Limites

- Nenhum modelo, serviço ou YouTube real é chamado.
- O texto ordenado em Conteúdo do resumo é o texto visível da versão exibida, sem os marcadores de Markdown mais comuns (título, lista, citação, ênfase, código, link). A conversão é um espelho do renderizador da grade, não o renderizador em si.
- "Gerando" continua aparecendo só quando a geração está em execução; na fila, a situação exibida é "Sem resumo", como hoje.
- A ação Abrir na Biblioteca não limpa filtros nem rola a lista até a linha.
