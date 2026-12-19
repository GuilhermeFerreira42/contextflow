/**
 * Categorias de resultado de um item de playlist/lote — apresentação.
 *
 * A CLASSIFICAÇÃO é do motor: o item chega com `classificacao`, decidida por
 * `classificarTrabalho` a partir do que realmente aconteceu com o vídeo. Aqui
 * só há rótulo, cor do selo e a chave do contador. Uma fonte só para a tabela
 * de Importações, para o cartão de acompanhamento e para a faixa de atividade
 * da Biblioteca: três cópias divergiriam na primeira alteração.
 *
 * `estado` é a cor do selo (apresentação); `id` é a categoria (dado).
 */

/*
 * Ordem de apresentação (SPEC f8, fatia 3): os contadores que o proprietário
 * pediu — adicionados, já existiam, atualizados, falharam — e, depois, as
 * ressalvas que explicam o evento "parcial": sem legenda e cancelados.
 */
export const RESULTADOS = [
  { id: 'na-fila', rotulo: 'Na fila', singular: 'na fila', plural: 'na fila', estado: 'na-fila', contador: 'naFila' },
  { id: 'executando', rotulo: 'Processando', singular: 'processando', plural: 'processando', estado: 'processando', contador: 'executando' },
  { id: 'adicionado', rotulo: 'Adicionado', singular: 'adicionado', plural: 'adicionados', estado: 'pronto', contador: 'adicionados' },
  { id: 'ja-existente', rotulo: 'Já estava na Biblioteca', singular: 'já existia', plural: 'já existiam', estado: 'pronto', contador: 'jaExistentes' },
  { id: 'atualizado', rotulo: 'Atualizado', singular: 'atualizado', plural: 'atualizados', estado: 'pronto', contador: 'atualizados' },
  { id: 'falhou', rotulo: 'Falhou', singular: 'falha', plural: 'falhas', estado: 'erro', contador: 'falhos' },
  { id: 'sem-legenda', rotulo: 'Sem legenda', singular: 'sem legenda', plural: 'sem legenda', estado: 'parcial', contador: 'semLegenda' },
  { id: 'cancelado', rotulo: 'Cancelado', singular: 'cancelado', plural: 'cancelados', estado: 'cancelado', contador: 'cancelados' },
];

const POR_ID = new Map(RESULTADOS.map((r) => [r.id, r]));
/** Motor anterior à classificação: o estado do trabalho é tudo o que existe. */
const POR_ESTADO = { 'na-fila': 'na-fila', executando: 'executando', falhou: 'falhou', cancelado: 'cancelado', concluido: 'adicionado' };

/** Categoria de um item; `null` quando não é item (pai de playlist/lote, resumo). */
export function resultadoDoItem(item) {
  if (!item) return null;
  const id = item.classificacao ?? (item.paiId ? POR_ESTADO[item.estado] : null);
  return POR_ID.get(id) ?? null;
}

/** Itens que já terminaram: o que não está na fila nem em execução. */
export function terminados(contadores) {
  const c = contadores ?? {};
  return (c.total ?? 0) - (c.naFila ?? 0) - (c.executando ?? 0);
}

/** "3 sem legenda · 1 falha" — só as categorias com contagem, na ordem de apresentação. */
export function resumoCategorias(contadores, { comFila = false } = {}) {
  const c = contadores ?? {};
  return RESULTADOS
    .filter((r) => comFila || !['na-fila', 'executando'].includes(r.id))
    .map((r) => [Number(c[r.contador] ?? 0), r])
    .filter(([n]) => n > 0)
    .map(([n, r]) => `${n} ${n === 1 ? r.singular : r.plural}`)
    .join(' · ');
}

/**
 * Números do lote para a faixa de atividade: "3 de 6 adicionados, 1 já existia".
 * Só as categorias com contagem aparecem, na ordem em que o usuário as entende.
 * SPEC f8, fatia 3: "adicionados" (o número já contava só os adicionados; o
 * rótulo "importados" incluía quem já existia na leitura).
 */
export function numerosDoLote(contadores) {
  const c = contadores ?? {};
  const total = Number(c.total ?? 0);
  if (total <= 0) return '';
  const partes = [`${Number(c.adicionados ?? 0)} de ${total} adicionados`];
  const jaExistentes = Number(c.jaExistentes ?? 0);
  if (jaExistentes > 0) partes.push(`${jaExistentes} ${jaExistentes === 1 ? 'já existia' : 'já existiam'}`);
  const atualizados = Number(c.atualizados ?? 0);
  if (atualizados > 0) partes.push(`${atualizados} ${atualizados === 1 ? 'atualizado' : 'atualizados'}`);
  const falhos = Number(c.falhos ?? 0);
  if (falhos > 0) partes.push(`${falhos} ${falhos === 1 ? 'falhou' : 'falharam'}`);
  return partes.join(', ');
}

/** "Lendo playlist · 12 itens encontrados" — enquanto o total não é conhecido. */
export function lendoPlaylist(contadores) {
  const n = Number(contadores?.total ?? 0);
  return `Lendo playlist · ${n} ${n === 1 ? 'item encontrado' : 'itens encontrados'}`;
}

const ROTULOS_RESUMO_AUTOMATICO = {
  'na-fila': 'Resumo automático na fila.',
  executando: 'Resumo automático em execução.',
  pronto: 'Resumo automático pronto.',
  cancelado: 'Resumo automático cancelado.',
  desconhecido: 'Resumo automático: o trabalho de resumo saiu do histórico.',
};

/**
 * Linha do resumo automático. Ele tem resultado próprio: nunca transforma uma
 * importação bem-sucedida em falha, e o motivo de não ter sido gerado aparece.
 */
export function textoResumoAutomatico(resultado) {
  if (!resultado) return null;
  if (resultado.estado === 'nao-gerado') return resultado.mensagem ?? 'Resumo automático não gerado.';
  if (resultado.estado === 'falhou') return `Resumo automático falhou: ${resultado.mensagem ?? 'veja o trabalho de resumo.'}`;
  return ROTULOS_RESUMO_AUTOMATICO[resultado.estado] ?? `Resumo automático: ${resultado.estado}.`;
}
