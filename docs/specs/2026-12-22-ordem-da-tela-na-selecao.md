# SPEC — Ordem da tela na cópia e na exportação da seleção

Data: 22/12/2026. Pedido do proprietário. Branch `arena/149091ac-contextflow`,
base `c90f8ad`; esta fatia parte do commit `d685ae0` (SPEC
`2026-12-22-copiar-exportar-selecao`). Sem PR, sem merge.

Antes de começar, siga o `AGENTS.md`. Salve este arquivo em `docs/specs/`.

## 1. Pedido

O proprietário perguntou qual era a ordem usada pela cópia e pela exportação
da seleção e escolheu: **a ordem da tela do usuário** — a ordem em que os
vídeos aparecem na grade quando ele clica em "Copiar" ou "Exportar", com a
ordenação que a grade está usando naquele momento.

## 2. Fatos observados no código (base `d685ae0`)

- `js/selecao-resultados.js`: a seleção é um `Set` de IDs; a ordem de
  iteração é a ordem de marcação. `buscarIds` tira `limite`, `ordenacao`,
  `ordenacaoDirecao` e `cursor` (`FORA_DO_FILTRO`), porque a ordenação não
  muda o conjunto de resultados.
- `modulos/biblioteca/repositorio-sqlite.ts`: `listarIds` é
  `SELECT id FROM videos <onde>`, **sem `ORDER BY`**; `consultar` ordena por
  `semTexto ASC, expressao DIREÇÃO, [criado_em DESC,] id ASC`, com
  `expressaoDaOrdenacao` e `ordemBiblioteca`.
- Medição em banco descartável (2.000 vídeos, IDs `randomUUID()` como no
  produto): sem filtro, os IDs saem na ordem do código interno; com canal,
  estado ou busca, na ordem de adição. Nenhum dos casos coincide com a tela.
- `modulos/biblioteca/servico.ts`: `listarIds` não valida `ordenacao` nem
  `ordenacaoDirecao`; `consultar` e `posicoes` validam.
- `aplicacao.ts`: `GET /api/biblioteca/ids` passa a `listarIds` apenas
  `filtroDaConsulta` (sem ordenação).
- `js/biblioteca.js`: `lerConteudoDaSelecao` envia `[...selecionados]` em
  blocos de 5.000; `copiarSelecao` e `exportarSelecao` usam a quantidade
  selecionada para as mensagens e para decidir arquivo único ou ZIP.
- A grade desenha `itens` na ordem de `GET /api/biblioteca` (`consultar`);
  `aplicarEntradas` recoloca linhas pela posição que o motor informa. A ordem
  da tela é, portanto, a ordem de `consultar` para o filtro e a ordenação
  vigentes.

## 3. Decisões

### 3.1 O que é "a ordem da tela"

- É a ordem do resultado atual da grade: filtro atual mais ordenação atual,
  incluindo o que ainda não foi carregado pela rolagem.
- Trocar a ordenação depois de marcar muda a ordem da cópia: vale a tela do
  momento do clique.
- Vale para qualquer ordenação da grade, inclusive as colunas calculadas
  ("Conteúdo do resumo", "Situação do resumo", "Resumo em"), e para
  "Selecionar todos os resultados".
- Vídeo selecionado que o filtro atual esconde não está na tela e não tem
  posição: vai para o fim, na ordem em que foi marcado.
- A seleção não é alterada. Mensagens, nomes de arquivo, ZIP, contagem de
  pulados, tetos e blocos de 5.000 continuam como estão.

### 3.2 Motor

- `RepositorioBiblioteca.listarIds` devolve os IDs **na ordem da listagem**:
  o mesmo `ORDER BY` de `consultar`, em uma função única usada pelas duas
  consultas. Sem `ordenacao`, vale o padrão da listagem
  (`criado_em DESC, id ASC`). O repositório em memória é o espelho
  (`compararVideos`).
- `ServicoBiblioteca.listarIds` valida `ordenacao` e `ordenacaoDirecao` como
  a listagem (422 "Ordenação inválida." / "Direção deve ser asc ou desc.").
- `GET /api/biblioteca/ids` passa `ordenacao` e `ordenacaoDirecao` para
  `listarIds`, como já fazem a listagem e a rota de posição.

### 3.3 Interface

- `js/ordem-da-tela.js` (novo, puro, sem DOM): `ordenarPelaTela(selecionados,
  idsDaTela)` devolve os IDs selecionados na ordem da tela; quem não está em
  `idsDaTela` vai para o fim, na ordem de entrada. Não altera as entradas.
- `js/selecao-resultados.js`: `idsNaOrdemDaTela()` devolve a seleção na ordem
  da tela. Pede ao motor os IDs do resultado atual com a ordenação da grade.
  Com menos de dois selecionados não há o que ordenar e nada é pedido.
