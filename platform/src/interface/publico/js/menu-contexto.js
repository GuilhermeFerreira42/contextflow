/**
 * Menu de contexto reutilizável (SPEC 2026-12-23-menu-contexto).
 *
 * O chamador entrega itens e, opcionalmente, uma função assíncrona que os
 * monta. A função pode falhar: nesse caso o menu mostra o erro e nenhuma ação
 * é apresentada como disponível. Submenus assíncronos têm o mesmo tratamento.
 * Cada abertura invalida as respostas das aberturas anteriores.
 *
 * Item: { id, rotulo, disabled, title, perigo, separator, submenu, url,
 *         aoSelecionar }. `submenu` pode ser um array ou uma função assíncrona.
 */
export function criarMenuContexto({ aoMensagem } = {}) {
  const menu = document.createElement('div');
  menu.id = 'menu-contexto';
  menu.className = 'menu-contexto';
  menu.hidden = true;
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Ações');

  const submenu = document.createElement('div');
  submenu.id = 'menu-contexto-submenu';
  submenu.className = 'menu-contexto menu-contexto-submenu';
  submenu.hidden = true;
  submenu.setAttribute('role', 'menu');
  submenu.setAttribute('aria-label', 'Submenu');

  const status = document.createElement('div');
  status.className = 'menu-contexto-status';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.hidden = true;
  document.body.append(menu, submenu, status);

  let aberto = false;
  let geracao = 0;
  let geracaoSubmenu = 0;
  let origem = null;
  let focoAnterior = null;
  let paiSubmenu = null;
  let atual = null;
  let timerStatus = null;
  let posicoesRolagem = new WeakMap();
  let posicaoJanela = { x: 0, y: 0 };
  const descricoes = new WeakMap();

  function mensagem(texto, tipo = 'info') {
    if (aoMensagem) {
      aoMensagem(texto, tipo);
      return;
    }
    clearTimeout(timerStatus);
    status.textContent = texto;
    status.dataset.tipo = tipo;
    status.hidden = false;
    timerStatus = setTimeout(() => { status.hidden = true; }, tipo === 'erro' ? 10000 : 5000);
  }

  function capturarRolagens() {
    posicaoJanela = { x: window.scrollX, y: window.scrollY };
    posicoesRolagem = new WeakMap();
    for (const elemento of document.querySelectorAll('*')) {
      if (elemento === menu || elemento === submenu || menu.contains(elemento) || submenu.contains(elemento)) continue;
      posicoesRolagem.set(elemento, { x: elemento.scrollLeft, y: elemento.scrollTop });
    }
  }

  function definirExpandido(elemento, valor) {
    if (elemento?.isConnected && elemento.hasAttribute('aria-haspopup')) {
      elemento.setAttribute('aria-expanded', String(valor));
    }
  }

  function focoDoOrigem() {
    const alvo = origem?.isConnected ? origem : focoAnterior;
    if (alvo?.isConnected && typeof alvo.focus === 'function') alvo.focus({ preventScroll: true });
  }

  function fecharSubmenu({ devolverFoco = false } = {}) {
    geracaoSubmenu++;
    submenu.hidden = true;
    if (paiSubmenu) {
      definirExpandido(paiSubmenu, false);
      if (devolverFoco && paiSubmenu.isConnected) paiSubmenu.focus({ preventScroll: true });
    }
    paiSubmenu = null;
  }

  function fechar({ devolverFoco = false } = {}) {
    if (!aberto) return;
    aberto = false;
    geracao++;
    fecharSubmenu();
    menu.hidden = true;
    definirExpandido(origem, false);
    if (devolverFoco) focoDoOrigem();
    origem = null;
    focoAnterior = null;
    atual = null;
  }

  function limitar(valor, maximo) {
    return Math.max(8, Math.min(valor, Math.max(8, maximo)));
  }

  function posicionar() {
    if (!aberto || !atual) return;
    const margem = 8;
    const largura = menu.offsetWidth;
    const altura = menu.offsetHeight;
    menu.style.left = `${Math.round(limitar(atual.x, window.innerWidth - largura - margem))}px`;
    menu.style.top = `${Math.round(limitar(atual.y, window.innerHeight - altura - margem))}px`;
  }

  function posicionarSubmenu(parent) {
    if (submenu.hidden || !parent?.isConnected) return;
    const margem = 8;
    const caixa = parent.getBoundingClientRect();
    const largura = submenu.offsetWidth;
    const altura = submenu.offsetHeight;
    let esquerda = caixa.right + 4;
    if (esquerda + largura > window.innerWidth - margem) esquerda = caixa.left - largura - 4;
    esquerda = limitar(esquerda, window.innerWidth - largura - margem);
    const topo = limitar(caixa.top, window.innerHeight - altura - margem);
    submenu.style.left = `${Math.round(esquerda)}px`;
    submenu.style.top = `${Math.round(topo)}px`;
  }

  function itensDe(painel) {
    return [...painel.querySelectorAll('button[role="menuitem"]:not(:disabled), a[role="menuitem"]:not([aria-disabled="true"])')];
  }

  function separador() {
    const linha = document.createElement('div');
    linha.className = 'menu-contexto-separador';
    linha.setAttribute('role', 'separator');
    return linha;
  }

  function textoCarregamento(painel) {
    const texto = document.createElement('p');
    texto.className = 'menu-contexto-carregando';
    texto.textContent = 'Carregando ações…';
    painel.replaceChildren(texto);
  }

  function erroNoPainel(painel, erro, repetir) {
    const texto = document.createElement('p');
    texto.className = 'menu-contexto-erro';
    texto.setAttribute('role', 'alert');
    texto.textContent = `Não foi possível carregar as ações: ${erro?.message ?? 'erro desconhecido'}`;
    const tentar = document.createElement('button');
    tentar.type = 'button';
    tentar.className = 'menu-contexto-tentar';
    tentar.setAttribute('role', 'menuitem');
    tentar.tabIndex = -1;
    tentar.textContent = 'Tentar de novo';
    tentar.addEventListener('click', () => { void repetir(); });
    painel.replaceChildren(texto, tentar);
    tentar.focus({ preventScroll: true });
  }

  async function resolver(conteudo) {
    return typeof conteudo === 'function' ? await conteudo() : await conteudo;
  }

  async function executar(item) {
    if (item.disabled) return;
    fechar({ devolverFoco: true });
    try { await item.aoSelecionar?.(); }
    catch (erro) { mensagem(`Não foi possível executar a ação: ${erro?.message ?? 'erro desconhecido'}`, 'erro'); }
  }

  async function abrirSubmenu(item, parent) {
    if (!aberto || item.disabled) return;
    if (paiSubmenu && paiSubmenu !== parent) fecharSubmenu();
    paiSubmenu = parent;
    definirExpandido(parent, true);
    const token = ++geracaoSubmenu;
    submenu.hidden = false;
    textoCarregamento(submenu);
    posicionarSubmenu(parent);
    try {
      const lista = await resolver(item.submenu);
      if (!aberto || token !== geracaoSubmenu) return;
      renderizarItens(submenu, lista);
      posicionarSubmenu(parent);
      itensDe(submenu)[0]?.focus({ preventScroll: true });
    } catch (erro) {
      if (!aberto || token !== geracaoSubmenu) return;
      erroNoPainel(submenu, erro, () => abrirSubmenu(item, parent));
    }
  }

  function renderizarItens(painel, lista) {
    if (!Array.isArray(lista)) throw new Error('resposta inesperada do menu');
    const nos = lista.map(item => {
      if (item.separator) return separador();
      if (item.url) {
        const segura = urlExternaValida(item.url, { youtube: item.youtube === true });
        item = segura ? { ...item, url: segura } : {
          ...item, url: null, disabled: true, submenu: null, aoSelecionar: null, motivo: 'URL inválida',
        };
      }
      const externo = Boolean(item.url);
      const botao = document.createElement(externo ? 'a' : 'button');
      if (!externo) botao.type = 'button';
      botao.className = `menu-contexto-item${item.perigo ? ' perigo' : ''}${item.submenu ? ' com-submenu' : ''}`;
      botao.setAttribute('role', 'menuitem');
      botao.tabIndex = -1;
      if (item.id) botao.dataset.acao = item.id;
      if (item.title || item.disabled) botao.title = item.title ?? item.rotulo;
      if (item.disabled) {
        if (externo) botao.setAttribute('aria-disabled', 'true');
        else botao.disabled = true;
      }
      if (externo) {
        botao.href = item.url;
        botao.target = '_blank';
        botao.rel = 'noopener noreferrer';
      }
      descricoes.set(botao, item);
      const rotulo = document.createElement('span');
      rotulo.textContent = item.rotulo;
      botao.append(rotulo);
      if (item.motivo) {
        const motivo = document.createElement('span');
        motivo.className = 'menu-contexto-motivo';
        motivo.textContent = item.motivo;
        botao.append(motivo);
      }
      if (item.submenu) {
        botao.setAttribute('aria-haspopup', 'menu');
        botao.setAttribute('aria-expanded', 'false');
        const seta = document.createElement('span');
        seta.className = 'menu-contexto-seta';
        seta.setAttribute('aria-hidden', 'true');
        seta.textContent = '▸';
        botao.append(seta);
        botao.addEventListener('click', evento => {
          evento.preventDefault();
          void abrirSubmenu(item, botao);
        });
      } else if (externo) {
        botao.addEventListener('click', evento => {
          if (item.disabled) { evento.preventDefault(); return; }
          fechar({ devolverFoco: true });
        });
      } else {
        botao.addEventListener('click', () => { void executar(item); });
      }
      return botao;
    });
    painel.replaceChildren(...nos);
  }

  function navegar(evento, painel) {
    const focaveis = itensDe(painel);
    const atualFoco = focaveis.indexOf(document.activeElement);
    if (evento.key === 'ArrowRight' && painel === menu) {
      const item = descricoes.get(document.activeElement);
      if (item?.submenu && !item.disabled) {
        evento.preventDefault();
        void abrirSubmenu(item, document.activeElement);
      }
      return;
    }
    if (evento.key === 'ArrowLeft' && painel === submenu) {
      evento.preventDefault();
      fecharSubmenu({ devolverFoco: true });
      return;
    }
    const destino = evento.key === 'ArrowDown' ? (atualFoco + 1) % focaveis.length
      : evento.key === 'ArrowUp' ? (atualFoco - 1 + focaveis.length) % focaveis.length
        : evento.key === 'Home' ? 0
          : evento.key === 'End' ? focaveis.length - 1
            : null;
    if (destino !== null && focaveis.length) {
      evento.preventDefault();
      focaveis[destino].focus({ preventScroll: true });
      return;
    }
    if (evento.key === 'Tab') fechar({ devolverFoco: true });
  }

  async function abrir(opcoes) {
    if (!opcoes || !opcoes.itens) return;
    const { x = 8, y = 8, origem: origemInformada = null, itens, rotulo = 'Ações' } = opcoes;
    fechar();
    atual = { x, y, origem: origemInformada, itens, rotulo };
    origem = origemInformada;
    focoAnterior = document.activeElement;
    aberto = true;
    const token = ++geracao;
    capturarRolagens();
    menu.hidden = false;
    menu.setAttribute('aria-label', rotulo);
    definirExpandido(origem, true);
    textoCarregamento(menu);
    posicionar();
    try {
      const lista = await resolver(itens);
      if (!aberto || token !== geracao) return;
      renderizarItens(menu, lista);
      capturarRolagens();
      posicionar();
      itensDe(menu)[0]?.focus({ preventScroll: true });
    } catch (erro) {
      if (!aberto || token !== geracao) return;
      erroNoPainel(menu, erro, () => abrir(atual));
      mensagem(`Não foi possível carregar as ações: ${erro?.message ?? 'erro desconhecido'}`, 'erro');
    }
  }

  menu.addEventListener('keydown', evento => navegar(evento, menu));
  submenu.addEventListener('keydown', evento => navegar(evento, submenu));

  document.addEventListener('keydown', evento => {
    if (!aberto || evento.key !== 'Escape') return;
    evento.preventDefault();
    evento.stopImmediatePropagation();
    fechar({ devolverFoco: true });
  }, true);

  document.addEventListener('pointerdown', evento => {
    if (!aberto || menu.contains(evento.target) || submenu.contains(evento.target)) return;
    fechar();
  }, true);

  window.addEventListener('scroll', evento => {
    if (!aberto || menu.contains(evento.target) || submenu.contains(evento.target)) return;
    // A virtualização pode disparar scroll ao renderizar enquanto a carga do
    // menu ainda está em curso. Não confundir esse evento com rolagem do usuário.
    if (!menu.querySelector('[role="menuitem"]')) return;
    const alvo = evento.target;
    if (alvo === document || alvo === document.documentElement || alvo === document.body) {
      if (posicaoJanela.x === window.scrollX && posicaoJanela.y === window.scrollY) return;
    } else if (posicoesRolagem.has(alvo)) {
      const anterior = posicoesRolagem.get(alvo);
      if (anterior.x === alvo.scrollLeft && anterior.y === alvo.scrollTop) return;
    }
    fechar();
  }, true);
  window.addEventListener('resize', () => { if (aberto) fechar(); });

  return {
    abrir,
    fechar,
    get aberto() { return aberto; },
    get submenuAberto() { return !submenu.hidden; },
  };
}

/**
 * Só URLs externas explicitamente fornecidas pelo motor são abertas. Não se
 * constrói uma URL canônica a partir de IDs de canal, playlist ou vídeo.
 */
export function urlExternaValida(valor, { youtube = false } = {}) {
  if (typeof valor !== 'string' || !valor.trim()) return null;
  try {
    const url = new URL(valor);
    if (url.protocol !== 'https:' || !url.hostname) return null;
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    const youtubeValido = host === 'youtu.be' || host === 'youtube.com'
      || host.endsWith('.youtube.com');
    if (youtube && !youtubeValido) return null;
    if (!youtube && !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(host)) return null;
    return url.href;
  } catch {
    return null;
  }
}
