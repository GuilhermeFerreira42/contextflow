/**
 * Texto visível de um resumo em Markdown, para ORDENAR a Biblioteca.
 *
 * A grade mostra o resumo renderizado (`js/markdown.js`): marcador de título,
 * de lista, de citação e de ênfase não aparece ao leitor. Ordenar pelo texto
 * bruto colocaria todo "## ..." antes de "Abertura", o que não corresponde ao
 * que está na tela. Esta função devolve o texto que o renderizador mostra, sem
 * os marcadores, e por isso é a chave de ordenação da coluna "Conteúdo do
 * resumo".
 *
 * Espelha o subconjunto do renderizador: títulos ATX, listas, citação, regra
 * horizontal, código em bloco, ênfase, código inline e links. Se o renderizador
 * mudar, este espelho precisa acompanhar — o E2E de ordenação compara a ordem
 * devolvida com o texto da célula na tela.
 *
 * `null` (célula vazia) continua `null`: é o que manda a célula para o fim.
 */

const PROTOCOLOS = new Set(['http:', 'https:', 'mailto:']);

const ENFASE = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\s][^*]*\*|_[^_\s][^_]*_|`[^`]+`|~~[^~]+~~)/g;
const LINK = /!?\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

function urlSegura(bruta: string): boolean {
  try {
    return PROTOCOLOS.has(new URL(bruta.trim()).protocol);
  } catch {
    return false;
  }
}

/** `**forte**` → `forte`; `*itálico*`, `_itálico_`, `` `código` `` e `~~riscado~~` idem. */
function enfatizar(texto: string): string {
  return texto.replace(ENFASE, trecho =>
    trecho.startsWith('**') || trecho.startsWith('__') || trecho.startsWith('~~')
      ? trecho.slice(2, -2)
      : trecho.slice(1, -1));
}

/** `[rótulo](url)` → `rótulo`; sem URL confiável, o trecho fica como texto. */
function comLinks(texto: string): string {
  let saida = '';
  let ultimo = 0;
  for (const achado of texto.matchAll(LINK)) {
    const inicio = achado.index ?? 0;
    if (inicio > ultimo) saida += enfatizar(texto.slice(ultimo, inicio));
    saida += urlSegura(achado[2]!) ? (achado[1] || achado[2]!) : enfatizar(achado[0]);
    ultimo = inicio + achado[0].length;
  }
  if (ultimo < texto.length) saida += enfatizar(texto.slice(ultimo));
  return saida;
}

export function textoVisivel(markdown: string | null): string | null {
  if (markdown === null || markdown === undefined) return null;
  const fonte = String(markdown).replace(/\r\n?/g, '\n');
  const partes: string[] = [];
  let cercaAberta: string | null = null;
  for (const atual of fonte.split('\n')) {
    if (cercaAberta) {
      if (new RegExp(`^\\s*${cercaAberta}{3,}\\s*$`).test(atual)) cercaAberta = null;
      else if (atual.trim()) partes.push(atual.trim());
      continue;
    }
    const cerca = /^\s*(`{3,}|~{3,})(.*)$/.exec(atual);
    if (cerca) { cercaAberta = cerca[1]![0]!; continue; }
    if (!atual.trim()) continue;
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(atual)) continue;
    const titulo = /^\s*#{1,6}\s+(.*?)\s*#*\s*$/.exec(atual);
    if (titulo) { partes.push(comLinks(titulo[1]!)); continue; }
    const citacao = /^\s*>\s?(.*)$/.exec(atual);
    if (citacao) { partes.push(comLinks(citacao[1]!)); continue; }
    const item = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(atual);
    if (item) { partes.push(comLinks(item[1]!)); continue; }
    partes.push(comLinks(atual.trim()));
  }
  const texto = partes.join(' ').replace(/\s+/g, ' ').trim();
  return texto || null;
}
