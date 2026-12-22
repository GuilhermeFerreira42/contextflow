# SPEC — Copiar e exportar a seleção da Biblioteca

Data: 22/12/2026. Pedido do proprietário. Branch `arena/149091ac-contextflow`,
base `c90f8ad` (merge da PR #4; contém `ad7fe75`). Sem PR, sem merge.

A branch que o texto do proprietário nomeia (`arena/031ac07a-contextflow`) já
foi unida em `contextflow_node` pelo commit `c90f8ad`, que é a base desta
sessão. O trabalho é feito na branch da sessão, que é descendente de `ad7fe75`.
Se a base real divergir, a divergência é registrada na entrega.

Antes de começar, siga o `AGENTS.md`. Salve este arquivo em `docs/specs/`.

## 1. Pedido

Dois botões divididos na barra de ações da Biblioteca, ao lado das ações de
seleção que já existem (Reimportar, Gerar resumos, Leitura, Remover,
Coleções), com o mesmo padrão visual e de comportamento do botão dividido
"Gerar resumos": o clique principal executa a ação padrão e a seta abre um
menu, como o menu de estilos.

- **Copiar**: texto puro do **resumo** (padrão, marcado) ou da **transcrição**
  de todos os vídeos selecionados. Cada bloco começa com o título do vídeo e
  os blocos são separados por uma linha em branco. Sem Markdown.
- **Exportar**: o menu oferece Resumo (padrão) / Transcrição e um rádio
  TXT / MD. O formato marcado vira o padrão persistido do usuário (como as
  outras preferências visuais da Biblioteca; inicial TXT). Escolher o conteúdo
  exporta; trocar o rádio não exporta. Com 1 vídeo selecionado, um arquivo
  único; com mais de 1, um ZIP com um arquivo por vídeo.

Conteúdo:

- Resumo = a versão exibida hoje (a fixada, se houver; senão a última pronta
  que a grade mostra). Não gera resumo novo, não chama provedor, não troca
  versão. MD mantém o Markdown original com `# Título`; TXT e cópia são texto
  puro equivalente ao "Copiar" atual (parágrafos e títulos separados por linha
  em branco, itens de lista um por linha), título primeiro.
- Transcrição: segmentos na ordem, com tempo inicial legível (`[12:34] texto`;
  `[1:12:34]` acima de uma hora); em MD `**[12:34]** texto`; em TXT e na
  cópia `[12:34] texto`. Nenhum metadado além do título.

Seleção e ordem:

- Toda a seleção atual, inclusive o que está fora da tela e fora do filtro. A
  ordem é a dos IDs enviados pela interface. Itens sem o conteúdo pedido são
  pulados e o resultado diz quantos entraram e quantos foram pulados e por quê
  ("Copiados 3 de 5 vídeos. 2 sem resumo foram pulados."). Quando nenhum tem
  conteúdo, nada é copiado nem baixado e a mensagem explica; nunca sucesso
  falso. Arquivo único ou ZIP é decidido pela quantidade selecionada.

Nomes de arquivo:

- Título seguro para Windows (sem `\ / : * ? " < > |`, sem ponto ou espaço no
  fim, comprimento limitado) com sufixo (`Titulo do video - resumo.txt`,
  `... - transcricao.md`). Colisões dentro do ZIP recebem `(2)`, `(3)`. O ZIP
  se chama `contextflow-resumos-20261222-1030.zip` /
  `contextflow-transcricoes-…`.

Interface:

- Mesmo ciclo de vida dos outros botões de lote (grupo oculto sem seleção;
  desativado enquanto outra operação de lote está ocupada); estado de trabalho
  sem clique duplicado; resultado na linha de status da Biblioteca, sem modal,
  sem bloquear a grade; falha da área de transferência nunca mostra sucesso;
  menus abrem na seta, fecham com clique fora e com `Escape` devolvendo o foco,
  setas/Home/End, `aria-haspopup`/`aria-expanded`, papéis corretos, rádio ou
  `menuitemradio` com `aria-checked`; recolhimento responsivo como os vizinhos,
  sem esconder Coleções; menu não fica órfão quando a seleção zera; sem
  streaming, sem barra de progresso e sem porcentagem.

Implementação:

- Uma leitura em lote, não uma requisição por vídeo (a seleção pode passar de
  100). Reaproveitar os repositórios e a regra da versão exibida, sem
  duplicá-la. Sem renderização no DOM para o texto puro do lote, com testes de
  equivalência para os casos que o "Copiar" atual cobre. ZIP sem dependência
  nova (armazenado, nomes em UTF-8, CRC correto), a não ser que já exista um
  método aprovado. Precisa abrir no Explorador de Arquivos do Windows.
  Download pelo navegador (Blob + link), sem arquivo no servidor e sem pedir
  pasta. Limites honestos, como mensagens claras. Nenhum conteúdo em log,
  notificação ou telemetria.

Fora do escopo: exportar a biblioteca inteira, coleção como pasta, sincronizar
com Obsidian/Drive, PDF/DOCX/HTML, escolher ou lembrar pasta, editar ou gerar
resumos, configurações de provedor/LiteLLM, a fatia de streaming, mudar o
"Copiar" da linha ou do painel.

## 2. Fatos observados no código (base `a539c51`)

- `index.html` (linhas 262–360): `#barra-biblioteca[data-nivel]` é compactada
  por `barra-ferramentas.js` (classes `c1`…`c6`; nível 5 = ações de vídeo só
  com ícone; nível 6 = a linha rola). `.grupo-lote#grupo-lote[hidden]` tem
  `.grupo-videos` com `#reimportar-selecao`, o `.botao-dividido` de
  `#gerar-resumos-selecao` + `#gerar-resumos-estilo`, `#abrir-leitura` com
  `#menu-leitura-biblioteca` e `#remover-selecao`. Resultado em
  `#resultado-biblioteca` (`role=status`).
- Medição da barra antes desta fatia, com seleção (Chromium, 620 vídeos):
  1920 px → nível 0; 1600 → 1; 1440 → 3; 1366 → 4; 1280 → 4; 1024 → 5;
  768 → 5; 390 → 6 (rola).
- `js/biblioteca.js`: `ocupado` é o estado de lote; `executar` envia IDs reais
  em blocos de 5.000 (`BLOCO_LOTE`) e soma o resultado; `atualizarSelecao`
  esconde `#grupo-lote` sem seleção, fecha o menu de estilos e desativa os
  botões de lote; `menuLeitura.definirOcupado(!n || ocupado)`.
- `js/selecao-resultados.js`: a seleção é um `Set` explícito de IDs; a ordem
  de iteração é a ordem de inserção.
- `js/copiar-texto.js`: `textoPuroDe(raiz)` (texto puro de um resumo já
  renderizado) e `textoPlano(markdown)` (renderiza em um `div` e extrai);
  `copiarTexto` usa `navigator.clipboard.writeText`; `copiarComRetorno` nunca
  mostra sucesso quando a cópia falha. A linha da grade copia
  `textoPuroDe` do que `renderizarMarkdown` desenhou, com o texto da rota
  `GET /api/biblioteca/:id/resumo`.
- `js/markdown.js`: renderizador próprio (títulos ATX, listas, citação, regra
  horizontal, código, ênfase, links; `urlSegura` exportada). Listas ordenadas
  são renumeradas por lista; cada linha de citação vira um parágrafo.
- `js/preferencias-leitura.js`: `contextflow.biblioteca.visual` em
  `localStorage`, lido e mesclado por `lerVisual`/`mesclarVisual`.
- `js/menu-estilo.js` e `criarMenuLeitura` (`barra-ferramentas.js`): menu em
  posição fixa, `role=menu`, `aria-haspopup`/`aria-expanded`/`aria-controls`,
  setas/Home/End, Tab fecha, `Escape` em fase de captura devolvendo o foco,
  `pointerdown` fora fecha.
- `persistencia/repositorio-resumos-leitura.ts`: `porVideo` resolve a versão
  exibida (fixada pronta; senão `UNIAO` ordenada por `ORDEM`); `previaPorVideo`
  é a prévia em lote, com regra própria (texto mais longo), que **não** serve
  para esta fatia.
- `persistencia/repositorio-transcricoes.ts`: `porVideo` escolhe a
  transcrição por estado e origem e só carrega segmentos quando `pronta`.
- `modulos/biblioteca/servico.ts`: `validarIds` (lista não vazia de IDs
  válidos, sem repetidos). `nucleo/http.ts`: corpo de requisição limitado a
  1 MB; o registro de requisição guarda só caminho e duração.
- `aplicacao.ts`: rotas literais de `/api/biblioteca` são registradas antes
  de `/api/biblioteca/:id`.
- Não existe código de ZIP no repositório; não há dependência de ZIP.
- `testes/e2e/barra-e-leitura.mjs` fixa a barra em uma linha de 1920 a
  1280 px sem rolagem (nível ≤ 5) e o alcance por teclado nas larguras
  extremas.

## 3. Decisões

### 3.1 Contrato da leitura em lote

`POST /api/biblioteca/conteudo`, corpo `{ ids: string[], tipo: "resumo" |
"transcricao" }`. Resposta `ConteudoDaSelecao` (declarada em
`compartilhado/src/contratos.ts`):

```ts
{ tipo, total, incluidos, pulados,
  itens: [{ id, titulo, motivo, texto?, segmentos? }] }
```

- `itens` na ordem dos IDs recebidos (repetidos saem, fica a primeira
  ocorrência). `motivo` é `null` quando há conteúdo, ou `sem_resumo`,
  `sem_transcricao` ou `nao_encontrado`.
- Resumo: `texto` é o Markdown da versão exibida. Transcrição: `segmentos`
  são `{ inicioMs, fimMs, texto }` na ordem gravada.
- Somente leitura: nenhum `INSERT`/`UPDATE`, nenhum trabalho, nenhuma
  chamada a provedor. Nada do conteúdo vai para registro, notificação ou
  telemetria (a camada HTTP registra só caminho e duração).
- Teto de 5.000 IDs por requisição (422 acima disso, com mensagem). A
  interface envia a seleção em blocos de 5.000, como as outras ações de lote;
  até 5.000 selecionados — o caso de 100+ inclusive — é uma única requisição.
- O motor devolve estrutura; a formatação (texto puro, Markdown, tempo
  legível) é da interface.

### 3.2 Regra da versão exibida, sem duplicar

- `RepositorioResumosLeitura.porVideos(ids)` (novo): uma consulta para as
  fixadas e uma para a `UNIAO` com `ROW_NUMBER() OVER (PARTITION BY video_id
  ORDER BY <ORDEM>)`, reaproveitando `UNIAO` e `ORDEM` de `porVideo`. Quando
  o primeiro colocado empata com outro (mesmo estado, data e comprimento), a
  resposta daquele vídeo é a de `porVideo`, para que lote e leitura por vídeo
  nunca divirjam.
- `RepositorioTranscricoes.porVideos(ids)` (novo): a mesma escolha de
  `porVideo` (estado, origem), com o mesmo recurso de empate, e uma consulta
  de segmentos.
- `RepositorioBiblioteca.titulosPorIds(ids)` (novo): título por ID, sem
  carregar o vídeo.
- `modulos/biblioteca/conteudo-selecao.ts` (novo) junta as três leituras e
  monta a resposta; a rota é registrada em `aplicacao.ts`.

### 3.3 Texto puro sem DOM

`js/texto-puro.js` (novo, sem DOM): `textoPuroDeMarkdown(markdown)` percorre
as mesmas regras de `renderizarMarkdown` e serializa como `textoPuroDe`
(parágrafos e títulos separados por linha em branco, itens de lista um por
linha com marcador, bloco de código como está, ênfase e links reduzidos ao
texto). A equivalência é testada contra o caminho real (`textoPlano`) em Node
(DOM mínimo) e no navegador. `markdown.js` e `copiar-texto.js` não mudam.

### 3.4 Montagem do conteúdo

`js/exportar-selecao.js` (novo, sem DOM):

- Bloco de um vídeo: `Título` + linha em branco + conteúdo. Cópia e TXT: texto
  puro. MD de resumo: `# Título` + linha em branco + Markdown original. MD de
  transcrição: `# Título` + linha em branco + `**[12:34]** texto`, um
  segmento por linha.
- Tempo: segundos arredondados para baixo; `[mm:ss]` até 59:59 e `[h:mm:ss]`
  a partir de uma hora. Quebras de linha dentro de um segmento viram espaço.
- Cópia: blocos unidos por uma linha em branco, na ordem dos itens com
  conteúdo. Título sem quebras de linha.
- Nomes: caracteres `\ / : * ? " < > |` e de controle removidos; espaços das
  pontas e ponto/espaço finais removidos; parte do título limitada a 100
  caracteres; título vazio vira `video`; sufixo ` - resumo` ou
  ` - transcricao` e extensão `.txt`/`.md`. Colisão (comparação sem
  diferenciar maiúsculas, como no Windows) recebe ` (2)`, ` (3)` antes do
  sufixo.
- ZIP: `contextflow-resumos-AAAAMMDD-HHMM.zip` /
  `contextflow-transcricoes-AAAAMMDD-HHMM.zip`, hora local.

### 3.5 ZIP

`js/zip.js` (novo, sem DOM e sem dependência): `criarZip(entradas, data)`
devolve `Uint8Array` de um ZIP armazenado (método 0), com nomes em UTF-8
(bit 11 do sinalizador), CRC-32 conferido, data/hora local em formato DOS,
cabeçalhos locais, diretório central e fim de diretório. O download é feito
no navegador: `Blob` + `URL.createObjectURL` + `<a download>`, sem arquivo no
servidor e sem pedir pasta.

### 3.6 Interface

- Posição: depois de "Leitura" e antes de "Remover", dentro de `.grupo-videos`.
  Os dois são `.botao-dividido` com botão principal e seta, `data-dica` e
  `.rotulo-acao` como os vizinhos, para o mesmo recolhimento; nenhum nível
  esconde Coleções.
- `js/menu-selecao.js` (novo): menu em posição fixa com `role=menu`; itens de
  conteúdo `role=menuitem` ("Resumo" marcado como padrão, "Transcrição"); no
  menu Exportar, um `role=group` "Formato" com `role=menuitemradio`
  (`aria-checked`) TXT e MD. Setas/Home/End percorrem todos os itens; `Tab`
  fecha; `Escape` (captura) fecha e devolve o foco à seta; clique fora fecha;
  `definirOcupado` desativa a seta e fecha o menu (sem seleção ou com lote em
  andamento). Escolher conteúdo fecha o menu e age; marcar o rádio só grava a
  preferência e atualiza `aria-checked` — não exporta e não fecha.
- Preferência: `formatoExportacao` (`txt` | `md`, inicial `txt`) em
  `contextflow.biblioteca.visual`, por `lerFormatoExportacao` /
  `salvarFormatoExportacao` em `preferencias-leitura.js`.
- `biblioteca.js`: `copiarSelecao(tipo)` e `exportarSelecao(tipo)` leem os
  IDs de `selecionados` (ordem de inserção), marcam `ocupado`, leem o
  conteúdo em blocos de 5.000, montam, copiam ou baixam e escrevem o
  resultado em `#resultado-biblioteca`. A seleção não é alterada. O estado de
  trabalho é "Copiando…" / "Exportando…", sem barra e sem porcentagem; os
  botões ficam desativados e um segundo clique é ignorado.
- Mensagens (linha de status):
  - tudo com conteúdo: `Copiados 5 vídeos.` / `Copiado 1 vídeo.`;
    `Exportados 5 vídeos. Arquivo: <nome>.` / `Exportado 1 vídeo. Arquivo: <nome>.`
  - parcial: `Copiados 3 de 5 vídeos. 2 sem resumo foram pulados.` (com
    motivos diferentes, cada grupo é dito: `1 sem resumo e 1 sem transcrição
    foram pulados.`);
  - nenhum: `Nenhum dos 5 vídeos selecionados tem resumo. Nada foi copiado.`
    / `O vídeo selecionado não tem resumo. Nada foi copiado.` (idem
    exportação);
  - área de transferência: `Não foi possível copiar: <motivo>.`;
  - download: `Não foi possível iniciar o download: <motivo>.`;
  - motor: a mensagem do motor, ou `o motor não respondeu`.

## 4. Módulos

| Arquivo | Mudança |
| --- | --- |
| `src/compartilhado/src/contratos.ts` | tipos `ConteudoSelecao`, `MotivoSemConteudo`, `ItemConteudoSelecao`, `ConteudoDaSelecao` |
| `src/motor/src/modulos/biblioteca/conteudo-selecao.ts` (novo) | leitura em lote e validação |
| `src/motor/src/modulos/biblioteca/repositorio.ts` | `titulosPorIds` no contrato |
| `src/motor/src/modulos/biblioteca/repositorio-sqlite.ts`, `repositorio-memoria.ts` | `titulosPorIds` |
| `src/motor/src/persistencia/repositorio-resumos-leitura.ts` | `porVideos` |
| `src/motor/src/persistencia/repositorio-transcricoes.ts` | `porVideos` |
| `src/motor/src/aplicacao.ts` | `POST /api/biblioteca/conteudo` |
| `src/interface/publico/js/texto-puro.js` (novo) | Markdown → texto puro sem DOM |
| `src/interface/publico/js/exportar-selecao.js` (novo) | blocos, nomes, mensagens |
| `src/interface/publico/js/zip.js` (novo) | ZIP armazenado com CRC-32 |
| `src/interface/publico/js/menu-selecao.js` (novo) | menu da seta com rádio |
| `src/interface/publico/js/preferencias-leitura.js` | `formatoExportacao` |
| `src/interface/publico/js/biblioteca.js` | botões, leitura, cópia, download |
| `src/interface/publico/index.html`, `estilos/principal.css` | botões divididos e menus |
| `platform/package.json` | `test:e2e:exportar-selecao` |

## 5. Testes

Dados descartáveis; nenhum serviço, modelo ou YouTube real.

**Unidade** (`testes/unidade/texto-puro.test.ts`): equivalência com
`textoPlano` (DOM mínimo) em títulos, parágrafos, listas ordenadas e não
ordenadas, citação, regra horizontal, código, ênfase, links seguros e não
seguros, imagens, entradas vazias e quebras `\r\n`; nenhum marcador sobrando.

**Unidade** (`testes/unidade/exportar-selecao.test.ts`): tempo legível;
blocos de resumo e transcrição em TXT e MD; cópia com blocos separados e na
ordem; nomes seguros (caracteres proibidos, ponto/espaço final, limite,
título vazio, sufixos, colisões `(2)`/`(3)`); nome do ZIP; mensagens de
resultado (total, parcial, nenhum, motivos mistos).

**Unidade** (`testes/unidade/zip.test.ts`): estrutura do ZIP (fim de
diretório, diretório central, método armazenado, sinalizador UTF-8, data/hora
DOS), CRC-32 de vetor conhecido e de cada entrada, leitura de volta com
conferência de CRC, nomes acentuados.

**Unidade** (`testes/unidade/preferencias-leitura.test.ts`): formato inicial
TXT, persistência de MD, valor inválido volta ao padrão, mesclagem preserva
os outros campos.

**Integração** (`testes/integracao/biblioteca-conteudo-selecao.test.ts`):
ordem dos IDs; versão fixada, última pronta, linha legada, empate, versão
pendente mais recente; ausência de resumo, de transcrição e de vídeo; lote
igual à rota por vídeo em todo o acervo semeado; uma requisição para 120+
IDs com tempo medido; validação (422) e teto; nenhuma escrita no banco,
nenhum trabalho, nenhuma notificação e nenhuma linha no registro de chamadas.

**Navegador real** (`testes/e2e/exportar-selecao.mjs`,
`npm run test:e2e:exportar-selecao`):

1. copiar resumo de 1 e de vários;
2. copiar transcrição pela seta;
3. exportar 1 em TXT e em MD;
4. exportar vários: ZIP válido, aberto no teste, com colisões e caracteres
   proibidos;
5. contagens de pulados e nenhum com conteúdo;
6. preferência: MD sobrevive ao recarregar, TXT inicial, rádio não exporta;
7. menus: clique, `Escape`, clique fora, teclado, seleção zerada, estados
   desativados, clique duplicado;
8. falha da área de transferência;
9. seleção grande (100+) com uma leitura em lote e tempo medido;
10. regressão: ações vizinhas, "Copiar" da linha e do painel, rolagem.

**Regressão**: `npm test`, `npm run typecheck`, `npm run verificar`,
`npm run build`, suítes E2E da barra, leitura, seleção e estilos e, se viável,
a rodada completa.

## 6. Critérios de aceite

- Os dois botões dividem o comportamento do botão "Gerar resumos": clique
  principal = ação padrão; seta = menu.
- A cópia e o TXT são texto puro equivalente ao "Copiar" atual; o MD mantém o
  Markdown original com `# Título`.
- O resumo é a versão exibida hoje; nada é gerado, chamado ou trocado.
- A transcrição sai na ordem, com o tempo legível, sem metadados além do
  título.
- Vale a seleção inteira, na ordem dos IDs enviados; itens sem conteúdo são
  pulados e contados, com o motivo; nenhum com conteúdo não copia nem baixa
  nada e nunca diz que copiou.
- 1 selecionado → arquivo único; mais de 1 → ZIP com um arquivo por vídeo,
  que abre no Explorador de Arquivos do Windows.
- Nomes seguros para Windows, com colisão numerada.
- O formato marcado fica persistido; trocar o rádio não exporta.
- Menus acessíveis por teclado, fecham com `Escape` e clique fora, não ficam
  órfãos; estados desativados e clique duplicado respeitados.
- Resultado na linha de status, sem modal, sem bloquear a grade; sem
  streaming, barra ou porcentagem.
- Nenhum conteúdo em log, notificação ou telemetria.

## 7. Limites e riscos

- O ZIP é gerado e conferido por leitura própria e por ferramenta
  independente; a abertura no Explorador de Arquivos do Windows é verificada
  pelo proprietário, na homologação.
- A conversão para texto puro é um espelho do renderizador: se
  `markdown.js` mudar, `texto-puro.js` precisa acompanhar — é o que o teste
  de equivalência denuncia.
- Acima de 5.000 selecionados a leitura vai em mais de uma requisição (o
  resultado é somado); o conteúdo inteiro fica em memória no navegador.
- A barra ganha dois controles: em janelas estreitas ela pode chegar ao
  nível 6 (rolagem horizontal) antes do que chegava. A medição decide.
- Empate entre versões prontas de mesma data e comprimento é resolvido pela
  leitura por vídeo, como hoje.
- A área de transferência depende de permissão do navegador; a falha é dita
  como falha.

## 8. Entrega

Um commit, `docs/estado-atual.md` e continuidade atualizados, push para a
branch da sessão. Sem PR, sem merge. Relatório em português claro: arquivos
alterados, aparência dos botões e menus, comportamento com 1, com vários
(ZIP) e com itens sem conteúdo, números dos testes e o que não foi executado,
hash do commit e roteiro curto de homologação no Windows. O aceite final é do
proprietário, no Windows; não declarar homologado.
