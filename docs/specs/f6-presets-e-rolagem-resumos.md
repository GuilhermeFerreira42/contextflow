# SPEC — Estilos de resumo e leitura integral na Biblioteca

**Status** — proposta preparada para revisão e implementação pela Arena. Base conferida em `contextflow_node` no commit `de05094`. Referência de produto: HTML do Sumarizador fornecido pelo proprietário e capturas do painel e da Biblioteca. O ContextFlow usa a fila, os provedores e o renderizador de Markdown existentes.

**Atualização (16/12/2026)** — implementada em três fatias na branch `arena/db2acea9-contextflow` (até `4c1d302`). A regra de geração em Personalizado fixo para o lote manual e para a geração automática ao importar foi substituída por [Estilo padrão e escolha de resumo na geração](f6-estilo-padrao-e-selecao-resumos.md), e o rótulo da ação da aba vazia passou a ser "Gerar resumo em [estilo]".

## 1. Escopo

- Adicionar abas de estilo no topo da área de resumo do painel do vídeo.
- Manter o comando atual como uma opção própria, com seus resumos anteriores.
- Permitir ler o resumo completo com a roda do mouse dentro da célula **Conteúdo do resumo**, na tela principal da Biblioteca.
- Registrar estilo e versão de forma que a sincronização futura possa distinguir as duas coisas. A implementação de sincronização, suas regras de eleição de versões e o transporte de dados ficam em [SPEC própria](sincronizacao-dois-dispositivos.md).

Comprimento, seletor de idioma, controles de divisão em blocos, editor de presets e nova integração Gemini ficam fora desta entrega. Manter a configuração de IA, a confirmação de custo e a fila atuais. Não copiar a página do Sumarizador, suas dependências ou suas chamadas a serviços externos.

## 2. Estilos e comportamento do painel

| Identidade sugerida | Aba | Resultado esperado |
|---|---|---|
| `custom` | Personalizado | Usa o comando já salvo em Configurações e preserva seu comportamento. |
| `paragraph` | Parágrafo | Texto corrido com parágrafos encadeados. **Texto corrido** é o mesmo estilo. |
| `bullets` | Tópicos | Lista hierárquica de pontos principais, com marcadores Markdown. |
| `executive` | Executivo | Visão geral, pontos-chave e decisões, impactos e recomendações. |
| `academic` | Acadêmico | Contexto e objetivo, argumentos ou metodologia, conclusões e contribuições. |
| `study` | Estudo | Conceitos com definições, fatos importantes e perguntas de revisão com respostas. |
| `action` | Plano de Ação | Metas, tarefas em checklist e pontos de atenção. Só explicitar compromissos que constam na fonte. |
| `tldr` | TL;DR / Social | Síntese inicial de até três frases, três destaques e três hashtags. |
| `eli5` | ELI5 (Simples) | Explicação em linguagem simples, com analogias cotidianas quando úteis. |

- Abrir o painel na aba correspondente ao resumo mostrado na grade. Quando não houver resumo, abrir em **Personalizado**. Mostrar as nove opções em grupo de abas operável por teclado e legível em janela estreita. Manter as abas acessíveis enquanto o corpo do resumo rola.
- Aba pronta apresenta a versão mais recente que estiver pronta daquele estilo. **Histórico** permite abrir versões anteriores, com data, modelo e indicação de fonte desatualizada. Cada aba trata seus estados de carregamento, vazia, na fila, em execução e falha. Uma geração pendente ou com erro nunca limpa o texto anterior.
- **Gerar neste estilo** abre a estimativa existente, com estilo e vídeo explícitos. Só enfileirar após confirmação. Trocar de aba, abrir histórico, copiar e escolher a versão da grade são ações de leitura ou seleção. Nenhuma chama o provedor de IA.
- **Copiar resumo** copia o texto completo da versão aberta na aba. **Exibir na Biblioteca** fixa aquela versão para o vídeo. A seleção é local e persiste após recarga. Sem seleção explícita, preservar o comportamento de exibição anterior e usar a primeira versão pronta para um vídeo que ainda esteja sem resumo. Uma geração em outra aba nunca substitui silenciosamente uma versão fixada.
- O comando de Configurações permanece editável e ativo em **Personalizado**. O lote manual e a geração automática ao importar mantêm esse estilo como padrão. Fornecer um texto de instrução próprio para cada estilo predefinido, com revisão identificável. Usar a transcrição como fonte e conservar as orientações comuns do motor sobre idioma, limites e não inventar fatos. Não anexar ao preset uma instrução de formato concorrente do comando Personalizado.

## 3. Persistência, compatibilidade e fila

A chave atual do resumo combina vídeo, provedor, modelo, assinatura do comando e revisão da transcrição. Uma aba é um **estilo estável**. Uma geração concluída é uma **versão distinta**. Esses conceitos devem permanecer separados.

