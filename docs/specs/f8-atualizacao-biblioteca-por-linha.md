# SPEC — F8, fatia 1: a Biblioteca se atualiza por linha

Data: 19/12/2026. Base: `e8e5b76` (entrega do vídeo da F7). Ramo de trabalho:
`arena/031ac07a-contextflow`.

Escrita antes de qualquer mudança de comportamento, como pedem `AGENTS.md` e a
skill de execução por fatias. O que não estiver aqui não entra nesta fatia.

## 1. Objetivo e escopo

Problemas 3 e 7 relatados pelo proprietário em 19/12/2026:

- **3 — lote não aparece aos poucos**: os vídeos de um lote só aparecem depois
  de recarregar a lista inteira, e a lista pula enquanto isso.
- **7 — engasgo breve ao carregar**: cada trabalho concluído recarrega a
  Biblioteca inteira (lista, opções e o resumo de cada linha da janela).

Esta fatia faz a Biblioteca reagir **por linha**:

1. Vídeo novo entra na posição que a ordenação atual manda, sem recarregar a
   lista, respeitando o filtro ativo.
2. Resumo concluído atualiza só a linha do vídeo.
3. A faixa de atividade ganha os números do lote.
4. A leitura do resumo de uma linha deixa de carregar a transcrição inteira.

Fora do escopo: estado de leitura por vídeo e coluna "Resumo em" (fatia 2),
avisos de "já existia" e separação de notificações (fatia 3), arrastar a linha
inteira (fatia 4). A aceitação da F7 continua intocada.

## 2. Decisões de produto

### 2.1 Onde o vídeo novo entra

- A posição é a do **motor**, não uma reimplementação da ordenação na
  interface: uma rota nova informa, para cada vídeo pedido, a posição dele no
  conjunto filtrado e ordenado que a lista mostra, e devolve o vídeo completo.
- Vídeo **dentro da área visível**: a linha entra no lugar, com destaque de
  fundo por 2,6 s, e **sem compensação de rolagem** — as linhas de baixo
  descem uma linha, como numa lista comum.
- Vídeo **fora da área visível**: a lista **não se mexe aos olhos do usuário**
  (o primeiro vídeo visível e a posição dele em pixels continuam iguais) e
  aparece um aviso discreto com a ação **"Mostrar"**, que leva até o vídeo.
  - Decisão registrada: para uma linha inserida *acima* da área visível, manter
    o conteúdo parado exige somar exatamente a altura da linha ao `scrollTop`
    interno (é o que a âncora de leitura já fazia no recarregamento). Sem isso
    o conteúdo desceria uma linha a cada vídeo novo, que é o "pular" que o
    proprietário rejeita. O `scrollTop` interno muda; a rolagem visível e a
    barra não se movem de forma perceptível. Para linha inserida *abaixo* da
    área visível nada é alterado.
- Vídeo **escondido pelo filtro atual**: nada muda na lista; vale o aviso que
  já existe ("entrou na Biblioteca, mas o filtro atual não o mostra", ação
  "Abrir na Biblioteca"). Os filtros não são limpos.
- Ordenação por **data crescente**: o vídeo novo é o último; se estiver além da
  página carregada, só o total muda e o aviso oferece "Mostrar" (que carrega
  até ele, no máximo 4 páginas; além disso usa a busca por título que já
  existe).
- **Recarregamento continua aceitável** quando a ordenação é por um campo que
  muda com o resumo ("Conteúdo do resumo" e "Situação do resumo"), quando há
  filtro de situação ativo e um resumo termina, e quando um vídeo já presente
  sai da página carregada. Nesses casos a lista é recarregada **ancorada** e
  sem o texto "Carregando vídeos…".

### 2.2 Resumo concluído

- Atualiza **só a linha do vídeo**: uma leitura do vídeo e uma leitura do
  resumo dele. As outras linhas não são recriadas.
- A árvore lateral e as opções de filtro só são relidas quando vídeos entram
  ou saem, não quando um resumo termina.

### 2.3 Faixa de atividade

- Para playlist e lote, o texto ganha os números: **"3 de 6 importados, 1 já
  existia"** (adicionados de total; "já existia"/"já existiam" só quando maior
  que zero; "atualizado(s)" e "falhou"/"falharam" idem).
- Quando o último trabalho ativo termina, a faixa **fica mais 6 s** com os
  números finais e some depois. Sem isso o usuário nunca veria o resultado.

### 2.4 Leitura do resumo

- `GET /api/biblioteca/:id/resumo` só carrega a transcrição quando o cliente
  pede `?desatualizado=1`. A grade nunca pede (não usa o campo); o painel de
  leitura continua pedindo, porque mostra "transcrição atualizada desde esta
  versão".
- Decisão registrada: não foi criada coluna de revisão da transcrição (com
  migração) nesta fatia. A grade, que é quem faz a leitura em volume, deixa de
  pagar o custo; o painel paga uma vez por vídeo aberto.

## 3. Contratos

### 3.1 `GET /api/biblioteca/posicao`

