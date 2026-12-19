/**
 * Notificações — API e preferência (SPEC f7-selecao-resultados-notificacoes, item 3;
 * SPEC f8, fatia 3: filtro por grupo).
 *
 * O motor é a fonte da verdade: a lista, a leitura e a remoção são as rotas
 * de `/api/notificacoes`. A única coisa guardada no navegador é a preferência
 * "Manter após abrir" / "Remover após abrir", que é por navegador.
 */

const CHAVE_PREFERENCIA = 'contextflow.notificacoes.preferencia';
const PAGINA = 20;

/** "manter" é o padrão — inclusive quando o armazenamento local não está disponível. */
function lerPreferencia() {
  try {
    return localStorage.getItem(CHAVE_PREFERENCIA) === 'remover' ? 'remover' : 'manter';
  } catch {
    return 'manter';
  }
}

export function criarArmazenamentoNotificacoes({ api }) {
  return {
    pagina: PAGINA,
    preferencia: lerPreferencia,
    definirPreferencia(valor) {
      const preferencia = valor === 'remover' ? 'remover' : 'manter';
      try {
        localStorage.setItem(CHAVE_PREFERENCIA, preferencia);
      } catch {
        // Sem armazenamento local, a preferência vale só para esta sessão.
      }
      return preferencia;
    },
    /**
     * Página mais recente primeiro; `cursor` é o id da última da página anterior.
     * `grupo` (`importacoes` | `resumos`) é o filtro do motor; a resposta volta
     * marcada com o grupo pedido, para a lista descartar uma leitura antiga.
     */
    async listar(cursor = null, grupo = null) {
      const consulta = new URLSearchParams({ limite: String(PAGINA) });
      if (cursor) consulta.set('cursor', cursor);
      const filtrado = grupo === 'importacoes' || grupo === 'resumos';
      if (filtrado) consulta.set('grupo', grupo);
      const pagina = await api(`/api/notificacoes?${consulta}`);
      return {
        ...pagina,
        grupo: filtrado ? grupo : 'todas',
        naoLidasPorGrupo: pagina.naoLidasPorGrupo ?? { importacoes: 0, resumos: 0 },
      };
    },
    marcarLida: id => api(`/api/notificacoes/${encodeURIComponent(id)}/ler`, { method: 'POST' }),
    remover: id => api(`/api/notificacoes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    limpar: () => api('/api/notificacoes', { method: 'DELETE' }),
  };
}
