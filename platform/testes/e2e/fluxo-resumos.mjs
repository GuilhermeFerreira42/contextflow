/**
 * Streaming visual da geração de resumo (SPEC 2026-12-21) em Chromium real
 * via Playwright.
 *
 * Aplicação e SQLite descartáveis; provedor HTTP controlado que envia SSE em
 * pedaços pequenos (cortando linha, evento e caractere UTF-8) e segura a
 * resposta em pontos escolhidos. Nenhum serviço, modelo, chave ou YouTube real.
 *
 * O que é conferido: os DOIS lugares onde a geração aparece ao vivo (área
 * RESUMO do painel e cartão de Acompanhamento), a ausência de barra e de
 * porcentagem para resumo em qualquer lugar, e o que NÃO pode acontecer (grade
 * da Biblioteca, abas e transcrição redesenhadas por pedaço; raciocínio
 * sobrando na tela; texto em andamento copiado ou salvo).
 *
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
import { RepositorioTranscricoesSqlite } from '../../src/motor/src/persistencia/repositorio-transcricoes.ts';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
mkdirSync(join(raiz, 'testes/.tmp'), { recursive: true });
const pasta = mkdtempSync(join(raiz, 'testes/.tmp/fluxo-ui-'));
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

const RACIOCINIO = 'RACIOCINIO-DO-MODELO: penso primeiro, com calma, antes de escrever o resumo final.';
const LENTO = Array.from({ length: 10 }, (_, i) => `FRASE-LONGA-${String(i + 1).padStart(2, '0')} do texto que o modelo escreve aos poucos, com acento e ção.`).join(' ');

/* --------------------------------------------- provedor HTTP controlado */

const estado = {
  /** 'fluxo' (SSE), 'json' (ignora `stream: true`) ou 'so-raciocinio' (HTTP 200 sem texto final). */
  modo: 'fluxo',
  raciocinio: RACIOCINIO,
  texto: 'RESUMO-CONTROLADO em texto simples.',
  /** Bytes por pedaço escrito: corta linha, evento e caractere UTF-8. */
  corte: 5,
  /** Pausa entre grupos de pedaços, para a escrita durar alguns segundos. */
  pausaMs: 0,
  pausaACada: 1,
  /** Em quantos eventos o raciocínio é enviado (2 = dois pedaços). */
  fracoes: 2,
  chamadas: 0,
};
const portoes = {
  raciocinio: { segurando: false, liberacoes: 0, fila: [] },
  texto: { segurando: false, liberacoes: 0, fila: [] },
};
/** Segura a resposta no ponto informado (a partir da próxima chamada). */
const segurar = nome => { portoes[nome].segurando = true; };
/** Libera uma espera pendente; sem espera, a próxima chegada passa direto. */
const liberar = nome => {
  const p = portoes[nome];
  const pendente = p.fila.splice(0, 1);
  if (pendente.length) pendente[0](); else p.liberacoes++;
};
const soltarTudo = () => {
  for (const p of Object.values(portoes)) {
    p.segurando = false; p.liberacoes = 0;
    for (const ok of p.fila.splice(0)) ok();
  }
};
const portao = nome => {
  const p = portoes[nome];
  if (!p.segurando) return;
  if (p.liberacoes > 0) { p.liberacoes--; return; }
  return new Promise(ok => p.fila.push(ok));
};

