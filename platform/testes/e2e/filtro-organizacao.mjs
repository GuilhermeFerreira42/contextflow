/**
 * Recortes exclusivos da barra lateral — SPEC 2026-12-23-filtro-exclusivo-lateral.
 * Aplicação, SQLite e vídeos descartáveis; Chromium real. Nenhum YouTube,
 * serviço externo ou modelo é usado.
 * Execution: `npm run test:e2e:filtro-organizacao`
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
mkdirSync(join(raiz, 'testes/.tmp'), { recursive: true });
const pasta = mkdtempSync(join(raiz, 'testes/.tmp/filtro-organizacao-'));
const evidencia = resolve(process.env.CONTEXTFLOW_EVIDENCIAS ?? pasta);
mkdirSync(evidencia, { recursive: true });

const dados = [
  ['fo-0', 'f000000000', 'Vídeo fixture Alfa 0', 'canal-alfa', 'Canal Alfa', '2026-01-05T12:00:00.000Z'],
  ['fo-1', 'f000000001', 'Vídeo fixture Alfa 1', 'canal-alfa', 'Canal Alfa', '2026-01-06T12:00:00.000Z'],
  ['fo-2', 'f000000002', 'Vídeo fixture Alfa 2', 'canal-alfa', 'Canal Alfa', '2026-02-05T12:00:00.000Z'],
  ['fo-3', 'f000000003', 'Vídeo fixture Beta 3', 'canal-beta', 'Canal Beta', '2026-01-07T12:00:00.000Z'],
  ['fo-4', 'f000000004', 'Vídeo fixture Beta 4', 'canal-beta', 'Canal Beta', '2026-02-06T12:00:00.000Z'],
  ['fo-5', 'f000000005', 'Vídeo fixture Gama 5', 'canal-gama', 'Canal Gama', '2026-01-08T12:00:00.000Z'],
  ['fo-6', 'f000000006', 'Vídeo fixture Gama 6', 'canal-gama', 'Canal Gama', '2026-02-07T12:00:00.000Z'],
  ['fo-7', 'f000000007', 'Vídeo fixture Alfa 7', 'canal-alfa', 'Canal Alfa', '2026-03-08T12:00:00.000Z'],
].map(([id, youtubeId, titulo, canalId, canalNome, criadoEm]) => ({ id, youtubeId, titulo, canalId, canalNome, criadoEm }));

const app = criarAplicacao(carregarConfig({ ...process.env, CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste' }));
app.iniciarPersistencia();
{
  const bd = app.banco.db;
  const inserir = bd.prepare(`INSERT INTO videos(id,youtube_id,titulo,canal_id,canal_nome,duracao_segundos,url,miniatura_url,publicado_em,estado,criado_em,atualizado_em)
    VALUES(?,?,?,?,?,?,?,NULL,NULL,'pronto',?,?)`);
  for (const d of dados) inserir.run(d.id, d.youtubeId, d.titulo, d.canalId, d.canalNome, 60, `https://youtu.be/${d.youtubeId}`, d.criadoEm, d.criadoEm);
  bd.prepare("INSERT INTO colecoes(id,titulo) VALUES('colecao-fixture','Coleção fixture')").run();
  const vincular = bd.prepare('INSERT INTO colecao_videos(colecao_id,video_id) VALUES(?,?)');
  vincular.run('colecao-fixture', 'fo-3');
  vincular.run('colecao-fixture', 'fo-4');
  const criarTrabalho = bd.prepare(`INSERT INTO trabalhos(id,tipo,estado,escopo,youtube_id,pai_id,criado_em,atualizado_em)
    VALUES(?,?,?,?,?,?,?,?)`);
  criarTrabalho.run('playlist-fixture', 'importar-playlist', 'concluido', JSON.stringify({ url: 'https://www.youtube.com/playlist?list=PL-fixture', titulo: 'Playlist fixture' }), null, null, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
  for (const [indice, d] of dados.entries()) {
    if (![0, 3, 5].includes(indice)) continue;
    criarTrabalho.run(`item-playlist-${indice}`, 'importar-video', 'concluido', '{}', d.youtubeId, 'playlist-fixture', d.criadoEm, d.criadoEm);
  }
}
await new Promise(ok => app.servidor.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${app.servidor.address().port}`;

let browser, page;
const falhas = [], erros = [], consultasDeLista = [];
let total = 0;
const teste = async (nome, fn) => {
  total++;
  try { await fn(); console.log(`PASS ${nome}`); }
  catch (e) {
    falhas.push(nome); console.error(`FAIL ${nome}: ${e.stack}`);
    await page?.screenshot({ path: join(evidencia, `filtro-organizacao-falha-${total}.png`) }).catch(() => {});
  }
};

try {
  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(p => p && existsSync(p)) ?? undefined;
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', e => erros.push(e.message));
  page.on('request', req => {
    const url = new URL(req.url());
    // A lista principal usa 500 por página; as listas da árvore usam outro
    // limite e a leitura dos metadados usa limite=1.
    if (url.pathname === '/api/biblioteca' && url.searchParams.get('limite') === '500' && !url.searchParams.has('cursor')) consultasDeLista.push(url);
  });

  const esperarTotal = n => page.waitForFunction(t => {
    const v = document.querySelector('#biblioteca-viewport');
    return v?.dataset.total === String(t) && v.getAttribute('aria-busy') === 'false';
  }, n);
  /** Cria a espera antes da ação e a trata mesmo se a ação falhar. */
  const esperarRequisicao = async (predicado, acao) => {
    const pedido = page.waitForRequest(predicado).catch(() => null);
    await acao();
    const req = await pedido;
    assert.ok(req, 'a requisição esperada não chegou');
    return req;
  };
  const abrirGrupo = async grupo => {
    const seletor = grupo === 'todos' ? '.secao-todos' : `.grupo-arvore[data-grupo="${grupo}"]`;
    const filhos = page.locator(`${seletor} .grupo-filhos`);
    if (await filhos.isHidden()) await page.locator(`${seletor} .grupo-cabecalho`).click();
    await filhos.waitFor({ state: 'visible' });
  };
  const clicandoNo = async (grupo, valor, totalEsperado) => {
    await abrirGrupo(grupo);
    const antes = consultasDeLista.length;
    const req = await esperarRequisicao(req => {
      const u = new URL(req.url());
      return u.pathname === '/api/biblioteca' && u.searchParams.get('limite') === '500' && !u.searchParams.has('cursor');
    }, () => page.locator(`.no-arvore[data-grupo="${grupo}"][data-valor="${valor}"]`).click());
    await esperarTotal(totalEsperado);
    assert.equal(consultasDeLista.length, antes + 1, 'cada nó faz uma única recarga da lista');
    return new URL(req.url()).searchParams;
  };
  const retrato = () => page.evaluate(() => ({
    busca: document.querySelector('#busca').value,
    estado: document.querySelector('#filtro-estado').value,
    canal: document.querySelector('#filtro-canal').value,
    playlist: document.querySelector('#filtro-playlist').value,
    colecao: document.querySelector('#filtro-colecao').value,
    chips: document.querySelector('#chips-filtros').textContent,
    ativos: [...document.querySelectorAll('#arvore-grupos .no-arvore.ativo')].map(n => `${n.dataset.grupo}:${n.dataset.valor}`),
    selecionados: document.querySelector('#contador-selecao .contador-selecionados').textContent,
    total: Number(document.querySelector('#biblioteca-viewport').dataset.total),
  }));
  const conferirSemRecortes = async () => {
    const r = await retrato();
    assert.equal(r.canal, ''); assert.equal(r.playlist, ''); assert.equal(r.colecao, '');
    assert.doesNotMatch(r.chips, /Data:/);
  };
  const pedindoBusca = async valor => {
    await esperarRequisicao(req => {
      const u = new URL(req.url());
      return u.pathname === '/api/biblioteca' && u.searchParams.get('limite') === '500' && u.searchParams.get('busca') === valor;
    }, () => page.locator('#busca').fill(valor));
    await esperarTotal(8);
  };
  const pedindoEstado = async valor => {
    if (await page.locator('#painel-filtros').isHidden()) await page.locator('#abrir-filtros').click();
    await esperarRequisicao(req => {
      const u = new URL(req.url());
      return u.pathname === '/api/biblioteca' && u.searchParams.get('limite') === '500' && u.searchParams.get('estado') === valor;
    }, () => page.locator('#filtro-estado').selectOption(valor));
    await esperarTotal(8);
  };

  await page.goto(base + '/#biblioteca');
  await page.locator('#corpo-biblioteca tr[data-id]').first().waitFor();
  await esperarTotal(8);
  await page.evaluate(() => { window.__semF5 = true; });
  await page.evaluate(() => {
    window.__mudancasDeSelect = 0;
    for (const id of ['filtro-canal', 'filtro-playlist', 'filtro-colecao']) {
      document.querySelector('#' + id).addEventListener('change', () => { window.__mudancasDeSelect++; });
    }
  });

  await teste('Playlist e coleção substituem os recortes, preservam busca, painel e seleção', async () => {
    await pedindoBusca('fixture');
    await pedindoEstado('pronto');
    await page.locator('#corpo-biblioteca tr[data-id]').first().locator('input').click();
    await page.waitForFunction(() => document.querySelector('#contador-selecao .contador-selecionados')?.textContent === '1 selecionados');

    let p = await clicandoNo('playlists', 'PL-fixture', 3);
    assert.equal(p.get('playlistId'), 'PL-fixture');
    assert.equal(p.get('canalId'), null); assert.equal(p.get('colecaoId'), null);
    assert.equal(p.get('busca'), 'fixture'); assert.equal(p.get('estado'), 'pronto');
    assert.equal(p.get('importadoDe'), null); assert.equal(p.get('importadoAte'), null);
    let r = await retrato();
    assert.equal(r.busca, 'fixture'); assert.equal(r.estado, 'pronto'); assert.equal(r.playlist, 'PL-fixture');
    assert.equal(r.selecionados, '1 selecionados');

    p = await clicandoNo('colecoes', 'colecao-fixture', 2);
    assert.equal(p.get('colecaoId'), 'colecao-fixture'); assert.equal(p.get('playlistId'), null);
    assert.equal(p.get('canalId'), null); assert.equal(p.get('busca'), 'fixture'); assert.equal(p.get('estado'), 'pronto');
    r = await retrato();
    assert.equal(r.playlist, ''); assert.equal(r.colecao, 'colecao-fixture');
    assert.equal(r.busca, 'fixture'); assert.equal(r.estado, 'pronto'); assert.equal(r.selecionados, '1 selecionados');
    assert.equal(await page.evaluate(() => window.__mudancasDeSelect), 0, 'nenhum change artificial nos selects');
  });

  await teste('Canal substitui coleção e playlist', async () => {
    const p = await clicandoNo('canais', 'canal-alfa', 4);
    assert.equal(p.get('canalId'), 'canal-alfa');
    assert.equal(p.get('playlistId'), null); assert.equal(p.get('colecaoId'), null);
    assert.equal(p.get('importadoDe'), null); assert.equal(p.get('importadoAte'), null);
    assert.equal(p.get('busca'), 'fixture'); assert.equal(p.get('estado'), 'pronto');
    const r = await retrato();
    assert.equal(r.canal, 'canal-alfa'); assert.equal(r.colecao, ''); assert.equal(r.playlist, '');
  });

  await teste('Data substitui canal e gera somente o intervalo de importação', async () => {
    const p = await clicandoNo('datas', '2026-01', 4);
    assert.equal(p.get('canalId'), null); assert.equal(p.get('playlistId'), null); assert.equal(p.get('colecaoId'), null);
    assert.equal(p.get('importadoDe'), '2026-01-01T00:00:00.000Z');
    assert.equal(p.get('importadoAte'), '2026-02-01T00:00:00.000Z');
    assert.equal(p.get('busca'), 'fixture'); assert.equal(p.get('estado'), 'pronto');
    assert.match((await retrato()).chips, /Data:/);
  });

  await teste('Ver todos limpa só os recortes da árvore e mantém busca, painel e seleção', async () => {
    await abrirGrupo('todos');
    const antes = consultasDeLista.length;
    const req = await esperarRequisicao(req => {
      const u = new URL(req.url());
      return u.pathname === '/api/biblioteca' && u.searchParams.get('limite') === '500' && !u.searchParams.has('cursor');
    }, () => page.locator('.secao-todos .botao-acao-todos', { hasText: 'Ver todos' }).click());
    const p = new URL(req.url()).searchParams;
    await esperarTotal(8);
    assert.equal(consultasDeLista.length, antes + 1, 'Ver todos faz uma única recarga');
    assert.equal(p.get('busca'), 'fixture'); assert.equal(p.get('estado'), 'pronto');
    for (const nome of ['canalId', 'playlistId', 'colecaoId', 'importadoDe', 'importadoAte']) assert.equal(p.get(nome), null);
    const r = await retrato();
    await conferirSemRecortes();
    assert.equal(r.busca, 'fixture'); assert.equal(r.estado, 'pronto'); assert.equal(r.selecionados, '1 selecionados');
    assert.deepEqual(r.ativos, []);
    assert.equal(await page.evaluate(() => window.__semF5), true, 'nenhum F5');
  });

  await teste('Limpar filtros geral continua limpando busca e demais filtros', async () => {
    const antes = consultasDeLista.length;
    await esperarRequisicao(req => {
      const u = new URL(req.url());
      return u.pathname === '/api/biblioteca' && u.searchParams.get('limite') === '500' && !u.searchParams.has('busca') && !u.searchParams.has('estado');
    }, () => page.locator('#limpar-filtros').click());
    await esperarTotal(8);
    assert.equal(consultasDeLista.length, antes + 1, 'Limpar filtros faz uma única recarga');
    const r = await retrato();
    assert.equal(r.busca, ''); assert.equal(r.estado, '');
    await conferirSemRecortes();
    assert.equal(await page.evaluate(() => window.__semF5), true);
  });

  await teste('Nenhuma exceção JavaScript', async () => assert.deepEqual(erros, []));
  console.log(`\n${total - falhas.length}/${total} cenários de filtros exclusivos aprovados.`);
  console.log(`evidências: ${evidencia}`);
} finally {
  await browser?.close();
  await app.encerrar();
}
process.exit(falhas.length ? 1 : 0);
