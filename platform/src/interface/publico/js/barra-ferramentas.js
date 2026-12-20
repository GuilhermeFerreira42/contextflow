/**
 * Barra de ferramentas da Biblioteca: uma linha, compacta por medição.
 *
 * SPEC 2026-12-20 (grupos 1 e 5). A barra nunca quebra em duas linhas. Este
 * módulo mede a linha e aplica o MENOR nível que cabe, do mais leve ao mais
 * forte (classes `c1`…`c6` em `#barra-biblioteca`, `data-nivel` para
 * conferência):
 *
 *   0  tudo na linha
 *   1  coleções no painel do botão "Coleções" (os mesmos elementos de antes)
 *   2  "Selecionar todos os resultados" vira "Selecionar todos"; menos espaço
 *   3  Ampliado/Compacto só com ícone
 *   4  "Visualização" só com o ícone; contador sem "· N resultados"
 *   5  ações de vídeo só com ícone
 *   6  a linha rola horizontalmente — o limite declarado
 *
 * Para voltar um nível exige-se folga de 24 px: sem ela, a barra oscilaria
 * quando a largura ficasse no limite.
 *
 * O módulo não conhece vídeos. Ele só mede, compacta e cuida do painel de
 * coleções (abrir, fechar, devolver o foco) e do menu "Leitura" (SPEC
 * 2026-12-20, grupo 4), que devolve a escolha — `true` ou `false` — para quem
 * sabe o que fazer com ela. Quem age é a grade.
 */

const NIVEL_MAXIMO = 6;
const FOLGA_PARA_DESCER = 24;
const MARGEM = 8;

