# Roteiro de homologação — barra de ferramentas e ações de leitura (pedido de 20/12/2026)

Este roteiro é para o proprietário conferir, no próprio computador e com os
próprios dados, os seis grupos do pedido de 20/12/2026. Ele não substitui a
validação técnica (que está em `docs/estado-atual.md`): é a conferência
humana. Enquanto ela não acontecer, o aceite está pendente.

## Como rodar

1. `cd platform`
2. `npm install`
3. `npm run dev`
4. Abrir `http://127.0.0.1:4780` e entrar na Biblioteca.

Use uma Biblioteca com alguns vídeos e resumos (para ver o texto do resumo
na linha). A versão homologável é a do commit `20cddbc` (fatia 4) ou
posterior na branch `arena/031ac07a-contextflow`; confira com
`git log --oneline -6`.

## 1. Barra de ferramentas em uma linha (grupo 1)

| Passo | O que se espera |
| --- | --- |
| Em 1920, 1440 e 1280 px, sem seleção | A barra ocupa uma linha. "Gerar resumos" e "Reimportar" estão visíveis e agem com um clique. |
| Selecionar três vídeos | A barra continua com uma linha. Aparecem "Reimportar", "Gerar resumos", "Leitura", "Remover" e as coleções (na linha em 1920 px; no painel do botão "Coleções" em 1440 e 1280 px). A grade não se desloca. |
| Em 1024 e 768 px, com seleção | Uma linha, sem sobreposição; os controles mais compactos mostram dica ao passar o mouse. |
| Em 390 px | Uma linha; a barra rola horizontalmente — este é o limite declarado. Com o teclado (Tab), cada controle focado fica inteiro dentro da área visível. |
| Coleções, com mouse e teclado, na linha e no painel | Criar, adicionar e retirar funcionam nos dois modos. |

## 2. "Copiar" ao lado de "ver resumo completo" (grupo 2)

| Passo | O que se espera |
| --- | --- |
| Clicar em "Copiar" na linha do resumo | O botão diz "Copiado" por cerca de 1,6 s e volta a "Copiar". |
| Colar em um editor de texto | O texto é o resumo inteiro da versão exibida naquela linha, inclusive o que está fora da área de rolagem. É texto puro, sem marcação. |
| Observar a tela | O painel não abre, a linha não é selecionada, a rolagem interna do resumo não se move. |
| Negar a permissão de área de transferência do navegador e clicar de novo | O botão diz "Falha ao copiar" com o motivo. Nunca "Copiado". |

## 3. Marcar como lido sem piscar (grupo 3)

| Passo | O que se espera |
| --- | --- |
| Sem filtro: clicar no indicador de leitura da linha | Só o indicador muda. O texto do resumo não some nem pisca; a rolagem interna, a seleção de texto e o foco continuam onde estavam. |
| Com o filtro "Não lidos": marcar uma linha | A linha sai da lista; as outras não se mexem; a posição da lista é preservada. |
| Parar o motor (ou ficar sem rede) e clicar no indicador | Aparece um aviso flutuante sobre a grade, sem deslocá-la: "Não foi possível marcar como lido: …". O indicador passa a mostrar o que o motor tem gravado. |

## 4. Leitura em lote (grupo 4)

| Passo | O que se espera |
| --- | --- |
| Selecionar vídeos (inclusive "Selecionar todos os resultados") e escolher "Leitura" → "Marcar como lidos" | Todos os selecionados ficam lidos, inclusive os que estão fora da tela e os que ainda não foram carregados. A seleção continua. O aviso diz "N vídeos marcados como lidos." |
| Com a mesma seleção, escolher "Marcar como não lidos" | Todos passam a não lidos — inclusive os que já estavam lidos. Ninguém é invertido. A seleção continua. |
| Filtro "Não lidos" + "Selecionar todos os resultados" + "Marcar como lidos" | As linhas saem da lista; as que ficam continuam as mesmas; a seleção continua (o contador mostra os selecionados). |
| Trocar o filtro para "Lidos" | Os vídeos marcados estão lá, lidos e ainda selecionados. |
| Recarregar a página e reabrir o aplicativo | O estado de leitura se mantém. |
| Teclado: foco no botão "Leitura", seta para baixo | O menu abre no primeiro item. As setas navegam; Enter escolhe; Escape fecha e devolve o foco ao botão. |
| Um dos selecionados não existe mais no motor | O aviso diz "X de N vídeos marcados como lidos. Y não puderam ser marcados: motivo". O que funcionou fica aplicado. |

O menu "Leitura" não agrupa os demais comandos: "Reimportar", "Gerar resumos"
e "Remover" continuam onde estavam.

## 5. Remoção da frase (grupo 5)

| Passo | O que se espera |
| --- | --- |
| Procurar na tela a frase "As ações incluem todos os IDs selecionados, inclusive fora do filtro atual." | Ela não existe. O espaço entre a barra e a grade é o mesmo com e sem seleção. |
| Selecionar todos os resultados, trocar de filtro | A seleção continua valendo para o conjunto inteiro, como antes. |

## O que não foi executado na validação técnica

- Só Chromium headless em Linux. O Windows do proprietário não foi executado.
  No nível 6 (390 px), a barra de rolagem clássica do Windows acrescenta a
  altura dela abaixo da linha.
- Sem serviço real: vídeos, transcrições e resumos entram direto no banco;
  yt-dlp e provedor de IA são dublês.
- A cópia depende de contexto seguro (`127.0.0.1` ou `localhost`); em outro
  endereço ela falha e o erro é informado.
- Com seleção, 1366 e 1280 px ficam no nível 4 da barra (contador sem o
  total e "Visualização" só com o ícone) desde que o controle "Leitura" foi
  acrescentado; sem seleção, 1024 e 768 px ficam no nível 2 (controles de
  densidade e visualização só com o ícone).

## Se algo divergir

Anotar o passo, a largura da janela e o que apareceu; se possível, uma
captura de tela. A pasta de evidências da validação técnica (fora do Git)
é `Continuidade de Projeto/Continuidade de Projeto/barra-e-leitura-2026-12-20/`.
