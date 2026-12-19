# SPEC — F8, fatia 4: arrastar a linha inteira e o cabeçalho para reordenar colunas

Data: 19/12/2026. Base: `49812df` (fatia 3: vídeo que já existe e notificações
separadas). Ramo de trabalho: `arena/031ac07a-contextflow`.

Escrita antes de qualquer mudança de comportamento, como pedem `AGENTS.md` e a
skill de execução por fatias. O que não estiver aqui não entra nesta fatia.
Decisões de produto: [`pedidos-2026-12-19.md`](../pedidos-2026-12-19.md), fatia 4.

## 1. Objetivo e escopo

Problema 1 relatado pelo proprietário em 19/12/2026:

- **1 — reordenar colunas não funciona**: "Dentro dos filtros eu reordeno as
  colunas do jeito que quero, mas nada acontece na tabela. Ela sempre continua
  na mesma ordem."

Hoje o arrasto só começa na alça de 16 × 22 px de cada linha do painel
Visualização, e o cabeçalho da tabela não arrasta. Quem arrasta a linha inteira
(ou o cabeçalho) não vê nada acontecer. Além disso, o cenário E2E "Arrastar por
toque em tela estreita (390×844)" falha no Chrome do proprietário (11 de 12
cenários em `ordem-colunas`).

Esta fatia entrega:

1. **Lista do painel**: o arrasto começa em qualquer ponto da linha, exceto na
   caixa de marcar e nos botões de subir/descer.
2. **Cabeçalho da tabela**: o arrasto começa em qualquer ponto do cabeçalho;
   clique sem movimento continua ordenando; a borda direita continua
   redimensionando e não inicia arrasto de coluna.
3. **Toque**: a linha inteira responde ao dedo, sem rolar a página por engano;
   a alça e os botões continuam; o cenário E2E do toque é corrigido.
4. **Entrada real**: uma execução com mouse real (Xvfb + XTEST, o mesmo
   mecanismo do xdotool) é tentada e o resultado é dito com clareza.

Fora do escopo: mudar a ordem padrão das colunas; arrastar em outras listas;
mudar o formato da preferência gravada; qualquer mudança na aceitação da F7.
Nenhuma coleção é apagada; nenhum PR é aberto.

## 2. Decisões de produto

### 2.1 Onde o arrasto começa

- **Painel.** Em qualquer ponto da linha `.coluna-opcao`, exceto sobre a caixa
  de marcar (`input`) e sobre os botões de mover (`button`). A alça continua
  existindo e continua sendo um ponto de arrasto; o texto do rótulo também.
- **Cabeçalho.** Em qualquer ponto de `th[data-coluna]` (recuo, rótulo, seta de
  ordenação), exceto sobre a faixa de redimensionamento de 10 px na borda
  direita. A coluna de seleção (sem `data-coluna`) é fixa e nunca se move.
- O mesmo gesto vale para mouse, caneta e toque.

### 2.2 Clique e arrasto

- Um **limiar de 6 px** separa clique de arrasto: a distância entre o ponto
  onde o ponteiro desceu e a posição atual. Abaixo do limiar, nada muda: o
  clique ordena no cabeçalho e marca/desmarca a caixa no painel.
- Acima do limiar, o arrasto começa e o clique que viria depois é **suprimido**:
  não ordena, não marca a caixa. Um arrasto que volta ao lugar de origem não
  muda a ordem e ainda assim não conta como clique.
- No cabeçalho, o limiar é medido em qualquer direção (o ponteiro pode se mover
  na vertical ou na horizontal).

### 2.3 Durante o arrasto

- **Painel.** A linha muda de lugar quando o ponteiro passa do meio de outra
  linha (comportamento de hoje). A ordem é gravada ao soltar.
- **Cabeçalho.** A coluna muda de lugar quando o ponteiro passa do meio de outra
  coluna visível, e a nova ordem é aplicada na hora: cabeçalho, linhas, lista do
  painel e preferência ficam de acordo durante o arrasto. Coluna oculta não
  entra na conta e mantém a posição relativa.
- **Cancelar** (`pointercancel`, perda da captura, tecla Escape): a ordem volta
  à do início do arrasto.

### 2.4 Toque

