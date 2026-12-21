/**
 * Resultado de playlist/lote e appearance progressiva — SPEC f6, itens 3 e 4.
 *
 * App real (motor e interface no mesmo processo), dados descartáveis e Chromium
 * real em desktop e tela estreita. Ingestão simulada por `executorYtdlp` dublê
 * (com portões para segurar itens e a descoberta) e provedor de IA controlado:
 * nenhum serviço, modelo ou YouTube real.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { ErroDominio } from '../../src/motor/src/nucleo/erros.ts';

mkdirSync(resolve('testes/.tmp'), { recursive: true });
const pasta = mkdtempSync(resolve('testes/.tmp/resultado-importacao-'));
const evidencia = resolve(process.env.CONTEXTFLOW_EVIDENCIAS ?? pasta);
mkdirSync(evidencia, { recursive: true });
const dormir = (ms) => new Promise(ok => setTimeout(ok, ms));
const url = (id) => `https://www.youtube.com/watch?v=${id}`;

/* ------------------------------------------------------------- dublês ---- */

const VIDEOS = {
  vidA0000001: {}, vidA0000002: {}, vidA0000003: {},
  vidB0000001: {}, videxist001: {}, vidsemleg01: { semLegenda: true }, vidlegfal01: { legendaFalha: true }, vidindisp01: { indisponivel: true },
  vidC0000001: {}, vidCsemleg1: { semLegenda: true },
  vidD0000001: {}, vidD0000002: {}, vidD0000003: {},
  vidE0000001: { semLegenda: true }, vidE0000002: { semLegenda: true },
  vidF0000001: {},
};

/** Portão: `chegou` resolve quando alguém chega; `soltar` libera. */
function criarPortao() {
  let chegou; let soltar;
  const promessa = new Promise(ok => { soltar = ok; });
  return { chegou: new Promise(ok => { chegou = ok; }), soltar, promessa, chegouResolver: () => chegou() };
}

const playlist = [];
let chegadas = 0;
let portaoChegadas = null;   // segura a partir da N-ésima inspeção
let portaoDescoberta = null; // segura a leitura da playlist depois dos 2 primeiros itens
let portaoIA = null;         // segura a resposta do provedor de resumo

const executor = {
  async disponivel() { return { disponivel: true, versao: 'fixture', caminho: 'fixture' }; },
  async inspecionar(entrada) {
    const id = new URL(entrada).searchParams.get('v');
    chegadas++;
    // A ordem de claim entre itens do mesmo milissegundo é aleatória: o teste
    // segura pela chegada, não pelo id.
    if (portaoChegadas && chegadas >= portaoChegadas.aPartirDe) {
      portaoChegadas.portao.chegouResolver();
      await portaoChegadas.portao.promessa;
    }
    const item = VIDEOS[id];
    if (!item || item.indisponivel) throw new ErroDominio('video_indisponivel', 'Este vídeo não está disponível.', 502);
    return { id, titulo: `Vídeo ${id}`, canalId: 'canal-alfa', canalNome: 'Canal Alfa', duracaoSegundos: 120,
      miniaturaUrl: null, publicadoEm: null, legendasManuais: [], legendasAutomaticas: ['pt'] };
  },
  async baixarLegenda(entrada) {
    const id = new URL(entrada).searchParams.get('v');
    const item = VIDEOS[id];
    if (item?.legendaFalha) throw new ErroDominio('limite_youtube', 'O YouTube limitou as solicitações.', 503);
    if (item?.semLegenda) return null;
    return { idioma: 'pt', origem: 'manual', segmentos: [{ inicioMs: 0, fimMs: 4000, texto: `FONTE-RESOLVIDA-${id}. Segunda frase.` }] };
  },
  async descobrirPlaylist(_url, aoItem, sinal) {
    // Emite os dois primeiros itens e só então espera: é o estado "lendo
    // playlist" com itens já encontrados e total ainda desconhecido.
    for (const item of playlist.slice(0, 2)) aoItem(item);
    if (portaoDescoberta) { portaoDescoberta.chegouResolver(); await portaoDescoberta.promessa; }
    for (const item of playlist.slice(2)) {
      if (sinal?.aborted) throw new ErroDominio('trabalho_cancelado', 'Cancelado.', 409);
      aoItem(item);
    }
  },
};
const segurarChegadas = (aPartirDe) => { chegadas = 0; portaoChegadas = { aPartirDe, portao: criarPortao() }; return portaoChegadas.portao; };
const segurarDescoberta = () => { portaoDescoberta = criarPortao(); return portaoDescoberta; };
const soltarTodos = () => { portaoChegadas?.portao.soltar(); portaoChegadas = null; portaoDescoberta?.soltar(); portaoDescoberta = null; portaoIA?.soltar(); portaoIA = null; };

const mock = createServer(async (req, res) => {
  for await (const parte of req) void parte;
  if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"fixture"}]}'); return; }
  if (portaoIA) { portaoIA.chegouResolver(); await portaoIA.promessa; }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ choices: [{ message: { content: 'RESUMO-CONTROLADO.' }, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 8 } }));
});
await new Promise(ok => mock.listen(0, '127.0.0.1', ok));
const baseMock = `http://127.0.0.1:${mock.address().port}`;

