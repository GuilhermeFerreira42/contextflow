/**
 * Cartão de acompanhamento (F6-B, item 4).
 *
 * Por que existe: gerar resumo (ou importar) obrigava a sair da tela. O fluxo
 * antigo fechava o diálogo e chamava `mostrarTela('importacoes')`, o que
 * interrompia a leitura em andamento. Aqui a regra é a oposta:
 *
 *  - o cartão aparece no canto e mostra fila/execução/progresso;
 *  - a tela NUNCA muda sozinha: ir para Importações é um botão explícito;
 *  - cancelar fica disponível enquanto o trabalho é cancelável;
 *  - ao concluir, a Biblioteca é atualizada por quem chamou (`aoConcluir`),
 *    não por navegação;
 *  - falha mostra a mensagem e oferece "Repetir".
 *
 * Não é uma fila: os trabalhos vêm do mesmo ciclo de `/api/trabalhos` que
 * alimenta a tabela de Importações. Este módulo só desenha e emite intenções
 * (cancelar, repetir, ir para Importações).
 *
 * Resultado (SPEC f6, item 3): enquanto a playlist está sendo lida, o cartão
 * mostra itens encontrados e NENHUM percentual; ao terminar, um resumo por
 * categoria. Rótulos em `resultados-importacao.js`; a classificação é do motor.
 */
import { lendoPlaylist, resumoCategorias } from './resultados-importacao.js';
import { criarFaixaPrevia, rotuloPrevia, tempoDecorrido } from './previa-resumo.js';

