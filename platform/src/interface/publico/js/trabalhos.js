/**
 * Tabela de Importações — apresentação e ações do histórico de trabalhos.
 *
 * Por que um módulo próprio: a tela de Importações acumulava, em
 * `aplicacao.js`, a marcação da linha, o cancelar/repetir, o carregamento
 * paginado, o formulário e a limpeza por categoria. Nada disso era reutilizado
 * fora dali, mas tudo dependia de detalhes internos do outro. Aqui ficam:
 *
 *   - a leitura da fila (`GET /api/trabalhos`), com pesquisa/filtro/ordenação
 *     aplicados no cliente sobre a página já carregada;
 *   - o desenho da tabela e das linhas de detalhe (filhos de playlist/lote);
 *   - as ações: cancelar, repetir, remover do histórico (individual e em lote);
 *   - a seleção por checkbox, que é estado de tela e não de dados.
 *
 * O que NÃO fica aqui: importar (formulário), acompanhar resumo (painel — ver
 * `resumos.js`) e limpar histórico por categoria (segue em `aplicacao.js`,
 * com o painel de confirmação). A regra de negócio continua no motor; este
 * arquivo só reflete o que a API devolve.
 *
 * Contrato de DOM: a `<tr>` de cada trabalho expõe `data-id`, e o conteúdo
 * mantém os seletores históricos (`.trabalho-titulo`, `.trabalho-meta`,
 * `[data-acao]`) porque os testes de fumaça e E2E leem por eles.
 *
 * Resultado dos itens (SPEC f6, itens 3 e 4): a categoria vem do motor
 * (`classificacao`); rótulos e cores ficam em `resultados-importacao.js`. O
 * filtro do detalhe é por RESULTADO, não por estado — "concluído" não diz o
 * que aconteceu com o vídeo.
 */
import {
  RESULTADOS, lendoPlaylist, resultadoDoItem, resumoCategorias, terminados, textoResumoAutomatico,
} from './resultados-importacao.js';

const ESTADOS = {
  'na-fila': 'Na fila',
  executando: 'Executando',
  concluido: 'Concluído',
  falhou: 'Falhou',
  cancelado: 'Cancelado',
};

/*
 * FASES — cópia FIEL da tabela de `aplicacao.js` (fonte: o motor).
 *
 * A primeira versão deste módulo inventou chaves (`buscando-metadados`,
 * `transcrevendo`) que o banco nunca produz: o motor grava `metadados`,
 * `legenda`, `gravacao`, `descobrindo`, `aguardando-itens`, `finalizado`.
 * O efeito era a sub-linha cair no fallback e mostrar `metadados` cru.
 */
const FASES = {
  aguardando: 'Aguardando',
  metadados: 'Buscando metadados',
  legenda: 'Buscando legenda',
  gravacao: 'Salvando',
  descobrindo: 'Lendo playlist',
  'aguardando-itens': 'Processando itens',
  finalizado: 'Finalizado',
  gerando: 'Gerando resumo',
  concluido: 'Finalizado',
};

const TIPOS = {
  'importar-video': 'Vídeo',
  'importar-playlist': 'Playlist',
  'importar-lote': 'Lote',
  'gerar-resumo': 'Resumo',
};

/** Rótulos de estado aplicáveis ao selo visual (data-estado). */
const SELO = {
  concluido: 'pronto',
  'na-fila': 'na-fila',
  executando: 'processando',
  falhou: 'erro',
  cancelado: 'cancelado',
};

const TERMINAIS = ['concluido', 'falhou', 'cancelado'];
const ITENS_POR_PAGINA = 50;
const loteParcial = t => t.estado === 'falhou' && t.contadores?.concluidos > 0 && t.contadores?.falhos > 0;
const rotuloEstado = t => loteParcial(t) ? 'Parcial' : ESTADOS[t.estado] ?? t.estado;

/**
 * Sub-linha de um vídeo avulso (SPEC f8, fatia 3). "Concluído" sozinho não diz
 * o que aconteceu com o vídeo: quem já estava na Biblioteca precisa saber que
 * nada foi adicionado. A classificação é do motor (`classificacao`).
 */
function subLinhaDoVideo(t) {
  if (t.tipo !== 'importar-video' || t.estado !== 'concluido') return rotuloEstado(t);
  if (t.classificacao === 'ja-existente') return 'Já estava na Biblioteca';
  if (t.classificacao === 'atualizado') return 'Já estava na Biblioteca · Atualizado';
  return rotuloEstado(t);
}

const ICONES = {
  cancelar: { glifo: '⏹', rotulo: 'Cancelar importação' },
  repetir: { glifo: '↻', rotulo: 'Repetir importação' },
  remover: { glifo: '✕', rotulo: 'Remover do histórico' },
};

