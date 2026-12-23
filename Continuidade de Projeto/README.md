# Memória do ContextFlow Node

## Skill de pré-homologação em vídeo

O proprietário solicitou disponibilizar à Arena a
[skill de vídeo Playwright](SKILL%28pre-homologacao-video-playwright%29.md),
agora incluída no repositório e referenciada no `AGENTS.md` da raiz.
O pedido atual autoriza o vídeo após implementar e validar os ajustes de
seleção de todos os resultados, remoção do subtítulo e notificações, além de
demonstrar os controles e filtros recentemente alterados. Esses ajustes são
um pedido de execução à Arena; a publicação da skill não os implementa.
Vídeo e evidências devem ser entregues como artefatos, sem entrar no Git;
aceite humano permanece separado.

Atualização de 18/12/2026: os ajustes foram implementados e validados (SPEC
[`f7-selecao-resultados-notificacoes`](../docs/specs/f7-selecao-resultados-notificacoes.md))
e o vídeo foi gravado sobre a revisão `164629b`. MP4, índice de capítulos e
evidências estão em `prehomologacao-f7-2026-12-18/`, fora do Git; o aceite
humano continua pendente.

## Histórico de entregas

Em 23/12/2026, o proprietário pediu quatro fatias de interface, em ordem e com
commits separados: vídeos expandidos das coleções, filtro exclusivo da lateral,
menu de contexto reutilizável e modo `grade`. As SPECs estão em
[`docs/specs/`](../docs/specs/). As fatias 1–3 estão implementadas, validadas
tecnicamente e com checkpoints locais sobre a base `c9320a7`; a fatia 4 não foi
iniciada. O aceite humano no Windows não foi executado. Logs e roteiros ficam em
`Continuidade de Projeto/Continuidade de Projeto/`, fora do Git:
`colecoes-lateral-videos-2026-12-23/`, `filtro-organizacao-2026-12-23/` e
`menu-contexto-2026-12-23/`.

Em 23/12/2026, o proprietário relatou que as coleções não ficavam
sincronizadas entre os módulos da interface sem recarregar a página (F5). A
[SPEC](../docs/specs/2026-12-23-sincronizacao-colecoes-interface.md) foi
implementada e validada tecnicamente em 23/12/2026 (UTC) na branch
`arena/149091ac-contextflow`, sobre o commit `0cd007e`; o aceite do
proprietário está pendente. Os logs e as capturas ficam em
`Continuidade de Projeto/sincronizacao-colecoes-2026-12-23/`, fora do Git, e
o registro de leitura no topo de `Continuidade de Projeto/LEIA-ME.md`.

Ainda em 22/12/2026, depois de perguntar qual era a ordem usada pela cópia e
pela exportação da seleção, o proprietário escolheu **a ordem da tela**: a
ordem em que os vídeos aparecem na grade quando ele clica. A
[SPEC](../docs/specs/2026-12-22-ordem-da-tela-na-selecao.md) foi implementada
e validada tecnicamente em 22/12/2026 (UTC) na branch
`arena/149091ac-contextflow`, sobre o commit `d685ae0`; o aceite do
proprietário está pendente. Os logs ficam em
`Continuidade de Projeto/ordem-da-tela-2026-12-22/`, fora do Git, e o
registro de leitura no topo de `Continuidade de Projeto/LEIA-ME.md`.

