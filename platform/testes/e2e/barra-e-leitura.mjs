/**
 * Barra de ferramentas e ações de leitura da Biblioteca — SPEC
 * 2026-12-20-barra-de-ferramentas-e-acoes-de-leitura.
 *
 * App real (motor e interface no mesmo processo), dados descartáveis e Chromium
 * real. Os vídeos, as transcrições e os resumos entram direto nas tabelas; o
 * provedor de IA é simulado. Nenhum serviço, modelo ou YouTube real.
 *
 * Execução: `npm run test:e2e:barra-e-leitura`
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
const pasta = mkdtempSync(join(raiz, 'testes/.tmp/barra-e-leitura-'));
const evidencia = resolve(process.env.CONTEXTFLOW_EVIDENCIAS ?? pasta);
mkdirSync(evidencia, { recursive: true });
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));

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
await new Promise((ok) => mock.listen(0, '127.0.0.1', ok));
const baseMock = `http://127.0.0.1:${mock.address().port}`;

/* ----------------------------------------------------------- aplicação ---- */

const app = criarAplicacao(carregarConfig({ ...process.env, CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste' }), {
  executorYtdlp: executor,
  concorrencia: 1,
  httpIA: (entrada, opcoes) => fetch(`${baseMock}${new URL(String(entrada)).pathname}`, opcoes),
});
app.iniciarPersistencia();

/** 620 vídeos: duas páginas de 500, para a leitura em lote ir além do carregado. */
const TOTAL = 620;
const DO_ALFA = 300;
const resumoLongo = (id) => {
  const paragrafos = [];
  for (let i = 1; i <= 14; i++) paragrafos.push(`Parágrafo ${i} do resumo de ${id}: texto de leitura suficientemente longo para que a região de rolagem da célula tenha conteúdo fora da área visível.`);
  return `## Resumo de ${id}\n\n${paragrafos.join('\n\n')}\n\n- ponto um\n- ponto dois`;
};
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
    const id = `bl-${String(i).padStart(3, '0')}`;
    const criado = new Date(Date.UTC(2026, 0, 1) + i * 3600000).toISOString();
    const canal = i < DO_ALFA ? 'canal-alfa' : 'canal-beta';
    inserir.run(id, `b${String(i).padStart(10, '0')}`, `Vídeo ${String(i).padStart(3, '0')}`, canal, canal === 'canal-alfa' ? 'Canal Alfa' : 'Canal Beta', 60 + i, `https://www.youtube.com/watch?v=b${String(i).padStart(10, '0')}`, criado, criado);
    inserirT.run(`t-${id}`, id, criado);
    for (let s = 0; s < 2; s++) inserirS.run(`t-${id}`, s, s * 4000, s * 4000 + 3800, `Trecho ${s} de ${id}.`);
    inserirV.run(randomUUID(), id, resumoLongo(id), criado, criado);
  }
  for (const [id, titulo] of [['col-a', 'Coleção A'], ['col-b', 'Coleção B']]) {
    db.prepare('INSERT INTO colecoes(id,titulo) VALUES(?,?)').run(id, titulo);
  }
  db.exec('COMMIT');
}
await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok));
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
const contarNoBanco = (sql, ...params) => Number(app.banco.db.prepare(sql).get(...params).n);
/** Espera a contagem no banco (a linha de resultado pode ser de uma ação anterior). */
const esperarNoBanco = async (sql, params, esperado) => {
  for (let i = 0; i < 100; i++) {
    if (contarNoBanco(sql, ...params) === esperado) return;
    await dormir(50);
  }
  assert.equal(contarNoBanco(sql, ...params), esperado, `contagem no banco: ${sql}`);
};

/* ------------------------------------------------------------ navegador ---- */