- A linha do painel tem `touch-action: none`: o dedo arrasta a linha e não rola
  a página nem o painel. Consequência aceita: com o painel aberto em tela
  pequena, a rolagem do painel precisa começar fora das linhas (título, botões,
  espaços).
- O cabeçalho tem `touch-action: none` pelo mesmo motivo: o dedo no cabeçalho
  reordena; a rolagem horizontal da tabela começa nas linhas.
- A posição final é avaliada também no `pointerup`: se o navegador juntar os
  movimentos num só quadro, o ponto onde o dedo soltou ainda vale.

### 2.5 O que não muda

- A alça continua decorativa (`aria-hidden`); os botões de subir/descer
  continuam sendo o caminho por teclado e por toque.
- Redimensionamento, "Restaurar ordem padrão", "Restaurar padrões", visibilidade,
  larguras, modos, virtualização e persistência continuam como estão.
- O formato de `contextflow.biblioteca.visual` não muda; nenhuma migração.

## 3. Contratos da interface

Tudo em `biblioteca.js` (dono da ordem) e `principal.css`. Nenhuma mudança no
motor.

### 3.1 Lista do painel — `ligarArraste(item, lista)`

- `pointerdown` na linha, botão principal, fora de `input` e `button`: guarda
  `{ ponteiro, x, y, ativo: false }` e passa a ouvir `pointermove`, `pointerup`,
  `pointercancel` e `keydown` no documento.
- No primeiro movimento além do limiar: `ativo = true`, classe `arrastando` na
  linha, classe `arrastando-colunas` na raiz, `lista.setPointerCapture`.
- `pointermove`: reposiciona a linha pela coordenada vertical do ponteiro.
- `pointerup`: avalia a posição final com a coordenada do próprio evento e
  encerra gravando a ordem; `pointercancel`: encerra desfazendo.
- `lostpointercapture` só encerra quando o alvo do evento é a própria lista
  (evento vindo de um filho é ignorado).
- `click` na lista em fase de captura, logo depois de um arrasto: impedido e
  sem propagação. A marca é zerada no `pointerdown` seguinte.
- Escape durante o arrasto: desfaz.

### 3.2 Cabeçalho — `ligarArrasteCabecalho()`

- `pointerdown` em `th[data-coluna]`, botão principal, fora de
  `.redimensionar-coluna`: guarda `{ ponteiro, x, y, ativo: false, th, inicial }`
  e ouve os mesmos eventos no documento.
- No primeiro movimento além do limiar: `ativo = true`, classe `arrastando` no
  `th`, classe `arrastando-colunas` na raiz, `setPointerCapture` na linha do
  cabeçalho (`thead tr`, que não se move; o `th` se move).
- `pointermove`: escolhe a coluna visível mais próxima do ponteiro na
  horizontal; se o ponteiro passou do meio dela, insere o `th` depois, senão
  antes; aplica `definirOrdem(nova)` com a ordem lida do DOM.
- `pointerup`: avalia a posição final e encerra; `pointercancel`, perda da
  captura na linha do cabeçalho e Escape: `definirOrdem(inicial)`.
- `click` na linha do cabeçalho em fase de captura, logo depois de um arrasto:
  impedido e sem propagação (não ordena).
- Sem movimento além do limiar: nenhum arrasto, nenhuma captura, o clique do
  botão ordena como hoje.

### 3.3 CSS

- `.painel-visualizacao .coluna-opcao`: `cursor: grab`, `touch-action: none`;
  `.arrastando`: `cursor: grabbing`. A alça mantém `cursor: grab`.
- `.tabela-biblioteca thead th[data-coluna]`: `touch-action: none`;
  `.arrastando`: fundo e texto destacados.
- `.arrastando-colunas, .arrastando-colunas *`: `cursor: grabbing !important`,
  `user-select: none !important` (como em `redimensionando-colunas`).

## 4. Modularidade

Nenhum módulo novo: o arrasto continua no módulo que já é dono da ordem das
colunas. `redimensionamento-colunas.js` não muda: a faixa de redimensionamento
continua parando a propagação do `pointerdown`, e o arrasto do cabeçalho só
começa fora dela.

## 5. Critérios de aceite

1. Painel: arrastar pela alça, pelo texto do rótulo ou por uma área vazia da
   linha troca a coluna de lugar; cabeçalho, linhas e preferência acompanham.
