/**
 * Estilo padrão e escolha de resumo na geração
 * (SPEC f6-estilo-padrao-e-selecao-resumos) em Chromium real via Playwright.
 *
 * Aplicação e SQLite descartáveis; provedor HTTP controlado; ingestão simulada
 * por `executorYtdlp` dublê. Nenhum serviço, modelo ou YouTube real.
 * Evidências (capturas) vão para `CONTEXTFLOW_EVIDENCIAS` ou para a pasta
 * temporária.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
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
const pasta = mkdtempSync(join(raiz, 'testes/.tmp/estilo-padrao-ui-'));
const evidencia = resolve(process.env.CONTEXTFLOW_EVIDENCIAS ?? pasta);
mkdirSync(evidencia, { recursive: true });

const COMANDO = 'COMANDO-PERSONALIZADO: resuma sem inventar.\n\nTranscrição:\n{transcricao}';
const LONGO = Array.from({ length: 60 }, (_, i) => `PARAGRAFO-LONGO-${String(i + 1).padStart(2, '0')}. Texto do resumo controlado, longo o bastante para rolar dentro da célula da grade.`).join('\n\n');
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

/** Trecho próprio de cada preset (entre o cabeçalho comum e a fonte): identifica o estilo recebido. */
const MARCA_COMUM = 'Título: {titulo}. Canal: {canal}. Duração: {duracao}.\n';
const formatoDe = instrucoes =>
  instrucoes.slice(instrucoes.indexOf(MARCA_COMUM) + MARCA_COMUM.length, instrucoes.indexOf('\n\nTranscrição:'));
const PRESETS = listarEstilos().filter(e => e.instrucoes !== null).map(e => ({ id: e.id, formato: formatoDe(e.instrucoes) }));
const estilosNoPrompt = prompt => [
  ...PRESETS.filter(p => prompt.includes(p.formato)).map(p => p.id),
  ...(prompt.includes('COMANDO-PERSONALIZADO') ? ['custom'] : []),
];

const modo = { chamadas: 0, status: 200, texto: 'RESUMO-CONTROLADO.', segurar: false };
const pedidos = [];
const mock = createServer(async (req, res) => {
  const partes = [];
  for await (const p of req) partes.push(Buffer.from(p));
  const corpo = partes.length ? JSON.parse(Buffer.concat(partes).toString()) : null;
  if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"fixture"}]}'); return; }
  modo.chamadas++;
  const prompt = String(corpo?.messages?.[0]?.content ?? '');
  // A fonte não é registrada: só o estilo detectado, o comando e o marcador da transcrição.
  pedidos.push({
    estilos: estilosNoPrompt(prompt),
    comando: prompt.includes('COMANDO-PERSONALIZADO'),
    fonte: (prompt.match(/FONTE-RESOLVIDA-[\w-]+/) ?? [null])[0],
  });
  res.writeHead(modo.status, { 'content-type': 'application/json' });
  if (modo.status !== 200) { res.end(JSON.stringify({ error: { message: 'Falha controlada.' } })); return; }
  res.end(JSON.stringify({ choices: [{ message: { content: modo.texto }, finish_reason: 'stop' }], usage: { prompt_tokens: 20, completion_tokens: 10 } }));
});

/* ----------------------------------------------------- ingestão simulada */

const VIDEOS = {
  impvideo001: {}, impvideo002: {},
  plitem00001: {}, plitem00002: {}, plsemleg001: { semLegenda: true }, plfalha0001: { falhar: true },
  ltitem00001: {}, ltitem00002: {}, ltsemleg001: { semLegenda: true },
};
const pendentes = [];
let aoChegar = null;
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
    if (!item || item.falhar) throw new ErroDominio('video_indisponivel', 'Este vídeo não está disponível.', 502);
    return { id, titulo: `Vídeo ${id}`, canalId: 'canal-fixture', canalNome: 'Canal fixture', duracaoSegundos: 120,
      miniaturaUrl: null, publicadoEm: null, legendasManuais: [], legendasAutomaticas: ['pt'] };
  },
  async baixarLegenda(url, _idiomas, sinal) {
    const id = new URL(url).searchParams.get('v');
    await espera(sinal);
    if (VIDEOS[id]?.semLegenda) return null;
    return { idioma: 'pt', origem: 'manual', segmentos: [{ inicioMs: 0, fimMs: 4000, texto: `FONTE-RESOLVIDA-${id}. Segunda frase da fonte.` }] };
  },
  async descobrirPlaylist(_url, aoItem, sinal) {
    await espera(sinal);
    aoItem({ youtubeId: 'plitem00001', titulo: 'Item 1', posicao: 0, playlistTitulo: 'Playlist fixture' });
    aoItem({ youtubeId: 'plsemleg001', titulo: 'Item 2', posicao: 1 });
    aoItem({ youtubeId: 'plitem00002', titulo: 'Item 3', posicao: 2 });
    aoItem({ youtubeId: 'plfalha0001', titulo: 'Item 4', posicao: 3 });
  },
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
const terminal = async id => {
  for (let i = 0; i < 400; i++) {
    const j = await req(`/api/trabalhos/${id}`);
    if (['concluido', 'falhou', 'cancelado'].includes(j.estado)) return j;
    await dormir(50);
  }
  throw new Error('Trabalho não terminou no prazo do teste.');
};
const resumosNaFila = async () => (await req('/api/trabalhos?limite=100')).itens.filter(j => j.tipo === 'gerar-resumo');
const trabalhosResumo = async () => (await resumosNaFila()).length;
const esperarResumos = n => esperar(async () => {
  const lista = await resumosNaFila();
  return lista.length === n && lista.every(j => ['concluido', 'falhou', 'cancelado'].includes(j.estado));
});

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
  }
};

