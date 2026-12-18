---
name: pre-homologacao-video-playwright
description: Transforma uma bateria de cenários Playwright num vídeo de pré-homologação legível — cursor visível, cliques indicados, capítulos e índice de evidências — para um revisor humano assistir e decidir. Use para gravar provas de comportamento de qualquer aplicação testável via Playwright e registrar o que ficou provado, o que ficou reproduzível e o que ainda depende do ambiente-alvo ou do aceite humano.
---

# Pré-homologação em vídeo com Playwright

Objetivo: evidência navegável para um revisor humano — não substitui aceite humano nem validação no ambiente-alvo. O vídeo **demonstra**; quem homologa é o proprietário/revisor.

Use quando for preciso mostrar, ao vivo e em velocidade normal, que um produto se comporta como o critério exige — inclusive falhas recuperáveis e persistência após recarga — num checkout descartável, com dados que podem ser apagados sem prejuízo. Funciona em qualquer projeto com interface testável via Playwright; o exemplo de referência é a pré-homologação do Agente Window (Debian, build de produção `5900389`).

## Quando usar / quando não usar

- Use para: registrar uma rodada de pré-homologação, entregar evidência visual junto de um relatório técnico, demonstrar bloqueios anteriores (falhas, recusas, conflitos) como resolvidos ou como honestamente reproduzidos.
- Não use para: aceitar o produto (isso é decisão humana), provar comportamento fora do ambiente gravado, substituir a suíte de testes, ou cobrir o que o ambiente não exerceu (outra Lixeira, outra OS, outro navegador).

## Visão geral do método

1. **Preparar** ambiente isolado e dados descartáveis; registrar a revisão e os pré-requisitos.
2. **Definir** os cenários: o que aparece na interface, a ação executada e o resultado que comprova o critério.
3. **Gravar** com ponteiro visível, indicação de clique e pausas suficientes; organizar em capítulos.
4. **Esperar** pelo estado verificável da aplicação antes de avançar, recarregar ou gravar o resultado; usar as pausas para leitura.
5. **Mostrar** o resultado de cada teste — sucesso, falha e recuperação, persistência após recarregar quando parte do critério.
6. **Conferir** o vídeo final e entregar um índice com tempos, resultados e limites da evidência.
7. **Registrar** o que foi demonstrado e o que ainda depende do ambiente-alvo ou de aceite humano.

## 1. Prepare o ambiente e registre-o

- **Revisão.** Registre a revisão exata (ex.: `git rev-parse HEAD`, SHA completo), a branch e se havia alterações locais (rastreadas ou intencionalmente não commitadas). O vídeo demonstra AQUELA revisão — nada além.
- **Ambiente.** Registre SO/distribuição, runtime (ex.: Node 26.13.0), navegador e versão, runner (Playwright e sua versão), ffmpeg (para montar) e o que o ambiente-alvo NÃO cobre.
- **Build.** Prefira o build de produção da aplicação (o mesmo artefato que vai para o ambiente-alvo), não o dev server — salvo quando o objetivo for outro, explicitado.
- **Isolamento.** Perfil/dados descartáveis com prova de que é o perfil do teste (ex.: prova HMAC `atestarPerfil` do Agente Window; equivalente em outro produto: endpoint/flag de perfil de teste ou home temporário). Crie o perfil com `mkdtemp` no `beforeAll` e apague no `afterAll`.
- **Dados sintéticos apenas.** Nenhuma conversa, arquivo, conta ou Lixeira real. Provedores e serviços externos substituídos por stubs controlados (ex.: stub SSE local com porta dedicada). Lixeiras/artefatos do SO dentro do perfil descartável (ex.: `XDG_DATA_HOME=<perfil>/xdg`).
- **Portas fixas** por spec (app, stub) para repetibilidade; documente-as.
- **Fora do Git.** Clips, traces, logs brutos, vídeos e perfis nunca entram no repositório (use diretório externo datado).
- **Pré-requisitos** no relatório: binários, libs (ex.: `LD_LIBRARY_PATH` para Chromium fora do sistema), variáveis de ambiente, comandos de build e de teste — suficiente para outra pessoa reproduzir sem adivinhação.

