# SPEC — Terceiro modo de visualização `grade`

Data: 23/12/2026. Branch `arena/149091ac-contextflow`. Fatia 4, depois do menu
de contexto. Sem PR, sem merge e sem push não autorizado.

## 1. Objetivo

Adicionar `data-modo="grade"` junto de `ampliado` e `compacto`, com cartões
responsivos. A alternância deve ser instantânea e reutilizar o mesmo array
`itens`, cursor, paginação, filtros e seleção em memória, sem nova requisição
por causa da troca de modo.

## 2. Fatos observados

- `itensVisiveis()` devolve a lista carregada completa, incluindo provisórias
  quando necessário; `intervalo()` calcula somente a janela das linhas da
  tabela virtualizada.
- `carregarMais()` lê `/api/biblioteca` com os mesmos `parametrosAtuais` e
  `cursor`, anexa resultados a `itens` e atualiza cursor, total e seleção.
- `lerPreferencias()` aceita somente `ampliado` e `compacto`; `aplicarModo()`
  normaliza qualquer outro valor para `ampliado`.
- A tabela virtualizada assume altura fixa por linha e não deve ser usada como
  fonte de layout do grid.

## 3. Decisões de implementação

1. A tabela e os cálculos de linha continuam em `ampliado` e `compacto`. Em
   `grade`, um contêiner de cartões usa `itensVisiveis()` completo, sem aplicar
   `intervalo()` nem criar uma segunda lista.
2. A troca de modo apenas muda a apresentação e a preferência. Não chama
   `carregar()`, não reinicia filtros e não faz requisição de lista.
3. O sentinel do grid aciona o mesmo `carregarMais()` com o mesmo cursor e
   parâmetros; a página seguinte entra no mesmo array e na mesma seleção.
4. A preferência `modo` no objeto `contextflow.biblioteca.visual` aceita os
   três valores. Os valores e comportamentos anteriores são preservados.
5. Cada cartão reutiliza miniatura, dados do vídeo, `selecao`/`selecionar()` e
   o `PATCH /api/biblioteca/:id/lido`. O gancho de botão direito da fatia 3 é
   ligado ao cartão.

## 4. Visual e acessibilidade

- Grid responsivo com colunas automáticas, sem overflow horizontal.
- Thumbnail 16:9 com `object-fit: cover` e duração no canto inferior direito.
- Título limitado a duas linhas; linha secundária com canal e situação do
  resumo quando disponível.
- Caixa de seleção e controle de leitura acessíveis por teclado, com foco
  visível e rótulos próprios.
- Seleção e estado de leitura são confirmados pelo motor antes de serem
  apresentados como alterados.

## 5. Matriz de aceite

| Cenário | Resultado |
| --- | --- |
| Alternar ampliado → grade → compacto | Mesmos IDs, filtros, paginação e seleção; zero requisição de lista na troca |
| Grade responsiva | Cartões em colunas automáticas, thumbnail 16:9 e sem overflow |
| Marcar/desmarcar cartão | Barra de ações em lote e seleção acompanham |
| Marcar como lido | Motor grava e o cartão reflete o estado confirmado |
| Paginar | A página seguinte entra no mesmo array e no mesmo cursor |
| Persistência | O modo `grade` sobrevive a reload |
| Botão direito | Abre o menu de contexto do vídeo |

## 6. Validação

E2E real nos três modos, em viewport desktop e estreita: seleção, leitura,
paginação, filtros, persistência e menu de contexto. Conferir explicitamente
que trocar de modo não gera requisição. Executar typecheck, `node --check`,
testes, build e regressão completa. Aceite humano no Windows é separado.

## 7. Limites

Nenhuma rota ou modelo novo é necessário. O grid renderiza somente o que já
foi carregado; não deve prometer carregar o acervo inteiro de uma vez.
