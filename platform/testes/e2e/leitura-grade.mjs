/**
 * Leitura integral na grade, no navegador real (SPEC f6-presets-e-rolagem-resumos, fatia 3).
 *
 * Provedor HTTP controlado; nenhum serviço ou modelo real. Dados descartáveis.
 * Evidências (capturas) vão para `CONTEXTFLOW_EVIDENCIAS` ou para a pasta temporária.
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
import { RepositorioTranscricoesSqlite } from '../../src/motor/src/persistencia/repositorio-transcricoes.ts';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
mkdirSync(join(raiz, 'testes/.tmp'), { recursive: true });
const pasta = mkdtempSync(join(raiz, 'testes/.tmp/leitura-grade-'));
const evidencia = resolve(process.env.CONTEXTFLOW_EVIDENCIAS ?? pasta);
mkdirSync(evidencia, { recursive: true });

const TOTAL = 40;
const idDe = i => `lg-${String(i).padStart(2, '0')}`;
/** Resumo longo com trecho final reconhecível. */
const longo = (marca, fim) => Array.from({ length: 80 }, (_, i) =>
  `PARAGRAFO-${marca}-${String(i + 1).padStart(2, '0')}. Texto do resumo, longo o bastante para a célula precisar rolar.`).join('\n\n') + `\n\n${fim}`;
const LONGO_1 = longo('LG01', 'FIM-RECONHECIVEL-LG01');
const LONGO_2 = longo('LG02', 'FIM-RECONHECIVEL-LG02');

const modo = { chamadas: 0, texto: '' };
const mock = createServer(async (req, res) => {
  for await (const _ of req) { /* consumir corpo sem registrar a fonte */ }
  res.writeHead(200, { 'content-type': 'application/json' });
  if (req.method === 'GET') { res.end('{"data":[{"id":"fixture"}]}'); return; }
  modo.chamadas++;
  res.end(JSON.stringify({ choices: [{ message: { content: modo.texto }, finish_reason: 'stop' }], usage: { prompt_tokens: 20, completion_tokens: 10 } }));
});

