import { FASES } from './faixa-atividade.js';

/**
 * Linhas provisórias das importações feitas pela janela "Adicionar link"
 * (F6-B, parte A).
 *
 * Fluxo, na ordem em que o usuário vê:
 *   1. o backend aceita e a janela fecha;
 *   2. a Biblioteca ganha uma LINHA PROVISÓRIA com "Na fila"/"Importando";
 *   3. a cada ciclo da fila a provisória recebe o que o motor já sabe
 *      (título, miniatura, videoId) — sem segunda fila e sem inventar dados;
 *   4. quando o vídeo existe na API, a provisória sai e a linha real ocupa o
 *      lugar que a ordenação manda (reconciliação por `videoId`, sem
 *      duplicar e sem recarregar a lista);
 *   5. em falha, a provisória sai e o aviso aponta Importações.
 *
 * A provisória é só apresentação: quem decide é o trabalho na fila.
 */
export function criarLinhasProvisorias({ api, $, bibliotecaUI, arvoreUI, aoAlterarColecoes, anunciarVideos, avisarJaExistente }) {
  const acompanhamentoProvisorio = new Map();
  const CHAVE_IMPORTACOES = 'contextflow.importacoes-acompanhadas';

  function guardar() {
    try {
      sessionStorage.setItem(CHAVE_IMPORTACOES,
        JSON.stringify([...acompanhamentoProvisorio.values()].map(({ chave, ...item }) => item)));
    } catch { /* A importação segue no motor. */ }
  }

  function seguir(item) {
    const chave = bibliotecaUI.adicionarProvisoria({ ...item, estado: 'na-fila' });
    acompanhamentoProvisorio.set(item.trabalhoId, { ...item, chave });
    guardar();
  }

  /** Trabalhos com linha provisória: a tabela os mostra como acompanhados. */
  function ids() {
    return [...acompanhamentoProvisorio.keys()];
  }

  /** O usuário tirou o trabalho do acompanhamento: a provisória sai. */
  function remover(id) {
    const provisoria = acompanhamentoProvisorio.get(id);
    if (provisoria) bibliotecaUI.removerProvisoria(provisoria.chave);
    acompanhamentoProvisorio.delete(id);
    guardar();
  }

  /** Recarregar a aba: as provisórias voltam a ser seguidas. */
  function restaurar() {
    try {
      const itens = JSON.parse(sessionStorage.getItem(CHAVE_IMPORTACOES) ?? '[]');
      if (Array.isArray(itens)) {
        for (const item of itens) if (typeof item?.trabalhoId === 'string') seguir(item);
      }
    } catch { /* Estado da aba indisponível. */ }
  }

  /**
   * Aplica ao estado da linha provisória o que o trabalho já sabe.
   *
   * Chamada a cada ciclo do polling (milissegundos de diferença, não uma segunda
   * fonte de dados). Quando o trabalho termina, a linha sai e — se deu certo —
   * o vínculo de coleção é feito aqui, porque `videoId` só existe no fim.
   */
  async function sincronizar(ativos) {
    for (const t of ativos ?? []) {
      const acompanhamento = acompanhamentoProvisorio.get(t.id);
      if (!acompanhamento) continue;
      bibliotecaUI.atualizarProvisoria(acompanhamento.chave, {
        estado: t.estado,
        fase: t.fase ? (FASES[t.fase] ?? t.fase) : null,
        progresso: typeof t.progresso === 'number' ? t.progresso : null,
        titulo: t.titulo ?? t.resultado?.video?.titulo ?? null,
        videoId: t.videoId ?? t.resultado?.video?.id ?? null,
        canalNome: t.resultado?.video?.canalNome ?? null,
        duracaoSegundos: t.resultado?.video?.duracaoSegundos ?? null,
        miniaturaUrl: t.resultado?.video?.miniaturaUrl ?? null,
      });
    }
  }

  /**
   * O trabalho terminou. Devolve `true` quando havia linha provisória para
   * reconciliar; `false` quando o trabalho não era acompanhado por aqui (a
   * quem chama cabe inserir o vídeo, se houver).
   */
  async function reconciliar(t) {
    const acompanhamento = acompanhamentoProvisorio.get(t.id);
    if (!acompanhamento) return false;
    acompanhamentoProvisorio.delete(t.id);
    guardar();

    const videoId = t.videoId ?? t.resultado?.video?.id ?? null;
    if (t.estado === 'concluido' && videoId) {
      // Deu certo: a linha real passa a existir. O vínculo de coleção é feito
      // agora porque o vídeo só existe agora — e a FALHA é reportada, em vez de
      // engolida (o `catch` vazio anterior escondia um contrato errado).
      if (acompanhamento.colecaoId) {
        try {
          await api(`/api/colecoes/${encodeURIComponent(acompanhamento.colecaoId)}/videos`, {
            method: 'POST',
            // Contrato real: `{ videoIds: string[] }` (a rota valida o array).
            body: JSON.stringify({ videoIds: [videoId] }),
          });
          // SPEC 2026-12-23: o vínculo é uma mudança de coleção — a aplicação
          // atualiza árvore, opções e janela de uma vez. Sem callback, vale o
          // que cada módulo fazia por conta própria.
          if (aoAlterarColecoes) await aoAlterarColecoes();
          else {
            bibliotecaUI.recarregarOpcoes?.();
            void arvoreUI.carregar({ recarregarColecoes: true });
          }
        } catch (erro) {
          $('#resultado-biblioteca').textContent =
            `Vídeo importado, mas não entrou na coleção: ${erro.message}`;
        }
      }
      // A provisória sai quando a linha real entra no lugar que a ordenação
      // manda (SPEC f8, fatia 1) — sem recarregar a lista. A deduplicação por
      // `videoId` evita piscar uma linha a menos no intervalo.
      bibliotecaUI.atualizarProvisoria(acompanhamento.chave, { estado: 'concluido', videoId });
      await anunciarVideos([{ videoId, titulo: t.resultado?.video?.titulo ?? t.titulo }]);
      bibliotecaUI.removerProvisoria(acompanhamento.chave);
      const aviso = $('#resultado-biblioteca');
      const naFila = 'Importação na fila. A linha provisória está no topo da Biblioteca.';
      if (t.classificacao === 'ja-existente') {
        /*
         * SPEC f8, fatia 3: o vídeo já estava na Biblioteca — a lista não
         * ganhou linha nova. O aviso diz isso e oferece "Abrir na Biblioteca".
         */
        avisarJaExistente?.({ videoId, titulo: t.resultado?.video?.titulo ?? t.titulo });
        if (aviso.textContent === naFila) {
          aviso.textContent = '';
          delete aviso.dataset.tipo;
        }
      } else if (!acompanhamentoProvisorio.size && aviso.textContent === naFila) {
        aviso.textContent = '';
        delete aviso.dataset.tipo;
      }
    } else {
      // Falhou/cancelou: sai a provisória (o registro fica em Importações) e o
      // usuário é avisado, sem modal e sem tirá-lo da tela.
      bibliotecaUI.removerProvisoria(acompanhamento.chave);
      const aviso = $('#resultado-biblioteca');
      if (t.videoIdBiblioteca) {
        // Vídeo gravado sem legenda: entrou na Biblioteca, parcial, com motivo.
        aviso.textContent = `O vídeo entrou na Biblioteca sem transcrição: ${t.resultado?.transcricao?.motivo ?? t.erro ?? 'veja os detalhes em Importações.'}`;
        await anunciarVideos([{ videoId: t.videoIdBiblioteca, titulo: t.resultado?.video?.titulo ?? t.titulo }]);
      } else {
        // Nada entrou na Biblioteca: a lista não tem o que atualizar.
        aviso.textContent = t.estado === 'cancelado'
          ? 'Importação cancelada. O registro continua em Importações.'
          : `A importação falhou: ${t.erro ?? 'veja os detalhes em Importações.'}`;
      }
    }
    return true;
  }

  return { seguir, ids, remover, restaurar, sincronizar, reconciliar };
}
