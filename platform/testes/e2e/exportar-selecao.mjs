/**
 * Copiar e exportar a seleção da Biblioteca — SPEC
 * 2026-12-22-copiar-exportar-selecao. A ordem é a da tela — SPEC
 * 2026-12-22-ordem-da-tela-na-selecao.
 *
 * App real (motor e interface no mesmo processo), dados descartáveis e Chromium
 * real. Os vídeos, as transcrições e os resumos entram direto nas tabelas; o
 * provedor de IA é simulado e NÃO é chamado em nenhum cenário (copiar e
 * exportar não geram nada). Nenhum serviço, modelo ou YouTube real.
 *
 * Execução: `npm run test:e2e:exportar-selecao`
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { ESTILO_PADRAO } from '../../src/motor/src/modulos/resumos/estilos.ts';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
mkdirSync(join(raiz, 'testes/.tmp'), { recursive: true });
const pasta = mkdtempSync(join(raiz, 'testes/.tmp/exportar-selecao-'));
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

let chamadasIA = 0;
const mock = createServer(async (req, res) => {
  for await (const parte of req) void parte;
  chamadasIA++;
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
const db = app.banco.db;

/* ----------------------------------------------------------------- dados ---- */

const MARCA_SEGREDA = 'SEGREDO-DO-RESUMO';
const RESUMO_001 = '## Pontos principais\n\n'
  + `Parágrafo com **ênfase**, \`código\`, ${MARCA_SEGREDA} e um [link](https://exemplo.test/guia).\n\n`
  + '- Primeiro ponto\n- Segundo ponto\n\n1. passo um\n2. passo dois\n\n> Uma citação.\n\n'
  + '```txt\nlinha de código 1\nlinha de código 2\n```';
/** Texto puro que o "Copiar" de hoje produz para `RESUMO_001` (mesma regra do painel). */
const PURO_001 = 'Pontos principais\n\n'
  + `Parágrafo com ênfase, código, ${MARCA_SEGREDA} e um link.\n\n`
  + '- Primeiro ponto\n- Segundo ponto\n\n1. passo um\n2. passo dois\n\nUma citação.\n\n'
  + 'linha de código 1\nlinha de código 2';
const RESUMO_002_FIXADA = '## Versão fixada\n\nTexto da versão FIXADA.';
const RESUMO_002_RECENTE = '## Versão recente\n\nTexto da versão RECENTE.';
const RESUMO_003 = '## Terceiro\n\nResumo do terceiro vídeo.';
const RESUMO_004 = '## Quarto\n\nResumo do quarto vídeo.';
const RESUMO_005 = '## Aula um\n\nResumo da primeira aula.';
const RESUMO_006 = '## Aula um (bis)\n\nResumo da mesma aula, outro vídeo.';
const SEGMENTOS_001 = [
  [0, 2000, 'Bem-vindo ao primeiro vídeo.'],
  [754000, 760000, 'Depois de doze minutos e trinta e quatro segundos.'],
  [4355000, 4360000, 'Depois de uma hora, doze minutos e trinta e cinco segundos.'],
];
const SEGMENTOS_002 = [[0, 3000, 'Segundo vídeo, primeiro trecho.'], [61000, 64000, 'Segundo vídeo, depois de um minuto.']];
const TRANSCRICAO_001 = '[00:00] Bem-vindo ao primeiro vídeo.\n[12:34] Depois de doze minutos e trinta e quatro segundos.\n[1:12:35] Depois de uma hora, doze minutos e trinta e cinco segundos.';
const TRANSCRICAO_002 = '[00:00] Segundo vídeo, primeiro trecho.\n[01:01] Segundo vídeo, depois de um minuto.';
const TRANSCRICAO_001_MD = '**[00:00]** Bem-vindo ao primeiro vídeo.\n**[12:34]** Depois de doze minutos e trinta e quatro segundos.\n**[1:12:35]** Depois de uma hora, doze minutos e trinta e cinco segundos.';
const TRANSCRICAO_002_MD = '**[00:00]** Segundo vídeo, primeiro trecho.\n**[01:01]** Segundo vídeo, depois de um minuto.';

/** O que foi semeado, para conferir nomes e blocos sem consultar o motor. */
const semeados = new Map();
const semear = ({ id, titulo, canal, resumo = null, fixada = null, transcricao = true, segmentos = [], extras = [] }) => {
  const criado = new Date(Date.UTC(2026, 0, 1) + semeados.size * 3600000).toISOString();
  const youtubeId = `e${id.replace(/[^a-z0-9]/gi, '').padStart(10, '0').slice(-11)}`;
  db.prepare(`INSERT INTO videos(id,youtube_id,titulo,canal_id,canal_nome,duracao_segundos,url,miniatura_url,publicado_em,estado,criado_em,atualizado_em)
    VALUES(?,?,?,?,?,?,?,NULL,NULL,'pronto',?,?)`)
    .run(id, youtubeId, titulo, canal, canal === 'canal-alfa' ? 'Canal Alfa' : canal === 'canal-beta' ? 'Canal Beta' : 'Canal Extra', 600, `https://www.youtube.com/watch?v=${youtubeId}`, criado, criado);
  const inserirVersao = db.prepare(`INSERT INTO resumos_versoes(id,video_id,estilo,revisao_instrucoes,revisao_transcricao,provedor,modelo,texto,estado,erro,trabalho_id,criado_em,atualizado_em)
    VALUES(?,?,?,'r1','x','ollama','fixture',?,?,?,NULL,?,?)`);
  let versaoFixada = null;
  if (resumo) {
    versaoFixada = randomUUID();
    // A fixada é a MAIS ANTIGA: se a regra errar, o texto recente aparece.
    inserirVersao.run(versaoFixada, id, ESTILO_PADRAO, resumo, 'pronto', null, criado, criado);
  }
  for (const versao of extras) inserirVersao.run(randomUUID(), id, ESTILO_PADRAO, versao.texto ?? null, versao.estado, versao.erro ?? null, versao.criado, versao.criado);
  if (fixada) db.prepare('INSERT INTO resumos_selecoes(video_id,versao_id,atualizado_em) VALUES(?,?,?)').run(id, versaoFixada, criado);
  if (transcricao) {
    db.prepare(`INSERT INTO transcricoes(id,video_id,idioma,origem,estado,motivo,atualizado_em) VALUES(?,?,'pt','manual','pronta',NULL,?)`).run(`t-${id}`, id, criado);
    segmentos.forEach(([inicio, fim, texto], ordem) => {
      db.prepare('INSERT INTO segmentos(transcricao_id,ordem,inicio_ms,fim_ms,texto) VALUES(?,?,?,?,?)').run(`t-${id}`, ordem, inicio, fim, texto);
    });
  }
  semeados.set(id, { id, titulo, canal, resumo, transcricao: Boolean(transcricao) });
};

db.exec('BEGIN');
semear({ id: 'ex-001', titulo: 'Primeiro vídeo', canal: 'canal-alfa', resumo: RESUMO_001, segmentos: SEGMENTOS_001 });
semear({
  id: 'ex-002', titulo: 'Segundo vídeo', canal: 'canal-alfa', resumo: RESUMO_002_FIXADA, fixada: true, segmentos: SEGMENTOS_002,
  extras: [
    { texto: RESUMO_002_RECENTE, estado: 'pronto', criado: '2026-02-01T00:00:00.000Z' },
    { texto: null, estado: 'erro', erro: 'falhou de propósito', criado: '2026-03-01T00:00:00.000Z' },
  ],
});
semear({ id: 'ex-003', titulo: 'Terceiro vídeo', canal: 'canal-beta', resumo: null, segmentos: [[0, 2000, 'Terceiro vídeo, único trecho.']] });
semear({ id: 'ex-004', titulo: 'Quarto vídeo', canal: 'canal-beta', resumo: RESUMO_004, transcricao: false });
semear({ id: 'ex-005', titulo: 'Aula 1: Introdução?', canal: 'canal-alfa', resumo: RESUMO_005, segmentos: [[0, 2000, 'Aula um, primeiro vídeo.']] });
semear({ id: 'ex-006', titulo: 'Aula 1: Introdução?', canal: 'canal-beta', resumo: RESUMO_006, segmentos: [[0, 2000, 'Aula um, segundo vídeo.']] });
// Só uma versão com erro e uma transcrição com erro: não há conteúdo pronto.
semear({
  id: 'ex-007', titulo: 'Sétimo vídeo', canal: 'canal-beta', resumo: null, transcricao: false,
  extras: [{ texto: null, estado: 'erro', erro: 'falhou de propósito', criado: '2026-03-01T00:00:00.000Z' }],
});
db.prepare(`INSERT INTO transcricoes(id,video_id,idioma,origem,estado,motivo,atualizado_em) VALUES('t-ex-007','ex-007','pt','manual','erro','sem legenda','2026-01-01T00:00:00.000Z')`).run();
for (let i = 1; i <= 40; i++) {
  const id = `ex-1${String(i).padStart(2, '0')}`;
  semear({ id, titulo: `Vídeo de preenchimento ${String(i).padStart(2, '0')}`, canal: i <= 20 ? 'canal-alfa' : 'canal-beta', resumo: `## Preenchimento ${i}\n\nResumo do vídeo de preenchimento ${i}.`, segmentos: [[0, 1000, `Trecho do vídeo de preenchimento ${i}.`]] });
}
db.exec('COMMIT');
const TOTAL = semeados.size;
const COM_RESUMO = [...semeados.values()].filter((v) => v.resumo).length;
const DO_BETA = [...semeados.values()].filter((v) => v.canal === 'canal-beta').length;