## 2. Defina os cenários antes de gravar

Para cada cenário, fixe por escrito — antes de rodar — uma linha completa:

| Campo | Pergunta que responde |
|---|---|
| Cenário (capítulo) | Qual bloqueio/comportamento esta prova demonstra? |
| Estado inicial | O que precisa existir antes do passo (seed, planilha, sessão, fixture)? |
| O que aparece na tela | Elementos que o revisor verá (botões, avisos, diálogos, toasts, listas)? |
| Ação executada | Cliques/teclas reais; se depende de hover, diga; se a tecla não funciona no ambiente (ex.: F5 headless), registre a equivalência (ex.: `page.reload()`) e identifique na tela |
| Resultado comprobante | O que, na UI **e fora dela** (FS, banco, registro), comprova o critério? |
| Assertivas do teste | `expect` explícitos; ≥1 por teste (regra da casa); verificação de FS quando aplicável |
| Anotações na tela | Legendas: o que está sendo mostrado, o que é provocado de propósito, o que foi verificado |
| Pausas | ≥5 s nos resultados e após recargas; 1.8–3.5 s em passos intermediários |
| Tempo alvo | Duração estimada do clipe |

Inclua, quando forem parte do critério: **falha controlada** (recusa, conflito, indisponibilidade provocada), **recuperação** (dispensar, retomar, tentar novamente) e **persistência após recarga** (F5/`page.reload()`). Identifique na tela que a condição foi provocada para o teste e que não é defeito de produto. Identifique também tudo que é descartável (perfil, lixeira, dados).

## 3. Grave com ponteiro visível e cliques indicados

O vídeo precisa ser legível em velocidade normal. Elementos mínimos:

- **Cursor visível.** Sobreposição DOM injetada por `addInitScript` (recriada a cada navegação): um anel/círculo de alto contraste que segue os eventos `mousemove` reais (capture-phase listener). O anel é o cursor do vídeo; nunca deixe o revisor sem referência de onde o ponteiro está.
- **Indicação de clique.** A cada `mousedown`, um círculo breve (ripple, ~0.8 s) no ponto do clique — `pointer-events:none`, z-index máximo.
- **Movimentos deslizantes.** Leve o cursor ao alvo antes de clicar: `locator.waitFor({state:'visible'})` → `boundingBox()` → `page.mouse.move(x, y, { steps: 10 })` → `locator.click()`. Nunca acione um botão sem levar o cursor até ele.
- **Legendas (captions).** Faixa inferior de alto contraste com texto curto (1–3 linhas), **e** um selo de capítulo (canto superior esquerdo) e um selo de "perfil descartável" (canto superior direito) quando aplicável. Controles via `page.evaluate` chamando funções instaladas pelo overlay (ex.: `window.__pwLegenda?.(texto)`).
- **Recarga e navegação.** O navegador headless via CDP não liga F5/Ctrl+R — use `page.reload()` e **legenda honesta** dizendo que é `page.reload()` no lugar do F5. Após a recarga, espere o estado verificável antes de qualquer legenda/próxima ação.
- **Ritmo e tempo de leitura.** `slowMo` ~150–200 ms; viewport fixo (ex.: 1400×900); `video: { mode:'on' }`; **1 worker**; `trace: 'retain-on-failure'` (trace só quando falha). As pausas são parte do critério — são o tempo de leitura do revisor: ≥5 s em cada resultado e após cada recarga; 1.8–3.5 s em passos intermediários; e também para diálogos e avisos longos. Legenda curta, específica e legível em velocidade normal vale mais que texto denso.

## 4. Espere pelo estado verificável da aplicação

- Antes de avançar ou recarregar: aguarde o **estado estável** — seletor visível, `expect.poll`, resposta de API, ou persistência confirmada no servidor (ex.: o cliente mostrou o texto, mas a projeção no servidor ainda não — recarregar cedo demais produz avisos honestos porém confusos no vídeo).
- Use `waitForSelector`/landmarks após navegação/recarga antes de medir ou capturar.
- Clique em controles escondidos atrás de hover mantendo o cursor sobre o contêiner; se um controle só aparece no hover, mova antes de clicar.
- Emita a legenda de resultado só depois de medir tudo (UI + FS).

