/**
 * Painel de leitura sobreposto (estilo cartão).
 *
 * Regras da SPEC:
 *  - Abre SÓ por ação explícita (botão na miniatura). Nunca ao selecionar linha.
 *  - Fechar devolve ao mesmo contexto: o painel não remonta a Biblioteca, não
 *    recarrega lista, não toca em busca/filtros/ordenação/scroll.
 *  - Leitura nas linhas é o principal; isto é complementar.
 */
import { lerLeitura, salvarLeitura } from './preferencias-leitura.js';
import { renderizarMarkdown } from './markdown.js';
import { copiarTexto, textoPlano } from './copiar-texto.js';
import { criarMenuEstilo } from './menu-estilo.js';
import { criarBlocoPrevia } from './previa-resumo.js';

/**
 * `estilos` é a leitura única de catálogo + preferência (SPEC
 * f6-estilo-padrao-e-selecao-resumos): `estilos.garantir()` devolve
 * `{ estilos, padrao }` ou falha. Sem ela, as ações que dependem de estilo
 * ficam bloqueadas até uma nova leitura.
 */
export function criarPainel({ api, aoResumir, aoHistorico, aoFixar, aoMudarLido, estilos: estilosUI, previa }) {
  const $ = seletor => document.querySelector(seletor);
  const painel = $('#painel-leitura');

  let videoAtual = null;
  let focoAnterior = null;
  let pedido = 0;
  // Segmentos como vieram do banco. A apresentação (tempos, texto corrido)
  // é só uma camada por cima — nunca altera esta lista.
  let segmentosAtuais = [];

  // Resumo por estilo (SPEC f6-presets-e-rolagem-resumos).
  let estilos = null;          // catálogo em uso; `null` quando a leitura falhou
  let menuEstilos = null;      // menu da seta do botão dividido; criado em `ligar`
  let revisaoVersoes = 0;     // sobe a cada fixação/desafixação feita aqui
  let versoes = [];            // versões do vídeo aberto, mais recente primeiro
  let aba = 'custom';          // estilo aberto
  let versaoEscolhida = null;  // ID aberto explicitamente (grade ou histórico)
  let timerVersoes = null;     // atualização enquanto houver geração em curso

  // Prévia ao vivo da geração (SPEC 2026-12-21): um bloco acima do resumo
  // mantido, ligado ao trabalho da versão em andamento na aba aberta.
  let blocoPrevia = null;      // bloco de prévia (criado em `ligar`)
  let previaChave = null;      // `trabalho:estado` acompanhado agora
  let pararPrevia = null;      // função que encerra o acompanhamento
  let avisoAndamento = null;   // aviso "em andamento" desenhado sem prévia

  function escapar(texto) {
    return String(texto ?? '');
  }

  function dataLonga(iso) {
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? '—'
      : d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
  }

  function duracao(segundos) {
    if (!Number.isFinite(segundos)) return null;
    const h = Math.floor(segundos / 3600);
    const m = Math.floor((segundos % 3600) / 60);
    const s = Math.floor(segundos % 60);
    return h
      ? `${h}h ${String(m).padStart(2, '0')}min`
      : `${m}min ${String(s).padStart(2, '0')}s`;
  }

  function tempo(segundos) {
    const total = Math.max(0, Math.floor(Number(segundos) || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const mm = String(m).padStart(2, '0');
    const ss = String(s).padStart(2, '0');
    return h ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
  }

  function fato(rotulo, valor) {
    const dt = document.createElement('dt');
    dt.textContent = rotulo;
    const dd = document.createElement('dd');
    if (valor instanceof Node) dd.append(valor);
    else dd.textContent = valor ?? '—';
    return [dt, dd];
  }

  function mostrarSelo(id, estado, rotulo) {
    const alvo = $('#' + id);
    alvo.dataset.estado = estado;
    alvo.textContent = rotulo;
    alvo.hidden = false;
  }

  /**
   * Estado de leitura no painel (SPEC f8, fatia 2). O texto do botão diz a
   * ação disponível; `data-lido` é o estado, usado pelo teste e pelo estilo.
   */
  function atualizarBotaoLido(lidoEm) {
    const botao = $('#painel-lido');
    if (!botao) return;
    const lido = Boolean(lidoEm);
    botao.dataset.lido = String(lido);
    botao.textContent = lido ? 'Marcar como não lido' : 'Marcar como lido';
    botao.title = lido ? 'Este vídeo está marcado como lido' : 'Este vídeo ainda não foi marcado como lido';
  }

  function renderizarVideo(video) {
    $('#painel-titulo').textContent = video.titulo || 'Sem título';
    // Abrir o painel não marca leitura: o botão só mostra o estado gravado.
    $('#painel-lido').disabled = false;
    atualizarBotaoLido(video.lidoEm ?? null);

    const meta = [];
    if (video.canalNome) meta.push(video.canalNome);
    const d = duracao(video.duracaoSegundos);
    if (d) meta.push(d);
    meta.push(`adicionado em ${dataLonga(video.criadoEm)}`);
    $('#painel-meta').textContent = meta.join(' · ');

    // miniatura
    const caixa = $('#painel-miniatura');
    caixa.replaceChildren();
    caixa.classList.remove('painel-miniatura-vazia');
    const semMiniatura = () => {
      caixa.classList.add('painel-miniatura-vazia');
      const vazio = document.createElement('span');
      vazio.className = 'sem-miniatura';
      vazio.textContent = 'sem miniatura';
      caixa.replaceChildren(vazio);
    };
    const img = document.createElement('img');
    img.alt = `Miniatura de ${video.titulo}`; img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    const local = `/api/miniaturas/${encodeURIComponent(video.id)}`;
    let etapa = 'cache';
    const atual = () => caixa.contains(img) && videoAtual?.id === video.id && !painel.hidden;
    const fonteOuFallback = () => {
      if (video.miniaturaUrl && video.miniaturaUrl !== local) {
        etapa = 'remota'; img.src = video.miniaturaUrl;
      } else semMiniatura();
    };
    img.addEventListener('error', () => {
      if (!atual() || etapa === 'buscando') return;
      if (etapa !== 'cache') { semMiniatura(); return; }
      etapa = 'buscando';
      void (async () => {
        try {
          const resposta = await api(`${local}/buscar`, { method: 'POST', body: '{}' });
          if (!atual()) return;
          if (resposta?.miniaturaUrl) { etapa = 'recuperada'; img.src = resposta.miniaturaUrl; }
          else fonteOuFallback();
        } catch { if (atual()) fonteOuFallback(); }
      })();
    });
    // Preferir o cache por ID mesmo quando um motor antigo devolve a URL remota.
    caixa.append(img); img.src = local;

    // fatos
    const fatos = $('#painel-fatos');
    fatos.replaceChildren(
      ...fato('Canal', video.canalNome ?? '—'),
      ...fato('Duração', d ?? '—'),
      ...fato('Adicionado', dataLonga(video.criadoEm)),
      ...fato('Atualizado', dataLonga(video.atualizadoEm)),
      ...fato('Estado', video.estado),
      ...fato('YouTube', video.youtubeId ?? '—'),
    );

    // coleções
    const colecoes = $('#painel-colecoes');
    colecoes.replaceChildren();
    const ids = video.colecaoIds ?? [];
    if (ids.length) {
      for (const id of ids) {
        const pilula = document.createElement('span');
        pilula.className = 'pilula';
        pilula.textContent = id;
        colecoes.append(pilula);
      }
    } else {
      const vazio = document.createElement('span');
      vazio.className = 'pilula-vazia';
      vazio.textContent = 'Nenhuma coleção';
      colecoes.append(vazio);
    }

    const link = $('#painel-link');
    if (video.url) {
      link.href = video.url;
      link.hidden = false;
    } else {
      link.hidden = true;
    }
  }

  /* ------------------------------------------------------ resumo por estilo */

  /** Motor anterior à migração 7 não devolve `versoes`: tudo é Personalizado, sem ID. */
  function normalizarVersoes(hist) {
    if (Array.isArray(hist?.versoes)) return hist.versoes;
    return (hist?.itens ?? []).map(r => ({
      id: null, estilo: 'custom', rotuloEstilo: 'Personalizado', revisaoInstrucoes: r.versaoPrompt,
      revisaoTranscricao: r.revisaoTranscricao, provedor: r.provedor, modelo: r.modelo, texto: r.texto,
      estado: r.estado, erro: r.erro, criadoEm: r.criadoEm, atualizadoEm: r.atualizadoEm,
      desatualizado: r.desatualizado, selecionada: false,
    }));
  }

  /**
   * Catálogo ou preferência indisponíveis: erro recuperável no lugar das abas.
   * As ações por estilo ficam bloqueadas; "Tentar de novo" refaz a leitura.
   * O histórico geral e a transcrição seguem disponíveis.
   */
  function mostrarErroCatalogo(erro, video, geracao) {
    const caixa = document.createElement('div');
    caixa.className = 'painel-catalogo-erro';
    const texto = document.createElement('p');
    texto.className = 'aviso';
    texto.textContent = `Não foi possível carregar os estilos de resumo: ${erro.message}`;
    const tentar = document.createElement('button');
    tentar.type = 'button';
    tentar.className = 'botao-secundario';
    tentar.textContent = 'Tentar de novo';
    tentar.addEventListener('click', () => { void renderizarResumo(video, geracao); });
    caixa.append(texto, tentar);
    $('#painel-resumo').replaceChildren(caixa);
    previaChave = null;
    encerrarPrevia();
    mostrarSelo('painel-resumo-estado', 'erro', 'Falha');
    for (const id of ['painel-gerar-estilo', 'painel-historico-estilo', 'painel-exibir-biblioteca']) $('#' + id).disabled = true;
    $('#painel-desafixar').hidden = true;
  }

  function dataHora(iso) {
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? '—'
      : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  /**
   * O que a aba atual tem a mostrar. A lista vem do motor da versão mais
   * recente para a mais antiga; `pronta` é a mais recente pronta do estilo.
   */
  function resumoDaAba() {
    const doEstilo = versoes.filter(v => v.estilo === aba);
    const escolhida = versaoEscolhida ? doEstilo.find(v => v.id === versaoEscolhida) ?? null : null;
    const pronta = doEstilo.find(v => v.estado === 'pronto') ?? null;
    const recente = doEstilo[0] ?? null;
    const emAndamento = doEstilo.find(v => (v.estado === 'pendente' || v.estado === 'processando') && v.trabalhoId)
      ?? doEstilo.find(v => v.estado === 'pendente' || v.estado === 'processando') ?? null;
    return { doEstilo, escolhida, pronta, recente, emAndamento, exibida: escolhida ?? pronta };
  }

  function desenharAbas() {
    const faixa = $('#painel-resumo-abas');
    // Redesenhar (polling, fixação) não pode tirar o foco de quem está na aba.
    const focado = document.activeElement?.parentElement === faixa ? document.activeElement.id : null;
    faixa.replaceChildren(...estilos.map(e => {
      const botao = document.createElement('button');
      botao.type = 'button';
      botao.className = 'aba-estilo';
      botao.id = `aba-estilo-${e.id}`;
      botao.dataset.estilo = e.id;
      botao.setAttribute('role', 'tab');
      botao.setAttribute('aria-selected', String(e.id === aba));
      botao.setAttribute('aria-controls', 'painel-resumo');
      botao.tabIndex = e.id === aba ? 0 : -1;
      const pronta = versoes.some(v => v.estilo === e.id && v.estado === 'pronto');
      botao.dataset.pronta = pronta ? 'sim' : 'nao';
      botao.title = [e.descricao, pronta ? 'tem resumo pronto' : 'sem resumo ainda'].filter(Boolean).join(' · ');
      botao.textContent = e.rotulo;
      botao.addEventListener('click', () => trocarAba(e.id, false));
      return botao;
    }));
    $('#painel-resumo').setAttribute('aria-labelledby', `aba-estilo-${aba}`);
    if (focado) $(`#${focado}`)?.focus({ preventScroll: true });
  }

  /** Trocar de aba é leitura: usa o que já foi carregado. Sem rede, sem IA. */
  function trocarAba(id, moverFoco) {
    if (!estilos.some(e => e.id === id)) return;
    aba = id;
    versaoEscolhida = null;
    desenharAbas();
    desenharResumo();
    $('#painel-copia-status').textContent = '';
    if (moverFoco) $(`#aba-estilo-${id}`)?.focus();
  }

  function desenharResumo() {
    const alvo = $('#painel-resumo');
    const { escolhida, pronta, recente, emAndamento, exibida } = resumoDaAba();
    const estilo = estilos.find(e => e.id === aba);
    alvo.replaceChildren();
    $('#painel-resumo-estado').hidden = true;
    $('#painel-copiar-resumo').disabled = true;
    avisoAndamento = null;

    // Estado da geração mais recente do estilo. Uma geração pendente ou com
    // erro nunca limpa o texto anterior: o aviso entra ACIMA do que já existe.
    // Com a prévia ao vivo, o bloco de prévia ocupa o lugar do aviso.
    if (recente && !escolhida && recente.estado !== 'pronto' && !previaAtiva()) {
      const aviso = document.createElement('p');
      aviso.className = 'resumo-estado';
      aviso.dataset.estado = recente.estado;
      // A versão fica pendente do enfileiramento até o fim do trabalho: a
      // mensagem cobre "na fila" e "em execução" sem prometer um dos dois.
      aviso.textContent = recente.estado === 'erro'
        ? `A geração neste estilo falhou${recente.erro ? `: ${recente.erro}` : '.'}`
        : 'Há uma geração em andamento neste estilo (na fila ou em execução). Acompanhe o trabalho em Importações.';
      alvo.append(aviso);
      avisoAndamento = aviso;
      mostrarSelo('painel-resumo-estado', recente.estado === 'erro' ? 'erro' : 'processando',
        recente.estado === 'erro' ? 'Erro' : 'Em andamento');
    }

    if (exibida?.texto) {
      const meta = document.createElement('p');
      meta.className = 'resumo-versao-meta';
      meta.textContent = `${dataHora(exibida.atualizadoEm)} · ${exibida.modelo}`
        + (exibida.desatualizado ? ' · transcrição atualizada desde esta versão' : '')
        + (exibida.selecionada ? ' · exibida na Biblioteca' : '')
        + (escolhida && pronta && escolhida.id !== pronta.id ? ' · versão anterior' : '');
      alvo.append(meta);
      // Markdown do resumo é conteúdo não confiável (vem da IA). O
      // renderizador só cria nós e texto — nunca interpreta HTML — e começa
      // limpando o alvo: por isso recebe um contêiner próprio, para o aviso
      // de estado e a linha de versão acima não serem apagados.
      const corpo = document.createElement('div');
      corpo.className = 'resumo-corpo';
      renderizarMarkdown(exibida.texto, corpo);
      alvo.append(corpo);
      alvo.dataset.markdown = 'sim';
      $('#painel-copiar-resumo').disabled = false;
      if (!recente || recente.estado === 'pronto' || escolhida) {
        mostrarSelo('painel-resumo-estado', exibida.desatualizado ? 'parcial' : 'pronto',
          exibida.desatualizado ? 'Transcrição atualizada desde este resumo' : 'Pronto');
      }
    } else if (!recente || recente.estado === 'pronto') {
      const texto = document.createElement('span');
      texto.className = 'aviso';
      const rotulo = estilo?.rotulo ?? aba;
      texto.textContent = `Nenhum resumo no estilo ${rotulo}. Use "Gerar resumo em ${rotulo}" para conferir a estimativa.`;
      alvo.append(texto);
      mostrarSelo('painel-resumo-estado', 'sem', 'Sem resumo');
    }

    const gerar = $('#painel-gerar-estilo');
    gerar.disabled = Boolean(emAndamento);
    gerar.textContent = emAndamento ? 'Geração em andamento…'
      : !pronta ? `Gerar resumo em ${estilo?.rotulo ?? aba}`
        : pronta.desatualizado ? 'Gerar para a transcrição atual' : 'Gerar outra versão';
    const exibir = $('#painel-exibir-biblioteca');
    const fixada = Boolean(exibida?.selecionada);
    exibir.disabled = !exibida?.id || fixada;
    exibir.textContent = fixada ? 'Exibida na Biblioteca' : 'Exibir na Biblioteca';
    exibir.title = !exibida?.id ? 'Esta versão não tem identidade estável para ser fixada.'
      : fixada ? 'Esta é a versão fixada para este vídeo.' : 'Fixar esta versão na grade da Biblioteca.';
    $('#painel-desafixar').hidden = !fixada;
    sincronizarPrevia();
  }

  /** Há prévia ao vivo para a versão em andamento da aba aberta? */
  function previaAtiva() {
    return Boolean(previaChave && blocoPrevia && !blocoPrevia.elemento.hidden);
  }

  function encerrarPrevia() {
    pararPrevia?.();
    pararPrevia = null;
    blocoPrevia?.atualizar(null);
  }

  const estadoEmAndamento = estado => estado === 'pendente' || estado === 'processando';

  /** Só o estado de versões em andamento mudou (na fila → em execução)? */
  function soMudouAndamento(antes, novas) {
    return antes.length === novas.length && novas.every((v, i) => {
      const a = antes[i];
      return Boolean(a) && a.id === v.id && a.texto === v.texto && a.erro === v.erro && a.selecionada === v.selecionada
        && (a.estado === v.estado || (estadoEmAndamento(a.estado) && estadoEmAndamento(v.estado)));
    });
  }

  /**
   * Liga/desliga a prévia conforme a versão em andamento da aba aberta.
   * A chave inclui o estado da versão: trabalho na fila ainda não tem prévia;
   * quando ele começa a executar, a chave muda e a prévia é procurada.
   */
  function sincronizarPrevia() {
    const { emAndamento } = resumoDaAba();
    const id = estilos && !painel.hidden ? emAndamento?.trabalhoId ?? null : null;
    const chave = id ? `${id}:${emAndamento.estado}` : null;
    if (chave === previaChave) return;
    // Mesmo trabalho, outro estado, com a prévia já na tela: quem acompanha
    // não vê mudança. A chave acompanha o estado; a leitura continua.
    if (id && previaAtiva() && previaChave?.startsWith(`${id}:`)) { previaChave = chave; return; }
    encerrarPrevia();
    previaChave = chave;
    if (!chave || !previa) return;
    blocoPrevia ??= criarBlocoPrevia();
    pararPrevia = previa.acompanhar(id, retrato => {
      if (!previaChave?.startsWith(`${id}:`)) return;
      blocoPrevia.atualizar(retrato);
      if (retrato) {
        // A prévia ocupa o lugar do aviso de "em andamento".
        avisoAndamento?.remove();
        avisoAndamento = null;
      } else {
        // Terminou, falhou, cancelou ou o motor reiniciou: o RESUMO é relido
        // agora, sem esperar o ciclo de 1,5 s, e mostra o desfecho.
        void recarregarVersoes(pedido, true);
      }
    });
  }

  async function renderizarResumo(video, geracao, opcoes = {}) {
    const alvo = $('#painel-resumo');
    alvo.replaceChildren();
    $('#painel-resumo-abas').replaceChildren();
    $('#painel-resumo-estado').hidden = true;
    $('#painel-copiar-resumo').disabled = true;
    $('#painel-copia-status').textContent = '';
    try {
      const [catalogo, grade, hist] = await Promise.all([
        estilosUI.garantir().then(lido => ({ estilos: lido.estilos }), erro => ({ erro })),
        // `desatualizado=1`: só o painel precisa saber se a transcrição mudou
        // desde a versão; a grade não paga essa leitura (SPEC f8, fatia 1).
        api(`/api/biblioteca/${encodeURIComponent(video.id)}/resumo?desatualizado=1`),
        api(`/api/resumos/${encodeURIComponent(video.id)}`),
      ]);
      if (geracao !== pedido) return;
      versoes = normalizarVersoes(hist);
      if (catalogo.erro) {
        estilos = null;
        aba = 'custom';
        versaoEscolhida = null;
        mostrarErroCatalogo(catalogo.erro, video, geracao);
        agendarVersoes(geracao);
        return;
      }
      estilos = catalogo.estilos;
      // Abre na aba do resumo mostrado na grade; sem resumo, em Personalizado.
      const estiloGrade = grade?.estilo ?? 'custom';
      aba = estilos.some(e => e.id === estiloGrade) ? estiloGrade : 'custom';
      // A grade e o painel resolvem a mesma versão quando o usuário abre o resumo da grade.
      versaoEscolhida = grade?.versaoId ?? null;
      const pedida = opcoes.versaoId ? versoes.find(v => v.id === opcoes.versaoId) : null;
      if (pedida) { aba = pedida.estilo; versaoEscolhida = pedida.id; }
      desenharAbas();
      desenharResumo();
      agendarVersoes(geracao);
    } catch (erro) {
      if (geracao !== pedido) return;
      const texto = document.createElement('span');
      texto.className = 'aviso';
      texto.textContent = `Não foi possível carregar o resumo: ${erro.message}`;
      alvo.append(texto);
      mostrarSelo('painel-resumo-estado', 'erro', 'Falha');
    }
  }

  /**
   * Enquanto houver geração pendente ou em execução, relê o histórico. É
   * leitura: nenhuma destas chamadas chega ao provedor de IA. Resposta
   * atrasada de outro vídeo/painel é descartada por `geracao !== pedido`.
   */
  function agendarVersoes(geracao) {
    clearTimeout(timerVersoes);
    timerVersoes = null;
    if (painel.hidden || geracao !== pedido || !videoAtual) return;
    if (!versoes.some(v => v.estado === 'pendente' || v.estado === 'processando')) return;
    timerVersoes = setTimeout(() => { void recarregarVersoes(geracao); }, 1500);
  }

  async function recarregarVersoes(geracao = pedido, forcar = false) {
    if (!videoAtual || painel.hidden) return;
    const revisao = revisaoVersoes;
    try {
      const hist = await api(`/api/resumos/${encodeURIComponent(videoAtual.id)}`);
      // Resposta atrasada não sobrescreve o estado atual: outro vídeo, painel
      // fechado ou uma fixação feita enquanto a leitura estava em curso.
      if (geracao !== pedido || painel.hidden || revisao !== revisaoVersoes) return;
      const assinatura = lista => JSON.stringify(lista.map(v => [v.id, v.estado, v.texto, v.erro, v.selecionada]));
      const novas = normalizarVersoes(hist);
      if (forcar || assinatura(novas) !== assinatura(versoes)) {
        const antes = versoes;
        versoes = novas;
        // Sem catálogo em uso (leitura que falhou), não há abas para desenhar.
        if (!estilos) { /* nada a desenhar */ }
        // Com a prévia na tela, a passagem "na fila → em execução" não muda
        // nada do que está escrito: abas e resumo ficam como estão (sem
        // redesenhar o que a pessoa está lendo).
        else if (!forcar && previaAtiva() && soMudouAndamento(antes, novas)) sincronizarPrevia();
        else {
          desenharAbas();
          desenharResumo();
        }
      }
    } catch { /* falha de leitura não fecha o painel; a próxima rodada tenta de novo */ }
    agendarVersoes(geracao);
  }

  /**
   * Desenha os segmentos conforme as duas opções de apresentação.
   *
   * "Mostrar tempos" e "Texto corrido" são independentes, então são quatro
   * combinações. Em texto corrido o texto é o mesmo, na mesma ordem, com um
   * espaço entre os trechos; os tempos, quando visíveis, ficam discretos e
   * clicáveis ao lado do trecho a que pertencem. Nada é reescrito, resumido
   * ou pontuado — a leitura contínua é só junção do que já existe.
   */
  function desenharTranscricao() {
    const lista = $('#segmentos-transcricao');
    if (!lista) return;
    const mostrarTempos = $('#mostrar-tempos')?.checked !== false;
    const corrido = $('#texto-corrido')?.checked === true;

    if (!segmentosAtuais.length) return;
    lista.replaceChildren();
    lista.dataset.apresentacao = `${mostrarTempos ? 'tempos' : 'sem-tempos'}${corrido ? ' corrido' : ''}`;

    if (corrido) {
      // Um único bloco em prosa. Os tempos, se pedidos, entram como marcas
      // pequenas antes do trecho — sem quebrar a linha entre eles.
      const item = document.createElement('li');
      item.className = 'segmento segmento-corrido';
      const bloco = document.createElement('p');
      bloco.className = 'texto-corrido';
      for (const segmento of segmentosAtuais) {
        const inicioMs = segmento.inicioMs ?? 0;
        if (mostrarTempos) {
          const marca = document.createElement('a');
          marca.className = 'marca-tempo';
          if (videoAtual?.url) {
            marca.href = `${videoAtual.url}&t=${Math.floor(inicioMs / 1000)}s`;
            marca.target = '_blank';
            marca.rel = 'noopener noreferrer';
          }
          marca.textContent = tempo(inicioMs / 1000);
          bloco.append(marca);
        }
        bloco.append(document.createTextNode((segmento.texto ?? '') + ' '));
      }
      item.append(bloco);
      lista.append(item);
      return;
    }

    const fragmento = document.createDocumentFragment();
    for (const segmento of segmentosAtuais) {
      const item = document.createElement('li');
      item.className = 'segmento' + (mostrarTempos ? '' : ' sem-tempo');

      const inicioMs = segmento.inicioMs ?? 0;
      const texto = document.createElement('span');
      texto.className = 'segmento-texto';
      texto.textContent = segmento.texto ?? '';

      if (mostrarTempos) {
        const marca = document.createElement('a');
        marca.className = 'segmento-tempo';
        marca.href = `${videoAtual?.url ?? '#'}&t=${Math.floor(inicioMs / 1000)}s`;
        marca.target = '_blank';
        marca.rel = 'noopener noreferrer';
        marca.textContent = tempo(inicioMs / 1000);
        item.append(marca, texto);
      } else {
        item.append(texto);
      }
      fragmento.append(item);
    }
    lista.append(fragmento);
  }

  async function renderizarTranscricao(video, geracao) {
    const lista = $('#segmentos-transcricao');
    const estado = $('#painel-transcricao-estado');
    lista.replaceChildren();
    estado.hidden = true;
    segmentosAtuais = [];

    try {
      const transcricao = await api(`/api/biblioteca/${encodeURIComponent(video.id)}/transcricao`);
      if (geracao !== pedido) return;

      const segmentos = transcricao?.segmentos ?? [];
      if (!segmentos.length) {
        const vazio = document.createElement('li');
        vazio.className = 'segmento';
        vazio.style.gridTemplateColumns = '1fr';
        const texto = document.createElement('span');
        texto.className = 'segmento-texto aviso';
        texto.textContent = transcricao?.motivo || 'Sem transcrição disponível para este vídeo.';
        vazio.append(texto);
        lista.append(vazio);
        mostrarSelo('painel-transcricao-estado', 'sem', 'Sem transcrição');
        return;
      }

      segmentosAtuais = segmentos;
      desenharTranscricao();
      const idioma = transcricao.idioma ? ` · ${transcricao.idioma}` : '';
      const origem = transcricao.origem === 'manual' ? 'manual' : 'automática';
      mostrarSelo('painel-transcricao-estado', 'pronto', `${segmentos.length} trechos · ${origem}${idioma}`);
    } catch (erro) {
      if (geracao !== pedido) return;
      const item = document.createElement('li');
      item.className = 'segmento';
      item.style.gridTemplateColumns = '1fr';
      const texto = document.createElement('span');
      texto.className = 'segmento-texto aviso';
      texto.textContent = `Não foi possível carregar a transcrição: ${erro.message}`;
      item.append(texto);
      lista.append(item);
      mostrarSelo('painel-transcricao-estado', 'erro', 'Falha');
    }
  }

  /**
   * Abre o vídeo no painel. Devolve `true` quando o vídeo carregou e `false`
   * quando não foi possível abrir (ou quando outra abertura assumiu a vez).
   */
  async function abrir(videoId, opcoes = {}) {
    if (!videoId) return false;
    const geracao = ++pedido;
    focoAnterior = document.activeElement;
    menuEstilos?.fechar();
    clearTimeout(timerVersoes);
    timerVersoes = null;
    versoes = [];
    versaoEscolhida = null;
    // A prévia é do vídeo aberto: sai antes de qualquer leitura do novo.
    previaChave = null;
    encerrarPrevia();
    // Reaplica a cada abertura: o painel pode ter sido fechado em outra aba ou
    // o controle pode ter voltado ao padrão do HTML.
    aplicarPreferenciasDeLeitura();

    // Esqueleto primeiro: o painel aparece já, mesmo com rede lenta.
    $('#painel-titulo').textContent = 'Carregando…';
    $('#painel-meta').textContent = '';
    // Enquanto o vídeo não chega, o botão não pode agir sobre o vídeo anterior.
    $('#painel-lido').disabled = true;
    $('#painel-resumo').textContent = '';
    $('#painel-resumo-abas').replaceChildren();
    $('#segmentos-transcricao').replaceChildren();
    painel.hidden = false;
    document.body.style.overflow = 'hidden';

    try {
      const video = await api(`/api/biblioteca/${encodeURIComponent(videoId)}`);
      if (geracao !== pedido) return false;
      videoAtual = video;
      renderizarVideo(video);
      void renderizarResumo(video, geracao, opcoes);
      void renderizarTranscricao(video, geracao);
      $('#fechar-painel').focus({ preventScroll: true });
      return true;
    } catch (erro) {
      if (geracao !== pedido) return false;
      $('#painel-titulo').textContent = 'Não foi possível abrir';
      $('#painel-meta').textContent = erro.message;
      return false;
    }
  }

  function fechar() {
    pedido++;
    menuEstilos?.fechar();
    clearTimeout(timerVersoes);
    timerVersoes = null;
    versoes = [];
    versaoEscolhida = null;
    previaChave = null;
    encerrarPrevia();
    painel.hidden = true;
    videoAtual = null;
    document.body.style.overflow = '';
    // Devolver o foco ao ponto de origem mantém o contexto de teclado.
    if (focoAnterior && document.contains(focoAnterior)) focoAnterior.focus({ preventScroll: true });
    focoAnterior = null;
  }

  /**
   * Leva as preferências salvas para os dois controles.
   *
   * Roda em `ligar` (cobre recarregar a página) e em `abrir` (cobre uma
   * mudança feita em outra aba, já que `storage` não é observado aqui).
   */
  function aplicarPreferenciasDeLeitura() {
    const leitura = lerLeitura();
    const tempos = $('#mostrar-tempos');
    const corrido = $('#texto-corrido');
    if (tempos) tempos.checked = leitura.mostrarTempos;
    if (corrido) corrido.checked = leitura.textoCorrido;
  }

  /*
   * Botão dividido "Gerar resumo" (SPEC f6-estilo-padrao-e-selecao-resumos).
   * A ação principal usa o estilo padrão; a seta abre o catálogo para uma
   * escolha pontual. "Gerar outra versão" continua sendo só a ação da aba.
   * Sem catálogo e preferência legidos, nada é confirmado: o menu mostra o
   * erro e "Tentar de novo".
   */
  async function resumirComPadrao() {
    if (!videoAtual) return;
    try {
      const { padrao } = await estilosUI.garantir();
      // Padrão desconhecido: nada é gerado em outro estilo (ver `menu-estilo.js`).
      if (!padrao) { menuEstilos.abrir(); return; }
      aoResumir?.(videoAtual.id, { estilo: padrao });
    } catch {
      menuEstilos.abrir();
    }
  }

  function ligar() {
    // O bloco de prévia vive fora de `#painel-resumo`: redesenhar o resumo
    // (nova versão, erro, troca de aba) não apaga nem recria a prévia.
    blocoPrevia = criarBlocoPrevia();
    $('#painel-resumo-previa').append(blocoPrevia.elemento);
    menuEstilos = criarMenuEstilo({
      gatilho: $('#painel-resumir-estilo'),
      garantirEstilos: opcoes => estilosUI.garantir(opcoes),
      aoEscolher: id => { if (videoAtual) aoResumir?.(videoAtual.id, { estilo: id }); },
      id: 'menu-estilo-painel',
      rotulo: 'Estilos de resumo para este vídeo',
    });
    $('#painel-resumir').addEventListener('click', () => { void resumirComPadrao(); });
    // Leitura (SPEC f8, fatia 2): o painel marca e desmarca; a linha da
    // Biblioteca acompanha pelo retorno `aoMudarLido`.
    $('#painel-lido').addEventListener('click', async () => {
      if (!videoAtual) return;
      const lido = !videoAtual.lidoEm;
      try {
        const resposta = await api(`/api/biblioteca/${encodeURIComponent(videoAtual.id)}/lido`, {
          method: 'PATCH',
          body: JSON.stringify({ lido }),
        });
        videoAtual = { ...videoAtual, lidoEm: resposta.lidoEm ?? null };
        atualizarBotaoLido(videoAtual.lidoEm);
        aoMudarLido?.(videoAtual.id, videoAtual.lidoEm);
      } catch (erro) {
        $('#painel-copia-status').textContent = `Não foi possível registrar a leitura: ${erro.message}`;
      }
    });
    $('#painel-historico').addEventListener('click', () => { if (videoAtual) aoHistorico?.(videoAtual.id); });
    $('#painel-copiar-resumo').addEventListener('click', async () => {
      // Copia o texto completo da versão aberta na aba, em texto puro.
      const { exibida } = resumoDaAba();
      const texto = exibida?.texto ? textoPlano(exibida.texto) : $('#painel-resumo').textContent;
      try { await copiarTexto(texto); $('#painel-copia-status').textContent = 'Resumo copiado.'; }
      catch { $('#painel-copia-status').textContent = 'Não foi possível copiar. Selecione o texto para copiar manualmente.'; }
    });

    // Abas de estilo: gerar, histórico e fixação. Só "Gerar" abre a estimativa.
    $('#painel-gerar-estilo').addEventListener('click', () => {
      if (!videoAtual) return;
      const { pronta, emAndamento } = resumoDaAba();
      if (emAndamento) return;
      // Estilo já pronto para a transcrição atual: a ação explícita de gerar
      // OUTRA versão passa por nova estimativa e usa identidade nova.
      aoResumir?.(videoAtual.id, { estilo: aba, novaVersao: Boolean(pronta) && !pronta.desatualizado });
    });
    $('#painel-historico-estilo').addEventListener('click', () => {
      if (videoAtual) aoHistorico?.(videoAtual.id, { estilo: aba, aoEscolher: id => abrirVersao(videoAtual.id, id) });
    });
    $('#painel-exibir-biblioteca').addEventListener('click', async () => {
      const { exibida } = resumoDaAba();
      if (!videoAtual || !exibida?.id) return;
      try {
        await api(`/api/resumos/${encodeURIComponent(videoAtual.id)}/selecao`, { method: 'POST', body: JSON.stringify({ versaoId: exibida.id }) });
        revisaoVersoes++;
        versoes = versoes.map(v => ({ ...v, selecionada: v.id === exibida.id }));
        $('#painel-copia-status').textContent = 'Esta versão agora é a exibida na Biblioteca.';
        aoFixar?.(videoAtual.id);
      } catch (erro) { $('#painel-copia-status').textContent = `Não foi possível fixar a versão: ${erro.message}`; }
      desenharAbas();
      desenharResumo();
    });
    $('#painel-desafixar').addEventListener('click', async () => {
      if (!videoAtual) return;
      try {
        await api(`/api/resumos/${encodeURIComponent(videoAtual.id)}/selecao`, { method: 'DELETE' });
        revisaoVersoes++;
        versoes = versoes.map(v => ({ ...v, selecionada: false }));
        $('#painel-copia-status').textContent = 'A Biblioteca voltou a mostrar o resumo pronto mais recente.';
        aoFixar?.(videoAtual.id);
      } catch (erro) { $('#painel-copia-status').textContent = `Não foi possível remover a fixação: ${erro.message}`; }
      desenharAbas();
      desenharResumo();
    });
    // Grupo de abas operável por teclado: setas, Home e End.
    $('#painel-resumo-abas').addEventListener('keydown', evento => {
      if (!estilos?.length) return;
      const ordem = estilos.map(e => e.id);
      const atual = ordem.indexOf(aba);
      const destino = evento.key === 'ArrowRight' ? ordem[(atual + 1) % ordem.length]
        : evento.key === 'ArrowLeft' ? ordem[(atual - 1 + ordem.length) % ordem.length]
          : evento.key === 'Home' ? ordem[0]
            : evento.key === 'End' ? ordem.at(-1) : null;
      if (!destino) return;
      evento.preventDefault();
      trocarAba(destino, true);
    });
    $('#fechar-painel').addEventListener('click', fechar);
    // Trocar a apresentação não refaz a chamada de rede nem toca no banco:
    // os mesmos segmentos são redesenhados.
    for (const id of ['#mostrar-tempos', '#texto-corrido']) {
      $(id)?.addEventListener('change', () => {
        desenharTranscricao();
        // Gravar a cada troca é barato e garante o estado mesmo se o painel
        // for fechado por Esc, clique no fundo ou recarregamento abrupto.
        salvarLeitura({
          mostrarTempos: $('#mostrar-tempos')?.checked !== false,
          textoCorrido: $('#texto-corrido')?.checked === true,
        });
      });
    }
    aplicarPreferenciasDeLeitura();
    $('#painel-fundo').addEventListener('click', fechar);

    // Esc fecha só o painel — nunca a tela por trás.
    document.addEventListener('keydown', evento => {
      if (evento.key === 'Escape' && !painel.hidden) {
        evento.stopPropagation();
        fechar();
      }
    });

    // Foco preso dentro do painel enquanto aberto.
    painel.addEventListener('keydown', evento => {
      if (evento.key !== 'Tab' || painel.hidden) return;
      const focaveis = [...painel.querySelectorAll('button, a[href], input, [tabindex]:not([tabindex="-1"])')]
        .filter(el => !el.disabled && el.offsetParent !== null);
      if (!focaveis.length) return;
      const primeiro = focaveis[0];
      const ultimo = focaveis.at(-1);
      if (evento.shiftKey && document.activeElement === primeiro) {
        evento.preventDefault();
        ultimo.focus();
      } else if (!evento.shiftKey && document.activeElement === ultimo) {
        evento.preventDefault();
        primeiro.focus();
      }
    });
  }

  /** Abre uma versão específica (escolhida no histórico) na aba dela. */
  function abrirVersao(videoId, versaoId) {
    if (!videoAtual || videoAtual.id !== videoId || painel.hidden) { void abrir(videoId, { versaoId }); return; }
    const versao = versoes.find(v => v.id === versaoId);
    if (!versao) return;
    aba = versao.estilo;
    versaoEscolhida = versaoId;
    desenharAbas();
    desenharResumo();
  }

  /**
   * Depois de enfileirar pelo painel: o painel continua aberto e a aba passa a
   * mostrar "na fila"/"em execução" até a geração terminar.
   */
  function acompanharResumos(resultado, contexto = {}) {
    // Pedido feito para o estilo desta aba: a aba passa a acompanhar a nova
    // versão (prévia, desfecho) em vez de continuar presa à versão aberta.
    if (resultado?.trabalhos?.length && contexto.estilo === aba) versaoEscolhida = null;
    if (!resultado?.trabalhos?.length) {
      $('#painel-copia-status').textContent = resultado?.ignorados?.length
        ? 'Nenhum resumo foi enfileirado: o vídeo não tem transcrição disponível.'
        : 'O resumo deste estilo já está pronto e foi preservado. Nada foi gerado.';
    }
    void recarregarVersoes();
  }

  return {
    ligar, abrir, fechar, abrirVersao, acompanharResumos,
    get aberto() { return !painel.hidden; }, get video() { return videoAtual; },
  };
}
