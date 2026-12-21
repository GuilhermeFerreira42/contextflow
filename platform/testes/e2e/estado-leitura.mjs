/**
 * Estado de leitura por vídeo e coluna "Resumo em" — SPEC
 * f8-estado-de-leitura-e-resumo-em.
 *
 * App real (motor e interface no mesmo processo), dados descartáveis e Chromium
 * real. Os vídeos e os resumos entram direto nas tabelas; a única geração de
 * resumo usa um provedor de IA simulado. Nenhum serviço, modelo ou YouTube real.
 *
 * O relógio da página é fixado no instante em que a suíte começa, para que
 * "Hoje" e "Última hora" sejam determinísticos mesmo perto da meia-noite. O
 * fuso é o da máquina que roda o teste.
 *
 * Execução: `npm run test:e2e:estado-leitura`
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
mkdirSync(join(raiz, 'testes/.tmp'), { recursive: true });
const pasta = mkdtempSync(join(raiz, 'testes/.tmp/estado-leitura-'));
const evidencia = resolve(process.env.CONTEXTFLOW_EVIDENCIAS ?? pasta);
mkdirSync(evidencia, { recursive: true });
const dormir = (ms) => new Promise(ok => setTimeout(ok, ms));

/* ------------------------------------------------------------- dublês ---- */

