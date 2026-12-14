/** Configuração, estimativa e histórico; a fonte de verdade permanece no motor. */
export function criarResumosUI({ api, aoEnfileirar, aoSalvar }) {
  const $ = seletor => document.querySelector(seletor);
  const dialogo = $('#dialogo-resumos');
  const historico = $('#dialogo-historico-resumos');
  let ids = [], estimativa = null, pedido = 0, provedores = [];
  // Estilo e "outra versão" do pedido em curso: viajam na estimativa e na confirmação.
  let contexto = { estilo: undefined, novaVersao: false };
  let configurada = false, timerPrompt, revisao = 0, outrosAlterados = false;
  let gravacaoPrompt = Promise.resolve();
  const normalizarPrompt = texto => texto.trim() && !texto.includes('{transcricao}')
    ? texto.trim() + '\n\nTranscrição:\n{transcricao}' : texto.trim();
  const campos = { provedor: 'ia-provedor', modelo: 'ia-modelo', baseUrl: 'ia-endpoint', prompt: 'ia-prompt',
    versaoPrompt: 'ia-versao', contexto: 'ia-contexto', maxSaida: 'ia-saida', concorrencia: 'ia-concorrencia',
    timeoutSegundos: 'ia-timeout', precoEntrada: 'ia-preco-entrada', precoSaida: 'ia-preco-saida' };
  const avisoConfig = texto => { $('#ia-resultado').textContent = texto; };
  const bloquearFormulario = bloqueado => {
    $('#formulario-ia').setAttribute('aria-busy', String(bloqueado));
    $('#formulario-ia').querySelectorAll('input, select, textarea, button').forEach(el => { el.disabled = bloqueado; });
  };
  function preencherConfiguracao(atual) {
    configurada = Boolean(atual.configuracao);
    outrosAlterados = false;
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
      preencherConfiguracao(atual); avisoConfig('Configuração carregada.');
    } catch (erro) { avisoConfig(erro.message); }
    finally { bloquearFormulario(false); }
  }

  /**
   * Abre a estimativa. `opcoes.estilo` é a aba escolhida no painel (ausente =
   * Personalizado, como no lote manual e no cliente antigo); `novaVersao` é a
   * ação explícita de gerar outra versão do mesmo estilo.
   */
  async function abrir(videoIds, opcoes = {}) {
    ids = [...videoIds]; estimativa = null;
    contexto = { estilo: opcoes.estilo, novaVersao: opcoes.novaVersao === true };
    const atual = ++pedido;
    const entrada = { videoIds: ids, ...(contexto.estilo ? { estilo: contexto.estilo } : {}), ...(contexto.novaVersao ? { novaVersao: true } : {}) };
    $('#resumos-custo').textContent = 'Calculando estimativa…';
    $('#resumos-estilo').textContent = contexto.estilo ? `Estilo: ${contexto.estilo}${contexto.novaVersao ? ' · outra versão' : ''}` : '';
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
      // Compatível também com motores anteriores, que exigem o marcador.
      if (dados.prompt.trim() && !dados.prompt.includes('{transcricao}')) dados.prompt = dados.prompt.trim() + '\n\nTranscrição:\n{transcricao}';
      try {
        await gravacaoPrompt;
        const salva = await api('/api/resumos/configuracao', { method: 'POST', body: JSON.stringify(dados) });
        preencherConfiguracao(salva); avisoConfig('Configuração de IA salva.'); aoSalvar?.(); return true;
      } catch (erro) { avisoConfig(erro.message); return false; }
      finally { $('#ia-chave').value = ''; bloquearFormulario(false); }
  }

  function ligar() {
    bloquearFormulario(true);
    $('#formulario-ia').addEventListener('input', e => {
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
        dialogo.close(); await aoEnfileirar(resultado);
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
  return { ligar, abrir, abrirHistorico, carregarConfiguracao };
}
