# SPEC — Estilo padrão e escolha de resumo na geração

Aprovada pelo proprietário em 16/12/2026. Base funcional `contextflow_node` em `4c1d302`. Implementação delegada à Arena. Esta SPEC substitui a regra de geração em Personalizado fixo descrita em [Estilos e leitura integral](f6-presets-e-rolagem-resumos.md) para as interfaces atualizadas. O [fluxo de resumo após importação](f6-resumo-apos-importacao.md) continua sendo a base para fila e acompanhamento.

**Estado (16/12/2026)** — implementada em três fatias na branch `arena/db2acea9-contextflow` (`dd762c8`, `5ad6e4f`, `c4425de`), sobre `eb14dd9`. Validação técnica registrada em `docs/estado-atual.md`; aceite do proprietário pendente.

## Comportamento

| Tela | Controle | Resultado |
|---|---|---|
| Configurações | Seletor **Estilo padrão de resumo** | Exibe o catálogo existente e salva a escolha no motor. Personalizado é o padrão inicial, inclusive em instalações existentes. Seu comando continua editável e só se aplica a esse estilo. |
| Adicionar link | Checkbox **Gerar resumo com IA ao importar** e seletor **Estilo do resumo** abaixo | Ao marcar, mostra o padrão atual e permite substituir a escolha para o envio. Disponível para vídeo, playlist e formulário recolhível de vários vídeos. A lista e a playlist aplicam um estilo único a todos os itens elegíveis. Exibir o aviso de cobrança antes do envio. Desmarcado, a importação segue apenas com ingestão. |
| Biblioteca | Botão dividido **Gerar resumos** e seta | A ação principal abre a confirmação existente com o padrão escolhido. A seta abre o catálogo, identifica o padrão e, ao selecionar um estilo, abre a mesma confirmação com a escolha pontual. Aplica a toda a seleção, inclusive itens fora do filtro, conforme o comportamento da grade. |
| Painel do vídeo | Botão dividido **Gerar resumo** e seta | Mesmo comportamento da Biblioteca para um vídeo. Na aba vazia, **Gerar resumo em [estilo]** abre a confirmação com o estilo daquela aba. Gerar outra versão permanece uma ação explícita. A aba exibida inicialmente continua acompanhando a versão da grade quando disponível. |

O catálogo vem de `GET /api/resumos/estilos`. Exibir Personalizado, Parágrafo, Tópicos, Executivo, Acadêmico, Estudo, Plano de Ação, TL;DR / Social e ELI5 (Simples), com os rótulos do catálogo vigente. Parágrafo corresponde a texto corrido. Em importação, abrir o formulário com geração desmarcada e carregar o padrão vigente quando habilitada. Seleções pontuais valem para aquele envio ou confirmação. Só Configurações altera o padrão global.

Na confirmação manual, mostrar estilo, quantidade selecionada, elegibilidade, reaproveitamentos e estimativa conforme o fluxo atual. Escolher o estilo pode calcular a estimativa local. Apenas a confirmação válida pode iniciar a geração. Cancelar encerra a ação. Durante o envio, impedir cliques duplicados. Controles operáveis por teclado, com nomes acessíveis para as duas partes do botão, foco visível, Escape para dispensar o menu e retorno de foco à seta. Em janela estreita o menu e os seletores devem caber na área visível.

## Contratos e fila

