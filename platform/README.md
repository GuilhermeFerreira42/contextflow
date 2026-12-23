# platform/ — projeto executável

Tudo o que é necessário para **desenvolver, testar, construir e executar** o ContextFlow V1
vive aqui. A documentação canônica fica em `../docs/`.

## Requisitos

- **Node.js ≥ 22.5** — usa `--experimental-strip-types` (TypeScript direto em dev/testes) e
  **`node:sqlite`** (banco nativo). Sem etapa de build obrigatória para rodar em dev.
  Os scripts passam `--experimental-sqlite`, necessário no Node 22 anterior ao 22.13.
  A versão mínima é exigida porque `node:sqlite` só existe a partir daí.

> **Zero dependências de produção.** O banco é o `node:sqlite` embutido no Node, escolhido
> justamente para que `npm install` não precise de toolchain C++ nem compilar nada — nem no
> Windows, nem atrás de proxy. Instalação medida: **0,38 s**.
- **npm ≥ 10** (workspaces).
- Linux ou Windows.

## Comandos

```bash
npm install            # instala dependências (6 pacotes, sem compilação)
npm run dev            # desenvolvimento: roda o TypeScript direto
npm start              # produção: roda dist/ (exige npm run build antes)
npm run build          # typecheck + gera dist/
npm run typecheck      # só checagem de tipos
npm test               # unidade + integração (node:test); contagens no estado atual
npm run test:e2e       # UI em navegador real via CDP; inclui fila/cancelamento/retry
npm run verificar      # fumaça: sobe o motor, checa endpoints, derruba
```

As suítes Playwright por tema ficam em `npm run test:e2e:<nome>`:
`refinamentos`, `resumos`, `estilos`, `leitura`, `pos-f6`, `miniatura`, `capas`,
`visualizacao`, `estabilizacao`, `estilo-padrao` (SPEC
`docs/specs/f6-estilo-padrao-e-selecao-resumos.md`), `revisao` (SPEC
`docs/specs/f6-revisao-biblioteca-importacoes.md`), `resultado-importacao`,
`estilos-recuperacao`, `filtro-situacao`, `ordem-colunas`, `ordenacao-titulo`
(SPEC `docs/specs/f6-ajustes-ordem-ordenacao-situacao.md`) e, da entrega de
18/12/2026, `selecao-resultados` e `notificacoes` (SPEC
`docs/specs/f7-selecao-resultados-notificacoes.md`) e, de 19/12/2026,
`atualizacao-biblioteca` (SPEC
`docs/specs/f8-atualizacao-biblioteca-por-linha.md`), `estado-leitura` (SPEC
`docs/specs/f8-estado-de-leitura-e-resumo-em.md`) e `duplicados-e-notificacoes`
(SPEC `docs/specs/f8-duplicado-e-notificacoes-separadas.md`). As suítes de 23/12/2026
incluem `sincronizacao-colecoes`, `filtro-organizacao`, `menu-contexto` e
`modo-grade` (SPECS `docs/specs/2026-12-23-colecoes-lateral-videos.md`,
`docs/specs/2026-12-23-filtro-exclusivo-lateral.md`,
`docs/specs/2026-12-23-menu-contexto.md` e
`docs/specs/2026-12-23-modo-grade.md`). `ordem-colunas` cobre
também o arrasto da linha e do cabeçalho (SPEC
`docs/specs/f8-arrastar-colunas.md`; 16 cenários). Todas precisam de um
Chromium acessível em `CHROME_BIN`; `CONTEXTFLOW_EVIDENCIAS` aponta a pasta de
capturas.

**Primeira execução, do zero:**

```bash
npm install && npm test && npm run verificar
```

Se os três passarem, o ambiente está bom. Depois `npm run dev` e abra
<http://127.0.0.1:4780>.

### Testes E2E e o navegador

O E2E usa o Chrome/Chromium/Edge **já instalado na máquina**, via protocolo de
depuração (CDP). Ele procura sozinho em caminhos conhecidos de Windows, Linux e
macOS. Se não encontrar, aponte manualmente:

```powershell
$env:CHROME_BIN = "C:\Program Files\Google\Chrome\Application\chrome.exe"
```

```bash
export CHROME_BIN=/usr/bin/google-chrome
```

**6 testes são pulados no Windows** (os que criam binário falso baseado em
shell). Ver `# skipped 6` na saída é o comportamento esperado.

## Estrutura

```
src/
├── compartilhado/   # tipos e contratos — usado por motor e interface
├── motor/           # API HTTP + regras de negócio (Node.js)
│   ├── nucleo/      # bootstrap, config, logging, erros
│   ├── modulos/     # biblioteca, ingestao, trabalhos, resumos, configuracao, notificacoes
│   ├── persistencia/
│   └── integracoes/ # yt-dlp, provedores de IA
├── interface/       # frontend web local servido pelo motor
scripts/             # dev, build, start, verificação
testes/              # unidade, integração, E2E
```

## Ingestão: o yt-dlp precisa estar instalado

A importação de vídeos usa o **yt-dlp** como processo externo. Ele não é
dependência do npm — é binário do sistema:

```powershell
winget install yt-dlp          # Windows
```

```bash
pip install -U yt-dlp          # Linux/macOS
```

