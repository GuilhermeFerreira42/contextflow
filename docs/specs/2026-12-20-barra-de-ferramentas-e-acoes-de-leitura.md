# SPEC — barra de ferramentas e ações de leitura da Biblioteca (pedido de 20/12/2026)

Data: 20/12/2026. Base: `b02b44f` (último commit; código da F8, fatia 4, `a5acd5b`).
Ramo de trabalho: `arena/031ac07a-contextflow`. Sem PR; o aceite da F7 e da F8
não é tocado; coleções não são apagadas.

Escrita antes de qualquer mudança de comportamento, como pedem `AGENTS.md` e a
skill de execução por fatias. O que não estiver aqui não entra. O pedido não
trouxe número de fase; o rótulo "F9" do plano mestre já pertence a outra
entrega, então o arquivo é datado em vez de numerado.

## 1. Objetivo e escopo

O proprietário pediu seis grupos de ajustes:

1. **Barra de ferramentas em uma linha**, para devolver espaço vertical aos
   vídeos e aos resumos: seleção, ações de vídeo, coleções e visualização na
   mesma linha; acesso direto a **Gerar resumos** e **Reimportar** (sem menu
   "Ações" genérico, sem dois cliques); espaçamento, agrupamento, rótulos e
   dimensões ajustados com critério, mantendo legibilidade e alvos confortáveis;
   toda a funcionalidade de coleções preservada; sem segunda linha permanente,
   sem sobreposição e sem simplesmente cortar botões; validada em larguras
   grandes e pequenas de desktop; em larguras extremas, uma solução acessível
   que mantenha a altura de uma linha, com os limites declarados.
2. **Copiar o resumo na Biblioteca**: ao lado de "ver resumo completo", um
   **"Copiar"** com o mesmo estilo discreto, que copia o texto integral da
   versão exibida naquela linha (inclusive o que está fora da área de
   rolagem); não abre o painel, não muda a seleção e não desloca a leitura;
   confirmação breve ("Copiado"); falha informada sem falso sucesso.
3. **Marcar como lido sem piscar**: atualizar só o necessário; sem
   desaparecimento, piscar ou reconstrução desnecessária do texto do resumo;
   preservar posição da Biblioteca, rolagem interna do resumo, seleção, versão
   exibida e demais preferências; com filtro ativo que exige a saída da linha,
   aplicar corretamente sem recarregar visualmente a Biblioteca inteira; se a
   gravação falhar, informar e reconciliar o indicador com o estado persistido.
   A causa foi investigada antes de corrigir (seção 2).
4. **Leitura em lote**: na barra, com vídeos selecionados, um controle compacto
   **Leitura** com **Marcar como lidos** e **Marcar como não lidos**; estado
   explícito para todos os selecionados, inclusive fora da área visível e das
   páginas já carregadas; seleção mista não inverte ninguém; seleção preservada
   depois da operação; resultados e falhas parciais relatados de forma
   compreensível; reutilizar a persistência de leitura existente; manter o
   controle individual na linha e no painel. O menu Leitura não autoriza
   agrupar os demais comandos em "Ações".
5. **Remover a frase** "As ações incluem todos os IDs selecionados, inclusive
   fora do filtro atual." e o espaço reservado a ela; comportamento de seleção
   preservado.
6. **Implementação e validação**: responsabilidades nos módulos adequados (não
   concentradas no arquivo principal); testes automatizados pertinentes e
   Playwright em navegador real com dados descartáveis; capturas comparáveis
   nas larguras testadas, resultados reais, limitações e roteiro de
   homologação; documentação e continuidade atualizadas; um commit por fatia;
   sem declarar aceite humano.

Fora do escopo: mudar a ordem padrão das colunas; arrastar; o painel de
Visualização; a persistência de preferências visuais; qualquer mudança em
importação, resumos ou notificações; redesign das demais telas.

## 2. Investigação feita antes desta SPEC

Roteiro fora do Git, com o app real (motor + interface), dados descartáveis e
Chromium real:
`Continuidade de Projeto/Continuidade de Projeto/barra-e-leitura-2026-12-20/investigacao/`
(`investigar.mjs`, `relatorio-antes.json`, `capturas/`).

**Barra atual** (janela de 1.000 px de altura, lateral de 256 px):

| Janela | Sem seleção | Com seleção | Frase | Da barra até a grade |
| --- | --- | --- | --- | --- |
| 1920 | 33 px, 1 linha | 82 px, 2 linhas | 17 px | 45 px → 135 px |
| 1600 | 33 px, 1 linha | 82 px, 2 linhas | 17 px | 45 px → 135 px |
| 1440 | 33 px, 1 linha | 118 px, 3 linhas | 17 px | 45 px → 170 px |
| 1366 | 33 px, 1 linha | 118 px, 3 linhas | 17 px | 45 px → 170 px |
| 1280 | 33 px, 1 linha | 118 px, 3 linhas | 17 px | 45 px → 170 px |
| 1024 | 70 px, 2 linhas | 193 px, 5 linhas | 17 px | 82 px → 245 px |

