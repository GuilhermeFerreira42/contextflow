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

export function criarAcompanhamento({ api, $, aoIrParaImportacoes, aoMudar }) {
  const estado = {
    trabalhos: new Map(), // id -> snapshot do trabalho exibido
    cancelando: new Set(),
    repetindo: new Set(),
    recolhido: false,
    ocultado: false,
    /** Ids que já existiam quando o cartão abriu: só eles "terminam". */
    vistos: new Set(),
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
   * Aceita o array cru de `/api/trabalhos` e filtra por ids. Abrir com id que
   * ainda não apareceu na página não é bug: o trabalho pode estar numa página
   * seguinte; nesse caso o cartão fica aberto e o primeiro ciclo preenche.
   */
  function acompanhar(ids) {
    const alvo = cartao();
    if (!alvo || !ids?.length) return;
    estado.ocultado = false;
    alvo.hidden = false;
    alvo.dataset.recolhido = String(estado.recolhido);
    for (const id of ids) {
      estado.vistos.add(id);
      if (!estado.trabalhos.has(id)) estado.trabalhos.set(id, { id, estado: 'na-fila' });
    }
    guardar();
    desenhar();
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
        estado.trabalhos.set(id, {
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
        });
        mudou = true;
      }
    }
    if (mudou) desenhar();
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
      // Estado em TEXTO, sempre. Progresso numérico só quando existe.
      const partes = [ROTULOS[t.estado] ?? t.estado];
      if (t.estado === 'executando' && t.fase) partes.push(FASES[t.fase] ?? t.fase);
      if (t.estado === 'executando' && t.cancelamentoSolicitado) partes.push('encerrando…');
      // Lendo a playlist: itens encontrados, sem percentual (o total não existe ainda).
      if (t.descoberto === false && t.contadores) partes.push(lendoPlaylist(t.contadores).replace('Lendo playlist · ', ''));
      if (t.progresso !== null && t.progresso !== undefined) partes.push(`${Math.round(t.progresso * 100)}%`);
      if (t.estado === 'falhou' && t.tentativas > 1) partes.push(`tentativa ${t.tentativas}`);
      situacao.textContent = partes.join(' · ');
      linha.append(nome, situacao);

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
      caixa.append(linha, barra);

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
      guardar();
      // O id vai junto: quem compõe a fila precisa saber que este trabalho
      // voltou a ser acompanhado (ver `aoMudar` em `aplicacao.js`).
      await aoMudar?.(id);
    } catch (erro) {
      estado.trabalhos.set(t.id, { ...t, erro: erro.message });
    } finally {
      estado.repetindo.delete(t.id);
      desenhar();
    }
  }

  function ocultar() {
    if (cartao()) cartao().hidden = true;
    estado.ocultado = true;
    estado.trabalhos.clear(); estado.vistos.clear();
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
      if (!estado.ocultado) acompanhar(ativos.map(t => t.id));
    },
    remover(id) {
      estado.trabalhos.delete(id);
      if (!estado.trabalhos.size && cartao()) cartao().hidden = true;
      guardar();
      desenhar();
    },
    get aberto() { return aberto(); },
    get ids() { return [...estado.trabalhos.keys()]; },
  };
}
