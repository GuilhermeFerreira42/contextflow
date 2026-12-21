/**
 * Seta do botão dividido "Gerar …": menu de estilos com o padrão identificado.
 *
 * SPEC f6-estilo-padrao-e-selecao-resumos. Quem chama informa:
 *  - `gatilho`: o botão da seta;
 *  - `garantirEstilos(opcoes)`: leitura única de catálogo + preferência (cacheada);
 *    devolve `{ estilos, padrao, motivo }` — `padrao` nulo quando a preferência
 *    não pôde ser lida, e nesse caso as opções continuam na tela;
 *  - `aoEscolher(id)`: abre a mesma confirmação com a escolha pontual.
 *
 * Sem catálogo e preferência legidos, nenhuma escolha é possível: o menu
 * mostra o erro e "Tentar de novo" (nova leitura). O menu vive no `body`, em
 * posição fixa calculada, para caber na área visível mesmo em janela estreita
 * e para não ser cortado por contêineres com rolagem.
 */
export function criarMenuEstilo({ gatilho, garantirEstilos, aoEscolher, id, rotulo = 'Estilos de resumo' }) {
  const menu = document.createElement('div');
  menu.className = 'menu-estilo';
  menu.id = id;
  menu.hidden = true;
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', rotulo);
  document.body.append(menu);
  gatilho.setAttribute('aria-haspopup', 'menu');
  gatilho.setAttribute('aria-expanded', 'false');
  gatilho.setAttribute('aria-controls', id);

  let aberto = false;
  let leitura = 0;

  const itens = () => [...menu.querySelectorAll('[role="menuitem"], [data-acao="tentar"]')];
  const reposicionar = () => posicionar();

  function posicionar() {
    if (!aberto) return;
    const caixa = gatilho.getBoundingClientRect();
    const margem = 8;
    const largura = menu.offsetWidth, altura = menu.offsetHeight;
    const esquerda = Math.max(margem, Math.min(caixa.right - largura, window.innerWidth - largura - margem));
    const abaixo = caixa.bottom + 4;
    const topo = abaixo + altura <= window.innerHeight - margem
      ? abaixo
      : Math.max(margem, caixa.top - altura - 4);
    menu.style.left = `${Math.round(esquerda)}px`;
    menu.style.top = `${Math.round(topo)}px`;
  }

  function fechar({ devolverFoco = false } = {}) {
    if (!aberto) return;
    aberto = false;
    leitura++;
    menu.hidden = true;
    gatilho.setAttribute('aria-expanded', 'false');
    window.removeEventListener('resize', reposicionar);
    window.removeEventListener('scroll', reposicionar, true);
    if (devolverFoco) gatilho.focus({ preventScroll: true });
  }

  function item(estilo, padrao) {
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'menu-estilo-item';
    botao.setAttribute('role', 'menuitem');
    botao.dataset.estilo = estilo.id;
    botao.dataset.padrao = padrao ? 'sim' : 'nao';
    botao.tabIndex = -1;
    const nome = document.createElement('span');
    nome.className = 'menu-estilo-nome';
    nome.textContent = estilo.rotulo;
    botao.append(nome);
    if (padrao) {
      const marca = document.createElement('span');
      marca.className = 'menu-estilo-padrao';
      marca.textContent = '(padrão)';
      botao.append(marca);
    }
    if (estilo.descricao) {
      const descricao = document.createElement('span');
      descricao.className = 'menu-estilo-descricao';
      descricao.textContent = estilo.descricao;
      botao.append(descricao);
    }
    botao.addEventListener('click', () => {
      fechar({ devolverFoco: true });
      aoEscolher(estilo.id);
    });
    return botao;
  }

  function mostrarErro(erro) {
    const texto = document.createElement('p');
    texto.className = 'menu-estilo-erro';
    texto.setAttribute('role', 'alert');
    texto.textContent = `Não foi possível carregar os estilos de resumo: ${erro.message}`;
    const tentar = document.createElement('button');
    tentar.type = 'button';
    tentar.className = 'botao-secundario';
    tentar.dataset.acao = 'tentar';
    tentar.tabIndex = -1;
    tentar.textContent = 'Tentar de novo';
    tentar.addEventListener('click', () => { void abrir({ forcar: true }); });
    menu.replaceChildren(texto, tentar);
    posicionar();
    tentar.focus({ preventScroll: true });
  }

  /**
   * Catálogo lido, preferência não: as opções ficam, nenhuma marcada como
   * padrão, e o motivo aparece com uma nova tentativa. O menu nunca escolhe
   * sozinho — só `aoEscolher` age.
   */
  function aviso(motivo) {
    const caixa = document.createElement('div');
    caixa.className = 'menu-estilo-aviso';
    const texto = document.createElement('p');
    texto.setAttribute('role', 'note');
    texto.textContent = `Não foi possível identificar o estilo padrão: ${motivo} Escolha um estilo para esta geração; a preferência global não é alterada.`;
    const tentar = document.createElement('button');
    tentar.type = 'button';
    tentar.className = 'botao-secundario';
    tentar.dataset.acao = 'tentar';
    tentar.tabIndex = -1;
    tentar.textContent = 'Tentar de novo';
    tentar.addEventListener('click', () => { void abrir({ forcar: true }); });
    caixa.append(texto, tentar);
    return caixa;
  }

  /** Abre (ou relê, se já aberto) o menu. Nunca escolhe sozinho: só `aoEscolher` age. */
  async function abrir({ forcar = false } = {}) {
    aberto = true;
    const atual = ++leitura;
    menu.hidden = false;
    gatilho.setAttribute('aria-expanded', 'true');
    const carregando = document.createElement('p');
    carregando.className = 'menu-estilo-carregando';
    carregando.textContent = 'Carregando estilos…';
    menu.replaceChildren(carregando);
    posicionar();
    window.addEventListener('resize', reposicionar);
    window.addEventListener('scroll', reposicionar, true);
    try {
      const { estilos, padrao, motivo } = await garantirEstilos({ forcar });
      // Resposta atrasada de uma leitura que já foi substituída ou fechada.
      if (!aberto || atual !== leitura) return;
      menu.replaceChildren(...(padrao ? [] : [aviso(motivo)]), ...estilos.map(estilo => item(estilo, estilo.id === padrao)));
      posicionar();
      (menu.querySelector('[data-padrao="sim"]') ?? menu.querySelector('.menu-estilo-item') ?? itens()[0])?.focus({ preventScroll: true });
    } catch (erro) {
      if (!aberto || atual !== leitura) return;
      mostrarErro(erro);
    }
  }

  gatilho.addEventListener('click', () => {
    if (aberto) fechar({ devolverFoco: true });
    else void abrir();
  });

  menu.addEventListener('keydown', evento => {
    const focaveis = itens();
    if (!focaveis.length) return;
    const atual = focaveis.indexOf(document.activeElement);
    const destino = evento.key === 'ArrowDown' ? (atual + 1) % focaveis.length
      : evento.key === 'ArrowUp' ? (atual - 1 + focaveis.length) % focaveis.length
        : evento.key === 'Home' ? 0
          : evento.key === 'End' ? focaveis.length - 1
            : null;
    if (destino !== null) {
      evento.preventDefault();
      focaveis[destino].focus();
      return;
    }
    // Tab sai do menu: o foco volta à seta e a navegação segue dali.
    if (evento.key === 'Tab') fechar({ devolverFoco: true });
  });

  // Escape é capturado antes dos demais ouvintes do documento (o painel e a
  // janela "Adicionar link" também escutam Escape): com o menu aberto, só o
  // menu fecha, e o foco volta para a seta.
  document.addEventListener('keydown', evento => {
    if (!aberto || evento.key !== 'Escape') return;
    evento.preventDefault();
    evento.stopImmediatePropagation();
    fechar({ devolverFoco: true });
  }, true);
  document.addEventListener('pointerdown', evento => {
    if (!aberto || menu.contains(evento.target) || gatilho.contains(evento.target)) return;
    fechar();
  }, true);

  return { abrir, fechar, get aberto() { return aberto; } };
}
