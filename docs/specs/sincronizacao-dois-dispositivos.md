# SPEC para a Arena — Sincronização do ContextFlow entre duas máquinas

**Status:** proposta para implementação e aceite. Base inspecionada: `contextflow_node` em `9bd4bb1`, em 25/11/2026. Esta SPEC descreve comportamento futuro. Nenhuma biblioteca pessoal foi usada para implementar ou validar sincronização.

## 1. Resultado esperado

Cada máquina mantém a própria instalação e o próprio SQLite. O usuário associa as duas instalações à mesma biblioteca. Depois de reunir os acervos existentes, um vídeo importado em qualquer instalação aparece na outra junto dos metadados, transcrições e resumos disponíveis. Um resumo gerado depois chega como atualização independente. Cada instalação continua servindo a cópia local offline. Quando ambas voltam a ficar online, trocam o que falta sem perder versões ou criar duplicatas.

O piloto é para **um proprietário, uma biblioteca e dois dispositivos**, potencialmente em cidades ou redes diferentes. A conexão usa uma rede privada pela internet e um endpoint de sincronização separado. A consulta pode esperar por novidades para reduzir a latência. A meta de aceite proposta é **até 5 segundos para mudanças pequenas**, em rede privada saudável, com ambos os processos ligados e a sincronização ociosa antes da mudança. A transferência inicial e mídias grandes não fazem parte dessa meta. Importar conteúdo do YouTube e chamar um provedor remoto continuam dependendo dos respectivos serviços.

Escopo da primeira entrega:

- União inicial de metadados de vídeos, transcrições segmentadas e resumos prontos, com backups e relatório.
- Sincronização contínua nos dois sentidos para essa mesma seleção, com pausa, reconexão, falha comprensível e recuperação.
- Revisões coexistentes, seleção local do conteúdo exibido e preservação dos dados existentes.
- Pareamento manual seguro, controles locais e validação com dois processos isolados.

Fases futuras têm regras na seção 10. Coleções e vínculos já existentes são preservados em cada instalação. Fila de importação, auditorias de execução, credenciais, preferências, arquivos de mídia e caches não fazem parte do conteúdo replicado. Não alterar o escopo de chat ou RAG.

## 2. Base atual e pontos de integração

