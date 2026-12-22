/**
 * Revisão da Biblioteca e de Importações
 * (SPEC f6-revisao-biblioteca-importacoes) em Chromium real via Playwright.
 *
 * Aplicação e SQLite descartáveis; provedor HTTP controlado; ingestão simulada
 * por `executorYtdlp` dublê. Nenhum serviço, modelo ou YouTube real.
 * Evidências (capturas) vão para `CONTEXTFLOW_EVIDENCIAS` ou para a pasta
 * temporária.
 *
 * Execução: `npm run test:e2e:revisao`
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { chromium } from 'playwright';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { ErroDominio } from '../../src/motor/src/nucleo/erros.ts';
import { RepositorioTranscricoesSqlite } from '../../src/motor/src/persistencia/repositorio-transcricoes.ts';
import { RepositorioBibliotecaSqlite } from '../../src/motor/src/modulos/biblioteca/repositorio-sqlite.ts';
import { listarEstilos } from '../../src/motor/src/modulos/resumos/estilos.ts';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
mkdirSync(join(raiz, 'testes/.tmp'), { recursive: true });
const pasta = mkdtempSync(join(raiz, 'testes/.tmp/revisao-biblioteca-'));
const evidencia = resolve(process.env.CONTEXTFLOW_EVIDENCIAS ?? pasta);
mkdirSync(evidencia, { recursive: true });

const COMANDO = 'COMANDO-PERSONALIZADO: resuma sem inventar.\n\nTranscrição:\n{transcricao}';
const dormir = ms => new Promise(ok => setTimeout(ok, ms));
const esperar = async (condicao, ms = 20000) => {
  const fim = Date.now() + ms;
  for (;;) {
    if (await condicao()) return;
    if (Date.now() > fim) throw new Error('Condição não satisfeita no prazo.');
    await dormir(50);
  }
};

/* --------------------------------------------- provedor HTTP controlado */

/** Trecho próprio de cada preset (entre o cabeçalho comum e a fonte): identifica o estilo recebido. */
const MARCA_COMUM = 'Título: {titulo}. Canal: {canal}. Duração: {duracao}.\n';
const formatoDe = instrucoes =>
  instrucoes.slice(instrucoes.indexOf(MARCA_COMUM) + MARCA_COMUM.length, instrucoes.indexOf('\n\nTranscrição:'));
const PRESETS = listarEstilos().filter(e => e.instrucoes !== null).map(e => ({ id: e.id, formato: formatoDe(e.instrucoes) }));
const estilosNoPrompt = prompt => [
  ...PRESETS.filter(p => prompt.includes(p.formato)).map(p => p.id),
  ...(prompt.includes('COMANDO-PERSONALIZADO') ? ['custom'] : []),
];

const modo = { chamadas: 0, status: 200, texto: 'RESUMO-CONTROLADO.' };
const pedidos = [];
const mock = createServer(async (req, res) => {
  const partes = [];
  for await (const p of req) partes.push(Buffer.from(p));
  const corpo = partes.length ? JSON.parse(Buffer.concat(partes).toString()) : null;
  if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"fixture"}]}'); return; }
  modo.chamadas++;
  const prompt = String(corpo?.messages?.[0]?.content ?? '');
  // A fonte não é registrada: só o estilo detectado e o comando.
  pedidos.push({ estilos: estilosNoPrompt(prompt), comando: prompt.includes('COMANDO-PERSONALIZADO') });
  res.writeHead(modo.status, { 'content-type': 'application/json' });
  if (modo.status !== 200) { res.end(JSON.stringify({ error: { message: 'Falha controlada.' } })); return; }
  res.end(JSON.stringify({ choices: [{ message: { content: modo.texto }, finish_reason: 'stop' }], usage: { prompt_tokens: 20, completion_tokens: 10 } }));
});

/* ----------------------------------------------------- ingestão simulada */

const VIDEOS = {
  impvideo001: {}, impvideo002: {},
  plitem00001: {}, plitem00002: {}, plfalha0001: { falhar: true },
  ltitem00001: {}, ltitem00002: {},
};
const executor = {
  async disponivel() { return { disponivel: true, versao: 'fixture', caminho: 'fixture' }; },
  async inspecionar(url) {
    const id = new URL(url).searchParams.get('v');
    const item = VIDEOS[id];
    if (!item || item.falhar) throw new ErroDominio('video_indisponivel', 'Este vídeo não está disponível.', 502);
    return { id, titulo: `Vídeo ${id}`, canalId: 'canal-fixture', canalNome: 'Canal fixture', duracaoSegundos: 120,
      miniaturaUrl: null, publicadoEm: null, legendasManuais: [], legendasAutomaticas: ['pt'] };
  },
  async baixarLegenda(url) {
    const id = new URL(url).searchParams.get('v');
    return { idioma: 'pt', origem: 'manual', segmentos: [{ inicioMs: 0, fimMs: 4000, texto: `FONTE-RESOLVIDA-${id}. Segunda frase da fonte.` }] };
  },
  async descobrirPlaylist(_url, aoItem) {
    aoItem({ youtubeId: 'plitem00001', titulo: 'Item 1', posicao: 0, playlistTitulo: 'Playlist fixture' });
    aoItem({ youtubeId: 'plitem00002', titulo: 'Item 2', posicao: 1 });
    aoItem({ youtubeId: 'plfalha0001', titulo: 'Item 3', posicao: 2 });
  },
};

/* ------------------------------------------------------------- aplicação */

