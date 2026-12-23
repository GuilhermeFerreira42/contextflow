/**
 * Biblioteca: tabela virtualizada com linhas ampliadas.
 *
 * Princípio: a leitura acontece na linha. O painel sobreposto é complementar
 * e só abre por ação explícita (a SPEC proíbe abrir ao selecionar).
 *
 * Virtualização: altura FIXA por modo (ampliado / compacto). A conta continua
 * sendo aritmética simples — o que muda é o número. Texto longo usa limite de
 * linhas e expansão, nunca altura livre, para não quebrar a janela de linhas.
 */
import { criarRedimensionamentoColunas } from './redimensionamento-colunas.js';
import {
  FONTE_RESUMO, lerFonteResumo, lerFormatoExportacao, mesclarVisual, salvarFonteResumo, salvarFormatoExportacao,
} from './preferencias-leitura.js';
import { renderizarMarkdown } from './markdown.js';
import { criarMenuEstilo } from './menu-estilo.js';
import { criarSelecao } from './selecao-resultados.js';
import { criarBarraFerramentas, criarMenuLeitura } from './barra-ferramentas.js';
import { copiarComRetorno, copiarTexto, textoPuroDe } from './copiar-texto.js';
import { criarLeitura } from './leitura.js';
import { criarMenuSelecao } from './menu-selecao.js';
import {
  contarMotivos, itensComConteudo, mensagemDeResultado, montarArquivos, montarTextoDeCopia, nomeDoZip, temConteudo,
} from './exportar-selecao.js';
import { criarZip } from './zip.js';
import { urlExternaValida } from './menu-contexto.js';

