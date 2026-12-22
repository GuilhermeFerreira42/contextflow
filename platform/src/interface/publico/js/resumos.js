/** Configuração, estimativa e histórico; a fonte de verdade permanece no motor. */

/**
 * Versão do contrato de estilos que esta interface espera do motor (espelho de
 * `estilos.ts`). O motor a publica no `<meta name="contextflow-contrato">` do
 * HTML que serve e em `GET /api/resumos/estilos`.
 */
export const CONTRATO_ESTILOS = 2;

/**
 * O motor em execução é anterior a esta interface? A interface é lida do disco
 * a cada requisição; o motor é o processo. Um processo antigo não conhece a
 * preferência de estilo padrão, e sem este aviso a interface parecia quebrada.
 */
export function motorDesatualizado() {
  return Number(document.querySelector('meta[name="contextflow-contrato"]')?.content) !== CONTRATO_ESTILOS;
}
export function criarResumosUI({ api, aoEnfileirar, aoSalvar }) {
  const $ = seletor => document.querySelector(seletor);
  const dialogo = $('#dialogo-resumos');
  const historico = $('#dialogo-historico-resumos');
  let ids = [], estimativa = null, pedido = 0, provedores = [];
  // Estilo e "outra versão" do pedido em curso: viajam na estimativa e na confirmação.
  let contexto = { estilo: undefined, novaVersao: false };
  let configurada = false, timerPrompt, revisao = 0, outrosAlterados = false;
  let gravacaoPrompt = Promise.resolve();
  let gravacaoEstilo = Promise.resolve();
  // Preferência "Raciocínio nos resumos" (SPEC 2026-12-21): `null` = ainda
  // desconhecida (sem provedor salvo, ou motor em execução anterior a esta
  // interface, que não devolve o campo).
  let preferenciaRaciocinio = null;
  let gravacaoRaciocinio = Promise.resolve();
  const ROTULOS_RACIOCINIO = { padrao: 'Padrão do provedor', desativar: 'Desativar raciocínio' };
  const preferenciaConhecida = valor => valor === 'padrao' || valor === 'desativar';
  const NOTA_RACIOCINIO = '"Padrão do provedor" deixa o modelo decidir se raciocina. "Desativar raciocínio" exige o contrato configurado no proxy LiteLLM (provedor OpenAI compatível); sem ele a geração é recusada antes de qualquer chamada.';

  /*
   * Catálogo e preferência de estilo padrão: UMA leitura, compartilhada por
   * Configurações, Adicionar link, Biblioteca e painel (SPEC
   * f6-estilo-padrao-e-selecao-resumos).
   *
   * As duas metades falham de formas diferentes, e a diferença é o que a
   * interface mostra:
   *
   *  - sem CATÁLOGO não há o que escolher: erro recuperável com "Tentar de novo";
   *  - com catálogo e sem PREFERÊNCIA legível (motor em execução anterior a
   *    esta interface, endpoint de configuração fora do ar, ou `estiloPadrao`
   *    ausente), as nove opções CONTINUAM na tela, nenhuma marcada como
   *    padrão, com o motivo. A ação que depende do padrão global fica bloqueada
   *    até uma escolha explícita: resolver em silêncio para "Personalizado"
   *    faria a ação principal gerar em outro estilo do que o usuário escolheu.
   */
  let catalogo = null, estiloPadrao = null, leituraEstilos = null;
  /** Motivo pelo qual o padrão global é desconhecido, com o catálogo em mãos. */
  let preferenciaIndisponivel = null;
  const rotuloEstilo = id => catalogo?.find(e => e.id === id)?.rotulo ?? id;

  async function garantirEstilos(opcoes = {}) {
    if (catalogo && (estiloPadrao || preferenciaIndisponivel) && !opcoes.forcar) {
      return { estilos: catalogo, padrao: estiloPadrao, motivo: preferenciaIndisponivel };
    }
    if (!leituraEstilos || opcoes.forcar) {
      const leitura = (async () => {
        const [lista, atual] = await Promise.all([
          api('/api/resumos/estilos'),
          // A preferência é leitura separada: a falha dela não derruba o catálogo.
          api('/api/resumos/configuracao').catch(erro => ({ falha: erro })),
        ]);
        const estilos = lista?.estilos;
        if (!Array.isArray(estilos) || !estilos.length) throw new Error('O motor não devolveu o catálogo de estilos.');
        let padrao = null, motivo = null;
        if (motorDesatualizado() || lista.contratoEstilos !== CONTRATO_ESTILOS) {
          motivo = 'O motor em execução é anterior a esta interface. Reinicie o aplicativo para carregar as duas partes da mesma versão.';
        } else if (atual?.falha) {
          motivo = `Não foi possível ler a preferência de estilo: ${atual.falha.message}`;
        } else if (typeof atual?.estiloPadrao !== 'string' || !estilos.some(e => e.id === atual.estiloPadrao)) {
          motivo = 'O motor não informou o estilo padrão. Reinicie o aplicativo e tente de novo.';
        } else {
          padrao = atual.estiloPadrao;
        }
        // Uma leitura em voo que foi substituída (troca de preferência, nova
        // tentativa) não escreve no cache nem devolve o valor anterior: quem
        // esperava por ela recebe a leitura mais recente.
        if (leituraEstilos !== leitura) return garantirEstilos();
        catalogo = estilos; estiloPadrao = padrao; preferenciaIndisponivel = motivo;
        return { estilos, padrao, motivo };
      })();
      leituraEstilos = leitura;
      leitura.catch(() => {
        // Só a leitura mais recente decide: uma leitura antiga que falhou não
        // invalida o que uma nova já respondeu.
        if (leituraEstilos !== leitura) return;
        catalogo = null; estiloPadrao = null; preferenciaIndisponivel = null; leituraEstilos = null;
      });
    }
    return leituraEstilos;
  }

  const normalizarPrompt = texto => texto.trim() && !texto.includes('{transcricao}')
    ? texto.trim() + '\n\nTranscrição:\n{transcricao}' : texto.trim();
  const campos = { provedor: 'ia-provedor', modelo: 'ia-modelo', baseUrl: 'ia-endpoint', prompt: 'ia-prompt',
    versaoPrompt: 'ia-versao', contexto: 'ia-contexto', maxSaida: 'ia-saida', concorrencia: 'ia-concorrencia',
    timeoutSegundos: 'ia-timeout', precoEntrada: 'ia-preco-entrada', precoSaida: 'ia-preco-saida' };
  const avisoConfig = (texto, tipo = '') => {
    const alvo = $('#ia-resultado');
    alvo.textContent = texto;
    if (tipo) alvo.dataset.tipo = tipo; else delete alvo.dataset.tipo;
  };

  /* ------------------------------------------- estilo padrão (Configurações) */

  function desenharOpcoesEstilo() {
    const seletor = $('#ia-estilo-padrao');
    if (!seletor) return;
    if (!catalogo) { seletor.replaceChildren(new Option('Estilos indisponíveis', '')); return; }
    const opcoes = catalogo.map(e => new Option(e.rotulo, e.id));
    // Sem padrão conhecido, nada vem pré-selecionado: escolher é ato explícito.
    if (!estiloPadrao) opcoes.unshift(new Option('Escolha o estilo padrão…', ''));
    seletor.replaceChildren(...opcoes);
    seletor.value = estiloPadrao ?? '';
  }

  function aplicarEstadoEstilos() {
    const seletor = $('#ia-estilo-padrao');
    if (!seletor) return;
    const desatualizado = motorDesatualizado();
    seletor.disabled = !configurada || !catalogo || desatualizado;
    $('#ia-estilo-nota').textContent = !catalogo ? 'Catálogo indisponível. Tente de novo para escolher o estilo padrão.'
      : desatualizado ? 'O motor em execução é anterior a esta interface. Reinicie o aplicativo para escolher o estilo padrão.'
        : preferenciaIndisponivel ? `Não foi possível ler o estilo padrão: ${preferenciaIndisponivel}`
          : !configurada ? 'Salve o provedor e o modelo para escolher o estilo padrão.'
            : 'Usado quando nenhuma escolha pontual é feita. O comando abaixo só se aplica ao estilo Personalizado.';
  }

  function preencherEstilos() {
    desenharOpcoesEstilo();
    $('#ia-estilo-erro').hidden = true; $('#ia-estilo-tentar').hidden = true;
    aplicarEstadoEstilos();
  }

  /** Erro com "Tentar de novo". Com catálogo em mãos, as opções continuam na tela. */
  function mostrarErroEstilos(texto, tipo = 'erro') {
    const erro = $('#ia-estilo-erro');
    erro.textContent = texto; erro.dataset.tipo = tipo; erro.hidden = false;
    $('#ia-estilo-tentar').hidden = false;
    desenharOpcoesEstilo();
    aplicarEstadoEstilos();
  }

  async function carregarEstilos() {
    try { await garantirEstilos({ forcar: true }); preencherEstilos(); }
    catch (erro) { mostrarErroEstilos(`Não foi possível carregar os estilos de resumo: ${erro.message}`); }
    // Catálogo lido e preferência não: as opções ficam, com o motivo e a
    // nova tentativa. Nenhum estilo é pré-selecionado.
    if (catalogo && preferenciaIndisponivel && !motorDesatualizado()) {
      mostrarErroEstilos(`Não foi possível ler o estilo padrão: ${preferenciaIndisponivel}`, 'aviso');
    }
    // A lista de preferências mostra o rótulo do padrão: atualiza com o catálogo.
    aoSalvar?.();
  }

  /**
   * Só Configurações altera o padrão global. A troca é salva na hora; o valor
   * escolhido já vale para o formulário inteiro, para que um "Salvar
   * configuração de IA" em seguida não devolva a preferência anterior.
   */
  function salvarEstiloPadrao() {
    const seletor = $('#ia-estilo-padrao');
    const escolhido = seletor.value;
    if (!catalogo?.some(e => e.id === escolhido)) return;
    const anterior = estiloPadrao;
    estiloPadrao = escolhido;
    seletor.disabled = true;
    avisoConfig('Salvando estilo padrão…');
    gravacaoEstilo = api('/api/resumos/configuracao', { method: 'POST', body: JSON.stringify({ somenteEstilo: true, estiloPadrao: escolhido }) })
      .then(salva => {
        // O motor confirma o que gravou; um valor fora do catálogo não entra no cache.
        estiloPadrao = catalogo?.some(e => e.id === salva.estiloPadrao) ? salva.estiloPadrao : escolhido;
        preferenciaIndisponivel = null;
        $('#ia-estilo-erro').hidden = true; $('#ia-estilo-tentar').hidden = true;
        avisoConfig(`Estilo padrão salvo: ${rotuloEstilo(estiloPadrao)}.`);
        aoSalvar?.();
      })
      .catch(erro => {
        // Recusado ou sem resposta: o que está salvo é desconhecido. As
        // opções continuam na tela e só uma nova leitura confirma o padrão.
        estiloPadrao = anterior; preferenciaIndisponivel = 'Não foi possível confirmar o estilo padrão salvo.'; leituraEstilos = null;
        mostrarErroEstilos(`Não foi possível salvar o estilo padrão: ${erro.message}`);
        avisoConfig('Estilo padrão não salvo.', 'erro');
      })
      .finally(() => aplicarEstadoEstilos());
  }

  /* --------------------------------- raciocínio nos resumos (Configurações) */

  function aplicarEstadoRaciocinio() {
    const seletor = $('#ia-raciocinio');
    if (!seletor) return;
    const desconhecida = !preferenciaConhecida(preferenciaRaciocinio);
    seletor.value = preferenciaRaciocinio ?? 'padrao';
    seletor.disabled = !configurada || desconhecida;
    $('#ia-raciocinio-nota').textContent = !configurada
      ? 'Salve o provedor e o modelo para escolher a preferência de raciocínio.'
      : desconhecida ? 'O motor em execução é anterior a esta interface. Reinicie o aplicativo para escolher a preferência de raciocínio.'
        : NOTA_RACIOCINIO;
  }

  /**
   * Só Configurações altera a preferência global. A troca é salva na hora; o
   * valor confirmado pelo motor já vale para o formulário inteiro. Recusado ou
   * sem resposta: o seletor volta ao último valor confirmado e o motivo fica
   * visível — escolher de novo é a nova tentativa.
   */
  function salvarRaciocinio() {
    const seletor = $('#ia-raciocinio');
    const escolhido = seletor.value;
    if (!preferenciaConhecida(escolhido)) return;
    const anterior = preferenciaRaciocinio;
    preferenciaRaciocinio = escolhido;
    seletor.disabled = true;
    avisoConfig('Salvando preferência de raciocínio…');
    gravacaoRaciocinio = api('/api/resumos/configuracao', { method: 'POST', body: JSON.stringify({ somenteRaciocinio: true, raciocinio: escolhido }) })
      .then(salva => {
        // O motor confirma o que gravou; um valor fora do vocabulário não entra no cache.
        preferenciaRaciocinio = preferenciaConhecida(salva.configuracao?.raciocinio) ? salva.configuracao.raciocinio : escolhido;
        $('#ia-raciocinio-erro').hidden = true;
        avisoConfig(`Raciocínio nos resumos salvo: ${ROTULOS_RACIOCINIO[preferenciaRaciocinio]}.`);
        aoSalvar?.();
      })
      .catch(erro => {
        preferenciaRaciocinio = anterior;
        const alvo = $('#ia-raciocinio-erro');
        alvo.textContent = `Não foi possível salvar a preferência de raciocínio: ${erro.message}`;
        alvo.hidden = false;
        avisoConfig('Preferência de raciocínio não salva.', 'erro');
      })
      .finally(() => aplicarEstadoRaciocinio());
  }

  const bloquearFormulario = bloqueado => {
    $('#formulario-ia').setAttribute('aria-busy', String(bloqueado));
    $('#formulario-ia').querySelectorAll('input, select, textarea, button').forEach(el => { el.disabled = bloqueado; });
    if (!bloqueado) { aplicarEstadoEstilos(); aplicarEstadoRaciocinio(); }
  };
  function preencherConfiguracao(atual) {
    configurada = Boolean(atual.configuracao);
    outrosAlterados = false;
    const raciocinio = atual.configuracao?.raciocinio;
    preferenciaRaciocinio = preferenciaConhecida(raciocinio) ? raciocinio : null;
    $('#ia-raciocinio-erro').hidden = true;
    const c = atual.configuracao ?? { provedor: 'openai', modelo: '', baseUrl: provedores[0].baseUrl, prompt: atual.promptPadrao,
      versaoPrompt: 'v1', contexto: 16384, maxSaida: 1024, concorrencia: 2, timeoutSegundos: 90, precoEntrada: '', precoSaida: '' };
    for (const [nome, id] of Object.entries(campos)) $('#' + id).value = c[nome] ?? '';
    $('#ia-chave').value = ''; $('#ia-remover-chave').checked = false;
    $('#ia-endpoint').readOnly = ['openai', 'anthropic'].includes(c.provedor);
    $('#ia-protecao').textContent = `${atual.temChave ? 'Chave salva para este provedor e endpoint.' : 'Nenhuma chave salva para este endpoint.'} Proteção: ${atual.protecao}.`;
  }

  async function carregarConfiguracao() {
    bloquearFormulario(true); avisoConfig('Carregando configuração…');
    try {
      const [lista, atual] = await Promise.all([api('/api/resumos/provedores'), api('/api/resumos/configuracao')]);
      provedores = lista.provedores;
      const opcoes = provedores.map(p => { const o = document.createElement('option'); o.value = p.id; o.textContent = p.nome; return o; });
      $('#ia-provedor').replaceChildren(...opcoes);
      preencherConfiguracao(atual);
      if (atual.configuracaoInvalida) {
        avisoConfig(`A configuração salva é inválida: ${atual.configuracaoInvalida.motivo} Revise os campos e salve novamente.`, 'erro');
      } else avisoConfig('Configuração carregada.');
    } catch (erro) { avisoConfig(erro.message, 'erro'); }
    finally { bloquearFormulario(false); }
    await carregarEstilos();
  }

  /**
   * Abre a estimativa. `opcoes.estilo` é a escolha explícita de quem pediu
   * (ausente = Personalizado, como no cliente antigo); `novaVersao` é a ação
   * explícita de gerar outra versão do mesmo estilo.
   */
  async function abrir(videoIds, opcoes = {}) {
    ids = [...videoIds]; estimativa = null;
    contexto = { estilo: opcoes.estilo, novaVersao: opcoes.novaVersao === true };
    const atual = ++pedido;
    const entrada = { videoIds: ids, ...(contexto.estilo ? { estilo: contexto.estilo } : {}), ...(contexto.novaVersao ? { novaVersao: true } : {}) };
    $('#resumos-custo').textContent = 'Calculando estimativa…';
    $('#resumos-estilo').textContent = '';
    $('#resumos-raciocinio').textContent = '';
    $('#resumos-resumo').textContent = '';
    $('#resumos-itens').replaceChildren(); $('#resumos-aviso').textContent = ''; $('#resumos-erro').textContent = '';
    $('#resumos-confirmar').disabled = true;
    if (!dialogo.open) dialogo.showModal();
    try {
      const resposta = await api('/api/resumos/estimar', { method: 'POST', body: JSON.stringify(entrada) });
      if (atual !== pedido || !dialogo.open) return;
      estimativa = resposta;
      // Estilo e vídeo explícitos na confirmação: o que foi estimado é o que será gerado.
      $('#resumos-estilo').textContent = `Estilo: ${resposta.rotuloEstilo ?? resposta.estilo ?? 'Personalizado'}${resposta.novaVersao ? ' · outra versão' : ''}`
        + (ids.length === 1 ? ' · 1 vídeo' : ` · ${ids.length} vídeos`);
      // A preferência que será aplicada é a do motor, não a do rótulo da tela.
      // Motor anterior (sem o campo) não afirma nada.
      $('#resumos-raciocinio').textContent = preferenciaConhecida(resposta.raciocinio)
        ? `Raciocínio nos resumos: ${ROTULOS_RACIOCINIO[resposta.raciocinio]}.` : '';
      // Contagem conferível: selecionados, elegíveis, reaproveitados e inelegíveis.
      const elegiveis = resposta.itens.filter(i => i.elegivel).length;
      const prontos = resposta.itens.filter(i => i.elegivel && i.existente).length;
      const inelegiveis = resposta.itens.length - elegiveis;
      const plural = (n, um, muitos) => (n === 1 ? um : muitos);
      $('#resumos-resumo').textContent = `${resposta.itens.length} ${plural(resposta.itens.length, 'vídeo selecionado', 'vídeos selecionados')} · `
        + `${elegiveis} ${plural(elegiveis, 'elegível', 'elegíveis')} · `
        + `${prontos} ${plural(prontos, 'resumo já pronto reaproveitado', 'resumos já prontos reaproveitados')} · `
        + `${inelegiveis} ${plural(inelegiveis, 'inelegível', 'inelegíveis')}`;
      $('#resumos-custo').textContent = resposta.totalCusto === null
        ? 'Custo não calculado: os preços do modelo não foram informados.'
        : `Custo estimado conservador: ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'USD', minimumFractionDigits: 4, maximumFractionDigits: 6 }).format(resposta.totalCusto)}.`;
      $('#resumos-aviso').textContent = resposta.aviso;
      $('#resumos-itens').replaceChildren(...resposta.itens.map(i => {
        const li = document.createElement('li');
        li.textContent = `${i.titulo}: ${!i.elegivel ? i.motivo : i.existente ? 'resumo já pronto, sem nova chamada.'
          : `${i.partes} parte(s), até ${i.chamadasMaximas} chamadas incluindo tentativas; entrada estimada ${i.tokensEntrada} tokens.`}`;
        return li;
      }));
      $('#resumos-confirmar').disabled = !resposta.itens.some(i => i.elegivel);
    } catch (erro) { if (atual === pedido) $('#resumos-erro').textContent = erro.message; }
  }

  /**
   * Histórico de versões. Sem `opcoes.estilo`, mostra todos os estilos; com
   * ele, só as versões da aba. Abrir o histórico é leitura: não gera nada.
   */
  async function abrirHistorico(videoId, opcoes = {}) {
    $('#historico-resumos-conteudo').textContent = 'Carregando histórico…';
    if (!historico.open) historico.showModal();
    try {
      const dados = await api(`/api/resumos/${encodeURIComponent(videoId)}`);
      const alvo = $('#historico-resumos-conteudo'); alvo.replaceChildren();
      // `versoes` (migração 7) traz estilo e ID; motor antigo só tem `itens`.
      const lista = Array.isArray(dados.versoes) ? dados.versoes : (dados.itens ?? []).map(r => ({
        id: null, estilo: 'custom', rotuloEstilo: 'Personalizado', texto: r.texto, erro: r.erro, estado: r.estado,
        provedor: r.provedor, modelo: r.modelo, atualizadoEm: r.atualizadoEm, desatualizado: r.desatualizado, selecionada: false,
      }));
      const rotulo = opcoes.estilo ? lista.find(r => r.estilo === opcoes.estilo)?.rotuloEstilo ?? opcoes.estilo : null;
      $('#historico-resumos-titulo').textContent = rotulo ? `Histórico — ${rotulo}` : 'Histórico de resumos';
      const filtrada = opcoes.estilo ? lista.filter(r => r.estilo === opcoes.estilo) : lista;
      if (!filtrada.length) { alvo.textContent = opcoes.estilo ? 'Nenhuma versão neste estilo.' : 'Este vídeo ainda não tem resumos.'; return; }
      for (const r of filtrada) {
        const d = document.createElement('details'), s = document.createElement('summary'), p = document.createElement('p');
        const data = r.atualizadoEm ? new Date(r.atualizadoEm).toLocaleString('pt-BR') : '—';
        s.textContent = `${r.rotuloEstilo ? `${r.rotuloEstilo} · ` : ''}${data} · ${r.provedor} · ${r.modelo} · ${r.estado}`
          + (r.desatualizado ? ' · transcrição atualizada' : '') + (r.selecionada ? ' · exibida na Biblioteca' : '');
        p.className = 'historico-resumo-texto'; p.textContent = r.texto ?? r.erro ?? 'Ainda em processamento.';
        d.append(s, p);
        if (r.id && typeof opcoes.aoEscolher === 'function') {
          const abrir = document.createElement('button');
          abrir.type = 'button'; abrir.className = 'botao-secundario historico-abrir-versao';
          abrir.textContent = 'Abrir esta versão';
          abrir.addEventListener('click', () => { historico.close(); opcoes.aoEscolher(r.id); });
          d.append(abrir);
        }
        alvo.append(d);
      }
      const uso = document.createElement('p'); uso.className = 'painel-nota';
      const chamadas = dados.execucoes.reduce((n, e) => n + (e.uso?.chamadas ?? 0), 0);
      uso.textContent = `${chamadas} chamada(s) com uso registrado pelo motor. Tentativas sem resposta podem não informar consumo.`;
      alvo.append(uso);
    } catch (erro) { $('#historico-resumos-conteudo').textContent = erro.message; }
  }

  function salvarPrompt() {
    clearTimeout(timerPrompt); timerPrompt = null;
    if (!configurada || $('#ia-prompt').disabled) return;
    const texto = normalizarPrompt($('#ia-prompt').value), versao = ++revisao;
    gravacaoPrompt = gravacaoPrompt.then(async () => {
      if (versao !== revisao) return;
      try {
        avisoConfig('Salvando comando…');
        const atual = await api('/api/resumos/configuracao');
        if (versao !== revisao) return;
        // Snapshot público mantém compatibilidade com motores anteriores.
        // O motor atual faz merge atômico somente do prompt, preservando os demais campos.
        const salva = await api('/api/resumos/configuracao', { method: 'POST',
          body: JSON.stringify({ ...atual.configuracao, prompt: texto, somentePrompt: true }) });
        if (versao !== revisao) return;
        if (salva.configuracao?.prompt !== texto) throw new Error('O motor não confirmou o comando. Tente salvar novamente.');
        avisoConfig('Comando salvo automaticamente.' + (outrosAlterados ? ' Os outros campos ainda precisam ser salvos.' : ''));
        aoSalvar?.();
      } catch (erro) { if (versao === revisao) avisoConfig(`Comando não salvo: ${erro.message}`); }
    });
  }

  async function salvarConfiguracao() {
      if (!$('#formulario-ia').reportValidity()) { avisoConfig('Revise os campos indicados antes de salvar.'); return false; }
      clearTimeout(timerPrompt); timerPrompt = null; revisao++;
      bloquearFormulario(true); avisoConfig('Salvando…');
      const dados = Object.fromEntries(Object.entries(campos).map(([nome, id]) => [nome, $('#' + id).value]));
      dados.apiKey = $('#ia-chave').value; dados.removerChave = $('#ia-remover-chave').checked;
      // Preferência efetiva EXPLÍCITA quando conhecida. Sem leitura do
      // catálogo, o campo é omitido: o motor mantém o que está salvo.
      if (catalogo && estiloPadrao) dados.estiloPadrao = estiloPadrao;
      if (preferenciaConhecida(preferenciaRaciocinio)) dados.raciocinio = preferenciaRaciocinio;
      // Compatível também com motores anteriores, que exigem o marcador.
      if (dados.prompt.trim() && !dados.prompt.includes('{transcricao}')) dados.prompt = dados.prompt.trim() + '\n\nTranscrição:\n{transcricao}';
      try {
        await gravacaoPrompt;
        await gravacaoEstilo;
        await gravacaoRaciocinio;
        const salva = await api('/api/resumos/configuracao', { method: 'POST', body: JSON.stringify(dados) });
        preencherConfiguracao(salva);
        avisoConfig('Configuração de IA salva.');
        // Com a configuração válida, a preferência de estilo volta a ser legível.
        await carregarEstilos();
        return true;
      } catch (erro) { avisoConfig(erro.message, 'erro'); return false; }
      finally { $('#ia-chave').value = ''; bloquearFormulario(false); }
  }

  function ligar() {
    bloquearFormulario(true);
    $('#formulario-ia').addEventListener('input', e => {
      // O seletor de estilo é salvo na hora, no próprio `change`.
      if (e.target.id === 'ia-estilo-padrao' || e.target.id === 'ia-raciocinio') return;
      if (e.target.id === 'ia-prompt' && configurada) {
        revisao++; clearTimeout(timerPrompt);
        avisoConfig('Comando alterado. Salvamento automático em andamento…');
        timerPrompt = setTimeout(salvarPrompt, 750);
      } else {
        outrosAlterados = true;
        avisoConfig('Alterações não salvas. Clique em Salvar configuração de IA.');
      }
    });
    $('#ia-prompt').addEventListener('blur', () => { if (timerPrompt) salvarPrompt(); });
    $('#ia-estilo-padrao').addEventListener('change', salvarEstiloPadrao);
    $('#ia-raciocinio').addEventListener('change', salvarRaciocinio);
    $('#ia-estilo-tentar').addEventListener('click', () => void carregarEstilos());
    $('#formulario-ia').addEventListener('submit', async e => {
      e.preventDefault(); await salvarConfiguracao();
    });
    $('#ia-provedor').addEventListener('change', () => {
      const p = provedores.find(p => p.id === $('#ia-provedor').value);
      $('#ia-endpoint').value = p?.baseUrl ?? ''; $('#ia-endpoint').readOnly = ['openai', 'anthropic'].includes(p?.id);
      $('#ia-chave').value = ''; $('#ia-concorrencia').value = p?.id === 'ollama' ? '1' : '2';
      $('#ia-modelos').replaceChildren();
      $('#ia-protecao').textContent = 'Salve para verificar a chave vinculada a este destino.';
    });
    $('#ia-endpoint').addEventListener('change', () => { $('#ia-chave').value = ''; $('#ia-modelos').replaceChildren(); });
    $('#ia-testar').addEventListener('click', async () => {
      if (!await salvarConfiguracao()) return;
      bloquearFormulario(true); avisoConfig('Testando a configuração salva…');
      try {
        const resultado = await api('/api/resumos/testar', { method: 'POST', body: '{}' });
        $('#ia-modelos').replaceChildren(...resultado.modelos.map(modelo => { const o = document.createElement('option'); o.value = modelo; return o; }));
        avisoConfig(resultado.mensagem);
      }
      catch (erro) { avisoConfig(erro.message); }
      finally { bloquearFormulario(false); }
    });
    $('#resumos-fechar').addEventListener('click', () => dialogo.close());
    dialogo.addEventListener('close', () => { pedido++; estimativa = null; });
    $('#resumos-confirmar').addEventListener('click', async () => {
      if (!estimativa) return;
      $('#resumos-confirmar').disabled = true;
      try {
        const resultado = await api('/api/resumos/gerar', { method: 'POST', body: JSON.stringify({ videoIds: ids,
          ...(contexto.estilo ? { estilo: contexto.estilo } : {}), ...(contexto.novaVersao ? { novaVersao: true } : {}),
          assinaturaEstimativa: estimativa.assinaturaEstimativa, confirmarCusto: true, chaveRequisicao: crypto.randomUUID() }) });
        // O contexto (estilo, outra versão) vai junto: quem pediu sabe qual
        // aba deve acompanhar a geração que acabou de ser enfileirada.
        dialogo.close(); await aoEnfileirar(resultado, contexto);
      } catch (erro) {
        if (erro.codigo === 'estimativa_alterada') {
          // Configuração, estilo ou transcrição mudaram entre a estimativa e a
          // confirmação: o motor recusou. Refaz a estimativa para confirmar de novo.
          await abrir(ids, contexto);
          if (dialogo.open) $('#resumos-erro').textContent = 'A configuração ou o conteúdo mudou. A estimativa foi refeita; confira e confirme novamente.';
          return;
        }
        $('#resumos-erro').textContent = erro.message; $('#resumos-confirmar').disabled = false;
      }
    });
    $('#historico-resumos-fechar').addEventListener('click', () => historico.close());
  }
  return {
    ligar, abrir, abrirHistorico, carregarConfiguracao, garantirEstilos, rotuloEstilo,
    get catalogo() { return catalogo; },
    get estiloPadrao() { return estiloPadrao; },
  };
}