Se não estiver no PATH, aponte com `CONTEXTFLOW_YTDLP`. A tela **Importações**
mostra um diagnóstico em tempo real dizendo se foi encontrado e qual a versão.
Sem ele, a importação falha explicando o que instalar — o resto do app continua
funcionando.

## Dados

O banco e os artefatos ficam em uma pasta de dados **fora do Git**, configurável por
variável de ambiente e com padrão por sistema operacional:

| SO | Pasta padrão |
|---|---|
| Windows | `%APPDATA%\ContextFlow` |
| Linux | `~/.local/share/ContextFlow` |

## Variáveis de ambiente

| Variável | Padrão | Para quê |
|---|---|---|
| `CONTEXTFLOW_PORTA` | `4780` | porta HTTP |
| `CONTEXTFLOW_HOST` | `127.0.0.1` | endereço de bind (local por padrão) |
| `CONTEXTFLOW_DADOS` | pasta do SO acima | onde ficam banco e artefatos |
| `CONTEXTFLOW_YTDLP` | `yt-dlp` (PATH) | caminho do binário do yt-dlp |
| `CONTEXTFLOW_YTDLP_TIMEOUT` | `60000` | tempo máximo por operação (ms) |
| `CONTEXTFLOW_IDIOMAS` | `pt-BR,pt,en` | ordem de preferência das legendas |
| `CONTEXTFLOW_CONCORRENCIA` | `2` | máximo de operações de importação em paralelo (inteiro positivo) |
| `CONTEXTFLOW_AMBIENTE` | `desenvolvimento` | `desenvolvimento`, `teste` ou `producao` |
| `CONTEXTFLOW_LOG_RESUMOS` | `verboso` | registro das chamadas ao provedor de resumos: `padrao` grava só o diagnóstico; `verboso` acrescenta formato completo, `usage` e cabeçalhos (modo temporário de investigação) |
| `CONTEXTFLOW_SALVAR_RACIOCINIO` | desligada | com o valor exato `1`, grava o texto de raciocínio das respostas sem texto final em `<pasta de dados>/logs/raciocinio-*.txt` (investigação temporária; ver a seção abaixo) |

## Registro das chamadas ao provedor de resumos

Cada chamada ao provedor de IA gera uma linha JSON em
`<pasta de dados>/logs/resumos.jsonl` (a mesma pasta do banco), com metadados
técnicos: provedor, modelo, preferência de raciocínio, dados do pedido (bytes
do prompt, limite de saída, ordem e etapa), duração, status, `finish_reason`,
presença e tamanho do texto e do raciocínio, uso, formato da resposta (nomes
das chaves), destino do proxy, retentativas, fallbacks, resultado e código.
O arquivo nunca recebe transcrição, prompt, raciocínio, texto da resposta nem
credenciais. Ao atingir 5 MiB, vira `resumos.jsonl.1`.

`CONTEXTFLOW_LOG_RESUMOS=padrao` mantém só esse conteúdo. O padrão atual
(`verboso`) é um modo temporário de investigação: acrescenta `detalhe` com o
formato completo da resposta (caminhos com tipo e tamanho, sem valores), o
`usage` e os cabeçalhos da resposta (sensíveis redigidos).

## Captura do raciocínio (investigação temporária)

Com `CONTEXTFLOW_SALVAR_RACIOCINIO=1`, cada resposta classificada
`so_raciocinio` (HTTP 200 sem texto final) grava um arquivo
`<pasta de dados>/logs/raciocinio-<AAAAMMDD-HHMMSS UTC>-<8 hex>.txt` com o
texto de `choices[0].message.reasoning_content` — ou, se esse campo não vier,
de `message.reasoning` — sem alteração. O arquivo recebe só esse texto; a
chave configurada, se aparecer nele, vira `[redigido]`. O console avisa ao
iniciar que a captura está ligada e em qual pasta. Classificação, erro,
repetições, o que vai para a Biblioteca e o `resumos.jsonl` não mudam.
Qualquer outro valor, ou a ausência da variável, deixa tudo como antes. O
arquivo pode conter trechos da transcrição: não o copie para o repositório.

## Fila, retomada e backups

Importações aceita vídeo, playlist e lote de URLs. O aceite é imediato e o trabalho
fica no SQLite; sair da página não o cancela. Cancelar encerra o processo externo
antes de confirmar; Repetir reaproveita o mesmo trabalho e mantém conteúdo já pronto.
Não há retry automático contra o YouTube, inclusive em HTTP 429.

Após queda abrupta, a retomada pode aguardar até 30 segundos para expirar a posse
anterior da fila. Uma segunda instância pode consultar; só uma executa por banco.
Não apague a pasta de dados para resolver uma tarefa travada.

Ao migrar uma base existente, o próprio SQLite cria snapshot consistente em
`backups/` dentro da pasta de dados, antes da alteração de schema. O snapshot inclui
conteúdo do WAL; falha de backup impede a migração. Preserve banco e backups fora
do Git. Rollback de F4 para F3 remove histórico da fila, preservando conteúdo;
detalhes e provas em `../docs/specs/f4-trabalhos.md`.

A migração 8 cria a tabela `notificacoes` (avisos de término de importação e de
resumo). "Limpar tudo" no painel de notificações remove só as notificações:
vídeos, resumos, coleções e histórico de trabalhos não são apagados.

Ver `../docs/specs/` para o contrato de cada fatia e
`../docs/estado-atual.md` para o que já está pronto.
