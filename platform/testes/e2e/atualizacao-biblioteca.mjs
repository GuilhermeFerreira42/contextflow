/**
 * Atualização da Biblioteca por linha — SPEC f8-atualizacao-biblioteca-por-linha.
 *
 * App real (motor e interface no mesmo processo), dados descartáveis e Chromium
 * real. Ingestão simulada por `executorYtdlp` dublê (com portão para segurar um
 * item) e provedor de IA simulado: nenhum serviço, modelo ou YouTube real.
 *
 * Execução: `npm run test:e2e:atualizacao-biblioteca`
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
import { ErroDominio } from '../../src/motor/src/nucleo/erros.ts';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
mkdirSync(join(raiz, 'testes/.tmp'), { recursive: true });
const pasta = mkdtempSync(join(raiz, 'testes/.tmp/atualizacao-biblioteca-'));
const evidencia = resolve(process.env.CONTEXTFLOW_EVIDENCIAS ?? pasta);
mkdirSync(evidencia, { recursive: true });
const dormir = (ms) => new Promise(ok => setTimeout(ok, ms));
const url = (id) => `https://www.youtube.com/watch?v=${id}`;

/* ------------------------------------------------------------- dublês ---- */

const VIDEOS = {
  atA00000001: {}, atA00000002: {}, atA00000003: {}, atA00000004: {},
  atB00000001: {}, atB00000002: {}, atB00000003: {},
  atC00000001: { titulo: 'AAA Novo 1' }, atC00000002: { titulo: 'AAA Novo 2' }, atC00000003: { titulo: 'Vídeo 250x' },
  atD00000001: {},
  atE00000001: {},
  atF00000001: {}, atF00000002: {}, atF00000004: { falhar: true },
  atG00000001: {}, atG00000002: {}, atG00000003: {},
};

/**
 * Portão do lote: `chegou` resolve quando o primeiro item chega; `passou()`
 * deixa passar os `livres` primeiros e segura os seguintes até `soltar()`.
 *
 * A fila pega o próximo trabalho por `criado_em, id` e os itens de um lote
 * nascem no mesmo instante: a ordem é a do id (aleatório). O teste não pode
 * depender dela, então segura "todos menos o primeiro", seja qual for.
 */
function criarPortao(livres = 0) {
  let chegou; let soltar; let restantes = livres; let avisou = false;
  const promessa = new Promise(ok => { soltar = ok; });
  return {
    chegou: new Promise(ok => { chegou = ok; }),
    soltar,
    async passou() {
      if (!avisou) { avisou = true; chegou(); }
      if (restantes > 0) { restantes--; return; }
      await promessa;
    },
  };
}
let portaoLote = null;

