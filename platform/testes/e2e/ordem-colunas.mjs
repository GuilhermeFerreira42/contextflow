/**
 * Ordem das colunas (SPEC f6-regressao-estilos-filtros-colunas-importacoes, item 2)
 * em Chromium real via Playwright.
 *
 * Aplicação e SQLite descartáveis; vídeos e resumos entram direto no banco.
 * Nenhum serviço, modelo ou YouTube real. Evidências (capturas) vão para
 * `CONTEXTFLOW_EVIDENCIAS` ou para a pasta temporária.
 *
 * Execução: `npm run test:e2e:ordem-colunas`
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
const pasta = mkdtempSync(join(raiz, 'testes/.tmp/ordem-colunas-'));
const evidencia = resolve(process.env.CONTEXTFLOW_EVIDENCIAS ?? pasta);
mkdirSync(evidencia, { recursive: true });

const ORDEM_PADRAO = ['titulo', 'canal', 'duracao', 'adicionado', 'estado', 'resumo', 'resumo-em', 'resumo-estado'];
const TOTAL = 600; // mais de uma página: a grade carrega 500 por vez

/*
 * Duplo de yt-dlp com um portão: um lote importado pela interface fica
 * "executando" enquanto o teste segura a inspeção. É o que permite medir o
 * cartão de acompanhamento com um trabalho ativo de verdade.
 */
