import { criarBiblioteca } from './biblioteca.js';
import { criarPainel } from './painel-leitura.js';
import { criarArvore } from './arvore-organizacao.js';
import { criarAdicionarLink } from './adicionar-link.js';
import { lembrarExpansao, mensagemLote } from './importar-lote.js';
import { criarResumosUI, motorDesatualizado } from './resumos.js';
import { criarTrabalhos } from './trabalhos.js';
import { criarAcompanhamento } from './acompanhamento.js';
import { criarClientePrevia } from './previa-resumo.js';
import { desenharAtividadeBiblioteca } from './faixa-atividade.js';
import { criarImportacaoUI } from './importacao-ui.js';
import { criarEntradasBiblioteca } from './entradas-biblioteca.js';
import { criarLinhasProvisorias } from './linhas-provisorias.js';
import { criarArmazenamentoNotificacoes } from './notificacoes-armazenamento.js';
import { criarPainelNotificacoes } from './notificacoes-painel.js';
import { criarEventosNotificacoes } from './notificacoes-eventos.js';
import { criarMenuContexto } from './menu-contexto.js';

/**
 * Interface do ContextFlow — camada de apresentação.
 *
 * Regra: a interface NUNCA é dona dos dados. Ela pede ao motor e reconcilia o que
 * voltou. Nada aqui simula um recurso ausente: quando o motor informa que um módulo
 * está pendente, a tela diz isso em vez de fingir funcionamento.
 *
 * F5-UI: a antiga tela "Leitura" foi absorvida pela Biblioteca — a leitura
 * acontece na linha (principal) e no painel sobreposto (complementar).
 */

const estado = {
  tela: 'biblioteca',
  ultimoStatus: null,
  pendentes: new Set(),
};

const $ = (seletor) => document.querySelector(seletor);
const $$ = (seletor) => [...document.querySelectorAll(seletor)];

/** Chamada única ao motor: trata o envelope {ok,dados} / {ok,erro}. */
async function api(caminho, opcoes = {}) {
  const resposta = await fetch(caminho, {
    headers: { 'content-type': 'application/json' },
    ...opcoes,
  });
  let corpo;
  try {
    corpo = await resposta.json();
  } catch {
    throw new Error(`Resposta inválida do motor (HTTP ${resposta.status})`);
  }
  if (!corpo || corpo.ok !== true) {
    const erro = corpo?.erro ?? { codigo: 'desconhecido', mensagem: `HTTP ${resposta.status}` };
    const falha = new Error(erro.mensagem);
    falha.codigo = erro.codigo;
    throw falha;
  }
  return corpo.dados;
}

/* ------------------------------------------------------------- status ---- */

function pintarStatus(motor) {
  const ponto = $('.ponto');
  const texto = $('.status-texto');
  const versao = $('#versao');

  if (motor) {
    ponto.dataset.estado = 'ok';
    texto.textContent = 'Motor conectado';
    versao.textContent = `v${motor.versao} · ${motor.plataforma}`;
    $('#atividade-global').textContent = motor.importacoesAtivas
      ? `${motor.importacoesAtivas} importações em andamento`
      : '';
  } else {
    ponto.dataset.estado = 'erro';
    texto.textContent = 'Motor indisponível';
  }
}

async function verificarMotor() {
  try {
    const saude = await api('/api/saude');
    estado.ultimoStatus = saude;
    pintarStatus(saude);
    return saude;
  } catch {
    pintarStatus(null);
    return null;
  }
}

/* ----------------------------------------------------------- navegação ---- */

const TELAS = ['biblioteca', 'importacoes', 'configuracoes'];

function mostrarTela(nome) {
  // #leitura era uma tela própria; link antigo não pode quebrar.
  if (nome === 'leitura') nome = 'biblioteca';
  if (!TELAS.includes(nome)) nome = 'biblioteca';

  estado.tela = nome;
  document.body.dataset.telaAtual = nome;
  $$('.nav-item').forEach((botao) => {
    const ativo = botao.dataset.aba === nome;
    botao.classList.toggle('ativo', ativo);
    botao.setAttribute('aria-current', ativo ? 'page' : 'false');
  });
  $$('.tela').forEach((tela) => {
    tela.hidden = tela.dataset.telaNome !== nome;
  });
  // A tela é refletida na URL para deep-link e para o teste E2E não depender de ordem.
  history.replaceState(null, '', `#${nome}`);

  // Cada tela busca o que precisa ao ser aberta: a Biblioteca reflete a última
  // importação sem exigir recarregar a página. A promise é devolvida para
  // quem precisa esperar a lista (ex.: "Abrir na Biblioteca").
  if (nome === 'biblioteca') {
    // Vídeo novo avisado como "fora da área visível" pode já estar à vista
    // quando o usuário volta para a Biblioteca.
    return carregarBiblioteca().then(() => { entradasUI.conferirVisiveis(); });
  }
  if (nome === 'importacoes') {
    void importacaoUI.carregarDiagnostico();
    void carregarTrabalhos();
  }
}

function telaDaUrl() {
  const nome = location.hash.replace('#', '');
  return TELAS.includes(nome) ? nome : 'biblioteca';
}

/* ---------------------------------------------------------- biblioteca ---- */

