/**
 * Modo grade da Biblioteca — SPEC 2026-12-23-modo-grade.
 * Motor, SQLite e Chromium reais; 55 vídeos descartáveis, sem YouTube/modelo real.
 * Execution: npm run test:e2e:modo-grade
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
mkdirSync(join(raiz, 'testes/.tmp'), { recursive: true });
const pasta = mkdtempSync(join(raiz, 'testes/.tmp/modo-grade-'));
const evidencia = resolve(process.env.CONTEXTFLOW_EVIDENCIAS ?? pasta);
mkdirSync(evidencia, { recursive: true });

const TOTAL = 55;
let limitePagina = 50;
const app = criarAplicacao(carregarConfig({
  ...process.env, CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste',
}));
app.iniciarPersistencia();
const db = app.banco.db;
{
  const inserir = db.prepare(`INSERT INTO videos(id,youtube_id,titulo,canal_id,canal_nome,duracao_segundos,url,miniatura_url,publicado_em,estado,criado_em,atualizado_em)
    VALUES(?,?,?,?,?,?,?,NULL,NULL,'pronto',?,?)`);
  const inserirResumo = db.prepare(`INSERT INTO resumos_versoes(id,video_id,estilo,revisao_instrucoes,revisao_transcricao,provedor,modelo,texto,estado,erro,trabalho_id,criado_em,atualizado_em)
    VALUES(?,?,'custom','r1','x','fixture','fixture',?,'pronto',NULL,NULL,?,?)`);
  db.exec('BEGIN');
  for (let i = 0; i < TOTAL; i++) {
    const id = `mg-${String(i).padStart(3, '0')}`;
    const criado = new Date(Date.UTC(2026, 0, 1) + i * 60000).toISOString();
    inserir.run(id, `m${String(i).padStart(10, '0')}`, `Vídeo grade ${String(i).padStart(3, '0')}`,
      i % 2 ? 'canal-beta' : 'canal-alfa', i % 2 ? 'Canal Beta' : 'Canal Alfa', 60 + i,
      `https://www.youtube.com/watch?v=m${String(i).padStart(10, '0')}`, criado, criado);
    if (i < 2) inserirResumo.run(randomUUID(), id, `RESUMO-GRADE-${id}`, criado, criado);
  }
  db.exec('COMMIT');
}
await new Promise(ok => app.servidor.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${app.servidor.address().port}`;

let browser, page, context;
const falhas = [], erros = [], pedidosLista = [];
let total = 0;
const teste = async (nome, fn) => {
  total++;
  try { await fn(); console.log(`PASS ${nome}`); }
  catch (erro) {
    falhas.push(nome);
    console.error(`FAIL ${nome}: ${erro.stack}`);
    await page?.screenshot({ path: join(evidencia, `modo-grade-falha-${total}.png`) }).catch(() => {});
  }
};
const ids = async () => {
  const grade = await page.locator('#grade-biblioteca').isVisible();
  return page.locator(grade ? '#grade-biblioteca .cartao-video[data-id]' : '#corpo-biblioteca tr[data-id]')
    .evaluateAll(nos => nos.map(no => no.dataset.id));
};
const cartas = () => page.locator('#grade-biblioteca .cartao-video[data-id]');
const esperarLista = async (carregados) => page.waitForFunction(n => {
  const vp = document.querySelector('#biblioteca-viewport');
  return vp?.dataset.carregados === String(n) && vp?.getAttribute('aria-busy') === 'false';
}, carregados);
const modo = async nome => {
  await page.locator(`button[data-modo="${nome}"]`).click();
  await page.waitForFunction(n => document.querySelector('.aplicativo')?.dataset.modo === n, nome);
};
const semRequisicaoDeLista = async (acao) => {
  const antes = pedidosLista.length;
  await acao();
  await page.waitForTimeout(250);
  assert.equal(pedidosLista.length, antes, 'troca de modo gerou uma requisição de lista');
};

try {
  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome']
    .find(p => p && existsSync(p)) ?? undefined;
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', erro => erros.push(erro.message));
  page.on('request', requisicao => {
    const url = new URL(requisicao.url());
    if (requisicao.method() === 'GET' && url.pathname === '/api/biblioteca') pedidosLista.push(url.search);
  });
  // A primeira carga já começa em grade: assim a página inicial não é preenchida
  // pelo virtualizador da tabela antes dos testes de alternância.
  await page.addInitScript(() => {
    if (!localStorage.getItem('contextflow.biblioteca.visual')) {
      localStorage.setItem('contextflow.biblioteca.visual', JSON.stringify({ modo: 'grade' }));
    }
  });
  // Mantém o motor real, mas reduz a página da listagem para exercitar o cursor
  // com 55 registros em vez de criar mais de 500 linhas no navegador.
  await page.route('**/api/biblioteca?*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/biblioteca' && url.searchParams.get('limite') === '500') {
      url.searchParams.set('limite', String(limitePagina));
      await route.continue({ url: url.toString() });
    } else await route.continue();
  });
  await page.goto(base + '/#biblioteca');
  await cartas().first().waitFor();
  await esperarLista(50);
  assert.equal(await cartas().count(), 50);
  const idsIniciais = await ids();

  await teste('grade renderiza a página carregada com miniatura 16:9 e sem overflow', async () => {
    assert.equal(await page.locator('.aplicativo').getAttribute('data-modo'), 'grade');
    assert.equal(await page.locator('#corpo-biblioteca').isVisible(), false);
    const medidas = await page.locator('#grade-biblioteca .cartao-video').first().evaluate(cartao => {
      const mini = cartao.querySelector('.miniatura').getBoundingClientRect();
      const vp = document.querySelector('#biblioteca-viewport');
      const grade = document.querySelector('#grade-biblioteca');
      return { razao: mini.width / mini.height, overflowVp: vp.scrollWidth - vp.clientWidth, overflowGrade: grade.scrollWidth - grade.clientWidth };
    });
    assert.ok(Math.abs(medidas.razao - 16 / 9) < 0.03, JSON.stringify(medidas));
    assert.ok(medidas.overflowVp <= 1, JSON.stringify(medidas));
    assert.ok(medidas.overflowGrade <= 1, JSON.stringify(medidas));
  });

  await teste('alternar ampliado → grade → compacto não pede a lista novamente', async () => {
    await semRequisicaoDeLista(async () => {
      await modo('ampliado');
      assert.equal(await page.locator('#biblioteca-viewport').getAttribute('data-carregados'), '50');
      assert.ok((await ids()).length > 0);
      await modo('grade');
      assert.deepEqual(await ids(), idsIniciais);
      await modo('compacto');
      assert.equal(await page.locator('#biblioteca-viewport').getAttribute('data-carregados'), '50');
      await modo('grade');
      assert.deepEqual(await ids(), idsIniciais);
    });
  });

  await teste('seleção e barra de lote acompanham a seleção entre os modos', async () => {
    await modo('grade');
    const primeiro = cartas().first();
    await primeiro.locator('input[type="checkbox"]').check();
    assert.match(await primeiro.getAttribute('class'), /selecionada/);
    assert.equal(await page.locator('#grupo-lote').isVisible(), true);
    await semRequisicaoDeLista(async () => { await modo('compacto'); await modo('grade'); });
    assert.equal(await cartas().first().locator('input[type="checkbox"]').isChecked(), true);
    assert.equal(await page.locator('#limpar-selecao').isEnabled(), true);
    await page.locator('#limpar-selecao').click();
    assert.equal(await cartas().first().locator('input[type="checkbox"]').isChecked(), false);
  });

  await teste('leitura só aparece alterada depois da confirmação do motor', async () => {
    await modo('grade');
    const cartao = cartas().first();
    const id = await cartao.getAttribute('data-id');
    let liberar;
    const espera = new Promise(ok => { liberar = ok; });
    await page.route('**/api/biblioteca/*/lido', async route => { await espera; await route.continue(); });
    const pedido = page.waitForRequest(r => r.method() === 'PATCH' && /\/api\/biblioteca\/[^/]+\/lido$/.test(new URL(r.url()).pathname));
    await cartao.locator('.alternar-lido').click();
    await pedido;
    assert.equal(await cartao.getAttribute('data-lido'), 'false');
    liberar();
    await page.waitForFunction(id => document.querySelector(`#grade-biblioteca [data-id="${id}"]`)?.dataset.lido === 'true', id);
    await page.unroute('**/api/biblioteca/*/lido');
    assert.ok(db.prepare('SELECT lido_em FROM videos WHERE id = ?').get(id).lido_em);
  });

  await teste('botão direito abre o menu de contexto do cartão', async () => {
    await modo('grade');
    const cartao = cartas().first();
    await cartao.click({ button: 'right' });
    await page.locator('#menu-contexto').waitFor({ state: 'visible' });
    await page.locator('#menu-contexto .menu-contexto-item').first().waitFor({ state: 'visible' });
    assert.ok(await page.locator('#menu-contexto .menu-contexto-item').count() > 0);
    await page.keyboard.press('Escape');
    await page.locator('#menu-contexto').waitFor({ state: 'hidden' });
  });

  await teste('filtro e alternância preservam o conjunto já carregado', async () => {
    const titulo = await cartas().nth(1).locator('.titulo-video').textContent();
    await page.locator('#busca').fill(titulo);
    await page.waitForFunction(() => document.querySelector('#biblioteca-viewport')?.dataset.renderizadas === '1'
      && document.querySelector('#biblioteca-viewport')?.getAttribute('aria-busy') === 'false');
    const filtrado = await ids();
    assert.equal(filtrado.length, 1);
    await semRequisicaoDeLista(async () => { await modo('compacto'); await modo('grade'); });
    assert.deepEqual(await ids(), filtrado);
    await page.locator('#busca').fill('');
    await esperarLista(50);
  });

  await teste('sentinel pagina no mesmo array e cursor', async () => {
    assert.equal(await page.locator('.aplicativo').getAttribute('data-modo'), 'grade');
    const antes = await ids();
    const requisicoesAntes = pedidosLista.length;
    await page.locator('#biblioteca-viewport').evaluate(vp => { vp.scrollTop = vp.scrollHeight; });
    await esperarLista(TOTAL);
    assert.equal(await cartas().count(), TOTAL);
    const depois = await ids();
    assert.deepEqual(depois.slice(0, antes.length), antes);
    assert.equal(depois.length, TOTAL);
    assert.ok(pedidosLista.length > requisicoesAntes);
    assert.ok(pedidosLista.slice(requisicoesAntes).some(q => q.includes('cursor=')));
  });

  await teste('modo grade persiste após reload', async () => {
    await modo('grade');
    await page.reload();
    await cartas().first().waitFor();
    await esperarLista(50);
    assert.equal(await page.locator('.aplicativo').getAttribute('data-modo'), 'grade');
    const visual = await page.evaluate(() => JSON.parse(localStorage.getItem('contextflow.biblioteca.visual')));
    assert.equal(visual.modo, 'grade');
  });

  await teste('viewport estreita mantém cards responsivos e alternância sem lista', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    const medidas = await page.locator('#biblioteca-viewport').evaluate(vp => ({
      overflow: vp.scrollWidth - vp.clientWidth,
      grade: document.querySelector('#grade-biblioteca').scrollWidth - document.querySelector('#grade-biblioteca').clientWidth,
    }));
    assert.ok(medidas.overflow <= 1, JSON.stringify(medidas));
    assert.ok(medidas.grade <= 1, JSON.stringify(medidas));
    await semRequisicaoDeLista(async () => { await modo('compacto'); await modo('grade'); });
    const primeiro = cartas().first();
    await primeiro.locator('input[type="checkbox"]').check();
    assert.equal(await page.locator('#grupo-lote').isVisible(), true);
    await primeiro.locator('input[type="checkbox"]').uncheck();

    const outro = cartas().nth(1);
    const id = await outro.getAttribute('data-id');
    const lidoAntes = await outro.getAttribute('data-lido');
    await outro.locator('.alternar-lido').click();
    await page.waitForFunction(({ id, antes }) => {
      const cartao = document.querySelector(`#grade-biblioteca [data-id="${id}"]`);
      return cartao && cartao.dataset.lido !== antes;
    }, { id, antes: lidoAntes });
    const lidoDepois = db.prepare('SELECT lido_em FROM videos WHERE id = ?').get(id).lido_em;
    assert.equal(Boolean(lidoDepois), lidoAntes === 'false');
    await outro.click({ button: 'right' });
    await page.locator('#menu-contexto .menu-contexto-item').first().waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page.locator('#menu-contexto').waitFor({ state: 'hidden' });
  });

  await teste('troca de modo não pagina quando o sentinel já está visível', async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    limitePagina = 1;
    await page.evaluate(() => localStorage.setItem('contextflow.biblioteca.visual', JSON.stringify({ modo: 'grade' })));
    await page.reload();
    await cartas().first().waitFor();
    await esperarLista(1);
    pedidosLista.length = 0;
    await semRequisicaoDeLista(async () => { await modo('ampliado'); await modo('grade'); });
    assert.equal(await page.locator('#biblioteca-viewport').getAttribute('data-carregados'), '1');
  });

  await teste('nenhuma exceção JavaScript', async () => assert.deepEqual(erros, []));
  console.log(`\n${total - falhas.length}/${total} cenários do modo grade aprovados.`);
  console.log(`evidências: ${evidencia}`);
} finally {
  await browser?.close();
  await app.encerrar();
}
process.exit(falhas.length ? 1 : 0);
