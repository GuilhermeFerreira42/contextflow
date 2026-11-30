# SPEC f3c — Configuração visual de cookies do YouTube na interface

## 1. Objetivo e Motivação

Atualmente, contornar a detecção de bots do YouTube ("Sign in to confirm you're not a bot")
exige configurar variáveis de ambiente no terminal (`CONTEXTFLOW_YTDLP_COOKIES_BROWSER`).
Para o usuário final, isso é complexo e inacessível.

Esta especificação define a interface gráfica em **Configurações** para que o usuário
possa interagir visualmente, selecionar seu navegador ou colar seus cookies diretamente
no sistema, salvar as alterações e testar a autenticação na hora, sem necessidade de
terminal ou reinicialização manual do serviço.

## 2. Escopo

### Inclui
- Seção **Autenticação no YouTube (Cookies)** na tela de Configurações (`index.html`).
- Seletor visual do navegador: Desativado, Google Chrome, Microsoft Edge, Mozilla Firefox, Brave, Opera, Chromium.
- Campo de texto opcional para colar o conteúdo do arquivo `cookies.txt` (caso o navegador esteja bloqueado ou em ambiente restrito) com opção de remover.
- Botão **Salvar e testar autenticação** com retorno imediato de status na tela.
- Serviço backend `ConfiguracaoYoutube` para gerenciar a persistência em `pastaDados` (`youtube-config.json` e `youtube-cookies.txt`).
- Rotas HTTP na API:
  - `GET /api/configuracoes/youtube`: retorna `{ cookiesBrowser: string | null, temCookiesArquivo: boolean }`
  - `POST /api/configuracoes/youtube`: grava preferências e atualiza o executor em execução imediatamente.
  - `POST /api/configuracoes/youtube/testar`: executa validação pelo `yt-dlp` e relata o resultado de forma inteligível.
- Integração dinâmica com o adaptador `Ytdlp` em `aplicacao.ts`.
- Testes automatizados cobrindo leitura, gravação, teste e remoção.

### Exclui
- Alteração no banco SQLite (arquivos ficam na pasta de dados do usuário, junto com `ia/config.json`).
- Download de vídeos completos.
- Quebra de segredos ou armazenamento no repositório Git.

## 3. Dono dos dados e Persistência

- Configuração geral de YouTube: `%APPDATA%/ContextFlow/youtube-config.json` (ou pasta de dados equivalente).
- Conteúdo de cookies: `%APPDATA%/ContextFlow/youtube-cookies.txt` com permissão restrita, tratado como segredo local fora do Git.
- `Ytdlp` obtém as opções ativas via callback dinâmico, aplicando alterações sem reiniciar o motor.

## 4. Matriz de Aceite

| Cenário | Ação | Resultado Observável |
|---|---|---|
| Carregar Configurações | Abrir aba Configurações | Seção YouTube carrega o navegador salvo e se há arquivo de cookies |
| Salvar navegador Chrome | Selecionar Chrome e salvar | Configuração é salva em disco e Ytdlp passa a usar Chrome |
| Salvar cookies em texto | Colar texto Netscape HTTP Cookie e salvar | Arquivo `youtube-cookies.txt` é criado e flag `temCookiesArquivo: true` |
| Remover cookies em texto | Marcar remover e salvar | Arquivo `youtube-cookies.txt` é excluído |
| Testar com navegador válido | Clicar em "Testar conexão" | Mensagem de sucesso na UI |
| Testar com navegador bloqueado | Clicar em "Testar conexão" | Mensagem orientativa (fechar navegador ou colar cookies) |