const mock = createServer(async (req, res) => {
  const partes = [];
  for await (const p of req) partes.push(Buffer.from(p));
  const corpo = partes.length ? JSON.parse(Buffer.concat(partes).toString()) : null;
  // Cliente que desistiu (cancelamento): solta quem estiver esperando nesta conexão.
  res.on('close', () => { for (const p of Object.values(portoes)) for (const ok of p.fila.splice(0)) ok(); });
  if (req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"data":[{"id":"pool-ok"}]}');
    return;
  }
  estado.chamadas++;
  const chamada = estado.chamadas;
  const ev = json => `data: ${JSON.stringify(json)}\n\n`;
  const pedaco = (campos, finish = null) => ev({ id: 'fluxo-ui', model: 'pool-ok', object: 'chat.completion.chunk', choices: [{ index: 0, delta: campos, finish_reason: finish }] });
  const enviar = async texto => {
    const bytes = Buffer.from(texto, 'utf8');
    for (let i = 0, n = 0; i < bytes.length; i += estado.corte, n++) {
      if (res.writableEnded || res.destroyed) return false;
      res.write(bytes.subarray(i, i + estado.corte));
      if (estado.pausaMs && n % estado.pausaACada === 0) await dormir(estado.pausaMs);
    }
    return true;
  };

  if (estado.modo === 'json') {
    await portao('raciocinio');
    if (res.destroyed) return;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: 'json-ui', model: 'pool-ok', choices: [{ index: 0, message: { role: 'assistant', content: `${estado.texto}-${chamada}` }, finish_reason: 'stop' }], usage: { prompt_tokens: 20, completion_tokens: 10 } }));
    return;
  }

  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
  const raciocinio = `${estado.raciocinio}-${chamada}`;
  if (estado.modo === 'so-raciocinio') {
    await enviar(pedaco({ role: 'assistant', reasoning_content: raciocinio }) + pedaco({}, 'stop') + 'data: [DONE]\n\n');
    res.end();
    return;
  }
  // 1) Raciocínio em pedaços; 2) primeiro pedaço do texto; 3) o resto (sem repetir).
  const tamanho = Math.ceil(raciocinio.length / estado.fracoes);
  const eventos = [pedaco({ role: 'assistant' })];
  for (let i = 0; i < raciocinio.length; i += tamanho) eventos.push(pedaco({ reasoning_content: raciocinio.slice(i, i + tamanho) }));
  if (!await enviar(eventos.join(''))) return;
  await portao('raciocinio');
  const texto = `${estado.texto}-${chamada}`;
  if (!await enviar(pedaco({ content: texto.slice(0, 24) }))) return;
  await portao('texto');
  if (!await enviar(pedaco({ content: texto.slice(24) }) + pedaco({}, 'stop')
    + ev({ id: 'fluxo-ui', model: 'pool-ok', choices: [], usage: { prompt_tokens: 20, completion_tokens: 10 } }) + 'data: [DONE]\n\n')) return;
  res.end();
});

/* ------------------------------------------------------------- aplicação */