- Persistir a preferência global como ID estável de estilo nas configurações locais existentes. Validar IDs contra o catálogo no motor. Ausência em configurações antigas ou valor salvo que deixou de existir resolve para Personalizado. Payload com ID explícito inválido é recusado antes de enfileirar, com mensagem compreensível. Clientes antigos que omitem estilo mantêm Personalizado nos contratos legados. A interface atual carrega a preferência e envia o ID efetivo de forma explícita. Se o catálogo ou a preferência falhar ao carregar, mostrar erro recuperável e impedir a ação dependente até nova leitura.
- Reutilizar o fluxo em `resumos.js`, o catálogo em `resumos/estilos.ts` e os contratos existentes de estimativa e confirmação com estilo. O estilo exibido, estimado e enviado precisa ser o mesmo. Mudança relevante que invalide a estimativa exige recalcular e confirmar novamente. Outro estilo conta como geração distinta. Reaproveitar versões equivalentes do mesmo estilo conforme a identidade vigente. Preservar histórico, resultados prontos e versão fixada na Biblioteca.
- A importação individual já captura `resumoAutomatico` no serviço de trabalhos e chama `enfileirarAoImportar` após a transcrição. `adicionar-link.js` hoje envia a opção apenas para vídeo. Estender o fluxo para seleção de estilo e propagação pelo trabalho pai aos itens de playlist e lote. Usar a confirmação de envio com checkbox e aviso de cobrança para autorizar essa geração posterior. Se as opções de IA exigidas estiverem inválidas, informar o problema antes de aceitar a importação com resumo, permitindo desmarcar e importar normalmente.
- Capturar o estilo e as instruções efetivas no momento do aceite da importação, seguindo o mecanismo existente de snapshot. O mesmo aceite cobre os itens descobertos posteriormente. Uma alteração de preferência ou comando enquanto o pai aguarda execução vale para novos envios e não altera os itens já aceitos. Quando houver transcrição elegível, gerar a partir da fonte resolvida naquele item. Item sem transcrição, falho ou cancelado antes de enfileirar resumo apresenta o estado ou motivo correspondente. A falha do resumo fica visível na fila e preserva a importação já concluída.
- Garantir deduplicação nas repetições do envio e na retomada do pai. Reaproveitar a identidade por vídeo, estilo e fonte, preservando a semântica da chave de requisição. Repetir uma operação com a mesma chave e o mesmo conteúdo não cria trabalho adicional. Reutilização da chave com escopo diferente segue a validação de conflito vigente. Preservar coleção de destino, limpeza dos links colados e acompanhamento após F5. Manter compatibilidade com trabalhos já persistidos, que usam as escolhas gravadas ou Personalizado quando legados.

## Validação obrigatória em Playwright

Executar em Chromium real via Playwright com aplicação e SQLite descartáveis, provedor HTTP controlado e ingestão simulada. Conferir tanto a interface quanto os trabalhos e as instruções efetivamente recebidas pelo provedor. Usar os scripts e fixtures de `platform/testes/e2e/`, em especial `estilos-resumo.mjs`, como referência.

| Cenário | Evidência esperada |
|---|---|
| Configuração inicial e persistência | Uma instalação sem preferência usa Personalizado. Salvar Tópicos, recarregar e reiniciar o motor conserva a escolha. |
| Biblioteca, ação principal e seta | Com vários vídeos selecionados, a ação principal confirma Tópicos. Pela seta, escolher Executivo mostra o estilo e a contagem corretos. Cancelar deixa a fila e o provedor intactos. Confirmar gera Executivo e a preferência segue Tópicos. |
| Painel e atalhos das abas | A ação principal usa o padrão; a seta e a ação da aba usam o estilo explícito. Navegar pelas abas, copiar e abrir histórico deixa a contagem de chamadas intacta. |
| Importação individual | Checkbox desmarcado importa sem gerar. Marcado mostra o padrão e aceita override. O provedor só recebe o pedido após a transcrição e recebe as instruções do estilo aceito. |
| Playlist e lote do formulário recolhível | Escolher um estilo por envio. Verificar itens elegíveis, item sem legenda, item falho, destino de coleção e retomada após F5. Mudar o padrão após aceitar o pai e antes de processar os itens conserva o estilo aceito. Repetir o envio com a mesma chave não duplica chamadas. |
| Versões e reuso | Gerar dois estilos para o mesmo vídeo mantém ambos no painel e no histórico. Uma versão fixada continua aparecendo na grade. Pedido equivalente reutiliza o resultado e **Gerar outra versão** passa pela confirmação. |
| Falha e recuperação | Preferência indisponível, ID inválido, recusa da estimativa e erro do provedor mostram feedback adequado. Confirmar novamente somente com estimativa válida e preservar versões anteriores. |
| Acessibilidade e regressão | Operar seleção, menu e confirmação pelo teclado. Verificar janela estreita e leitura com rolagem no modo Ampliado. |

Complementar com `npm run typecheck`, `npm test`, `npm run build` e as suítes existentes `npm run test:e2e:estilos`, `npm run test:e2e:resumos` e `npm run test:e2e:leitura`, a partir de `platform/`. Entregar o comando reproduzível dos novos cenários Playwright, resultados, falhas, skips, limitações e evidências fora do Git. Registrar a base e o estado da entrega na continuidade. O aceite visual do proprietário é posterior à validação técnica.

Escopo desta entrega limitado à preferência e escolha de estilo nos fluxos acima. Sincronização, edição de presets e novos provedores têm escopo próprio.
