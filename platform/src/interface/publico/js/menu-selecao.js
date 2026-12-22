/**
 * Menu da seta dos botões divididos "Copiar" e "Exportar" (SPEC 2026-12-22).
 *
 * Um menu só para os dois, como o menu de estilos e o menu "Leitura":
 * posição fixa calculada a partir da seta, `role="menu"`, setas/Home/End,
 * `Tab` fecha, `Escape` (em fase de captura) fecha e devolve o foco à seta,
 * clique fora fecha. Não conhece vídeos nem IDs: recebe o estado de ocupação
 * e devolve a escolha.
 *
 * Itens:
 *  - conteúdo (`data-conteudo`): `role="menuitem"`. Escolher fecha o menu e
 *    age (`aoEscolherConteudo`);
 *  - formato (`data-formato`, só no Exportar): `role="menuitemradio"`.
 *    Marcar atualiza `aria-checked` e grava a preferência (`aoMudarFormato`);
 *    não fecha o menu e não exporta.
 */
const MARGEM = 8;

export function criarMenuSelecao({ gatilho, menu, aoEscolherConteudo, aoMudarFormato, lerFormato }) {
  if (!gatilho || !menu) return { abrir() {}, fechar() {}, definirOcupado() {}, get aberto() { return false; } };

  let aberto = false;
  const itens = () => [...menu.querySelectorAll('[role="menuitem"], [role="menuitemradio"]')];

  function posicionar() {
    if (!aberto) return;
    const caixa = gatilho.getBoundingClientRect();
    const largura = menu.offsetWidth;
    const altura = menu.offsetHeight;
    // Alinhado à direita da seta, como o menu de estilos, sem sair da janela.
    const esquerda = Math.max(MARGEM, Math.min(caixa.right - largura, window.innerWidth - largura - MARGEM));
    const abaixo = caixa.bottom + 4;
    const topo = abaixo + altura <= window.innerHeight - MARGEM
      ? abaixo
      : Math.max(MARGEM, caixa.top - altura - 4);
    menu.style.left = `${Math.round(esquerda)}px`;
    menu.style.top = `${Math.round(topo)}px`;
  }

  /** Reflete no rádio o formato marcado (o padrão persistido). */
  function marcarFormato(formato) {
    for (const item of menu.querySelectorAll('[data-formato]')) {
      item.setAttribute('aria-checked', String(item.dataset.formato === formato));
    }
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
    // Sem seleção a seta some; durante uma operação ela fica desativada. Um
    // menu aberto não pode ficar órfão apontando para um controle que não age.
    if (!gatilho.getClientRects().length || gatilho.disabled) fechar();
    else posicionar();
  }

  function abrir() {
    if (aberto || gatilho.disabled) return;
    aberto = true;
    menu.hidden = false;
    gatilho.setAttribute('aria-expanded', 'true');
    marcarFormato(lerFormato?.());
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
    // Tab sai do menu: o foco volta à seta e a navegação segue dali.
    if (evento.key === 'Tab') fechar({ devolverFoco: true });
  });

  for (const botao of itens()) {
    botao.addEventListener('click', () => {
      if (botao.dataset.conteudo) {
        // Fecha e devolve o foco à seta ANTES de agir: a ação desativa os
        // botões (operação em andamento) e quem chamou devolve o foco quando
        // ela terminar.
        const tipo = botao.dataset.conteudo;
        fechar({ devolverFoco: true });
        aoEscolherConteudo?.(tipo);
        return;
      }
      if (botao.dataset.formato) {
        // Marcar o formato é só preferência: não exporta e não fecha.
        marcarFormato(botao.dataset.formato);
        aoMudarFormato?.(botao.dataset.formato);
      }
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
    /** Operação em andamento ou sem seleção: seta desativada, menu fechado. */
    definirOcupado(ocupado) {
      gatilho.disabled = ocupado;
      if (ocupado) fechar();
    },
    get aberto() { return aberto; },
  };
}