A soma das larguras dos controles com seleção é de 1.500 px (1.401 sem os
rótulos "VÍDEOS" e "COLEÇÃO"); a barra útil mede 1.628 px em 1920, 1.148 px em
1440, 988 px em 1280 e 732 px em 1024.

**Causa do piscar ao marcar como lido** (medida, não presumida):

- Sem filtro: `aplicarLido` faz `linhasAtuais.delete(videoId)` e redesenha. A
  linha inteira é reconstruída: `tr`, região de rolagem do resumo, miniatura e
  botão são nós novos; a seleção de texto dentro do resumo é perdida e o foco
  do teclado vai para o `body`. Nenhum pedido extra de resumo ou de lista é
  feito. A rolagem interna só voltou ao lugar porque o evento de rolagem já
  tinha sido entregue — `aplicarResumoNaLinha` guarda a posição antes de
  descartar o nó, e `aplicarLido` não.
- Com o filtro "Não lidos": `aplicarLido` chama `carregar()`. A linha sai
  corretamente e a posição da Biblioteca é preservada, mas as 7 linhas
  desenhadas foram todas substituídas (0 sobreviventes) e houve um pedido de
  lista: a Biblioteca inteira é recarregada visualmente.

## 3. Decisões de produto

### 3.1 Barra de ferramentas

- **Uma linha, quatro grupos**, separados por divisórias discretas:
  seleção · ações de vídeo · coleções · visualização. Sem rótulos de grupo
  visíveis; cada grupo tem nome acessível.
- **Ordem**: contador, "Selecionar todos os resultados", "Limpar" ‖
  "Reimportar", "Gerar resumos" + seta de estilo, "Leitura", "Remover" ‖
  coleções ‖ "Visualização", Ampliado/Compacto.
- **Ações de vídeo só aparecem com seleção** (como hoje). Gerar resumos e
  Reimportar ficam sempre visíveis e diretos quando há seleção.
- **Compactação por medição, não por largura de janela fixa.** Um módulo novo
  (`barra-ferramentas.js`) mede a linha e aplica o menor nível que cabe, do
  mais leve ao mais forte:

  | Nível | O que compacta |
  | --- | --- |
  | 0 | nada: tudo na linha |
  | 1 | coleções viram o botão "Coleções", que abre um painel com seletor, Adicionar, Retirar e Nova coleção |
  | 2 | "Selecionar todos os resultados" vira "Selecionar todos"; espaçamentos menores |
  | 3 | Ampliado/Compacto viram ícones (nome acessível e dica mantidos) |
  | 4 | "Visualização" fica só com o ícone; o contador mostra só "N selecionados" (o total continua na pílula do título) |
  | 5 | Reimportar, Gerar resumos, Leitura e Remover ficam só com o ícone (nome acessível e dica mantidos) |
  | 6 | a linha rola horizontalmente: é o limite declarado |

  Para voltar um nível, exige-se folga de 24 px, para a barra não oscilar.
  O nível fica em `data-nivel` e é conferido nos testes.
- **Larguras extremas (nível 6)**: uma linha rolável, com todos os controles
  alcançáveis por rolagem e por teclado. Nada é cortado sem saída. O limite
  encontrado é medido e declarado na entrega; não se afirma que tudo cabe.
  O navegador só rola até um controle que esteja inteiramente fora da área;
  por isso, quando o foco chega por teclado a um controle cortado, a linha
  rola até ele. Com ponteiro não há esse deslocamento, para o clique não
  cair em outro elemento.
- **Coleções**: os mesmos elementos de hoje (seletor, Adicionar, Retirar, Nova
  coleção) — sem cópia. No nível 0 ficam na linha; do nível 1 em diante, o
  mesmo bloco é exibido em um painel flutuante preso ao botão "Coleções", com
  `aria-expanded`/`aria-controls`, fechamento por Escape, clique fora e pelo
  próprio botão, e foco devolvido. O painel fecha ao acionar uma ação.
- **Leitura**: botão "Leitura" com menu de dois itens, "Marcar como lidos" e
  "Marcar como não lidos". Nada mais entra nesse menu.
- **Alvos**: botões e seletor com 31 px de altura; os itens do alternador
  com 27 px dentro de um controle de 33 px. A barra tem 33 px em todos os
  níveis de 0 a 5 (37 px no nível 6, por causa da barra de rolagem). Nenhum
  botão perde a função em nenhum nível.
