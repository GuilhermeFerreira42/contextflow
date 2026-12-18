/**
 * Filtro de situação do resumo (SPEC f6-regressao-estilos-filtros-colunas-importacoes, item 1)
 * em Chromium real via Playwright.
 *
 * Aplicação e SQLite descartáveis; os resumos entram direto nas tabelas (versões
 * e linhas legadas). Nenhum serviço, modelo ou YouTube real. Evidências
 * (capturas) vão para `CONTEXTFLOW_EVIDENCIAS` ou para a pasta temporária.
 *
 * Execução: `npm run test:e2e:filtro-situacao`
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { RepositorioBibliotecaSqlite } from '../../src/motor/src/modulos/biblioteca/repositorio-sqlite.ts';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
mkdirSync(join(raiz, 'testes/.tmp'), { recursive: true });
const pasta = mkdtempSync(join(raiz, 'testes/.tmp/filtro-situacao-'));
const evidencia = resolve(process.env.CONTEXTFLOW_EVIDENCIAS ?? pasta);
mkdirSync(evidencia, { recursive: true });
const dormir = ms => new Promise(ok => setTimeout(ok, ms));

/* ------------------------------------------------------------- aplicação */

const app = criarAplicacao(carregarConfig({ ...process.env, CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste' }));
app.iniciarPersistencia();
await new Promise(ok => app.servidor.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${app.servidor.address().port}`;
const req = async caminho => {
  const r = await fetch(base + caminho);
  const j = await r.json();
  if (!j.ok) throw new Error(`${j.erro?.codigo}: ${j.erro?.mensagem}`);
  return j.dados;
};

/* ----------------------------------------------------------------- dados */

const TOTAL = 620; // mais de uma página (a grade carrega 500 por vez)
const CANAIS = ['Canal Alfa', 'Canal Beta'];
const SITUACOES = ['pronto', 'gerando', 'falhou', 'sem-resumo'];
const ROTULOS = { pronto: 'Pronto', gerando: 'Gerando', falhou: 'Falhou', 'sem-resumo': 'Sem resumo' };
const dados = [];
{
  const bd = app.banco.db;
  const repo = new RepositorioBibliotecaSqlite(bd);
  const versao = (id, videoId, estado, texto) => bd.prepare(`INSERT INTO resumos_versoes
    (id,video_id,estilo,revisao_instrucoes,revisao_transcricao,provedor,modelo,texto,estado,erro,trabalho_id,criado_em,atualizado_em)
    VALUES(?,?,'bullets','v1','t1','teste','modelo',?,?,?,NULL,'2026-02-01T00:00:00.000Z','2026-02-01T00:00:00.000Z')`)
    .run(id, videoId, texto, estado, estado === 'erro' ? 'Falha controlada.' : null);
  /** Linha legada (tabela `resumos`): o que existia antes das versões por estilo. */
  const legado = (videoId, estado, texto) => bd.prepare('INSERT INTO resumos VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(videoId, 'teste', 'modelo', 'v1', 't1', texto, estado, estado === 'erro' ? 'Falha controlada.' : null, '2026-02-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z');
  for (let i = 0; i < TOTAL; i++) {
    const id = `massa-${String(i).padStart(3, '0')}`;
    const yt = `m${String(i).padStart(10, '0')}`;
    const criadoEm = new Date(Date.UTC(2026, 0, 1 + (i * 7) % 28, (i * 13) % 24, (i * 29) % 60)).toISOString();
    const video = {
      id, youtubeId: yt, titulo: `Vídeo ${String(i).padStart(3, '0')}`, canalId: `canal-${i % 2}`, canalNome: CANAIS[i % 2],
      duracaoSegundos: 120, url: `https://youtu.be/${yt}`, miniaturaUrl: null, publicadoEm: null,
      estado: 'pronto', criadoEm, atualizadoEm: criadoEm,
    };
    repo.inserirSincrono(video);
    // 31 de cada situação "com resumo"/"gerando"/"falhou"; o resto (527) sem resumo:
    // o recorte mais comum tem mais de uma página.
    const sorteio = i % 20;
    const situacao = sorteio === 0 ? 'pronto' : sorteio === 1 ? 'gerando' : sorteio === 2 ? 'falhou' : 'sem-resumo';
    if (situacao === 'pronto') { versao(`v-${i}`, id, 'pronto', `Resumo do vídeo ${i}.`); legado(id, 'pronto', `Resumo do vídeo ${i}.`); }
    else if (situacao === 'gerando') versao(`v-${i}`, id, 'processando', null); // só na tabela de versões
    else if (situacao === 'falhou') legado(id, 'erro', null);
    dados.push({ ...video, situacao, rotulo: ROTULOS[situacao], temResumo: situacao === 'pronto' });
  }
}
const porId = id => dados.find(d => d.id === id);
/** Conjunto esperado, calculado aqui a partir dos mesmos dados. */
const esperado = filtro => dados.filter(d => (!filtro.situacoes?.length || filtro.situacoes.includes(d.situacao))
  && (!filtro.canalId || d.canalId === filtro.canalId)
  && (filtro.temResumo === undefined || d.temResumo === filtro.temResumo)
  && (!filtro.busca || d.titulo.toLowerCase().includes(filtro.busca.toLowerCase()))).map(d => d.id);
const ordemDaApi = async parametros => {
  const ids = [];
  let cursor = null;
  do {
    const q = new URLSearchParams({ limite: '500', ...parametros });
    if (cursor) q.set('cursor', cursor);
    const pagina = await req(`/api/biblioteca?${q}`);
    ids.push(...pagina.itens.map(v => v.id));
    cursor = pagina.proximoCursor;
  } while (cursor);
  return ids;
};

/* ------------------------------------------------------------------ teste */

let browser, page;
const falhas = [], erros = [];
let total = 0;
const teste = async (nome, fn) => {
  total++;
  try { await fn(); console.log(`PASS ${nome}`); }
  catch (e) { falhas.push(nome); console.error(`FAIL ${nome}: ${e.stack}`); await page.screenshot({ path: join(evidencia, `filtro-situacao-falha-${total}.png`) }).catch(() => {}); }
  finally {
    await page.unrouteAll().catch(() => {});
    await page.setViewportSize({ width: 1440, height: 1000 }).catch(() => {});
  }
};

try {
  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', hasTouch: true });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => erros.push(e.message));

  /* ---------------------------------------------------------- utilidades */

  const consultas = [];
  page.on('request', r => {
    const u = new URL(r.url());
    if (u.pathname === '/api/biblioteca') consultas.push(u.searchParams);
  });
  const ultimaConsulta = () => consultas.at(-1);

  /** Biblioteca em estado limpo: `goto` só mudaria o hash; o recarregamento é explícito. */
  const irParaBiblioteca = async ({ catalogo = true } = {}) => {
    await page.goto(base + '/#biblioteca');
    await page.reload();
    await page.waitForFunction(() => {
      const v = document.querySelector('#biblioteca-viewport');
      return v?.getAttribute('aria-busy') === 'false' && document.querySelector('#corpo-biblioteca tr[data-id]');
    });
    if (catalogo) await page.locator('#filtro-situacoes-opcoes input[value="pronto"]').waitFor({ state: 'attached' });
  };
  const abrirFiltros = async () => {
    if (await page.locator('#painel-filtros').isHidden()) await page.locator('#abrir-filtros').click();
    await page.locator('#painel-filtros').waitFor({ state: 'visible' });
  };
  const esperarTotal = n => page.waitForFunction(t => {
    const v = document.querySelector('#biblioteca-viewport');
    return v?.dataset.total === String(t) && v.getAttribute('aria-busy') === 'false';
  }, n);
  /** Executa a ação que recarrega a lista e espera a consulta e o total. */
  const aplicar = async (acao, totalEsperado) => {
    const resposta = page.waitForResponse(r => r.url().includes('/api/biblioteca?') && r.status() === 200);
    await acao();
    await resposta;
    await esperarTotal(totalEsperado);
  };
  const marcadas = () => page.evaluate(() => [...document.querySelectorAll('#filtro-situacoes-opcoes input[type="checkbox"]:checked')].map(c => c.value));
  /** Marca/desmarca uma situação e espera a lista recarregada com o novo conjunto. */
  const marcar = async (id, marcado = true) => {
    const resposta = page.waitForResponse(r => r.url().includes('/api/biblioteca?') && r.status() === 200);
    await page.locator(`#filtro-situacoes-opcoes input[value="${id}"]`).setChecked(marcado);
    await resposta;
    await esperarTotal(esperado({ situacoes: await marcadas() }).length);
  };
  /** Selos das linhas desenhadas: [id, texto, estado visual]. */
  const selosNaTela = () => page.evaluate(() => [...document.querySelectorAll('#corpo-biblioteca tr[data-id]')].map(tr => {
    const selo = tr.querySelector('td[data-coluna="resumo-estado"] .selo');
    return [tr.dataset.id, selo?.textContent.trim() ?? null, selo?.dataset.estado ?? null];
  }));
  const conferirSelos = async () => {
    const selos = await selosNaTela();
    assert.ok(selos.length > 0, 'há linhas desenhadas');
    for (const [id, texto, estado] of selos) {
      assert.equal(texto, porId(id).rotulo, `selo de ${id} é o rótulo do motor`);
      assert.equal(estado, { pronto: 'pronto', gerando: 'processando', falhou: 'erro', 'sem-resumo': 'sem' }[porId(id).situacao]);
    }
    return selos;
  };
  /** Rola até o fim: a grade carrega a página seguinte e a última linha é a última do conjunto. */
  const irAoFim = async (ultimoId, totalDoFiltro) => {
    await page.evaluate(() => { const v = document.querySelector('#biblioteca-viewport'); v.scrollTop = v.scrollHeight; });
    await page.waitForFunction(t => document.querySelector('#biblioteca-viewport').dataset.carregados === String(t), totalDoFiltro);
    await page.waitForFunction(id => [...document.querySelectorAll('#corpo-biblioteca tr[data-id]')].at(-1)?.dataset.id === id, ultimoId);
  };
  const chips = () => page.locator('#chips-filtros .chip-texto').allInnerTexts();

  /* ------------------------------------------------------------- cenários */

  await teste('Catálogo do motor: quatro situações como caixas de seleção, nada marcado; o selo da grade é o valor da lista', async () => {
    await irParaBiblioteca();
    assert.equal(await page.locator('#limpar-filtros').isHidden(), true, 'sem filtro, não há o que limpar');
    await abrirFiltros();
    assert.deepEqual(await page.locator('#filtro-situacoes-opcoes label').allInnerTexts(), ['Pronto', 'Gerando', 'Falhou', 'Sem resumo']);
    assert.equal(await page.locator('#filtro-situacoes-opcoes input[type="checkbox"]').count(), 4);
    assert.deepEqual(await marcadas(), []);
    assert.equal(await page.locator('#chips-filtros').isHidden(), true);
    assert.equal(await page.locator('#filtro-situacoes-erro').isHidden(), true);
    // O texto do selo é exatamente o `situacaoResumo` que a API devolveu.
    const itens = (await req('/api/biblioteca?limite=500')).itens;
    const selos = await conferirSelos();
    for (const [id, texto] of selos) assert.equal(texto, itens.find(v => v.id === id).situacaoResumo);
    assert.deepEqual([...new Set(itens.map(v => v.situacaoResumo))].sort(), ['Falhou', 'Gerando', 'Pronto', 'Sem resumo']);
    await page.screenshot({ path: join(evidencia, 'filtro-situacao-01-catalogo.png') });
  });

  await teste('Múltipla: marcar e desmarcar soma e subtrai conjuntos; a consulta leva os ids; chips, contador e Limpar filtros acompanham', async () => {
    await irParaBiblioteca();
    await abrirFiltros();
    await marcar('gerando');
    assert.equal(ultimaConsulta().get('situacoes'), 'gerando');
    assert.deepEqual(await chips(), ['Situação: Gerando']);
    assert.equal(await page.locator('#filtros-ativos').innerText(), '1');
    assert.equal(await page.locator('#limpar-filtros').isVisible(), true);
    assert.ok((await conferirSelos()).every(([, texto]) => texto === 'Gerando'));

    await marcar('falhou');
    assert.equal(ultimaConsulta().get('situacoes'), 'gerando,falhou');
    assert.deepEqual(await chips(), ['Situação: Gerando', 'Situação: Falhou']);
    assert.equal(await page.locator('#filtros-ativos').innerText(), '2');
    const ids = esperado({ situacoes: ['gerando', 'falhou'] });
    assert.deepEqual([...(await ordemDaApi({ situacoes: 'gerando,falhou' }))].sort(), [...ids].sort());
    assert.ok((await conferirSelos()).every(([, texto]) => texto === 'Gerando' || texto === 'Falhou'));

    await marcar('gerando', false);
    assert.equal(ultimaConsulta().get('situacoes'), 'falhou');
    assert.deepEqual(await chips(), ['Situação: Falhou']);
    assert.ok((await conferirSelos()).every(([, texto]) => texto === 'Falhou'));

    // Todas marcadas = todas as situações, e continua sendo um filtro explícito.
    for (const id of ['pronto', 'gerando', 'sem-resumo']) await marcar(id);
    assert.equal(ultimaConsulta().get('situacoes'), 'pronto,gerando,falhou,sem-resumo');
    assert.equal(await page.locator('#filtros-ativos').innerText(), '4');
    assert.equal((await selosNaTela()).length > 0, true);
    await page.screenshot({ path: join(evidencia, 'filtro-situacao-02-multipla.png') });
  });

  await teste('Combina com canal, disponibilidade e busca; vazio explica o motivo', async () => {
    await irParaBiblioteca();
    await abrirFiltros();
    await marcar('gerando');
    await marcar('falhou');
    const comCanal = esperado({ situacoes: ['gerando', 'falhou'], canalId: 'canal-0' });
    await aplicar(() => page.locator('#filtro-canal').selectOption('canal-0'), comCanal.length);
    assert.equal(ultimaConsulta().get('canalId'), 'canal-0');
    assert.equal(ultimaConsulta().get('situacoes'), 'gerando,falhou');
    assert.deepEqual([...(await ordemDaApi({ situacoes: 'gerando,falhou', canalId: 'canal-0' }))].sort(), [...comCanal].sort());

    // "Com resumo" não tem interseção com Gerando/Falhou: lista vazia com explicação.
    await aplicar(() => page.locator('#filtro-resumo').selectOption('com'), 0);
    assert.equal(await page.locator('#vazio-biblioteca').isVisible(), true);
    assert.equal(await page.locator('#vazio-biblioteca .vazio-titulo').innerText(), 'Nenhum vídeo encontrado');
    assert.match(await page.locator('#vazio-biblioteca .vazio-texto').innerText(), /Nenhum vídeo corresponde aos filtros atuais/);
    assert.deepEqual(await chips(), ['Canal: Canal Alfa', 'Com resumo', 'Situação: Gerando', 'Situação: Falhou']);

    // Sem resumo + as duas situações: só as duas situações.
    await aplicar(() => page.locator('#filtro-resumo').selectOption('sem'), comCanal.length);
    await aplicar(() => page.locator('#filtro-canal').selectOption(''), esperado({ situacoes: ['gerando', 'falhou'] }).length);

    // Busca soma ao recorte.
    const comBusca = esperado({ situacoes: ['gerando', 'falhou'], busca: 'vídeo 01' });
    await page.locator('#busca').fill('Vídeo 01');
    await esperarTotal(comBusca.length);
    assert.equal(ultimaConsulta().get('busca'), 'Vídeo 01');
    assert.equal(ultimaConsulta().get('situacoes'), 'gerando,falhou');
    assert.deepEqual([...(await ordemDaApi({ situacoes: 'gerando,falhou', busca: 'Vídeo 01' }))].sort(), [...comBusca].sort());
  });

  await teste('Vale para o conjunto inteiro: mais de uma página, sem repetir nem pular; ordenação pela coluna com o filtro ativo', async () => {
    await irParaBiblioteca();
    await abrirFiltros();
    await marcar('sem-resumo');
    const ids = esperado({ situacoes: ['sem-resumo'] });
    assert.ok(ids.length > 500, 'o conjunto filtrado tem mais de uma página');
    const daApi = await ordemDaApi({ situacoes: 'sem-resumo' });
    assert.deepEqual([...daApi].sort(), [...ids].sort());
    await irAoFim(daApi.at(-1), ids.length);
    assert.ok((await conferirSelos()).every(([, texto]) => texto === 'Sem resumo'));

    // Ordenar pela coluna "Situação do resumo" com duas situações marcadas.
    await marcar('falhou');
    // Os ids seguem a ordem do catálogo na consulta; a ordem não muda o recorte.
    const filtro = { situacoes: 'falhou,sem-resumo', ordenacao: 'resumo_estado', ordenacaoDirecao: 'asc' };
    await aplicar(() => page.locator('th[data-ordenacao="resumo_estado"] button').click(), esperado({ situacoes: ['sem-resumo', 'falhou'] }).length);
    assert.equal(ultimaConsulta().get('ordenacao'), 'resumo_estado');
    assert.equal(ultimaConsulta().get('situacoes'), 'falhou,sem-resumo');
    const ordenado = await ordemDaApi(filtro);
    assert.deepEqual([...ordenado].sort(), [...esperado({ situacoes: ['sem-resumo', 'falhou'] })].sort());
    // "Falhou" antes de "Sem resumo" em ordem crescente; a primeira e a última linha conferem.
    assert.equal(porId(ordenado[0]).rotulo, 'Falhou');
    assert.equal(porId(ordenado.at(-1)).rotulo, 'Sem resumo');
    await page.waitForFunction(id => document.querySelector('#corpo-biblioteca tr[data-id]')?.dataset.id === id, ordenado[0]);
    await irAoFim(ordenado.at(-1), ordenado.length);
  });

  await teste('Chip remove só a sua situação; Limpar filtros limpa tudo e preserva a seleção', async () => {
    await irParaBiblioteca();
    await abrirFiltros();
    await marcar('pronto');
    await marcar('gerando');
    await page.locator('#busca').fill('Vídeo 0');
    await esperarTotal(esperado({ situacoes: ['pronto', 'gerando'], busca: 'vídeo 0' }).length);

    // A seleção de vídeos é preservada quando os filtros mudam.
    const alvo = (await selosNaTela())[0][0];
    await page.locator(`#corpo-biblioteca tr[data-id="${alvo}"] input[type="checkbox"]`).check();
    assert.match(await page.locator('#contador-selecao').innerText(), /^1 selecionado/);

    await aplicar(() => page.locator('#chips-filtros .chip-remover').first().click(), esperado({ situacoes: ['gerando'], busca: 'vídeo 0' }).length);
    assert.deepEqual(await marcadas(), ['gerando'], 'só a situação do chip saiu');
    assert.equal(await page.locator('#busca').inputValue(), 'Vídeo 0', 'a busca ficou');
    assert.deepEqual(await chips(), ['Situação: Gerando']);
    assert.match(await page.locator('#contador-selecao').innerText(), /^1 selecionado/, 'a seleção ficou');

    await aplicar(() => page.locator('#limpar-filtros').click(), TOTAL);
    assert.deepEqual(await marcadas(), []);
    assert.equal(await page.locator('#busca').inputValue(), '');
    assert.equal(await page.locator('#filtro-resumo').inputValue(), '');
    assert.equal(await page.locator('#limpar-filtros').isHidden(), true);
    assert.equal(await page.locator('#filtros-ativos').isHidden(), true);
    assert.match(await page.locator('#contador-selecao').innerText(), /^1 selecionados? · 620 resultados/, 'a seleção de vídeos tem o próprio Limpar');
    assert.equal(ultimaConsulta().has('situacoes'), false);
    await page.locator('#limpar-selecao').click();
  });

  await teste('Falha ao carregar o catálogo: motivo visível, Tentar de novo recupera, o filtro de disponibilidade continua', async () => {
    let falhar = true;
    await page.route('**/api/biblioteca/situacoes-resumo', r => falhar
      ? r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, erro: { codigo: 'indisponivel', mensagem: 'Catálogo indisponível.' } }) })
      : r.continue());
    await irParaBiblioteca({ catalogo: false });
    await abrirFiltros();
    await page.locator('#filtro-situacoes-erro').waitFor({ state: 'visible' });
    assert.match(await page.locator('#filtro-situacoes-erro').innerText(), /Não foi possível carregar as situações do resumo: Catálogo indisponível/);
    assert.equal(await page.locator('#filtro-situacoes-tentar').isVisible(), true);
    assert.equal(await page.locator('#filtro-situacoes-opcoes input').count(), 0);
    await page.screenshot({ path: join(evidencia, 'filtro-situacao-03-falha-catalogo.png') });
    // O seletor de disponibilidade não depende do catálogo.
    await aplicar(() => page.locator('#filtro-resumo').selectOption('com'), esperado({ temResumo: true }).length);
    assert.equal(ultimaConsulta().has('situacoes'), false);
    await aplicar(() => page.locator('#filtro-resumo').selectOption(''), TOTAL);

    falhar = false;
    await page.locator('#filtro-situacoes-tentar').click();
    await page.locator('#filtro-situacoes-opcoes input[value="pronto"]').waitFor({ state: 'attached' });
    assert.equal(await page.locator('#filtro-situacoes-erro').isHidden(), true);
    assert.equal(await page.locator('#filtro-situacoes-tentar').isHidden(), true);
    await marcar('falhou');
    assert.equal(await page.locator('#filtro-situacoes-erro').isHidden(), true);
  });

  await teste('Motor anterior (sem situação na lista e sem catálogo): selo neutro com explicação, filtro indisponível com motivo', async () => {
    await page.route('**/api/biblioteca/situacoes-resumo', r => r.fulfill({ status: 404, contentType: 'application/json',
      body: JSON.stringify({ ok: false, erro: { codigo: 'nao_encontrado', mensagem: 'Rota não encontrada.' } }) }));
    await page.route(base + '/api/biblioteca?*', async r => {
      const resposta = await fetch(r.request().url());
      const json = await resposta.json();
      for (const v of json.dados.itens) { delete v.situacaoResumo; delete v.situacaoResumoId; } // motor antigo: os campos não existem
      await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(json) });
    });
    await irParaBiblioteca({ catalogo: false });
    await abrirFiltros();
    await page.locator('#filtro-situacoes-erro').waitFor({ state: 'visible' });
    assert.match(await page.locator('#filtro-situacoes-erro').innerText(), /Não foi possível carregar as situações do resumo: Rota não encontrada/);
    const selos = await selosNaTela();
    assert.ok(selos.length > 0 && selos.every(([, texto]) => texto === '—'), 'sem situação informada, o selo não inventa uma classificação');
    const titulo = await page.locator('#corpo-biblioteca tr[data-id] td[data-coluna="resumo-estado"] .selo').first().getAttribute('title');
    assert.match(titulo, /não informa a situação do resumo/);
    await page.screenshot({ path: join(evidencia, 'filtro-situacao-04-motor-anterior.png') });
  });

  await teste('Tela estreita (390×844): filtro utilizável, sem estouro horizontal, teclado e toque', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await irParaBiblioteca();
    await abrirFiltros();
    const caixa = await page.locator('#filtro-situacoes').boundingBox();
    assert.ok(caixa && caixa.x >= 0 && caixa.x + caixa.width <= 390, `o grupo cabe na tela: ${JSON.stringify(caixa)}`);
    await marcar('pronto');
    assert.equal(await page.locator('#chips-filtros .chip-texto').first().innerText(), 'Situação: Pronto');
    // Teclado: espaço alterna a caixa focada.
    await page.locator('#filtro-situacoes-opcoes input[value="gerando"]').focus();
    await aplicar(() => page.keyboard.press('Space'), esperado({ situacoes: ['pronto', 'gerando'] }).length);
    assert.deepEqual(await marcadas(), ['pronto', 'gerando']);
    // Toque: um toque marca a caixa.
    await aplicar(() => page.locator('#filtro-situacoes-opcoes input[value="falhou"]').tap(), esperado({ situacoes: ['pronto', 'gerando', 'falhou'] }).length);
    assert.deepEqual(await marcadas(), ['pronto', 'gerando', 'falhou']);
    const estouro = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(estouro <= 0, `sem rolagem horizontal (${estouro}px)`);
    await page.screenshot({ path: join(evidencia, 'filtro-situacao-05-estreita.png') });
  });

  await teste('Nenhuma exceção JavaScript na página', async () => {
    assert.deepEqual(erros, []);
  });

  console.log(`\n${total - falhas.length}/${total} cenários do filtro de situação aprovados. Resumos inseridos direto no banco; não é serviço/modelo real.`);
  console.log(`evidências: ${evidencia}`);
} finally {
  await browser?.close();
  await app.encerrar();
}
process.exit(falhas.length ? 1 : 0);