/** Bloco de texto puro de cada vídeo com resumo, para conferir a ordem da cópia. */
const BLOCOS = {
  'ex-001': `Primeiro vídeo\n\n${PURO_001}`,
  'ex-002': 'Segundo vídeo\n\nVersão fixada\n\nTexto da versão FIXADA.',
  'ex-004': 'Quarto vídeo\n\nQuarto\n\nResumo do quarto vídeo.',
  'ex-005': 'Aula 1: Introdução?\n\nAula um\n\nResumo da primeira aula.',
  'ex-006': 'Aula 1: Introdução?\n\nAula um (bis)\n\nResumo da mesma aula, outro vídeo.',
};

const contar = (tabela) => Number(db.prepare(`SELECT COUNT(*) AS n FROM ${tabela}`).get().n);
const TABELAS = ['videos', 'transcricoes', 'segmentos', 'resumos', 'resumos_versoes', 'resumos_selecoes', 'trabalhos', 'notificacoes'];
const retratoDoBanco = () => Object.fromEntries(TABELAS.map((tabela) => [tabela, contar(tabela)]));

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
chamadasIA = 0; // a configuração pode ter consultado o provedor; daqui em diante, nenhuma chamada é esperada.
const bancoInicial = retratoDoBanco();

/* ------------------------------------------------------ leitura de ZIP ---- */

/** CRC-32 bit a bit, sem tabela: independente do módulo `zip.js`. */
const crc32Bit = (bytes) => {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
};

/** Abre um ZIP armazenado e confere assinaturas, método, UTF-8 e CRC. */
const lerZip = (bytes) => {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fim = bytes.length - 22;
  assert.equal(dv.getUint32(fim, true), 0x06054b50, 'assinatura do fim de diretório');
  const total = dv.getUint16(fim + 10, true);
  let p = dv.getUint32(fim + 16, true);
  const decoder = new TextDecoder();
  const entradas = [];
  for (let i = 0; i < total; i++) {
    assert.equal(dv.getUint32(p, true), 0x02014b50, `assinatura central da entrada ${i}`);
    const flag = dv.getUint16(p + 8, true);
    const metodo = dv.getUint16(p + 10, true);
    const crc = dv.getUint32(p + 16, true);
    const tamanho = dv.getUint32(p + 24, true);
    const nomeLen = dv.getUint16(p + 28, true);
    const extra = dv.getUint16(p + 30, true);
    const comentario = dv.getUint16(p + 32, true);
    const deslocamento = dv.getUint32(p + 42, true);
    const nome = decoder.decode(bytes.subarray(p + 46, p + 46 + nomeLen));
    assert.equal(metodo, 0, `${nome}: armazenado`);
    assert.equal(flag & 0x0800, 0x0800, `${nome}: nome em UTF-8`);
    assert.equal(dv.getUint32(deslocamento, true), 0x04034b50, `${nome}: cabeçalho local`);
    const inicio = deslocamento + 30 + dv.getUint16(deslocamento + 26, true) + dv.getUint16(deslocamento + 28, true);
    const dados = bytes.subarray(inicio, inicio + tamanho);
    assert.equal(crc32Bit(dados), crc, `${nome}: CRC`);
    assert.equal(dv.getUint32(deslocamento + 14, true), crc, `${nome}: CRC do cabeçalho local`);
    entradas.push({ nome, texto: decoder.decode(dados) });
    p += 46 + nomeLen + extra + comentario;
  }
  assert.equal(p, fim, 'o diretório central termina no fim de diretório');
  return entradas;
};

/** Nome de arquivo esperado, escrito a partir da regra da SPEC (independente do módulo). */
const nomeEsperado = (titulo, tipo, formato, usados) => {
  const base = [...titulo.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim()].slice(0, 100).join('').replace(/[. ]+$/, '') || 'video';
  const sufixo = ` - ${tipo === 'resumo' ? 'resumo' : 'transcricao'}.${formato}`;
  let nome = `${base}${sufixo}`;
  let numero = 2;
  while (usados.has(nome.toLowerCase())) nome = `${base} (${numero++})${sufixo}`;
  usados.add(nome.toLowerCase());
  return nome;
};

/* ------------------------------------------------------------ navegador ---- */

let browser, page;
const falhas = [], erros = [], consoleDoNavegador = [], downloads = [];
let total = 0;
const teste = async (nome, fn) => {
  // `APENAS=trecho` roda só os cenários cujo nome contém o trecho (depuração).
  if (process.env.APENAS && !nome.includes(process.env.APENAS)) return;
  total++;
  try { await fn(); console.log(`PASS ${nome}`); }
  catch (e) {
    falhas.push(nome);
    console.error(`FAIL ${nome}: ${e.stack}`);
    await page.screenshot({ path: join(evidencia, `exportar-selecao-falha-${total}.png`) }).catch(() => {});
  } finally { await page.setViewportSize({ width: 1440, height: 1000 }).catch(() => {}); }
};

