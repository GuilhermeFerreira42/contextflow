/**
 * Seleção da Biblioteca por ID (SPEC f7-selecao-resultados-notificacoes, item 1).
 *
 * A seleção é um conjunto explícito de IDs — não um predicado e não as linhas
 * desenhadas. Por isso sobrevive à rolagem e à ordenação, mantém o
 * comportamento já entregue de incluir IDs fora do filtro atual e nunca
 * auto-seleciona resultados novos depois de uma troca de filtro.
 *
 * "Selecionar todos os resultados" pede ao servidor os IDs do conjunto inteiro
 * da consulta atual (`GET /api/biblioteca/ids`, mesmos filtros da lista).
 * Nenhuma linha, miniatura ou resumo é carregado por causa da seleção: o DOM
 * continua com a mesma janela virtual de antes.
 *
 * A caixa do cabeçalho tem o mesmo escopo do botão. O estado dela é exato:
 *  - `desmarcado`: nenhum resultado da consulta está selecionado;
 *  - `marcado`: todos os resultados da consulta estão selecionados;
 *  - `indeterminado`: alguns.
 * Quando o conjunto completo ainda não é conhecido (resultado maior que a
 * parte carregada) e há algo selecionado, os IDs são buscados uma vez por
 * consulta, em segundo plano, e o estado é refeito.
 *
 * A ordem de iteração do conjunto é a ordem de marcação. Para copiar e
 * exportar vale outra ordem, a da tela (SPEC 2026-12-22-ordem-da-tela):
 * `idsNaOrdemDaTela()` devolve a seleção na ordem em que a grade mostra.
 */
import { ordenarPelaTela } from './ordem-da-tela.js';

/** Parâmetros que não fazem parte do filtro (não mudam o conjunto de resultados). */
const FORA_DO_FILTRO = ['limite', 'ordenacao', 'ordenacaoDirecao', 'cursor'];

