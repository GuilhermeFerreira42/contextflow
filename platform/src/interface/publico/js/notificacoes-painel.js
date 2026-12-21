/**
 * Notificações — sino, contador, filtros e lista paginada
 * (SPEC f7-selecao-resultados-notificacoes, item 3; SPEC f8, fatia 3:
 * filtros por grupo, contagem de não lidas por grupo e etiqueta por tipo).
 *
 * Só apresentação. Os dados chegam prontos do módulo de integração e as
 * ações voltam para ele por callbacks: aqui não se decide nada sobre leitura,
 * navegação, remoção, filtro ou preferência.
 */

const FORMATO_DATA = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

const el = (tag, props = {}, ...filhos) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'classe') n.className = v;
    else if (k === 'texto') n.textContent = v;
    else if (k === 'dataset') Object.assign(n.dataset, v);
    else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v === true ? '' : String(v));
  }
  n.append(...filhos.filter(Boolean));
  return n;
};

/** Tipo de cada notificação: rótulo da etiqueta e grupo do filtro. */
const TIPOS = {
  importacao: { rotulo: 'Vídeo', grupo: 'importacoes' },
  playlist: { rotulo: 'Playlist', grupo: 'importacoes' },
  lote: { rotulo: 'Lote', grupo: 'importacoes' },
  resumo: { rotulo: 'Resumo', grupo: 'resumos' },
};

const FILTROS = [
  { id: 'todas', rotulo: 'Todas' },
  { id: 'importacoes', rotulo: 'Importações' },
  { id: 'resumos', rotulo: 'Resumos' },
];

const VAZIO = {
  todas: 'Nenhuma notificação.',
  importacoes: 'Nenhuma notificação de importações.',
  resumos: 'Nenhuma notificação de resumos.',
};

/*
 * Ícones por tipo: formas simples, traçadas com a cor do texto, para não
 * depender de fonte de símbolos. `viewBox` 16×16, o mesmo tamanho do selo.
 */
const NS = 'http://www.w3.org/2000/svg';
const CAMINHOS = {
  importacao: ['M2.5 4.5h11v7h-11z', 'M6.5 6.2v3.6l3-1.8z'],
  playlist: ['M3 4h10', 'M3 8h10', 'M3 12h6'],
  lote: ['M8 2.5l5.5 2.75L8 8 2.5 5.25z', 'M2.5 8l5.5 2.75L13.5 8', 'M2.5 10.75l5.5 2.75 5.5-2.75'],
  resumo: ['M4 2.5h5.5l2.5 2.5v8.5H4z', 'M6 8h4', 'M6 10.5h4'],
};

function icone(tipo) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.4');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of CAMINHOS[tipo] ?? CAMINHOS.importacao) {
    const caminho = document.createElementNS(NS, 'path');
    caminho.setAttribute('d', d);
    svg.append(caminho);
  }
  return svg;
}

/** O que a lista mostra quando o destino da notificação não existe mais. */
function avisosDeIndisponibilidade(n) {
  const avisos = [];
  if (n.videoId && !n.videoDisponivel) avisos.push('O vídeo foi removido da Biblioteca.');
  if (!n.trabalhoDisponivel) avisos.push('O registro desta tarefa não está mais no histórico de importações.');
  if (!avisos.length && !n.videoDisponivel) avisos.push('Não há destino para abrir.');
  return avisos.map(texto => el('span', { classe: 'notificacao-indisponivel', texto }));
}

/** Destino do clique no corpo: o vídeo, quando existe; senão o trabalho. */
const destinoPrincipal = n => (n.videoDisponivel ? 'video' : n.trabalhoDisponivel ? 'trabalho' : null);

