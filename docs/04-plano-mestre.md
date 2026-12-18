# Plano mestre — V1

**Natureza:** mapa de entregas. A numeração é sugestiva e **não corresponde a progresso
executado**. Cada fatia tem SPEC própria escrita/fechada **antes** da execução; requisitos
globais permanecem nos documentos canônicos.

| Etapa | Resultado observável | Dependências / Gate |
|---|---|---|
| **E0 — Investigação** | decisão registrada de migração/reuso, riscos, base e versões | ✅ concluída em nível suficiente (ver `02`) |
| **F1 — Esqueleto modular** | motor Node+TS sobe localmente, serve a interface, contratos e scripts reproduzíveis | ✅ concluída + homologada |
| **F2 — Persistência e migração** | biblioteca persiste vídeo e conteúdo; migrações versionadas | ✅ concluída + **homologada** (banco decidido por medição) |
| **F3 — Ingestão/legendas** | metadados reais, legendas manual/auto segmentadas por tempo | 🟨 **validada no Windows/YouTube real** (`c6b7db5`); aceite humano pendente, ressalvas no estado atual. **Playlist ficou para a F4.** |
| **F4 — Trabalhos e recuperação** | fila persistente, estados, cancelamento, falhas, reexecução controlada | ✅ concluída + testada (`5a13b3c`) |
| **F5 — Biblioteca** | grid virtualizado, filtros/pesquisa, seleção, ações em lote | ✅ concluída + testada (`7b58f32`) |
| **F5-UI — Reformulação da interface** | Biblioteca centrada, linhas com resumo, colunas, painel sobreposto, árvore lateral, Adicionar link | 🟨 **implementada e testada** (`9e7ce02`, `3db2e48`); homologação humana pendente. SPEC em `specs/f5-ui-reformulacao.md` |
| **F6 — IA para resumos** | provedores/configuração, resumos persistidos, custos/erros, múltiplas seleções | 🟨 **implementada e testada no Windows**, sobre `9094137`, após autorização de avançar; SPEC final em `specs/f6-resumos.md`. Provedores HTTP controlados; conta/modelo real e aceite humano pendentes |
| **F6 — Estilos, leitura integral e estilo padrão** | nove estilos com versões imutáveis, abas/histórico/fixação, leitura integral na grade, preferência global e escolha pontual de estilo | 🟨 **implementada e testada em 16/12/2026** (Linux; provedor HTTP controlado e ingestão simulada), sobre `contextflow_node` em `eb14dd9`; aceite humano pendente. SPECs em `specs/f6-presets-e-rolagem-resumos.md` e `specs/f6-estilo-padrao-e-selecao-resumos.md` |
| **F7 — Leitura avançada** | resumos/transcrições/ambos, expansão, leitor completo, retorno sem perda de estado | F5–6; textos longos. **Nota:** a leitura na linha e o painel sobreposto já existem desde a F5-UI; a F7 acrescenta o que falta (ver SPEC). **Não iniciada.** O rótulo "F7" do pedido de 18/12/2026 (SPEC `f7-selecao-resultados-notificacoes.md`) é outra entrega: seleção de todos os resultados, subtítulo e notificações |
| **F8 — Configuração e acabamento** | preferências, segurança, navegação, feedback consistente, texto de ajuda | F1–7; exportação só se aprovada na SPEC |
| **F9 — End-to-end e entrega** | smoke, regressão, instalação Windows/Linux, roteiro de homologação V1 | todas; aceite do escopo |

## Regras por fatia

1. Escrever **SPEC pequena**: escopo, interfaces, erros, critérios, testes, migração/
   reversão, precedência documental.
2. Executar, validar com evidência, corrigir falhas novas, **commit próprio**.
3. Atualizar `docs/estado-atual.md` com commit, arquivos, resultados e próximo passo.
4. Avançar autonomamente **somente** dentro da autorização vigente.

## Sequência prática recomendada

`F1 → F2 → F3 → F4 → F5 → F6 → F7 → F8 → F9`, cada uma com sua SPEC.
F2 e F3 podem ser preparadas em paralelo documental, mas F3 só roda sobre persistência real.

**Organização vigente do trabalho (21/11/2026):** a entrega da Arena está
presente em `da4cf1b`. O proprietário autorizou explicitamente o Codex a
implementar os refinamentos subsequentes, limitados pela SPEC
`specs/f5-ui-refinamentos-leitura.md`. Não repetir a entrega anterior por
inferência. Evidências e próxima ação no estado de retomada.
O pedido subsequente de altura deslizante e colunas redimensionáveis foi
implementado conforme `specs/f5-ui-dimensoes-grade.md`, sem antecipar F6.