let soltarRetido;
const retido = new Promise(ok => { soltarRetido = ok; });
const executor = {
  async disponivel() { return { disponivel: true, versao: 'fixture', caminho: 'fixture' }; },
  async inspecionar(entrada) {
    await retido;
    const id = new URL(entrada).searchParams.get('v') ?? 'retido';
    return { id, titulo: `Vídeo ${id}`, canalId: 'canal-alfa', canalNome: 'Canal Alfa', duracaoSegundos: 120,
      miniaturaUrl: null, publicadoEm: null, legendasManuais: [], legendasAutomaticas: ['pt'] };
  },
  async baixarLegenda() { return { idioma: 'pt', origem: 'manual', segmentos: [{ inicioMs: 0, fimMs: 4000, texto: 'Texto de teste.' }] }; },
  async descobrirPlaylist() {},
};
const app = criarAplicacao(carregarConfig({ ...process.env, CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste' }), { executorYtdlp: executor });
app.iniciarPersistencia();
for (let i = 0; i < TOTAL; i++) {
  const id = `ordem-${String(i).padStart(3, '0')}`;
  const yt = `o${String(i).padStart(10, '0')}`;
  const criado = new Date(Date.UTC(2026, 0, 1 + (i * 7) % 28, (i * 13) % 24, (i * 29) % 60)).toISOString();
  app.banco.db.prepare(`INSERT INTO videos(id,youtube_id,titulo,canal_id,canal_nome,duracao_segundos,url,miniatura_url,publicado_em,estado,criado_em,atualizado_em)
    VALUES(?,?,?,?,?,?,?,NULL,NULL,'pronto',?,?)`).run(id, yt, `Vídeo ${String(i).padStart(3, '0')}`, `canal-${i % 2}`, i % 2 ? 'Canal Beta' : 'Canal Alfa', 60 + (i * 37) % 900, `https://youtu.be/${yt}`, criado, criado);
  app.banco.db.prepare('INSERT INTO resumos VALUES(?,?,?,?,?,?,?,?,?,?)').run(id, 'teste', 'modelo', 'v1', 't1', `Resumo do vídeo ${i}.`, 'pronto', null, criado, criado);
}
await new Promise(ok => app.servidor.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${app.servidor.address().port}`;
const req = async caminho => {
  const r = await fetch(base + caminho);
  const j = await r.json();
  if (!j.ok) throw new Error(`${j.erro?.codigo}: ${j.erro?.mensagem}`);
  return j.dados;
};

let browser, page, context;
const falhas = [], erros = [];
let total = 0;
const teste = async (nome, fn) => {
  total++;
  try { await fn(); console.log(`PASS ${nome}`); }
  catch (e) { falhas.push(nome); console.error(`FAIL ${nome}: ${e.stack}`); await page.screenshot({ path: join(evidencia, `ordem-colunas-falha-${total}.png`) }).catch(() => {}); }
  finally { await page.setViewportSize({ width: 1440, height: 1000 }).catch(() => {}); }
};

try {
  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', hasTouch: true });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => erros.push(e.message));

  /* ---------------------------------------------------------- utilidades */

  /** Cada cenário parte da preferência padrão, sem herdar a ordem do anterior. */
  const irParaBiblioteca = async ({ limpar = true } = {}) => {
    await page.goto(base + '/#biblioteca');
    if (limpar) await page.evaluate(() => localStorage.removeItem('contextflow.biblioteca.visual'));
    await page.reload();
    await page.locator('#corpo-biblioteca tr[data-id]').first().waitFor();
    await page.waitForFunction(() => document.querySelector('#biblioteca-viewport')?.getAttribute('aria-busy') === 'false');
  };
  const abrirPainel = async () => {
    if (await page.locator('#painel-colunas').isHidden()) await page.locator('#abrir-colunas').click();
    await page.locator('#painel-colunas').waitFor({ state: 'visible' });
  };
  const fecharPainel = async () => {
    if (await page.locator('#painel-colunas').isVisible()) await page.locator('#fechar-visualizacao').click();
  };
  /** Ordem das colunas no cabeçalho (a de seleção é fixa à esquerda). */
  const ordemCabecalho = () => page.evaluate(() => [...document.querySelectorAll('.tabela-biblioteca thead th')].map(th => th.dataset.coluna ?? 'selecao'));
  /** Ordem das células de uma linha: precisa ser a mesma do cabeçalho. */
  const ordemLinha = id => page.evaluate(id => [...document.querySelectorAll(`#corpo-biblioteca tr[data-id="${id}"] td`)].map(td => td.dataset.coluna ?? 'selecao'), id);
  const ordemPainel = () => page.evaluate(() => [...document.querySelectorAll('#colunas-lista .coluna-opcao')].map(item => item.dataset.colunaItem));
  const preferencia = () => page.evaluate(() => JSON.parse(localStorage.getItem('contextflow.biblioteca.visual') ?? 'null'));
  /**
   * Toque e clique chegam ao navegador antes do `click` que eles produzem:
   * a ordem só é conferida depois que a lista refletir a esperada.
   */
  const esperarOrdem = esperada => page.waitForFunction(ordem =>
    [...document.querySelectorAll('#colunas-lista .coluna-opcao')].map(item => item.dataset.colunaItem).join() === ordem.join(), esperada);
  const primeiroId = () => page.locator('#corpo-biblioteca tr[data-id]').first().getAttribute('data-id');
  const conferirGrade = async (esperada, id) => {
    const alvo = id ?? await primeiroId();
    assert.deepEqual(await ordemCabecalho(), ['selecao', ...esperada], 'cabeçalho');
    assert.deepEqual(await ordemLinha(alvo), ['selecao', ...esperada], `células de ${alvo}`);
  };
  /** Valor announced pela divisória; converge no quadro seguinte à mudança. */
  const esperarLargura = (nome, valor) => page.waitForFunction(([n, v]) =>
    Number(document.querySelector(`th[data-coluna="${n}"] [role="separator"]`)?.getAttribute('aria-valuenow')) === v, [nome, valor]);
  const mover = async (nome, direcao) => {
    await page.locator(`#colunas-lista [data-coluna-item="${nome}"] [data-direcao="${direcao}"]`).click();
  };
  /** Arrasta a alça de uma coluna até passar do meio de outra. */
  const arrastar = async (origem, destino, { depois = true, passos = 8 } = {}) => {
    const a = await page.locator(`#colunas-lista [data-coluna-item="${origem}"] .coluna-alca`).boundingBox();
    const b = await page.locator(`#colunas-lista [data-coluna-item="${destino}"]`).boundingBox();
    const y = depois ? b.y + b.height * 0.8 : b.y + b.height * 0.2;
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + a.width / 2, y, { steps: passos });
    await page.mouse.up();
  };

  /* ------------------------------------------------------------- cenários */

  await teste('Painel: uma linha por coluna com visibilidade, alça e botões; seleção fixa; grade e painel na mesma ordem', async () => {
    await irParaBiblioteca();
    await abrirPainel();
    assert.deepEqual(await ordemPainel(), ORDEM_PADRAO);
    assert.deepEqual(await page.locator('#colunas-lista .coluna-opcao').first().locator('label').innerText(), 'Vídeo');
    assert.equal(await page.locator('#colunas-lista input[type="checkbox"]').count(), 7, 'só Vídeo não tem caixa: está sempre visível');
    assert.equal(await page.locator('#colunas-lista .coluna-alca').count(), 8);
    assert.deepEqual(await page.locator('#colunas-lista .coluna-mover').count(), 16);
    // Extremos desabilitados; "Restaurar ordem" só age quando há o que restaurar.
    assert.equal(await page.locator('#colunas-lista [data-coluna-item="titulo"] [data-direcao="cima"]').isDisabled(), true);
    assert.equal(await page.locator('#colunas-lista [data-coluna-item="titulo"] [data-direcao="baixo"]').isEnabled(), true);
    assert.equal(await page.locator('#colunas-lista [data-coluna-item="resumo-estado"] [data-direcao="baixo"]').isDisabled(), true);
    assert.equal(await page.locator('#restaurar-ordem').isDisabled(), true);
    assert.equal(await page.locator('#colunas-lista .coluna-alca').first().getAttribute('aria-hidden'), 'true', 'a alça é decorativa; os botões são o caminho acessível');
    assert.equal(await page.getByRole('button', { name: 'Mover Canal para cima' }).count(), 1);
    await conferirGrade(ORDEM_PADRAO);
    await page.screenshot({ path: join(evidencia, 'ordem-colunas-01-painel.png') });
  });

  await teste('Botões mover para cima/baixo: teclado, foco acompanha a coluna, extremos desabilitam, preferência gravada', async () => {
    await irParaBiblioteca();
    await abrirPainel();
    const botao = page.getByRole('button', { name: 'Mover Canal para cima' });
    await botao.focus();
    await page.keyboard.press('Enter');
    assert.deepEqual(await ordemPainel(), ['canal', 'titulo', 'duracao', 'adicionado', 'estado', 'resumo', 'resumo-em', 'resumo-estado']);
    await conferirGrade(['canal', 'titulo', 'duracao', 'adicionado', 'estado', 'resumo', 'resumo-em', 'resumo-estado']);
    assert.equal(await page.locator('#colunas-lista [data-coluna-item="canal"] [data-direcao="cima"]').isDisabled(), true, 'no topo, "para cima" desabilita');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Mover Canal para baixo', 'o foco ficou na coluna movida, no botão que ainda age');
    assert.equal(await page.locator('#restaurar-ordem').isEnabled(), true);
    assert.deepEqual((await preferencia()).ordemColunas, ['canal', 'titulo', 'duracao', 'adicionado', 'estado', 'resumo', 'resumo-em', 'resumo-estado']);

    // Espaço também move; "Conteúdo do resumo" desce um lugar (passa "Resumo em")…
    const baixo = page.getByRole('button', { name: 'Mover Conteúdo do resumo para baixo' });
    await baixo.focus();
    await page.keyboard.press('Space');
    assert.deepEqual(await ordemPainel(), ['canal', 'titulo', 'duracao', 'adicionado', 'estado', 'resumo-em', 'resumo', 'resumo-estado']);
    // …e, mais um passo, vai para o fim (passa "Situação do resumo").
    await page.keyboard.press('Space');
    assert.deepEqual(await ordemPainel(), ['canal', 'titulo', 'duracao', 'adicionado', 'estado', 'resumo-em', 'resumo-estado', 'resumo']);
    // No fim, "para baixo" desabilita e o foco passa para o botão que ainda age.
    assert.equal(await page.locator('#colunas-lista [data-coluna-item="resumo"] [data-direcao="baixo"]').isDisabled(), true);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Mover Conteúdo do resumo para cima');
    // Clique também vale (toque e mouse chegam ao mesmo botão).
    await mover('duracao', 'baixo');
    await mover('duracao', 'baixo');
    assert.deepEqual(await ordemPainel(), ['canal', 'titulo', 'adicionado', 'estado', 'duracao', 'resumo-em', 'resumo-estado', 'resumo']);
    await conferirGrade(['canal', 'titulo', 'adicionado', 'estado', 'duracao', 'resumo-em', 'resumo-estado', 'resumo']);
    await page.screenshot({ path: join(evidencia, 'ordem-colunas-02-movida.png') });
  });

  await teste('Arrastar pela alça (mouse): a coluna troca de lugar, a ordem é gravada e a lista não perde o controle', async () => {
    await irParaBiblioteca();
    await abrirPainel();
    const antes = await ordemPainel();
    await arrastar('duracao', 'estado');
    const depois = await ordemPainel();
    assert.notDeepEqual(depois, antes, 'o arraste mudou a ordem');
    assert.equal(depois.indexOf('duracao'), depois.indexOf('estado') + 1, 'Duração passou Estado');
    assert.deepEqual([...depois].sort(), [...ORDEM_PADRAO].sort(), 'nenhuma coluna se perdeu');
    await conferirGrade(depois);
    assert.deepEqual((await preferencia()).ordemColunas, depois);
    assert.equal(await page.locator('#colunas-lista .arrastando').count(), 0, 'o arraste terminou');

    // Arrastar para cima de outra coluna.
    const atual = await ordemPainel();
    const alvo = atual[atual.indexOf('duracao') - 2];
    await arrastar('duracao', alvo, { depois: false });
    const final = await ordemPainel();
    assert.equal(final.indexOf('duracao'), final.indexOf(alvo) - 1, 'Duração foi para antes da coluna alvo');
    await conferirGrade(final);
    await page.screenshot({ path: join(evidencia, 'ordem-colunas-03-arrastada.png') });
  });

  await teste('Arrastar por toque em tela estreita (390×844): a alça responde ao dedo; os botões continuam utilizáveis', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await irParaBiblioteca();
    await abrirPainel();
    const cdp = await context.newCDPSession(page);
    const a = await page.locator('#colunas-lista [data-coluna-item="canal"] .coluna-alca').boundingBox();
    const b = await page.locator('#colunas-lista [data-coluna-item="duracao"]').boundingBox();
    assert.ok(a && b && a.y + a.height < 844, 'a lista está na tela');
    const x = a.x + a.width / 2, y0 = a.y + a.height / 2, y1 = b.y + b.height * 0.85;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
    for (let passo = 1; passo <= 6; passo++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + ((y1 - y0) * passo) / 6 }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await esperarOrdem(['titulo', 'duracao', 'canal', 'adicionado', 'estado', 'resumo', 'resumo-em', 'resumo-estado']);
    assert.deepEqual(await ordemPainel(), ['titulo', 'duracao', 'canal', 'adicionado', 'estado', 'resumo', 'resumo-em', 'resumo-estado'], 'Canal passou Duração com o dedo');
    assert.equal(await page.locator('#colunas-lista .arrastando').count(), 0, 'o arraste terminou');
    await conferirGrade(['titulo', 'duracao', 'canal', 'adicionado', 'estado', 'resumo', 'resumo-em', 'resumo-estado']);
    // Toque no botão também move.
    await page.locator('#colunas-lista [data-coluna-item="adicionado"] [data-direcao="cima"]').tap();
    await esperarOrdem(['titulo', 'duracao', 'adicionado', 'canal', 'estado', 'resumo', 'resumo-em', 'resumo-estado']);
    assert.deepEqual(await ordemPainel(), ['titulo', 'duracao', 'adicionado', 'canal', 'estado', 'resumo', 'resumo-em', 'resumo-estado']);
    await conferirGrade(['titulo', 'duracao', 'adicionado', 'canal', 'estado', 'resumo', 'resumo-em', 'resumo-estado']);
    const estouro = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(estouro <= 0, `sem rolagem horizontal (${estouro}px)`);
    await page.screenshot({ path: join(evidencia, 'ordem-colunas-04-toque-estreita.png') });
  });

  await teste('Arraste cancelado (toque cancelado pelo sistema) devolve a coluna ao lugar e não grava nada', async () => {
    await irParaBiblioteca();
    await abrirPainel();
    const cdp = await context.newCDPSession(page);
    const a = await page.locator('#colunas-lista [data-coluna-item="canal"] .coluna-alca').boundingBox();
    const b = await page.locator('#colunas-lista [data-coluna-item="resumo"]').boundingBox();
    const x = a.x + a.width / 2, y0 = a.y + a.height / 2, y1 = b.y + b.height * 0.85;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
    for (let passo = 1; passo <= 6; passo++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + ((y1 - y0) * passo) / 6 }] });
    }
    assert.notDeepEqual(await ordemPainel(), ORDEM_PADRAO, 'durante o arraste a coluna acompanha o dedo');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await esperarOrdem(ORDEM_PADRAO);
    assert.deepEqual(await ordemPainel(), ORDEM_PADRAO, 'cancelado: a coluna voltou');
    assert.equal(await page.locator('#colunas-lista .arrastando').count(), 0);
    await conferirGrade(ORDEM_PADRAO);
    assert.deepEqual((await preferencia()).ordemColunas, ORDEM_PADRAO);
    // Sem arraste pendurado: um toque posterior na alça não move nada sozinho.
    await page.locator('#colunas-lista [data-coluna-item="canal"] .coluna-alca').hover();
    assert.deepEqual(await ordemPainel(), ORDEM_PADRAO);
  });

  await teste('Persistência: navegação entre telas, recarregamento, reabertura do painel e novo contexto', async () => {
    await irParaBiblioteca();
    await abrirPainel();
    await mover('estado', 'cima');
    await mover('estado', 'cima');
    const esperada = ['titulo', 'canal', 'estado', 'duracao', 'adicionado', 'resumo', 'resumo-em', 'resumo-estado'];
    assert.deepEqual(await ordemPainel(), esperada);
    await fecharPainel();

    await page.locator('[data-aba="configuracoes"]').click();
    await page.locator('[data-aba="biblioteca"]').click();
    await conferirGrade(esperada);

    await page.reload();
    await page.locator('#corpo-biblioteca tr[data-id]').first().waitFor();
    await conferirGrade(esperada);
    await abrirPainel();
    assert.deepEqual(await ordemPainel(), esperada, 'o painel reabre na ordem vigente');
    await fecharPainel();

    const estado = await context.storageState();
    const outro = await browser.newContext({ storageState: estado, viewport: { width: 1440, height: 1000 } });
    const outra = await outro.newPage();
    await outra.goto(base + '/#biblioteca');
    await outra.locator('#corpo-biblioteca tr[data-id]').first().waitFor();
    assert.deepEqual(await outra.evaluate(() => [...document.querySelectorAll('.tabela-biblioteca thead th')].map(th => th.dataset.coluna ?? 'selecao')), ['selecao', ...esperada]);
    await outro.close();
  });

  await teste('Ocultar preserva posição e largura; "Restaurar ordem padrão" restaura só a ordem', async () => {
    await irParaBiblioteca();
    await abrirPainel();
    // Largura própria de Canal (pelas divisórias, com o teclado) e posição própria.
    const divisor = page.locator('th[data-coluna="canal"] [role="separator"]');
    await divisor.focus();
    const antes = Number(await divisor.getAttribute('aria-valuenow'));
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await esperarLargura('canal', antes + 20);
    assert.equal(await page.locator('th[data-coluna="canal"]').evaluate(el => Math.round(el.getBoundingClientRect().width)), antes + 20, 'a seta ajusta a largura pelo teclado (10 px por vez)');
    await mover('canal', 'baixo');
    await mover('canal', 'baixo');
    const comCanal = await ordemPainel();
    assert.deepEqual(comCanal, ['titulo', 'duracao', 'adicionado', 'canal', 'estado', 'resumo', 'resumo-em', 'resumo-estado']);
    const largura = (await preferencia()).larguras.canal;

    // Ocultar, mexer na ordem com ela escondida e mostrar de novo.
    await page.locator('#colunas-lista [data-coluna-item="canal"] input').uncheck();
    assert.equal(await page.locator('th[data-coluna="canal"]').isVisible(), false);
    await mover('estado', 'cima');
    await mover('estado', 'cima');
    await mover('estado', 'cima');
    assert.deepEqual(await ordemPainel(), ['titulo', 'estado', 'duracao', 'adicionado', 'canal', 'resumo', 'resumo-em', 'resumo-estado']);
    await page.locator('#colunas-lista [data-coluna-item="canal"] input').check();
    assert.equal(await page.locator('th[data-coluna="canal"]').isVisible(), true);
    await esperarLargura('canal', largura);
    assert.equal(await page.locator('th[data-coluna="canal"]').evaluate(el => Math.round(el.getBoundingClientRect().width)), largura, 'a largura voltou com a coluna');
    assert.deepEqual((await preferencia()).larguras.canal, largura);

    // "Restaurar ordem padrão": só a ordem volta.
    await page.locator('#restaurar-ordem').click();
    assert.deepEqual(await ordemPainel(), ORDEM_PADRAO);
    await conferirGrade(ORDEM_PADRAO);
    assert.equal(await page.locator('#restaurar-ordem').isDisabled(), true);
    const p = await preferencia();
    assert.deepEqual(p.ordemColunas, ORDEM_PADRAO);
    assert.equal(p.colunas.canal, true, 'a visibilidade não mudou');
    assert.equal(p.larguras.canal, largura, 'a largura não mudou');
    await esperarLargura('canal', largura);
  });

  await teste('"Restaurar padrões" volta também a ordem; ordenação, redimensionamento, modos e virtualização continuam valendo', async () => {
    await irParaBiblioteca();
    await abrirPainel();
    await mover('resumo', 'cima');
    await mover('resumo', 'cima');
    await mover('resumo', 'cima');
    await mover('resumo', 'cima');
    await mover('resumo', 'cima');
    const customizada = ['resumo', 'titulo', 'canal', 'duracao', 'adicionado', 'estado', 'resumo-em', 'resumo-estado'];
    assert.deepEqual(await ordemPainel(), customizada);
    await conferirGrade(customizada);

    // Ordenação por um cabeçalho que mudou de lugar.
    const consulta = page.waitForRequest(r => r.url().includes('/api/biblioteca?') && r.url().includes('ordenacao=duracao'));
    await page.locator('th[data-ordenacao="duracao"] button').click();
    await consulta;
    assert.equal(await page.locator('th[data-ordenacao="duracao"]').getAttribute('aria-sort'), 'ascending');
    const ids = [];
    for (let cursor = null; ;) {
      const pagina = await req(`/api/biblioteca?ordenacao=duracao&ordenacaoDirecao=asc&limite=500${cursor ? `&cursor=${cursor}` : ''}`);
      ids.push(...pagina.itens.map(v => v.id));
      cursor = pagina.proximoCursor;
      if (!cursor) break;
    }
    assert.equal(ids.length, TOTAL);
    await page.waitForFunction(id => document.querySelector('#corpo-biblioteca tr[data-id]')?.dataset.id === id, ids[0]);
    await conferirGrade(customizada, ids[0]);

    // Redimensionar pela divisória (mouse).
    const th = page.locator('th[data-coluna="canal"]');
    const caixa = await th.locator('[role="separator"]').boundingBox();
    const largura = await th.evaluate(el => Math.round(el.getBoundingClientRect().width));
    await page.mouse.move(caixa.x + caixa.width / 2, caixa.y + caixa.height / 2);
    await page.mouse.down();
    await page.mouse.move(caixa.x + caixa.width / 2 + 40, caixa.y + caixa.height / 2, { steps: 4 });
    await page.mouse.up();
    await page.waitForFunction(w => Math.round(document.querySelector('th[data-coluna="canal"]').getBoundingClientRect().width) === w, largura + 40);

    // Modos: a altura da linha muda, a ordem fica.
    await page.locator('button[data-modo="compacto"]').click();
    assert.equal(await page.locator('#corpo-biblioteca tr[data-id]').first().evaluate(el => Math.round(el.getBoundingClientRect().height)), 64);
    await conferirGrade(customizada, ids[0]);
    await page.locator('button[data-modo="ampliado"]').click();

    // Virtualização: rolar até o fim carrega a página seguinte, na ordem certa.
    await page.evaluate(() => { const v = document.querySelector('#biblioteca-viewport'); v.scrollTop = v.scrollHeight; });
    await page.waitForFunction(t => document.querySelector('#biblioteca-viewport').dataset.carregados === String(t), TOTAL);
    await page.waitForFunction(id => [...document.querySelectorAll('#corpo-biblioteca tr[data-id]')].at(-1)?.dataset.id === id, ids.at(-1));
    await conferirGrade(customizada, ids.at(-1));

    // Sem arraste de cabeçalho: arrastar o cabeçalho não muda a ordem.
    const titulo = await page.locator('th[data-coluna="canal"] button').boundingBox();
    await page.mouse.move(titulo.x + titulo.width / 2, titulo.y + titulo.height / 2);
    await page.mouse.down();
    await page.mouse.move(titulo.x + titulo.width / 2 + 260, titulo.y + titulo.height / 2 + 180, { steps: 5 });
    await page.mouse.up();
    assert.deepEqual(await ordemCabecalho(), ['selecao', ...customizada], 'arrastar o cabeçalho não reordena');

    // "Restaurar padrões" volta tudo, inclusive a ordem.
    await page.locator('#restaurar-visualizacao').click();
    assert.deepEqual(await ordemPainel(), ORDEM_PADRAO);
    await conferirGrade(ORDEM_PADRAO);
    assert.deepEqual((await preferencia()).larguras, {});
  });

  await teste('Preferência corrompida: colunas desconhecidas e repetidas são ignoradas, o que falta volta ao fim', async () => {
    await page.evaluate(() => localStorage.setItem('contextflow.biblioteca.visual', JSON.stringify({
      ordemColunas: ['canal', 'canal', 'nao-existe', 42, 'resumo'],
      colunas: { canal: false, titulo: false, resumo: 'sim' },
      larguras: { canal: 5000, resumo: -3 },
    })));
    await irParaBiblioteca({ limpar: false });
    // "Resumo em" não existia quando a ordem foi gravada: entra no lugar padrão, logo depois de "Conteúdo do resumo".
    assert.deepEqual(await ordemCabecalho(), ['selecao', 'canal', 'resumo', 'resumo-em', 'titulo', 'duracao', 'adicionado', 'estado', 'resumo-estado']);
    assert.equal(await page.locator('th[data-coluna="canal"]').isVisible(), false, 'a visibilidade válida vale');
    assert.equal(await page.locator('th[data-coluna="titulo"]').isVisible(), true, 'Vídeo nunca some');
    assert.equal(await page.locator('th[data-coluna="resumo"]').isVisible(), true, 'valor não booleano é ignorado');
    await conferirGrade(['canal', 'resumo', 'resumo-em', 'titulo', 'duracao', 'adicionado', 'estado', 'resumo-estado']);
    await page.evaluate(() => localStorage.removeItem('contextflow.biblioteca.visual'));
  });

  await teste('Mover preserva seleção, posição da lista, virtualização, leitura e modos', async () => {
    await irParaBiblioteca();
    const estado = () => page.evaluate(() => {
      const v = document.querySelector('#biblioteca-viewport');
      const linhas = [...document.querySelectorAll('#corpo-biblioteca tr[data-id]')];
      return { topo: v.scrollTop, primeiro: linhas[0]?.dataset.id ?? null, desenhadas: linhas.length,
        ids: linhas.map(tr => tr.dataset.id),
        selecionadas: linhas.filter(tr => tr.classList.contains('selecionada')).map(tr => tr.dataset.id) };
    });
    const doTopo = (await estado()).primeiro;

    /** Dois quadros: o virtualizador redesenha a janela no quadro seguinte ao scroll. */
    const assentar = () => page.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))));

    // Janela virtual no meio da lista: só as linhas em torno são desenhadas.
    await page.evaluate(() => { const v = document.querySelector('#biblioteca-viewport'); v.scrollTop = 120 * 136; });
    await page.waitForFunction(id => document.querySelector('#corpo-biblioteca tr[data-id]')?.dataset.id !== id, doTopo);
    await assentar();
    const meio = await estado();
    assert.ok(meio.desenhadas > 5 && meio.desenhadas < 60, `janela virtual: ${meio.desenhadas} linhas de ${TOTAL}`);
    // Duas linhas já inteiramente visíveis: marcá-las não rola a lista (o
    // clique em linha fora da tela rolaria, e o teste mede a posição).
    const visiveis = await page.evaluate(() => {
      const v = document.querySelector('#biblioteca-viewport').getBoundingClientRect();
      return [...document.querySelectorAll('#corpo-biblioteca tr[data-id]')]
        .filter(tr => { const r = tr.getBoundingClientRect(); return r.top >= v.top + 38 && r.bottom <= v.bottom; })
        .map(tr => tr.dataset.id);
    });
    assert.ok(visiveis.length >= 3, `linhas inteiras na tela: ${visiveis.length}`);
    const [a, b] = [visiveis[0], visiveis[2]];
    for (const id of [a, b]) await page.locator(`#corpo-biblioteca tr[data-id="${id}"] input[type="checkbox"]`).check();
    await assentar();
    const antes = await estado();
    assert.equal(antes.topo, 120 * 136, 'marcar não rolou a lista');
    assert.deepEqual(antes.selecionadas, [a, b]);
    assert.match(await page.locator('#contador-selecao').innerText(), /^2 selecionados/);

    await abrirPainel();
    await mover('canal', 'baixo');
    await mover('canal', 'baixo');
    const esperada = ['titulo', 'duracao', 'adicionado', 'canal', 'estado', 'resumo', 'resumo-em', 'resumo-estado'];
    assert.deepEqual(await ordemPainel(), esperada);
    await conferirGrade(esperada, a);
    await assentar();
    const depois = await estado();
    assert.equal(depois.topo, antes.topo, 'a posição da lista não mudou');
    assert.equal(depois.primeiro, antes.primeiro, 'a janela virtual continuou no mesmo lugar');
    assert.deepEqual(depois.selecionadas, [a, b], 'a seleção ficou');
    assert.match(await page.locator('#contador-selecao').innerText(), /^2 selecionados/);

    // Leitura: o painel abre com o resumo do vídeo e fechar não mexe na lista.
    await page.locator(`#corpo-biblioteca tr[data-id="${a}"] .abrir-painel`).click();
    await page.locator('#painel-leitura').waitFor({ state: 'visible' });
    await page.waitForFunction(t => document.querySelector('#painel-titulo').textContent.trim() === t, `Vídeo ${a.slice(-3)}`);
    await page.waitForFunction(t => document.querySelector('#painel-resumo').textContent.includes(t), `Resumo do vídeo ${Number(a.slice(-3))}.`);
    await page.locator('#fechar-painel').click();
    await page.locator('#painel-leitura').waitFor({ state: 'hidden' });
    await assentar();
    const aposLeitura = await estado();
    assert.equal(aposLeitura.topo, antes.topo);
    assert.deepEqual(aposLeitura.selecionadas, [a, b]);

    // Modos: no topo da lista, a primeira linha fica visível nos dois.
    await page.evaluate(() => { document.querySelector('#biblioteca-viewport').scrollTop = 0; });
    await page.waitForFunction(id => document.querySelector('#corpo-biblioteca tr[data-id]')?.dataset.id === id, doTopo);
    await page.locator('button[data-modo="compacto"]').click();
    assert.equal(await page.locator('#corpo-biblioteca tr[data-id]').first().evaluate(el => Math.round(el.getBoundingClientRect().height)), 64);
    await conferirGrade(esperada, doTopo);
    assert.match(await page.locator('#contador-selecao').innerText(), /^2 selecionados/);
    await page.locator('button[data-modo="ampliado"]').click();
    await conferirGrade(esperada, doTopo);

    // De volta ao meio: as linhas marcadas continuam marcadas.
    await page.evaluate(topo => { document.querySelector('#biblioteca-viewport').scrollTop = topo; }, antes.topo);
    await page.waitForFunction(id => document.querySelector('#corpo-biblioteca tr[data-id]')?.dataset.id === id, antes.primeiro);
    assert.deepEqual((await estado()).selecionadas, [a, b]);
    await page.locator('#limpar-selecao').click();
    await page.screenshot({ path: join(evidencia, 'ordem-colunas-05-selecao-preservada.png') });
  });

  await teste('Cartão de acompanhamento com trabalho ativo não cobre o painel: 1440×1000 e 390×844', async () => {
    /** Controles do painel cobertos pelo cartão ou por outro elemento. */
    const cobertos = seletor => page.evaluate(sel => {
      const cartao = document.querySelector('#cartao-acompanhamento').getBoundingClientRect();
      return [...document.querySelectorAll(sel)].filter(el => {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) return false;
        const peloCartao = cartao.width > 0 && r.left < cartao.right && r.right > cartao.left && r.top < cartao.bottom && r.bottom > cartao.top;
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        const topo = x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight ? document.elementFromPoint(x, y) : null;
        return peloCartao || (topo && !el.contains(topo) && !topo.contains(el));
      }).map(el => el.getAttribute('aria-label') || el.textContent.trim() || el.className);
    }, seletor);
    try {
      await irParaBiblioteca();
      // Lote pela interface: o trabalho fica retido no duplo e o cartão aparece.
      await page.locator('#abrir-adicionar-link').click();
      await page.locator('#dialogo-adicionar').waitFor({ state: 'visible' });
      if (!(await page.locator('#urls-lote-biblioteca').isVisible())) await page.locator('#painel-lote-biblioteca summary').click();
      await page.locator('#urls-lote-biblioteca').fill(['https://youtu.be/ordemret001', 'https://youtu.be/ordemret002', 'https://youtu.be/ordemret003'].join('\n'));
      await page.locator('#formulario-lote-biblioteca button').click();
      await page.locator('#dialogo-adicionar').waitFor({ state: 'hidden' });
      await page.locator('#cartao-acompanhamento').waitFor({ state: 'visible' });
      const itens = await page.locator('#acompanhamento-lista .acompanhamento-item').count();
      assert.ok(itens >= 1, 'o cartão acompanha o lote');
      assert.equal(await (await req('/api/trabalhos?raizes=1&limite=5')).itens.some(t => !['concluido', 'falhou', 'cancelado'].includes(t.estado)), true, 'o trabalho está ativo');

      for (const [largura, altura] of [[1440, 1000], [390, 844]]) {
        await page.setViewportSize({ width: largura, height: altura });
        await abrirPainel();
        await page.locator('#painel-colunas').scrollIntoViewIfNeeded();
        assert.equal(await page.locator('#cartao-acompanhamento').isHidden(), true, `${largura}px: com o painel aberto, o cartão sai da frente`);
        assert.deepEqual(await cobertos('#painel-colunas button, #painel-colunas input, #painel-colunas .coluna-alca'), [], `${largura}px: nenhum controle do painel coberto`);
        // Os botões continuam alcançáveis com o cartão presente na tela.
        await mover('canal', 'baixo');
        assert.deepEqual(await ordemPainel(), ['titulo', 'duracao', 'canal', 'adicionado', 'estado', 'resumo', 'resumo-em', 'resumo-estado']);
        await mover('canal', 'cima');
        await page.screenshot({ path: join(evidencia, `ordem-colunas-06-cartao-${largura}.png`) });
        await fecharPainel();
        assert.equal(await page.locator('#cartao-acompanhamento').isVisible(), true, `${largura}px: o cartão volta ao fechar o painel`);
        assert.equal(await page.locator('#acompanhamento-lista .acompanhamento-item').count(), itens, 'com o mesmo conteúdo');

        // O painel de filtros segue a mesma regra.
        await page.locator('#abrir-filtros').click();
        await page.locator('#painel-filtros').waitFor({ state: 'visible' });
        assert.equal(await page.locator('#cartao-acompanhamento').isHidden(), true, `${largura}px: filtros abertos, cartão fora da frente`);
        assert.deepEqual(await cobertos('#painel-filtros select, #painel-filtros input, #painel-filtros button'), []);
        await page.locator('#abrir-filtros').click();
        assert.equal(await page.locator('#cartao-acompanhamento').isVisible(), true);
        const estouro = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        assert.ok(estouro <= 0, `${largura}px: sem rolagem horizontal (${estouro}px)`);
      }
    } finally {
      soltarRetido();
    }
    // O lote termina e o cartão sai da tela para os cenários seguintes.
    await page.waitForFunction(async () => {
      const j = await (await fetch('/api/trabalhos?raizes=1&limite=5')).json();
      return j.dados.itens.every(t => ['concluido', 'falhou', 'cancelado'].includes(t.estado));
    });
    if (await page.locator('#acompanhamento-fechar').isVisible()) await page.locator('#acompanhamento-fechar').click();
    await page.locator('#cartao-acompanhamento').waitFor({ state: 'hidden' });
  });

  await teste('Nenhuma exceção JavaScript na página', async () => {
    assert.deepEqual(erros, []);
  });

  console.log(`\n${total - falhas.length}/${total} cenários de ordem das colunas aprovados. Vídeos e resumos inseridos direto no banco; não é serviço/modelo real.`);
  console.log(`evidências: ${evidencia}`);
} finally {
  await browser?.close();
  await app.encerrar();
}
process.exit(falhas.length ? 1 : 0);
