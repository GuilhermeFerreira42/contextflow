/**
 * Ações de leitura da Biblioteca — SPEC 2026-12-20, grupos 3 e 4.
 *
 * O motor decide o que é "lido" e grava; a interface pede e mostra o que ele
 * devolveu. O indicador da linha nunca é mudado antes da confirmação do
 * motor: quem aplica o estado é a grade (`aplicar`, `aplicarLote`), chamada só
 * com o que o motor gravou — ou com o que ele tem gravado, quando a gravação
 * falha.
 *
 * As mensagens de leitura não podem deslocar a grade (`#resultado-biblioteca`
 * ocupa 27 px quando recebe texto): elas vão para um aviso flutuante sobre a
 * área da lista, que some sozinho.
 */

/** Teto de IDs por requisição — o mesmo das outras ações em lote da barra. */
const BLOCO_LOTE = 5000;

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
 *        Aplica na grade o estado devolvido pelo motor (um vídeo).
 * @param {(definidos: {videoId: string, lidoEm: string | null}[]) => Promise<void>|void} [opcoes.aplicarLote]
 *        Aplica na grade o estado devolvido pelo motor (um bloco do lote).
 * @param {() => Promise<void>|void} [opcoes.reler]
 *        Releitura silenciosa da lista, para reconciliar o que não pôde ser
 *        confirmado.
 */
export function criarLeitura({ api, aplicar, aplicarLote, reler }) {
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

  /**
   * Grava o estado de leitura de vários vídeos (SPEC 2026-12-20, §3.4). O
   * estado pedido vale para TODOS: ninguém é invertido. Os IDs vão em blocos
   * de 5.000, e o que o motor confirmou é aplicado na grade à medida que cada
   * bloco responde — um bloco que falha não desfaz o que já foi confirmado.
   *
   * Devolve o que foi confirmado (`definidos`), o que o motor recusou
   * (`falhas`) e o que não pôde ser confirmado (`naoConfirmados`).
   */
  async function definirLote(ids, lido) {
    const total = ids.length;
    const definidos = [];
    const falhas = [];
    const naoConfirmados = [];
    const motivos = [];
    if (total) {
      for (let inicio = 0; inicio < total; inicio += BLOCO_LOTE) {
        const bloco = ids.slice(inicio, inicio + BLOCO_LOTE);
        try {
          const resposta = await api('/api/biblioteca/lido', { method: 'POST', body: JSON.stringify({ ids: bloco, lido }) });
          // Sem saber o que foi gravado, o bloco inteiro é dado como não confirmado.
          if (!resposta || !Array.isArray(resposta.definidos)) throw new Error('resposta inesperada do motor');
          await aplicarLote?.(resposta.definidos);
          definidos.push(...resposta.definidos);
          for (const falha of resposta.falhas ?? []) falhas.push(falha);
        } catch (erro) {
          naoConfirmados.push(...bloco);
          motivos.push(motivo(erro));
        }
      }
    }
    // O estado desses IDs é desconhecido (a resposta não chegou, ou chegou sem
    // dizer o que foi gravado): a lista é relida de forma silenciosa.
    if (naoConfirmados.length) await reler?.();
    if (total) {
      const houveFalha = falhas.length > 0 || naoConfirmados.length > 0;
      aviso.mostrar(mensagemDoLote({ lido, total, processados: definidos.length, falhas, naoConfirmados, motivos }), { tipo: houveFalha ? 'erro' : 'info' });
    }
    return { lido, total, processados: definidos.length, definidos, falhas, naoConfirmados };
  }

  return { definir, definirLote, aviso };
}

/** "1 vídeo" / "N vídeos". */
const videos = n => (n === 1 ? '1 vídeo' : `${n} vídeos`);

/**
 * Resultado do lote, dito de forma compreensível (SPEC 2026-12-20, §3.4):
 * quantos ficaram no estado pedido, quantos o motor recusou e por quê, e
 * quantos não puderam ser confirmados.
 */
function mensagemDoLote({ lido, total, processados, falhas, naoConfirmados, motivos }) {
  const partes = [];
  if (processados > 0) {
    const estado = lido ? 'lido' : 'não lido';
    const plural = processados === 1 ? '' : 's';
    partes.push(processados === total
      ? `${videos(total)} ${processados === 1 ? 'marcado' : 'marcados'} como ${estado}${plural}.`
      : `${processados} de ${videos(total)} ${processados === 1 ? 'marcado' : 'marcados'} como ${estado}${plural}.`);
  }
  if (falhas.length) {
    partes.push(`${falhas.length} não ${falhas.length === 1 ? 'pôde' : 'puderam'} ser ${falhas.length === 1 ? 'marcado' : 'marcados'}: ${falhas[0].mensagem}.`);
  }
  if (naoConfirmados.length) {
    partes.push(`Não foi possível confirmar a leitura de ${videos(naoConfirmados.length)}: ${motivos[0]}.`);
  }
  return partes.join(' ');
}