**Atualização vigente (22/11/2026):** dimensões commitadas em `9094137`; o pedido
de avançar autorizou a F6. Entrega conforme SPEC final, com regressão e provedores
controlados; homologação externa e humana pendentes. F7 requer sua SPEC antes
de implementação e não foi iniciada nesta rodada.

**Atualização de 16/12/2026:** as SPECs
`specs/f6-presets-e-rolagem-resumos.md` (três fatias, até `4c1d302`) e
`specs/f6-estilo-padrao-e-selecao-resumos.md` (três fatias: `dd762c8`, `5ad6e4f`,
`c4425de`) foram implementadas e validadas tecnicamente na branch
`arena/db2acea9-contextflow`. O próximo passo é o aceite humano; F7 e F8 não
foram iniciadas nesta entrega e exigem SPEC própria.

**Atualização vigente (17/12/2026):** a SPEC
`specs/f6-revisao-biblioteca-importacoes.md` foi implementada e validada
tecnicamente na branch `arena/db2acea9-contextflow` (`1e6bd10`, `6c99999`,
`a516f77`, `1d285f3`, `81447a9`, `3468453`) e integrada em `contextflow_node`
pelo PR #3. O próximo passo é o aceite humano; F7 e F8 não foram iniciadas e
exigem SPEC própria.

**Atualização vigente (18/12/2026):** a SPEC
`specs/f6-regressao-estilos-filtros-colunas-importacoes.md` (prioridade 0 e itens
1 a 5) foi implementada e validada tecnicamente na branch
`arena/031ac07a-contextflow`, sobre `be4f903`: `1a9ee48` (SPEC e fatias 1 a 3),
`1171e4e` (fatia 4), `bcf9780` (corridas da interface) e `a0449d7` (fatia 5). A
branch ainda não foi enviada ao GitHub. O próximo passo é o aceite humano; o
vídeo de pré-homologação depende de autorização; F7 e F8 não foram iniciadas e
exigem SPEC própria.

**Atualização vigente (18/12/2026, F7 do pedido):** a SPEC
`specs/f7-selecao-resultados-notificacoes.md` — "Selecionar todos os resultados",
remoção do subtítulo da Biblioteca e notificações persistentes — foi
implementada e validada tecnicamente na branch `arena/031ac07a-contextflow`,
sobre `6ce8dcb`: `3bfbc90` (SPEC), `2beb8bf` (subtítulo), `3120426` (seleção),
`d80d151` (notificações no motor), `34fd0d7` (alinhamento de testes), `9e66b0d`
(notificações na interface) e `c892de3` (testes). A branch foi enviada ao
GitHub. O próximo passo é o aceite humano; o vídeo de pré-homologação foi
produzido fora do Git. Esta entrega usa o rótulo F7 do pedido e **não** é a
"F7 — Leitura avançada" deste plano, que continua não iniciada; F8 também.

### Ajuste de escopo registrado na F3

O plano original listava "URL/vídeo/**playlist**" na F3. A implementação entregou
**apenas vídeo unitário**: playlist exige fila, progresso por item e retomada —
que são exatamente o escopo da F4. Importar playlist sem fila seria um laço
bloqueante na requisição HTTP, o oposto do que o escopo canônico pede
("não bloquear a UI"). Portanto **playlist vai junto da F4**, e isso não é
redução de escopo, é sequenciamento.

## Definição de concluído da V1

Todas as exigências V1 com evidências end-to-end; instalações verificadas em Windows e
Linux **ou limitação declarada**; nenhum defeito crítico conhecido impedindo uso;
migração protegida; documentação de uso/execução; **aceite humano explícito**.
Chat da V2 não condiciona o aceite da V1.

## Limitações históricas do ambiente de desenvolvimento original

O registro abaixo descreve o ambiente anterior. A retomada de 19/11/2026 foi
executada no Windows com YouTube real; resultados e ressalvas em `estado-atual.md`.

- O ambiente desta sessão é **Linux**. A verificação em **Windows** não pode ser executada
  aqui: ela será registrada como **não executada**, com roteiro de verificação, até que
  exista máquina Windows disponível. Isso **não** bloqueia F1–F8, mas é pré-condição da F9
  e deve ser declarado ao proprietário, não escondido.
- yt-dlp depende de rede externa; a F3 terá testes que exercitam o adaptador com respostas
  controladas e um teste manual real (vídeo disponível/indisponível) quando houver rede.