let app, base;
const subir = async () => {
  app = criarAplicacao(carregarConfig({ ...process.env, CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste' }));
  app.iniciarPersistencia();
  await new Promise(ok => app.servidor.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${app.servidor.address().port}`;
};
const req = async (caminho, corpo, metodo) => {
  const r = await fetch(base + caminho, { method: metodo ?? (corpo === undefined ? 'GET' : 'POST'), headers: { 'content-type': 'application/json' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
  const j = await r.json();
  if (!j.ok) throw new Error(`${j.erro?.codigo}: ${j.erro?.mensagem}`);
  return j.dados;
};
const resumosNaFila = async () => (await req('/api/trabalhos?limite=100')).itens.filter(j => j.tipo === 'gerar-resumo');
/** Trabalho de resumo mais recente de um vídeo (a lista vem do mais novo para o mais antigo). */
const trabalhoDoVideo = async videoId => (await resumosNaFila())
  .filter(j => j.videoId === videoId).sort((a, b) => b.criadoEm.localeCompare(a.criadoEm))[0];
const terminal = async id => {
  for (let i = 0; i < 600; i++) {
    const j = await req(`/api/trabalhos/${id}`);
    if (['concluido', 'falhou', 'cancelado'].includes(j.estado)) return j;
    await dormir(50);
  }
  throw new Error('Trabalho não terminou no prazo do teste.');
};
const gerar = async (videoIds, opcoes = {}) => {
  const entrada = { videoIds, ...opcoes };
  const est = await req('/api/resumos/estimar', entrada);
  const r = await req('/api/resumos/gerar', { ...entrada, confirmarCusto: true, chaveRequisicao: randomUUID(), assinaturaEstimativa: est.assinaturaEstimativa });
  return r.trabalhos[0];
};

let browser, page;
const falhas = [], erros = [];
let total = 0;
const teste = async (nome, fn) => {
  total++;
  try { await fn(); console.log(`PASS ${nome}`); }
  catch (e) { falhas.push(nome); console.error(`FAIL ${nome}: ${e.stack}`); await page.screenshot({ path: join(evidencia, `falha-${total}.png`) }).catch(() => {}); }
  finally {
    // Uma falha não pode contaminar o próximo cenário.
    soltarTudo();
    estado.modo = 'fluxo'; estado.pausaMs = 0; estado.fracoes = 2; estado.raciocinio = RACIOCINIO; estado.texto = 'RESUMO-CONTROLADO em texto simples.';
    if (await page.locator('#painel-leitura').isVisible().catch(() => false)) await page.locator('#fechar-painel').click().catch(() => {});
    if (await page.locator('#cartao-acompanhamento').isVisible().catch(() => false)) await page.locator('#acompanhamento-recolher').click().catch(() => {});
  }
};

try {
  await new Promise(ok => mock.listen(0, '127.0.0.1', ok));
  const endpoint = `http://127.0.0.1:${mock.address().port}`;
  await subir();

  // Vídeos com transcrição, inseridos direto no banco (sem rede).
  const bd = app.banco.db;
  const transcricoes = new RepositorioTranscricoesSqlite(bd);
  const fonteLonga = Array.from({ length: 60 }, (_, i) => `Frase ${i + 1} da transcrição longa, com texto suficiente para o motor dividir em partes.`).join(' ');
  for (const [id, texto] of [['fx-1', 'Fonte do vídeo um. Segunda frase da fonte. Terceira frase.'], ['fx-2', 'Fonte do vídeo dois. Mais uma frase da fonte.'], ['fx-3', fonteLonga]]) {
    const yt = id.replace('-', '').padEnd(11, '0');
    bd.prepare(`INSERT INTO videos(id,youtube_id,titulo,url,estado,criado_em,atualizado_em)
      VALUES(?,?,?,?,'pronto','2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z')`).run(id, yt, `Vídeo ${id}`, `https://youtu.be/${yt}`);
    transcricoes.salvarSincrono({ videoId: id, idioma: 'pt', origem: 'manual', estado: 'pronta', atualizadoEm: new Date().toISOString(), segmentos: [{ inicioMs: 0, fimMs: 5000, texto }] });
  }
  await req('/api/resumos/configuracao', { provedor: 'compativel', modelo: 'pool-ok', baseUrl: endpoint,
    prompt: 'Resuma sem inventar.\n\nTranscrição:\n{transcricao}', versaoPrompt: 'v1',
    contexto: 2048, maxSaida: 512, concorrencia: 1, timeoutSegundos: 30 });

  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => erros.push(e.message));
  let leiturasPrevia = 0;
  page.on('request', r => { if (/\/api\/trabalhos\/[^/]+\/previa/.test(r.url())) leiturasPrevia++; });

  /* ---------------------------------------------------------- utilidades */

  const irParaBiblioteca = async () => {
    await page.locator('[data-aba="biblioteca"]').click();
    await page.locator('tr[data-id="fx-1"]').waitFor();
  };
  const abrirPainel = async id => {
    await irParaBiblioteca();
    await page.locator(`tr[data-id="${id}"] .abrir-painel`).click();
    await page.locator('#painel-resumo-abas [role="tab"]').first().waitFor();
    await page.waitForFunction(() => document.querySelector('#painel-resumo').textContent.trim().length > 0);
  };
  const confirmar = async () => {
    await page.locator('#dialogo-resumos[open]').waitFor();
    await page.waitForFunction(() => !document.querySelector('#resumos-confirmar').disabled);
    await page.locator('#resumos-confirmar').click();
    await page.locator('#dialogo-resumos').waitFor({ state: 'hidden' });
  };
  /** Geração pedida de dentro do painel ("Gerar resumo em…" / "Gerar outra versão"). */
  const gerarNoPainel = async () => {
    await page.locator('#painel-gerar-estilo').click();
    await confirmar();
  };
  /** Geração pedida pela grade da Biblioteca. */
  const gerarNaGrade = async ids => {
    await irParaBiblioteca();
    if (await page.locator('#limpar-selecao').isEnabled()) await page.locator('#limpar-selecao').click();
    for (const id of ids) await page.locator(`#corpo-biblioteca tr[data-id="${id}"] input[type="checkbox"]`).check();
    await page.locator('#gerar-resumos-selecao').click();
    await confirmar();
  };
  const textoPainel = () => page.evaluate(() => document.querySelector('#painel-resumo').textContent);
  const textoGrade = id => page.evaluate(id => document.querySelector(`tr[data-id="${id}"] .resumo-linha`)?.textContent ?? '', id);
  const gradeCom = (id, texto) => page.waitForFunction(([id, texto]) => document.querySelector(`tr[data-id="${id}"] .resumo-linha`)?.textContent.includes(texto), [id, texto]);
  const bloco = page.locator('#painel-resumo-previa .previa-resumo');
  const etapaBloco = () => page.evaluate(() => document.querySelector('#painel-resumo-previa .previa-resumo-etapa')?.textContent ?? '');
  const aguardarEtapa = etapa => page.waitForFunction(e => document.querySelector('#painel-resumo-previa .previa-resumo-etapa')?.textContent === e, etapa);
  const semPrevia = () => page.waitForFunction(() => !document.querySelector('#painel-resumo-previa .previa-resumo:not([hidden])'));

  await page.goto(base);
  await page.locator('tr[data-id="fx-1"]').waitFor();

  /* ------------------------------------------------------------- cenários */

  await teste('Painel: faixa enquanto pensa; raciocínio sai; texto final escrito ao vivo; Markdown só quando pronto; resumo anterior preservado e copiável', async () => {
    // Resumo anterior, para o painel ter o que preservar.
    estado.texto = 'RESUMO-ANTERIOR em texto simples.';
    const primeiro = await gerar(['fx-1']);
    assert.equal((await terminal(primeiro.id)).estado, 'concluido');
    await page.reload();
    await gradeCom('fx-1', 'RESUMO-ANTERIOR');
    await abrirPainel('fx-1');

    estado.texto = '## RESUMO-FINAL\n\n- **ponto** um\n- ponto dois\n\nTexto final em português: ção, coração e café.';
    segurar('raciocinio'); segurar('texto');
    await gerarNoPainel();
    const id = (await trabalhoDoVideo('fx-1')).id;

    // Pensando: etapa e tempo, faixa com o raciocínio, resumo anterior intacto.
    await page.waitForFunction(() => document.querySelector('#painel-resumo-previa .previa-resumo[data-modo="pensando"] .previa-resumo-faixa')?.textContent.includes('RACIOCINIO-DO-MODELO'));
    assert.equal(await etapaBloco(), 'Pensando…');
    assert.match(await bloco.locator('.previa-resumo-tempo').innerText(), /^há \d+s$/);
    assert.equal(await bloco.locator('.previa-resumo-texto').isVisible(), false, 'raciocínio nunca vira texto de resumo');
    assert.equal(await page.locator('#painel-resumo .resumo-estado').count(), 0, 'a prévia ocupa o lugar do aviso de "em andamento"');
    assert.ok((await textoPainel()).includes('RESUMO-ANTERIOR'), 'o resumo anterior continua na tela');
    assert.equal(await page.locator('#painel-gerar-estilo').isDisabled(), true);
    assert.equal((await textoGrade('fx-1')).includes('RACIOCINIO-DO-MODELO'), false, 'nada de raciocínio na grade');
    assert.equal((await textoGrade('fx-1')).includes('RESUMO-FINAL'), false, 'nada de texto parcial na grade');
    assert.equal((await req(`/api/trabalhos/${id}`)).progresso, null, 'sem progresso estimado');
    await page.screenshot({ path: join(evidencia, '01-painel-pensando.png') });

    // Texto final começou: o raciocínio sai, o resumo é escrito em texto puro.
    liberar('raciocinio');
    await page.waitForFunction(() => (document.querySelector('#painel-resumo-previa .previa-resumo-texto')?.textContent ?? '').length > 0);
    assert.equal(await etapaBloco(), 'Escrevendo o resumo…');
    assert.equal(await bloco.locator('.previa-resumo-faixa').isVisible(), false, 'na chamada final a faixa sai');
    assert.equal(await bloco.locator('.previa-resumo-texto').isVisible(), true);
    const parcial = await bloco.locator('.previa-resumo-texto').textContent();
    assert.ok(parcial.length > 0 && parcial.length < estado.texto.length, `texto parcial (${parcial.length})`);
    assert.equal(await bloco.locator('.previa-resumo-texto h2, .previa-resumo-texto strong, .previa-resumo-texto li').count(), 0, 'texto puro, sem Markdown');
    assert.equal((await page.evaluate(() => document.querySelector('#painel-resumo-previa')?.textContent ?? '')).includes('RACIOCINIO-DO-MODELO'), false, 'o raciocínio saiu da tela');
    assert.ok((await textoPainel()).includes('RESUMO-ANTERIOR'), 'o resumo anterior continua na tela');
    // Copiar copia a versão aberta (a anterior), nunca o texto em andamento.
    await page.locator('#painel-copiar-resumo').click();
    const copiado = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(copiado, /RESUMO-ANTERIOR/);
    assert.ok(!copiado.includes('RESUMO-FINAL'), 'o texto em andamento não é copiado');
    await page.screenshot({ path: join(evidencia, '02-painel-escrevendo.png') });

    // Pronto: a prévia some; o Markdown é renderizado uma única vez.
    soltarTudo();
    // `##` vira h3 no painel (o h1 é o título do vídeo).
    await page.waitForFunction(() => document.querySelector('#painel-resumo .resumo-corpo h3')?.textContent === 'RESUMO-FINAL');
    await semPrevia();
    assert.equal(await page.locator('#painel-resumo .resumo-corpo').count(), 1);
    assert.equal(await page.locator('#painel-resumo .resumo-corpo strong').first().textContent(), 'ponto');
    assert.equal(await page.locator('#painel-resumo .resumo-estado').count(), 0);
    assert.equal((await page.locator('#painel-resumo-previa').textContent()).trim(), '', 'nada sobrou da prévia');
    assert.equal(await page.locator('#painel-copiar-resumo').isDisabled(), false);
    await gradeCom('fx-1', 'RESUMO-FINAL');
    const fim = await terminal(id);
    assert.equal(fim.estado, 'concluido');
    assert.equal(fim.progresso, null, 'resumo concluído não vira 100%');
    await page.screenshot({ path: join(evidencia, '03-painel-pronto.png') });
  });

  await teste('Acompanhamento: faixa, etapa e tempo; sem barra nem porcentagem em nenhum lugar; anúncios só de etapa e de fim', async () => {
    estado.texto = 'RESUMO-DO-CARTAO em texto simples.';
    segurar('raciocinio');
    await gerarNaGrade(['fx-2']);
    const id = (await trabalhoDoVideo('fx-2')).id;
    const item = page.locator(`.acompanhamento-item[data-id="${id}"]`);
    await item.waitFor();
    await page.waitForFunction(id => document.querySelector(`.acompanhamento-item[data-id="${id}"] .acompanhamento-faixa`)?.textContent.includes('RACIOCINIO-DO-MODELO'), id);

    // Cartão: situação com etapa e tempo, faixa com o trecho, nada de barra.
    assert.match(await item.locator('.acompanhamento-situacao').innerText(), /^processando · Pensando… · há \d+s$/);
    assert.equal(await item.locator('.acompanhamento-barra').count(), 0);
    assert.equal(await item.locator('[role="progressbar"]').count(), 0);
    assert.doesNotMatch(await item.innerText(), /%/);
    assert.match(await item.locator('.acompanhamento-faixa').innerText(), /RACIOCINIO-DO-MODELO/);

    // Leitor de tela: a lista não é região viva; o texto oculto anuncia a etapa.
    assert.equal(await page.locator('#acompanhamento-lista').getAttribute('aria-live'), null);
    assert.equal(await page.locator('#acompanhamento-lista').getAttribute('role'), null);
    assert.match(await page.locator('#acompanhamento-anuncio').textContent(), /^Resumo.*: Pensando…$/);
    assert.equal(await page.locator('#acompanhamento-anuncio').getAttribute('role'), 'status');

    // Tabela de Importações: a célula "Progresso" mostra só a situação.
    const celula = await page.evaluate(id => {
      const td = document.querySelector(`#lista-trabalhos tr.trabalho[data-id="${id}"] td[data-coluna="progresso"]`);
      return td ? { texto: td.textContent, barras: td.querySelectorAll('[role="progressbar"], .percentual').length } : null;
    }, id);
    assert.deepEqual(celula, { texto: 'em andamento', barras: 0 });

    // Faixa de atividade da Biblioteca: sem barra para resumo.
    const faixa = await page.evaluate(() => {
      const alvo = document.querySelector('#atividade-biblioteca');
      return { texto: alvo?.textContent ?? '', barras: alvo?.querySelectorAll('[role="progressbar"]').length };
    });
    assert.equal(faixa.barras, 0);
    assert.match(faixa.texto, /gerando resumo/);

    // Grade: nada parcial, nada de raciocínio.
    assert.equal((await textoGrade('fx-2')).includes('RESUMO-DO-CARTAO'), false);
    assert.equal((await textoGrade('fx-2')).includes('RACIOCINIO-DO-MODELO'), false);
    await page.screenshot({ path: join(evidencia, '04-cartao-pensando.png') });

    soltarTudo();
    await page.waitForFunction(id => document.querySelector(`.acompanhamento-item[data-id="${id}"]`)?.dataset.estado === 'concluido', id);
    assert.equal(await item.locator('.acompanhamento-barra').count(), 0, 'concluído sem barra');
    assert.equal(await item.locator('.acompanhamento-faixa').count(), 0, 'a faixa sai quando termina');
    assert.doesNotMatch(await item.innerText(), /%/);
    assert.match(await page.locator('#acompanhamento-anuncio').textContent(), /concluído$/);
    const celulaFim = await page.evaluate(id => {
      const td = document.querySelector(`#lista-trabalhos tr.trabalho[data-id="${id}"] td[data-coluna="progresso"]`);
      return { texto: td?.textContent ?? '', barras: td?.querySelectorAll('[role="progressbar"], .percentual').length ?? -1 };
    }, id);
    assert.deepEqual(celulaFim, { texto: 'Concluído', barras: 0 });
    await gradeCom('fx-2', 'RESUMO-DO-CARTAO');
    assert.equal((await terminal(id)).progresso, null);
  });

  await teste('Partes: a faixa mostra a parte; o resumo da parte nunca aparece como resumo final', async () => {
    const chamadasAntes = estado.chamadas;
    await abrirPainel('fx-3');
    const total = (await req('/api/resumos/estimar', { videoIds: ['fx-3'] })).itens[0].partes;
    assert.ok(total >= 2, `a fonte precisa de pelo menos duas partes (${total})`);
    estado.texto = 'RESUMO-DA-PARTE em texto simples.';
    segurar('texto');
    await gerarNoPainel();

    for (let parte = 1; parte <= total + 1; parte++) {
      const consolidando = parte > total;
      await aguardarEtapa(consolidando ? 'Escrevendo o resumo…' : `Escrevendo a parte… · Parte ${parte} de ${total}`);
      assert.equal(await bloco.locator('.previa-resumo-texto').isVisible(), consolidando, 'texto puro só na consolidação');
      if (!consolidando) assert.match(await bloco.locator('.previa-resumo-faixa').innerText(), /RESUMO-DA-PARTE/, 'a faixa mostra o trecho da parte');
      assert.equal((await textoPainel()).includes('RESUMO-DA-PARTE'), false, 'o resumo da parte não entra no RESUMO');
      assert.equal((await textoGrade('fx-3')).includes('RESUMO-DA-PARTE'), false, 'nem na grade');
      assert.equal((await page.evaluate(() => document.querySelector('#painel-resumo-previa')?.textContent ?? '')).includes('RACIOCINIO-DO-MODELO'), false, 'o raciocínio já saiu');
      if (parte === 1) await page.screenshot({ path: join(evidencia, '05-painel-parte.png') });
      liberar('texto');
    }
    soltarTudo();
    await page.waitForFunction(() => document.querySelector('#painel-resumo .resumo-corpo')?.textContent.includes('RESUMO-DA-PARTE'));
    await semPrevia();
    await gradeCom('fx-3', 'RESUMO-DA-PARTE');
    assert.equal(estado.chamadas - chamadasAntes, total + 1, 'uma chamada por parte e a consolidação');
  });

  await teste('Falha e cancelamento: a prévia é limpa; o resumo anterior fica; nada de raciocínio na tela', async () => {
    await abrirPainel('fx-2');
    assert.ok((await textoPainel()).includes('RESUMO-DO-CARTAO'));

    // (a) HTTP 200 só com raciocínio: falha, sem salvar nada.
    estado.modo = 'so-raciocinio';
    await gerarNoPainel();
    await page.waitForFunction(() => document.querySelector('#painel-resumo .resumo-estado[data-estado="erro"]'));
    await semPrevia();
    assert.match(await page.locator('#painel-resumo .resumo-estado').innerText(), /apenas raciocínio/);
    assert.ok((await textoPainel()).includes('RESUMO-DO-CARTAO'), 'o resumo anterior fica');
    assert.equal((await page.locator('#painel-leitura').innerText()).includes('RACIOCINIO-DO-MODELO'), false, 'o raciocínio não fica na tela');
    assert.equal((await textoGrade('fx-2')).includes('RACIOCINIO-DO-MODELO'), false);
    await page.screenshot({ path: join(evidencia, '06-painel-falha.png') });

    // (b) Cancelar no cartão interrompe a leitura e limpa a prévia.
    estado.modo = 'fluxo';
    estado.texto = 'RESUMO-CANCELADO que não pode ser salvo.';
    segurar('texto');
    await gerarNoPainel();
    const id = (await trabalhoDoVideo('fx-2')).id;
    await page.waitForFunction(() => (document.querySelector('#painel-resumo-previa .previa-resumo-texto')?.textContent ?? '').length > 0);
    await page.locator(`.acompanhamento-item[data-id="${id}"] button`, { hasText: 'Cancelar' }).click();
    await page.waitForFunction(id => document.querySelector(`.acompanhamento-item[data-id="${id}"]`)?.dataset.estado === 'cancelado', id);
    await page.waitForFunction(() => /cancelad/i.test(document.querySelector('#painel-resumo .resumo-estado')?.textContent ?? ''));
    await semPrevia();
    assert.ok((await textoPainel()).includes('RESUMO-DO-CARTAO'), 'o resumo anterior fica');
    assert.equal((await page.locator('#painel-leitura').innerText()).includes('RESUMO-CANCELADO'), false);
    assert.equal((await textoGrade('fx-2')).includes('RESUMO-CANCELADO'), false);
    const cancelado = await terminal(id);
    assert.equal(cancelado.estado, 'cancelado');
    assert.equal((await req('/api/resumos/fx-2')).versoes.filter(v => v.estado === 'pronto').length, 1, 'só o resumo anterior está pronto');
    await page.screenshot({ path: join(evidencia, '07-painel-cancelado.png') });
  });

  await teste('Provedor sem fluxo: situação honesta, nada inventado; o resumo só aparece quando fica pronto', async () => {
    await abrirPainel('fx-1');
    estado.modo = 'json';
    estado.texto = 'RESUMO-SEM-FLUXO em texto simples.';
    segurar('raciocinio');
    await gerarNoPainel();
    // O bloco aparece assim que o trabalho é enfileirado ("Na fila"); a
    // situação honesta de quem não manda fluxo é a etapa "Gerando…".
    await aguardarEtapa('Gerando…');
    assert.match(await bloco.locator('.previa-resumo-tempo').innerText(), /^há \d+s$/);
    assert.equal(await bloco.locator('.previa-resumo-faixa').isVisible(), false, 'sem fluxo, nada é inventado na faixa');
    assert.equal(await bloco.locator('.previa-resumo-texto').isVisible(), false);
    assert.ok((await textoPainel()).includes('RESUMO-FINAL'), 'o resumo anterior continua na tela');
    assert.equal((await textoGrade('fx-1')).includes('RESUMO-SEM-FLUXO'), false);
    soltarTudo();
    await page.waitForFunction(() => document.querySelector('#painel-resumo .resumo-corpo')?.textContent.includes('RESUMO-SEM-FLUXO'));
    await semPrevia();
  });

  await teste('Desempenho: pedaços pequenos não redesenham grade, abas nem transcrição; faixa de altura fixa; atualizações em lote', async () => {
    await abrirPainel('fx-1');
    const anterior = await textoPainel();
    assert.ok(anterior.includes('RESUMO-SEM-FLUXO'), `resumo anterior na tela (${anterior.slice(0, 80)})`);
    // Raciocínio e texto chegam em eventos pequenos, com pausas: a faixa e o
    // texto mudam muitas vezes enquanto o resto da tela não pode ser tocado.
    estado.raciocinio = LENTO;
    estado.texto = LENTO;
    estado.fracoes = 10;
    estado.pausaMs = 8;
    await gerarNoPainel();

    // Contadores de mutação por região, instalados quando a prévia aparece.
    await page.waitForFunction(() => document.querySelector('#painel-resumo-previa .previa-resumo[data-modo="pensando"] .previa-resumo-faixa')?.textContent.length > 0);
    await page.evaluate(() => {
      window.__contagem = { grade: 0, abas: 0, transcricao: 0, resumo: 0, faixa: 0, texto: 0 };
      window.__detalhes = [];
      const descrever = n => n ? `${n.nodeName.toLowerCase()}${n.id ? '#' + n.id : ''}${n.className ? '.' + String(n.className).split(' ').join('.') : ''}:${(n.textContent ?? '').slice(0, 40)}` : '';
      const contar = (chave, alvo) => {
        if (!alvo) return;
        new MutationObserver(lista => {
          window.__contagem[chave] += lista.length;
          for (const m of lista) window.__detalhes.push(`${chave}: ${m.type} em ${descrever(m.target)} +[${[...m.addedNodes].map(descrever).join(', ')}] -[${[...m.removedNodes].map(descrever).join(', ')}]`);
        }).observe(alvo, { childList: true, subtree: true, characterData: true });
      };
      contar('grade', document.querySelector('#corpo-biblioteca'));
      contar('abas', document.querySelector('#painel-resumo-abas'));
      contar('transcricao', document.querySelector('#segmentos-transcricao'));
      contar('resumo', document.querySelector('#painel-resumo'));
      contar('faixa', document.querySelector('#painel-resumo-previa .previa-resumo-faixa > span'));
      contar('texto', document.querySelector('#painel-resumo-previa .previa-resumo-texto'));
    });
    const antes = leiturasPrevia;
    const alturas = [], caudas = [];
    for (let i = 0; i < 8; i++) {
      const agora = await page.evaluate(() => {
        const faixa = document.querySelector('#painel-resumo-previa .previa-resumo-faixa');
        return { altura: faixa?.getBoundingClientRect().height ?? null, cauda: faixa?.textContent.slice(-12) ?? '' };
      });
      alturas.push(agora.altura); caudas.push(agora.cauda);
      await page.waitForTimeout(150);
    }
    assert.ok(alturas.every(a => a !== null && Math.abs(a - alturas[0]) < 0.5), `altura fixa da faixa: ${alturas.join(', ')}`);
    assert.ok(alturas[0] > 20, `duas linhas (${alturas[0]}px)`);
    assert.ok(new Set(caudas).size > 1, `a faixa acompanha o raciocínio (${caudas.join(' | ')})`);

    // Texto final: o bloco cresce; o resto da tela não é tocado.
    await page.waitForFunction(n => (document.querySelector('#painel-resumo-previa .previa-resumo-texto')?.textContent ?? '').length >= n, LENTO.length, { timeout: 30000 });
    const contagem = await page.evaluate(() => ({ ...window.__contagem }));
    const detalhes = await page.evaluate(() => window.__detalhes.filter(d => !/^(faixa|texto):/.test(d)).join('\n'));
    assert.deepEqual([contagem.grade, contagem.abas, contagem.transcricao, contagem.resumo], [0, 0, 0, 0], `grade, abas, transcrição e resumo não são redesenhados por pedaço\n${detalhes}`);
    const leituras = leiturasPrevia - antes;
    assert.ok(leituras >= 3, `a prévia foi lida durante a escrita (${leituras})`);
    assert.ok(contagem.faixa + contagem.texto <= leituras * 6, `atualizações em lote: ${contagem.faixa + contagem.texto} escritas para ${leituras} leituras`);
    assert.equal(await textoPainel(), anterior, 'o resumo anterior continua na tela, intacto');
    await page.screenshot({ path: join(evidencia, '08-desempenho-escrevendo.png') });

    await page.waitForFunction(() => document.querySelector('#painel-resumo .resumo-corpo')?.textContent.includes('FRASE-LONGA-10'));
    await semPrevia();
  });

  assert.deepEqual(erros, [], 'nenhum erro de script na página');
} catch (e) {
  falhas.push('execução');
  console.error(`FAIL execução: ${e.stack}`);
} finally {
  await browser?.close().catch(() => {});
  await app?.encerrar().catch(() => {});
  mock.closeAllConnections?.();
  await new Promise(ok => mock.close(() => ok()));
}

console.log(`\n${total - falhas.length}/${total} cenários PASS${falhas.length ? ` — falhas: ${falhas.join('; ')}` : ''}`);
process.exit(falhas.length ? 1 : 0);