Em 22/12/2026, o proprietário pediu dois botões ao lado das ações da seleção
da Biblioteca: "Copiar" (texto puro do resumo ou da transcrição dos vídeos
selecionados) e "Exportar" (TXT ou MD; um arquivo com 1 vídeo, ZIP com
vários). A
[SPEC](../docs/specs/2026-12-22-copiar-exportar-selecao.md) foi implementada e
validada tecnicamente em 22/12/2026 (UTC) na branch
`arena/149091ac-contextflow`, criada a partir de `c90f8ad` (merge da PR #4);
o aceite do proprietário está pendente. Capturas, logs e um ZIP de exemplo
ficam em `Continuidade de Projeto/copiar-exportar-selecao-2026-12-22/`, fora
do Git, e o registro de leitura no topo de
`Continuidade de Projeto/LEIA-ME.md`.

Em 21/12/2026, o proprietário pediu o streaming visual da geração de resumo:
a geração acontecendo ao vivo na área RESUMO do painel de leitura e no cartão
de Acompanhamento, sem barra de progresso nem porcentagem para o resumo, sem
congelar a Biblioteca e sem streaming na grade. A
[SPEC](../docs/specs/2026-12-21-streaming-visual-do-resumo.md) foi
implementada e validada tecnicamente em 21–22/12/2026 (UTC) na branch
`arena/149091ac-contextflow`, criada a partir de `c90f8ad` (merge da PR #4);
o aceite do proprietário está pendente. Capturas e logs ficam em
`Continuidade de Projeto/streaming-visual-resumo-2026-12-21/`, fora do Git, e
o registro de leitura no topo de
`Continuidade de Projeto/LEIA-ME.md`.

Em 19/12/2026, o proprietário autorizou a execução autônoma, em quatro fatias,
dos sete problemas que relatou (problemas 3 e 7 na fatia 1; 2 e 6 na fatia 2;
4 e 5 na fatia 3; 1 na fatia 4). A fatia 1, "a Biblioteca se atualiza por
linha", tem
[SPEC](../docs/specs/f8-atualizacao-biblioteca-por-linha.md) própria, foi
implementada e validada tecnicamente em 19/12/2026 na branch
`arena/031ac07a-contextflow`, enviada ao GitHub; o aceite do proprietário está
pendente. Logs, capturas e medições ficam em
`Continuidade de Projeto/f8-fatia1-2026-12-19/`, fora do Git, e o registro de
leitura no topo de `Continuidade de Projeto/LEIA-ME.md`.

A fatia 2, "estado de leitura por vídeo e coluna Resumo em" (problemas 2 e 6),
tem [SPEC](../docs/specs/f8-estado-de-leitura-e-resumo-em.md) própria, foi
implementada e validada tecnicamente em 19/12/2026 na mesma branch, enviada ao
GitHub; o aceite do proprietário está pendente. Logs e capturas ficam em
`Continuidade de Projeto/f8-fatia2-2026-12-19/`, fora do Git, e o registro de
leitura no topo de `Continuidade de Projeto/LEIA-ME.md`.

A fatia 3, "vídeo que já existe e notificações separadas" (problemas 4 e 5),
tem [SPEC](../docs/specs/f8-duplicado-e-notificacoes-separadas.md) própria, foi
implementada e validada tecnicamente em 19/12/2026 na mesma branch, enviada ao
GitHub; o aceite do proprietário está pendente. Logs e capturas ficam em
`Continuidade de Projeto/f8-fatia3-2026-12-19/`, fora do Git, e o registro de
leitura no topo de `Continuidade de Projeto/LEIA-ME.md`.

A fatia 4, "arrastar a linha inteira e o cabeçalho para reordenar colunas"
(problema 1), tem [SPEC](../docs/specs/f8-arrastar-colunas.md) própria, foi
implementada e validada tecnicamente em 19/12/2026 na mesma branch, enviada ao
GitHub; o aceite do proprietário está pendente. Logs, capturas e o roteiro de
mouse real ficam em `Continuidade de Projeto/f8-fatia4-2026-12-19/`, fora do
Git, e o registro de leitura no topo de
`Continuidade de Projeto/LEIA-ME.md`.

Ainda em 19/12/2026, o proprietário relatou falha na geração de resumos no
Windows 11 ("Falhou", "O provedor recusou o pedido…") e pediu a verificação do
sistema inteiro. A Arena não mudou código: validou a branch
`arena/031ac07a-contextflow` (433 testes e 260 de 260 cenários E2E aprovados)
e registrou o diagnóstico — o 400 vem da NVIDIA (função em estado DEGRADED) e
o LiteLLM o repassa sem fallback — em
[`docs/estado-atual.md`](../docs/estado-atual.md), na seção "Verificação do
sistema inteiro e diagnóstico da falha de resumos", com o roteiro para o
pool. O registro de leitura está no topo de
`Continuidade de Projeto/LEIA-ME.md`.

Em 18/12/2026, o proprietário pediu "Selecionar todos os resultados", a remoção
do subtítulo da Biblioteca, notificações persistentes com sino logo após a busca
e a organização modular. A
[SPEC F7](../docs/specs/f7-selecao-resultados-notificacoes.md) foi implementada
e validada tecnicamente em 18/12/2026 na branch `arena/031ac07a-contextflow`,
enviada ao GitHub; o aceite do proprietário está pendente. O vídeo de
pré-homologação e os logs ficam em `prehomologacao-f7-2026-12-18/`, fora do
Git, e o registro de leitura no topo de
`Continuidade de Projeto/LEIA-ME.md`.

Em 18/12/2026, sobre a entrega da F6, o proprietário pediu três ajustes: ordem
das colunas no painel Visualização, ordenação por título no cabeçalho "Vídeo" e
filtro "Situação do resumo" no lugar do filtro "Resumo". A
[SPEC dos ajustes](../docs/specs/f6-ajustes-ordem-ordenacao-situacao.md) foi
implementada e validada tecnicamente em 18/12/2026 na branch
`arena/031ac07a-contextflow`, ainda não enviada ao GitHub; o aceite do
proprietário está pendente. Os logs e capturas ficam em
`revisao-f6-ajustes-2026-12-18/`, fora do Git, e o registro de leitura no topo
de `Continuidade de Projeto/LEIA-ME.md`.

Em 18/12/2026, o proprietário pediu a regressão das opções de estilo e cinco
itens (filtro de situação do resumo, ordem das colunas, resultado de
playlist/lote, appearance progressiva e organização modular). A
[SPEC F6](../docs/specs/f6-regressao-estilos-filtros-colunas-importacoes.md) foi
implementada e validada tecnicamente em 18/12/2026 na branch
`arena/031ac07a-contextflow`, ainda não enviada ao GitHub; o aceite do
proprietário está pendente. Neste ambiente a pasta de logs e capturas
`revisao-f6-2026-12-18/` **não existe** (perdida na recriação do ambiente); os
commits individuais citados no registro também não existem neste clone — a
entrega está toda em `1dff9fe`. O registro de leitura está no topo de
`Continuidade de Projeto/LEIA-ME.md`.

Em 16/12/2026, o proprietário aprovou o estilo padrão e a escolha de estilo
ao gerar resumos. A [SPEC para a Arena](../docs/specs/f6-estilo-padrao-e-selecao-resumos.md)
foi implementada e validada tecnicamente em 16/12/2026 (branch
`arena/db2acea9-contextflow`, fatias 1 a 3); o aceite visual do proprietário
está pendente. Os logs e capturas desta entrega ficam em `estilo-padrao-f6/`,
fora do Git.

Em 17/12/2026, o proprietário pediu cinco correções pontuais na Biblioteca e em
Importações. A [SPEC da revisão](../docs/specs/f6-revisao-biblioteca-importacoes.md)
foi implementada e validada tecnicamente em 17/12/2026 (branch
`arena/db2acea9-contextflow`, quatro fatias de código); o aceite do proprietário
está pendente. Os logs e capturas ficam em `revisao-biblioteca-f6/`, fora do
Git, e o registro de leitura em
`Continuidade de Projeto/revisao-biblioteca-f6-81447a9/LEIA-ME.md`.

Comece pelo [estado atual](../docs/estado-atual.md) para retomar o
desenvolvimento. As [notas de continuidade](Continuidade%20de%20Projeto/LEIA-ME.md)
guardam o histórico de entregas e validações.

Os registros mais antigos podem mencionar a estrutura original de pastas.
Nesta branch, a raiz do repositório contém `docs/` e `platform/`. Os
procedimentos de trabalho estão nos arquivos `SKILL-*.md` desta pasta.

As notas podem apontar para capturas, logs e bancos de teste guardados
na cópia local. Esses artefatos ficam fora da publicação.