Parâmetros: os MESMOS filtros e ordenação de `GET /api/biblioteca`, mais
`videoIds` (lista separada por vírgula, 1 a 100 ids válidos).

Resposta `200`:

```json
{ "total": 1206,
  "itens": [ { "videoId": "abc", "posicao": 0, "video": { "id": "abc", "...": "..." } },
             { "videoId": "xyz", "posicao": null, "video": { "id": "xyz", "...": "..." } } ] }
```

- `posicao` é o índice base zero no conjunto filtrado e ordenado; `null`
  quando o vídeo não existe ou o filtro atual o esconde (`video` vem `null`
  quando não existe).
- `total` é o tamanho do conjunto filtrado no momento da consulta.
- Ordenação por `resumo` ou `resumo_estado`: `422` (a interface recarrega).
- A rota literal é registrada antes de `/api/biblioteca/:id`.

### 3.2 `GET /api/biblioteca/:id/resumo`

- Sem `desatualizado=1`: resposta sem o campo `desatualizado` e sem carregar a
  transcrição.
- Com `desatualizado=1`: resposta como antes.

### 3.3 Interface

- `bibliotecaUI.inserirVideos(ids)` → `{ inseridos, atualizados, escondidos,
  foraDaTela, recarregou }`.
- `bibliotecaUI.atualizarAposResumo(videoId)`.
- `bibliotecaUI.irParaVideo(video, posicao?)`.
- Aviso `#aviso-entrada-biblioteca`: texto, ação "Abrir na Biblioteca" (vídeo
  escondido pelo filtro) e ação "Mostrar" (vídeo fora da área visível). O
  aviso de "fora da área visível" acumula os vídeos ainda não vistos e sai
  sozinho quando todos ficam visíveis ou quando é dispensado.

## 4. Modularidade

- Motor: `repositorio.ts` (contrato), `repositorio-sqlite.ts` e
  `repositorio-memoria.ts` (implementações de `posicoes`), `servico.ts`
  (validação), `aplicacao.ts` (rotas).
- Interface: `biblioteca.js` (inserção e atualização por linha),
  `entradas-biblioteca.js` (lote, avisos), `linhas-provisorias.js` (linha
  provisória), `faixa-atividade.js` e `resultados-importacao.js` (números do
  lote), `aplicacao.js` (coordenação), `painel-leitura.js` (parâmetro).

## 5. Critérios de aceite

1. Lote chegando com a lista no topo: cada vídeo aparece no topo, um a um, com
   destaque; nenhuma recarga da lista; sem "Carregando vídeos…".
2. Lote chegando com a lista no meio: o primeiro vídeo visível e a posição dele
   em pixels não mudam; aviso com "Mostrar"; "Mostrar" leva ao vídeo.
3. Ordenado por título: cada vídeo entra no lugar certo; sem recarga.
4. Filtro ativo que esconde o vídeo novo: aviso existente, lista intacta.
5. Data crescente: total sobe, aviso com "Mostrar", que leva ao vídeo.
6. Resumo concluído: só a linha do vídeo muda; as outras linhas não são
   recriadas; nenhuma recarga da lista.
7. Faixa: "3 de 6 importados, 1 já existia" durante e ao final do lote.
8. A leitura do resumo pela grade não carrega a transcrição.

## 6. Validação

- Unidade e integração: `posicoes` nos dois repositórios; rota
  `/api/biblioteca/posicao`; rota `/resumo` com e sem `desatualizado`.
- E2E novo: `testes/e2e/atualizacao-biblioteca.mjs`
  (`npm run test:e2e:atualizacao-biblioteca`), cobrindo os oito critérios.
- Suítes existentes: `npm test`, `npm run typecheck`, `npm run build`,
  `npm run verificar` e todas as `test:e2e:*`.
- Medição antes/depois: pedidos à API, recargas da lista, vezes em que
  "Carregando vídeos…" aparece e tempo de resposta, em lote, resumos e lote
  com a lista no meio.

## 7. Registro da entrega

Validação de 19/12/2026, em Linux, Node v22.22.3, Chromium headless
158.0.8127.0 fora do repositório, provedor de IA HTTP controlado e ingestão
simulada por dublê do yt-dlp; dados descartáveis. Nenhum serviço real.

### 7.1 Resultados

