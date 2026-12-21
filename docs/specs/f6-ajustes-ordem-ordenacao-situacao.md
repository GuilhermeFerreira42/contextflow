# SPEC — Ajustes da revisão F6: ordem das colunas, ordenação por título e filtro "Situação do resumo"

Data: 18/12/2026. Base: `1dff9fe` (árvore F6 regravada) sobre `be4f903` (`contextflow_node`, PR #3). Ramo de trabalho: `arena/031ac07a-contextflow`.

## 1. Objetivo e escopo

Três ajustes pedidos pelo proprietário sobre a revisão mais recente, preservando o que já foi entregue. Onde o item já existe na árvore F6, o trabalho é completar e corrigir o fluxo existente, não criar outro.

1. **Ordem das colunas** no painel Visualização.
2. **Ordenação por título** no cabeçalho "Vídeo".
3. **Filtro "Situação do resumo"** no lugar do filtro "Resumo".

**Fora:** arraste de cabeçalho; remoção do parâmetro `temResumo` da API; F7, F8 e sincronização; vídeo de pré-homologação (só após autorização do proprietário).

**Regras de trabalho:** SPEC antes de mudar comportamento; uma fatia por commit; reaproveitar módulos, preferências e contratos existentes; sem controle nem estado paralelo; evidências fora do Git; o projeto Python original é somente leitura.

## 2. Estado atual validado (18/12/2026)

Medido em Chromium 141 headless via Playwright, com aplicação e SQLite descartáveis.

| Item | O que já funciona | O que falta ou falha |
|---|---|---|
| 1 — ordem | Painel com alça de arraste (ponteiro, teclado e toque pelos botões), seleção fixa, ordem em `contextflow.biblioteca.visual.ordemColunas`, "Restaurar ordem padrão", largura e posição preservadas ao ocultar. `test:e2e:ordem-colunas` 10/10. | Não provados: seleção, leitura e posição da lista preservadas ao mover. Em 390×844 com um trabalho ativo, o cartão de acompanhamento cobre 25 dos 44 controles do painel (botões de mover, altura). |
| 2 — título | O motor ordena por `titulo` (`COLLATE NOCASE`) antes de paginar; o cabeçalho tem `data-ordenacao="titulo"`; 1º clique crescente, 2º decrescente; seta e `aria-sort` corretos. | **Defeito reproduzido:** só os cerca de 50 px da palavra "Vídeo" ordenam. O resto do cabeçalho mostra cursor de clique e não faz nada (`elementFromPoint` devolve o próprio `th`). A divisória de redimensionamento (10 px à direita) não alcança o botão. |
| 3 — situação | Filtro múltiplo com o catálogo do motor (`GET /api/biblioteca/situacoes-resumo`), `situacoes` na consulta, regra única `sqlSituacaoResumo` no filtro, no selo e na ordenação. `test:e2e:filtro-situacao` 9/9. | O seletor antigo "Resumo" (Todos / Com resumo / Sem resumo) continua no painel e envia `temResumo`. Não há opção "Todos" explícita. O chip diz "Situação: …", parecido com o chip "Estado: …" do vídeo. |

## 3. Item 1 — ordem das colunas

### 3.1 Requisitos

- Arrastar itens da lista; botões "mover para cima/baixo" como alternativa por teclado e toque.
- Coluna de seleção fixa à esquerda; as demais reordenáveis.
- Aplicação imediata, com cabeçalhos e células alinhados.
- Persistência na navegação, no recarregamento e ao reabrir o painel.
- Ocultar e mostrar preserva posição e largura.
- "Restaurar ordem padrão" restaura só a ordem.
- Continuam valendo redimensionamento, seleção, virtualização, leitura e modos Ampliado/Compacto.
- Reuso das preferências existentes; sem controle nem estado paralelo.

### 3.2 Fluxo existente, reutilizado sem alteração de comportamento

`ordemColunas`, `definirOrdem`, `montarListaColunas`, `ligarArraste`, `moverColuna` e `salvarVisual` em `biblioteca.js`; `redimensionamento-colunas.js` continua dono das larguras.

### 3.3 Correção necessária

Enquanto um painel (Filtros ou Visualização) estiver aberto, o cartão de acompanhamento — que flutua por cima — sai da frente e volta ao mesmo estado quando o painel fecha. A regra vale em qualquer largura, porque em janela baixa o cartão também alcança o painel. É CSS sobre o estado real dos painéis (`hidden`), sem atributo nem estado novo.

## 4. Item 2 — ordenação por título

### 4.1 Requisitos

- 1º clique em "Vídeo": A–Z; 2º clique: Z–A.
- Seta visível e `aria-sort` atualizado.
- Ordena todos os resultados filtrados antes da paginação, não só as linhas carregadas.
- Preserva seleção e filtros.
- O clique de ordenação não é interceptado pela divisória de redimensionamento.
- As demais colunas de dados continuam ordenando normalmente.

### 4.2 Implementação

- O botão de ordenação passa a ocupar toda a área útil do cabeçalho (`width` e `height` de 100% do conteúdo, que exclui o recuo direito). A divisória continua restrita aos 10 px da borda direita e não se sobrepõe ao botão; clique nela redimensiona e não ordena.
- O motor não muda: `ORDER BY` sobre o conjunto filtrado, paginação por cursor `(expressão, criado_em, id)`.
- A preferência de ordenação continua em `sessionStorage` (`contextflow.biblioteca.ordem`).

## 5. Item 3 — filtro "Situação do resumo"

### 5.1 Requisitos

- O seletor "Resumo" sai do painel; a interface deixa de enviar `temResumo`.
- O filtro oferece **Todos** mais as situações que a coluna realmente usa, conforme o código atual: Pronto, Gerando, Falhou, Sem resumo. O catálogo é o vocabulário da regra da coluna; não é recortado pelos dados presentes e não há situação inventada.
- Critério real: `situacoes` na consulta, com a mesma regra do selo e da ordenação (`sqlSituacaoResumo`).
- Não confundir com o estado de importação: "Estado" (do vídeo) continua um filtro separado, e o chip passa a dizer "Situação do resumo: …".
- Combina com busca, canal, playlist, coleção, estado e data; vale para o conjunto inteiro antes da paginação; atualiza contador, chips e "Limpar filtros"; preserva a seleção.

### 5.2 Regra de classificação (documentada; comportamento preservado)

- Há versão pronta em algum estilo → **Pronto**, mesmo que outra geração esteja em andamento ou tenha falhado. O conteúdo pronto é preservado e exibido; a geração paralela não muda a situação nem apaga o resumo.
- Sem versão pronta: estado mais recente `processando` → **Gerando**; `erro` → **Falhou**; senão → **Sem resumo**.
- Versão pendente, em processamento ou com falha nunca conta como resumo pronto.

### 5.3 "Todos"

"Todos" fica marcado quando nenhuma situação está marcada; marcá-lo desmarca as situações; marcar uma situação desmarca "Todos". Sem situação marcada, a consulta não leva `situacoes`. A escolha múltipla entregue na F6 é preservada.

### 5.4 Compatibilidade

`GET /api/biblioteca?temResumo=` continua aceito (contrato e testes de integração), mas nenhuma tela o envia.

## 6. Fatias

1. Ordem das colunas: correção da sobreposição do cartão e provas complementares (seleção, leitura, virtualização, tela estreita com trabalho ativo).
2. Ordenação por título no cabeçalho "Vídeo" e independência entre ordenar, mover e redimensionar.
3. Filtro "Situação do resumo" no lugar do filtro "Resumo".
4. Validação completa, documentação canônica, continuidade e relatório.

## 7. Matriz de aceite

| # | Cenário | Ação | Resultado observável | Teste |
|---|---|---|---|---|
| 1 | Ordem por arraste e por botões | Arrastar a alça; usar "mover para cima/baixo" por clique, teclado e toque | Ordem muda no painel, no cabeçalho e nas células | `ordem-colunas` |
| 2 | Persistência | Navegar, recarregar, reabrir o painel | Ordem mantida | `ordem-colunas` |
| 3 | Ocultar e mostrar | Desmarcar e marcar a coluna | Posição e largura mantidas | `ordem-colunas` |
| 4 | Restaurar | "Restaurar ordem padrão" | Só a ordem volta | `ordem-colunas` |
| 5 | Título nas duas direções | 1º e 2º clique no cabeçalho "Vídeo" | Seta visível, `aria-sort` correto, primeiro e último do conjunto com mais de uma página | `ordenacao-titulo` |
| 6 | Independência | Ordenar, mover coluna, redimensionar | Ordenação, ordem e larguras preservadas | `ordenacao-titulo` |
| 7 | Cada situação | Marcar Pronto, Gerando, Falhou, Sem resumo; combinar com canal e busca | Conjunto correto, sobre todo o conjunto | `filtro-situacao` |
| 8 | Coerência | Conferir selo, contagem e chip | Selo da linha = situação filtrada = contagem | `filtro-situacao` |
| 9 | Preservação | Mudar filtros, ordenar e mover com linhas selecionadas e painel de leitura aberto | Seleção, leitura e virtualizador mantidos | `filtro-situacao`, `ordenacao-titulo`, `ordem-colunas` |
| 10 | Desktop e tela estreita | 1440×1000 e 390×844, com e sem trabalho ativo | Sem controles sobrepostos, sem rolagem horizontal | `ordem-colunas`, `filtro-situacao`, `ordenacao-titulo` |

## 8. Riscos e limites

- A validação usa duplo de yt-dlp e provedor de resumo controlado; não é serviço, modelo nem YouTube real.
- A regra do item 3.3 depende de `:has()`, já usado neste CSS.
- Testes existentes que usam `#filtro-resumo` (`revisao-biblioteca`, `filtro-situacao`, `biblioteca-cenarios`) são atualizados no mesmo commit da fatia 3.

## 9. Andamento (18/12/2026)

Implementada na branch `arena/031ac07a-contextflow`, sobre `1dff9fe` (F6). A branch não foi enviada ao GitHub.

| Fatia | Commit | Conteúdo |
|---|---|---|
| SPEC | `1ec532c` | este documento |
| 1 | `e9985d1` | cartão de acompanhamento sai da frente do painel; duas provas novas em `ordem-colunas` (12/12) |
| 2 | `54fe00f` | botão de ordenação ocupa a célula até a divisória; suíte `ordenacao-titulo` (5/5) |
| 3 | `7d4d9b8` | filtro "Situação do resumo" no lugar do filtro "Resumo"; testes atualizados |
| 4 | este | validação completa, documentação, continuidade e relatório |

Sobre a medida do item 1 (cartão × painel em 390×844): o registro original
diz "25 dos 44 controles do painel"; execuções posteriores da mesma sonda, com
a regra da fatia 1 desligada, mediram 26 e 27. A diferença vem de controles
que ficam exatamente na borda do cartão e entram ou saem da conta conforme o
arredondamento de subpixel da execução. O que vale para a entrega: com a
correção, nenhum controle fica coberto, em 1440×1000 e em 390×844
(`ordem-colunas`, cenário do cartão).

Ajustes de teste fora dos três itens, feitos na validação final:
`leitura-grade.mjs` passou a medir a altura da linha já assentada (a linha
fica 1 px mais alta por um quadro quando a miniatura é refeita, e a referência
à linha pode ficar solta quando uma nova consulta refaz as linhas).