let app, base;
const subir = async () => {
  app = criarAplicacao(carregarConfig({ ...process.env, CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste' }), { executorYtdlp: executor });
  app.iniciarPersistencia();
  await new Promise(ok => app.servidor.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${app.servidor.address().port}`;
};
const reiniciar = async () => { await app.encerrar(); await subir(); };
const req = async (caminho, corpo, metodo) => {
  const r = await fetch(base + caminho, { method: metodo ?? (corpo === undefined ? 'GET' : 'POST'), headers: { 'content-type': 'application/json' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
  const j = await r.json();
  if (!j.ok) { const e = new Error(`${j.erro?.codigo}: ${j.erro?.mensagem}`); e.status = r.status; e.codigo = j.erro?.codigo; throw e; }
  return j.dados;
};
const terminal = async id => {
  for (let i = 0; i < 600; i++) {
    const j = await req(`/api/trabalhos/${id}`);
    if (['concluido', 'falhou', 'cancelado'].includes(j.estado)) return j;
    await dormir(50);
  }
  throw new Error('Trabalho não terminou no prazo do teste.');
};
const resumosNaFila = async () => (await req('/api/trabalhos?limite=100')).itens.filter(j => j.tipo === 'gerar-resumo');
const esperarResumos = n => esperar(async () => {
  const lista = await resumosNaFila();
  return lista.length === n && lista.every(j => ['concluido', 'falhou', 'cancelado'].includes(j.estado));
});
/** Percorre todas as páginas por cursor: a ordem devolvida é a do conjunto inteiro. */
const listarTudo = async (parametros, total) => {
  const ids = [];
  let cursor = null;
  do {
    const q = new URLSearchParams({ limite: '500', ...parametros });
    if (cursor) q.set('cursor', cursor);
    const pagina = await req(`/api/biblioteca?${q}`);
    ids.push(...pagina.itens.map(v => v.id));
    cursor = pagina.proximoCursor;
    assert.equal(pagina.total, total, 'o total é o do filtro, não o da página');
  } while (cursor);
  return ids;
};

/* ------------------------------------------------- dados e ordem esperada */

const CANAIS = ['Canal Alfa', 'Canal Beta', 'Canal Gama', null];
const ESTADOS = ['pronto', 'parcial', 'erro', 'importando', 'novo'];
const ROTULOS_ESTADO = { novo: 'Novo', importando: 'Importando', pronto: 'Pronto', parcial: 'Parcial', erro: 'Erro' };
/* Markdown cujo texto VISÍVEL ordena diferente do texto bruto: "## Zebra" e
   "- Abelha" viriam antes de "Abertura" se os marcadores contassem. */
const BRUTOS = [i => `## Zebra ${i}`, i => `- Abelha ${i}`, i => `**Caju ${i}**`, i => `Abertura ${i}`];
/**
 * Texto que o leitor vê — régua independente do espelho do motor. Ênfase só
 * sai aos pares: marcador sem fechamento é texto literal, como no renderizador.
 */
const semMarcadores = bruto => bruto.replace(/^\s*(?:[-*+]\s+|#{1,6}\s+)/gm, '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\s+/g, ' ').trim();
const duracaoFormatada = segundos => {
  if (!Number.isFinite(segundos)) return '—';
  const h = Math.floor(segundos / 3600), m = Math.floor((segundos % 3600) / 60), s = Math.floor(segundos % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};
const ascii = v => v.replace(/[A-Z]/g, c => c.toLowerCase());
const compararTexto = (a, b) => (ascii(a) < ascii(b) ? -1 : ascii(a) > ascii(b) ? 1 : 0);

const dados = [];
function semear() {
  const bd = app.banco.db;
  const repo = new RepositorioBibliotecaSqlite(bd);
  const transcricoes = new RepositorioTranscricoesSqlite(bd);
  const versao = (id, videoId, estado, texto, quando = '2026-02-01T00:00:00.000Z') => bd.prepare(`INSERT INTO resumos_versoes
    (id,video_id,estilo,revisao_instrucoes,revisao_transcricao,provedor,modelo,texto,estado,erro,trabalho_id,criado_em,atualizado_em)
    VALUES(?,?,'bullets','v1','t1','teste','modelo',?,?,?,NULL,'2026-02-01T00:00:00.000Z',?)`)
    .run(id, videoId, texto, estado, estado === 'erro' ? 'Falha controlada.' : null, quando);
  /** Linha legada (tabela `resumos`): o que existia antes das versões por estilo. */
  const legado = (videoId, estado, texto, quando = '2026-02-01T00:00:00.000Z') => bd.prepare('INSERT INTO resumos VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(videoId, 'teste', 'modelo', 'v1', 't1', texto, estado, estado === 'erro' ? 'Falha controlada.' : null, '2026-02-01T00:00:00.000Z', quando);
  const registrar = (video, categoria, textoVisivel, estadoResumo, resumoEm = null) => dados.push({
    ...video, categoria, temResumo: textoVisivel !== null, textoVisivel, resumoEm,
    situacao: textoVisivel !== null ? 'Pronto' : estadoResumo === 'processando' ? 'Gerando' : estadoResumo === 'erro' ? 'Falhou' : 'Sem resumo',
  });

  // 620 vídeos: mais de uma página (a grade carrega 500 por vez).
  for (let i = 0; i < 620; i++) {
    const id = `massa-${String(i).padStart(3, '0')}`;
    const yt = `m${String(i).padStart(10, '0')}`;
    const criadoEm = new Date(Date.UTC(2026, 0, 1 + (i * 7) % 28, (i * 13) % 24, (i * 29) % 60)).toISOString();
    const video = {
      id, youtubeId: yt, titulo: `Vídeo ${String(i).padStart(3, '0')}`, canalId: `canal-${i % 4}`, canalNome: CANAIS[i % 4],
      duracaoSegundos: i % 50 === 7 ? null : (i * 37) % 900, url: `https://youtu.be/${yt}`, miniaturaUrl: null, publicadoEm: null,
      estado: ESTADOS[i % 5], criadoEm, atualizadoEm: criadoEm,
    };
    repo.inserirSincrono(video);
    const resto = i % 20;
    // Instante do resumo exibido ("Resumo em"): varia por vídeo, para a coluna ter o que ordenar.
    const resumoEm = new Date(Date.UTC(2026, 1, 1 + (i * 3) % 27, (i * 5) % 24, (i * 11) % 60)).toISOString();
    if (resto === 0) {            // versão pronta
      const bruto = BRUTOS[(i / 20) % 4](i);
      versao(`v-${i}`, id, 'pronto', bruto, resumoEm); legado(id, 'pronto', bruto, resumoEm);
      registrar(video, 'pronto', semMarcadores(bruto), 'pronto', resumoEm);
    } else if (resto === 10) {    // pronto só na tabela legada, sem versão
      const bruto = BRUTOS[((i - 10) / 20 + 2) % 4](i);
      legado(id, 'pronto', bruto, resumoEm);
      registrar(video, 'legado', semMarcadores(bruto), 'pronto', resumoEm);
    } else if (resto === 5) {     // geração pendente/em andamento
      versao(`v-${i}`, id, 'pendente', null); legado(id, 'processando', null);
      registrar(video, 'pendente', null, 'processando');
    } else if (resto === 15) {    // geração com falha
      versao(`v-${i}`, id, 'erro', null); legado(id, 'erro', null);
      registrar(video, 'falha', null, 'erro');
    } else registrar(video, 'nenhum', null, null);
  }

  // Vídeos com transcrição, para os cenários de estilo (inseridos direto no banco).
  for (const id of ['ep-1', 'ep-2', 'ep-3', 'ep-4']) {
    const yt = id.replace('-', '').padEnd(11, '0');
    const video = { id, youtubeId: yt, titulo: `Vídeo ${id}`, canalId: 'canal-fixture', canalNome: 'Canal fixture', duracaoSegundos: 120,
      url: `https://youtu.be/${yt}`, miniaturaUrl: null, publicadoEm: null, estado: 'pronto',
      criadoEm: '2026-12-01T00:00:00.000Z', atualizadoEm: '2026-12-01T00:00:00.000Z' };
    repo.inserirSincrono(video);
    transcricoes.salvarSincrono({ videoId: id, idioma: 'pt', origem: 'manual', estado: 'pronta', atualizadoEm: new Date().toISOString(),
      segmentos: [{ inicioMs: 0, fimMs: 5000, texto: `Fonte do vídeo ${id}. Segunda frase da fonte. Terceira frase.` }] });
    registrar(video, 'nenhum', null, null);
  }

  // Vídeos que JÁ estão na Biblioteca antes das importações simuladas.
  for (const [id, yt] of [['existente-pl', 'plitem00001'], ['existente-lt', 'ltitem00001']]) {
    const video = { id, youtubeId: yt, titulo: `Vídeo ${yt}`, canalId: 'canal-fixture', canalNome: 'Canal fixture', duracaoSegundos: 120,
      url: `https://youtu.be/${yt}`, miniaturaUrl: null, publicadoEm: null, estado: 'pronto',
      criadoEm: '2026-12-01T00:00:00.000Z', atualizadoEm: '2026-12-01T00:00:00.000Z' };
    repo.inserirSincrono(video);
    registrar(video, 'nenhum', null, null);
  }

  TOTAL = dados.length;
  COM = dados.filter(d => d.temResumo).map(d => d.id).sort();
  SEM = dados.filter(d => !d.temResumo).map(d => d.id).sort();
}

const porId = id => dados.find(d => d.id === id);
/** Ids do filtro "Situação do resumo" (ids do catálogo do motor), com recorte opcional de canal. */
const IDS_DA_SITUACAO = { Pronto: 'pronto', Gerando: 'gerando', Falhou: 'falhou', 'Sem resumo': 'sem-resumo' };
const comSituacoes = (ids, canalId) => dados
  .filter(d => (!ids.length || ids.includes(IDS_DA_SITUACAO[d.situacao])) && (!canalId || d.canalId === canalId)).map(d => d.id);
// Preenchidos por `semear()` (o conjunto muda depois das importações simuladas).
let TOTAL = 0, COM = [], SEM = [];

/** Ordem esperada de TODOS os vídeos, calculada aqui a partir dos mesmos dados. */
function ordemEsperada(campo, direcao) {
  const chave = d => {
    switch (campo) {
      case 'criado_em': return d.criadoEm;
      case 'titulo': return d.titulo;
      case 'canal': return d.canalNome ?? '';
      case 'duracao': return d.duracaoSegundos ?? -1;
      case 'estado': return d.estado;
      case 'resumo': return d.textoVisivel;
      case 'resumo_em': return d.resumoEm; // instante do resumo exibido (ISO) ou null
      default: return d.situacao;
    }
  };
  const sinal = direcao === 'asc' ? 1 : -1;
  return [...dados].sort((a, b) => {
    const ka = chave(a), kb = chave(b);
    if (campo === 'resumo' || campo === 'resumo_em') {
      // Célula vazia vai para o fim nas duas direções.
      const va = ka === null ? 1 : 0, vb = kb === null ? 1 : 0;
      if (va !== vb) return va - vb;
    }
    const c = campo === 'resumo_em' ? Date.parse(ka) - Date.parse(kb)
      : typeof ka === 'number' && typeof kb === 'number' ? ka - kb : compararTexto(String(ka ?? ''), String(kb ?? ''));
    if (c) return c * sinal;
    if (a.criadoEm !== b.criadoEm) return a.criadoEm > b.criadoEm ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  }).map(d => d.id);
}

/** Texto que a célula mostra para um vídeo, por coluna. */
function textoEsperadoNaTela(campo, d) {
  switch (campo) {
    case 'titulo': return d.titulo;
    case 'canal': return d.canalNome ?? '—';
    case 'duracao': return duracaoFormatada(d.duracaoSegundos);
    case 'criado_em': return new Date(d.criadoEm).toLocaleDateString('pt-BR');
    case 'estado': return ROTULOS_ESTADO[d.estado];
    case 'resumo': return d.textoVisivel ?? '—'; // célula vazia mostra um traço
    default: return d.situacao;
  }
}
const COLUNA_NA_TELA = { criado_em: 'adicionado', resumo_estado: 'resumo-estado', resumo_em: 'resumo-em' };

/* ------------------------------------------- leitura de PNG (sem dependência) */

/** Decodifica um PNG 8 bits não entrelaçado (RGB ou RGBA) — para conferir o indicador pintado. */
function decodificarPng(buffer) {
  let pos = 8, largura = 0, altura = 0, tipoCor = 0;
  const idat = [];
  while (pos < buffer.length) {
    const tamanho = buffer.readUInt32BE(pos);
    const tipo = buffer.toString('latin1', pos + 4, pos + 8);
    const dados = buffer.subarray(pos + 8, pos + 8 + tamanho);
    if (tipo === 'IHDR') { largura = dados.readUInt32BE(0); altura = dados.readUInt32BE(4); tipoCor = dados[9]; }
    else if (tipo === 'IDAT') idat.push(dados);
    pos += 12 + tamanho;
  }
  const bpp = tipoCor === 6 ? 4 : tipoCor === 2 ? 3 : null;
  assert.ok(bpp, `tipo de cor PNG não suportado: ${tipoCor}`);
  const bruto = inflateSync(Buffer.concat(idat));
  const passo = largura * bpp;
  const saida = Buffer.alloc(passo * altura);
  for (let y = 0; y < altura; y++) {
    const filtro = bruto[y * (passo + 1)];
    const linha = bruto.subarray(y * (passo + 1) + 1, (y + 1) * (passo + 1));
    for (let x = 0; x < passo; x++) {
      const a = x >= bpp ? saida[y * passo + x - bpp] : 0;
      const b = y > 0 ? saida[(y - 1) * passo + x] : 0;
      const c = x >= bpp && y > 0 ? saida[(y - 1) * passo + x - bpp] : 0;
      let v = linha[x];
      if (filtro === 1) v += a;
      else if (filtro === 2) v += b;
      else if (filtro === 3) v += (a + b) >> 1;
      else if (filtro === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      saida[y * passo + x] = v & 255;
    }
  }
  return { largura, altura, bpp, dados: saida };
}

/* ------------------------------------------------------------------ teste */

let browser, page;
const falhas = [], erros = [];
let total = 0;
const teste = async (nome, fn) => {
  total++;
  try { await fn(); console.log(`PASS ${nome}`); }
  catch (e) { falhas.push(nome); console.error(`FAIL ${nome}: ${e.stack}`); await page.screenshot({ path: join(evidencia, `revisao-falha-${total}.png`) }).catch(() => {}); }
  finally {
    // Uma falha não pode contaminar o próximo cenário.
    await page.unrouteAll().catch(() => {});
    await page.setViewportSize({ width: 1440, height: 1000 }).catch(() => {});
    if (await page.locator('#painel-leitura').isVisible().catch(() => false)) await page.locator('#fechar-painel').click().catch(() => {});
    if (await page.locator('#dialogo-adicionar').isVisible().catch(() => false)) await page.locator('#cancelar-adicionar').click().catch(() => {});
    if (await page.locator('#dialogo-resumos[open]').count()) await page.locator('#resumos-fechar').click().catch(() => {});
    if (await page.locator('#menu-estilo-biblioteca').isVisible().catch(() => false)) await page.keyboard.press('Escape').catch(() => {});
    modo.status = 200;
  }
};

try {
  await new Promise(ok => mock.listen(0, '127.0.0.1', ok));
  const endpoint = `http://127.0.0.1:${mock.address().port}`;
  await subir();
  semear();

  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => erros.push(e.message));

  // Corpos dos pedidos da interface: o estilo precisa viajar EXPLÍCITO.
  const corpos = { estimar: [], gerar: [], trabalhos: [], lote: [] };
  page.on('request', r => {
    if (r.method() !== 'POST' || !r.postData()) return;
    const caminho = new URL(r.url()).pathname;
    const corpo = JSON.parse(r.postData());
    if (caminho === '/api/resumos/estimar') corpos.estimar.push(corpo);
    if (caminho === '/api/resumos/gerar') corpos.gerar.push(corpo);
    if (caminho === '/api/trabalhos') corpos.trabalhos.push(corpo);
    if (caminho === '/api/ingestao/lote') corpos.lote.push(corpo);
  });

  /* ---------------------------------------------------------- utilidades */

  const esperarTotal = n => page.waitForFunction(t => {
    const v = document.querySelector('#biblioteca-viewport');
    return v?.dataset.total === String(t) && v.getAttribute('aria-busy') === 'false';
  }, n);
  /** Biblioteca em estado limpo: `goto` só mudaria o hash; o recarregamento é explícito. */
  const irParaBiblioteca = async () => {
    await page.goto(base + '/#biblioteca');
    await page.reload();
    await page.waitForFunction(() => {
      const v = document.querySelector('#biblioteca-viewport');
      return v?.getAttribute('aria-busy') === 'false' && document.querySelector('#corpo-biblioteca tr[data-id]');
    });
    await page.locator('#filtro-canal option[value="canal-0"]').waitFor({ state: 'attached' });
  };
  /** Rola até o fim: a grade carrega a página seguinte e a última linha é a última do conjunto. */
  const irAoFim = async (ultimoId, totalDoFiltro = TOTAL) => {
    await page.evaluate(() => { const v = document.querySelector('#biblioteca-viewport'); v.scrollTop = v.scrollHeight; });
    await page.waitForFunction(t => document.querySelector('#biblioteca-viewport').dataset.carregados === String(t), totalDoFiltro);
    await page.waitForFunction(id => [...document.querySelectorAll('#corpo-biblioteca tr[data-id]')].at(-1)?.dataset.id === id, ultimoId);
  };
  const textoDaColuna = (id, campo) => page.evaluate(([id, coluna]) => {
    const tr = document.querySelector(`#corpo-biblioteca tr[data-id="${id}"]`);
    const alvo = coluna === 'titulo' ? tr?.querySelector('.titulo-video')
      : coluna === 'resumo' ? (tr?.querySelector('.celula-resumo .resumo-linha') ?? tr?.querySelector('td[data-coluna="resumo"]'))
        : tr?.querySelector(`td[data-coluna="${coluna}"]`);
    return alvo?.textContent.replace(/\s+/g, ' ').trim() ?? null;
  }, [id, COLUNA_NA_TELA[campo] ?? campo]);
  /** "Resumo em" na tela: data e hora do resumo exibido, no fuso de quem está na tela (régua própria, via Intl). */
  const dataHoraNaTela = iso => page.evaluate(iso => new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(iso)).replace(',', ' ').replace(/\s+/g, ' ').trim(), iso);
  const confirmarHabilitado = async () => {
    await page.locator('#dialogo-resumos[open]').waitFor();
    await page.waitForFunction(() => !document.querySelector('#resumos-confirmar').disabled);
  };
  const esperarSeletorEstilos = () => page.waitForFunction(() => {
    const s = document.querySelector('#ia-estilo-padrao');
    return s && !s.disabled && s.options.length === 9;
  });
  const esperarEstilosAdicionar = () => page.waitForFunction(() => {
    const s = document.querySelector('#adicionar-estilo');
    return s && !s.disabled && s.options.length === 9;
  });
  const selecionar = async (...ids) => {
    for (const id of ids) await page.locator(`#corpo-biblioteca tr[data-id="${id}"] input[type="checkbox"]`).check();
  };
  const abrirPainel = async id => {
    await page.locator(`tr[data-id="${id}"] .abrir-painel`).click();
    await page.locator('#painel-resumo-abas [role="tab"]').first().waitFor();
    await page.waitForFunction(() => document.querySelector('#painel-resumo').textContent.trim().length > 0);
  };
  /**
   * Abre "Adicionar link" e confere o estado inicial. `check()` numa caixa já
   * marcada não espera visibilidade: sem esta espera, a reabertura poderia
   * ser tomada pelo estado do envio anterior.
   */
  const abrirAdicionar = async () => {
    await page.locator('#abrir-adicionar-link').click();
    await page.locator('#dialogo-adicionar').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#adicionar-resumir').isChecked(), false, 'o diálogo abre com a geração desmarcada');
    assert.equal(await page.locator('#adicionar-estilo option').count(), 0, 'o seletor de estilo abre vazio');
  };
  const salvarPadrao = async id => {
    await page.locator('[data-aba="configuracoes"]').click();
    await esperarSeletorEstilos();
    if (await page.locator('#ia-estilo-padrao').inputValue() === id) return; // já é o padrão salvo
    await page.locator('#ia-estilo-padrao').selectOption(id);
    await page.waitForFunction(() => document.querySelector('#ia-resultado').textContent.includes('Estilo padrão salvo'));
    assert.equal((await req('/api/configuracoes')).estiloPadraoResumo, id);
  };
  const gerarEConfirmar = async () => {
    await page.locator('#resumos-confirmar').click();
    await page.locator('#dialogo-resumos').waitFor({ state: 'hidden' });
  };

  /* ------------------------------------------------------------- cenários */

  await teste('Situação do resumo: Todos mais as situações da coluna — pendente e falha contam; combina com outro filtro; vale para o conjunto inteiro', async () => {
    await irParaBiblioteca();
    assert.equal(await page.locator('#limpar-filtros').isHidden(), true, 'sem filtro, não há o que limpar');
    await page.locator('#abrir-filtros').click();
    await page.locator('#filtro-situacoes-opcoes input[value="pronto"]').waitFor({ state: 'attached' });
    assert.equal(await page.locator('#filtro-resumo').count(), 0, 'o filtro "Resumo" foi substituído');
    assert.deepEqual(await page.locator('#filtro-situacoes-opcoes label').allInnerTexts(), ['Todos', 'Pronto', 'Gerando', 'Falhou', 'Sem resumo']);
    assert.equal(await page.locator('#filtro-situacoes-todos').isChecked(), true, 'sem situação marcada, "Todos" está marcado');
    /** Marca/desmarca uma situação e espera a lista recarregada com o conjunto resultante. */
    const marcar = async (id, marcado = true) => {
      const resposta = page.waitForResponse(r => r.url().includes('/api/biblioteca?') && r.status() === 200);
      await page.locator(`#filtro-situacoes-opcoes input[value="${id}"]`).setChecked(marcado);
      await resposta;
      const ativas = await page.evaluate(() => [...document.querySelectorAll('#filtro-situacoes-opcoes input:checked:not([data-todos])')].map(c => c.value));
      await esperarTotal(comSituacoes(ativas).length);
    };
    const selos = () => page.evaluate(() => [...document.querySelectorAll('#corpo-biblioteca tr[data-id] td[data-coluna="resumo-estado"]')].map(td => td.textContent.trim()));

    // Gerando: a geração pendente/em andamento é uma situação, não "sem resumo".
    await marcar('gerando');
    assert.equal(await page.locator('#filtro-situacoes-todos').isChecked(), false);
    assert.deepEqual([...await listarTudo({ situacoes: 'gerando' }, comSituacoes(['gerando']).length)].sort(), comSituacoes(['gerando']).sort());
    assert.ok((await selos()).every(t => t === 'Gerando'));
    // Gerando + Falhou: a falha também é uma situação.
    await marcar('falhou');
    assert.deepEqual([...await listarTudo({ situacoes: 'gerando,falhou' }, comSituacoes(['gerando', 'falhou']).length)].sort(), comSituacoes(['gerando', 'falhou']).sort());

    // Sem resumo: só quem nunca teve resumo. As três juntas são tudo o que não tem resumo pronto.
    await marcar('sem-resumo');
    assert.equal(comSituacoes(['gerando', 'falhou', 'sem-resumo']).length, SEM.length);
    assert.ok(SEM.length > 500, 'o conjunto filtrado tem mais de uma página');
    const sem = await listarTudo({ situacoes: 'gerando,falhou,sem-resumo' }, SEM.length);
    assert.deepEqual([...sem].sort(), SEM);
    for (const categoria of ['pendente', 'falha', 'nenhum']) {
      for (const d of dados.filter(v => v.categoria === categoria)) assert.ok(sem.includes(d.id), `${categoria} ${d.id} entra`);
    }
    for (const id of COM) assert.ok(!sem.includes(id), `${id} tem resumo pronto`);
    const situacoes = await selos();
    assert.ok(situacoes.length > 0 && situacoes.every(t => t !== 'Pronto'), 'nenhuma linha com resumo pronto');
    const situacoesDoConjunto = new Set(sem.map(id => porId(id).situacao));
    assert.deepEqual([...situacoesDoConjunto].sort(), ['Falhou', 'Gerando', 'Sem resumo']);
    // Mais de uma página: rolar até o fim carrega o conjunto inteiro, sem repetir.
    await irAoFim(sem.at(-1), SEM.length);
    assert.equal(new Set(sem).size, SEM.length);

    // Combinado com outro filtro.
    const esperado = comSituacoes(['gerando', 'falhou', 'sem-resumo'], 'canal-0');
    await page.locator('#filtro-canal').selectOption('canal-0');
    await esperarTotal(esperado.length);
    assert.deepEqual([...await listarTudo({ situacoes: 'gerando,falhou,sem-resumo', canalId: 'canal-0' }, esperado.length)].sort(), [...esperado].sort());
    await page.locator('#filtro-canal').selectOption('');
    await esperarTotal(SEM.length);

    // Pronto: versões prontas e linhas legadas prontas sem versão.
    for (const id of ['gerando', 'falhou', 'sem-resumo']) await marcar(id, false);
    await marcar('pronto');
    assert.equal(COM.length, comSituacoes(['pronto']).length);
    assert.deepEqual([...await listarTudo({ situacoes: 'pronto' }, COM.length)].sort(), COM);
    assert.ok(COM.some(id => porId(id).categoria === 'legado'), 'resumo pronto só na tabela legada também conta');
    const prontos = await selos();
    assert.ok(prontos.length > 0 && prontos.every(t => t === 'Pronto'));
    assert.deepEqual(await page.locator('#chips-filtros .chip-texto').allInnerTexts(), ['Situação do resumo: Pronto']);

    // Todos: marcar "Todos" limpa as situações.
    const resposta = page.waitForResponse(r => r.url().includes('/api/biblioteca?') && r.status() === 200);
    await page.locator('#filtro-situacoes-todos').check();
    await resposta;
    await esperarTotal(TOTAL);
    assert.equal(await page.locator('#filtro-situacoes-todos').isChecked(), true);
    assert.equal(await page.locator('#filtro-situacoes-opcoes input:checked:not([data-todos])').count(), 0);
    assert.equal(await page.locator('#chips-filtros .chip-texto').count(), 0);
    await page.screenshot({ path: join(evidencia, 'revisao-01-filtro-situacao-resumo.png') });
  });

  await teste('Limpar filtros: ao lado de Filtros com o painel fechado; limpa recorte da barra lateral e busca; preserva a seleção', async () => {
    await irParaBiblioteca();
    assert.equal(await page.locator('#painel-filtros').isHidden(), true);
    assert.equal(await page.locator('#limpar-filtros').isHidden(), true);

    // Recorte pela barra lateral, com o painel de filtros fechado.
    const doCanal = dados.filter(d => d.canalId === 'canal-fixture').map(d => d.id);
    await page.locator('#arvore-grupos .no-arvore[data-grupo="canais"][data-valor="canal-fixture"]').click();
    await esperarTotal(doCanal.length);
    assert.equal(await page.locator('#painel-filtros').isHidden(), true, 'o painel continua fechado');
    assert.equal(await page.locator('#limpar-filtros').isVisible(), true);
    const caixas = await page.evaluate(() => {
      const a = document.querySelector('#abrir-filtros').getBoundingClientRect();
      const b = document.querySelector('#limpar-filtros').getBoundingClientRect();
      return { direitaFiltros: a.right, topoFiltros: a.top, esquerdaLimpar: b.left, topoLimpar: b.top };
    });
    assert.ok(caixas.esquerdaLimpar >= caixas.direitaFiltros - 1 && Math.abs(caixas.topoLimpar - caixas.topoFiltros) < 12,
      `Limpar filtros ao lado de Filtros: ${JSON.stringify(caixas)}`);
    assert.equal(await page.locator('#arvore-grupos .no-arvore.ativo').count(), 1, 'nó da barra lateral marcado');
    await page.screenshot({ path: join(evidencia, 'revisao-02-limpar-filtros-painel-fechado.png') });

    // A seleção de vídeos é preservada.
    await selecionar('ep-2');
    // `textContent`, não `innerText`: a barra compacta por medição e, com os
    // botões "Copiar" e "Exportar" (SPEC 2026-12-22), pode chegar ao nível 4,
    // que esconde "· N resultados" — o valor continua no texto do contador.
    assert.match(await page.locator('#contador-selecao').textContent(), /^1 selecionados/);
    await page.locator('#limpar-filtros').click();
    await esperarTotal(TOTAL);
    assert.equal(await page.locator('#filtro-canal').inputValue(), '');
    assert.equal(await page.locator('#arvore-grupos .no-arvore.ativo').count(), 0, 'a barra lateral perde a marcação');
    assert.match(await page.locator('#contador-selecao').textContent(), new RegExp(`^1 selecionados · ${TOTAL} resultados`));
    assert.equal(await page.locator('#corpo-biblioteca tr[data-id="ep-2"]').evaluate(tr => tr.classList.contains('selecionada')), true);
    assert.equal(await page.locator('#limpar-filtros').isHidden(), true, 'sem filtro, o botão some');
    await page.locator('#limpar-selecao').click();
    assert.match(await page.locator('#contador-selecao').textContent(), /^0 selecionados/);

    // Busca preenchida também conta como filtro ativo.
    await page.locator('#busca').fill('Vídeo 010');
    await page.waitForFunction(() => !document.querySelector('#limpar-filtros').hidden);
    await esperarTotal(1);
    await page.locator('#limpar-filtros').click();
    await page.waitForFunction(t => document.querySelector('#busca').value === '' && document.querySelector('#biblioteca-viewport').dataset.total === String(t), TOTAL);

    // Recorte por data da barra lateral.
    await page.locator('.grupo-arvore[data-grupo="datas"] .grupo-cabecalho').click();
    await page.locator('#arvore-grupos .no-arvore[data-grupo="datas"][data-valor="2026-12"]').click();
    await page.waitForFunction(() => !document.querySelector('#limpar-filtros').hidden);
    const deDezembro = dados.filter(d => d.criadoEm.startsWith('2026-12')).length;
    await esperarTotal(deDezembro);
    assert.equal(await page.locator('#painel-filtros').isHidden(), true);
    await page.locator('#limpar-filtros').click();
    await esperarTotal(TOTAL);
    assert.equal(await page.locator('#arvore-grupos .no-arvore.ativo').count(), 0);

    // Filtro do painel, fechado em seguida.
    await page.locator('#abrir-filtros').click();
    await page.locator('#filtro-situacoes-opcoes input[value="pronto"]').waitFor({ state: 'attached' });
    await page.locator('#filtro-situacoes-opcoes input[value="pronto"]').setChecked(true);
    await esperarTotal(COM.length);
    await page.locator('#abrir-filtros').click();
    assert.equal(await page.locator('#painel-filtros').isHidden(), true);
    assert.equal(await page.locator('#limpar-filtros').isVisible(), true);
    await page.locator('#limpar-filtros').click();
    await esperarTotal(TOTAL);
    assert.equal(await page.locator('#filtro-situacoes-opcoes input:checked:not([data-todos])').count(), 0);
    assert.equal(await page.locator('#filtro-situacoes-todos').isChecked(), true, '"Todos" volta com Limpar filtros');
  });

  await teste('Coluna de seleção só seleciona: clicar no cabeçalho não ordena', async () => {
    await irParaBiblioteca();
    const cabecalhos = () => page.evaluate(() => [...document.querySelectorAll('th[data-ordenacao]')].map(th => [th.dataset.ordenacao, th.getAttribute('aria-sort')]));
    const antes = await cabecalhos();
    assert.equal(antes.filter(([, s]) => s !== 'none').length, 1, 'só uma coluna ordenada');
    await page.locator('th.col-selecao').click({ position: { x: 40, y: 32 } });
    await page.waitForTimeout(300);
    assert.deepEqual(await cabecalhos(), antes, 'clicar no cabeçalho de seleção não muda a ordenação');
    assert.match(await page.locator('#contador-selecao').textContent(), new RegExp(`^0 selecionados · ${TOTAL} resultados`));
    // A caixa do cabeçalho tem o mesmo escopo do botão "Selecionar todos os
    // resultados" (F7): os IDs vêm do servidor, então o estado muda de forma
    // assíncrona — não dá para usar `check()`, que confere o estado no clique.
    await page.locator('#selecao-visivel').click();
    await page.waitForFunction(() => {
      const c = document.querySelector('#selecao-visivel');
      return c.checked && !c.indeterminate;
    });
    assert.match(await page.locator('#contador-selecao').textContent(), new RegExp(`^${TOTAL} selecionados · ${TOTAL} resultados`));
    const marcadas = await page.evaluate(() => ({
      selecionadas: document.querySelectorAll('#corpo-biblioteca tr[data-id].selecionada').length,
      desenhadas: document.querySelectorAll('#corpo-biblioteca tr[data-id]').length,
    }));
    assert.ok(marcadas.selecionadas > 1, `linhas visíveis marcadas: ${marcadas.selecionadas}`);
    assert.equal(marcadas.selecionadas, marcadas.desenhadas, 'todas as linhas desenhadas ficam marcadas');
    await page.locator('#limpar-selecao').click();
    await page.waitForFunction(() => document.querySelector('#contador-selecao').textContent.startsWith('0 selecionados'));
  });

  await teste('Ordenação: todos os cabeçalhos, nas duas direções, sobre o conjunto inteiro (mais de uma página); indicador visível; vazias no fim', async () => {
    await irParaBiblioteca();
    const CAMPOS = [
      ['titulo', 'Vídeo'], ['canal', 'Canal'], ['duracao', 'Duração'], ['criado_em', 'Adicionado'],
      ['estado', 'Estado'], ['resumo', 'Conteúdo do resumo'], ['resumo_em', 'Resumo em'], ['resumo_estado', 'Situação do resumo'],
    ];
    assert.deepEqual((await page.locator('th[data-ordenacao] button').allTextContents()).map(t => t.trim()), CAMPOS.map(([, rotulo]) => rotulo));
    assert.equal(await page.locator('th.col-selecao[data-ordenacao]').count(), 0, 'a coluna de seleção não ordena');

    const conferirIndicador = async (campo, direcao) => {
      const th = page.locator(`th[data-ordenacao="${campo}"]`);
      assert.equal(await th.getAttribute('aria-sort'), direcao === 'asc' ? 'ascending' : 'descending');
      assert.equal(await th.getAttribute('data-ordenacao-direcao'), direcao);
      assert.equal(await page.locator('th.ordenado').count(), 1);
      const estilo = await th.locator('.seta-ordenacao').evaluate(el => {
        const cs = getComputedStyle(el), r = el.getBoundingClientRect();
        return { opacidade: cs.opacity, largura: r.width, altura: r.height, texto: el.textContent, cor: cs.borderBottomColor };
      });
      assert.equal(estilo.opacidade, '1');
      assert.equal(estilo.texto, '', 'sem glifo: o indicador é desenhado por CSS');
      assert.ok(estilo.largura >= 6 && estilo.altura >= 5, `caixa do indicador: ${estilo.largura}x${estilo.altura}`);
      // Pintura de verdade: captura do indicador e contagem dos pixels azuis por linha.
      const png = decodificarPng(await th.locator('.seta-ordenacao').screenshot());
      const porLinha = new Array(png.altura).fill(0);
      let azuis = 0;
      for (let y = 0; y < png.altura; y++) for (let x = 0; x < png.largura; x++) {
        const i = (y * png.largura + x) * png.bpp;
        const r = png.dados[i], b = png.dados[i + 2];
        if (b > 150 && b - r > 40) { porLinha[y]++; azuis++; }
      }
      assert.ok(azuis >= 10, `pixels do indicador: ${azuis} (${png.largura}x${png.altura})`);
      // A base do triângulo é a linha mais larga: embaixo quando cresce, em cima quando decresce.
      // (A caixa girada pode ter uma fila vazia na borda; o que importa é onde a tinta começa e termina.)
      const pintadas = porLinha.map((n, y) => [y, n]).filter(([, n]) => n > 0);
      assert.ok(pintadas.length >= 3, `linhas pintadas: ${JSON.stringify(porLinha)}`);
      const [, nTopo] = pintadas[0], [, nBase] = pintadas.at(-1);
      if (direcao === 'asc') assert.ok(nBase > nTopo, `crescente aponta para cima: ${JSON.stringify(porLinha)}`);
      else assert.ok(nTopo > nBase, `decrescente aponta para baixo: ${JSON.stringify(porLinha)}`);
    };

    for (const [campo, rotulo] of CAMPOS) {
      for (const direcao of ['asc', 'desc']) {
        const th = page.locator(`th[data-ordenacao="${campo}"]`);
        const alvo = direcao === 'asc' ? 'ascending' : 'descending';
        for (let i = 0; i < 3 && await th.getAttribute('aria-sort') !== alvo; i++) {
          await th.locator('button').click();
          await page.waitForFunction(() => document.querySelector('#biblioteca-viewport').getAttribute('aria-busy') === 'false');
        }
        await conferirIndicador(campo, direcao);
        const esperado = ordemEsperada(campo, direcao);
        // O motor ordena o conjunto inteiro antes de paginar.
        assert.deepEqual(await listarTudo({ ordenacao: campo, ordenacaoDirecao: direcao }, TOTAL), esperado, `${rotulo} ${direcao}: ordem da API`);
        // A grade mostra o primeiro e o último do conjunto (o último só depois de carregar a 2ª página).
        await page.waitForFunction(id => document.querySelector('#corpo-biblioteca tr[data-id]')?.dataset.id === id, esperado[0]);
        // O texto da célula é o valor pelo qual a coluna ordena.
        const primeiro = porId(esperado[0]), ultimo = porId(esperado.at(-1));
        if (campo === 'resumo') {
          await page.waitForFunction(id => (document.querySelector(`#corpo-biblioteca tr[data-id="${id}"] .celula-resumo .resumo-linha`)?.textContent ?? '').trim().length > 0, esperado[0]);
        }
        const naTela = campo === 'resumo_em'
          ? d => (d.resumoEm ? dataHoraNaTela(d.resumoEm) : Promise.resolve('—'))
          : d => Promise.resolve(textoEsperadoNaTela(campo, d));
        assert.equal(await textoDaColuna(esperado[0], campo), await naTela(primeiro), `${rotulo} ${direcao}: primeira célula`);
        await irAoFim(esperado.at(-1));
        assert.equal(await textoDaColuna(esperado.at(-1), campo), await naTela(ultimo), `${rotulo} ${direcao}: última célula`);
        if (campo === 'resumo') {
          assert.equal(primeiro.textoVisivel !== null, true);
          assert.equal(ultimo.textoVisivel, null, 'célula vazia no fim');
          assert.equal(await textoDaColuna(esperado.at(-1), 'resumo'), '—');
          await page.screenshot({ path: join(evidencia, `revisao-03-ordenacao-conteudo-${direcao}.png`) });
        }
        console.log(`  · ${rotulo} ${direcao}: primeiro ${esperado[0]}, último ${esperado.at(-1)}`);
      }
    }
    // Conteúdo do resumo: as duas direções terminam nas mesmas células vazias.
    const asc = ordemEsperada('resumo', 'asc'), desc = ordemEsperada('resumo', 'desc');
    assert.deepEqual(asc.slice(COM.length), desc.slice(COM.length), 'vazias no fim nas duas direções');
    assert.deepEqual([...asc.slice(0, COM.length)].sort(), COM);
    // Resumo em: as duas direções terminam nos mesmos vídeos sem resumo.
    const ascEm = ordemEsperada('resumo_em', 'asc'), descEm = ordemEsperada('resumo_em', 'desc');
    assert.deepEqual(ascEm.slice(COM.length), descEm.slice(COM.length), 'sem resumo no fim nas duas direções');
    assert.deepEqual([...ascEm.slice(0, COM.length)].sort(), COM);

    // Volta à ordem padrão (Adicionado, decrescente).
    const adicionado = page.locator('th[data-ordenacao="criado_em"]');
    for (let i = 0; i < 3 && await adicionado.getAttribute('aria-sort') !== 'descending'; i++) {
      await adicionado.locator('button').click();
      await page.waitForFunction(() => document.querySelector('#biblioteca-viewport').getAttribute('aria-busy') === 'false');
    }
    await esperarTotal(TOTAL);
  });

  await teste('Importações: Abrir na Biblioteca em vídeo individual, item de playlist e item de lote — com filtro que esconderia o vídeo, e sem resumo', async () => {
    const individual = await req('/api/trabalhos', { tipo: 'importar-video', escopo: { url: 'https://youtu.be/impvideo001', chaveRequisicao: randomUUID() } });
    const playlist = await req('/api/trabalhos', { tipo: 'importar-playlist', escopo: { url: 'https://www.youtube.com/playlist?list=PLrevisao01', chaveRequisicao: randomUUID() } });
    const lote = await req('/api/ingestao/lote', { texto: 'https://youtu.be/ltitem00001\nhttps://youtu.be/ltitem00002', chaveRequisicao: randomUUID() });
    const fimIndividual = await terminal(individual.id);
    await terminal(playlist.id);
    await terminal(lote.id);
    const videoIndividual = fimIndividual.videoIdBiblioteca;
    assert.ok(videoIndividual, 'o vídeo individual está na Biblioteca');
    assert.equal((await req(`/api/biblioteca/${videoIndividual}`)).temResumo, false, 'sem resumo');

    // Filtro anterior que esconderia os vídeos: situação "Pronto" + uma busca que não os encontra.
    await irParaBiblioteca();
    await page.locator('#abrir-filtros').click();
    await page.locator('#filtro-situacoes-opcoes input[value="pronto"]').waitFor({ state: 'attached' });
    await page.locator('#filtro-situacoes-opcoes input[value="pronto"]').setChecked(true);
    await esperarTotal(COM.length);
    await page.locator('#abrir-filtros').click();
    const daBusca = comSituacoes(['pronto']).filter(id => porId(id).titulo.includes('Vídeo 01'));
    await page.locator('#busca').fill('Vídeo 01');
    await esperarTotal(daBusca.length);
    const totalFiltrado = String(daBusca.length);
    assert.equal(await page.locator(`#corpo-biblioteca tr[data-id="${videoIndividual}"]`).count(), 0, 'o vídeo está fora da lista filtrada');

    await page.locator('[data-aba="importacoes"]').click();
    const linhaIndividual = page.locator(`tr.trabalho[data-id="${individual.id}"]`);
    await linhaIndividual.waitFor();
    // A ação só aparece onde há vídeo na Biblioteca: o pai da playlist e o do lote não são vídeos.
    assert.equal(await linhaIndividual.locator('[data-acao="biblioteca"]').count(), 1);
    assert.equal(await page.locator(`tr.trabalho[data-id="${playlist.id}"] [data-acao="biblioteca"]`).count(), 0);
    assert.equal(await page.locator(`tr.trabalho[data-id="${lote.id}"] [data-acao="biblioteca"]`).count(), 0);
    await page.screenshot({ path: join(evidencia, 'revisao-04-importacoes-acao.png') });

    const abrirEConferir = async (botao, titulo, videoId, captura) => {
      await botao.click();
      await page.locator('#painel-leitura').waitFor({ state: 'visible' });
      await page.waitForFunction(t => document.querySelector('#painel-titulo').textContent.trim() === t, titulo);
      assert.equal(await page.evaluate(() => document.body.dataset.telaAtual), 'biblioteca');
      // Filtros e busca anteriores continuam como estavam; a lista segue filtrada.
      assert.equal(await page.locator('#filtro-situacoes-opcoes input[value="pronto"]').isChecked(), true);
      assert.equal(await page.locator('#filtro-situacoes-todos').isChecked(), false);
      assert.equal(await page.locator('#busca').inputValue(), 'Vídeo 01');
      assert.equal(await page.locator('#biblioteca-viewport').getAttribute('data-total'), totalFiltrado);
      assert.equal(await page.locator(`#corpo-biblioteca tr[data-id="${videoId}"]`).count(), 0, 'o vídeo continua fora da lista');
      if (captura) await page.screenshot({ path: join(evidencia, captura) });
      await page.locator('#fechar-painel').click();
      await page.locator('#painel-leitura').waitFor({ state: 'hidden' });
      await page.locator('[data-aba="importacoes"]').click();
    };
    await abrirEConferir(linhaIndividual.locator('[data-acao="biblioteca"]'), 'Vídeo impvideo001', videoIndividual, 'revisao-05-painel-aberto-pelo-id.png');

    // Item de playlist: o que já estava na Biblioteca e o recém-importado têm a ação; o que falhou não.
    const conferirItens = async (pai, videoIdExistente) => {
      await page.locator(`tr.trabalho[data-id="${pai}"] [data-acao="itens"]`).click();
      const lista = page.locator(`#itens-trabalho-${pai} .item-filho`);
      await lista.first().waitFor();
      const itens = await req(`/api/trabalhos/${pai}/itens?limite=100`);
      const esperado = itens.itens.filter(i => i.videoIdBiblioteca).map(i => i.id).sort();
      const naTela = await lista.evaluateAll(nos => nos.map(no => no.dataset.id));
      assert.deepEqual([...naTela].sort(), itens.itens.map(i => i.id).sort(), 'todos os itens desenhados');
      assert.deepEqual(await lista.locator('[data-acao="biblioteca"]').evaluateAll(botoes => botoes.map(b => b.closest('.item-filho').dataset.id).sort()), esperado);
      const falhou = itens.itens.find(i => i.estado === 'falhou');
      if (falhou) assert.equal(await lista.locator(`[data-id="${falhou.id}"] [data-acao="biblioteca"]`).count(), 0, 'item que falhou não tem a ação');
      const existente = itens.itens.find(i => i.videoIdBiblioteca === videoIdExistente);
      assert.ok(existente, 'item já existente na Biblioteca');
      assert.equal(await page.locator(`#itens-trabalho-${pai} [data-id="${existente.id}"] [data-acao="biblioteca"]`).getAttribute('data-video-id'), existente.videoIdBiblioteca);
      return { botao: page.locator(`#itens-trabalho-${pai} .item-filho[data-id="${existente.id}"] [data-acao="biblioteca"]`), videoId: existente.videoIdBiblioteca };
    };
    const itemPlaylist = await conferirItens(playlist.id, 'existente-pl');
    await abrirEConferir(itemPlaylist.botao, 'Vídeo plitem00001', itemPlaylist.videoId);
    const itemLote = await conferirItens(lote.id, 'existente-lt');
    await abrirEConferir(itemLote.botao, 'Vídeo ltitem00001', itemLote.videoId);

    // Depois de remover o vídeo da Biblioteca, o histórico continua e a ação some.
    await req('/api/biblioteca/lote', { acao: 'remover', ids: [videoIndividual], chaveRequisicao: randomUUID() });
    await page.locator('[data-aba="biblioteca"]').click();
    await page.locator('[data-aba="importacoes"]').click();
    // A tabela é recarregada ao abrir a tela (ou no ciclo seguinte da fila, se
    // já havia uma carga em andamento): a linha que já estava desenhada não pode
    // ser lida antes de a lista nova chegar. O motor já responde sem o vídeo;
    // aqui se espera o estado na tela.
    await page.waitForFunction(id => !document.querySelector(`tr.trabalho[data-id="${id}"] [data-acao="biblioteca"]`), individual.id);
    await page.locator(`tr.trabalho[data-id="${individual.id}"]`).waitFor();
    assert.equal(await page.locator(`tr.trabalho[data-id="${individual.id}"] [data-acao="biblioteca"]`).count(), 0);
    await page.locator('[data-aba="biblioteca"]').click();
    await page.locator('#limpar-filtros').click();
  });

  await teste('Estilo padrão: salvar Tópicos, recarregar e reiniciar o motor; clique principal na Biblioteca (lote) e no painel; seta pontual; estilo recebido pelo provedor', async () => {
    await req('/api/resumos/configuracao', { provedor: 'compativel', modelo: 'fixture', baseUrl: endpoint, prompt: COMANDO,
      versaoPrompt: 'v1', contexto: 2048, maxSaida: 512, concorrencia: 1, timeoutSegundos: 30 });
    await page.goto(base + '/#configuracoes');
    await page.reload();
    await esperarSeletorEstilos();
    assert.equal(await page.locator('#ia-estilo-padrao').inputValue(), 'custom');
    await page.locator('#ia-estilo-padrao').selectOption('bullets');
    await page.waitForFunction(() => document.querySelector('#ia-resultado').textContent.includes('Estilo padrão salvo: Tópicos'));
    assert.equal((await req('/api/configuracoes')).estiloPadraoResumo, 'bullets');
    assert.equal((await req('/api/resumos/configuracao')).estiloPadrao, 'bullets');
    await page.reload();
    await esperarSeletorEstilos();
    assert.equal(await page.locator('#ia-estilo-padrao').inputValue(), 'bullets', 'persiste após recarregar');
    await reiniciar();
    await page.goto(base + '/#configuracoes');
    await esperarSeletorEstilos();
    assert.equal(await page.locator('#ia-estilo-padrao').inputValue(), 'bullets', 'persiste após reiniciar o motor');
    assert.equal((await req('/api/configuracoes')).estiloPadraoResumo, 'bullets');

    // Biblioteca, em lote: o clique principal usa a preferência salva.
    await irParaBiblioteca();
    await selecionar('ep-1', 'ep-2');
    let trabalhos = await resumosNaFila();
    modo.texto = 'TOPICOS-GERADO';
    await page.locator('#gerar-resumos-selecao').click();
    await confirmarHabilitado();
    assert.match(await page.locator('#resumos-estilo').innerText(), /Estilo: Tópicos · 2 vídeos/);
    assert.equal(corpos.estimar.at(-1).estilo, 'bullets');
    await gerarEConfirmar();
    await esperarResumos(trabalhos.length + 2);
    assert.deepEqual(pedidos.slice(-2).map(p => p.estilos), [['bullets'], ['bullets']], 'o provedor recebeu Tópicos');

    // A seta continua escolhendo outro estilo só nesta operação.
    modo.texto = 'EXECUTIVO-GERADO';
    await page.locator('#gerar-resumos-estilo').click();
    await page.locator('#menu-estilo-biblioteca [data-estilo="executive"]').click();
    await confirmarHabilitado();
    assert.match(await page.locator('#resumos-estilo').innerText(), /Estilo: Executivo · 2 vídeos/);
    await gerarEConfirmar();
    await esperarResumos(trabalhos.length + 4);
    assert.deepEqual(pedidos.slice(-2).map(p => p.estilos), [['executive'], ['executive']]);
    assert.equal((await req('/api/configuracoes')).estiloPadraoResumo, 'bullets', 'a escolha pontual não muda o padrão');
    await page.locator('#limpar-selecao').click();

    // Painel: clique principal com o padrão; ação da aba com o estilo da aba.
    await abrirPainel('ep-3');
    modo.texto = 'TOPICOS-GERADO';
    await page.locator('#painel-resumir').click();
    await confirmarHabilitado();
    assert.match(await page.locator('#resumos-estilo').innerText(), /Estilo: Tópicos · 1 vídeo/);
    await gerarEConfirmar();
    await esperarResumos(trabalhos.length + 5);
    assert.deepEqual(pedidos.at(-1).estilos, ['bullets']);
    // O painel não troca de aba sozinho: a versão gerada fica na aba do estilo padrão.
    await page.locator('#aba-estilo-bullets').click();
    await page.waitForFunction(() => document.querySelector('#painel-resumo').textContent.includes('TOPICOS-GERADO'));
    await page.locator('#aba-estilo-paragraph').click();
    assert.match(await page.locator('#painel-gerar-estilo').innerText(), /Gerar resumo em Parágrafo/);
    modo.texto = 'PARAGRAFO-GERADO';
    await page.locator('#painel-gerar-estilo').click();
    await confirmarHabilitado();
    assert.match(await page.locator('#resumos-estilo').innerText(), /Estilo: Parágrafo · 1 vídeo/);
    await gerarEConfirmar();
    await esperarResumos(trabalhos.length + 6);
    assert.deepEqual(pedidos.at(-1).estilos, ['paragraph']);
    await page.locator('#fechar-painel').click();
    for (const id of ['ep-1', 'ep-2', 'ep-3']) {
      const versoes = (await req(`/api/resumos/${id}`)).versoes;
      assert.ok(versoes.some(v => v.estilo === 'bullets' && v.estado === 'pronto'), `${id} tem Tópicos`);
    }
  });

  await teste('Estilo padrão: confirmação, histórico e versão fixada permanecem', async () => {
    await irParaBiblioteca();
    // ep-1 tem Tópicos e Executivo; a grade mostra a versão pronta mais recente.
    await page.waitForFunction(() => document.querySelector('tr[data-id="ep-1"] .resumo-linha')?.textContent.includes('EXECUTIVO-GERADO'));
    await abrirPainel('ep-1');
    await page.locator('#painel-historico').click();
    await page.locator('#historico-resumos-conteudo details').first().waitFor();
    const historico = await page.locator('#historico-resumos-conteudo').textContent();
    assert.match(historico, /Tópicos/);
    assert.match(historico, /Executivo/);
    assert.match(historico, /TOPICOS-GERADO/);
    assert.match(historico, /EXECUTIVO-GERADO/);
    await page.locator('#historico-resumos-fechar').click();
    // Fixar Tópicos: a grade passa a mostrar essa versão, também depois de recarregar.
    await page.locator('#aba-estilo-bullets').click();
    await page.locator('#painel-exibir-biblioteca').click();
    await page.waitForFunction(() => document.querySelector('tr[data-id="ep-1"] .resumo-linha')?.textContent.includes('TOPICOS-GERADO'));
    await page.locator('#fechar-painel').click();
    await page.reload();
    await page.waitForFunction(() => document.querySelector('tr[data-id="ep-1"] .resumo-linha')?.textContent.includes('TOPICOS-GERADO'));
    // A confirmação continua mostrando o estilo que será gerado.
    await selecionar('ep-4');
    await page.locator('#gerar-resumos-selecao').click();
    await confirmarHabilitado();
    assert.match(await page.locator('#resumos-estilo').innerText(), /Estilo: Tópicos · 1 vídeo/);
    await page.locator('#resumos-fechar').click();
    await page.locator('#limpar-selecao').click();
  });

  await teste('Adicionar link: o seletor de resumo automático começa no padrão vigente — vídeo, playlist e lote', async () => {
    for (const [id, rotulo] of [['bullets', 'Tópicos'], ['executive', 'Executivo']]) {
      await salvarPadrao(id);
      for (const tipo of ['importar-video', 'importar-playlist']) {
        await irParaBiblioteca();
        await abrirAdicionar();
        await page.locator('#adicionar-tipo').selectOption(tipo);
        assert.equal(await page.locator('#adicionar-estilo-bloco').isHidden(), true, 'o seletor só aparece com a geração marcada');
        await page.locator('#adicionar-resumir').check();
        await esperarEstilosAdicionar();
        assert.equal(await page.locator('#adicionar-estilo').inputValue(), id, `${tipo}: começa no padrão`);
        assert.match(await page.locator('#adicionar-estilo-nota').innerText(), new RegExp(`Padrão atual: ${rotulo}`));
        if (tipo === 'importar-video') await page.screenshot({ path: join(evidencia, `revisao-06-adicionar-link-${id}.png`) });
        await page.locator('#cancelar-adicionar').click();
      }
      // Lote: a lista recolhível usa o mesmo seletor.
      await irParaBiblioteca();
      await abrirAdicionar();
      await page.locator('#painel-lote-biblioteca summary').click();
      await page.locator('#adicionar-resumir').check();
      await esperarEstilosAdicionar();
      assert.equal(await page.locator('#adicionar-estilo').inputValue(), id, 'lote: começa no padrão');
      assert.match(await page.locator('#adicionar-estilo-nota').innerText(), new RegExp(`Padrão atual: ${rotulo}`));
      // A escolha vale só para este envio: o padrão salvo não muda.
      await page.locator('#adicionar-estilo').selectOption('study');
      assert.equal((await req('/api/configuracoes')).estiloPadraoResumo, id);
      await page.locator('#cancelar-adicionar').click();
    }
    await salvarPadrao('bullets');
  });

  await teste('Motor sem estiloPadrao: opções continuam, ação dependente bloqueada, sem gerar em outro estilo', async () => {
    const rota = '**/api/resumos/configuracao';
    await page.route(rota, async r => {
      if (r.request().method() !== 'GET') return r.continue();
      const resposta = await fetch(r.request().url());
      const json = await resposta.json();
      delete json.dados.estiloPadrao; // motor antigo: o campo não existe
      await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(json) });
    });
    await irParaBiblioteca();
    await page.locator('tr[data-id="ep-4"]').waitFor();
    await selecionar('ep-4');
    const chamadas = modo.chamadas, trabalhos = await resumosNaFila(), estimativas = corpos.estimar.length;
    await page.locator('#gerar-resumos-selecao').click();
    // Catálogo lido, preferência não: as opções continuam e nada é gerado.
    await page.locator('#menu-estilo-biblioteca .menu-estilo-aviso').waitFor();
    assert.match(await page.locator('#menu-estilo-biblioteca .menu-estilo-aviso').innerText(), /O motor não informou o estilo padrão\. Reinicie o aplicativo/);
    assert.equal(await page.locator('#dialogo-resumos[open]').count(), 0, 'sem preferência, a confirmação não abre');
    assert.equal(await page.locator('#menu-estilo-biblioteca [role="menuitem"]').count(), 9, 'as nove opções continuam na tela');
    assert.equal(await page.locator('#menu-estilo-biblioteca [data-padrao="sim"]').count(), 0, 'nenhum estilo marcado como padrão');
    assert.equal(corpos.estimar.length, estimativas, 'nenhuma estimativa foi pedida');
    await page.screenshot({ path: join(evidencia, 'revisao-07-motor-sem-estilo-padrao.png') });
    await page.keyboard.press('Escape');
    // A seta mostra o mesmo aviso e as mesmas opções.
    await page.locator('#gerar-resumos-estilo').click();
    await page.locator('#menu-estilo-biblioteca .menu-estilo-aviso').waitFor();
    assert.equal(await page.locator('#menu-estilo-biblioteca [role="menuitem"]').count(), 9);
    await page.keyboard.press('Escape');
    // Adicionar link: opções com marcador de escolha; sem escolher, nada é enfileirado.
    await abrirAdicionar();
    await page.locator('#adicionar-resumir').check();
    await page.waitForFunction(() => document.querySelector('#adicionar-estilo').options.length === 10);
    assert.equal(await page.locator('#adicionar-estilo').inputValue(), '', 'nenhum estilo pré-selecionado');
    assert.match(await page.locator('#adicionar-estilo-nota').innerText(), /O motor não informou o estilo padrão/);
    assert.equal(await page.locator('#adicionar-estilo-tentar').isVisible(), true);
    await page.locator('#adicionar-url').fill('https://youtu.be/impvideo002');
    const naFila = (await req('/api/trabalhos?limite=100')).itens.length;
    await page.locator('#confirmar-adicionar').click();
    await page.waitForFunction(() => document.querySelector('#adicionar-resultado').textContent.includes('Escolha um estilo de resumo válido'));
    assert.equal((await req('/api/trabalhos?limite=100')).itens.length, naFila, 'nada foi enfileirado');
    await page.locator('#cancelar-adicionar').click();
    // Configurações: nove estilos mais o marcador, aviso com "Tentar de novo".
    await page.locator('[data-aba="configuracoes"]').click();
    await page.locator('#ia-estilo-erro').waitFor({ state: 'visible' });
    assert.match(await page.locator('#ia-estilo-erro').innerText(), /O motor não informou o estilo padrão/);
    assert.equal(await page.locator('#ia-estilo-padrao option').count(), 10);
    assert.equal(await page.locator('#ia-estilo-padrao').inputValue(), '');
    // Recuperação: o motor volta a responder com o campo.
    await page.unroute(rota);
    await page.locator('#ia-estilo-tentar').click();
    await esperarSeletorEstilos();
    assert.equal(await page.locator('#ia-estilo-padrao').inputValue(), 'bullets');
    assert.equal(modo.chamadas, chamadas, 'nenhuma chamada ao provedor');
    assert.equal((await resumosNaFila()).length, trabalhos.length, 'nenhum resumo enfileirado');
    await page.locator('[data-aba="biblioteca"]').click();
    await page.locator('#limpar-selecao').click();
  });

  await teste('Leitura de estilos: só a mais recente escreve no cache; leitura em voo substituída não devolve o valor anterior', async () => {
    await irParaBiblioteca();
    await page.waitForFunction(() => document.querySelector('#ia-estilo-padrao')?.options.length === 9);
    const rota = '**/api/resumos/configuracao';
    let leituras = 0;
    await page.route(rota, async r => {
      if (r.request().method() !== 'GET') return r.continue();
      const n = ++leituras; // fixado na entrada: a ordem das respostas não muda o valor
      const resposta = await fetch(r.request().url());
      const json = await resposta.json();
      json.dados.estiloPadrao = n === 1 ? 'bullets' : 'executive';
      if (n === 1) await dormir(900); // a primeira leitura responde atrasada
      await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(json) });
    });
    await abrirAdicionar();
    await page.locator('#adicionar-resumir').check();      // leitura 1 (atrasada): Tópicos
    await page.locator('#adicionar-resumir').uncheck();
    await page.locator('#adicionar-resumir').check();      // leitura 2 (imediata): Executivo
    await esperarEstilosAdicionar();
    assert.equal(await page.locator('#adicionar-estilo').inputValue(), 'executive');
    await page.waitForFunction(() => document.querySelector('#adicionar-estilo').value === 'executive');
    await page.waitForTimeout(1300);                        // a leitura 1 já respondeu
    assert.equal(leituras, 2);
    assert.equal(await page.locator('#adicionar-estilo').inputValue(), 'executive', 'a leitura antiga não devolveu o valor anterior');
    await page.locator('#cancelar-adicionar').click();
    // O cache vale para a Biblioteca: o padrão continua sendo o da leitura mais recente.
    await selecionar('ep-4');
    await page.locator('#gerar-resumos-estilo').click();
    await page.locator('#menu-estilo-biblioteca [data-padrao="sim"]').waitFor();
    assert.equal(await page.locator('#menu-estilo-biblioteca [data-padrao="sim"]').getAttribute('data-estilo'), 'executive');
    await page.keyboard.press('Escape');
    // Nova leitura (motor real): volta ao padrão salvo.
    await page.unroute(rota);
    await abrirAdicionar();
    await page.locator('#adicionar-resumir').check();
    await esperarEstilosAdicionar();
    assert.equal(leituras, 2, 'a rota foi removida: a nova leitura foi ao motor real');
    assert.equal((await req('/api/resumos/configuracao')).estiloPadrao, 'bullets', 'o motor real segue com Tópicos');
    assert.equal(await page.locator('#adicionar-estilo').inputValue(), 'bullets');
    await page.locator('#cancelar-adicionar').click();
    await page.locator('#limpar-selecao').click();
  });
} catch (e) {
  falhas.push('preparação');
  console.error(`FAIL preparação: ${e.stack}`);
} finally {
  await browser?.close().catch(() => {});
  await app?.encerrar().catch(() => {});
  await new Promise(ok => mock.close(ok));
}

console.log(`\n${total - falhas.length}/${total} cenários aprovados${erros.length ? ` · erros de página: ${erros.length}` : ''}`);
if (erros.length) console.error(erros.map(e => `  erro de página: ${e}`).join('\n'));
if (falhas.length) console.error(`Falhas: ${falhas.join(' | ')}`);
if (falhas.length || erros.length) process.exit(1);