let painelUI; // declarado depois de bibliotecaUI ficar disponível para os callbacks
/*
 * Leitura única de catálogo e preferência de estilo (SPEC
 * f6-estilo-padrao-e-selecao-resumos). `resumosUI` é criado mais abaixo; o
 * acesso é sempre em chamada, depois da inicialização.
 */
const estilosUI = { garantir: opcoes => resumosUI.garantirEstilos(opcoes) };
// Uma única instância compartilhada pela grade e pela lateral; os dois módulos
// continuam donos de suas ações e callbacks.
const menuContextoUI = criarMenuContexto();
const bibliotecaUI = criarBiblioteca({
  api,
  aoEnfileirar: (id) => acompanharPendente(id),
  aoAbrirPainel: (videoId) => painelUI?.abrir(videoId),
  // "Limpar filtros" também tira a marcação do nó da barra lateral.
  aoLimparFiltros: () => arvoreUI.limparSelecao(),
  // Trocar filtro/ordenação/busca: um aviso de "vídeo escondido pelo filtro"
  // deixa de valer — o usuário acabou de escolher o que quer ver.
  aoMudarFiltros: () => entradasUI.fecharAviso(),
  // SPEC 2026-12-23: quem muda uma coleção avisa a aplicação, que atualiza
  // árvore, opções da Biblioteca e janela "Adicionar link" de uma vez.
  aoAlterarColecoes: opcoes => sincronizarColecoes(opcoes),
  // A Biblioteca informa o estilo: o padrão na ação principal, a escolha
  // pontual quando vem da seta.
  aoResumir: (ids, opcoes) => resumosUI.abrir(ids, opcoes),
  estilos: estilosUI,
  menuContexto: menuContextoUI,
});

let timerArvore = null;
/**
 * A árvore lateral (meses, canais, playlists, coleções) muda quando vídeos
 * entram ou saem — não quando um resumo termina. Relida uma vez por rajada.
 */
function agendarArvore() {
  clearTimeout(timerArvore);
  timerArvore = setTimeout(() => { timerArvore = null; void arvoreUI.carregar(); }, 1500);
}

async function carregarBiblioteca() {
  await Promise.all([bibliotecaUI.carregar(), bibliotecaUI.carregarOpcoes(), bibliotecaUI.carregarSituacoes()]);
}

/**
 * Fonte única de atualização das coleções na interface (SPEC 2026-12-23).
 *
 * Árvore "Minhas coleções", filtro e bloco "Coleções" da Biblioteca e janela
 * "Adicionar link" mostram a mesma lista; nenhum desses módulos chama outro.
 * Quem muda uma coleção chama esta função.
 *
 * `vinculos: true` = os vídeos mudaram de coleção (esvaziar, excluir): as
 * linhas da Biblioteca mostram "N coleções" e a lista pode estar filtrada por
 * aquela coleção, então a lista é relida. Criar e renomear não mudam linha
 * nenhuma e não tocam na lista.
 */
async function sincronizarColecoes({ vinculos = false } = {}) {
  await Promise.all([
    bibliotecaUI.carregarOpcoes(),
    arvoreUI.carregar({ recarregarColecoes: true }),
    adicionarLinkUI.atualizarColecoes(),
  ]);
  if (vinculos) await bibliotecaUI.carregar();
}

/*
 * Cartão de acompanhamento: criado antes de resumos/fila porque os dois o
 * usam para "não tirar o usuário da tela". `aoMudar` força um ciclo imediato
 * da fila depois de cancelar/repetir — sem isso, o botão só refletiria o novo
 * estado no próximo segundo do polling.
 */
/*
 * Prévia ao vivo da geração de resumo (SPEC 2026-12-21): um cliente de
 * polling, dois consumidores — a área RESUMO do painel e o cartão de
 * Acompanhamento. Mais ninguém consulta a prévia.
 */
const previaUI = criarClientePrevia({ api });

const acompanhamentoUI = criarAcompanhamento({
  api,
  $,
  previa: previaUI,
  aoIrParaImportacoes: () => mostrarTela('importacoes'),
  aoMudar: (id) => {
    /*
     * Repetir pelo cartão devolve o trabalho à fila. Se um ciclo da fila já
     * estava em andamento, a leitura que chega é a de antes do clique: sem
     * marcar o trabalho como recém-ativado, o acompanhamento pararia ali e a
     * conclusão passaria despercebida (prévia do resumo desatualizada).
     */
    trabalhosUI.esperarAtivo(id);
    return carregarTrabalhos();
  },
});
let restaurarAcompanhamento = true;

const painelUIReal = criarPainel({
  api,
  aoResumir: (id, opcoes) => resumosUI.abrir([id], opcoes),
  aoHistorico: (id, opcoes) => resumosUI.abrirHistorico(id, opcoes),
  // Fixar ou desafixar uma versão muda o que a grade mostra (texto e
  // "Resumo em"): descartar a prévia e redesenhar a linha.
  aoFixar: videoId => bibliotecaUI.atualizarAposResumo(videoId),
  // Leitura marcada no painel: a linha da Biblioteca acompanha (SPEC f8, fatia 2).
  aoMudarLido: (videoId, lidoEm) => bibliotecaUI.aplicarLido(videoId, lidoEm),
  estilos: estilosUI,
  previa: previaUI,
});
painelUI = painelUIReal;

