/**
 * Ordem da tela para a seleção da Biblioteca (SPEC 2026-12-22-ordem-da-tela).
 *
 * Função pura, sem DOM: recebe os IDs selecionados (na ordem em que foram
 * marcados) e os IDs do resultado atual na ordem da grade, e devolve a
 * seleção na ordem em que o usuário vê. Quem o filtro esconde não tem
 * posição na tela: vai para o fim, na ordem em que foi marcado.
 */

/**
 * @param {Iterable<string>} selecionados IDs selecionados, na ordem de marcação.
 * @param {Iterable<string>} idsDaTela IDs do resultado atual, na ordem da grade.
 * @returns {string[]} Os selecionados na ordem da tela; os de fora, no fim.
 */
export function ordenarPelaTela(selecionados, idsDaTela) {
  const posicao = new Map([...idsDaTela].map((id, indice) => [id, indice]));
  const naTela = [];
  const fora = [];
  for (const id of selecionados) (posicao.has(id) ? naTela : fora).push(id);
  naTela.sort((a, b) => posicao.get(a) - posicao.get(b));
  return [...naTela, ...fora];
}
