/**
 * Ações de leitura da Biblioteca — SPEC 2026-12-20, grupos 3 e 4.
 *
 * O motor decide o que é "lido" e grava; a interface pede e mostra o que ele
 * devolveu. O indicador da linha nunca é mudado antes da confirmação do
 * motor: quem aplica o estado é `aplicar` (a grade), chamado só com o que o
 * motor gravou — ou com o que ele tem gravado, quando a gravação falha.
 *
 * As mensagens de leitura não podem deslocar a grade (`#resultado-biblioteca`
 * ocupa 27 px quando recebe texto): elas vão para um aviso flutuante sobre a
 * área da lista, que some sozinho.
 */

/** Motivo legível: falha de rede não chega com mensagem em português. */
function motivo(erro) {
  if (erro?.name === 'TypeError') return 'o motor não respondeu';
  return erro?.message || 'erro desconhecido';
}

/**
 * Aviso flutuante (`#aviso-leitura`, `role="status"`).
 *
 * A região fica sempre na árvore de acessibilidade (só a visibilidade muda),
 * para o texto ser anunciado quando aparece. A posição é calculada a partir da
 * área da grade: o aviso fica sobre ela, sem participar do fluxo.
 */
function criarAviso() {
  const el = document.querySelector('#aviso-leitura');
  let timer = null;

  const posicionar = () => {
    if (!el || el.dataset.visivel !== 'sim') return;
    const area = document.querySelector('#biblioteca-viewport')?.getBoundingClientRect();
    // Biblioteca fora da tela: fica no rodapé da janela (posição do CSS).
    if (!area?.width) return;
    el.style.left = `${Math.round(area.left + area.width / 2)}px`;
    el.style.bottom = `${Math.round(window.innerHeight - area.bottom + 20)}px`;
  };
  window.addEventListener('resize', posicionar);

  return {
    mostrar(texto, { tipo = 'info', duracaoMs } = {}) {
      if (!el) return;
      el.textContent = texto;
      el.dataset.tipo = tipo;
      el.dataset.visivel = 'sim';
      posicionar();
      clearTimeout(timer);
      timer = setTimeout(() => { delete el.dataset.visivel; }, duracaoMs ?? (tipo === 'erro' ? 10000 : 6000));
    },
    ocultar() {
      if (!el) return;
      clearTimeout(timer);
      delete el.dataset.visivel;
    },
  };
}

/**
 * @param {object} opcoes
 * @param {(caminho: string, opcoes?: object) => Promise<any>} opcoes.api
 * @param {(videoId: string, lidoEm: string | null) => Promise<void>|void} opcoes.aplicar
 *        Aplica na grade o estado devolvido pelo motor.
 */
export function criarLeitura({ api, aplicar }) {
  const aviso = criarAviso();

  /**
   * Grava o estado de leitura de um vídeo. Devolve `true` só quando o motor
   * confirmou a gravação.
   */
  async function definir(videoId, lido) {
    try {
      const resposta = await api(`/api/biblioteca/${encodeURIComponent(videoId)}/lido`, {
        method: 'PATCH',
        body: JSON.stringify({ lido }),
      });
      await aplicar(videoId, resposta.lidoEm ?? null);
      return true;
    } catch (erro) {
      await reconciliar(videoId, lido, erro);
      return false;
    }
  }

  /**
   * A gravação falhou: o indicador passa a mostrar o que o motor tem gravado
   * (leitura do vídeo). Se a leitura também falhar, a mensagem diz que o
   * estado não pôde ser confirmado.
   */
  async function reconciliar(videoId, lido, erro) {
    const acao = lido ? 'marcar como lido' : 'marcar como não lido';
    try {
      const video = await api(`/api/biblioteca/${encodeURIComponent(videoId)}`);
      const gravado = video?.lidoEm ?? null;
      await aplicar(videoId, gravado);
      if ((gravado !== null) === lido) {
        aviso.mostrar(`A gravação não foi confirmada, mas o vídeo consta como ${lido ? 'lido' : 'não lido'}.`, { tipo: 'erro' });
      } else {
        aviso.mostrar(`Não foi possível ${acao}: ${motivo(erro)}`, { tipo: 'erro' });
      }
    } catch {
      aviso.mostrar(`Não foi possível ${acao} e o estado de leitura não pôde ser confirmado: ${motivo(erro)}`, { tipo: 'erro' });
    }
  }

  return { definir, aviso };
}