const arvoreUI = criarArvore({
  api,
  aoFiltrar: (parametro, valor) => {
    if (parametro === 'dataImportacao') {
      // A árvore de datas usa o filtro de intervalo da API (aditivo na F5-UI).
      bibliotecaUI.aplicarIntervaloData(valor.inicio, valor.fim);
      return;
    }
    bibliotecaUI.aplicarFiltro(parametro, valor);
  },
  aoLimpar: () => bibliotecaUI.limparFiltros(),
  aoLimparOrganizacao: () => {
    bibliotecaUI.limparRecortesOrganizacao({ avisarArvore: true });
    bibliotecaUI.carregar({ reset: true });
  },
  // SPEC 2026-12-23: criar, renomear, esvaziar e excluir passam pela fonte única.
  aoAlterarColecoes: opcoes => sincronizarColecoes(opcoes),
  /**
   * "Localizar vídeo" a partir da lateral.
   *
   * Quando `video` vem nulo e `selecionarListados` está preenchido, é a ação
   * "Selecionar visíveis" da seção Todos os vídeos: marca na Biblioteca os
   * ids listados ali. Os dois caminhos usam a MESMA fonte (a lista já
   * carregada); nenhum cria filtro ou registro paralelo.
   */
  aoAbrirVideo: (video, opcoes) => {
    if (video) bibliotecaUI.abrirVideo(video);
    else if (opcoes?.selecionarListados) bibliotecaUI.selecionarIds(opcoes.selecionarListados);
  },
  aoAbrirMenuVideo: (video, opcoes) => bibliotecaUI.abrirMenuContexto(video, opcoes),
  menuContexto: menuContextoUI,
});

const entradasUI = criarEntradasBiblioteca({
  api,
  $,
  bibliotecaUI,
  painelUI,
  mostrarTela,
  aoEntrarVideos: () => agendarArvore(),
});

const provisoriasUI = criarLinhasProvisorias({
  api,
  $,
  bibliotecaUI,
  arvoreUI,
  // SPEC 2026-12-23: o vínculo feito quando a importação termina também passa
  // pela fonte única das coleções.
  aoAlterarColecoes: () => sincronizarColecoes(),
  anunciarVideos: entradasUI.registrarVideos,
  // SPEC f8, fatia 3: vídeo que já estava na Biblioteca, com ação para abrir.
  avisarJaExistente: dados => entradasUI.avisarJaExistente(dados),
});

const adicionarLinkUI = criarAdicionarLink({
  api,
  estilos: estilosUI,
  aoAceitarLote: trabalho => {
    acompanharPendente(trabalho.id);
    acompanhamentoUI.acompanhar([trabalho.id]);
    const saida = $('#resultado-biblioteca');
    saida.dataset.tipo = 'pendente';
    saida.textContent = mensagemLote(trabalho.lote);
    void carregarTrabalhos();
  },
  aoAceitar: async ({ trabalhoId, tipo, url, colecaoId, titulo, videoId, video }) => {
    /*
     * Dois desfechos possíveis, e a interface não mente sobre nenhum:
     *
     *  A) a rota respondeu com o vídeo (caso atual) — o vídeo JÁ existe. A
     *     provisória nasce concluída só para dar o feedback imediato de
     *     "entrou", e é removida no mesmo ciclo, com a Biblioteca recarregada.
     *     Isto é o que o pedido chama de feedback imediato: linha na tela,
     *     sem esperar a próxima pintura.
     *  B) a rota respondeu 202 com um trabalho — a provisória acompanha a fila
     *     até o vídeo existir (fluxo de polling em `provisoriasUI.sincronizar`).
     */
    if (video?.id) {
      if (estado.tela !== 'biblioteca') mostrarTela('biblioteca');
      // Coleção: agora é possível vincular, porque o vídeo existe. Corrigido o
      // contrato (`{ videoIds: [...] }`) e a falha passa a ser visível.
      if (colecaoId) {
        try {
          await api(`/api/colecoes/${encodeURIComponent(colecaoId)}/videos`, {
            method: 'POST',
            body: JSON.stringify({ videoIds: [video.id] }),
          });
        } catch (erro) {
          $('#resultado-biblioteca').textContent =
            `Vídeo importado, mas não entrou na coleção: ${erro.message}`;
        }
      }
      $('#resultado-biblioteca').dataset.tipo = 'ok';
      $('#resultado-biblioteca').textContent = `“${video.titulo ?? titulo ?? 'Vídeo'}” importado e adicionado à Biblioteca.`;
      await carregarBiblioteca();
      await carregarTrabalhos();
      void sincronizarColecoes();
      return;
    }

    if (!trabalhoId) {
      $('#resultado-biblioteca').dataset.tipo = 'erro';
      $('#resultado-biblioteca').textContent = 'O motor aceitou a importação, mas não informou vídeo nem trabalho. Veja Importações.';
      await carregarTrabalhos();
      return;
    }

    acompanharPendente(trabalhoId);
    acompanhamentoUI.acompanhar([trabalhoId]);
    provisoriasUI.seguir({ trabalhoId, tipo, url, titulo, videoId, colecaoId });
    $('#resultado-biblioteca').dataset.tipo = 'pendente';
    $('#resultado-biblioteca').textContent = 'Importação na fila. A linha provisória está no topo da Biblioteca.';
    if (estado.tela !== 'biblioteca') mostrarTela('biblioteca');
    await carregarTrabalhos();
    await carregarBiblioteca();
  },
});
const resumosUI = criarResumosUI({ api, aoSalvar: () => void carregarConfiguracoes(), aoEnfileirar: async (resultado, contexto) => {
  /*
   * Antes: `mostrarTela('importacoes')` — o usuário era ARRANCADO da leitura
   * só por ter pedido um resumo. Agora:
   *   - permanece onde estava;
   *   - o cartão de acompanhamento mostra fila/execução e permite cancelar;
   *   - a Biblioteca se atualiza sozinha quando cada trabalho termina.
   * Importações continua acessível, como opção (botão no cartão).
   */
  for (const t of resultado.trabalhos) acompanharPendente(t.id);
  // Pedido feito pelo painel: o painel continua aberto e a aba mostra
  // "na fila"/"em execução" até terminar. Pedido pela grade: nada a fechar.
  if (painelUI?.aberto) painelUI.acompanharResumos(resultado, contexto);
  $('#resultado-biblioteca').textContent = `${resultado.trabalhos.length} trabalho(s) de resumo; ${resultado.reutilizados.length} já pronto(s); ${resultado.ignorados.length} ignorado(s).`;
  if (resultado.trabalhos.length) {
    acompanhamentoUI.acompanhar(resultado.trabalhos.map(t => ({ id: t.id, tipo: 'gerar-resumo' })));
    await carregarTrabalhos();
  } else {
    await carregarBiblioteca();
  }
} });

