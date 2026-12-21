/**
 * Cópia do resumo para a área de transferência — SPEC 2026-12-20, grupo 2.
 *
 * Um lugar só para as duas cópias da interface: a do painel de leitura e a
 * da linha da Biblioteca. O texto copiado é sempre o texto puro (sem
 * marcação) da versão EXIBIDA, e a falha nunca é mostrada como sucesso.
 */
import { renderizarMarkdown } from './markdown.js';

const BLOCOS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE', 'BLOCKQUOTE']);

/**
 * Texto puro de um resumo já renderizado, com os blocos separados como na
 * tela: parágrafos e títulos por uma linha em branco, itens de lista um por
 * linha (com o marcador), blocos de código como estão.
 *
 * O `textContent` do renderizador cola um bloco no outro ("TítuloParágrafo
 * 1…"); para colar em outro lugar, o texto precisa das quebras.
 */
export function textoPuroDe(raiz) {
  const partes = [];
  const visitar = (no) => {
    for (const filho of no.childNodes) {
      if (filho.nodeType === Node.TEXT_NODE) {
        partes.push(filho.textContent);
        continue;
      }
      if (filho.nodeType !== Node.ELEMENT_NODE) continue;
      const tag = filho.tagName;
      if (tag === 'UL' || tag === 'OL') {
        partes.push('\n\n');
        [...filho.children].forEach((item, indice) => {
          if (item.tagName !== 'LI') return;
          partes.push(`${tag === 'OL' ? `${indice + 1}.` : '-'} `);
          visitar(item);
          partes.push('\n');
        });
        continue;
      }
      if (tag === 'HR') {
        partes.push('\n\n');
        continue;
      }
      if (BLOCOS.has(tag)) partes.push('\n\n');
      visitar(filho);
    }
  };
  visitar(raiz);
  return partes.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Texto puro de um resumo em Markdown (o mesmo do painel e da linha). */
export function textoPlano(markdown) {
  const caixa = document.createElement('div');
  renderizarMarkdown(markdown, caixa);
  return textoPuroDe(caixa);
}

/** Escreve na área de transferência; rejeita quando o navegador não deixa. */
export function copiarTexto(texto) {
  return navigator.clipboard.writeText(texto);
}

const temporizadores = new WeakMap();
const dicas = new WeakMap();

/**
 * Copia e dá o retorno no próprio botão, sem deslocar a leitura:
 *
 *  - sucesso: o rótulo vira "Copiado" por `duracaoMs` e o aviso `role="status"`
 *    anuncia "Resumo copiado.";
 *  - falha: o rótulo vira "Falha ao copiar" por alguns segundos, o motivo
 *    fica na dica do botão e o aviso diz como copiar manualmente. Nunca
 *    mostra "Copiado".
 *
 * Devolve `true` só quando a cópia aconteceu.
 */
export async function copiarComRetorno({ texto, botao, status, rotulo = 'Copiar', duracaoMs = 1600 }) {
  clearTimeout(temporizadores.get(botao));
  // A dica original é guardada na primeira vez: um segundo clique durante uma
  // falha não pode transformar a mensagem de erro em "dica original".
  if (!dicas.has(botao)) dicas.set(botao, botao.getAttribute('title'));
  const dicaOriginal = dicas.get(botao);
  const restaurar = () => {
    botao.textContent = rotulo;
    botao.removeAttribute('data-estado');
    if (dicaOriginal === null) botao.removeAttribute('title');
    else botao.title = dicaOriginal;
  };
  try {
    await copiarTexto(texto);
    botao.textContent = 'Copiado';
    botao.dataset.estado = 'copiado';
    if (status) status.textContent = 'Resumo copiado.';
    temporizadores.set(botao, setTimeout(restaurar, duracaoMs));
    return true;
  } catch (erro) {
    const motivo = erro?.message ? String(erro.message) : 'o navegador não autorizou a área de transferência';
    botao.textContent = 'Falha ao copiar';
    botao.dataset.estado = 'falha';
    botao.title = `Não foi possível copiar: ${motivo}. Selecione o texto do resumo e copie manualmente.`;
    if (status) status.textContent = 'Não foi possível copiar. Selecione o texto do resumo para copiar manualmente.';
    temporizadores.set(botao, setTimeout(restaurar, 5000));
    return false;
  }
}
