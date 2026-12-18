import { terminados } from './resultados-importacao.js';

/**
 * Entradas na Biblioteca (SPEC f6, item 4).
 *
 * Cada item de playlist/lote entra na Biblioteca assim que termina de gravar,
 * enquanto os demais continuam processando. A cada ciclo da fila, os itens
 * finalizados que ainda não tínhamos visto recarregam a lista — ancorada no
 * primeiro item visível, sem mexer em filtro, ordenação, seleção ou posição.
 *
 * Se o filtro atual esconde o vídeo novo, a interface AVISA e oferece "Abrir
 * na Biblioteca" (abre o painel do vídeo pelo id). Os filtros não são limpos.
 */
export function criarEntradasBiblioteca({ api, $, bibliotecaUI, painelUI, mostrarTela, carregarBiblioteca }) {
  const entradasVistas = new Map();      // trabalhoId -> ids de itens já anunciados
  const assinaturasEntradas = new Map(); // trabalhoId -> contagem já consultada
  let anunciando = false;

  function fecharAviso() {
    const caixa = $('#aviso-entrada-biblioteca');
    if (caixa) caixa.hidden = true;
  }

  function mostrarEntradaEscondida(videoId, titulo) {
    const caixa = $('#aviso-entrada-biblioteca');
    if (!caixa) return;
    $('#aviso-entrada-texto').textContent = `${titulo ? `“${titulo}”` : 'Um vídeo novo'} entrou na Biblioteca, mas o filtro atual não o mostra.`;
    caixa.dataset.videoId = videoId;
    caixa.hidden = false;
  }

  /** Um vídeo acabou de entrar: se o filtro atual o esconde, avisa (sem limpar nada). */
  async function anunciarEntrada(videoId, titulo) {
    if (!videoId) return;
    try {
      if (!(await bibliotecaUI.videoEscondidoPeloFiltro(videoId))) return;
    } catch { /* Sem resposta do motor, não se inventa um aviso. */ }
    mostrarEntradaEscondida(videoId, titulo);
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
          const pagina = await api(`/api/trabalhos/${t.id}/itens?ordem=finalizados&limite=50`);
          for (const item of pagina.itens) {
            if (vistos.has(item.id)) continue;
            vistos.add(item.id);
            if (item.videoIdBiblioteca) novos.push({ videoId: item.videoIdBiblioteca, titulo: item.resultado?.video?.titulo ?? item.titulo });
          }
        } catch { /* O próximo ciclo tenta de novo. */ }
      }
      if (!novos.length) return;
      await carregarBiblioteca();
      for (const { videoId, titulo } of novos) await anunciarEntrada(videoId, titulo);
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

  /** O trabalho terminou: o que foi anunciado para ele não precisa ser lembrado. */
  function esquecer(trabalhoId) {
    entradasVistas.delete(trabalhoId);
    assinaturasEntradas.delete(trabalhoId);
  }

  return { anunciarEntrada, anunciarEntradas, fecharAviso, abrirNaBiblioteca, esquecer };
}
