# Copiar e exportar a seleção da Biblioteca — 22/12/2026

Entrega da SPEC
[`docs/specs/2026-12-22-copiar-exportar-selecao.md`](../../../docs/specs/2026-12-22-copiar-exportar-selecao.md),
na branch `arena/149091ac-contextflow` (criada a partir de `c90f8ad`). Sem PR,
sem merge. O aceite é do proprietário, no Windows.

## O que foi entregue

Dois botões divididos ao lado das ações da seleção, depois de "Leitura" e
antes de "Remover", no mesmo padrão de "Gerar resumos": **Copiar** e
**Exportar**. O clique principal age no resumo (padrão); a seta abre o menu.

- **Copiar**: texto puro do resumo ou da transcrição de todos os vídeos
  selecionados. Cada bloco começa com o título do vídeo; os blocos são
  separados por uma linha em branco; sem Markdown.
- **Exportar**: o menu oferece Resumo (padrão) e Transcrição e, abaixo, o
  grupo "Formato" com TXT e MD. Escolher o conteúdo exporta; marcar o
  formato só grava a preferência (TXT inicial) e não fecha o menu.
  1 vídeo selecionado → um arquivo; mais de 1 → ZIP com um arquivo por vídeo.
- **Conteúdo**: o resumo é a versão exibida hoje (a fixada, senão a pronta
  mais recente); nada é gerado, nenhum provedor é chamado, nenhuma versão
  muda. A transcrição sai na ordem, com o tempo inicial legível
  (`[12:34]`; `[1:12:34]` a partir de uma hora) e nenhum metadado além do
  título. Em MD, o resumo mantém o Markdown original com `# Título` e a
  transcrição usa `**[12:34]**`.
- **Seleção inteira**: vale tudo o que está selecionado, inclusive o que está
  fora da tela e fora do filtro, na ordem dos IDs. Quem não tem o conteúdo é
  pulado e a linha de status diz quantos entraram, quantos foram pulados e
  por quê. Sem ninguém com conteúdo, nada é copiado nem baixado.
- **Nomes**: `Titulo do video - resumo.txt`, `Titulo do video -
  transcricao.md`, sem os caracteres que o Windows proíbe, com ` (2)`,
  ` (3)` quando dois títulos dão o mesmo nome. ZIP:
  `contextflow-resumos-AAAAMMDD-HHMM.zip`,
  `contextflow-transcricoes-AAAAMMDD-HHMM.zip`.
- **Resultado** na linha de status da Biblioteca, sem janela modal e sem
  barra de progresso. A seleção não é alterada. Falha da área de
  transferência ou do motor nunca é mostrada como sucesso.

## Arquivos alterados

Motor e contrato:

- `platform/src/compartilhado/src/contratos.ts`
- `platform/src/motor/src/aplicacao.ts`
- `platform/src/motor/src/modulos/biblioteca/conteudo-selecao.ts` (novo)
- `platform/src/motor/src/modulos/biblioteca/repositorio.ts`,
  `repositorio-sqlite.ts`, `repositorio-memoria.ts`
- `platform/src/motor/src/persistencia/repositorio-resumos-leitura.ts`
- `platform/src/motor/src/persistencia/repositorio-transcricoes.ts`

Interface:

- `platform/src/interface/publico/index.html`
- `platform/src/interface/publico/estilos/principal.css`
- `platform/src/interface/publico/js/biblioteca.js`
- `platform/src/interface/publico/js/preferencias-leitura.js`
- `platform/src/interface/publico/js/texto-puro.js` (novo)
- `platform/src/interface/publico/js/exportar-selecao.js` (novo)
- `platform/src/interface/publico/js/zip.js` (novo)
- `platform/src/interface/publico/js/menu-selecao.js` (novo)

Testes e documentação:

- `platform/testes/integracao/biblioteca-conteudo-selecao.test.ts` (novo)
- `platform/testes/unidade/texto-puro.test.ts`,
  `exportar-selecao.test.ts`, `zip.test.ts` (novos)
- `platform/testes/unidade/preferencias-leitura.test.ts`
- `platform/testes/interface-publica.d.ts`
- `platform/testes/e2e/exportar-selecao.mjs` (novo)
- `platform/testes/e2e/barra-e-leitura.mjs`,
  `filtro-situacao.mjs`, `ordenacao-titulo.mjs`,
  `revisao-biblioteca.mjs`
