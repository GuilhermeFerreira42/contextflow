import { terminados } from './resultados-importacao.js';

/**
 * Entradas na Biblioteca (SPEC f6, item 4; SPEC f8, fatia 1).
 *
 * Cada item de playlist/lote entra na Biblioteca assim que termina de gravar,
 * enquanto os demais continuam processando. A cada ciclo da fila, os itens
 * finalizados que ainda não tínhamos visto são entregues à Biblioteca, que
 * insere a linha no lugar que a ordenação manda — sem recarregar a lista, sem
 * mexer em filtro, ordenação, seleção ou posição de leitura.
 *
 * O que não aparece na tela é avisado, sem limpar nada:
 *  - vídeo que o filtro atual esconde → "Abrir na Biblioteca" (abre o painel
 *    do vídeo pelo id);
 *  - vídeo fora da área visível → "Mostrar" (leva até a linha);
 *  - vídeo que já estava na Biblioteca (SPEC f8, fatia 3) → "Abrir na
 *    Biblioteca" (abre o painel do vídeo).
 */
export function criarEntradasBiblioteca({ api, $, bibliotecaUI, painelUI, mostrarTela, aoEntrarVideos }) {
  const entradasVistas = new Map();      // trabalhoId -> ids de itens já anunciados
  const assinaturasEntradas = new Map(); // trabalhoId -> contagem já consultada
  const foraDaTela = new Map();          // vídeo novo que o usuário ainda não viu
  let escondido = null;                  // último vídeo escondido pelo filtro
  let jaExistente = null;                // vídeo que já estava na Biblioteca (SPEC f8, fatia 3)
  let anunciando = false;
  let quadroRolagem = null;

  function fecharAviso() {
    const caixa = $('#aviso-entrada-biblioteca');
    if (caixa) caixa.hidden = true;
    foraDaTela.clear();
    escondido = null;
    jaExistente = null;
  }

  /**
   * SPEC f8, fatia 3: a importação terminou para um vídeo que já estava na
   * Biblioteca. A lista não ganhou linha nova; o aviso diz isso e oferece
   * "Abrir na Biblioteca", que abre o painel de leitura do vídeo.
   */
  function avisarJaExistente({ videoId, titulo }) {
    if (!videoId) return;
    foraDaTela.clear();
    escondido = null;
    jaExistente = { videoId, titulo: titulo ?? null };
    desenharAviso();
  }

  /** Texto e ações do aviso seguem o que está pendente. */
  function desenharAviso() {
    const caixa = $('#aviso-entrada-biblioteca');
    if (!caixa) return;
    const abrir = $('#abrir-entrada-biblioteca');
    const mostrar = $('#mostrar-entrada-biblioteca');
    const n = foraDaTela.size;
    if (!escondido && !n && !jaExistente) {
      caixa.hidden = true;
      delete caixa.dataset.videoId;
      return;
    }
    const partes = [];
    if (n === 1) {
      const [video] = foraDaTela.values();
      partes.push(`${video.titulo ? `“${video.titulo}”` : 'Um vídeo novo'} entrou na Biblioteca, fora da área visível.`);
    } else if (n > 1) {
      partes.push(`${n} vídeos novos entraram na Biblioteca, fora da área visível.`);
    }
    if (escondido) {
      partes.push(`${escondido.titulo ? `“${escondido.titulo}”` : 'Um vídeo novo'} entrou na Biblioteca, mas o filtro atual não o mostra.`);
    }
    if (jaExistente) {
      partes.push(`${jaExistente.titulo ? `“${jaExistente.titulo}”` : 'O vídeo'} já estava na Biblioteca.`);
    }
    $('#aviso-entrada-texto').textContent = partes.join(' ');
    // "Abrir na Biblioteca" abre o painel do vídeo: o escondido pelo filtro ou
    // o que já existia.
    const alvoAbrir = escondido ?? jaExistente;
    if (alvoAbrir) caixa.dataset.videoId = alvoAbrir.videoId;
    else delete caixa.dataset.videoId;
    if (abrir) abrir.hidden = !alvoAbrir;
    if (mostrar) mostrar.hidden = !n;
    caixa.hidden = false;
  }

  /**
   * Entrega vídeos recém-chegados à Biblioteca e atualiza os avisos.
   * `novos` = [{ videoId, titulo }]. Devolve o resultado de `inserirVideos`.
   */
  async function registrarVideos(novos) {
    const ids = (novos ?? []).map((n) => n.videoId).filter(Boolean);
    if (!ids.length) return null;
    const resultado = await bibliotecaUI.inserirVideos(ids);
    // A lista recarregou: ela já mostra tudo o que passou pelo filtro.
    if (!resultado || resultado.recarregou) return resultado;
    for (const video of resultado.foraDaTela) foraDaTela.set(video.id, video);
    if (resultado.escondidos.length) escondido = resultado.escondidos.at(-1);
    desenharAviso();
    if (resultado.novos.length) aoEntrarVideos?.(resultado.novos.length);
    return resultado;
  }

  async function anunciarEntradas(trabalhos) {
    const pais = (trabalhos ?? []).filter((t) => ['importar-playlist', 'importar-lote'].includes(t.tipo) && t.contadores);
    if (!pais.length || anunciando) return;
    anunciando = true;
    try {
      const novos = [];
      for (const t of pais) {
        const assinatura = `${t.contadores.total}:${terminados(t.contadores)}`;
        if (assinaturasEntradas.get(t.id) === assinatura) continue;
        assinaturasEntradas.set(t.id, assinatura);
        let vistos = entradasVistas.get(t.id);
        if (!vistos) { vistos = new Set(); entradasVistas.set(t.id, vistos); }
        try {
          /*
           * Os itens vêm do que terminou por último para o primeiro. Mais de
           * 100 podem terminar entre dois ciclos da fila, então a leitura
           * pagina até alcançar um item já visto — e não além disso.
           */
          let cursor = null;
          for (let pagina = 0; pagina < 20; pagina++) {
            const url = `/api/trabalhos/${t.id}/itens?ordem=finalizados&limite=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
            const lote = await api(url);
            let alcancouVisto = false;
            for (const item of lote.itens) {
              if (vistos.has(item.id)) { alcancouVisto = true; break; }
              vistos.add(item.id);
              if (item.videoIdBiblioteca) novos.push({ videoId: item.videoIdBiblioteca, titulo: item.resultado?.video?.titulo ?? item.titulo });
            }
            if (alcancouVisto || !lote.proximoCursor) break;
            cursor = lote.proximoCursor;
          }
        } catch {
          // Sem resposta: o próximo ciclo tenta de novo (a assinatura sai).
          assinaturasEntradas.delete(t.id);
        }
      }
      if (!novos.length) return;
      await registrarVideos(novos);
    } finally {
      anunciando = false;
    }
  }

  /**
   * "Abrir na Biblioteca" (Importações): troca de tela e abre o painel do vídeo
   * pelo ID. Filtros, busca e ordenação anteriores não bloqueiam o acesso e
   * não são limpos — a lista continua como o usuário a deixou.
   *
   * Devolve `true` quando o vídeo foi aberto. Quem chama decide o que fazer
   * com a falha (as notificações só removem depois de abrir com sucesso).
   */
  async function abrirNaBiblioteca(videoId) {
    const lista = mostrarTela('biblioteca');
    const aberto = await painelUI.abrir(videoId);
    await lista;
    return aberto;
  }

  /** "Mostrar": leva até o vídeo novo que está mais acima na ordenação atual. */
  async function mostrarForaDaTela() {
    if (!foraDaTela.size) return;
    /*
     * A posição guardada valia no instante em que o vídeo entrou. Vídeos que
     * entraram depois, acima dele, a mudaram: num lote, o primeiro vídeo
     * anunciado pode ser o último da lista. Vale a posição de agora na lista
     * carregada; a guardada só serve para o que ainda não foi carregado.
     */
    const ordem = (video) => {
      const indice = bibliotecaUI.posicaoNaLista?.(video.id);
      return Number.isInteger(indice) && indice >= 0 ? indice : (video.posicao ?? Number.MAX_SAFE_INTEGER);
    };
    const alvo = [...foraDaTela.values()].sort((a, b) => ordem(a) - ordem(b))[0];
    const foi = await bibliotecaUI.irParaVideo(alvo, alvo.posicao);
    // Chegou à linha: o vídeo foi visto. Sem conseguir, a busca por título
    // assume e o aviso sai — ele deixaria de valer para a lista mostrada.
    foraDaTela.delete(alvo.id);
    desenharAviso();
    return foi;
  }

  /** O usuário rolou até um vídeo avisado: o aviso não precisa mais dele. */
  function conferirRolagem() {
    quadroRolagem = null;
    if (!foraDaTela.size) return;
    let mudou = false;
    for (const video of [...foraDaTela.values()]) {
      if (bibliotecaUI.estaNaTela(video.id)) { foraDaTela.delete(video.id); mudou = true; }
    }
    if (mudou) desenharAviso();
  }

  function ligar() {
    $('#abrir-entrada-biblioteca')?.addEventListener('click', () => {
      const videoId = $('#aviso-entrada-biblioteca')?.dataset.videoId;
      fecharAviso();
      if (videoId) void abrirNaBiblioteca(videoId);
    });
    $('#mostrar-entrada-biblioteca')?.addEventListener('click', () => { void mostrarForaDaTela(); });
    $('#fechar-aviso-entrada')?.addEventListener('click', fecharAviso);
    $('#biblioteca-viewport')?.addEventListener('scroll', () => {
      if (quadroRolagem === null) quadroRolagem = requestAnimationFrame(conferirRolagem);
    }, { passive: true });
  }

  /** O trabalho terminou: o que foi anunciado para ele não precisa ser lembrado. */
  function esquecer(trabalhoId) {
    entradasVistas.delete(trabalhoId);
    assinaturasEntradas.delete(trabalhoId);
  }

  return { anunciarEntradas, registrarVideos, avisarJaExistente, fecharAviso, abrirNaBiblioteca, esquecer, ligar, conferirVisiveis: conferirRolagem };
}
