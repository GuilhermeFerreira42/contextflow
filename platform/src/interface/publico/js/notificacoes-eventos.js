/**
 * Notificações — integração (SPEC f7-selecao-resultados-notificacoes, item 3).
 *
 * Regras que ligam a lista ao resto do aplicativo:
 *
 *  - a lista vem sempre do motor; a interface nunca cria notificação;
 *  - clicar marca como lida e abre o destino; a notificação não é excluída
 *    por padrão;
 *  - com "Remover após abrir", a exclusão só acontece DEPOIS que a navegação
 *    termina com sucesso — se ela falhar, a notificação fica;
 *  - sem destino (vídeo removido e histórico limpo), a notificação é apenas
 *    marcada como lida: é ela que explica a indisponibilidade.
 */

export function criarEventosNotificacoes({ armazenamento, painel, abrirVideo, abrirTrabalho }) {
  const emAndamento = new Set();
  let sincronizando = false;
  let repetir = false;

  /**
   * Busca a primeira página do filtro ativo. Com o painel aberto, não desfaz
   * as páginas já carregadas — a não ser que a leitura substitua a lista
   * (troca de filtro).
   */
  async function sincronizar({ substituir = false } = {}) {
    if (sincronizando) {
      repetir = true;
      return;
    }
    sincronizando = true;
    try {
      do {
        repetir = false;
        const pagina = await armazenamento.listar(null, painel.grupo);
        if (painel.aberto && !substituir) painel.mesclar(pagina);
        else painel.definir(pagina);
      } while (repetir);
    } catch (erro) {
      painel.mostrarAviso(`Não foi possível carregar as notificações: ${erro.message}`);
    } finally {
      sincronizando = false;
    }
  }

  async function carregarMais() {
    const cursor = painel.proximoCursor;
    if (!cursor) return;
    try {
      const pagina = await armazenamento.listar(cursor, painel.grupo);
      painel.acrescentar(pagina);
    } catch (erro) {
      painel.mostrarAviso(`Não foi possível carregar mais notificações: ${erro.message}`);
    }
  }

  /** Troca de filtro (SPEC f8, fatia 3): a lista passa a ser a do grupo novo. */
  async function trocarGrupo(novo) {
    if (!painel.trocarGrupo(novo)) return;
    painel.mostrarAviso('');
    await sincronizar({ substituir: true });
  }

  /** `destino`: 'video', 'trabalho' ou `null` (nada a abrir). */
  async function abrir(n, destino) {
    if (emAndamento.has(n.id)) return;
    emAndamento.add(n.id);
    try {
      let marcada = true;
      try {
        await armazenamento.marcarLida(n.id);
        painel.marcarLida(n.id);
      } catch (erro) {
        marcada = false;
        painel.mostrarAviso(`Não foi possível marcar como lida: ${erro.message}`);
      }

      if (!destino) {
        painel.mostrarAviso('Esta notificação não tem destino para abrir. Ela continua na lista, já lida.');
        return;
      }

      let navegou = false;
      try {
        navegou = destino === 'video' ? await abrirVideo(n.videoId) : await abrirTrabalho(n.trabalhoId);
      } catch (erro) {
        painel.mostrarAviso(`Não foi possível abrir o destino: ${erro.message}`);
      }

      if (!navegou) {
        // Falha de navegação: a notificação fica, mesmo com "Remover após abrir".
        if (marcada) painel.mostrarAviso('Não foi possível abrir o destino. A notificação foi mantida.');
        // O destino pode ter deixado de existir: a lista é relida.
        await sincronizar();
        return;
      }

      painel.fechar();
      if (armazenamento.preferencia() !== 'remover') return;
      if (!marcada) return;
      try {
        await armazenamento.remover(n.id);
        painel.removerDaLista(n.id);
      } catch (erro) {
        painel.mostrarAviso(`Não foi possível remover a notificação: ${erro.message}`);
      }
    } finally {
      emAndamento.delete(n.id);
    }
  }

  async function remover(id) {
    if (emAndamento.has(id)) return;
    emAndamento.add(id);
    try {
      await armazenamento.remover(id);
      painel.removerDaLista(id);
      painel.mostrarAviso('');
    } catch (erro) {
      painel.mostrarAviso(`Não foi possível remover a notificação: ${erro.message}`);
    } finally {
      emAndamento.delete(id);
    }
  }

  async function limpar() {
    const confirmado = window.confirm(
      'Remover todas as notificações?\n\nVídeos, resumos, coleções e histórico de importações não são apagados.',
    );
    if (!confirmado) return;
    try {
      await armazenamento.limpar();
      painel.limparLista();
      painel.mostrarAviso('');
    } catch (erro) {
      painel.mostrarAviso(`Não foi possível limpar as notificações: ${erro.message}`);
    }
  }

  return { sincronizar, carregarMais, trocarGrupo, abrir, remover, limpar };
}