| Comando | Resultado |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm test` | 412 testes, 412 aprovados, 0 falhas (390 antes; 22 novos em `testes/integracao/biblioteca-posicao.test.ts`) |
| `npm run build` | exit 0 (`dist/`) |
| `npm run verificar` | exit 0 ("TUDO OK") |
| `npm run test:e2e:atualizacao-biblioteca` | 8/8 (nova; cobre os oito critérios) |
| `npm run test:e2e` | 57/57 cenários CDP |
| `npm run test:e2e:resultado-importacao` | 8/8 |
| `npm run test:e2e:estabilizacao` | 15/15 |
| `npm run test:e2e:pos-f6` | 13 cenários, 0 falhas |
| `npm run test:e2e:notificacoes` | 13/13 |
| `npm run test:e2e:selecao-resultados` | 15/15 |
| `npm run test:e2e:ordenacao-titulo` | 5/5 |
| `npm run test:e2e:filtro-situacao` | 9/9 |
| `npm run test:e2e:revisao` | 10/10 |
| `npm run test:e2e:leitura` | 12/12 |
| `npm run test:e2e:refinamentos` | 9/9 |
| `npm run test:e2e:resumos` | 9/9 |
| `npm run test:e2e:estilos` | 6/6 |
| `npm run test:e2e:estilo-padrao` | 9/9 |
| `npm run test:e2e:estilos-recuperacao` | 9/9 |
| `npm run test:e2e:miniatura` | 4/4 |
| `npm run test:e2e:capas` | 3/3 |
| `npm run test:e2e:visualizacao` | 4/4 |
| `npm run test:e2e:ordem-colunas` | 11/12 — falha preexistente ("Arrastar por toque em tela estreita"), idêntica na base `e8e5b76` neste ambiente e na máquina do proprietário; é o assunto da fatia 4 |

### 7.2 Medição antes/depois

1.200 vídeos, dublês, sem tarefas longas (acima de 200 ms) em nenhuma fase.
"Opções" são as leituras de canais, playlists, situações, coleções e meses.

| Fase | Pedidos à API | Lista | Opções | "Carregando vídeos…" |
|---|---|---|---|---|
| Lote de 6, lista no topo | 48 → 28 | 11 (131 ms) → 1 (2 ms) | 21 (751 ms) → 8 (23 ms) | 4× → 0 |
| 5 resumos manuais | 73 → 28 | 10 (214 ms) → 0 | 40 (1.634 ms) → 0 | 5× → 0 |
| Lote de 3, lista a 2.720 px | 37 → 26 | 7 (93 ms) → 1 (2 ms) | 17 (395 ms) → 8 (28 ms) | 3× → 0 |

Com a lista no meio, o primeiro vídeo visível continua o mesmo e na mesma
posição em pixels (rolagem interna 2.720 → 3.128, três linhas inseridas
acima); o aviso diz "3 vídeos novos entraram na Biblioteca, fora da área
visível." e "Mostrar" leva ao vídeo. As chamadas novas são `/posicao` (2 a 3
por lote, até 5 ms) e, por resumo, uma leitura do vídeo e uma do resumo dele.

### 7.3 Defeitos encontrados na validação e corrigidos

- **"Mostrar" sem destaque.** Quando já havia um quadro agendado (fim de
  `carregarMais`, rolagem), a janela era desenhada na posição antiga: a linha
  de destino não estava na tela para receber o destaque. `irParaVideo` agora
  cancela o quadro pendente e desenha em torno da posição nova. O destaque
  passou a ser lembrado por id: uma linha recriada nos 2,6 s seguintes nasce
  destacada e o tempo não recomeça.
- **Faixa que não saía.** Com a fila vazia o polling de trabalhos para, então
  a faixa ficava para sempre com os números finais. A faixa ganhou um
  temporizador próprio para a permanência de 6 s.
- **"Mostrar" levava ao vídeo errado** (achado na validação da fatia 3, em
  19/12/2026, e corrigido junto com ela). O aviso de vídeo novo fora da área
  visível guardava a posição que o vídeo tinha quando entrou; num lote
  anunciado em dois ciclos, o "Mostrar" rolava até o primeiro anunciado, não
  até o vídeo mais acima. `bibliotecaUI.posicaoNaLista(id)` devolve a posição
  de agora na lista carregada e `mostrarForaDaTela` escolhe o alvo por ela; a
  posição guardada só serve para o que ainda não foi carregado. O cenário
  "lote no meio em dois ciclos: 'Mostrar' leva ao vídeo mais acima, não ao
  primeiro anunciado" (`atualizacao-biblioteca.mjs`) falha sem a correção e
  passa com ela; a suíte foi de 8/8 para 9/9. Ver também a SPEC da fatia 3,
  §7.2.

### 7.4 Ajustes em testes existentes

- `resultado-importacao`: a faixa passou a dizer "1 de 3 importados" (SPEC
  §2.3); a expectativa antiga ("1/3") foi atualizada.
- `leitura-grade`: o painel de leitura pede `?desatualizado=1`; o padrão de
  interceptação da rota de resumo passou a cobrir a URL com consulta.
- A suíte nova não depende da ordem dos itens de um lote: a fila pega o
  próximo trabalho por `criado_em, id` e os itens nascem no mesmo instante,
  então a ordem é a do id (aleatória). O portão do teste segura "todos menos o
  primeiro", seja qual for.

### 7.5 Limites

- Sem YouTube, yt-dlp ou modelo de IA reais; dublês e provedor controlado não
  homologam serviço real.
- Só Chromium headless em Linux; Windows não executado. Tela estreita não é
  coberta por esta suíte.
- `typecheck` não cobre o JavaScript da interface; os módulos tocados passaram
  por `node --check` e pelas suítes E2E.
- A medição usa a build de produção (`platform/dist`) com dublês; mostra este
  ambiente, não a máquina do proprietário.
- Aceite humano pendente; sem PR.