export function criarBarraFerramentas({ barra, linha, gatilho, bloco, aoMudarNivel }) {
  if (!barra || !linha) return { medir() { return 0; }, fechar() {}, get nivel() { return 0; }, get aberto() { return false; } };

  let nivel = 0;
  let aberto = false;

  function aplicar(n) {
    for (let i = 1; i <= NIVEL_MAXIMO; i++) barra.classList.toggle(`c${i}`, i <= n);
    barra.dataset.nivel = String(n);
    // Rótulo curto: o texto do botão é o que está visível (o nome acessível
    // completo fica em `aria-label`).
    for (const el of barra.querySelectorAll('[data-rotulo-curto]')) {
      const texto = n >= Number(el.dataset.rotuloNivel) ? el.dataset.rotuloCurto : el.dataset.rotuloLongo;
      if (el.textContent !== texto) el.textContent = texto;
    }
    // Dica só quando o rótulo some (botão só com ícone).
    for (const el of barra.querySelectorAll('[data-dica]')) {
      if (n >= Number(el.dataset.dicaNivel)) el.title = el.dataset.dica;
      else el.removeAttribute('title');
    }
  }

  const transborda = () => linha.scrollWidth > linha.clientWidth + 1;
  const semFolga = () => linha.scrollWidth > linha.clientWidth - FOLGA_PARA_DESCER;

  /**
   * Escolhe o nível. Sobe enquanto não couber; depois tenta descer um a um e
   * só aceita se couber COM folga. A medição força o layout, então o estado
   * intermediário nunca é pintado: a tela só vê o nível final.
   */
  function medir() {
    const semSelecao = !gatilho.getClientRects().length;
    if (aberto && semSelecao) fechar();
    // Sem seleção a linha volta ao começo: o contador e "Selecionar todos"
    // são o que interessa, e ficariam fora da área se a linha tivesse
    // ficado rolada no nível 6.
    if (semSelecao && linha.scrollLeft) linha.scrollLeft = 0;
    let n = nivel;
    while (n < NIVEL_MAXIMO && transborda()) {
      n++;
      aplicar(n);
    }
    while (n > 0) {
      aplicar(n - 1);
      if (transborda() || semFolga()) {
        aplicar(n);
        break;
      }
      n--;
    }
    const mudou = n !== nivel;
    nivel = n;
    if (n === 0 && aberto) fechar();
    else if (aberto) posicionar();
    if (mudou) aoMudarNivel?.(n);
    return nivel;
  }

  // -------------------------------------------------------- painel de coleções

  function posicionar() {
    if (!aberto) return;
    const caixa = gatilho.getBoundingClientRect();
    const largura = bloco.offsetWidth;
    const altura = bloco.offsetHeight;
    const esquerda = Math.max(MARGEM, Math.min(caixa.left, window.innerWidth - largura - MARGEM));
    const abaixo = caixa.bottom + 4;
    const topo = abaixo + altura <= window.innerHeight - MARGEM
      ? abaixo
      : Math.max(MARGEM, caixa.top - altura - 4);
    bloco.style.left = `${Math.round(esquerda)}px`;
    bloco.style.top = `${Math.round(topo)}px`;
  }

  function fechar({ devolverFoco = false } = {}) {
    if (!aberto) return;
    aberto = false;
    bloco.classList.remove('aberto');
    bloco.style.left = '';
    bloco.style.top = '';
    gatilho.setAttribute('aria-expanded', 'false');
    window.removeEventListener('resize', reposicionar);
    window.removeEventListener('scroll', reposicionar, true);
    if (devolverFoco) gatilho.focus({ preventScroll: true });
  }

  function reposicionar() {
    // A linha rolando no nível 6 ou a janela mudando de tamanho: o painel
    // acompanha o botão; se o botão sair da tela, o painel fecha.
    if (!gatilho.getClientRects().length) fechar();
    else posicionar();
  }

  function abrir() {
    aberto = true;
    bloco.classList.add('aberto');
    gatilho.setAttribute('aria-expanded', 'true');
    posicionar();
    window.addEventListener('resize', reposicionar);
    window.addEventListener('scroll', reposicionar, true);
    bloco.querySelector('select')?.focus({ preventScroll: true });
  }

  gatilho.addEventListener('click', () => {
    if (aberto) fechar({ devolverFoco: true });
    else abrir();
  });

  // Uma ação do painel o fecha e o foco volta ao botão; quando a ação abre
  // uma janela modal, a janela assume o foco logo depois.
  for (const id of ['adicionar-colecao', 'desvincular-colecao', 'nova-colecao']) {
    bloco.querySelector('#' + id)?.addEventListener('click', () => fechar({ devolverFoco: true }), true);
  }

  // Escape é capturado antes dos demais ouvintes (o painel de Visualização e a
  // janela "Adicionar link" também escutam Escape): com o painel aberto, só
  // ele fecha, e o foco volta ao botão.
  document.addEventListener('keydown', evento => {
    if (!aberto || evento.key !== 'Escape') return;
    evento.preventDefault();
    evento.stopImmediatePropagation();
    fechar({ devolverFoco: true });
  }, true);

  document.addEventListener('pointerdown', evento => {
    if (!aberto || bloco.contains(evento.target) || gatilho.contains(evento.target)) return;
    fechar();
  }, true);

  // Tab para fora do painel: fecha, sem puxar o foco de volta.
  bloco.addEventListener('focusout', () => {
    setTimeout(() => {
      const ativo = document.activeElement;
      if (aberto && ativo && !bloco.contains(ativo) && !gatilho.contains(ativo)) fechar();
    }, 0);
  });

  // Teclado no nível 6: o navegador só rola até um controle que esteja
  // INTEIRAMENTE fora da área; um controle cortado pela metade ficaria com o
  // foco escondido. Aqui a linha rola até o controle focado por teclado. Com
  // ponteiro não: rolar durante o clique poderia fazer o clique cair em outro
  // elemento.
  linha.addEventListener('focusin', (evento) => {
    const el = evento.target;
    if (!(el instanceof HTMLElement) || !el.matches(':focus-visible')) return;
    const r = el.getBoundingClientRect();
    const caixa = linha.getBoundingClientRect();
    if (r.left < caixa.left || r.right > caixa.right) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });

  // A largura disponível muda com a janela, com a barra lateral e com o
  // menu móvel; o conteúdo muda quando a seleção aparece ou some.
  const observador = new ResizeObserver(() => medir());
  observador.observe(linha);
  document.fonts?.ready.then(() => medir());

  return {
    medir,
    fechar,
    get nivel() { return nivel; },
    get aberto() { return aberto; },
  };
}

