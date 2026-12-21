# SPEC — Captura do `reasoning_content` quando o resumo vem sem texto final

Data: 21/12/2026. Repositório `GuilhermeFerreira42/contextflow`, branch
`arena/031ac07a-contextflow`, base `078460c`. Sem PR.

Antes de começar, siga o `AGENTS.md`. Salve este arquivo em `docs/specs/`.

## 1. Contexto da conversa

**Problema.** O modelo raciocina, mas o resumo não chega em `message.content`, e
o ContextFlow recusa a resposta com `resumo_so_raciocinio`.

**O que o proprietário quer.** Que o ContextFlow fique preparado para isso: se o
provedor entregar raciocínio e resposta correta, vale a resposta correta. Ele
prefere não depender de desligar o raciocínio, não quer criar nada novo no
LiteLLM nem mudar a versão dele (1.81.10).

**Já atendido hoje.** Com `reasoning_content` e `content` preenchidos, ou blocos
separados de raciocínio e texto, só o texto é salvo.

## 2. Fatos (`logs/resumos.jsonl`, 21/12/2026)

Mesmo vídeo (prompt de 51.279 bytes, 20.294 tokens de entrada), modelo
`meu-pool`, preferência `padrao`, mesmo destino (NVIDIA, id `f83d7bbe…`).

| Hora (UTC) | Duração | Tokens de saída (todos de raciocínio) | `reasoning_content` |
| --- | --- | --- | --- |
| 17:59 | 25 s | 1.051 | 3.717 bytes |
| 18:29 | 60 s | 2.221 | 7.607 bytes |
| 18:42 | 34 s | 1.524 | 5.581 bytes |

Nas três: HTTP 200, `finish_reason: "stop"`, `content` nulo, sem retentativas
nem fallbacks. `provider_specific_fields` contém apenas outro
`reasoning_content`, do mesmo tamanho.

**Não sabemos** se esse texto é o resumo pronto no campo errado ou apenas
raciocínio. O registro atual não guarda conteúdo. Esta tarefa existe para
responder isso.

Observação: `maxSaida` está em 809600, possivelmente um erro de digitação. É
configuração do proprietário; não altere pelo código.

## 3. Escopo autorizado

1. Nova variável de ambiente `CONTEXTFLOW_SALVAR_RACIOCINIO`. Ligada somente com
   o valor `1`. Ausente ou outro valor: desligada.
2. Ligada, e quando a chamada for classificada como `so_raciocinio`, gravar
   `<pasta de dados>/logs/raciocinio-<data-hora>-<id curto>.txt` com o texto de
   `message.reasoning_content` (se ausente, `message.reasoning`), sem alterações.
   Um arquivo por chamada.
3. Gravar somente esse texto. Nunca prompt, transcrição enviada, cabeçalhos,
   chaves ou corpo de erro. Se o texto contiver a chave configurada, redigir.
4. Falha ao gravar gera um aviso e não muda o erro devolvido.
5. Ao iniciar com a opção ligada, avisar no console que o conteúdo do raciocínio
   será salvo e em qual pasta.

O `resumos.jsonl` continua sem conteúdo. A SPEC de diagnóstico anterior proíbe
gravar raciocínio nele; esta abre uma exceção só para o arquivo separado e
opcional. O `.txt` pode conter trechos da transcrição e fica fora do Git.

## 4. Fora do escopo

- Mudar classificação, mensagens de erro, repetição ou o que vai para a
  Biblioteca.
- Aceitar `reasoning_content` como resumo.
- Fazer segunda chamada ao provedor.
- Limpar blocos `<think>` dentro de `content`.
- Qualquer mudança no LiteLLM ou na interface.

## 5. Critérios de aceite

Testes com provedor controlado e dados descartáveis:

- opção desligada: nenhum `.txt` é criado;
- ligada, resposta só com raciocínio: um `.txt` com o texto exato, e o erro
  continua `resumo_so_raciocinio`, sem resumo salvo;
- ligada, resposta com texto final ou totalmente vazia: nenhum `.txt`;
- chave presente no texto: redigida;
- falha de escrita: geração termina com o mesmo erro de antes;
- `npm test`, `npm run typecheck`, `npm run verificar` e `npm run build` passam.

Um commit para a tarefa, com `docs/estado-atual.md` e a continuidade
atualizados. Declare o que não foi executado.

## 6. Entrega ao proprietário

Informe o commit e estes passos (PowerShell, na pasta `platform`):

```powershell
git pull
$env:CONTEXTFLOW_SALVAR_RACIOCINIO="1"
npm run dev
```

Ele gera o resumo uma vez e envia o `.txt` de `%APPDATA%\ContextFlow\logs`.

## 7. Depois desta tarefa (não implementar agora)

A decisão sai da leitura do `.txt`:

- **É o resumo pronto:** especificar quando aceitar esse campo com `content`
  vazio.
- **É só raciocínio:** especificar uma única segunda chamada pedindo o resumo
  final, contada na estimativa de chamadas.

A limpeza de `<think>` em `content` é uma proteção separada, ainda não aprovada:
hoje esse bloco seria salvo junto com o resumo.
