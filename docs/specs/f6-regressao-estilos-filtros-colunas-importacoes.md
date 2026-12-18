# SPEC — Regressão dos estilos, filtros de resumo, ordem de colunas, resultado de playlist/lote e appearance progressiva

Data: 18/12/2026. Base: `be4f903` (`contextflow_node`, PR #3). Ramo de trabalho: `arena/031ac07a-contextflow`.

## 1. Escopo

**Dentro:** prioridade 0 (regressão das opções de estilo) e itens 1 a 5 do pedido. Validação obrigatória (item 6) e entrega (item 7) seguem `AGENTS.md`.

**Fora:** F7, F8, sincronização, arraste de cabeçalho, vídeo de pré-homologação (item 8, só após autorização).

**Regras de trabalho:** SPEC antes de mudar comportamento; uma fatia por commit; reaproveitar módulos existentes; sem segunda fila nem catálogo paralelo; nada de evidência dentro do Git; o projeto Python original é somente leitura.

## 2. Prioridade 0 — as opções de estilo desaparecem

### 2.1 Reprodução (Chromium real, fluxo normal, quatro pontos de entrada)

| Cenário | Biblioteca (seta) | Painel | Configurações | Adicionar link |
|---|---|---|---|---|
| A — motor e interface da mesma revisão | 9 opções, padrão marcado | 9 abas, 9 opções | 9 opções | 9 opções |
| B — interface atual, **processo de motor antigo** (`eb14dd9`) | 0 opções + erro | 0 abas + erro | "Estilos indisponíveis" | "Estilos indisponíveis" |
| C — `ia/config.json` que a leitura atual recusa | 0 opções + erro | 0 abas + erro | "Estilos indisponíveis", provedor vazio | "Estilos indisponíveis" |
| D — falha transitória do catálogo | erro + "Tentar de novo" | idem | idem | idem |

Causas, distintas e ambas reproduzidas:

1. **Versão.** A interface é lida do disco a cada requisição; o motor é o processo em memória. Motor iniciado antes de `dd762c8` (16/12) não devolve `estiloPadrao` em `GET /api/resumos/configuracao`. O mesmo ocorre com `npm start` e `dist/` antigo. A interface atual trata a ausência como falha e **descarta o catálogo inteiro**, embora `GET /api/resumos/estilos` responda com os nove estilos.
2. **Configuração salva que a leitura atual recusa.** `ConfiguracaoResumos.obter()` valida o arquivo salvo com as regras de hoje. Um arquivo aceito pela regra anterior a `1c7ccae` (`maxSaida ≤ contexto/3`) é recusado hoje (`contexto − maxSaida ≥ bytes(prompt) + 1024`). O `GET` devolve 422, `salvar()` chama `obter()` antes de gravar e também recusa: a tela fica sem catálogo, sem lista de provedores e sem como salvar.

Não é causa: o catálogo dos nove estilos, o comando personalizado, os resumos, as versões, o histórico e a versão fixada estão íntegros nos três cenários.

### 2.2 Contrato de leitura

`garantirEstilos()` passa a distinguir:

- **Catálogo indisponível** (`GET /api/resumos/estilos` falhou ou veio vazio): erro recuperável, mensagem compreensível e "Tentar de novo". Nada é gerado.
- **Preferência indisponível** (catálogo lido; `GET /api/resumos/configuracao` falhou, não trouxe `estiloPadrao`, ou o motor em execução é de contrato anterior): **as nove opções continuam visíveis**, nenhuma marcada como padrão, com aviso explicando o motivo e "Tentar de novo". A ação que depende do padrão global fica bloqueada até o usuário escolher explicitamente. Escolha pontual não altera o padrão global.

Proibido: perder as opções, gerar em outro estilo sem avisar, aproximar um estilo de outro, criar catálogo paralelo.

### 2.3 Versão da interface × versão do motor

O motor injeta no `index.html` servido `<meta name="contextflow-contrato" content="N">` (`N = CONTRATO_ESTILOS`, hoje 2). A interface compara com a própria constante:

- meta ausente ou diferente → **motor anterior a esta interface**: faixa visível no topo do aplicativo ("Reinicie o aplicativo para carregar motor e interface da mesma versão") e preferência tratada como indisponível.
- `GET /api/resumos/estilos` devolve `contratoEstilos` para a mesma conferência fora do carregamento inicial.

### 2.4 Motor

- `ConfiguracaoResumos.publica()` nunca falha por configuração salva inválida: devolve `configuracao: null`, `configuracaoInvalida: { motivo }` e `estiloPadrao` resolvido pela regra tolerante (`estiloPadraoSalvo`).
- `salvar()` completo não depende de `obter()`; `somenteEstilo` e `somentePrompt` devolvem 409 com mensagem clara quando o arquivo salvo é inválido.
- O serviço de resumos traduz uma configuração salva inválida em erro de domínio compreensível.

### 2.5 Invariantes

- A escolha pontual aparece na confirmação (`Estilo: …`) e é a mesma enviada em `/api/resumos/estimar` e `/api/resumos/gerar`.
- Depois de "Tentar de novo" com sucesso, as opções voltam com o padrão marcado e a ação principal volta a funcionar.
- Escolha pontual não muda `estiloPadrao`; só Configurações muda.

## 3. Item 1 — filtros de resumo

- **Disponibilidade** (já existe): Todos, Com resumo, Sem resumo.
- **Situação do resumo** (novo): múltipla, com as situações realmente exibidas na coluna — Pronto, Gerando, Falhou, Sem resumo.
- **Regra única:** `sqlSituacaoResumo` (SQLite) e seu espelho `rotuloSituacaoResumo` (memória) produzem o rótulo; filtro e ordenação usam a expressão; a lista passa a trazer `situacaoResumo` e o selo da grade **exibe esse valor** — a interface não define regra própria. Rótulos e ids vêm de `GET /api/biblioteca/situacoes-resumo`.
- **Classificação (comportamento atual, preservado):** tem versão pronta em algum estilo → **Pronto**, mesmo que outra geração esteja em andamento ou tenha falhado (o resumo disponível é mantido). Sem versão pronta: estado mais recente `processando` → **Gerando**; `erro` → **Falhou**; senão **Sem resumo**. Versão pendente, em processamento ou com falha nunca conta como resumo pronto.
- Filtros combinam entre si e com busca, canal, playlist, coleção e data; valem para todo o conjunto antes da paginação; atualizam contador, chips e "Limpar filtros"; preservam a seleção.

## 4. Item 2 — posição das colunas

- No painel **Visualização**: por coluna, visibilidade, alça de arraste e botões "mover para cima/baixo" (teclado e toque).
- A coluna de seleção fica fixa à esquerda; todas as demais são reordenáveis, inclusive Vídeo e Conteúdo do resumo.
- A ordem persiste na navegação, no recarregamento e ao reabrir o painel. Ocultar uma coluna preserva sua posição e sua largura.
- "Restaurar ordem padrão" restaura só a ordem.
- Continuam valendo: ordenação por todos os cabeçalhos, redimensionamento de largura, modos Ampliado/Compacto e virtualização. Sem arraste de cabeçalho.

## 5. Item 3 — resultado de playlist e lote

- **Classificação pelo resultado real** de cada item (`classificarTrabalho`): `na-fila`, `executando`, `adicionado`, `ja-existente`, `atualizado`, `sem-legenda`, `falhou`, `cancelado`. Vídeo já existente nunca é falha. Legenda ausente ou falha de legenda com vídeo gravado é `sem-legenda`, com o motivo, e oferece recuperação.
- **Contadores coerentes:** `total = naFila + executando + adicionados + jaExistentes + atualizados + semLegenda + falhos + cancelados`. O pai conclui quando não há falha real; `concluidos` passa a ser "itens com vídeo na Biblioteca".
- **Descoberta:** enquanto o pai não terminou de ler a playlist, mostra "Lendo playlist · N itens encontrados", sem percentual. Depois, total conhecido e progresso real (itens terminados ÷ total).
- **Resumo final** por categoria, com acesso aos detalhes e filtro por resultado.
- **Resumo automático** tem resultado próprio (na fila, em execução, pronto, falhou, ou o motivo de não ter sido gerado) e nunca transforma uma importação bem-sucedida em falha.
- Deduplicação e conteúdo pronto preservados; falha informa o motivo e oferece "Repetir" quando aplicável.

## 6. Item 4 — appearance progressiva

- Cada vídeo entra na Biblioteca assim que sua gravação termina, enquanto os demais continuam processando.
- Vídeo sem transcrição aparece com estado parcial e motivo compreensível.
- Filtros, ordenação, seleção e posição de leitura são preservados (recarga ancorada no primeiro item visível).
- Se o filtro atual esconde o novo vídeo, a interface avisa e oferece "Abrir na Biblioteca", sem limpar filtros.

## 7. Item 5 — organização modular

- **Ingestão:** descoberta e obtenção de conteúdo.
- **Trabalhos:** fila, estados, progresso, cancelamento, repetição.
- **Biblioteca:** consultas, vínculos e apresentação dos itens persistidos.
- **Interface de importação:** mensagens e acompanhamento.
- **Arquivo principal:** composição e coordenação.
- Sem segunda fila nem catálogo paralelo; apenas as extrações necessárias a este escopo.

## 8. Fatias

1. Prioridade 0 (motor + interface + testes).
2. Filtro de situação (motor + interface + testes).
3. Ordem de colunas (interface + testes).
4. Resultado de playlist/lote e appearance progressiva (motor + interface + testes).
5. Organização modular das partes tocadas.
6. Validação completa, documentação canônica, continuidade e relatório.

## 9. Critérios de aceite

- Prioridade 0: os seis blocos da prova em Playwright passam nos quatro pontos de entrada, com provedor controlado; os cenários B e C deixam de perder as opções.
- Itens 1 a 4: cenários de Playwright do item 6 do pedido passam em Chromium real, desktop e tela estreita, sem exceções de JavaScript.
- `npm run typecheck`, `npm test`, `npm run build`, `npm run verificar` e as suítes E2E afetadas passam; toda alteração de contrato atualiza o teste correspondente no mesmo commit.
- Cenários não executados e seus motivos vão no relatório; validação no meu ambiente não é a aceitação do usuário.
