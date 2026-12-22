/**
 * Texto puro de um resumo em Markdown, sem DOM (SPEC 2026-12-22).
 *
 * Por que existe: a cópia e a exportação da seleção montam o texto de MUITOS
 * vídeos de uma vez. Passar cada resumo pelo renderizador (`markdown.js`) e
 * extrair do DOM (`textoPuroDe`, em `copiar-texto.js`) montaria uma árvore
 * por vídeo só para jogá-la fora — e o texto puro é o que a área de
 * transferência e o arquivo precisam.
 *
 * Esta função é o espelho daquele caminho: percorre as MESMAS regras de
 * `renderizarMarkdown` (títulos ATX, listas, citação, regra horizontal, bloco
 * de código, ênfase, links) e serializa como `textoPuroDe` serializa — blocos
 * separados por uma linha em branco, itens de lista um por linha com o
 * marcador, bloco de código como está. `testes/unidade/texto-puro.test.ts` e o
 * E2E comparam os dois lados; se o renderizador mudar, o espelho precisa
 * acompanhar.
 */
import { urlSegura } from './markdown.js';

const ENFASE = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\s][^*]*\*|_[^_\s][^_]*_|`[^`]+`|~~[^~]+~~)/g;
const LINK = /!?\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
/** O que fecha um parágrafo: título, citação, cerca de código ou item de lista. */
const ESTRUTURA = /^\s*(#{1,6}\s|>|`{3,}|~{3,}|[-*+]\s|\d+[.)]\s)/;

/** `**forte**` → `forte`; `*itálico*`, `_itálico_`, `` `código` `` e `~~riscado~~` idem. */
function semEnfase(texto) {
  let saida = '';
  let ultimo = 0;
  for (const achado of texto.matchAll(ENFASE)) {
    if (achado.index > ultimo) saida += texto.slice(ultimo, achado.index);
    const trecho = achado[0];
    saida += trecho.startsWith('**') || trecho.startsWith('__') || trecho.startsWith('~~')
      ? trecho.slice(2, -2)
      : trecho.slice(1, -1);
    ultimo = achado.index + trecho.length;
  }
  if (ultimo < texto.length) saida += texto.slice(ultimo);
  return saida;
}

/** `[rótulo](url)` → `rótulo`; sem URL confiável, o trecho fica como texto. */
function semLinks(texto) {
  let saida = '';
  let ultimo = 0;
  for (const achado of texto.matchAll(LINK)) {
    if (achado.index > ultimo) saida += semEnfase(texto.slice(ultimo, achado.index));
    const [bruto, rotulo, destino] = achado;
    saida += urlSegura(destino) ? (rotulo || destino) : semEnfase(bruto);
    ultimo = achado.index + bruto.length;
  }
  if (ultimo < texto.length) saida += semEnfase(texto.slice(ultimo));
  return saida;
}

/**
 * Texto puro equivalente a `textoPlano(markdown)` (`copiar-texto.js`), sem
 * criar nenhum nó. Devolve `''` quando o Markdown não tem texto.
 */
export function textoPuroDeMarkdown(markdown) {
  const fonte = String(markdown ?? '').replace(/\r\n?/g, '\n');
  if (!fonte.trim()) return '';

  const linhas = fonte.split('\n');
  const partes = [];
  /** Lista aberta: `null` ou `{ ordenada, itens }`. */
  let lista = null;
  let i = 0;

  const fecharLista = () => {
    if (!lista) return;
    partes.push('\n\n');
    lista.itens.forEach((item, indice) => partes.push(`${lista.ordenada ? `${indice + 1}.` : '-'} ${item}\n`));
    lista = null;
  };

  while (i < linhas.length) {
    const atual = linhas[i];

    // Bloco de código com cerca: ``` ou ~~~, linguagem ignorada.
    const cerca = /^\s*(`{3,}|~{3,})(.*)$/.exec(atual);
    if (cerca) {
      fecharLista();
      const marcador = cerca[1][0];
      const corpo = [];
      i++;
      while (i < linhas.length && !new RegExp(`^\\s*${marcador}{3,}\\s*$`).test(linhas[i])) {
        corpo.push(linhas[i]);
        i++;
      }
      i++; // consome a cerca de fechamento (se existir)
      partes.push('\n\n', corpo.join('\n'));
      continue;
    }

    if (!atual.trim()) {
      fecharLista();
      i++;
      continue;
    }

    // Regra horizontal: some no texto puro, como no renderizador.
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(atual)) {
      fecharLista();
      partes.push('\n\n');
      i++;
      continue;
    }

    // Título ATX. O `#` nunca aparece no texto final.
    const titulo = /^\s*(#{1,6})\s+(.*?)\s*#*\s*$/.exec(atual);
    if (titulo) {
      fecharLista();
      partes.push('\n\n', semLinks(titulo[2]));
      i++;
      continue;
    }

    // Citação: cada linha com texto vira um bloco próprio.
    const citacao = /^\s*>\s?(.*)$/.exec(atual);
    if (citacao) {
      fecharLista();
      if (citacao[1].trim()) partes.push('\n\n', semLinks(citacao[1]));
      i++;
      continue;
    }

    // Item de lista, ordenada ou não. Listas de níveis diferentes são
    // achatadas de propósito, como no renderizador.
    const itemNaoOrdenado = /^\s*[-*+]\s+(.*)$/.exec(atual);
    const itemOrdenado = /^\s*\d+[.)]\s+(.*)$/.exec(atual);
    if (itemNaoOrdenado || itemOrdenado) {
      const ordenada = Boolean(itemOrdenado);
      if (!lista || lista.ordenada !== ordenada) {
        fecharLista();
        lista = { ordenada, itens: [] };
      }
      lista.itens.push(semLinks((itemOrdenado ?? itemNaoOrdenado)[1]));
      i++;
      continue;
    }

    // Parágrafo: consome linhas seguidas até algo estrutural. Quebras simples
    // viram espaço; linha em branco fecha o parágrafo.
    fecharLista();
    const partesDoParagrafo = [];
    while (i < linhas.length && linhas[i].trim() && !ESTRUTURA.test(linhas[i])) {
      partesDoParagrafo.push(linhas[i].trim());
      i++;
    }
    partes.push('\n\n', semLinks(partesDoParagrafo.join(' ')));
  }
  fecharLista();

  return partes.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
