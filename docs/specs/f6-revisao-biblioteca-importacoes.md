# SPEC — Revisão da Biblioteca e de Importações

**Status** — autorizada pelo proprietário em 17/12/2026, por pedido direto. Base: branch `arena/db2acea9-contextflow` em `e4dd546` (entrega de estilo padrão e escolha de resumo), já integrada em `contextflow_node` pelo PR #2. A implementação acontece na própria branch de revisão. F7, F8 e sincronização continuam fora do escopo.

## 0. Estilo padrão de resumo

### Reprodução (feita antes de alterar o código)

Passos do pedido: salvar **Tópicos** em Configurações, recarregar, clicar direto em **Gerar resumo**; conferir o estilo salvo, o estilo exibido na confirmação e o estilo enviado ao motor. Chromium real via Playwright, aplicação e SQLite descartáveis, provedor HTTP controlado.

| Ambiente | Estilo salvo | Estilo na confirmação | Estilo enviado ao motor |
|---|---|---|---|
| `e4dd546`, processo limpo | `bullets` (Tópicos) | "Estilo: Tópicos" | `bullets`; o provedor recebeu as instruções de Tópicos |
| Prévia ao vivo (motor iniciado antes da entrega) | nenhum — a gravação é recusada ("Provedor de resumos inválido") | "Estilo: Personalizado" | `custom` |

### Causa encontrada

Na prévia ao vivo, o processo do motor foi iniciado antes desta entrega e continuou em memória com o código anterior: `GET /api/resumos/configuracao` não devolve `estiloPadrao` e `POST` não conhece `somenteEstilo`. A interface, servida do disco, já era a nova. Com esse par, a preferência nunca é salva e a interface resolve a ausência como Personalizado, sem avisar. No código de `e4dd546`, com processo limpo, os três pontos conferem.

### Correção

1. **Motor sem suporte explícito.** `GET /api/resumos/configuracao` sempre devolve `estiloPadrao` (string). Se o campo não vier, a interface trata como falha recuperável — mensagem que pede reinício do aplicativo — e bloqueia a ação dependente, em vez de gerar em silêncio em outro estilo.
2. **Leitura antiga não sobrescreve a nova.** Só a leitura de catálogo e preferência mais recente escreve no cache; uma leitura em voo iniciada antes de uma troca de preferência não devolve o valor anterior.
3. **Prévia reiniciada** com o código vigente.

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
- O motor informa `naBiblioteca` no detalhe do trabalho; a ação só aparece quando o vídeo existe.

## Prova

Chromium real via Playwright, aplicação e SQLite descartáveis, provedor HTTP controlado e ingestão simulada. Suíte `npm run test:e2e:revisao`, com os cenários:

1. Estilo padrão: persistência após recarregar e após reiniciar o motor; clique principal na Biblioteca em lote e no painel; escolha pontual pela seta; estilo recebido pelo provedor; Adicionar link (vídeo, playlist, lote) começando no padrão; ação da aba no estilo da aba; confirmação, histórico e versão fixada; motor sem `estiloPadrao` bloqueia com erro recuperável.
2. Filtro Sem resumo com vídeos pronto, pendente, com falha e sem geração, combinado com outro filtro.
3. Limpar filtros com o painel fechado e recorte da barra lateral; seleção preservada.
4. Ordenação nas duas direções em todos os cabeçalhos, com mais de uma página de resultados; vazias no fim.
5. Abrir na Biblioteca a partir de vídeo individual, item de lote e item de playlist, com filtro anterior que esconderia o vídeo.

Além da suíte nova: `typecheck`, `npm test`, `build`, `verificar`, `test:e2e` (CDP) e todas as suítes Playwright existentes.

## Limites

- Nenhum modelo, serviço ou YouTube real é chamado.
- O texto ordenado em Conteúdo do resumo é o texto visível da versão exibida, sem os marcadores de Markdown mais comuns (título, lista, citação, ênfase, código, link). A conversão é um espelho do renderizador da grade, não o renderizador em si.
- "Gerando" continua aparecendo só quando a geração está em execução; na fila, a situação exibida é "Sem resumo", como hoje.
- A ação Abrir na Biblioteca não limpa filtros nem rola a lista até a linha.
