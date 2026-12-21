/**
 * "Raciocínio nos resumos" e contrato com o proxy LiteLLM (SPEC 2026-12-21)
 * em Chromium real via Playwright.
 *
 * Aplicação e SQLite descartáveis; provedor HTTP controlado que imita o proxy
 * (`/model/info` com a declaração de cada destino, recusa do contrato antes de
 * qualquer chamada ao destino, confirmação na resposta); ingestão simulada por
 * `executorYtdlp` dublê. Nenhum serviço, modelo, chave ou YouTube real.
 *
 * A preferência é conferida no que o provedor controlado RECEBEU (cabeçalho,
 * corpo e consultas a `/model/info`), não no rótulo da tela.
 * Evidências (capturas) vão para `CONTEXTFLOW_EVIDENCIAS` ou para a pasta
 * temporária.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { ErroDominio } from '../../src/motor/src/nucleo/erros.ts';
import { RepositorioTranscricoesSqlite } from '../../src/motor/src/persistencia/repositorio-transcricoes.ts';
import { listarEstilos } from '../../src/motor/src/modulos/resumos/estilos.ts';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
mkdirSync(join(raiz, 'testes/.tmp'), { recursive: true });
const pasta = mkdtempSync(join(raiz, 'testes/.tmp/raciocinio-ui-'));
const evidencia = resolve(process.env.CONTEXTFLOW_EVIDENCIAS ?? pasta);
mkdirSync(evidencia, { recursive: true });

const dormir = ms => new Promise(ok => setTimeout(ok, ms));
const esperar = async (condicao, ms = 20000) => {
  const fim = Date.now() + ms;
  for (;;) {
    if (await condicao()) return;
    if (Date.now() > fim) throw new Error('Condição não satisfeita no prazo.');
    await dormir(50);
  }
};

/* --------------------------------------------- provedor HTTP controlado */

const DECLARACAO = { contextflow_raciocinio: { desativar: { parametros: { chat_template_kwargs: { enable_thinking: false } } } } };
const destino = (modelName, modelo, declarado = true) => ({
  model_name: modelName,
  litellm_params: { model: modelo, api_base: 'http://127.0.0.1:9/v1' },
  ...(declarado ? { model_info: DECLARACAO } : {}),
});
const estado = {
  texto: 'RESUMO-CONTROLADO.',
  destinos: [
    destino('pool-ok', 'nvidia_nim/nemotron-lab'), destino('pool-ok', 'openai/destino-a'),
    destino('pool-misto', 'openai/destino-a'), destino('pool-misto', 'openai/destino-c', false),
    destino('sem-declaracao', 'openai/destino-c', false),
  ],
};
/** Tudo o que o provedor controlado recebeu, na ordem. */
const pedidos = [];
const geracoes = () => pedidos.filter(p => p.metodo === 'POST');
const consultas = () => pedidos.filter(p => p.metodo === 'GET' && /^\/(v1\/)?model\/info$/.test(p.caminho));