/* ----------------------------------------------------------- aplicação ---- */

const app = criarAplicacao(carregarConfig({ ...process.env, CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste' }), {
  executorYtdlp: executor,
  concorrencia: 1,
  httpIA: (entrada, opcoes) => fetch(`${baseMock}${new URL(String(entrada)).pathname}`, opcoes),
});
app.iniciarPersistencia();
await new Promise(ok => app.servidor.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${app.servidor.address().port}`;

const api = async (caminho, corpo, metodo) => {
  const r = await fetch(base + caminho, { method: metodo ?? (corpo === undefined ? 'GET' : 'POST'), headers: { 'content-type': 'application/json' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
  const j = await r.json();
  assert.ok(r.ok, `${caminho}: ${JSON.stringify(j)}`);
  return j.dados;
};
const terminal = async (id) => {
  for (let i = 0; i < 600; i++) {
    const j = await api(`/api/trabalhos/${id}`);
    if (['concluido', 'falhou', 'cancelado'].includes(j.estado)) return j;
    await dormir(50);
  }
  throw new Error('Trabalho não terminou no prazo do teste.');
};
const ate = async (ler, aceitar, ms = 15000) => {
  const fim = Date.now() + ms;
  for (;;) {
    const v = await ler();
    if (aceitar(v)) return v;
    if (Date.now() > fim) throw new Error('Condição não atingida no prazo.');
    await dormir(50);
  }
};
const itensDoPai = (id, consulta = '') => api(`/api/trabalhos/${id}/itens?limite=100${consulta}`);
const criarPlaylist = (list) => {
  playlist.length = 0;
  playlist.push(...list.map((id, posicao) => ({ youtubeId: id, titulo: `Item ${posicao + 1}`, posicao })));
  return api('/api/trabalhos', { tipo: 'importar-playlist', escopo: { url: `https://www.youtube.com/playlist?list=PL${list[0]}`, chaveRequisicao: randomUUID() } });
};

// Biblioteca com 60 vídeos anteriores (canal Alfa, estado pronto), para a
// lista ter rolagem e a entrada de um vídeo novo poder empurrar a leitura.
const bd = app.banco.db;
const inserirVideo = bd.prepare(`INSERT INTO videos(id,youtube_id,titulo,canal_id,canal_nome,duracao_segundos,url,estado,criado_em,atualizado_em)
  VALUES(?,?,?,?,?,?,?,'pronto',?,?)`);
for (let i = 0; i < 60; i++) {
  const n = String(i + 1).padStart(2, '0');
  const criado = new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString();
  inserirVideo.run(`antigo-${n}`, `antigo${n}000`, `Vídeo ${String.fromCharCode(65 + (i % 26))}${n}`, 'canal-alfa', 'Canal Alfa', 60 + i, `https://youtu.be/antigo${n}000`, criado, criado);
}

let browser, page;
const falhas = [], erros = [];
let total = 0;
const teste = async (nome, fn) => {
  total++;
  try { await fn(); console.log(`PASS ${nome}`); }
  catch (e) { falhas.push(nome); console.error(`FAIL ${nome}: ${e.stack}`); await page.screenshot({ path: join(evidencia, `falha-${total}.png`) }).catch(() => {}); }
  finally { soltarTodos(); }
};

try {
  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(p => p && existsSync(p));
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => erros.push(e.message));

  /* ---------------------------------------------------------- utilidades */

  const irPara = async (aba) => { await page.locator(`[data-aba="${aba}"]`).click(); };
  const bibliotecaPronta = (total) => page.waitForFunction(t => {
    const v = document.querySelector('#biblioteca-viewport');
    return v.getAttribute('aria-busy') === 'false' && v.dataset.total === String(t);
  }, total);
  /**
   * Rola a lista até deixar o item `id` logo abaixo do cabeçalho fixo (30 px).
   * Confere depois de dois quadros: a lista é virtualizada e remonta as linhas.
   */
  const rolarPara = async (id) => {
    for (let tentativa = 0; tentativa < 5; tentativa++) {
      const ok = await page.evaluate(async (id) => {
        const vp = document.querySelector('#biblioteca-viewport');
        const tr = document.querySelector(`#corpo-biblioteca tr[data-id="${id}"]`);
        if (!tr) return false;
        const cabecalho = document.querySelector('.tabela-biblioteca thead')?.offsetHeight ?? 38;
        const offset = tr.getBoundingClientRect().top - vp.getBoundingClientRect().top + vp.scrollTop;
        vp.scrollTop = Math.max(0, offset - cabecalho - 30);
        await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
        const alvo = document.querySelector(`#corpo-biblioteca tr[data-id="${id}"]`);
        if (!alvo) return false;
        const topo = vp.getBoundingClientRect().top + cabecalho;
        return Math.abs(alvo.getBoundingClientRect().top - topo - 30) <= 1;
      }, id);
      if (ok) return true;
      await page.waitForTimeout(100);
    }
    return false;
  };
  /** Primeiro item totalmente visível e a distância dele ao topo da área de leitura. */
  const ancora = () => page.evaluate(() => {
    const vp = document.querySelector('#biblioteca-viewport');
    const topo = vp.getBoundingClientRect().top + (document.querySelector('.tabela-biblioteca thead')?.offsetHeight ?? 38);
    for (const tr of document.querySelectorAll('#corpo-biblioteca tr[data-id]')) {
      const r = tr.getBoundingClientRect();
      if (r.top >= topo - 0.5) return { id: tr.dataset.id, deslocamento: Math.round(r.top - topo) };
    }
    return null;
  });
  const dentroDaTela = (seletor) => page.evaluate((seletor) => {
    const r = document.querySelector(seletor).getBoundingClientRect();
    return r.width > 0 && r.left >= -1 && r.right <= window.innerWidth + 1;
  }, seletor);

  /* ------------------------------------------------------------ cenários */

  await teste('descoberta: "Lendo playlist · N itens encontrados", sem percentual, na tabela, na faixa e no cartão', async () => {
    const descoberta = segurarDescoberta();
    const demais = segurarChegadas(2); // o primeiro item passa, os seguintes ficam retidos
    const pai = await criarPlaylist(['vidA0000001', 'vidA0000002', 'vidA0000003']);
    await descoberta.chegou;
    await page.goto(base + '/#importacoes');
    const linha = page.locator(`tr.trabalho[data-id="${pai.id}"]`);
    await linha.waitFor();
    await page.waitForFunction(id => /Lendo playlist · 2 itens encontrados/.test(document.querySelector(`tr.trabalho[data-id="${id}"] .trabalho-meta`)?.textContent ?? ''), pai.id);
    assert.equal(await linha.locator('td[data-coluna="progresso"] .percentual').count(), 0, 'sem percentual enquanto lê a playlist');
    assert.equal(await linha.locator('.trilho-progresso[data-indeterminado="true"]').count(), 1);
    await page.screenshot({ path: join(evidencia, '01-descoberta-importacoes.png') });

    // Na Biblioteca: a faixa de atividade e o cartão também não inventam percentual.
    await irPara('biblioteca');
    const faixa = page.locator('#atividade-biblioteca');
    await faixa.waitFor();
    await page.waitForFunction(() => /lendo playlist · 2 itens encontrados/i.test(document.querySelector('#atividade-biblioteca')?.textContent ?? ''));
    const barra = faixa.locator('.faixa-atividade-barra');
    assert.equal(await barra.getAttribute('data-indeterminada'), 'sim');
    assert.equal(await barra.getAttribute('aria-valuenow'), null);
    const cartao = page.locator(`.acompanhamento-item[data-id="${pai.id}"] .acompanhamento-situacao`);
    await cartao.waitFor();
    await page.waitForFunction(id => /2 itens encontrados/.test(document.querySelector(`.acompanhamento-item[data-id="${id}"] .acompanhamento-situacao`)?.textContent ?? ''), pai.id);
    assert.doesNotMatch(await cartao.textContent(), /%/);
    assert.equal(await page.locator(`.acompanhamento-item[data-id="${pai.id}"] .acompanhamento-barra`).getAttribute('data-indeterminada'), 'sim');
    await page.screenshot({ path: join(evidencia, '02-descoberta-biblioteca.png') });

    // Tela estreita (na Biblioteca, com o cartão visível): nada estoura a largura.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    assert.ok(await dentroDaTela('#cartao-acompanhamento'), 'cartão dentro da tela');
    assert.ok(await page.locator('#acompanhamento-lista').evaluate(e => e.scrollWidth <= e.clientWidth + 1), 'cartão sem rolagem horizontal');
    await page.screenshot({ path: join(evidencia, '03-descoberta-estreita.png') });
    await page.setViewportSize({ width: 1440, height: 1000 });

    // Descoberta concluída: total conhecido e progresso real (terminados ÷ total).
    descoberta.soltar();
    await ate(() => api(`/api/trabalhos/${pai.id}`), j => j.descoberto && j.contadores.total === 3 && j.contadores.adicionados === 1);
    await page.waitForFunction(() => {
      const b = document.querySelector('#atividade-biblioteca .faixa-atividade-barra');
      return b && b.getAttribute('aria-valuenow') === '33';
    });
    // SPEC f8, fatia 1: a faixa mostra os números do lote ("N de M adicionados").
    assert.match(await faixa.textContent(), /processando itens · 1 de 3 adicionados/i);
    await page.waitForFunction(id => /33%/.test(document.querySelector(`.acompanhamento-item[data-id="${id}"] .acompanhamento-situacao`)?.textContent ?? ''), pai.id);
    await irPara('importacoes');
    await page.waitForFunction(id => /1\/3 itens/.test(document.querySelector(`tr.trabalho[data-id="${id}"] .trabalho-meta`)?.textContent ?? ''), pai.id);
    assert.equal(await linha.locator('td[data-coluna="progresso"] .percentual').textContent(), '33%');

    demais.soltar();
    const fim = await terminal(pai.id);
    assert.equal(fim.estado, 'concluido');
    assert.equal(fim.progresso, 1);
  });

  await teste('classificação pelo resultado real: contadores coerentes, motivos, filtro por resultado e recuperação', async () => {
    // Vídeo que já existia antes desta playlist.
    const avulso = await terminal((await api('/api/trabalhos', { tipo: 'importar-video', escopo: { url: url('videxist001'), chaveRequisicao: randomUUID() } })).id);
    assert.equal(avulso.classificacao, 'adicionado');
    const pai = await criarPlaylist(['vidB0000001', 'videxist001', 'vidsemleg01', 'vidlegfal01', 'vidindisp01']);
    const fim = await terminal(pai.id);
    // Uma falha real entre os itens: o pai falha. Legenda ausente/falha não conta.
    assert.equal(fim.estado, 'falhou');
    assert.equal(fim.erroCodigo, 'itens_falharam');
    assert.deepEqual(fim.contadores, {
      total: 5, naFila: 0, executando: 0, adicionados: 1, jaExistentes: 1, atualizados: 0,
      semLegenda: 2, falhos: 1, cancelados: 0, concluidos: 4,
    });

    await irPara('importacoes');
    const linha = page.locator(`tr.trabalho[data-id="${pai.id}"]`);
    await linha.waitFor();
    await page.waitForFunction(id => /5\/5 itens · 1 adicionado · 1 já existia · 1 falha · 2 sem legenda/.test(document.querySelector(`tr.trabalho[data-id="${id}"] .trabalho-meta`)?.textContent ?? ''), pai.id);
    // Trabalho sem fase de descoberta (vídeo avulso) não é tratado como leitura de playlist.
    const linhaAvulso = page.locator(`tr.trabalho[data-id="${avulso.id}"]`);
    await linhaAvulso.waitFor();
    assert.doesNotMatch(await linhaAvulso.locator('.trabalho-meta').textContent(), /Lendo playlist|itens encontrados/);
    assert.equal(await linhaAvulso.locator('.trilho-progresso[data-indeterminado="true"]').count(), 0);
    assert.equal(await linha.locator('.selo').first().textContent(), 'Parcial');
    await linha.locator('[data-acao="itens"]').click();
    const painel = page.locator(`#itens-trabalho-${pai.id}`);
    await painel.locator('.item-filho').nth(4).waitFor();
    assert.equal(await painel.locator('.contagem-itens-total').textContent(), '4 de 5 na Biblioteca');
    assert.equal(await painel.locator('.contagem-itens-trabalho [data-resultado="adicionado"]').textContent(), '1 adicionado');
    assert.equal(await painel.locator('.contagem-itens-trabalho [data-resultado="ja-existente"]').textContent(), '1 já existia');
    assert.equal(await painel.locator('.contagem-itens-trabalho [data-resultado="sem-legenda"]').textContent(), '2 sem legenda');
    assert.equal(await painel.locator('.contagem-itens-trabalho [data-resultado="falhou"]').textContent(), '1 falha');
    assert.equal(await painel.locator('.contagem-itens-trabalho [data-resultado="atualizado"]').count(), 0, 'categoria vazia não vira selo');

    const itens = (await itensDoPai(pai.id)).itens;
    const porYoutube = (id) => itens.find(i => i.resultado?.video?.youtubeId === id);
    const item = (id) => painel.locator(`.item-filho[data-id="${porYoutube(id).id}"]`);
    assert.equal(await item('vidB0000001').locator('.selo').textContent(), 'Adicionado');
    assert.equal(await item('videxist001').locator('.selo').textContent(), 'Já estava na Biblioteca');
    assert.equal(await item('vidsemleg01').locator('.selo').textContent(), 'Sem legenda');
    assert.equal(await item('vidlegfal01').locator('.selo').textContent(), 'Sem legenda');
    // Motivo de cada sem-legenda; falha real traz o erro.
    assert.match(await item('vidsemleg01').locator('.trabalho-meta').textContent(), /não tem legenda/);
    assert.match(await item('vidlegfal01').locator('.trabalho-meta').textContent(), /limitou/);
    const indisponivel = itens.find(i => i.titulo === 'Item 5');
    assert.equal(await painel.locator(`.item-filho[data-id="${indisponivel.id}"] .selo`).textContent(), 'Falhou');
    assert.match(await painel.locator(`.item-filho[data-id="${indisponivel.id}"] .trabalho-meta`).textContent(), /não está disponível/);
    // Recuperação só onde há o que recuperar; "Abrir na Biblioteca" só com vídeo.
    assert.equal(await item('vidsemleg01').locator('[data-acao="repetir"]').count(), 1);
    assert.equal(await item('vidlegfal01').locator('[data-acao="repetir"]').count(), 1);
    assert.equal(await painel.locator(`.item-filho[data-id="${indisponivel.id}"] [data-acao="repetir"]`).count(), 1);
    assert.equal(await item('videxist001').locator('[data-acao="repetir"]').count(), 0, 'vídeo já existente não é falha');
    assert.equal(await item('vidB0000001').locator('[data-acao="repetir"]').count(), 0);
    assert.equal(await painel.locator(`.item-filho[data-id="${indisponivel.id}"] [data-acao="biblioteca"]`).count(), 0);
    // SPEC f8, fatia 3: sem vídeo na Biblioteca, o item diz "Sem vídeo" (nunca "null").
    assert.equal(await painel.locator(`.item-filho[data-id="${indisponivel.id}"] .item-filho-sem-video`).textContent(), 'Sem vídeo');
    assert.doesNotMatch(await painel.innerText(), /\bnull\b/);
    assert.equal(await item('vidlegfal01').locator('[data-acao="biblioteca"]').count(), 1, 'vídeo gravado sem legenda está na Biblioteca');
    await page.screenshot({ path: join(evidencia, '04-resultado-por-categoria.png') });

    // Filtro por resultado: pelo selo do resumo e pelo seletor.
    const seloSemLegenda = painel.locator('.contagem-itens-trabalho [data-resultado="sem-legenda"]');
    await seloSemLegenda.click();
    await page.waitForFunction(id => document.querySelectorAll(`#itens-trabalho-${id} .item-filho`).length === 2, pai.id);
    assert.equal(await seloSemLegenda.getAttribute('aria-pressed'), 'true');
    assert.equal(await painel.getByRole('combobox', { name: 'Filtrar itens por resultado' }).inputValue(), 'sem-legenda');
    await seloSemLegenda.click();
    await page.waitForFunction(id => document.querySelectorAll(`#itens-trabalho-${id} .item-filho`).length === 5, pai.id);
    await painel.getByRole('combobox', { name: 'Filtrar itens por resultado' }).selectOption('falhou');
    await page.waitForFunction(id => document.querySelectorAll(`#itens-trabalho-${id} .item-filho`).length === 1, pai.id);
    await painel.getByRole('combobox', { name: 'Filtrar itens por resultado' }).selectOption('');
    await page.waitForFunction(id => document.querySelectorAll(`#itens-trabalho-${id} .item-filho`).length === 5, pai.id);

    // Tela estreita: o detalhe cabe na área visível da tabela.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.caixa-tabela-trabalhos').evaluate(caixa => { caixa.scrollLeft = caixa.scrollWidth; });
    await page.waitForTimeout(200);
    const cabe = await painel.evaluate(p => {
      const caixa = p.closest('.caixa-tabela-trabalhos');
      const c = caixa.getBoundingClientRect();
      const r = p.getBoundingClientRect();
      return r.left >= c.left - 2 && r.right <= c.left + caixa.clientWidth + 2 && p.scrollWidth <= p.clientWidth + 1;
    });
    assert.ok(cabe, 'painel de itens dentro da área visível em tela estreita');
    await page.screenshot({ path: join(evidencia, '05-itens-estreita.png') });
    await page.setViewportSize({ width: 1440, height: 1000 });

    // Recuperação: a legenda voltou; repetir o item sem-legenda reabre o pai.
    VIDEOS.vidlegfal01 = {};
    await item('vidlegfal01').locator('[data-acao="repetir"]').click();
    await ate(() => api(`/api/trabalhos/${pai.id}`), j => ['concluido', 'falhou', 'cancelado'].includes(j.estado) && j.contadores.atualizados === 1);
    const idLegFalha = porYoutube('vidlegfal01').id;
    await page.waitForFunction(([paiId, itemId]) => document.querySelector(`#itens-trabalho-${paiId} .item-filho[data-id="${itemId}"] .selo`)?.textContent === 'Atualizado', [pai.id, idLegFalha]);
    assert.equal(await painel.locator('.contagem-itens-trabalho [data-resultado="sem-legenda"]').textContent(), '1 sem legenda');
    assert.equal(await painel.locator('.contagem-itens-trabalho [data-resultado="atualizado"]').textContent(), '1 atualizado');
    assert.equal(await item('vidlegfal01').locator('[data-acao="repetir"]').count(), 0, 'atualizado não oferece recuperação');
  });

  await teste('vídeo sem transcrição aparece com estado parcial e motivo compreensível', async () => {
    const totalAtual = (await api('/api/biblioteca?limite=1')).total;
    await irPara('biblioteca');
    await bibliotecaPronta(totalAtual);
    const videos = (await api('/api/biblioteca?limite=100')).itens;
    const semLegenda = videos.find(v => v.youtubeId === 'vidsemleg01');
    const recuperado = videos.find(v => v.youtubeId === 'vidlegfal01');
    const linha = page.locator(`#corpo-biblioteca tr[data-id="${semLegenda.id}"]`);
    await linha.waitFor();
    assert.equal(await linha.locator('td[data-coluna="estado"] .selo').textContent(), 'Parcial');
    assert.match(await linha.locator('.video-motivo').textContent(), /Sem transcrição — Este vídeo não tem legenda/);
    // O item recuperado no cenário anterior voltou a "Pronto" e não mostra motivo.
    const linhaRecuperada = page.locator(`#corpo-biblioteca tr[data-id="${recuperado.id}"]`);
    await linhaRecuperada.waitFor();
    assert.equal(await linhaRecuperada.locator('td[data-coluna="estado"] .selo').textContent(), 'Pronto');
    assert.equal(await linhaRecuperada.locator('.video-motivo').count(), 0);
    await page.screenshot({ path: join(evidencia, '06-parcial-com-motivo.png') });
  });

  await teste('resumo automático tem resultado próprio e não transforma importação bem-sucedida em falha', async () => {
    await api('/api/resumos/configuracao', { provedor: 'compativel', modelo: 'fixture', baseUrl: baseMock,
      prompt: 'COMANDO {transcricao}', versaoPrompt: 'v1', contexto: 2048, maxSaida: 128, concorrencia: 1, timeoutSegundos: 5 });
    portaoIA = criarPortao();
    const lote = await api('/api/ingestao/lote', { texto: `${url('vidC0000001')}\n${url('vidCsemleg1')}`, chaveRequisicao: randomUUID(), resumirAoImportar: true, estilo: 'executive' });
    const fim = await terminal(lote.id);
    assert.equal(fim.estado, 'concluido');
    const itens = (await itensDoPai(lote.id)).itens;
    const comLegenda = itens.find(i => i.resultado?.video?.youtubeId === 'vidC0000001');
    const semLegenda = itens.find(i => i.resultado?.video?.youtubeId === 'vidCsemleg1');
    assert.equal(semLegenda.classificacao, 'sem-legenda');
    assert.equal(semLegenda.resumoAutomatico.estado, 'nao-gerado');

    await irPara('importacoes');
    const linha = page.locator(`tr.trabalho[data-id="${lote.id}"]`);
    await linha.waitFor();
    assert.equal(await linha.locator('.selo').first().textContent(), 'Concluído', 'a importação não falhou');
    await linha.locator('[data-acao="itens"]').click();
    const painel = page.locator(`#itens-trabalho-${lote.id}`);
    await painel.locator(`.item-filho[data-id="${semLegenda.id}"]`).waitFor();
    assert.match(await painel.locator(`.item-filho[data-id="${semLegenda.id}"] .resumo-automatico`).textContent(), /Resumo não gerado: vídeo sem transcrição/);
    // Com transcrição: o resumo é um trabalho próprio, em execução enquanto o provedor não responde.
    await page.waitForFunction(([paiId, itemId]) => document.querySelector(`#itens-trabalho-${paiId} .item-filho[data-id="${itemId}"] .resumo-automatico`)?.dataset.estado === 'executando', [lote.id, comLegenda.id]);
    assert.equal((await api(`/api/trabalhos/${comLegenda.resumoAutomatico.trabalhoId}`)).estado, 'executando');
    portaoIA.soltar();
    await terminal(comLegenda.resumoAutomatico.trabalhoId);
    await page.waitForFunction(([paiId, itemId]) => document.querySelector(`#itens-trabalho-${paiId} .item-filho[data-id="${itemId}"] .resumo-automatico`)?.dataset.estado === 'pronto', [lote.id, comLegenda.id]);
    assert.equal(await painel.locator(`.item-filho[data-id="${comLegenda.id}"] .resumo-automatico`).textContent(), 'Resumo automático pronto.');
    // O trabalho de resumo também não tem fase de descoberta.
    const linhaResumo = page.locator(`tr.trabalho[data-id="${comLegenda.resumoAutomatico.trabalhoId}"]`);
    await linhaResumo.waitFor();
    assert.doesNotMatch(await linhaResumo.locator('.trabalho-meta').textContent(), /Lendo playlist|itens encontrados/);
    assert.equal(await painel.locator(`.item-filho[data-id="${comLegenda.id}"] .selo`).textContent(), 'Adicionado');
    await page.screenshot({ path: join(evidencia, '07-resumo-automatico.png') });
  });

  await teste('appearance progressiva: o vídeo entra enquanto os demais processam; filtro, ordenação, seleção e posição são preservados', async () => {
    const totalAntes = (await api('/api/biblioteca?limite=1')).total;
    await irPara('biblioteca');
    if (await page.locator('#acompanhamento-fechar').isVisible()) await page.locator('#acompanhamento-fechar').click();
    await bibliotecaPronta(totalAntes);
    // Filtro de canal e ordenação por título (o vídeo novo cai no meio da lista).
    await page.locator('#abrir-filtros').click();
    await page.locator('#filtro-canal option[value="canal-alfa"]').waitFor({ state: 'attached' });
    await page.locator('#filtro-canal').selectOption('canal-alfa');
    await page.locator('#abrir-filtros').click();
    await bibliotecaPronta(totalAntes);
    await page.locator('th[data-ordenacao="titulo"] button').click();
    await page.waitForFunction(() => document.querySelector('th[data-ordenacao="titulo"]').getAttribute('aria-sort') === 'ascending');
    await bibliotecaPronta(totalAntes);
    // Rola até o fim para as linhas do fim da lista estarem montadas.
    await page.evaluate(() => { const v = document.querySelector('#biblioteca-viewport'); v.scrollTop = v.scrollHeight; });
    await page.locator('#corpo-biblioteca tr[data-id="antigo-52"]').waitFor();
    await page.waitForTimeout(200);
    // Dois itens marcados — a barra de ações da seleção aparece aqui.
    await page.locator('#corpo-biblioteca tr[data-id="antigo-50"] input[type="checkbox"]').check();
    await page.locator('#corpo-biblioteca tr[data-id="antigo-25"] input[type="checkbox"]').check();
    assert.match(await page.locator('#contador-selecao').textContent(), /^2 selecionados/);
    // Posição de leitura: "Vídeo X24" como primeiro item visível.
    assert.ok(await rolarPara('antigo-24'), 'rolagem até o item de referência');
    const antes = await ancora();
    assert.equal(antes.id, 'antigo-24');
    await page.screenshot({ path: join(evidencia, '08-antes-da-entrada.png') });

    // Lote pela própria janela "Adicionar link": três vídeos, o primeiro termina
    // e os outros dois continuam retidos.
    const retidos = segurarChegadas(2);
    await page.locator('#abrir-adicionar-link').click();
    await page.locator('#dialogo-adicionar').waitFor({ state: 'visible' });
    if (!(await page.locator('#urls-lote-biblioteca').isVisible())) await page.locator('#painel-lote-biblioteca summary').click();
    await page.locator('#urls-lote-biblioteca').fill([url('vidD0000001'), url('vidD0000002'), url('vidD0000003')].join('\n'));
    await page.locator('#formulario-lote-biblioteca button').click();
    await page.locator('#dialogo-adicionar').waitFor({ state: 'hidden' });
    const doLote = (t) => t.tipo === 'importar-lote' && t.contadores?.total === 3;
    const pagina = await ate(() => api('/api/trabalhos?raizes=1&limite=5'), p => p.itens.some(doLote));
    const lote = pagina.itens.find(doLote);
    const primeiro = await ate(async () => (await itensDoPai(lote.id)).itens.find(i => i.videoIdBiblioteca), Boolean);
    // Entre o fim de um item e o começo do seguinte os contadores do pai ainda
    // não mostram o segundo item em andamento; o que interessa é esse instante.
    // O pai é um trabalho da fila como outro qualquer: pode estar "na-fila"
    // enquanto um item executa, e o que não pode é ter encerrado.
    const emAndamento = (j) => j.contadores.adicionados === 1 && j.contadores.executando === 1 && j.contadores.naFila === 1;
    const meio = await ate(() => api(`/api/trabalhos/${lote.id}`), emAndamento);
    assert.ok(['na-fila', 'executando'].includes(meio.estado), `o lote continua ativo: ${meio.estado}`);
    // O cartão de acompanhamento é apresentação e não deve cobrir a leitura.
    if (await page.locator('#acompanhamento-fechar').isVisible()) await page.locator('#acompanhamento-fechar').click();

    // A lista recarrega sozinha, ancorada no primeiro item visível.
    await bibliotecaPronta(totalAntes + 1);
    const depois = await ancora();
    assert.equal(depois.id, antes.id, 'o primeiro item visível é o mesmo');
    assert.ok(Math.abs(depois.deslocamento - antes.deslocamento) <= 2, `posição preservada: ${JSON.stringify([antes, depois])}`);
    assert.match(await page.locator('#contador-selecao').textContent(), new RegExp(`^2 selecionados · ${totalAntes + 1} resultados`));
    assert.equal(await page.locator('#corpo-biblioteca tr[data-id="antigo-50"].selecionada').count(), 1);
    assert.equal(await page.locator('#corpo-biblioteca tr[data-id="antigo-25"].selecionada').count(), 1);
    assert.equal(await page.locator('#filtro-canal').inputValue(), 'canal-alfa');
    assert.equal(await page.locator('th[data-ordenacao="titulo"]').getAttribute('aria-sort'), 'ascending');
    assert.equal(await page.locator('#corpo-biblioteca tr[data-id="antigo-24"] td[data-coluna="estado"] .selo').textContent(), 'Pronto');
    await page.screenshot({ path: join(evidencia, '09-depois-da-entrada.png') });

    // O vídeo novo está na lista (no meio, pela ordenação), sem duplicata.
    const videos = (await api('/api/biblioteca?limite=100&canalId=canal-alfa')).itens;
    assert.equal(videos.filter(v => v.id === primeiro.videoIdBiblioteca).length, 1);
    assert.equal(videos.find(v => v.id === primeiro.videoIdBiblioteca).youtubeId, primeiro.resultado.video.youtubeId);

    retidos.soltar();
    const fim = await terminal(lote.id);
    assert.equal(fim.estado, 'concluido');
    await bibliotecaPronta(totalAntes + 3);
    assert.equal((await ancora()).id, 'antigo-24');
    assert.match(await page.locator('#contador-selecao').textContent(), new RegExp(`^2 selecionados · ${totalAntes + 3} resultados`));
  });

  await teste('filtro que esconde o vídeo novo: aviso e "Abrir na Biblioteca" sem limpar filtros (desktop e tela estreita)', async () => {
    await page.locator('#abrir-filtros').click();
    await page.locator('#filtro-estado').selectOption('pronto');
    await page.locator('#abrir-filtros').click();
    const totalFiltrado = (await api('/api/biblioteca?limite=1&estado=pronto&canalId=canal-alfa')).total;
    await bibliotecaPronta(totalFiltrado);
    const importar = async (id) => {
      await page.locator('#abrir-adicionar-link').click();
      await page.locator('#adicionar-url').fill(url(id));
      await page.locator('#confirmar-adicionar').click();
      await page.locator('#dialogo-adicionar').waitFor({ state: 'hidden' });
    };
    const conferir = async (id, captura) => {
      const aviso = page.locator('#aviso-entrada-biblioteca');
      await aviso.waitFor();
      await page.waitForFunction(() => /entrou na Biblioteca, mas o filtro atual não o mostra/.test(document.querySelector('#aviso-entrada-texto')?.textContent ?? ''));
      assert.equal(await aviso.locator('#abrir-entrada-biblioteca').textContent(), 'Abrir na Biblioteca');
      assert.ok(await dentroDaTela('#aviso-entrada-biblioteca'), 'aviso dentro da tela');
      // Sem limpar nada: filtro, ordenação e lista continuam como estavam.
      assert.equal(await page.locator('#filtro-estado').inputValue(), 'pronto');
      assert.equal(await page.locator('#filtro-canal').inputValue(), 'canal-alfa');
      assert.equal(await page.locator('th[data-ordenacao="titulo"]').getAttribute('aria-sort'), 'ascending');
      assert.equal(await page.locator('#biblioteca-viewport').getAttribute('data-total'), String(totalFiltrado));
      assert.equal(await page.locator('#corpo-biblioteca tr.linha-provisoria').count(), 0);
      assert.doesNotMatch(await page.locator('#acompanhamento-lista').textContent(), /itens encontrados/, 'vídeo avulso no cartão não é leitura de playlist');
      await page.screenshot({ path: join(evidencia, captura) });
      // O cartão de acompanhamento fica no canto e pode cobrir o painel em tela
      // estreita: é apresentação, então sai antes da ação.
      if (await page.locator('#acompanhamento-fechar').isVisible()) await page.locator('#acompanhamento-fechar').click();
      await page.locator('#abrir-entrada-biblioteca').click();
      await page.locator('#painel-leitura').waitFor({ state: 'visible' });
      await page.waitForFunction(t => document.querySelector('#painel-titulo').textContent.trim() === t, `Vídeo ${id}`);
      assert.equal(await page.locator('#filtro-estado').inputValue(), 'pronto', 'abrir não limpa o filtro');
      assert.equal(await page.locator('#biblioteca-viewport').getAttribute('data-total'), String(totalFiltrado));
      assert.ok(await aviso.isHidden(), 'o aviso sai depois da ação');
      await page.locator('#fechar-painel').click();
      await page.locator('#painel-leitura').waitFor({ state: 'hidden' });
    };
    await importar('vidE0000001');
    await conferir('vidE0000001', '10-aviso-desktop.png');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    await importar('vidE0000002');
    await conferir('vidE0000002', '11-aviso-estreita.png');
    await page.setViewportSize({ width: 1440, height: 1000 });
  });

  await teste('importação que conclui antes do primeiro ciclo da fila ainda mostra o resultado', async () => {
    await irPara('importacoes');
    // O primeiro ciclo depois do envio demora: quando a leitura chega, o
    // trabalho já terminou (o dublê é instantâneo). A conclusão ainda precisa
    // ser reconciliada, ou o resultado ficaria em "Adicionado à fila".
    const doCiclo = (url) => url.pathname === '/api/trabalhos' && url.search.includes('raizes=1');
    let submetido = false;
    let ciclos = 0;
    await page.route(doCiclo, async rota => {
      if (!submetido || ++ciclos > 1) { await rota.continue(); return; }
      const resposta = await rota.fetch();
      await new Promise(ok => setTimeout(ok, 2500));
      await rota.fulfill({ response: resposta });
    });
    submetido = true;
    await page.locator('#url-video').fill(url('vidF0000001'));
    await page.locator('#botao-importar').click();
    await page.waitForFunction(() => document.querySelector('#resultado-validacao').dataset.tipo === 'ok', null, { timeout: 10000 });
    assert.match(await page.locator('#resultado-validacao').textContent(), /Importado — Vídeo vidF0000001 · 1 trechos · legenda manual/);
    await page.unroute(doCiclo);
  });

  await teste('Nenhuma exceção JavaScript na página', async () => {
    assert.deepEqual(erros, []);
  });

  if (falhas.length) console.error(`\n${falhas.length} falha(s): ${falhas.join(' | ')}`);
  console.log(`\n${total - falhas.length}/${total} cenários de resultado e appearance progressiva aprovados. Ingestão simulada; provedor HTTP controlado; não é serviço/modelo real.`);
  console.log(`evidências: ${evidencia}`);
  process.exitCode = falhas.length ? 1 : 0;
} catch (e) {
  console.error('Falha na preparação do teste:', e);
  process.exitCode = 1;
} finally {
  soltarTodos();
  await browser?.close().catch(() => {});
  await app.encerrar().catch(() => {});
  mock.closeAllConnections();
  await new Promise(ok => mock.close(() => ok()));
}