## 5. Mostre o resultado de cada teste no vídeo

Para cada cenário, mantenha na tela — por **≥5 s** — o resultado verificável, com legenda que diz o que foi verificado e como:

- **Sucesso**: assertivas na UI + o que foi medido fora dela (ex.: origem esvaziada, marcador na Lixeira, bilhete `.trashinfo`).
- **Falha e recuperação**: a falha honesta (aviso do produto), a ação do usuário (dispensar/retomar/tentar novamente) e o estado final — inclusive "o aviso não reaparece após F5" e "origem preservada".
- **Persistência após recarga**: após F5/`page.reload()`, abra novamente o que precisa ser provado e mostre antes/depois.
- **Assimetria título/conteúdo**: se o produto oculta itens durante pendências (ex.: sessão com exclusão pendente some da sidebar), demonstre-o por comportamento, não por ausência silenciosa.
- Se um cenário falha na gravação: **pare, preserve os artefatos de falha** (copie a pasta de saída ANTES de regravar — o Playwright zera o diretório de saída no início), investigue, corrija **só a ferramenta de gravação** (produto intocado), e regrave. Nenhuma alegação na tela pode afirmar algo que o produto não faz — leia o fluxo real do produto antes de escrever a legenda/expectativa (lição registrada em "Armadilhas").

## 6. Confira o vídeo final e entregue o índice

- Concatene clipes por teste (mesma codificação): `-f concat` demuxer → re-encode h264 (High, yuv420p), 25 fps, `-movflags +faststart`.
- Capítulos via arquivo ffmetadata (`[CHAPTER]`, TIMEBASE=1/1000) mapeados com `-map_chapters`; confira com `ffmpeg -i` a lista de capítulos e os tempos.
- `ffmpeg -v error -i final.mp4 -f null -` → 0 erros de decodificação; registre.
- `sha256sum` do MP4; anote resolução/fps/duração/tamanho; `-metadata title` com a revisão/build.
- **Índice de entrega**: capítulos com tempos; placar por teste (passou/falhou, tempo, arquivo); revisão demonstrada; ambiente; caminho local e do download; lista explícita do que o vídeo NÃO comprova.
- Mantenha tudo do processo fora do Git (clips, traces, logs, perfis). Entregue o MP4 como anexo/download, não como commit.

## 7. Registre o que ficou provado

No estado do projeto (ex.: `ESTADO_ATUAL.md` da memória), registre: **revisão demonstrada**, os **cenários comprovados no vídeo** (um por um), o **placar**, os **limites da evidência** (ambiente-alvo não exercitado; aceite humano pendente; o que depende de outra plataforma/Lixeira/contas reais) e a **próxima etapa** (no ambiente-alvo; decisão do proprietário). Nunca registre o vídeo como "aceite".

## Configuração (substitua por projeto)

| Item | Exemplo (Agente Window) |
|---|---|
| URL base | `http://127.0.0.1:5236` (`BASE`) |
| Stub/dependência | `http://127.0.0.1:5302` (`/v1`), provedor SSE controlado |
| Revisão/build | `5900389` (`git rev-parse HEAD`), build de produção `server.mjs` |
| Viewport/fps | 1400×900, 25 fps, slowMo 175 ms |
| Perfil/dados | `mkdtemp` + prova HMAC `atestarPerfil`; `XDG_DATA_HOME=<perfil>/xdg`; seeds via API (`POST /api/sessions`) |
| Config do runner | `playwright.homologacao.config.ts` — video on, trace retain-on-failure, 1 worker, headless |
| Saída | `--output=test-results/gravacao-AAAA-MM-DD` (uma pasta por tentativa; NÃO reutilize após falha) |
| Pasta externa | `/home/user/pre-homologacao-<projeto>-AAAA-MM-DD/` (clips/, frames/, placar, logs, relatório) |
| FFmpeg | `imageio-ffmpeg` (`ffmpeg-linux-x86_64-…`) ou ffmpeg do sistema |
| Cenários | A (novo chat), B1/B2 (conflito: recarregar/cópia), C1/C2/C3 (exclusão: concluída/recusa+dispensa/retomada) — exemplo; defina os seus |
| Capítulos | `A 0–46,28 s · B 46,28–159,00 s · C 159,00–275,32 s` (MP4 real de 14/12/2026) |

