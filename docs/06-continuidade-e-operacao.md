# Continuidade de projeto e governança de documentação

**Fonte canônica**: `docs/01-escopo-canonico.md` + decisões autorizadas.
**Estado operacional**: `docs/estado-atual.md`. **Evidências**: arquivo/teste/commit
referenciados no estado. Logs volumosos e artefatos grandes ficam **fora do Git**
(pasta `Continuidade de Projeto`, irmã do repositório). **Nunca** criar múltiplos status contraditórios.

## Onde guardar cada coisa

| Conteúdo | Onde | Versionado? |
|---|---|---|
| Escopo, decisões, plano, critérios | `docs/` | **sim** |
| Estado de retomada (branch, HEAD, feito, próximo) | `docs/estado-atual.md` | **sim** |
| SPEC de cada fatia | `docs/specs/` | **sim** |
| Código, testes, scripts, configs | `platform/` | **sim** |
| Capturas, vídeos, logs extensos, saídas brutas, cópias de recuperação | `Continuidade de Projeto/` | **não** |
| Segredos, tokens, bancos pessoais, credenciais | fora de tudo; nunca em nota/commit | **nunca** |

Toda evidência externa citada no estado deve dizer **nome do artefato, o que demonstra,
revisão correspondente e como encontrá-lo** — o resumo versionado precisa continuar
compreensível se o artefato desaparecer.

## Fluxo de uma sessão nova

**Papéis vigentes, definidos pelo proprietário em 21/11/2026:** Codex é parceiro
de raciocínio e pode executar o escopo explicitamente autorizado. Depois de
trazer a entrega atualizada da Arena, o proprietário autorizou o Codex a corrigir
os refinamentos de grade/leitura/lateral, registrados no estado e na SPEC própria.
Uma tarefa repassada apenas como contexto não autoriza repetir implementação.
Registrar separadamente
o relato de entrega da Arena, a presença da revisão local e a evidência executada.
Atualização de 22/11/2026: o proprietário pediu comitar as dimensões e avançar à
próxima fatia. F6 autorizada, especificada e implementada; provas e limitações no
estado atual. A proibição anterior de iniciar F6 foi superada por esse pedido.
F7/F8 continuam sem implementação nesta rodada.
Atualização de 16/12/2026: o proprietário aprovou a SPEC
`specs/f6-estilo-padrao-e-selecao-resumos.md`; a Arena implementou as três fatias
na branch `arena/db2acea9-contextflow` e registrou a validação técnica no estado
atual. Aceite humano pendente; F7/F8 não foram iniciadas.
Atualização de 17/12/2026: o proprietário pediu cinco correções pontuais na
Biblioteca e em Importações; a Arena escreveu a SPEC
`specs/f6-revisao-biblioteca-importacoes.md`, implementou as fatias na branch
`arena/db2acea9-contextflow` e registrou a validação técnica no estado atual.
Aceite humano pendente; F7/F8 não foram iniciadas.
Atualização de 18/12/2026: o proprietário pediu a regressão das opções de estilo
e cinco itens (filtro de situação, ordem das colunas, resultado de playlist/lote,
appearance progressiva e organização modular); a Arena escreveu a SPEC
`specs/f6-regressao-estilos-filtros-colunas-importacoes.md`, implementou as seis
fatias na branch `arena/031ac07a-contextflow` e registrou a validação técnica no
estado atual. A branch não foi enviada ao GitHub. Aceite humano pendente; F7/F8
não foram iniciadas.
Atualização de 18/12/2026 (ajustes da revisão F6): o proprietário pediu três
ajustes sobre a entrega da F6 — ordem das colunas no painel Visualização,
ordenação por título no cabeçalho "Vídeo" e filtro "Situação do resumo" no lugar
do filtro "Resumo". A Arena escreveu a SPEC
`specs/f6-ajustes-ordem-ordenacao-situacao.md`, implementou as quatro fatias na
branch `arena/031ac07a-contextflow` e registrou a validação técnica no estado
atual. A branch não foi enviada ao GitHub. Aceite humano pendente; F7/F8 não
foram iniciadas.
Atualização de 18/12/2026 (F7 do pedido): o proprietário pediu "Selecionar todos
os resultados", a remoção do subtítulo da Biblioteca, notificações persistentes
com sino logo após a busca e a organização modular. A Arena escreveu a SPEC
`specs/f7-selecao-resultados-notificacoes.md`, implementou as fatias na branch
`arena/031ac07a-contextflow` (enviada ao GitHub; sem PR), gravou o vídeo de
pré-homologação fora do Git e registrou a validação técnica no estado atual.
Aceite humano pendente. O rótulo F7 deste pedido é outra entrega: a "F7 — Leitura
avançada" do plano mestre e a F8 continuam não iniciadas; as menções anteriores
a "F7 não iniciada" referem-se a elas.

1. `docs/00-comece-aqui.md` → escopo → decisões → `docs/estado-atual.md`.
2. No repositório: conferir branch/HEAD e alterações locais; **não** sobrescrever
   alterações de terceiros.
3. Identificar última fase tecnicamente concluída, homologação pendente, bloqueios e
   próxima etapa autorizada.
4. Ler apenas as SPECs e o código relevantes; confirmar compatibilidade dos contratos.
5. Executar a fatia, testar (inclusive regressões), corrigir e documentar comprovação.
6. Registrar em `docs/estado-atual.md`: commit/branch, arquivos, resultados, pendências e
   próximo passo.

## Regras de documentação

- Proposta **não é** decisão; código existente **não prova** aprovação nem comportamento.
- Divergência entre código e documentação é **incidente a analisar**, não justificativa
  para adulterar a referência aprovada.
- Não editar escopo canônico sem aprovação do proprietário. Não redefinir arquitetura
  fundamental unilateralmente.
- **Homologação técnica e aceite humano nunca se confundem.**
- Credenciais e dados privados ficam fora do repositório e dos materiais entregues.

## Estrutura física do projeto

```
contextflow/              → projeto original (Python). Somente leitura.
contextflow2/             → repositório Git deste projeto
├── docs/                 → documentação canônica
└── platform/             → tudo do executável Node.js + TypeScript
Continuidade de Projeto/  → material operacional, FORA do Git (ao lado do repositório)
```

Na branch `arena/db2acea9-contextflow`, a pasta `Continuidade de Projeto/` fica
dentro da raiz do repositório. O `.gitignore` local mantém fora do Git logs,
capturas e bancos, e versiona apenas os textos de leitura; as evidências desta
entrega de 16/12/2026 estão em `Continuidade de Projeto/estilo-padrao-f6/` e as da
revisão de 17/12/2026 em `Continuidade de Projeto/revisao-biblioteca-f6/`; as da
entrega de 18/12/2026 em `Continuidade de Projeto/revisao-f6-2026-12-18/`. As da
entrega de 18/12/2026 (F7 do pedido) estão em
`Continuidade de Projeto/prehomologacao-f7-2026-12-18/`: MP4, índice de
capítulos, logs da validação e quadros da gravação, tudo ignorado pelo Git.
