# Vídeos expandidos das coleções na lateral — fatia 1 — 23/12/2026

Entrega da [SPEC](../../../docs/specs/2026-12-23-colecoes-lateral-videos.md)
na branch `arena/149091ac-contextflow`, sobre `c9320a7`. O commit desta
entrega é o checkpoint local da fatia 1; o hash fica no histórico do Git. Sem
PR, sem merge e sem push não autorizado. O aceite humano no Windows permanece
pendente.

## O que foi entregue

Ao sincronizar coleções ou alterar vínculos, a árvore invalida e recarrega
somente os nós de coleção já expandidos. Adicionar, retirar e esvaziar vídeos
atualiza a lista sem F5.

- Nós recolhidos mantêm seu cache e não geram requisição.
- Entradas de coleções excluídas são removidas sem nova leitura.
- Os grupos de canais, playlists, datas e "Todos os vídeos" não são tocados.
- Uma resposta de uma carga substituída não altera o estado novo.
- Durante a recarga, o nó mostra "Carregando vídeos…"; uma falha fica no
  próprio nó e não impede os demais módulos.
- Não há mudança no motor, nas rotas ou no modelo de dados.

`sincronizarColecoes()` passou a chamar
`arvoreUI.carregar({recarregarColecoes: true})`. O fallback sem callback em
`arvore-organizacao.js` e `linhas-provisorias.js` usa a mesma opção.

## Arquivos alterados

- `platform/src/interface/publico/js/arvore-organizacao.js`
- `platform/src/interface/publico/js/aplicacao.js`
- `platform/src/interface/publico/js/linhas-provisorias.js`
- `platform/testes/e2e/sincronizacao-colecoes.mjs`
- `docs/specs/2026-12-23-colecoes-lateral-videos.md`
- `docs/06b-arquitetura-da-interface.md`
- `docs/estado-atual.md`
- `Continuidade de Projeto/README.md`
- `Continuidade de Projeto/Continuidade de Projeto/LEIA-ME.md`
- este arquivo

A suíte existente foi estendida de 10 para 12 cenários; nenhum script ou
dependência novo foi adicionado.

## Validação técnica

Execução em Linux, Chromium headless real, SQLite e vídeos descartáveis;
nenhum serviço, modelo, YouTube ou chave real foi usado.

| Verificação | Resultado |
| --- | --- |
| `node --check` nos módulos e na suíte | aprovado |
| `npm run typecheck` | saída 0 |
| `npm test` | 574/574, 0 ignorados |
| `npm run build` | concluído em `dist/` |
| `npm run verificar` | "TUDO OK" |
| `npm run test:e2e:sincronizacao-colecoes` | 12/12, sem F5 e sem exceção de JavaScript |

Antes da correção, a suíte reproduzia o defeito nos cenários de lista
expandida. A versão corrigida cobriu adicionar, retirar, esvaziar, nó
recolhido, exclusão e resposta atrasada.

### Regressão completa — resultados honestos

Foram feitas duas rodadas com as 27 suítes (26 Playwright e o runner CDP),
em `TZ=America/Sao_Paulo`:

| Rodada | Resultado | Falha e repetição |
| --- | --- | --- |
| 1 | 26/27 suítes passaram | `resultado-importacao` 7/8; repetição isolada 8/8 |
| 2 | 26/27 suítes passaram | `resumos` 8/9; repetição isolada 9/9 |

Na segunda rodada, `resultado-importacao` passou 8/8. As duas falhas são as
instabilidades já documentadas no estado do projeto; nenhuma foi alterada
nesta fatia. Não foi obtida uma rodada completa sem nenhuma falha
intermitente. Os logs das duas rodadas e das repetições estão em
`evidencias/`.

## O que não foi executado

- Aceite do proprietário no Windows e validação no Chrome do proprietário.
- Serviços reais de YouTube, yt-dlp, LiteLLM ou modelos de IA.
- Implementação e validação das fatias 2, 3 e 4.
- Push, PR ou merge: não autorizados neste checkpoint.

## Roteiro de homologação no Windows

Com a branch disponível, em `platform`:

1. Execute `npm run dev` e abra a Biblioteca.
2. Crie uma coleção pela árvore e expanda seus vídeos.
3. Adicione vídeos pela Biblioteca: os títulos entram na lista expandida sem
   F5. Retire um deles: o título sai sem F5.
4. Esvazie a coleção pela árvore: a lista mostra "nenhum vídeo".
5. Recolha outro nó, altere vínculos e confira que ele continua fechado e sem
   nova requisição.
6. Exclua uma coleção expandida: não deve haver uma nova leitura do nó que
   deixou de existir.
7. Confira que não houve F5 nem exceção no console.

## Evidências (fora do Git)

- `evidencias/rodada-1/` — primeira rodada completa;
- `evidencias/rodada-2/` — segunda rodada completa;
- `evidencias/repeticoes/` — suítes isoladas que passaram;
- `evidencias/typecheck.log`, `npm-test.log`, `build.log` e `verificar.log`.