/*
 * Versão: a interface vem do disco e o motor é o processo. Quando não são da
 * mesma versão, o usuário precisa saber antes de tentar gerar um resumo — foi
 * assim que as opções de estilo "sumiram" (motor antigo, interface nova).
 */
if (motorDesatualizado()) {
  const faixa = $('#aviso-versao');
  if (faixa) faixa.hidden = false;
}

/* --------------------------------------------------------- importações ---- */

/*
 * Limpeza do histórico de importações.
 *
 * Três ações que parecem uma e não são:
 *  - limpar histórico  = apagar o REGISTRO da tarefa (aqui);
 *  - cancelar          = interromper a tarefa, mantendo o vídeo;
 *  - remover da biblioteca = apagar vídeo + transcrição + resumo (outra tela).
 *
 * A tela diz isso por extenso antes de confirmar, e o servidor recusa limpar
 * trabalho ativo embora a UI já não ofereça essa opção.
 */
const CATEGORIAS_HISTORICO = [
  { id: 'falhou', rotulo: 'Falhas' },
  { id: 'cancelado', rotulo: 'Cancelados' },
  { id: 'concluido', rotulo: 'Concluídos' },
];

function ligarLimpezaHistorico() {
  const painel = $('#painel-limpeza-historico');
  const abrir = $('#abrir-limpeza-historico');
  const confirmar = $('#confirmar-limpeza-historico');
  const aviso = $('#limpeza-aviso');
  const categorias = $('#limpeza-categorias');

  const marcarAviso = (texto, tipo = '') => {
    if (!aviso) return;
    aviso.textContent = texto;
    if (tipo) aviso.dataset.tipo = tipo;
    else delete aviso.dataset.tipo;
  };

  const selecionadas = () => [...categorias.querySelectorAll('input[type="checkbox"]:checked')]
    .map(c => c.value);

  /*
   * Atualiza botão e aviso.
   *
   * `manterAviso` existe porque, depois de limpar, a lista de categorias é
   * recarregada (as quantidades mudam e a seleção sai). Sem essa flag, este
   * caminho sobrescrevia o "N registros removidos" por "Nenhum registro
   * selecionado" — o usuário via a ação como se não tivesse feito nada.
   */
  const atualizarBotao = ({ manterAviso = false } = {}) => {
    const total = selecionadas().reduce((soma, id) => {
      const campo = categorias.querySelector(`input[value="${id}"]`);
      return soma + Number(campo?.dataset.contagem ?? 0);
    }, 0);
    confirmar.disabled = total === 0;
    confirmar.textContent = total === 1
      ? 'Limpar 1 registro'
      : `Limpar ${total} registros`;
    if (manterAviso) return;
    marcarAviso(total === 0
      ? 'Nenhum registro selecionado.'
      : 'Serão removidos só os registros da lista de tarefas. Vídeos, transcrições e resumos continuam na Biblioteca.');
  };

  async function carregarContagens({ manterAviso = false } = {}) {
    categorias.replaceChildren();
    if (!manterAviso) marcarAviso('Contando registros…');
    try {
      const resumo = await api('/api/trabalhos/historico/resumo');
      for (const categoria of CATEGORIAS_HISTORICO) {
        const quantidade = Number(resumo?.[categoria.id] ?? 0);
        const rotulo = document.createElement('label');
        const caixa = document.createElement('input');
        caixa.type = 'checkbox';
        caixa.value = categoria.id;
        caixa.dataset.contagem = String(quantidade);
        // Categoria vazia não pode ser escolhida: um "Limpar 0 registros" não
        // informa nada e parece defeito.
        caixa.disabled = quantidade === 0;
        caixa.addEventListener('change', atualizarBotao);
        const nome = document.createElement('span');
        nome.textContent = categoria.rotulo;
        const contagem = document.createElement('span');
        contagem.className = 'contagem';
        contagem.textContent = String(quantidade);
        rotulo.append(caixa, nome, contagem);
        categorias.append(rotulo);
      }
      if (resumo?.ativo) {
        const nota = document.createElement('p');
        nota.className = 'painel-nota';
        nota.textContent = `${resumo.ativo} tarefa(s) em andamento não entram na limpeza.`;
        categorias.append(nota);
      }
      if (resumo?.repetido) {
        const nota = document.createElement('p');
        nota.className = 'painel-nota';
        nota.textContent = `${resumo.repetido} importação(ões) foram refeitas e têm mais de uma tentativa registrada; limpar o histórico remove todas as entradas dessas tarefas.`;
        categorias.append(nota);
      }
      atualizarBotao({ manterAviso });
    } catch (erro) {
      marcarAviso(`Não foi possível contar o histórico: ${erro.message}`, 'erro');
    }
  }

  abrir?.addEventListener('click', () => {
    const vaiAbrir = painel.hidden;
    painel.hidden = !vaiAbrir;
    abrir.setAttribute('aria-expanded', String(vaiAbrir));
    if (vaiAbrir) {
      void carregarContagens();
      // Foco no primeiro controle: a ação precisa ser confirmada, então o
      // teclado já entra no lugar certo.
      categorias.querySelector('input:not(:disabled)')?.focus();
    }
  });

  $('#cancelar-limpeza-historico')?.addEventListener('click', () => {
    painel.hidden = true;
    abrir.setAttribute('aria-expanded', 'false');
    abrir.focus();
  });

  confirmar?.addEventListener('click', async () => {
    const estados = selecionadas();
    if (!estados.length) return;
    // Confirmação explícita: a operação é destrutiva, ainda que só do registro.
    const total = estados.reduce((soma, id) => soma + Number(
      categorias.querySelector(`input[value="${id}"]`)?.dataset.contagem ?? 0), 0);
    const rotulos = estados.map(id => CATEGORIAS_HISTORICO.find(c => c.id === id)?.rotulo.toLowerCase());
    if (!window.confirm(`Remover ${total} registro(s) do histórico (${rotulos.join(', ')})?\n\nVídeos, transcrições e resumos não serão apagados.`)) return;

    const rotuloOriginal = confirmar.textContent;
    confirmar.disabled = true;
    confirmar.textContent = 'Limpando…';
    try {
      const resultado = await api('/api/trabalhos/historico', {
        method: 'DELETE',
        body: JSON.stringify({ estados }),
      });
      marcarAviso(
        resultado.removidos
          ? `${resultado.removidos} registro(s) removidos do histórico. A Biblioteca não mudou.`
          : 'Nada para remover nessas categorias.',
        'sucesso',
      );
      // `manterAviso: true` preserva a confirmação de sucesso na tela.
      await carregarContagens({ manterAviso: true });
      await carregarTrabalhos();
    } catch (erro) {
      marcarAviso(`Não foi possível limpar: ${erro.message}`, 'erro');
      confirmar.disabled = false;
      confirmar.textContent = rotuloOriginal;
    }
  });
}

