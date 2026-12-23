# Modo grade da Biblioteca — fatia 4 — 23/12/2026

Entrega da [SPEC](../../../docs/specs/2026-12-23-modo-grade.md) na branch
`arena/149091ac-contextflow`. O commit local da fatia 4 é o checkpoint desta
entrega; o hash fica registrado em `evidencias/commit.txt` (fora do Git). Sem
push, PR ou merge não autorizado. O aceite humano no Windows permanece pendente.

## O que foi entregue

- Novo botão `data-modo="grade"` junto de `ampliado` e `compacto`, com
  persistência em `contextflow.biblioteca.visual` pelo `mesclarVisual()`.
- Contêiner `#grade-biblioteca` separado da tabela virtualizada. O grid usa
  `itensVisiveis()` completo, sem `intervalo()`, espaçadores ou segunda lista.
- Cards responsivos com colunas automáticas, thumbnail 16:9, duração, título em
  duas linhas, canal e situação do resumo. O layout não depende da altura fixa
  das linhas.
- Seleção, barra de lote, leitura confirmada pelo motor e menu de contexto
  reutilizam os controles e callbacks já existentes. Não há rotas ou modelos
  novos.
- O sentinel usa o mesmo `carregarMais()` e o mesmo cursor/parâmetros. A troca
  de modo não chama `carregar()` e não gera requisição de lista, inclusive com o
  sentinel já visível; a paginação volta a ser habilitada por rolagem ou nova
  consulta.

Arquivos de implementação: `platform/src/interface/publico/index.html`,
`biblioteca.js`, `principal.css`, `platform/testes/e2e/modo-grade.mjs` e
`platform/package.json`. A documentação técnica foi atualizada em
`docs/06b-arquitetura-da-interface.md`, `docs/estado-atual.md` e
`platform/README.md`.

## Validação técnica

Execução em Linux, Chromium headless real, SQLite e 55 vídeos descartáveis. Não
foram usados YouTube, yt-dlp, LiteLLM, modelo ou chave real.

| Verificação | Resultado |
| --- | --- |
| `node --check` nos módulos JS e na suíte | aprovado |
| `npm run typecheck` | saída 0 |
| `npm test` | 574/574, 0 falhas, 0 ignorados |
| `npm run build` | concluído em `dist/` |
| `npm run verificar` | "TUDO OK" |
| `npm run test:e2e:modo-grade` | 11/11 |
| Regressão completa | 30/30 comandos E2E, 0 falhas |

O E2E cobre desktop e viewport de 390 px, alternância sem requisição, proporção
da miniatura, overflow, seleção e lote, leitura com resposta atrasada, filtro,
paginação no mesmo array/cursor, persistência após reload, botão direito e o
caso de sentinel já visível. A regressão incluiu o runner CDP (57/57) e as 29
suítes anteriores mais `modo-grade`, com `TZ=America/Sao_Paulo`.

## O que não foi executado

- Aceite do proprietário no Windows e validação no Chrome do proprietário.
- Serviços reais de YouTube, yt-dlp, LiteLLM ou modelos de IA.
- Push, PR ou merge: não autorizados.

## Roteiro de homologação no Windows

1. Em `platform`, execute `npm run dev` e abra a Biblioteca.
2. Alterne Ampliado → Grade → Compacto → Grade. Confira que os mesmos vídeos,
   filtros, seleção e paginação permanecem, sem nova consulta de lista.
3. Confira os cards em desktop e em uma viewport estreita: thumbnail 16:9,
   título em até duas linhas, canal/situação e ausência de overflow horizontal.
4. Marque e desmarque cards; confira a barra de lote. Alterne leitura e aguarde
   a confirmação do motor antes de considerar o estado alterado.
5. Role até o sentinel e confira a próxima página no mesmo cursor. Recarregue a
   página e confira que o modo Grade permanece salvo.
6. Abra o menu com botão direito e com o botão `⋯`; teste também o teclado e
   `Escape`. Confira seleção, leitura e contexto na viewport estreita.

## Evidências (fora do Git)

- `evidencias/comandos-e2e/` — logs das 30 suítes e `resumo.txt` com
  `TOTAL=30 FALHAS=0`;
- `evidencias/typecheck.log`, `npm-test.log`, `build.log`, `verificar.log` e
  `node-check.log`;
- `evidencias/commit.txt` — hash completo do commit local, gravado após o
  commit;
- a pasta temporária do Chromium usado pelo E2E fica em `platform/testes/.tmp/`
  e não é versionada.