2. Painel: apertar a caixa de marcar marca/desmarca e não arrasta; apertar os
   botões move e não arrasta.
3. Painel: depois de um arrasto que começou sobre o rótulo, a caixa de marcar
   continua como estava.
4. Toque em 390×844: o dedo sobre a linha troca a coluna de lugar; a página e o
   painel não rolam durante o arrasto.
5. Cabeçalho: arrastar de qualquer ponto de um `th` troca a coluna de lugar;
   cabeçalho, linhas, painel e preferência ficam na mesma ordem.
6. Cabeçalho: clique sem movimento ordena; um movimento de até 6 px ainda conta
   como clique.
7. Cabeçalho: arrastar pela borda direita redimensiona e não reordena.
8. Cabeçalho: depois de um arrasto, nenhuma ordenação é pedida e `aria-sort` não
   muda.
9. Cancelar: `pointercancel` e Escape durante o arrasto do cabeçalho devolvem
   a ordem inicial.
10. O que já existia continua valendo: botões e foco por teclado, "Restaurar
    ordem padrão", persistência, ocultar/mostrar, redimensionar, modos,
    virtualização, seleção e leitura.
11. Nenhuma exceção JavaScript na página.
12. Mouse real (Xvfb + XTEST): arrasto da linha do painel e arrasto do cabeçalho
    funcionam com eventos de ponteiro do sistema; o resultado é registrado.

## 6. Validação

- `npx tsc --noEmit`, `npm test`, `npm run verificar`, `npm run build`,
  `node --check` nos módulos tocados.
- E2E em Chromium real: `test:e2e:ordem-colunas` atualizada (arrasto pela linha,
  arrasto pelo cabeçalho, clique × arrasto, borda direita, cancelamento, toque
  com tempos de um dedo real) e todas as outras suítes.
- Entrada real: roteiro fora do repositório, com o servidor de teste, Chromium
  com janela em display virtual X e eventos de ponteiro injetados pelo XTEST.

## 7. Registro da entrega

Validação de 19/12/2026, em Linux, Node v22.22.3: Chromium headless 158
(Playwright) nas suítes E2E e QtWebEngine 6.140.1 (Chromium 140) com janela em
Xvfb no mouse real; dados descartáveis, nenhum serviço real.

### 7.1 O que foi implementado

- `biblioteca.js`: `ligarArraste(item, lista)` passou a ouvir o `pointerdown` na
  linha inteira (exceto `input` e `button`), com limiar de 6 px
  (`LIMIAR_ARRASTE`), captura na lista, posição reavaliada no `pointerup`,
  Escape e `pointercancel` desfazendo, e descarte do clique logo depois do
  arrasto. `ligarArrasteCabecalho()` (novo) faz o mesmo no cabeçalho, com
  captura na linha do cabeçalho e `definirOrdem` aplicado a cada troca de
  posição.
- `principal.css`: `touch-action: none` na linha do painel e em
  `th[data-coluna]`, cursores `grab`/`grabbing`, destaque do `th` arrastado e
  `.arrastando-colunas`.
- `redimensionamento-colunas.js` não mudou; o motor não mudou.
- Diferença em relação ao §3.1: a marca que descarta o clique depois do arrasto
  também é zerada por `keydown` (fase de captura) na lista e na linha do
  cabeçalho, não só pelo `pointerdown` seguinte. O contrato (§2.2) não muda:
  só o clique que vem logo depois do arrasto é descartado.

### 7.2 Resultados

| Comando | Resultado |
|---|---|
| `node --check` (`biblioteca.js`, `ordem-colunas.mjs`) | exit 0 |
| `npx tsc --noEmit` | exit 0 |
| `npm test` | 433 testes, 433 aprovados, 0 falhas (3 execuções) |
| `npm run verificar` | exit 0 ("TUDO OK") |
| `npm run build` | exit 0 (`dist/`) |
| `npm run test:e2e:ordem-colunas` | 16/16 (12 antes; 4 cenários novos, 2 reescritos) |
| outras 21 suítes E2E | 244/244 cenários |
| mouse real (Xvfb `:99` + XTEST) | 11/11 |