const importacaoUI = criarImportacaoUI({
  api,
  $,
  acompanharPendente,
  carregarTrabalhos,
});

/**
 * A interface acabou de enfileirar um trabalho e precisa saber quando ele
 * termina — mesmo que ele termine antes de o primeiro ciclo da fila o ver em
 * andamento (importação instantânea, vídeo já existente). `pendentes` mantém o
 * polling; a marcação em `trabalhos.js` garante a reconciliação da conclusão.
 */
function acompanharPendente(id) {
  estado.pendentes.add(id);
  trabalhosUI.esperarAtivo(id);
}

/*
 * A tabela de Importações vive em `js/trabalhos.js`.
 *
 * `carregarTrabalhos` continua existindo com o mesmo nome porque é chamada em
 * vários pontos deste arquivo (navegação, janela Adicionar link, resumos,
 * limpeza, polling). Manter a costura aqui evita espalhar `trabalhosUI.carregar()`
 * por toda parte e deixa um único lugar para reações pós-carregamento.
 */
const trabalhosUI = criarTrabalhos({
  api,
  $,
  aoAbrirNaBiblioteca: videoId => { void entradasUI.abrirNaBiblioteca(videoId); },
  idsAcompanhados: () => [...acompanhamentoUI.ids, ...provisoriasUI.ids()],
  aoRemoverAcompanhado: id => {
    acompanhamentoUI.remover(id);
    estado.pendentes.delete(id);
    provisoriasUI.remover(id);
  },
  // Um trabalho terminou: a Biblioteca muda só no que o trabalho tocou
  // (SPEC f8, fatia 1) — sem recarregar a lista inteira.
  aoConcluir: async (t) => {
    estado.pendentes.delete(t.id);
    importacaoUI.mostrarResultadoTrabalho(t);
    if (t.tipo === 'gerar-resumo') {
      // Resumo concluído: só a linha do vídeo.
      await bibliotecaUI.atualizarAposResumo(t.videoId);
    } else {
      const acompanhado = await provisoriasUI.reconciliar(t);
      if (!acompanhado) {
        // Importação fora da janela "Adicionar link": o vídeo entra na lista
        // como qualquer outro. Sem vídeo na Biblioteca, nada muda.
        const videoId = t.estado === 'concluido' ? (t.videoId ?? t.resultado?.video?.id ?? null) : t.videoIdBiblioteca;
        if (videoId) await entradasUI.registrarVideos([{ videoId, titulo: t.resultado?.video?.titulo ?? t.titulo }]);
      }
    }
    // O motor criou a notificação na mesma transação que terminou o trabalho.
    void notificacoesEventos.sincronizar();
    if (['importar-playlist', 'importar-lote'].includes(t.tipo)) {
      // Os últimos itens podem ter entrado entre dois ciclos da fila.
      await entradasUI.anunciarEntradas([t]);
      entradasUI.esquecer(t.id);
    }
    if (t.tipo !== 'gerar-resumo') agendarArvore();
  },
  aoMudarAtivos: (ativos, acompanhados) => {
    if (restaurarAcompanhamento) {
      restaurarAcompanhamento = false;
      acompanhamentoUI.restaurarAtivos(ativos);
    }
    desenharAtividadeBiblioteca($, ativos, acompanhados);
    acompanhamentoUI.absorver(acompanhados);
    void provisoriasUI.sincronizar(ativos);
    void entradasUI.anunciarEntradas(ativos);
    // Reconciliação de segurança: se o vídeo já entrou na API por outro
    // caminho (reload, outra aba), a provisória equivalente sai.
    if (bibliotecaUI.reconciliarProvisorias() > 0) void carregarBiblioteca();
  },
});