const executor = {
  async disponivel() { return { disponivel: true, versao: 'fixture', caminho: 'fixture' }; },
  async inspecionar(entrada) {
    const id = new URL(entrada).searchParams.get('v');
    if (portaoLote) await portaoLote.passou();
    const item = VIDEOS[id] ?? {};
    if (item.falhar) throw new ErroDominio('video_indisponivel', 'Este vídeo não está disponível.', 502);
    return { id, titulo: item.titulo ?? `Vídeo ${id}`, canalId: 'canal-alfa', canalNome: 'Canal Alfa', duracaoSegundos: 120,
      miniaturaUrl: null, publicadoEm: null, legendasManuais: [], legendasAutomaticas: ['pt'] };
  },
  async baixarLegenda(entrada) {
    const id = new URL(entrada).searchParams.get('v');
    return { idioma: 'pt', origem: 'manual', segmentos: [{ inicioMs: 0, fimMs: 4000, texto: `FONTE-${id}. Segunda frase.` }] };
  },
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

const TOTAL_SEMEADO = 520; // mais de uma página: a grade carrega 500 por vez
{
  const db = app.banco.db;
  const inserir = db.prepare(`INSERT INTO videos(id,youtube_id,titulo,canal_id,canal_nome,duracao_segundos,url,miniatura_url,publicado_em,estado,criado_em,atualizado_em)
    VALUES(?,?,?,?,?,?,?,NULL,NULL,'pronto',?,?)`);
  const inserirT = db.prepare(`INSERT INTO transcricoes(id,video_id,idioma,origem,estado,motivo,atualizado_em) VALUES(?,?,'pt','manual','pronta',NULL,?)`);
  const inserirS = db.prepare('INSERT INTO segmentos(transcricao_id,ordem,inicio_ms,fim_ms,texto) VALUES(?,?,?,?,?)');
  const inserirV = db.prepare(`INSERT INTO resumos_versoes(id,video_id,estilo,revisao_instrucoes,revisao_transcricao,provedor,modelo,texto,estado,erro,trabalho_id,criado_em,atualizado_em)
    VALUES(?,?,'personalizado','r1','x','ollama','fixture',?,'pronto',NULL,NULL,?,?)`);
  db.exec('BEGIN');
  for (let i = 0; i < TOTAL_SEMEADO; i++) {
    const criado = new Date(Date.UTC(2026, 0, 1, 0, 0, 0) + i * 60_000).toISOString();
    const id = `sem-${String(i).padStart(3, '0')}`;
    const yt = `e${String(i).padStart(10, '0')}`;
    inserir.run(id, yt, `Vídeo ${String(i).padStart(3, '0')}`, i % 2 ? 'canal-beta' : 'canal-alfa', i % 2 ? 'Canal Beta' : 'Canal Alfa',
      60 + (i * 37) % 900, url(yt), criado, criado);
    // Os três mais recentes têm transcrição e resumo pronto.
    if (i >= TOTAL_SEMEADO - 3) {
      inserirT.run(`t-${id}`, id, criado);
      for (let s = 0; s < 3; s++) inserirS.run(`t-${id}`, s, s * 4000, s * 4000 + 3800, `Trecho ${s} de ${id}.`);
      inserirV.run(randomUUID(), id, `## Resumo de ${id}\n\n- ponto um\n- ponto dois`, criado, criado);
    }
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
    await page.screenshot({ path: join(evidencia, `atualizacao-biblioteca-falha-${total}.png`) }).catch(() => {});
    // O que a tela mostrava quando falhou: sem isso só resta o screenshot.
    const retrato = await page.evaluate(() => {
      const vp = document.querySelector('#biblioteca-viewport');
      const area = vp?.getBoundingClientRect();
      return {
        viewport: vp ? { ...vp.dataset, scrollTop: vp.scrollTop, clientHeight: vp.clientHeight, scrollHeight: vp.scrollHeight } : null,
        destacadas: [...document.querySelectorAll('#corpo-biblioteca tr[data-destaque]')].map((tr) => tr.dataset.id),
        primeiras: [...document.querySelectorAll('#corpo-biblioteca tr[data-id]')].slice(0, 3).map((tr) => {
          const r = tr.getBoundingClientRect();
          return `${tr.dataset.id}@${Math.round(r.top)}..${Math.round(r.bottom)}`;
        }),
        areaVisivel: area ? `${Math.round(area.top)}..${Math.round(area.bottom)}` : null,
        aviso: document.querySelector('#aviso-entrada-biblioteca')?.hidden ? null : document.querySelector('#aviso-entrada-texto')?.textContent,
        busca: document.querySelector('#busca')?.value,
        rodape: document.querySelector('#carregamento-biblioteca')?.textContent,
        contador: document.querySelector('#contador')?.textContent,
      };
    }).catch(() => null);
    console.error(`estado da tela: ${JSON.stringify(retrato)}`);
  }
  finally {
    // Um cenário que falha no meio não pode segurar o trabalhador único e
    // derrubar os seguintes: o portão aberto é liberado e a fila esvazia.
    portaoLote?.soltar();
    portaoLote = null;
    await esperarTrabalhos().catch(() => {});
  }
};

/* Contagem de pedidos: é ela que prova que a lista não foi recarregada. */
const contagem = { lista: 0, posicao: 0, resumo: {}, video: {}, resumosLidos: [] };
const LITERAIS = new Set(['ids', 'posicao', 'situacoes-resumo', 'playlists', 'canais', 'meses']);

try {
  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on('pageerror', e => erros.push(e.message));
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname === '/api/biblioteca' && u.searchParams.get('limite') !== '1') contagem.lista++;
    if (u.pathname === '/api/biblioteca/posicao') contagem.posicao++;
    const partes = u.pathname.split('/');
    if (partes[2] === 'biblioteca' && partes[4] === 'resumo') {
      const id = decodeURIComponent(partes[3]);
      contagem.resumo[id] = (contagem.resumo[id] ?? 0) + 1;
      contagem.resumosLidos.push({ id, temParametro: u.searchParams.get('desatualizado') === '1', dados: null });
    } else if (partes[2] === 'biblioteca' && partes.length === 4 && !LITERAIS.has(partes[3])) {
      const id = decodeURIComponent(partes[3]);
      contagem.video[id] = (contagem.video[id] ?? 0) + 1;
    }
  });
  page.on('response', async (r) => {
    const u = new URL(r.url());
    const partes = u.pathname.split('/');
    if (partes[2] !== 'biblioteca' || partes[4] !== 'resumo') return;
    const id = decodeURIComponent(partes[3]);
    const alvo = [...contagem.resumosLidos].reverse().find((x) => x.id === id && x.dados === null);
    if (!alvo) return;
    try { alvo.dados = (await r.json()).dados; } catch { alvo.dados = {}; }
  });

  /* ---------------------------------------------------------- utilidades */

  const irParaBiblioteca = async () => {
    await page.goto(base + '/#biblioteca');
    await page.evaluate(() => sessionStorage.removeItem('contextflow.biblioteca.ordem'));
    await page.reload();
    await page.locator('#corpo-biblioteca tr[data-id]').first().waitFor();
    await page.waitForFunction(() => document.querySelector('#biblioteca-viewport')?.getAttribute('aria-busy') === 'false');
    await dormir(400);
    await page.evaluate(() => {
      window.__carregando = 0;
      const rodape = document.querySelector('#carregamento-biblioteca');
      new MutationObserver(() => { if (rodape.textContent.includes('Carregando vídeos')) window.__carregando++; })
        .observe(rodape, { childList: true, characterData: true, subtree: true });
    });
  };
  const carregarLista = async () => {
    await page.waitForFunction(() => document.querySelector('#biblioteca-viewport')?.getAttribute('aria-busy') === 'false');
    await dormir(500);
    // Trocar ordenação ou filtro recarrega a lista de propósito; o que os
    // cenários medem é o que acontece DEPOIS, com os vídeos entrando.
    await page.evaluate(() => { window.__carregando = 0; });
  };
  const enviarLote = async (ids) => {
    await page.locator('#abrir-adicionar-link').click();
    await page.locator('#dialogo-adicionar').waitFor({ state: 'visible' });
    if (!(await page.locator('#urls-lote-biblioteca').isVisible())) await page.locator('#painel-lote-biblioteca summary').click();
    await page.locator('#urls-lote-biblioteca').fill(ids.map(url).join('\n'));
    await page.locator('#formulario-lote-biblioteca button').click();
    await page.locator('#dialogo-adicionar').waitFor({ state: 'hidden' });
  };
  const linhaPorTitulo = (titulo) => page.locator('#corpo-biblioteca tr[data-id]', { has: page.locator('.titulo-video', { hasText: titulo }) });
  const esperarLinhas = (titulos) => page.waitForFunction((lista) => {
    const naTela = [...document.querySelectorAll('#corpo-biblioteca .titulo-video')].map((e) => e.textContent);
    return lista.every((t) => naTela.includes(t));
  }, titulos);
  const idsNaTela = () => page.evaluate(() => [...document.querySelectorAll('#corpo-biblioteca tr[data-id]')].map((tr) => tr.dataset.id));
  const textoDoAviso = () => page.evaluate(() => (document.querySelector('#aviso-entrada-biblioteca')?.hidden ? '' : document.querySelector('#aviso-entrada-texto')?.textContent ?? ''));
  /** Primeira linha visível, posição dela em pixels e rolagem. */
  const estadoDaLista = () => page.evaluate(() => {
    const vp = document.querySelector('#biblioteca-viewport');
    const area = vp.getBoundingClientRect();
    const topo = area.top + (vp.querySelector('thead')?.offsetHeight ?? 38);
    const linhas = [...vp.querySelectorAll('tbody tr[data-id]')].map((tr) => ({ id: tr.dataset.id, r: tr.getBoundingClientRect() }));
    const primeira = linhas.find((l) => l.r.bottom > topo + 1);
    return { scrollTop: vp.scrollTop, primeiraId: primeira?.id ?? null, deslocamento: primeira ? primeira.r.top - topo : null, altura: linhas[0]?.r.height ?? 0 };
  });
  const naTelaComDestaque = (id) => page.waitForFunction((alvo) => {
    const tr = document.querySelector(`#corpo-biblioteca tr[data-id="${alvo}"]`);
    if (!tr || tr.dataset.destaque !== 'true') return false;
    const vp = document.querySelector('#biblioteca-viewport').getBoundingClientRect();
    const r = tr.getBoundingClientRect();
    return r.top >= vp.top - 1 && r.bottom <= vp.bottom + 1;
  }, id);
  const semCarregando = () => page.evaluate(() => window.__carregando);

  /* ------------------------------------------------------------- cenários */

  await teste('lote no topo: vídeos entram um a um, com destaque, sem recarregar a lista', async () => {
    await irParaBiblioteca();
    const antes = { ...contagem };
    portaoLote = criarPortao(1); // o primeiro passa; os outros três esperam
    await enviarLote(['atA00000001', 'atA00000002', 'atA00000003', 'atA00000004']);
    await portaoLote.chegou; // o primeiro item está na vez
    const destacadas = page.locator('#corpo-biblioteca tr[data-id][data-destaque="true"]');
    await destacadas.first().waitFor();
    await dormir(700); // folga: uma segunda entrada apareceria aqui se o portão não segurasse
    assert.equal(await destacadas.count(), 1, 'só a linha nova destacada');
    const linha = destacadas.first();
    const fundo = await linha.locator('td').nth(1).evaluate((td) => getComputedStyle(td).backgroundColor);
    assert.notEqual(fundo, 'rgba(0, 0, 0, 0)', `fundo do destaque (${fundo})`);
    assert.equal((await idsNaTela())[0], await linha.getAttribute('data-id'), 'a linha nova está no topo');
    assert.equal((await page.locator('#contador').textContent()).trim(), '521 vídeos', 'só o primeiro entrou');
    assert.equal(contagem.lista, antes.lista, 'nenhuma recarga da lista até aqui');
    portaoLote.soltar();
    portaoLote = null;
    await esperarLinhas(['Vídeo atA00000001', 'Vídeo atA00000002', 'Vídeo atA00000003', 'Vídeo atA00000004']);
    await esperarTrabalhos();
    const servidor = await ordemServidor();
    const naTela = await idsNaTela();
    assert.deepEqual(naTela.slice(0, 4), servidor.ids.slice(0, 4), 'os quatro vídeos novos estão no topo, na ordem do motor');
    assert.equal(contagem.lista, antes.lista, 'nenhuma recarga da lista');
    assert.ok(contagem.posicao > antes.posicao && contagem.posicao <= antes.posicao + 4, 'posição consultada ao motor, não calculada na interface');
    assert.equal(await semCarregando(), 0, 'sem "Carregando vídeos…"');
    assert.equal((await page.locator('#contador').textContent()).trim(), `${servidor.total} vídeos`);
    await page.screenshot({ path: join(evidencia, '1-lote-no-topo.png') });
  });

  await teste('lote no meio: a lista não se mexe; aviso com "Mostrar" leva ao vídeo', async () => {
    await irParaBiblioteca();
    const altura = (await estadoDaLista()).altura;
    await page.evaluate((h) => { document.querySelector('#biblioteca-viewport').scrollTop = 20 * h; }, altura);
    await dormir(800);
    const antes = await estadoDaLista();
    const contagemAntes = { ...contagem };
    await enviarLote(['atB00000001', 'atB00000002', 'atB00000003']);
    await page.waitForFunction(() => /3 vídeos novos entraram na Biblioteca, fora da área visível/.test(document.querySelector('#aviso-entrada-texto')?.textContent ?? ''));
    await esperarTrabalhos();
    const depois = await estadoDaLista();
    assert.equal(depois.primeiraId, antes.primeiraId, 'mesmo vídeo no topo da área visível');
    assert.ok(Math.abs(depois.deslocamento - antes.deslocamento) < 0.5, `mesma posição em pixels (${antes.deslocamento} → ${depois.deslocamento})`);
    assert.ok(Math.abs((depois.scrollTop - antes.scrollTop) - 3 * depois.altura) < 0.5, 'rolagem interna compensa exatamente as 3 linhas inseridas acima');
    assert.ok(await page.locator('#mostrar-entrada-biblioteca').isVisible(), 'ação "Mostrar"');
    assert.ok(await page.locator('#abrir-entrada-biblioteca').isHidden(), 'sem "Abrir na Biblioteca" (o filtro não esconde)');
    assert.equal(contagem.lista, contagemAntes.lista, 'nenhuma recarga da lista');
    assert.equal(await semCarregando(), 0, 'sem "Carregando vídeos…"');
    await page.screenshot({ path: join(evidencia, '2-lote-no-meio-aviso.png') });

    const topo = (await api('/api/biblioteca?limite=3')).itens;
    assert.deepEqual(topo.map((v) => v.youtubeId).sort(), ['atB00000001', 'atB00000002', 'atB00000003'], 'os três novos estão no topo da ordem');
    await page.locator('#mostrar-entrada-biblioteca').click();
    await naTelaComDestaque(topo[0].id);
    // Os três são vizinhos no topo: todos ficaram visíveis, então o aviso sai
    // sozinho (SPEC §3.3: sai quando todos ficam visíveis).
    await page.waitForFunction(() => document.querySelector('#aviso-entrada-biblioteca').hidden === true, null, { timeout: 5000 });
    assert.equal(contagem.lista, contagemAntes.lista, 'nem "Mostrar" recarrega a lista');
  });

  await teste('lote no meio em dois ciclos: "Mostrar" leva ao vídeo mais acima, não ao primeiro anunciado', async () => {
    await irParaBiblioteca();
    const altura = (await estadoDaLista()).altura;
    await page.evaluate((h) => { document.querySelector('#biblioteca-viewport').scrollTop = 20 * h; }, altura);
    await dormir(800);
    const contagemAntes = { ...contagem };
    portaoLote = criarPortao(1); // o primeiro passa; os outros dois esperam
    await enviarLote(['atG00000001', 'atG00000002', 'atG00000003']);
    await portaoLote.chegou;
    // O primeiro vídeo é anunciado sozinho: o aviso fala de um só.
    await page.waitForFunction(() => /^“Vídeo atG\d{8}” entrou na Biblioteca, fora da área visível\.$/.test(document.querySelector('#aviso-entrada-texto')?.textContent ?? ''));
    portaoLote.soltar();
    portaoLote = null;
    // Os outros dois chegam num ciclo depois e entram ACIMA do primeiro: a
    // posição que o primeiro tinha quando entrou ficou velha.
    await page.waitForFunction(() => /3 vídeos novos entraram na Biblioteca, fora da área visível/.test(document.querySelector('#aviso-entrada-texto')?.textContent ?? ''));
    await esperarTrabalhos();
    const topo = (await api('/api/biblioteca?limite=3')).itens;
    assert.deepEqual(topo.map((v) => v.youtubeId).sort(), ['atG00000001', 'atG00000002', 'atG00000003'], 'os três novos estão no topo da ordem');
    await page.locator('#mostrar-entrada-biblioteca').click();
    await naTelaComDestaque(topo[0].id);
    await page.waitForFunction(() => document.querySelector('#aviso-entrada-biblioteca').hidden === true, null, { timeout: 5000 });
    assert.equal(contagem.lista, contagemAntes.lista, 'nem "Mostrar" recarrega a lista');
  });

  await teste('ordenado por título: cada vídeo entra no lugar certo, sem recarregar', async () => {
    await irParaBiblioteca();
    await page.locator('th[data-ordenacao="titulo"] button').click();
    await carregarLista();
    const antes = { ...contagem };
    await enviarLote(['atC00000001', 'atC00000002', 'atC00000003']);
    await esperarLinhas(['AAA Novo 1', 'AAA Novo 2']);
    await esperarTrabalhos();
    const servidor = await ordemServidor({ ordenacao: 'titulo', ordenacaoDirecao: 'asc' });
    const naTela = await idsNaTela();
    assert.deepEqual(naTela, servidor.ids.slice(0, naTela.length), 'linhas desenhadas na ordem do motor');
    assert.deepEqual(naTela.slice(0, 2), servidor.ids.slice(0, 2), 'os dois primeiros são os novos');
    assert.match(await textoDoAviso(), /“Vídeo 250x” entrou na Biblioteca, fora da área visível/, 'o do meio ficou fora da área visível');
    assert.equal(contagem.lista, antes.lista, 'nenhuma recarga da lista');
    assert.equal(await semCarregando(), 0, 'sem "Carregando vídeos…"');
    await page.locator('#mostrar-entrada-biblioteca').click();
    await naTelaComDestaque(await linhaPorTitulo('Vídeo 250x').getAttribute('data-id'));
    const servidorDepois = await ordemServidor({ ordenacao: 'titulo', ordenacaoDirecao: 'asc' });
    const posicao = servidorDepois.ids.indexOf((await linhaPorTitulo('Vídeo 250x').getAttribute('data-id')));
    assert.ok(posicao > 100 && posicao < 400, `entrou no meio da lista (posição ${posicao})`);
  });

  await teste('filtro ativo que esconde o vídeo novo: aviso existente, lista intacta', async () => {
    await irParaBiblioteca();
    await page.locator('#abrir-filtros').click();
    await page.locator('#filtro-canal').selectOption('canal-beta');
    await carregarLista();
    const antes = await estadoDaLista();
    const contagemAntes = { ...contagem };
    await enviarLote(['atD00000001']);
    await page.waitForFunction(() => /entrou na Biblioteca, mas o filtro atual não o mostra/.test(document.querySelector('#aviso-entrada-texto')?.textContent ?? ''));
    await esperarTrabalhos();
    assert.ok(await page.locator('#abrir-entrada-biblioteca').isVisible(), 'ação "Abrir na Biblioteca"');
    assert.ok(await page.locator('#mostrar-entrada-biblioteca').isHidden(), 'sem "Mostrar"');
    const depois = await estadoDaLista();
    assert.equal(depois.primeiraId, antes.primeiraId, 'lista intacta');
    assert.equal(depois.scrollTop, antes.scrollTop, 'rolagem intacta');
    assert.equal(contagem.lista, contagemAntes.lista, 'nenhuma recarga da lista');
    assert.equal((await page.locator('#contador').textContent()).trim(), `${(await api('/api/biblioteca?limite=1&canalId=canal-beta')).total} vídeos`);
    await page.locator('#abrir-entrada-biblioteca').click();
    await page.locator('#painel-leitura').waitFor({ state: 'visible' });
    assert.match(await page.locator('#painel-titulo').textContent(), /Vídeo atD00000001/);
    await page.locator('#fechar-painel').click();
    await page.waitForFunction(() => document.querySelector('#aviso-entrada-biblioteca').hidden === true);
  });

  await teste('data crescente: o vídeo novo é o último; "Mostrar" carrega até ele', async () => {
    await irParaBiblioteca();
    await page.locator('th[data-ordenacao="criado_em"] button').click();
    await carregarLista();
    const antes = await estadoDaLista();
    const totalAntes = (await api('/api/biblioteca?limite=1')).total;
    const carregadosAntes = Number(await page.locator('#biblioteca-viewport').getAttribute('data-carregados'));
    assert.equal(carregadosAntes, 500, 'só a primeira página está carregada');
    await enviarLote(['atE00000001']);
    await page.waitForFunction(() => /“Vídeo atE00000001” entrou na Biblioteca, fora da área visível/.test(document.querySelector('#aviso-entrada-texto')?.textContent ?? ''));
    await esperarTrabalhos();
    const total = (await api('/api/biblioteca?limite=1')).total;
    assert.equal(total, totalAntes + 1, 'o motor tem um vídeo a mais');
    assert.equal((await page.locator('#contador').textContent()).trim(), `${total} vídeos`);
    assert.equal(Number(await page.locator('#biblioteca-viewport').getAttribute('data-carregados')), carregadosAntes, 'além da página carregada: nada foi desenhado');
    const depois = await estadoDaLista();
    assert.equal(depois.primeiraId, antes.primeiraId, 'lista intacta');
    assert.equal(depois.scrollTop, antes.scrollTop, 'rolagem intacta');
    const servidor = await ordemServidor({ ordenacao: 'criado_em', ordenacaoDirecao: 'asc' });
    const novoId = servidor.ids.at(-1);
    assert.equal((await api(`/api/biblioteca/${novoId}`)).youtubeId, 'atE00000001', 'é o último da ordenação');
    await page.locator('#mostrar-entrada-biblioteca').click();
    await naTelaComDestaque(novoId);
    assert.ok(Number(await page.locator('#biblioteca-viewport').getAttribute('data-carregados')) >= total, 'carregou até o vídeo');
    assert.equal(await linhaPorTitulo('Vídeo atE00000001').getAttribute('data-id'), novoId);
  });

  await teste('resumo concluído atualiza só a linha do vídeo', async () => {
    await irParaBiblioteca();
    const [alvoId, vizinhoId] = (await idsNaTela()).slice(0, 2);
    await page.evaluate(([a, b]) => {
      window.__marcados = { [a]: document.querySelector(`#corpo-biblioteca tr[data-id="${a}"]`), [b]: document.querySelector(`#corpo-biblioteca tr[data-id="${b}"]`) };
    }, [alvoId, vizinhoId]);
    const antes = { lista: contagem.lista, resumo: contagem.resumo[alvoId] ?? 0, video: contagem.video[alvoId] ?? 0 };
    await page.locator(`#corpo-biblioteca tr[data-id="${alvoId}"] td.col-selecao input`).check();
    await page.locator('#gerar-resumos-selecao').click();
    await page.locator('#dialogo-resumos').waitFor({ state: 'visible' });
    await page.locator('#resumos-confirmar').click();
    await page.waitForFunction((id) => {
      const tr = document.querySelector(`#corpo-biblioteca tr[data-id="${id}"]`);
      return tr?.querySelector('td[data-coluna="resumo-estado"]')?.textContent?.trim() === 'Pronto'
        && /RESUMO-CONTROLADO/.test(tr.querySelector('td.celula-resumo')?.textContent ?? '');
    }, alvoId);
    assert.equal(contagem.lista, antes.lista, 'nenhuma recarga da lista');
    assert.equal(contagem.video[alvoId] ?? 0, antes.video + 1, 'só o vídeo do resumo foi relido');
    assert.equal(contagem.resumo[alvoId] ?? 0, antes.resumo + 1, 'só o resumo dele foi relido');
    assert.equal(await page.evaluate((id) => document.querySelector(`#corpo-biblioteca tr[data-id="${id}"]`) === window.__marcados[id], vizinhoId), true, 'a linha vizinha não foi recriada');
    assert.equal(await semCarregando(), 0, 'sem "Carregando vídeos…"');
    await page.screenshot({ path: join(evidencia, '6-resumo-so-a-linha.png') });
  });

  await teste('faixa de atividade mostra os números do lote e some depois', async () => {
    await irParaBiblioteca();
    // Dois novos, um que já está na Biblioteca com transcrição (nada muda:
    // "já existia") e um que falha.
    await enviarLote(['atF00000001', 'atF00000002', 'e0000000519', 'atF00000004']);
    await page.waitForFunction(() => /2 de 4 adicionados, 1 já existia, 1 falhou/.test(document.querySelector('#atividade-biblioteca')?.textContent ?? ''));
    await page.screenshot({ path: join(evidencia, '7-faixa-numeros-do-lote.png') });
    await page.waitForFunction(() => document.querySelector('#atividade-biblioteca').hidden === true);
  });

  await teste('a grade lê o resumo sem carregar a transcrição; o painel pede a verificação', async () => {
    await irParaBiblioteca();
    await page.waitForFunction(() => document.querySelectorAll('#corpo-biblioteca .resumo-linha').length > 0);
    const daGrade = contagem.resumosLidos.filter((r) => !r.temParametro && r.dados);
    assert.ok(daGrade.length > 0, 'a grade leu resumos');
    assert.ok(daGrade.every((r) => !('desatualizado' in r.dados)), 'a resposta da grade não traz o campo: a transcrição não foi carregada');
    const linha = linhaPorTitulo('Vídeo 519');
    await linha.locator('.abrir-painel').click();
    await page.locator('#painel-leitura').waitFor({ state: 'visible' });
    const id = await linha.getAttribute('data-id');
    let doPainel = null;
    for (let i = 0; i < 100 && !doPainel; i++) {
      doPainel = contagem.resumosLidos.find((r) => r.id === id && r.temParametro && r.dados) ?? null;
      if (!doPainel) await dormir(100);
    }
    assert.ok(doPainel, 'o painel pediu a verificação');
    assert.equal(typeof doPainel.dados.desatualizado, 'boolean');
    await page.locator('#fechar-painel').click();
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