São 22 execuções de E2E (260 cenários). Na primeira passada foram 259
aprovados; a falha foi `resultado-importacao` 7/8, no cenário "importação que
conclui antes do primeiro ciclo da fila ainda mostra o resultado"
(`waitForFunction` de 10 s). Esta fatia não toca em nada dessa suíte. Ela foi
rodada 10 vezes com a fatia 4 aplicada: 2 falhas (7/8) e 8 aprovações (8/8).
Na base `49812df`, sem a fatia: 10 execuções, 1 falha (7/8), o mesmo cenário.
É instabilidade preexistente, não causada por esta fatia, e não foi
investigada.

### 7.3 Cenários de `ordem-colunas`

Quatro cenários novos:

- "Arrastar pelo cabeçalho (mouse): qualquer ponto troca a coluna de lugar;
  linhas, painel e preferência acompanham";
- "Cabeçalho: clique ordena, movimento pequeno ainda é clique, arrasto não
  ordena, borda direita redimensiona";
- "Cabeçalho: cancelar (Escape e toque cancelado pelo sistema) devolve a ordem
  inicial";
- "Arraste não se perde quando um filho perde a captura (`lostpointercapture`
  borbulha da linha ou do `th`)".

Dois reescritos: "Arrastar pela linha (mouse): alça, texto do rótulo e área
vazia; caixa e botões continuam clique" (era só pela alça) e "Arrastar por
toque em tela estreita (390×844): a linha inteira responde ao dedo, sem rolar;
os botões continuam utilizáveis".

O cenário do toque que falhava (11/12, no Chrome do proprietário) passou: a
causa era expectativa errada do próprio teste — o toque no botão de subir de
"canal" deixa `titulo, duracao, canal, …`, não `titulo, canal, duracao, …` —,
não o arrasto. Conferido com `depura-toque.mjs`, que registra os eventos de
ponteiro de um arrasto por toque.

### 7.4 Mouse real

A primeira tentativa, com o Chromium do Playwright, não funcionou: o binário
instalado é o "headless shell" (não tem X11; com `headless: false` continuou
em `--headless=old`), nenhuma janela foi aberta no display e a página nunca viu
o ponteiro — a calibração falhou e todos os cenários com ela. O mesmo vale
para o Chromium de `@sparticuz/chromium`.

O que funcionou: QtWebEngine (PyQt6 6.12.1, Qt 6.12.0, QtWebEngine 6.140.1,
Chromium 140) com janela em Xvfb `:99`, renderização por software, e todos os
gestos feitos pela extensão XTEST do X servidor (o mesmo mecanismo do xdotool).
O roteiro Python só lê coordenadas e o estado da página. 11/11 cenários
aprovados: calibração; clique real abrindo o painel; arrasto pelo texto do
rótulo; arrasto pela alça; ida e volta sem mudança; clique na caixa de marcar e
no botão de mover; arrasto pelo cabeçalho; clique que ordena (4 px ainda é
clique); borda direita que redimensiona; Escape que cancela; nenhuma exceção.

Montagem, fora do repositório, em `/home/user/entrada-real/`:
`mouse-real.mjs` sobe o motor de teste e chama `mouse-real-qt.py`;
`ambiente-qt.sh` define o ambiente; `ferramentas/gerar-stubs.py` gera
bibliotecas-ponte para o que o sistema não tem (D-Bus, ALSA, GBM, xcb-cursor)
e `libsmime3.so` é um link para `libnss3.so`. Sem placa de som, sem barramento
D-Bus e sem GPU.

Limites: só o mouse (ponteiro) foi exercitado com entrada real — o toque
continua coberto por eventos de toque via CDP na suíte E2E; o navegador não é o
Chrome do proprietário nem o Chromium do Playwright; a janela não tem
gerenciador de janelas; a renderização é por software.

### 7.5 Limites

- Sem serviço real: vídeos e resumos entram direto no banco.
- Só Linux; Windows não executado. O problema foi relatado no Chrome do
  proprietário em Windows 11; a correção usa eventos de ponteiro padrão e não
  depende de plataforma, mas isso não foi medido lá.
- `typecheck` não cobre o JavaScript da interface; os módulos tocados passaram
  por `node --check` e pelas suítes E2E.
- Com o painel aberto em tela pequena, a rolagem do painel começa fora das
  linhas; a rolagem horizontal da tabela começa nas linhas (consequência
  aceita do `touch-action: none`, §2.4).
- Sem PR. Testes são pré-homologação; o aceite humano está pendente.