async function carregarTrabalhos() {
  await trabalhosUI.carregar();
  // A reconciliação de `estado.pendentes` fica com o módulo; aqui só sobra o
  // aviso de erro limpo, que é específico desta tela.
  const erro = $('#erro-trabalhos');
  if (erro) erro.textContent = '';
}

/* --------------------------------------------------------- notificações ---- */

/*
 * Sino, lista e regras de abertura (SPEC f7, item 3). A notificação nasce no
 * motor, na transição terminal do trabalho; a interface só lê a lista, marca
 * como lida, navega e aplica a preferência. `abrirVideo` e `abrirTrabalho`
 * devolvem `true` só quando a navegação termina com sucesso — é o que decide
 * se "Remover após abrir" pode remover.
 */
const notificacoesArmazenamento = criarArmazenamentoNotificacoes({ api });
const notificacoesPainel = criarPainelNotificacoes({
  $,
  armazenamento: notificacoesArmazenamento,
  aoAbrir: (notificacao, destino) => notificacoesEventos.abrir(notificacao, destino),
  aoRemover: id => notificacoesEventos.remover(id),
  aoLimpar: () => notificacoesEventos.limpar(),
  aoSincronizar: () => notificacoesEventos.sincronizar(),
  aoCarregarMais: () => notificacoesEventos.carregarMais(),
  aoTrocarGrupo: grupo => notificacoesEventos.trocarGrupo(grupo),
});
const notificacoesEventos = criarEventosNotificacoes({
  armazenamento: notificacoesArmazenamento,
  painel: notificacoesPainel,
  abrirVideo: videoId => entradasUI.abrirNaBiblioteca(videoId),
  abrirTrabalho: async trabalhoId => {
    mostrarTela('importacoes');
    return trabalhosUI.revelar(trabalhoId);
  },
});

/* -------------------------------------------------------- configurações ---- */

const ROTULOS_CONFIG = {
  tema: 'Tema',
  pastaDados: 'Pasta de dados',
  provedorResumo: 'Provedor de resumo',
  modeloResumo: 'Modelo',
  promptResumo: 'Prompt',
  estiloPadraoResumo: 'Estilo padrão de resumo',
};

async function carregarConfiguracoes() {
  const lista = $('#lista-config');
  try {
    const prefs = await api('/api/configuracoes');
    const linhas = [];
    for (const [chave, valor] of Object.entries(prefs)) {
      const dt = document.createElement('dt');
      dt.textContent = ROTULOS_CONFIG[chave] ?? chave;
      const dd = document.createElement('dd');
      // O motor guarda o ID estável; a lista mostra o rótulo do catálogo
      // quando ele já foi lido (e o próprio ID, se ainda não foi).
      dd.textContent = valor === null || valor === ''
        ? 'Não definido'
        : chave === 'estiloPadraoResumo' ? resumosUI.rotuloEstilo(String(valor)) : String(valor);
      linhas.push(dt, dd);
    }
    lista.replaceChildren(...linhas);
  } catch (erro) {
    const dd = document.createElement('dd');
    dd.textContent = erro.message;
    lista.replaceChildren(dd);
  }
}

/* --------------------------------------------------- reparo de miniaturas ---- */

/**
 * Reparo em lote das capas (F6-B, D-2).
 *
 * Três decisões que o relatório precisa deixar visíveis:
 *
 *  1. O botão fica desabilitado durante a operação com texto que diz o que
 *     está acontecendo. Não se troca o conteúdo da tela nem se abre outro
 *     painel — o usuário continua onde estava (o app não arranca ninguém do
 *     lugar ao enfileirar trabalho).
 *  2. O resultado é um texto com números reais: recuperadas, falhas e o motivo
 *     agrupado. "Concluído" sem número é o que a spec proíbe.
 *  3. Recarregar a biblioteca é necessário porque a miniatura recuperada muda
 *     a lista — mas só ao final.
 */