## Comandos (exemplo Debian/Linux; adapte)

```bash
LD_LIBRARY_PATH=/tmp/al2023-153/lib \
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/tmp/chromium-153 \
npx playwright test e2e/<spec-gravacao>.spec.ts \
  --config playwright.homologacao.config.ts --workers=1 \
  --output=test-results/gravacao-<data> [--grep "<cenário>"]

# Montagem (após conferir os clipes)
ffmpeg -f concat -safe 0 -i concat.txt -i capitulos.ffmetadata \
  -map 0:v:0 -map_metadata 1 -map_chapters 1 \
  -c:v libx264 -profile:v high -crf 20 -pix_fmt yuv420p -r 25 \
  -movflags +faststart \
  -metadata title="<projeto> — pré-homologação AAAA-MM-DD (build <sha>)" saida.mp4
ffmpeg -v error -i saida.mp4 -f null -   # 0 erros
sha256sum saida.mp4
```

## Exemplo trabalhado — Agente Window (Debian, 2026-12-14, `5900389`)

- O proprietário chama o arquivo final de **“vídeo C”** (`homologacao-pre-homologacao-debian-2026-12-14.mp4`).
- **Spec** (fora do Git): `e2e/homologacao_prehomologacao.spec.ts` — 6 testes (A, B1, B2, C1, C2, C3); clipes concatenados A+B1+B2+C1+C2+C3; `capitulos.ffmetadata`; MP4 `/home/user/pre-homologacao-debian-2026-12-14/homologacao-pre-homologacao-debian-2026-12-14.mp4` (sha256 `719153fc…`, 4:35, **6/6** Playwright).
- **A** (0:00–0:46): uma aba + uma mensagem; botão "Novo chat"; "Chat 2" criada/selecionada; retorno à "Original"; F5 → duas abas + histórico intacto.
- **B** (0:46–2:39): conflito **provocado** (PUT com a mesma revisão de base → 409 `stale_session_snapshot`). **B1** — "Recarregar versão salva" (diálogo; a versão salva vence; aviso some). **B2** — "Salvar uma cópia separada" (cópia "(cópia recuperada)" no servidor; o original revertido à versão salva); após F5, os dois abertos e comparados.
- **C** (2:39–4:35): Lixeira **XDG descartável**; recusa **controlada** (arquivo no lugar de `files`): **C1** concluída (origem/Lixeira/bilhete verificados); **C2** recusa + "Dispensar aviso" (não reaparece após F5; origem preservada); **C3** após remover a causa, "Retomar exclusão" (confirmada pelos testes).
- **Artefatos**: placar em `placar-playwright.txt`; clipes/logs/frames fora do Git; registro em `docs/09` (checkout do piloto) e na memória do projeto; **Linux verde ≠ aceite** — Windows (Lixeira nativa, `verificar.ps1`) e aceite humano pendentes com o proprietário.

## Modelo curto de roteiro

```
Objetivo: demonstrar <critério/bloqueio> para <revisor>.
Revisão: <sha> (branch <nome>)   Ambiente: <SO, runtime, navegador, stub>
Dados: descartáveis — <perfil mkdtemp + prova>; seeds: <API/REST>; Lixeira/artefatos: <XDG no perfil>
Pré-requisitos e comandos: <build; env; LD_LIBRARY_PATH; Playwright; ffmpeg>
Cenários (um clipe por cenário):
  [A] <título> — estado inicial: <…> — passos: <…> — resultado comprobante: <…> — legenda/notas: <…>
  [B1] …
Capítulos: A <início>–<fim> · B … · C …   Pausas: ≥5 s em resultados/F5; 1.8–3.5 s intermediárias.
Falhas esperadas na tela: <provocadas? sim/não — identificadas como provocadas>
Saída: <pasta>; concat; capítulos ffmetadata; sha256; placar.
Limites: <ambiente-alvo?; aceite humano?>
```

