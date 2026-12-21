/**
 * "Selecionar todos os resultados" (SPEC f7-selecao-resultados-notificacoes, item 1)
 * em Chromium real via Playwright.
 *
 * Aplicação e SQLite descartáveis; vídeos entram direto no banco. Nenhum
 * serviço, modelo ou YouTube real. Evidências (capturas) vão para
 * `CONTEXTFLOW_EVIDENCIAS` ou para a pasta temporária.
 *
 * Execução: `npm run test:e2e:selecao-resultados`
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
const pasta = mkdtempSync(join(raiz, 'testes/.tmp/selecao-resultados-'));
const evidencia = resolve(process.env.CONTEXTFLOW_EVIDENCIAS ?? pasta);
mkdirSync(evidencia, { recursive: true });

/* ----------------------------------------------------------------- dados */

const TOTAL = 5200;      // a Biblioteca inteira: onze páginas de 500
const DO_ALFA = 300;     // o recorte por canal é menor que uma página
const DO_BETA = 620;     // até aqui: canal-beta (320); depois: canal-gama
const dados = [];
for (let i = 0; i < TOTAL; i++) {
  // O título é uma permutação do índice: a ordem de criação não é a do título.
  const numero = (i * 197) % TOTAL;
  const canal = i < DO_ALFA ? 'canal-alfa' : i < DO_BETA ? 'canal-beta' : 'canal-gama';
  dados.push({
    id: `sel-${String(i).padStart(4, '0')}`,
    youtubeId: `s${String(i).padStart(10, '0')}`,
    titulo: `Vídeo ${String(numero).padStart(4, '0')}`,
    canalId: canal,
    canalNome: canal === 'canal-alfa' ? 'Canal Alfa' : canal === 'canal-beta' ? 'Canal Beta' : 'Canal Gama',
    duracaoSegundos: 60 + (i * 37) % 900,
    criadoEm: new Date(Date.UTC(2026, 0, 1 + (i * 7) % 28, (i * 13) % 24, (i * 29) % 60)).toISOString(),
  });
}
const idsDoCanal = (canal) => dados.filter(d => d.canalId === canal).map(d => d.id).sort();
/** Ordem padrão do motor: `criado_em DESC, id ASC`. */
const ordemPadrao = [...dados].sort((a, b) => b.criadoEm.localeCompare(a.criadoEm) || a.id.localeCompare(b.id));
const BETA = DO_BETA - DO_ALFA;   // vídeos do canal-beta
const porTitulo = (a, b) => (a.titulo < b.titulo ? -1 : a.titulo > b.titulo ? 1 : 0);