export function criarPainelNotificacoes({ $, armazenamento, aoAbrir, aoRemover, aoLimpar, aoSincronizar, aoCarregarMais, aoTrocarGrupo }) {
  const sino = $('#abrir-notificacoes');
  const contador = $('#notificacoes-contador');
  const painel = $('#painel-notificacoes');
  const lista = $('#lista-notificacoes');
  const mais = $('#mais-notificacoes');
  const limpar = $('#limpar-notificacoes');
  const aviso = $('#notificacoes-aviso');
  const preferencia = $('#notificacoes-preferencia');
  const preferenciaResultado = $('#notificacoes-preferencia-resultado');
  const botoesFiltro = [...document.querySelectorAll('#notificacoes-filtros [data-grupo]')];

  let itens = [];
  let proximoCursor = null;
  let naoLidas = 0;
  let total = 0;
  let naoLidasPorGrupo = { importacoes: 0, resumos: 0 };
  let paginasCarregadas = 1;
  /** Filtro ativo: `todas`, `importacoes` ou `resumos`. */
  let grupo = 'todas';

  const grupoDoItem = n => TIPOS[n.tipo]?.grupo ?? 'importacoes';

  function desenharContador() {
    contador.hidden = naoLidas === 0;
    contador.textContent = naoLidas > 99 ? '99+' : String(naoLidas);
    // O número do sino é o total; a divisão por grupo vai no rótulo acessível.
    const partes = [];
    if (naoLidasPorGrupo.importacoes) partes.push(`Importações: ${naoLidasPorGrupo.importacoes}`);
    if (naoLidasPorGrupo.resumos) partes.push(`Resumos: ${naoLidasPorGrupo.resumos}`);
    const rotulo = naoLidas
      ? `Notificações: ${naoLidas} não ${naoLidas === 1 ? 'lida' : 'lidas'}${partes.length ? ` (${partes.join(', ')})` : ''}`
      : 'Notificações';
    sino.setAttribute('aria-label', rotulo);
    sino.title = rotulo;
  }

  function desenharFiltros() {
    for (const botao of botoesFiltro) {
      const id = botao.dataset.grupo;
      botao.setAttribute('aria-pressed', String(id === grupo));
      const contagem = botao.querySelector('.notificacoes-filtro-contagem');
      if (!contagem) continue;
      const n = id === 'todas' ? naoLidas : (naoLidasPorGrupo[id] ?? 0);
      contagem.hidden = n === 0;
      contagem.textContent = n > 99 ? '99+' : String(n);
    }
  }

  function desenhar() {
    // A lista é recriada a cada desenho. Sem isto, quem navega pelo teclado
    // perderia o foco depois de clicar num item (ele cairia no `body`): guarda
    // o item e a ação focados e devolve o foco ao mesmo botão.
    const focado = lista.contains(document.activeElement) ? document.activeElement : null;
    const idFocado = focado?.closest('.notificacao')?.dataset.id;
    const acaoFocada = focado?.dataset.acao;
    desenharContador();
    desenharFiltros();
    // "Limpar tudo" é global: existe enquanto houver notificação em qualquer grupo.
    limpar.hidden = total === 0;
    mais.hidden = !proximoCursor;
    if (!itens.length) {
      lista.replaceChildren(el('li', { classe: 'notificacao-vazia', texto: VAZIO[grupo] ?? VAZIO.todas }));
      return;
    }
    lista.replaceChildren(...itens.map(item));
    if (idFocado && acaoFocada) {
      lista.querySelector(`.notificacao[data-id="${CSS.escape(idFocado)}"] [data-acao="${CSS.escape(acaoFocada)}"]`)
        ?.focus({ preventScroll: true });
    }
  }

  function item(n) {
    const tipo = TIPOS[n.tipo] ?? { rotulo: 'Notificação', grupo: 'importacoes' };
    const corpo = el('button', {
      type: 'button', classe: 'notificacao-corpo', dataset: { acao: 'abrir' },
      'aria-label': `${tipo.rotulo}. ${n.titulo}. ${n.descricao}${n.lida ? '' : ' Não lida.'}`,
    },
    el('span', { classe: 'notificacao-tipo', dataset: { tipo: n.tipo } }, icone(n.tipo), tipo.rotulo),
    el('span', { classe: 'notificacao-cabecalho' },
      el('strong', { classe: 'notificacao-titulo', texto: n.titulo }),
      n.lida ? null : el('span', { classe: 'notificacao-nao-lida', texto: 'Não lida' })),
    el('span', { classe: 'notificacao-descricao', texto: n.descricao }),
    n.detalhe ? el('span', { classe: 'notificacao-detalhe', texto: n.detalhe }) : null,
    el('span', { classe: 'notificacao-referencia', texto: n.referencia }),
    el('time', { classe: 'notificacao-data', datetime: n.criadoEm, texto: FORMATO_DATA.format(new Date(n.criadoEm)) }),
    ...avisosDeIndisponibilidade(n));

    const acoes = el('div', { classe: 'notificacao-acoes' });
    if (n.videoDisponivel) acoes.append(el('button', { type: 'button', classe: 'botao-secundario', dataset: { acao: 'video' }, texto: 'Abrir vídeo' }));
    if (n.trabalhoDisponivel) acoes.append(el('button', { type: 'button', classe: 'botao-secundario', dataset: { acao: 'trabalho' }, texto: 'Ver trabalho' }));
    acoes.append(el('button', {
      type: 'button', classe: 'botao-secundario botao-perigo', dataset: { acao: 'excluir' },
      'aria-label': `Excluir notificação: ${n.titulo}`, texto: 'Excluir',
    }));

    return el('li', { classe: 'notificacao', dataset: { id: n.id, evento: n.evento, tipo: n.tipo, lida: String(n.lida) } }, corpo, acoes);
  }

  /* ------------------------------------------------------------ abrir/fechar */

  function abrir() {
    if (!painel.hidden) return;
    painel.hidden = false;
    sino.setAttribute('aria-expanded', 'true');
    mostrarAviso('');
    void aoSincronizar?.();
  }

  function fechar({ devolverFoco = false } = {}) {
    if (painel.hidden) return;
    painel.hidden = true;
    sino.setAttribute('aria-expanded', 'false');
    if (devolverFoco) sino.focus();
  }

  function mostrarAviso(texto) {
    aviso.hidden = !texto;
    aviso.textContent = texto ?? '';
  }

  /* ---------------------------------------------------------------- eventos */

  function ligar() {
    sino.addEventListener('click', () => (painel.hidden ? abrir() : fechar({ devolverFoco: true })));

    // Escape fecha e devolve o foco ao sino.
    document.addEventListener('keydown', evento => {
      if (evento.key === 'Escape' && !painel.hidden) fechar({ devolverFoco: true });
    });
    // Clique fora fecha. `pointerdown` roda antes do clique: o controle de
    // destino (Filtros, um vídeo da grade) recebe o clique normalmente.
    document.addEventListener('pointerdown', evento => {
      if (painel.hidden) return;
      if (painel.contains(evento.target) || sino.contains(evento.target)) return;
      fechar();
    }, true);

    for (const botao of botoesFiltro) {
      botao.addEventListener('click', () => aoTrocarGrupo?.(botao.dataset.grupo));
    }

    lista.addEventListener('click', evento => {
      const botao = evento.target.closest('[data-acao]');
      const li = evento.target.closest('.notificacao');
      if (!botao || !li) return;
      const n = itens.find(candidato => candidato.id === li.dataset.id);
      if (!n) return;
      const acao = botao.dataset.acao;
      if (acao === 'excluir') aoRemover(n.id);
      else aoAbrir(n, acao === 'abrir' ? destinoPrincipal(n) : acao);
    });

    mais.addEventListener('click', () => aoCarregarMais?.());
    limpar.addEventListener('click', () => aoLimpar?.());

    preferencia.value = armazenamento.preferencia();
    preferencia.addEventListener('change', () => {
      const salva = armazenamento.definirPreferencia(preferencia.value);
      preferencia.value = salva;
      preferenciaResultado.textContent = salva === 'remover'
        ? 'Preferência salva: a notificação será removida depois de abrir o destino.'
        : 'Preferência salva: a notificação será mantida depois de abrir o destino.';
    });
  }

  /* ------------------------------------------------------------------ dados */

  /** Contagens globais da página: o filtro muda os itens, não o total. */
  function aplicarContagens(pagina) {
    naoLidas = pagina.naoLidas;
    total = pagina.total;
    naoLidasPorGrupo = pagina.naoLidasPorGrupo ?? { importacoes: 0, resumos: 0 };
  }

  /** Uma leitura pedida para outro filtro não pode entrar na lista atual. */
  const doGrupoAtual = pagina => (pagina.grupo ?? 'todas') === grupo;

  return {
    ligar,
    abrir,
    fechar,
    mostrarAviso,
    get aberto() { return !painel.hidden; },
    get proximoCursor() { return proximoCursor; },
    get grupo() { return grupo; },

    /** Substitui a lista pela primeira página (abertura, recarregamento, troca de filtro, "Limpar tudo"). */
    definir(pagina) {
      if (!doGrupoAtual(pagina)) return;
      itens = [...pagina.itens];
      proximoCursor = pagina.proximoCursor;
      paginasCarregadas = 1;
      aplicarContagens(pagina);
      desenhar();
    },
    /**
     * Sincronização com o painel aberto: atualiza o que já está na tela e
     * acrescenta o que chegou no topo, sem desfazer as páginas carregadas.
     */
    mesclar(pagina) {
      if (!doGrupoAtual(pagina)) return;
      const porId = new Map(pagina.itens.map(n => [n.id, n]));
      itens = itens.map(n => porId.get(n.id) ?? n);
      const conhecidos = new Set(itens.map(n => n.id));
      itens.unshift(...pagina.itens.filter(n => !conhecidos.has(n.id)));
      if (paginasCarregadas === 1) proximoCursor = pagina.proximoCursor;
      aplicarContagens(pagina);
      desenhar();
    },
    acrescentar(pagina) {
      if (!doGrupoAtual(pagina)) return;
      const conhecidos = new Set(itens.map(n => n.id));
      itens.push(...pagina.itens.filter(n => !conhecidos.has(n.id)));
      proximoCursor = pagina.proximoCursor;
      paginasCarregadas += 1;
      aplicarContagens(pagina);
      desenhar();
    },
    /** Troca o filtro: a lista volta a ser a primeira página do grupo novo. */
    trocarGrupo(novo) {
      if (!FILTROS.some(f => f.id === novo) || novo === grupo) return false;
      grupo = novo;
      itens = [];
      proximoCursor = null;
      paginasCarregadas = 1;
      desenhar();
      return true;
    },
    marcarLida(id) {
      const n = itens.find(candidato => candidato.id === id);
      if (n && !n.lida) {
        n.lida = true;
        naoLidas = Math.max(0, naoLidas - 1);
        const doGrupo = grupoDoItem(n);
        naoLidasPorGrupo[doGrupo] = Math.max(0, (naoLidasPorGrupo[doGrupo] ?? 0) - 1);
      }
      desenhar();
    },
    removerDaLista(id) {
      const posicao = itens.findIndex(candidato => candidato.id === id);
      if (posicao < 0) return;
      const n = itens[posicao];
      if (!n.lida) {
        naoLidas = Math.max(0, naoLidas - 1);
        const doGrupo = grupoDoItem(n);
        naoLidasPorGrupo[doGrupo] = Math.max(0, (naoLidasPorGrupo[doGrupo] ?? 0) - 1);
      }
      itens.splice(posicao, 1);
      total = Math.max(0, total - 1);
      desenhar();
      // Com o painel aberto, o foco não pode cair no vazio: vai para o item
      // que ocupou o lugar. Fechado (remoção depois de abrir o destino), o
      // foco fica onde a navegação o deixou.
      if (painel.hidden) return;
      const vizinho = lista.children[posicao] ?? lista.children[posicao - 1];
      (vizinho?.querySelector('.notificacao-corpo') ?? sino).focus({ preventScroll: true });
    },
    limparLista() {
      itens = [];
      proximoCursor = null;
      paginasCarregadas = 1;
      naoLidas = 0;
      total = 0;
      naoLidasPorGrupo = { importacoes: 0, resumos: 0 };
      desenhar();
    },
    definirPreferencia(valor) {
      preferencia.value = valor;
    },
  };
}
