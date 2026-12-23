import { enfileirarTexto, lembrarExpansao } from './importar-lote.js';

/**
 * Adiciona à fila persistente existente; o diálogo espera apenas o aceite.
 *
 * `estilos.garantir()` é a leitura única do catálogo e da preferência de estilo
 * padrão (SPEC f6-estilo-padrao-e-selecao-resumos). A geração automática vale
 * para vídeo, playlist e para a lista recolhível: um estilo para todos os itens
 * elegíveis, escolhido no aceite e enviado de forma explícita.
 */
export function criarAdicionarLink({ api, aoAceitar, aoAceitarLote, estilos }) {
  const $ = seletor => document.querySelector(seletor);
  const fundo = $('#dialogo-adicionar');
  let focoAnterior = null;
  let colecoes = [];
  let sessao = 0;
  /*
   * SPEC f8, fatia 3: a URL atual já foi avisada como "está na Biblioteca" e o
   * usuário pediu para adicionar mesmo assim. Zera quando a URL muda, o tipo
   * muda ou a janela reabre.
   */
  let confirmado = false;
  // Estilos lidos para este envio: `null` até a leitura concluir.
  let catalogo = null;
  let leitura = Promise.resolve();

  function atualizarResumo() {
    const marcado = $('#adicionar-resumir').checked;
    $('#adicionar-estilo-bloco').hidden = !marcado;
    $('#adicionar-resumir-nota').textContent = marcado ? 'Resumo após a transcrição' : 'Pode gerar cobrança';
  }

  const PADRAO_VIDEO = /^https?:\/\/(www\.)?(youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)[\w-]{6,}/i;
  const PADRAO_PLAYLIST = /^https?:\/\/(www\.)?youtube\.com\/playlist\?list=[\w-]{6,}/i;

  function detectarTipo(url) {
    if (PADRAO_PLAYLIST.test(url)) return 'importar-playlist';
    if (PADRAO_VIDEO.test(url)) return 'importar-video';
    return null;
  }

  function avisar(texto, tipo) {
    const alvo = $('#adicionar-resultado');
    alvo.textContent = texto;
    if (tipo) alvo.dataset.tipo = tipo;
    else delete alvo.dataset.tipo;
  }

  /* ------------------------------------------------- estilo do resumo */

  function limparEstilos() {
    catalogo = null;
    leitura = Promise.resolve();
    const seletor = $('#adicionar-estilo');
    seletor.replaceChildren();
    $('#adicionar-estilo-nota').textContent = '';
    $('#adicionar-estilo-erro').hidden = true;
    $('#adicionar-estilo-tentar').hidden = true;
  }

  /**
   * Carrega o padrão vigente quando a geração é marcada. Falha é recuperável:
   * o seletor fica bloqueado, o motivo aparece e o envio com resumo só é
   * liberado depois de uma nova leitura.
   */
  function carregarEstilos() {
    const envio = sessao;
    const seletor = $('#adicionar-estilo');
    const erro = $('#adicionar-estilo-erro');
    catalogo = null;
    erro.hidden = true; $('#adicionar-estilo-tentar').hidden = true;
    $('#adicionar-estilo-nota').textContent = 'Carregando estilos…';
    seletor.disabled = true;
    seletor.replaceChildren(new Option('Carregando…', ''));
    leitura = (async () => {
      try {
        const { estilos: lista, padrao, motivo } = await estilos.garantir({ forcar: true });
        if (envio !== sessao) return;
        catalogo = lista;
        const opcoes = lista.map(e => { const o = document.createElement('option'); o.value = e.id; o.textContent = e.rotulo; return o; });
        // Sem padrão legível, as opções continuam e nada vem pré-selecionado.
        const temPadrao = lista.some(e => e.id === padrao);
        if (!temPadrao) opcoes.unshift(new Option('Escolha um estilo…', ''));
        seletor.replaceChildren(...opcoes);
        seletor.value = temPadrao ? padrao : '';
        seletor.disabled = false;
        $('#adicionar-estilo-nota').textContent = temPadrao
          ? `Padrão atual: ${lista.find(e => e.id === padrao).rotulo}. A escolha vale só para este envio.`
          : `Não foi possível identificar o estilo padrão: ${motivo} Escolha um estilo para este envio.`;
        $('#adicionar-estilo-tentar').hidden = temPadrao;
      } catch (falha) {
        if (envio !== sessao) return;
        catalogo = null;
        seletor.replaceChildren(new Option('Estilos indisponíveis', ''));
        $('#adicionar-estilo-nota').textContent = '';
        erro.textContent = `Não foi possível carregar o estilo de resumo: ${falha.message}`;
        erro.dataset.tipo = 'erro'; erro.hidden = false;
        $('#adicionar-estilo-tentar').hidden = false;
      }
    })();
    return leitura;
  }

  /** Estilo explícito do envio; sem leitura válida, a ação dependente é bloqueada. */
  async function estiloDoEnvio() {
    if (!$('#adicionar-resumir').checked) return null;
    await leitura;
    if (!catalogo) throw new Error('O estilo de resumo não foi carregado. Tente de novo ou desmarque a geração de resumo.');
    const id = $('#adicionar-estilo').value;
    if (!catalogo.some(e => e.id === id)) throw new Error('Escolha um estilo de resumo válido.');
    return id;
  }

  /**
   * Estado do botão de envio.
   *
   * `aria-busy` + `data-estado` dão ao leitor de tela e ao CSS a mesma
   * informação, e o rótulo descreve a etapa ("Enviando…" durante a
   * requisição, "Na fila" ao concluir). Antes o botão só ficava desabilitado:
   * quem olhava não sabia se estava processando ou travado.
   */
  function estadoBotao(etapa, rotulo) {
    const botao = $('#confirmar-adicionar');
    if (!botao) return;
    if (etapa) botao.dataset.estado = etapa;
    else delete botao.dataset.estado;
    botao.setAttribute('aria-busy', etapa === 'enviando' ? 'true' : 'false');
    // O texto original vive no HTML; guardar uma vez evita que "Adicionar
    // vídeo" vire "Enviando…" e nunca volte.
    if (!botao.dataset.rotuloOriginal) botao.dataset.rotuloOriginal = botao.textContent.trim();
    botao.textContent = rotulo ?? botao.dataset.rotuloOriginal;
  }

  /** O aviso de "já está na Biblioteca" só vale para a URL que o produziu. */
  function limparConfirmacao() {
    confirmado = false;
    const botao = $('#confirmar-adicionar');
    if (botao?.dataset.estado === 'confirmar') {
      estadoBotao(null);
      avisar('', null);
    }
  }

  function abrir() {
    sessao++;
    focoAnterior = document.activeElement;
    fundo.hidden = false;
    document.body.style.overflow = 'hidden';
    confirmado = false;
    avisar('', null);
    estadoBotao(null);
    $('#confirmar-adicionar').disabled = false;
    $('#adicionar-url').value = '';
    $('#adicionar-tipo').value = 'importar-video';
    // A geração começa desmarcada; o estilo só é carregado quando habilitada.
    $('#adicionar-resumir').checked = false;
    limparEstilos();
    atualizarResumo();
    $('#formulario-lote-biblioteca button').disabled = false;
    $('#resultado-lote-biblioteca').textContent = '';
    $('#adicionar-url').focus();
  }

  function fechar() {
    sessao++;
    fundo.hidden = true;
    document.body.style.overflow = '';
    if (focoAnterior && document.contains(focoAnterior)) focoAnterior.focus({ preventScroll: true });
    focoAnterior = null;
  }

  function preencherColecoes() {
    const select = $('#adicionar-colecao-destino');
    const valor = select.value;
    const inicial = document.createElement('option');
    inicial.value = '';
    inicial.textContent = 'Biblioteca principal (sem coleção)';
    select.replaceChildren(inicial, ...colecoes.map(c => {
      const option = document.createElement('option');
      option.value = c.id;
      option.textContent = c.titulo ?? c.nome ?? 'coleção';
      return option;
    }));
    if ([...select.options].some(o => o.value === valor)) select.value = valor;
  }

  async function atualizarColecoes() {
    try {
      const resposta = await api('/api/colecoes');
      colecoes = resposta.itens ?? [];
      preencherColecoes();
    } catch { /* sem coleções não impede importar */ }
  }

  async function enviar(evento) {
    evento.preventDefault();
    const url = $('#adicionar-url').value.trim();
    const tipo = $('#adicionar-tipo').value;

    if (!url) {
      avisar('Cole a URL de um vídeo ou playlist.', 'erro');
      return;
    }

    const detectado = detectarTipo(url);
    if (!detectado) {
      avisar('A URL não parece ser de um vídeo ou playlist do YouTube.', 'erro');
      return;
    }
    if (detectado !== tipo) {
      avisar(
        detectado === 'importar-playlist'
          ? 'Esta URL é de playlist. Troque o tipo para Playlist.'
          : 'Esta URL é de vídeo. Troque o tipo para Vídeo.',
        'aviso',
      );
      return;
    }

    const botao = $('#confirmar-adicionar');
    // Trava de clique repetido: `disabled` já impede, mas o guarda fecha a
    // janela entre o submit e a resposta (duplo Enter, por exemplo). A trava
    // entra ANTES da leitura do estilo: ela também é assíncrona.
    if (botao.dataset.estado === 'enviando') return;
    const envio = sessao;
    const colecaoId = $('#adicionar-colecao-destino').value;
    botao.disabled = true;
    estadoBotao('enviando', 'Enviando…');
    avisar('Enviando para a fila…', 'pendente');

    /*
     * SPEC f8, fatia 3: vídeo que já está na Biblioteca. A janela pergunta ao
     * motor ANTES de enfileirar (leitura local, sem rede): o primeiro envio só
     * avisa e o botão passa a "Adicionar mesmo assim"; o segundo envio
     * enfileira. Sem resposta, o envio segue — quem decide o resultado é a
     * importação.
     */
    if (tipo === 'importar-video' && !confirmado) {
      let existente = null;
      try {
        existente = await api('/api/ingestao/validar', { method: 'POST', body: JSON.stringify({ url }) });
      } catch { /* a importação decide */ }
      if (envio !== sessao) return;
      if (existente?.jaExiste) {
        confirmado = true;
        botao.disabled = false;
        estadoBotao('confirmar', 'Adicionar mesmo assim');
        avisar(`Este vídeo já está na Biblioteca${existente.titulo ? `: “${existente.titulo}”` : ''}.`, 'aviso');
        return;
      }
    }

    let estilo;
    try {
      estilo = await estiloDoEnvio();
    } catch (erro) {
      if (envio !== sessao) return;
      // Estilos indisponíveis ou escolha inválida: nada foi enviado; o
      // usuário pode tentar de novo ou desmarcar a geração.
      estadoBotao(null);
      botao.disabled = false;
      avisar(erro.message, 'erro');
      return;
    }
    const resumirAoImportar = estilo !== null;

    try {
      const resposta = await api('/api/trabalhos', {
        method: 'POST',
        body: JSON.stringify({ tipo, escopo: { url, chaveRequisicao: crypto.randomUUID(), ...(resumirAoImportar ? { resumirAoImportar: true, estilo } : {}) } }),
      });
      const id = resposta?.id;
      if (!id) throw new Error('A fila não confirmou o trabalho.');
      // Mesmo se o usuário já fechou/reabriu, registrar o trabalho aceito,
      // mas nunca limpar ou fechar o novo formulário.
      if (envio === sessao) {
        $('#adicionar-url').value = '';
        fechar();
      }
      aoAceitar?.({
        trabalhoId: id,
        tipo,
        url,
        colecaoId: colecaoId || null,
        titulo: resposta?.titulo ?? null,
        videoId: resposta?.videoId ?? null,
        video: null,
      });
    } catch (erro) {
      if (envio !== sessao) return;
      estadoBotao('erro');
      // Opções de IA recusadas antes do aceite: o motivo aparece e o usuário
      // pode desmarcar a geração e importar normalmente.
      avisar(`Não foi possível enfileirar: ${erro.message}`, 'erro');
    } finally {
      // Reabilita sempre: um erro de rede não pode deixar a janela travada.
      if (envio === sessao) botao.disabled = false;
      if (envio === sessao && botao.dataset.estado !== 'na-fila') estadoBotao(null);
    }
  }

  async function enviarLote(evento) {
    evento.preventDefault();
    const botao = evento.currentTarget.querySelector('button');
    if (botao.disabled) return;
    const campo = $('#urls-lote-biblioteca');
    const saida = $('#resultado-lote-biblioteca');
    const envio = sessao;
    const texto = campo.value;
    // Mesma trava do formulário de vídeo: antes de qualquer espera.
    botao.disabled = true;
    saida.dataset.tipo = 'pendente';
    saida.textContent = 'Enviando para a fila…';
    let estilo;
    try {
      estilo = await estiloDoEnvio();
    } catch (erro) {
      if (envio !== sessao) return;
      botao.disabled = false;
      saida.dataset.tipo = 'erro';
      saida.textContent = erro.message;
      return;
    }
    try {
      const trabalho = await enfileirarTexto(api, texto, estilo !== null ? { resumirAoImportar: true, estilo } : {});
      if (sessao === envio) {
        if (campo.value === texto) campo.value = '';
        fechar();
      }
      aoAceitarLote?.(trabalho);
    } catch (erro) {
      if (sessao !== envio) return;
      saida.dataset.tipo = 'erro';
      saida.textContent = erro.message;
    } finally {
      if (sessao === envio) botao.disabled = false;
    }
  }

  function ligar() {
    lembrarExpansao($('#painel-lote-biblioteca'), 'biblioteca');
    $('#formulario-lote-biblioteca').addEventListener('submit', enviarLote);
    $('#abrir-adicionar-link').addEventListener('click', async () => {
      await atualizarColecoes();
      abrir();
    });
    $('#fechar-adicionar').addEventListener('click', fechar);
    $('#cancelar-adicionar').addEventListener('click', fechar);
    $('#formulario-adicionar').addEventListener('submit', enviar);
    fundo.addEventListener('click', evento => {
      if (evento.target === fundo) fechar();
    });
    document.addEventListener('keydown', evento => {
      if (evento.key === 'Escape' && !fundo.hidden) {
        evento.stopPropagation();
        fechar();
      }
    });

    // Detectar o tipo pela URL evita erro bobo de escolha manual.
    $('#adicionar-url').addEventListener('input', () => {
      const tipo = detectarTipo($('#adicionar-url').value.trim());
      if (tipo) $('#adicionar-tipo').value = tipo;
      limparConfirmacao();
    });

    // A geração vale para vídeo, playlist e lista; o estilo só aparece marcado.
    $('#adicionar-resumir').addEventListener('change', () => {
      atualizarResumo();
      if ($('#adicionar-resumir').checked) void carregarEstilos();
      else limparEstilos();
    });
    $('#adicionar-estilo-tentar').addEventListener('click', () => { void carregarEstilos(); });

    // Espelha a opção no formulário clássico de Importações.
    $('#adicionar-tipo').addEventListener('change', () => {
      limparConfirmacao();
      const tipo = $('#adicionar-tipo').value;
      const texto = tipo === 'importar-playlist' ? 'Adicionar playlist' : 'Adicionar vídeo';
      $('#confirmar-adicionar').textContent = texto;
    });
  }

  // `atualizarColecoes` é exportada para a aplicação sincronizar as coleções
  // depois de qualquer mudança (SPEC 2026-12-23), sem esperar o clique em
  // "Adicionar link".
  return { ligar, abrir, fechar, atualizarColecoes };
}