export function criarBiblioteca({ api, aoEnfileirar, aoAbrirPainel, aoResumir, estilos, aoLimparFiltros, aoMudarFiltros, aoAlterarColecoes, menuContexto }) {
  const $ = seletor => document.querySelector(seletor);
  // Menu da seta do botão dividido; criado em `ligar`.
  let menuEstilos = null;
  // Menu "Leitura" da barra (SPEC 2026-12-20, grupo 4); criado em `ligar`.
  let menuLeitura = null;
  // Menus das setas de "Copiar" e "Exportar" (SPEC 2026-12-22); criados em `ligar`.
  let menuCopiar = null;
  let menuExportar = null;
  // Barra de ferramentas: mede a linha e compacta o que for preciso; cuida do
  // painel de coleções. Não conhece vídeos (SPEC 2026-12-20).
  const barraFerramentas = criarBarraFerramentas({
    barra: $('#barra-biblioteca'),
    linha: $('#barra-linha'),
    gatilho: $('#abrir-colecoes'),
    bloco: $('#bloco-colecoes'),
  });

  const viewport = $('#biblioteca-viewport');
  const corpoTabela = $('#corpo-biblioteca');
  const corpoGrade = $('#grade-biblioteca');
  // O ponteiro acompanha o layout ativo. A tabela e os cartões têm contêineres
  // próprios; os handlers de linha/cartão continuam sendo os mesmos.
  let corpo = corpoTabela;
  const tabela = viewport.querySelector('table');

  /**
   * Altura da linha vem do CSS (--altura-linha-*), não de uma cópia em JS.
   * Uma constante duplicada já divergiu do CSS nesta fase e o virtualizador
   * passou a calcular a janela errada, fazendo a lista parecer pular. Ler a
   * variável elimina a segunda fonte de verdade.
   */
  const ALTURAS_PADRAO = { ampliado: 136, compacto: 64 };
  /**
   * Altura ajustável do modo Ampliado.
   *
   * A faixa permite da leitura densa à leitura longa na grade. O valor é
   * gravado em `--altura-linha-ampliado`
   * no próprio `.aplicativo`, então o CSS e o virtualizador leem a MESMA
   * fonte — nenhuma altura por linha é escrita à mão.
   */
  const ALTURA_MINIMA = 64;
  const ALTURA_MAXIMA = 600;
  /**
   * Fonte do resumo na grade e no painel.
   *
   * Não é a escala global da aplicação: mexe só na leitura do resumo, que é
   * o texto que o usuário passa mais tempo lendo. O CSS consome
   * `--fonte-resumo`, então linha e painel não divergem.
   */
  const FONTE_MINIMA = FONTE_RESUMO.minima;
  const FONTE_MAXIMA = FONTE_RESUMO.maxima;
  const FONTE_PADRAO = FONTE_RESUMO.padrao;
  const FONTE_PASSO = FONTE_RESUMO.passo;
  function alturaDoCss() {
    const valor = getComputedStyle(document.querySelector('.aplicativo'))
      .getPropertyValue('--altura-linha').trim();
    const numero = Number.parseFloat(valor);
    return Number.isFinite(numero) && numero > 0 ? numero : null;
  }
  const MARGEM_ACIMA = 2; // linhas extras acima da janela
  const MARGEM_ABAIXO = 18; // linhas extras abaixo (suaviza a paginação)
  const PAGINA = 500;

  /**
   * Colunas reordenáveis, na ordem padrão. A coluna de seleção é fixa à
   * esquerda e não entra aqui. "Vídeo" pode mudar de posição, mas nunca some:
   * é onde a leitura acontece.
   */
  const ORDEM_PADRAO = ['titulo', 'canal', 'duracao', 'adicionado', 'estado', 'resumo', 'resumo-em', 'resumo-estado'];
  const colunasPadrao = { titulo: true, canal: true, duracao: true, adicionado: true, estado: true, resumo: true, 'resumo-em': true, 'resumo-estado': true };
  /* Colunas que não existiam quando ordens antigas foram gravadas (SPEC f8, fatia 2). */
  const COLUNAS_NOVAS = ['resumo-em'];
  const ROTULOS_COLUNA = {
    titulo: 'Vídeo',
    canal: 'Canal',
    duracao: 'Duração',
    adicionado: 'Adicionado em',
    estado: 'Estado do vídeo',
    resumo: 'Conteúdo do resumo',
    'resumo-em': 'Resumo em',
    'resumo-estado': 'Situação do resumo',
  };
  let ordemColunas = [...ORDEM_PADRAO];

  /*
   * A seleção vive em `selecao-resultados.js`: conjunto explícito de IDs,
   * "Selecionar todos os resultados" com os IDs do servidor e o estado da
   * caixa do cabeçalho (SPEC f7, item 1). Aqui fica só a costura com a grade.
   */
  const selecao = criarSelecao({ api, aoMudar: () => atualizarSelecao() });
  const selecionados = selecao.ids;
  /*
   * Entradas PROVISÓRIAS (F6-B, parte A).
   *
   * São linhas que existem só na apresentação enquanto a importação que o
   * usuário acabou de pedir está na fila. Regras que este mapa preserva:
   *
   *  - não é uma fila paralela: cada provisória guarda o `trabalhoId` e o
   *    estado vem do MESMO registro de trabalhos do motor;
   *  - não vira registro persistente: nada é escrito no banco por causa dela;
   *  - reconciliar por `videoId` quando o trabalho terminar, sem duplicar a
   *    linha que a API passará a devolver.
   *
   * `chave` é `trabalho:<id>` (vídeo) ou `lote:<id>` (playlist/lote, que vira
   * várias linhas): a chave é o que evita a duplicata na reconciliação.
   */
  let provisorias = [];
  let itens = [];
  let total = 0;
  let cursor = null;
  let geracao = 0;
  let carregando = false;
  let controle = null;
  let quadro = null;
  let quadroAltura = null;
  let ancoraAltura = null;
  let posicaoPendente = null;
  let ultimaSelecao = null;
  let ocupado = false;
  let confirmarIds = [];
  // Quando “Nova coleção…” vem do menu de um vídeo, a coleção criada é o
  // destino dessa ação; o botão comum continua apenas criando a coleção.
  let acaoAposNovaColecao = null;
  let ordenacao = 'criado_em';
  let direcao = 'desc';
  let selecaoEmAcao = new Set();
  let parametrosAtuais = null;
  let falhaPagina = false;
  let posicaoSalva = 0;
  let modo = 'ampliado';
  // No grid, a interseção sozinha não deve paginar ao trocar de apresentação.
  // A primeira rolagem real habilita o sentinel; a tabela mantém o comportamento
  // virtualizado existente.
  let paginacaoGradePorRolagem = false;
  let suspenderPaginacaoGrade = false;
  let paginacaoAutomaticaSuspensa = false;
  let colunas = { ...colunasPadrao };
  let larguras = {};
  let fonteResumo = FONTE_PADRAO;
  /*
   * Resumo por vídeo, lido da rota integral `/api/biblioteca/:id/resumo`.
   * Entrada: { versaoId, estilo, texto, estado, erro, fixada } ou { falha };
   * `obsoleto` marca a entrada que precisa ser relida (sem tirá-la da tela).
   * Só as linhas da janela virtual são buscadas. A rolagem interna da célula
   * é guardada por vídeo + versão (`posicoes`); `pedidos` invalida respostas
   * que chegam depois de a entrada ter sido descartada.
   */
  let resumos = new Map();
  let posicoes = new Map();
  let pedidos = new Map();
  let geracaoResumos = 0;
  const emVoo = new Map(); // vídeo → `${geração}:${token}` do pedido em curso
  // Entra na chave de reuso da linha: subir este número refaz todas as
  // células. Hoje nada o altera — o resumo chega por `aplicarResumoNaLinha`.
  let versaoPrevias = 0;
  let intervaloData = null; // recorte da árvore "Data de importação"
  // Os recortes da árvore são substituídos entre si; os demais filtros
  // continuam aditivos na consulta da Biblioteca.
  const FILTROS_ORGANIZACAO = ['filtro-canal', 'filtro-playlist', 'filtro-colecao'];
  const chaves = new Map();
  let linhasAtuais = new Map();
  const espacoSuperior = espaco(0);
  const espacoInferior = espaco(0);
  const limitesLargura = nome => [nome === 'titulo' ? 180 : nome === 'resumo' ? 160 : 80, 1200];
  const redimensionamento = criarRedimensionamentoColunas({
    tabela, limites: limitesLargura, obterPreferencia: nome => larguras[nome] ?? null,
    aoAlterar(nome, valor, { salvar }) {
      if (valor === null) delete larguras[nome];
      else larguras[nome] = valor;
      ajustarLarguras();
      agendar();
      if (salvar) salvarVisual();
    },
  });

  // ------------------------------------------------------------ preferências

  function lerPreferencias() {
    try {
      const salvo = JSON.parse(sessionStorage.getItem('contextflow.biblioteca.ordem') ?? 'null');
      if (['criado_em', 'titulo', 'canal', 'duracao', 'estado', 'resumo', 'resumo_estado', 'resumo_em'].includes(salvo?.campo) && ['asc', 'desc'].includes(salvo?.direcao)) {
        ordenacao = salvo.campo;
        direcao = salvo.direcao;
      }
    } catch { /* Preferência inválida usa o padrão. */ }

    try {
      const visual = JSON.parse(localStorage.getItem('contextflow.biblioteca.visual') ?? 'null');
      if (['ampliado', 'compacto', 'grade'].includes(visual?.modo)) modo = visual.modo;
      if (visual?.colunas && typeof visual.colunas === 'object') {
        for (const nome of ORDEM_PADRAO) {
          if (typeof visual.colunas[nome] === 'boolean') colunas[nome] = visual.colunas[nome];
        }
      }
      colunas.titulo = true; // a coluna "vídeo" nunca some
      if (Array.isArray(visual?.ordemColunas)) {
        // O que não é coluna conhecida é ignorado; o que falta volta ao fim, na ordem padrão.
        const salva = [...new Set(visual.ordemColunas.filter(nome => ORDEM_PADRAO.includes(nome)))];
        const ordem = [...salva, ...ORDEM_PADRAO.filter(nome => !salva.includes(nome) && !COLUNAS_NOVAS.includes(nome))];
        /*
         * Exceção à regra acima: coluna criada depois de a ordem ter sido
         * gravada (COLUNAS_NOVAS) entra no lugar padrão — logo depois da
         * coluna que a antecede na ordem padrão — sem mudar a ordem relativa
         * das demais. Sem antecessora na ordem, vai para o fim.
         */
        for (const nome of COLUNAS_NOVAS) {
          if (salva.includes(nome)) continue;
          const anterior = ORDEM_PADRAO[ORDEM_PADRAO.indexOf(nome) - 1];
          const posicao = anterior ? ordem.indexOf(anterior) : -1;
          if (posicao >= 0) ordem.splice(posicao + 1, 0, nome); else ordem.push(nome);
        }
        ordemColunas = ordem;
      }
      // Fonte do resumo: lida do registro compartilhado (que já limita).
      fonteResumo = lerFonteResumo();
      if (visual?.larguras && typeof visual.larguras === 'object') {
        for (const nome of ORDEM_PADRAO) {
          const valor = visual.larguras[nome];
          if (typeof valor === 'number' && Number.isFinite(valor)) {
            const [minimo, maximo] = limitesLargura(nome);
            larguras[nome] = Math.round(Math.min(maximo, Math.max(minimo, valor)));
          }
        }
      }
    } catch { /* idem */ }

    try {
      const recolhida = localStorage.getItem('contextflow.biblioteca.barra') === 'recolhida';
      if (recolhida) document.querySelector('.aplicativo').dataset.barra = 'recolhida';
    } catch { /* idem */ }
  }

  function salvarVisual() {
    try {
      // Mescla: o painel de leitura grava `leitura` no mesmo objeto e uma
      // gravação por substituição apagaria as preferências do outro módulo.
      mesclarVisual({ modo, colunas, larguras, fonteResumo, ordemColunas });
    } catch { /* armazenamento indisponível não impede o uso */ }
  }

  /**
   * Quantas linhas de resumo cabem na altura atual da linha.
   *
   * A conta precisa da fonte vigente: com 12px o passo era 19,2px, com 20px
   * passa a ser 32px. Usar um passo fixo fazia o texto estourar a célula e a
   * altura real divergir da altura virtualizada.
   */
  function calcularLinhasResumo(altura, fonte) {
    const passo = fonte * 1.6;
    return Math.max(1, Math.floor((altura - 34) / passo));
  }

  function aplicarFonteResumo(px, { salvar = true } = {}) {
    fonteResumo = Math.min(FONTE_MAXIMA, Math.max(FONTE_MINIMA, Math.round(px)));
    const app = document.querySelector('.aplicativo');
    app.style.setProperty('--fonte-resumo', `${fonteResumo}px`);
    app.style.setProperty('--linhas-resumo', String(calcularLinhasResumo(alturaLinha(), fonteResumo)));
    const valor = $('#fonte-valor');
    if (valor) valor.textContent = `${fonteResumo} px`;
    const diminuir = $('#diminuir-fonte');
    const aumentar = $('#aumentar-fonte');
    if (diminuir) diminuir.disabled = fonteResumo <= FONTE_MINIMA;
    if (aumentar) aumentar.disabled = fonteResumo >= FONTE_MAXIMA;
    const restaurar = $('#restaurar-fonte');
    if (restaurar) restaurar.disabled = fonteResumo === FONTE_PADRAO;
    if (salvar) {
      salvarFonteResumo(fonteResumo);
      // A altura das linhas não muda, mas o conteúdo de cada uma muda: a
      // janela virtual precisa redesenhar com a mesma altura.
      linhasAtuais = new Map();
      if (itens.length) renderizar();
      agendar();
    }
  }

  function alturaLinha() {
    return alturaDoCss() ?? ALTURAS_PADRAO[modo] ?? ALTURAS_PADRAO.ampliado;
  }

  function aplicarAlturaAmpliada(px, { salvar = true, renderizar: redesenhar = true } = {}) {
    const alturaAnterior = alturaLinha();
    const posicao = ancoraAltura ?? viewport.scrollTop;
    const cabecalho = tabela.tHead?.offsetHeight ?? 38;
    const limite = Math.min(ALTURA_MAXIMA, Math.max(ALTURA_MINIMA, Math.round(px)));
    const app = document.querySelector('.aplicativo');
    app.style.setProperty('--altura-linha-ampliado', `${limite}px`);
    app.dataset.alturaCurta = String(limite < 88);
    // Reserva respiro e a ação de leitura completa; a altura extra deve
    // revelar mais texto. A conta depende da fonte do resumo, que o usuário
    // também controla.
    app.style.setProperty('--linhas-resumo', String(calcularLinhasResumo(limite, fonteResumo)));
    const rotulo = $('#altura-valor');
    if (rotulo) rotulo.textContent = `${limite} px`;
    const controleAltura = $('#altura-linhas');
    if (controleAltura) {
      controleAltura.value = String(limite);
      controleAltura.setAttribute('aria-valuetext', `${limite} pixels`);
    }
    const restaurar = $('#restaurar-altura');
    if (restaurar) restaurar.disabled = limite === ALTURAS_PADRAO.ampliado;
    if (salvar) {
      try {
        localStorage.setItem('contextflow.biblioteca.altura', String(limite));
      } catch { /* armazenamento indisponível não impede o uso */ }
    }
    // A altura mudou: a janela virtual e as linhas já montadas precisam ser
    // recalculadas a partir da mesma fonte. `renderizar` preserva a seleção
    // porque ela vive em `selecionados`, por id, não no DOM.
    if (redesenhar) {
      const novaPosicao = posicao <= cabecalho ? posicao
        : cabecalho + ((posicao - cabecalho) / alturaAnterior) * alturaLinha();
      ancoraAltura = Math.min(novaPosicao, Math.max(0, total * alturaLinha() + cabecalho - viewport.clientHeight));
      posicaoPendente = ancoraAltura;
      linhasAtuais = new Map();
      if (itens.length) renderizar();
      // Ao crescer muito, o navegador ainda pode limitar scrollTop à extensão
      // anterior durante o reflow. Segura a âncora lógica até o próximo quadro.
      if (quadroAltura !== null) cancelAnimationFrame(quadroAltura);
      quadroAltura = requestAnimationFrame(() => {
        quadroAltura = null;
        posicaoPendente = ancoraAltura;
        if (itens.length) renderizar();
        viewport.scrollTop = ancoraAltura;
        posicaoSalva = viewport.scrollTop;
        ancoraAltura = null;
        agendar();
      });
    }
  }

  // -------------------------------------------------------------- consultas

  function consulta() {
    const p = new URLSearchParams({ limite: String(PAGINA), ordenacao, ordenacaoDirecao: direcao });
    for (const [parametro, id] of [
      ['busca', 'busca'],
      ['estado', 'filtro-estado'],
      ['canalId', 'filtro-canal'],
      ['colecaoId', 'filtro-colecao'],
      ['playlistId', 'filtro-playlist'],
    ]) {
      const valor = $('#' + id).value.trim();
      if (valor) p.set(parametro, valor);
    }
    // Situação do resumo: múltipla, ids do catálogo do motor. Sem situação
    // marcada ("Todos"), a consulta não leva `situacoes`. O antigo parâmetro
    // `temResumo` (filtro "Resumo") não é mais enviado pela interface.
    const situacoes = situacoesSelecionadas();
    if (situacoes.length) p.set('situacoes', situacoes.join(','));
    if (intervaloData) {
      p.set('importadoDe', intervaloData.inicio);
      p.set('importadoAte', intervaloData.fim);
    }
    // Leitura (SPEC f8, fatia 2): "Não lidos" / "Lidos".
    const leitura = $('#filtro-leitura').value;
    if (leitura) p.set('lido', leitura === 'lidos' ? '1' : '0');
    // Período do resumo exibido: limites calculados a cada consulta, no fuso
    // de quem está na tela, enviados como intervalo semiaberto.
    const periodo = intervaloResumo();
    if (periodo) {
      p.set('resumoDe', periodo.inicio);
      if (periodo.fim) p.set('resumoAte', periodo.fim);
    }
    return p;
  }

  /**
   * Período do filtro "Resumo em", a partir dos campos do formulário (fonte
   * única). "Hoje" = desde a meia-noite local; "Última hora" = agora − 1 h,
   * sem limite superior; "Intervalo" = dias inteiros [de, até]. Datas
   * incompletas não recortam nada.
   */
  function intervaloResumo() {
    const periodo = $('#filtro-resumo-periodo')?.value ?? '';
    const agora = new Date();
    if (periodo === 'hoje') {
      const inicio = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
      const fim = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1);
      return { inicio: inicio.toISOString(), fim: fim.toISOString(), rotulo: 'Hoje' };
    }
    if (periodo === 'ultima-hora') {
      return { inicio: new Date(agora.getTime() - 3600000).toISOString(), fim: null, rotulo: 'Última hora' };
    }
    if (periodo === 'intervalo') {
      const de = $('#filtro-resumo-de').value;
      const ate = $('#filtro-resumo-ate').value;
      if (!de || !ate || de > ate) return null;
      const [anoDe, mesDe, diaDe] = de.split('-').map(Number);
      const [anoAte, mesAte, diaAte] = ate.split('-').map(Number);
      const inicio = new Date(anoDe, mesDe - 1, diaDe);
      const fim = new Date(anoAte, mesAte - 1, diaAte + 1);
      if (Number.isNaN(inicio.getTime()) || Number.isNaN(fim.getTime())) return null;
      return { inicio: inicio.toISOString(), fim: fim.toISOString(), rotulo: `${de.split('-').reverse().join('/')}–${ate.split('-').reverse().join('/')}` };
    }
    return null;
  }

  /**
   * Janela de linhas a desenhar. `posicao` vem de quem chamou porque o render
   * roda em requestAnimationFrame: ler `viewport.scrollTop` lá dentro devolveria
   * uma posição que pode ter mudado desde o evento que pediu o quadro.
   */
  function intervalo(posicaoInformada) {
    const altura = alturaLinha();
    const cabecalho = tabela.tHead?.offsetHeight ?? 38;
    const posicao = posicaoInformada ?? (viewport.offsetParent === null ? posicaoSalva : viewport.scrollTop);
    const inicio = Math.max(0, Math.floor((posicao - cabecalho) / altura) - MARGEM_ACIMA);
    const fimBruto = Math.ceil((posicao + (viewport.clientHeight || 600) - cabecalho) / altura) + MARGEM_ABAIXO;
    // Limite é a lista carregada, NÃO `total`: a lista paginada é a fonte do
    // que existe para desenhar. Usar `total` fazia a janela pedir índices ainda
    // não carregados, `exibidos` saía vazio e a lista parecia pular de posição.
    // As provisórias somam porque ocupam espaço real na janela.
    const limite = itens.length + provisorias.length;
    return { inicio: Math.min(inicio, limite), fim: Math.min(limite, Math.max(inicio, fimBruto)) };
  }

  // -------------------------------------------------------------- seleção

  function atualizarSelecao() {
    const n = selecionados.size;
    const carregandoTodos = selecao.carregando();
    // O contador tem duas partes para o nível 4 da barra poder esconder só o
    // total (que continua na pílula do título) sem trocar o texto do todo.
    $('#contador-selecao .contador-selecionados').textContent = carregandoTodos
      ? 'Selecionando todos os resultados…'
      : `${n} selecionados`;
    $('#contador-selecao .contador-resultados').textContent = carregandoTodos ? '' : ` · ${total} resultados`;
    // O grupo de lote só existe quando há o que fazer com ele. Sem seleção,
    // seus botões ficariam desabilitados na tela ocupando a linha inteira —
    // era metade da poluição da barra.
    const grupoLote = $('#grupo-lote');
    if (grupoLote) grupoLote.hidden = n === 0;
    // Sem seleção a seta some junto com o grupo: um menu aberto não pode
    // ficar órfão apontando para um controle invisível.
    if (n === 0) menuEstilos?.fechar();
    // "Leitura" é ação de lote: sem seleção ou com uma operação em andamento,
    // o botão fica desativado e o menu não fica órfão. Quem cuida disso é o
    // próprio menu (a barra não conhece vídeos; recebe o estado de ocupação).
    menuLeitura?.definirOcupado(!n || ocupado);
    // "Copiar" e "Exportar" (SPEC 2026-12-22): mesmo ciclo de vida das outras
    // ações de lote — sem seleção o grupo some; com operação em andamento,
    // tudo desativado e nenhum menu fica órfão.
    menuCopiar?.definirOcupado(!n || ocupado);
    menuExportar?.definirOcupado(!n || ocupado);
    $('#copiar-selecao').disabled = !n || ocupado;
    $('#exportar-selecao').disabled = !n || ocupado;
    for (const id of ['limpar-selecao', 'reimportar-selecao', 'remover-selecao']) $('#' + id).disabled = !n || ocupado;
    $('#adicionar-colecao').disabled = !n || ocupado || !$('#colecao-destino').value;
    $('#desvincular-colecao').disabled = !n || ocupado || !$('#filtro-colecao').value;
    // O botão e a caixa do cabeçalho têm o MESMO escopo: todo o conjunto de
    // resultados da consulta atual. Os dois ficam disabled enquanto os IDs
    // estão sendo buscados.
    const semResultados = total === 0;
    const estado = selecao.estadoCabecalho();
    const botaoTodos = $('#selecionar-visiveis');
    botaoTodos.disabled = ocupado || carregandoTodos || semResultados;
    botaoTodos.setAttribute('aria-pressed', String(estado === 'marcado'));
    $('#gerar-resumos-selecao').disabled = !n || ocupado;
    $('#gerar-resumos-estilo').disabled = !n || ocupado;
    const caixaCabecalho = $('#selecao-visivel');
    caixaCabecalho.checked = estado === 'marcado';
    caixaCabecalho.indeterminate = estado === 'indeterminado';
    caixaCabecalho.disabled = ocupado || carregandoTodos || semResultados;
    for (const linha of corpo.querySelectorAll('[data-id]')) {
      const marcado = selecionados.has(linha.dataset.id);
      linha.classList.toggle('selecionada', marcado);
      const caixa = linha.querySelector('input');
      if (caixa) caixa.checked = marcado;
    }
    // A seleção muda o que a barra precisa mostrar: refaz a medição.
    barraFerramentas.medir();
  }

  function selecionar(video, indice, evento) {
    if (ocupado) {
      evento.preventDefault();
      return;
    }
    menuContexto?.fechar();
    const marcar = evento.currentTarget.checked;
    const anterior = itens.findIndex(v => v.id === ultimaSelecao);
    const alvos = evento.shiftKey && anterior >= 0
      ? itens.slice(Math.min(anterior, indice), Math.max(anterior, indice) + 1)
      : [video];
    const ids = alvos.map(alvo => alvo.id);
    if (marcar) selecao.marcarVarios(ids);
    else selecao.desmarcarVarios(ids);
    ultimaSelecao = video.id;
  }

  // ------------------------------------------------------------- formatação

  function duracao(segundos) {
    if (!Number.isFinite(segundos)) return '—';
    const h = Math.floor(segundos / 3600);
    const m = Math.floor((segundos % 3600) / 60);
    const s = Math.floor(segundos % 60);
    return h
      ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      : `${m}:${String(s).padStart(2, '0')}`;
  }

  function dataCurta(iso) {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('pt-BR');
  }

  /**
   * Data e hora (coluna "Resumo em"); `—` quando não há resumo pronto.
   * Data e hora são compostas à mão (`dd/mm/aaaa hh:mm`): o separador do
   * `toLocaleString` muda entre versões de ICU e a célula precisa ser estável.
   */
  function dataHora(iso) {
    const d = iso ? new Date(iso) : null;
    return d && !Number.isNaN(d.getTime())
      ? `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
      : '—';
  }

  const ROTULOS_ESTADO = { novo: 'Novo', importando: 'Importando', pronto: 'Pronto', parcial: 'Parcial', erro: 'Erro' };
  /** Cor do selo por situação do resumo — apresentação; o texto vem do motor. */
  const ESTADO_VISUAL_SITUACAO = { pronto: 'pronto', gerando: 'processando', falhou: 'erro', 'sem-resumo': 'sem' };

  function selo(estado, rotulo) {
    const el = document.createElement('span');
    el.className = 'selo';
    el.dataset.estado = estado;
    el.textContent = rotulo ?? ROTULOS_ESTADO[estado] ?? estado;
    return el;
  }

  // ------------------------------------------------------------- linha

  /** Miniatura com botão de abrir painel — nunca abre por clique na linha. */
  function miniatura(video) {
    const caixa = document.createElement('div');
    caixa.className = 'miniatura';

    /**
     * Fallback: mesma caixa, mesma proporção, sem ícone de imagem quebrada.
     *
     * Substitui SÓ a imagem. A duração e o botão de abrir são criados uma
     * única vez, mais abaixo, para os dois caminhos — criá-los aqui também
     * duplicava o botão e, com dois `abrir-painel` na mesma linha, o clique
     * podia cair no errado.
     */
    const semImagem = () => {
      caixa.querySelectorAll('.sem-miniatura, .tentar-miniatura').forEach(el => el.remove());
      caixa.classList.add('miniatura-vazia');
      caixa.dataset.fallback = '1';
      const vazio = document.createElement('span');
      vazio.className = 'sem-miniatura';
      vazio.textContent = 'sem miniatura';
      caixa.append(vazio);
      const tentar = document.createElement('button');
      tentar.type = 'button'; tentar.className = 'tentar-miniatura'; tentar.textContent = '↻';
      tentar.title = 'Tentar carregar miniatura';
      tentar.setAttribute('aria-label', `Tentar carregar miniatura de ${video.titulo}`);
      tentar.addEventListener('click', async evento => {
        evento.stopPropagation(); tentar.disabled = true;
        vazio.textContent = 'Buscando…'; caixa.setAttribute('aria-busy', 'true');
        try {
          const resposta = await api(`/api/miniaturas/${encodeURIComponent(video.id)}/buscar`, {
            method: 'POST', body: JSON.stringify({ forcar: true }),
          });
          if (!resposta?.miniaturaUrl) throw new Error('indisponível');
          const imagem = document.createElement('img'); imagem.alt = ''; imagem.className = 'miniatura-recuperada';
          imagem.addEventListener('load', () => {
            video.miniaturaUrl = resposta.miniaturaUrl;
            caixa.classList.remove('miniatura-vazia'); delete caixa.dataset.fallback;
            vazio.remove(); tentar.remove(); caixa.removeAttribute('aria-busy');
          }, { once: true });
          imagem.addEventListener('error', () => {
            imagem.remove(); tentar.disabled = false; vazio.textContent = 'Miniatura indisponível'; caixa.removeAttribute('aria-busy');
          }, { once: true });
          imagem.src = resposta.miniaturaUrl; caixa.append(imagem);
        } catch {
          vazio.textContent = 'Miniatura indisponível'; tentar.disabled = false; caixa.removeAttribute('aria-busy');
        }
      });
      caixa.append(tentar);
    };

    if (video.miniaturaUrl) {
      const img = document.createElement('img');
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      /*
       * A capa remota do YouTube expira e às vezes responde 403. Antes, o erro
       * só trocava por "sem miniatura" — para sempre, porque nada era gravado.
       *
       * Agora o erro dispara UMA busca da cópia local (o motor baixa a imagem
       * e passa a servi-la pela própria origem). Se a busca falhar, aí sim o
       * substituto entra e não há nova tentativa nesta sessão: o motor conta
       * as tentativas e a lista já volta sem URL depois do limite.
       */
      // Um erro na capa remota tenta a cópia local; um erro na cópia local
      // (ou a recusa do motor) cai no substituto. `etapa` impede laço: cada
      // imagem tenta no máximo uma vez por etapa.
      img.addEventListener('error', () => {
        if (img.dataset.etapa === 'local') { img.remove(); semImagem(); return; }
        if (img.dataset.etapa === 'buscando') return;
        img.dataset.etapa = 'buscando';
        void (async () => {
          try {
            const resposta = await api(`/api/miniaturas/${encodeURIComponent(video.id)}/buscar`, {
              method: 'POST',
              body: JSON.stringify({}),
            });
            if (resposta?.miniaturaUrl) {
              img.dataset.etapa = 'local';
              img.src = resposta.miniaturaUrl;
              return;
            }
          } catch { /* sem cópia local: cai no substituto */ }
          img.remove();
          semImagem();
        })();
      });
      img.src = video.miniaturaUrl;
      caixa.append(img);
    } else {
      semImagem();
    }

    if (Number.isFinite(video.duracaoSegundos)) {
      const seloDuracao = document.createElement('span');
      seloDuracao.className = 'duracao-selo';
      seloDuracao.textContent = duracao(video.duracaoSegundos);
      caixa.append(seloDuracao);
    }

    const abrir = document.createElement('button');
    abrir.type = 'button';
    abrir.className = 'abrir-painel';
    abrir.setAttribute('aria-label', `Ler detalhes de ${video.titulo}`);
    abrir.addEventListener('click', () => aoAbrirPainel?.(video.id));
    caixa.append(abrir);

    return caixa;
  }

  /** Chave da rolagem interna: a posição pertence ao par vídeo + versão. */
  function chaveRolagem(videoId, versaoId) {
    return `${videoId}\u0000${versaoId ?? 'sem-versao'}`;
  }

  /**
   * Resumo na linha.
   *
   * Ampliado: região de rolagem nativa com o conteúdo integral da versão
   * exibida, sem corte de linhas. Compacto: prévia com corte, como antes.
   * O bloco nunca ultrapassa `altura da linha - 20px`, então a altura da linha
   * e o dimensionamento da tabela não mudam.
   */
  function resumoNaLinha(video) {
    const bloco = document.createElement('div');
    bloco.className = 'celula-video-texto-resumo';
    // A lista é a fonte da verdade: sem `temResumo`, não há o que exibir,
    // mesmo que o cache ainda guarde a leitura anterior.
    const entrada = video.temResumo ? resumos.get(video.id) : null;

    if (!entrada) {
      // Sem resumo, a coluna de situação já diz isso. Aqui basta um traço
      // discreto — repetir "Sem resumo" nas duas colunas polui a leitura.
      const vazio = document.createElement('span');
      vazio.className = 'resumo-vazio';
      vazio.textContent = video.temResumo ? 'carregando…' : '—';
      bloco.append(vazio);
      return bloco;
    }

    if (entrada.falha) {
      // Falha de leitura é recuperável: tentar de novo ou abrir o painel.
      // No Compacto as ações vêm primeiro: a célula tem uma linha só e a
      // mensagem pode quebrar sem esconder o que recupera a leitura.
      const aviso = document.createElement('span');
      aviso.className = 'resumo-vazio resumo-falha';
      aviso.textContent = 'Não foi possível carregar o resumo.';
      const acoes = document.createElement('span');
      acoes.className = 'resumo-falha-acoes';
      const tentar = document.createElement('button');
      tentar.type = 'button';
      tentar.className = 'resumo-acao';
      tentar.textContent = 'tentar de novo';
      tentar.addEventListener('click', () => invalidarResumos([video.id]));
      const abrir = document.createElement('button');
      abrir.type = 'button';
      abrir.className = 'resumo-acao';
      abrir.textContent = 'abrir painel';
      abrir.addEventListener('click', () => aoAbrirPainel?.(video.id));
      acoes.append(tentar, abrir);
      bloco.append(...(modo === 'compacto' ? [acoes, aviso] : [aviso, acoes]));
      return bloco;
    }

    if (!entrada.texto) {
      const vazio = document.createElement('span');
      vazio.className = 'resumo-vazio';
      vazio.textContent = entrada.estado === 'erro' ? 'A geração do resumo falhou.' : '—';
      bloco.append(vazio);
      return bloco;
    }

    /*
     * O resumo na grade é o MESMO texto do painel, então recebe o mesmo
     * tratamento: Markdown vira tipografia, e o que não for reconhecido
     * continua texto. O renderizador é compartilhado para os dois nunca
     * divergirem — e o `ver-mais` decide pelo TEXTO puro, não pela marcação,
     * senão um resumo com `*` contaria caracteres que o leitor não vê.
     */
    const paragrafo = document.createElement('div');
    paragrafo.className = 'resumo-linha markdown';
    paragrafo.dataset.markdown = 'sim';
    const rolagem = modo === 'ampliado';
    let textoPlano;
    let conteudo = null;
    if (rolagem) {
      paragrafo.classList.add('resumo-rolagem');
      paragrafo.dataset.chave = chaveRolagem(video.id, entrada.versaoId);
      // A posição só pode ser aplicada com o nó no documento (ver
      // `restaurarRolagens`). Um nó novo começa no topo, a menos que a mesma
      // versão já tenha sido rolada antes.
      paragrafo.dataset.pendente = 'sim';
      paragrafo.setAttribute('aria-label', `Resumo de ${video.titulo}`);
      conteudo = document.createElement('div');
      conteudo.className = 'resumo-conteudo';
      // Markdown do resumo é conteúdo não confiável (vem da IA). O
      // renderizador só cria nós e texto — nunca interpreta HTML — e limpa o
      // alvo ao começar: por isso recebe um contêiner próprio.
      textoPlano = renderizarMarkdown(entrada.texto, conteudo);
      paragrafo.append(conteudo);
      // Rolagem nativa: nada é cancelado. No começo ou no fim, o navegador
      // continua rolando a Biblioteca. O evento não borbulha, então o
      // virtualizador não é acionado por rolar a célula.
      paragrafo.addEventListener('scroll', () => {
        posicoes.set(paragrafo.dataset.chave, paragrafo.scrollTop);
      }, { passive: true });
    } else {
      textoPlano = renderizarMarkdown(entrada.texto, paragrafo);
    }
    bloco.append(paragrafo);
    // O que "Copiar" entrega: o texto puro do que foi desenhado nesta linha,
    // inteiro (inclusive o que está fora da área de rolagem).
    const textoCopia = textoPuroDe(rolagem ? conteudo : paragrafo);

    /*
     * "ver resumo completo" abre o painel, em vez de esticar a linha.
     *
     * Motivo: a virtualização depende de altura FIXA (SPEC §4). Expandir a
     * linha para 530 px desmontaria a aritmética do scroll e a lista voltaria a
     * pular — o mesmo defeito já corrigido nesta fase. O painel mostra o texto
     * inteiro com conforto, e é uma camada: a posição da lista não muda.
     */
    const acoes = document.createElement('div');
    acoes.className = 'resumo-acoes-linha';
    if (rolagem || textoPlano.length > 120) {
      const botao = document.createElement('button');
      botao.type = 'button';
      botao.className = 'ver-mais';
      botao.dataset.para = video.id;
      botao.textContent = 'ver resumo completo';
      botao.addEventListener('click', () => aoAbrirPainel?.(video.id));
      acoes.append(botao);
    }

    /*
     * "Copiar" (SPEC 2026-12-20, grupo 2): o texto integral da versão exibida
     * nesta linha — inclusive o que está fora da área de rolagem. Não abre o
     * painel, não mexe na seleção da linha e não desloca a leitura: o
     * `mousedown` prevenido evita que o clique tire o foco e apague a seleção
     * de texto. Continua disponível quando "ver resumo completo" some
     * (resumo curto, modo Compacto).
     */
    const copiar = document.createElement('button');
    copiar.type = 'button';
    copiar.className = 'copiar-resumo';
    copiar.textContent = 'Copiar';
    copiar.setAttribute('aria-label', `Copiar o resumo de ${video.titulo}`);
    copiar.title = 'Copiar o texto integral do resumo exibido';
    copiar.addEventListener('mousedown', evento => evento.preventDefault());
    const statusCopia = document.createElement('span');
    statusCopia.className = 'visualmente-oculto resumo-copia-status';
    statusCopia.setAttribute('role', 'status');
    copiar.addEventListener('click', () => { void copiarComRetorno({ texto: textoCopia, botao: copiar, status: statusCopia }); });
    acoes.append(copiar, statusCopia);
    bloco.append(acoes);

    return bloco;
  }

  /** Célula da tabela ou bloco equivalente do cartão, sem duplicar conteúdo. */
  function criarCelula() {
    return document.createElement(modo === 'grade' ? 'div' : 'td');
  }

  function linha(video, indice) {
    const cartao = modo === 'grade';
    const tr = document.createElement(cartao ? 'article' : 'tr');
    if (cartao) {
      tr.classList.add('cartao-video');
      tr.setAttribute('role', 'listitem');
    } else {
      tr.setAttribute('aria-rowindex', String(indice + 2));
    }
    tr.dataset.id = video.id;
    tr.dataset.indice = String(indice);
    if (destaques.has(video.id)) tr.dataset.destaque = 'true';

    // 1. seleção
    const tdSelecao = criarCelula();
    tdSelecao.className = 'col-selecao';
    const caixa = document.createElement('input');
    caixa.type = 'checkbox';
    caixa.setAttribute('aria-label', `Selecionar ${video.titulo}`);
    caixa.checked = selecionados.has(video.id);
    // O índice vem do nó, não do fecho: a linha é reaproveitada quando um
    // vídeo novo entra acima dela e a posição muda sem recriar o elemento.
    caixa.addEventListener('click', evento => selecionar(video, Number(tr.dataset.indice), evento));
    tdSelecao.append(caixa);

    // 2. vídeo: miniatura + título + resumo (leitura principal)
    const tdVideo = criarCelula();
    tdVideo.dataset.coluna = 'titulo';
    const celula = document.createElement('div');
    celula.className = 'celula-video';

    const blocoTexto = document.createElement('div');
    blocoTexto.className = 'celula-video-texto';

    const nome = document.createElement('a');
    nome.className = 'titulo-video';
    nome.textContent = video.titulo;
    nome.title = video.titulo;
    nome.href = video.url || '#';
    nome.target = '_blank';
    nome.rel = 'noopener noreferrer';
    // Impede que o clique no título use o link como "abrir painel".
    nome.addEventListener('click', evento => evento.stopPropagation());
    /*
     * Leitura (SPEC f8, fatia 2): o botão alterna lido/não lido; o ponto no
     * título (`tr[data-lido="true"]`, desenhado por CSS) é o sinal discreto.
     * O rótulo acessível não muda: o estado vai em `aria-pressed`.
     */
    const lido = Boolean(video.lidoEm);
    tr.dataset.lido = String(lido);
    const alternar = document.createElement('button');
    alternar.type = 'button';
    alternar.className = 'alternar-lido';
    alternar.setAttribute('aria-pressed', String(lido));
    alternar.setAttribute('aria-label', `Marcar ${video.titulo} como lido`);
    alternar.title = lido ? 'Marcar como não lido' : 'Marcar como lido';
    alternar.append(icone(['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18', 'm8.5 12 2.5 2.5 4.5-5']));
    alternar.querySelector('path:last-child')?.classList.add('marca');
    // O clique lê o estado ATUAL, não o do momento em que a linha foi criada:
    // a linha é corrigida no lugar quando o motor confirma (SPEC 2026-12-20).
    alternar.addEventListener('click', () => { void definirLido(video.id, !lidoAtual(video.id, tr)); });
    // Clique do mouse não tira o foco da leitura nem apaga a seleção de texto
    // (o padrão do navegador faria as duas coisas). Pelo teclado, o foco é do
    // botão e continua nele.
    alternar.addEventListener('mousedown', evento => evento.preventDefault());
    const linhaTitulo = document.createElement('div');
    linhaTitulo.className = 'titulo-linha';
    const botaoContexto = document.createElement('button');
    botaoContexto.type = 'button';
    botaoContexto.className = 'botao-contexto';
    botaoContexto.textContent = '⋯';
    botaoContexto.title = `Ações de ${video.titulo}`;
    botaoContexto.setAttribute('aria-label', `Ações de ${video.titulo}`);
    botaoContexto.setAttribute('aria-haspopup', 'menu');
    botaoContexto.setAttribute('aria-expanded', 'false');
    const abrirContexto = (evento) => {
      evento.preventDefault();
      evento.stopPropagation();
      const caixa = botaoContexto.getBoundingClientRect();
      void abrirMenuContexto(video, {
        origem: botaoContexto,
        colecaoId: $('#filtro-colecao').value,
        x: Number.isFinite(evento.clientX) && evento.type === 'contextmenu' ? evento.clientX : caixa.left,
        y: Number.isFinite(evento.clientY) && evento.type === 'contextmenu' ? evento.clientY : caixa.bottom + 4,
      });
    };
    botaoContexto.addEventListener('click', abrirContexto);
    botaoContexto.addEventListener('keydown', evento => {
      if ((evento.shiftKey && evento.key === 'F10') || evento.key === 'ContextMenu') abrirContexto(evento);
    });
    tr.addEventListener('contextmenu', evento => {
      evento.preventDefault();
      void abrirMenuContexto(video, {
        origem: botaoContexto,
        colecaoId: $('#filtro-colecao').value,
        x: evento.clientX,
        y: evento.clientY,
      });
    });
    linhaTitulo.append(alternar, nome, botaoContexto);
    blocoTexto.append(linhaTitulo);

    // A sub-linha não repete o que já tem coluna própria (canal, duração,
    // data adicionado). Mostra o que só existe aqui: o vínculo com coleções.
    const sub = document.createElement('div');
    sub.className = 'video-sub';
    const data = dataCurta(video.criadoEm);
    const partes = [];
    const nColecoes = (video.colecaoIds ?? []).length;
    if (nColecoes) partes.push(`${nColecoes} ${nColecoes === 1 ? 'coleção' : 'coleções'}`);
    if (video.youtubeId) partes.push(video.youtubeId);
    if (!partes.length && data !== '—') partes.push(`adicionado ${data}`);
    sub.textContent = partes.join(' · ');
    /*
     * Vídeo sem transcrição (SPEC f6, item 4): o estado `parcial` sozinho não
     * diz por quê. O motivo vem do motor (`transcricao.motivo`) e aparece em
     * texto, na sub-linha — a célula "Estado" continua só com o selo.
     */
    const semTranscricao = video.transcricao && video.transcricao.estado !== 'pronta' ? video.transcricao : null;
    if (semTranscricao?.motivo) {
      const razao = document.createElement('span');
      razao.className = 'video-motivo';
      razao.textContent = `Sem transcrição — ${semTranscricao.motivo}`;
      razao.title = semTranscricao.motivo;
      sub.append(razao);
    }
    if (sub.childNodes.length) blocoTexto.append(sub);

    if (cartao) {
      // O cartão mostra a linha secundária sem duplicar as demais colunas da
      // tabela. Os valores continuam vindo do próprio objeto do vídeo.
      const metadados = document.createElement('div');
      metadados.className = 'cartao-metadados';
      const canal = document.createElement('span');
      canal.className = 'cartao-canal';
      canal.textContent = video.canalNome ?? '—';
      const situacao = selo(ESTADO_VISUAL_SITUACAO[video.situacaoResumoId] ?? 'sem', video.situacaoResumo ?? 'Sem resumo');
      situacao.classList.add('cartao-situacao');
      metadados.append(canal, situacao);
      blocoTexto.append(metadados);
    }

    celula.append(miniatura(video), blocoTexto);
    tdVideo.append(celula);

    // 3. canal
    const tdCanal = textoTd(video.canalNome ?? '—');
    tdCanal.dataset.coluna = 'canal';
    tdCanal.classList.add('celula-canal');

    // 4. duração
    const tdDuracao = textoTd(duracao(video.duracaoSegundos));
    tdDuracao.dataset.coluna = 'duracao';
    tdDuracao.classList.add('celula-duracao');

    // 5. adicionado
    const tdAdicionado = textoTd(data);
    tdAdicionado.dataset.coluna = 'adicionado';
    tdAdicionado.classList.add('celula-data');

    // 6. estado do vídeo
    const tdEstado = criarCelula();
    tdEstado.dataset.coluna = 'estado';
    const seloEstado = selo(video.estado);
    if (semTranscricao?.motivo) seloEstado.title = semTranscricao.motivo;
    tdEstado.append(seloEstado);

    // 7. resumo (recorte; a leitura real está na coluna vídeo e no painel)
    const tdResumo = criarCelula();
    tdResumo.dataset.coluna = 'resumo';
    tdResumo.className = 'celula-resumo';
    tdResumo.append(resumoNaLinha(video));

    // 7b. "Resumo em" (SPEC f8, fatia 2): quando o resumo exibido na grade
    //     ficou pronto; `—` quando não há resumo pronto.
    const tdResumoEm = textoTd(dataHora(video.resumoEm));
    tdResumoEm.dataset.coluna = 'resumo-em';
    tdResumoEm.classList.add('celula-data');

    // 8. estado do resumo — ÚLTIMA coluna (contrato do E2E: td:last-child === 'Pronto')
    const tdResumoEstado = criarCelula();
    tdResumoEstado.dataset.coluna = 'resumo-estado';
    // O texto é o que o motor decidiu (`situacaoResumo`): a grade não
    // classifica por conta própria. A cor é apresentação, pelo id da situação.
    const seloSituacao = selo(ESTADO_VISUAL_SITUACAO[video.situacaoResumoId] ?? 'sem', video.situacaoResumo ?? '—');
    if (!video.situacaoResumo) {
      seloSituacao.title = 'O motor em execução não informa a situação do resumo. Reinicie o aplicativo.';
    }
    tdResumoEstado.append(seloSituacao);

    // A ordem das células é a ordem das colunas; a de seleção é fixa à esquerda.
    const celulas = { titulo: tdVideo, canal: tdCanal, duracao: tdDuracao, adicionado: tdAdicionado,
      estado: tdEstado, resumo: tdResumo, 'resumo-em': tdResumoEm, 'resumo-estado': tdResumoEstado };
    tr.append(tdSelecao, ...ordemColunas.map(nome => celulas[nome]));

    if (selecionados.has(video.id)) tr.classList.add('selecionada');
    return tr;
  }

  /**
   * Linha PROVISÓRIA de uma importação em andamento.
   *
   * Existe porque o pedido é explícito: ao aceitar a importação, a janela
   * fecha, o usuário continua na Biblioteca e a linha aparece ali, com
   * indicador de processamento — sem esperar o backend criar o vídeo.
   *
   * O que ela NÃO faz:
   *  - não é selecionável (não há id de vídeo ainda);
   *  - não abre painel nem link (não há conteúdo);
   *  - não entra em `itens`, `total` nem em nenhuma requisição.
   *
   * A miniatura/título reais chegam quando o motor tiver metadados: nesse
   * ponto o trabalho traz `videoId` e `titulo`, e `atualizarProvisoria`
   * reescreve só o que mudou.
   */
  function linhaProvisoria(p) {
    const cartao = modo === 'grade';
    const tr = document.createElement(cartao ? 'article' : 'tr');
    tr.className = 'linha-provisoria';
    if (cartao) {
      tr.classList.add('cartao-video');
      tr.setAttribute('role', 'listitem');
    }
    tr.dataset.provisorio = p.chave;
    if (p.videoId) tr.dataset.id = p.videoId;
    tr.dataset.estado = p.estado;

    // 1. seleção: vazia de propósito. O `aria-label` mantém a coluna alinhada
    //    para leitor de tela sem prometer um controle que não existe ainda.
    const tdSelecao = criarCelula();
    tdSelecao.className = 'col-selecao';
    tdSelecao.setAttribute('aria-hidden', 'true');

    // 2. vídeo: miniatura provisória + título + situação
    const tdVideo = criarCelula();
    tdVideo.dataset.coluna = 'titulo';
    const celula = document.createElement('div');
    celula.className = 'celula-video';

    const caixaMini = document.createElement('div');
    caixaMini.className = 'miniatura miniatura-provisoria';
    if (p.miniaturaUrl) {
      const img = document.createElement('img');
      img.className = 'miniatura-imagem';
      img.alt = '';
      img.loading = 'lazy';
      img.src = p.miniaturaUrl;
      caixaMini.append(img);
    } else {
      const vazia = document.createElement('div');
      vazia.className = 'miniatura-vazia-provisoria';
      vazia.setAttribute('aria-hidden', 'true');
      caixaMini.append(vazia);
    }
    const progresso = document.createElement('div');
    progresso.className = 'miniatura-progresso';
    progresso.setAttribute('role', 'presentation');
    caixaMini.append(progresso);

    const blocoTexto = document.createElement('div');
    blocoTexto.className = 'celula-video-texto';

    const nome = document.createElement('span');
    nome.className = 'titulo-video titulo-provisorio';
    nome.textContent = p.titulo ?? 'Importando vídeo…';
    if (p.titulo) nome.title = p.titulo;

    const sub = document.createElement('div');
    sub.className = 'video-sub';
    sub.append(indicadorProcessamento(p));

    blocoTexto.append(nome, sub);
    if (cartao) {
      const metadados = document.createElement('div');
      metadados.className = 'cartao-metadados';
      const canal = document.createElement('span');
      canal.className = 'cartao-canal';
      canal.textContent = p.canalNome ?? '—';
      const situacao = selo(p.estado === 'falhou' ? 'erro' : 'processando',
        p.estado === 'falhou' ? 'Falhou' : p.estado === 'na-fila' ? 'Na fila' : 'Importando');
      situacao.classList.add('cartao-situacao');
      metadados.append(canal, situacao);
      blocoTexto.append(metadados);
    }
    celula.append(caixaMini, blocoTexto);
    tdVideo.append(celula);

    // 3–6. colunas vazias, na ordem do cabeçalho: canal, duração, adicionado,
    //      estado. Valores provisórios em texto, nunca "—" sozinho.
    const tdCanal = textoTd(p.canalNome ?? '—');
    tdCanal.dataset.coluna = 'canal';
    tdCanal.classList.add('celula-canal');
    const tdDuracao = textoTd(Number.isFinite(p.duracaoSegundos) ? duracao(p.duracaoSegundos) : '—');
    tdDuracao.dataset.coluna = 'duracao';
    tdDuracao.classList.add('celula-duracao');
    const tdAdicionado = textoTd(p.criadoEm ? dataCurta(p.criadoEm) : 'agora');
    tdAdicionado.dataset.coluna = 'adicionado';
    tdAdicionado.classList.add('celula-data');
    const tdEstado = criarCelula();
    tdEstado.dataset.coluna = 'estado';
    tdEstado.append(selo(p.estado === 'falhou' ? 'erro' : p.estado === 'na-fila' ? 'novo' : 'importando',
      p.estado === 'falhou' ? 'Falhou' : p.estado === 'na-fila' ? 'Na fila' : 'Importando'));
    tr.append(tdCanal, tdDuracao, tdAdicionado, tdEstado);

    // 7–8. resumo e transcrição: ainda não existem. A célula diz o motivo em
    //      texto, para a linha não parecer "carregando para sempre".
    const tdResumo = criarCelula();
    tdResumo.dataset.coluna = 'resumo';
    tdResumo.className = 'celula-resumo';
    const semResumo = document.createElement('p');
    semResumo.className = 'resumo-vazio';
    semResumo.textContent = p.estado === 'falhou'
      ? p.erro ?? 'A importação falhou. Veja os detalhes em Importações.'
      : 'O resumo será gerado depois da transcrição.';
    tdResumo.append(semResumo);
    const tdResumoEm = textoTd('—', 'celula-data');
    tdResumoEm.dataset.coluna = 'resumo-em';
    const tdResumoEstado = criarCelula();
    tdResumoEstado.dataset.coluna = 'resumo-estado';
    tdResumoEstado.append(selo('sem', p.estado === 'falhou' ? 'Sem resumo' : 'Aguardando'));
    const celulas = { titulo: tdVideo, canal: tdCanal, duracao: tdDuracao, adicionado: tdAdicionado,
      estado: tdEstado, resumo: tdResumo, 'resumo-em': tdResumoEm, 'resumo-estado': tdResumoEstado };
    tr.append(tdSelecao, ...ordemColunas.map(nome => celulas[nome]));

    if (p.estado === 'falhou') tr.classList.add('provisoria-falhou');
    return tr;
  }

  /** Indicador de processamento — barra animada ou spinner + texto. */
  function indicadorProcessamento(p) {
    const caixa = document.createElement('span');
    caixa.className = 'indicador-processamento';
    caixa.setAttribute('role', 'status');
    const texto = document.createElement('span');
    if (p.estado === 'falhou') {
      caixa.dataset.tipo = 'erro';
      texto.textContent = 'Importação falhou';
    } else if (p.estado === 'na-fila') {
      caixa.dataset.tipo = 'fila';
      texto.textContent = 'Na fila de importação';
    } else {
      caixa.dataset.tipo = 'executando';
      texto.textContent = p.fase ? `Importando · ${p.fase}` : 'Importando…';
    }
    caixa.append(texto);
    // Percentual só quando o motor informa; aqui a barra é indeterminada.
    if (typeof p.progresso === 'number' && Number.isFinite(p.progresso)) {
      const barra = document.createElement('span');
      barra.className = 'barra-provisoria';
      barra.setAttribute('role', 'progressbar');
      barra.setAttribute('aria-valuenow', String(Math.round(p.progresso * 100)));
      barra.setAttribute('aria-valuemin', '0');
      barra.setAttribute('aria-valuemax', '100');
      const preenchimento = document.createElement('span');
      preenchimento.style.width = `${Math.round(p.progresso * 100)}%`;
      barra.append(preenchimento);
      caixa.append(barra);
    }
    return caixa;
  }

  /**
   * Destaque temporário da linha localizada. Puro efeito visual: não muda
   * seleção, filtro nem dados; some sozinho via CSS (`animation`).
   *
   * O destaque é lembrado por id, não pelo nó: se a linha for recriada nos
   * 2,6 s seguintes (outro vídeo entrou, a janela foi redesenhada), a nova
   * linha nasce destacada e o tempo não recomeça.
   */
  const destaques = new Map(); // id do vídeo -> temporizador
  function destaqueTemporario(id) {
    clearTimeout(destaques.get(id));
    destaques.set(id, setTimeout(() => {
      destaques.delete(id);
      const atual = corpo.querySelector(`[data-id="${CSS.escape(id)}"]`);
      if (atual) delete atual.dataset.destaque;
    }, 2600));
    const tr = corpo.querySelector(`[data-id="${CSS.escape(id)}"]`);
    if (tr) tr.dataset.destaque = 'true';
  }

  function textoTd(texto, classe) {
    const td = criarCelula();
    td.textContent = texto;
    if (classe) td.className = classe;
    return td;
  }

  function espaco(px) {
    const tr = document.createElement('tr');
    tr.dataset.espacador = '';
    tr.setAttribute('aria-hidden', 'true');
    const td = document.createElement('td');
    // Durante a criação inicial, as preferências ainda não foram lidas.
    // aplicarColunas sincroniza depois os dois espaçadores com a grade real.
    td.colSpan = 8;
    td.style.height = `${px}px`;
    tr.style.height = `${px}px`;
    td.style.padding = '0';
    td.style.border = '0';
    tr.append(td);
    return tr;
  }

  // ------------------------------------------------------------- renderização

  /**
   * Lista efetivamente desenhada: provisórias na frente, depois a página da
   * API. A deduplicação é por `id` de vídeo — quando a API já devolve o vídeo
   * que a provisória representava, a provisória sai (é a reconciliação).
   */
  function itensVisiveis() {
    if (!provisorias.length) return itens;
    const jaNaApi = new Set(itens.map((v) => v.id));
    const restantes = provisorias
      .filter((p) => !(p.videoId && jaNaApi.has(p.videoId)))
      // `id` é a identidade de VÍDEO (usada em seleção/link, que a provisória
      // não tem). A identidade de LINHA é `chaveLinha` — se as duas fossem o
      // mesmo campo, a troca de `videoId` durante o acompanhamento mudaria a
      // posição da linha no cache da virtualização.
      .map((p) => ({ ...p, id: p.videoId ?? p.chave, chaveLinha: p.chave, provisorio: true }));
    return [...restantes, ...itens];
  }

  /**
   * Grade usa todos os itens já carregados, sem `intervalo()` e sem espaçadores
   * de altura fixa. Os nós são reaproveitados quando o objeto não mudou; a
   * seleção, a leitura e o menu continuam nos mesmos controles da tabela.
   */
  function renderizarGrade() {
    posicaoPendente = null;
    corpo = corpoGrade;
    const visivel = itensVisiveis();
    const proximas = new Map();
    const nodes = [];

    visivel.forEach((video, indice) => {
      const chaveLinha = video.chaveLinha ?? video.id;
      const anterior = linhasAtuais.get(chaveLinha);
      const reutilizavel = anterior?.video === video
        && anterior.modo === 'grade'
        && anterior.versaoPrevias === versaoPrevias;
      const elemento = reutilizavel ? anterior.elemento
        : video.provisorio ? linhaProvisoria(video) : linha(video, indice);
      elemento.classList.add('cartao-video');
      elemento.dataset.indice = String(indice);
      elemento.setAttribute('aria-posinset', String(indice + 1));
      elemento.setAttribute('aria-setsize', String(visivel.length));
      proximas.set(chaveLinha, {
        video, indice, elemento, versaoPrevias, modo: 'grade',
      });
      nodes.push(elemento);
    });

    const manter = new Set(nodes);
    for (const filho of [...corpo.children]) if (!manter.has(filho)) filho.remove();
    nodes.forEach((node, i) => {
      if (corpo.children[i] !== node) corpo.insertBefore(node, corpo.children[i] ?? null);
    });

    linhasAtuais = proximas;
    viewport.dataset.total = String(total);
    viewport.dataset.carregados = String(itens.length);
    viewport.dataset.renderizadas = String(visivel.length);
    viewport.dataset.modo = modo;
    atualizarSelecao();
  }

  function renderizar() {
    quadro = null;
    corpo = modo === 'grade' ? corpoGrade : corpoTabela;
    if (modo === 'grade') {
      renderizarGrade();
      return;
    }
    const altura = alturaLinha();
    const posicao = ancoraAltura ?? posicaoPendente ?? viewport.scrollTop;
    posicaoPendente = null;
    const { inicio, fim } = intervalo(posicao);
    const visivel = itensVisiveis();
    const exibidos = visivel.slice(inicio, fim);

    const cabecalho = tabela.tHead?.offsetHeight ?? 38;
    const primeiroVisivel = Math.floor(posicao / altura);
    const ultimoVisivel = Math.ceil((posicao + viewport.clientHeight - cabecalho) / altura);

    const proximas = new Map();
    const nodes = [];
    const visiveis = [];


    if (inicio > 0) {
      espacoSuperior.style.height = `${inicio * altura}px`;
      espacoSuperior.firstElementChild.style.height = `${inicio * altura}px`;
      nodes.push(espacoSuperior);
    }

    exibidos.forEach((video, i) => {
      const indice = inicio + i;
      // Chave de linha: `chaveLinha` para provisória, `id` para vídeo real.
      const chaveLinha = video.chaveLinha ?? video.id;
      const anterior = linhasAtuais.get(chaveLinha);
      const reutilizavel = anterior?.video === video
        && anterior.altura === altura
        && anterior.versaoPrevias === versaoPrevias;
      // `provisorio` vem marcado em `itensVisiveis`; a linha não tem id de
      // vídeo e por isso não passa por seleção, painel ou link.
      const elemento = reutilizavel ? anterior.elemento
        : video.provisorio ? linhaProvisoria(video) : linha(video, indice);
      if (reutilizavel && anterior.indice !== indice) {
        // Vídeo novo entrou acima: a linha desceu uma posição e o nó continua
        // o mesmo (rolagem da célula, foco e destaque preservados).
        elemento.dataset.indice = String(indice);
        elemento.setAttribute('aria-rowindex', String(indice + 2));
      }
      proximas.set(chaveLinha, { video, indice, elemento, altura, versaoPrevias });
      nodes.push(elemento);
      if (indice >= primeiroVisivel && indice < ultimoVisivel) visiveis.push(elemento);
    });

    const restante = total - inicio - exibidos.length;
    if (restante > 0) {
      espacoInferior.style.height = `${restante * altura}px`;
      espacoInferior.firstElementChild.style.height = `${restante * altura}px`;
      nodes.push(espacoInferior);
    }

    const manter = new Set(nodes);
    for (const filho of [...corpo.children]) if (!manter.has(filho)) filho.remove();
    nodes.forEach((node, i) => {
      if (corpo.children[i] !== node) corpo.insertBefore(node, corpo.children[i] ?? null);
    });

    /*
     * Por que NÃO "corrigimos" o scroll aqui: o espaçador superior é desenhado
     * a partir de `inicio`, que já é derivado da posição de scroll do evento.
     * Enquanto a diferença `inicio*altura - posicao` não passar de `altura`,
     * o primeiro item continua visível e nada salta. Reposicionar o scroll
     * dentro do render criaria um laço: cada quadro reagendaria o anterior e a
     * lista nunca alcançaria a posição pedida pelo usuário (foi medido: um
     * salto para o índice 3.000 parava no 2.156).
     */

    linhasAtuais = proximas;
    tabela.setAttribute('aria-rowcount', String(total + 1));
    viewport.dataset.total = String(total);
    viewport.dataset.carregados = String(itens.length);
    viewport.dataset.renderizadas = String(exibidos.length);
    viewport.dataset.modo = modo;
    atualizarSelecao();

    if (!paginacaoAutomaticaSuspensa && fim >= visivel.length && itens.length < total && cursor && !carregando && !falhaPagina) {
      void carregarMais(fim + PAGINA);
    }

    // Aplica a posição guardada das células recriadas e decide quais entram
    // na ordem de tabulação. Depois busca o resumo das linhas novas da janela.
    restaurarRolagens(corpo);
    medirCortes();
    carregarResumosDaJanela();
    // Layout da miniatura depende da altura E da largura REAL da coluna:
    // medir no próximo quadro, quando o navegador já aplicou as larguras.
    agendarLayoutMiniaturas();
  }

  /**
   * Aplica a rolagem guardada às regiões recém-criadas (ainda sem posição).
   * A chave é vídeo + versão: a mesma versão volta onde estava; outra versão
   * começa no topo; um nó de outro vídeo nunca herda a rolagem alheia.
   */
  function restaurarRolagens(raiz) {
    for (const regiao of raiz.querySelectorAll('.resumo-rolagem[data-pendente]')) {
      regiao.scrollTop = posicoes.get(regiao.dataset.chave) ?? 0;
      delete regiao.dataset.pendente;
    }
  }

  /**
   * Confere, no DOM, o que cada célula de resumo tem a oferecer.
   *
   * Prévia com corte (Compacto): a decisão não depende de `scrollHeight` em
   * elemento com `line-clamp`. Medimos a altura REAL do texto removendo o
   * clamp por um instante; a leitura força o layout, então não há flash.
   *
   * Região de rolagem (Ampliado): só entra na ordem de tabulação — e só ganha
   * papel de região — quando há conteúdo para rolar.
   */
  function medirCortes(raiz = corpo) {
    // A raiz pode ser a própria célula (conteúdo trocado fora de um desenho).
    const celulas = raiz.matches?.('.celula-resumo')
      ? [raiz, ...raiz.querySelectorAll('.celula-resumo')]
      : raiz.querySelectorAll('.celula-resumo');
    for (const bloco of celulas) {
      const paragrafo = bloco.querySelector('.resumo-linha');
      const botao = bloco.querySelector('.ver-mais');
      if (!paragrafo) continue;
      if (paragrafo.classList.contains('resumo-rolagem')) {
        const rolavel = paragrafo.scrollHeight - paragrafo.clientHeight > 2;
        if (rolavel) {
          paragrafo.tabIndex = 0;
          paragrafo.setAttribute('role', 'region');
        } else {
          paragrafo.removeAttribute('tabindex');
          paragrafo.removeAttribute('role');
        }
        if (botao) botao.hidden = !rolavel;
        continue;
      }
      if (!botao) continue;
      const alturaComClamp = paragrafo.clientHeight;
      const clampAnterior = paragrafo.style.webkitLineClamp;
      paragrafo.style.webkitLineClamp = 'unset';
      const alturaReal = paragrafo.clientHeight;
      paragrafo.style.webkitLineClamp = clampAnterior;
      // 2px de folga para arredondamento de linha.
      botao.hidden = alturaReal - alturaComClamp <= 2;
    }
  }

  /** Troca, na linha desenhada, o conteúdo da célula de resumo pelo do cache. */
  function aplicarResumoNaLinha(id) {
    const tr = corpo.querySelector(`[data-id="${CSS.escape(id)}"]`);
    const video = itens.find(v => v.id === id);
    const td = tr?.querySelector('[data-coluna="resumo"].celula-resumo');
    if (!td || !video) return;
    // O evento de rolagem da região que sai pode não ter sido entregue ainda:
    // a posição é guardada aqui, antes de o nó ser descartado.
    const anterior = td.querySelector('.resumo-rolagem');
    if (anterior?.dataset.chave) posicoes.set(anterior.dataset.chave, anterior.scrollTop);
    td.replaceChildren(resumoNaLinha(video));
    restaurarRolagens(td);
    medirCortes(td);
  }

  /**
   * Marca o resumo em cache dos vídeos como obsoleto (nova versão, fixação,
   * remoção) e volta a ler só as linhas da janela.
   *
   * O texto anterior continua na tela até a nova leitura chegar: um aviso de
   * trabalho concluído que não muda a versão não faz a célula piscar, e a
   * rolagem só volta ao topo quando a versão realmente muda. Respostas que
   * já estavam em curso são descartadas pelo token do vídeo.
   */
  function invalidarResumos(ids) {
    for (const id of ids) {
      const atual = resumos.get(id);
      if (atual) atual.obsoleto = true;
      pedidos.set(id, (pedidos.get(id) ?? 0) + 1);
    }
    carregarResumosDaJanela();
  }

  /**
   * Agenda o desenho da janela virtual.
   *
   * Sem argumento, congela a posição no instante do agendamento; o quadro
   * seguinte pode rodar depois de vários eventos de scroll e desenharia a
   * janela errada. Com `posicao` (rolagem), a posição mais recente vale mesmo
   * quando já há um quadro agendado: sem isso, o quadro pendente desenharia a
   * janela de antes da rolagem e nada mais a corrigiria — a rolagem já
   * terminou e a lista ficaria em branco até o próximo evento.
   */
  function agendar(posicao) {
    if (quadro === null) {
      posicaoPendente = ancoraAltura ?? (viewport.offsetParent === null ? posicaoSalva : viewport.scrollTop);
      quadro = requestAnimationFrame(renderizar);
    } else if (posicao !== undefined) {
      posicaoPendente = posicao;
    }
  }

  // ------------------------------------------------------------- carregamento

  function sentinelProximo() {
    if (viewport.offsetParent === null) return false;
    const area = viewport.getBoundingClientRect();
    const sentinel = $('#sentinela-biblioteca').getBoundingClientRect();
    const margem = 600; // mesmo rootMargin do IntersectionObserver
    return sentinel.top <= area.bottom + margem && sentinel.bottom >= area.top - margem;
  }

  function carregarMaisGradeSeNecessario() {
    if (modo !== 'grade' || !paginacaoGradePorRolagem || suspenderPaginacaoGrade
      || carregando || !cursor || falhaPagina || !sentinelProximo()) return;
    void carregarMais(itens.length + PAGINA);
  }

  async function carregarMais(alvo) {
    if (carregando || !cursor || falhaPagina) return;
    carregando = true;
    const atual = geracao;
    try {
      while (cursor && itens.length < alvo && atual === geracao) {
        const p = new URLSearchParams(parametrosAtuais);
        p.set('cursor', cursor);
        const resposta = await api(`/api/biblioteca?${p}`, { signal: controle.signal });
        if (atual !== geracao) return;
        itens.push(...resposta.itens);
        cursor = resposta.proximoCursor;
        total = resposta.total;
      }
      if (atual === geracao) selecao.definirConsulta(parametrosAtuais, itens.map(v => v.id), total);
      $('#carregamento-biblioteca').textContent = cursor
        ? `${itens.length} de ${total} vídeos carregados`
        : `${total} vídeos carregados`;
    } catch (erro) {
      if (erro.name !== 'AbortError' && atual === geracao) {
        falhaPagina = true;
        $('#resultado-biblioteca').textContent = erro.message;
      }
    } finally {
      if (atual === geracao) {
        carregando = false;
        agendar();
      }
    }
  }

  /**
   * Resumos são leitura própria (rota /resumo). O contrato de lista não
   * devolve texto de resumo, então cada linha da janela virtual que tem
   * resumo (`temResumo`) e ainda não está em cache faz uma requisição à rota
   * integral — uma por vídeo, em paralelo, sem esperar as anteriores: um
   * pedido lento não segura os das outras linhas. Linha fora da janela não é
   * buscada; a função é chamada a cada desenho da janela.
   *
   * Resposta atrasada não sobrescreve a linha atual: cada pedido carrega a
   * geração da lista e o token do vídeo; se algum dos dois mudou (nova
   * consulta, fixação, geração concluída), a resposta é descartada.
   */
  function carregarResumosDaJanela() {
    const { inicio, fim } = intervalo();
    const geracaoAtual = geracaoResumos;
    for (const video of itensVisiveis().slice(inicio, fim)) {
      const atual = resumos.get(video.id);
      if (video.provisorio || !video.temResumo || (atual && !atual.obsoleto)) continue;
      const token = pedidos.get(video.id) ?? 0;
      const chave = `${geracaoAtual}:${token}`;
      // Já há um pedido válido em curso para este vídeo nesta geração.
      if (emVoo.get(video.id) === chave) continue;
      emVoo.set(video.id, chave);
      const aindaVale = () => geracaoAtual === geracaoResumos && (pedidos.get(video.id) ?? 0) === token;
      void (async () => {
        let entrada = null;
        try {
          const resumo = await api(`/api/biblioteca/${encodeURIComponent(video.id)}/resumo`);
          if (!aindaVale()) return;
          entrada = {
            versaoId: resumo?.versaoId ?? null,
            estilo: resumo?.estilo ?? null,
            texto: resumo?.texto ?? '',
            estado: resumo?.estado ?? 'pendente',
            erro: resumo?.erro ?? null,
            fixada: resumo?.fixada === true,
          };
        } catch (erro) {
          if (!aindaVale()) return;
          entrada = { falha: erro.message };
        } finally {
          // Libera o pedido em curso (ou o que ficou no lugar dele); a
          // resposta descartada não escreve no cache.
          if (emVoo.get(video.id) === chave) emVoo.delete(video.id);
        }
        resumos.set(video.id, entrada);
        aplicarResumoNaLinha(video.id);
      })();
    }
  }

  /**
   * Âncora de leitura: o primeiro item visível e a distância dele ao topo da
   * área de leitura.
   *
   * Por que existe: com a ordem padrão (mais recentes primeiro), um vídeo que
   * acabou de entrar empurra a lista para baixo. Guardar só o `scrollTop` em
   * pixels faria a leitura "pular" para outro item a cada entrada. A recarga
   * que NÃO é de filtro recoloca o mesmo item no mesmo lugar.
   */
  function capturarAncora() {
    // A âncora aritmética pertence às linhas de altura fixa. No grid cada
    // cartão tem altura própria; a rolagem natural do contêiner é preservada.
    if (modo === 'grade') return null;
    const area = viewport.getBoundingClientRect();
    if (!area.height) return null;
    const topo = area.top + (tabela.tHead?.offsetHeight ?? 38);
    for (const linha of corpo.querySelectorAll('[data-id], [data-provisorio]')) {
      const r = linha.getBoundingClientRect();
      if (r.bottom > topo + 1) {
        return { chave: linha.dataset.id ?? linha.dataset.provisorio, deslocamento: r.top - topo };
      }
    }
    return null;
  }

  /** Posição que mantém a âncora no mesmo lugar; `null` se ela saiu da lista. */
  function posicaoDaAncora(ancora) {
    if (!ancora || modo === 'grade') return null;
    const indice = itensVisiveis().findIndex((v) => (v.chaveLinha ?? v.id) === ancora.chave);
    if (indice < 0) return null;
    return Math.max(0, indice * alturaLinha() - ancora.deslocamento);
  }

  /* ------------------------------------- atualização por linha (SPEC f8) */

  /**
   * Sequência das inserções. Duas chamadas ao mesmo tempo (um lote e um vídeo
   * avulso) aplicariam posições calculadas sobre listas diferentes; em fila,
   * cada resposta é aplicada sobre a lista que a anterior deixou.
   */
  let filaInsercao = Promise.resolve();
  let timerOpcoes = null;

  /**
   * Vídeos que acabaram de entrar (ou de mudar): a linha vai para o lugar que
   * a ordenação manda, SEM recarregar a lista.
   *
   * A posição é do motor (`/api/biblioteca/posicao`), com os MESMOS filtros e
   * ordenação da lista — a interface não reimplementa a regra de ordem.
   * Devolve o que aconteceu com cada vídeo para quem chama decidir os avisos.
   */
  function inserirVideos(ids) {
    const unicos = [...new Set((ids ?? []).filter(Boolean))];
    const vez = filaInsercao.then(() => aplicarEntradas(unicos));
    filaInsercao = vez.catch(() => {});
    return vez;
  }

  async function aplicarEntradas(ids) {
    const resultado = { novos: [], inseridos: [], atualizados: [], escondidos: [], foraDaTela: [], recarregou: false };
    if (!ids.length) return resultado;
    /*
     * Ordenar por um campo que o resumo muda ("Conteúdo do resumo", "Situação
     * do resumo"): a linha pode ter de trocar de lugar e o motor não calcula
     * posição para essas ordenações. Recarrega, ancorado.
     */
    if (ordenacao === 'resumo' || ordenacao === 'resumo_estado') {
      await carregar();
      resultado.recarregou = true;
      return resultado;
    }
    const geracaoAtual = geracao;
    const p = consulta();
    p.set('videoIds', ids.join(','));
    let resposta;
    try {
      resposta = await api(`/api/biblioteca/posicao?${p}`);
    } catch {
      // Sem a posição do motor não se inventa lugar: recarrega a lista.
      await carregar();
      resultado.recarregou = true;
      return resultado;
    }
    if (geracaoAtual !== geracao) {
      // A consulta mudou no meio do caminho (filtro, busca, ordenação): a
      // recarga que houve pode ter sido pedida antes de o vídeo existir.
      await carregar();
      resultado.recarregou = true;
      return resultado;
    }

    const altura = alturaLinha();
    const naTela = viewport.offsetParent !== null;
    /*
     * Âncora: a primeira linha visível, em coordenadas de `itens` (as
     * provisórias ficam antes de todas, então o índice pode ser negativo).
     * Linha inserida ACIMA da âncora empurraria a leitura uma linha para
     * baixo; para a lista não pular, o scrollTop compensa exatamente a altura
     * da linha. Linha inserida na área visível ou abaixo dela não mexe em
     * nada: as de baixo descem, como numa lista comum.
     */
    const ancora = naTela ? capturarAncora() : null;
    const indiceVisivel = ancora ? itensVisiveis().findIndex((v) => (v.chaveLinha ?? v.id) === ancora.chave) : -1;
    const provisoriasNaFrente = itensVisiveis().length - itens.length;
    let indiceAncora = indiceVisivel < 0 ? -1 : indiceVisivel - provisoriasNaFrente;
    let acima = 0;
    let semLinha = false;
    const posicoes = new Map();

    const entradas = [...resposta.itens].sort((a, b) => (a.posicao ?? Number.MAX_SAFE_INTEGER) - (b.posicao ?? Number.MAX_SAFE_INTEGER));
    for (const { video, posicao } of entradas) {
      if (!video) continue;
      if (posicao === null) {
        resultado.escondidos.push({ videoId: video.id, titulo: video.titulo });
        continue;
      }
      posicoes.set(video.id, posicao);
      const anterior = itens.findIndex((v) => v.id === video.id);
      if (anterior < 0) resultado.novos.push(video);
      if (anterior >= 0 && anterior === posicao) {
        // Mesmo lugar: só o conteúdo muda (título, transcrição, situação).
        itens[anterior] = video;
        linhasAtuais.delete(video.id);
        resultado.atualizados.push(video);
        continue;
      }
      if (anterior >= 0) {
        // Mudou de lugar: sai de onde estava e entra na posição nova.
        itens.splice(anterior, 1);
        if (indiceAncora >= 0) {
          if (anterior < indiceAncora) { indiceAncora--; acima--; }
          else if (anterior === indiceAncora) indiceAncora = -1;
        }
      }
      if (posicao > itens.length) {
        // Além da página carregada: não há linha para desenhar. Se o vídeo já
        // estava carregado, a lista ficou com um buraco e precisa recarregar.
        if (anterior >= 0) semLinha = true;
        continue;
      }
      itens.splice(posicao, 0, video);
      linhasAtuais.delete(video.id);
      if (indiceAncora >= 0 && posicao < indiceAncora) { indiceAncora++; acima++; }
      (anterior >= 0 ? resultado.atualizados : resultado.inseridos).push(video);
    }
    if (semLinha) {
      await carregar();
      resultado.recarregou = true;
      return resultado;
    }

    total = resposta.total;
    $('#contador').textContent = `${total} ${total === 1 ? 'vídeo' : 'vídeos'}`;
    if (total > 0) {
      atualizarContagem();
    }
    $('#carregamento-biblioteca').textContent = cursor
      ? `${itens.length} de ${total} vídeos carregados`
      : `${total} vídeos carregados`;
    selecao.definirConsulta(parametrosAtuais, itens.map((v) => v.id), total);
    if (modo !== 'grade' && acima && naTela) {
      viewport.scrollTop = Math.max(0, viewport.scrollTop + acima * altura);
      posicaoSalva = viewport.scrollTop;
    }
    renderizar();

    // O que entrou na área visível ganha destaque; o resto vira aviso.
    for (const video of resultado.novos) {
      if (estaNaTela(video.id)) destaqueTemporario(video.id);
      else resultado.foraDaTela.push({ id: video.id, titulo: video.titulo, posicao: posicoes.get(video.id) });
    }
    if (resultado.novos.length) agendarOpcoes();
    return resultado;
  }

  /** Posição do vídeo na lista carregada, ou -1 quando ele não está nela. */
  function posicaoNaLista(videoId) {
    return itens.findIndex((v) => v.id === videoId);
  }

  /** A linha do vídeo está desenhada e dentro da área visível agora? */
  function estaNaTela(videoId) {
    if (viewport.offsetParent === null) return false;
    const tr = corpo.querySelector(`[data-id="${CSS.escape(videoId)}"]`);
    if (!tr) return false;
    const area = viewport.getBoundingClientRect();
    const topo = area.top + (modo === 'grade' ? 0 : (tabela.tHead?.offsetHeight ?? 38));
    const r = tr.getBoundingClientRect();
    return r.bottom > topo + 1 && r.top < area.bottom;
  }

  /** Opções de filtro (canais, playlists, coleções): relidas uma vez por rajada. */
  function agendarOpcoes() {
    clearTimeout(timerOpcoes);
    timerOpcoes = setTimeout(() => { timerOpcoes = null; void carregarOpcoes(); }, 1500);
  }

  /**
   * Um resumo terminou: só a linha do vídeo muda (SPEC f8, fatia 1).
   *
   * Com filtro de situação ativo ou ordenação por um campo que o resumo muda,
   * o conjunto da lista muda e a recarga ancorada continua sendo o caminho.
   */
  async function atualizarAposResumo(videoId) {
    if (!videoId) return;
    invalidarResumos([videoId]);
    // Filtro de situação ou de período do resumo: o conjunto da lista muda.
    if (situacoesSelecionadas().length || intervaloResumo() || ordenacao === 'resumo' || ordenacao === 'resumo_estado') {
      await carregar();
      return;
    }
    if (ordenacao === 'resumo_em') {
      // O "Resumo em" do vídeo mudou: a linha troca de lugar pela posição que
      // o motor informa, sem recarregar a lista.
      await inserirVideos([videoId]);
      return;
    }
    if (!itens.some((v) => v.id === videoId)) return; // fora da página carregada
    const geracaoAtual = geracao;
    try {
      const video = await api(`/api/biblioteca/${encodeURIComponent(videoId)}`);
      if (geracaoAtual !== geracao) return;
      const indice = itens.findIndex((v) => v.id === videoId);
      if (indice < 0) return;
      itens[indice] = video;
      linhasAtuais.delete(videoId);
      renderizar();
    } catch {
      // Vídeo removido no meio do caminho: um resumo não muda a lista.
    }
  }

  /*
   * Leitura (SPEC 2026-12-20, grupo 3): quem grava é `leitura.js` — o motor
   * decide e devolve; a grade só aplica. O indicador nunca muda antes da
   * confirmação do motor.
   */
  const leitura = criarLeitura({
    api,
    aplicar: aplicarLido,
    aplicarLote: aplicarLidoEmLote,
    reler: () => relerSilencioso(),
  });

  /** Estado de leitura atual do vídeo — não o do momento em que a linha nasceu. */
  function lidoAtual(videoId, tr) {
    const video = itens.find(v => v.id === videoId);
    return video ? Boolean(video.lidoEm) : tr?.dataset.lido === 'true';
  }

  /** Corrige só o indicador de leitura da linha: `data-lido`, `aria-pressed` e dica. */
  function atualizarIndicadorLido(tr, lido) {
    tr.dataset.lido = String(lido);
    const botao = tr.querySelector('.alternar-lido');
    if (!botao) return;
    botao.setAttribute('aria-pressed', String(lido));
    botao.title = lido ? 'Marcar como não lido' : 'Marcar como lido';
  }

  /** Marca o vídeo como lido ou não lido a partir da linha. */
  const definirLido = (videoId, lido) => leitura.definir(videoId, lido);

  /**
   * Aplica na lista o estado de leitura que o motor gravou (linha ou painel).
   *
   * Sem filtro que tire o vídeo do conjunto, só o indicador da linha muda: o
   * objeto do vídeo é atualizado no lugar e nenhum redesenho é agendado — a
   * linha, a região de rolagem, a miniatura e o botão continuam os mesmos nós.
   * Com o filtro "Leitura" em que o vídeo sai do conjunto, a lista é relida do
   * motor de forma silenciosa.
   */
  async function aplicarLido(videoId, lidoEm) {
    if (aplicarLidoNaLista(videoId, lidoEm)) await relerSilencioso();
  }

  /**
   * Aplica na lista o estado de leitura de um vídeo, sem redesenhar nada.
   * Devolve `true` quando a lista precisa ser relida: o filtro atual tira o
   * vídeo do conjunto, ou o vídeo está fora das páginas carregadas com filtro
   * ativo (o total muda). `posicoes` (id → índice) evita a busca por vídeo
   * quando são milhares de uma vez.
   */
  function aplicarLidoNaLista(videoId, lidoEm, posicoes) {
    const filtro = $('#filtro-leitura').value;
    const indice = posicoes ? (posicoes.get(videoId) ?? -1) : itens.findIndex(v => v.id === videoId);
    if (indice < 0) return Boolean(filtro);
    if (filtro && (filtro === 'lidos') !== (lidoEm !== null)) return true;
    itens[indice].lidoEm = lidoEm;
    assinaturas.delete(itens[indice]);
    const linha = linhasAtuais.get(videoId);
    if (linha) atualizarIndicadorLido(linha.elemento, lidoEm !== null);
    return false;
  }

  /**
   * Lote: aplica todos os vídeos que o motor confirmou e relê a lista UMA
   * vez, se algum deles saiu do conjunto filtrado (SPEC 2026-12-20, §3.4).
   */
  async function aplicarLidoEmLote(definidos) {
    if (!definidos.length) return;
    const posicoes = new Map(itens.map((v, indice) => [v.id, indice]));
    let precisaReler = false;
    for (const { videoId, lidoEm } of definidos) {
      if (aplicarLidoNaLista(videoId, lidoEm, posicoes)) precisaReler = true;
    }
    if (precisaReler) await relerSilencioso();
  }

  /**
   * Leitura em lote da seleção (SPEC 2026-12-20, grupo 4). O estado pedido
   * vale para todos os selecionados — inclusive os que estão fora da área
   * visível e das páginas já carregadas. Durante a operação a seleção fica
   * congelada; depois, ela é preservada inteira, inclusive a dos vídeos que
   * saíram do filtro.
   */
  async function marcarLeituraDaSelecao(lido) {
    const ids = [...selecionados];
    if (ocupado || !ids.length) return;
    const gatilho = $('#abrir-leitura');
    // O menu devolve o foco ao botão antes de agir; se a operação desativar o
    // botão, o foco é devolvido a ele quando ela terminar.
    const devolverFoco = document.activeElement === gatilho;
    ocupado = true;
    atualizarSelecao();
    try {
      await leitura.definirLote(ids, lido);
    } catch (erro) {
      leitura.aviso.mostrar(`Não foi possível marcar a leitura da seleção: ${erro.message}`, { tipo: 'erro' });
    } finally {
      ocupado = false;
      atualizarSelecao();
      if (devolverFoco && !gatilho.disabled) gatilho.focus({ preventScroll: true });
    }
  }

  const esperar = (ms) => new Promise(ok => setTimeout(ok, ms));

  /** Assinatura do conteúdo de um vídeo (chaves em ordem), para comparar duas leituras. */
  const assinaturas = new WeakMap();
  function assinatura(video) {
    let valor = assinaturas.get(video);
    if (valor === undefined) {
      valor = JSON.stringify(video, (chave, item) => {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const ordenado = {};
          for (const nome of Object.keys(item).sort()) ordenado[nome] = item[nome];
          return ordenado;
        }
        return item;
      });
      assinaturas.set(video, valor);
    }
    return valor;
  }

  /**
   * Relê a lista do motor sem que nada pisque: mesma consulta, mesma âncora de
   * rolagem. As linhas cujo conteúdo não mudou continuam sendo os mesmos nós
   * (o objeto anterior é mantido); só sai a linha que deixou o conjunto. O
   * cache de resumos é preservado.
   */
  async function relerSilencioso(tentativa = 0) {
    // Uma carga em curso (página seguinte, troca de filtro) mexe em `itens`:
    // espera terminar para reler sobre a lista certa.
    for (let i = 0; i < 100 && carregando; i++) await esperar(50);
    if (carregando || tentativa > 2) return;
    const geracaoAtual = geracao;
    const parametros = parametrosAtuais;
    const alvo = itens.length;
    const lidos = [];
    let cursorNovo = null;
    let totalNovo = total;
    try {
      do {
        const p = new URLSearchParams(parametros);
        if (cursorNovo) p.set('cursor', cursorNovo);
        const resposta = await api(`/api/biblioteca?${p}`, { signal: controle?.signal });
        // A consulta mudou no meio do caminho: quem carregou por último vale.
        if (geracaoAtual !== geracao) return;
        // Uma carga começou durante a releitura: espera e relê de novo.
        if (carregando) return relerSilencioso(tentativa + 1);
        lidos.push(...resposta.itens);
        cursorNovo = resposta.proximoCursor;
        totalNovo = resposta.total;
      } while (cursorNovo && lidos.length < alvo);
    } catch (erro) {
      if (erro.name === 'AbortError' || geracaoAtual !== geracao) return;
      // A lista na tela continua válida; só não foi reconciliada com o motor.
      leitura.aviso.mostrar(`Não foi possível atualizar a lista: ${erro.message}`, { tipo: 'erro' });
      return;
    }

    const anteriores = new Map(itens.map(v => [v.id, v]));
    itens = lidos.map(novo => {
      const anterior = anteriores.get(novo.id);
      return anterior && assinatura(anterior) === assinatura(novo) ? anterior : novo;
    });
    total = totalNovo;
    cursor = cursorNovo;

    const ancora = capturarAncora();
    const posicao = viewport.offsetParent === null ? posicaoSalva : viewport.scrollTop;
    atualizarContagem();
    $('#carregamento-biblioteca').textContent = cursor
      ? `${itens.length} de ${total} vídeos carregados`
      : `${total} vídeos carregados`;
    selecao.definirConsulta(parametros, itens.map(v => v.id), total);
    const ancorada = posicaoDaAncora(ancora);
    const destino = ancorada ?? posicao;
    if (ancorada !== null) posicaoPendente = destino;
    renderizar();
    viewport.scrollTop = destino;
    posicaoSalva = viewport.scrollTop;
    atualizarResumoFiltros();
  }

  /**
   * Leva até o vídeo: rola até a linha quando ela está carregada; quando não
   * está e a posição é conhecida, carrega até ela (no máximo 4 páginas) sem
   * tocar em filtros; fora disso, usa a busca por título que já existe.
   */
  async function irParaVideo(video, posicao, { selecionar = false } = {}) {
    if (!video) return false;
    let indice = itens.findIndex((v) => v.id === video.id);
    if (indice < 0 && Number.isInteger(posicao) && posicao >= 0 && cursor && !carregando && !falhaPagina) {
      await carregarMais(Math.min(posicao + 1, itens.length + 4 * PAGINA));
      indice = itens.findIndex((v) => v.id === video.id);
    }
    if (indice >= 0) {
      if (selecionar) {
        selecao.limpar();
        selecao.marcar(video.id);
      }
      if (modo === 'grade') {
        if (quadro !== null) { cancelAnimationFrame(quadro); quadro = null; }
        posicaoPendente = null;
        ancoraAltura = null;
        renderizar();
        const cartao = corpo.querySelector(`[data-id="${CSS.escape(video.id)}"]`);
        if (cartao) {
          const caixa = cartao.getBoundingClientRect();
          const area = viewport.getBoundingClientRect();
          if (caixa.top < area.top || caixa.bottom > area.bottom) viewport.scrollTop += caixa.top - area.top;
        }
        posicaoSalva = viewport.scrollTop;
        atualizarSelecao();
        destaqueTemporario(video.id);
        return true;
      }
      viewport.scrollTop = Math.max(0, indice * alturaLinha() - alturaLinha());
      posicaoSalva = viewport.scrollTop;
      // A janela é desenhada em torno da posição nova. Um quadro já agendado
      // (fim de `carregarMais`, rolagem) traria a posição antiga: a linha
      // não estaria na tela para receber o destaque.
      if (quadro !== null) { cancelAnimationFrame(quadro); quadro = null; }
      posicaoPendente = null;
      ancoraAltura = null;
      linhasAtuais = new Map();
      renderizar();
      atualizarSelecao();
      destaqueTemporario(video.id);
      return true;
    }
    $('#busca').value = video.titulo ?? '';
    await carregar({ reset: true });
    return false;
  }

  /** Contagem e estado vazio da lista, a partir de `total` e dos filtros ativos. */
  function atualizarContagem() {
    const semItens = total === 0;
    $('#vazio-biblioteca').hidden = !semItens;
    tabela.hidden = semItens || modo === 'grade';
    corpoGrade.hidden = semItens || modo !== 'grade';
    const filtrando = Boolean($('#busca').value.trim()) || temFiltroAtivo();
    $('#vazio-biblioteca .vazio-titulo').textContent = filtrando ? 'Nenhum vídeo encontrado' : 'Biblioteca vazia';
    $('#vazio-biblioteca .vazio-texto').textContent = filtrando
      ? 'Nenhum vídeo corresponde aos filtros atuais. Ajuste ou limpe os filtros.'
      : 'Importe um vídeo pela janela "Adicionar link" ou pela tela de Importações.';
    $('#contador').textContent = `${total} ${total === 1 ? 'vídeo' : 'vídeos'}`;
  }

  async function carregar({ reset = false, manterAviso = false } = {}) {
    const ancora = reset ? null : capturarAncora();
    const posicao = reset ? 0 : (viewport.offsetParent === null ? posicaoSalva : viewport.scrollTop);
    // Trocar filtro ou busca muda o que a lista mostra; reordenar não.
    if (reset && !manterAviso) aoMudarFiltros?.();
    const alvo = reset ? PAGINA : Math.max(PAGINA, intervalo().fim);
    const atual = ++geracao;
    controle?.abort();
    controle = new AbortController();
    carregando = true;
    falhaPagina = false;
    parametrosAtuais = consulta();
    if (reset) {
      paginacaoGradePorRolagem = false;
      if (modo !== 'grade') paginacaoAutomaticaSuspensa = false;
      suspenderPaginacaoGrade = true;
      viewport.scrollTop = 0;
      posicaoSalva = 0;
      ultimaSelecao = null;
      resumos = new Map();
      geracaoResumos++;
    }
    viewport.setAttribute('aria-busy', 'true');
    // Recarga ancorada (vídeo novo, resumo concluído) não é "carregar de novo":
    // o rodapé fica como está para a lista não piscar. Trocar filtro ou busca
    // continua anunciando o carregamento.
    if (reset) $('#carregamento-biblioteca').textContent = 'Carregando vídeos…';
    try {
      const resposta = await api(`/api/biblioteca?${parametrosAtuais}`, { signal: controle.signal });
      if (atual !== geracao) return;
      itens = resposta.itens;
      total = resposta.total;
      cursor = resposta.proximoCursor;
      selecao.definirConsulta(parametrosAtuais, itens.map(v => v.id), total);
      atualizarContagem();
      for (const th of tabela.querySelectorAll('th[data-ordenacao]')) {
        const ativo = th.dataset.ordenacao === ordenacao;
        th.setAttribute('aria-sort', ativo ? (direcao === 'asc' ? 'ascending' : 'descending') : 'none');
        th.classList.toggle('ordenado', ativo);
        th.dataset.ordenacaoDirecao = ativo ? direcao : '';
        // A direção é desenhada por CSS (triângulo), sem depender de glifo da fonte.
      }
      const ancorada = posicaoDaAncora(ancora);
      const destino = ancorada ?? posicao;
      // A janela virtual é desenhada em torno do destino, não do scrollTop atual.
      if (ancorada !== null) posicaoPendente = destino;
      renderizar();
      viewport.scrollTop = destino;
      posicaoSalva = viewport.scrollTop;
      carregando = false;
      // No grid a página seguinte pertence ao sentinel; não se faz carga
      // automática para preencher uma janela virtual inexistente.
      if (modo !== 'grade' && !paginacaoAutomaticaSuspensa && cursor && alvo > itens.length) await carregarMais(alvo);
      agendar();
      $('#carregamento-biblioteca').textContent = `${itens.length} de ${total} vídeos carregados`;
      atualizarResumoFiltros();
    } catch (erro) {
      if (erro.name === 'AbortError' || atual !== geracao) return;
      $('#resultado-biblioteca').textContent = erro.message;
      $('#carregamento-biblioteca').textContent = 'Falha ao carregar. Ajuste os filtros para tentar novamente.';
    } finally {
      if (atual === geracao) {
        carregando = false;
        suspenderPaginacaoGrade = false;
        viewport.setAttribute('aria-busy', 'false');
      }
    }
  }

  /**
   * Há filtro ativo? Painel, situação do resumo, recorte de data da barra
   * lateral e busca preenchida contam. É o que torna visível o botão
   * "Limpar filtros" ao lado de Filtros — inclusive com o painel fechado.
   */
  function temFiltroAtivo() {
    return ['filtro-estado', 'filtro-canal', 'filtro-playlist', 'filtro-colecao', 'filtro-leitura'].some(id => $('#' + id).value)
      || situacoesSelecionadas().length > 0
      || intervaloResumo() !== null
      || $('#busca').value.trim() !== ''
      || intervaloData !== null;
  }

  /**
   * Limpa somente os recortes que vêm da árvore. Não apaga a busca nem os
   * filtros do painel: quem navega entre Canais, Playlists, Datas e Coleções
   * troca de recorte, em vez de acumular os anteriores.
   *
   * `avisarArvore` é usado por "Ver todos", que também precisa desmarcar o nó
   * ativo. Ao aplicar um nó novo, a própria árvore já trocou sua seleção.
   */
  function limparRecortesOrganizacao({ avisarArvore = false } = {}) {
    for (const id of FILTROS_ORGANIZACAO) $('#' + id).value = '';
    intervaloData = null;
    if (avisarArvore) aoLimparFiltros?.();
  }

  /**
   * Limpa painel, recorte da barra lateral e busca; a lista volta a ser a
   * completa. A seleção de vídeos é preservada (tem o próprio "Limpar").
   */
  function limparFiltros() {
    $('#busca').value = '';
    for (const id of ['filtro-estado', 'filtro-leitura']) $('#' + id).value = '';
    $('#filtro-resumo-periodo').value = '';
    $('#filtro-resumo-de').value = '';
    $('#filtro-resumo-ate').value = '';
    $('#filtro-resumo-intervalo').hidden = true;
    for (const caixa of document.querySelectorAll('#filtro-situacoes-opcoes input[type="checkbox"]:not([data-todos])')) caixa.checked = false;
    sincronizarTodos();
    limparRecortesOrganizacao({ avisarArvore: true });
    void carregar({ reset: true });
  }

  /**
   * Chips dos filtros ativos (F6-B, item 7).
   *
   * Cada filtro aplicado vira um chip `Rótulo: valor ×`, removível de forma
   * independente; "Limpar todos" remove tudo. Regras:
   *
   *  - nada é persistido: o chip é a representação do filtro que já existe no
   *    formulário (fonte única). Remover um chip é o mesmo que zerar o campo.
   *  - a remoção PRESERVA busca, ordenação e os outros filtros — por isso cada
   *    handler mexe só no seu campo e chama `carregar()`.
   *  - o rótulo vem do texto visível do `<select>`, então o chip diz "Canal:
   *    Alejavi Rivera" e não o id interno.
   */
  const ROTULOS_CHIP = {
    'filtro-estado': 'Estado',
    'filtro-canal': 'Canal',
    'filtro-playlist': 'Playlist',
    'filtro-colecao': 'Coleção',
  };

  /**
   * Texto legível do valor selecionado num `<select>`.
   *
   * As opções são preenchidas como `"Nome (12)"` — a contagem serve no menu,
   * mas num chip "Canal: Nome (12)" parece parte do nome. Por isso o sufixo
   * numérico entre parênteses é removido AQUI, e não no momento de criar a
   * opção (o menu continua mostrando a contagem, que é útil lá).
   */
  function textoDaOpcao(select) {
    if (!select?.value) return '';
    const opcao = [...select.options].find(o => o.value === select.value);
    // O primeiro item de cada select é o "Todos…" (value vazio) — não chega aqui.
    const bruto = (opcao?.textContent ?? select.value).trim();
    return bruto.replace(/\s*\(\d+\)$/, '');
  }

  function desenharChips() {
    const caixa = $('#chips-filtros');
    if (!caixa) return;
    const chips = [];
    const criar = (rotulo, aoRemover) => {
      const chip = document.createElement('span');
      chip.className = 'chip-filtro';
      const texto = document.createElement('span');
      texto.className = 'chip-texto';
      texto.textContent = rotulo;
      const remover = document.createElement('button');
      remover.type = 'button';
      remover.className = 'chip-remover';
      remover.setAttribute('aria-label', `Remover filtro ${rotulo}`);
      remover.title = `Remover filtro ${rotulo}`;
      remover.textContent = '×';
      remover.addEventListener('click', aoRemover);
      chip.append(texto, remover);
      chips.push(chip);
    };

    for (const [id, prefixo] of Object.entries(ROTULOS_CHIP)) {
      const select = $('#' + id);
      const texto = textoDaOpcao(select);
      if (!texto) continue;
      criar(`${prefixo}: ${texto}`, () => {
        select.value = '';
        // Remover UM chip não mexe em busca, ordenação nem nos demais filtros.
        void carregar({ reset: true });
        atualizarResumoFiltros();
      });
    }
    // Uma situação escolhida = um chip, removível sem mexer nas outras. O
    // rótulo é o do filtro ("Situação do resumo"), para não se confundir com
    // o chip "Estado" do vídeo.
    for (const caixa of document.querySelectorAll('#filtro-situacoes-opcoes input[type="checkbox"]:checked:not([data-todos])')) {
      const rotulo = caixa.closest('label')?.textContent.trim() ?? caixa.value;
      criar(`Situação do resumo: ${rotulo}`, () => {
        caixa.checked = false;
        sincronizarTodos();
        void carregar({ reset: true });
        atualizarResumoFiltros();
      });
    }
    // Leitura e período do resumo (SPEC f8, fatia 2): um chip cada, removível
    // sem mexer nos outros filtros.
    const leitura = $('#filtro-leitura').value;
    if (leitura) {
      criar(`Leitura: ${leitura === 'lidos' ? 'Lidos' : 'Não lidos'}`, () => {
        $('#filtro-leitura').value = '';
        void carregar({ reset: true });
        atualizarResumoFiltros();
      });
    }
    const periodo = intervaloResumo();
    if (periodo) {
      criar(`Resumo em: ${periodo.rotulo}`, () => {
        $('#filtro-resumo-periodo').value = '';
        $('#filtro-resumo-intervalo').hidden = true;
        void carregar({ reset: true });
        atualizarResumoFiltros();
      });
    }
    if (intervaloData) {
      const fmt = (iso) => new Date(iso).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' });
      // O fim é semiaberto (primeiro dia do mês seguinte): mostra o mês anterior.
      const fimMostrado = new Date(new Date(intervaloData.fim).getTime() - 86400000);
      criar(`Data: ${fmt(intervaloData.inicio)}–${fimMostrado.toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' })}`, () => {
        intervaloData = null;
        void carregar({ reset: true });
        atualizarResumoFiltros();
      });
    }

    if (chips.length > 1) {
      const limpar = document.createElement('button');
      limpar.type = 'button';
      limpar.className = 'chip-limpar-todos';
      limpar.textContent = 'Limpar todos';
      limpar.addEventListener('click', () => limparFiltros());
      chips.push(limpar);
    }

    caixa.replaceChildren(...chips);
    caixa.hidden = chips.length === 0;
  }

  /** Contador no botão "Filtros" + chips. Fonte única: os campos do formulário. */
  function atualizarResumoFiltros() {
    let n = 0;
    if ($('#filtro-estado').value) n++;
    if ($('#filtro-canal').value) n++;
    if ($('#filtro-playlist').value) n++;
    if ($('#filtro-colecao').value) n++;
    if ($('#filtro-leitura').value) n++;
    if (intervaloResumo()) n++;
    // Uma situação marcada = um chip removível, e o contador acompanha os chips.
    n += situacoesSelecionadas().length;
    if (intervaloData) n++;
    const selo = $('#filtros-ativos');
    selo.hidden = n === 0;
    selo.textContent = String(n);
    $('#abrir-filtros').classList.toggle('botao-filtros', true);
    // O contador do botão Filtros descreve o painel e a barra lateral; a
    // busca não entra nele, mas conta para o botão "Limpar filtros".
    $('#limpar-filtros').hidden = !temFiltroAtivo();
    desenharChips();
  }

  // -------------------------------------------------------------- opções

  function preencher(id, lista, rotulo) {
    const select = $('#' + id);
    const valor = select.value;
    const inicial = document.createElement('option');
    inicial.value = '';
    inicial.textContent = rotulo;
    select.replaceChildren(inicial, ...lista.map(item => {
      const option = document.createElement('option');
      option.value = item.id;
      option.textContent = `${item.nome ?? item.titulo} (${item.contagem})`;
      return option;
    }));
    if ([...select.options].some(o => o.value === valor)) select.value = valor;
  }

  /** Ids das situações marcadas no filtro múltiplo ("Todos" não é uma situação). */
  function situacoesSelecionadas() {
    return [...document.querySelectorAll('#filtro-situacoes-opcoes input[type="checkbox"]:checked:not([data-todos])')].map(caixa => caixa.value);
  }

  /**
   * "Todos" é o estado sem situação marcada: fica marcado exatamente quando
   * nenhuma situação está. Não é uma situação a mais nem um filtro paralelo —
   * é a leitura do próprio conjunto marcado, e a consulta sem `situacoes`.
   */
  function sincronizarTodos() {
    const todos = $('#filtro-situacoes-todos');
    if (todos) todos.checked = situacoesSelecionadas().length === 0;
  }

  /**
   * Monta o filtro de situação com o catálogo do motor: "Todos" (fixo no
   * HTML) mais as situações que a coluna usa. Uma nova leitura preserva o que
   * estava marcado; sem catálogo, as situações somem da tela e o motivo fica
   * visível, com nova tentativa.
   */
  async function carregarSituacoes() {
    const caixa = $('#filtro-situacoes-opcoes');
    const erro = $('#filtro-situacoes-erro');
    const tentar = $('#filtro-situacoes-tentar');
    if (!caixa) return;
    const todos = caixa.querySelector('[data-todos]')?.closest('label') ?? null;
    const marcadas = new Set(situacoesSelecionadas());
    const opcoes = itens => itens.map(({ id, rotulo }) => {
      const opcao = document.createElement('label');
      opcao.className = 'filtro-checkbox';
      const marcar = document.createElement('input');
      marcar.type = 'checkbox';
      marcar.value = id;
      marcar.checked = marcadas.has(id);
      opcao.append(marcar, document.createTextNode(rotulo));
      return opcao;
    });
    try {
      const { itens } = await api('/api/biblioteca/situacoes-resumo');
      caixa.replaceChildren(...[todos, ...opcoes(itens)].filter(Boolean));
      erro.hidden = true;
      tentar.hidden = true;
    } catch (falha) {
      caixa.replaceChildren(...[todos].filter(Boolean));
      erro.textContent = `Não foi possível carregar as situações do resumo: ${falha.message}`;
      erro.hidden = false;
      tentar.hidden = false;
    }
    sincronizarTodos();
  }

  async function carregarOpcoes() {
    try {
      const [canais, playlists, colecoes] = await Promise.all([
        api('/api/biblioteca/canais'),
        api('/api/biblioteca/playlists'),
        api('/api/colecoes'),
      ]);
      // O filtro ativo antes de preencher: `preencher` mantém o valor quando a
      // coleção ainda existe e o devolve à primeira opção ("Todas") quando não.
      const filtroAtivo = $('#filtro-colecao').value;
      preencher('filtro-canal', canais.itens, 'Todos');
      preencher('filtro-playlist', playlists.itens, 'Todas');
      preencher('filtro-colecao', colecoes.itens, 'Todas');
      preencher('colecao-destino', colecoes.itens, 'Escolha uma coleção');
      atualizarSelecao();
      // O chip do filtro ativo é desenhado a partir do texto da opção: sem
      // redesenhar aqui, uma coleção renomeada continuaria com o nome antigo
      // no chip até a próxima recarga da lista. Só quando o filtro de coleção
      // continua ativo — esta função não mexe nos filtros de canal e playlist.
      if ($('#filtro-colecao').value) atualizarResumoFiltros();
      /*
       * SPEC 2026-12-23: a coleção do filtro deixou de existir (excluída em
       * outro lugar). O seletor já caiu para "Todas"; a lista, carregada com
       * aquele filtro, precisa acompanhar — senão continuaria filtrada por uma
       * coleção que não existe até o próximo F5.
       */
      if (filtroAtivo && !$('#filtro-colecao').value) await carregar({ reset: true });
      return { canais: canais.itens, playlists: playlists.itens, colecoes: colecoes.itens };
    } catch (erro) {
      $('#resultado-biblioteca').textContent = erro.message;
      return { canais: [], playlists: [], colecoes: [] };
    }
  }

  // -------------------------------------------------------- ações em lote

  function chave(acao, ids, colecaoId) {
    const corpo = JSON.stringify({ acao, ids: [...ids].sort(), colecaoId });
    if (!chaves.has(corpo)) chaves.set(corpo, crypto.randomUUID());
    return { corpo, valor: chaves.get(corpo) };
  }

  /** Teto de IDs por requisição: o servidor recusa corpo acima de 1 MB. */
  const BLOCO_LOTE = 5000;

  async function executar(acao, ids = [...selecionados], colecaoId) {
    if (ocupado || !ids.length) return;
    ocupado = true;
    selecaoEmAcao = new Set(ids);
    atualizarSelecao();
    // Os IDs são os reais, venham eles de onde vierem (linhas, "Selecionar
    // todos os resultados" ou a barra lateral). Acima do teto, a ação é
    // enviada em blocos e o resultado é somado.
    const blocos = [];
    for (let i = 0; i < ids.length; i += BLOCO_LOTE) blocos.push(ids.slice(i, i + BLOCO_LOTE));
    const falhos = new Set();
    const mensagens = [];
    let processados = 0;
    let trabalhoId;
    try {
      for (const [indice, bloco] of blocos.entries()) {
        if (blocos.length > 1) $('#resultado-biblioteca').textContent = `Processando bloco ${indice + 1} de ${blocos.length}…`;
        const requisicao = chave(acao, bloco, colecaoId);
        let resultado;
        if (acao === 'desvincular') {
          resultado = { processados: 0, falhas: [] };
          for (const id of bloco) {
            try {
              await api(`/api/colecoes/${encodeURIComponent(colecaoId)}/videos/${encodeURIComponent(id)}`, { method: 'DELETE' });
              resultado.processados++;
            } catch (erro) {
              resultado.falhas.push({ id, mensagem: erro.message });
            }
          }
        } else {
          resultado = await api('/api/biblioteca/lote', { method: 'POST', body: JSON.stringify({ acao, ids: bloco, colecaoId, chaveRequisicao: requisicao.valor }) });
        }
        processados += resultado.processados;
        for (const falha of resultado.falhas) {
          falhos.add(falha.id);
          mensagens.push(falha.mensagem);
        }
        trabalhoId = resultado.trabalhoId ?? trabalhoId;
        chaves.delete(requisicao.corpo);
      }
      selecao.desmarcarVarios([...selecaoEmAcao].filter(id => !falhos.has(id)));
      $('#resultado-biblioteca').textContent = `${processados} IDs processados`
        + (trabalhoId ? ' — importação adicionada à fila.' : '.')
        + (mensagens.length ? ' ' + mensagens.join(' ') : '');
      if (trabalhoId) aoEnfileirar?.(trabalhoId);
      /*
       * SPEC 2026-12-23: a lista é recarregada aqui; as coleções passam pela
       * fonte única da aplicação (árvore e janela "Adicionar link" junto).
       * Sem callback, só as opções da Biblioteca são relidas, como antes.
       */
      await Promise.all([carregar(), aoAlterarColecoes ? aoAlterarColecoes() : carregarOpcoes()]);
    } catch (erro) {
      $('#resultado-biblioteca').textContent = erro.message;
    } finally {
      ocupado = false;
      selecaoEmAcao.clear();
      atualizarSelecao();
    }
  }

  /** Motivo legível de uma falha: erro de rede não chega em português. */
  const motivoDoErro = erro => (erro?.name === 'TypeError' ? 'o motor não respondeu' : erro?.message || 'erro desconhecido');

  /**
   * SPEC 2026-12-22: leitura em lote do conteúdo da seleção. Os IDs são os da
   * seleção inteira (inclusive o que está fora da tela e do filtro), na ordem
   * da tela, em blocos de 5.000 — o teto do motor. Até 5.000 selecionados,
   * uma única requisição.
   */
  async function lerConteudoDaSelecao(ids, tipo) {
    const itens = [];
    for (let inicio = 0; inicio < ids.length; inicio += BLOCO_LOTE) {
      const resposta = await api('/api/biblioteca/conteudo', {
        method: 'POST',
        body: JSON.stringify({ ids: ids.slice(inicio, inicio + BLOCO_LOTE), tipo }),
      });
      if (!resposta || !Array.isArray(resposta.itens)) throw new Error('resposta inesperada do motor');
      itens.push(...resposta.itens);
    }
    return itens;
  }

  /** Download pelo navegador: Blob + link, sem arquivo no servidor e sem pedir pasta. */
  function baixar(nome, dados, tipo) {
    const endereco = URL.createObjectURL(new Blob([dados], { type: tipo }));
    const link = document.createElement('a');
    link.href = endereco;
    link.download = nome;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    // O endereço só pode ser liberado depois de o navegador começar o download.
    setTimeout(() => URL.revokeObjectURL(endereco), 60000);
  }

  /**
   * Copia o texto puro do resumo (padrão) ou da transcrição de toda a
   * seleção, na ordem da tela. Sem Markdown; cada bloco começa com o título e
   * os blocos são separados por uma linha em branco. A seleção não é
   * alterada; a falha da área de transferência nunca é mostrada como sucesso.
   */
  async function copiarSelecao(tipo) {
    if (ocupado || !selecionados.size) return;
    // O menu devolve o foco à seta antes de agir; se a operação desativar o
    // botão, o foco é devolvido a ele quando ela terminar.
    const foco = document.activeElement;
    const devolverFoco = foco === $('#copiar-selecao') || foco === $('#copiar-selecao-seta');
    ocupado = true;
    atualizarSelecao();
    const linha = $('#resultado-biblioteca');
    linha.textContent = 'Copiando…';
    try {
      // SPEC 2026-12-22-ordem-da-tela: a seleção inteira, na ordem da grade.
      const ids = await selecao.idsNaOrdemDaTela();
      const itens = await lerConteudoDaSelecao(ids, tipo);
      const incluidos = itensComConteudo(itens, tipo);
      if (!incluidos.length) {
        linha.textContent = mensagemDeResultado({ acao: 'copiar', tipo, total: ids.length, incluidos: 0 });
        return;
      }
      try {
        await copiarTexto(montarTextoDeCopia(itens, tipo));
      } catch (erro) {
        const motivo = erro?.message ? String(erro.message) : 'o navegador não autorizou a área de transferência';
        linha.textContent = `Não foi possível copiar: ${motivo}.`;
        return;
      }
      linha.textContent = mensagemDeResultado({
        acao: 'copiar', tipo, total: ids.length, incluidos: incluidos.length, motivos: contarMotivos(itens),
      });
    } catch (erro) {
      linha.textContent = motivoDoErro(erro);
    } finally {
      ocupado = false;
      atualizarSelecao();
      if (devolverFoco && !foco.disabled) foco.focus({ preventScroll: true });
    }
  }

  /**
   * Exporta o resumo (padrão) ou a transcrição da seleção, na ordem da tela e
   * no formato marcado no menu (TXT ou MD). Com 1 vídeo selecionado, um
   * arquivo único; com mais de 1, um ZIP com um arquivo por vídeo que tem
   * conteúdo.
   */
  async function exportarSelecao(tipo) {
    if (ocupado || !selecionados.size) return;
    const foco = document.activeElement;
    const devolverFoco = foco === $('#exportar-selecao') || foco === $('#exportar-selecao-seta');
    ocupado = true;
    atualizarSelecao();
    const linha = $('#resultado-biblioteca');
    linha.textContent = 'Exportando…';
    try {
      // SPEC 2026-12-22-ordem-da-tela: a seleção inteira, na ordem da grade.
      const ids = await selecao.idsNaOrdemDaTela();
      const itens = await lerConteudoDaSelecao(ids, tipo);
      const incluidos = itensComConteudo(itens, tipo);
      if (!incluidos.length) {
        linha.textContent = mensagemDeResultado({ acao: 'exportar', tipo, total: ids.length, incluidos: 0 });
        return;
      }
      const formato = lerFormatoExportacao();
      const arquivos = montarArquivos(itens, tipo, formato);
      // Arquivo único ou ZIP é decidido pela quantidade SELECIONADA.
      const unico = ids.length === 1;
      const nome = unico ? arquivos[0].nome : nomeDoZip(tipo);
      const dados = unico ? arquivos[0].conteudo : criarZip(arquivos.map(arquivo => ({ nome: arquivo.nome, dados: arquivo.conteudo })));
      const tipoMime = unico
        ? (formato === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8')
        : 'application/zip';
      try {
        baixar(nome, dados, tipoMime);
      } catch (erro) {
        linha.textContent = `Não foi possível iniciar o download: ${motivoDoErro(erro)}.`;
        return;
      }
      linha.textContent = mensagemDeResultado({
        acao: 'exportar', tipo, total: ids.length, incluidos: incluidos.length, motivos: contarMotivos(itens), arquivo: nome,
      });
    } catch (erro) {
      linha.textContent = motivoDoErro(erro);
    } finally {
      ocupado = false;
      atualizarSelecao();
      if (devolverFoco && !foco.disabled) foco.focus({ preventScroll: true });
    }
  }

  // ------------------------------------------------ menu de contexto (fatia 3)

  function mensagemDoMenu(texto, tipo = 'ok') {
    const alvo = $('#resultado-biblioteca');
    alvo.textContent = texto;
    alvo.dataset.tipo = tipo;
  }

  function abrirNovaColecao({ aoCriar = null } = {}) {
    acaoAposNovaColecao = aoCriar;
    $('#erro-colecao').textContent = '';
    if (!$('#criar-colecao').open) $('#criar-colecao').showModal();
    $('#nome-colecao').focus();
  }

  function solicitarRemocao(ids) {
    confirmarIds = [...ids];
    const quantidade = confirmarIds.length;
    $('#descricao-remocao').textContent = `Remover ${quantidade === 1 ? 'o vídeo selecionado' : `${quantidade} vídeos selecionados`}${quantidade > 1 ? ', inclusive os que estão fora do filtro' : ''}?\n\nAs coleções não serão apagadas. O vídeo, a transcrição, o resumo e os vínculos serão removidos da biblioteca local.`;
    if (!$('#confirmar-remocao').open) $('#confirmar-remocao').showModal();
  }

  async function copiarConteudoDoMenu(item, tipo) {
    if (!temConteudo(item, tipo)) {
      mensagemDoMenu(mensagemDeResultado({ acao: 'copiar', tipo, total: 1, incluidos: 0 }), 'erro');
      return false;
    }
    try {
      await copiarTexto(montarTextoDeCopia([item], tipo));
      mensagemDoMenu(mensagemDeResultado({ acao: 'copiar', tipo, total: 1, incluidos: 1 }));
      return true;
    } catch (erro) {
      const motivo = erro?.message ? String(erro.message) : 'o navegador não autorizou a área de transferência';
      mensagemDoMenu(`Não foi possível copiar: ${motivo}.`, 'erro');
      return false;
    }
  }

  async function copiarLinkDoMenu(video) {
    try {
      await copiarTexto(video.url);
      mensagemDoMenu('Link copiado.');
      return true;
    } catch (erro) {
      const motivo = erro?.message ? String(erro.message) : 'o navegador não autorizou a área de transferência';
      mensagemDoMenu(`Não foi possível copiar o link: ${motivo}.`, 'erro');
      return false;
    }
  }

  function coordenadasDoMenu(origem, x, y) {
    if (Number.isFinite(x) && Number.isFinite(y)) return { x, y };
    const caixa = origem?.getBoundingClientRect?.();
    return caixa ? { x: caixa.left, y: caixa.bottom + 4 } : { x: 8, y: 8 };
  }

  /**
   * Abre o mesmo menu para uma linha da Biblioteca ou para um vídeo da lateral.
   * A leitura do vídeo e dos dois conteúdos acontece dentro do token do menu:
   * uma resposta atrasada nunca pode reabrir ações de outro contexto.
   */
  async function abrirMenuContexto(videoOuId, { origem = null, colecaoId = '', x, y } = {}) {
    const videoId = typeof videoOuId === 'string' ? videoOuId : videoOuId?.id;
    if (!videoId || !menuContexto) return false;
    const coordenadas = coordenadasDoMenu(origem, x, y);
    const tituloInicial = typeof videoOuId === 'object' ? videoOuId.titulo : null;
    return menuContexto.abrir({
      ...coordenadas,
      origem,
      rotulo: `Ações de ${tituloInicial ?? 'vídeo'}`,
      itens: async () => {
        const [video, resumo, transcricao] = await Promise.all([
          api(`/api/biblioteca/${encodeURIComponent(videoId)}`),
          lerConteudoDaSelecao([videoId], 'resumo'),
          lerConteudoDaSelecao([videoId], 'transcricao'),
        ]);
        if (!video?.id) throw new Error('vídeo não encontrado');
        const resumoItem = resumo.find(item => item.id === videoId);
        const transcricaoItem = transcricao.find(item => item.id === videoId);
        if (!resumoItem || !transcricaoItem) throw new Error('conteúdo não confirmado pelo motor');
        const resumoPronto = temConteudo(resumoItem, 'resumo');
        const transcricaoPronta = temConteudo(transcricaoItem, 'transcricao');
        const urlValida = urlExternaValida(video.url);
        const youtubeUrl = urlExternaValida(video.url, { youtube: true });
        const lido = Boolean(video.lidoEm);
        const itens = [
          { id: 'abrir-painel', rotulo: 'Abrir no painel', aoSelecionar: () => aoAbrirPainel?.(video.id) },
          ...(youtubeUrl ? [{ id: 'abrir-youtube', rotulo: 'Abrir no YouTube', url: youtubeUrl, youtube: true }] : []),
          {
            id: 'alternar-lido',
            rotulo: lido ? 'Marcar como não lido' : 'Marcar como lido',
            aoSelecionar: () => definirLido(video.id, !lido),
          },
          { separator: true },
          {
            id: 'gerar-resumo', rotulo: 'Gerar resumo…',
            disabled: !transcricaoPronta || typeof aoResumir !== 'function',
            motivo: !transcricaoPronta ? 'Sem transcrição pronta' : typeof aoResumir !== 'function' ? 'Geração indisponível' : '',
            aoSelecionar: () => aoResumir?.([video.id]),
          },
          {
            id: 'copiar-resumo', rotulo: 'Copiar resumo', disabled: !resumoPronto,
            motivo: resumoPronto ? '' : 'Sem resumo pronto',
            aoSelecionar: () => copiarConteudoDoMenu(resumoItem, 'resumo'),
          },
          {
            id: 'copiar-transcricao', rotulo: 'Copiar transcrição', disabled: !transcricaoPronta,
            motivo: transcricaoPronta ? '' : 'Sem segmentos prontos',
            aoSelecionar: () => copiarConteudoDoMenu(transcricaoItem, 'transcricao'),
          },
          ...(urlValida ? [{
            id: 'copiar-link', rotulo: 'Copiar link',
            aoSelecionar: () => copiarLinkDoMenu(video),
          }] : []),
          {
            id: 'adicionar-colecao', rotulo: 'Adicionar à coleção',
            submenu: async () => {
              const resposta = await api('/api/colecoes');
              if (!Array.isArray(resposta?.itens)) throw new Error('resposta inesperada do motor');
              const colecoes = resposta.itens.map(colecao => ({
                id: `colecao-${colecao.id}`, rotulo: colecao.titulo,
                aoSelecionar: () => executar('colecao', [video.id], colecao.id),
              }));
              return [
                ...colecoes,
                ...(colecoes.length ? [{ separator: true }] : []),
                {
                  id: 'nova-colecao', rotulo: 'Nova coleção…',
                  aoSelecionar: () => abrirNovaColecao({
                    aoCriar: colecao => executar('colecao', [video.id], colecao.id),
                  }),
                },
              ];
            },
          },
        ];
        if (colecaoId) {
          itens.push({
            id: 'remover-desta-colecao', rotulo: 'Remover desta coleção',
            aoSelecionar: () => executar('desvincular', [video.id], colecaoId),
          });
        }
        itens.push(
          { separator: true },
          {
            id: 'remover-biblioteca', rotulo: 'Remover da biblioteca…', perigo: true,
            aoSelecionar: () => solicitarRemocao([video.id]),
          },
        );
        return itens;
      },
    });
  }

  /**
   * "Selecionar todos os resultados" — botão e caixa do cabeçalho. A falha e
   * a troca de consulta durante a busca são ditas na linha de resultado; a
   * seleção não é alterada em nenhum dos dois casos.
   */
  async function alternarResultados() {
    const resultado = await selecao.alternarResultados();
    if (resultado.ok) {
      $('#resultado-biblioteca').textContent = '';
    } else if (resultado.motivo === 'consulta_mudou') {
      $('#resultado-biblioteca').textContent = 'A consulta mudou durante o carregamento dos IDs. Selecione novamente.';
    } else if (resultado.motivo === 'falha') {
      $('#resultado-biblioteca').textContent = `Não foi possível selecionar todos os resultados: ${resultado.mensagem}. A seleção não foi alterada.`;
    }
  }

  // ------------------------------------------------- visual: colunas e modo

  function montarAltura() {
    const aplicarSalvo = () => {
      let salvo = null;
      try {
        salvo = Number.parseFloat(localStorage.getItem('contextflow.biblioteca.altura') ?? '');
      } catch { /* idem */ }
      // Sem renderizar: `montarAltura` roda durante `ligar`, antes de a lista
    // existir. Renderizar aqui dispararia `renderizar()` com `itens` vazio e,
    // pior, no meio da inicialização — foi o que fez o painel de leitura
    // abrir num vídeo sem transcrição na suíte E2E.
    aplicarAlturaAmpliada(Number.isFinite(salvo) ? salvo : ALTURAS_PADRAO.ampliado, {
      salvar: false,
      renderizar: false,
    });
    };
    aplicarSalvo();
    $('#altura-linhas')?.addEventListener('input', evento => {
      aplicarAlturaAmpliada(Number(evento.target.value));
    });
    $('#restaurar-altura')?.addEventListener('click', () => {
      aplicarAlturaAmpliada(ALTURAS_PADRAO.ampliado);
    });

    // Fonte do resumo: mesmo painel, mesma persistência. Sem renderizar durante
    // `ligar` (a lista ainda não existe); aplica o salvo e só redesenha quando
    // o usuário aperta.
    aplicarFonteResumo(fonteResumo, { salvar: false });
    $('#diminuir-fonte')?.addEventListener('click', () => aplicarFonteResumo(fonteResumo - FONTE_PASSO));
    $('#aumentar-fonte')?.addEventListener('click', () => aplicarFonteResumo(fonteResumo + FONTE_PASSO));
    $('#restaurar-fonte')?.addEventListener('click', () => aplicarFonteResumo(FONTE_PADRAO));
  }

  /** Ícone SVG inline (sem depender de glifo da fonte). */
  function icone(caminhos) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.4');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    for (const d of caminhos) {
      const traco = document.createElementNS(ns, 'path');
      traco.setAttribute('d', d);
      svg.append(traco);
    }
    return svg;
  }

  const listasComCliqueLigado = new WeakSet();
  /** Limiar (px) que separa clique de arrasto: até aqui, nada se move. */
  const LIMIAR_ARRASTE = 6;
  /** Clique logo depois de um arrasto é descartado (não ordena, não marca a caixa). */
  let suprimirCliqueDaLista = false;

  /**
   * Arraste pela linha inteira (ponteiro: mouse, caneta e toque), exceto sobre
   * a caixa de marcar e os botões. Durante o arraste a lista é a fonte da
   * ordem; ao soltar, a ordem é gravada. Os botões de mover são o caminho
   * equivalente por teclado e toque.
   *
   * Mover o item no DOM encerra a captura do ponteiro feita nele. Por isso a
   * captura fica na lista (que não se move) e os eventos são ouvidos no
   * documento: o arraste não se perde quando a coluna troca de lugar.
   */
  function ligarArraste(item, lista) {
    let arraste = null;

    const moverPara = y => {
      let alvo = null, distancia = Infinity;
      for (const outro of lista.children) {
        if (outro === item) continue;
        const caixa = outro.getBoundingClientRect();
        const d = Math.abs(y - (caixa.top + caixa.height / 2));
        if (d < distancia) { distancia = d; alvo = outro; }
      }
      if (!alvo) return;
      const caixa = alvo.getBoundingClientRect();
      const antes = y > caixa.top + caixa.height / 2 ? alvo.nextSibling : alvo;
      // Só mexe no DOM quando a posição muda de fato.
      if (antes !== item) lista.insertBefore(item, antes);
    };
    const comecar = () => {
      arraste.ativo = true;
      item.classList.add('arrastando');
      document.documentElement.classList.add('arrastando-colunas');
      lista.setPointerCapture(arraste.ponteiro);
    };
    const aoMover = evento => {
      if (!arraste || evento.pointerId !== arraste.ponteiro) return;
      // A lista foi remontada no meio do arraste (painel reaberto, restauração).
      if (!item.isConnected) { encerrar(); return; }
      if (!arraste.ativo) {
        if (Math.hypot(evento.clientX - arraste.x, evento.clientY - arraste.y) <= LIMIAR_ARRASTE) return;
        comecar();
      }
      moverPara(evento.clientY);
    };
    const encerrar = (desfazer = false) => {
      if (!arraste) return;
      const { ponteiro, ativo } = arraste;
      arraste = null;
      document.removeEventListener('pointermove', aoMover);
      document.removeEventListener('pointerup', aoSoltar);
      document.removeEventListener('pointercancel', aoSoltar);
      document.removeEventListener('keydown', aoTeclar);
      lista.removeEventListener('lostpointercapture', aoPerderCaptura);
      if (lista.hasPointerCapture(ponteiro)) lista.releasePointerCapture(ponteiro);
      item.classList.remove('arrastando');
      document.documentElement.classList.remove('arrastando-colunas');
      // Abaixo do limiar foi um clique: nada muda e o clique passa.
      if (!ativo) return;
      suprimirCliqueDaLista = true;
      // Arraste cancelado pelo sistema: a coluna volta para onde estava.
      if (desfazer) for (const nome of ordemColunas) lista.append(lista.querySelector(`[data-coluna-item="${nome}"]`));
      const nova = [...lista.children].map(elemento => elemento.dataset.colunaItem);
      if (nova.join() !== ordemColunas.join()) definirOrdem(nova);
    };
    const aoSoltar = evento => {
      if (evento.pointerId !== arraste?.ponteiro) return;
      // A posição de soltar vale mesmo quando o navegador juntou os movimentos.
      if (arraste.ativo && evento.type === 'pointerup') moverPara(evento.clientY);
      encerrar(evento.type === 'pointercancel');
    };
    // Só a perda da captura da própria lista encerra: evento vindo de um filho não conta.
    const aoPerderCaptura = evento => { if (evento.target === lista && arraste?.ativo) encerrar(); };
    const aoTeclar = evento => {
      if (evento.key !== 'Escape' || !arraste?.ativo) return;
      evento.preventDefault();
      encerrar(true);
    };

    item.addEventListener('pointerdown', evento => {
      if (evento.button !== 0 || arraste) return;
      // Caixa de marcar e botões continuam sendo clique.
      if (evento.target.closest?.('input, button')) return;
      suprimirCliqueDaLista = false;
      arraste = { ponteiro: evento.pointerId, x: evento.clientX, y: evento.clientY, ativo: false };
      document.addEventListener('pointermove', aoMover);
      document.addEventListener('pointerup', aoSoltar);
      document.addEventListener('pointercancel', aoSoltar);
      document.addEventListener('keydown', aoTeclar);
      lista.addEventListener('lostpointercapture', aoPerderCaptura);
    });
    // Logo depois de um arrasto, o clique é descartado (fase de captura). Um
    // novo gesto ou tecla zera o descarte: só o clique que vem logo depois do
    // arrasto é descartado, nunca o seguinte.
    if (!listasComCliqueLigado.has(lista)) {
      listasComCliqueLigado.add(lista);
      const renovar = () => { suprimirCliqueDaLista = false; };
      lista.addEventListener('pointerdown', renovar, true);
      lista.addEventListener('keydown', renovar, true);
      lista.addEventListener('click', evento => {
        if (!suprimirCliqueDaLista) return;
        suprimirCliqueDaLista = false;
        evento.preventDefault();
        evento.stopPropagation();
      }, true);
    }
  }

  /**
   * Arraste pelo cabeçalho: qualquer ponto do `th`, menos a faixa de
   * redimensionamento. Clique sem movimento continua ordenando; o limiar
   * decide. A captura fica na linha do cabeçalho, que não se move: o `th` se
   * move e o arrasto não pode se perder. A ordem é aplicada na hora, para
   * cabeçalho, linhas, lista do painel e preferência contarem a mesma história.
   */
  function ligarArrasteCabecalho() {
    const linha = tabela.tHead?.rows[0];
    if (!linha) return;
    let arraste = null;
    let suprimirClique = false;

    const moverPara = x => {
      let alvo = null, distancia = Infinity;
      for (const outro of linha.children) {
        if (outro === arraste.th || !outro.dataset.coluna) continue;
        const caixa = outro.getBoundingClientRect();
        if (!caixa.width) continue; // coluna oculta
        const d = Math.abs(x - (caixa.left + caixa.width / 2));
        if (d < distancia) { distancia = d; alvo = outro; }
      }
      if (!alvo) return;
      const caixa = alvo.getBoundingClientRect();
      const antes = x > caixa.left + caixa.width / 2 ? alvo.nextSibling : alvo;
      // Só mexe no DOM quando a posição muda de fato.
      if (antes === arraste.th) return;
      linha.insertBefore(arraste.th, antes);
      definirOrdem([...linha.children].filter(th => th.dataset.coluna).map(th => th.dataset.coluna));
    };
    const comecar = () => {
      arraste.ativo = true;
      arraste.th.classList.add('arrastando');
      document.documentElement.classList.add('arrastando-colunas');
      linha.setPointerCapture(arraste.ponteiro);
    };
    const aoMover = evento => {
      if (!arraste || evento.pointerId !== arraste.ponteiro) return;
      if (!arraste.th.isConnected) { encerrar(); return; }
      if (!arraste.ativo) {
        if (Math.hypot(evento.clientX - arraste.x, evento.clientY - arraste.y) <= LIMIAR_ARRASTE) return;
        comecar();
      }
      moverPara(evento.clientX);
    };
    const encerrar = (desfazer = false) => {
      if (!arraste) return;
      const { ponteiro, ativo, th, inicial } = arraste;
      arraste = null;
      document.removeEventListener('pointermove', aoMover);
      document.removeEventListener('pointerup', aoSoltar);
      document.removeEventListener('pointercancel', aoSoltar);
      document.removeEventListener('keydown', aoTeclar);
      linha.removeEventListener('lostpointercapture', aoPerderCaptura);
      if (linha.hasPointerCapture(ponteiro)) linha.releasePointerCapture(ponteiro);
      th.classList.remove('arrastando');
      document.documentElement.classList.remove('arrastando-colunas');
      // Abaixo do limiar foi um clique: o botão ordena como sempre.
      if (!ativo) return;
      suprimirClique = true;
      if (desfazer && inicial.join() !== ordemColunas.join()) definirOrdem(inicial);
    };
    const aoSoltar = evento => {
      if (evento.pointerId !== arraste?.ponteiro) return;
      // A posição de soltar vale mesmo quando o navegador juntou os movimentos.
      if (arraste.ativo && evento.type === 'pointerup') moverPara(evento.clientX);
      encerrar(evento.type === 'pointercancel');
    };
    const aoPerderCaptura = evento => { if (evento.target === linha && arraste?.ativo) encerrar(); };
    const aoTeclar = evento => {
      if (evento.key !== 'Escape' || !arraste?.ativo) return;
      evento.preventDefault();
      encerrar(true);
    };

    linha.addEventListener('pointerdown', evento => {
      if (evento.button !== 0 || arraste) return;
      const th = evento.target.closest?.('th[data-coluna]');
      // A faixa de redimensionamento tem o próprio arraste.
      if (!th || evento.target.closest?.('.redimensionar-coluna')) return;
      arraste = { ponteiro: evento.pointerId, x: evento.clientX, y: evento.clientY, ativo: false, th, inicial: [...ordemColunas] };
      document.addEventListener('pointermove', aoMover);
      document.addEventListener('pointerup', aoSoltar);
      document.addEventListener('pointercancel', aoSoltar);
      document.addEventListener('keydown', aoTeclar);
      linha.addEventListener('lostpointercapture', aoPerderCaptura);
    });
    // Logo depois de um arrasto, o clique é descartado: não ordena. Um novo
    // gesto ou tecla zera o descarte.
    const renovar = () => { suprimirClique = false; };
    linha.addEventListener('pointerdown', renovar, true);
    linha.addEventListener('keydown', renovar, true);
    linha.addEventListener('click', evento => {
      if (!suprimirClique) return;
      suprimirClique = false;
      evento.preventDefault();
      evento.stopPropagation();
    }, true);
  }

  /** Troca a coluna de posição com a vizinha de cima ou de baixo. */
  function moverColuna(nome, delta) {
    const atual = ordemColunas.indexOf(nome);
    const alvo = atual + delta;
    if (atual < 0 || alvo < 0 || alvo >= ordemColunas.length) return;
    const nova = [...ordemColunas];
    [nova[atual], nova[alvo]] = [nova[alvo], nova[atual]];
    definirOrdem(nova, { foco: { nome, direcao: delta < 0 ? 'cima' : 'baixo' } });
  }

  /** Nova ordem: cabeçalho, lista do painel, linhas e preferência. */
  function definirOrdem(nova, { foco } = {}) {
    ordemColunas = nova;
    const cabecalho = tabela.tHead.rows[0];
    // Reordena os próprios `th`: ordenação e redimensionamento continuam ligados.
    for (const nome of ordemColunas) cabecalho.append(tabela.querySelector(`th[data-coluna="${nome}"]`));
    montarColunas();
    salvarVisual();
    if (foco) {
      // O foco acompanha a coluna movida: quem usa teclado continua no controle.
      const item = $(`#colunas-lista [data-coluna-item="${foco.nome}"]`);
      const preferida = item?.querySelector(`[data-direcao="${foco.direcao}"]`);
      const disponivel = preferida && !preferida.disabled ? preferida : item?.querySelector('[data-direcao]:not(:disabled)');
      disponivel?.focus({ preventScroll: true });
    }
  }

  /** Lista do painel: só a interface, sem mexer na grade. */
  function montarListaColunas() {
    const lista = $('#colunas-lista');
    if (!lista) return;
    const ultimo = ordemColunas.length - 1;
    lista.replaceChildren(...ordemColunas.map((nome, indice) => {
      const item = document.createElement('div');
      item.className = 'coluna-opcao';
      item.setAttribute('role', 'listitem');
      // `data-coluna` é o atributo que o CSS usa para esconder a coluna da
      // grade; na lista do painel ele esconderia o próprio item.
      item.dataset.colunaItem = nome;

      const alca = document.createElement('span');
      alca.className = 'coluna-alca';
      alca.title = 'Arraste para mudar a posição';
      // Decorativa para leitor de tela: os botões de mover são o caminho acessível.
      alca.setAttribute('aria-hidden', 'true');
      alca.append(icone(['M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01']));

      const rotulo = document.createElement('label');
      rotulo.className = 'coluna-visibilidade';
      const texto = document.createElement('span');
      texto.textContent = ROTULOS_COLUNA[nome] ?? nome;
      if (nome === 'titulo') {
        // A coluna "vídeo" nunca some: é onde a leitura acontece.
        rotulo.title = 'A coluna Vídeo está sempre visível';
        rotulo.append(texto);
      } else {
        const caixa = document.createElement('input');
        caixa.type = 'checkbox';
        caixa.checked = colunas[nome];
        caixa.addEventListener('change', () => {
          colunas[nome] = caixa.checked;
          aplicarColunas();
          salvarVisual();
        });
        rotulo.append(caixa, texto);
      }

      const mover = (direcao, delta, desenho) => {
        const botao = document.createElement('button');
        botao.type = 'button';
        botao.className = 'coluna-mover';
        botao.dataset.direcao = direcao;
        botao.setAttribute('aria-label', `Mover ${ROTULOS_COLUNA[nome] ?? nome} para ${direcao}`);
        botao.title = `Mover para ${direcao}`;
        botao.disabled = delta < 0 ? indice === 0 : indice === ultimo;
        botao.append(icone([desenho]));
        botao.addEventListener('click', () => moverColuna(nome, delta));
        return botao;
      };
      item.append(alca, rotulo, mover('cima', -1, 'm6 15 6-6 6 6'), mover('baixo', 1, 'm6 9 6 6 6-6'));
      ligarArraste(item, lista);
      return item;
    }));
    const restaurar = $('#restaurar-ordem');
    if (restaurar) restaurar.disabled = ordemColunas.join() === ORDEM_PADRAO.join();
  }

  function montarColunas() {
    montarListaColunas();
    aplicarColunas();
  }

  function aplicarColunas() {
    const app = document.querySelector('.aplicativo');
    // O CSS usa data-coluna-<nome>="oculta" para esconder a coluna.
    for (const nome of ORDEM_PADRAO) {
      app.setAttribute(`data-coluna-${nome}`, colunas[nome] ? 'visivel' : 'oculta');
    }
    const quantidade = 1 + ordemColunas.filter(nome => colunas[nome]).length;
    espacoSuperior.firstElementChild.colSpan = quantidade;
    espacoInferior.firstElementChild.colSpan = quantidade;
    ajustarLarguras();
    linhasAtuais = new Map();
    if (itens.length) renderizar();
  }

  /** Compara a imagem que cabe em cada disposição, sem teto fixo ou recuo ao empilhar. */
  function ajustarLayoutMiniaturas() {
    const celulas = [...corpo.querySelectorAll('.celula-video')];
    if (!celulas.length) return;
    if (modo === 'grade') {
      // A altura fixa da tabela não mede os cartões. O CSS do grid define a
      // miniatura 16:9 e o fluxo vertical dos cards.
      for (const celula of celulas) celula.dataset.layout = 'empilhado';
      return;
    }
    const altura = alturaLinha();
    const PROPORCAO = 16 / 9;
    if (modo === 'compacto') {
      for (const celula of celulas) celula.dataset.layout = 'lateral';
      return;
    }

    // Primeiro disponibilizar toda a largura ao texto, depois medir sua altura.
    // A leitura de todas as linhas vem antes das escritas finais: um reflow por
    // janela virtual, não um por célula. O estado transitório não chega à pintura.
    for (const celula of celulas) {
      celula.dataset.layout = 'empilhado';
      celula.style.maxHeight = 'none';
    }
    const medidas = celulas.map(celula => {
      const td = celula.closest('td');
      const texto = celula.querySelector('.celula-video-texto');
      const titulo = texto?.querySelector('.titulo-video');
      if (!td || !texto || !titulo) return null;
      const estilo = getComputedStyle(td);
      const largura = celula.getBoundingClientRect().width;
      const respiro = parseFloat(estilo.paddingTop) + parseFloat(estilo.paddingBottom)
        + parseFloat(estilo.borderTopWidth) + parseFloat(estilo.borderBottomWidth);
      const disponivel = Math.max(0, altura - respiro);
      const alturaTexto = texto.getBoundingClientRect().height;
      // Reserva legível ao lado, relativa à tipografia usada pelo próprio título.
      const minimoTexto = Math.min(parseFloat(getComputedStyle(titulo).fontSize) * 12,
        Math.max(0, largura - 13 - Math.min(disponivel * PROPORCAO, largura / 3)));
      const lateral = Math.min(disponivel * PROPORCAO, Math.max(0, largura - 13 - minimoTexto));
      const empilhada = Math.min(largura, Math.max(0, disponivel - alturaTexto - 8) * PROPORCAO);
      const empilhar = empilhada > lateral + 1;
      return { celula, empilhar, disponivel,
        largura: Math.max(0, Math.floor(empilhar ? empilhada : lateral)) };
    });
    for (const medida of medidas) {
      if (!medida) continue;
      medida.celula.dataset.layout = medida.empilhar ? 'empilhado' : 'lateral';
      medida.celula.style.setProperty('--miniatura-largura', `${medida.largura}px`);
      medida.celula.style.setProperty('--altura-conteudo-video', `${medida.disponivel}px`);
      medida.celula.style.removeProperty('--miniatura-empilhada');
      medida.celula.style.removeProperty('max-height');
    }
  }

  let quadroLayout = null;
  function agendarLayoutMiniaturas() {
    if (quadroLayout) return;
    quadroLayout = requestAnimationFrame(() => {
      quadroLayout = null;
      ajustarLayoutMiniaturas();
    });
  }

  function ajustarLarguras() {
    const padrao = { titulo: 360, canal: 142, duracao: 96, adicionado: 126, estado: 96, resumo: 280, 'resumo-em': 136, 'resumo-estado': 122 };
    const visiveis = ordemColunas.filter(nome => colunas[nome]);
    const medidas = Object.fromEntries(visiveis.map(nome => [nome, larguras[nome] ?? padrao[nome]]));
    const livres = visiveis.filter(nome => ['titulo', 'resumo'].includes(nome) && larguras[nome] === undefined);
    const soma = () => 46 + Object.values(medidas).reduce((total, valor) => total + valor, 0);
    const sobra = Math.max(0, viewport.clientWidth - soma());
    const pesos = livres.reduce((total, nome) => total + (nome === 'titulo' ? 0.55 : 0.45), 0);
    for (const nome of livres) medidas[nome] += sobra * (nome === 'titulo' ? 0.55 : 0.45) / pesos;
    for (const nome of visiveis) tabela.querySelector(`th[data-coluna="${nome}"]`).style.width = `${medidas[nome]}px`;
    tabela.style.width = `${soma()}px`;
    tabela.style.minWidth = `${soma()}px`;
    const restaurar = $('#restaurar-larguras');
    if (restaurar) restaurar.disabled = !Object.keys(larguras).length;
    redimensionamento.sincronizar();
    agendarLayoutMiniaturas();
  }

  function aplicarModo(novoModo) {
    const modoAnterior = modo;
    modo = ['ampliado', 'compacto', 'grade'].includes(novoModo) ? novoModo : 'ampliado';
    const trocaEnvolvendoGrade = modoAnterior !== modo && (modoAnterior === 'grade' || modo === 'grade');
    const app = document.querySelector('.aplicativo');
    app.dataset.modo = modo;
    for (const botao of document.querySelectorAll('button[data-modo]')) {
      botao.classList.toggle('ativo', botao.dataset.modo === modo);
      botao.setAttribute('aria-pressed', String(botao.dataset.modo === modo));
    }
    // A troca é somente de apresentação: não chama carregar(), não reinicia
    // filtros e mantém itens, cursor e seleção no mesmo estado em memória.
    tabela.hidden = modo === 'grade' || total === 0;
    corpoGrade.hidden = modo !== 'grade' || total === 0;
    if (trocaEnvolvendoGrade) {
      paginacaoGradePorRolagem = false;
      paginacaoAutomaticaSuspensa = true;
      suspenderPaginacaoGrade = true;
    }
    linhasAtuais = new Map();
    posicaoPendente = null;
    salvarVisual();
    renderizar();
    posicaoSalva = viewport.scrollTop;
    if (trocaEnvolvendoGrade) setTimeout(() => { suspenderPaginacaoGrade = false; }, 0);
  }

  // ------------------------------------------------------------- eventos

  /*
   * Botão dividido "Gerar resumos" (SPEC f6-estilo-padrao-e-selecao-resumos).
   * A ação principal confirma com o estilo padrão; a seta abre o catálogo e
   * devolve a escolha pontual. As duas passam por `estilos.garantir()`: sem
   * catálogo e preferência legidos, nada é confirmado — o menu mostra o erro
   * e "Tentar de novo". Aplica a toda a seleção, inclusive itens fora do
   * filtro, como já faz a grade.
   */
  async function resumirComPadrao() {
    try {
      const { padrao } = await estilos.garantir();
      // Padrão desconhecido: nada é gerado em outro estilo. O menu mostra as
      // opções e o motivo; a escolha é explícita e vale só para esta geração.
      if (!padrao) { menuEstilos.abrir(); return; }
      aoResumir?.([...selecionados], { estilo: padrao });
    } catch {
      // Erro recuperável: o menu reabre, mostra o motivo e oferece nova leitura.
      menuEstilos.abrir();
    }
  }

  function ligar() {
    menuEstilos = criarMenuEstilo({
      gatilho: $('#gerar-resumos-estilo'),
      garantirEstilos: opcoes => estilos.garantir(opcoes),
      aoEscolher: id => aoResumir?.([...selecionados], { estilo: id }),
      id: 'menu-estilo-biblioteca',
      rotulo: 'Estilos de resumo para a seleção',
    });
    $('#gerar-resumos-selecao').addEventListener('click', () => { void resumirComPadrao(); });
    menuLeitura = criarMenuLeitura({
      gatilho: $('#abrir-leitura'),
      menu: $('#menu-leitura-biblioteca'),
      aoEscolher: lido => { void marcarLeituraDaSelecao(lido); },
    });
    // Copiar e exportar a seleção (SPEC 2026-12-22): o clique principal
    // executa o padrão (resumo); a seta abre o menu de conteúdo e, no
    // Exportar, o formato — marcar o formato só grava a preferência.
    menuCopiar = criarMenuSelecao({
      gatilho: $('#copiar-selecao-seta'),
      menu: $('#menu-copiar-biblioteca'),
      aoEscolherConteudo: tipo => { void copiarSelecao(tipo); },
    });
    menuExportar = criarMenuSelecao({
      gatilho: $('#exportar-selecao-seta'),
      menu: $('#menu-exportar-biblioteca'),
      aoEscolherConteudo: tipo => { void exportarSelecao(tipo); },
      aoMudarFormato: formato => { salvarFormatoExportacao(formato); },
      lerFormato: () => lerFormatoExportacao(),
    });
    $('#copiar-selecao').addEventListener('click', () => { void copiarSelecao('resumo'); });
    $('#exportar-selecao').addEventListener('click', () => { void exportarSelecao('resumo'); });
    lerPreferencias();
    // Aplica a ordem salva ao cabeçalho antes de montar a lista do painel.
    for (const nome of ordemColunas) tabela.tHead.rows[0].append(tabela.querySelector(`th[data-coluna="${nome}"]`));
    montarColunas();
    montarAltura();
    aplicarModo(modo);
    // `aplicarModo` também é usado na ligação inicial. A carga inicial ainda
    // pode preencher a janela da tabela; só futuras trocas de modo suspendem a
    // paginação até rolagem ou nova consulta.
    paginacaoAutomaticaSuspensa = false;
    redimensionamento.ligar();
    ligarArrasteCabecalho();
    $('#restaurar-larguras').addEventListener('click', () => {
      larguras = {};
      ajustarLarguras();
      agendar();
      salvarVisual();
    });
    // "Restaurar ordem padrão" mexe SÓ na ordem: visibilidade e larguras ficam.
    $('#restaurar-ordem').addEventListener('click', () => {
      if (ordemColunas.join() === ORDEM_PADRAO.join()) return;
      definirOrdem([...ORDEM_PADRAO], { foco: { nome: ORDEM_PADRAO[0], direcao: 'baixo' } });
    });
    $('#restaurar-visualizacao').addEventListener('click', () => {
      colunas = { ...colunasPadrao };
      larguras = {};
      aplicarFonteResumo(FONTE_PADRAO, { salvar: false });
      aplicarAlturaAmpliada(ALTURAS_PADRAO.ampliado);
      // "Restaurar padrões" volta tudo, inclusive a ordem das colunas.
      ordemColunas = [...ORDEM_PADRAO];
      for (const nome of ordemColunas) tabela.tHead.rows[0].append(tabela.querySelector(`th[data-coluna="${nome}"]`));
      montarColunas();
      salvarVisual();
    });

    viewport.addEventListener('scroll', () => {
      const rolagem = viewport.scrollTop;
      const mudou = rolagem !== posicaoSalva;
      if (viewport.offsetParent !== null) posicaoSalva = rolagem;
      if (modo === 'grade') {
        if (suspenderPaginacaoGrade || carregando) return;
        if (mudou) {
          paginacaoGradePorRolagem = true;
          carregarMaisGradeSeNecessario();
        }
        // Não há janela virtual no grid: rolar não precisa redesenhar cards.
        return;
      }
      if (suspenderPaginacaoGrade) return;
      if (mudou) paginacaoAutomaticaSuspensa = false;
      agendar(posicaoSalva);
    }, { passive: true });

    new ResizeObserver(() => { ajustarLarguras(); agendar(); }).observe(viewport);

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(entradas => {
        if (!entradas.some(e => e.isIntersecting)) return;
        if (modo === 'grade') carregarMaisGradeSeNecessario();
        else if (!paginacaoAutomaticaSuspensa) void carregarMais(itens.length + PAGINA);
      }, { root: viewport, rootMargin: '600px' }).observe($('#sentinela-biblioteca'));
    }

    let debounce;
    $('#busca').addEventListener('input', () => {
      clearTimeout(debounce);
      debounce = setTimeout(() => void carregar({ reset: true }), 180);
    });

    for (const id of ['filtro-estado', 'filtro-canal', 'filtro-playlist', 'filtro-colecao', 'filtro-leitura']) {
      $('#' + id).addEventListener('change', () => void carregar({ reset: true }));
    }
    // Período do resumo exibido: "Intervalo" mostra os dois campos de data,
    // que já vêm com a data de hoje para o recorte nascer válido.
    $('#filtro-resumo-periodo').addEventListener('change', evento => {
      const mostrar = evento.target.value === 'intervalo';
      if (mostrar) {
        const hoje = new Date();
        const iso = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
        if (!$('#filtro-resumo-de').value) $('#filtro-resumo-de').value = iso;
        if (!$('#filtro-resumo-ate').value) $('#filtro-resumo-ate').value = iso;
      }
      $('#filtro-resumo-intervalo').hidden = !mostrar;
      void carregar({ reset: true });
    });
    for (const id of ['filtro-resumo-de', 'filtro-resumo-ate']) {
      $('#' + id).addEventListener('change', () => void carregar({ reset: true }));
    }
    // Situação do resumo: qualquer caixa marcada recarrega a lista. "Todos"
    // desmarca as situações; marcar uma situação desmarca "Todos".
    $('#filtro-situacoes').addEventListener('change', evento => {
      const alvo = evento.target;
      if (!(alvo instanceof HTMLInputElement)) return;
      if (alvo.dataset.todos !== undefined) {
        // "Todos" não se desfaz sozinho: só sai quando uma situação é marcada.
        // Desmarcar a última situação devolve "Todos" (em `sincronizarTodos`).
        const haviaSituacao = situacoesSelecionadas().length > 0;
        alvo.checked = true;
        for (const caixa of document.querySelectorAll('#filtro-situacoes-opcoes input[type="checkbox"]:not([data-todos])')) caixa.checked = false;
        sincronizarTodos();
        if (haviaSituacao) void carregar({ reset: true });
        return;
      }
      sincronizarTodos();
      void carregar({ reset: true });
    });
    $('#filtro-situacoes-tentar').addEventListener('click', () => void carregarSituacoes());

    $('#limpar-filtros').addEventListener('click', limparFiltros);

    // Painel de filtros (antes era sempre visível)
    $('#abrir-filtros').addEventListener('click', () => {
      const painel = $('#painel-filtros');
      const abrir = painel.hidden;
      painel.hidden = !abrir;
      $('#abrir-filtros').setAttribute('aria-expanded', String(abrir));
    });

    // Um único disclosure para colunas, altura e fonte.
    const mostrarVisualizacao = abrir => {
      const painel = $('#painel-colunas');
      painel.hidden = !abrir;
      $('#abrir-colunas').setAttribute('aria-expanded', String(abrir));
      // Reabrir mostra a ordem vigente (ela pode ter mudado em outra tela).
      if (abrir) montarListaColunas();
    };
    $('#abrir-colunas').addEventListener('click', () => mostrarVisualizacao($('#painel-colunas').hidden));
    const fecharVisualizacao = () => {
      mostrarVisualizacao(false);
      $('#abrir-colunas').focus({ preventScroll: true });
    };
    $('#fechar-visualizacao').addEventListener('click', fecharVisualizacao);
    $('#painel-colunas').addEventListener('keydown', evento => {
      if (evento.key !== 'Escape') return;
      evento.preventDefault(); evento.stopPropagation(); fecharVisualizacao();
    });

    for (const botao of document.querySelectorAll('button[data-modo]')) {
      botao.addEventListener('click', () => aplicarModo(botao.dataset.modo));
    }

    for (const th of tabela.querySelectorAll('th[data-ordenacao]')) {
      th.querySelector('button').addEventListener('click', () => {
        const campo = th.dataset.ordenacao;
        direcao = campo === ordenacao && direcao === 'asc' ? 'desc' : 'asc';
        ordenacao = campo;
        try {
          sessionStorage.setItem('contextflow.biblioteca.ordem', JSON.stringify({ campo: ordenacao, direcao }));
        } catch { /* idem */ }
        void carregar({ reset: true, manterAviso: true });
      });
    }

    $('#selecionar-visiveis').addEventListener('click', () => void alternarResultados());
    $('#selecao-visivel').addEventListener('click', () => void alternarResultados());
    $('#limpar-selecao').addEventListener('click', () => {
      menuContexto?.fechar();
      selecao.limpar();
    });
    $('#colecao-destino').addEventListener('change', () => atualizarSelecao());
    $('#reimportar-selecao').addEventListener('click', () => void executar('reimportar'));
    $('#adicionar-colecao').addEventListener('click', () => void executar('colecao', [...selecionados], $('#colecao-destino').value));
    $('#desvincular-colecao').addEventListener('click', () => void executar('desvincular', [...selecionados], $('#filtro-colecao').value));

    $('#remover-selecao').addEventListener('click', () => solicitarRemocao([...selecionados]));
    $('#cancelar-remocao').addEventListener('click', () => $('#confirmar-remocao').close());
    $('#confirmar-remocao-botao').addEventListener('click', () => {
      const ids = confirmarIds.slice();
      $('#confirmar-remocao').close();
      void executar('remover', ids);
    });

    $('#nova-colecao').addEventListener('click', () => abrirNovaColecao());
    $('#cancelar-colecao').addEventListener('click', () => {
      acaoAposNovaColecao = null;
      $('#criar-colecao').close();
    });
    $('#criar-colecao').addEventListener('close', () => { acaoAposNovaColecao = null; });
    $('#formulario-colecao').addEventListener('submit', async evento => {
      evento.preventDefault();
      const botao = evento.target.querySelector('[type=submit]');
      botao.disabled = true;
      try {
        const colecao = await api('/api/colecoes', { method: 'POST', body: JSON.stringify({ titulo: $('#nome-colecao').value }) });
        // SPEC 2026-12-23: a aplicação atualiza árvore, opções e janela de uma
        // vez; a coleção nova vira o destino, como antes.
        const acaoPendente = acaoAposNovaColecao;
        acaoAposNovaColecao = null;
        await (aoAlterarColecoes ? aoAlterarColecoes() : carregarOpcoes());
        $('#colecao-destino').value = colecao.id;
        $('#nome-colecao').value = '';
        $('#criar-colecao').close();
        atualizarSelecao();
        if (acaoPendente) await acaoPendente(colecao);
      } catch (erro) {
        $('#erro-colecao').textContent = erro.message;
      } finally {
        botao.disabled = false;
      }
    });

    // Recolher a barra lateral inteira.
    //
    // O mesmo botão fica no topo: recolhida, sua área exibe a logo em
    // repouso e o ícone de expansão no hover/foco. Não depende de hover
    // para receber clique, toque ou ativação por teclado.
    const aplicarEstadoBarra = (recolhida) => {
      const app = document.querySelector('.aplicativo');
      const botao = $('#recolher-barra');
      app.dataset.barra = recolhida ? 'recolhida' : 'expandida';
      botao.setAttribute('aria-label', recolhida ? 'Expandir barra lateral' : 'Recolher barra lateral');
      botao.setAttribute('aria-expanded', recolhida ? 'false' : 'true');
      botao.title = recolhida ? 'Expandir barra lateral' : 'Recolher barra lateral';
    };
    aplicarEstadoBarra(document.querySelector('.aplicativo').dataset.barra === 'recolhida');

    // --- gaveta (modo <=900px) ------------------------------------------
    //
    // Abaixo de 900px a barra sai do fluxo. Até aqui não havia botão para
    // abri-la: o CSS previa `data-barra-mobile='aberta'`, mas ninguém
    // definia esse atributo e não existia gatilho. Quem abria numa janela
    // estreita ficava sem navegação.
    const appGaveta = document.querySelector('.aplicativo');
    const gavetaAberta = () => appGaveta.dataset.barraMobile === 'aberta';
    const fecharGaveta = () => {
      delete appGaveta.dataset.barraMobile;
      $('#abrir-menu-mobile')?.setAttribute('aria-expanded', 'false');
      const veu = $('#veu-mobile');
      if (veu) veu.hidden = true;
    };
    const abrirGaveta = () => {
      appGaveta.dataset.barraMobile = 'aberta';
      $('#abrir-menu-mobile')?.setAttribute('aria-expanded', 'true');
      const veu = $('#veu-mobile');
      if (veu) veu.hidden = false;
      // Foco vai para o primeiro item da navegação: quem usa teclado
      // atravessa a gaveta sem precisar redescobrir onde ela começa.
      $('.nav-item')?.focus({ preventScroll: true });
    };

    $('#abrir-menu-mobile')?.addEventListener('click', () => {
      if (gavetaAberta()) fecharGaveta();
      else abrirGaveta();
    });
    $('#veu-mobile')?.addEventListener('click', fecharGaveta);
    // Esc fecha a gaveta (sem interferir no painel de leitura, que trata o
    // próprio Esc e chama stopPropagation).
    document.addEventListener('keydown', (evento) => {
      if (evento.key === 'Escape' && gavetaAberta()) fecharGaveta();
    });
    // Escolher uma tela fecha a gaveta: o conteúdo já mudou.
    for (const item of document.querySelectorAll('.nav-item')) {
      item.addEventListener('click', () => { if (gavetaAberta()) fecharGaveta(); });
    }
    // Voltar ao desktop não deixa o estado de gaveta pendurado.
    matchMedia('(min-width: 901px)').addEventListener('change', (e) => {
      if (e.matches) fecharGaveta();
    });

    $('#recolher-barra').addEventListener('click', () => {
      const app = document.querySelector('.aplicativo');
      const recolhida = app.dataset.barra !== 'recolhida';
      aplicarEstadoBarra(recolhida);
      try {
        localStorage.setItem('contextflow.biblioteca.barra', recolhida ? 'recolhida' : 'expandida');
      } catch { /* idem */ }
      agendar();
    });
  }

  return {
    /**
     * Registra uma importação em andamento como linha provisória.
     *
     * `dados` = { trabalhoId, url, titulo?, tipo, chave? }. Devolve a chave
     * para o chamador atualizar/remover depois.
     *
     * A chave é `lote:<trabalhoId>` para playlist/lote (uma linha só, que
     * representa N vídeos) e `trabalho:<trabalhoId>` para vídeo único.
     * Deduplicação: registrar de novo a mesma chave substitui, não duplica —
     * protege contra duplo clique e contra o reload do painel de resumo.
     */
    adicionarProvisoria(dados) {
      const chave = dados.chave ?? `${dados.tipo === 'importar-video' ? 'trabalho' : 'lote'}:${dados.trabalhoId}`;
      const existente = provisorias.findIndex((p) => p.chave === chave);
      const nova = {
        chave,
        trabalhoId: dados.trabalhoId,
        tipo: dados.tipo ?? 'importar-video',
        url: dados.url ?? '',
        titulo: dados.titulo ?? null,
        canalNome: dados.canalNome ?? null,
        duracaoSegundos: Number.isFinite(dados.duracaoSegundos) ? dados.duracaoSegundos : null,
        miniaturaUrl: dados.miniaturaUrl ?? null,
        videoId: dados.videoId ?? null,
        estado: dados.estado ?? 'na-fila',
        fase: dados.fase ?? null,
        progresso: typeof dados.progresso === 'number' ? dados.progresso : null,
        erro: dados.erro ?? null,
        criadoEm: dados.criadoEm ?? new Date().toISOString(),
      };
      if (existente >= 0) provisorias[existente] = { ...provisorias[existente], ...nova };
      else provisorias = [nova, ...provisorias];
      linhasAtuais.delete(nova.videoId ?? chave);
      if (viewport.offsetParent !== null) viewport.scrollTop = 0;
      agendar();
      return chave;
    },

    /**
     * Atualiza uma provisória com o que o motor já sabe (título, miniatura,
     * videoId, fase, progresso). Não reordena nem rola a lista.
     */
    atualizarProvisoria(chave, mudancas) {
      const alvo = provisorias.find((p) => p.chave === chave);
      if (!alvo) return false;
      // Só redesenha se algo mudou de fato: o polling chama isto a cada
      // segundo, e redesenhar sempre invalidaria o cache de linha de graça.
      let mudou = false;
      for (const [campo, valor] of Object.entries(mudancas)) {
        if (valor === undefined) continue;
        if (alvo[campo] !== valor) { alvo[campo] = valor; mudou = true; }
      }
      if (!mudou) return false;
      linhasAtuais.delete(alvo.videoId ?? chave);
      agendar();
      return true;
    },

    /** Remove a provisória (falha, cancelamento ou fim da reconciliação). */
    removerProvisoria(chave) {
      const antes = provisorias.length;
      provisorias = provisorias.filter((p) => p.chave !== chave);
      if (provisorias.length !== antes) {
        agendar();
        return true;
      }
      return false;
    },

    /**
     * O filtro atual esconde este vídeo? A pergunta é feita ao motor com os
     * MESMOS parâmetros da lista mais `videoId`: a interface não reimplementa
     * a regra de filtro. Serve para avisar de um vídeo que acabou de entrar
     * sem limpar nada.
     */
    async videoEscondidoPeloFiltro(videoId) {
      const p = consulta();
      p.set('videoId', videoId);
      p.set('limite', '1');
      const resposta = await api(`/api/biblioteca?${p}`);
      return !(resposta.total > 0);
    },

    /**
     * Reconcilia com o registro definitivo: quando a API já devolve o vídeo,
     * a provisória equivalente sai (a deduplicação por `videoId` em
     * `itensVisiveis` também cobre o caso de o reload chegar antes).
     */
    reconciliarProvisorias() {
      if (!provisorias.length) return 0;
      const ids = new Set(itens.map((v) => v.id));
      const antes = provisorias.length;
      provisorias = provisorias.filter((p) => !(p.videoId && ids.has(p.videoId)));
      return antes - provisorias.length;
    },

    get provisorias() { return provisorias.map((p) => ({ ...p })); },

    /**
     * "Localizar vídeo" vindo da árvore lateral.
     *
     * Estratégia que NÃO cria estado paralelo: procura o vídeo na lista
     * carregada pelo id e, se ele estiver entre os itens, aplica a busca pelo
     * título exato e rola até a linha. Procurar por id (`busca` na API casa
     * título/URL) é o que a Biblioteca já sabe fazer; não há filtro novo.
     *
     * Se o vídeo não estiver na página atual (fora dos 500 primeiros), cai na
     * busca por título — que é o comportamento visível mais próximo de
     * "levar até o vídeo" sem inventar scroll infinito por id.
     */
    /** Marca na Biblioteca os ids indicados (todos devem estar carregados). */
    selecionarIds(ids) {
      const carregados = new Set(itens.map((v) => v.id));
      selecao.marcarVarios(ids.filter((id) => carregados.has(id)));
      linhasAtuais = new Map();
      renderizar();
      atualizarSelecao();
    },

    /** "Localizar vídeo" (árvore lateral): rola até a linha e a seleciona. */
    abrirVideo(video) { return irParaVideo(video, undefined, { selecionar: true }); },
    /** "Mostrar" (aviso de vídeo novo fora da área visível): rola até a linha. */
    irParaVideo,
    estaNaTela,
    /** Posição de um vídeo na lista carregada (-1 quando não está nela). */
    posicaoNaLista,
    /** Vídeos novos ou alterados, inseridos no lugar certo sem recarregar a lista. */
    inserirVideos,
    /** Resumo concluído: só a linha do vídeo é atualizada. */
    atualizarAposResumo,
    /** Marca o vídeo como lido/não lido a partir da linha. */
    definirLido,
    /** Aplica na lista o estado de leitura gravado pelo motor (painel de leitura). */
    aplicarLido,
    /**
     * Marca o resumo em cache dos vídeos como obsoleto (nova versão, fixação,
     * remoção) e volta a ler só as linhas da janela. O texto anterior fica na
     * tela até a nova leitura chegar; a rolagem volta ao topo se a versão
     * mudar.
     */
    invalidarResumos,
    /** Menu de contexto de um vídeo; a lateral reutiliza o mesmo caminho. */
    abrirMenuContexto,
    ligar,
    carregar,
    carregarOpcoes,
    carregarSituacoes,
    recarregarOpcoes: carregarOpcoes,
    /** Usado pela árvore para selecionar filtros e recarregar. */
    aplicarFiltro(parametro, valor) {
      const mapa = { estado: 'filtro-estado', canalId: 'filtro-canal', playlistId: 'filtro-playlist', colecaoId: 'filtro-colecao' };
      const id = mapa[parametro];
      if (!id) return;
      if (parametro !== 'estado') limparRecortesOrganizacao();
      $('#' + id).value = valor ?? '';
      void carregar({ reset: true });
    },
    /** Recorte por data vindo da árvore; substitui os demais recortes da árvore. */
    aplicarIntervaloData(inicio, fim) {
      limparRecortesOrganizacao();
      intervaloData = inicio && fim ? { inicio, fim } : null;
      void carregar({ reset: true });
    },
    limparRecortesOrganizacao,
    limparFiltros,
    get estado() {
      return { total, itens, selecionados: [...selecionados], modo };
    },
  };
}
