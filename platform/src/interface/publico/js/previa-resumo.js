/**
 * Prévia ao vivo da geração de resumo (SPEC 2026-12-21, streaming visual).
 *
 * Um cliente de polling por trabalho, compartilhado pelos DOIS lugares que
 * mostram a geração acontecendo: a área RESUMO do painel de leitura e o
 * cartão de Acompanhamento. A Biblioteca, a tabela de Importações e a faixa
 * de atividade nunca usam isto.
 *
 * O que aparece aqui é temporário: o raciocínio sai quando o texto final
 * começa e tudo some quando o trabalho termina, falha ou é cancelado. Só
 * `textContent` — nada aqui é interpretado como HTML ou Markdown.
 */

/** Intervalo entre duas leituras da prévia enquanto o trabalho está ativo. */
export const INTERVALO_PREVIA_MS = 200;

const SEM_FLUXO = 'O provedor respondeu sem fluxo; o resumo aparece quando terminar.';

/**
 * Etapa em linguagem simples. `Pensando… · Parte 2 de 5`, `Escrevendo o
 * resumo…`, `Na fila`. O rótulo cru do motor fica para o diagnóstico.
 */
export function rotuloPrevia(previa) {
  if (!previa) return '';
  const modo = previa.modo === 'aguardando'
    ? (previa.etapa === 'Aguardando capacidade do provedor' ? 'Aguardando vaga no provedor' : 'Na fila')
    : previa.modo === 'pensando' ? 'Pensando…'
      : previa.modo === 'escrevendo' ? (previa.final ? 'Escrevendo o resumo…' : 'Escrevendo a parte…')
        : 'Gerando…';
  return previa.parte !== null && previa.total !== null ? `${modo} · Parte ${previa.parte} de ${previa.total}` : modo;
}

/** Tempo desde o começo da etapa: `há 12s`, `há 1min 5s`. */
export function tempoDecorrido(ms) {
  const segundos = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  if (segundos < 60) return `há ${segundos}s`;
  const minutos = Math.floor(segundos / 60);
  return segundos % 60 ? `há ${minutos}min ${segundos % 60}s` : `há ${minutos}min`;
}

/**
 * Cliente de polling. Um trabalho = uma sequência de leituras de
 * `GET /api/trabalhos/:id/previa?desde=<versao>`; `semMudanca` não repete o
 * texto. Quando a prévia deixa de existir, quem acompanha recebe `null`.
 */
export function criarClientePrevia({ api, intervaloMs = INTERVALO_PREVIA_MS } = {}) {
  const ativos = new Map(); // id -> { versao, retrato, ouvintes, timer, ocupado, parado }

  const agendar = (v, ms) => {
    v.timer = setTimeout(() => {
      v.timer = null;
      if (v.parado) return;
      // Aba em segundo plano: nada a mostrar, nada a consultar.
      if (typeof document !== 'undefined' && document.hidden) { agendar(v, intervaloMs); return; }
      void consultar(v);
    }, ms);
  };

  const encerrar = (v) => {
    v.parado = true;
    if (v.timer !== null) clearTimeout(v.timer);
    v.timer = null;
    v.retrato = null;
    if (ativos.get(v.id) === v) ativos.delete(v.id);
    for (const ouvinte of [...v.ouvintes]) ouvinte(null);
  };

  async function consultar(v) {
    v.ocupado = true;
    try {
      const resposta = await api(`/api/trabalhos/${encodeURIComponent(v.id)}/previa${v.versao === null ? '' : `?desde=${v.versao}`}`);
      if (v.parado) return;
      if (!resposta?.ativa) { encerrar(v); return; }
      if (resposta.semMudanca) return;
      v.versao = resposta.versao;
      v.retrato = resposta;
      for (const ouvinte of [...v.ouvintes]) ouvinte(resposta);
    } catch (erro) {
      // Trabalho removido do histórico: não há mais o que acompanhar.
      if (erro?.codigo === 'nao_encontrado') { encerrar(v); return; }
      // Falha de leitura: o último retrato fica; o próximo ciclo tenta de novo.
    } finally {
      v.ocupado = false;
      if (!v.parado && v.timer === null) agendar(v, intervaloMs);
    }
  }

  return {
    /**
     * Passa a acompanhar um trabalho. `ouvinte(retrato)` recebe o retrato
     * atual (quando já existe) e cada mudança; `null` quando a prévia acaba.
     * Devolve a função para parar de acompanhar.
     */
    acompanhar(id, ouvinte) {
      if (!id || typeof ouvinte !== 'function') return () => {};
      let v = ativos.get(id);
      if (!v) {
        v = { id, versao: null, retrato: null, ouvintes: new Set(), timer: null, ocupado: false, parado: false };
        ativos.set(id, v);
      }
      v.ouvintes.add(ouvinte);
      if (v.retrato !== null) ouvinte(v.retrato);
      if (v.timer === null && !v.ocupado) agendar(v, 0);
      return () => {
        v.ouvintes.delete(ouvinte);
        if (v.ouvintes.size || v.parado) return;
        v.parado = true;
        if (v.timer !== null) clearTimeout(v.timer);
        v.timer = null;
        if (ativos.get(id) === v) ativos.delete(id);
      };
    },
    /** Último retrato conhecido de um trabalho, ou `null`. */
    obter(id) { return ativos.get(id)?.retrato ?? null; },
    pararTodos() {
      for (const v of [...ativos.values()]) {
        v.parado = true;
        if (v.timer !== null) clearTimeout(v.timer);
        v.timer = null;
        ativos.delete(v.id);
      }
    },
    get ids() { return [...ativos.keys()]; },
  };
}