const app = criarAplicacao(carregarConfig({ ...process.env, CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste' }));
app.iniciarPersistencia();
{
  const inserir = app.banco.db.prepare(`INSERT INTO videos(id,youtube_id,titulo,canal_id,canal_nome,duracao_segundos,url,miniatura_url,publicado_em,estado,criado_em,atualizado_em)
    VALUES(?,?,?,?,?,?,?,NULL,NULL,'pronto',?,?)`);
  for (const d of dados) inserir.run(d.id, d.youtubeId, d.titulo, d.canalId, d.canalNome, d.duracaoSegundos, `https://youtu.be/${d.youtubeId}`, d.criadoEm, d.criadoEm);
}
await new Promise(ok => app.servidor.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${app.servidor.address().port}`;
const req = async caminho => {
  const r = await fetch(base + caminho);
  const j = await r.json();
  if (!j.ok) throw new Error(`${j.erro?.codigo}: ${j.erro?.mensagem}`);
  return j.dados;
};
const contarNoBanco = (sql, ...params) => Number(app.banco.db.prepare(sql).get(...params).n);

/* ------------------------------------------------------------------ teste */

let browser, page;
const falhas = [], erros = [];
const pedidos = [];
let total = 0;
const teste = async (nome, fn) => {
  total++;
  try { await fn(); console.log(`PASS ${nome}`); }
  catch (e) { falhas.push(nome); console.error(`FAIL ${nome}: ${e.stack}`); await page.screenshot({ path: join(evidencia, `selecao-resultados-falha-${total}.png`) }).catch(() => {}); }
  finally { await page.setViewportSize({ width: 1440, height: 1000 }).catch(() => {}); }
};

try {
  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(p => p && existsSync(p)) ?? undefined;
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', e => erros.push(e.message));
  page.on('request', r => pedidos.push(r.url()));

  /* ---------------------------------------------------------- utilidades */

  /** Total de resultados depois da carga inicial; a remoção de um canal o reduz. */
  let totalEsperado = TOTAL;
  const irParaBiblioteca = async () => {
    await page.goto(base + '/#biblioteca');
    await page.evaluate(() => {
      localStorage.removeItem('contextflow.biblioteca.visual');
      sessionStorage.removeItem('contextflow.biblioteca.ordem');
    });
    await page.reload();
    await page.locator('#corpo-biblioteca tr[data-id]').first().waitFor();
    await esperarTotal(totalEsperado);
  };
  /** Cada cenário parte da Biblioteca limpa, sem seleção herdada. */
  const iniciar = async () => {
    await irParaBiblioteca();
    await esperarContador(0, totalEsperado);
    await conferirCabecalho('desmarcado');
  };
  const esperarTotal = n => page.waitForFunction(t => {
    const v = document.querySelector('#biblioteca-viewport');
    return v?.dataset.total === String(t) && v.getAttribute('aria-busy') === 'false';
  }, n);
  const contador = () => page.locator('#contador-selecao').textContent();
  const esperarContador = (n, resultados) => page.waitForFunction(([n, r]) =>
    document.querySelector('#contador-selecao')?.textContent === `${n} selecionados · ${r} resultados`, [n, resultados]);
  const caixaCabecalho = () => page.evaluate(() => {
    const c = document.querySelector('#selecao-visivel');
    return { marcado: c.checked, indeterminado: c.indeterminate, desabilitado: c.disabled };
  });
  const conferirCabecalho = async (estado) => {
    await page.waitForFunction(e => {
      const c = document.querySelector('#selecao-visivel');
      return e === 'marcado' ? c.checked && !c.indeterminate : e === 'indeterminado' ? c.indeterminate && !c.checked : !c.checked && !c.indeterminate;
    }, estado);
  };
  /** Aplica um filtro e espera a consulta e a lista assentarem. */
  const aplicar = async (acao, resultados) => {
    await acao();
    await esperarTotal(resultados);
    await page.waitForFunction(() => document.querySelector('#biblioteca-viewport')?.getAttribute('aria-busy') === 'false');
  };
  const filtrarCanal = async (canal, resultados) => {
    if (await page.locator('#painel-filtros').isHidden()) await page.locator('#abrir-filtros').click();
    await aplicar(() => page.locator('#filtro-canal').selectOption(canal), resultados);
    await page.locator('#abrir-filtros').click();
    await page.locator('#painel-filtros').waitFor({ state: 'hidden' });
  };
  const buscar = (termo, resultados) => aplicar(() => page.locator('#busca').fill(termo), resultados);
  const idsDesenhados = () => page.evaluate(() => [...document.querySelectorAll('#corpo-biblioteca tr[data-id]')].map(tr => tr.dataset.id));
  const linhasVisiveis = () => page.evaluate(() => {
    const area = document.querySelector('#biblioteca-viewport').getBoundingClientRect();
    const topo = area.top + (document.querySelector('.tabela-biblioteca thead')?.offsetHeight ?? 38);
    return [...document.querySelectorAll('#corpo-biblioteca tr[data-id]')].filter(tr => {
      const r = tr.getBoundingClientRect();
      return r.bottom > topo && r.top < area.bottom;
    }).length;
  });
  const conferirLinhasSelecionadas = () => page.evaluate(() => {
    const linhas = [...document.querySelectorAll('#corpo-biblioteca tr[data-id]')];
    return linhas.length > 0 && linhas.every(tr => tr.classList.contains('selecionada') && tr.querySelector('input')?.checked);
  });
  const clicarCabecalho = async (nome) => {
    const r = await page.locator(`th[data-coluna="${nome}"]`).boundingBox();
    await page.mouse.click(r.x + r.width * 0.3, r.y + r.height / 2);
  };
  /** Rola até o fim, página a página, até o conjunto inteiro estar carregado. */
  const irAoFim = async () => {
    for (let i = 0; i < 40; i++) {
      const carregados = await page.evaluate(() => {
        const v = document.querySelector('#biblioteca-viewport');
        v.scrollTop = v.scrollHeight;
        return Number(v.dataset.carregados);
      });
      if (carregados >= TOTAL) break;
      await page.waitForFunction(c => Number(document.querySelector('#biblioteca-viewport').dataset.carregados) > c, carregados);
    }
    await page.waitForFunction(t => document.querySelector('#biblioteca-viewport').dataset.carregados === String(t), TOTAL);
    await page.waitForFunction(id => [...document.querySelectorAll('#corpo-biblioteca tr[data-id]')].at(-1)?.dataset.id === id, ordemPadrao.at(-1).id);
  };
  /** Clica num nó da barra lateral, abrindo o grupo se estiver recolhido. */
  const abrirNo = async (grupo, valor) => {
    const no = page.locator(`.no-arvore[data-grupo="${grupo}"][data-valor="${valor}"]`);
    if (!(await no.isVisible())) await page.locator(`.grupo-arvore[data-grupo="${grupo}"] .grupo-cabecalho`).click();
    await no.click();
  };
  /**
   * Deixa os controles de coleção acessíveis. A barra é uma linha só
   * (SPEC 2026-12-20): quando não há espaço, os MESMOS controles passam a
   * viver no painel do botão "Coleções".
   */
  const abrirColecoes = async () => {
    if (await page.locator('#abrir-colecoes').isVisible()) {
      await page.locator('#abrir-colecoes').click();
      await page.locator('#bloco-colecoes').waitFor({ state: 'visible' });
    }
  };
  /** Cria uma coleção pela própria interface (o botão vive no grupo de lote, que exige seleção). */
  const criarColecao = async (nome) => {
    if (await page.locator('#grupo-lote').isHidden()) {
      await page.locator('#corpo-biblioteca tr[data-id]').first().locator('input').click();
      await page.locator('#grupo-lote').waitFor({ state: 'visible' });
    }
    await abrirColecoes();
    await page.locator('#nova-colecao').click();
    await page.locator('#nome-colecao').fill(nome);
    await page.locator('#formulario-colecao button[type=submit]').click();
    // A opção mostra o título e a contagem entre parênteses.
    await page.waitForFunction(n => [...document.querySelectorAll('#colecao-destino option')].some(o => o.textContent.startsWith(n)), nome);
    const id = await page.evaluate(n => [...document.querySelectorAll('#colecao-destino option')].find(o => o.textContent.startsWith(n)).value, nome);
    await page.locator('#limpar-selecao').click();
    await esperarContador(0, totalEsperado);
    return id;
  };

  await teste('Estado inicial: rótulo, contador e caixa do cabeçalho desmarcada', async () => {
    await iniciar();
    assert.equal(await contador(), `0 selecionados · ${TOTAL} resultados`);
    assert.equal((await page.locator('#selecionar-visiveis').textContent()).trim(), 'Selecionar todos os resultados');
    assert.equal(await page.locator('#selecionar-visiveis').getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator('#selecao-visivel').getAttribute('aria-label'), 'Selecionar todos os resultados');
    assert.deepEqual(await caixaCabecalho(), { marcado: false, indeterminado: false, desabilitado: false });
    assert.equal(await page.locator('#grupo-lote').isHidden(), true, 'ações em lote escondidas sem seleção');
  });

  await teste('Cabeçalho da Biblioteca sem subtítulo e sem vão entre título e ações', async () => {
    await iniciar();
    const cabecalho = await page.evaluate(() => {
      const topo = document.querySelector('.tela[data-tela-nome="biblioteca"] .topo-tela');
      const titulo = topo.querySelector('.topo-titulo');
      const acoes = topo.querySelector('.topo-acoes');
      const caixa = (el) => { const b = el.getBoundingClientRect(); return { topo: b.top, base: b.bottom, altura: b.height }; };
      return {
        texto: topo.innerText,
        paragrafosDoTitulo: titulo.querySelectorAll('p').length,
        filhosDoTitulo: [...titulo.children].map(el => el.tagName.toLowerCase()),
        titulo: caixa(titulo), acoes: caixa(acoes), topo: caixa(topo),
      };
    });
    assert.ok(!cabecalho.texto.includes('Seus vídeos, transcrições e resumos organizados em um só lugar.'), 'o subtítulo não existe mais');
    assert.equal(cabecalho.paragrafosDoTitulo, 0, 'nenhum parágrafo no bloco do título');
    assert.deepEqual(cabecalho.filhosDoTitulo, ['h1', 'span'], 'só o título e a pílula de contador');
    // Sem vão: o cabeçalho tem a altura da linha de ações e o título fica centrado nela.
    assert.ok(Math.abs(cabecalho.topo.altura - cabecalho.acoes.altura) <= 1, `cabeçalho com ${cabecalho.topo.altura} px, ações com ${cabecalho.acoes.altura} px`);
    assert.ok(Math.abs((cabecalho.titulo.topo + cabecalho.titulo.base) / 2 - (cabecalho.acoes.topo + cabecalho.acoes.base) / 2) <= 1, 'título centrado na linha das ações');
  });

  await teste('Seleciona a Biblioteca inteira além da janela e além de uma página, sem carregar linhas, miniaturas ou resumos', async () => {
    await iniciar();
    const antes = { linhas: (await idsDesenhados()).length, imagens: await page.locator('#corpo-biblioteca img').count(), pedidos: pedidos.length };
    assert.ok(antes.linhas > 0 && antes.linhas < 80, `janela virtual: ${antes.linhas} linhas`);
    // Só a primeira página está carregada: a seleção não pode depender dela.
    assert.equal(await page.evaluate(() => document.querySelector('#biblioteca-viewport').dataset.carregados), '500');

    await page.locator('#selecionar-visiveis').click();
    await esperarContador(TOTAL, TOTAL);
    await conferirCabecalho('marcado');
    assert.equal(await page.locator('#selecionar-visiveis').getAttribute('aria-pressed'), 'true');
    // A frase "As ações incluem todos os IDs selecionados…" foi removida da
    // barra (SPEC 2026-12-20, grupo 5); a seleção continua valendo para todos.
    assert.equal(await page.locator('#aviso-selecao').count(), 0, 'a frase sobre IDs fora do filtro não existe mais');

    // A barra de ações em lote aparece com a seleção e encolhe a área da
    // grade: a janela virtual pode perder ou ganhar uma linha por isso. O
    // que não pode é a seleção carregar o conjunto no DOM.
    const depois = { linhas: (await idsDesenhados()).length, imagens: await page.locator('#corpo-biblioteca img').count() };
    assert.ok(depois.linhas < 80, `linhas no DOM depois: ${depois.linhas}`);
    assert.ok(Math.abs(depois.linhas - antes.linhas) <= 3, `linhas antes ${antes.linhas}, depois ${depois.linhas}`);
    assert.ok(depois.imagens <= antes.imagens + 3, `miniaturas antes ${antes.imagens}, depois ${depois.imagens}`);
    const novos = pedidos.slice(antes.pedidos).filter(u => u.includes('/api/'));
    assert.equal(novos.length, 1, `uma única requisição de IDs: ${JSON.stringify(novos)}`);
    assert.ok(novos[0].includes('/api/biblioteca/ids'), novos[0]);
    assert.equal(await conferirLinhasSelecionadas(), true, 'as linhas da janela estão marcadas');

    // Rolar até o fim (onze páginas) e ordenar não mudam a seleção.
    await irAoFim();
    assert.equal(await conferirLinhasSelecionadas(), true, 'últimas linhas marcadas');
    assert.equal(await contador(), `${TOTAL} selecionados · ${TOTAL} resultados`);
    await clicarCabecalho('titulo');
    await page.waitForFunction(id => document.querySelector('#corpo-biblioteca tr[data-id]')?.dataset.id === id, [...dados].sort(porTitulo)[0].id);
    assert.equal(await contador(), `${TOTAL} selecionados · ${TOTAL} resultados`);
    await conferirCabecalho('marcado');
    await clicarCabecalho('titulo');
    await page.waitForFunction(id => document.querySelector('#corpo-biblioteca tr[data-id]')?.dataset.id === id, [...dados].sort(porTitulo).at(-1).id);
    assert.equal(await contador(), `${TOTAL} selecionados · ${TOTAL} resultados`);
    await conferirCabecalho('marcado');
    await page.screenshot({ path: join(evidencia, 'selecao-resultados-01-biblioteca-inteira.png') });

    await page.locator('#limpar-selecao').click();
    await esperarContador(0, TOTAL);
    await conferirCabecalho('desmarcado');
    assert.equal(await conferirLinhasSelecionadas(), false);
  });

  await teste('Caixa do cabeçalho exata além da página carregada: só marca quando todos os resultados do recorte estão selecionados', async () => {
    await iniciar();
    await page.locator('#selecionar-visiveis').click();
    await esperarContador(TOTAL, TOTAL);
    const gama = TOTAL - DO_BETA;   // 4580 resultados: só 500 estão carregados
    let soltar;
    const portao = new Promise(ok => { soltar = ok; });
    const pedidosDeIds = [];
    await page.route('**/api/biblioteca/ids*', async rota => { pedidosDeIds.push(rota.request().url()); await portao; await rota.continue(); });
    await filtrarCanal('canal-gama', gama);
    // Enquanto os IDs do recorte não chegaram, a caixa não afirma "todos".
    await page.waitForFunction(() => document.querySelector('#selecao-visivel')?.indeterminate === true);
    soltar();
    await conferirCabecalho('marcado');
    assert.equal(await contador(), `${TOTAL} selecionados · ${gama} resultados`);
    assert.equal(pedidosDeIds.length, 1, `uma única busca de IDs: ${pedidosDeIds.length}`);
    assert.ok(pedidosDeIds[0].includes('canalId=canal-gama'));
    await page.unroute('**/api/biblioteca/ids*');

    // Desselecionar um resultado do recorte: indeterminado, embora a página
    // carregada seja menor que o conjunto.
    await page.locator('#corpo-biblioteca tr[data-id]').first().locator('input').click();
    await esperarContador(TOTAL - 1, gama);
    await conferirCabecalho('indeterminado');
    await page.locator('#limpar-selecao').click();
    await page.locator('#limpar-filtros').click();
    await esperarTotal(TOTAL);
    await esperarContador(0, TOTAL);
  });

  await teste('Filtro com 300 resultados e poucas linhas visíveis: a caixa do cabeçalho seleciona os 300; desselecionar e limpar mudam o estado', async () => {
    await iniciar();
    await filtrarCanal('canal-alfa', DO_ALFA);
    const visiveis = await linhasVisiveis();
    const desenhadas = (await idsDesenhados()).length;
    assert.ok(visiveis > 0 && visiveis <= 12, `linhas visíveis: ${visiveis}`);
    assert.ok(desenhadas < 80, `linhas desenhadas: ${desenhadas}`);
    assert.equal(await contador(), `0 selecionados · ${DO_ALFA} resultados`);

    await page.locator('#selecao-visivel').click();
    await esperarContador(DO_ALFA, DO_ALFA);
    await conferirCabecalho('marcado');
    assert.ok(Math.abs((await idsDesenhados()).length - desenhadas) <= 3, 'a janela continua do mesmo tamanho');
    assert.equal(await conferirLinhasSelecionadas(), true);

    // Desselecionar um item: indeterminado. Selecionar de novo: marcado.
    const primeira = page.locator('#corpo-biblioteca tr[data-id]').first();
    await primeira.locator('input').click();
    await esperarContador(DO_ALFA - 1, DO_ALFA);
    await conferirCabecalho('indeterminado');
    assert.equal(await primeira.evaluate(tr => tr.classList.contains('selecionada')), false);
    await primeira.locator('input').click();
    await esperarContador(DO_ALFA, DO_ALFA);
    await conferirCabecalho('marcado');
    await page.screenshot({ path: join(evidencia, 'selecao-resultados-02-filtro-300.png') });

    await page.locator('#limpar-selecao').click();
    await esperarContador(0, DO_ALFA);
    await conferirCabecalho('desmarcado');
  });

  await teste('Busca combinada com filtro: seleciona o conjunto da consulta; trocar o filtro não auto-seleciona e a caixa acompanha', async () => {
    await iniciar();
    await filtrarCanal('canal-alfa', DO_ALFA);
    const parametros = new URLSearchParams({ busca: 'Vídeo 1', canalId: 'canal-alfa' });
    const esperado = await req(`/api/biblioteca?limite=1&${parametros}`);
    assert.ok(esperado.total > 0 && esperado.total < DO_ALFA, `recorte combinado: ${esperado.total}`);
    await buscar('Vídeo 1', esperado.total);
    await page.locator('#selecionar-visiveis').click();
    await esperarContador(esperado.total, esperado.total);
    await conferirCabecalho('marcado');

    // Sem a busca, o resultado volta a ser o canal inteiro (300): os 59 IDs
    // continuam selecionados e os demais resultados NÃO são auto-selecionados.
    await buscar('', DO_ALFA);
    assert.equal(await contador(), `${esperado.total} selecionados · ${DO_ALFA} resultados`);
    await conferirCabecalho('indeterminado');

    // Outro canal: os IDs continuam selecionados (fora do filtro), nada novo é
    // selecionado e nenhum resultado do novo conjunto está marcado.
    const beta = BETA;
    await filtrarCanal('canal-beta', beta);
    assert.equal(await contador(), `${esperado.total} selecionados · ${beta} resultados`);
    await conferirCabecalho('desmarcado');
    assert.equal(await conferirLinhasSelecionadas(), false, 'nenhuma linha do novo resultado foi auto-selecionada');

    // Sem filtro: alguns dos 5200 resultados estão selecionados.
    await page.locator('#limpar-filtros').click();
    await esperarTotal(TOTAL);
    assert.equal(await contador(), `${esperado.total} selecionados · ${TOTAL} resultados`);
    await conferirCabecalho('indeterminado');
    await page.locator('#limpar-selecao').click();
    await esperarContador(0, TOTAL);
  });

  await teste('Recorte da barra lateral (canal e mês): o conjunto selecionado é o do recorte', async () => {
    await iniciar();
    await abrirNo('canais', 'canal-alfa');
    await esperarTotal(DO_ALFA);
    await page.locator('#selecionar-visiveis').click();
    await esperarContador(DO_ALFA, DO_ALFA);
    await conferirCabecalho('marcado');
    assert.deepEqual(await req('/api/biblioteca/ids?canalId=canal-alfa').then(r => r.ids.sort()), idsDoCanal('canal-alfa'));

    // Mês da barra lateral: recorte por data de importação.
    await filtrarCanal('', TOTAL);
    const meses = await req('/api/biblioteca/meses');
    const mes = meses.itens.find(m => m.contagem > 0 && m.contagem < TOTAL) ?? meses.itens[0];
    await abrirNo('datas', mes.id);
    await esperarTotal(mes.contagem);
    await page.locator('#limpar-selecao').click();
    await page.locator('#selecionar-visiveis').click();
    await esperarContador(mes.contagem, mes.contagem);
    await conferirCabecalho('marcado');
    await page.locator('#limpar-selecao').click();
    await page.locator('#limpar-filtros').click();
    await esperarTotal(TOTAL);
  });

  await teste('A caixa do cabeçalho tem o mesmo escopo e preserva a seleção de fora do filtro', async () => {
    await iniciar();
    await filtrarCanal('canal-alfa', DO_ALFA);
    const linhas = page.locator('#corpo-biblioteca tr[data-id]');
    await linhas.nth(0).locator('input').click();
    await linhas.nth(1).locator('input').click();
    await esperarContador(2, DO_ALFA);
    await conferirCabecalho('indeterminado');

    const beta = BETA;
    await filtrarCanal('canal-beta', beta);
    await conferirCabecalho('desmarcado');
    await page.locator('#selecao-visivel').click();
    await esperarContador(2 + beta, beta);
    await conferirCabecalho('marcado');
    await page.locator('#selecao-visivel').click();
    await esperarContador(2, beta);
    await conferirCabecalho('desmarcado');
    await page.locator('#limpar-selecao').click();
    await page.locator('#limpar-filtros').click();
    await esperarTotal(TOTAL);
  });

  await teste('Ação em lote sobre a seleção completa recebe os IDs reais (efeito conferido no banco)', async () => {
    await iniciar();
    const colecao = await criarColecao('Prova do filtro');
    await filtrarCanal('canal-alfa', DO_ALFA);
    await page.locator('#selecionar-visiveis').click();
    await esperarContador(DO_ALFA, DO_ALFA);
    const lote = page.waitForRequest(r => r.url().endsWith('/api/biblioteca/lote') && r.method() === 'POST');
    await abrirColecoes();
    await page.locator('#adicionar-colecao').click();
    const corpo = (await lote).postDataJSON();
    assert.equal(corpo.acao, 'colecao');
    assert.equal(corpo.colecaoId, colecao);
    assert.deepEqual([...corpo.ids].sort(), idsDoCanal('canal-alfa'), 'os 300 IDs do resultado, não só os desenhados');
    await page.waitForFunction(() => document.querySelector('#resultado-biblioteca')?.textContent.includes('300 IDs processados'));
    assert.equal(contarNoBanco('SELECT COUNT(*) n FROM colecao_videos WHERE colecao_id=?', colecao), DO_ALFA);
    await esperarContador(0, DO_ALFA);
    await conferirCabecalho('desmarcado');
    await page.locator('#limpar-filtros').click();
    await esperarTotal(TOTAL);
  });

  await teste('Seleção acima do teto de uma requisição: a ação é enviada em blocos e soma o resultado', async () => {
    await iniciar();
    const colecao = await criarColecao('Prova da biblioteca inteira');
    const blocos = [];
    const ouvir = r => { if (r.url().endsWith('/api/biblioteca/lote') && r.method() === 'POST') blocos.push(r.postDataJSON().ids.length); };
    page.on('request', ouvir);
    await page.locator('#selecionar-visiveis').click();
    await esperarContador(TOTAL, TOTAL);
    await abrirColecoes();
    await page.locator('#adicionar-colecao').click();
    await page.waitForFunction(n => document.querySelector('#resultado-biblioteca')?.textContent.includes(`${n} IDs processados`), TOTAL);
    page.off('request', ouvir);
    assert.deepEqual(blocos, [5000, 200], 'dois blocos, nenhum acima do teto');
    assert.equal(contarNoBanco('SELECT COUNT(*) n FROM colecao_videos WHERE colecao_id=?', colecao), TOTAL);
    assert.equal(contarNoBanco('SELECT COUNT(*) n FROM videos'), TOTAL, 'nenhum vídeo foi apagado');
    await esperarContador(0, TOTAL);
  });

  await teste('Busca de IDs mostra progresso; em falha, a seleção não muda e o motivo aparece', async () => {
    await iniciar();
    await page.locator('#corpo-biblioteca tr[data-id]').first().locator('input').click();
    await esperarContador(1, TOTAL);
    let soltar;
    const portao = new Promise(ok => { soltar = ok; });
    await page.route('**/api/biblioteca/ids*', async rota => { await portao; await rota.continue(); });
    await page.locator('#selecionar-visiveis').click();
    await page.waitForFunction(() => document.querySelector('#contador-selecao')?.textContent === 'Selecionando todos os resultados…');
    assert.equal(await page.locator('#selecionar-visiveis').isDisabled(), true);
    assert.equal((await caixaCabecalho()).desabilitado, true);
    assert.equal((await caixaCabecalho()).marcado, false, 'seleção incompleta não é apresentada como feita');
    soltar();
    await esperarContador(TOTAL, TOTAL);
    await conferirCabecalho('marcado');
    await page.unroute('**/api/biblioteca/ids*');
    await page.locator('#limpar-selecao').click();

    // Falha provocada: o servidor responde 500 ao pedido de IDs.
    await page.locator('#corpo-biblioteca tr[data-id]').first().locator('input').click();
    await esperarContador(1, TOTAL);
    await page.route('**/api/biblioteca/ids*', rota => rota.fulfill({
      status: 500, contentType: 'application/json',
      body: JSON.stringify({ ok: false, erro: { codigo: 'falha_provocada', mensagem: 'Falha provocada pelo teste.' } }),
    }));
    await page.locator('#selecionar-visiveis').click();
    await page.waitForFunction(() => document.querySelector('#resultado-biblioteca')?.textContent.includes('Não foi possível selecionar todos os resultados'));
    assert.match(await page.locator('#resultado-biblioteca').textContent(), /Falha provocada pelo teste\./);
    await esperarContador(1, TOTAL);
    await conferirCabecalho('indeterminado');
    assert.equal(await page.locator('#selecionar-visiveis').isDisabled(), false, 'controles liberados após a falha');
    await page.unroute('**/api/biblioteca/ids*');
    await page.locator('#limpar-selecao').click();
    await esperarContador(0, TOTAL);
  });

  await teste('Consulta que muda durante a busca: a resposta antiga é descartada', async () => {
    await iniciar();
    const parametros = new URLSearchParams({ busca: 'Vídeo 2' });
    const esperado = await req(`/api/biblioteca?limite=1&${parametros}`);
    let soltar;
    const portao = new Promise(ok => { soltar = ok; });
    await page.route('**/api/biblioteca/ids*', async rota => { await portao; await rota.continue(); });
    await page.locator('#selecionar-visiveis').click();
    await page.waitForFunction(() => document.querySelector('#contador-selecao')?.textContent === 'Selecionando todos os resultados…');
    // A consulta muda enquanto os IDs da consulta antiga ainda não chegaram.
    await buscar('Vídeo 2', esperado.total);
    soltar();
    await page.waitForFunction(() => document.querySelector('#resultado-biblioteca')?.textContent.includes('A consulta mudou durante o carregamento dos IDs'));
    await esperarContador(0, esperado.total);
    await conferirCabecalho('desmarcado');
    assert.equal(await conferirLinhasSelecionadas(), false, 'nada do resultado novo foi selecionado');
    await page.unroute('**/api/biblioteca/ids*');
    await buscar('', TOTAL);
  });

  await teste('Remover a seleção completa de um canal apaga só aquele canal', async () => {
    await iniciar();
    const beta = BETA;
    await filtrarCanal('canal-beta', beta);
    await page.locator('#selecionar-visiveis').click();
    await esperarContador(beta, beta);
    await page.locator('#remover-selecao').click();
    assert.match(await page.locator('#descricao-remocao').textContent(), new RegExp(`Remover ${beta} vídeos selecionados`));
    const lote = page.waitForRequest(r => r.url().endsWith('/api/biblioteca/lote') && r.method() === 'POST');
    await page.locator('#confirmar-remocao-botao').click();
    assert.equal((await lote).postDataJSON().ids.length, beta);
    await page.waitForFunction(n => document.querySelector('#resultado-biblioteca')?.textContent.includes(`${n} IDs processados`), beta);
    await page.locator('#limpar-filtros').click();
    await esperarTotal(TOTAL - beta);
    assert.equal(contarNoBanco("SELECT COUNT(*) n FROM videos WHERE canal_id='canal-beta'"), 0);
    assert.equal(contarNoBanco("SELECT COUNT(*) n FROM videos WHERE canal_id='canal-alfa'"), DO_ALFA);
    totalEsperado = TOTAL - beta;
    await esperarContador(0, TOTAL - beta);
    await conferirCabecalho('desmarcado');
  });

  await teste('Tela estreita (390×844): seleção completa sem rolagem horizontal', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await iniciar();
    const resto = totalEsperado;
    assert.equal(await contador(), `0 selecionados · ${resto} resultados`);
    await page.locator('#selecionar-visiveis').click();
    await esperarContador(resto, resto);
    await conferirCabecalho('marcado');
    const estouro = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(estouro <= 0, `sem rolagem horizontal (${estouro}px)`);
    await page.screenshot({ path: join(evidencia, 'selecao-resultados-03-estreita.png') });
    await page.locator('#limpar-selecao').click();
    await esperarContador(0, resto);
  });

  await teste('Nenhuma exceção JavaScript na página', async () => {
    assert.deepEqual(erros, []);
  });

  console.log(`\n${total - falhas.length}/${total} cenários de "Selecionar todos os resultados" aprovados. Vídeos inseridos direto no banco; não é serviço/modelo real.`);
  console.log(`evidências: ${evidencia}`);
} finally {
  await browser?.close();
  await app.encerrar();
}
process.exit(falhas.length ? 1 : 0);