const ROTULOS = {
  'na-fila': 'na fila',
  executando: 'processando',
  concluido: 'concluído',
  falhou: 'falhou',
  cancelado: 'cancelado',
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

const TERMINAIS = ['concluido', 'falhou', 'cancelado'];
const CHAVE_SESSAO = 'contextflow.acompanhamento';

export function criarAcompanhamento({ api, $, aoIrParaImportacoes, aoMudar, previa }) {
  const estado = {
    trabalhos: new Map(), // id -> snapshot do trabalho exibido
    cancelando: new Set(),
    repetindo: new Set(),
    recolhido: false,
    ocultado: false,
    /** Ids que já existiam quando o cartão abriu: só eles "terminam". */
    vistos: new Set(),
    /*
     * Prévia ao vivo dos trabalhos de resumo (SPEC 2026-12-21): a faixa de
     * duas linhas com o trecho mais recente. `inscricoes` guarda quem
     * acompanha cada trabalho em execução.
     */
    faixas: new Map(),      // id -> { faixa, situacao, trabalho, retrato }
    inscricoes: new Map(),  // id -> função que encerra o acompanhamento
    anunciados: new Map(),  // id -> última frase anunciada ao leitor de tela
    etapas: new Map(),      // id -> última etapa anunciada
    relogio: null,
  };

  const cartao = () => $('#cartao-acompanhamento');
  function guardar() {
    try {
      sessionStorage.setItem(CHAVE_SESSAO, JSON.stringify({ ids: [...estado.trabalhos.keys()], ocultado: estado.ocultado }));
    } catch { /* O cartão continua funcionando sem armazenamento da aba. */ }
  }

  function aberto() {
    return Boolean(cartao() && !cartao().hidden);
  }

  /**
   * Abre o cartão para os trabalhos informados.
   *
   * Aceita ids ou itens `{ id, tipo }` (o tipo evita uma barra para resumo
   * antes de o primeiro ciclo chegar). Abrir com id que ainda não apareceu na
   * página não é bug: o trabalho pode estar numa página seguinte; nesse caso o
   * cartão fica aberto e o primeiro ciclo preenche.
   */
  function acompanhar(itens) {
    const alvo = cartao();
    const lista = (itens ?? []).map(v => (typeof v === 'string' ? { id: v } : v)).filter(v => v?.id);
    if (!alvo || !lista.length) return;
    estado.ocultado = false;
    alvo.hidden = false;
    alvo.dataset.recolhido = String(estado.recolhido);
    for (const { id, tipo } of lista) {
      estado.vistos.add(id);
      if (!estado.trabalhos.has(id)) estado.trabalhos.set(id, { id, estado: 'na-fila', ...(tipo ? { tipo } : {}) });
    }
    guardar();
    desenhar();
    sincronizarPrevias();
  }

  /* ------------------------------------------------- prévia ao vivo (resumo) */

  function nomeCurto(t) {
    const nome = nomeDe(t);
    return nome.length > 40 ? `${nome.slice(0, 39)}…` : nome;
  }

  /**
   * Anúncio curto para leitor de tela. A faixa e a linha de situação mudam a
   * cada pedaço e NÃO são anunciadas; só a mudança de etapa e o fim.
   */
  function anunciar(id, frase) {
    if (estado.anunciados.get(id) === frase) return;
    estado.anunciados.set(id, frase);
    const regiao = $('#acompanhamento-anuncio');
    if (regiao) regiao.textContent = frase;
  }

  function pintarSituacao(item) {
    const t = item.trabalho, p = item.retrato;
    const partes = [ROTULOS[t.estado] ?? t.estado];
    if (t.estado === 'executando' && p) partes.push(rotuloPrevia(p), tempoDecorrido(Date.now() - p.inicioEtapa));
    if (t.estado === 'executando' && t.cancelamentoSolicitado) partes.push('encerrando…');
    if (t.estado === 'falhou' && t.tentativas > 1) partes.push(`tentativa ${t.tentativas}`);
    const texto = partes.join(' · ');
    if (item.situacao.textContent !== texto) item.situacao.textContent = texto;
  }

  function aplicarPrevia(id, retrato) {
    if (!retrato) {
      // A prévia acabou (terminou, falhou, cancelou ou o motor reiniciou).
      const parar = estado.inscricoes.get(id);
      estado.inscricoes.delete(id);
      parar?.();
      const item = estado.faixas.get(id);
      if (item) { item.faixa.elemento.remove(); estado.faixas.delete(id); }
      if (!estado.faixas.size) pararRelogio();
      return;
    }
    const item = estado.faixas.get(id);
    if (!item) return; // o próximo `desenhar` usa `previa.obter(id)`
    item.retrato = retrato;
    item.faixa.atualizar(retrato);
    pintarSituacao(item);
    // Só a MUDANÇA DE ETAPA é anunciada (uma vez por chamada), não cada modo.
    const t = estado.trabalhos.get(id);
    if (t && estado.etapas.get(id) !== retrato.etapa) {
      estado.etapas.set(id, retrato.etapa);
      anunciar(id, `${nomeCurto(t)}: ${rotuloPrevia(retrato)}`);
    }
  }

  /**
   * Liga/desliga o acompanhamento da prévia conforme os trabalhos de resumo
   * em execução. Roda a cada ciclo da fila: um trabalho que acabou de começar
   * ainda pode não ter prévia, e o ciclo seguinte tenta de novo.
   */
  function sincronizarPrevias() {
    if (!previa) return;
    for (const t of estado.trabalhos.values()) {
      const ativo = t.tipo === 'gerar-resumo' && t.estado === 'executando';
      if (ativo && !estado.inscricoes.has(t.id)) {
        estado.inscricoes.set(t.id, previa.acompanhar(t.id, retrato => aplicarPrevia(t.id, retrato)));
      } else if (!ativo && estado.inscricoes.has(t.id)) {
        estado.inscricoes.get(t.id)();
        estado.inscricoes.delete(t.id);
        estado.faixas.get(t.id)?.faixa.elemento.remove();
        estado.faixas.delete(t.id);
      }
    }
    if (!estado.faixas.size) pararRelogio();
  }

  function pararRelogio() {
    if (estado.relogio !== null) { clearInterval(estado.relogio); estado.relogio = null; }
  }

  function soltarPrevias() {
    for (const parar of estado.inscricoes.values()) parar();
    estado.inscricoes.clear();
    estado.faixas.clear();
    estado.anunciados.clear();
    estado.etapas.clear();
    pararRelogio();
  }

  /** Incorpora o snapshot da fila. Não abre o cartão por conta própria. */
  function absorver(trabalhos) {
    if (!aberto()) return;
    const derivados = trabalhos
      .filter(t => estado.trabalhos.has(t.id))
      .map(t => t.resultado?.resumoAutomatico?.trabalhoId)
      .filter(id => id && !estado.vistos.has(id));
    if (derivados.length) acompanhar(derivados);
    let mudou = false;
    for (const id of [...estado.trabalhos.keys()]) {
      const atual = trabalhos.find((t) => t.id === id);
      if (!atual) continue;
      const anterior = estado.trabalhos.get(id);
      // Comparação por campos que a tela mostra: `JSON.stringify` do objeto
      // inteiro re-renderiza a cada segundo por causa de timestamps.
      const igual = anterior.estado === atual.estado
        && anterior.fase === atual.fase
        && anterior.progresso === atual.progresso
        && anterior.tentativas === atual.tentativas
        && anterior.titulo === (atual.titulo ?? atual.resultado?.video?.titulo ?? anterior.titulo)
        && anterior.erro === (atual.erro ?? null)
        && anterior.aviso === (atual.resultado?.resumoAutomatico?.mensagem ?? null)
        && anterior.descoberto === atual.descoberto
        && JSON.stringify(anterior.contadores ?? null) === JSON.stringify(atual.contadores ?? null)
        && Boolean(anterior.cancelamentoSolicitado) === Boolean(atual.cancelamentoSolicitado);
      if (!igual) {
        const novo = {
          id,
          titulo: atual.titulo ?? atual.resultado?.video?.titulo ?? anterior.titulo,
          tipo: atual.tipo ?? anterior.tipo,
          estado: atual.estado,
          fase: atual.fase,
          progresso: typeof atual.progresso === 'number' ? atual.progresso : null,
          erro: atual.erro ?? null,
          aviso: atual.resultado?.resumoAutomatico?.mensagem ?? null,
          descoberto: atual.descoberto,
          contadores: atual.contadores ?? null,
          tentativas: atual.tentativas,
          cancelamentoSolicitado: Boolean(atual.cancelamentoSolicitado),
        };
        estado.trabalhos.set(id, novo);
        mudou = true;
        // Mudança de estado (começou, terminou, falhou, foi cancelado).
        anunciar(id, `${nomeCurto(novo)}: ${ROTULOS[novo.estado] ?? novo.estado}`);
      }
    }
    if (mudou) desenhar();
    sincronizarPrevias();
  }

  function nomeDe(t) {
    if (t.titulo) return t.titulo;
    if (t.tipo === 'gerar-resumo') return 'Resumo';
    if (t.tipo === 'importar-playlist') return 'Playlist';
    if (t.tipo === 'importar-lote') return 'Lote de vídeos';
    return 'Importação';
  }

  function desenhar() {
    const alvo = cartao();
    if (!alvo || alvo.hidden) return;
    alvo.dataset.recolhido = String(estado.recolhido);
    const lista = $('#acompanhamento-lista');
    if (!lista) return;

    const itens = [...estado.trabalhos.values()];
    const limpar = $('#acompanhamento-limpar');
    if (limpar) limpar.disabled = !itens.some(t => TERMINAIS.includes(t.estado));
    // As faixas são recriadas com os itens; os retratos vêm do cliente.
    estado.faixas.clear();

    lista.replaceChildren(...itens.map((t) => {
      const caixa = document.createElement('div');
      caixa.className = 'acompanhamento-item';
      caixa.dataset.estado = t.estado;
      caixa.dataset.id = t.id;

      const linha = document.createElement('div');
      linha.className = 'acompanhamento-linha';
      const nome = document.createElement('span');
      nome.className = 'acompanhamento-nome';
      nome.textContent = nomeDe(t);
      nome.title = nome.textContent;

      const situacao = document.createElement('span');
      situacao.className = 'acompanhamento-situacao';
      // Resumo: sem barra e sem porcentagem (SPEC 2026-12-21). A situação
      // mostra a etapa e o tempo; a faixa mostra o trecho mais recente.
      const resumo = t.tipo === 'gerar-resumo';
      const emAndamento = !TERMINAIS.includes(t.estado);
      const retrato = resumo && emAndamento ? previa?.obter(t.id) ?? null : null;
      // Estado em TEXTO, sempre. Progresso numérico só quando existe.
      const partes = [ROTULOS[t.estado] ?? t.estado];
      if (t.estado === 'executando' && resumo) partes.push(retrato ? rotuloPrevia(retrato) : FASES.gerando);
      else if (t.estado === 'executando' && t.fase) partes.push(FASES[t.fase] ?? t.fase);
      if (t.estado === 'executando' && t.cancelamentoSolicitado) partes.push('encerrando…');
      // Lendo a playlist: itens encontrados, sem percentual (o total não existe ainda).
      if (!resumo && t.descoberto === false && t.contadores) partes.push(lendoPlaylist(t.contadores).replace('Lendo playlist · ', ''));
      if (!resumo && t.progresso !== null && t.progresso !== undefined) partes.push(`${Math.round(t.progresso * 100)}%`);
      if (t.estado === 'falhou' && t.tentativas > 1) partes.push(`tentativa ${t.tentativas}`);
      situacao.textContent = partes.join(' · ');
      linha.append(nome, situacao);
      caixa.append(linha);

      // Barra só para os tipos que têm progresso de verdade (importações).
      // Tipo ainda desconhecido: sem barra até o primeiro ciclo da fila.
      if (t.tipo && !resumo) {
        const barra = document.createElement('span');
        barra.className = 'acompanhamento-barra';
        barra.setAttribute('role', 'progressbar');
        barra.setAttribute('aria-label', `Progresso de ${nome.textContent}`);
        if (t.progresso === null || t.progresso === undefined) {
          if (t.estado === 'concluido') {
            barra.setAttribute('aria-valuenow', '100');
            const cheio = document.createElement('span');
            cheio.style.width = '100%';
            barra.append(cheio);
          } else {
            barra.dataset.indeterminada = 'sim';
          }
        } else {
          barra.setAttribute('aria-valuemin', '0');
          barra.setAttribute('aria-valuemax', '100');
          barra.setAttribute('aria-valuenow', String(Math.round(t.progresso * 100)));
          const preenchimento = document.createElement('span');
          preenchimento.style.width = `${Math.round(t.progresso * 100)}%`;
          barra.append(preenchimento);
        }
        caixa.append(barra);
      }

      if (resumo && emAndamento) {
        const faixa = criarFaixaPrevia();
        faixa.atualizar(retrato);
        caixa.append(faixa.elemento);
        estado.faixas.set(t.id, { faixa, situacao, trabalho: t, retrato });
      }

      if (t.estado === 'falhou' && t.erro) {
        const erro = document.createElement('p');
        erro.className = 'acompanhamento-erro';
        erro.textContent = t.erro;
        caixa.append(erro);
      }
      if (t.aviso) {
        const aviso = document.createElement('p');
        aviso.textContent = t.aviso;
        caixa.append(aviso);
      }
      // Resumo final por categoria (playlist/lote): o que aconteceu com os itens.
      const categorias = TERMINAIS.includes(t.estado) ? resumoCategorias(t.contadores) : '';
      if (categorias) {
        const resumo = document.createElement('p');
        resumo.className = 'acompanhamento-resumo';
        resumo.textContent = categorias;
        caixa.append(resumo);
      }

      // Ações por item: cancelar (ativo) ou repetir (falhou/cancelado).
      if (['na-fila', 'executando'].includes(t.estado) || ['falhou', 'cancelado'].includes(t.estado)) {
        const acoes = document.createElement('div');
        acoes.className = 'acompanhamento-acoes';
        if (['na-fila', 'executando'].includes(t.estado)) {
          const cancelar = document.createElement('button');
          cancelar.type = 'button';
          cancelar.className = 'botao-secundario';
          cancelar.textContent = estado.cancelando.has(t.id) ? 'Cancelando…' : 'Cancelar';
          cancelar.disabled = estado.cancelando.has(t.id) || t.cancelamentoSolicitado;
          cancelar.addEventListener('click', () => void cancelarTrabalho(t.id));
          acoes.append(cancelar);
        } else {
          const repetir = document.createElement('button');
          repetir.type = 'button';
          repetir.className = 'botao-secundario';
          repetir.textContent = estado.repetindo.has(t.id) ? 'Repetindo…' : 'Repetir';
          repetir.disabled = estado.repetindo.has(t.id);
          repetir.addEventListener('click', () => void repetirTrabalho(t));
          acoes.append(repetir);
        }
        caixa.append(acoes);
      }
      return caixa;
    }));

    const ir = $('#acompanhamento-ir');
    if (ir) ir.hidden = !itens.length;
    // Fechar só oculta a apresentação; os trabalhos continuam na fila.
    const fechar = $('#acompanhamento-fechar');
    if (fechar) fechar.hidden = false;

    // O tempo da etapa anda de segundo em segundo enquanto houver faixa.
    if (estado.faixas.size && estado.relogio === null) {
      estado.relogio = setInterval(() => {
        for (const item of estado.faixas.values()) if (item.retrato) pintarSituacao(item);
      }, 1000);
    } else if (!estado.faixas.size) pararRelogio();
  }

  async function cancelarTrabalho(id) {
    estado.cancelando.add(id);
    desenhar();
    try {
      await api(`/api/trabalhos/${id}/cancelar`, {
        method: 'POST',
        body: JSON.stringify({ chaveRequisicao: crypto.randomUUID() }),
      });
    } catch (erro) {
      const alvo = $('#acompanhamento-lista');
      if (alvo) {
        const aviso = document.createElement('p');
        aviso.className = 'acompanhamento-erro';
        aviso.textContent = `Não foi possível cancelar: ${erro.message}`;
        alvo.append(aviso);
      }
    } finally {
      estado.cancelando.delete(id);
      // O próximo ciclo da fila reflete o estado real; pedir agora evita
      // esperar até o próximo segundo.
      await aoMudar?.();
      desenhar();
      sincronizarPrevias();
    }
  }

  async function repetirTrabalho(t) {
    estado.repetindo.add(t.id);
    desenhar();
    try {
      const novo = await api(`/api/trabalhos/${t.id}/repetir`, {
        method: 'POST',
        body: JSON.stringify({ chaveRequisicao: crypto.randomUUID() }),
      });
      // Repetir pode devolver o MESMO trabalho (retry in-place) ou um novo.
      // O id devolvido é a fonte de verdade.
      const id = novo?.id ?? t.id;
      estado.trabalhos.set(id, { id, tipo: t.tipo, titulo: t.titulo, estado: 'na-fila' });
      if (id !== t.id) estado.vistos.add(id);
      estado.anunciados.delete(id);
      estado.etapas.delete(id);
      guardar();
      // O id vai junto: quem compõe a fila precisa saber que este trabalho
      // voltou a ser acompanhado (ver `aoMudar` em `aplicacao.js`).
      await aoMudar?.(id);
    } catch (erro) {
      estado.trabalhos.set(t.id, { ...t, erro: erro.message });
    } finally {
      estado.repetindo.delete(t.id);
      desenhar();
      sincronizarPrevias();
    }
  }

  function ocultar() {
    if (cartao()) cartao().hidden = true;
    estado.ocultado = true;
    estado.trabalhos.clear(); estado.vistos.clear();
    soltarPrevias();
    guardar();
  }

  function ligar() {
    try {
      const salvo = JSON.parse(sessionStorage.getItem(CHAVE_SESSAO) ?? 'null');
      estado.ocultado = salvo?.ocultado === true;
      if (!estado.ocultado && Array.isArray(salvo?.ids)) acompanhar(salvo.ids.filter(id => typeof id === 'string'));
    } catch { /* Estado da aba indisponível. */ }
    $('#acompanhamento-recolher')?.addEventListener('click', ocultar);
    $('#acompanhamento-ir')?.addEventListener('click', () => aoIrParaImportacoes?.());
    $('#acompanhamento-fechar')?.addEventListener('click', ocultar);
    $('#acompanhamento-limpar')?.addEventListener('click', () => {
      for (const [id, t] of estado.trabalhos) {
        if (!TERMINAIS.includes(t.estado)) continue;
        estado.trabalhos.delete(id);
      }
      if (!estado.trabalhos.size) ocultar(); else { guardar(); desenhar(); }
    });
  }

  return {
    ligar,
    acompanhar,
    absorver,
    restaurarAtivos(ativos) {
      if (!estado.ocultado) acompanhar(ativos);
    },
    remover(id) {
      estado.trabalhos.delete(id);
      const parar = estado.inscricoes.get(id);
      estado.inscricoes.delete(id);
      parar?.();
      estado.faixas.delete(id);
      estado.anunciados.delete(id);
      estado.etapas.delete(id);
      if (!estado.trabalhos.size && cartao()) cartao().hidden = true;
      guardar();
      desenhar();
      sincronizarPrevias();
    },
    get aberto() { return aberto(); },
    get ids() { return [...estado.trabalhos.keys()]; },
  };
}