const executor = {
  async disponivel() { return { disponivel: true, versao: 'fixture', caminho: 'fixture' }; },
  async inspecionar() { throw new Error('Este teste não importa vídeos.'); },
  async baixarLegenda() { throw new Error('Este teste não importa vídeos.'); },
  async descobrirPlaylist() {},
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

/** Instante fixo da página: o início da execução. */
const AGORA = new Date();
const inicioDoDia = new Date(AGORA.getFullYear(), AGORA.getMonth(), AGORA.getDate());
/** Instante do resumo exibido de cada grupo (i % 4). */
const INSTANTES = {
  1: new Date(AGORA.getTime() - 3 * 86400000), // antigo: três dias atrás
  2: new Date(inicioDoDia.getTime() + 60000), // hoje, um minuto depois da meia-noite
  3: new Date(AGORA.getTime() - 10 * 60000), // agora há dez minutos
};
const TOTAL = 40;

{
  const db = app.banco.db;
  const inserir = db.prepare(`INSERT INTO videos(id,youtube_id,titulo,canal_id,canal_nome,duracao_segundos,url,miniatura_url,publicado_em,estado,criado_em,atualizado_em)
    VALUES(?,?,?,?,?,?,?,NULL,NULL,'pronto',?,?)`);
  const inserirT = db.prepare(`INSERT INTO transcricoes(id,video_id,idioma,origem,estado,motivo,atualizado_em) VALUES(?,?,'pt','manual','pronta',NULL,?)`);
  const inserirS = db.prepare('INSERT INTO segmentos(transcricao_id,ordem,inicio_ms,fim_ms,texto) VALUES(?,?,?,?,?)');
  const inserirV = db.prepare(`INSERT INTO resumos_versoes(id,video_id,estilo,revisao_instrucoes,revisao_transcricao,provedor,modelo,texto,estado,erro,trabalho_id,criado_em,atualizado_em)
    VALUES(?,?,'personalizado','r1','x','ollama','fixture',?,'pronto',NULL,NULL,?,?)`);
  db.exec('BEGIN');
  for (let i = 0; i < TOTAL; i++) {
    const id = `el-${String(i).padStart(3, '0')}`;
    const criado = new Date(Date.UTC(2026, 0, 1) + i * 3600000).toISOString();
    inserir.run(id, `e${String(i).padStart(10, '0')}`, `Vídeo ${String(i).padStart(3, '0')}`, 'canal-alfa', 'Canal Alfa', 60 + i, `https://www.youtube.com/watch?v=e${String(i).padStart(10, '0')}`, criado, criado);
    inserirT.run(`t-${id}`, id, criado);
    for (let s = 0; s < 2; s++) inserirS.run(`t-${id}`, s, s * 4000, s * 4000 + 3800, `Trecho ${s} de ${id}.`);
    const instante = INSTANTES[i % 4];
    // Grupo 0: sem resumo. Os gatilhos da migração 9 gravam `resumo_em`.
    if (instante) inserirV.run(randomUUID(), id, `## Resumo de ${id}\n\n- ponto um`, instante.toISOString(), instante.toISOString());
  }
  db.exec('COMMIT');
}
await new Promise(ok => app.servidor.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${app.servidor.address().port}`;

const api = async (caminho, corpo, metodo) => {
  const r = await fetch(base + caminho, { method: metodo ?? (corpo === undefined ? 'GET' : 'POST'), headers: { 'content-type': 'application/json' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
  const j = await r.json();
  assert.ok(r.ok, `${caminho}: ${JSON.stringify(j)}`);
  return j.dados;
};
await api('/api/resumos/configuracao', {
  provedor: 'ollama', modelo: 'fixture', baseUrl: baseMock,
  prompt: 'Resuma.\n\nTranscrição:\n{transcricao}', versaoPrompt: 'v1', contexto: 2048, maxSaida: 128, concorrencia: 1, timeoutSegundos: 30,
});

/** Ordem completa da listagem paginada (a que o motor usa). */
async function ordemServidor(parametros = {}) {
  const ids = [];
  let total = 0;
  for (let cursor = null; ;) {
    const q = new URLSearchParams({ ...parametros, limite: '500' });
    if (cursor) q.set('cursor', cursor);
    const pagina = await api(`/api/biblioteca?${q}`);
    ids.push(...pagina.itens.map((v) => v.id));
    total = pagina.total;
    cursor = pagina.proximoCursor;
    if (!cursor) break;
  }
  return { ids, total };
}

const esperarTrabalhos = async () => {
  for (let i = 0; i < 600; i++) {
    const j = await api('/api/trabalhos?raizes=1&ativos=1&limite=100');
    if (!j.itens.length) return;
    await dormir(100);
  }
  throw new Error('trabalhos não terminaram');
};

/* ------------------------------------------------------------ navegador ---- */

let browser, page, context;
const falhas = [], erros = [];
let total = 0;
const teste = async (nome, fn) => {
  total++;
  try { await fn(); console.log(`PASS ${nome}`); }
  catch (e) {
    falhas.push(nome);
    console.error(`FAIL ${nome}: ${e.stack}`);
    await page.screenshot({ path: join(evidencia, `estado-leitura-falha-${total}.png`) }).catch(() => {});
    // O que a tela mostrava quando falhou: sem isso só resta o screenshot.
    const retrato = await page.evaluate(() => {
      const vp = document.querySelector('#biblioteca-viewport');
      const area = vp?.getBoundingClientRect();
      const corpo = document.querySelector('#corpo-biblioteca');
      const linha = corpo?.querySelector('tr[data-id]');
      const ret = (tr) => (tr ? Math.round(tr.getBoundingClientRect().height) : null);
      const primeiro = corpo?.firstElementChild;
      const ultimo = corpo?.lastElementChild;
      return {
        viewport: vp ? { ...vp.dataset, scrollTop: vp.scrollTop, clientHeight: vp.clientHeight, scrollHeight: vp.scrollHeight, busy: vp.getAttribute('aria-busy') } : null,
        area: area ? `${Math.round(area.top)}..${Math.round(area.bottom)}` : null,
        linhas: corpo?.querySelectorAll('tr[data-id]').length ?? null,
        primeiraLinha: linha ? { id: linha.dataset.id, topo: Math.round(linha.getBoundingClientRect().top), altura: ret(linha) } : null,
        primeiroFilho: primeiro ? { espacador: 'espacador' in primeiro.dataset, altura: ret(primeiro) } : null,
        ultimoFilho: ultimo ? { espacador: 'espacador' in ultimo.dataset, altura: ret(ultimo) } : null,
        alturaCss: getComputedStyle(document.querySelector('.aplicativo')).getPropertyValue('--altura-linha-ampliado'),
        rodape: document.querySelector('#carregamento-biblioteca')?.textContent,
        contador: document.querySelector('#contador')?.textContent,
        busca: document.querySelector('#busca')?.value,
        ordenadoPor: document.querySelector('th[aria-sort]:not([aria-sort="none"])')?.dataset?.coluna ?? null,
      };
    }).catch(() => null);
    console.error(`estado da tela: ${JSON.stringify(retrato)}`);
  }
  finally { await esperarTrabalhos().catch(() => {}); }
};

/** Pedidos: é a contagem que prova que a lista não foi recarregada. */
const contagem = { lista: 0, posicao: 0, ultimaLista: '' };
const urls = [];

try {
  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  page = await context.newPage();
  page.setDefaultTimeout(30000);
  await page.clock.setFixedTime(AGORA);
  page.on('pageerror', e => erros.push(e.message));
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname === '/api/biblioteca' && u.searchParams.get('limite') !== '1') { contagem.lista++; contagem.ultimaLista = u.search; }
    if (u.pathname === '/api/biblioteca/posicao') contagem.posicao++;
    if (u.pathname.startsWith('/api/biblioteca')) urls.push(u.pathname + u.search);
  });

  /* ---------------------------------------------------------- utilidades */

  const irParaBiblioteca = async () => {
    await page.goto(base + '/#biblioteca');
    // Cada cenário começa do zero: ordenação, colunas e filtros são preferências da página.
    await page.evaluate(() => { sessionStorage.removeItem('contextflow.biblioteca.ordem'); localStorage.removeItem('contextflow.biblioteca.visual'); });
    await page.reload();
    await page.locator('#corpo-biblioteca tr[data-id]').first().waitFor();
    await esperarLista();
    await dormir(300);
  };
  const esperarLista = () => page.waitForFunction(() => document.querySelector('#biblioteca-viewport')?.getAttribute('aria-busy') === 'false');
  const linha = (id) => page.locator(`#corpo-biblioteca tr[data-id="${id}"]`);
  const idsNaTela = () => page.evaluate(() => [...document.querySelectorAll('#corpo-biblioteca tr[data-id]')].map((tr) => tr.dataset.id));
  const ordemCabecalho = () => page.evaluate(() => [...document.querySelectorAll('.tabela-biblioteca thead th[data-coluna]')].map((th) => th.dataset.coluna));
  const ordemPainel = () => page.evaluate(() => [...document.querySelectorAll('#colunas-lista [data-coluna-item]')].map((el) => el.dataset.colunaItem));
  const esperarContador = (n) => page.waitForFunction((total) => document.querySelector('#contador')?.textContent?.trim() === `${total} ${total === 1 ? 'vídeo' : 'vídeos'}`, n);
  const abrirFiltros = async () => { if (!(await page.locator('#painel-filtros').isVisible())) await page.locator('#abrir-filtros').click(); };
  const abrirVisualizacao = async () => { if (!(await page.locator('#painel-colunas').isVisible())) await page.locator('#abrir-colunas').click(); };
  /**
   * A janela desenhada acompanha a rolagem? A primeira linha desenhada fica
   * dentro da área visível ou logo acima dela (as duas linhas de margem e o
   * cabeçalho preso).
   */
  const esperarJanela = () => page.waitForFunction(() => {
    const vp = document.querySelector('#biblioteca-viewport');
    const primeira = document.querySelector('#corpo-biblioteca tr[data-id]');
    if (!vp || !primeira) return false;
    const area = vp.getBoundingClientRect();
    const r = primeira.getBoundingClientRect();
    return r.bottom > area.top - 4 * r.height && r.top < area.bottom;
  });
  const rolarParaBaixo = async () => {
    await page.evaluate(() => { const vp = document.querySelector('#biblioteca-viewport'); vp.scrollTop = vp.scrollHeight; });
    await esperarJanela();
    await dormir(200);
  };
  const rolarParaTopo = async () => {
    await page.evaluate(() => { document.querySelector('#biblioteca-viewport').scrollTop = 0; });
    await esperarJanela();
    await dormir(200);
  };
  const textoResumoEm = (id) => page.evaluate((alvo) => document.querySelector(`#corpo-biblioteca tr[data-id="${alvo}"] td[data-coluna="resumo-em"]`)?.textContent?.trim() ?? null, id);
  const pedirResumo = async (id) => {
    await linha(id).locator('td.col-selecao input').check();
    await page.locator('#gerar-resumos-selecao').click();
    await page.locator('#dialogo-resumos').waitFor({ state: 'visible' });
    await page.locator('#resumos-confirmar').click();
  };
  const gerarResumo = async (id) => {
    await pedirResumo(id);
    await page.waitForFunction((alvo) => {
      const tr = document.querySelector(`#corpo-biblioteca tr[data-id="${alvo}"]`);
      return tr?.querySelector('td[data-coluna="resumo-estado"]')?.textContent?.trim() === 'Pronto'
        && /RESUMO-CONTROLADO/.test(tr.querySelector('td.celula-resumo')?.textContent ?? '');
    }, id);
  };
  /** Data local da página em `YYYY-MM-DD`, `dias` dias atrás. */
  const dataLocal = (dias = 0) => page.evaluate((d) => {
    const hoje = new Date();
    return new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - d).toLocaleDateString('en-CA');
  }, dias);
  /** Como a grade escreve um instante: `dd/mm/aaaa hh:mm` no fuso da página. */
  const textoDoInstante = (iso) => page.evaluate((valor) => {
    const d = new Date(valor);
    return `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  }, iso);

  /* ------------------------------------------------------------- cenários */

  await teste('a coluna "Resumo em" aparece logo depois de "Conteúdo do resumo", com data e hora', async () => {
    await irParaBiblioteca();
    assert.deepEqual(await ordemCabecalho(), ['titulo', 'canal', 'duracao', 'adicionado', 'estado', 'resumo', 'resumo-em', 'resumo-estado']);
    assert.equal((await page.locator('th[data-coluna="resumo-em"]').textContent()).trim(), 'Resumo em');
    const comResumo = await textoResumoEm('el-039'); // grupo 3: resumo de dez minutos atrás
    assert.match(comResumo, /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/, `data e hora (${comResumo})`);
    assert.equal(await textoResumoEm('el-036'), '—', 'sem resumo pronto');
    // "Situação do resumo" continua sendo a última coluna.
    assert.equal(await page.evaluate(() => document.querySelector('#corpo-biblioteca tr[data-id="el-039"] td:last-child')?.dataset.coluna), 'resumo-estado');
    await page.screenshot({ path: join(evidencia, '1-coluna-resumo-em.png') });
  });

  await teste('ordenar por "Resumo em": mais recentes primeiro, sem resumo no fim nas duas direções', async () => {
    await irParaBiblioteca();
    const cabecalho = page.locator('th[data-coluna="resumo-em"] button');
    await cabecalho.click(); // primeiro clique: crescente
    await esperarLista();
    const asc = await ordemServidor({ ordenacao: 'resumo_em', ordenacaoDirecao: 'asc' });
    const naTelaAsc = await idsNaTela();
    assert.deepEqual(naTelaAsc, asc.ids.slice(0, naTelaAsc.length), 'a grade segue a ordem do motor (crescente)');
    assert.equal(naTelaAsc[0], 'el-037', 'o mais antigo primeiro');
    await rolarParaBaixo();
    assert.equal((await idsNaTela()).at(-1), asc.ids.at(-1));
    assert.equal(await textoResumoEm(asc.ids.at(-1)), '—', 'os sem resumo fecham a lista');
    assert.equal(await page.locator('th[data-coluna="resumo-em"]').getAttribute('aria-sort'), 'ascending');

    await cabecalho.click(); // segundo clique: decrescente
    await esperarLista();
    const desc = await ordemServidor({ ordenacao: 'resumo_em', ordenacaoDirecao: 'desc' });
    const naTelaDesc = await idsNaTela();
    assert.deepEqual(naTelaDesc, desc.ids.slice(0, naTelaDesc.length), 'a grade segue a ordem do motor (decrescente)');
    assert.equal(naTelaDesc[0], 'el-039', 'o mais recente primeiro');
    await rolarParaBaixo();
    assert.equal((await idsNaTela()).at(-1), desc.ids.at(-1));
    assert.equal(await textoResumoEm(desc.ids.at(-1)), '—', 'sem resumo continua no fim');
    assert.equal(await page.locator('th[data-coluna="resumo-em"]').getAttribute('aria-sort'), 'descending');
    // Os sem resumo são os mesmos nas duas direções.
    assert.deepEqual(asc.ids.slice(-TOTAL / 4), desc.ids.slice(-TOTAL / 4));
    await page.screenshot({ path: join(evidencia, '2-ordenacao-resumo-em.png') });
  });

  await teste('filtro "Resumo em": hoje, última hora e intervalo', async () => {
    await irParaBiblioteca();
    await abrirFiltros();
    await page.locator('#filtro-resumo-periodo').selectOption('hoje');
    await esperarContador(TOTAL / 2); // grupos 2 e 3
    assert.match(contagem.ultimaLista, /resumoDe=[^&]+/);
    assert.match(contagem.ultimaLista, /resumoAte=[^&]+/);
    assert.ok((await page.locator('#chips-filtros').textContent()).includes('Resumo em: Hoje'), 'chip do período');
    assert.equal(await page.locator('#filtros-ativos').textContent(), '1');

    await page.locator('#filtro-resumo-periodo').selectOption('ultima-hora');
    await esperarContador(TOTAL / 4); // só o grupo 3
    assert.ok((await page.locator('#chips-filtros').textContent()).includes('Resumo em: Última hora'));
    assert.ok(!/resumoAte=/.test(contagem.ultimaLista), 'a última hora não tem limite superior');

    await page.locator('#filtro-resumo-periodo').selectOption('intervalo');
    await esperarContador(TOTAL / 2);
    assert.ok(await page.locator('#filtro-resumo-intervalo').isVisible(), 'os campos de data aparecem');
    assert.equal(await page.locator('#filtro-resumo-de').inputValue(), await dataLocal(0), 'as datas já vêm com hoje');
    assert.equal(await page.locator('#filtro-resumo-ate').inputValue(), await dataLocal(0));

    await page.locator('#filtro-resumo-de').fill(await dataLocal(5));
    await page.locator('#filtro-resumo-ate').fill(await dataLocal(1));
    await esperarContador(TOTAL / 4); // só o grupo 1 (três dias atrás)
    assert.ok((await page.locator('#chips-filtros').textContent()).includes('Resumo em: '));

    // O chip remove só este filtro.
    await page.locator('#chips-filtros .chip-remover[aria-label^="Remover filtro Resumo em"]').click();
    await esperarContador(TOTAL);
    assert.equal(await page.locator('#filtro-resumo-periodo').inputValue(), '');
    assert.equal(await page.locator('#filtros-ativos').isHidden(), true);
    await page.screenshot({ path: join(evidencia, '3-filtro-periodo.png') });
  });

  await teste('o botão da linha marca e desmarca; o ponto no título é o sinal', async () => {
    await irParaBiblioteca();
    const tr = linha('el-039');
    assert.equal(await tr.getAttribute('data-lido'), 'false');
    const ponto = () => page.evaluate(() => {
      const titulo = document.querySelector('#corpo-biblioteca tr[data-id="el-039"] .titulo-video');
      const antes = getComputedStyle(titulo, '::before');
      return { conteudo: antes.content, largura: antes.width };
    });
    assert.equal((await ponto()).conteudo, 'none', 'sem ponto quando não lido');
    await tr.locator('.alternar-lido').click();
    await page.waitForSelector('#corpo-biblioteca tr[data-id="el-039"][data-lido="true"]');
    assert.equal(await tr.locator('.alternar-lido').getAttribute('aria-pressed'), 'true');
    assert.equal((await ponto()).largura, '6px', 'ponto discreto no título');
    assert.equal((await api('/api/biblioteca/el-039')).lidoEm !== null, true, 'gravado no banco');

    await tr.locator('.alternar-lido').click();
    await page.waitForSelector('#corpo-biblioteca tr[data-id="el-039"][data-lido="false"]');
    assert.equal(await tr.locator('.alternar-lido').getAttribute('aria-pressed'), 'false');
    assert.equal((await ponto()).conteudo, 'none');
    assert.equal((await api('/api/biblioteca/el-039')).lidoEm, null);
    await page.screenshot({ path: join(evidencia, '4-linha-lida.png') });
  });

  await teste('o estado de leitura sobrevive ao recarregamento', async () => {
    await irParaBiblioteca();
    await linha('el-038').locator('.alternar-lido').click();
    await page.waitForSelector('#corpo-biblioteca tr[data-id="el-038"][data-lido="true"]');
    await page.reload();
    await page.locator('#corpo-biblioteca tr[data-id="el-038"]').waitFor();
    assert.equal(await linha('el-038').getAttribute('data-lido'), 'true');
    assert.equal(await linha('el-038').locator('.alternar-lido').getAttribute('aria-pressed'), 'true');
  });

  await teste('painel de leitura: abrir não marca; o botão marca e desmarca, e a linha acompanha', async () => {
    await irParaBiblioteca();
    await linha('el-037').locator('.abrir-painel').click();
    await page.locator('#painel-leitura').waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.querySelector('#painel-lido')?.disabled === false);
    assert.equal((await page.locator('#painel-lido').textContent()).trim(), 'Marcar como lido');
    assert.equal(await linha('el-037').getAttribute('data-lido'), 'false', 'abrir o painel não marca nada');

    await page.locator('#painel-lido').click();
    await page.waitForSelector('#corpo-biblioteca tr[data-id="el-037"][data-lido="true"]');
    assert.equal((await page.locator('#painel-lido').textContent()).trim(), 'Marcar como não lido');
    assert.equal(await page.locator('#painel-lido').getAttribute('data-lido'), 'true');

    await page.locator('#painel-lido').click();
    await page.waitForSelector('#corpo-biblioteca tr[data-id="el-037"][data-lido="false"]');
    assert.equal((await page.locator('#painel-lido').textContent()).trim(), 'Marcar como lido');
    await page.locator('#fechar-painel').click();
    await page.locator('#painel-leitura').waitFor({ state: 'hidden' });
    await page.screenshot({ path: join(evidencia, '6-painel-leitura.png') });
  });

  await teste('filtro "Leitura": não lidos e lidos; alternar com o filtro ativo tira a linha da lista', async () => {
    await irParaBiblioteca();
    for (const id of ['el-036', 'el-035', 'el-034']) await linha(id).locator('.alternar-lido').click();
    for (const id of ['el-036', 'el-035', 'el-034']) await page.waitForSelector(`#corpo-biblioteca tr[data-id="${id}"][data-lido="true"]`);
    // el-038 ficou lido no cenário da persistência.
    const lidos = 4;
    await abrirFiltros();
    await page.locator('#filtro-leitura').selectOption('nao-lidos');
    await esperarContador(TOTAL - lidos);
    assert.ok(!(await idsNaTela()).includes('el-036'), 'lido não aparece em "Não lidos"');
    await page.locator('#filtro-leitura').selectOption('lidos');
    await esperarContador(lidos);
    assert.ok((await page.locator('#chips-filtros').textContent()).includes('Leitura: Lidos'));
    assert.deepEqual([...(await idsNaTela())].sort(), ['el-034', 'el-035', 'el-036', 'el-038']);

    // Com "Lidos" ativo, desmarcar tira a linha da lista.
    await linha('el-036').locator('.alternar-lido').click();
    await esperarContador(lidos - 1);
    assert.equal(await linha('el-036').count(), 0, 'a linha saiu da lista');
    // Com "Não lidos" ativo, marcar também tira.
    await page.locator('#filtro-leitura').selectOption('nao-lidos');
    await esperarContador(TOTAL - lidos + 1);
    await linha('el-033').locator('.alternar-lido').click();
    await esperarContador(TOTAL - lidos);
    assert.equal(await linha('el-033').count(), 0, 'a linha marcada saiu da lista');

    await page.locator('#chips-filtros .chip-remover[aria-label^="Remover filtro Leitura"]').click();
    await esperarContador(TOTAL);
    assert.equal(await page.locator('#filtro-leitura').inputValue(), '');
    await page.screenshot({ path: join(evidencia, '7-filtro-leitura.png') });
  });

  await teste('regerar o resumo não volta o vídeo para "não lido"', async () => {
    await irParaBiblioteca();
    await linha('el-032').locator('.alternar-lido').click();
    await page.waitForSelector('#corpo-biblioteca tr[data-id="el-032"][data-lido="true"]');
    assert.equal(await textoResumoEm('el-032'), '—', 'começa sem resumo');
    await gerarResumo('el-032');
    const { resumoEm } = await api('/api/biblioteca/el-032');
    assert.ok(Date.now() - Date.parse(resumoEm) < 60000, 'o resumo acabou de ser gerado');
    assert.equal(await textoResumoEm('el-032'), await textoDoInstante(resumoEm), '"Resumo em" passa a ser a hora da geração');
    assert.equal(await linha('el-032').getAttribute('data-lido'), 'true', 'continua lido');
    await page.reload();
    await page.locator('#corpo-biblioteca tr[data-id="el-032"]').waitFor();
    assert.equal(await linha('el-032').getAttribute('data-lido'), 'true', 'e continua lido depois de recarregar');
  });

  await teste('painel Visualização: ocultar, reordenar e redimensionar a coluna "Resumo em"', async () => {
    await irParaBiblioteca();
    await abrirVisualizacao();
    assert.deepEqual(await ordemPainel(), ['titulo', 'canal', 'duracao', 'adicionado', 'estado', 'resumo', 'resumo-em', 'resumo-estado']);
    const caixa = page.locator('#colunas-lista [data-coluna-item="resumo-em"] input[type="checkbox"]');
    await caixa.uncheck();
    assert.equal(await page.locator('th[data-coluna="resumo-em"]').isVisible(), false, 'cabeçalho oculto');
    assert.equal(await page.locator('#corpo-biblioteca td[data-coluna="resumo-em"]').first().isVisible(), false, 'células ocultas');
    await caixa.check();
    assert.equal(await page.locator('th[data-coluna="resumo-em"]').isVisible(), true);

    await page.locator('#colunas-lista [data-coluna-item="resumo-em"] [data-direcao="cima"]').click();
    assert.deepEqual((await ordemCabecalho()).slice(4, 7), ['estado', 'resumo-em', 'resumo'], 'subiu uma posição');
    assert.deepEqual((await ordemPainel()).slice(4, 7), ['estado', 'resumo-em', 'resumo']);
    assert.equal(await page.locator('#restaurar-ordem').isDisabled(), false);
    await page.locator('#restaurar-ordem').click();
    assert.deepEqual(await ordemCabecalho(), ['titulo', 'canal', 'duracao', 'adicionado', 'estado', 'resumo', 'resumo-em', 'resumo-estado']);
    assert.equal(await page.locator('#restaurar-ordem').isDisabled(), true);

    const divisoria = page.locator('th[data-coluna="resumo-em"] .redimensionar-coluna');
    const larguraAntes = Number(await divisoria.getAttribute('aria-valuenow'));
    await divisoria.focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    await dormir(200);
    assert.equal(Number(await divisoria.getAttribute('aria-valuenow')), larguraAntes + 30, 'largura ajustada pelo teclado');
    await page.screenshot({ path: join(evidencia, '9-painel-visualizacao.png') });
  });

  await teste('quem já tem ordem salva recebe a coluna nova no lugar padrão, sem perder a ordem', async () => {
    await irParaBiblioteca();
    // Ordem gravada antes de a coluna existir: canal antes de vídeo.
    await page.evaluate(() => localStorage.setItem('contextflow.biblioteca.visual', JSON.stringify({
      ordemColunas: ['canal', 'titulo', 'duracao', 'adicionado', 'estado', 'resumo', 'resumo-estado'],
    })));
    await page.reload();
    await page.locator('#corpo-biblioteca tr[data-id]').first().waitFor();
    assert.deepEqual(await ordemCabecalho(), ['canal', 'titulo', 'duracao', 'adicionado', 'estado', 'resumo', 'resumo-em', 'resumo-estado']);
    assert.deepEqual(await ordemPainel(), ['canal', 'titulo', 'duracao', 'adicionado', 'estado', 'resumo', 'resumo-em', 'resumo-estado']);

    // Ordem gravada que já inclui a coluna: é respeitada como está.
    await page.evaluate(() => localStorage.setItem('contextflow.biblioteca.visual', JSON.stringify({
      ordemColunas: ['titulo', 'resumo-em', 'canal', 'duracao', 'adicionado', 'estado', 'resumo', 'resumo-estado'],
    })));
    await page.reload();
    await page.locator('#corpo-biblioteca tr[data-id]').first().waitFor();
    assert.deepEqual(await ordemCabecalho(), ['titulo', 'resumo-em', 'canal', 'duracao', 'adicionado', 'estado', 'resumo', 'resumo-estado']);
  });

  await teste('resumo concluído com a grade ordenada por "Resumo em" move a linha sem recarregar a lista', async () => {
    await irParaBiblioteca();
    const cabecalho = page.locator('th[data-coluna="resumo-em"] button');
    await cabecalho.click();
    await esperarLista();
    await cabecalho.click();
    await esperarLista();
    await rolarParaBaixo();
    assert.equal(await textoResumoEm('el-028'), '—', 'sem resumo: está no fim');
    const antes = { ...contagem };
    await pedirResumo('el-028');
    await esperarTrabalhos();
    // A interface só descobre o fim pela fila: espera a consulta de posição.
    for (let i = 0; i < 150 && contagem.posicao === antes.posicao; i++) await dormir(100);
    await rolarParaTopo();
    // A resposta da posição ainda pode estar chegando: espera a linha chegar.
    await page.waitForFunction(() => document.querySelector('#corpo-biblioteca tr[data-id]')?.dataset.id === 'el-028', null, { timeout: 10000 });
    const { resumoEm } = await api('/api/biblioteca/el-028');
    assert.equal(await textoResumoEm('el-028'), await textoDoInstante(resumoEm));
    await page.waitForFunction(() => /RESUMO-CONTROLADO/.test(document.querySelector('#corpo-biblioteca tr[data-id="el-028"] td.celula-resumo')?.textContent ?? ''));
    assert.equal(contagem.lista, antes.lista, 'nenhuma recarga da lista');
    assert.ok(contagem.posicao > antes.posicao, 'a posição veio do motor');
    const servidor = await ordemServidor({ ordenacao: 'resumo_em', ordenacaoDirecao: 'desc' });
    const naTela = await idsNaTela();
    assert.deepEqual(naTela, servidor.ids.slice(0, naTela.length), 'a grade continua na ordem do motor');
    await page.screenshot({ path: join(evidencia, '11-resumo-concluido-ordenado.png') });
  });

  assert.deepEqual(erros, [], 'nenhum erro de página');
} catch (erro) {
  falhas.push(`execução: ${erro.message}`);
  console.error(erro);
} finally {
  await browser?.close().catch(() => {});
  await app.encerrar();
  mock.close();
}

console.log(`\n${total - falhas.length}/${total} cenários OK`);
process.exit(falhas.length === 0 ? 0 : 1);
