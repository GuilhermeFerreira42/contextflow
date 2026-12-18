/**
 * Notificações — sino, contador e lista paginada
 * (SPEC f7-selecao-resultados-notificacoes, item 3).
 *
 * Só apresentação. Os dados chegam prontos do módulo de integração e as
 * ações voltam para ele por callbacks: aqui não se decide nada sobre leitura,
 * navegação, remoção ou preferência.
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

export function criarPainelNotificacoes({ $, armazenamento, aoAbrir, aoRemover, aoLimpar, aoSincronizar, aoCarregarMais }) {
  const sino = $('#abrir-notificacoes');
  const contador = $('#notificacoes-contador');
  const painel = $('#painel-notificacoes');
  const lista = $('#lista-notificacoes');
  const mais = $('#mais-notificacoes');
  const limpar = $('#limpar-notificacoes');
  const aviso = $('#notificacoes-aviso');
  const preferencia = $('#notificacoes-preferencia');
  const preferenciaResultado = $('#notificacoes-preferencia-resultado');

  let itens = [];
  let proximoCursor = null;
  let naoLidas = 0;
  let paginasCarregadas = 1;

  function desenharContador() {
    contador.hidden = naoLidas === 0;
    contador.textContent = naoLidas > 99 ? '99+' : String(naoLidas);
    sino.setAttribute('aria-label', naoLidas
      ? `Notificações: ${naoLidas} não ${naoLidas === 1 ? 'lida' : 'lidas'}`
      : 'Notificações');
  }

  function desenhar() {
    // A lista é recriada a cada desenho. Sem isto, quem navega pelo teclado
    // perderia o foco depois de clicar num item (ele cairia no `body`): guarda
    // o item e a ação focados e devolve o foco ao mesmo botão.
    const focado = lista.contains(document.activeElement) ? document.activeElement : null;
    const idFocado = focado?.closest('.notificacao')?.dataset.id;
    const acaoFocada = focado?.dataset.acao;
    desenharContador();
    limpar.hidden = itens.length === 0;
    mais.hidden = !proximoCursor;
    if (!itens.length) {
      lista.replaceChildren(el('li', { classe: 'notificacao-vazia', texto: 'Nenhuma notificação.' }));
      return;
    }
    lista.replaceChildren(...itens.map(item));
    if (idFocado && acaoFocada) {
      lista.querySelector(`.notificacao[data-id="${CSS.escape(idFocado)}"] [data-acao="${CSS.escape(acaoFocada)}"]`)
        ?.focus({ preventScroll: true });
    }
  }

  function item(n) {
    const corpo = el('button', {
      type: 'button', classe: 'notificacao-corpo', dataset: { acao: 'abrir' },
      'aria-label': `${n.titulo}. ${n.descricao}${n.lida ? '' : ' Não lida.'}`,
    },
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

    return el('li', { classe: 'notificacao', dataset: { id: n.id, evento: n.evento, lida: String(n.lida) } }, corpo, acoes);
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

  return {
    ligar,
    abrir,
    fechar,
    mostrarAviso,
    get aberto() { return !painel.hidden; },
    get proximoCursor() { return proximoCursor; },

    /** Substitui a lista pela primeira página (abertura, recarregamento, "Limpar tudo"). */
    definir(novos, cursor, naoLidasServidor) {
      itens = [...novos];
      proximoCursor = cursor;
      paginasCarregadas = 1;
      naoLidas = naoLidasServidor;
      desenhar();
    },
    /**
     * Sincronização com o painel aberto: atualiza o que já está na tela e
     * acrescenta o que chegou no topo, sem desfazer as páginas carregadas.
     */
    mesclar(novos, cursor, naoLidasServidor) {
      const porId = new Map(novos.map(n => [n.id, n]));
      itens = itens.map(n => porId.get(n.id) ?? n);
      const conhecidos = new Set(itens.map(n => n.id));
      itens.unshift(...novos.filter(n => !conhecidos.has(n.id)));
      if (paginasCarregadas === 1) proximoCursor = cursor;
      naoLidas = naoLidasServidor;
      desenhar();
    },
    acrescentar(novos, cursor, naoLidasServidor) {
      const conhecidos = new Set(itens.map(n => n.id));
      itens.push(...novos.filter(n => !conhecidos.has(n.id)));
      proximoCursor = cursor;
      paginasCarregadas += 1;
      naoLidas = naoLidasServidor;
      desenhar();
    },
    marcarLida(id) {
      const n = itens.find(candidato => candidato.id === id);
      if (n && !n.lida) {
        n.lida = true;
        naoLidas = Math.max(0, naoLidas - 1);
      }
      desenhar();
    },
    removerDaLista(id) {
      const posicao = itens.findIndex(candidato => candidato.id === id);
      if (posicao < 0) return;
      if (!itens[posicao].lida) naoLidas = Math.max(0, naoLidas - 1);
      itens.splice(posicao, 1);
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
      desenhar();
    },
    definirPreferencia(valor) {
      preferencia.value = valor;
    },
  };
}