function ligarReparoMiniaturas() {
  const botao = $('#miniaturas-reparar');
  const forcar = $('#miniaturas-forcar');
  const saida = $('#miniaturas-reparo-resultado');
  if (!botao || !saida) return;

  botao.addEventListener('click', async () => {
    const rotulo = botao.textContent;
    botao.disabled = true;
    if (forcar) forcar.disabled = true;
    botao.textContent = 'Reparando…';
    saida.dataset.tipo = '';
    saida.textContent = 'Procurando capas faltantes. Isso pode levar alguns segundos.';

    try {
      const resultado = await api('/api/miniaturas/reparar', {
        method: 'POST',
        body: JSON.stringify({ forcar: Boolean(forcar?.checked) }),
      });
      const linha = resumoDoReparo(resultado);
      saida.textContent = linha;
      saida.dataset.tipo = resultado.recuperados > 0 ? 'sucesso' : 'neutro';
      // Motivos agrupados: o usuário vê o padrão ("sem miniatura", "sem
      // candidato") em vez de uma lista de ids que não significam nada para ele.
      if (resultado.falhas?.length) {
        // O `<p>` é `role="status"`: inserir texto antes da lista mantém o
        // anúncio com uma frase completa, em vez de números soltos.
        const resumo = document.createElement('p');
        resumo.className = 'reparo-resumo';
        resumo.textContent = linha;
        saida.textContent = '';
        saida.append(resumo);
        const lista = document.createElement('ul');
        lista.className = 'reparo-motivos';
        for (const [motivo, quantidade] of agruparMotivos(resultado.falhas)) {
          const item = document.createElement('li');
          item.textContent = `${quantidade} ${quantidade === 1 ? 'vídeo' : 'vídeos'}: ${motivo}`;
          lista.append(item);
        }
        saida.append(lista);
      }
      if (resultado.recuperados > 0) {
        await carregarBiblioteca();
        // A miniatura só aparece depois de redesenhar; a Biblioteca é a tela
        // onde o efeito é visível, então é lá que se confere o resultado.
      }
    } catch (erro) {
      saida.dataset.tipo = 'erro';
      saida.textContent = `Não foi possível reparar: ${erro.message}`;
    } finally {
      botao.disabled = false;
      if (forcar) forcar.disabled = false;
      botao.textContent = rotulo;
    }
  });
}

/** Texto do relatório. Separado para poder ser testado sem browser. */
function resumoDoReparo(resultado) {
  const total = Number(resultado?.total ?? 0);
  const recuperados = Number(resultado?.recuperados ?? 0);
  const falhas = Number(resultado?.falhas?.length ?? 0);
  if (total === 0) return 'Nada a reparar: todas as capas já estão carregadas.';
  if (falhas === 0) return `Pronto: ${recuperados} de ${total} ${recuperados === 1 ? 'capa recuperada' : 'capas recuperadas'}.`;
  const alvo = total === 1 ? 'vídeo analisado' : 'vídeos analisados';
  return `${recuperados} ${recuperados === 1 ? 'capa recuperada' : 'capas recuperadas'} de ${total} ${alvo}; ${falhas} sem recuperação.`;
}

/**
 * Motivo técnico → frase para o usuário.
 *
 * "fetch failed" é o texto do Node quando não há rede ou o host não responde;
 * mostrado cru, parece defeito do app. Cada motivo conhecido ganha uma frase
 * que diz o que fazer, e o desconhecido passa direto (não se inventa causa).
 */
const MOTIVOS_LEGIVEIS = [
  [/fetch failed|network|ECONN|ENOTFOUND|ETIMEDOUT/i, 'sem conexão com o servidor de imagens do YouTube'],
  [/^sem miniatura|sem miniatura|não tem miniatura/i, 'o vídeo não tem miniatura disponível na origem'],
  [/URL inválida|inválida/i, 'endereço de capa inválido — a correção depende de importar de novo'],
  [/sem candidatos/i, 'origem sem candidatos conhecidos para a capa'],
];

function motivoLegivel(motivo) {
  const texto = String(motivo ?? '').trim();
  if (!texto) return 'motivo não informado';
  for (const [padrao, frase] of MOTIVOS_LEGIVEIS) if (padrao.test(texto)) return frase;
  return texto;
}