const formatarData = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  // `pt-BR` com dois dígitos: 21/11 23:04. O ano só aparece se diferir do atual.
  const opcoes = { day: '2-digit', month: '2-digit' };
  if (d.getFullYear() !== new Date().getFullYear()) opcoes.year = 'numeric';
  return `${d.toLocaleDateString('pt-BR', opcoes)} ${d.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
};

/**
 * Progresso exibível. O pedido é explícito: porcentagem só quando confiável.
 *
 * Regras:
 *  - número finito entre 0 e 1 → barra + `%`;
 *  - trabalho terminal sem progresso numérico → barra cheia, sem `%` (o estado
 *    já diz "Concluído"; inventar 100% seria mentira em caso de falha);
 *  - em andamento sem número → barra hachurada com texto "processando".
 *
 * `null` e `undefined` são ausência; `0` é um valor legítimo, por isso a
 * checagem é por tipo e não por falsidade (armadilha clássica: `Number(null)`).
 */
function leituraProgresso(trabalho) {
  const p = trabalho.progresso;
  const confiavel = typeof p === 'number' && Number.isFinite(p) && p >= 0 && p <= 1;
  const percentual = confiavel ? Math.round(p * 100) : null;
  if (confiavel) {
    return {
      percentual,
      determinada: true,
      resultado: trabalho.estado === 'concluido' ? 'ok'
        : trabalho.estado === 'falhou' ? 'falhou'
          : trabalho.estado === 'cancelado' ? 'cancelado' : 'andamento',
    };
  }
  if (trabalho.estado === 'concluido') return { percentual: null, determinada: false, cheia: true, resultado: 'ok' };
  return { percentual: null, determinada: false, resultado: null };
}

/** Nome exibido: título real quando existe, senão o tipo + a URL de origem. */
function nomeTrabalho(trabalho) {
  const titulo = trabalho.titulo ?? trabalho.resultado?.video?.titulo;
  if (titulo) return { texto: titulo, provisorio: false };
  const origem = trabalho.resultado?.video?.url ?? trabalho.parametros?.url;
  if (origem) {
    try {
      const url = new URL(origem);
      const id = url.searchParams.get('v');
      return { texto: id ? `Vídeo ${id}` : url.pathname.split('/').filter(Boolean).at(-1) ?? origem, provisorio: true };
    } catch {
      return { texto: origem, provisorio: true };
    }
  }
  return { texto: TIPOS[trabalho.tipo] ?? 'Trabalho', provisorio: true };
}

/**
 * Cria o controlador da tabela.
 *
 * `dependencias.api` é injetado para manter o módulo testável sem `fetch`, e
 * `aoConcluir` é o gancho que a Biblioteca usa para se atualizar sozinha
 * quando um trabalho termina (item 4 do pedido: sem sair da tela).
 */
export function criarTrabalhos({ api, $, aoConcluir, aoMudarAtivos, idsAcompanhados, aoRemoverAcompanhado, aoAbrirNaBiblioteca } = {}) {
  const estado = {
    itens: [],
    porId: new Map(),
    selecionados: new Set(),
    detalhes: new Map(),
    filtroTipo: 'todos',
    filtroEstado: 'todos',
    pesquisa: '',
    ordem: 'recentes',
    cursor: null,
    paginas: 1,
    maisPendente: false,
    carregando: false,
    carregandoMais: false,
    raiz: null,
  };

  const consulta = (el) => el?.querySelector?.(el.selector);

  /* --------------------------------------------------------------- dados */

  async function carregarRaizes(mais) {
    let cursor = mais ? estado.cursor : null;
    const itens = [];
    let paginas = 0;
    do {
      const pagina = await api(`/api/trabalhos?raizes=1&limite=50${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`);
      itens.push(...pagina.itens);
      cursor = pagina.proximoCursor ?? null;
      paginas++;
    } while (!mais && cursor && paginas < estado.paginas);
    return { itens, cursor, paginas };
  }

  /*
   * Trabalhos que voltaram à fila por uma ação (repetir) e que a interface
   * ainda não viu em andamento. Cada id guarda a geração da primeira carga que
   * já o verá: uma carga que saiu ANTES do clique traz a leitura antiga e não
   * pode consumir a marcação — senão a conclusão passaria despercebida.
   */
  let geracaoCarga = 0;
  const reativados = new Map();

  /** A próxima carga precisa tratar `id` como recém-ativado. */
  function esperarAtivo(id) {
    if (id) reativados.set(id, geracaoCarga + 1);
  }

  async function carregar({ mais = false } = {}) {
    if (estado.carregandoMais || estado.carregando) {
      if (mais && estado.carregando) estado.maisPendente = true;
      return;
    }
    if (mais && !estado.cursor) return;
    if (mais) estado.carregandoMais = true; else estado.carregando = true;
    const geracao = ++geracaoCarga;
    try {
      const [pagina, ativosPagina] = await Promise.all([
        carregarRaizes(mais),
        api('/api/trabalhos?raizes=1&ativos=1&limite=100'),
      ]);
      estado.cursor = pagina.cursor;
      if (mais) {
        estado.itens.push(...pagina.itens);
        estado.paginas += pagina.paginas;
      }
      else estado.itens = pagina.itens;

      estado.porId = new Map(estado.itens.map((t) => [t.id, t]));
      const acompanhados = new Map(estado.porId);
      for (const t of ativosPagina.itens) if (!acompanhados.has(t.id)) acompanhados.set(t.id, t);
      const anteriores = estado.porIdAnterior ?? new Map();
      const seguidos = new Set(idsAcompanhados?.() ?? []);
      const consultar = new Set([
        ...seguidos,
        ...[...anteriores.values()].filter(t => ['na-fila', 'executando'].includes(t.estado)).map(t => t.id),
      ]);
      await Promise.all([...consultar].filter(id => !acompanhados.has(id)).map(async id => {
        try {
          acompanhados.set(id, await api(`/api/trabalhos/${encodeURIComponent(id)}`));
        } catch (erro) {
          if (erro.codigo === 'nao_encontrado') aoRemoverAcompanhado?.(id);
          else if (anteriores.has(id)) acompanhados.set(id, anteriores.get(id));
        }
      }));

      // Reconciliar conclusões: um trabalho que saiu de ativo para terminal
      // precisa avisar quem depende dele (Biblioteca, árvore, painel de resumo).
      const concluidosAgora = [];
      for (const t of acompanhados.values()) {
        const anterior = anteriores.get(t.id);
        const eraAtivo = anterior ? ['na-fila', 'executando'].includes(anterior.estado) : seguidos.has(t.id);
        // Repetido agora há pouco: a conclusão conta mesmo que esta seja a
        // primeira carga a ver o trabalho e ele já esteja terminal.
        const reativado = reativados.get(t.id) === geracao;
        if ((eraAtivo || reativado) && TERMINAIS.includes(t.estado)) {
          concluidosAgora.push(t);
        }
      }
      // A marcação vale só para a primeira carga que já enxerga o trabalho.
      for (const [id, alvo] of reativados) {
        if (alvo <= geracao || !acompanhados.has(id)) reativados.delete(id);
      }
      estado.porIdAnterior = acompanhados;
      // Seleção não pode apontar para linha que sumiu (removida em outra aba).
      for (const id of [...estado.selecionados]) if (!estado.porId.has(id)) estado.selecionados.delete(id);

      desenhar();
      for (const t of concluidosAgora) await aoConcluir?.(t);
      const todos = [...acompanhados.values()];
      const ativos = todos.filter((t) => ['na-fila', 'executando'].includes(t.estado));
      aoMudarAtivos?.(ativos, todos);
    } catch (erro) {
      const aviso = $('#erro-trabalhos');
      if (aviso) aviso.textContent = erro.message;
    } finally {
      estado.carregando = false;
      estado.carregandoMais = false;
      if (estado.maisPendente) {
        estado.maisPendente = false;
        void carregar({ mais: true });
      }
    }
  }

  /* ------------------------------------------------------------ filtros */

  const aplicaFiltros = () => {
    const q = estado.pesquisa.trim().toLowerCase();
    return estado.itens.filter((t) => {
      if (estado.filtroTipo !== 'todos' && t.tipo !== estado.filtroTipo) return false;
      if (estado.filtroEstado !== 'todos' && t.estado !== estado.filtroEstado) return false;
      if (!q) return true;
      const nome = nomeTrabalho(t).texto.toLowerCase();
      const url = String(t.resultado?.video?.url ?? t.parametros?.url ?? '').toLowerCase();
      const erro = String(t.erro ?? '').toLowerCase();
      return nome.includes(q) || url.includes(q) || erro.includes(q);
    });
  };

  const ordenados = (lista) => {
    const copia = [...lista];
    if (estado.ordem === 'antigos') return copia.reverse();
    if (estado.ordem === 'nome') return copia.sort((a, b) => nomeTrabalho(a).texto.localeCompare(nomeTrabalho(b).texto, 'pt-BR'));
    return copia; // `recentes`: a API já entrega do mais novo para o mais antigo
  };

  /* ----------------------------------------------------------- desenho */

  const assinaturas = new WeakMap();
  function reaproveitar(anterior, dados, renderizar) {
    const assinatura = JSON.stringify(dados);
    if (anterior && assinaturas.get(anterior) === assinatura) return anterior;
    const novo = renderizar(dados);
    assinaturas.set(novo, assinatura);
    return novo;
  }

  function sincronizarNos(pai, nos) {
    const desejados = new Set(nos);
    for (const filho of [...pai.children]) if (!desejados.has(filho)) filho.remove();
    let atual = pai.firstElementChild;
    for (const no of nos) {
      if (no === atual) atual = atual.nextElementSibling;
      else pai.insertBefore(no, atual);
    }
  }

  const el = (tag, props = {}, ...filhos) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'classe') n.className = v;
      else if (k === 'texto') n.textContent = v;
      else if (k === 'dataset') Object.assign(n.dataset, v);
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v === true ? '' : String(v));
    }
    n.append(...filhos.filter(Boolean));
    return n;
  };

  function selo(trabalho) {
    const s = el('span', { classe: 'selo', dataset: { estado: loteParcial(trabalho) ? 'parcial' : SELO[trabalho.estado] ?? 'pendente' } });
    s.textContent = rotuloEstado(trabalho);
    return s;
  }

  function celulaProgresso(trabalho) {
    const td = el('td', { dataset: { coluna: 'progresso' } });
    if (trabalho.tipo === 'gerar-resumo') {
      // Resumo não tem barra nem porcentagem (SPEC 2026-12-21): a célula
      // mostra só a situação. O texto ao vivo fica no painel e no cartão.
      const situacao = { 'na-fila': 'na fila', executando: 'em andamento' }[trabalho.estado] ?? ESTADOS[trabalho.estado] ?? '—';
      td.append(el('span', { classe: 'progresso-indefinido', texto: situacao }));
      return td;
    }
    const info = leituraProgresso(trabalho);
    const caixa = el('div', { classe: 'celula-progresso' });
    const trilho = el('div', {
      classe: 'trilho-progresso',
      role: 'progressbar',
      'aria-valuemin': '0',
      'aria-valuemax': '100',
      'aria-label': `Progresso: ${nomeTrabalho(trabalho).texto}`,
    });
    if (info.percentual !== null) {
      trilho.setAttribute('aria-valuenow', String(info.percentual));
      trilho.dataset.resultado = info.resultado;
    } else if (info.cheia) {
      trilho.setAttribute('aria-valuenow', '100');
      trilho.dataset.resultado = 'ok';
    } else if (trabalho.estado === 'falhou' || trabalho.estado === 'cancelado') {
      trilho.dataset.resultado = trabalho.estado;
      trilho.setAttribute('aria-valuetext', ESTADOS[trabalho.estado]);
    } else {
      trilho.dataset.indeterminado = 'true';
      trilho.setAttribute('aria-valuetext', 'Em processamento, sem percentual');
    }
    const preenchimento = el('span');
    preenchimento.style.width = `${info.percentual ?? (info.cheia ? 100 : 0)}%`;
    trilho.append(preenchimento);
    if (loteParcial(trabalho)) {
      const { concluidos, falhos, total } = trabalho.contadores;
      trilho.dataset.resultado = 'parcial';
      trilho.setAttribute('aria-valuetext', `${concluidos} concluídos, ${falhos} falhas`);
      const sucesso = 100 * concluidos / total;
      const fimFalhas = 100 * (concluidos + falhos) / total;
      preenchimento.style.background = `linear-gradient(to right, var(--sucesso) ${sucesso}%, var(--erro) ${sucesso}% ${fimFalhas}%, var(--trilho) ${fimFalhas}%)`;
      preenchimento.style.width = '100%';
    }
    caixa.append(trilho);

    if (info.percentual !== null) {
      caixa.append(el('span', { classe: 'percentual', texto: `${info.percentual}%` }));
    } else if (['na-fila', 'executando'].includes(trabalho.estado)) {
      caixa.append(el('span', { classe: 'progresso-indefinido', texto: 'processando' }));
    } else if (trabalho.estado === 'falhou') {
      caixa.append(el('span', { classe: 'progresso-indefinido', texto: 'interrompido' }));
    }
    td.append(caixa);
    return td;
  }

  function botaoAcao(acao, trabalho, aoClicar) {
    const { glifo, rotulo } = ICONES[acao];
    const nome = nomeTrabalho(trabalho).texto;
    return el('button', {
      type: 'button',
      classe: 'botao-icone',
      'data-acao': acao,
      title: `${rotulo}: ${nome}`,
      'aria-label': `${rotulo}: ${nome}`,
      // Rótulo textual para leitores de tela e para teste, sem ocupar espaço.
      'aria-describedby': undefined,
      onclick: aoClicar,
    }, glifo);
  }

  /**
   * "Abrir na Biblioteca": só existe quando o motor informa que o vídeo deste
   * trabalho está na Biblioteca agora (`videoIdBiblioteca`) — vídeo individual
   * e cada item de playlist/lote, com ou sem resumo. A ação entrega o ID do
   * vídeo; quem recebe decide como abrir (a lista não é alterada aqui).
   */
  function botaoAbrirBiblioteca(trabalho) {
    const videoId = trabalho.videoIdBiblioteca;
    if (!videoId || typeof aoAbrirNaBiblioteca !== 'function') return null;
    const nome = nomeTrabalho(trabalho).texto;
    return el('button', {
      type: 'button',
      classe: 'botao-secundario botao-abrir-biblioteca',
      dataset: { acao: 'biblioteca', videoId },
      title: `Abrir na Biblioteca: ${nome}`,
      'aria-label': `Abrir na Biblioteca: ${nome}`,
      texto: 'Abrir na Biblioteca',
      onclick: () => aoAbrirNaBiblioteca(videoId),
    });
  }

  function linha(trabalho) {
    const nome = nomeTrabalho(trabalho);
    // `classe: 'trabalho'` NÃO é decoração: é o seletor que os E2E e o CSS
    // existentes usam para achar a linha (`.trabalho[data-id="..."]`). Manter
    // a classe na `<tr>` evita reescrever testes de comportamento.
    const tr = el('tr', { classe: 'trabalho', dataset: { id: trabalho.id, estado: trabalho.estado } });

    // --- seleção
    const caixa = el('input', {
      type: 'checkbox',
      checked: estado.selecionados.has(trabalho.id),
      'aria-label': `Selecionar ${nome.texto}`,
      onchange: (ev) => {
        if (ev.target.checked) estado.selecionados.add(trabalho.id);
        else estado.selecionados.delete(trabalho.id);
        atualizarSelecao();
      },
    });
    tr.append(el('td', { dataset: { coluna: 'selecao' } }, caixa));

    // --- nome + linha de apoio
    // A sub-linha começa pelo ESTADO em texto. Duplica o selo de propósito:
    // é o que garante que a informação exista sem depender de cor/posição, e
    // mantém o contrato `.trabalho-meta` lido pelos testes existentes.
    const sub = [subLinhaDoVideo(trabalho)];
    // A fase vai SEMPRE (não só em execução): a tabela é a tela de detalhe da
    // fila, e "Concluído · Finalizado · tentativa 2" é informação útil. O
    // texto é o rótulo legível E a fase crua quando diferem — testes e
    // leitores de tela procuram por "Buscando metadados".
    if (trabalho.fase) sub.push(FASES[trabalho.fase] ?? trabalho.fase);
    if (trabalho.tentativas > 1) sub.push(`tentativa ${trabalho.tentativas}`);
    if (trabalho.cancelamentoSolicitado && trabalho.estado === 'executando') sub.push('encerrando…');
    if (['importar-playlist', 'importar-lote'].includes(trabalho.tipo) && trabalho.contadores) {
      const c = trabalho.contadores;
      if (trabalho.descoberto === false) {
        // Lendo a playlist: o total ainda não é conhecido — nada de fração.
        sub.push(lendoPlaylist(c));
      } else {
        // A contagem diz o que o usuário quer saber: quantos já terminaram e
        // como — sem legenda NÃO é falha, vídeo já existente também não.
        const partes = [`${terminados(c)}/${c.total} itens`];
        const categorias = resumoCategorias(c);
        if (categorias) partes.push(categorias);
        sub.push(partes.join(' · '));
      }
    }
    if (trabalho.erro) sub.push(trabalho.erro);

    const nomeEl = el('span', {
      classe: `nome-trabalho trabalho-titulo${nome.provisorio ? ' mono' : ''}`,
      title: nome.texto,
      texto: nome.texto,
    });
    const subEl = el('span', {
      classe: 'nome-trabalho-sub trabalho-meta',
      title: sub.join(' · '),
      texto: sub.join(' · '),
    });
    tr.append(el('td', { dataset: { coluna: 'nome' } }, el('div', { classe: 'celula-nome' }, nomeEl, subEl)));

    // --- tipo, data, progresso, estado
    tr.append(el('td', { dataset: { coluna: 'tipo' }, texto: TIPOS[trabalho.tipo] ?? trabalho.tipo }));
    tr.append(el('td', {
      dataset: { coluna: 'data' },
      classe: 'trabalho-data',
      texto: formatarData(trabalho.criadoEm ?? trabalho.atualizadoEm),
      title: formatarData(trabalho.criadoEm ?? trabalho.atualizadoEm),
    }));
    tr.append(celulaProgresso(trabalho));
    tr.append(el('td', { dataset: { coluna: 'estado' } }, selo(trabalho)));

    // --- ações
    const acoes = el('div', { classe: 'celula-acoes trabalho-acoes' });
    const temFilhos = ['importar-playlist', 'importar-lote'].includes(trabalho.tipo);
    if (temFilhos) {
      const aberto = estado.detalhes.has(trabalho.id);
      acoes.append(el('button', {
        type: 'button', classe: 'botao-icone botao-itens-trabalho',
        'data-acao': 'itens', 'aria-expanded': String(aberto),
        'aria-controls': `itens-trabalho-${trabalho.id}`,
        onclick: ev => alternarDetalhe(trabalho, ev.currentTarget),
      }, el('span', { 'aria-hidden': 'true', classe: 'seta-itens-trabalho', texto: '▸' }), 'Itens'));
    }
    if (['na-fila', 'executando'].includes(trabalho.estado)) {
      acoes.append(botaoAcao('cancelar', trabalho, (ev) => cancelar(trabalho, ev.currentTarget)));
    } else if (trabalho.estado === 'falhou' || trabalho.estado === 'cancelado'
      // Vídeo gravado sem legenda: repetir é a recuperação (a legenda pode ter voltado).
      || resultadoDoItem(trabalho)?.id === 'sem-legenda') {
      acoes.append(botaoAcao('repetir', trabalho, (ev) => repetir(trabalho, ev.currentTarget)));
    }
    if (TERMINAIS.includes(trabalho.estado)) {
      acoes.append(botaoAcao('remover', trabalho, (ev) => remover(trabalho, ev.currentTarget)));
    }
    const abrirBiblioteca = botaoAbrirBiblioteca(trabalho);
    if (abrirBiblioteca) acoes.append(abrirBiblioteca);
    tr.append(el('td', { dataset: { coluna: 'acoes' } }, acoes));
    return tr;
  }

  function criarDetalhe(id) {
    const lista = el('div', { classe: 'lista-filhos', dataset: { pai: id }, tabindex: '0', role: 'region', 'aria-label': 'Lista de itens' });
    const aviso = el('p', { classe: 'painel-nota', role: 'status', texto: 'Carregando itens…' });
    const mais = el('button', { type: 'button', classe: 'botao-secundario', hidden: true, texto: 'Mais itens' });
    const recolher = el('button', { type: 'button', classe: 'botao-secundario', texto: 'Recolher itens' });
    const contagem = el('div', { classe: 'contagem-itens-trabalho' });
    const filtro = el('select', { 'aria-label': 'Filtrar itens por resultado' },
      el('option', { value: '', texto: 'Todos os itens' }),
      ...RESULTADOS.map((r) => el('option', { value: r.id, texto: r.rotulo })));
    const painel = el('section', {
      id: `itens-trabalho-${id}`, classe: 'painel-itens-trabalho', 'aria-label': 'Itens da importação',
    }, el('div', { classe: 'topo-itens-trabalho' }, contagem, filtro),
    aviso, lista, el('div', { classe: 'acoes-itens-trabalho' }, mais, recolher));
    const linha = el('tr', { classe: 'linha-detalhe' }, el('td', { colspan: '7' }, painel));
    const detalhe = { linha, aviso, lista, mais, filtro, contagem, paginas: 0, cursor: null, carregando: false,
      maisPendente: false, filtroPendente: false, revisao: 0, instantaneo: null, resumoPendente: false };
    filtro.addEventListener('change', () => {
      const trabalho = estado.porId.get(id);
      if (!trabalho) return;
      desenharContagem(trabalho, detalhe);
      detalhe.revisao++;
      detalhe.paginas = 0;
      detalhe.cursor = null;
      detalhe.maisPendente = false;
      mais.hidden = true;
      lista.replaceChildren();
      aviso.textContent = 'Carregando itens…';
      aviso.hidden = false;
      if (detalhe.carregando) detalhe.filtroPendente = true;
      else void carregarFilhos(trabalho, detalhe);
    });
    mais.addEventListener('click', () => {
      const trabalho = estado.porId.get(id);
      if (trabalho) void carregarFilhos(trabalho, detalhe, true);
    });
    recolher.addEventListener('click', () => {
      const botao = linha.previousElementSibling?.querySelector('[data-acao="itens"]');
      const trabalho = estado.porId.get(id);
      if (!botao || !trabalho) return;
      alternarDetalhe(trabalho, botao);
      botao.focus({ preventScroll: true });
    });
    return detalhe;
  }

  /**
   * Resumo por categoria do pai. Cada selo é um botão: clicar filtra os itens
   * por aquele resultado (clicar de novo volta a "Todos os itens"). O texto
   * ao lado diz quantos itens têm vídeo na Biblioteca agora — `concluidos`
   * não é a soma das categorias.
   */
  function desenharContagem(trabalho, detalhe) {
    const c = trabalho.contadores;
    if (!c) return;
    const selecionado = detalhe.filtro.value;
    const texto = `${trabalho.descoberto === false ? 'lendo' : 'total'}·${JSON.stringify(c)}·${selecionado}`;
    if (detalhe.contagem.dataset.resumo === texto) return;
    detalhe.contagem.dataset.resumo = texto;
    const total = el('span', {
      classe: 'contagem-itens-total',
      texto: trabalho.descoberto === false ? lendoPlaylist(c) : `${c.concluidos} de ${c.total} na Biblioteca`,
    });
    const selos = RESULTADOS
      .filter((r) => Number(c[r.contador] ?? 0) > 0)
      .map((r) => {
        const n = Number(c[r.contador]);
        return el('button', {
          type: 'button',
          classe: 'selo',
          dataset: { estado: r.estado, resultado: r.id },
          'aria-pressed': String(selecionado === r.id),
          title: selecionado === r.id ? 'Mostrar todos os itens' : `Mostrar só: ${r.rotulo}`,
          onclick: () => {
            detalhe.filtro.value = detalhe.filtro.value === r.id ? '' : r.id;
            detalhe.filtro.dispatchEvent(new Event('change'));
          },
        }, `${n} ${n === 1 ? r.singular : r.plural}`);
      });
    detalhe.contagem.replaceChildren(total, ...selos);
  }

  /**
   * Linha de um item: categoria do resultado, motivo quando existe, resultado
   * do resumo automático e as ações que se aplicam.
   *
   * Recuperação: `sem-legenda` (vídeo gravado, legenda ausente ou falha ao
   * obter) e `falhou` oferecem "Repetir". Vídeo já existente nunca é falha e
   * por isso não oferece recuperação — não há nada a recuperar.
   */
  function itemFilho(filho, trabalho) {
    const nome = nomeTrabalho(filho).texto;
    const r = resultadoDoItem(filho);
    const id = r?.id ?? null;
    const emAndamento = ['na-fila', 'executando'].includes(filho.estado);
    const motivo = id === 'sem-legenda' ? filho.resultado?.transcricao?.motivo
      : id === 'falhou' ? (filho.erro ?? 'A importação falhou.')
        : emAndamento ? null : FASES[filho.fase] ?? filho.fase;
    const meta = [emAndamento ? FASES[filho.fase] ?? filho.fase : null, motivo].filter(Boolean).join(' · ');
    const resumoAutomatico = textoResumoAutomatico(filho.resumoAutomatico);

    const lado = el('div', { classe: 'item-filho-lado' });
    if (['falhou', 'cancelado', 'sem-legenda'].includes(id)) {
      lado.append(el('button', {
        type: 'button',
        classe: 'botao-secundario botao-repetir-item',
        dataset: { acao: 'repetir' },
        title: id === 'sem-legenda' ? `Tentar obter a legenda de novo: ${nome}` : `Repetir importação: ${nome}`,
        'aria-label': id === 'sem-legenda' ? `Tentar obter a legenda de novo: ${nome}` : `Repetir importação: ${nome}`,
        onclick: (ev) => void repetirItem(filho, ev.currentTarget, trabalho),
      }, 'Repetir'));
    }
    /*
     * SPEC f8, fatia 3: sem vídeo na Biblioteca (falhou, cancelado ou ainda em
     * andamento) não existe botão "Abrir na Biblioteca" — e o `null` que antes
     * ia para o `append` era desenhado como o texto "null". No lugar: "Sem vídeo".
     */
    const abrirBiblioteca = botaoAbrirBiblioteca(filho);
    lado.append(
      el('span', { classe: 'selo', dataset: { estado: r?.estado ?? 'pendente', resultado: id ?? '' }, texto: r?.rotulo ?? rotuloEstado(filho) }),
      abrirBiblioteca ?? el('span', { classe: 'item-filho-sem-video', texto: 'Sem vídeo' }),
    );

    // Estado e ações no mesmo lado: o item continua com duas colunas.
    return el('div', { classe: 'item-filho', dataset: { id: filho.id, resultado: id ?? '' } },
      el('div', {},
        el('strong', { classe: 'trabalho-titulo', texto: nome }),
        el('p', { classe: 'trabalho-meta', texto: meta }),
        resumoAutomatico ? el('p', { classe: 'trabalho-meta resumo-automatico', dataset: { estado: filho.resumoAutomatico.estado }, texto: resumoAutomatico }) : null),
      lado);
  }

  /** Repetir um item: reabre o item (e o pai, se tinha encerrado) e recarrega o detalhe. */
  async function repetirItem(filho, botao, trabalho) {
    botao.disabled = true;
    try {
      await api(`/api/trabalhos/${filho.id}/repetir`, {
        method: 'POST',
        body: JSON.stringify({ chaveRequisicao: crypto.randomUUID() }),
      });
      esperarAtivo(filho.id);
      await carregar();
      const detalhe = estado.detalhes.get(trabalho.id);
      if (detalhe && !detalhe.carregando) await carregarFilhos(estado.porId.get(trabalho.id) ?? trabalho, detalhe);
    } catch (erro) {
      avisar(erro.message);
      botao.disabled = false;
    }
  }

  async function carregarFilhos(trabalho, detalhe, acrescentar = false) {
    if (detalhe.carregando) {
      if (acrescentar) detalhe.maisPendente = true;
      return;
    }
    if (acrescentar && !detalhe.cursor) return;
    detalhe.carregando = true;
    const revisao = detalhe.revisao;
    const filtro = detalhe.filtro.value;
    // Mantém as páginas visíveis durante o polling e evita perder o cursor.
    const limitePaginas = acrescentar ? 1 : Math.max(1, detalhe.paginas);
    let cursor = acrescentar ? detalhe.cursor : null;
    let paginas = 0;
    const filhos = [];
    try {
      do {
        const itens = [];
        do {
          const consulta = new URLSearchParams({ limite: String(ITENS_POR_PAGINA) });
          if (cursor) consulta.set('cursor', cursor);
          if (filtro) consulta.set('resultado', filtro);
          const pagina = await api(`/api/trabalhos/${trabalho.id}/itens?${consulta}`);
          if (estado.detalhes.get(trabalho.id) !== detalhe || revisao !== detalhe.revisao) return;
          // Um motor carregado antes da atualização pode ignorar "resultado".
          itens.push(...pagina.itens.filter(filho => !filtro || resultadoDoItem(filho)?.id === filtro));
          cursor = pagina.proximoCursor;
        } while (cursor && itens.length < ITENS_POR_PAGINA);
        const exibidos = itens.slice(0, ITENS_POR_PAGINA);
        filhos.push(...exibidos);
        // A próxima consulta deve alcançar os itens da página que ainda não foram exibidos.
        if (itens.length > ITENS_POR_PAGINA) cursor = exibidos.at(-1).id;
        paginas++;
      } while (cursor && paginas < limitePaginas);
      if (estado.detalhes.get(trabalho.id) !== detalhe) return;
      // Resumo automático ainda em curso em algum item carregado: o detalhe
      // continua sendo relido enquanto o pai não muda (o resumo é um trabalho
      // à parte e não altera o pai).
      detalhe.resumoPendente = filhos.some((f) => ['na-fila', 'executando'].includes(f.resumoAutomatico?.estado));
      if (acrescentar) {
        detalhe.lista.append(...filhos.map(filho => reaproveitar(null, filho, (f) => itemFilho(f, trabalho))));
        detalhe.paginas += paginas;
      } else {
        const rolagem = detalhe.lista.scrollTop;
        const anteriores = new Map([...detalhe.lista.children].map(no => [no.dataset.id, no]));
        sincronizarNos(detalhe.lista, filhos.map(filho => reaproveitar(anteriores.get(filho.id), filho, (f) => itemFilho(f, trabalho))));
        if (detalhe.lista.scrollTop !== rolagem) detalhe.lista.scrollTop = rolagem;
        detalhe.paginas = paginas;
        detalhe.instantaneo = trabalho;
      }
      detalhe.cursor = cursor;
      detalhe.mais.hidden = !cursor;
      detalhe.aviso.textContent = detalhe.lista.childElementCount ? '' : 'Nenhum item disponível.';
      detalhe.aviso.hidden = !detalhe.aviso.textContent;
    } catch (erro) {
      if (revisao === detalhe.revisao) {
        detalhe.aviso.textContent = erro.message;
        detalhe.aviso.hidden = false;
      }
    } finally {
      detalhe.carregando = false;
      if (detalhe.filtroPendente && estado.detalhes.get(trabalho.id) === detalhe) {
        detalhe.filtroPendente = false;
        void carregarFilhos(estado.porId.get(trabalho.id) ?? trabalho, detalhe);
      } else if (detalhe.maisPendente && estado.detalhes.get(trabalho.id) === detalhe) {
        detalhe.maisPendente = false;
        void carregarFilhos(trabalho, detalhe, true);
      }
    }
  }

  function alternarDetalhe(trabalho, botao) {
    const existente = estado.detalhes.get(trabalho.id);
    if (existente) {
      existente.linha.remove();
      estado.detalhes.delete(trabalho.id);
      botao.setAttribute('aria-expanded', 'false');
      return;
    }
    const detalhe = criarDetalhe(trabalho.id);
    estado.detalhes.set(trabalho.id, detalhe);
    botao.closest('tr').after(detalhe.linha);
    botao.setAttribute('aria-expanded', 'true');
    desenharContagem(trabalho, detalhe);
    void carregarFilhos(trabalho, detalhe);
  }

  /* ------------------------------------------------------------ ações */

  async function cancelar(trabalho, botao) {
    botao.disabled = true;
    try {
      await api(`/api/trabalhos/${trabalho.id}/cancelar`, {
        method: 'POST',
        body: JSON.stringify({ chaveRequisicao: crypto.randomUUID() }),
      });
      await carregar();
    } catch (erro) {
      avisar(erro.message);
      botao.disabled = false;
    }
  }

  async function repetir(trabalho, botao) {
    botao.disabled = true;
    try {
      const novo = await api(`/api/trabalhos/${trabalho.id}/repetir`, {
        method: 'POST',
        body: JSON.stringify({ chaveRequisicao: crypto.randomUUID() }),
      });
      esperarAtivo(novo?.id ?? trabalho.id);
      await carregar();
      return novo;
    } catch (erro) {
      avisar(erro.message);
      botao.disabled = false;
    }
  }

  async function remover(trabalho, botao) {
    const nome = nomeTrabalho(trabalho).texto;
    // Confirmação obrigatória: é destrutiva para o histórico, ainda que não
    // toque no vídeo. Truncado em 70 caracteres para não estourar o diálogo.
    const curto = nome.length > 70 ? `${nome.slice(0, 67)}…` : nome;
    if (!window.confirm(`Remover “${curto}” do histórico?\n\nO vídeo, a transcrição e o resumo não são apagados.`)) return;
    botao.disabled = true;
    try {
      await api(`/api/trabalhos/${trabalho.id}`, { method: 'DELETE' });
      estado.selecionados.delete(trabalho.id);
      await carregar();
    } catch (erro) {
      avisar(erro.message);
      botao.disabled = false;
    }
  }

  /** Ações em lote sobre os ids marcados. */
  async function agirEmLote(acao) {
    const ids = [...estado.selecionados];
    if (!ids.length) return { feitos: 0 };
    if (acao === 'remover') {
      if (!window.confirm(`Remover ${ids.length} item(ns) do histórico?\n\nOs vídeos continuam na biblioteca.`)) return { feitos: 0 };
    }
    let feitos = 0;
    const falhas = [];
    for (const id of ids) {
      try {
        if (acao === 'cancelar') {
          await api(`/api/trabalhos/${id}/cancelar`, { method: 'POST', body: JSON.stringify({ chaveRequisicao: crypto.randomUUID() }) });
        } else if (acao === 'repetir') {
          await api(`/api/trabalhos/${id}/repetir`, { method: 'POST', body: JSON.stringify({ chaveRequisicao: crypto.randomUUID() }) });
          esperarAtivo(id);
        } else if (acao === 'remover') {
          await api(`/api/trabalhos/${id}`, { method: 'DELETE' });
          estado.selecionados.delete(id);
        }
        feitos += 1;
      } catch (erro) {
        falhas.push(erro.message);
      }
    }
    // Sequencial de propósito: são poucas unidades e a fila do motor é única;
    // disparar N requisições em paralelo só embaralha a ordem de execução.
    await carregar();
    atualizarSelecao();
    return { feitos, falhas };
  }

  function avisar(mensagem) {
    const alvo = $('#erro-trabalhos');
    if (!alvo) return;
    alvo.textContent = mensagem;
    alvo.dataset.tipo = 'erro';
  }

  /* --------------------------------------------------------- seleção */

  function atualizarSelecao() {
    const visiveis = ordenados(aplicaFiltros());
    const contagem = $('#contagem-selecao');
    if (contagem) {
      contagem.textContent = estado.selecionados.size
        ? `${estado.selecionados.size} selecionado(s)`
        : `${visiveis.length} de ${estado.itens.length}`;
    }
    const todos = $('#selecionar-todos');
    if (todos) {
      todos.checked = visiveis.length > 0 && visiveis.every((t) => estado.selecionados.has(t.id));
      todos.indeterminate = !todos.checked && visiveis.some((t) => estado.selecionados.has(t.id));
      todos.disabled = visiveis.length === 0;
    }
    const barra = $('#acoes-lote');
    if (barra) barra.hidden = estado.selecionados.size === 0;
    // Habilita só as ações aplicáveis ao conjunto marcado.
    const marcados = estado.itens.filter((t) => estado.selecionados.has(t.id));
    const ativos = marcados.filter((t) => ['na-fila', 'executando'].includes(t.estado));
    const repetiveis = marcados.filter((t) => ['falhou', 'cancelado'].includes(t.estado));
    const removiveis = marcados.filter((t) => TERMINAIS.includes(t.estado));
    const setar = (seletor, habilitado) => {
      const b = $(seletor);
      if (b) b.disabled = !habilitado;
    };
    setar('[data-lote="cancelar"]', ativos.length > 0);
    setar('[data-lote="repetir"]', repetiveis.length > 0);
    setar('[data-lote="remover"]', removiveis.length > 0);
  }

  /* ------------------------------------------------------------ render */

  function desenhar() {
    // O alvo é o <tbody> criado em `montar`; `#lista-trabalhos` é só o
    // contêiner. Escrever no contêiner apagaria o cabeçalho da tabela.
    const corpo = $('#lista-trabalhos tbody');
    if (!corpo) return;
    const visiveis = ordenados(aplicaFiltros());
    const foco = document.activeElement;
    const temFoco = corpo.contains(foco);
    const idFoco = temFoco && foco.dataset.acao === 'itens' ? foco.closest('tr').dataset.id : null;
    const anteriores = new Map([...corpo.children].filter(no => no.dataset.id).map(no => [no.dataset.id, no]));
    const linhas = [];

    if (!estado.itens.length) {
      linhas.push(el('tr', {}, el('td', { colspan: '7', classe: 'linha-vazia-trabalhos' },
        el('p', { texto: 'Nenhuma importação no histórico.' }),
        el('p', { classe: 'painel-nota', texto: 'Use o formulário acima para adicionar vídeos ou playlists.' }))));
    } else if (!visiveis.length) {
      linhas.push(el('tr', {}, el('td', { colspan: '7', classe: 'linha-vazia-trabalhos' },
        el('p', { texto: 'Nenhum trabalho corresponde aos filtros.' }))));
    } else {
      for (const t of visiveis) {
        linhas.push(reaproveitar(anteriores.get(t.id), t, linha));
        const detalhe = estado.detalhes.get(t.id);
        if (!detalhe) continue;
        linhas.push(detalhe.linha);
        desenharContagem(t, detalhe);
        const anterior = detalhe.instantaneo;
        const paiMudou = anterior !== t && (!anterior || !TERMINAIS.includes(t.estado)
          || t.estado !== anterior.estado || t.atualizadoEm !== anterior.atualizadoEm);
        if (paiMudou || (detalhe.resumoPendente && !detalhe.carregando)) void carregarFilhos(t, detalhe);
      }
    }
    const caixa = estado.raiz;
    const rolagem = caixa.scrollTop;
    const horizontal = caixa.scrollLeft;
    sincronizarNos(corpo, linhas);
    if (caixa.scrollTop !== rolagem) caixa.scrollTop = rolagem;
    if (caixa.scrollLeft !== horizontal) caixa.scrollLeft = horizontal;
    if (temFoco && foco !== document.activeElement) {
      if (corpo.contains(foco)) foco.focus({ preventScroll: true });
      else if (idFoco) corpo.querySelector(`tr[data-id="${CSS.escape(idFoco)}"] [data-acao="itens"]`)?.focus({ preventScroll: true });
    }

    const mais = $('#mais-trabalhos');
    if (mais) mais.hidden = !estado.cursor;

    const ativos = estado.itens.filter((t) => ['na-fila', 'executando'].includes(t.estado));
    const atividade = $('#atividade-importacoes');
    if (atividade) {
      atividade.textContent = ativos.length
        ? `${ativos.length} importação(ões) ativa(s)`
        : 'Fila atualizada';
      atividade.dataset.ativos = String(ativos.length);
    }
    atualizarSelecao();
  }

  /* --------------------------------------------------------- revelar */

  const dormir = ms => new Promise(ok => setTimeout(ok, ms));
  const esperarCarga = async () => {
    for (let i = 0; (estado.carregando || estado.carregandoMais) && i < 400; i++) await dormir(25);
  };

  /**
   * "Ver trabalho" (notificações): garante que a linha do trabalho esteja na
   * tabela e a destaca. Espera a carga em andamento, carrega mais páginas se
   * preciso e limpa o filtro que esconderia a linha. Devolve `false` quando o
   * trabalho não está no histórico.
   */
  async function revelar(id) {
    await esperarCarga();
    await carregar();
    for (let pagina = 0; !estado.porId.has(id) && estado.cursor && pagina < 20; pagina++) {
      await esperarCarga();
      await carregar({ mais: true });
    }
    await esperarCarga();
    const trabalho = estado.porId.get(id);
    if (!trabalho) return false;

    if (estado.filtroTipo !== 'todos' || estado.filtroEstado !== 'todos' || estado.pesquisa.trim() !== '') {
      estado.filtroTipo = 'todos';
      estado.filtroEstado = 'todos';
      estado.pesquisa = '';
      const sincronizar = (seletor, valor) => { const controle = $(seletor); if (controle) controle.value = valor; };
      sincronizar('#pesquisa-trabalhos', '');
      sincronizar('#filtro-tipo-trabalhos', 'todos');
      sincronizar('#filtro-estado-trabalhos', 'todos');
    }
    desenhar();

    const linha = $('#lista-trabalhos tbody')?.querySelector(`tr.trabalho[data-id="${CSS.escape(id)}"]`);
    if (!linha) return false;
    // Playlist/lote: abre os itens, que é onde está o resultado de cada um.
    if (['importar-playlist', 'importar-lote'].includes(trabalho.tipo) && !estado.detalhes.has(id)) {
      const botao = linha.querySelector('[data-acao="itens"]');
      if (botao) alternarDetalhe(trabalho, botao);
    }
    linha.dataset.destaque = 'true';
    linha.scrollIntoView({ block: 'nearest' });
    return true;
  }

  /* --------------------------------------------------------- montagem */

  /**
   * Liga os controles estáticos da tela. A tabela em si é criada aqui — o HTML
   * guarda só o contêiner, para não haver duas fontes de verdade sobre colunas.
   */
  function montar(caixa) {
    estado.raiz = caixa;
    caixa.replaceChildren(
      el('table', { classe: 'tabela-trabalhos' },
        el('colgroup', {},
          el('col', { style: 'width:34px' }),
          el('col', {}),
          el('col', { style: 'width:92px' }),
          el('col', { style: 'width:96px' }),
          el('col', { style: 'width:120px' }),
          el('col', { style: 'width:96px' })),
        el('thead', {},
          el('tr', {},
            el('th', { dataset: { coluna: 'selecao' } },
              el('input', {
                type: 'checkbox', id: 'selecionar-todos', 'aria-label': 'Selecionar todos os trabalhos visíveis',
                onchange: (ev) => {
                  const visiveis = ordenados(aplicaFiltros());
                  if (ev.target.checked) visiveis.forEach((t) => estado.selecionados.add(t.id));
                  else visiveis.forEach((t) => estado.selecionados.delete(t.id));
                  desenhar();
                },
              })),
            el('th', { dataset: { coluna: 'nome' }, texto: 'Nome' }),
            el('th', { dataset: { coluna: 'tipo' }, texto: 'Tipo' }),
            el('th', { dataset: { coluna: 'data' }, texto: 'Data' }),
            el('th', { dataset: { coluna: 'progresso' }, texto: 'Progresso' }),
            el('th', { dataset: { coluna: 'estado' }, texto: 'Estado' }),
            el('th', { dataset: { coluna: 'acoes' }, texto: 'Ações' }))),
        el('tbody')),
    );
  }

  function ligarControles() {
    const pesquisa = $('#pesquisa-trabalhos');
    if (pesquisa) {
      let t = null;
      pesquisa.addEventListener('input', () => {
        clearTimeout(t);
        // 180 ms: suficiente para não redesenhar a cada tecla, curto o
        // bastante para a tabela parecer instantânea.
        t = setTimeout(() => { estado.pesquisa = pesquisa.value; desenhar(); }, 180);
      });
    }
    $('#filtro-tipo-trabalhos')?.addEventListener('change', (ev) => {
      estado.filtroTipo = ev.currentTarget.value;
      desenhar();
    });
    $('#filtro-estado-trabalhos')?.addEventListener('change', (ev) => {
      estado.filtroEstado = ev.currentTarget.value;
      desenhar();
    });
    $('#ordem-trabalhos')?.addEventListener('change', (ev) => {
      estado.ordem = ev.currentTarget.value;
      desenhar();
    });
    $('#mais-trabalhos')?.addEventListener('click', () => void carregar({ mais: true }));
    for (const botao of document.querySelectorAll('[data-lote]')) {
      botao.addEventListener('click', async () => {
        const { feitos, falhas } = await agirEmLote(botao.dataset.lote);
        const alvo = $('#resultado-lote');
        if (alvo) {
          alvo.textContent = falhas.length
            ? `${feitos} concluído(s), ${falhas.length} falha(s): ${falhas[0]}`
            : `${feitos} item(ns) processado(s).`;
          alvo.dataset.tipo = falhas.length ? 'erro' : 'ok';
        }
      });
    }
    $('#limpar-selecao-trabalhos')?.addEventListener('click', () => {
      estado.selecionados.clear();
      desenhar();
    });
  }

  return {
    montar,
    ligarControles,
    carregar,
    desenhar,
    agirEmLote,
    /** Exposto para o painel de resumo marcar a linha correspondente. */
    destacar(id) {
      const tr = $('#lista-trabalhos')?.querySelector(`tbody tr.trabalho[data-id="${CSS.escape(id)}"]`);
      if (tr) tr.dataset.destaque = 'true';
    },
    revelar,
    get itens() { return estado.itens; },
    esperarAtivo,
    /** Há trabalho em andamento? O polling da aplicação usa isto. */
    possuiAtivo() {
      return reativados.size > 0
        || [...(estado.porIdAnterior?.values() ?? [])].some(t => ['na-fila', 'executando'].includes(t.estado));
    },
  };
}