- **Frase removida** (grupo 5): o parágrafo e o espaço que ele ocupava saem; a
  seleção continua funcionando igual, inclusive com IDs fora do filtro.

### 3.2 Copiar o resumo

- O texto copiado é o **texto puro da versão exibida na linha** (a do cache
  que a célula desenhou), inteiro, calculado pela mesma função que o painel já
  usa — não a transcrição, não outra versão, não rótulos da interface.
- O mecanismo é o do painel (`navigator.clipboard.writeText`), extraído para
  um módulo compartilhado (`copiar-texto.js`) e usado pelos dois lugares.
- O botão fica ao lado de "ver resumo completo", com o mesmo estilo discreto,
  e continua disponível quando "ver resumo completo" está oculto (resumo curto
  ou modo Compacto).
- Confirmação: o rótulo vira "Copiado" por cerca de 1,6 s e um aviso
  `role="status"` anuncia "Resumo copiado.".
- Falha: o rótulo mostra "Falha ao copiar" por alguns segundos, com a mensagem
  completa no aviso e na dica do botão. Nunca mostra "Copiado".
- O clique não abre o painel, não marca nem desmarca a linha e não mexe no
  foco nem na seleção de texto (`mousedown` prevenido).

### 3.3 Marcar como lido

- **Sem filtro, vídeo carregado**: o objeto do vídeo é atualizado no lugar e
  só o indicador da linha é corrigido (`data-lido`, `aria-pressed`, dica).
  Nenhum redesenho é agendado; a linha, a região de rolagem, a miniatura e o
  botão continuam os mesmos nós. O clique passa a ler o estado atual, não o
  do momento em que a linha foi criada.
- **Com filtro "Leitura" em que o vídeo sai do conjunto**: a lista é relida do
  motor de forma **silenciosa**: mesma consulta, mesma âncora de rolagem, mas
  as linhas cujo conteúdo não mudou continuam sendo os mesmos nós; só a linha
  que sai é removida. O cache de resumos é preservado.
- **Vídeo fora das páginas carregadas** (marcação pelo painel): nada é
  desenhado; com filtro ativo, a releitura silenciosa corrige o total.
- **Falha na gravação**: mensagem visível, indicador reconciliado com o que o
  motor tem gravado (leitura do vídeo); se a releitura também falhar, a
  mensagem diz que o estado não pôde ser confirmado. O indicador nunca é
  mudado antes da confirmação do motor.
- **Mensagens de leitura sem deslocar a grade**: `#resultado-biblioteca` ocupa
  27 px quando recebe texto e empurraria a grade. As mensagens de leitura vão
  para um aviso flutuante (`#aviso-leitura`, `role="status"`), sobreposto à
  área da grade, que some sozinho após alguns segundos.

### 3.4 Leitura em lote

- **Rota nova** `POST /api/biblioteca/lido` com `{ ids: string[], lido: boolean }`
  → `{ lido, processados, definidos: [{ videoId, lidoEm }], falhas: [{ id, codigo, mensagem }] }`.
  Corpo inválido → 422. A gravação é a mesma de `PATCH /api/biblioteca/:id/lido`
  (mesma expressão SQL, mesma idempotência: quem já está no estado pedido
  mantém a data), em **uma transação por requisição**: erro inesperado
  desfaz o bloco inteiro e devolve 500, então "erro" nunca significa "metade
  aplicada". ID inexistente é falha daquele ID, não do bloco.
- **Interface**: envia todos os IDs selecionados em blocos de 5.000 (o mesmo
  teto das outras ações em lote), aplica o estado devolvido e mantém a
  seleção inteira, inclusive a dos vídeos que saíram do filtro. Durante a
  operação a seleção fica congelada.
- **Resultado**: "N vídeos marcados como lidos." / "N vídeos marcados como não
  lidos."; com falhas, "X de N … . Y não puderam ser marcados: motivo"; sem
  resposta do motor, "Não foi possível confirmar a leitura de N vídeos" e
  releitura silenciosa para reconciliar. O aviso é o flutuante da seção 3.3.
- **Filtro ativo**: se algum selecionado sai do conjunto, releitura
  silenciosa: as linhas que ficam continuam as mesmas.
- O controle individual da linha e o do painel continuam iguais.

## 4. Contratos da interface

- `index.html`: ids existentes preservados (`contador-selecao`,
  `selecionar-visiveis`, `limpar-selecao`, `reimportar-selecao`,
  `gerar-resumos-selecao`, `gerar-resumos-estilo`, `remover-selecao`,
  `colecao-destino`, `adicionar-colecao`, `desvincular-colecao`,
  `nova-colecao`, `abrir-colunas`, `grupo-lote`, `acoes-biblioteca`). Novos:
  `barra-biblioteca` (com `data-nivel`), `barra-linha`, `abrir-leitura`,
  `menu-leitura-biblioteca`, `abrir-colecoes`, `bloco-colecoes`,
  `aviso-leitura`. Removido: `aviso-selecao`.