## Modelo curto de relatório de evidências

```
Pré-homologação — <projeto> — AAAA-MM-DD
Revisão demonstrada: <sha> (branch <…>; alterações locais: <não/quais>)
Ambiente: <SO; runtime; navegador; build; stubs; dados descartáveis: sim/não como>
Comando(s): <copiável>
Placar: <n/n> — <teste> <tempo> <✓/✘> …
Capítulos: <início–fim por capítulo> (ffmetadata); duração; resolução; fps; sha256; erros de decode: <0/…>
O que o vídeo comprova: <lista por cenário>
O que NÃO comprova: <ambiente-alvo; Lixeira/plataforma não exercitada; aceite humano; …>
Falhas durante a gravação e como foram tratadas: <…> (trace/vídeo preservado em <caminho>)
Limites da evidência e próxima etapa: <…>
Registro: <onde foi anotado (estado do projeto)>
```

## Armadilhas registradas (lições da prática)

- **F5 no headless**: `keyboard.press('F5'|'Control+R')` não recarrega via CDP — use `page.reload()` e identifique na tela.
- **Overlay em recarga**: `addInitScript` recria o overlay após navegação; o estado das legendas se perde — reemita após `waitForSelector` do landmark.
- **Expectativa inventada**: leia o fluxo real do produto antes de afirmar textos na tela (ex.: após "Salvar uma cópia separada" o produto cria a cópia **e resolve o conflito do original**; o aviso some — não aparece "Cópia salva"). Alegação não verificada no vídeo = evidência inválida.
- **Strict mode**: seletor ambíguo (`.nested-chat-row` em dois grupos) — escopo com `getByLabel(...).locator(...)`/`exact`.
- **Concorrência de sidebar**: títulos iguais com sufixo "(cópia recuperada)" — filtre com `hasText`/`hasNotText`.
- **Saída do Playwright é zerada** a cada execução: copie artifacts de falha para pasta própria ANTES de regravar; use `--output` distinto por tentativa.
- **Aviso sobre scrolled**: avisos do produto podem ficar no topo/sobre o conteúdo — garanta que o clique do teste sente no alvo (`mover` → `click`) e a legenda não cubra o resultado (legendas embaixo; avisos/diálogos onde o produto os põe).
- **Recarga cedo demais**: o servidor projeta o assistente com atraso após o SSE; confirme a persistência (ex.: `expect.poll` no endpoint) antes de F5 — senão o aviso "não salva" aparece honestamente e confunde a evidência.
- **`.trashinfo`/XDG**: a recusa controlada é um arquivo no lugar do diretório `files` — determinística, removível pelo próprio teste; nunca use a Lixeira real.
- **Faixa `bin_data` (text) do ffmpeg**: aparece com `-map_chapters`; inofensiva; remova os capítulos (ou a faixa) se algum player reclamar.
- **slowMo × steps**: `steps:10` + `slowMo:175` ≈ 1.75 s por movimento — legível; `steps` alto demais engorda o vídeo sem ganho.
- **Ordem dos capítulos no concat**: renomeie clipes na ordem (01-, 02-, …) para o concat produzir o vídeo na ordem certa.

## Checklist de entrega

1. SHA gravado; ambiente descrito; perfil descartável comprovado; só dados/stub sintéticos.
2. Cada cenário: overlay/cursor, clique indicado, legendas, ≥5 s em resultados/F5.
3. Falha e recuperação demonstrados quando fazem parte do critério; o que foi provocado identificado na tela.
4. Capítulos verificados (`ffmpeg -i`); decode 0 erros; sha256 registrado; faststart.
5. Placar por teste com tempos; capítulos e tempos no relatório.
6. Tudo fora do Git; MP4 entregue como artefato/anexo; índice com limites da evidência.
7. Registro no estado do projeto: pré-homologado (ou não), revisão, cenários comprovados, limites, próxima etapa. Sem declarar aceite humano.
