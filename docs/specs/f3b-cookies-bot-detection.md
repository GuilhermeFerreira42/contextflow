# SPEC f3b — Cookies de navegador e detecção de bot no yt-dlp

## Objetivo

Corrigir o falso positivo em que vídeos públicos recebem a mensagem "O YouTube
pediu autenticação (vídeo privado, de membros ou com verificação)" quando o YouTube
bloqueia a requisição do yt-dlp como bot — não por restrição real do vídeo.

Permitir que o usuário configure cookies do navegador para o yt-dlp, resolvendo
o bloqueio por detecção de bot.

## Motivação

O YouTube implantou em 2024–2025 o sistema PO Token (Proof-of-Origin). Requisições
automatizadas do yt-dlp sem sessão autenticada recebem a mensagem
`"Sign in to confirm you're not a bot"`, que contém "sign in". O código atual
mapeia qualquer `sign in` para `video_indisponivel`, enganando o usuário.

## Escopo

**Inclui:**
- Separar erro de detecção de bot (`limite_youtube` / 503) do erro de vídeo
  realmente privado/membros (`video_indisponivel` / 502) em `traduzirErroYtdlp`.
- Suporte a `--cookies-from-browser <navegador>` via variável de ambiente
  `CONTEXTFLOW_YTDLP_COOKIES_BROWSER` (valores: `chrome`, `firefox`, `edge`,
  `brave`, `opera`, `safari` ou vazio para desabilitado).
- Suporte a `--cookies <caminho>` via variável de ambiente
  `CONTEXTFLOW_YTDLP_COOKIES_FILE` (caminho absoluto para arquivo `cookies.txt`).
- Retry automático com `--extractor-args youtube:player_client=mweb` quando o
  erro for detecção de bot **e** nenhuma configuração de cookies estiver ativa.
- Testes unitários e de integração para todos os cenários novos.

**Exclui:**
- Interface gráfica nas Configurações para cookies (futuro).
- Plugin bgutil PO Token (complexidade alta; fora do escopo V1).
- Whisper, download de mídia, varredura de traduções.
- Alteração de banco, migração ou formato de dados.

## Estado atual validado

- `ytdlp.ts` linha 182–188: `sign in` ou `cookies` → sempre `video_indisponivel`.
- Nenhum suporte a cookies; nenhum retry com cliente alternativo.
- Testes unitários em `testes/unidade/ytdlp.test.ts` cobrem os erros atuais.

## Fluxo após a mudança

```
yt-dlp executa → stderr contém "sign in to confirm" ou "confirm you're not a bot"
  → traduzirErroYtdlp retorna código `limite_youtube` (503, mensagem orientativa)

yt-dlp executa → stderr contém "private video"
  → retorna `video_indisponivel` (502, "Este vídeo é privado.")

yt-dlp executa → stderr contém "sign in" genérico (sem "confirm")
  → retorna `video_indisponivel` (502, mensagem existente — mantida como fallback)
```

Prioridade de cookies (injetada em todos os métodos: `inspecionar`, `#baixarFaixa`,
`descobrirPlaylist`):
1. Se `CONTEXTFLOW_YTDLP_COOKIES_BROWSER` definido → `['--cookies-from-browser', valor]`
2. Senão se `CONTEXTFLOW_YTDLP_COOKIES_FILE` definido → `['--cookies', valor]`
3. Senão → sem argumento de cookies.

Retry com mweb (somente em `inspecionar`, caso mais comum de bot-detection):
- Quando `traduzirErroYtdlp` retorna `limite_youtube` **e** não há cookies
  configurados → tenta uma segunda vez com `--extractor-args youtube:player_client=mweb`.
- Se a segunda tentativa também falhar → repropaga o erro original.
- **Não** há retry nos demais métodos; evitar cascata de chamadas.

## Erros, limites e concorrência

- Cookies nunca são logados (apenas confirmado "cookies configurados via X").
- Valor de `CONTEXTFLOW_YTDLP_COOKIES_BROWSER` inválido → log de aviso; execução
  sem o argumento (não erro fatal).
- O retry com mweb adiciona, no pior caso, +1 chamada ao yt-dlp; o timeout
  existente se aplica normalmente a cada chamada.

## Matriz de aceite

| Cenário | Ação | Resultado esperado |
|---|---|---|
| stderr contém "Sign in to confirm you're not a bot" | `traduzirErroYtdlp` | código `limite_youtube`, status 503, mensagem menciona "configure cookies" |
| stderr contém "Private video. Sign in if you have access" | `traduzirErroYtdlp` | código `video_indisponivel`, status 502 |
| stderr contém "sign in" genérico | `traduzirErroYtdlp` | código `video_indisponivel` (inalterado) |
| `CONTEXTFLOW_YTDLP_COOKIES_BROWSER=chrome` definido | args de `inspecionar` | inclui `--cookies-from-browser chrome` |
| `CONTEXTFLOW_YTDLP_COOKIES_FILE=/caminho` definido | args de `inspecionar` | inclui `--cookies /caminho` |
| Sem cookies, bot-detection em `inspecionar` | execução | retenta com `--extractor-args youtube:player_client=mweb` |
| Sem cookies, bot-detection em `inspecionar`, retry mweb falha | execução | propaga erro original |
| Cookies configurados, bot-detection | execução | NÃO retenta (cookie deve resolver) |
| Regressão: erro de TLS | `traduzirErroYtdlp` | código `indisponivel`, 503 (inalterado) |
| Regressão: 429 | `traduzirErroYtdlp` | código `limite_youtube`, 503 (inalterado) |
| Regressão: vídeo de membros | `traduzirErroYtdlp` | código `video_indisponivel`, 502 (inalterado) |