const mock = createServer(async (req, res) => {
  const partes = [];
  for await (const p of req) partes.push(Buffer.from(p));
  const corpo = partes.length ? JSON.parse(Buffer.concat(partes).toString()) : null;
  const caminho = req.url ?? '';
  const cabecalhos = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), String(v ?? '')]));
  pedidos.push({ metodo: req.method ?? 'GET', caminho, cabecalhos, corpo });
  const responder = (status, json, extras = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', ...extras });
    res.end(JSON.stringify(json));
  };
  if (req.method === 'GET' && /^\/(v1\/)?model\/info$/.test(caminho)) return responder(200, { data: estado.destinos });
  if (req.method === 'GET') return responder(200, { data: [...new Set(estado.destinos.map(d => d.model_name))].map(id => ({ id })) });

  // Contrato do gancho no proxy: a preferência vai só no cabeçalho.
  const preferencia = cabecalhos['x-contextflow-raciocinio'];
  const grupo = corpo?.model;
  const doGrupo = estado.destinos.filter(d => d.model_name === grupo);
  const declarados = doGrupo.filter(d => d.model_info);
  if (preferencia !== undefined && preferencia !== 'desativado') {
    return responder(400, { error: { message: 'valor inválido', type: 'invalid_request_error', code: 'contextflow_raciocinio_valor_invalido' } });
  }
  if (preferencia === 'desativado' && (doGrupo.length === 0 || declarados.length !== doGrupo.length)) {
    // Recusado antes de qualquer chamada ao destino.
    return responder(409, { error: { message: 'CORPO-PRIVADO-DO-PROVEDOR', type: 'invalid_request_error', code: 'contextflow_raciocinio_nao_suportado',
      provider_specific_fields: { error: { code: 'contextflow_raciocinio_nao_suportado', message: 'CORPO-PRIVADO-DO-PROVEDOR', type: 'contextflow_contrato' } } } });
  }
  const confirmado = preferencia === 'desativado' ? { 'x-contextflow-raciocinio': 'desativado' } : {};
  return responder(200, { choices: [{ message: { content: estado.texto }, finish_reason: 'stop' }], usage: { prompt_tokens: 20, completion_tokens: 10 } }, {
    'x-litellm-version': '1.114.2', 'x-litellm-call-id': `call-lab-${geracoes().length}`,
    'x-litellm-model-id': 'id-lab', 'x-litellm-model-group': String(grupo),
    'x-litellm-model-name': doGrupo[0]?.litellm_params.model ?? 'desconhecido',
    'x-litellm-attempted-retries': '0', 'x-litellm-attempted-fallbacks': '0', ...confirmado,
  });
});

/* ----------------------------------------------------- ingestão simulada */

const VIDEOS = { impvideo001: {}, impvideo002: {} };
const pendentes = [];
let aoChegar = null;
const modo = { segurar: false };
const espera = sinal => {
  if (!modo.segurar) return Promise.resolve();
  return new Promise((ok, falhar) => {
    pendentes.push(ok);
    sinal?.addEventListener('abort', () => falhar(new ErroDominio('trabalho_cancelado', 'Importação cancelada.', 409)), { once: true });
    aoChegar?.(); aoChegar = null;
  });
};
const soltar = () => { modo.segurar = false; for (const p of pendentes.splice(0)) p(); };
const executor = {
  async disponivel() { return { disponivel: true, versao: 'fixture', caminho: 'fixture' }; },
  async inspecionar(url, sinal) {
    const id = new URL(url).searchParams.get('v');
    await espera(sinal);
    const item = VIDEOS[id];
    if (!item) throw new ErroDominio('video_indisponivel', 'Este vídeo não está disponível.', 502);
    return { id, titulo: `Vídeo ${id}`, canalId: 'canal-fixture', canalNome: 'Canal fixture', duracaoSegundos: 120,
      miniaturaUrl: null, publicadoEm: null, legendasManuais: [], legendasAutomaticas: ['pt'] };
  },
  async baixarLegenda(url, _idiomas, sinal) {
    const id = new URL(url).searchParams.get('v');
    await espera(sinal);
    return { idioma: 'pt', origem: 'manual', segmentos: [{ inicioMs: 0, fimMs: 4000, texto: `FONTE-RESOLVIDA-${id}. Segunda frase da fonte.` }] };
  },
  async descobrirPlaylist() {},
};

/* ------------------------------------------------------------- aplicação */