| Código atual | Consequência para o piloto |
|---|---|
| [banco.ts](../../platform/src/motor/src/persistencia/banco.ts) usa SQLite em WAL e identificação única por `videos.youtube_id`. | Cada dispositivo mantém seu arquivo e seu identificador interno. O ID do YouTube é a identidade compartilhada. O SQLite em WAL opera no mesmo host, conforme a [documentação do SQLite](https://sqlite.org/wal.html#concurrency). |
| `transcricoes` tem uma entrada por vídeo e idioma. Salvar segmentos reescreve a entrada corrente. | Guardar revisões separadamente. A transcrição corrente deve continuar disponível aos leitores e ao serviço de geração existentes. |
| [Migração F6](../../platform/src/motor/src/persistencia/migracao-f6-resumos.ts) usa uma chave formada por vídeo, provedor, modelo, versão do comando e revisão da transcrição. | Dois resultados distintos podem ter a mesma chave. A implementação precisa de identidade própria para cada versão e precisa manter o comportamento de reuso da geração local. |
| [Gravação da ingestão](../../platform/src/motor/src/persistencia/resultado-ingestao.ts), conclusão da fila em [aplicacao.ts](../../platform/src/motor/src/aplicacao.ts) e [serviço de resumos](../../platform/src/motor/src/modulos/resumos/servico.ts) têm fronteiras transacionais. | Registrar eventos na mesma transação que consolida o dado. Cobrir importação direta, pelo executor, reimportação e geração manual ou automática. Usar contratos do domínio no receptor, sem chamar as rotas de importação ou geração. |
| Configuração e credenciais de IA são locais. A interface HTTP normalmente escuta em loopback. | Separar o listener de sincronização da API existente. Vínculos, caminhos, provedores e tokens podem variar por máquina. |

Revisar todos os pontos que gravam conteúdo e todas as consultas dos repositórios de leitura antes de migrar. Preservar a compatibilidade das APIs atuais, a projeção de resumo na Biblioteca, o reuso da fila e a exibição de resultados anteriores enquanto uma geração nova está em andamento.

## 3. Identidade, conteúdo e decisões de conflito

### 3.1 Identidades e versões

- `bibliotecaId` identifica a biblioteca pareada. `dispositivoId` e `epoca` identificam a instalação e a sequência vigente do dispositivo. Não derivar identidade do nome do PC, do endereço ou do relógio. Uma nova instalação ou restauração atrás do último ponto confirmado usa nova época, conforme a seção 8.
- Cada evento pertence a uma origem e tem sequência estritamente crescente, atribuída na transação de gravação. A identidade do evento é a tupla biblioteca, dispositivo, época e sequência. Transportar a sequência como string decimal e comparar numericamente. IDs locais de vídeo, coleção, transcrição, resumo e trabalho não identificam estes objetos na outra máquina. Manter também um contador lógico por biblioteca. Ao aplicar evento recebido, atualizar o contador para o maior entre o local e o recebido. Ao criar evento, avançar o contador local em um. O contador serve para precedência entre versões. A sequência serve para paginação e retomada da própria origem.
- Vídeo é identificado pelo ID canônico do YouTube. Transcrição é uma revisão imutável identificada por um hash do ID do vídeo, idioma, origem e segmentos ordenados. Preservar espaços e timestamps originais. Usar campos nomeados, chaves ordenadas, arrays na ordem original, valores numéricos inteiros quando previstos no contrato, sem espaços estruturais, em UTF-8 com SHA-256. O hash exclui projeções, IDs internos, horários de recepção e o próprio campo de digest. Compartilhar o codificador entre produtor e consumidor e fixar vetores de exemplo na documentação de protocolo. Manter também o identificador de revisão legado para ligar resumos históricos.
- Cada resumo pronto recebe um identificador de versão estável e independente da configuração de geração. Preservar texto, data de criação, fonte conhecida, referência do comando, provedor e modelo. Manter separados **chave de reuso de uma solicitação local** e **identidade de versão de um texto salvo**. Versões legadas idênticas podem ser reunidas se texto, fonte e proveniência conhecida forem equivalentes. Se houver dúvida, preservar ambas. Nunca substituir texto de uma versão pelo de outra.
- Conteúdo e proveniência usam campos permitidos por tipo. Campos secretos ou particulares, como arquivos de configuração, URL de provedor, cabeçalhos, chaves de IA, cookies, caminhos locais e snapshots de execução, ficam no dispositivo. A referência do comando inclui versão ou identificador equivalente. O texto do comando particular só pode entrar em um escopo futuro com consentimento explícito.

### 3.2 Matriz de conflitos

| Situação | Regra do piloto |
|---|---|
| Mesmo vídeo importado nos dois lados | Uma linha em cada Biblioteca, ligada pelo ID do YouTube. Preservar os IDs internos que já existem. Remapear referências na importação e no recebimento. |
| Metadados divergentes | Preferir valores válidos a vazios, e metadados confirmados da origem a nomes provisórios. Entre candidatos equivalentes, aplicar ordem estável com versão lógica e identidade da origem como desempate, campo por campo. Preservar o candidato descartado no registro de divergências quando a diferença for relevante. Hora de parede serve para exibição. |
| Mesma transcrição idêntica | Uma revisão por identidade canônica, mesmo que recebida várias vezes. Preservar proveniência conhecida. |
| Transcrições diferentes em idiomas distintos | Manter todas. Usar a preferência local de idioma existente. |
| Transcrições diferentes no mesmo idioma | Manter as revisões em armazenamento versionado e exibir um aviso com opção de escolher. Em vídeo novo, usar preferência por transcrição pronta e origem manual antes de automática, com ordem estável entre equivalentes. Se já havia uma revisão em uso, preservá-la até escolha local. Uma importação sem legenda ou uma falha não rebaixa uma transcrição pronta. |
| Mesmo vídeo e mesma fonte, resumos com textos diferentes | Preservar cada versão no histórico, inclusive se provedor, modelo e comando coincidirem. Vincular ao conteúdo de origem. |
| Um resumo pronto e o outro ainda pendente, em erro ou cancelado | Replicar o pronto. O estado da execução incompleta pertence à fila local. Receber um resumo não inicia geração automática nem cria despesa. |
| Resumo antigo sem cópia da transcrição exata | Preservar o resumo e apresentar **Fonte histórica indisponível**. Não associá-lo a outra revisão por semelhança. Para dados novos, exigir dependência verificável antes de aplicar. |
| Resumo exibido e chega outra versão | Manter a versão selecionada localmente e sinalizar a novidade. Para vídeo que chega sem seleção prévia, escolher um resumo pronto por ordem estável. Preferência local pode divergir entre máquinas. O conjunto de versões deve convergir. |
| Exclusão concorrente ou remoção local | A propagação de exclusões fica para uma fase posterior. Enquanto pareado, inclusive pausado, bloquear remoções físicas de conteúdo sincronizado e operações em lote que o atingem, com mensagem clara. Se o escopo permitir ocultar localmente, implementar como preferência reversível; é opcional no piloto. Limpar histórico da fila continua independente. |
| Edição ou evento repetido, fora de ordem ou com conteúdo inesperado | Repetição equivalente é inofensiva. Sequência adiantada espera o intervalo que falta. Mesmo identificador com conteúdo divergente deixa a origem em erro de integridade e exige diagnóstico. Jamais resolver pelo último envio recebido. |

Para campos de metadados de mesma qualidade, ordenar pela tupla contador lógico, dispositivo, época e sequência, em ordem decrescente, com os identificadores comparados lexicalmente. Conteúdo vazio ou provisório não remove um valor confirmado. Para desempates sem escolha local, usar a mesma ordem onde houver evento de origem e a identidade da revisão como último critério. A Arena deve documentar como classifica a qualidade de cada campo e provar o mesmo resultado em ordens de chegada distintas e com relógios deslocados.

## 4. Gravação, armazenamento e protocolo

### 4.1 Banco e garantias

Adicionar migrações numeradas no fim da sequência atual. Usar armazenamento versionado para transcrições e resumos, projeções compatíveis para leitura e índices por vídeo, revisão, origem e sequência. As entidades do protocolo são:

| Entidade lógica | Responsabilidade |
|---|---|
| Pareamento local | Biblioteca, epoch, dispositivo parceiro, estado de ativação, configuração de rede e referência segura à credencial. |
| Registro de alterações locais | Eventos confirmados com identidade única e sequência de origem. A alteração de domínio e o evento são gravados juntos. |
| Controle de recepção | Última sequência contígua aplicada da outra máquina, digests já aplicados e, quando necessário, dados pendentes para resolver lacunas. |
| Conteúdo versionado | Metadados sincronizáveis, transcrição e resumo. Quando necessário, armazenar conteúdo canônico por hash, com referência de dependências no evento. |

O receptor deve aplicar conteúdo e avanço de cursor na **mesma transação**. Ao confirmar, os dados precisam estar disponíveis após reinício. Em falha de transação, preservar cursor e estado anterior. Uma operação recebida não vira um novo evento local. Gravações que só atualizam projeções não podem criar ciclos. A serialização compartilhada nunca usa caminhos ou entidades internas enviados pelo outro dispositivo.

Não compactar registros do protocolo automaticamente no piloto. Exibir erro de espaço em disco e preservar a fila; compactação só entra após especificar backups, confirmação do par e reativação de pares antigos.

### 4.2 Transporte privado e pareamento

- As máquinas precisam alcançar uma à outra por rede privada, por exemplo Tailscale. Uma conexão pode ser direta ou passar por um retransmissor de rede. Isso não fornece armazenamento de alterações enquanto os pares estão desligados. [Referência de conectividade](https://tailscale.com/docs/reference/connection-types).
- Manter o HTTP da interface em loopback. A API de sincronização escuta **só no endereço privado configurado**, em listener próprio. Recusar endereço curinga ou ativação sem configuração e credencial válidas. Em testes, permitir listener separado em loopback. O piloto admite HTTP protegido pelo túnel privado autenticado. Fora desse túnel, exigir HTTPS com identidade verificada antes de habilitar a comunicação. A exposição pública do listener fica fora do piloto.
- A interface de configurações é local e usa credenciais de pareamento com entropia adequada, revogáveis e protegidas em repouso. Associar a credencial à dupla de IDs, biblioteca e época. O pareamento confirma a identidade esperada em ambas as telas antes de iniciar o envio. Nunca registrar credenciais, tokens, conteúdo de resumos ou transcrições em logs de protocolo. Não embutir credenciais em URLs. Usar roteamento e allowlist para impedir acesso à API local comum pelo listener de sincronização.
- Apenas origens pareadas podem ler eventos e conteúdo autorizado da biblioteca. Validar biblioteca, versão, origem e sequência. Não seguir redirecionamentos ao consultar o par e não buscar endereços provenientes de eventos recebidos. Usar identificadores e hashes como dados, nunca como caminhos ou comandos.
- O pareamento aceita exclusivamente um par previamente autorizado. Troca manual de credenciais por canal privado, confirmação dos identificadores antes da ativação e revogação sem apagar conteúdo. Proteger as ações locais de pareamento de chamadas de outras origens do navegador. A API de status devolve somente dados de exibição, sem credencial.

### 4.3 Contrato de troca

Os nomes a seguir são propostos. A Arena pode ajustá-los se documentar o equivalente e mantiver as garantias:

| Operação | Contrato |
|---|---|
| `GET /sync/v1/identidade` | Verifica versão de protocolo, identidade do par, biblioteca e época. Respostas incompatíveis pausam o recebimento e a interface explica a atualização necessária. |
| `GET /sync/v1/alteracoes?apos=...` | Devolve eventos locais contíguos após o cursor, até o limite de itens e bytes, com indicação de continuidade. Sem novidade, pode aguardar por prazo limitado e retornar lista vazia. Cada lado chama a outra instalação; HTTP long polling segue a [descrição do RFC 6202](https://www.rfc-editor.org/rfc/rfc6202.html#section-2.1). |
| `GET /sync/v1/conteudo/:hash` | Serve somente conteúdo autorizado referenciado por eventos, quando o manifesto não couber no próprio evento. Usar transferência paginada ou em fluxo com limite e verificação de hash. O receptor só aplica revisão completa. |
| `POST /sync/v1/confirmacoes` | Registra até onde o receptor já aplicou dados duráveis. Repetir confirmação é inofensivo. Uma confirmação não autoriza apagar histórico na primeira versão. |

Evento mínimo: versão do protocolo, biblioteca, dispositivo de origem, época, sequência, operação, identidade semântica, digest e manifesto de dependências. Cada par escuta a sequência local do outro, sem repasse no piloto. O produtor inclui referências disponíveis a vídeo e fonte necessária também quando gerou conteúdo sobre um vídeo que originalmente veio do outro dispositivo.

Operações do piloto:

- **Vídeo disponível:** ID do YouTube e metadados permitidos. O receptor monta seu próprio registro e pode recalcular projeções locais.
- **Transcrição disponível:** ID do vídeo, revisão e referência aos segmentos completos. Uma indisponibilidade pode acompanhar o estado do vídeo quando não existe revisão pronta. Ela não apaga versões.
- **Resumo pronto:** ID de versão, ID do vídeo, identidade da fonte e referência ao texto, além da proveniência permitida. A exceção para fonte ausente só se aplica ao histórico legado.

Publicar pré-requisitos conhecidos antes dos eventos dependentes ou entregar suas referências junto do manifesto, de forma que o receptor possa verificá-los. Aplicar cada unidade de forma atômica. O receptor não trata payload recebido como entrada de comando, endereço de rede ou conteúdo ativo da interface.

Defaults propostos: até 100 eventos leves ou 512 KiB por resposta de alterações, até 25 segundos de espera por novidades, timeout maior que a espera no cliente e reconexão com atraso progressivo e variação aleatória. Definir limites explícitos para segmentos, conteúdo individual, quantidade de conexões e bytes por transferência. Se conteúdo legítimo exceder o limite pequeno da API, usar conteúdo separado em fluxo. Ao exceder o limite total, pausar com mensagem e manter o cursor antes do evento. Limite ou erro de dados não autoriza descartar eventos.

Respostas esperadas: sucesso com eventos ou vazio, autenticação recusada, versão ou época incompatível, origem desconhecida, limite excedido, dependência ausente ou corrupção detectada. A tela distingue perda de conexão temporária de bloqueio que exige intervenção. Escutar eventos locais após confirmação da transação, responder pedidos pendentes e retomar no cursor persistido. Timeout e queda de transporte mantêm dados e permitem nova tentativa. Um evento fora de ordem ou com dependência incompleta não autoriza saltar o cursor.

## 5. União inicial das duas bibliotecas

1. **Inventário somente leitura.** Identificar versão do aplicativo e do banco, quantidade de vídeos, transcrições, resumos, coleções e duplicidades potenciais. Conferir integridade e espaço disponível. Não incluir títulos ou textos do acervo em relatórios enviados para fora sem autorização.
2. **Backups consistentes.** Fazer snapshot SQLite com mecanismo apropriado, como o utilizado nas migrações, ou com o app encerrado conforme o procedimento de backup. Validar integridade e a abertura de uma cópia em diretório isolado. Identificar dispositivo, schema e data. Não copiar somente o arquivo de banco aberto em WAL.
3. **Prévia em cópias de trabalho.** Preservar os originais. Preparar cópias descartáveis para ambos os dispositivos, com o mesmo identificador de biblioteca, origens diferentes e credenciais próprias. Fazer união de conteúdo usando as regras da seção 3. Os vínculos e identificadores internos existentes devem sobreviver no respectivo dispositivo.
4. **Corte inicial.** A primeira ativação precisa de um ponto consistente. Para o piloto, bloquear alterações durante o corte das cópias, gerar eventos de base nas próprias origens e aplicar a união nos dois sentidos antes de liberar edição. Se houver novas gravações no acervo real durante a preparação, atualizar as cópias e repetir a validação antes de substituir o uso corrente. A Arena pode propor outro método, desde que prove que não há janela entre o inventário e a captura das mudanças.
5. **Revisão e ativação.** Exibir vídeos únicos, transcrições iguais ou divergentes, resumos preservados, fontes históricas ausentes e registros recusados. Sem divergências silenciosas. O aceite da união e a ativação nos acervos reais são decisões do proprietário após comparar o relatório. Primeiro demonstrar em cópias e manter separadas as evidências descartáveis.

O processo de prévia deve ser repetível. Reexecutar a união com as mesmas fontes não duplica entradas nem perde associações. Em caso de erro, o par não é ativado parcialmente como se estivesse sincronizado.

## 6. Interface e operação

Adicionar seção **Sincronização** em Configurações: pareamento, nome do outro dispositivo, status de conexão, última atualização confirmada, alterações pendentes, **Sincronizar agora**, **Pausar**, **Retomar** e **Desvincular**. Pausar conserva cursor e conteúdo. Desvincular revoga comunicação e conserva o acervo local. Reassociar o mesmo aparelho exige verificar a identidade e a continuidade, conforme a recuperação.

Estados legíveis: desativado, aguardando pareamento, conectando, enviando ou recebendo, atualizado, offline com pendências, pausado e bloqueado. Conteúdo recebido atualiza a Biblioteca e seus contadores, preserva seleção e rolagem sempre que o item continuar presente e não interrompe a leitura que estiver aberta. Um aviso discreto informa revisão ou resumo novo; seleção do texto exibido é ação explícita. Cada versão do histórico deve mostrar proveniência disponível e distinguir dados legados incompletos. Informar eventual espera sem prometer tempo real quando o par não está online.

## 7. Matriz de aceite e evidências

Executar no Windows com dois processos, portas, diretórios e bancos diferentes, IDs próprios e rede controlável. Usar duas máquinas reais ligadas pela rede privada para o aceite de conectividade fora de loopback. Usar dados descartáveis, YouTube/IA controlados e sem chaves reais. Coletar resultado, revisão, ambiente, limites e evidência para cada caso.

| Cenário | Resultado exigido |
|---|---|
| A contém vídeos ausentes em B e vice-versa | Ambos convergem para a união, com contagens documentadas e sem reimportar URLs. |
| Mesmo vídeo, IDs locais diferentes e coleção existente em A | Um vídeo em cada banco, vínculo local preservado, nenhuma FK órfã. |
| Mesmo comando e mesma transcrição, textos diferentes | As duas versões chegam às duas instalações. Receber a mesma operação novamente não cria outro resumo. |
| Fontes distintas no mesmo idioma, idiomas múltiplos e ausência de legenda | Revisões prontas e divergências preservadas, origem visível e nenhuma substituição por estado incompleto. |
| Resumo legado sem fonte disponível | Continua legível, indica a ausência e não aponta para uma revisão incorreta. |
| Receber enquanto outra versão está aberta | A leitura permanece e o histórico indica a versão nova. |
| A importa e B gera resumo | A ida e a volta funcionam. Contar chamadas e provar que a recepção não aciona YouTube ou geração de IA. |
| Desconexão, alterações nos dois lados e reconexão | Cópias locais utilizáveis, indicador de pendências e aplicação das duas direções sem perda. |
| Mensagens repetidas, lacunas, ordem invertida, timeout e reinício | Só avança após aplicação contígua e durável. Reenvios não duplicam. Se a aplicação caiu após salvar mas antes de confirmar, o replay é seguro. |
| Relógios diferentes e alterações concorrentes | Mesma informação compartilhada após reconciliar em ordens diferentes. Preferências locais independentes. |
| Perda de conexão durante conteúdo grande e hash inválido | Tentativa retomável ou reiniciada de forma idempotente. Nenhum pedaço é publicado como revisão completa. |
| Credencial inválida, outra biblioteca, origem desconhecida ou versão incompatível | Acesso recusado ou sincronização pausada, sem avançar cursors nem expor conteúdo ou segredos. |
| Falha de backup, disco cheio ou migração rejeitada | Instalação em estado recuperável. Nenhum overwrite dos originais. |
| Pausa, desvinculação, restauração antiga e novo pareamento | A pausa retoma do cursor; revogação bloqueia o acesso; uma época restaurada não reutiliza sequências antigas. |
| Regressão do ContextFlow local | Build, testes do motor e cenários da Biblioteca, importação, fila, resumos, leitura e coleção passam. A interface local opera com a sincronização desativada. |

No relatório final, separar aprovação por testes controlados do aceite em duas máquinas reais. Medir atraso após commit para eventos pequenos em LAN e pela rede privada, documentando quantidade, mediana, pior caso observado e tamanho do acervo. Registrar skips e as limitações que realmente ocorreram. Conferir integridade SQLite e referências no fim do ensaio.

## 8. Recuperação, reversão e operação segura

- **Reinício normal:** conservar identidade, sequência, cursor e eventos. Recuperar por leitura do banco e retomar consulta; não iniciar pelo relógio.
- **Backup anterior ao último evento confirmado, clonagem de banco ou perda do dispositivo:** não reutilizar identidade e época como se fossem a instalação vigente. Se o par tiver aplicado uma sequência maior do que a origem possui após a restauração, bloquear o pareamento. Pausar, revogar a época comprometida, preparar cópia nova, obter o acervo do par disponível e reconciliar dados exclusivos de backups. Antes de produzir eventos novamente, recuperar a precedência das versões existentes e elevar o contador lógico ao maior valor conhecido. Só criar nova época e reativar depois de prévia e aceite. Em caso de divergência de digest, bloquear e diagnosticar.
- **Reversão:** desativar sincronização preserva conteúdo local. Voltar a uma versão do software incompatível exige backup e procedimento explícito. Proibir downgrade que descarte revisões. Restaurar um snapshot anterior pode perder conteúdo posterior; antes disso, exportar conteúdo exclusivo e conferir o roteiro de recuperação.
- **Observabilidade:** registrar IDs de processo de sincronização, tipos de evento, tempos, bytes, contadores e categoria de erro. Segredos e conteúdo pessoal ficam fora das evidências. Documentar pareamento, pausa, revogação, recuperação, limitações e como reproduzir os testes.

## 9. Entrega pedida à Arena

1. **S1 — Preservação e união.** Entregar análise das gravações existentes, migração e projeções compatíveis, simulação da união, relatório e prova de restauração com dados descartáveis.
2. **S2 — Sincronização e interface.** Entregar contrato versionado, listener restrito, eventos transacionais, aplicação idempotente, pareamento local e estados da interface. Cobrir ida, volta, falhas e segurança dos endpoints.
3. **S3 — Validação e operação.** Entregar teste E2E com dois processos, roteiro para duas instalações reais, resultados medidos e passo de recuperação. Somente após prova em cópias e aceite do proprietário planejar o uso dos acervos reais.

A Arena deve indicar decisões que mudem garantias desta SPEC antes de expandir o escopo. Relatório final com commits, comandos executados, resultados, falhas, limitações e procedimentos de adoção. Entregar em branch própria para revisão.

## 10. Variantes e evolução

| Variante | O que muda e quando considerar |
|---|---|
| Par offline por muito tempo | A origem conserva os eventos até reencontro. Se as máquinas nunca estiverem online juntas, o piloto não entrega mudanças entre elas. |
| Servidor para guardar alterações | Adicionar serviço autenticado que armazena e entrega os mesmos envelopes versionados. Conserva a biblioteca local e permite entregas sem simultaneidade. Definir retenção, backup, quota e confiança no operador; se ele não puder ler o conteúdo, projetar criptografia do conteúdo e gestão de chaves antes de operar. |
| Terceiro dispositivo ou muitos pares na mesma biblioteca | Exige associação e revogação de membros, progresso por origem em cada par e propagação limitada entre vizinhos ou pelo servidor. Deduplicar eventos por identidade e planejar retenção, ressincronização e limites. Não presumir que a fase de duas máquinas suporta milhares de dispositivos. |
| Muitas bibliotecas independentes | Isolar dados, credenciais e consultas por biblioteca. Cada grupo pode continuar pequeno. Exige autorização própria para administração e compartilhamento. |
| Coleções, exclusões e preferências compartilhadas | Projetar identidades globais, remoções registradas com versão e regras para concorrência e reativação. Excluir não deve ressuscitar por replay antigo. Backup, desfazer e confirmação de escopo fazem parte do aceite. Preferência de resumo compartilhada requer controle próprio de conflitos. |
| Sincronização de mídia, caches ou arquivos grandes | Manter transporte de arquivos separado do fluxo de registros, com quotas e controle de integridade. O caso atual sincroniza o registro do vídeo, transcrição e resumos. |

A ideia de troca entre pares tem semelhança com a distribuição de arquivos descrita pelo [BitTorrent](https://www.bittorrent.org/beps/bep_0003.html). No piloto, a API do ContextFlow é responsável por identidade, versões, autorização e convergência dos registros.