/**
 * Menu "Leitura" da barra (SPEC 2026-12-20, grupo 4): duas escolhas
 * explícitas para a seleção — "Marcar como lidos" e "Marcar como não lidos".
 *
 * Não conhece vídeos nem IDs: recebe o estado de ocupação (para não abrir um
 * menu órfão de um botão desativado) e devolve a escolha. Posição fixa
 * calculada, para caber na área visível mesmo quando a linha rola (nível 6).
 *
 * @param {object} opcoes
 * @param {HTMLElement} opcoes.gatilho  botão "Leitura"
 * @param {HTMLElement} opcoes.menu     `#menu-leitura-biblioteca`
 * @param {(lido: boolean) => void} opcoes.aoEscolher
 */
export function criarMenuLeitura({ gatilho, menu, aoEscolher }) {
  if (!gatilho || !menu) return { abrir() {}, fechar() {}, definirOcupado() {}, get aberto() { return false; } };

  let aberto = false;
  const itens = () => [...menu.querySelectorAll('[role="menuitem"]')];

  function posicionar() {
    if (!aberto) return;
    const caixa = gatilho.getBoundingClientRect();
    const largura = menu.offsetWidth;
    const altura = menu.offsetHeight;
    const esquerda = Math.max(MARGEM, Math.min(caixa.left, window.innerWidth - largura - MARGEM));
    const abaixo = caixa.bottom + 4;
    const topo = abaixo + altura <= window.innerHeight - MARGEM
      ? abaixo
      : Math.max(MARGEM, caixa.top - altura - 4);
    menu.style.left = `${Math.round(esquerda)}px`;
    menu.style.top = `${Math.round(topo)}px`;
  }

  function fechar({ devolverFoco = false } = {}) {
    if (!aberto) return;
    aberto = false;
    menu.hidden = true;
    menu.style.left = '';
    menu.style.top = '';
    gatilho.setAttribute('aria-expanded', 'false');
    window.removeEventListener('resize', reposicionar);
    window.removeEventListener('scroll', reposicionar, true);
    if (devolverFoco) gatilho.focus({ preventScroll: true });
  }

  function reposicionar() {
    // Sem seleção o botão some; durante uma operação ele fica desativado. Um
    // menu aberto não pode ficar órfão apontando para um controle que não age.
    if (!gatilho.getClientRects().length || gatilho.disabled) fechar();
    else posicionar();
  }

  function abrir() {
    if (aberto || gatilho.disabled) return;
    aberto = true;
    menu.hidden = false;
    gatilho.setAttribute('aria-expanded', 'true');
    posicionar();
    window.addEventListener('resize', reposicionar);
    window.addEventListener('scroll', reposicionar, true);
    itens()[0]?.focus({ preventScroll: true });
  }

  gatilho.addEventListener('click', () => {
    if (aberto) fechar({ devolverFoco: true });
    else abrir();
  });
  // Seta para baixo no botão abre o menu no primeiro item (padrão de menu).
  gatilho.addEventListener('keydown', evento => {
    if (evento.key !== 'ArrowDown') return;
    evento.preventDefault();
    if (!aberto) abrir();
    else itens()[0]?.focus({ preventScroll: true });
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
    // Tab sai do menu: o foco volta ao botão e a navegação segue dali.
    if (evento.key === 'Tab') fechar({ devolverFoco: true });
  });

  for (const botao of itens()) {
    botao.addEventListener('click', () => {
      const lido = botao.dataset.lido === 'true';
      // Fecha e devolve o foco ao botão ANTES de agir: a ação pode desativar
      // o botão (operação em andamento) e quem chamou decide o que fazer com
      // o foco quando ela terminar.
      fechar({ devolverFoco: true });
      aoEscolher(lido);
    });
  }

  // Escape é capturado antes dos demais ouvintes do documento (o painel de
  // Visualização, o painel de coleções e a janela "Adicionar link" também
  // escutam Escape): com o menu aberto, só o menu fecha.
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

  return {
    abrir,
    fechar,
    /** Operação em andamento: botão desativado, menu fechado. */
    definirOcupado(ocupado) {
      gatilho.disabled = ocupado;
      if (ocupado) fechar();
    },
    get aberto() { return aberto; },
  };
}
