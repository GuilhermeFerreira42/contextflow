# SPEC — Vídeos expandidos das coleções na barra lateral

Data: 23/12/2026. Branch `arena/149091ac-contextflow`, base `c9320a7`.
Fatia 1 de quatro; depende da sincronização de coleções já entregue. Sem PR,
sem merge e sem push não autorizado.

## 1. Pedido e objetivo

Ao sincronizar coleções ou alterar vínculos, invalidar o cache `videos` dos
nós de coleção afetados e recarregar automaticamente **somente os nós
expandidos**. Adicionar, remover e esvaziar vídeos deve atualizar imediatamente
a lista expandida, sem F5.

Fora do escopo: motor, rotas e modelo de dados; filtros e seleção da
Biblioteca; menus de contexto; modo `grade`. As fatias 2 a 4 têm SPECs próprias.

## 2. Fatos observados

- `arvore-organizacao.js` guarda os vídeos em `videos`, um `Map` com chave
  `${grupo}:${item.id}` e estado `{itens,total,cursor,carregando,aberto,erro}`.
- `carregarVideos()` lê a primeira página ao expandir e usa `aberto` para
  saber se a lista está expandida. `carregar()` relê os metadados da árvore,
  mas não invalida nem relê essas listas.
- `aplicacao.js` centraliza `sincronizarColecoes({vinculos})`; criar, renomear,
  esvaziar, excluir, adicionar e retirar vídeos já passam por essa função.
- Ao recolher, o estado `aberto` fica `false`, mas os itens continuam no
  `Map`. A fatia deve preservar esses nós recolhidos e não fazer requisição
  para eles.

## 3. Decisões de implementação

1. `arvoreUI.carregar({ recarregarColecoes: true })` será usado pela fonte
   única de sincronização. Sem callback, a própria árvore usará a mesma opção
   depois de criar, renomear, esvaziar ou excluir.
2. Depois de ler os metadados, a árvore percorre somente as entradas de
   `colecoes`:
   - entrada expandida e coleção ainda existente: substitui o estado por uma
     nova carga, mantém `aberto: true` e refaz a primeira página;
   - entrada recolhida e coleção existente: preserva estado e itens, sem
     requisição;
   - coleção que deixou de existir: remove a entrada, sem nova requisição.
   - os demais grupos (`canais`, `playlists`, `datas` e `todos`) não são
     tocados.
3. Cada carga guarda a identidade do estado que a iniciou. Se a entrada for
   substituída por uma invalidação enquanto a resposta estiver em curso, a
   resposta antiga não altera o estado novo nem provoca um redesenho com dados
   obsoletos.
4. Uma falha de uma lista fica no próprio nó e não impede os demais nós ou os
   demais módulos de coleção. A sincronização continua sem fila.

## 4. Matriz de aceite

| Cenário | Ação | Resultado observável |
| --- | --- | --- |
| Adicionar vídeo | Expandir a coleção e adicionar outro vídeo pela Biblioteca | O título novo aparece na lista expandida sem F5 |
| Retirar vídeo | Retirar um vídeo da coleção | O título sai da lista expandida |
| Esvaziar | Esvaziar a coleção pela árvore | A lista expandida mostra “nenhum vídeo” |
| Nó recolhido | Alterar vínculos com a coleção recolhida | Cache preservado, lista fechada e nenhuma requisição do nó |
| Coleção excluída | Excluir uma coleção expandida | Nenhuma nova leitura do nó excluído |
| Resposta atrasada | Invalidar durante uma leitura em curso | A resposta antiga não repõe títulos obsoletos |

## 5. Validação

Estender `platform/testes/e2e/sincronizacao-colecoes.mjs` com os cenários acima,
em Chromium real e banco descartável. Conferir também `node --check`,
`npm run typecheck`, `npm test`, `npm run verificar`, `npm run build` e a
regressão completa. Validação técnica não equivale a aceite humano no Windows.

## 6. Resultado registrado

A suíte foi estendida de 10 para 12 cenários e passou 12/12 em Chromium real,
sem F5 e sem exceção de JavaScript. Typecheck, 574 testes, build e fumaça
passaram. Duas rodadas completas tiveram 26/27 suítes cada: `resultado-importacao`
ficou 7/8 na primeira e passou 8/8 isoladamente; `resumos` ficou 8/9 na segunda
e passou 9/9 isoladamente. As falhas são as instabilidades já documentadas; não
foi obtida uma rodada completa sem nenhuma falha intermitente. Aceite humano
no Windows continua pendente.