/** Agrupa os motivos para o relatório não virar uma parede de ids. */
function agruparMotivos(falhas) {
  const contagem = new Map();
  for (const falha of falhas ?? []) {
    const motivo = motivoLegivel(falha?.motivo);
    contagem.set(motivo, (contagem.get(motivo) ?? 0) + 1);
  }
  return [...contagem.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/* ------------------------------------------- autenticação youtube (cookies) ---- */

async function carregarConfiguracaoYoutube() {
  const select = $('#youtube-cookies-browser');
  const containerRemover = $('#youtube-remover-cookies-container');
  const textarea = $('#youtube-cookies-texto');
  if (!select) return;
  try {
    const dados = await api('/api/configuracoes/youtube');
    select.value = dados.cookiesBrowser ?? '';
    if (containerRemover) {
      containerRemover.hidden = !dados.temCookiesArquivo;
    }
    if (textarea) {
      textarea.placeholder = dados.temCookiesArquivo
        ? 'Arquivo cookies.txt salvo no disco. Cole novo conteúdo para substituir.'
        : '# Netscape HTTP Cookie File...';
    }
  } catch (erro) {
    console.error('Falha ao carregar configuração do YouTube:', erro);
  }
}

function ligarConfiguracaoYoutube() {
  const form = $('#formulario-youtube');
  const select = $('#youtube-cookies-browser');
  const textarea = $('#youtube-cookies-texto');
  const removerCheckbox = $('#youtube-remover-cookies');
  const botaoTestar = $('#youtube-testar');
  const botaoSalvar = $('#youtube-salvar');
  const resultado = $('#youtube-resultado');

  if (!form || !select) return;

  const exibirStatus = (texto, tipo = '') => {
    if (!resultado) return;
    resultado.textContent = texto;
    resultado.style.color = tipo === 'sucesso' ? 'var(--sucesso)' : tipo === 'erro' ? 'var(--alerta)' : 'var(--texto-suave)';
  };

  select.addEventListener('change', async () => {
    try {
      exibirStatus('Salvando navegador...');
      await api('/api/configuracoes/youtube', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cookiesBrowser: select.value }),
      });
      exibirStatus(`Navegador ${select.options[select.selectedIndex]?.text ?? ''} configurado.`, 'sucesso');
    } catch (erro) {
      exibirStatus(`Erro ao salvar: ${erro.message}`, 'erro');
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (botaoSalvar) botaoSalvar.disabled = true;
    try {
      exibirStatus('Salvando configurações...');
      const payload = {
        cookiesBrowser: select.value,
        cookiesTexto: textarea?.value?.trim() || undefined,
        removerCookiesArquivo: Boolean(removerCheckbox?.checked),
      };
      await api('/api/configuracoes/youtube', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (textarea && textarea.value.trim()) {
        textarea.value = '';
      }
      if (removerCheckbox) {
        removerCheckbox.checked = false;
      }
      await carregarConfiguracaoYoutube();
      exibirStatus('Configurações do YouTube salvas com sucesso.', 'sucesso');
    } catch (erro) {
      exibirStatus(`Erro ao salvar: ${erro.message}`, 'erro');
    } finally {
      if (botaoSalvar) botaoSalvar.disabled = false;
    }
  });

  if (botaoTestar) {
    botaoTestar.addEventListener('click', async () => {
      const rotulo = botaoTestar.textContent;
      botaoTestar.disabled = true;
      botaoTestar.textContent = 'Testando...';
      exibirStatus('Testando autenticação com o YouTube...');
      try {
        const resp = await api('/api/configuracoes/youtube/testar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cookiesBrowser: select.value }),
        });
        if (resp.ok) {
          exibirStatus(`✅ ${resp.mensagem}`, 'sucesso');
        } else {
          exibirStatus(`⚠️ ${resp.mensagem}`, 'erro');
        }
      } catch (erro) {
        exibirStatus(`Erro no teste: ${erro.message}`, 'erro');
      } finally {
        botaoTestar.disabled = false;
        botaoTestar.textContent = rotulo;
      }
    });
  }
}

/* ---------------------------------------------------------------- boot ---- */

function ligarEventos() {
  $$('.nav-item').forEach((botao) => {
    botao.addEventListener('click', () => mostrarTela(botao.dataset.aba));
  });

  bibliotecaUI.ligar();
  painelUIReal.ligar();
  arvoreUI.ligar();
  adicionarLinkUI.ligar();
  resumosUI.ligar();

  importacaoUI.ligar();
  lembrarExpansao($('#painel-lote-importacoes'), 'importacoes');

  entradasUI.ligar();

  ligarLimpezaHistorico();
  ligarReparoMiniaturas();
  ligarConfiguracaoYoutube();
  notificacoesPainel.ligar();

  // A tabela de Importações é montada aqui, uma vez. `montar` cria
  // `<table>`/`<thead>`/`<tbody>` dentro de `#lista-trabalhos`; `ligarControles`
  // conecta pesquisa, filtros, ordenação, "carregar mais" e ações em lote.
  trabalhosUI.montar($('#lista-trabalhos'));
  trabalhosUI.ligarControles();
  acompanhamentoUI.ligar();

  window.addEventListener('hashchange', () => mostrarTela(telaDaUrl()));
}

async function iniciar() {
  ligarEventos();
  provisoriasUI.restaurar();
  mostrarTela(telaDaUrl());

  await verificarMotor();
  await Promise.all([
    carregarBiblioteca(),
    carregarTrabalhos(),
    carregarConfiguracoes(),
    carregarConfiguracaoYoutube(),
    importacaoUI.carregarDiagnostico(),
    resumosUI.carregarConfiguracao(),
  ]);

  void notificacoesEventos.sincronizar();

  // Atividade global discreta: o status do motor e o contador do sino se
  // atualizam sem recarregar a tela. O contador vem do motor — a interface
  // nunca cria notificação por conta própria.
  setInterval(() => {
    void verificarMotor();
    if (!document.hidden) void notificacoesEventos.sincronizar();
  }, 15000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void notificacoesEventos.sincronizar();
  });
  setInterval(() => {
    // O polling também precisa rodar quando a TABELA tem trabalho ativo —
    // antes só `estado.pendentes` e a tela de Importações contavam. Repetir um
    // trabalho pela tabela não marcava nada em `pendentes`, então o
    // acompanhamento parava e a linha nunca saía de "Na fila".
    const temAtivo = trabalhosUI.possuiAtivo();
    if (!document.hidden && (restaurarAcompanhamento || estado.tela === 'importacoes' || estado.pendentes.size || temAtivo)) {
      void carregarTrabalhos();
    }
  }, 1000);
}

iniciar();
