/**
 * Notificações — API e preferência (SPEC f7-selecao-resultados-notificacoes, item 3).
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
    /** Página mais recente primeiro; `cursor` é o id da última da página anterior. */
    listar(cursor = null) {
      const consulta = new URLSearchParams({ limite: String(PAGINA) });
      if (cursor) consulta.set('cursor', cursor);
      return api(`/api/notificacoes?${consulta}`);
    },
    marcarLida: id => api(`/api/notificacoes/${encodeURIComponent(id)}/ler`, { method: 'POST' }),
    remover: id => api(`/api/notificacoes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    limpar: () => api('/api/notificacoes', { method: 'DELETE' }),
  };
}
