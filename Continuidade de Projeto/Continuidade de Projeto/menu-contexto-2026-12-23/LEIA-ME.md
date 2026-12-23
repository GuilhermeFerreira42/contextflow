# Menu de contexto reutilizável — fatia 3 — 23/12/2026

Entrega da [SPEC](../../../docs/specs/2026-12-23-menu-contexto.md) na branch
`arena/149091ac-contextflow`, sobre a base `c9320a7`. O commit desta entrega é
o checkpoint local da fatia 3; o hash fica no histórico do Git. Sem PR, sem
merge e sem push não autorizado. O aceite humano no Windows permanece pendente.

## O que foi entregue

- `menu-contexto.js` é um componente compartilhado pela grade e pelos nós de
  vídeo da lateral. Itens e submenus podem ser assíncronos; tokens descartam
  respostas de aberturas anteriores.
- O menu tem posição fixa, limites de viewport, rolagem interna, `role="menu"`,
  itens `menuitem`, separadores e submenu de coleções.
- Setas, `Home`/`End`, `Escape` e `Tab` controlam a navegação. `Escape` devolve
  o foco à origem quando ela continua existente. Clique fora, rolagem da página,
  redimensionamento e seleção de item fecham o menu.
- Falha de carga mostra erro e retry, sem habilitar uma ação falsa. Itens
  desabilitados não executam nem geram navegação.
- As ações de vídeo reutilizam painel, leitura, geração de resumo, cópia,
  seleção, ações em lote e `sincronizarColecoes()`.
- “Remover da biblioteca…” abre o diálogo existente e usa
  `POST /api/biblioteca/lote` com `acao: 'remover'`. Desvincular de coleção usa
  a rota de vínculo existente e não apaga o vídeo.
- O menu nativo de coleções continua disponível; o novo menu de contexto
  reutiliza renomear, esvaziar e excluir com as confirmações e sincronização
  anteriores.
- Links externos exigem HTTPS válido e recebem `target="_blank"` com
  `noopener noreferrer`. “Abrir no YouTube” é omitido quando a URL fornecida é
  inválida ou não pertence ao YouTube; nenhuma URL canônica é inventada para
  canal ou playlist.

Arquivos de implementação: `menu-contexto.js`, `biblioteca.js`,
`arvore-organizacao.js`, `aplicacao.js` e `principal.css`. A suíte nova é
`platform/testes/e2e/menu-contexto.mjs`, com o script
`test:e2e:menu-contexto` em `platform/package.json`.

## Validação técnica

Execução em Linux, Chromium headless real, SQLite e vídeos descartáveis. Não
foram usados YouTube, yt-dlp, LiteLLM, modelo ou chave real.

| Verificação | Resultado |
| --- | --- |
| `node --check` nos módulos JS e na suíte | aprovado |
| `npm run typecheck` | saída 0 |
| `npm test` | 574/574, 0 falhas, 0 ignorados |
| `npm run build` | concluído em `dist/` |
| `npm run verificar` | "TUDO OK" |
| `npm run test:e2e:menu-contexto` | 13/13 |
| Regressão completa | 29/29 comandos E2E, 0 falhas |

A regressão incluiu o runner CDP (57/57) e as 28 suítes por tema, com
`TZ=America/Sao_Paulo`. Falhas intermediárias de seletores e esperas durante o
desenvolvimento foram corrigidas; o resultado acima é da rodada final do código
entregue.

## O que não foi executado

- Aceite do proprietário no Windows e validação no Chrome do proprietário.
- Serviços reais de YouTube, yt-dlp, LiteLLM ou modelos de IA.
- Cards e o modo `grade` da fatia 4; essa fatia não foi iniciada.
- Push, PR ou merge: não autorizados.

## Roteiro de homologação no Windows

1. Em `platform`, execute `npm run dev` e abra a Biblioteca.
2. Clique com o botão direito em uma linha e use o botão `⋯`; confira o contexto
   do vídeo e abra o menu pelo teclado com `Shift+F10`.
3. Navegue pelos itens e pelo submenu de coleções com as setas. Pressione
   `Escape` e confira que o foco volta ao botão de origem.
4. Abra um vídeo em uma coleção e use “Remover desta coleção”: o vínculo sai e o
   vídeo continua na Biblioteca.
5. Use “Remover da biblioteca…”: confira o diálogo, cancele uma vez e confirme
   em seguida; a remoção deve passar pelo lote e preservar as coleções.
6. Abra o menu de um canal ou playlist sem URL: “Abrir no YouTube” não deve
   aparecer. Confira também que links válidos abrem em nova aba com segurança.
7. Confira que seleção, ações em lote e o menu nativo de coleções continuam
   funcionando, sem F5 e sem exceção no console.

## Evidências (fora do Git)

- `evidencias/comandos-e2e/` — logs das 29 suítes da rodada final e `resumo.txt`;
- `evidencias/typecheck.log`, `npm-test.log`, `build.log`, `verificar.log`,
  `node-check.log` e `diff-check.log`;
- `evidencias/comandos-e2e/test:e2e:menu-contexto.log` — 13/13 cenários;
- a pasta temporária do Chromium usada pelo E2E fica em
  `platform/testes/.tmp/` e não é versionada.