- `platform/package.json` (`test:e2e:exportar-selecao`)
- `docs/06b-arquitetura-da-interface.md`, `docs/estado-atual.md`

## Comportamento

| Situação | Copiar | Exportar |
|---|---|---|
| 1 vídeo com conteúdo | "Copiado 1 vídeo." | "Exportado 1 vídeo. Arquivo: `Titulo - resumo.txt`." |
| Vários, todos com conteúdo | "Copiados 5 vídeos." | "Exportados 5 vídeos. Arquivo: `contextflow-resumos-….zip`." |
| Parte sem conteúdo | "Copiados 3 de 5 vídeos. 2 sem resumo foram pulados." | "Exportados 3 de 5 vídeos. 2 sem resumo foram pulados. Arquivo: …" |
| Nenhum com conteúdo | "Nenhum dos 5 vídeos selecionados tem resumo. Nada foi copiado." | "Nenhum dos 5 vídeos selecionados tem resumo. Nada foi exportado." |

Motivos: "sem resumo", "sem transcrição", "não encontrado".

## Números

- `npm run typecheck` 0; `npm test` 546/546 (33 novos); `npm run verificar`
  "TUDO OK"; `npm run build` OK.
- `npm run test:e2e:exportar-selecao` 16/16 em duas execuções;
  `npm run test:e2e:barra-e-leitura` 21/21.
- Rodada completa de regressão: 25 suítes Playwright (252 cenários) e o runner CDP (57), 0 falhas, com `TZ=America/Sao_Paulo`.

## O que não foi executado

- Nada no Windows do proprietário, nem com LiteLLM ou modelos reais (não
  são usados por esta fatia).
- A abertura do ZIP no Explorador de Arquivos do Windows. O arquivo foi
  conferido por leitura própria, por `python -m zipfile` e por `unzip -t`.

## Roteiro de homologação no Windows

Prompt de Comando, em `platform`:

1. `git pull` e `npm run dev`.
2. Na Biblioteca, marcar 1 vídeo com resumo e clicar em **Copiar**: a linha
   de status diz "Copiado 1 vídeo."; colar em um editor de texto mostra o
   título, uma linha em branco e o resumo em texto puro, sem marcação.
3. Clicar na seta de **Copiar** e escolher **Transcrição**: o texto colado
   tem uma linha por trecho, com `[mm:ss]` (ou `[h:mm:ss]` acima de uma
   hora).
4. Marcar 3 vídeos, sendo 1 sem resumo, e clicar em **Exportar**: baixa
   `contextflow-resumos-AAAAMMDD-HHMM.zip`; a linha diz "Exportados 2 de 3
   vídeos. 1 sem resumo foi pulado."; abrir o ZIP no Explorador de Arquivos
   e conferir um arquivo por vídeo, com o título no começo.
5. Com 1 vídeo marcado, abrir a seta de **Exportar**, marcar **MD** (o menu
   não fecha e nada baixa) e clicar em **Exportar**: baixa
   `Titulo do video - resumo.md`, com `# Título` e o Markdown original.
   Recarregar a página: MD continua marcado.
6. Marcar só vídeos sem resumo e clicar em **Copiar** ou **Exportar**: nada
   é copiado nem baixado e a linha explica o motivo.
7. Com vídeos marcados, encolher a janela até 1024 px: os botões viram só
   ícones (com dica ao passar o mouse) e a linha da barra rola; "Coleções"
   continua alcançável.

## Evidências (fora do Git)

- `evidencias/typecheck.log`, `npm-test.log`, `verificar.log`, `build.log`
- `evidencias/rodada/` — uma pasta por suíte E2E e o runner CDP
- `evidencias/rodada-1-antes-do-ajuste-dos-testes/` — primeira rodada, com
  as três falhas explicadas em `docs/estado-atual.md`
- `evidencias/capturas/` — barra com os botões, menu "Exportar" em 1440 px,
  menu em 1024 e 390 px
- `evidencias/zip/` — ZIP de exemplo, gerado pelos módulos do produto, e a
  verificação por `python -m zipfile` e `unzip -t`