let browser, page;
const falhas = [], erros = [];
let total = 0;
const teste = async (nome, fn) => {
  total++;
  try { await fn(); console.log(`PASS ${nome}`); }
  catch (e) {
    falhas.push(nome);
    console.error(`FAIL ${nome}: ${e.stack}`);
    await page.screenshot({ path: join(evidencia, `barra-e-leitura-falha-${total}.png`) }).catch(() => {});
  } finally { await page.setViewportSize({ width: 1440, height: 1000 }).catch(() => {}); }
};

try {
  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find((p) => p && existsSync(p)) ?? undefined;
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => erros.push(e.message));

  /* ---------------------------------------------------------- utilidades */

  const irParaBiblioteca = async (largura = 1440) => {
    await page.setViewportSize({ width: largura, height: 1000 });
    await page.goto(base + '/#biblioteca');
    await page.evaluate(() => {
      localStorage.removeItem('contextflow.biblioteca.visual');
      sessionStorage.removeItem('contextflow.biblioteca.ordem');
    });
    await page.reload();
    await page.locator('#corpo-biblioteca tr[data-id]').first().waitFor();
    await page.waitForFunction(() => document.querySelector('#biblioteca-viewport')?.getAttribute('aria-busy') === 'false');
    await dormir(250);
  };
  const contador = () => page.locator('#contador-selecao').textContent();
  const esperarContador = (n, r) => page.waitForFunction(([a, b]) => document.querySelector('#contador-selecao')?.textContent === `${a} selecionados · ${b} resultados`, [n, r]);
  const selecionar = async (n = 3) => {
    const caixas = page.locator('#corpo-biblioteca tr[data-id] input[type="checkbox"]');
    for (let i = 0; i < n; i++) await caixas.nth(i).check();
    await page.waitForFunction((a) => document.querySelector('#contador-selecao')?.textContent.startsWith(`${a} selecionado`), n);
    await dormir(150);
  };
  const limparSelecao = async () => {
    if (!(await page.locator('#limpar-selecao').isDisabled())) await page.locator('#limpar-selecao').click();
    await page.waitForFunction(() => document.querySelector('#contador-selecao')?.textContent.startsWith('0 selecionados'));
    await dormir(150);
  };

  /** Retrato da barra: nível, altura, uma linha, sobreposições, rolagem. */
  const medir = () => page.evaluate(() => {
    const barra = document.querySelector('#barra-biblioteca');
    const linha = document.querySelector('#barra-linha');
    const grade = document.querySelector('#biblioteca-viewport');
    const controles = [...barra.querySelectorAll('button, select, .contador-selecao')].filter((e) => e.getClientRects().length)
      .map((e) => { const r = e.getBoundingClientRect(); return { id: e.id || e.className.split(' ')[0], x: r.left, y: r.top, w: r.width, h: r.height }; });
    const sobreposicoes = controles.flatMap((a, i) => controles.slice(i + 1)
      .filter((b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1)
      .map((b) => `${a.id}×${b.id}`));
    const centros = controles.map((c) => c.y + c.h / 2);
    return {
      nivel: Number(barra.dataset.nivel),
      altura: Math.round(barra.getBoundingClientRect().height),
      umaLinha: centros.length > 0 && Math.max(...centros) - Math.min(...centros) <= 2,
      sobreposicoes,
      rola: linha.scrollWidth > linha.clientWidth + 1,
      transbordoPagina: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      espacoAteGrade: Math.round(grade.getBoundingClientRect().top - barra.getBoundingClientRect().top),
      visiveis: controles.map((c) => c.id),
    };
  });
  const abrirColecoes = async () => {
    if (await page.locator('#abrir-colecoes').isVisible()) {
      await page.locator('#abrir-colecoes').click();
      await page.locator('#bloco-colecoes').waitFor({ state: 'visible' });
      return true;
    }
    return false;
  };
  const painelVisivel = () => page.evaluate(() => document.querySelector('#bloco-colecoes').getClientRects().length > 0);
  const foco = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);

  /* ------------------------------------------------- 1. barra em uma linha */

  const LARGURAS_DESKTOP = [1920, 1600, 1440, 1366, 1280];
  const LARGURAS_EXTREMAS = [1024, 768, 390];
  const niveis = {};

  await teste('De 1920 a 1280 px, com e sem seleção: uma linha, sem sobreposição, sem rolagem; a grade não se move', async () => {
    for (const largura of LARGURAS_DESKTOP) {
      await irParaBiblioteca(largura);
      const livre = await medir();
      await page.screenshot({ path: join(evidencia, `barra-${largura}-livre.png`) });
      await selecionar(3);
      const selecao = await medir();
      await page.screenshot({ path: join(evidencia, `barra-${largura}-selecao.png`) });
      niveis[largura] = { livre: livre.nivel, selecao: selecao.nivel };
      for (const [estado, m] of [['livre', livre], ['selecao', selecao]]) {
        assert.ok(m.umaLinha, `${largura}px ${estado}: controles fora de uma linha`);
        assert.ok(m.altura <= 34, `${largura}px ${estado}: barra com ${m.altura}px`);
        assert.deepEqual(m.sobreposicoes, [], `${largura}px ${estado}: controles sobrepostos`);
        assert.equal(m.rola, false, `${largura}px ${estado}: a linha não pode rolar`);
        assert.ok(m.nivel <= 5, `${largura}px ${estado}: nível ${m.nivel} (rolagem) inesperado`);
        assert.ok(m.transbordoPagina <= 0, `${largura}px ${estado}: página transbordando ${m.transbordoPagina}px`);
      }
      assert.ok(Math.abs(livre.espacoAteGrade - selecao.espacoAteGrade) <= 1, `${largura}px: a seleção deslocou a grade (${livre.espacoAteGrade} → ${selecao.espacoAteGrade})`);
      for (const id of ['contador-selecao', 'selecionar-visiveis', 'limpar-selecao', 'reimportar-selecao', 'gerar-resumos-selecao', 'gerar-resumos-estilo', 'remover-selecao', 'abrir-colunas']) {
        assert.ok(selecao.visiveis.includes(id), `${largura}px: ${id} não está na linha`);
      }
      assert.ok(selecao.visiveis.includes('colecao-destino') || selecao.visiveis.includes('abrir-colecoes'), `${largura}px: coleções inacessíveis`);
      await limparSelecao();
    }
    console.log('  níveis por largura:', JSON.stringify(niveis));
    // Quanto menor a janela, mais compacto (nunca o contrário).
    for (let i = 1; i < LARGURAS_DESKTOP.length; i++) {
      assert.ok(niveis[LARGURAS_DESKTOP[i]].selecao >= niveis[LARGURAS_DESKTOP[i - 1]].selecao, 'níveis devem crescer quando a janela encolhe');
    }
  });

  await teste('Acesso direto: "Reimportar" e "Gerar resumos" agem com um clique, sem menu intermediário', async () => {
    for (const largura of [1440, 1280]) {
      await irParaBiblioteca(largura);
      await selecionar(3);
      // Gerar resumos: um clique abre a confirmação (sem passar por menu).
      await page.locator('#gerar-resumos-selecao').click();
      await page.locator('#dialogo-resumos').waitFor({ state: 'visible' });
      await page.locator('#resumos-fechar').click();
      await page.locator('#dialogo-resumos').waitFor({ state: 'hidden' });
      // Reimportar: um clique envia a ação em lote com os IDs selecionados.
      // A resposta é simulada para não enfileirar importação de verdade.
      const lote = page.waitForRequest((r) => r.url().endsWith('/api/biblioteca/lote') && r.method() === 'POST');
      await page.route('**/api/biblioteca/lote', (rota) => rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, dados: { processados: 3, falhas: [] } }) }));
      await page.locator('#reimportar-selecao').click();
      const corpo = (await lote).postDataJSON();
      await page.unroute('**/api/biblioteca/lote');
      assert.equal(corpo.acao, 'reimportar');
      assert.equal(corpo.ids.length, 3);
      await limparSelecao();
    }
  });

  await teste('Larguras extremas (1024, 768 e 390 px): uma linha, sem sobreposição, tudo alcançável por teclado', async () => {
    for (const largura of LARGURAS_EXTREMAS) {
      await irParaBiblioteca(largura);
      await selecionar(3);
      const m = await medir();
      await page.screenshot({ path: join(evidencia, `barra-${largura}-selecao.png`) });
      assert.ok(m.umaLinha, `${largura}px: controles fora de uma linha`);
      assert.ok(m.altura <= 38, `${largura}px: barra com ${m.altura}px`);
      assert.deepEqual(m.sobreposicoes, [], `${largura}px: controles sobrepostos`);
      assert.ok(m.transbordoPagina <= 0, `${largura}px: página transbordando ${m.transbordoPagina}px`);
      // Teclado: Tab percorre todos os controles da linha e, a cada parada, o
      // controle focado fica inteiro dentro da área visível da linha.
      const controles = m.visiveis.filter((id) => id !== 'contador-selecao');
      const visitados = [];
      const primeiro = page.locator(`#${controles[0]}`);
      await primeiro.focus();
      visitados.push(await foco());
      for (let i = 1; i < controles.length; i++) {
        await page.keyboard.press('Tab');
        const parada = await page.evaluate(() => {
          const el = document.activeElement;
          const r = el.getBoundingClientRect();
          const linha = document.querySelector('#barra-linha').getBoundingClientRect();
          return { id: el.id || el.className.split(' ')[0], dentro: r.left >= linha.left - 1 && r.right <= linha.right + 1 };
        });
        assert.ok(parada.dentro, `${largura}px: ${parada.id} focado por teclado fica fora da área visível`);
        visitados.push(parada.id);
      }
      assert.deepEqual(visitados, controles, `${largura}px: a ordem do teclado não percorreu a linha`);
      console.log(`  ${largura}px: nível ${m.nivel}, rola=${m.rola}`);
      await limparSelecao();
    }
  });

  await teste('Coleções no painel (1440 px): abrir, teclado, Escape, clique fora; criar, adicionar e retirar', async () => {
    await irParaBiblioteca(1440);
    await selecionar(3);
    assert.equal(await abrirColecoes(), true, 'com seleção em 1440 px as coleções ficam no painel');
    const painel = await page.evaluate(() => {
      const b = document.querySelector('#bloco-colecoes').getBoundingClientRect();
      return { dentro: b.left >= 0 && b.right <= window.innerWidth && b.top >= 0 && b.bottom <= window.innerHeight };
    });
    assert.ok(painel.dentro, 'painel dentro da janela');
    assert.equal(await page.locator('#abrir-colecoes').getAttribute('aria-expanded'), 'true');
    assert.equal(await foco(), 'colecao-destino', 'o foco entra pelo seletor');
    // Tab percorre os controles do painel e volta ao botão. "Retirar" só
    // existe com um filtro de coleção ativo, então não entra nesta volta.
    await page.locator('#colecao-destino').selectOption('col-a');
    const ordem = [];
    for (let i = 0; i < 3; i++) { await page.keyboard.press('Tab'); ordem.push(await foco()); }
    assert.deepEqual(ordem, ['adicionar-colecao', 'nova-colecao', 'abrir-colecoes']);
    // Escape fecha e devolve o foco ao botão.
    await page.keyboard.press('Escape');
    assert.equal(await painelVisivel(), false);
    assert.equal(await page.locator('#abrir-colecoes').getAttribute('aria-expanded'), 'false');
    assert.equal(await foco(), 'abrir-colecoes');
    // Clique fora fecha.
    await abrirColecoes();
    await page.locator('.topo-titulo h1').first().click();
    assert.equal(await painelVisivel(), false);
    // Nova coleção pelo painel.
    await abrirColecoes();
    await page.locator('#nova-colecao').click();
    await page.locator('#nome-colecao').fill('Coleção do painel');
    await page.locator('#formulario-colecao button[type=submit]').click();
    await page.waitForFunction(() => [...document.querySelectorAll('#colecao-destino option')].some((o) => o.textContent.startsWith('Coleção do painel')));
    const nova = await page.evaluate(() => [...document.querySelectorAll('#colecao-destino option')].find((o) => o.textContent.startsWith('Coleção do painel')).value);
    assert.equal(await page.locator('#colecao-destino').inputValue(), nova, 'a coleção criada vira o destino');
    assert.equal(await painelVisivel(), false, 'o painel fecha ao acionar');
    // Adicionar pelo painel.
    await abrirColecoes();
    const lote = page.waitForRequest((r) => r.url().endsWith('/api/biblioteca/lote') && r.method() === 'POST');
    await page.locator('#adicionar-colecao').click();
    const corpo = (await lote).postDataJSON();
    assert.equal(corpo.acao, 'colecao');
    assert.equal(corpo.colecaoId, nova);
    assert.equal(corpo.ids.length, 3);
    await esperarNoBanco('SELECT COUNT(*) n FROM colecao_videos WHERE colecao_id=?', [nova], 3);
    assert.equal(await painelVisivel(), false);
    // Retirar pelo painel (exige o filtro da coleção, como antes).
    await page.locator('#abrir-filtros').click();
    await page.locator('#filtro-colecao').selectOption(nova);
    await page.waitForFunction(() => document.querySelectorAll('#corpo-biblioteca tr[data-id]').length === 3);
    await selecionar(3);
    await abrirColecoes();
    const exclusao = page.waitForRequest((r) => r.method() === 'DELETE' && r.url().includes('/api/colecoes/'));
    await page.locator('#desvincular-colecao').click();
    await exclusao;
    await esperarNoBanco('SELECT COUNT(*) n FROM colecao_videos WHERE colecao_id=?', [nova], 0);
    await limparSelecao();
    await page.locator('#limpar-filtros').click();
  });

  await teste('Coleções na linha (1920 px): os mesmos controles, sem painel', async () => {
    // Em 1920 px tudo cabe na linha. Se a fonte da máquina for mais larga e
    // não couber, a conferência é feita em 2560 px.
    await irParaBiblioteca(1920);
    await selecionar(3);
    let m = await medir();
    const largura = m.nivel === 0 ? 1920 : 2560;
    if (largura !== 1920) { await irParaBiblioteca(2560); await selecionar(3); m = await medir(); }
    console.log(`  coleções na linha em ${largura}px (nível ${m.nivel})`);
    assert.equal(m.nivel, 0, `nível esperado 0 em ${largura} px, veio ${m.nivel}`);
    assert.ok(m.visiveis.includes('colecao-destino') && m.visiveis.includes('adicionar-colecao') && m.visiveis.includes('desvincular-colecao') && m.visiveis.includes('nova-colecao'));
    assert.equal(await page.locator('#abrir-colecoes').isVisible(), false);
    await page.locator('#colecao-destino').selectOption('col-a');
    const lote = page.waitForRequest((r) => r.url().endsWith('/api/biblioteca/lote') && r.method() === 'POST');
    await page.locator('#adicionar-colecao').click();
    assert.equal((await lote).postDataJSON().colecaoId, 'col-a');
    await esperarNoBanco('SELECT COUNT(*) n FROM colecao_videos WHERE colecao_id=?', ['col-a'], 3);
    await limparSelecao();
  });

  await teste('Níveis de compactação: rótulo curto, ícones com nome acessível e dica, contador', async () => {
    await irParaBiblioteca(1920);
    await selecionar(3);
    const amplo = await page.evaluate(() => ({
      nivel: Number(document.querySelector('#barra-biblioteca').dataset.nivel),
      rotulo: document.querySelector('#selecionar-visiveis').textContent,
      acao: document.querySelector('#reimportar-selecao .rotulo-acao').getClientRects().length > 0,
      icone: document.querySelector('#reimportar-selecao .icone').getClientRects().length > 0,
      dica: document.querySelector('#reimportar-selecao').getAttribute('title'),
      contador: document.querySelector('#contador-selecao').innerText,
    }));
    assert.ok(amplo.nivel <= 1, `1920 px deveria ficar no nível 0 ou 1, veio ${amplo.nivel}`);
    assert.equal(amplo.rotulo, 'Selecionar todos os resultados');
    assert.equal(amplo.acao, true);
    assert.equal(amplo.icone, false);
    assert.equal(amplo.dica, null, 'com rótulo visível não há dica redundante');
    assert.match(amplo.contador, /^3 selecionados · 620 resultados$/);
    await limparSelecao();

    await irParaBiblioteca(1024);
    await selecionar(3);
    const compacto = await page.evaluate(() => ({
      nivel: Number(document.querySelector('#barra-biblioteca').dataset.nivel),
      rotulo: document.querySelector('#selecionar-visiveis').textContent,
      nome: document.querySelector('#selecionar-visiveis').getAttribute('aria-label'),
      acao: document.querySelector('#reimportar-selecao .rotulo-acao').getClientRects().length > 0,
      icone: document.querySelector('#reimportar-selecao .icone').getClientRects().length > 0,
      dica: document.querySelector('#reimportar-selecao').getAttribute('title'),
      nomeAcao: document.querySelector('#reimportar-selecao').getAttribute('aria-label'),
      contador: document.querySelector('#contador-selecao').innerText,
      contadorTexto: document.querySelector('#contador-selecao').textContent,
      modo: document.querySelector('.modo-item .rotulo-modo').getClientRects().length > 0,
      nomeModo: document.querySelector('.modo-item').getAttribute('aria-label'),
    }));
    assert.ok(compacto.nivel >= 5, `1024 px deveria chegar ao nível 5, veio ${compacto.nivel}`);
    assert.equal(compacto.rotulo, 'Selecionar todos');
    assert.equal(compacto.nome, 'Selecionar todos os resultados');
    assert.equal(compacto.acao, false);
    assert.equal(compacto.icone, true);
    assert.equal(compacto.dica, 'Reimportar');
    assert.equal(compacto.nomeAcao, 'Reimportar');
    assert.equal(compacto.contador, '3 selecionados');
    assert.equal(compacto.contadorTexto, '3 selecionados · 620 resultados');
    assert.equal(compacto.modo, false);
    assert.equal(compacto.nomeModo, 'Ampliado');
    await limparSelecao();
  });

  await teste('A frase sobre IDs fora do filtro não existe; a seleção continua valendo para o conjunto inteiro', async () => {
    await irParaBiblioteca(1440);
    assert.equal(await page.locator('#aviso-selecao').count(), 0);
    assert.equal(await page.evaluate(() => document.body.innerText.includes('As ações incluem todos os IDs selecionados')), false);
    const m0 = await medir();
    await page.locator('#abrir-filtros').click();
    await page.locator('#filtro-canal').selectOption('canal-alfa');
    await page.waitForFunction((n) => document.querySelector('#biblioteca-viewport')?.dataset.total === String(n) && document.querySelector('#biblioteca-viewport')?.getAttribute('aria-busy') === 'false', DO_ALFA);
    await page.locator('#selecionar-visiveis').click();
    await esperarContador(DO_ALFA, DO_ALFA);
    const m1 = await medir();
    assert.ok(m1.umaLinha && m1.altura <= 34, 'com tudo selecionado a barra segue em uma linha');
    assert.ok(Math.abs(m0.espacoAteGrade - m1.espacoAteGrade) <= 1, 'a grade não se move');
    await limparSelecao();
    await page.locator('#limpar-filtros').click();
  });

  await teste('Nenhuma exceção JavaScript na página', async () => assert.deepEqual(erros, []));

  console.log(`\n${total - falhas.length}/${total} cenários de barra e leitura aprovados. Vídeos inseridos direto no banco; não é serviço/modelo real.`);
  console.log(`evidências: ${evidencia}`);
  process.exitCode = falhas.length ? 1 : 0;
} finally {
  await browser?.close();
  await app.encerrar();
  mock.close();
}
