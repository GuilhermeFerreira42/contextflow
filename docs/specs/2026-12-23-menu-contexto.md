# SPEC — Menu de contexto reutilizável

Data: 23/12/2026. Branch `arena/149091ac-contextflow`. Fatia 3, depois dos
filtros exclusivos; a fatia 4 reutilizará o mesmo gancho nos cartões. Sem PR,
sem merge e sem push não autorizado.

## 1. Objetivo

Criar `menu-contexto.js` como componente de botão direito reutilizável na
Biblioteca, nos modos de tabela e na árvore lateral. As ações devem usar as
rotas e os callbacks já existentes, sem uma segunda implementação de coleta,
leitura, resumo ou coleção.

## 2. Componente

- Menu com posição fixa, `role="menu"`, itens `menuitem`, separadores e
  submenu para coleções.
- Abre nas coordenadas do ponteiro, limita posição e altura à viewport e
  permite rolagem interna quando necessário.
- Fecha com Escape, clique fora, rolagem da página, redimensionamento e
  seleção de item; devolve o foco à origem quando possível.
- Suporta navegação por teclado e não executa item desabilitado.
- Carrega listas necessárias ao abrir, com token para descartar resposta de um
  menu anterior. Falha de carga não deixa uma ação falsa habilitada.

## 3. Ações de vídeo

- Abrir no painel ou no YouTube;
- alternar lido/não lido;
- gerar resumo e copiar resumo quando houver versão pronta;
- adicionar à coleção, com submenu e “Nova coleção…”;
- remover desta coleção somente quando o contexto informar `colecaoId`;
- copiar link e copiar transcrição quando houver segmentos prontos;
- “Remover da biblioteca…” com confirmação explícita de que as coleções não
  são apagadas.

Cópia e geração reutilizam `/api/biblioteca/conteudo`, `/api/resumos` e os
callbacks da aplicação. Adicionar ou retirar vínculos passa por
`sincronizarColecoes()`. Falha de área de transferência, motor ou geração é
mostrada como falha, nunca como sucesso.

## 4. Ações da lateral

- Coleção: reutilizar as ações existentes de renomear, esvaziar e excluir,
  preservando as confirmações e a sincronização.
- Canal/playlist: filtrar na Biblioteca e abrir no YouTube somente quando o
  item fornecer uma URL válida. O contrato atual não garante `url` para esses
  nós; não inventar URL canônica a partir do ID. Se for necessário expor a
  URL, registrar a mudança de contrato e seus testes antes de habilitar a ação.

URLs externas são validadas antes da abertura; protocolos e hosts inválidos
não geram link.

## 5. Matriz de aceite

| Cenário | Resultado |
| --- | --- |
| Botão direito em linha, cartão ou nó de vídeo | Menu abre com o contexto correto |
| Vídeo sem resumo ou transcrição | Ações dependentes ficam desabilitadas ou com motivo explícito |
| Vídeo em coleção | “Remover desta coleção” remove somente o vínculo |
| Coleção na lateral | Renomear, esvaziar e excluir reutilizam a lógica e sincronizam |
| Escape, clique fora ou rolagem | Menu fecha e não permanece fora da viewport |
| Remover da biblioteca | Confirmação diz explicitamente que as coleções não são apagadas |
| Canal/playlist sem URL | Não aparece “Abrir no YouTube” |

## 6. Validação

E2E em Chromium real para Biblioteca e lateral: teclado, submenu, cópia com
área de transferência controlada, vínculos, remoção e fechamento do menu.
Incluir os três modos quando a fatia 4 estiver pronta. Executar typecheck,
`node --check`, testes, build e regressão. Aceite humano no Windows é
separado.

## 7. Resultado registrado

O componente `menu-contexto.js` foi integrado à grade e aos nós de vídeo da
lateral, mantendo os callbacks e o menu nativo de coleções. Itens e submenus
assíncronos usam tokens para descartar respostas antigas; teclado, Escape,
foco, fechamento por rolagem/redimensionamento e retry são cobertos pelo E2E.
As ações de vídeo reutilizam leitura, cópia, geração e lote existentes.
“Remover da biblioteca…” usa o diálogo e `POST /api/biblioteca/lote` com
`acao: 'remover'`; desvincular remove somente o vínculo. Links externos são
somente HTTPS válidos, com `noopener noreferrer`; “Abrir no YouTube” é omitido
quando a URL fornecida é inválida ou não pertence ao YouTube.

A suíte `menu-contexto.mjs` passou **13/13** cenários em Chromium real.
Typecheck, `node --check`, **574/574** testes, build, fumaça e **29/29
comandos E2E** passaram na rodada final. Aceite humano no Windows, serviços
reais de YouTube/yt-dlp/modelos e a fatia 4 (modo `grade`) continuam pendentes.