const app = criarAplicacao(carregarConfig({ ...process.env, CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste' }));
let browser, page;
const falhas = [], erros = [];
let total = 0;
try {
  await new Promise(ok => mock.listen(0, '127.0.0.1', ok));
  const endpoint = `http://127.0.0.1:${mock.address().port}`;
  app.iniciarPersistencia();
  const bd = app.banco.db;
  const transcricoes = new RepositorioTranscricoesSqlite(bd);
  const agora = new Date().toISOString();
  for (let i = 1; i <= TOTAL; i++) {
    const id = idDe(i), yt = `lg${String(i).padStart(9, '0')}`;
    // Criados em ordem decrescente de data: lg-01 é a primeira linha da grade.
    const criado = new Date(Date.UTC(2026, 11, 1, 0, 0) - i * 60000).toISOString();
    bd.prepare(`INSERT INTO videos(id,youtube_id,titulo,url,estado,criado_em,atualizado_em) VALUES(?,?,?,?,'pronto',?,?)`).run(id, yt, `Vídeo ${id}`, `https://youtu.be/${yt}`, criado, criado);
    transcricoes.salvarSincrono({ videoId: id, idioma: 'pt', origem: 'manual', estado: 'pronta', atualizadoEm: agora, segmentos: [{ inicioMs: 0, fimMs: 5000, texto: `Fonte do vídeo ${id}.` }] });
  }
  await new Promise(ok => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${app.servidor.address().port}`;
  const req = async (caminho, corpo, metodo) => {
    const r = await fetch(base + caminho, { method: metodo ?? (corpo === undefined ? 'GET' : 'POST'), headers: { 'content-type': 'application/json' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    const j = await r.json();
    if (!j.ok) throw new Error(`${j.erro?.codigo}: ${j.erro?.mensagem}`);
    return j.dados;
  };
  await req('/api/resumos/configuracao', { provedor: 'compativel', modelo: 'fixture', baseUrl: endpoint,
    prompt: 'COMANDO-DE-TESTE: resuma sem inventar.\n\nTranscrição:\n{transcricao}', versaoPrompt: 'v1',
    contexto: 2048, maxSaida: 512, concorrencia: 1, timeoutSegundos: 30 });
  const terminal = async id => {
    for (let i = 0; i < 600; i++) {
      const j = await req(`/api/trabalhos/${id}`);
      if (['concluido', 'falhou', 'cancelado'].includes(j.estado)) return j;
      await new Promise(ok => setTimeout(ok, 50));
    }
    throw new Error('Trabalho não terminou no prazo do teste.');
  };
  const gerar = async (videoIds, opcoes = {}) => {
    const entrada = { videoIds, ...opcoes };
    const est = await req('/api/resumos/estimar', entrada);
    const r = await req('/api/resumos/gerar', { ...entrada, confirmarCusto: true, chaveRequisicao: randomUUID(), assinaturaEstimativa: est.assinaturaEstimativa });
    return r.trabalhos[0];
  };
  /** Resumos longos e curto pelo provedor controlado; o resto entra direto no banco. */
  for (const [id, texto] of [[idDe(1), LONGO_1], [idDe(2), LONGO_2], [idDe(3), 'RESUMO-CURTO-LG03.']]) {
    modo.texto = texto;
    const fim = await terminal((await gerar([id])).id);
    assert.equal(fim.estado, 'concluido', fim.erro);
  }
  for (let i = 4; i <= TOTAL; i++) {
    const id = idDe(i), texto = `RESUMO-DIRETO-${id}. Texto curto inserido direto no banco.`;
    bd.prepare(`INSERT INTO resumos VALUES(?, 'compativel', 'fixture', 'v1:direto', 'r1', ?, 'pronto', NULL, ?, ?)`).run(id, texto, agora, agora);
    bd.prepare(`INSERT INTO resumos_versoes VALUES(?, ?, 'custom', 'v1:direto', 'r1', 'compativel', 'fixture', ?, 'pronto', NULL, NULL, ?, ?)`).run(randomUUID(), id, texto, agora, agora);
  }
  const versaoComando = { n: 1 };
  const novoComando = async () => {
    versaoComando.n++;
    const atual = (await req('/api/resumos/configuracao')).configuracao;
    await req('/api/resumos/configuracao', { ...atual, versaoPrompt: `v${versaoComando.n}` });
  };

  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => erros.push(e.message));
  // Registra, NO MOMENTO do pedido, se a linha estava desenhada na janela.
  await page.addInitScript(() => {
    window.__pedidosResumo = [];
    const original = window.fetch;
    window.fetch = function (entrada, opcoes) {
      const url = typeof entrada === 'string' ? entrada : entrada.url;
      const casa = /\/api\/biblioteca\/([^/]+)\/resumo$/.exec(url);
      if (casa) {
        const id = decodeURIComponent(casa[1]);
        window.__pedidosResumo.push({ id, desenhada: Boolean(document.querySelector(`tr[data-id="${id}"]`)) });
      }
      return original.call(this, entrada, opcoes);
    };
  });

  const regiao = id => page.locator(`tr[data-id="${id}"] .resumo-linha`);
  const estado = id => page.evaluate(id => {
    const tr = document.querySelector(`tr[data-id="${id}"]`);
    const r = tr?.querySelector('.resumo-linha');
    const vp = document.querySelector('#biblioteca-viewport');
    const botao = tr?.querySelector('.ver-mais');
    return {
      existe: Boolean(tr), alturaLinha: tr ? Math.round(tr.getBoundingClientRect().height) : 0,
      rolagem: r ? r.classList.contains('resumo-rolagem') : false,
      topo: r ? Math.round(r.scrollTop) : 0, cliente: r ? r.clientHeight : 0, conteudo: r ? r.scrollHeight : 0,
      tabindex: r?.getAttribute('tabindex') ?? null, papel: r?.getAttribute('role') ?? null,
      texto: r?.textContent ?? '', viewportTopo: Math.round(vp.scrollTop), painel: !document.querySelector('#painel-leitura').hidden,
      botaoVisivel: botao ? getComputedStyle(botao).display !== 'none' : false,
      corte: r ? getComputedStyle(r).webkitLineClamp : null, overflowY: r ? getComputedStyle(r).overflowY : null,
    };
  }, id);
  /**
   * Espera a altura da linha parar de mudar. A coluna do título refaz a
   * miniatura ao redesenhar a linha e, por um quadro, ela fica 1px mais
   * alta (comportamento anterior a esta fatia); a medida vale para a linha
   * assentada.
   *
   * A linha é procurada a cada quadro, não guardada: uma nova consulta
   * (recarregar, filtro) refaz as linhas do virtualizador e a referência
   * antiga ficaria solta, medindo zero. Sem linha na tela, a medida é -1.
   */
  const esperarEstabilidade = id => page.evaluate(id => new Promise((ok, falha) => {
    let anterior = -2, iguais = 0, quadros = 0;
    const passo = () => {
      const tr = document.querySelector(`tr[data-id="${id}"]`);
      const h = tr ? tr.getBoundingClientRect().height : -1;
      iguais = h === anterior ? iguais + 1 : 0;
      anterior = h;
      if (iguais >= 3) ok(h);
      else if (++quadros > 240) falha(new Error('a altura da linha não assentou'));
      else requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
  }), id);
  const esperarRegiao = id => page.waitForFunction(id => {
    const r = document.querySelector(`tr[data-id="${id}"] .resumo-linha.resumo-rolagem`);
    return r && r.scrollHeight > r.clientHeight + 2;
  }, id);
  const sobre = async id => {
    const caixa = await regiao(id).boundingBox();
    await page.mouse.move(caixa.x + caixa.width / 2, caixa.y + caixa.height / 2);
  };
  const noFim = id => page.evaluate(id => {
    const r = document.querySelector(`tr[data-id="${id}"] .resumo-linha`);
    return r.scrollTop + r.clientHeight >= r.scrollHeight - 1;
  }, id);
  const rolarAteOFim = async id => {
    await sobre(id);
    for (let i = 0; i < 120; i++) {
      if (await noFim(id)) return;
      await page.mouse.wheel(0, 120);
      await page.waitForTimeout(20);
    }
    assert.fail(`a roda não alcançou o fim da célula (${id})`);
  };
  const topoDaBiblioteca = () => page.evaluate(() => { document.querySelector('#biblioteca-viewport').scrollTop = 0; });
  const gerarPelaGrade = async id => {
    await page.locator(`tr[data-id="${id}"] input[type="checkbox"]`).check();
    await page.locator('#gerar-resumos-selecao').click();
    await page.locator('#dialogo-resumos[open]').waitFor();
    await page.waitForFunction(() => !document.querySelector('#resumos-confirmar').disabled);
    await page.locator('#resumos-confirmar').click();
    await page.locator('#dialogo-resumos').waitFor({ state: 'hidden' });
    await page.locator(`tr[data-id="${id}"] input[type="checkbox"]`).uncheck();
  };
  const teste = async (nome, fn) => {
    total++;
    try { await fn(); console.log(`PASS ${nome}`); }
    catch (e) { falhas.push(nome); console.error(`FAIL ${nome}: ${e.stack}`); await page.screenshot({ path: join(evidencia, `falha-${total}.png`) }).catch(() => {}); }
  };

  await page.goto(base);
  await page.locator(`tr[data-id="${idDe(1)}"]`).waitFor();
  await esperarRegiao(idDe(1));

  await teste('Roda percorre a célula até o trecho final, sem abrir o painel e sem alterar a altura da linha', async () => {
    await esperarEstabilidade(idDe(1));
    const antes = await estado(idDe(1));
    assert.equal(antes.rolagem, true);
    assert.equal(antes.alturaLinha, 136);
    assert.equal(antes.tabindex, '0');
    assert.equal(antes.papel, 'region');
    assert.ok(antes.conteudo > antes.cliente + 1000, 'conteúdo integral, sem corte');
    assert.equal(antes.viewportTopo, 0);
    await sobre(idDe(1));
    await page.mouse.wheel(0, 240);
    await page.waitForFunction(() => document.querySelector('tr[data-id="lg-01"] .resumo-linha').scrollTop > 100);
    const meio = await estado(idDe(1));
    assert.equal(meio.viewportTopo, 0, 'a Biblioteca não rola enquanto a célula tem conteúdo');
    await rolarAteOFim(idDe(1));
    const fim = await page.evaluate(() => {
      const r = document.querySelector('tr[data-id="lg-01"] .resumo-linha');
      const ultimo = r.querySelector('.resumo-conteudo').lastElementChild;
      const caixa = ultimo.getBoundingClientRect();
      const rr = r.getBoundingClientRect();
      return { texto: ultimo.textContent, dentro: caixa.bottom <= rr.bottom + 1 && caixa.top >= rr.top - 1,
        altura: Math.round(r.closest('tr').getBoundingClientRect().height), painel: !document.querySelector('#painel-leitura').hidden };
    });
    assert.match(fim.texto, /FIM-RECONHECIVEL-LG01/);
    assert.equal(fim.dentro, true, 'o último parágrafo está visível na célula');
    assert.equal(fim.altura, 136);
    assert.equal(fim.painel, false);
    await page.screenshot({ path: join(evidencia, '01-fim-do-resumo-na-celula.png') });
  });

  await teste('No fim e no começo da célula a rolagem continua na Biblioteca; fora da célula, a Biblioteca rola', async () => {
    // Fim da célula: mais roda desce a Biblioteca, e a célula fica onde estava.
    await sobre(idDe(1));
    const antes = await estado(idDe(1));
    await page.mouse.wheel(0, 120);
    await page.waitForFunction(topo => document.querySelector('#biblioteca-viewport').scrollTop > topo, antes.viewportTopo);
    const depois = await estado(idDe(1));
    assert.equal(await noFim(idDe(1)), true, 'a célula não passou do fim');
    assert.ok(depois.viewportTopo > antes.viewportTopo);

    // Começo da célula: com a Biblioteca abaixo do topo, a roda para cima sobe a Biblioteca.
    await page.evaluate(() => {
      for (const r of document.querySelectorAll('.resumo-rolagem')) r.scrollTop = 0;
      document.querySelector('#biblioteca-viewport').scrollTop = 120;
    });
    await page.waitForFunction(() => document.querySelector('tr[data-id="lg-02"] .resumo-linha.resumo-rolagem'));
    await sobre(idDe(2));
    assert.equal((await estado(idDe(2))).topo, 0);
    await page.mouse.wheel(0, -120);
    await page.waitForFunction(() => document.querySelector('#biblioteca-viewport').scrollTop < 120);
    assert.equal((await estado(idDe(2))).topo, 0, 'a célula já estava no topo');

    // Fora da célula: a Biblioteca recebe a rolagem normalmente.
    const antesFora = await estado(idDe(2));
    const titulo = await page.locator(`tr[data-id="${idDe(2)}"] [data-coluna="titulo"]`).boundingBox();
    await page.mouse.move(titulo.x + titulo.width / 2, titulo.y + titulo.height / 2);
    await page.mouse.wheel(0, 120);
    await page.waitForFunction(topo => document.querySelector('#biblioteca-viewport').scrollTop > topo, antesFora.viewportTopo);
    assert.equal((await estado(idDe(2))).topo, 0, 'fora da célula a rolagem não entra na célula');
  });

  await teste('Linha sai da janela e volta: posição preservada para a mesma versão; outro vídeo não herda', async () => {
    await topoDaBiblioteca();
    await page.waitForFunction(() => document.querySelector('tr[data-id="lg-01"] .resumo-linha.resumo-rolagem'));
    await sobre(idDe(1));
    for (let i = 0; i < 2; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(40); }
    const antes = await estado(idDe(1));
    assert.ok(antes.topo >= 200, `célula rolada (${antes.topo})`);
    await page.evaluate(() => { const v = document.querySelector('#biblioteca-viewport'); v.scrollTop = v.scrollHeight; });
    await page.waitForFunction(() => !document.querySelector('tr[data-id="lg-01"]'));
    await topoDaBiblioteca();
    await page.waitForFunction(() => document.querySelector('tr[data-id="lg-01"] .resumo-linha.resumo-rolagem'));
    const depois = await estado(idDe(1));
    assert.ok(Math.abs(depois.topo - antes.topo) <= 2, `posição restaurada: ${antes.topo} -> ${depois.topo}`);
    assert.match(depois.texto, /PARAGRAFO-LG01-01/);
    const vizinho = await estado(idDe(2));
    assert.equal(vizinho.topo, 0, 'o vizinho não herda a rolagem');
    assert.match(vizinho.texto, /PARAGRAFO-LG02-01/);
    assert.ok(!vizinho.texto.includes('PARAGRAFO-LG01'), 'nem o texto');
    await page.screenshot({ path: join(evidencia, '02-posicao-restaurada.png') });
  });

  await teste('Outra versão da mesma célula começa no topo', async () => {
    assert.ok((await estado(idDe(1))).topo > 100);
    await novoComando();
    modo.texto = 'VERSAO-NOVA-LG01';
    await gerarPelaGrade(idDe(1));
    await page.waitForFunction(() => document.querySelector('tr[data-id="lg-01"] .resumo-linha')?.textContent.includes('VERSAO-NOVA-LG01'));
    const depois = await estado(idDe(1));
    assert.equal(depois.topo, 0);
    assert.equal(await esperarEstabilidade(idDe(1)), 136);
  });

  await teste('Teclado: região focável e rolável por teclas; célula sem conteúdo para rolar fica fora da tabulação', async () => {
    await topoDaBiblioteca();
    await esperarRegiao(idDe(2));
    await regiao(idDe(2)).focus();
    assert.equal(await page.evaluate(() => document.activeElement?.closest('tr')?.dataset.id), 'lg-02');
    await page.keyboard.press('End');
    await page.waitForFunction(() => { const r = document.querySelector('tr[data-id="lg-02"] .resumo-linha'); return r.scrollTop + r.clientHeight >= r.scrollHeight - 1; });
    await page.keyboard.press('Home');
    await page.waitForFunction(() => document.querySelector('tr[data-id="lg-02"] .resumo-linha').scrollTop === 0);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => document.querySelector('tr[data-id="lg-02"] .resumo-linha').scrollTop > 0);
    const curta = await estado(idDe(3));
    assert.equal(curta.rolagem, true, 'mesma estrutura, sem conteúdo para rolar');
    assert.equal(curta.tabindex, null);
    assert.equal(curta.papel, null);
    assert.equal(curta.botaoVisivel, false);
  });

  await teste('Seleção de texto e Ver resumo completo continuam disponíveis', async () => {
    await regiao(idDe(2)).evaluate(el => {
      const intervalo = document.createRange();
      intervalo.selectNodeContents(el);
      const selecao = getSelection();
      selecao.removeAllRanges();
      selecao.addRange(intervalo);
    });
    assert.match(await page.evaluate(() => getSelection().toString()), /PARAGRAFO-LG02-01/);
    await page.evaluate(() => getSelection().removeAllRanges());
    assert.equal((await estado(idDe(2))).botaoVisivel, true);
    await page.locator(`tr[data-id="${idDe(2)}"] .ver-mais`).click();
    await page.locator('#painel-leitura').waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.querySelector('#painel-resumo').textContent.includes('FIM-RECONHECIVEL-LG02'));
    assert.equal(await esperarEstabilidade(idDe(2)), 136, 'abrir o painel não estica a linha');
    await page.locator('#fechar-painel').click();
  });

  await teste('Compacto: prévia com corte e acesso ao painel', async () => {
    await page.locator('[data-modo="compacto"]').click();
    await page.waitForFunction(() => Math.round(document.querySelector('tr[data-id="lg-02"]').getBoundingClientRect().height) === 64);
    const c = await estado(idDe(2));
    assert.equal(c.rolagem, false, 'sem região de rolagem');
    assert.match(c.texto, /PARAGRAFO-LG02-01/);
    assert.ok(c.conteudo > c.cliente, 'a prévia é um recorte do texto');
    assert.equal(c.corte, '1', 'uma linha, com reticências');
    assert.equal(c.overflowY, 'hidden', 'sem rolagem própria');
    assert.equal(c.botaoVisivel, false);
    await page.locator(`tr[data-id="${idDe(2)}"] .abrir-painel`).click();
    await page.waitForFunction(() => document.querySelector('#painel-resumo').textContent.includes('FIM-RECONHECIVEL-LG02'));
    await page.screenshot({ path: join(evidencia, '03-compacto-painel.png') });
    await page.locator('#fechar-painel').click();
    await page.locator('[data-modo="ampliado"]').click();
    await esperarRegiao(idDe(2));
  });

  await teste('Falha de leitura: erro recuperável, sem esticar a linha', async () => {
    // O painel de leitura pede `?desatualizado=1` (SPEC f8, fatia 1): o
    // padrão cobre a URL da grade e a do painel, com ou sem consulta.
    const rota = `**/api/biblioteca/${idDe(4)}/resumo*`;
    await page.route(rota, r => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, erro: { codigo: 'indisponivel', mensagem: 'Falha controlada.' } }) }));
    await page.reload();
    await page.waitForFunction(() => document.querySelector('tr[data-id="lg-04"] .resumo-falha'));
    assert.equal(await page.locator('tr[data-id="lg-04"] .resumo-falha').innerText(), 'Não foi possível carregar o resumo.');
    // Mede a linha assentada: ao redesenhar a miniatura ela fica 1px mais alta por um quadro.
    assert.equal(await esperarEstabilidade(idDe(4)), 136, 'a falha não estica a linha');
    await page.screenshot({ path: join(evidencia, '04-falha-recuperavel.png') });
    await page.locator('tr[data-id="lg-04"] .resumo-acao', { hasText: 'tentar de novo' }).click();
    await page.waitForFunction(() => document.querySelector('tr[data-id="lg-04"] .resumo-falha'));
    await page.locator('tr[data-id="lg-04"] .resumo-acao', { hasText: 'abrir painel' }).click();
    await page.waitForFunction(() => document.querySelector('#painel-resumo').textContent.includes('Não foi possível carregar o resumo'));
    await page.locator('#fechar-painel').click();
    await page.unroute(rota);
    await page.locator('tr[data-id="lg-04"] .resumo-acao', { hasText: 'tentar de novo' }).click();
    await page.waitForFunction(() => document.querySelector('tr[data-id="lg-04"] .resumo-linha')?.textContent.includes('RESUMO-DIRETO-lg-04'));
  });

  await teste('Resposta atrasada não sobrescreve a linha atual', async () => {
    const rota = `**/api/biblioteca/${idDe(5)}/resumo`;
    let liberar;
    const espera = new Promise(ok => { liberar = ok; });
    let primeira = true;
    await page.route(rota, async r => {
      if (!primeira) return r.continue();
      primeira = false;
      const resposta = await r.fetch(); // resposta da versão antiga, guardada
      await espera;                    // e entregue atrasada
      await r.fulfill({ response: resposta });
    });
    await page.reload();
    await page.waitForFunction(() => document.querySelector('tr[data-id="lg-05"] .resumo-vazio'));
    await novoComando();
    modo.texto = 'VERSAO-NOVA-LG05';
    await gerarPelaGrade(idDe(5));
    await page.waitForFunction(() => document.querySelector('tr[data-id="lg-05"] .resumo-linha')?.textContent.includes('VERSAO-NOVA-LG05'));
    liberar();
    await page.waitForTimeout(400);
    const depois = await estado(idDe(5));
    assert.match(depois.texto, /VERSAO-NOVA-LG05/, 'a versão atual continua na linha');
    assert.ok(!depois.texto.includes('RESUMO-DIRETO-lg-05'), 'a resposta atrasada foi descartada');
    await page.unroute(rota);
  });

  await teste('Só as linhas da janela virtual são buscadas', async () => {
    // O acompanhamento de trabalhos guarda os IDs e, ao recarregar, anuncia
    // de novo os que terminaram: isso relê a linha daquele vídeo, de propósito.
    const comTrabalho = new Set((await req('/api/trabalhos?limite=100')).itens
      .filter(t => t.tipo === 'gerar-resumo' && t.videoId).map(t => t.videoId));
    const lidos = () => page.evaluate(() => window.__pedidosResumo.splice(0));
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll('#corpo-biblioteca tr[data-id] .resumo-linha').length >= 5);
    await page.waitForTimeout(500);
    const primeira = await lidos();
    assert.ok(primeira.length > 0, 'buscou as linhas visíveis');
    assert.ok(primeira.length < TOTAL, `não buscou o acervo inteiro (${primeira.length} de ${TOTAL})`);
    assert.ok(primeira.every(p => p.desenhada), `buscou só linha desenhada: ${JSON.stringify(primeira.filter(p => !p.desenhada))}`);
    const contagem = new Map();
    for (const p of primeira) contagem.set(p.id, (contagem.get(p.id) ?? 0) + 1);
    const repetidos = [...contagem].filter(([, n]) => n > 1).map(([id]) => id);
    assert.ok(repetidos.every(id => comTrabalho.has(id)), `repetiu só vídeo com trabalho de resumo: ${repetidos.join(', ')}`);

    const antes = new Set(primeira.map(p => p.id));
    await page.evaluate(() => { const v = document.querySelector('#biblioteca-viewport'); v.scrollTop = v.scrollHeight; });
    await page.waitForFunction(() => document.querySelector('tr[data-id="lg-40"] .resumo-linha'));
    await page.waitForTimeout(500);
    const segunda = await lidos();
    assert.ok(segunda.length > 0, 'buscou a nova faixa');
    assert.ok(segunda.every(p => p.desenhada), 'só linhas desenhadas na nova faixa');
    assert.ok(segunda.every(p => !antes.has(p.id)), 'não rebusca o que já está em cache');
    assert.ok(segunda.every(p => Number(p.id.slice(3)) >= 25), `só a faixa nova da janela: ${segunda.map(p => p.id).join(', ')}`);
    await topoDaBiblioteca();
  });

  await teste('Toque: o dedo percorre a célula; no fim, a Biblioteca continua', async () => {
    const contextoToque = await browser.newContext({ viewport: { width: 1440, height: 1000 }, hasTouch: true, reducedMotion: 'reduce' });
    const paginaToque = await contextoToque.newPage();
    paginaToque.setDefaultTimeout(15000);
    paginaToque.on('pageerror', e => erros.push(e.message));
    try {
      await paginaToque.goto(base);
      await paginaToque.waitForFunction(() => {
        const r = document.querySelector('tr[data-id="lg-02"] .resumo-linha.resumo-rolagem');
        return r && r.scrollHeight > r.clientHeight + 2;
      });
      // `synthesizeScrollGesture` com fonte de toque não move nada neste
      // Chromium; os eventos de toque são enviados um a um.
      const cdp = await contextoToque.newCDPSession(paginaToque);
      const medidas = () => paginaToque.evaluate(() => {
        const r = document.querySelector('tr[data-id="lg-02"] .resumo-linha');
        return {
          celula: Math.round(r.scrollTop), biblioteca: Math.round(document.querySelector('#biblioteca-viewport').scrollTop),
          restante: r.scrollHeight - r.clientHeight - r.scrollTop,
        };
      });
      const caixa = await paginaToque.locator('tr[data-id="lg-02"] .resumo-linha').boundingBox();
      const x = Math.round(caixa.x + caixa.width / 2), y = Math.round(caixa.y + caixa.height / 2);
      const toque = (tipo, py) => cdp.send('Input.dispatchTouchEvent', { type: tipo, touchPoints: tipo === 'touchEnd' ? [] : [{ x, y: py }] });
      const deslizar = async distancia => {
        const passos = Math.max(3, Math.round(distancia / 20));
        await toque('touchStart', y);
        for (let i = 1; i <= passos; i++) { await toque('touchMove', y - (distancia * i) / passos); await paginaToque.waitForTimeout(12); }
        await paginaToque.waitForTimeout(70); // pausa antes de soltar: sem inércia
        await toque('touchEnd');
        await paginaToque.waitForTimeout(120);
      };
      await deslizar(120);
      const meio = await medidas();
      assert.ok(meio.celula > 40, `o dedo rolou a célula (${meio.celula})`);
      assert.equal(meio.biblioteca, 0, 'a Biblioteca não se move enquanto há conteúdo');
      // Deslizes de 200px até o fim. Os últimos pixels de cada gesto ficam na
      // zona morta do toque, então não dá para parar exatamente no fim: o
      // último deslize passa do fim e o excedente vai para a Biblioteca.
      for (let i = 0; i < 60 && (await medidas()).restante > 1; i++) await deslizar(200);
      const antes = await medidas();
      assert.ok(antes.restante <= 1, `o dedo alcançou o fim da célula (faltam ${antes.restante})`);
      await deslizar(200);
      const depois = await medidas();
      assert.ok(depois.biblioteca > antes.biblioteca, `no fim da célula, o toque continua na Biblioteca (${antes.biblioteca} -> ${depois.biblioteca})`);
      assert.ok(depois.restante <= 1, 'a célula não passou do fim');
    } finally {
      await contextoToque.close();
    }
  });

  await teste('Janela estreita: altura da linha, leitura por teclado e painel', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await esperarRegiao(idDe(2));
    const e = await estado(idDe(2));
    assert.equal(await esperarEstabilidade(idDe(2)), 136, 'a linha assentada mantém a altura');
    await regiao(idDe(2)).focus();
    await page.keyboard.press('End');
    await page.waitForFunction(() => { const r = document.querySelector('tr[data-id="lg-02"] .resumo-linha'); return r.scrollTop + r.clientHeight >= r.scrollHeight - 1; });
    await page.locator(`tr[data-id="${idDe(2)}"] .ver-mais`).click();
    await page.waitForFunction(() => document.querySelector('#painel-resumo').textContent.includes('FIM-RECONHECIVEL-LG02'));
    await page.screenshot({ path: join(evidencia, '05-janela-estreita.png') });
    await page.locator('#fechar-painel').click();
    await page.setViewportSize({ width: 1440, height: 1000 });
    assert.deepEqual(erros, []);
  });

  console.log(`\n${total - falhas.length}/${total} cenários de leitura na grade aprovados. Provedor HTTP controlado; não é serviço/modelo real.`);
  console.log(`evidências: ${evidencia}`);
  process.exitCode = falhas.length ? 1 : 0;
} finally {
  await browser?.close(); await app.encerrar();
  mock.closeAllConnections(); await new Promise(ok => mock.close(ok));
}
