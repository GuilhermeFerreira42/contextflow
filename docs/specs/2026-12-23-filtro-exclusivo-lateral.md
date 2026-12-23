# SPEC — Filtro exclusivo da barra lateral

Data: 23/12/2026. Branch `arena/149091ac-contextflow`. Fatia 2, depois da
atualização dos vídeos expandidos das coleções. Sem PR, sem merge e sem push
não autorizado.

## 1. Pedido

Ao clicar em **Canais**, **Playlists**, **Data de importação** ou **Minhas
coleções**, os recortes de organização anteriores devem ser limpos antes do
novo filtro. A navegação deve trocar o recorte, não acumulá-lo com recortes de
outros grupos. `#busca` deve ser preservada. **Todos os vídeos** limpa os
recortes de organização.

## 2. Fatos observados

- `biblioteca.js` tem `aplicarFiltro()` para o próprio `<select>` e
  `aplicarIntervaloData()` para `intervaloData`; os filtros são aditivos na
  consulta atual.
- `limparFiltros()` limpa também `#busca`; não pode ser usado como limpeza
  exclusiva dos recortes da árvore.
- `arvore-organizacao.js` chama `aoFiltrar` para canal, playlist, data e
  coleção. “Ver todos” chama `aoLimpar`.
- `selecao-resultados.js` mantém a seleção por IDs e consulta os mesmos
  filtros da Biblioteca; a troca de recorte não deve apagar essa seleção.

## 3. Decisões

1. Criar uma limpeza dedicada dos recortes de organização:
   `filtro-canal`, `filtro-playlist`, `filtro-colecao` e `intervaloData`.
   Antes de aplicar o novo nó, limpar os demais desses quatro campos e depois
   definir somente o filtro escolhido no clique.
2. Preservar `#busca`, os filtros que não vêm da organização (estado, leitura,
   resumo e período do resumo), a ordenação e a seleção. Não disparar eventos
   `change` artificiais nos selects; fazer uma única recarga com os parâmetros
   finais.
3. **Todos os vídeos** usa a mesma limpeza dedicada dos quatro recortes de
   organização e remove a marcação do nó. Preserva `#busca` e os demais
   filtros. O botão geral **Limpar filtros** continua limpando tudo, inclusive
   a busca, como antes.
4. Os chips e o contador passam a refletir o resultado da consulta única; não
   há segundo mecanismo de filtro ou uma lista paralela.

## 4. Matriz de aceite

| Cenário | Ação | Resultado observável |
| --- | --- | --- |
| Playlist → coleção | Clicar nos dois nós | Só o recorte de `filtro-colecao` permanece entre os da organização |
| Coleção → canal | Clicar no canal | `filtro-canal` substitui playlist, coleção e data |
| Canal → data | Clicar no mês | `intervaloData` substitui o canal |
| Busca ativa | Navegar entre grupos | `#busca`, seu chip e a seleção são preservados |
| Todos os vídeos | Usar a ação da seção | Os quatro recortes de organização saem; busca e demais filtros ficam |
| Limpeza geral | Usar **Limpar filtros** | Comportamento anterior preservado: limpa também a busca |

## 5. Validação

Novo cenário E2E em Chromium real com canal, playlist, data e coleção
descartáveis. Conferir valores dos selects, parâmetros da consulta, busca,
chips, seleção e quantidade de recargas. Executar as suítes de filtros,
seleção e coleções, além da regressão completa. Aceite humano no Windows é
separado.

## 6. Limites

Nenhuma mudança no motor, rotas ou modelo de dados. A limpeza deve acontecer
na interface, antes da consulta; não se deve depender de F5 para remover os
parâmetros antigos.

## 7. Resultado registrado

A implementação separou `limparRecortesOrganizacao()` da limpeza geral e
adicionou o callback `aoLimparOrganizacao` para “Ver todos”. A nova suíte
`filtro-organizacao.mjs` passou **6/6** em Chromium real: playlist → coleção →
canal → data, preservação de busca/painel/seleção, “Ver todos” e limpeza geral.
Asserções também conferem uma única recarga por clique e nenhum evento
`change` artificial.

Validação da fatia: typecheck, **574/574** testes, build, fumaça e **28/28
comandos E2E** passaram. Aceite humano no Windows continua pendente.
