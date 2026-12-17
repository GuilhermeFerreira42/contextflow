# Revisão da Biblioteca e de Importações — registro da rodada

**Data:** 17/12/2026 · **Branch:** `arena/db2acea9-contextflow` (integrada em
`contextflow_node` pelo PR #3) · **Base:** `e4dd546` (entrega de 16/12/2026, integrada em
`contextflow_node` pelo PR #2, `a49a506`) · **SPEC:**
`docs/specs/f6-revisao-biblioteca-importacoes.md` (`1e6bd10`).
**F7 e F8:** não iniciadas.

## O que esta rodada entrega

Cinco correções pontuais pedidas pelo proprietário, em quatro fatias de código
e uma de documentação.

| Item | O que mudou | Arquivos principais | Commit |
|---|---|---|---|
| 1 | Motor sem `estiloPadrao` bloqueia a ação dependente com erro recuperável, em vez de gerar em Personalizado sem avisar; só a leitura mais recente de catálogo e preferência escreve no cache; salvar só aceita estilo do catálogo; prévia ao vivo reiniciada | `js/resumos.js` | `a516f77` |
| 2 | Seletor de resumo (Todos, Com resumo, Sem resumo) que vale para o conjunto inteiro; pendente, em geração e com falha contam como sem resumo | `repositorio-sqlite.ts`, `repositorio.ts`, `repositorio-trabalhos.ts`, `index.html`, `js/biblioteca.js` | `6c99999`, `1d285f3` |
| 3 | "Limpar filtros" ao lado de "Filtros", visível com qualquer filtro ativo (painel, recorte da barra lateral com o painel fechado, busca); limpa tudo e preserva a seleção | `index.html`, `js/biblioteca.js`, `js/aplicacao.js` | `1d285f3` |
| 4 | Ordenação nos sete cabeçalhos de dados, nas duas direções, sobre o conjunto inteiro; indicador desenhado por CSS; vazias no fim em "Conteúdo do resumo" | `repositorio-sqlite.ts`, `texto-visivel.ts`, `resumo-exibido-sql.ts`, `index.html`, `js/biblioteca.js`, `principal.css` | `6c99999`, `1d285f3` |
| 5 | "Abrir na Biblioteca" nas ações do vídeo individual e de cada item de playlist/lote que já está na Biblioteca, com ou sem resumo; abre o painel por ID, sem limpar filtros | `repositorio-trabalhos.ts`, `contratos.ts`, `js/trabalhos.js`, `js/aplicacao.js`, `principal.css` | `6c99999`, `1d285f3` |
| — | Suíte `npm run test:e2e:revisao` (10 cenários) e ajuste de `biblioteca-cenarios.mjs` ao seletor | `testes/e2e/revisao-biblioteca.mjs`, `testes/e2e/biblioteca-cenarios.mjs`, `package.json` | `81447a9` |

## Causa do item 1 (estilo padrão não era salvo na prévia ao vivo)

Confirmada. O motor da prévia tinha sido iniciado em 14/12/2026, antes da
entrega de 16/12, e seguia em memória com o código anterior: `GET
/api/resumos/configuracao` não devolvia `estiloPadrao` e `POST` não conhecia
`somenteEstilo`. A interface, servida do disco, já era a nova; com esse par, a
preferência nunca era salva e a interface resolvia a ausência como
Personalizado, sem avisar. Com processo limpo, `e4dd546` grava, exibe e envia
`bullets`. Depois de reiniciar a instância (mesma pasta de dados, mesmo proxy,
mesmo provedor de demonstração), a mesma gravação é aceita e persistida; o valor
anterior da demonstração foi restaurado e conferido por hash.

## Números medidos (todos com saída 0), sobre o código de `81447a9`

```
npm run typecheck               aprovado
npm test                        322/322   (0 ignorados; 5 em texto-visivel, 19 em biblioteca-revisao)
npm run build                   OK
npm run verificar               TUDO OK
npm run test:e2e                57/57     (CDP)
npm run test:e2e:revisao        10/10     (novo)
npm run test:e2e:refinamentos    9/9
npm run test:e2e:resumos         8/8
npm run test:e2e:estilos         6/6
npm run test:e2e:estilo-padrao   9/9
npm run test:e2e:leitura        12/12
npm run test:e2e:pos-f6         13 cenários, 0 falhas
npm run test:e2e:miniatura       4/4
npm run test:e2e:capas           3/3
npm run test:e2e:visualizacao    4/4
npm run test:e2e:estabilizacao  15/15
```

Ambiente: Linux, Node v22.22.3, Chromium headless 141 fora do repositório,
provedor HTTP controlado, ingestão simulada, aplicação e SQLite descartáveis.

## Evidências (fora do Git)

Pasta `Continuidade de Projeto/revisao-biblioteca-f6/`:

| Arquivo | Prova |
|---|---|
| `00-resumo-validacao.log` | saída e horário de cada comando da validação |
| `01-typecheck.log`, `02-testes-unidade-integracao.log`, `03-build.log`, `04-verificar.log` | validação de motor |
| `e2e-test-e2e*.log` | uma saída por suíte E2E |
| `05-preview-ao-vivo.log` | conferência somente leitura da prévia reiniciada, em Chromium real |
| `06-preview-estilo-padrao.log` | gravação da preferência aceita após o reinício; valor anterior restaurado |
| `evidencias/revisao-01-filtro-resumo.png` | seletor de resumo e total filtrado |
| `evidencias/revisao-02-limpar-filtros-painel-fechado.png` | "Limpar filtros" ao lado de "Filtros" com o painel fechado |
| `evidencias/revisao-03-ordenacao-conteudo-asc.png` e `…-desc.png` | indicador de direção em "Conteúdo do resumo" |
| `evidencias/revisao-04-importacoes-acao.png` | "Abrir na Biblioteca" nas ações de Importações |
| `evidencias/revisao-05-painel-aberto-pelo-id.png` | painel do vídeo aberto por ID com filtro ativo |
| `evidencias/revisao-06-adicionar-link-bullets.png` e `…-executive.png` | Adicionar link começando no padrão vigente |
| `evidencias/revisao-07-motor-sem-estilo-padrao.png` | erro recuperável quando o motor não informa o estilo padrão |
| `evidencias/revisao-08-preview-ao-vivo.png` | Biblioteca da prévia ao vivo com o código vigente |
| `evidencias/revisao-09-preview-filtro-sem-resumo.png` | seletor "Sem resumo" na prévia ao vivo, com total e filtro ativo |
| `evidencias/outras-suites-2026-12-17/` | capturas das demais suítes repetidas em 17/12 (refinamentos em `refinamentos/`) |

## Limitações

- Nenhum modelo, serviço ou YouTube real foi chamado; a aceitação é do proprietário.
- Medido apenas no Chromium 141.
- `typecheck` não cobre `src/interface/publico` (fora do `tsconfig.json`).
- `test:e2e:leitura` tem falha intermitente anterior a esta entrega
  (`137 !== 136` em `platform/testes/e2e/leitura-grade.mjs:350`); passou 12/12
  nesta rodada.
- Em 390×844, o cartão "Acompanhamento" cobre os botões inferiores do painel
  (anterior, não alterado).
- O rótulo de envio em "Adicionar link" não acompanha a detecção pela URL
  (anterior, não alterado).

## Próxima ação

Aceite do proprietário. Não há outra implementação autorizada nesta branch.