- Linha: `tr[data-lido]` e `.alternar-lido[aria-pressed]` como hoje; novo
  botão `.copiar-resumo` ao lado de `.ver-mais`, e `.resumo-copia-status`
  (`role="status"`).
- Módulos novos: `barra-ferramentas.js` (medição de nível, painel de coleções,
  menu Leitura), `copiar-texto.js` (texto puro + escrita na área de
  transferência), `leitura.js` (gravação individual e em lote, com
  reconciliação; aviso flutuante). `biblioteca.js` continua dono da grade:
  aplica o estado de leitura na linha e faz a releitura silenciosa.

## 5. Modularidade

- O motor decide o que é "lido" e grava; a interface mostra e pede.
- A barra de ferramentas não conhece vídeos: recebe a lista de IDs e o estado
  de ocupação, e devolve a escolha do menu Leitura.
- Nenhuma regra de negócio nova no arquivo principal: a grade só aplica o que
  `leitura.js` devolveu.

## 6. Fatias, critérios de aceite e validação

Uma fatia por commit, nesta ordem:

1. **Barra em uma linha e remoção da frase** (grupos 1 e 5).
2. **Copiar resumo na linha** (grupo 2).
3. **Marcar como lido sem piscar** (grupo 3).
4. **Leitura em lote** (grupo 4), motor e interface.
5. Documentação e continuidade.

Critérios de aceite (verificados em navegador real, dados descartáveis):

- A1. Em 1920, 1600, 1440, 1366 e 1280 px, com e sem seleção, a barra ocupa
  uma linha, sem sobreposição, sem rolagem horizontal e sem botão inacessível;
  Gerar resumos e Reimportar visíveis e diretos; coleções e visualização
  acessíveis (na linha ou em painel identificado).
- A2. Em 1024, 768 e 390 px, a barra continua com uma linha, sem sobreposição,
  e tudo é alcançável por rolagem horizontal; o limite é declarado.
- A3. A frase não existe mais na página e o espaço até a grade com seleção é o
  mesmo que sem seleção.
- A4. Coleções: criar, adicionar e retirar funcionam nos dois modos (na linha
  e no painel), por mouse e por teclado.
- A5. Copiar entrega o texto integral da versão exibida, com confirmação; não
  abre o painel, não muda a seleção nem a rolagem; na falha, não diz "Copiado".
- A6. Marcar como lido sem filtro mantém os mesmos nós da linha, a rolagem
  interna, a seleção de texto e o foco, sem pedidos extras.
- A7. Com filtro ativo, a linha sai, as demais continuam as mesmas e a posição
  da Biblioteca é preservada.
- A8. Falha ao gravar: mensagem, indicador igual ao estado persistido.
- A9. Leitura em lote com seleção mista e com mais resultados que uma página:
  estado explícito em todos os selecionados, seleção preservada, resultado
  relatado; falha parcial relatada sem perder o que funcionou; filtros Lidos e
  Não lidos corretos; estado mantido após recarregar e após reabrir o app.
- A10. Sem regressão em ordenação, reordenação de colunas, redimensionamento
  e virtualização (suítes existentes).

Validação: `npm run typecheck`, `npm test`, `npm run verificar`,
`npm run build`, `node --check` nos módulos tocados, todas as suítes E2E e a
suíte nova `npm run test:e2e:barra-e-leitura` (Playwright, Chromium real).
Evidências fora do Git, em
`Continuidade de Projeto/Continuidade de Projeto/barra-e-leitura-2026-12-20/`.

## 7. Riscos e limites

- Testes existentes dependem de ids e de textos da barra; os que mudarem de
  comportamento são atualizados na mesma fatia, sem afrouxar o que verificam.
- A releitura silenciosa depende de a resposta do motor trazer os mesmos
  objetos para as linhas que não mudaram; se o motor devolver algo diferente
  para um vídeo, a linha dele é refeita — nunca pior que o comportamento atual.
- A área de transferência exige contexto seguro (`127.0.0.1`/`localhost`); em
  outro host, a cópia falha e o erro é informado.
- Só Chromium headless em Linux; Windows não executado. O nível 6 usa barra de
  rolagem clássica no Windows, que acrescenta a altura dela abaixo da linha.
- Sem serviço real: vídeos e resumos entram direto no banco; yt-dlp e provedor
  de IA são dublês.
- Aceite humano pendente; sem PR.