let app, base;
const subir = async () => {
  app = criarAplicacao(carregarConfig({ ...process.env, CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste' }), { executorYtdlp: executor });
  app.iniciarPersistencia();
  await new Promise(ok => app.servidor.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${app.servidor.address().port}`;
};
const reiniciar = async () => { await app.encerrar(); await subir(); };
const req = async (caminho, corpo, metodo) => {
  const r = await fetch(base + caminho, { method: metodo ?? (corpo === undefined ? 'GET' : 'POST'), headers: { 'content-type': 'application/json' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
  const j = await r.json();
  if (!j.ok) { const e = new Error(`${j.erro?.codigo}: ${j.erro?.mensagem}`); e.status = r.status; e.codigo = j.erro?.codigo; throw e; }
  return j.dados;
};
const resumosNaFila = async () => (await req('/api/trabalhos?limite=100')).itens.filter(j => j.tipo === 'gerar-resumo');
const esperarResumos = n => esperar(async () => {
  const lista = await resumosNaFila();
  return lista.length === n && lista.every(j => ['concluido', 'falhou', 'cancelado'].includes(j.estado));
});
const preferenciaSalva = async () => (await req('/api/resumos/configuracao')).configuracao?.raciocinio;
/** Trabalho de resumo mais recente de um vídeo (a lista vem do mais novo para o mais antigo). */
const trabalhoDoVideo = async videoId => (await resumosNaFila())
  .filter(j => j.videoId === videoId).sort((a, b) => b.criadoEm.localeCompare(a.criadoEm))[0];
const videoImportado = async youtubeId => (await req('/api/biblioteca?limite=100')).itens.find(v => v.youtubeId === youtubeId);

let browser, page;
const falhas = [], erros = [];
let total = 0;
const teste = async (nome, fn) => {
  total++;
  try { await fn(); console.log(`PASS ${nome}`); }
  catch (e) { falhas.push(nome); console.error(`FAIL ${nome}: ${e.stack}`); await page.screenshot({ path: join(evidencia, `falha-${total}.png`) }).catch(() => {}); }
  finally {
    // Uma falha não pode contaminar o próximo cenário: rotas e janela aberta
    // são descartadas aqui.
    await page.unrouteAll().catch(() => {});
    await page.setViewportSize({ width: 1440, height: 1000 }).catch(() => {});
    if (await page.locator('#dialogo-adicionar').isVisible().catch(() => false)) await page.locator('#cancelar-adicionar').click().catch(() => {});
    if (await page.locator('#dialogo-resumos').isVisible().catch(() => false)) await page.locator('#resumos-fechar').click().catch(() => {});
    soltar();
  }
};

try {
  await new Promise(ok => mock.listen(0, '127.0.0.1', ok));
  const endpoint = `http://127.0.0.1:${mock.address().port}`;
  await subir();

  // Vídeos com transcrição, inseridos direto no banco (sem rede).
  const bd = app.banco.db;
  const transcricoes = new RepositorioTranscricoesSqlite(bd);
  for (const id of ['ep-1', 'ep-2', 'ep-3']) {
    const yt = id.replace('-', '').padEnd(11, '0');
    bd.prepare(`INSERT INTO videos(id,youtube_id,titulo,url,estado,criado_em,atualizado_em)
      VALUES(?,?,?,?,'pronto','2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z')`).run(id, yt, `Vídeo ${id}`, `https://youtu.be/${yt}`);
    transcricoes.salvarSincrono({ videoId: id, idioma: 'pt', origem: 'manual', estado: 'pronta', atualizadoEm: new Date().toISOString(),
      segmentos: [{ inicioMs: 0, fimMs: 5000, texto: `Fonte do vídeo ${id}. Segunda frase da fonte. Terceira frase.` }] });
  }

  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => erros.push(e.message));

  // Corpos dos pedidos da interface: a preferência precisa viajar EXPLÍCITA.
  const corpos = { configuracao: [] };
  page.on('request', r => {
    if (r.method() !== 'POST' || !r.postData()) return;
    if (new URL(r.url()).pathname === '/api/resumos/configuracao') corpos.configuracao.push(JSON.parse(r.postData()));
  });

  /* ---------------------------------------------------------- utilidades */

  const confirmarHabilitado = async () => {
    await page.locator('#dialogo-resumos[open]').waitFor();
    await page.waitForFunction(() => !document.querySelector('#resumos-confirmar').disabled);
  };
  const irParaConfiguracoes = async () => {
    await page.locator('[data-aba="configuracoes"]').click();
    await page.waitForFunction(() => { const s = document.querySelector('#ia-raciocinio'); return s && !s.disabled; });
  };
  const irParaBiblioteca = async () => {
    await page.locator('[data-aba="biblioteca"]').click();
    await page.locator('tr[data-id="ep-1"]').waitFor();
  };
  const escolherRaciocinio = async valor => {
    const rotulo = valor === 'desativar' ? 'Desativar raciocínio' : 'Padrão do provedor';
    await page.locator('#ia-raciocinio').selectOption(valor);
    await page.waitForFunction(r => document.querySelector('#ia-resultado').textContent.includes(`Raciocínio nos resumos salvo: ${r}.`), rotulo);
  };
  const salvarModelo = async modelo => {
    await page.locator('#ia-modelo').fill(modelo);
    await page.locator('#ia-salvar').click();
    await page.waitForFunction(() => document.querySelector('#ia-resultado').textContent.includes('Configuração de IA salva'));
  };
  const abrirEstimativa = async ids => {
    await irParaBiblioteca();
    if (await page.locator('#limpar-selecao').isEnabled()) await page.locator('#limpar-selecao').click();
    for (const id of ids) await page.locator(`#corpo-biblioteca tr[data-id="${id}"] input[type="checkbox"]`).check();
    await page.locator('#gerar-resumos-selecao').click();
    await confirmarHabilitado();
  };
  const confirmarGeracao = async () => {
    await page.locator('#resumos-confirmar').click();
    await page.locator('#dialogo-resumos').waitFor({ state: 'hidden' });
  };
  const esperarEstilosAdicionar = () => page.waitForFunction(n => {
    const s = document.querySelector('#adicionar-estilo');
    return s && !s.disabled && s.options.length === n;
  }, listarEstilos().length);

  /* ------------------------------------------------------------- cenários */

  await teste('Configurações: seletor nasce em "Padrão do provedor", salva na hora e sobrevive a recarga, teclado e reinício do motor', async () => {
    await page.goto(base + '/#configuracoes');
    // Sem provedor salvo, o seletor fica bloqueado e diz por quê. A leitura da
    // configuração termina quando a nota deixa de estar vazia.
    await page.waitForFunction(() => document.querySelector('#ia-raciocinio-nota')?.textContent.length > 0);
    assert.equal(await page.locator('#ia-raciocinio').isDisabled(), true);
    assert.deepEqual(await page.locator('#ia-raciocinio option').allInnerTexts(), ['Padrão do provedor', 'Desativar raciocínio']);
    assert.deepEqual(await page.locator('#ia-raciocinio option').evaluateAll(os => os.map(o => o.value)), ['padrao', 'desativar']);
    assert.match(await page.locator('#ia-raciocinio-nota').innerText(), /Salve o provedor e o modelo/);
    assert.equal(await page.getByRole('combobox', { name: /Raciocínio nos resumos/ }).count(), 1, 'nome acessível do seletor');
    assert.equal(pedidos.length, 0, 'carregar a tela não consulta o provedor');

    // Salva o provedor pelo próprio formulário.
    await page.locator('#ia-provedor').selectOption('compativel');
    await page.locator('#ia-modelo').fill('pool-ok');
    await page.locator('#ia-endpoint').fill(endpoint);
    await page.locator('#ia-salvar').click();
    await page.waitForFunction(() => document.querySelector('#ia-resultado').textContent.includes('Configuração de IA salva'));
    await page.waitForFunction(() => document.querySelector('#ia-raciocinio')?.disabled === false);
    assert.equal(await page.locator('#ia-raciocinio').inputValue(), 'padrao', 'configuração antiga ou nova começa no padrão do provedor');
    assert.match(await page.locator('#ia-raciocinio-nota').innerText(), /proxy LiteLLM/);
    assert.equal(await preferenciaSalva(), 'padrao');

    // A troca é salva no motor na hora, sem depender do formulário inteiro.
    await escolherRaciocinio('desativar');
    assert.equal(await preferenciaSalva(), 'desativar');
    assert.deepEqual(corpos.configuracao.at(-1), { somenteRaciocinio: true, raciocinio: 'desativar' });
    assert.equal(geracoes().length, 0, 'salvar a preferência não chama o modelo');
    assert.equal(consultas().length, 0, 'salvar a preferência não consulta o contrato');
    assert.match(await page.locator('#ia-raciocinio-nota').innerText(), /exige o contrato configurado no proxy LiteLLM/);
    await page.locator('#ia-raciocinio').scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(evidencia, '01-configuracoes-raciocinio.png') });

    // "Salvar e testar conexão" informa o que o motor verificou no proxy.
    await page.locator('#ia-testar').click();
    await page.waitForFunction(() => document.querySelector('#ia-resultado').textContent.includes('Contrato de raciocínio declarado por 2 destino(s) do grupo "pool-ok"'));
    assert.equal(geracoes().length, 0, 'testar a conexão não gera resumo');
    assert.equal(consultas().length, 1, 'a verificação é uma leitura de /model/info');

    // Recarga.
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#ia-raciocinio')?.value === 'desativar' && !document.querySelector('#ia-raciocinio').disabled);
    assert.equal(await preferenciaSalva(), 'desativar');

    // Teclado: o seletor é um controle nativo; a troca também é salva na hora.
    await page.locator('#ia-raciocinio').focus();
    await page.keyboard.press('ArrowUp');
    await page.waitForFunction(() => document.querySelector('#ia-resultado').textContent.includes('Raciocínio nos resumos salvo: Padrão do provedor.'));
    assert.equal(await preferenciaSalva(), 'padrao');
    await page.locator('#ia-raciocinio').focus();
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => document.querySelector('#ia-resultado').textContent.includes('Raciocínio nos resumos salvo: Desativar raciocínio.'));
    assert.equal(await preferenciaSalva(), 'desativar');

    // Reiniciar o motor conserva a escolha.
    await reiniciar();
    await page.goto(base + '/#configuracoes');
    await page.waitForFunction(() => document.querySelector('#ia-raciocinio')?.value === 'desativar' && !document.querySelector('#ia-raciocinio').disabled);
    assert.equal(await preferenciaSalva(), 'desativar');
    // O formulário inteiro também leva a preferência explícita: não a apaga.
    await salvarModelo('pool-ok');
    assert.equal(await preferenciaSalva(), 'desativar');
    assert.equal(corpos.configuracao.at(-1).raciocinio, 'desativar');
  });

  await teste('Geração individual: a estimativa mostra a preferência; "Desativar" envia só o cabeçalho e é confirmado; "Padrão" não envia nada', async () => {
    const antes = { geracoes: geracoes().length, consultas: consultas().length, trabalhos: (await resumosNaFila()).length };
    await abrirEstimativa(['ep-1']);
    assert.equal(await page.locator('#resumos-raciocinio').innerText(), 'Raciocínio nos resumos: Desativar raciocínio.');
    assert.equal(geracoes().length, antes.geracoes, 'estimar não chama o provedor');
    assert.equal(consultas().length, antes.consultas, 'estimar não consulta o contrato');
    await page.screenshot({ path: join(evidencia, '02-estimativa-raciocinio.png') });
    await confirmarGeracao();
    await esperarResumos(antes.trabalhos + 1);

    const pedido = geracoes().at(-1);
    assert.equal(pedido.cabecalhos['x-contextflow-raciocinio'], 'desativado', 'o provedor controlado recebeu o cabeçalho');
    assert.deepEqual(Object.keys(pedido.corpo).sort(), ['max_tokens', 'messages', 'model', 'stream'], 'nenhum parâmetro de raciocínio no corpo');
    assert.equal(pedido.corpo.model, 'pool-ok');
    assert.equal(consultas().length, antes.consultas + 1, 'o contrato foi verificado antes da chamada de geração');
    const trabalho = await trabalhoDoVideo('ep-1');
    assert.equal(trabalho.estado, 'concluido');
    assert.equal(trabalho.resultado.raciocinio, 'desativar');
    const diagnostico = trabalho.resultado.diagnostico.at(-1);
    assert.equal(diagnostico.preferencia, 'desativar');
    assert.equal(diagnostico.preferenciaConfirmada, true, 'o proxy confirmou a preferência na resposta');
    assert.equal(diagnostico.statusHttp, 200);
    const versoes = (await req('/api/resumos/ep-1')).versoes;
    assert.equal(versoes.filter(v => v.estado === 'pronto').length, 1);
    assert.equal(versoes.find(v => v.estado === 'pronto').texto, estado.texto);
    await page.reload();
    await page.waitForFunction(() => document.querySelector('tr[data-id="ep-1"] .resumo-linha')?.textContent.includes('RESUMO-CONTROLADO'));

    // "Padrão do provedor": nenhum cabeçalho, nenhuma consulta ao contrato.
    await irParaConfiguracoes();
    await escolherRaciocinio('padrao');
    const meio = { geracoes: geracoes().length, consultas: consultas().length, trabalhos: (await resumosNaFila()).length };
    await abrirEstimativa(['ep-2']);
    assert.equal(await page.locator('#resumos-raciocinio').innerText(), 'Raciocínio nos resumos: Padrão do provedor.');
    await confirmarGeracao();
    await esperarResumos(meio.trabalhos + 1);
    const outro = geracoes().at(-1);
    assert.equal(outro.cabecalhos['x-contextflow-raciocinio'], undefined, 'nenhum cabeçalho de raciocínio');
    assert.deepEqual(Object.keys(outro.corpo).sort(), ['max_tokens', 'messages', 'model', 'stream'], 'nenhum parâmetro extra no corpo');
    assert.equal(consultas().length, meio.consultas, 'o contrato não é consultado no padrão do provedor');
    const trabalhoPadrao = await trabalhoDoVideo('ep-2');
    assert.equal(trabalhoPadrao.estado, 'concluido');
    assert.equal(trabalhoPadrao.resultado.raciocinio, 'padrao');
    assert.equal(trabalhoPadrao.resultado.diagnostico.at(-1).preferenciaConfirmada, null);
    // O resumo feito com "Desativar" continua na Biblioteca e no histórico.
    assert.equal((await req('/api/resumos/ep-1')).versoes.filter(v => v.estado === 'pronto').length, 1);
  });

  await teste('Lote: todos os pedidos levam a preferência; destino sem declaração é recusado sem nenhuma chamada de geração', async () => {
    await irParaConfiguracoes();
    await escolherRaciocinio('desativar');
    const antes = { geracoes: geracoes().length, trabalhos: (await resumosNaFila()).length };
    await abrirEstimativa(['ep-2', 'ep-3']);
    assert.equal(await page.locator('#resumos-raciocinio').innerText(), 'Raciocínio nos resumos: Desativar raciocínio.');
    assert.equal(await page.locator('#resumos-resumo').innerText(), '2 vídeos selecionados · 2 elegíveis · 0 resumos já prontos reaproveitados · 0 inelegíveis');
    await confirmarGeracao();
    await esperarResumos(antes.trabalhos + 2);
    assert.equal(geracoes().length, antes.geracoes + 2, 'uma chamada por vídeo do lote');
    for (const pedido of geracoes().slice(-2)) {
      assert.equal(pedido.cabecalhos['x-contextflow-raciocinio'], 'desativado');
      assert.deepEqual(Object.keys(pedido.corpo).sort(), ['max_tokens', 'messages', 'model', 'stream']);
    }
    // ep-2 já tinha resumo feito no padrão do provedor: a preferência nova cria
    // outra versão, sem apagar nem reaproveitar a anterior.
    const prontos = async id => (await req(`/api/resumos/${id}`)).versoes.filter(v => v.estado === 'pronto');
    assert.equal((await prontos('ep-2')).length, 2);
    assert.equal(new Set((await prontos('ep-2')).map(v => v.revisaoInstrucoes)).size, 2, 'identidades distintas');
    assert.equal((await prontos('ep-3')).length, 1);

    // Destino sem declaração: recusado de forma compreensível, sem chamar o modelo.
    await irParaConfiguracoes();
    await salvarModelo('sem-declaracao');
    assert.equal(await preferenciaSalva(), 'desativar');
    const meio = { geracoes: geracoes().length, consultas: consultas().length, trabalhos: (await resumosNaFila()).length };
    await abrirEstimativa(['ep-3']);
    // A recusa é recuperável: a confirmação fica aberta, com o motivo.
    await page.locator('#resumos-confirmar').click();
    await page.waitForFunction(() => document.querySelector('#resumos-erro').textContent.includes('não declaram'));
    const erro = await page.locator('#resumos-erro').innerText();
    assert.match(erro, /1 de 1 destino\(s\) do grupo "sem-declaracao" não declaram model_info\.contextflow_raciocinio\.desativar\.parametros/);
    assert.match(erro, /platform\/exemplos\/litellm/, 'a mensagem orienta como resolver');
    assert.equal(await page.locator('#resumos-confirmar').isEnabled(), true, 'recuperável: o usuário pode corrigir e tentar de novo');
    assert.equal(geracoes().length, meio.geracoes, 'nenhuma chamada de geração');
    assert.equal(consultas().length, meio.consultas + 1, 'só a leitura de /model/info');
    assert.equal((await resumosNaFila()).length, meio.trabalhos, 'nenhum trabalho enfileirado');
    await page.screenshot({ path: join(evidencia, '03-recusa-do-contrato.png') });
    await page.locator('#resumos-fechar').click();

    // Com "Padrão do provedor", o mesmo destino volta a funcionar.
    await irParaConfiguracoes();
    await escolherRaciocinio('padrao');
    await abrirEstimativa(['ep-3']);
    await confirmarGeracao();
    await esperarResumos(meio.trabalhos + 1);
    assert.equal(geracoes().at(-1).cabecalhos['x-contextflow-raciocinio'], undefined);
    assert.equal((await trabalhoDoVideo('ep-3')).estado, 'concluido');

    // Configuração de volta para o destino declarado.
    await irParaConfiguracoes();
    await salvarModelo('pool-ok');
    await escolherRaciocinio('desativar');
  });

  await teste('Resumo após importação: a preferência é congelada no aceite; alterá-la depois não muda o pedido aceito', async () => {
    await page.goto(base);
    await page.locator('tr[data-id="ep-1"]').waitFor();
    const antes = { geracoes: geracoes().length, trabalhos: (await resumosNaFila()).length };

    // Importação aceita com "Desativar raciocínio"; a transcrição fica pendente.
    modo.segurar = true;
    await page.locator('#abrir-adicionar-link').click();
    await page.locator('#adicionar-url').fill('https://youtu.be/impvideo001');
    await page.locator('#adicionar-resumir').check();
    await esperarEstilosAdicionar();
    const aceito = page.waitForResponse(r => r.url().endsWith('/api/trabalhos') && r.request().method() === 'POST');
    await page.locator('#confirmar-adicionar').click();
    await aceito;
    await page.locator('#dialogo-adicionar').waitFor({ state: 'hidden' });

    // A preferência muda DEPOIS do aceite e antes de a transcrição chegar.
    await irParaConfiguracoes();
    await escolherRaciocinio('padrao');
    soltar();
    await esperarResumos(antes.trabalhos + 1);
    const pedido = geracoes().at(-1);
    assert.equal(pedido.cabecalhos['x-contextflow-raciocinio'], 'desativado', 'o pedido aceito manteve a preferência do aceite');
    assert.match(pedido.corpo.messages[0].content, /FONTE-RESOLVIDA-impvideo001/);
    const trabalho = await trabalhoDoVideo((await videoImportado('impvideo001')).id);
    assert.equal(trabalho.estado, 'concluido');
    assert.equal(trabalho.resultado.raciocinio, 'desativar');

    // Nova importação já com "Padrão do provedor": nada é enviado.
    const meio = { geracoes: geracoes().length, trabalhos: (await resumosNaFila()).length };
    await irParaBiblioteca();
    await page.locator('#abrir-adicionar-link').click();
    await page.locator('#adicionar-url').fill('https://youtu.be/impvideo002');
    await page.locator('#adicionar-resumir').check();
    await esperarEstilosAdicionar();
    await page.locator('#confirmar-adicionar').click();
    await page.locator('#dialogo-adicionar').waitFor({ state: 'hidden' });
    await esperarResumos(meio.trabalhos + 1);
    const outro = geracoes().at(-1);
    assert.equal(outro.cabecalhos['x-contextflow-raciocinio'], undefined);
    assert.match(outro.corpo.messages[0].content, /FONTE-RESOLVIDA-impvideo002/);
    assert.equal(geracoes().length, meio.geracoes + 1);
    assert.equal((await trabalhoDoVideo((await videoImportado('impvideo002')).id)).resultado.raciocinio, 'padrao');
  });

  await teste('Falhas da preferência: motor anterior e recusa ao salvar não inventam um valor', async () => {
    // Motor em execução anterior a esta interface: não devolve o campo.
    const atual = await req('/api/resumos/configuracao');
    const rota = '**/api/resumos/configuracao';
    await page.route(rota, r => r.request().method() === 'GET'
      ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, dados: { ...atual, configuracao: { ...atual.configuracao, raciocinio: undefined } } }) })
      : r.continue());
    // A tela já pode estar em #configuracoes: ir para o mesmo endereço não
    // recarrega. `reload` garante uma leitura nova (e a rota instalada).
    await page.goto(base + '/#configuracoes');
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#ia-raciocinio-nota')?.textContent.length > 0);
    assert.equal(await page.locator('#ia-raciocinio').isDisabled(), true);
    assert.match(await page.locator('#ia-raciocinio-nota').innerText(), /anterior a esta interface/);
    await page.unroute(rota);

    // Recusa ao salvar: o seletor volta ao último valor confirmado.
    await page.route(rota, r => r.request().method() === 'POST'
      ? r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, erro: { codigo: 'indisponivel', mensagem: 'Serviço indisponível.' } }) })
      : r.continue());
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#ia-raciocinio')?.value === 'padrao' && !document.querySelector('#ia-raciocinio').disabled);
    await page.locator('#ia-raciocinio').selectOption('desativar');
    await page.waitForFunction(() => !document.querySelector('#ia-raciocinio-erro').hidden);
    assert.match(await page.locator('#ia-raciocinio-erro').innerText(), /Não foi possível salvar a preferência de raciocínio: Serviço indisponível\./);
    assert.equal(await page.locator('#ia-raciocinio').inputValue(), 'padrao', 'o seletor mostra o que está salvo');
    assert.equal(await page.locator('#ia-raciocinio').isEnabled(), true, 'escolher de novo é a nova tentativa');
    assert.equal(await preferenciaSalva(), 'padrao');
    await page.unroute(rota);

    // Sem a falha, a mesma escolha é salva.
    await escolherRaciocinio('desativar');
    assert.equal(await preferenciaSalva(), 'desativar');
    assert.equal(await page.locator('#ia-raciocinio-erro').isHidden(), true);
  });

  await teste('Nenhuma exceção JavaScript na página', async () => {
    assert.deepEqual(erros, []);
  });

  if (falhas.length) console.error(`\n${falhas.length} falha(s): ${falhas.join(' | ')}`);
  console.log(`\n${total - falhas.length}/${total} cenários de raciocínio nos resumos aprovados. Provedor HTTP controlado; ingestão simulada; não é serviço/modelo real.`);
  console.log(`evidências: ${evidencia}`);
  process.exitCode = falhas.length ? 1 : 0;
} catch (e) {
  console.error('Falha na preparação do teste:', e);
  process.exitCode = 1;
} finally {
  soltar();
  await browser?.close().catch(() => {});
  await app?.encerrar().catch(() => {});
  mock.closeAllConnections();
  await new Promise(ok => mock.close(() => ok()));
}
