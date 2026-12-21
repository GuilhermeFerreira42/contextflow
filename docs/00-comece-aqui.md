# ContextFlow V1 — entrada única para agente executor

**Status**: V1 em implementação. **F1 e F2 homologadas**; **F3 validada no Windows
com YouTube real** (19/11/2026; aceite humano e ressalvas no estado atual).
**F4 e F5 implementadas e testadas**; **F5-UI (reformulação da interface)
implementada e testada, homologação humana pendente**; **F6 implementada e testada
com provedores HTTP controlados no Windows**; homologação com provedor real pendente.
**Em 16/12/2026:** estilos de resumo e leitura integral na Biblioteca, e estilo
padrão com escolha na geração, implementados e testados em Linux com provedor HTTP
controlado e ingestão simulada; aceite humano pendente.
**Em 17/12/2026:** revisão da Biblioteca e de Importações (filtro de resumo, Limpar
filtros, ordenação em todos os cabeçalhos, Abrir na Biblioteca e proteção do estilo
padrão), implementada e testada em Linux com provedor HTTP controlado e ingestão
simulada; aceite humano pendente.
**Em 18/12/2026:** regressão das opções de estilo, filtro de situação do resumo,
ordem das colunas, resultado de playlist/lote, appearance progressiva e
organização modular (SPEC `specs/f6-regressao-estilos-filtros-colunas-importacoes.md`),
implementadas e testadas em Linux com provedor HTTP controlado e ingestão
simulada, na branch `arena/031ac07a-contextflow` (enviada ao GitHub em
18/12/2026); aceite humano pendente.
**Ainda em 18/12/2026 (ajustes da revisão F6):** ordem das colunas no painel
Visualização (o cartão de acompanhamento sai da frente do painel), ordenação por
título em qualquer ponto do cabeçalho "Vídeo" e filtro "Situação do resumo"
(Todos, Pronto, Gerando, Falhou, Sem resumo) no lugar do filtro "Resumo"
(SPEC `specs/f6-ajustes-ordem-ordenacao-situacao.md`), implementados e testados
em Linux com provedor HTTP controlado e ingestão simulada, na mesma branch
`arena/031ac07a-contextflow` (enviada ao GitHub em 18/12/2026); aceite humano
pendente.
**Ainda em 18/12/2026 (F7 do pedido):** "Selecionar todos os resultados" sobre
o conjunto inteiro da consulta, remoção do subtítulo da Biblioteca e
notificações persistentes com sino logo após a busca (SPEC
`specs/f7-selecao-resultados-notificacoes.md`), implementados e testados em
Linux com provedor HTTP controlado e ingestão simulada, na branch
`arena/031ac07a-contextflow` (enviada ao GitHub em 18/12/2026); o vídeo de
pré-homologação foi entregue fora do Git; aceite humano pendente. A
"F7 — Leitura avançada" do plano mestre continua não iniciada: o rótulo F7
deste pedido é outra entrega.
Base documental: pacote `ContextFlow_Pacote_Execucao_V1` (2026-11-18). Estado vivo em
`docs/estado-atual.md`.

Consulte o [estado vigente](estado-atual.md) para a revisão atual. A
[sincronização entre duas máquinas](specs/sincronizacao-dois-dispositivos.md)
é uma proposta para a Arena.

**Histórico (23/11/2026):** F6-B da Arena incorporada até `6c7fdef`, seguida
pela estabilização descrita em `docs/specs/f6b-estabilizacao-fluxos.md`:
comando com autosave, modal assíncrono, acompanhamento limpável/ocultável,
mais área útil e alternativas limitadas de legenda. Coleções preservadas por
instrução explícita. Dois vídeos reais parciais reparados; resultados completos
no topo de `docs/estado-atual.md`. F7 não iniciada.

**Rodadas recentes (22/11/2026):** entrega pós-F6 da Arena incorporada em
`5dbb7e0`/`76e57d1`; correção da miniatura/título conforme
`docs/specs/f6a-miniatura-adaptativa.md`, validada no Windows. Os outros sete
ajustes foram preservados. F7 não iniciada; resultados atuais no estado.
Depois, recuperada a capa do vídeo relatado (URL localizada404, JPEG padrão
disponível), com alternativas automáticas/cache e tentativa manual conforme
`docs/specs/f6a-recuperacao-miniaturas.md`. Prova real e testes no estado vigente.
Na rodada seguinte, prompt/capa do painel corrigidos em `51ba4a9`; depois o
painel horizontal de Visualização foi entregue conforme
`docs/specs/f6a-painel-visualizacao.md`, exclusivamente no frontend. F7 permanece
fora. Evidências e próximo passo no topo do estado atual.

