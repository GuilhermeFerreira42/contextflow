# Protocolo de Continuidade de Projeto (ContextFlow)

> Documento operacional para **qualquer agente ou sessão** que trabalhe neste projeto.
> Consolida três práticas de trabalho — *Investigar → Especificar → Entregar*,
> *Execução autônoma por fatias* e *Memória de projeto* — aplicadas a este repositório.
> Nome amigável: **Continuidade de Projeto**.

---

## 1. Ao abrir uma sessão (obrigatório, nesta ordem)

1. Ler `docs/00-comece-aqui.md` → `docs/01-escopo-canonico.md` → `docs/estado-atual.md`.
2. Conferir o estado real: `git status --short --branch` (dentro de `contextflow2/`),
   `git log --oneline -5`, e se `platform/` sofreu alterações locais.
3. Se código e documentação divergirem, **investigar antes de agir** e corrigir o registro
   com os fatos confirmados. Preservar alterações locais do usuário.
4. Identificar: última fatia concluída, homologação pendente, bloqueios, próxima ação
   autorizada.
5. Ler **apenas** a SPEC e os arquivos de código relevantes para a fatia.

## 2. Regras permanentes

| # | Regra |
|---|---|
| 1 | **Autorização escalonada.** Discussão ≠ leitura ≠ SPEC ≠ implementação ≠ publicação. Implementar exige pedido explícito para aquele escopo. |
| 2 | **O original é sagrado.** A pasta `contextflow/` (Python) nunca é alterada, movida ou deletada. É referência. |
| 3 | **Nada de segredo no Git.** Chaves, tokens, bancos pessoais, cookies e `config/credentials.json` do original nunca são copiados. |
| 4 | **Fato ≠ hipótese ≠ proposta ≠ decisão.** Classificar cada afirmação; relatório antigo não é prova de execução atual. |
| 5 | **Fonte única de verdade por dado.** Não criar mecanismo paralelo, cache duplicado ou segundo catálogo. |
| 6 | **Sem shell injection.** yt-dlp sempre via `spawn` com array de argumentos e `shell: false`. |
| 7 | **Não declarar pronto sem evidência.** Teste verde isolado ou tela bonita não são entrega. |
| 8 | **Parar só a parte bloqueada.** Decisão de produto/segurança/arquitetura não resolvida ⇒ pergunta objetiva com recomendação, não improviso. |
| 9 | **Memória do agente ≠ funcionalidade do produto.** Anotações de continuidade não viram requisito. |
| 10 | **Pesquisa tem gate.** Investigar até a decisão ficar possível; não até esgotar a bibliografia. |

## 3. Ciclo de uma fatia

```
SPEC mínima  →  implementação  →  teste real  →  correção  →  commit  →  estado atualizado
```

**SPEC mínima** (em `docs/specs/f<N>-<nome>.md`) contém, proporcionalmente ao trabalho:

- objetivo, motivação, escopo e **exclusões**;
- estado atual validado e o que será reutilizado;
- fluxos, entradas/saídas, estados e transições, **dono de cada dado**;
- erros, limites, concorrência, cancelamento, persistência quando pertinente;
- compatibilidade, migração e **rollback** se tocar dados;
- matriz de aceite: **cenário → ação → resultado observável → teste/evidência**;
- riscos e decisões pendentes.

**Teste real** (não simulado):

1. Reproduzir pelo fluxo normal; para UI web, **navegador real**. O projeto usa
   CDP direto (`testes/e2e/executar.mjs`) e Playwright para as suítes por tema
   (`testes/e2e/refinamentos-ui.mjs`, `resumos-f6.mjs`, `estilos-resumo.mjs`,
   `leitura-grade.mjs`, `estilo-padrao-selecao.mjs`, `revisao-biblioteca.mjs` e
   outras). Distinguir
   navegador real de provedor externo: um servidor HTTP controlado não homologa
   modelo/conta real de IA.
2. Provar efeito colateral: arquivo em disco, persistência após reabrir, resposta HTTP.
3. Testar o caminho de falha correspondente (rede cai, sem legenda, chave inválida).
4. Registrar por cenário: `aprovado / falhou / ignorado / não executado`.

**Commit próprio**, com escopo conferido e mensagem que diz o que foi validado.

## 4. Ao encerrar uma sessão (handoff)

Atualizar `docs/estado-atual.md` com:

- **Onde estamos:** objetivo, fatia, gate, branch e HEAD.
- **O que foi verificado:** achados + caminho das evidências, separando fato de hipótese.
- **O que foi decidido:** decisão, motivo, consequência.
- **O que mudou:** arquivos e commits.
- **O que falta:** bloqueios e aceite pendente.
- **Próxima ação autorizada:** primeira ação executável e seu limite.

Evidência volumosa (capturas, logs, saídas brutas) vai para
`Continuidade de Projeto/` e é **referenciada** no estado por nome,
o que demonstra, revisão e como encontrar — nunca embutida no Git.

## 5. Estrutura de pastas (invariante)

```
contextflow/        → projeto original Python — SOMENTE LEITURA
contextflow2/       → repositório Git (docs/ + platform/)
Continuidade de Projeto/ → operacional, FORA do Git, irmã de contextflow2
```

Nada de código em `docs/`. Nada de documentação canônica em `platform/`.
Novo arquivo de configuração/build/teste do executável vai em `platform/`.

Localização conferida no Windows em 21/11/2026: repositório em
`Desktop/projeto/contextflow2`, continuidade em `Desktop/projeto/Continuidade de Projeto`.
O original Python permanece em `Desktop/contextflow`, somente leitura; não está
fisicamente ao lado do novo repositório após a reorganização do proprietário.

Na branch `arena/db2acea9-contextflow`, a pasta `Continuidade de Projeto/` fica
dentro da raiz do repositório. O `.gitignore` local mantém fora do Git logs,
capturas e bancos, e versiona apenas os textos de leitura; as evidências da
entrega de 16/12/2026 estão em `Continuidade de Projeto/estilo-padrao-f6/` e as da
revisão de 17/12/2026 em `Continuidade de Projeto/revisao-biblioteca-f6/`.

## 6. Antipadrões proibidos

- Pesquisa infinita; documentação maior que o problema.
- Inventar fatos, testes, homologação, licenças ou funcionalidades.
- Confundir aprovação de proposta com autorização de implementação.
- Esconder erro com texto de interface, fallback silencioso ou mock.
- Mostrar controle funcional sem backend real.
- Reabrir decisão fechada sem evidência nova.
- Declarar "100% pronto" sem matriz de aceite executada e aceite humano.
