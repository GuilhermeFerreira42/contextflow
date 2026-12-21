# ContextFlow — entrada para agentes

Este arquivo é o roteiro de retomada. As instruções atuais do proprietário
têm precedência sobre notas históricas.

## Antes de trabalhar

1. Leia [Comece aqui](docs/00-comece-aqui.md), o [escopo canônico](docs/01-escopo-canonico.md)
   e o [estado atual](docs/estado-atual.md), nessa ordem. Use a primeira seção
   vigente do estado como referência de retomada.
2. Leia o [protocolo de continuidade](docs/07-protocolo-continuidade.md), o
   [plano mestre](docs/04-plano-mestre.md), os [critérios de aceite](docs/05-criterios-de-aceite.md),
   a [arquitetura e contratos](docs/03-arquitetura-e-contratos.md) e a
   [arquitetura da interface](docs/06b-arquitetura-da-interface.md).
3. Leia a SPEC da tarefa em [docs/specs/](docs/specs/). Uma proposta escrita
   representa um plano até que a implementação seja autorizada e validada.
4. Leia a [memória do projeto](Continuidade%20de%20Projeto/README.md) e as
   [notas de continuidade](Continuidade%20de%20Projeto/Continuidade%20de%20Projeto/LEIA-ME.md).
   Consulte os registros históricos pertinentes à tarefa e identifique as
   evidências disponíveis. Registre quando um artefato citado estiver ausente.
5. Leia os procedimentos de [investigação e entrega](Continuidade%20de%20Projeto/SKILL-investigar-especificar-entregar.md),
   [execução por fatias](Continuidade%20de%20Projeto/SKILL-execucao-autonoma-por-fatias.md)
   e [memória de projeto](Continuidade%20de%20Projeto/SKILL-memoria-de-projeto.md).
   Use também as skills do ambiente que se aplicarem à tarefa.
6. Para pré-homologação gravada, leia a
   [skill de vídeo com Playwright](Continuidade%20de%20Projeto/SKILL%28pre-homologacao-video-playwright%29.md).
   A gravação depende do pedido vigente do proprietário; vídeo não substitui
   testes nem aceite humano. Artefatos de vídeo ficam fora do Git.

## Durante a tarefa e ao entregar

- Confira a branch, os últimos commits e o estado do Git. Preserve mudanças
  locais e confronte as notas históricas com o código e a revisão em uso.
- A autorização atual define o escopo. Escreva ou atualize a SPEC antes de
  implementar mudanças de comportamento. Preserve as coleções e mantenha o
  projeto Python original em somente leitura.
- O aplicativo Node.js está em [platform/](platform/). Execute seus comandos
  de instalação, teste e build nessa pasta. Valide mudanças de interface em
  navegador real e distinga testes controlados do uso de serviços reais.
- Registre validações, falhas, skips e o que ficou sem executar. Separe a
  validação técnica do aceite humano. Ao concluir uma fatia, atualize o
  estado e a continuidade e mantenha um commit por fatia.
- Segredos, bancos pessoais e configurações privadas ficam fora do Git.
  Use dados descartáveis nos testes e guarde evidências volumosas fora
  do repositório.