export function criarSelecao({ api, aoMudar }) {
  const selecionados = new Set();
  /** IDs completos da consulta atual, quando conhecidos. */
  let resultado = null;
  let chaveAtual = '';
  let filtroAtual = new URLSearchParams();
  let idsCarregados = [];
  let totalAtual = 0;
  /** Buscas de IDs em segundo plano, uma por consulta. */
  const emVoo = new Map();
  let carregandoTodos = false;

  const notificar = () => {
    aoMudar?.();
    talvezBuscarResultado();
  };

  const chaveDe = (parametros) => {
    const p = new URLSearchParams(parametros);
    for (const nome of FORA_DO_FILTRO) p.delete(nome);
    const pares = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return pares.map(([nome, valor]) => `${nome}=${valor}`).join('&');
  };

  /** Busca os IDs da consulta, sem aplicar nada. */
  async function buscarIds(parametros) {
    const p = new URLSearchParams(parametros);
    for (const nome of FORA_DO_FILTRO) p.delete(nome);
    const resposta = await api(`/api/biblioteca/ids?${p}`);
    const ids = Array.isArray(resposta?.ids) ? resposta.ids : [];
    return { ids, total: Number(resposta?.total ?? ids.length) };
  }

  /**
   * Busca os IDs da consulta na ordem da tela: os mesmos filtros, mais a
   * ordenação da grade (que `buscarIds` deixa de fora porque não muda o
   * conjunto). O motor devolve esses IDs na ordem da listagem.
   */
  async function buscarIdsOrdenados(parametros) {
    const p = new URLSearchParams(parametros);
    for (const nome of FORA_DO_FILTRO) if (nome !== 'ordenacao' && nome !== 'ordenacaoDirecao') p.delete(nome);
    const resposta = await api(`/api/biblioteca/ids?${p}`);
    const ids = Array.isArray(resposta?.ids) ? resposta.ids : [];
    return { ids, total: Number(resposta?.total ?? ids.length) };
  }

  /** Quantos resultados da consulta atual estão selecionados. */
  function contarNoResultado() {
    if (!resultado) return 0;
    let n = 0;
    for (const id of resultado.ids) if (selecionados.has(id)) n++;
    return n;
  }

  /**
   * Estado da caixa do cabeçalho. Sem seleção, é `desmarcado` sem consultar
   * nada. Com seleção e conjunto desconhecido, é `indeterminado` até a busca
   * em segundo plano terminar (nunca apresenta "todos" sem ter todos).
   */
  function estadoCabecalho() {
    if (!selecionados.size) return 'desmarcado';
    if (!resultado) return 'indeterminado';
    const noResultado = contarNoResultado();
    if (noResultado === 0) return 'desmarcado';
    return noResultado === resultado.ids.length ? 'marcado' : 'indeterminado';
  }

  /** Garante os IDs da consulta atual quando o estado depende deles. */
  function talvezBuscarResultado() {
    if (resultado || !selecionados.size || emVoo.has(chaveAtual)) return;
    if (idsCarregados.length >= totalAtual) return;
    const chave = chaveAtual;
    const parametros = filtroAtual;
    emVoo.set(chave, buscarIds(parametros).then(({ ids, total }) => {
      if (chave !== chaveAtual) return;
      resultado = { chave, ids, total };
      notificar();
    }).catch(() => {
      /* Sem os IDs, o estado permanece indeterminado; a próxima mudança tenta de novo. */
    }).finally(() => emVoo.delete(chave)));
  }

  /**
   * Informa qual é a consulta atual e o que já está carregado. Chamado depois
   * de cada carga da lista. `idsCarregados` são os IDs reais já em memória.
   */
  function definirConsulta(parametros, ids, total) {
    const chave = chaveDe(parametros);
    const mudou = chave !== chaveAtual;
    chaveAtual = chave;
    filtroAtual = new URLSearchParams(parametros);
    idsCarregados = ids;
    totalAtual = total;
    if (mudou) resultado = null;
    if (ids.length >= total) resultado = { chave, ids: [...ids], total };
    else if (resultado && resultado.ids.length !== total) resultado = null;
    notificar();
  }

  /** Seleciona todos os resultados da consulta atual. */
  async function selecionarTodos() {
    if (carregandoTodos) return { ok: false, motivo: 'ocupado' };
    const chave = chaveAtual;
    const parametros = filtroAtual;
    carregandoTodos = true;
    notificar();
    try {
      const { ids, total } = await buscarIds(parametros);
      // A consulta mudou durante a busca: a resposta antiga não vale para o
      // resultado novo e nada é apresentado como concluído.
      if (chave !== chaveAtual) return { ok: false, motivo: 'consulta_mudou' };
      for (const id of ids) selecionados.add(id);
      resultado = { chave, ids, total };
      return { ok: true, ids };
    } catch (erro) {
      return { ok: false, motivo: 'falha', mensagem: erro.message };
    } finally {
      carregandoTodos = false;
      notificar();
    }
  }

  /** Desmarca os resultados da consulta atual; a seleção de fora do filtro fica. */
  async function desmarcarResultados() {
    if (carregandoTodos) return { ok: false, motivo: 'ocupado' };
    const chave = chaveAtual;
    carregandoTodos = true;
    notificar();
    try {
      let ids;
      if (resultado) ids = resultado.ids;
      else {
        const busca = await buscarIds(filtroAtual);
        if (chave !== chaveAtual) return { ok: false, motivo: 'consulta_mudou' };
        ids = busca.ids;
        resultado = { chave, ids, total: busca.total };
      }
      for (const id of ids) selecionados.delete(id);
      return { ok: true, ids };
    } catch (erro) {
      return { ok: false, motivo: 'falha', mensagem: erro.message };
    } finally {
      carregandoTodos = false;
      notificar();
    }
  }

  /** Caixa do cabeçalho e botão: marcado desmarca os resultados; senão, seleciona todos. */
  async function alternarResultados() {
    return estadoCabecalho() === 'marcado' ? desmarcarResultados() : selecionarTodos();
  }

  return {
    /** Conjunto de IDs selecionados (leitura). As mutações passam pelos métodos. */
    ids: selecionados,
    tamanho: () => selecionados.size,
    tem: (id) => selecionados.has(id),
    marcar(id) { if (!selecionados.has(id)) { selecionados.add(id); notificar(); } },
    desmarcar(id) { if (selecionados.delete(id)) notificar(); },
    marcarVarios(lista) {
      let mudou = false;
      for (const id of lista) if (!selecionados.has(id)) { selecionados.add(id); mudou = true; }
      if (mudou) notificar();
    },
    desmarcarVarios(lista) {
      let mudou = false;
      for (const id of lista) if (selecionados.delete(id)) mudou = true;
      if (mudou) notificar();
    },
    limpar() { if (selecionados.size) { selecionados.clear(); notificar(); } },
    /**
     * Os IDs selecionados na ordem da tela (SPEC 2026-12-22-ordem-da-tela):
     * quem está no resultado atual entra na posição em que aparece na grade;
     * quem ficou fora do filtro vai para o fim, na ordem em que foi marcado.
     * Com menos de dois selecionados não há o que ordenar: nada é pedido ao
     * motor. A seleção não é alterada.
     */
    async idsNaOrdemDaTela() {
      const ids = [...selecionados];
      if (ids.length < 2) return ids;
      const { ids: daTela } = await buscarIdsOrdenados(filtroAtual);
      return ordenarPelaTela(ids, daTela);
    },
    carregando: () => carregandoTodos,
    definirConsulta,
    estadoCabecalho,
    selecionarTodos,
    desmarcarResultados,
    alternarResultados,
  };
}
