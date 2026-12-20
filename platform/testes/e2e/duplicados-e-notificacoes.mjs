/**
 * Vídeo que já existe e notificações separadas — SPEC f8, fatia 3.
 *
 * App real (motor e interface no mesmo processo), dados descartáveis e Chromium
 * real. Ingestão simulada por `executorYtdlp` dublê e provedor de IA
 * controlado: nenhum serviço, modelo ou YouTube real.
 *
 * Cobre os critérios de aceite 1 a 13 da SPEC: aviso antes de enfileirar,
 * aviso ao terminar com ação para abrir o vídeo, notificação e linha de
 * Importações dizendo "Já estava na Biblioteca", contadores de playlist/lote,
 * "Sem vídeo" no lugar de "null" e os filtros por grupo das notificações.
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
import { RepositorioNotificacoes } from '../../src/motor/src/modulos/notificacoes/repositorio.ts';

mkdirSync(resolve('testes/.tmp'), { recursive: true });
const pasta = mkdtempSync(resolve('testes/.tmp/duplicados-'));
const evidencia = resolve(process.env.CONTEXTFLOW_EVIDENCIAS ?? pasta);
mkdirSync(evidencia, { recursive: true });
const dormir = (ms) => new Promise(ok => setTimeout(ok, ms));
const url = (id) => `https://www.youtube.com/watch?v=${id}`;

/* ------------------------------------------------------------- dublês ---- */

const VIDEOS = {
  vidD0000001: {}, vidD0000002: {}, vidD0000003: {}, vidD0000004: {}, vidD0000005: {},
  vidDsemtr01: {},
  vidDindisp01: { indisponivel: true },
};
const playlist = [];

const executor = {
  async disponivel() { return { disponivel: true, versao: 'fixture', caminho: 'fixture' }; },
  async inspecionar(entrada) {
    const id = new URL(entrada).searchParams.get('v');
    const item = VIDEOS[id];
    if (!item || item.indisponivel) throw new ErroDominio('video_indisponivel', 'Este vídeo não está disponível.', 502);
    return { id, titulo: `Vídeo ${id}`, canalId: 'canal-alfa', canalNome: 'Canal Alfa', duracaoSegundos: 120,
      miniaturaUrl: null, publicadoEm: null, legendasManuais: [], legendasAutomaticas: ['pt'] };
  },
  async baixarLegenda(entrada) {
    const id = new URL(entrada).searchParams.get('v');
    return { idioma: 'pt', origem: 'manual', segmentos: [{ inicioMs: 0, fimMs: 4000, texto: `FONTE-RESOLVIDA-${id}. Segunda frase.` }] };
  },
  async descobrirPlaylist(_url, aoItem, sinal) {
    for (const item of playlist) {
      if (sinal?.aborted) throw new ErroDominio('trabalho_cancelado', 'Cancelado.', 409);
      aoItem(item);
    }
  },
};