- `js/biblioteca.js`: `copiarSelecao` e `exportarSelecao` obtêm os IDs
  ordenados e enviam nessa ordem; `lerConteudoDaSelecao(ids, tipo)` recebe os
  IDs prontos.
- Se o pedido da ordem falhar, nada é copiado nem baixado e a linha de status
  diz o motivo; nunca sucesso falso. A seleção fica como está.

### 3.4 Fora do escopo

Ordem das outras ações de lote; "Copiar" da linha e do painel; a ordem de
marcação como critério; exportar a biblioteca inteira; qualquer mudança de
aparência, de mensagem ou de nome de arquivo.

## 4. Módulos

| Arquivo | Mudança |
| --- | --- |
| `src/motor/src/modulos/biblioteca/repositorio-sqlite.ts` | `ordemDaListagem` única para `consultar` e `listarIds` |
| `src/motor/src/modulos/biblioteca/repositorio-memoria.ts` | `listarIds` na ordem de `consultar` |
| `src/motor/src/modulos/biblioteca/repositorio.ts` | contrato de `listarIds`: ordem da listagem |
| `src/motor/src/modulos/biblioteca/servico.ts` | validação da ordenação em `listarIds` |
| `src/motor/src/aplicacao.ts` | `GET /api/biblioteca/ids` repassa a ordenação |
| `src/interface/publico/js/ordem-da-tela.js` (novo) | `ordenarPelaTela` |
| `src/interface/publico/js/selecao-resultados.js` | `idsNaOrdemDaTela` |
| `src/interface/publico/js/biblioteca.js` | cópia e exportação enviam na ordem da tela |
| `platform/testes/interface-publica.d.ts` | tipos de `ordem-da-tela.js` |

## 5. Testes

Dados descartáveis; nenhum serviço, modelo ou YouTube real.

**Unidade** (`testes/unidade/ordem-da-tela.test.ts`): marcados em ordem
inversa à tela; parte fora do resultado (fim, na ordem de marcação); todos
fora; 0 e 1 selecionado; entradas não são alteradas.

**Integração** (`testes/integracao/biblioteca-ids.test.ts`): para cada campo
de ordenação e cada direção, os IDs de `/api/biblioteca/ids` saem na mesma
ordem da listagem paginada; ordenação e direção inválidas respondem 422 como
na listagem; o repositório em memória devolve o conjunto na ordem de
`consultar`.

**Navegador real** (`testes/e2e/exportar-selecao.mjs`):

1. marcados em ordem embaralhada, a cópia e o ZIP saem na ordem da tela
   (conferida pela listagem paginada e pelas linhas desenhadas);
2. trocar a ordenação depois de marcar muda a ordem da cópia, inclusive em
   coluna calculada;
3. selecionado fora do filtro entra depois dos que estão na tela, na ordem
   em que foi marcado;
4. "Selecionar todos os resultados" com filtro: os visíveis primeiro;
5. um selecionado não pede a ordem ao motor;
6. falha ao buscar a ordem: nada é copiado, a linha diz o motivo, a seleção
   fica e os botões voltam;
7. acima de 5.000 selecionados, os blocos seguem a ordem da tela.

**Regressão**: `npm test`, `npm run typecheck`, `npm run verificar`,
`npm run build`, as suítes E2E de seleção e da barra e, se viável, a rodada
completa.

## 6. Critérios de aceite

- A cópia e a exportação saem na ordem em que os vídeos estão na grade no
  momento do clique, com qualquer ordenação.
- Trocar a ordenação depois de marcar muda a ordem da cópia.
- Quem está fora do filtro entra depois dos visíveis, na ordem de marcação.
- Vale a seleção inteira; quem não tem conteúdo é pulado e contado; nada mais
  muda (mensagens, nomes, ZIP, blocos de 5.000, seleção preservada).
- Falha ao buscar a ordem nunca é mostrada como sucesso.
- Nenhuma alteração no banco, nenhuma chamada a provedor, nenhum conteúdo em
  registro.

## 7. Limites e riscos

- Com dois ou mais selecionados, há uma requisição a mais por cópia ou
  exportação: os IDs do resultado atual, na ordem da tela. Para as ordenações
  calculadas ("Conteúdo do resumo", "Situação do resumo") o motor avalia a
  expressão em todas as linhas do resultado, como já faz para a listagem.
- A ordem é a do resultado no momento do pedido. Vídeo que entrou ou saiu do
  banco depois da última carga da grade só entra na ordem se estiver no
  resultado atual.
- No ZIP, a ordem das entradas é a da tela; o Explorador de Arquivos lista os
  arquivos por nome.

## 8. Entrega

Um commit, `docs/estado-atual.md` e continuidade atualizados, push para a
branch da sessão. Sem PR, sem merge. Relatório em português claro: o que
passa a valer, arquivos alterados, números dos testes, o que não foi
executado, hash do commit. O aceite final é do proprietário, no Windows; não
declarar homologado.