**Direção vigente (21/11/2026):** após trazer a entrega da Arena, o proprietário
autorizou o Codex a implementar os refinamentos de alinhamento, leitura ampliada
e controle da lateral no topo. Resultados e evidências em `docs/estado-atual.md`;
SPEC em `docs/specs/f5-ui-refinamentos-leitura.md`. Homologação humana pendente.
Na rodada seguinte, o proprietário solicitou altura por barra deslizante e
larguras arrastáveis; implementadas conforme `docs/specs/f5-ui-dimensoes-grade.md`.
Em 22/11/2026, o pedido de comitar e avançar à próxima fatia autorizou a F6.
SPEC fechada antes da implementação: `docs/specs/f6-resumos.md`. Essa autorização
substitui a restrição anterior sobre F6; não autoriza iniciar F7/F8 nesta rodada.

**Se você é um agente chegando agora (Codex ou outro):** leia
`docs/handoff-codex.md` primeiro — ele diz o que verificar, em que ordem, e o
que **não** fazer sem autorização.

## Objetivo

Construir **ContextFlow V1**: aplicativo **local** multiplataforma (Windows/Linux),
**motor (backend) Node.js + TypeScript** com **interface web local**, contendo
Biblioteca, Importações e Configurações. A leitura acontece **na própria
Biblioteca** — na linha e num painel sobreposto —, não numa tela separada.
Vídeos do YouTube, metadados,
legendas com timestamps, resumos via provedores configuráveis e persistência local.
Monólito modular. Chat sobre conteúdo é **V2** e não entra na V1.

## Onde está o quê

```
contextflow/        → projeto original (Python/wxPython). SOMENTE LEITURA. Congelado.
contextflow2/       → repositório Git do novo projeto
├── docs/           → documentação canônica (este arquivo, escopo, SPECs, decisões, estado)
└── platform/       → TODO o projeto executável Node.js + TypeScript
Continuidade de Projeto/  → materiais operacionais FORA do Git
```

> **Sobre os caminhos neste documento:** onde aparecer `/home/user/...`, leia como
> o caminho da **máquina onde você está trabalhando**. Aquele prefixo é do
> ambiente Linux onde o projeto foi desenvolvido; no Windows do proprietário o
> projeto está em `C:\Users\Usuario\Desktop\projeto\contextflow2\` e a pasta
> `Continuidade de Projeto` fica **ao lado** dele, em `Desktop/projeto`. O que importa é
> a **relação** entre as pastas, não o prefixo.

## Ordem de leitura obrigatória

1. `docs/01-escopo-canonico.md` — decisões e limites V1/V2.
2. `docs/02-investigacao-e-reuso.md` — evidências do app original, comparadores, lacunas, E0.
3. `docs/03-arquitetura-e-contratos.md` — arquitetura, fronteiras de módulos, contratos.
4. `docs/04-plano-mestre.md` — fatias, gates, definição de concluído.
5. `docs/05-criterios-de-aceite.md` — matriz de cenários verificáveis.
6. `docs/06b-arquitetura-da-interface.md` — como a interface está montada (virtualização, painel, árvore).
7. `docs/estado-atual.md` — estado de retomada (branch, HEAD, o que foi feito, próximo passo).
8. `docs/06-continuidade-e-operacao.md` — governança documental e protocolo de sessão.
9. `docs/07-protocolo-continuidade.md` — protocolo vinculante para qualquer agente.
10. `docs/handoff-codex.md` — **transferência**: ambiente, comandos, o que está
   pendente e como provar que está pronto.

As SPECs de cada fatia estão em `docs/specs/` (`f1-esqueleto.md`,
`f2-persistencia.md`, `f3-ingestao.md`, `f4-trabalhos.md`). Leia só a que interessa à sua fatia.
As SPECs de F6 estão em `docs/specs/f6-*.md`; a mais recente é
`f6-ajustes-ordem-ordenacao-situacao.md`, implementada em 18/12/2026 (antes
dela, no mesmo dia, `f6-regressao-estilos-filtros-colunas-importacoes.md`; a
anterior, `f6-revisao-biblioteca-importacoes.md`, em 17/12/2026). A SPEC da
entrega de 18/12/2026 é `f7-selecao-resultados-notificacoes.md`.

## Regra de execução

Fatias **verticais** com testes reais; corrigir falhas novas; registrar evidências e
commits próprios; atualizar `docs/estado-atual.md` ao fim de cada sessão; separar
aprovação técnica de aceite humano. Não inventar funcionalidades nem declarar
"100% pronto" sem evidência. Ao surgir decisão de produto/segurança/arquitetura não
resolvida, **parar somente a parte bloqueada** e pedir decisão objetiva.

## Autoridade e limites

- O **projeto original** (`contextflow/`, Python) é **somente leitura**: fornece regras
  e contratos a respeitar, nunca recebe alterações.
- Segredos e dados pessoais (chaves, bancos, cookies, `config/credentials.json` do
  original) **nunca** entram no Git nem em `Continuidade de Projeto/`.
- Alterar o escopo canônico exige aprovação do proprietário.