const mock = createServer(async (req, res) => {
  for await (const parte of req) void parte;
  res.writeHead(200, { 'content-type': 'application/json' });
  if (req.method === 'GET') { res.end('{"models":[{"name":"fixture"}]}'); return; }
  res.end(JSON.stringify({ message: { content: 'RESUMO-CONTROLADO.' }, done: true, done_reason: 'stop', prompt_eval_count: 12, eval_count: 8 }));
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
/** Importa um vídeo avulso pelo motor e devolve o trabalho terminado. */
const importar = async (id) => terminal((await api('/api/trabalhos', { tipo: 'importar-video', escopo: { url: url(id), chaveRequisicao: randomUUID() } })).id);
const notificacoes = () => api('/api/notificacoes?limite=100');
const raizes = async () => (await api('/api/trabalhos?raizes=1&limite=100')).itens.length;

let browser, page;
const falhas = [], erros = [];
let total = 0;
const teste = async (nome, fn) => {
  total++;
  try { await fn(); console.log(`PASS ${nome}`); }
  catch (e) { falhas.push(nome); console.error(`FAIL ${nome}: ${e.stack}`); await page.screenshot({ path: join(evidencia, `duplicados-falha-${total}.png`) }).catch(() => {}); }
  finally {
    // Um cenário que falha não pode derrubar os seguintes: o painel de leitura
    // é modal e bloquearia os cliques; a janela Adicionar link também.
    for (const seletor of ['#painel-leitura', '#dialogo-adicionar']) {
      await page.locator(seletor).isVisible()
        .then(async (visivel) => {
          if (!visivel) return;
          await page.locator(seletor === '#painel-leitura' ? '#fechar-painel' : '#cancelar-adicionar').click();
          await page.waitForFunction(s => document.querySelector(s).hidden, seletor);
        })
        .catch(() => {});
    }
  }
};

try {
  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(p => p && existsSync(p));
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => erros.push(e.message));

  /* ---------------------------------------------------------- utilidades */

  const irPara = (aba) => page.locator(`[data-aba="${aba}"]`).click();
  const irParaBiblioteca = async () => {
    await irPara('biblioteca');
    await page.waitForFunction(() => document.querySelector('#biblioteca-viewport')?.getAttribute('aria-busy') === 'false');
  };
  const abrirDialogo = async () => {
    await page.locator('#abrir-adicionar-link').click();
    await page.locator('#dialogo-adicionar').waitFor({ state: 'visible' });
  };
  const estadoDoDialogo = () => page.evaluate(() => {
    const resultado = document.querySelector('#adicionar-resultado');
    const botao = document.querySelector('#confirmar-adicionar');
    return {
      resultado: resultado.textContent,
      tipo: resultado.dataset.tipo ?? null,
      rotulo: botao.textContent.trim(),
      estado: botao.dataset.estado ?? null,
      desabilitado: botao.disabled,
    };
  });
  /** Clica em "Adicionar" e devolve o id do trabalho enfileirado. */
  const confirmarDialogo = async () => {
    const aceito = page.waitForResponse(r => r.url().endsWith('/api/trabalhos') && r.request().method() === 'POST');
    await page.locator('#confirmar-adicionar').click();
    return (await (await aceito).json()).dados.id;
  };
  const contadorDoSino = () => page.evaluate(() => {
    const c = document.querySelector('#notificacoes-contador');
    return c.hidden ? '' : c.textContent;
  });
  /** Abre o sino e espera a lista recarregar do motor. */
  const abrirSino = async () => {
    if (await page.locator('#painel-notificacoes').isVisible()) {
      await page.locator('#abrir-notificacoes').click();
      await page.waitForFunction(() => document.querySelector('#painel-notificacoes').hidden);
    }
    const resposta = page.waitForResponse(r => r.url().includes('/api/notificacoes') && r.request().method() === 'GET');
    await page.locator('#abrir-notificacoes').click();
    await resposta;
    await page.waitForFunction(() => document.querySelector('#lista-notificacoes').children.length > 0);
  };
  /** Troca o filtro e espera a resposta do motor para aquele grupo. */
  const trocarFiltro = async (grupo) => {
    const resposta = page.waitForResponse(r => r.url().includes('/api/notificacoes') && r.request().method() === 'GET'
      && (grupo === 'todas' || r.url().includes(`grupo=${grupo}`)));
    await page.locator(`#notificacoes-filtros [data-grupo="${grupo}"]`).click();
    await resposta;
    await page.waitForFunction(g => document.querySelector(`#notificacoes-filtros [data-grupo="${g}"]`)?.getAttribute('aria-pressed') === 'true', grupo);
  };
  const itensDoPainel = () => page.evaluate(() => [...document.querySelectorAll('#lista-notificacoes .notificacao')].map(li => ({
    id: li.dataset.id,
    tipoDado: li.dataset.tipo,
    tipo: li.querySelector('.notificacao-tipo')?.textContent ?? null,
    temIcone: Boolean(li.querySelector('.notificacao-tipo svg path')),
    lida: li.dataset.lida === 'true',
    titulo: li.querySelector('.notificacao-titulo').textContent,
    descricao: li.querySelector('.notificacao-descricao').textContent,
    acoes: [...li.querySelectorAll('.notificacao-acoes button')].map(b => b.textContent),
  })));
  const filtrosDoPainel = () => page.evaluate(() => [...document.querySelectorAll('#notificacoes-filtros [data-grupo]')].map(b => {
    const contagem = b.querySelector('.notificacoes-filtro-contagem');
    return {
      grupo: b.dataset.grupo,
      rotulo: b.firstChild.textContent.trim(),
      pressionado: b.getAttribute('aria-pressed'),
      contagem: contagem.hidden ? null : contagem.textContent,
    };
  }));
  const vaziaDoPainel = () => page.evaluate(() => document.querySelector('#lista-notificacoes .notificacao-vazia')?.textContent ?? null);

  await page.goto(base);
  await irParaBiblioteca();

  /* ------------------------------------------------------------ cenários */

  let idDuplicado;

  await teste('Janela Adicionar link, vídeo novo: nada de aviso; enfileira na hora', async () => {
    const antes = await raizes();
    await abrirDialogo();
    await page.locator('#adicionar-url').fill(url('vidD0000001'));
    const id = await confirmarDialogo();
    await page.locator('#dialogo-adicionar').waitFor({ state: 'hidden' });
    assert.equal(await raizes(), antes + 1);
    const fim = await terminal(id);
    assert.equal(fim.classificacao, 'adicionado');
    const n = (await notificacoes()).itens.find(x => x.trabalhoId === id);
    assert.equal(n.titulo, 'Importação concluída');
    assert.equal(n.descricao, 'O vídeo foi importado para a Biblioteca.');
  });

  await teste('Janela Adicionar link, vídeo que já existe: aviso, nada enfileirado, botão "Adicionar mesmo assim"; o segundo envio enfileira', async () => {
    const antes = await raizes();
    await abrirDialogo();
    await page.locator('#adicionar-url').fill(url('vidD0000001'));
    await page.locator('#confirmar-adicionar').click();
    await page.waitForFunction(() => document.querySelector('#adicionar-resultado').dataset.tipo === 'aviso');
    const estado = await estadoDoDialogo();
    assert.equal(estado.resultado, 'Este vídeo já está na Biblioteca: “Vídeo vidD0000001”.');
    assert.equal(estado.rotulo, 'Adicionar mesmo assim');
    assert.equal(estado.estado, 'confirmar');
    assert.equal(estado.desabilitado, false);
    assert.equal(await page.locator('#dialogo-adicionar').isVisible(), true, 'a janela continua aberta');
    await page.waitForTimeout(600);
    assert.equal(await raizes(), antes, 'o primeiro envio não enfileira nada');
    await page.screenshot({ path: join(evidencia, '01-aviso-ja-existe-na-janela.png') });

    idDuplicado = await confirmarDialogo();
    await page.locator('#dialogo-adicionar').waitFor({ state: 'hidden' });
    assert.equal(await raizes(), antes + 1, 'o segundo envio enfileira');
    const fim = await terminal(idDuplicado);
    assert.equal(fim.estado, 'concluido');
    assert.equal(fim.classificacao, 'ja-existente');
  });

  await teste('Ao terminar: a Biblioteca avisa "já estava na Biblioteca" com ação que abre o painel do vídeo; sem linha duplicada', async () => {
    const fim = await terminal(idDuplicado);
    const aviso = page.locator('#aviso-entrada-biblioteca');
    await aviso.waitFor({ state: 'visible' });
    await page.waitForFunction(() => /já estava na Biblioteca/.test(document.querySelector('#aviso-entrada-texto')?.textContent ?? ''));
    assert.equal(await page.locator('#aviso-entrada-texto').textContent(), '“Vídeo vidD0000001” já estava na Biblioteca.');
    assert.equal(await page.locator('#abrir-entrada-biblioteca').isVisible(), true);
    assert.equal(await page.locator('#mostrar-entrada-biblioteca').isHidden(), true);
    assert.equal(await page.locator('#corpo-biblioteca tr.linha-provisoria').count(), 0, 'a provisória saiu');
    assert.equal(await page.locator(`#corpo-biblioteca tr[data-id="${fim.videoIdBiblioteca}"]`).count(), 1, 'uma linha só');
    assert.equal((await api('/api/biblioteca?limite=100')).itens.filter(v => v.youtubeId === 'vidD0000001').length, 1, 'nenhum vídeo duplicado');
    await page.screenshot({ path: join(evidencia, '02-aviso-ja-estava-na-biblioteca.png') });

    await page.locator('#abrir-entrada-biblioteca').click();
    await page.locator('#painel-leitura').waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.querySelector('#painel-titulo').textContent.trim() === 'Vídeo vidD0000001');
    assert.equal(await aviso.isHidden(), true, 'o aviso sai depois da ação');
    await page.locator('#fechar-painel').click();
    await page.locator('#painel-leitura').waitFor({ state: 'hidden' });
  });

  await teste('Trocar a URL zera o aviso; reabrir a janela volta a avisar', async () => {
    await abrirDialogo();
    await page.locator('#adicionar-url').fill(url('vidD0000001'));
    await page.locator('#confirmar-adicionar').click();
    await page.waitForFunction(() => document.querySelector('#adicionar-resultado').dataset.tipo === 'aviso');
    await page.locator('#adicionar-url').fill(url('vidD0000002'));
    const depois = await estadoDoDialogo();
    assert.equal(depois.resultado, '');
    assert.equal(depois.tipo, null);
    assert.equal(depois.estado, null);
    assert.notEqual(depois.rotulo, 'Adicionar mesmo assim');
    const id = await confirmarDialogo();
    await page.locator('#dialogo-adicionar').waitFor({ state: 'hidden' });
    assert.equal((await terminal(id)).classificacao, 'adicionado', 'o vídeo novo entra sem confirmação');

    await abrirDialogo();
    await page.locator('#adicionar-url').fill(url('vidD0000001'));
    await page.locator('#confirmar-adicionar').click();
    await page.waitForFunction(() => document.querySelector('#adicionar-resultado').dataset.tipo === 'aviso');
    assert.equal((await estadoDoDialogo()).rotulo, 'Adicionar mesmo assim', 'o aviso volta para o vídeo que já existe');
    await page.locator('#cancelar-adicionar').click();
    await page.locator('#dialogo-adicionar').waitFor({ state: 'hidden' });
  });

  await teste('A notificação do vídeo que já existia diz "Já estava na Biblioteca", é criada e tem "Abrir vídeo"', async () => {
    const n = (await notificacoes()).itens.find(x => x.trabalhoId === idDuplicado);
    assert.ok(n, 'a notificação continua sendo criada');
    assert.equal(n.titulo, 'Já estava na Biblioteca');
    assert.equal(n.descricao, 'O vídeo já estava na Biblioteca. Nenhum vídeo novo foi adicionado.');
    assert.equal(n.videoDisponivel, true);
    assert.equal(n.lida, false);
    await irParaBiblioteca();
    await abrirSino();
    const item = (await itensDoPainel()).find(x => x.id === n.id);
    assert.equal(item.titulo, 'Já estava na Biblioteca');
    assert.equal(item.descricao, 'O vídeo já estava na Biblioteca. Nenhum vídeo novo foi adicionado.');
    assert.deepEqual(item.acoes, ['Abrir vídeo', 'Ver trabalho', 'Excluir']);
    assert.equal(item.tipoDado, 'importacao');
    assert.equal(item.tipo, 'Vídeo');
  });

  await teste('Importações: a linha do vídeo avulso e o formulário dizem "Já estava na Biblioteca"', async () => {
    await irPara('importacoes');
    const linha = page.locator(`#lista-trabalhos tr.trabalho[data-id="${idDuplicado}"]`);
    await linha.waitFor();
    assert.match(await linha.locator('.trabalho-meta').textContent(), /^Já estava na Biblioteca · Finalizado/);

    const antes = await raizes();
    await page.locator('#url-video').fill(url('vidD0000001'));
    await page.locator('#botao-importar').click();
    await page.waitForFunction(() => document.querySelector('#resultado-validacao').dataset.tipo === 'aviso', null, { timeout: 10000 });
    assert.match(await page.locator('#resultado-validacao').textContent(), /^Já estava na Biblioteca — Vídeo vidD0000001 · 1 trechos · legenda manual/);
    assert.equal(await raizes(), antes + 1, 'o formulário continua enfileirando normalmente');
    await page.screenshot({ path: join(evidencia, '03-importacoes-ja-estava.png') });
  });

  let itensDaPlaylist;
  await teste('Playlist: adicionados, já existiam, atualizados e falharam na notificação, na linha e nos selos', async () => {
    // Vídeo na Biblioteca sem transcrição: a importação o completa → "atualizado".
    const agora = new Date().toISOString();
    app.banco.db.prepare(`INSERT INTO videos(id,youtube_id,titulo,canal_id,canal_nome,duracao_segundos,url,estado,criado_em,atualizado_em)
      VALUES(?,?,?,?,?,?,?,'pronto',?,?)`)
      .run('sem-transcricao', 'vidDsemtr01', 'Vídeo sem transcrição', 'canal-alfa', 'Canal Alfa', 60, url('vidDsemtr01'), agora, agora);
    playlist.length = 0;
    playlist.push(
      { youtubeId: 'vidD0000003', titulo: 'Item 1', posicao: 0, playlistTitulo: 'Playlist fixture' },
      { youtubeId: 'vidD0000001', titulo: 'Item 2', posicao: 1 },
      { youtubeId: 'vidDsemtr01', titulo: 'Item 3', posicao: 2 },
      { youtubeId: 'vidDindisp01', titulo: 'Item 4', posicao: 3 },
    );
    const pai = await api('/api/trabalhos', { tipo: 'importar-playlist', escopo: { url: 'https://www.youtube.com/playlist?list=PLduplicados', chaveRequisicao: randomUUID() } });
    const fim = await terminal(pai.id);
    assert.deepEqual(
      [fim.estado, fim.contadores.total, fim.contadores.adicionados, fim.contadores.jaExistentes, fim.contadores.atualizados, fim.contadores.falhos],
      ['falhou', 4, 1, 1, 1, 1],
    );
    const n = (await notificacoes()).itens.find(x => x.trabalhoId === pai.id);
    assert.equal(n.titulo, 'Importação parcial');
    assert.equal(n.descricao, 'A importação da playlist terminou com ressalvas: 4 vídeos — 1 adicionado, 1 já existia, 1 atualizado, 1 falhou.');

    await irPara('importacoes');
    const linha = page.locator(`tr.trabalho[data-id="${pai.id}"]`);
    await linha.waitFor();
    await page.waitForFunction(id => /4\/4 itens · 1 adicionado · 1 já existia · 1 atualizado · 1 falha/.test(document.querySelector(`tr.trabalho[data-id="${id}"] .trabalho-meta`)?.textContent ?? ''), pai.id);
    await linha.locator('[data-acao="itens"]').click();
    const painel = page.locator(`#itens-trabalho-${pai.id}`);
    await painel.locator('.item-filho').nth(3).waitFor();
    assert.equal(await painel.locator('.contagem-itens-trabalho [data-resultado="adicionado"]').textContent(), '1 adicionado');
    assert.equal(await painel.locator('.contagem-itens-trabalho [data-resultado="ja-existente"]').textContent(), '1 já existia');
    assert.equal(await painel.locator('.contagem-itens-trabalho [data-resultado="atualizado"]').textContent(), '1 atualizado');
    assert.equal(await painel.locator('.contagem-itens-trabalho [data-resultado="falhou"]').textContent(), '1 falha');

    itensDaPlaylist = (await api(`/api/trabalhos/${pai.id}/itens?limite=100`)).itens;
    const porYoutube = (id) => itensDaPlaylist.find(i => i.resultado?.video?.youtubeId === id);
    assert.equal(await painel.locator(`.item-filho[data-id="${porYoutube('vidD0000001').id}"] .selo`).textContent(), 'Já estava na Biblioteca');
    assert.equal(await painel.locator(`.item-filho[data-id="${porYoutube('vidDsemtr01').id}"] .selo`).textContent(), 'Atualizado');
    assert.equal(await painel.locator(`.item-filho[data-id="${porYoutube('vidD0000003').id}"] .selo`).textContent(), 'Adicionado');
    await page.screenshot({ path: join(evidencia, '04-contadores-da-playlist.png') });

    // O item que já existia tem vídeo na Biblioteca; o atualizado também.
    assert.equal(await painel.locator(`.item-filho[data-id="${porYoutube('vidD0000001').id}"] [data-acao="biblioteca"]`).count(), 1);
    assert.equal(await painel.locator(`.item-filho[data-id="${porYoutube('vidDsemtr01').id}"] [data-acao="biblioteca"]`).count(), 1);
  });

  await teste('Item sem vídeo na Biblioteca mostra "Sem vídeo", nunca "null"', async () => {
    const falhou = itensDaPlaylist.find(i => i.titulo === 'Item 4');
    assert.equal(falhou.classificacao, 'falhou');
    const item = page.locator(`#itens-trabalho-${falhou.paiId} .item-filho[data-id="${falhou.id}"]`);
    assert.equal(await item.locator('.selo').textContent(), 'Falhou');
    assert.equal(await item.locator('.item-filho-sem-video').textContent(), 'Sem vídeo');
    assert.equal(await item.locator('[data-acao="biblioteca"]').count(), 0);
    assert.doesNotMatch(await item.innerText(), /\bnull\b/);
    assert.doesNotMatch(await page.locator(`#itens-trabalho-${falhou.paiId}`).innerText(), /\bnull\b/);
    await page.screenshot({ path: join(evidencia, '05-sem-video.png') });
  });

  await teste('Notificações: filtros Todas, Importações e Resumos mostram só o seu grupo', async () => {
    const lote = await api('/api/ingestao/lote', { urls: [url('vidD0000004')], chaveRequisicao: randomUUID() });
    await terminal(lote.id);
    await api('/api/resumos/configuracao', {
      provedor: 'ollama', modelo: 'fixture', baseUrl: baseMock,
      prompt: 'COMANDO-SECRETO: resuma sem inventar.\n\nTranscrição:\n{transcricao}',
      versaoPrompt: 'v1', contexto: 2048, maxSaida: 128, concorrencia: 1, timeoutSegundos: 5,
    });
    const video = await importar('vidD0000005');
    const estimativa = await api('/api/resumos/estimar', { videoIds: [video.videoIdBiblioteca] });
    const gerado = await api('/api/resumos/gerar', { videoIds: [video.videoIdBiblioteca], confirmarCusto: true, chaveRequisicao: randomUUID(), assinaturaEstimativa: estimativa.assinaturaEstimativa });
    await terminal(gerado.trabalhos[0].id);

    const lista = await notificacoes();
    for (const tipo of ['importacao', 'playlist', 'lote', 'resumo']) assert.ok(lista.itens.some(n => n.tipo === tipo), `falta uma notificação de ${tipo}`);
    const importacoes = lista.itens.filter(n => n.tipo !== 'resumo').length;
    const resumos = lista.itens.filter(n => n.tipo === 'resumo').length;

    await irParaBiblioteca();
    await abrirSino();
    assert.deepEqual((await filtrosDoPainel()).map(f => [f.grupo, f.rotulo, f.pressionado]), [
      ['todas', 'Todas', 'true'], ['importacoes', 'Importações', 'false'], ['resumos', 'Resumos', 'false'],
    ]);
    assert.equal((await itensDoPainel()).length, lista.itens.length, 'Todas mostra tudo');
    await page.screenshot({ path: join(evidencia, '06-notificacoes-todas.png') });

    await trocarFiltro('importacoes');
    await page.waitForFunction(n => document.querySelectorAll('#lista-notificacoes .notificacao').length === n, importacoes);
    assert.ok((await itensDoPainel()).every(i => i.tipoDado !== 'resumo'), 'Importações não mostra resumo');
    assert.deepEqual((await filtrosDoPainel()).map(f => [f.grupo, f.pressionado]), [['todas', 'false'], ['importacoes', 'true'], ['resumos', 'false']]);
    await page.screenshot({ path: join(evidencia, '07-notificacoes-importacoes.png') });

    await trocarFiltro('resumos');
    await page.waitForFunction(n => document.querySelectorAll('#lista-notificacoes .notificacao').length === n, resumos);
    assert.ok((await itensDoPainel()).every(i => i.tipoDado === 'resumo'), 'Resumos mostra só resumos');

    await trocarFiltro('todas');
    await page.waitForFunction(n => document.querySelectorAll('#lista-notificacoes .notificacao').length === n, lista.itens.length);
  });

  await teste('Notificações: contagem de não lidas por grupo nos filtros e divisão no rótulo do sino', async () => {
    const lista = await notificacoes();
    assert.ok(lista.naoLidasPorGrupo.importacoes > 0 && lista.naoLidasPorGrupo.resumos > 0);
    assert.equal(lista.naoLidas, lista.naoLidasPorGrupo.importacoes + lista.naoLidasPorGrupo.resumos);
    assert.equal(await contadorDoSino(), String(lista.naoLidas));
    assert.equal(await page.locator('#abrir-notificacoes').getAttribute('aria-label'),
      `Notificações: ${lista.naoLidas} não lidas (Importações: ${lista.naoLidasPorGrupo.importacoes}, Resumos: ${lista.naoLidasPorGrupo.resumos})`);
    assert.deepEqual((await filtrosDoPainel()).map(f => [f.grupo, f.contagem]), [
      ['todas', String(lista.naoLidas)],
      ['importacoes', String(lista.naoLidasPorGrupo.importacoes)],
      ['resumos', String(lista.naoLidasPorGrupo.resumos)],
    ]);
  });

  await teste('Notificações: etiqueta com ícone por tipo (Vídeo, Playlist, Lote, Resumo)', async () => {
    const itens = await itensDoPainel();
    const rotulos = Object.fromEntries(itens.map(i => [i.tipoDado, i.tipo]));
    assert.deepEqual(rotulos, { importacao: 'Vídeo', playlist: 'Playlist', lote: 'Lote', resumo: 'Resumo' });
    assert.ok(itens.every(i => i.temIcone), 'toda etiqueta tem ícone');
  });

  await teste('Notificações: marcar como lida, excluir e "Limpar tudo" atualizam a contagem do grupo e o sino', async () => {
    const antes = await notificacoes();
    const alvo = antes.itens.find(n => n.tipo === 'importacao' && n.videoDisponivel && !n.lida);
    const resumo = antes.itens.find(n => n.tipo === 'resumo');
    assert.ok(alvo && resumo);

    // Abrir o destino marca como lida: a contagem do grupo e o sino descem na hora.
    await page.locator(`#lista-notificacoes .notificacao[data-id="${alvo.id}"] .notificacao-corpo`).click();
    await page.locator('#painel-leitura').waitFor({ state: 'visible' });
    // O painel de notificações fecha quando a navegação termina (o vídeo é
    // buscado no motor). Espera-se o fechamento em vez de conferir um único
    // instante: com o motor lento, a leitura do vídeo demora mais que a
    // conferência, e a falha seria da medição, não do comportamento. O que se
    // verifica continua o mesmo — o painel fecha ao abrir o destino.
    await page.locator('#painel-notificacoes').waitFor({ state: 'hidden', timeout: 5000 });
    assert.equal(await contadorDoSino(), String(antes.naoLidas - 1));
    await page.locator('#fechar-painel').click();
    await page.locator('#painel-leitura').waitFor({ state: 'hidden' });
    await abrirSino();
    // Contagem zero não aparece: o número some ao lado do filtro.
    const esperado = (n) => (n === 0 ? null : String(n));
    assert.equal((await filtrosDoPainel()).find(f => f.grupo === 'importacoes').contagem, esperado(antes.naoLidasPorGrupo.importacoes - 1));

    // Excluir uma notificação de resumo: a contagem de Resumos some.
    await page.locator(`#lista-notificacoes .notificacao[data-id="${resumo.id}"] [data-acao="excluir"]`).click();
    await page.waitForFunction(id => !document.querySelector(`#lista-notificacoes .notificacao[data-id="${id}"]`), resumo.id);
    assert.equal((await filtrosDoPainel()).find(f => f.grupo === 'resumos').contagem, esperado(antes.naoLidasPorGrupo.resumos - 1));
    assert.equal(await contadorDoSino(), String(antes.naoLidas - 2));

    // "Limpar tudo" é global: limpa todos os grupos.
    page.once('dialog', d => d.accept());
    await page.locator('#limpar-notificacoes').click();
    await page.waitForFunction(() => document.querySelector('#lista-notificacoes .notificacao-vazia')?.textContent === 'Nenhuma notificação.');
    const depois = await notificacoes();
    assert.deepEqual([depois.total, depois.naoLidas, depois.naoLidasPorGrupo], [0, 0, { importacoes: 0, resumos: 0 }]);
    assert.equal(await contadorDoSino(), '');
    assert.equal(await page.locator('#limpar-notificacoes').isHidden(), true);
    assert.deepEqual((await filtrosDoPainel()).map(f => f.contagem), [null, null, null]);

    await trocarFiltro('resumos');
    await page.waitForFunction(() => document.querySelector('#lista-notificacoes .notificacao-vazia')?.textContent === 'Nenhuma notificação de resumos.');
    await trocarFiltro('importacoes');
    await page.waitForFunction(() => document.querySelector('#lista-notificacoes .notificacao-vazia')?.textContent === 'Nenhuma notificação de importações.');
    await trocarFiltro('todas');
    await page.waitForFunction(() => document.querySelector('#lista-notificacoes .notificacao-vazia')?.textContent === 'Nenhuma notificação.');
    assert.equal(await vaziaDoPainel(), 'Nenhuma notificação.');
  });

  await teste('Notificações: "Mostrar mais" pagina dentro do filtro ativo', async () => {
    const repo = new RepositorioNotificacoes(app.banco);
    const base = { evento: 'concluido', trabalhoId: null, videoId: null, detalhe: null };
    for (let i = 0; i < 23; i++) {
      assert.ok(repo.inserir({ ...base, chave: `sintetica-importacao-${i}`, tipo: 'importacao', titulo: 'Importação concluída', descricao: 'O vídeo foi importado para a Biblioteca.', referencia: `Vídeo sintético ${i}` }));
    }
    for (let i = 0; i < 2; i++) {
      assert.ok(repo.inserir({ ...base, chave: `sintetica-resumo-${i}`, tipo: 'resumo', titulo: 'Resumo concluído', descricao: 'O resumo do vídeo foi gerado.', referencia: `Resumo sintético ${i}` }));
    }
    const lista = await notificacoes();
    const importacoes = lista.itens.filter(n => n.tipo !== 'resumo').length;
    const resumos = lista.itens.filter(n => n.tipo === 'resumo').length;
    assert.equal(importacoes, 23);
    assert.equal(resumos, 2);

    await irParaBiblioteca();
    await abrirSino();
    await trocarFiltro('importacoes');
    await page.waitForFunction(() => document.querySelectorAll('#lista-notificacoes .notificacao').length === 20);
    assert.equal(await page.locator('#mais-notificacoes').isVisible(), true);
    const primeiraPagina = await itensDoPainel();
    const mais = page.waitForResponse(r => r.url().includes('/api/notificacoes') && r.url().includes('cursor='));
    await page.locator('#mais-notificacoes').click();
    assert.match((await mais).url(), /grupo=importacoes/);
    await page.waitForFunction(n => document.querySelectorAll('#lista-notificacoes .notificacao').length === n, importacoes);
    assert.equal(await page.locator('#mais-notificacoes').isHidden(), true);
    const ids = [...primeiraPagina, ...(await itensDoPainel())].map(i => i.id);
    assert.equal(new Set(ids).size, importacoes, 'nenhum item repetido entre as páginas');
    assert.ok((await itensDoPainel()).every(i => i.tipoDado !== 'resumo'));

    await trocarFiltro('resumos');
    await page.waitForFunction(n => document.querySelectorAll('#lista-notificacoes .notificacao').length === n, resumos);
    assert.equal(await page.locator('#mais-notificacoes').isHidden(), true, 'o filtro muda a paginação');

    await trocarFiltro('todas');
    await page.waitForFunction(() => document.querySelectorAll('#lista-notificacoes .notificacao').length === 20);
    await page.locator('#mais-notificacoes').click();
    await page.waitForFunction(n => document.querySelectorAll('#lista-notificacoes .notificacao').length === n, lista.total);
    await page.screenshot({ path: join(evidencia, '08-notificacoes-paginadas.png') });
  });

  await teste('Nenhuma exceção JavaScript na página', async () => {
    assert.deepEqual(erros, []);
  });

  if (falhas.length) console.error(`\n${falhas.length} falha(s): ${falhas.join(' | ')}`);
  console.log(`\n${total - falhas.length}/${total} cenários de duplicados e notificações aprovados. Ingestão simulada; provedor HTTP controlado; não é serviço/modelo real.`);
  console.log(`evidências: ${evidencia}`);
  process.exitCode = falhas.length ? 1 : 0;
} catch (e) {
  console.error('Falha na preparação do teste:', e);
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  await app.encerrar().catch(() => {});
  mock.closeAllConnections();
  await new Promise(ok => mock.close(() => ok()));
}