- Cada versão guarda ID estável, estilo, revisão das instruções, texto, revisão da transcrição, modelo, provedor e data. O conteúdo salvo é imutável. Registrar seleção da grade por ID da versão associada ao próprio vídeo. Validar vínculos antes de aceitar uma seleção.
- Usar migração versionada com backup. Associar registros anteriores a **Personalizado**, sem inferir estilo pelo corpo. Preservar textos, status, proveniência disponível, histórico e a versão que a Biblioteca apresentava no momento da migração. Se não houver versão pronta, manter a ausência. Não associar dados de um vídeo a outro por títulos coincidentes.
- Tornar o estilo parte da estimativa, da identidade de reuso e do snapshot do trabalho, com a revisão do preset e da transcrição. Se o estilo, comando ou fonte relevante mudar entre estimar e confirmar, exigir nova estimativa conforme o contrato atual. O corpo das instruções aceitas permanece fixo durante o trabalho.
- Reutilizar o resultado existente para uma solicitação comum equivalente. Se houver ação explícita para gerar outra versão do mesmo estilo, ela passa por nova estimativa e usa uma identidade nova. A mesma chave de requisição não cria dois trabalhos. Repetir trabalho que falhou retoma aquele trabalho conforme a fila e não descarta resultados prontos.
- Estender as rotas atuais de estimação, geração e histórico de forma compatível. Ausência de estilo no cliente antigo equivale a **Personalizado**. Manter atualizados os indicadores de resumo e a leitura existente. A grade e o painel devem resolver a mesma versão quando o usuário abrir o resumo que está na grade.
- Validar a migração com cópias descartáveis. Testar falha transacional e restauração. Versão antiga do aplicativo só deve ser usada sobre backup compatível. Nenhum downgrade pode descartar silenciosamente versões novas.

## 4. Leitura integral na grade

A grade atual mantém alturas previsíveis para a virtualização. O código da Biblioteca já usa a rota de leitura do resumo e limita sua apresentação com o corte visual da célula. O painel permanece como opção de leitura ampla.

- No modo **Ampliado**, tornar a célula **Conteúdo do resumo** uma região de rolagem vertical para a versão exibida. Remover o corte de linhas nessa região quando o conteúdo integral estiver disponível. Manter a altura da linha e o dimensionamento da tabela. No modo **Compacto**, conservar a prévia e oferecer acesso ao painel.
- Com o ponteiro sobre o texto, roda e touchpad percorrem a célula enquanto houver conteúdo na direção pedida. No começo ou no fim, continuar a rolagem da Biblioteca. Fora da célula, a Biblioteca recebe a rolagem normalmente. Preferir rolagem nativa, sem cancelar eventos globalmente. Disponibilizar foco e navegação por teclado quando houver conteúdo para rolar.
- Permitir selecionar texto e abrir **Ver resumo completo**. Em caso de falha na leitura, mostrar erro recuperável ou oferecer o painel. Se uma rota devolver prévia truncada, usar a rota integral ou indicar que ainda está carregando. Uma reticência de prévia não pode parecer o fim do texto.
- Limitar requisições e renderização às linhas pertinentes da janela virtual. Reutilizar cache por vídeo e versão. Restaurar a posição interna para a mesma versão quando a linha sair e voltar à janela durante a navegação. Para outra versão, começar no topo. Um nó reciclado nunca herda o texto ou a rolagem do vídeo anterior. Respostas atrasadas não sobrescrevem a aba ou a linha atual.
- Usar o renderizador de Markdown seguro existente, sem HTML ativo vindo do provedor. Conservar o desempenho da grade e os fluxos de seleção, busca, filtros e navegação.

## 5. Aceite para a Arena

| Caso | Resultado esperado |
|---|---|
| Acervo existente e comando personalizado salvo | Após a migração, o comando, o histórico e a versão exibida continuam disponíveis. |
| Oito presets e Parágrafo | O snapshot usa as instruções do estilo confirmado e existe uma só aba para Parágrafo e texto corrido. |
| Trocar aba ou abrir histórico | Mostra somente a versão solicitada, sem enfileirar geração. |
| Estimar, confirmar, repetir requisição | A confirmação usa a identidade do estilo e da fonte; duas confirmações idênticas não duplicam a execução. |
| Dois estilos no mesmo vídeo | Ambos aparecem em suas abas e podem ser escolhidos separadamente para a grade. |
| Duas versões do mesmo estilo | Ambas seguem no histórico; falha ou chegada de outra versão não substitui a versão fixada. |
| F5 e reabertura | A grade e o painel abrem a versão escolhida e preservam os conteúdos antigos. |
| Resumo longo no modo Ampliado | A roda alcança o último parágrafo sem abrir o painel ou alterar a altura da linha. Fora da célula e ao chegar aos limites, a Biblioteca volta a rolar. |
| Linha virtualizada sai e volta | Preserva posição para a mesma versão sem transferir rolagem para outro vídeo. |
| Compacto, teclado e janela estreita | Prévia e painel continuam disponíveis; abas, texto e ações são operáveis. |

**Ordem de entrega proposta:** primeiro identidade, migração e geração por estilo. Depois abas, seleção e histórico. Por fim, leitura integral na grade e regressão em navegador real. Usar base descartável, provedor controlado e um resumo longo com trecho final reconhecível. Relatar testes executados, limitações e evidência visual. A aceitação do comportamento na Biblioteca é separada do sucesso técnico dos testes.
