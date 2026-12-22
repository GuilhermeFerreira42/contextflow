/**
 * Estilos de resumo no navegador real (SPEC f6-presets-e-rolagem-resumos, fatia 2).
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
const pasta = mkdtempSync(join(raiz, 'testes/.tmp/estilos-ui-'));
const evidencia = resolve(process.env.CONTEXTFLOW_EVIDENCIAS ?? pasta);
mkdirSync(evidencia, { recursive: true });

const ESTILOS = ['custom', 'paragraph', 'bullets', 'executive', 'academic', 'study', 'action', 'tldr', 'eli5'];
const LONGO = Array.from({ length: 60 }, (_, i) => `PARAGRAFO-CUSTOM-${String(i + 1).padStart(2, '0')}. Texto do resumo personalizado, longo o bastante para rolar dentro do painel.`).join('\n\n');

const modo = { chamadas: 0, texto: LONGO, segurar: false, soltar: null, parcial: false };
let porta = Promise.resolve();
const mock = createServer(async (req, res) => {
  // Corpo lido em memória, nunca registrado: a fonte do resumo não vai para o log.
  let corpo = '';
  for await (const parte of req) corpo += parte;
  res.writeHead(200, { 'content-type': 'application/json' });
  if (req.method === 'GET') { res.end('{"data":[{"id":"fixture"}]}'); return; }
  modo.chamadas++;
  if (modo.segurar) await porta;
  // Com `modo.parcial`, cada parte da fonte longa responde curto, para o
  // map-reduce convergir; a consolidação (entrada com os parciais) devolve o
  // texto completo.
  const entrada = (JSON.parse(corpo || '{}').messages ?? []).map(m => String(m.content ?? '')).join('\n');
  const texto = modo.parcial && !entrada.includes('Parcial curto.') ? 'Parcial curto.' : modo.texto;
  res.end(JSON.stringify({ choices: [{ message: { content: texto }, finish_reason: 'stop' }], usage: { prompt_tokens: 20, completion_tokens: 10 } }));
});
const segurar = () => { modo.segurar = true; porta = new Promise(ok => { modo.soltar = ok; }); };
const soltar = () => { modo.segurar = false; modo.soltar?.(); };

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
  for (const [id, texto] of [['est-1', 'Fonte do vídeo um. Segunda frase da fonte. Terceira frase.'], ['est-2', 'Fonte do vídeo dois. Mais uma frase.']]) {
    const yt = id.replace('-', '').padEnd(11, '0');
    bd.prepare(`INSERT INTO videos(id,youtube_id,titulo,url,estado,criado_em,atualizado_em)
      VALUES(?,?,?,?,'pronto','2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z')`).run(id, yt, `Vídeo ${id}`, `https://youtu.be/${yt}`);
    transcricoes.salvarSincrono({ videoId: id, idioma: 'pt', origem: 'manual', estado: 'pronta', atualizadoEm: new Date().toISOString(), segmentos: [{ inicioMs: 0, fimMs: 5000, texto }] });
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
    prompt: 'COMANDO-PERSONALIZADO: resuma sem inventar.\n\nTranscrição:\n{transcricao}', versaoPrompt: 'v1',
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
  const trabalhosResumo = async () => (await req('/api/trabalhos')).itens.filter(j => j.tipo === 'gerar-resumo').length;

  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] });
  page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => erros.push(e.message));

  const abrirPainel = async id => {
    await page.locator(`tr[data-id="${id}"] .abrir-painel`).click();
    await page.locator('#painel-resumo-abas [role="tab"]').first().waitFor();
    await page.waitForFunction(() => document.querySelector('#painel-resumo').textContent.trim().length > 0);
  };
  const aba = () => page.evaluate(() => document.querySelector('#painel-resumo-abas [aria-selected="true"]')?.dataset.estilo);
  const textoPainel = () => page.evaluate(() => document.querySelector('#painel-resumo').textContent);
  const textoGrade = id => page.evaluate(id => document.querySelector(`tr[data-id="${id}"] .resumo-linha`)?.textContent ?? '', id);
  const gradeCom = async (id, texto) => {
    await page.waitForFunction(([id, texto]) => document.querySelector(`tr[data-id="${id}"] .resumo-linha`)?.textContent.includes(texto), [id, texto]);
  };
  const teste = async (nome, fn) => {
    total++;
    try { await fn(); console.log(`PASS ${nome}`); }
    catch (e) { falhas.push(nome); console.error(`FAIL ${nome}: ${e.stack}`); await page.screenshot({ path: join(evidencia, `falha-${total}.png`) }).catch(() => {}); }
  };

  await page.goto(base);
  await page.locator('tr[data-id="est-1"]').waitFor();

  await teste('Painel abre na versão da grade com nove abas; teclado e troca de aba não chamam o provedor', async () => {
    const t = await gerar(['est-1']);
    assert.equal((await terminal(t.id)).estado, 'concluido');
    await page.reload();
    await gradeCom('est-1', 'PARAGRAFO-CUSTOM-01');
    const grade = (await textoGrade('est-1')).trim();
    const chamadas = modo.chamadas;
    await abrirPainel('est-1');
    assert.deepEqual(await page.locator('#painel-resumo-abas [role="tab"]').evaluateAll(els => els.map(e => e.dataset.estilo)), ESTILOS);
    assert.equal(await aba(), 'custom', 'abre no estilo mostrado na grade');
    assert.equal(await page.locator('#painel-resumo-abas [data-pronta="sim"]').count(), 1);
    assert.ok((await textoPainel()).includes(grade), 'painel e grade mostram a mesma versão');
    await page.screenshot({ path: join(evidencia, '00-painel-abas.png') });

    await page.locator('#aba-estilo-custom').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await aba(), 'paragraph');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'aba-estilo-paragraph', 'foco acompanha a aba');
    assert.match(await textoPainel(), /Nenhum resumo no estilo Parágrafo/);
    await page.keyboard.press('End'); assert.equal(await aba(), 'eli5');
    await page.keyboard.press('ArrowRight'); assert.equal(await aba(), 'custom', 'setas dão a volta');
    await page.keyboard.press('ArrowLeft'); assert.equal(await aba(), 'eli5');
    await page.keyboard.press('Home'); assert.equal(await aba(), 'custom');
    await page.locator('#aba-estilo-bullets').click();
    assert.equal(await aba(), 'bullets');
    assert.equal(modo.chamadas, chamadas, 'trocar de aba é leitura');
    assert.equal(await trabalhosResumo(), 1);
  });

  await teste('Gerar resumo em Tópicos: estimativa com estilo e vídeo explícitos; nada é enfileirado antes da confirmação', async () => {
    const chamadas = modo.chamadas, trabalhos = await trabalhosResumo();
    assert.match(await page.locator('#painel-gerar-estilo').innerText(), /Gerar resumo em Tópicos/);
    await page.locator('#painel-gerar-estilo').click();
    await page.locator('#dialogo-resumos[open]').waitFor();
    await page.waitForFunction(() => !document.querySelector('#resumos-confirmar').disabled);
    assert.match(await page.locator('#resumos-estilo').innerText(), /Estilo: Tópicos · 1 vídeo/);
    assert.equal(modo.chamadas, chamadas, 'estimativa não chama o provedor');
    assert.equal(await trabalhosResumo(), trabalhos, 'estimativa não enfileira');
    await page.screenshot({ path: join(evidencia, '01-estimativa-estilo.png') });
    await page.locator('#resumos-fechar').click();
    assert.equal(await trabalhosResumo(), trabalhos, 'voltar não enfileira');

    modo.texto = 'TOPICOS-1';
    await page.locator('#painel-gerar-estilo').click();
    await page.waitForFunction(() => !document.querySelector('#resumos-confirmar').disabled);
    await page.locator('#resumos-confirmar').click();
    await page.locator('#dialogo-resumos').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#painel-leitura').isVisible(), true, 'o painel continua aberto');
    await page.waitForFunction(() => document.querySelector('#painel-resumo').textContent.includes('TOPICOS-1'));
    assert.equal(await aba(), 'bullets');
    assert.equal(await page.locator('#painel-resumo-abas [data-pronta="sim"]').count(), 2);
    await gradeCom('est-1', 'TOPICOS-1');
    assert.equal(modo.chamadas, chamadas + 1, 'uma geração, uma chamada');
  });

  await teste('Outra versão: estado em andamento não apaga o texto anterior; histórico lista as duas versões', async () => {
    const chamadas = modo.chamadas;
    modo.texto = 'TOPICOS-2';
    segurar();
    assert.match(await page.locator('#painel-gerar-estilo').innerText(), /Gerar outra versão/);
    await page.locator('#painel-gerar-estilo').click();
    await page.waitForFunction(() => !document.querySelector('#resumos-confirmar').disabled);
    assert.match(await page.locator('#resumos-estilo').innerText(), /Estilo: Tópicos · outra versão · 1 vídeo/);
    await page.locator('#resumos-confirmar').click();
    // SPEC 2026-12-21 (streaming visual): com a geração em execução, o bloco
    // de prévia ocupa o lugar do aviso de "em andamento"; o texto anterior
    // continua na aba.
    await page.locator('#painel-resumo-previa .previa-resumo:not([hidden])').waitFor();
    const andamento = await textoPainel();
    assert.equal(await page.locator('#painel-resumo .resumo-estado').count(), 0, 'a prévia ocupa o lugar do aviso');
    assert.ok(andamento.includes('TOPICOS-1'), 'o texto anterior continua na aba');
    assert.equal(await page.locator('#painel-gerar-estilo').isDisabled(), true);
    await page.screenshot({ path: join(evidencia, '02-gerando-sem-apagar.png') });
    soltar();
    await page.waitForFunction(() => document.querySelector('#painel-resumo').textContent.includes('TOPICOS-2')
      && !document.querySelector('#painel-resumo .resumo-estado')
      && !document.querySelector('#painel-resumo-previa .previa-resumo:not([hidden])'));

    const antes = modo.chamadas;
    await page.locator('#painel-historico-estilo').click();
    await page.locator('#historico-resumos-conteudo details').first().waitFor();
    assert.equal(await page.locator('#historico-resumos-titulo').innerText(), 'Histórico — Tópicos');
    assert.equal(await page.locator('#historico-resumos-conteudo details').count(), 2, 'só as versões deste estilo');
    const linhas = await page.locator('#historico-resumos-conteudo summary').allInnerTexts();
    assert.ok(linhas.every(l => /Tópicos/.test(l) && /fixture/.test(l) && /\d{2}\/\d{2}\/\d{4}/.test(l)), `data e modelo no histórico: ${linhas.join(' | ')}`);
    await page.screenshot({ path: join(evidencia, '03-historico-estilo.png') });
    const antigo = page.locator('#historico-resumos-conteudo details', { hasText: 'TOPICOS-1' });
    await antigo.locator('summary').click();
    await antigo.locator('.historico-abrir-versao').click();
    await page.locator('#dialogo-historico-resumos').waitFor({ state: 'hidden' });
    assert.ok((await textoPainel()).includes('TOPICOS-1'), 'abriu a versão escolhida');
    assert.ok(!(await textoPainel()).includes('TOPICOS-2'));
    assert.match(await page.locator('#painel-resumo .resumo-versao-meta').innerText(), /versão anterior/);
    await page.locator('#painel-copiar-resumo').click();
    const copiado = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(copiado, /TOPICOS-1/);
    assert.ok(!copiado.includes('TOPICOS-2'), 'copia a versão aberta');
    assert.equal(modo.chamadas, antes, 'histórico e cópia não chamam o provedor');
    assert.equal(modo.chamadas, chamadas + 1, 'uma geração, uma chamada');
  });

  await teste('Exibir na Biblioteca fixa a versão; sobrevive a reload; outra geração não substitui; voltar ao automático', async () => {
    const chamadas = modo.chamadas;
    await page.locator('#painel-exibir-biblioteca').click();
    await page.waitForFunction(() => document.querySelector('#painel-copia-status').textContent.includes('exibida na Biblioteca'));
    await gradeCom('est-1', 'TOPICOS-1');
    assert.equal(await page.locator('#painel-exibir-biblioteca').isDisabled(), true);
    assert.equal(await page.locator('#painel-desafixar').isVisible(), true);
    await page.locator('#fechar-painel').click();
    await page.reload();
    await gradeCom('est-1', 'TOPICOS-1');

    modo.texto = 'EXECUTIVO-1';
    const t = await gerar(['est-1'], { estilo: 'executive' });
    assert.equal((await terminal(t.id)).estado, 'concluido');
    await page.reload();
    await gradeCom('est-1', 'TOPICOS-1');
    assert.ok(!(await textoGrade('est-1')).includes('EXECUTIVO-1'), 'geração em outra aba não substitui a fixação');

    await abrirPainel('est-1');
    assert.equal(await aba(), 'bullets', 'abre na versão fixada');
    assert.ok((await textoPainel()).includes('TOPICOS-1'));
    assert.match(await page.locator('#painel-resumo .resumo-versao-meta').innerText(), /exibida na Biblioteca/);
    await page.screenshot({ path: join(evidencia, '04-versao-fixada.png') });
    await page.locator('#painel-desafixar').click();
    await gradeCom('est-1', 'EXECUTIVO-1');
    assert.equal(modo.chamadas, chamadas + 1, 'fixar e desafixar não chamam o provedor');
    assert.equal(await page.locator('#painel-desafixar').isVisible(), false);
  });

  await teste('Janela estreita: nove abas usáveis, sem transbordo', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    const estreito = await page.evaluate(() => {
      const t = document.querySelector('#painel-resumo-abas'), r = t.getBoundingClientRect();
      const c = document.querySelector('.painel-conteudo'), cr = c.getBoundingClientRect();
      return { transborda: t.scrollWidth > t.clientWidth + 1, dentro: r.left >= -1 && r.right <= innerWidth + 1,
        abas: t.querySelectorAll('[role=tab]').length, alturaConteudo: Math.round(cr.height), larguraConteudo: Math.round(cr.width) };
    });
    assert.equal(estreito.transborda, false, 'faixa não transborda');
    assert.equal(estreito.dentro, true, 'faixa dentro da janela');
    assert.equal(estreito.abas, 9);
    assert.ok(estreito.alturaConteudo > 200, `corpo do resumo utilizável (${estreito.alturaConteudo}px)`);
    await page.locator('#aba-estilo-eli5').click();
    assert.equal(await aba(), 'eli5');
    await page.locator('#aba-estilo-bullets').click();
    assert.match(await textoPainel(), /TOPICOS-2/);
    await page.screenshot({ path: join(evidencia, '06-janela-estreita.png') });
    await page.setViewportSize({ width: 1440, height: 1000 });
  });

  await teste('Abas continuam visíveis com o corpo rolando e saem junto quando a seção do resumo termina', async () => {
    // Vídeo com transcrição longa: a seção do resumo termina antes do fim da rolagem.
    const segmentos = Array.from({ length: 120 }, (_, i) => ({ inicioMs: i * 4000, fimMs: i * 4000 + 3500, texto: `Trecho ${i + 1} da transcrição longa, com texto suficiente para ocupar a tela.` }));
    transcricoes.salvarSincrono({ videoId: 'est-2', idioma: 'pt', origem: 'manual', estado: 'pronta', atualizadoEm: new Date().toISOString(), segmentos });
    modo.texto = LONGO; modo.parcial = true;
    const t = await gerar(['est-2']);
    const fim = await terminal(t.id);
    modo.parcial = false;
    assert.equal(fim.estado, 'concluido', fim.erro);
    await page.reload();
    await gradeCom('est-2', 'PARAGRAFO-CUSTOM-01');
    await abrirPainel('est-2');
    assert.equal(await aba(), 'custom');
    const preso = await page.evaluate(() => {
      const c = document.querySelector('.painel-conteudo'), t = document.querySelector('#painel-resumo-abas');
      c.scrollTop = 420;
      const cr = c.getBoundingClientRect(), tr = t.getBoundingClientRect();
      return { topo: Math.round(tr.top - cr.top), rolagem: c.scrollTop };
    });
    assert.ok(preso.rolagem > 300, 'o corpo rolou');
    assert.equal(preso.topo, 0, 'a faixa de abas ficou presa no topo');
    await page.screenshot({ path: join(evidencia, '05-abas-presas-ao-rolar.png') });
    const saiu = await page.evaluate(() => {
      const c = document.querySelector('.painel-conteudo'), t = document.querySelector('#painel-resumo-abas');
      document.querySelector('#segmentos-transcricao').scrollIntoView({ block: 'start' });
      const cr = c.getBoundingClientRect(), tr = t.getBoundingClientRect();
      return { fora: tr.bottom <= cr.top + 1, rolagem: c.scrollTop };
    });
    assert.ok(saiu.rolagem > 1000, 'rolou até a transcrição');
    assert.equal(saiu.fora, true, 'a faixa saiu junto com a seção do resumo');
    await page.screenshot({ path: join(evidencia, '07-transcricao-sem-abas.png') });
    assert.deepEqual(erros, []);
  });

  console.log(`\n${total - falhas.length}/${total} cenários de estilos aprovados. Provedor HTTP controlado; não é serviço/modelo real.`);
  console.log(`evidências: ${evidencia}`);
  process.exitCode = falhas.length ? 1 : 0;
} finally {
  soltar();
  await browser?.close(); await app.encerrar();
  mock.closeAllConnections(); await new Promise(ok => mock.close(ok));
}