try {
  await new Promise(ok => mock.listen(0, '127.0.0.1', ok));
  const endpoint = `http://127.0.0.1:${mock.address().port}`;
  await subir();

  // Vídeos com transcrição, inseridos direto no banco (sem rede).
  const bd = app.banco.db;
  const transcricoes = new RepositorioTranscricoesSqlite(bd);
  for (const id of ['ep-1', 'ep-2', 'ep-3', 'ep-4']) {
    const yt = id.replace('-', '').padEnd(11, '0');
    bd.prepare(`INSERT INTO videos(id,youtube_id,titulo,url,estado,criado_em,atualizado_em)
      VALUES(?,?,?,?,'pronto','2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z')`).run(id, yt, `Vídeo ${id}`, `https://youtu.be/${yt}`);
    transcricoes.salvarSincrono({ videoId: id, idioma: 'pt', origem: 'manual', estado: 'pronta', atualizadoEm: new Date().toISOString(),
      segmentos: [{ inicioMs: 0, fimMs: 5000, texto: `Fonte do vídeo ${id}. Segunda frase da fonte. Terceira frase.` }] });
  }

  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => erros.push(e.message));

  // Corpos dos pedidos da interface: o estilo precisa viajar EXPLÍCITO.
  const corpos = { estimar: [], gerar: [], trabalhos: [], lote: [] };
  page.on('request', r => {
    if (r.method() !== 'POST' || !r.postData()) return;
    const caminho = new URL(r.url()).pathname;
    const corpo = JSON.parse(r.postData());
    if (caminho === '/api/resumos/estimar') corpos.estimar.push(corpo);
    if (caminho === '/api/resumos/gerar') corpos.gerar.push(corpo);
    if (caminho === '/api/trabalhos') corpos.trabalhos.push(corpo);
    if (caminho === '/api/ingestao/lote') corpos.lote.push(corpo);
  });

  /* ---------------------------------------------------------- utilidades */

  const confirmarHabilitado = async () => {
    await page.locator('#dialogo-resumos[open]').waitFor();
    await page.waitForFunction(() => !document.querySelector('#resumos-confirmar').disabled);
  };
  const esperarSeletorEstilos = () => page.waitForFunction(() => {
    const s = document.querySelector('#ia-estilo-padrao');
    return s && !s.disabled && s.options.length === 9;
  });
  const esperarEstilosAdicionar = () => page.waitForFunction(() => {
    const s = document.querySelector('#adicionar-estilo');
    return s && !s.disabled && s.options.length === 9;
  });
  const selecionar = async (...ids) => {
    for (const id of ids) await page.locator(`#corpo-biblioteca tr[data-id="${id}"] input[type="checkbox"]`).check();
  };
  const limparSelecao = async () => { if (await page.locator('#limpar-selecao').isEnabled()) await page.locator('#limpar-selecao').click(); };
  const abrirPainel = async id => {
    await page.locator(`tr[data-id="${id}"] .abrir-painel`).click();
    await page.locator('#painel-resumo-abas [role="tab"]').first().waitFor();
    await page.waitForFunction(() => document.querySelector('#painel-resumo').textContent.trim().length > 0);
  };
  const alturaAssentada = id => page.evaluate(id => new Promise((ok, falha) => {
    const tr = document.querySelector(`tr[data-id="${id}"]`);
    let anterior = -1, iguais = 0, quadros = 0;
    const passo = () => {
      const h = tr.getBoundingClientRect().height;
      iguais = h === anterior ? iguais + 1 : 0;
      anterior = h;
      if (iguais >= 3) ok(Math.round(h));
      else if (++quadros > 240) falha(new Error('a altura da linha não assentou'));
      else requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
  }), id);
  const gerar = async (videoIds, opcoes = {}) => {
    const entrada = { videoIds, ...opcoes };
    const est = await req('/api/resumos/estimar', entrada);
    const r = await req('/api/resumos/gerar', { ...entrada, confirmarCusto: true, chaveRequisicao: randomUUID(), assinaturaEstimativa: est.assinaturaEstimativa });
    return r.trabalhos[0];
  };
  const salvarPadrao = async id => {
    await page.locator('[data-aba="configuracoes"]').click();
    await esperarSeletorEstilos();
    await page.locator('#ia-estilo-padrao').selectOption(id);
    await page.waitForFunction(() => document.querySelector('#ia-resultado').textContent.includes('Estilo padrão salvo'));
    assert.equal((await req('/api/configuracoes')).estiloPadraoResumo, id);
  };

  /* ------------------------------------------------------------- cenários */

  await teste('Configuração inicial e persistência: sem preferência usa Personalizado; Tópicos sobrevive a recarga e ao reinício do motor', async () => {
    await page.goto(base + '/#configuracoes');
    await page.waitForFunction(() => document.querySelectorAll('#lista-config dt').length >= 3);
    assert.equal((await req('/api/configuracoes')).estiloPadraoResumo, 'custom');
    // Sem provedor salvo, o seletor fica bloqueado e diz por quê.
    await page.waitForFunction(() => document.querySelector('#ia-estilo-padrao')?.disabled === true);
    assert.match(await page.locator('#ia-estilo-nota').innerText(), /Salve o provedor e o modelo/);
    await req('/api/resumos/configuracao', { provedor: 'compativel', modelo: 'fixture', baseUrl: endpoint, prompt: COMANDO,
      versaoPrompt: 'v1', contexto: 2048, maxSaida: 512, concorrencia: 1, timeoutSegundos: 30 });
    await page.reload();
    await esperarSeletorEstilos();
    assert.equal(await page.locator('#ia-estilo-padrao').inputValue(), 'custom');
    assert.deepEqual(await page.locator('#ia-estilo-padrao option').allInnerTexts(), listarEstilos().map(e => e.rotulo));
    assert.match(await page.locator('#ia-estilo-nota').innerText(), /Personalizado/);
    // A escolha é salva no motor na hora.
    await page.locator('#ia-estilo-padrao').selectOption('bullets');
    await page.waitForFunction(() => document.querySelector('#ia-resultado').textContent.includes('Estilo padrão salvo: Tópicos'));
    assert.equal((await req('/api/configuracoes')).estiloPadraoResumo, 'bullets');
    await page.waitForFunction(() => document.querySelector('#lista-config').textContent.includes('Tópicos'));
    await page.screenshot({ path: join(evidencia, '01-configuracoes-estilo-padrao.png') });
    // Salvar a configuração inteira (outros campos) não troca a preferência.
    await page.locator('#ia-modelo').fill('fixture-2');
    await page.locator('#ia-salvar').click();
    await page.waitForFunction(() => document.querySelector('#ia-resultado').textContent.includes('Configuração de IA salva'));
    assert.equal(await page.locator('#ia-estilo-padrao').inputValue(), 'bullets');
    assert.equal((await req('/api/configuracoes')).estiloPadraoResumo, 'bullets');
    await page.reload();
    await esperarSeletorEstilos();
    assert.equal(await page.locator('#ia-estilo-padrao').inputValue(), 'bullets');
    // Reiniciar o motor conserva a escolha.
    await reiniciar();
    await page.goto(base + '/#configuracoes');
    await esperarSeletorEstilos();
    assert.equal(await page.locator('#ia-estilo-padrao').inputValue(), 'bullets');
    assert.equal((await req('/api/configuracoes')).estiloPadraoResumo, 'bullets');
    // O comando continua editável e é o do Personalizado.
    assert.match(await page.locator('#ia-prompt').inputValue(), /COMANDO-PERSONALIZADO/);
  });

  await teste('Biblioteca: ação principal confirma o padrão; a seta escolhe outro estilo; cancelar não toca na fila nem no provedor', async () => {
    await page.goto(base);
    await page.locator('tr[data-id="ep-1"]').waitFor();
    // ep-3 é selecionado com o filtro de busca ativo; a seleção vale mesmo fora do filtro.
    await page.locator('#busca').fill('ep-3');
    await page.waitForFunction(() => document.querySelectorAll('#corpo-biblioteca tr[data-id]').length === 1);
    await selecionar('ep-3');
    await page.locator('#busca').fill('');
    await page.waitForFunction(() => document.querySelectorAll('#corpo-biblioteca tr[data-id]').length === 4);
    await selecionar('ep-1', 'ep-2');
    assert.match(await page.locator('#contador-selecao').innerText(), /^3 selecionados/);

    const chamadas = modo.chamadas, trabalhos = await trabalhosResumo();
    await page.locator('#gerar-resumos-selecao').click();
    await confirmarHabilitado();
    assert.match(await page.locator('#resumos-estilo').innerText(), /Estilo: Tópicos · 3 vídeos/);
    assert.equal(await page.locator('#resumos-resumo').innerText(), '3 vídeos selecionados · 3 elegíveis · 0 resumos já prontos reaproveitados · 0 inelegíveis');
    assert.equal(corpos.estimar.at(-1).estilo, 'bullets');
    await page.screenshot({ path: join(evidencia, '02-biblioteca-confirmacao-padrao.png') });
    await page.locator('#resumos-fechar').click();
    assert.equal(modo.chamadas, chamadas, 'cancelar não chama o provedor');
    assert.equal(await trabalhosResumo(), trabalhos, 'cancelar não enfileira');

    await page.locator('#gerar-resumos-estilo').click();
    await page.locator('#menu-estilo-biblioteca [data-estilo="bullets"]').waitFor();
    assert.equal(await page.locator('#menu-estilo-biblioteca [role="menuitem"]').count(), 9);
    assert.equal(await page.locator('#menu-estilo-biblioteca [data-padrao="sim"]').getAttribute('data-estilo'), 'bullets');
    assert.match(await page.locator('#menu-estilo-biblioteca [data-padrao="sim"]').innerText(), /\(padrão\)/);
    await page.screenshot({ path: join(evidencia, '03-biblioteca-menu-estilos.png') });
    await page.locator('#menu-estilo-biblioteca [data-estilo="executive"]').click();
    await confirmarHabilitado();
    assert.match(await page.locator('#resumos-estilo').innerText(), /Estilo: Executivo · 3 vídeos/);
    assert.equal(await page.locator('#resumos-resumo').innerText(), '3 vídeos selecionados · 3 elegíveis · 0 resumos já prontos reaproveitados · 0 inelegíveis');
    assert.equal(corpos.estimar.at(-1).estilo, 'executive');
    await page.locator('#resumos-fechar').click();
    assert.equal(modo.chamadas, chamadas);
    assert.equal(await trabalhosResumo(), trabalhos);

    await page.locator('#gerar-resumos-estilo').click();
    await page.locator('#menu-estilo-biblioteca [data-estilo="executive"]').click();
    await confirmarHabilitado();
    await page.locator('#resumos-confirmar').click();
    await page.locator('#dialogo-resumos').waitFor({ state: 'hidden' });
    assert.equal(corpos.gerar.at(-1).estilo, 'executive');
    await esperarResumos(trabalhos + 3);
    assert.equal(modo.chamadas, chamadas + 3);
    assert.deepEqual(pedidos.slice(-3).map(p => p.estilos), [['executive'], ['executive'], ['executive']]);
    for (const id of ['ep-1', 'ep-2', 'ep-3']) assert.equal((await req(`/api/resumos/${id}`)).versoes[0].estilo, 'executive');
    // A escolha pontual não altera o padrão global.
    assert.equal((await req('/api/configuracoes')).estiloPadraoResumo, 'bullets');
    await page.locator('[data-aba="configuracoes"]').click();
    await esperarSeletorEstilos();
    assert.equal(await page.locator('#ia-estilo-padrao').inputValue(), 'bullets');
  });

  await teste('Painel: ação principal usa o padrão; seta e ação da aba usam o estilo explícito; abas, cópia e histórico não chamam o provedor', async () => {
    await page.goto(base);
    await page.locator('tr[data-id="ep-1"]').waitFor();
    await abrirPainel('ep-1');
    const chamadas = modo.chamadas;
    await page.locator('#painel-resumir').click();
    await confirmarHabilitado();
    assert.match(await page.locator('#resumos-estilo').innerText(), /Estilo: Tópicos · 1 vídeo/);
    assert.equal(corpos.estimar.at(-1).estilo, 'bullets');
    await page.locator('#resumos-fechar').click();
    await page.locator('#painel-resumir-estilo').click();
    await page.locator('#menu-estilo-painel [data-estilo="study"]').click();
    await confirmarHabilitado();
    assert.match(await page.locator('#resumos-estilo').innerText(), /Estilo: Estudo · 1 vídeo/);
    assert.equal(corpos.estimar.at(-1).estilo, 'study');
    await page.locator('#resumos-fechar').click();
    assert.equal(modo.chamadas, chamadas, 'estimativa e cancelamento não chamam o provedor');

    await page.locator('#aba-estilo-paragraph').click();
    assert.match(await page.locator('#painel-gerar-estilo').innerText(), /Gerar resumo em Parágrafo/);
    await page.locator('#painel-gerar-estilo').click();
    await confirmarHabilitado();
    assert.match(await page.locator('#resumos-estilo').innerText(), /Estilo: Parágrafo · 1 vídeo/);
    await page.locator('#resumos-confirmar').click();
    await page.locator('#dialogo-resumos').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.querySelector('#painel-resumo').textContent.includes('RESUMO-CONTROLADO'));
    assert.equal(modo.chamadas, chamadas + 1);
    assert.deepEqual(pedidos.at(-1).estilos, ['paragraph']);

    // Leitura: trocar de aba, copiar e abrir histórico não geram nada.
    await page.locator('#aba-estilo-paragraph').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'aba-estilo-bullets', 'foco acompanha a aba');
    assert.match(await page.locator('#painel-resumo').innerText(), /Nenhum resumo no estilo Tópicos/);
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'aba-estilo-paragraph');
    await page.locator('#painel-copiar-resumo').click();
    await page.waitForFunction(() => document.querySelector('#painel-copia-status').textContent.includes('Resumo copiado'));
    await page.locator('#painel-historico-estilo').click();
    await page.locator('#historico-resumos-conteudo details').first().waitFor();
    await page.locator('#historico-resumos-fechar').click();
    assert.equal(modo.chamadas, chamadas + 1, 'abas, cópia e histórico são leitura');
    await page.locator('#fechar-painel').click();
  });

  await teste('Versões e reuso: dois estilos no mesmo vídeo; versão fixada continua na grade; pedido equivalente reaproveita; outra versão passa pela confirmação', async () => {
    await page.goto(base);
    await page.locator('tr[data-id="ep-2"]').waitFor();
    await selecionar('ep-2');
    const antes = await trabalhosResumo();
    let chamadas = modo.chamadas;
    modo.texto = 'TOPICOS-FIXADO';
    await page.locator('#gerar-resumos-selecao').click();
    await confirmarHabilitado();
    await page.locator('#resumos-confirmar').click();
    await page.locator('#dialogo-resumos').waitFor({ state: 'hidden' });
    await esperarResumos(antes + 1);
    modo.texto = 'ELI5-GERADO';
    await page.locator('#gerar-resumos-estilo').click();
    await page.locator('#menu-estilo-biblioteca [data-estilo="eli5"]').click();
    await confirmarHabilitado();
    await page.locator('#resumos-confirmar').click();
    await page.locator('#dialogo-resumos').waitFor({ state: 'hidden' });
    await esperarResumos(antes + 2);
    assert.equal(modo.chamadas, chamadas + 2);
    assert.deepEqual(pedidos.slice(-2).map(p => p.estilos), [['bullets'], ['eli5']]);

    const versoesAntes = (await req('/api/resumos/ep-2')).versoes.length;
    await abrirPainel('ep-2');
    assert.equal(await page.locator('#aba-estilo-bullets[data-pronta="sim"]').count(), 1);
    assert.equal(await page.locator('#aba-estilo-eli5[data-pronta="sim"]').count(), 1);
    await page.locator('#painel-historico').click();
    await page.locator('#historico-resumos-conteudo details').first().waitFor();
    assert.equal(await page.locator('#historico-resumos-conteudo details').count(), versoesAntes, 'todos os estilos no histórico');
    const historico = await page.locator('#historico-resumos-conteudo').textContent();
    assert.match(historico, /TOPICOS-FIXADO/);
    assert.match(historico, /ELI5-GERADO/);
    await page.locator('#historico-resumos-fechar').click();
    // Fixar a versão Tópicos na grade.
    await page.locator('#aba-estilo-bullets').click();
    await page.locator('#painel-exibir-biblioteca').click();
    await page.waitForFunction(() => document.querySelector('tr[data-id="ep-2"] .resumo-linha')?.textContent.includes('TOPICOS-FIXADO'));
    await page.locator('#fechar-painel').click();
    await page.reload();
    await page.waitForFunction(() => document.querySelector('tr[data-id="ep-2"] .resumo-linha')?.textContent.includes('TOPICOS-FIXADO'));
    await selecionar('ep-2'); // a seleção não sobrevive à recarga

    // Pedido equivalente (mesmo estilo, mesma fonte): reaproveita, sem chamar o provedor.
    chamadas = modo.chamadas;
    await page.locator('#gerar-resumos-selecao').click();
    await confirmarHabilitado();
    assert.equal(await page.locator('#resumos-resumo').innerText(), '1 vídeo selecionado · 1 elegível · 1 resumo já pronto reaproveitado · 0 inelegíveis');
    await page.locator('#resumos-confirmar').click();
    await page.locator('#dialogo-resumos').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.querySelector('#resultado-biblioteca').textContent.includes('1 já pronto(s)'));
    assert.equal(modo.chamadas, chamadas, 'reaproveitamento não chama o provedor');
    assert.equal(await trabalhosResumo(), antes + 2);

    // "Gerar outra versão" é ação explícita da aba e passa pela confirmação.
    modo.texto = 'TOPICOS-OUTRA-VERSAO';
    await abrirPainel('ep-2');
    await page.locator('#aba-estilo-bullets').click();
    assert.match(await page.locator('#painel-gerar-estilo').innerText(), /Gerar outra versão/);
    await page.locator('#painel-gerar-estilo').click();
    await confirmarHabilitado();
    assert.match(await page.locator('#resumos-estilo').innerText(), /Estilo: Tópicos · outra versão · 1 vídeo/);
    await page.locator('#resumos-confirmar').click();
    await page.locator('#dialogo-resumos').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.querySelector('#painel-resumo').textContent.includes('TOPICOS-OUTRA-VERSAO'));
    assert.equal(modo.chamadas, chamadas + 1);
    await page.locator('#fechar-painel').click();
    // A versão fixada continua na grade depois da outra geração.
    await page.waitForFunction(() => document.querySelector('tr[data-id="ep-2"] .resumo-linha')?.textContent.includes('TOPICOS-FIXADO'));
    const versoes = (await req('/api/resumos/ep-2')).versoes;
    assert.equal(versoes.filter(v => v.estilo === 'bullets' && v.estado === 'pronto').length, 2);
    assert.equal(versoes.filter(v => v.estilo === 'eli5' && v.estado === 'pronto').length, 1);
  });

  await teste('Falha e recuperação: preferência indisponível, ID inválido, recusa da estimativa e erro do provedor', async () => {
    // Preferência indisponível desde a carga da página: erro recuperável, ação dependente bloqueada.
    const rota = '**/api/resumos/configuracao';
    await page.route(rota, r => r.request().method() === 'GET'
      ? r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, erro: { codigo: 'indisponivel', mensagem: 'Preferência indisponível.' } }) })
      : r.continue());
    await page.goto(base);
    await page.locator('tr[data-id="ep-3"]').waitFor();
    await selecionar('ep-3');
    const chamadas = modo.chamadas, trabalhos = await trabalhosResumo();
    await page.locator('#gerar-resumos-selecao').click();
    // Catálogo lido e preferência não: as opções continuam, sem padrão marcado.
    await page.locator('#menu-estilo-biblioteca .menu-estilo-aviso').waitFor();
    assert.match(await page.locator('#menu-estilo-biblioteca .menu-estilo-aviso').innerText(), /Não foi possível identificar o estilo padrão: Não foi possível ler a preferência de estilo: Preferência indisponível\./);
    assert.equal(await page.locator('#dialogo-resumos[open]').count(), 0, 'sem preferência, a confirmação não abre');
    assert.equal(await page.locator('#menu-estilo-biblioteca [role="menuitem"]').count(), 9, 'as nove opções continuam na tela');
    assert.equal(await page.locator('#menu-estilo-biblioteca [data-padrao="sim"]').count(), 0, 'nenhum estilo marcado como padrão');
    await page.screenshot({ path: join(evidencia, '04-preferencia-indisponivel.png') });
    await page.locator('#menu-estilo-biblioteca [data-acao="tentar"]').click();
    await page.waitForFunction(() => !document.querySelector('#menu-estilo-biblioteca .menu-estilo-carregando'));
    assert.equal(await page.locator('#menu-estilo-biblioteca .menu-estilo-aviso').count(), 1, 'sem nova leitura, continua sem padrão');
    assert.equal(await page.locator('#menu-estilo-biblioteca [role="menuitem"]').count(), 9);
    await page.unroute(rota);
    await page.locator('#menu-estilo-biblioteca [data-acao="tentar"]').click();
    await page.locator('#menu-estilo-biblioteca [data-padrao="sim"][data-estilo="bullets"]').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#menu-estilo-biblioteca').isHidden(), true);
    assert.equal(modo.chamadas, chamadas);
    assert.equal(await trabalhosResumo(), trabalhos);
    // Nova leitura: a ação principal volta a funcionar.
    await page.locator('#gerar-resumos-selecao').click();
    await confirmarHabilitado();
    assert.match(await page.locator('#resumos-estilo').innerText(), /Estilo: Tópicos · 1 vídeo/);
    await page.locator('#resumos-fechar').click();

    // ID explícito inválido: recusado pelo motor, sem trabalho e sem chamada.
    await assert.rejects(() => req('/api/resumos/estimar', { videoIds: ['ep-3'], estilo: 'nao-existe' }), /Estilo de resumo inválido/);
    const rotaEstimar = '**/api/resumos/estimar';
    await page.route(rotaEstimar, r => r.fulfill({ status: 422, contentType: 'application/json',
      body: JSON.stringify({ ok: false, erro: { codigo: 'validacao', mensagem: 'Estilo de resumo inválido. Escolha um estilo do catálogo.' } }) }));
    await page.locator('#gerar-resumos-selecao').click();
    await page.locator('#dialogo-resumos[open]').waitFor();
    await page.waitForFunction(() => document.querySelector('#resumos-erro').textContent.includes('Estilo de resumo inválido'));
    assert.equal(await page.locator('#resumos-confirmar').isDisabled(), true);
    await page.locator('#resumos-fechar').click();
    await page.unroute(rotaEstimar);
    assert.equal(await trabalhosResumo(), trabalhos);

    // Recusa da estimativa: a configuração muda entre estimar e confirmar.
    await page.locator('#gerar-resumos-selecao').click();
    await confirmarHabilitado();
    const atual = (await req('/api/resumos/configuracao')).configuracao;
    await req('/api/resumos/configuracao', { ...atual, versaoPrompt: 'v2' });
    await page.locator('#resumos-confirmar').click();
    await page.waitForFunction(() => document.querySelector('#resumos-erro').textContent.includes('A configuração ou o conteúdo mudou'));
    assert.equal(await page.locator('#resumos-confirmar').isEnabled(), true, 'estimativa refeita, confirmação de novo');
    assert.equal(await trabalhosResumo(), trabalhos, 'recusa não enfileira');
    modo.texto = 'TOPICOS-APOS-RECUSA';
    await page.locator('#resumos-confirmar').click();
    await page.locator('#dialogo-resumos').waitFor({ state: 'hidden' });
    await esperarResumos(trabalhos + 1);
    assert.deepEqual(pedidos.at(-1).estilos, ['bullets']);

    // Erro do provedor: a falha fica visível na fila e preserva a versão anterior.
    modo.status = 500;
    await page.locator('#gerar-resumos-estilo').click();
    await page.locator('#menu-estilo-biblioteca [data-estilo="academic"]').click();
    await confirmarHabilitado();
    await page.locator('#resumos-confirmar').click();
    await page.locator('#dialogo-resumos').waitFor({ state: 'hidden' });
    await esperarResumos(trabalhos + 2);
    const falhou = (await resumosNaFila()).find(j => j.estado === 'falhou');
    assert.ok(falhou?.erro, 'a falha do resumo fica visível no trabalho da fila');
    await page.locator(`.acompanhamento-item[data-id="${falhou.id}"][data-estado="falhou"]`).waitFor();
    let versoes = (await req('/api/resumos/ep-3')).versoes;
    assert.equal(versoes.find(v => v.estilo === 'bullets').estado, 'pronto', 'versão anterior preservada');
    assert.equal(versoes.find(v => v.estilo === 'academic').estado, 'erro');
    // Recuperar: o provedor volta e a aba oferece "Gerar resumo em Acadêmico".
    modo.status = 200;
    modo.texto = 'ACADEMICO-RECUPERADO';
    await abrirPainel('ep-3');
    await page.locator('#aba-estilo-academic').click();
    assert.match(await page.locator('#painel-gerar-estilo').innerText(), /Gerar resumo em Acadêmico/);
    await page.locator('#painel-gerar-estilo').click();
    await confirmarHabilitado();
    await page.locator('#resumos-confirmar').click();
    await page.locator('#dialogo-resumos').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.querySelector('#painel-resumo').textContent.includes('ACADEMICO-RECUPERADO'));
    versoes = (await req('/api/resumos/ep-3')).versoes;
    assert.equal(versoes.filter(v => v.estilo === 'academic' && v.estado === 'pronto').length, 1);
    assert.equal(versoes.filter(v => v.estilo === 'academic' && v.estado === 'erro').length, 1);
    assert.equal(versoes.find(v => v.estilo === 'bullets').estado, 'pronto');
    await page.locator('#fechar-painel').click();
  });

  await teste('Acessibilidade e regressão: teclado no menu e na confirmação; janela estreita; leitura com rolagem no Ampliado', async () => {
    await page.goto(base);
    await page.locator('tr[data-id="ep-1"]').waitFor();
    await selecionar('ep-1');
    // Nomes acessíveis das duas partes do botão dividido.
    assert.equal(await page.getByRole('button', { name: 'Gerar resumos', exact: true }).count(), 1);
    assert.equal(await page.getByRole('button', { name: 'Escolher estilo para gerar resumos' }).count(), 1);

    await page.locator('#gerar-resumos-estilo').focus();
    await page.keyboard.press('Enter');
    await page.locator('#menu-estilo-biblioteca [data-padrao="sim"]').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.estilo), 'bullets', 'foco no padrão');
    assert.equal(await page.locator('#gerar-resumos-estilo').getAttribute('aria-expanded'), 'true');
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.estilo), 'executive');
    await page.keyboard.press('End');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.estilo), 'eli5');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#menu-estilo-biblioteca').isHidden(), true, 'Escape fecha o menu');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'gerar-resumos-estilo', 'foco volta à seta');
    assert.equal(await page.locator('#gerar-resumos-estilo').getAttribute('aria-expanded'), 'false');
    // Escolher pelo teclado abre a mesma confirmação.
    await page.keyboard.press('Enter');
    await page.locator('#menu-estilo-biblioteca [data-padrao="sim"]').waitFor();
    await page.keyboard.press('ArrowUp');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.estilo), 'paragraph');
    await page.keyboard.press('Enter');
    await confirmarHabilitado();
    assert.match(await page.locator('#resumos-estilo').innerText(), /Estilo: Parágrafo · 1 vídeo/);
    await page.keyboard.press('Escape');
    await page.locator('#dialogo-resumos').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#dialogo-resumos[open]').count(), 0);

    // Janela estreita: o menu e os seletores cabem na área visível. O cartão
    // de acompanhamento (que cobre a barra em telas estreitas) é fechado antes.
    if (await page.locator('#cartao-acompanhamento').isVisible()) await page.locator('#acompanhamento-fechar').click();
    await page.setViewportSize({ width: 390, height: 844 });
    // A janela nova só vale para a página depois do redimensionamento: espera
    // a largura e um intervalo curto antes de clicar e medir.
    await page.waitForFunction(() => window.innerWidth === 390);
    await page.waitForTimeout(200);
    await page.locator('#gerar-resumos-estilo').click();
    await page.locator('#menu-estilo-biblioteca [data-padrao="sim"]').waitFor();
    // Retângulo relativo à área visível (a página pode ter rolagem horizontal própria).
    const menu = await page.locator('#menu-estilo-biblioteca').evaluate(e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, largura: r.width, altura: r.height }; });
    assert.ok(menu.x >= 0 && menu.y >= 0 && menu.x + menu.largura <= 390 && menu.y + menu.altura <= 844, `menu fora da janela: ${JSON.stringify(menu)}`);
    await page.screenshot({ path: join(evidencia, '05-menu-janela-estreita.png') });
    await page.keyboard.press('Escape');
    await page.locator('#abrir-adicionar-link').click();
    await page.locator('#adicionar-resumir').check();
    await esperarEstilosAdicionar();
    const seletor = await page.locator('#adicionar-estilo').evaluate(e => { const r = e.getBoundingClientRect(); return { x: r.left, largura: r.width }; });
    assert.ok(seletor.x >= 0 && seletor.x + seletor.largura <= 390, `seletor fora da janela: ${JSON.stringify(seletor)}`);
    assert.ok(await page.locator('#dialogo-adicionar .dialogo').evaluate(e => e.scrollWidth <= e.clientWidth + 1), 'diálogo sem transbordo horizontal');
    await page.screenshot({ path: join(evidencia, '06-adicionar-janela-estreita.png') });
    await page.locator('#cancelar-adicionar').click();
    await page.setViewportSize({ width: 1440, height: 1000 });

    // Leitura com rolagem no Ampliado continua funcionando.
    modo.texto = LONGO;
    const t = await gerar(['ep-4']);
    assert.equal((await terminal(t.id)).estado, 'concluido');
    await page.reload();
    await page.waitForFunction(() => document.querySelector('tr[data-id="ep-4"] .resumo-linha.resumo-rolagem'));
    const celula = page.locator('tr[data-id="ep-4"] .resumo-linha.resumo-rolagem');
    const medida = await celula.evaluate(e => ({ conteudo: e.scrollHeight, cliente: e.clientHeight, texto: e.textContent.length, classe: e.className }));
    assert.ok(medida.conteudo > medida.cliente + 2, `a célula tem conteúdo para rolar: ${JSON.stringify(medida)}`);
    const caixa = await celula.boundingBox();
    await page.mouse.move(caixa.x + caixa.width / 2, caixa.y + caixa.height / 2);
    await page.mouse.wheel(0, 120);
    await page.waitForFunction(() => document.querySelector('tr[data-id="ep-4"] .resumo-linha').scrollTop > 0);
    // Altura assentada: a miniatura refeita deixa a linha 1px mais alta por um quadro.
    assert.equal(await alturaAssentada('ep-4'), 136, 'rolar a célula não estica a linha');
  });

  await teste('Importação individual: desmarcada só ingere; marcada mostra o padrão, aceita troca e o provedor recebe o estilo aceito depois da transcrição', async () => {
    await page.goto(base);
    await page.locator('tr[data-id="ep-1"]').waitFor();
    const colecao = await req('/api/colecoes', { titulo: 'Destino preservado' });
    await page.locator('#abrir-adicionar-link').click();
    const chamadas = modo.chamadas;
    assert.equal(await page.locator('#adicionar-resumir').isChecked(), false);
    assert.equal(await page.locator('#adicionar-estilo-bloco').isHidden(), true);
    assert.match(await page.locator('#adicionar-resumir-aviso').innerText(), /cobrança/);
    await page.locator('#adicionar-colecao-destino').selectOption(colecao.id);
    await page.locator('#adicionar-url').fill('https://youtu.be/impvideo001');
    await page.locator('#confirmar-adicionar').click();
    await page.locator('#dialogo-adicionar').waitFor({ state: 'hidden' });
    assert.equal(corpos.trabalhos.at(-1).escopo.resumirAoImportar, undefined);
    await esperar(async () => (await req('/api/biblioteca?limite=100')).itens.some(v => v.youtubeId === 'impvideo001'));
    await dormir(400);
    assert.equal(modo.chamadas, chamadas, 'desmarcada, não gera resumo');
    // Destino de coleção preservado.
    await esperar(async () => (await req(`/api/biblioteca?colecaoId=${colecao.id}&limite=100`)).itens.some(v => v.youtubeId === 'impvideo001'));

    await page.locator('#abrir-adicionar-link').click();
    await page.locator('#adicionar-url').fill('https://youtu.be/impvideo002');
    await page.locator('#adicionar-resumir').check();
    await esperarEstilosAdicionar();
    assert.equal(await page.locator('#adicionar-estilo').inputValue(), 'bullets', 'mostra o padrão atual');
    assert.match(await page.locator('#adicionar-estilo-nota').innerText(), /Padrão atual: Tópicos/);
    await page.locator('#adicionar-estilo').selectOption('action');
    // A geração vale também para playlist.
    await page.locator('#adicionar-tipo').selectOption('importar-playlist');
    assert.equal(await page.locator('#adicionar-resumir').isEnabled(), true);
    await page.locator('#adicionar-tipo').selectOption('importar-video');
    await page.screenshot({ path: join(evidencia, '07-adicionar-link-estilo.png') });
    const resumosAntes = await trabalhosResumo();
    await page.locator('#confirmar-adicionar').click();
    await page.locator('#dialogo-adicionar').waitFor({ state: 'hidden' });
    assert.equal(corpos.trabalhos.at(-1).escopo.resumirAoImportar, true);
    assert.equal(corpos.trabalhos.at(-1).escopo.estilo, 'action');
    await esperarResumos(resumosAntes + 1);
    assert.equal(modo.chamadas, chamadas + 1);
    assert.deepEqual(pedidos.at(-1).estilos, ['action']);
    assert.equal(pedidos.at(-1).fonte, 'FONTE-RESOLVIDA-impvideo002', 'o provedor só recebe depois da transcrição');
    assert.equal(pedidos.at(-1).comando, false, 'as instruções são as do estilo aceito');
  });

  await teste('Playlist e lote: um estilo por envio; elegíveis, sem legenda e falho; padrão alterado após o aceite não muda os itens; F5 e reenvio não duplicam', async () => {
    // ---- playlist
    await page.goto(base);
    await page.locator('tr[data-id="ep-1"]').waitFor();
    modo.segurar = true;
    const destino = (await req('/api/colecoes')).itens.find(c => c.titulo === 'Destino preservado');
    assert.ok(destino, 'coleção criada na importação individual');
    await page.locator('#abrir-adicionar-link').click();
    await page.locator('#adicionar-colecao-destino').selectOption(destino.id);
    await page.locator('#adicionar-url').fill('https://www.youtube.com/playlist?list=PLestilo001');
    assert.equal(await page.locator('#adicionar-tipo').inputValue(), 'importar-playlist');
    await page.locator('#adicionar-resumir').check();
    await esperarEstilosAdicionar();
    await page.locator('#adicionar-estilo').selectOption('executive');
    const aceito = page.waitForResponse(r => r.url().endsWith('/api/trabalhos') && r.request().method() === 'POST');
    const chamadas = modo.chamadas;
    await page.locator('#confirmar-adicionar').click();
    const { dados: pai } = await (await aceito).json();
    await page.locator('#dialogo-adicionar').waitFor({ state: 'hidden' });
    const corpoPai = structuredClone(corpos.trabalhos.at(-1));
    assert.equal(corpoPai.escopo.estilo, 'executive');
    // Destino de coleção preservado e link colado limpo ao reabrir a janela.
    await page.locator('#abrir-adicionar-link').click();
    assert.equal(await page.locator('#adicionar-colecao-destino').inputValue(), destino.id);
    assert.equal(await page.locator('#adicionar-url').inputValue(), '');
    await page.locator('#cancelar-adicionar').click();
    // O padrão global muda DEPOIS do aceite e antes de processar os itens.
    await salvarPadrao('tldr');
    // F5 com o pai ainda em andamento.
    await page.reload();
    // O F5 volta para a tela da URL (#configuracoes, onde o padrão foi salvo).
    await page.waitForFunction(() => document.querySelector('#ia-estilo-padrao')?.value === 'tldr');
    await page.locator('[data-aba="biblioteca"]').click();
    await page.locator('tr[data-id="ep-1"]').waitFor();
    // Repetir o envio com a MESMA chave e o mesmo conteúdo devolve o mesmo
    // trabalho, sem criar outro nem chamar o provedor de novo.
    const raizes = (await req('/api/trabalhos?limite=100&raizes=1')).itens.length;
    assert.equal((await req('/api/trabalhos', corpoPai)).id, pai.id, 'mesma chave, mesmo conteúdo');
    assert.equal((await req('/api/trabalhos?limite=100&raizes=1')).itens.length, raizes, 'a repetição não cria trabalho');
    // A mesma chave com conteúdo diferente é conflito.
    await assert.rejects(
      () => req('/api/trabalhos', { ...corpoPai, escopo: { ...corpoPai.escopo, url: 'https://www.youtube.com/playlist?list=PLoutro001' } }),
      e => e.status === 409 && e.codigo === 'chave_conflitante',
    );
    soltar();
    const fim = await terminal(pai.id);
    assert.equal(fim.estado, 'falhou');
    assert.equal(fim.erroCodigo, 'itens_falharam');
    const { itens } = await req(`/api/trabalhos/${pai.id}/itens?limite=100`);
    assert.equal(itens.length, 4);
    const porYoutube = id => itens.find(i => i.resultado?.video?.youtubeId === id);
    assert.ok(porYoutube('plsemleg001') && porYoutube('plitem00001'), `itens inesperados: ${JSON.stringify(itens.map(i => [i.estado, i.erroCodigo ?? null, i.resultado?.video?.youtubeId ?? null, i.resultado?.resumoAutomatico?.mensagem ?? null]))}`);
    assert.match(porYoutube('plsemleg001').resultado.resumoAutomatico.mensagem, /sem transcrição/);
    // O item que falha não chega a ter `resultado.video`: fica identificado pelo título descoberto na playlist.
    const falhou = itens.find(i => i.titulo === 'Item 4');
    assert.equal(falhou?.estado, 'falhou', `item falho: ${JSON.stringify(itens.map(i => [i.titulo, i.estado, i.erroCodigo ?? null]))}`);
    assert.equal(falhou?.resultado, null);
    assert.equal(fim.resumosAutomaticos.length, 2, 'um resumo por item elegível');
    // Os resumos automáticos são trabalhos próprios: o pai terminar não garante que eles terminaram.
    for (const id of fim.resumosAutomaticos) assert.equal((await terminal(id)).estado, 'concluido');
    assert.equal(modo.chamadas, chamadas + 2);
    assert.deepEqual(pedidos.slice(-2).map(p => p.estilos), [['executive'], ['executive']], 'o estilo aceito não muda com o padrão novo');
    assert.deepEqual(pedidos.slice(-2).map(p => p.fonte).sort(), ['FONTE-RESOLVIDA-plitem00001', 'FONTE-RESOLVIDA-plitem00002']);
    const videos = await req('/api/biblioteca?limite=100');
    assert.equal(videos.itens.filter(v => v.youtubeId.startsWith('plitem')).length, 2, 'retomada após F5 não duplica vídeos');

    // Reenvio do mesmo conteúdo: reaproveita os resumos, sem nova chamada.
    await page.locator('#abrir-adicionar-link').click();
    await page.locator('#adicionar-url').fill('https://www.youtube.com/playlist?list=PLestilo001');
    await page.locator('#adicionar-resumir').check();
    await esperarEstilosAdicionar();
    assert.equal(await page.locator('#adicionar-estilo').inputValue(), 'tldr', 'o padrão novo vale para novos envios');
    await page.locator('#adicionar-estilo').selectOption('executive');
    await page.locator('#confirmar-adicionar').click();
    await page.locator('#dialogo-adicionar').waitFor({ state: 'hidden' });
    await esperar(async () => {
      const j = await req('/api/trabalhos?limite=100');
      const p = j.itens.find(t => t.tipo === 'importar-playlist' && t.id !== pai.id && ['concluido', 'falhou'].includes(t.estado));
      return Boolean(p);
    });
    await dormir(400);
    assert.equal(modo.chamadas, chamadas + 2, 'reenvio equivalente não duplica chamadas');

    // ---- lote do formulário recolhível
    await page.locator('#abrir-adicionar-link').click();
    if (!(await page.locator('#painel-lote-biblioteca').evaluate(e => e.open))) await page.locator('#painel-lote-biblioteca summary').click();
    await page.locator('#urls-lote-biblioteca').fill('https://youtu.be/ltitem00001\nhttps://youtu.be/ltsemleg001\nhttps://youtu.be/ltitem00002');
    await page.locator('#adicionar-resumir').check();
    await esperarEstilosAdicionar();
    await page.locator('#adicionar-estilo').selectOption('study');
    const aceitoLote = page.waitForResponse(r => r.url().endsWith('/api/ingestao/lote') && r.request().method() === 'POST');
    await page.locator('#formulario-lote-biblioteca button').click();
    const { dados: lote } = await (await aceitoLote).json();
    await page.locator('#dialogo-adicionar').waitFor({ state: 'hidden' });
    assert.equal(corpos.lote.at(-1).estilo, 'study');
    assert.equal(corpos.lote.at(-1).resumirAoImportar, true);
    // Links colados limpos depois do envio.
    await page.locator('#abrir-adicionar-link').click();
    assert.equal(await page.locator('#urls-lote-biblioteca').inputValue(), '');
    await page.locator('#cancelar-adicionar').click();
    const fimLote = await terminal(lote.id);
    assert.equal(fimLote.estado, 'concluido');
    const itensLote = (await req(`/api/trabalhos/${lote.id}/itens?limite=100`)).itens;
    assert.equal(itensLote.length, 3);
    assert.match(itensLote.find(i => i.resultado?.video?.youtubeId === 'ltsemleg001').resultado.resumoAutomatico.mensagem, /sem transcrição/);
    assert.equal(fimLote.resumosAutomaticos.length, 2);
    for (const id of fimLote.resumosAutomaticos) assert.equal((await terminal(id)).estado, 'concluido');
    assert.equal(modo.chamadas, chamadas + 4);
    assert.deepEqual(pedidos.slice(-2).map(p => p.estilos), [['study'], ['study']]);
  });

  await teste('Nenhuma exceção JavaScript na página', async () => {
    assert.deepEqual(erros, []);
  });

  if (falhas.length) console.error(`\n${falhas.length} falha(s): ${falhas.join(' | ')}`);
  console.log(`\n${total - falhas.length}/${total} cenários de estilo padrão e seleção aprovados. Provedor HTTP controlado; ingestão simulada; não é serviço/modelo real.`);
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