/**
 * Faixa de altura fixa: duas linhas, o texto mais recente embaixo e o antigo
 * saindo por cima. O texto vai num filho que não encolhe — sem isso o flex
 * reduziria o bloco e mostraria o começo em vez da cauda.
 */
function criarFaixa(classes) {
  const caixa = document.createElement('p');
  caixa.className = classes;
  caixa.setAttribute('aria-hidden', 'true');
  caixa.hidden = true;
  const conteudo = document.createElement('span');
  caixa.append(conteudo);
  return { caixa, conteudo };
}

/**
 * Bloco da área RESUMO: etapa e tempo, faixa fixa de duas linhas com o texto
 * mais recente e — só na chamada final — o resumo sendo escrito em texto puro.
 * O bloco é criado uma vez; `atualizar` só troca textos.
 */
export function criarBlocoPrevia() {
  const raiz = document.createElement('div');
  raiz.className = 'previa-resumo';
  raiz.hidden = true;

  const cabecalho = document.createElement('p');
  cabecalho.className = 'previa-resumo-cabecalho';
  const etapa = document.createElement('span');
  etapa.className = 'previa-resumo-etapa';
  const tempo = document.createElement('span');
  tempo.className = 'previa-resumo-tempo';
  cabecalho.append(etapa, tempo);

  // A faixa é efeito visual: o leitor de tela recebe a etapa pelo cabeçalho.
  const { caixa: faixa, conteudo: faixaTexto } = criarFaixa('previa-resumo-faixa');

  const texto = document.createElement('div');
  texto.className = 'previa-resumo-texto';
  texto.hidden = true;

  raiz.append(cabecalho, faixa, texto);

  let retrato = null;
  let relogio = null;

  /** Só escreve quando muda: os pedaços chegam a cada 200 ms. */
  const escrever = (elemento, texto) => { if (elemento.textContent !== texto) elemento.textContent = texto; };

  const pintar = () => {
    const p = retrato;
    if (!p) {
      // Fim da prévia: some da tela e do DOM. O que era temporário
      // (raciocínio, texto em andamento) não fica para trás.
      raiz.hidden = true; faixa.hidden = true; texto.hidden = true;
      raiz.removeAttribute('data-modo');
      escrever(etapa, ''); escrever(tempo, ''); escrever(faixaTexto, ''); escrever(texto, '');
      return;
    }
    raiz.hidden = false;
    raiz.dataset.modo = p.modo;
    escrever(etapa, rotuloPrevia(p));
    escrever(tempo, tempoDecorrido(Date.now() - p.inicioEtapa));

    // Na chamada final, quando o texto começa, a faixa sai: o resumo passa a
    // ser escrito logo abaixo, inteiro, em texto puro.
    const finalEscrita = p.final && p.modo === 'escrevendo';
    const naFaixa = p.fluxo === false ? SEM_FLUXO : finalEscrita ? '' : p.trecho;
    faixa.hidden = !naFaixa;
    escrever(faixaTexto, naFaixa);

    const parcial = p.final && p.texto ? p.texto : '';
    texto.hidden = !parcial;
    escrever(texto, parcial);
  };

  const pararRelogio = () => { if (relogio !== null) { clearInterval(relogio); relogio = null; } };

  return {
    elemento: raiz,
    atualizar(novo) {
      retrato = novo ?? null;
      pintar();
      if (retrato && relogio === null) relogio = setInterval(pintar, 1000);
      if (!retrato) pararRelogio();
    },
    destruir() { pararRelogio(); raiz.remove(); },
  };
}

/**
 * Faixa compacta do cartão de Acompanhamento: duas linhas fixas com o trecho
 * mais recente (raciocínio ou texto). A etapa e o tempo ficam na linha de
 * situação, fora daqui.
 */
export function criarFaixaPrevia() {
  const { caixa: faixa, conteudo } = criarFaixa('previa-resumo-faixa acompanhamento-faixa');
  return {
    elemento: faixa,
    atualizar(retrato) {
      const valor = !retrato ? '' : retrato.fluxo === false ? SEM_FLUXO : retrato.trecho;
      faixa.hidden = !valor;
      faixa.dataset.modo = retrato?.modo ?? '';
      if (conteudo.textContent !== valor) conteudo.textContent = valor;
    },
  };
}