try {
  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find((p) => p && existsSync(p)) ?? undefined;
  // Locale UTF-8: sem ele, o Chromium deste ambiente (LANG vazio) troca por
  // "download" qualquer nome de arquivo com acento, e o teste não veria o nome
  // que o Windows do proprietário vai receber.
  browser = await chromium.launch({
    executablePath: executavel,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    env: { ...process.env, LANG: process.env.LANG || 'C.utf8', LC_ALL: process.env.LC_ALL || 'C.utf8' },
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'], acceptDownloads: true });
  page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on('pageerror', (e) => erros.push(e.message));
  page.on('console', (m) => consoleDoNavegador.push(m.text()));
  page.on('download', (d) => downloads.push(d));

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
  /** Recarrega sem limpar as preferências (para conferir o que ficou gravado). */
  const recarregar = async () => {
    await page.reload();
    await page.locator('#corpo-biblioteca tr[data-id]').first().waitFor();
    await page.waitForFunction(() => document.querySelector('#biblioteca-viewport')?.getAttribute('aria-busy') === 'false');
    await dormir(250);
  };
  const contador = () => page.locator('#contador-selecao').textContent();
  const esperarContador = (n, r) => page.waitForFunction(([a, b]) => document.querySelector('#contador-selecao')?.textContent === `${a} selecionados · ${b} resultados`, [n, r]);
  /**
   * A lista é virtual: só as linhas perto da rolagem existem no DOM. Rola até
   * a linha aparecer (a seleção continua sendo por ID, em qualquer posição).
   */
  const irParaLinha = async (id) => {
    for (let i = 0; i < 80; i++) {
      if (await page.locator(`#corpo-biblioteca tr[data-id="${id}"]`).count() > 0) return;
      await page.evaluate(() => { const vp = document.querySelector('#biblioteca-viewport'); vp.scrollTop += Math.max(200, vp.clientHeight - 80); });
      await dormir(80);
    }
    throw new Error(`a linha ${id} não apareceu na lista`);
  };
  const selecionarIds = async (ids) => {
    for (const id of ids) {
      await irParaLinha(id);
      await page.locator(`#corpo-biblioteca tr[data-id="${id}"] input[type="checkbox"]`).check();
    }
    await page.waitForFunction((n) => document.querySelector('#contador-selecao')?.textContent.startsWith(`${n} selecionado`), ids.length);
    await dormir(150);
  };
  const limparSelecao = async () => {
    if (!(await page.locator('#limpar-selecao').isDisabled())) await page.locator('#limpar-selecao').click();
    await page.waitForFunction(() => document.querySelector('#contador-selecao')?.textContent.startsWith('0 selecionados'));
    await dormir(150);
  };
  const resultado = () => page.locator('#resultado-biblioteca').textContent();
  const esperarResultado = (texto) => page.waitForFunction((alvo) => document.querySelector('#resultado-biblioteca')?.textContent === alvo, texto);
  const lerAreaDeTransferencia = () => page.evaluate(() => navigator.clipboard.readText());
  const gravarAreaDeTransferencia = (texto) => page.evaluate((t) => navigator.clipboard.writeText(t), texto);
  const foco = () => page.evaluate(() => {
    const el = document.activeElement;
    return el?.dataset?.conteudo ? `conteudo:${el.dataset.conteudo}` : el?.dataset?.formato ? `formato:${el.dataset.formato}` : el?.id || el?.tagName;
  });
  const menuVisivel = (id) => page.locator(`#${id}`).isVisible();
  const itensDoMenu = (id) => page.evaluate((menu) => [...document.querySelectorAll(`#${menu} [role="menuitem"], #${menu} [role="menuitemradio"]`)].map((el) => ({
    papel: el.getAttribute('role'),
    conteudo: el.dataset.conteudo ?? null,
    formato: el.dataset.formato ?? null,
    marcado: el.getAttribute('aria-checked'),
    texto: el.textContent,
  })), id);

  /** Retrato da grade e da linha de resultado, com a identidade dos nós. */
  const retrato = () => page.evaluate(() => {
    const vp = document.querySelector('#biblioteca-viewport');
    const trs = [...document.querySelectorAll('#corpo-biblioteca tr[data-id]')];
    const anteriores = window.__nos;
    window.__nos = new Map(trs.map((tr) => [tr.dataset.id, tr]));
    const dialogos = [...document.querySelectorAll('dialog[open], [role="dialog"]')].filter((el) => el.getClientRects().length).length;
    return {
      scrollTop: vp.scrollTop,
      topo: vp.getBoundingClientRect().top,
      ids: trs.map((tr) => tr.dataset.id),
      selecionados: trs.filter((tr) => tr.classList.contains('selecionada')).map((tr) => tr.dataset.id),
      mesmosNos: anteriores ? trs.filter((tr) => anteriores.get(tr.dataset.id) === tr).length : null,
      contador: document.querySelector('#contador-selecao').textContent,
      resultado: document.querySelector('#resultado-biblioteca').textContent,
      alturaLinhaResultado: (() => { const el = document.querySelector('#resultado-biblioteca'); return el.offsetHeight + Number.parseFloat(getComputedStyle(el).marginBottom); })(),
      dialogos,
      grupoLote: !document.querySelector('#grupo-lote').hidden,
      copiarDesativado: document.querySelector('#copiar-selecao').disabled,
      exportarDesativado: document.querySelector('#exportar-selecao').disabled,
      setaCopiarDesativada: document.querySelector('#copiar-selecao-seta').disabled,
      setaExportarDesativada: document.querySelector('#exportar-selecao-seta').disabled,
    };
  });

  /**
   * A linha de resultado só ocupa espaço quando tem texto (como nas outras
   * ações de lote): a grade desce exatamente a altura que a linha ganhou, e
   * nada mais se move.
   */
  const conferirPosicaoDaGrade = (antes, depois, contexto) => {
    const desceu = depois.topo - antes.topo;
    if (antes.alturaLinhaResultado === 0) {
      assert.ok(Math.abs(desceu - depois.alturaLinhaResultado) <= 1, `${contexto}: a grade desceu ${desceu}px e a linha de resultado ocupa ${depois.alturaLinhaResultado}px`);
    } else {
      assert.equal(desceu, 0, `${contexto}: a grade se moveu`);
    }
  };

  /** Pedidos ao motor durante uma ação: a leitura em lote e qualquer outro POST. */
  const pedidosDurante = async (fn) => {
    const vistos = [];
    const ouvir = (r) => {
      const caminho = new URL(r.url()).pathname;
      if (caminho === '/api/biblioteca/conteudo') vistos.push({ metodo: r.method(), corpo: r.postDataJSON() });
      else if (r.method() !== 'GET' && caminho.startsWith('/api/')) vistos.push({ metodo: r.method(), caminho });
    };
    page.on('request', ouvir);
    try { await fn(); } finally { page.off('request', ouvir); }
    return vistos;
  };

  /** Pedidos da ordem da tela durante uma ação: `GET /api/biblioteca/ids`. */
  const pedidosDeOrdem = async (fn) => {
    const vistos = [];
    const ouvir = (r) => {
      const url = new URL(r.url());
      if (r.method() === 'GET' && url.pathname === '/api/biblioteca/ids') vistos.push(url.searchParams);
    };
    page.on('request', ouvir);
    try { await fn(); } finally { page.off('request', ouvir); }
    return vistos;
  };

  /**
   * IDs na ordem em que a grade mostra: a listagem paginada do motor, com os
   * mesmos filtros e a mesma ordenação. É a fonte independente da rota de IDs
   * que a interface usa para ordenar a seleção.
   */
  const ordemDaListagem = async (parametros = {}) => {
    const ids = [];
    for (let cursor = null; ;) {
      const q = new URLSearchParams({ ...parametros, limite: '500' });
      if (cursor) q.set('cursor', cursor);
      const pagina = await api(`/api/biblioteca?${q}`);
      ids.push(...pagina.itens.map((v) => v.id));
      cursor = pagina.proximoCursor;
      if (!cursor) break;
    }
    return ids;
  };

  /** Campo e direção que a grade está usando, lidos do cabeçalho. */
  const ordenacaoDaGrade = () => page.evaluate(() => {
    const th = [...document.querySelectorAll('th[data-ordenacao]')].find((el) => el.getAttribute('aria-sort') !== 'none');
    return { campo: th?.dataset.ordenacao ?? null, direcao: th?.getAttribute('aria-sort') === 'ascending' ? 'asc' : 'desc' };
  });

  /** Ordena a grade por uma coluna, espera a lista recarregar e devolve a ordem da listagem. */
  const ordenarPor = async (campo, direcao) => {
    await page.locator(`th[data-ordenacao="${campo}"] button`).click();
    await page.waitForFunction(([c, d]) => {
      const th = document.querySelector(`th[data-ordenacao="${c}"]`);
      return th?.getAttribute('aria-sort') === (d === 'asc' ? 'ascending' : 'descending')
        && document.querySelector('#biblioteca-viewport')?.getAttribute('aria-busy') === 'false';
    }, [campo, direcao]);
    await dormir(250);
    return ordemDaListagem({ ordenacao: campo, ordenacaoDirecao: direcao });
  };

  /** Quantos elementos foram criados durante a ação (prova de que não há renderização em lote). */
  const contarCreateElement = async (fn) => {
    await page.evaluate(() => {
      const original = document.createElement.bind(document);
      window.__criados = 0;
      window.__createOriginal = original;
      document.createElement = (...args) => { window.__criados++; return original(...args); };
    });
    try { await fn(); } finally { await page.evaluate(() => { document.createElement = window.__createOriginal; }); }
    return page.evaluate(() => window.__criados);
  };

  /** Baixa o que a ação produzir e devolve nome e bytes. */
  const baixar = async (acao) => {
    const [download] = await Promise.all([page.waitForEvent('download'), acao()]);
    return { nome: download.suggestedFilename(), bytes: new Uint8Array(readFileSync(await download.path())) };
  };

  const textoPuroNoNavegador = (markdown) => page.evaluate(async (md) => (await import('/js/copiar-texto.js')).textoPlano(md), markdown);

  /* ---------------------------------------------------- 1. botões e menus */

  await teste('Sem seleção o grupo some; com seleção, "Copiar" e "Exportar" ficam entre "Leitura" e "Remover", no padrão dividido, e o clique principal copia o resumo', async () => {
    await irParaBiblioteca(1440);
    assert.equal(await page.locator('#grupo-lote').isVisible(), false, 'sem seleção não há ações de lote');
    assert.equal(await page.locator('#copiar-selecao').isVisible(), false);
    assert.equal(await page.locator('#exportar-selecao').isVisible(), false);

    await selecionarIds(['ex-001']);
    await page.screenshot({ path: join(evidencia, 'exportar-selecao-barra-1440.png') });
    const estrutura = await page.evaluate(() => {
      const grupo = document.querySelector('.grupo-videos');
      const ordem = [...grupo.children].map((el) => el.id || el.className.split(' ')[0]);
      const ler = (id) => {
        const el = document.querySelector(`#${id}`);
        return { nome: el.getAttribute('aria-label'), dica: el.dataset.dica, dicaNivel: el.dataset.dicaNivel, desativado: el.disabled };
      };
      const seta = (id, menu) => {
        const el = document.querySelector(`#${id}`);
        return { haspopup: el.getAttribute('aria-haspopup'), expandido: el.getAttribute('aria-expanded'), controls: el.getAttribute('aria-controls'), desativado: el.disabled, menuForaDaLinha: !document.querySelector('#barra-linha').contains(document.querySelector(`#${menu}`)) };
      };
      return {
        ordem, copiar: ler('copiar-selecao'), exportar: ler('exportar-selecao'),
        setaCopiar: seta('copiar-selecao-seta', 'menu-copiar-biblioteca'), setaExportar: seta('exportar-selecao-seta', 'menu-exportar-biblioteca'),
        rotulos: ['copiar-selecao', 'exportar-selecao'].map((id) => document.querySelector(`#${id} .rotulo-acao`).textContent),
      };
    });
    assert.deepEqual(estrutura.ordem, ['reimportar-selecao', 'botao-dividido', 'abrir-leitura', 'botao-dividido', 'botao-dividido', 'remover-selecao'], 'ordem: Reimportar, Gerar resumos, Leitura, Copiar, Exportar, Remover');
    assert.deepEqual(estrutura.rotulos, ['Copiar', 'Exportar']);
    assert.equal(estrutura.copiar.nome, 'Copiar');
    assert.equal(estrutura.exportar.nome, 'Exportar');
    assert.equal(estrutura.copiar.dicaNivel, '5');
    assert.equal(estrutura.exportar.dicaNivel, '5');
    assert.equal(estrutura.copiar.desativado, false);
    assert.equal(estrutura.exportar.desativado, false);
    for (const seta of [estrutura.setaCopiar, estrutura.setaExportar]) {
      assert.equal(seta.haspopup, 'menu');
      assert.equal(seta.expandido, 'false');
      assert.equal(seta.desativado, false);
      assert.equal(seta.menuForaDaLinha, true, 'o menu fica fora da linha medida');
    }
    assert.equal(estrutura.setaCopiar.controls, 'menu-copiar-biblioteca');
    assert.equal(estrutura.setaExportar.controls, 'menu-exportar-biblioteca');

    // Clique principal: copia o resumo (padrão), sem abrir menu.
    await gravarAreaDeTransferencia('SENTINELA');
    let pedidosDeIds = [];
    const pedidos = await pedidosDurante(async () => {
      pedidosDeIds = await pedidosDeOrdem(async () => {
        await page.locator('#copiar-selecao').click();
        await esperarResultado('Copiado 1 vídeo.');
      });
    });
    assert.equal(await lerAreaDeTransferencia(), `Primeiro vídeo\n\n${PURO_001}`);
    assert.deepEqual(pedidosDeIds, [], 'com um selecionado não há o que ordenar: a ordem não é pedida');
    assert.equal(await menuVisivel('menu-copiar-biblioteca'), false);
    assert.deepEqual(pedidos, [{ metodo: 'POST', corpo: { ids: ['ex-001'], tipo: 'resumo' } }], 'uma leitura em lote, só com o ID e o tipo');
    assert.equal(await contador(), `1 selecionados · ${TOTAL} resultados`, 'a seleção não é alterada');
  });

  await teste('Menus: a seta abre; setas, Home e End percorrem; Escape e Tab fecham e devolvem o foco; clique fora fecha; nada fica órfão quando a seleção zera', async () => {
    await irParaBiblioteca(1440);
    await selecionarIds(['ex-001', 'ex-002']);

    assert.deepEqual(await itensDoMenu('menu-copiar-biblioteca'), [
      { papel: 'menuitem', conteudo: 'resumo', formato: null, marcado: null, texto: 'Resumo(padrão)' },
      { papel: 'menuitem', conteudo: 'transcricao', formato: null, marcado: null, texto: 'Transcrição' },
    ]);
    assert.deepEqual(await itensDoMenu('menu-exportar-biblioteca'), [
      { papel: 'menuitem', conteudo: 'resumo', formato: null, marcado: null, texto: 'Resumo(padrão)' },
      { papel: 'menuitem', conteudo: 'transcricao', formato: null, marcado: null, texto: 'Transcrição' },
      { papel: 'menuitemradio', conteudo: null, formato: 'txt', marcado: 'true', texto: 'TXT' },
      { papel: 'menuitemradio', conteudo: null, formato: 'md', marcado: 'false', texto: 'MD' },
    ]);
    assert.equal(await page.locator('#menu-exportar-biblioteca [role="group"]').getAttribute('aria-label'), 'Formato do arquivo');

    // A seta abre e fecha no clique.
    await page.locator('#copiar-selecao-seta').click();
    assert.equal(await menuVisivel('menu-copiar-biblioteca'), true);
    assert.equal(await page.locator('#copiar-selecao-seta').getAttribute('aria-expanded'), 'true');
    assert.equal(await foco(), 'conteudo:resumo', 'o foco entra pelo primeiro item');
    await page.locator('#copiar-selecao-seta').click();
    assert.equal(await menuVisivel('menu-copiar-biblioteca'), false);
    assert.equal(await foco(), 'copiar-selecao-seta');

    // Teclado no Exportar: quatro itens, em ciclo.
    await page.locator('#exportar-selecao-seta').focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await menuVisivel('menu-exportar-biblioteca'), true, 'a seta para baixo abre o menu');
    assert.equal(await foco(), 'conteudo:resumo');
    await page.screenshot({ path: join(evidencia, 'exportar-selecao-menu-exportar-1440.png') });
    const visitados = [await foco()];
    for (let i = 0; i < 4; i++) { await page.keyboard.press('ArrowDown'); visitados.push(await foco()); }
    assert.deepEqual(visitados, ['conteudo:resumo', 'conteudo:transcricao', 'formato:txt', 'formato:md', 'conteudo:resumo'], 'setas percorrem e voltam ao primeiro');
    await page.keyboard.press('ArrowUp');
    assert.equal(await foco(), 'formato:md', 'seta para cima volta ao último');
    await page.keyboard.press('End');
    assert.equal(await foco(), 'formato:md');
    await page.keyboard.press('Home');
    assert.equal(await foco(), 'conteudo:resumo');

    await page.keyboard.press('Escape');
    assert.equal(await menuVisivel('menu-exportar-biblioteca'), false, 'Escape fecha');
    assert.equal(await foco(), 'exportar-selecao-seta', 'e devolve o foco à seta');
    assert.equal(await page.locator('#exportar-selecao-seta').getAttribute('aria-expanded'), 'false');

    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Tab');
    assert.equal(await menuVisivel('menu-exportar-biblioteca'), false, 'Tab fecha');
    const depoisDoTab = await page.evaluate(() => ({
      noMenu: document.querySelector('#menu-exportar-biblioteca').contains(document.activeElement),
      naBarra: document.querySelector('#barra-biblioteca').contains(document.activeElement),
    }));
    assert.equal(depoisDoTab.noMenu, false, 'o foco sai do menu');
    assert.equal(depoisDoTab.naBarra, true, 'e a navegação segue na barra');

    await page.locator('#exportar-selecao-seta').click();
    await page.locator('.topo-titulo h1').first().click();
    assert.equal(await menuVisivel('menu-exportar-biblioteca'), false, 'clique fora fecha');
    assert.equal(await page.locator('#exportar-selecao-seta').getAttribute('aria-expanded'), 'false');

    // Menu dentro da janela.
    await page.locator('#copiar-selecao-seta').click();
    const dentro = await page.evaluate(() => {
      const r = document.querySelector('#menu-copiar-biblioteca').getBoundingClientRect();
      return r.left >= 0 && r.right <= window.innerWidth && r.top >= 0 && r.bottom <= window.innerHeight;
    });
    assert.equal(dentro, true);

    // A seleção zera por teclado (sem clique fora): o menu não pode ficar órfão.
    await page.locator('#limpar-selecao').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#contador-selecao')?.textContent.startsWith('0 selecionados'));
    assert.equal(await menuVisivel('menu-copiar-biblioteca'), false, 'menu fechado quando a seleção zera');
    assert.equal(await page.locator('#copiar-selecao-seta').getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('#grupo-lote').isVisible(), false);
  });

  await teste('Formato: marcar MD grava a preferência, não exporta e não fecha o menu; recarregar mantém; o clique principal passa a exportar em MD', async () => {
    await irParaBiblioteca(1440);
    const downloadsAntes = downloads.length;
    await selecionarIds(['ex-001']);
    await page.locator('#exportar-selecao-seta').click();
    await page.locator('#menu-exportar-biblioteca [data-formato="md"]').click();

    const depois = await page.evaluate(() => ({
      txt: document.querySelector('#menu-exportar-biblioteca [data-formato="txt"]').getAttribute('aria-checked'),
      md: document.querySelector('#menu-exportar-biblioteca [data-formato="md"]').getAttribute('aria-checked'),
      menuAberto: !document.querySelector('#menu-exportar-biblioteca').hidden,
      salvo: JSON.parse(localStorage.getItem('contextflow.biblioteca.visual') ?? '{}'),
      resultado: document.querySelector('#resultado-biblioteca').textContent,
    }));
    assert.equal(depois.md, 'true');
    assert.equal(depois.txt, 'false');
    assert.equal(depois.menuAberto, true, 'marcar o formato não fecha o menu');
    assert.equal(depois.salvo.formatoExportacao, 'md', 'a preferência é persistida');
    assert.equal(depois.resultado, '', 'marcar o formato não exporta');
    await dormir(300);
    assert.equal(downloads.length, downloadsAntes, 'nenhum download');
    assert.equal(await foco(), 'formato:md', 'o foco fica no item marcado');

    // Marcar de volta para TXT também não age; só a preferência muda.
    await page.locator('#menu-exportar-biblioteca [data-formato="txt"]').click();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('contextflow.biblioteca.visual')).formatoExportacao), 'txt');
    await page.locator('#menu-exportar-biblioteca [data-formato="md"]').click();
    await page.keyboard.press('Escape');

    // Recarregar: MD continua marcado.
    await recarregar();
    await selecionarIds(['ex-001']);
    await page.locator('#exportar-selecao-seta').click();
    const recarregado = await itensDoMenu('menu-exportar-biblioteca');
    assert.equal(recarregado.find((item) => item.formato === 'md').marcado, 'true');
    assert.equal(recarregado.find((item) => item.formato === 'txt').marcado, 'false');
    await page.keyboard.press('Escape');

    // O clique principal exporta no formato marcado: MD com o Markdown original.
    const { nome, bytes } = await baixar(() => page.locator('#exportar-selecao').click());
    assert.equal(nome, 'Primeiro vídeo - resumo.md');
    assert.equal(new TextDecoder().decode(bytes), `# Primeiro vídeo\n\n${RESUMO_001}\n`);
    await esperarResultado('Exportado 1 vídeo. Arquivo: Primeiro vídeo - resumo.md.');

    // Deixa o padrão como estava (TXT) para os cenários seguintes.
    await page.locator('#exportar-selecao-seta').click();
    await page.locator('#menu-exportar-biblioteca [data-formato="txt"]').click();
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('contextflow.biblioteca.visual')).formatoExportacao), 'txt');
  });

  /* ------------------------------------------------------------- 2. copiar */

  await teste('Copiar resumo: texto puro de todos os selecionados, na ordem da tela (marcados de forma embaralhada), cada bloco com o título; equivale ao "Copiar" da linha; pulados são contados', async () => {
    await irParaBiblioteca(1440);
    const ids = ['ex-006', 'ex-001', 'ex-003', 'ex-002', 'ex-007'];
    // A tela mostra do mais novo para o mais antigo: ex-007, ex-006, …, ex-001.
    const naTela = ['ex-007', 'ex-006', 'ex-003', 'ex-002', 'ex-001'];
    await selecionarIds(ids);
    const antes = await retrato();
    await gravarAreaDeTransferencia('SENTINELA');

    const criados = await contarCreateElement(async () => {
      const pedidos = await pedidosDurante(async () => {
        await page.locator('#copiar-selecao').click();
        await esperarResultado('Copiados 3 de 5 vídeos. 2 sem resumo foram pulados.');
      });
      assert.deepEqual(pedidos, [{ metodo: 'POST', corpo: { ids: naTela, tipo: 'resumo' } }], 'uma única leitura em lote, na ordem da tela');
    });
    assert.equal(criados, 0, 'nenhum nó é criado para montar o texto puro');
    assert.deepEqual(naTela, (await ordemDaListagem()).filter((id) => ids.includes(id)), 'a ordem esperada é a da listagem');

    const copiado = await lerAreaDeTransferencia();
    assert.equal(copiado, [
      'Aula 1: Introdução?',
      'Aula um (bis)',
      'Resumo da mesma aula, outro vídeo.',
      'Segundo vídeo',
      'Versão fixada',
      'Texto da versão FIXADA.',
      'Primeiro vídeo',
      PURO_001,
    ].join('\n\n'), 'blocos separados por uma linha em branco; sem Markdown');
    assert.ok(!copiado.includes('##') && !copiado.includes('**') && !copiado.includes('```'), 'sem marcação');
    assert.ok(!copiado.includes('ex-0') && !copiado.includes('canal-') && !copiado.includes('http'), 'nenhum metadado além do título');
    assert.ok(!copiado.includes('Versão recente'), 'a versão fixada é a exibida, não a mais recente');

    const depois = await retrato();
    assert.equal(depois.contador, `5 selecionados · ${TOTAL} resultados`, 'a seleção é preservada');
    assert.deepEqual(depois.selecionados, antes.selecionados);
    assert.equal(depois.mesmosNos, antes.ids.length, 'nenhuma linha foi refeita');
    assert.equal(depois.scrollTop, antes.scrollTop);
    conferirPosicaoDaGrade(antes, depois, 'copiar resumo');
    assert.equal(depois.dialogos, 0, 'nenhuma janela modal');
    assert.equal(depois.copiarDesativado, false, 'os botões voltam');

    // Equivalência com o "Copiar" da linha: o bloco é o título + o mesmo texto puro.
    const puroNoNavegador = await textoPuroNoNavegador(RESUMO_001);
    assert.equal(puroNoNavegador, PURO_001, 'o texto puro sem DOM é o mesmo do caminho real');
    await irParaLinha('ex-002');
    await page.locator('tr[data-id="ex-002"] .copiar-resumo').click();
    await page.waitForFunction(() => document.querySelector('tr[data-id="ex-002"] .copiar-resumo').dataset.estado === 'copiado');
    const daLinha = await lerAreaDeTransferencia();
    assert.equal(daLinha, 'Versão fixada\n\nTexto da versão FIXADA.');
    assert.equal(copiado.split('\n\nSegundo vídeo\n\n')[1].split('\n\nPrimeiro vídeo\n\n')[0], daLinha, 'o bloco da seleção é o título + o texto que a linha copia');
  });

  await teste('Copiar transcrição pelo menu: segmentos na ordem com tempo legível, sem metadado, blocos na ordem da tela; pulados são contados', async () => {
    await irParaBiblioteca(1440);
    const ids = ['ex-001', 'ex-004', 'ex-007', 'ex-003', 'ex-002'];
    const naTela = ['ex-007', 'ex-004', 'ex-003', 'ex-002', 'ex-001'];
    await selecionarIds(ids);
    const antes = await retrato();
    await gravarAreaDeTransferencia('SENTINELA');

    const pedidos = await pedidosDurante(async () => {
      await page.locator('#copiar-selecao-seta').click();
      await page.locator('#menu-copiar-biblioteca [data-conteudo="transcricao"]').click();
      await esperarResultado('Copiados 3 de 5 vídeos. 2 sem transcrição foram pulados.');
    });
    assert.deepEqual(pedidos, [{ metodo: 'POST', corpo: { ids: naTela, tipo: 'transcricao' } }]);
    assert.equal(await menuVisivel('menu-copiar-biblioteca'), false, 'escolher fecha o menu');
    assert.equal(await foco(), 'copiar-selecao-seta', 'e devolve o foco à seta');

    const copiado = await lerAreaDeTransferencia();
    assert.equal(copiado, [
      'Terceiro vídeo',
      '[00:00] Terceiro vídeo, único trecho.',
      'Segundo vídeo',
      TRANSCRICAO_002,
      'Primeiro vídeo',
      TRANSCRICAO_001,
    ].join('\n\n'));
    assert.ok(copiado.includes('[12:34]') && copiado.includes('[1:12:35]'), 'tempo legível, com hora acima de 60 minutos');
    assert.ok(!copiado.includes('idioma') && !copiado.includes('manual') && !copiado.includes('http'), 'nenhum metadado além do título');

    const depois = await retrato();
    assert.equal(depois.contador, `5 selecionados · ${TOTAL} resultados`);
    assert.equal(depois.mesmosNos, antes.ids.length);
    assert.equal(depois.scrollTop, antes.scrollTop);
    conferirPosicaoDaGrade(antes, depois, 'copiar transcrição');
    assert.equal(depois.dialogos, 0);
  });

  await teste('Sem conteúdo: nada é copiado, a área de transferência fica como estava e a linha diz o motivo', async () => {
    await irParaBiblioteca(1440);
    await gravarAreaDeTransferencia('SENTINELA');

    await selecionarIds(['ex-003']);
    await page.locator('#copiar-selecao').click();
    await esperarResultado('O vídeo selecionado não tem resumo. Nada foi copiado.');
    assert.equal(await lerAreaDeTransferencia(), 'SENTINELA');
    assert.equal(await contador(), `1 selecionados · ${TOTAL} resultados`, 'a seleção é preservada');

    await page.locator('#copiar-selecao-seta').click();
    await page.locator('#menu-copiar-biblioteca [data-conteudo="transcricao"]').click();
    await esperarResultado('Copiado 1 vídeo.');
    assert.equal(await lerAreaDeTransferencia(), 'Terceiro vídeo\n\n[00:00] Terceiro vídeo, único trecho.');

    await limparSelecao();
    await selecionarIds(['ex-004']);
    await page.locator('#copiar-selecao-seta').click();
    await page.locator('#menu-copiar-biblioteca [data-conteudo="transcricao"]').click();
    await esperarResultado('O vídeo selecionado não tem transcrição. Nada foi copiado.');
    assert.equal(await lerAreaDeTransferencia(), 'Terceiro vídeo\n\n[00:00] Terceiro vídeo, único trecho.', 'a área de transferência não muda');

    await limparSelecao();
    await selecionarIds(['ex-003', 'ex-007']);
    await page.locator('#copiar-selecao').click();
    await esperarResultado('Nenhum dos 2 vídeos selecionados tem resumo. Nada foi copiado.');
    assert.equal(await lerAreaDeTransferencia(), 'Terceiro vídeo\n\n[00:00] Terceiro vídeo, único trecho.');
    assert.ok(!(await resultado()).includes('Copiado'), 'nenhum falso sucesso');
    assert.equal(await page.locator('#copiar-selecao').isDisabled(), false, 'os botões voltam');
  });

  /* ----------------------------------------------------------- 3. exportar */

  await teste('Exportar 1 vídeo: arquivo único — TXT com texto puro, MD com o Markdown original e # Título', async () => {
    await irParaBiblioteca(1440);
    await selecionarIds(['ex-001']);
    const antes = await retrato();

    const criados = await contarCreateElement(async () => {
      const pedidos = await pedidosDurante(async () => {
        const { nome, bytes } = await baixar(() => page.locator('#exportar-selecao').click());
        assert.equal(nome, 'Primeiro vídeo - resumo.txt');
        assert.equal(new TextDecoder().decode(bytes), `Primeiro vídeo\n\n${PURO_001}\n`);
        await esperarResultado('Exportado 1 vídeo. Arquivo: Primeiro vídeo - resumo.txt.');
      });
      assert.deepEqual(pedidos, [{ metodo: 'POST', corpo: { ids: ['ex-001'], tipo: 'resumo' } }]);
    });
    assert.equal(criados, 1, 'só o link do download é criado; o texto não é renderizado');

    const depois = await retrato();
    assert.equal(depois.contador, `1 selecionados · ${TOTAL} resultados`);
    assert.equal(depois.mesmosNos, antes.ids.length);
    assert.equal(depois.scrollTop, antes.scrollTop);
    conferirPosicaoDaGrade(antes, depois, 'exportar um vídeo');
    assert.equal(depois.dialogos, 0);

    // MD pelo menu (a preferência fica em TXT; o teste do formato cobre a troca).
    await page.locator('#exportar-selecao-seta').click();
    await page.locator('#menu-exportar-biblioteca [data-formato="md"]').click();
    await page.keyboard.press('Escape');
    const md = await baixar(() => page.locator('#exportar-selecao-seta').click().then(() => page.locator('#menu-exportar-biblioteca [data-conteudo="resumo"]').click()));
    assert.equal(md.nome, 'Primeiro vídeo - resumo.md');
    assert.equal(new TextDecoder().decode(md.bytes), `# Primeiro vídeo\n\n${RESUMO_001}\n`, 'MD mantém o Markdown original');
    await esperarResultado('Exportado 1 vídeo. Arquivo: Primeiro vídeo - resumo.md.');
    await page.locator('#exportar-selecao-seta').click();
    await page.locator('#menu-exportar-biblioteca [data-formato="txt"]').click();
    await page.keyboard.press('Escape');
  });

  await teste('Exportar vários: ZIP com um arquivo por vídeo, nomes seguros para Windows, colisão com (2), CRC conferido', async () => {
    await irParaBiblioteca(1440);
    const ids = ['ex-005', 'ex-006', 'ex-001', 'ex-003'];
    await selecionarIds(ids);
    const antes = await retrato();

    const { nome, bytes } = await baixar(() => page.locator('#exportar-selecao').click());
    assert.match(nome, /^contextflow-resumos-\d{8}-\d{4}\.zip$/, `nome do ZIP: ${nome}`);
    await esperarResultado(`Exportados 3 de 4 vídeos. 1 sem resumo foi pulado. Arquivo: ${nome}.`);
    const entradas = lerZip(bytes);
    assert.deepEqual(entradas.map((e) => e.nome), [
      'Aula 1 Introdução - resumo.txt',
      'Aula 1 Introdução (2) - resumo.txt',
      'Primeiro vídeo - resumo.txt',
    ], 'entradas na ordem da tela (ex-006 antes de ex-005); títulos com ":" e "?" são limpos; o repetido recebe (2)');
    assert.equal(entradas[0].texto, 'Aula 1: Introdução?\n\nAula um (bis)\n\nResumo da mesma aula, outro vídeo.\n');
    assert.equal(entradas[1].texto, 'Aula 1: Introdução?\n\nAula um\n\nResumo da primeira aula.\n');
    assert.equal(entradas[2].texto, `Primeiro vídeo\n\n${PURO_001}\n`);

    const depois = await retrato();
    assert.equal(depois.contador, `4 selecionados · ${TOTAL} resultados`);
    assert.equal(depois.mesmosNos, antes.ids.length);
    conferirPosicaoDaGrade(antes, depois, 'exportar vários');
    assert.equal(depois.dialogos, 0);
  });

  await teste('Exportar transcrição em MD: ZIP contextflow-transcricoes-… com **[mm:ss]** e nome com - transcricao.md', async () => {
    await irParaBiblioteca(1440);
    await selecionarIds(['ex-001', 'ex-002']);
    await page.locator('#exportar-selecao-seta').click();
    await page.locator('#menu-exportar-biblioteca [data-formato="md"]').click();
    const { nome, bytes } = await baixar(() => page.locator('#menu-exportar-biblioteca [data-conteudo="transcricao"]').click());
    assert.match(nome, /^contextflow-transcricoes-\d{8}-\d{4}\.zip$/, `nome do ZIP: ${nome}`);
    await esperarResultado(`Exportados 2 vídeos. Arquivo: ${nome}.`);
    const entradas = lerZip(bytes);
    assert.deepEqual(entradas.map((e) => e.nome), ['Segundo vídeo - transcricao.md', 'Primeiro vídeo - transcricao.md'], 'na ordem da tela');
    assert.equal(entradas[0].texto, `# Segundo vídeo\n\n${TRANSCRICAO_002_MD}\n`);
    assert.equal(entradas[1].texto, `# Primeiro vídeo\n\n${TRANSCRICAO_001_MD}\n`);
    await page.locator('#exportar-selecao-seta').click();
    await page.locator('#menu-exportar-biblioteca [data-formato="txt"]').click();
    await page.keyboard.press('Escape');
  });

  await teste('Seleção inteira: o que está na tela entra na ordem da grade e o que o filtro esconde vai depois, na ordem de marcação, em uma única leitura', async () => {
    await irParaBiblioteca(1440);
    // A ordem de marcação é a da resposta de "Selecionar todos os resultados".
    const [respostaDeIds] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/api/biblioteca/ids'),
      page.locator('#selecionar-visiveis').click(),
    ]);
    const marcados = (await respostaDeIds.json()).dados.ids;
    await esperarContador(TOTAL, TOTAL);
    assert.equal(marcados.length, TOTAL);
    const desenhadas = await page.evaluate(() => document.querySelectorAll('#corpo-biblioteca tr[data-id]').length);
    assert.ok(desenhadas < TOTAL, `a seleção vai além das linhas desenhadas (${desenhadas} de ${TOTAL})`);

    // Filtro de canal: parte da seleção sai da tela, mas continua selecionada.
    await page.locator('#abrir-filtros').click();
    await page.locator('#filtro-canal').selectOption('canal-beta');
    await page.waitForFunction((n) => document.querySelector('#biblioteca-viewport')?.dataset.total === String(n) && document.querySelector('#biblioteca-viewport')?.getAttribute('aria-busy') === 'false', DO_BETA);
    const visiveis = await page.evaluate(() => [...document.querySelectorAll('#corpo-biblioteca tr[data-id]')].map((tr) => tr.dataset.id));
    assert.ok(visiveis.length > 0 && visiveis.every((id) => semeados.get(id).canal === 'canal-beta'), 'só vídeos do Canal Beta na tela');
    assert.ok(visiveis.length < TOTAL, 'parte da seleção está fora da tela');
    assert.equal(await contador(), `${TOTAL} selecionados · ${DO_BETA} resultados`, 'a seleção continua valendo para o conjunto inteiro');

    const pedidos = await pedidosDurante(async () => {
      const { nome, bytes } = await baixar(() => page.locator('#exportar-selecao').click());
      await esperarResultado(`Exportados ${COM_RESUMO} de ${TOTAL} vídeos. ${TOTAL - COM_RESUMO} sem resumo foram pulados. Arquivo: ${nome}.`);
      globalThis.__zipDaSelecaoInteira = lerZip(bytes);
    });
    const entradas = globalThis.__zipDaSelecaoInteira;
    assert.equal(pedidos.length, 1, 'uma única leitura em lote');
    assert.equal(pedidos[0].corpo.ids.length, TOTAL, 'todos os IDs selecionados, inclusive os que o filtro esconde');
    assert.equal(pedidos[0].corpo.tipo, 'resumo');
    // Esperado sem consultar a rota de IDs: os do Canal Beta na ordem da
    // listagem e, depois, os de fora na ordem em que foram marcados.
    const telaBeta = await ordemDaListagem({ canalId: 'canal-beta' });
    assert.equal(telaBeta.length, DO_BETA);
    const esperado = [...telaBeta, ...marcados.filter((id) => !telaBeta.includes(id))];
    assert.deepEqual(pedidos[0].corpo.ids, esperado, 'na tela primeiro, na ordem da grade; os de fora depois, na ordem de marcação');
    assert.equal(esperado[0], visiveis[0], 'o primeiro da tela é o primeiro do arquivo');
    const usados = new Set();
    const esperados = esperado.filter((id) => semeados.get(id).resumo).map((id) => nomeEsperado(semeados.get(id).titulo, 'resumo', 'txt', usados));
    assert.deepEqual(entradas.map((e) => e.nome), esperados, 'um arquivo por vídeo com conteúdo, na ordem esperada');
    assert.ok(entradas.some((e) => e.nome.startsWith('Primeiro vídeo')), 'o vídeo fora do filtro está no ZIP');
    assert.equal(await contador(), `${TOTAL} selecionados · ${DO_BETA} resultados`);
    await page.locator('#limpar-filtros').click();
    await page.waitForFunction((n) => document.querySelector('#biblioteca-viewport')?.dataset.total === String(n), TOTAL);
    await limparSelecao();
  });

  await teste('Sem conteúdo: nada é baixado e a linha diz o motivo', async () => {
    await irParaBiblioteca(1440);
    const downloadsAntes = downloads.length;
    await selecionarIds(['ex-003']);
    await page.locator('#exportar-selecao').click();
    await esperarResultado('O vídeo selecionado não tem resumo. Nada foi exportado.');
    await dormir(300);
    assert.equal(downloads.length, downloadsAntes, 'nenhum download');
    assert.equal(await contador(), `1 selecionados · ${TOTAL} resultados`);

    await limparSelecao();
    await selecionarIds(['ex-003', 'ex-007']);
    await page.locator('#exportar-selecao').click();
    await esperarResultado('Nenhum dos 2 vídeos selecionados tem resumo. Nada foi exportado.');
    await dormir(300);
    assert.equal(downloads.length, downloadsAntes, 'nenhum download');
    assert.equal(await page.locator('#exportar-selecao').isDisabled(), false, 'os botões voltam');

    // Transcrição sem conteúdo: idem.
    await limparSelecao();
    await selecionarIds(['ex-004', 'ex-007']);
    await page.locator('#exportar-selecao-seta').click();
    await page.locator('#menu-exportar-biblioteca [data-conteudo="transcricao"]').click();
    await esperarResultado('Nenhum dos 2 vídeos selecionados tem transcrição. Nada foi exportado.');
    await dormir(300);
    assert.equal(downloads.length, downloadsAntes, 'nenhum download');
  });

  /* -------------------------------------------------------- 3b. ordem da tela */

  await teste('Ordem da tela: marcados de trás para a frente, a cópia sai de cima para baixo; trocar a ordenação depois de marcar muda a ordem', async () => {
    await irParaBiblioteca(1440);
    // A tela padrão mostra do mais novo para o mais antigo; a marcação é a inversa.
    const ids = ['ex-001', 'ex-002', 'ex-004'];
    await selecionarIds(ids);
    const copiar = async (esperado) => {
      const pedidos = await pedidosDurante(async () => {
        await page.locator('#copiar-selecao').click();
        await esperarResultado('Copiados 3 vídeos.');
      });
      assert.deepEqual(pedidos, [{ metodo: 'POST', corpo: { ids: esperado, tipo: 'resumo' } }]);
      assert.equal(await lerAreaDeTransferencia(), esperado.map((id) => BLOCOS[id]).join('\n\n'));
      assert.equal(await contador(), `3 selecionados · ${TOTAL} resultados`, 'a seleção é preservada');
    };
    const padrao = (await ordemDaListagem()).filter((id) => ids.includes(id));
    assert.deepEqual(padrao, ['ex-004', 'ex-002', 'ex-001']);
    // As linhas desenhadas, na ordem da tela, são uma subsequência da ordem esperada.
    const desenhadas = (await retrato()).ids.filter((id) => ids.includes(id));
    assert.ok(desenhadas.length >= 2, 'pelo menos duas das linhas marcadas estão desenhadas');
    assert.deepEqual(desenhadas, padrao.filter((id) => desenhadas.includes(id)));
    await copiar(padrao);

    // Ordenar por "Vídeo" depois de marcar: a cópia segue a tela nova.
    const porTituloAsc = (await ordenarPor('titulo', 'asc')).filter((id) => ids.includes(id));
    assert.deepEqual(porTituloAsc, ['ex-001', 'ex-004', 'ex-002']);
    await copiar(porTituloAsc);
    const porTituloDesc = (await ordenarPor('titulo', 'desc')).filter((id) => ids.includes(id));
    assert.deepEqual(porTituloDesc, ['ex-002', 'ex-004', 'ex-001']);
    await copiar(porTituloDesc);
  });

  await teste('Ordem da tela em coluna calculada: "Situação do resumo" e "Conteúdo do resumo" também decidem a ordem da cópia', async () => {
    await irParaBiblioteca(1440);
    const ids = ['ex-001', 'ex-003', 'ex-004', 'ex-007'];
    await selecionarIds(ids);
    const copiar = async (esperado) => {
      let ordemPedida = [];
      const pedidos = await pedidosDurante(async () => {
        ordemPedida = await pedidosDeOrdem(async () => {
          await page.locator('#copiar-selecao').click();
          await esperarResultado('Copiados 2 de 4 vídeos. 2 sem resumo foram pulados.');
        });
      });
      assert.equal(ordemPedida.length, 1, 'a ordem da tela é pedida uma vez');
      assert.deepEqual(
        { campo: ordemPedida[0].get('ordenacao'), direcao: ordemPedida[0].get('ordenacaoDirecao') },
        await ordenacaoDaGrade(),
        'a ordem é pedida com a ordenação que a grade está usando',
      );
      assert.deepEqual(pedidos, [{ metodo: 'POST', corpo: { ids: esperado, tipo: 'resumo' } }]);
      assert.equal(await lerAreaDeTransferencia(), esperado.filter((id) => BLOCOS[id]).map((id) => BLOCOS[id]).join('\n\n'));
    };
    const padrao = (await ordemDaListagem()).filter((id) => ids.includes(id));
    const porSituacaoAsc = (await ordenarPor('resumo_estado', 'asc')).filter((id) => ids.includes(id));
    await copiar(porSituacaoAsc);
    const porSituacaoDesc = (await ordenarPor('resumo_estado', 'desc')).filter((id) => ids.includes(id));
    await copiar(porSituacaoDesc);
    assert.notDeepEqual(porSituacaoAsc, porSituacaoDesc, 'as duas direções se distinguem');
    assert.ok(porSituacaoAsc.join() !== padrao.join() || porSituacaoDesc.join() !== padrao.join(), 'a coluna calculada muda a ordem');
    const porConteudoAsc = (await ordenarPor('resumo', 'asc')).filter((id) => ids.includes(id));
    assert.ok(porConteudoAsc.indexOf('ex-003') > porConteudoAsc.indexOf('ex-004'), 'sem resumo fica depois de quem tem');
    await copiar(porConteudoAsc);
    assert.equal(await contador(), `4 selecionados · ${TOTAL} resultados`, 'a seleção é preservada');
  });

  await teste('Fora do filtro: o que a tela não mostra entra depois do que ela mostra, na ordem em que foi marcado', async () => {
    await irParaBiblioteca(1440);
    await selecionarIds(['ex-001', 'ex-005']); // Canal Alfa, do mais antigo para o mais novo
    await page.locator('#abrir-filtros').click();
    await page.locator('#filtro-canal').selectOption('canal-beta');
    await page.waitForFunction((n) => document.querySelector('#biblioteca-viewport')?.dataset.total === String(n) && document.querySelector('#biblioteca-viewport')?.getAttribute('aria-busy') === 'false', DO_BETA);
    await dormir(250);
    // Canal Beta, na ordem inversa da tela. A seleção já tem dois vídeos de
    // fora do filtro: o contador só fecha em 4.
    for (const id of ['ex-004', 'ex-006']) {
      await irParaLinha(id);
      await page.locator(`#corpo-biblioteca tr[data-id="${id}"] input[type="checkbox"]`).check();
    }
    await esperarContador(4, DO_BETA);
    await dormir(150);
    const naTela = (await ordemDaListagem({ canalId: 'canal-beta' })).filter((id) => ['ex-004', 'ex-006'].includes(id));
    assert.deepEqual(naTela, ['ex-006', 'ex-004']);

    const pedidos = await pedidosDurante(async () => {
      await page.locator('#copiar-selecao').click();
      await esperarResultado('Copiados 4 vídeos.');
    });
    // ex-005 vem antes de ex-001 na biblioteca, mas foi marcado depois: fora da tela vale a marcação.
    assert.deepEqual(pedidos, [{ metodo: 'POST', corpo: { ids: ['ex-006', 'ex-004', 'ex-001', 'ex-005'], tipo: 'resumo' } }]);
    assert.equal(await lerAreaDeTransferencia(), ['ex-006', 'ex-004', 'ex-001', 'ex-005'].map((id) => BLOCOS[id]).join('\n\n'));
    assert.equal(await contador(), `4 selecionados · ${DO_BETA} resultados`, 'a seleção é preservada');
    await page.locator('#limpar-filtros').click();
    await page.waitForFunction((n) => document.querySelector('#biblioteca-viewport')?.dataset.total === String(n), TOTAL);
    await limparSelecao();
  });

  await teste('Falha ao buscar a ordem: nada é copiado nem baixado, a linha diz o motivo, a seleção fica e os botões voltam', async () => {
    await irParaBiblioteca(1440);
    const downloadsAntes = downloads.length;
    await selecionarIds(['ex-001', 'ex-002']);
    await gravarAreaDeTransferencia('SENTINELA');

    await page.route('**/api/biblioteca/ids*', (rota) => rota.fulfill({
      status: 500, contentType: 'application/json',
      body: JSON.stringify({ ok: false, erro: { codigo: 'falha', mensagem: 'Falha simulada na ordem.' } }),
    }));
    const [resposta] = await Promise.all([
      page.waitForResponse((r) => new URL(r.url()).pathname === '/api/biblioteca/ids'),
      page.locator('#copiar-selecao').click(),
    ]);
    assert.equal(resposta.status(), 500);
    await esperarResultado('Falha simulada na ordem.');
    assert.equal(await lerAreaDeTransferencia(), 'SENTINELA');
    assert.ok(!(await resultado()).includes('Copiado'), 'nenhum falso sucesso');
    assert.equal(await contador(), `2 selecionados · ${TOTAL} resultados`, 'a seleção é preservada');
    assert.equal(await page.locator('#copiar-selecao').isDisabled(), false, 'os botões voltam');

    // Exportar: idem, nenhum download.
    await page.locator('#exportar-selecao').click();
    await esperarResultado('Falha simulada na ordem.');
    await dormir(300);
    assert.equal(downloads.length, downloadsAntes, 'nenhum download');
    await page.unroute('**/api/biblioteca/ids*');

    // Sem resposta do motor.
    await page.route('**/api/biblioteca/ids*', (rota) => rota.abort('failed'));
    await page.locator('#copiar-selecao').click();
    await esperarResultado('o motor não respondeu');
    await page.unroute('**/api/biblioteca/ids*');
    assert.equal(await lerAreaDeTransferencia(), 'SENTINELA');

    // Depois da falha, o caminho normal volta a funcionar, na ordem da tela.
    await page.locator('#copiar-selecao').click();
    await esperarResultado('Copiados 2 vídeos.');
    assert.equal(await lerAreaDeTransferencia(), ['ex-002', 'ex-001'].map((id) => BLOCOS[id]).join('\n\n'));
  });

  /* ------------------------------------------------------------- 4. falhas */

  await teste('Falhas: área de transferência, motor e rede — nunca sucesso; a seleção fica; os botões voltam', async () => {
    await irParaBiblioteca(1440);
    const downloadsAntes = downloads.length;
    await selecionarIds(['ex-001', 'ex-002']);
    await gravarAreaDeTransferencia('SENTINELA');

    // Área de transferência recusada.
    await page.evaluate(() => {
      window.__copiaOriginal = navigator.clipboard.writeText.bind(navigator.clipboard);
      Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: () => Promise.reject(new Error('permissão negada')) });
    });
    await page.locator('#copiar-selecao').click();
    await esperarResultado('Não foi possível copiar: permissão negada.');
    assert.equal(await lerAreaDeTransferencia(), 'SENTINELA');
    assert.ok(!(await resultado()).includes('Copiado'), 'nenhum falso sucesso');
    await page.evaluate(() => { Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: window.__copiaOriginal }); });
    const depoisDaFalha = await retrato();
    assert.equal(depoisDaFalha.contador, `2 selecionados · ${TOTAL} resultados`, 'a seleção é preservada');
    assert.equal(depoisDaFalha.copiarDesativado, false, 'os botões voltam');
    assert.equal(depoisDaFalha.dialogos, 0);

    // Motor responde com erro.
    await page.route('**/api/biblioteca/conteudo', (rota) => rota.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, erro: { codigo: 'falha', mensagem: 'Falha simulada do motor.' } }) }));
    const responderam = [];
    for (const id of ['copiar-selecao', 'exportar-selecao']) {
      const [resposta] = await Promise.all([
        page.waitForResponse((r) => r.url().endsWith('/api/biblioteca/conteudo')),
        page.locator(`#${id}`).click(),
      ]);
      responderam.push(resposta.status());
      await esperarResultado('Falha simulada do motor.');
    }
    assert.deepEqual(responderam, [500, 500]);
    await page.unroute('**/api/biblioteca/conteudo');
    await dormir(300);
    assert.equal(downloads.length, downloadsAntes, 'nenhum download');
    assert.equal(await lerAreaDeTransferencia(), 'SENTINELA');
    assert.equal(await contador(), `2 selecionados · ${TOTAL} resultados`);
    assert.equal(await page.locator('#exportar-selecao').isDisabled(), false);

    // Sem resposta do motor.
    await page.route('**/api/biblioteca/conteudo', (rota) => rota.abort('failed'));
    await page.locator('#copiar-selecao').click();
    await esperarResultado('o motor não respondeu');
    await page.unroute('**/api/biblioteca/conteudo');
    assert.equal(await contador(), `2 selecionados · ${TOTAL} resultados`);

    // Depois da falha, o caminho normal volta a funcionar.
    await page.locator('#copiar-selecao').click();
    await esperarResultado('Copiados 2 vídeos.');
    assert.equal(await lerAreaDeTransferencia(), ['ex-002', 'ex-001'].map((id) => BLOCOS[id]).join('\n\n'), 'na ordem da tela');
  });

  await teste('Ocupação: um clique só, botões desativados durante a operação, nenhum menu órfão', async () => {
    await irParaBiblioteca(1440);
    await selecionarIds(['ex-001', 'ex-002']);
    let chamadas = 0;
    await page.route('**/api/biblioteca/conteudo', async (rota) => { chamadas++; await dormir(700); await rota.continue(); });

    // Três cliques programáticos seguidos: só o primeiro age.
    await page.evaluate(() => {
      const botao = document.querySelector('#copiar-selecao');
      botao.focus();
      botao.click(); botao.click(); botao.click();
    });
    const durante = await retrato();
    assert.equal(durante.copiarDesativado, true, '"Copiar" desativado durante a operação');
    assert.equal(durante.exportarDesativado, true, '"Exportar" desativado durante a operação');
    assert.equal(durante.setaCopiarDesativada, true);
    assert.equal(durante.setaExportarDesativada, true);
    assert.equal(await menuVisivel('menu-copiar-biblioteca'), false);
    assert.equal(await menuVisivel('menu-exportar-biblioteca'), false);
    assert.equal(durante.resultado, 'Copiando…');
    assert.equal(durante.contador, `2 selecionados · ${TOTAL} resultados`);

    await esperarResultado('Copiados 2 vídeos.');
    await page.unroute('**/api/biblioteca/conteudo');
    assert.equal(chamadas, 1, 'uma única leitura, apesar dos três cliques');
    const depois = await retrato();
    assert.equal(depois.copiarDesativado, false);
    assert.equal(depois.exportarDesativado, false);
    assert.equal(depois.setaCopiarDesativada, false);
    assert.equal(depois.setaExportarDesativada, false);
    assert.equal(await foco(), 'copiar-selecao', 'o foco volta ao botão que agiu');
  });

  /* --------------------------------------------------------- 5. responsivo */

  await teste('Responsivo: em 1024 e 390 px os menus cabem na janela; só com ícone, nome acessível e dica', async () => {
    for (const largura of [1024, 390]) {
      await irParaBiblioteca(largura);
      await selecionarIds(['ex-001', 'ex-002', 'ex-003']);
      const nivel = await page.evaluate(() => Number(document.querySelector('#barra-biblioteca').dataset.nivel));
      const linha = await page.evaluate(() => {
        const l = document.querySelector('#barra-linha');
        const barra = document.querySelector('#barra-biblioteca').getBoundingClientRect();
        const centros = [...document.querySelectorAll('#barra-linha button, #barra-linha select, #barra-linha .contador-selecao')].filter((el) => el.getClientRects().length).map((el) => el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2);
        return { rola: l.scrollWidth > l.clientWidth + 1, umaLinha: Math.max(...centros) - Math.min(...centros) <= 2, altura: Math.round(barra.height) };
      });
      assert.equal(linha.umaLinha, true, `${largura}px: controles fora de uma linha`);
      assert.ok(linha.altura <= 38, `${largura}px: barra com ${linha.altura}px`);
      assert.ok(nivel >= 5, `${largura}px: nível ${nivel}`);
      const botoes = await page.evaluate(() => ['copiar-selecao', 'exportar-selecao'].map((id) => {
        const el = document.querySelector(`#${id}`);
        return { nome: el.getAttribute('aria-label'), dica: el.getAttribute('title'), rotulo: el.querySelector('.rotulo-acao').getClientRects().length > 0, icone: el.querySelector('.icone').getClientRects().length > 0 };
      }));
      for (const botao of botoes) {
        assert.equal(botao.rotulo, false, `${largura}px: rótulo oculto no nível ${nivel}`);
        assert.equal(botao.icone, true, `${largura}px: ícone visível`);
        assert.ok(botao.nome === 'Copiar' || botao.nome === 'Exportar', `${largura}px: nome acessível`);
        assert.equal(botao.dica, botao.nome, `${largura}px: dica quando o rótulo some`);
      }
      for (const [seta, menu] of [['copiar-selecao-seta', 'menu-copiar-biblioteca'], ['exportar-selecao-seta', 'menu-exportar-biblioteca']]) {
        await page.locator(`#${seta}`).click();
        const r = await page.evaluate((id) => {
          const caixa = document.querySelector(`#${id}`).getBoundingClientRect();
          return { dentro: caixa.left >= 0 && caixa.right <= window.innerWidth && caixa.top >= 0 && caixa.bottom <= window.innerHeight, largura: caixa.width };
        }, menu);
        assert.equal(r.dentro, true, `${largura}px: ${menu} dentro da janela`);
        assert.ok(r.largura > 100, `${largura}px: largura do menu ${r.largura}`);
        await page.screenshot({ path: join(evidencia, `exportar-selecao-menu-${largura}.png`) });
        await page.keyboard.press('Escape');
        assert.equal(await foco(), seta, `${largura}px: Escape devolve o foco`);
      }
      console.log(`  ${largura}px: nível ${nivel}, rola=${linha.rola}`);
      await limparSelecao();
    }
  });

  /* ------------------------------------------------------- 6. lote > 5.000 */

  await teste('Lote maior que o teto: blocos de 5.000 IDs, resultado somado, seleção preservada', async () => {
    const EXTRAS = 5020;
    db.exec('BEGIN');
    const inserirVideo = db.prepare(`INSERT INTO videos(id,youtube_id,titulo,canal_id,canal_nome,duracao_segundos,url,miniatura_url,publicado_em,estado,criado_em,atualizado_em)
      VALUES(?,?,?,'canal-extra','Canal Extra',600,?,NULL,NULL,'pronto',?,?)`);
    const inserirT = db.prepare(`INSERT INTO transcricoes(id,video_id,idioma,origem,estado,motivo,atualizado_em) VALUES(?,?,'pt','manual','pronta',NULL,?)`);
    const inserirS = db.prepare('INSERT INTO segmentos(transcricao_id,ordem,inicio_ms,fim_ms,texto) VALUES(?,0,0,1000,?)');
    const inserirV = db.prepare(`INSERT INTO resumos_versoes(id,video_id,estilo,revisao_instrucoes,revisao_transcricao,provedor,modelo,texto,estado,erro,trabalho_id,criado_em,atualizado_em)
      VALUES(?,?,?,'r1','x','ollama','fixture',?,'pronto',NULL,NULL,?,?)`);
    for (let i = 0; i < EXTRAS; i++) {
      const id = `ex-x${String(i).padStart(4, '0')}`;
      const criado = new Date(Date.UTC(2026, 5, 1) + i * 1000).toISOString();
      const youtubeId = `x${String(i).padStart(10, '0')}`;
      inserirVideo.run(id, youtubeId, `Vídeo extra ${String(i).padStart(4, '0')}`, `https://www.youtube.com/watch?v=${youtubeId}`, criado, criado);
      inserirT.run(`t-${id}`, id, criado);
      inserirS.run(`t-${id}`, `Trecho do vídeo extra ${i}.`);
      inserirV.run(randomUUID(), id, ESTILO_PADRAO, `Resumo do vídeo extra ${i}.`, criado, criado);
    }
    db.exec('COMMIT');
    const todos = TOTAL + EXTRAS;
    try {
      await irParaBiblioteca(1440);
      await page.locator('#selecionar-visiveis').click();
      await esperarContador(todos, todos);

      const corpos = [];
      const ouvir = (r) => { if (new URL(r.url()).pathname === '/api/biblioteca/conteudo') corpos.push(r.postDataJSON()); };
      page.on('request', ouvir);
      const criados = await contarCreateElement(async () => {
        await page.locator('#copiar-selecao').click();
        await esperarResultado(`Copiados ${todos - (TOTAL - COM_RESUMO)} de ${todos} vídeos. ${TOTAL - COM_RESUMO} sem resumo foram pulados.`);
      });
      page.off('request', ouvir);
      assert.equal(criados, 0, 'nenhum nó é criado, nem com milhares de vídeos');
      assert.deepEqual(corpos.map((c) => c.ids.length), [5000, todos - 5000], 'dois blocos: 5.000 e o resto');
      assert.ok(corpos.every((c) => c.tipo === 'resumo'));
      assert.equal(new Set(corpos.flatMap((c) => c.ids)).size, todos, 'cada ID uma vez');
      assert.equal(corpos[0].ids[0], 'ex-x5019', 'o bloco começa pelo primeiro da tela');
      assert.deepEqual(corpos.flatMap((c) => c.ids), await ordemDaListagem(), 'os blocos seguem a ordem da tela, do primeiro ao último');
      const copiado = await lerAreaDeTransferencia();
      assert.equal(copiado.split('\n').filter((l) => l.startsWith('Vídeo extra ')).length, EXTRAS, 'todos os extras, inclusive os que estão fora da tela');
      assert.ok(copiado.includes('Vídeo extra 5019\n\nResumo do vídeo extra 5019.'));
      assert.equal(await contador(), `${todos} selecionados · ${todos} resultados`, 'a seleção é preservada');
    } finally {
      db.exec("DELETE FROM videos WHERE id LIKE 'ex-x%'");
    }
  });

  /* --------------------------------------------------------- 7. auditoria */

  await teste('Nenhuma alteração no banco, nenhuma chamada ao provedor, nenhum conteúdo em log; nenhuma exceção JavaScript', async () => {
    assert.deepEqual(retratoDoBanco(), bancoInicial, 'nenhuma linha criada, alterada ou apagada');
    assert.equal(chamadasIA, 0, 'o provedor de IA não é chamado');
    const vazamentos = consoleDoNavegador.filter((texto) => texto.includes(MARCA_SEGREDA) || texto.includes('Resumo da mesma aula'));
    assert.deepEqual(vazamentos, [], 'nenhum conteúdo no console do navegador');
    assert.deepEqual(erros, [], 'nenhuma exceção na página');
  });

  console.log(`\n${total - falhas.length}/${total} cenários de copiar e exportar aprovados. Vídeos inseridos direto no banco; não é serviço/modelo real.`);
  console.log(`evidências: ${evidencia}`);
  process.exitCode = falhas.length ? 1 : 0;
} finally {
  await browser?.close();
  await app.encerrar();
  mock.close();
}
