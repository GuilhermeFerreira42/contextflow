/**
 * Prioridade 0 — as opções de estilo de resumo não podem desaparecer
 * (SPEC f6-regressao-estilos-filtros-colunas-importacoes, §2) em Chromium real.
 *
 * Aplicação e SQLite descartáveis; provedor HTTP controlado; ingestão simulada
 * por `executorYtdlp` dublê. Nenhum serviço, modelo ou YouTube real.
 *
 * Prova obrigatória, em sete cenários:
 *   1. abrir o seletor e conferir os nove estilos nos quatro pontos de entrada;
 *   2. escolher um estilo diferente do padrão e conferir confirmação, trabalho
 *      e instruções recebidas pelo provedor controlado (clique e teclado);
 *   3. recarregar e conferir a preferência global persistida;
 *   4. provocar falha do catálogo e ver erro, nova tentativa e volta das opções;
 *   5. teclado, clique, tela estreita e ausência de exceções de JavaScript;
 *   6. regressão: motor anterior e configuração salva inválida — as opções
 *      continuam na tela e nada é gerado em outro estilo sem avisar;
 *   7. conteúdos preservados: comando personalizado, resumos, versões,
 *      histórico, versão fixada e coleções.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { RepositorioTranscricoesSqlite } from '../../src/motor/src/persistencia/repositorio-transcricoes.ts';
import { listarEstilos } from '../../src/motor/src/modulos/resumos/estilos.ts';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
mkdirSync(join(raiz, 'testes/.tmp'), { recursive: true });
const evidencia = resolve(process.env.CONTEXTFLOW_EVIDENCIAS ?? mkdtempSync(join(raiz, 'testes/.tmp/estilos-recuperacao-')));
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

const MARCA_COMUM = 'Título: {titulo}. Canal: {canal}. Duração: {duracao}.\n';
const formatoDe = instrucoes =>
  instrucoes.slice(instrucoes.indexOf(MARCA_COMUM) + MARCA_COMUM.length, instrucoes.indexOf('\n\nTranscrição:'));
const PRESETS = listarEstilos().filter(e => e.instrucoes !== null).map(e => ({ id: e.id, formato: formatoDe(e.instrucoes) }));
const estilosNoPrompt = prompt => [
  ...PRESETS.filter(p => prompt.includes(p.formato)).map(p => p.id),
  ...(prompt.includes('COMANDO-PERSONALIZADO') ? ['custom'] : []),
];
const pedidos = [];
const mock = createServer(async (req, res) => {
  const partes = [];
  for await (const p of req) partes.push(Buffer.from(p));
  const corpo = partes.length ? JSON.parse(Buffer.concat(partes).toString()) : null;
  res.writeHead(200, { 'content-type': 'application/json' });
  if (req.method === 'GET') { res.end('{"data":[{"id":"fixture"}]}'); return; }
  const prompt = String(corpo?.messages?.[0]?.content ?? '');
  pedidos.push({ estilos: estilosNoPrompt(prompt), comando: prompt.includes('COMANDO-PERSONALIZADO') });
  res.end(JSON.stringify({ choices: [{ message: { content: 'RESUMO-CONTROLADO.' }, finish_reason: 'stop' }], usage: { prompt_tokens: 20, completion_tokens: 10 } }));
});

/* ----------------------------------------------------- ingestão simulada */

const executor = {
  async disponivel() { return { disponivel: true, versao: 'fixture', caminho: 'fixture' }; },
  async inspecionar(url) {
    const id = new URL(url).searchParams.get('v');
    return { id, titulo: `Vídeo ${id}`, canalId: 'canal-fixture', canalNome: 'Canal fixture', duracaoSegundos: 120,
      miniaturaUrl: null, publicadoEm: null, legendasManuais: [], legendasAutomaticas: ['pt'] };
  },
  async baixarLegenda(url) {
    const id = new URL(url).searchParams.get('v');
    return { idioma: 'pt', origem: 'manual', segmentos: [{ inicioMs: 0, fimMs: 4000, texto: `FONTE-RESOLVIDA-${id}. Segunda frase da fonte.` }] };
  },
  async descobrirPlaylist() {},
};

/* ------------------------------------------------------------- aplicação */

const semear = bd => {
  const transcricoes = new RepositorioTranscricoesSqlite(bd);
  for (const id of ['ep-1', 'ep-2']) {
    const yt = id.replace('-', '').padEnd(11, '0');
    bd.prepare(`INSERT INTO videos(id,youtube_id,titulo,url,estado,criado_em,atualizado_em)
      VALUES(?,?,?,?,'pronto','2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z')`).run(id, yt, `Vídeo ${id}`, `https://youtu.be/${yt}`);
    transcricoes.salvarSincrono({ videoId: id, idioma: 'pt', origem: 'manual', estado: 'pronta', atualizadoEm: new Date().toISOString(),
      segmentos: [{ inicioMs: 0, fimMs: 5000, texto: `Fonte do vídeo ${id}. Segunda frase da fonte. Terceira frase.` }] });
  }
};
const subir = async (pasta, antes) => {
  const app = criarAplicacao(carregarConfig({ ...process.env, CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste' }), { executorYtdlp: executor });
  app.iniciarPersistencia();
  await new Promise(ok => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${app.servidor.address().port}`;
  if (antes) antes(app.banco.db);
  semear(app.banco.db);
  const req = async (caminho, corpo, metodo) => {
    const r = await fetch(base + caminho, { method: metodo ?? (corpo === undefined ? 'GET' : 'POST'), headers: { 'content-type': 'application/json' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    const j = await r.json();
    if (!j.ok) { const e = new Error(`${j.erro?.codigo}: ${j.erro?.mensagem}`); e.status = r.status; e.codigo = j.erro?.codigo; throw e; }
    return j.dados;
  };
  return { app, base, req };
};
const configValida = () => ({ provedor: 'compativel', modelo: 'fixture', baseUrl: endpoint, prompt: COMANDO, versaoPrompt: 'v1',
  contexto: 16384, maxSaida: 1024, concorrencia: 1, timeoutSegundos: 30, precoEntrada: '', precoSaida: '' });

let browser, page, principal, base, endpoint;
const falhas = [], erros = [];
let total = 0;
const teste = async (nome, fn) => {
  total++;
  try { await fn(); console.log(`PASS ${nome}`); }
  catch (e) { falhas.push(nome); console.error(`FAIL ${nome}: ${e.stack}`); await page.screenshot({ path: join(evidencia, `falha-${total}.png`) }).catch(() => {}); }
  finally {
    await page.unrouteAll().catch(() => {});
    await page.setViewportSize({ width: 1440, height: 1000 }).catch(() => {});
    if (await page.locator('#dialogo-resumos[open]').count().catch(() => false)) await page.locator('#resumos-fechar').click().catch(() => {});
    if (await page.locator('#dialogo-adicionar').isVisible().catch(() => false)) await page.locator('#cancelar-adicionar').click().catch(() => {});
    if (await page.locator('#painel-leitura').isVisible().catch(() => false)) await page.locator('#fechar-painel').click().catch(() => {});
  }
};

try {
  await new Promise(ok => mock.listen(0, '127.0.0.1', ok));
  endpoint = `http://127.0.0.1:${mock.address().port}`;
  principal = await subir(mkdtempSync(join(raiz, 'testes/.tmp/estilos-rec-')), bd => bd);
  base = principal.base;
  const req = principal.req;
  await req('/api/resumos/configuracao', configValida());
  const CATALOGO = (await req('/api/resumos/estilos')).estilos;
  const ROTULOS = CATALOGO.map(e => e.rotulo);
  assert.equal(CATALOGO.length, 9, 'o catálogo tem nove estilos');

  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => erros.push(e.message));

  // Corpos dos pedidos da interface: o estilo precisa viajar EXPLÍCITO.
  const corpos = { estimar: [], gerar: [] };
  page.on('request', r => {
    if (r.method() !== 'POST' || !r.postData()) return;
    const caminho = new URL(r.url()).pathname;
    if (caminho === '/api/resumos/estimar') corpos.estimar.push(JSON.parse(r.postData()));
    if (caminho === '/api/resumos/gerar') corpos.gerar.push(JSON.parse(r.postData()));
  });

  /* ---------------------------------------------------------- utilidades */

  const menuPronto = id => page.waitForFunction(idMenu => {
    const m = document.querySelector(idMenu);
    return m && !m.hidden && !m.querySelector('.menu-estilo-carregando');
  }, id);
  const lerMenu = id => page.evaluate(idMenu => {
    const m = document.querySelector(idMenu);
    return {
      opcoes: m.querySelectorAll('.menu-estilo-item').length,
      rotulos: [...m.querySelectorAll('.menu-estilo-nome')].map(n => n.textContent),
      padrao: m.querySelector('[data-padrao="sim"]')?.dataset.estilo ?? null,
      erro: m.querySelector('.menu-estilo-erro')?.textContent ?? null,
      aviso: m.querySelector('.menu-estilo-aviso p')?.textContent ?? null,
      tentar: Boolean(m.querySelector('[data-acao="tentar"]')),
    };
  }, id);
  /**
   * Biblioteca com a página recarregada de verdade: `goto` para o mesmo
   * endereço só troca o fragmento e manteria o estado da página anterior
   * (cache de estilos, seleção), o que esconderia falhas de leitura.
   */
  const irParaBiblioteca = async () => {
    await page.goto(base + '/#biblioteca');
    await page.reload();
    await page.waitForSelector('#corpo-biblioteca tr[data-id="ep-1"]');
    await dormir(200);
  };
  const selecionar = async id => {
    if (await page.locator('#limpar-selecao').isEnabled()) await page.locator('#limpar-selecao').click();
    await page.locator(`#corpo-biblioteca tr[data-id="${id}"] input[type="checkbox"]`).check();
  };
  const confirmarHabilitado = async () => {
    await page.locator('#dialogo-resumos[open]').waitFor();
    await page.waitForFunction(() => !document.querySelector('#resumos-confirmar').disabled);
  };
  const confirmarGeracao = async () => {
    await page.locator('#resumos-confirmar').click();
    await page.waitForFunction(() => !document.querySelector('#dialogo-resumos[open]'));
  };
  const resumosNaFila = async () => (await req('/api/trabalhos?limite=100')).itens.filter(j => j.tipo === 'gerar-resumo');
  const esperarResumos = n => esperar(async () => {
    const lista = await resumosNaFila();
    return lista.length === n && lista.every(j => ['concluido', 'falhou', 'cancelado'].includes(j.estado));
  });
  const esperarPedido = n => esperar(() => pedidos.length >= n);
  const abrirConfiguracoes = async () => {
    await page.locator('[data-aba="configuracoes"]').click();
    await page.waitForFunction(() => document.querySelector('#formulario-ia')?.getAttribute('aria-busy') === 'false');
    await dormir(400);
  };
  const lerConfiguracoes = () => page.evaluate(() => {
    const s = document.querySelector('#ia-estilo-padrao');
    return { opcoes: [...s.options].map(o => o.textContent), valor: s.value, desabilitado: s.disabled,
      erro: document.querySelector('#ia-estilo-erro').hidden ? null : document.querySelector('#ia-estilo-erro').textContent,
      tentar: !document.querySelector('#ia-estilo-tentar').hidden,
      resultado: document.querySelector('#ia-resultado').textContent,
      provedores: document.querySelector('#ia-provedor').options.length };
  });
  const abrirAdicionar = async () => {
    await page.locator('[data-aba="biblioteca"]').click();
    await page.locator('#abrir-adicionar-link').click();
    await page.locator('#dialogo-adicionar').waitFor({ state: 'visible' });
    await page.locator('#adicionar-url').fill('https://www.youtube.com/watch?v=novo0000001');
    await page.locator('#adicionar-resumir').check();
    await page.waitForFunction(() => document.querySelector('#adicionar-estilo').options[0]?.textContent !== 'Carregando…');
    await dormir(150);
  };
  const lerAdicionar = () => page.evaluate(() => {
    const s = document.querySelector('#adicionar-estilo');
    return { opcoes: [...s.options].map(o => o.textContent), valor: s.value, desabilitado: s.disabled,
      nota: document.querySelector('#adicionar-estilo-nota').textContent,
      erro: document.querySelector('#adicionar-estilo-erro').hidden ? null : document.querySelector('#adicionar-estilo-erro').textContent,
      tentar: !document.querySelector('#adicionar-estilo-tentar').hidden };
  });

  await irParaBiblioteca();

  await teste('1. Nove estilos nos quatro pontos de entrada, com o padrão marcado', async () => {
    await selecionar('ep-1');
    await page.locator('#gerar-resumos-estilo').click();
    await menuPronto('#menu-estilo-biblioteca');
    const biblioteca = await lerMenu('#menu-estilo-biblioteca');
    assert.deepEqual(biblioteca, { opcoes: 9, rotulos: ROTULOS, padrao: 'custom', erro: null, aviso: null, tentar: false });
    await page.keyboard.press('Escape');

    await page.locator('#corpo-biblioteca tr[data-id="ep-2"] .abrir-painel').click();
    await page.locator('#painel-leitura').waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.querySelectorAll('#painel-resumo-abas [role="tab"]').length === 9);
    await page.locator('#painel-resumir-estilo').click();
    await menuPronto('#menu-estilo-painel');
    const painel = await lerMenu('#menu-estilo-painel');
    assert.deepEqual(painel, { opcoes: 9, rotulos: ROTULOS, padrao: 'custom', erro: null, aviso: null, tentar: false });
    await page.keyboard.press('Escape');
    await page.locator('#fechar-painel').click();

    await abrirConfiguracoes();
    const configuracoes = await lerConfiguracoes();
    assert.deepEqual(configuracoes.opcoes, ROTULOS);
    assert.equal(configuracoes.valor, 'custom');
    assert.equal(configuracoes.desabilitado, false);
    assert.equal(configuracoes.erro, null);
    assert.equal(configuracoes.provedores, 4);

    await abrirAdicionar();
    const adicionar = await lerAdicionar();
    assert.deepEqual(adicionar.opcoes, ROTULOS);
    assert.equal(adicionar.valor, 'custom');
    assert.equal(adicionar.desabilitado, false);
    assert.equal(adicionar.erro, null);
    assert.match(adicionar.nota, /Padrão atual: Personalizado/);
    await page.locator('#cancelar-adicionar').click();
    assert.equal(await page.locator('#aviso-versao').isVisible(), false, 'motor e interface da mesma versão: sem faixa de versão');
  });

  await teste('2. Escolha pontual por clique: confirmação, trabalho e instruções no provedor', async () => {
    await irParaBiblioteca();
    await selecionar('ep-1');
    await page.locator('#gerar-resumos-estilo').click();
    await menuPronto('#menu-estilo-biblioteca');
    await page.locator('#menu-estilo-biblioteca .menu-estilo-item[data-estilo="bullets"]').click();
    await confirmarHabilitado();
    assert.equal(await page.locator('#resumos-estilo').textContent(), 'Estilo: Tópicos · 1 vídeo');
    assert.equal(corpos.estimar.at(-1).estilo, 'bullets');
    await confirmarGeracao();
    assert.equal(corpos.gerar.at(-1).estilo, 'bullets');
    await esperarPedido(1);
    await esperarResumos(1);
    assert.deepEqual(pedidos[0].estilos, ['bullets'], 'o provedor recebeu as instruções de Tópicos');
    assert.equal(pedidos[0].comando, false, 'o comando personalizado não entra num preset');
    const job = (await resumosNaFila())[0];
    assert.equal(job.estado, 'concluido');
    const historico = await req('/api/resumos/ep-1');
    assert.deepEqual(historico.versoes.map(v => v.estilo), ['bullets']);
    assert.equal((await req('/api/resumos/configuracao')).estiloPadrao, 'custom', 'escolha pontual não muda o padrão global');
  });

  await teste('2b. Escolha pontual por teclado: setas, Enter e foco', async () => {
    await irParaBiblioteca();
    await selecionar('ep-2');
    await page.locator('#gerar-resumos-estilo').focus();
    await page.keyboard.press('Enter');
    await menuPronto('#menu-estilo-biblioteca');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.estilo), 'custom', 'foco no padrão');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.estilo), 'study');
    await page.keyboard.press('Enter');
    await confirmarHabilitado();
    assert.equal(await page.locator('#resumos-estilo').textContent(), 'Estilo: Estudo · 1 vídeo');
    await confirmarGeracao();
    await esperarPedido(2);
    await esperarResumos(2);
    assert.deepEqual(pedidos[1].estilos, ['study']);
  });

  await teste('3. Preferência global: salvar em Configurações e persistir após recarregar', async () => {
    await abrirConfiguracoes();
    await page.locator('#ia-estilo-padrao').selectOption('executive');
    await page.waitForFunction(() => document.querySelector('#ia-resultado').textContent.includes('Estilo padrão salvo: Executivo.'));
    assert.equal((await req('/api/resumos/configuracao')).estiloPadrao, 'executive');

    await page.reload();
    await page.waitForFunction(() => document.querySelector('#formulario-ia')?.getAttribute('aria-busy') === 'false');
    await dormir(400);
    assert.equal((await lerConfiguracoes()).valor, 'executive', 'Configurações mostra o padrão salvo depois de recarregar');

    await page.locator('[data-aba="biblioteca"]').click();
    await page.waitForSelector('#corpo-biblioteca tr[data-id="ep-1"]');
    await selecionar('ep-1');
    await page.locator('#gerar-resumos-estilo').click();
    await menuPronto('#menu-estilo-biblioteca');
    assert.equal((await lerMenu('#menu-estilo-biblioteca')).padrao, 'executive', 'a seta marca o padrão persistido');
    // Escolha pontual depois de recarregar: continua sem alterar o padrão global.
    await page.locator('#menu-estilo-biblioteca .menu-estilo-item[data-estilo="tldr"]').click();
    await confirmarHabilitado();
    assert.equal(await page.locator('#resumos-estilo').textContent(), 'Estilo: TL;DR / Social · 1 vídeo');
    await confirmarGeracao();
    await esperarPedido(3);
    await esperarResumos(3);
    assert.deepEqual(pedidos[2].estilos, ['tldr']);
    assert.equal((await req('/api/resumos/configuracao')).estiloPadrao, 'executive');
    // A ação principal usa o padrão persistido.
    await page.locator('#gerar-resumos-selecao').click();
    await confirmarHabilitado();
    assert.equal(await page.locator('#resumos-estilo').textContent(), 'Estilo: Executivo · 1 vídeo');
    await page.locator('#resumos-fechar').click();
  });

  await teste('4. Falha do catálogo: erro compreensível, nova tentativa e volta das opções', async () => {
    // A rota entra ANTES de recarregar: a leitura única de inicialização
    // também falha, e falha não fica em cache.
    let falhar = true, chamadas = 0;
    await page.route('**/api/resumos/estilos', rota => {
      chamadas++;
      return falhar
        ? rota.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"erro":{"codigo":"falha_controlada","mensagem":"Falha controlada."}}' })
        : rota.continue();
    });
    await irParaBiblioteca();
    await selecionar('ep-1');
    await page.locator('#gerar-resumos-estilo').click();
    await menuPronto('#menu-estilo-biblioteca');
    let menu = await lerMenu('#menu-estilo-biblioteca');
    assert.equal(menu.opcoes, 0);
    assert.match(menu.erro, /Não foi possível carregar os estilos de resumo: Falha controlada\./);
    assert.equal(menu.tentar, true);
    // A ação principal não gera nada sem catálogo.
    await page.locator('#gerar-resumos-selecao').click();
    await dormir(300);
    assert.equal(await page.locator('#dialogo-resumos[open]').count(), 0);
    assert.equal(corpos.gerar.length, 3, 'nenhum pedido de geração foi feito');
    // Falha não fica em cache: "Tentar de novo" refaz a leitura.
    const antes = chamadas;
    await page.locator('#menu-estilo-biblioteca [data-acao="tentar"]').click();
    await menuPronto('#menu-estilo-biblioteca');
    assert.ok(chamadas > antes, 'a nova tentativa refez a leitura');
    assert.equal((await lerMenu('#menu-estilo-biblioteca')).opcoes, 0);
    falhar = false;
    await page.locator('#menu-estilo-biblioteca [data-acao="tentar"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#menu-estilo-biblioteca .menu-estilo-item').length === 9);
    menu = await lerMenu('#menu-estilo-biblioteca');
    assert.equal(menu.padrao, 'executive');
    assert.equal(menu.erro, null);
    await page.keyboard.press('Escape');

    // Adicionar link: o seletor mostra o motivo e só libera depois da nova leitura.
    falhar = true;
    await abrirAdicionar();
    let adicionar = await lerAdicionar();
    assert.deepEqual(adicionar.opcoes, ['Estilos indisponíveis']);
    assert.equal(adicionar.desabilitado, true);
    assert.match(adicionar.erro, /Não foi possível carregar o estilo de resumo/);
    assert.equal(adicionar.tentar, true);
    falhar = true;
    await page.locator('#adicionar-estilo-tentar').click();
    await page.waitForFunction(() => document.querySelector('#adicionar-estilo-erro').hidden === false);
    falhar = false;
    await page.locator('#adicionar-estilo-tentar').click();
    await page.waitForFunction(() => document.querySelector('#adicionar-estilo').options.length === 9);
    adicionar = await lerAdicionar();
    assert.equal(adicionar.valor, 'executive');
    assert.equal(adicionar.erro, null);
    await page.locator('#cancelar-adicionar').click();

    // Configurações: "Estilos indisponíveis" com "Tentar de novo"; depois, as nove opções.
    falhar = true;
    await abrirConfiguracoes();
    await page.waitForFunction(() => !document.querySelector('#ia-estilo-erro').hidden);
    let configuracoes = await lerConfiguracoes();
    assert.deepEqual(configuracoes.opcoes, ['Estilos indisponíveis']);
    assert.equal(configuracoes.desabilitado, true);
    assert.match(configuracoes.erro, /Não foi possível carregar os estilos de resumo/);
    assert.equal(configuracoes.tentar, true);
    falhar = false;
    await page.locator('#ia-estilo-tentar').click();
    await page.waitForFunction(() => document.querySelector('#ia-estilo-padrao').options.length === 9);
    configuracoes = await lerConfiguracoes();
    assert.equal(configuracoes.valor, 'executive');
    assert.equal(configuracoes.erro, null);
    assert.equal(configuracoes.tentar, false);
  });

  await teste('5. Teclado, clique, tela estreita e nenhuma exceção de JavaScript', async () => {
    await irParaBiblioteca();
    // Clique fora fecha; Escape fecha e devolve o foco à seta.
    await selecionar('ep-1');
    await page.locator('#gerar-resumos-estilo').click();
    await menuPronto('#menu-estilo-biblioteca');
    assert.equal(await page.locator('#gerar-resumos-estilo').getAttribute('aria-expanded'), 'true');
    await page.mouse.click(5, 5);
    assert.equal(await page.locator('#menu-estilo-biblioteca').isVisible(), false);
    await page.locator('#gerar-resumos-estilo').click();
    await menuPronto('#menu-estilo-biblioteca');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#menu-estilo-biblioteca').isVisible(), false);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'gerar-resumos-estilo');

    // Tela estreita: o menu inteiro cabe na área visível e a escolha por clique funciona.
    await page.setViewportSize({ width: 390, height: 844 });
    const cartao = page.locator('#cartao-acompanhamento');
    if (await cartao.isVisible()) await cartao.locator('button').first().click().catch(() => {});
    await page.locator('#gerar-resumos-estilo').scrollIntoViewIfNeeded();
    await page.locator('#gerar-resumos-estilo').click();
    await menuPronto('#menu-estilo-biblioteca');
    const caixas = await page.evaluate(() => [...document.querySelectorAll('#menu-estilo-biblioteca .menu-estilo-item')]
      .map(el => { const r = el.getBoundingClientRect(); return { esquerda: r.left, topo: r.top, direita: r.right, baixo: r.bottom }; }));
    assert.equal(caixas.length, 9);
    for (const c of caixas) {
      assert.ok(c.esquerda >= 0 && c.topo >= 0 && c.direita <= 390 && c.baixo <= 844, `item fora da tela estreita: ${JSON.stringify(c)}`);
    }
    await page.locator('#menu-estilo-biblioteca .menu-estilo-item[data-estilo="eli5"]').click();
    await confirmarHabilitado();
    assert.equal(await page.locator('#resumos-estilo').textContent(), 'Estilo: ELI5 (Simples) · 1 vídeo');
    await page.locator('#resumos-fechar').click();
    await page.setViewportSize({ width: 1440, height: 1000 });

    await abrirAdicionar();
    assert.equal((await lerAdicionar()).opcoes.length, 9);
    await page.locator('#cancelar-adicionar').click();
    assert.deepEqual(erros, [], 'nenhuma exceção de JavaScript');
  });

  await teste('6a. Motor anterior à interface: opções continuam, nada é gerado sem escolha', async () => {
    // Mesmo estado de um processo iniciado antes da preferência de estilo:
    // HTML sem a meta de contrato, configuração sem `estiloPadrao`, catálogo
    // sem `contratoEstilos`. (A reprodução com o processo antigo real está no
    // relatório; aqui o estado é simulado por rota, sem depender de outro build.)
    await page.route(base + '/', async rota => {
      const resposta = await rota.fetch();
      const html = (await resposta.text()).replace(/<meta name="contextflow-contrato"[^>]*>\s*/, '');
      await rota.fulfill({ response: resposta, body: html });
    });
    await page.route('**/api/resumos/configuracao', async rota => {
      if (rota.request().method() !== 'GET') return rota.continue();
      const resposta = await rota.fetch();
      const j = await resposta.json();
      delete j.dados.estiloPadrao;
      if (j.dados.configuracao) delete j.dados.configuracao.estiloPadrao;
      await rota.fulfill({ response: resposta, body: JSON.stringify(j) });
    });
    await page.route('**/api/resumos/estilos', async rota => {
      const resposta = await rota.fetch();
      const j = await resposta.json();
      delete j.dados.contratoEstilos;
      await rota.fulfill({ response: resposta, body: JSON.stringify(j) });
    });
    await irParaBiblioteca();
    assert.equal(await page.locator('#aviso-versao').isVisible(), true, 'faixa de versão visível');
    const antes = corpos.gerar.length;

    await selecionar('ep-1');
    await page.locator('#gerar-resumos-estilo').click();
    await menuPronto('#menu-estilo-biblioteca');
    let menu = await lerMenu('#menu-estilo-biblioteca');
    assert.equal(menu.opcoes, 9, 'as nove opções continuam na tela');
    assert.deepEqual(menu.rotulos, ROTULOS);
    assert.equal(menu.padrao, null, 'nenhum estilo marcado como padrão');
    assert.match(menu.aviso, /O motor em execução é anterior a esta interface/);
    assert.equal(menu.tentar, true);
    // A ação principal não gera em outro estilo: mostra o aviso e as opções.
    await page.locator('#gerar-resumos-selecao').click();
    await dormir(300);
    assert.equal(await page.locator('#dialogo-resumos[open]').count(), 0);
    assert.equal(await page.locator('#menu-estilo-biblioteca .menu-estilo-item').count(), 9);
    // Escolha explícita: confirmação, trabalho e instruções com o estilo escolhido.
    await page.locator('#menu-estilo-biblioteca .menu-estilo-item[data-estilo="academic"]').click();
    await confirmarHabilitado();
    assert.equal(await page.locator('#resumos-estilo').textContent(), 'Estilo: Acadêmico · 1 vídeo');
    await confirmarGeracao();
    assert.equal(corpos.gerar.length, antes + 1);
    assert.equal(corpos.gerar.at(-1).estilo, 'academic');
    await esperarPedido(4);
    await esperarResumos(4);
    assert.deepEqual(pedidos[3].estilos, ['academic']);
    assert.equal((await req('/api/resumos/configuracao')).estiloPadrao, 'executive', 'o padrão global não foi alterado');

    await page.locator('#corpo-biblioteca tr[data-id="ep-2"] .abrir-painel').click();
    await page.locator('#painel-leitura').waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.querySelectorAll('#painel-resumo-abas [role="tab"]').length === 9);
    await page.locator('#painel-resumir-estilo').click();
    await menuPronto('#menu-estilo-painel');
    menu = await lerMenu('#menu-estilo-painel');
    assert.equal(menu.opcoes, 9);
    assert.equal(menu.padrao, null);
    await page.keyboard.press('Escape');
    await page.locator('#fechar-painel').click();

    await abrirConfiguracoes();
    const configuracoes = await lerConfiguracoes();
    assert.equal(configuracoes.opcoes.length, 10, 'nove estilos mais o marcador de escolha');
    assert.equal(configuracoes.opcoes[0], 'Escolha o estilo padrão…');
    assert.equal(configuracoes.valor, '');
    assert.equal(configuracoes.desabilitado, true, 'com motor anterior não se salva o padrão global');

    await abrirAdicionar();
    const adicionar = await lerAdicionar();
    assert.equal(adicionar.opcoes.length, 10);
    assert.equal(adicionar.valor, '');
    assert.match(adicionar.nota, /O motor em execução é anterior a esta interface/);
    await page.locator('#cancelar-adicionar').click();
  });

  await teste('7. Conteúdos preservados: comando, resumos, versões, histórico, fixação e coleções', async () => {
    // Estado anterior: versão fixada de ep-2 e uma coleção com ep-1.
    const antes = await req('/api/resumos/ep-2');
    const versao = antes.versoes.find(v => v.estilo === 'study');
    assert.ok(versao?.id, 'ep-2 tem a versão de Estudo');
    await req('/api/resumos/ep-2/selecao', { versaoId: versao.id });
    const colecao = await req('/api/colecoes', { titulo: 'Coleção de prova' });
    await req(`/api/colecoes/${encodeURIComponent(colecao.id)}/videos`, { videoIds: ['ep-1'] });
    const textoAntes = (await req('/api/biblioteca/ep-2/resumo')).texto;

    // Passa por uma falha do catálogo e pela recuperação.
    await page.unrouteAll();
    let falhar = true;
    await page.route('**/api/resumos/estilos', rota => falhar
      ? rota.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"erro":{"codigo":"falha_controlada","mensagem":"Falha controlada."}}' })
      : rota.continue());
    await irParaBiblioteca();
    await selecionar('ep-1');
    await page.locator('#gerar-resumos-estilo').click();
    await menuPronto('#menu-estilo-biblioteca');
    assert.equal((await lerMenu('#menu-estilo-biblioteca')).opcoes, 0);
    falhar = false;
    await page.locator('#menu-estilo-biblioteca [data-acao="tentar"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#menu-estilo-biblioteca .menu-estilo-item').length === 9);
    await page.keyboard.press('Escape');
    await page.unrouteAll();

    const depois = await req('/api/resumos/ep-2');
    assert.equal(depois.versoes.length, antes.versoes.length, 'nenhuma versão perdida');
    assert.equal(depois.versoes.find(v => v.id === versao.id)?.selecionada, true, 'versão fixada preservada');
    const exibido = await req('/api/biblioteca/ep-2/resumo');
    assert.equal(exibido.fixada, true);
    assert.equal(exibido.versaoId, versao.id);
    assert.equal(exibido.texto, textoAntes);
    const config = await req('/api/resumos/configuracao');
    assert.equal(config.configuracao.prompt, COMANDO, 'comando personalizado intacto');
    assert.equal(config.estiloPadrao, 'executive');
    const colecoes = await req('/api/colecoes');
    assert.deepEqual(colecoes.itens.filter(c => c.id === colecao.id).map(c => c.contagem), [1]);
    assert.equal(await page.locator('#corpo-biblioteca tr[data-id="ep-2"] td[data-coluna="resumo-estado"]').textContent(), 'Pronto');
  });

  await teste('6b. Configuração salva inválida: opções continuam, mensagem clara e saída pela própria tela', async () => {
    const pasta = mkdtempSync(join(raiz, 'testes/.tmp/estilos-rec-invalida-'));
    mkdirSync(join(pasta, 'ia'), { recursive: true });
    // Aceita pela regra anterior a 1c7ccae (maxSaida <= contexto/3); recusada pela atual.
    writeFileSync(join(pasta, 'ia/config.json'), JSON.stringify({ ...configValida(), contexto: 4096, prompt: 'INSTRUCOES ANTIGAS. '.repeat(140) + '\n\nTranscrição:\n{transcricao}' }));
    const segundo = await subir(pasta);
    try {
      const leitura = await segundo.req('/api/resumos/configuracao');
      assert.equal(leitura.configuracao, null);
      assert.match(leitura.configuracaoInvalida.motivo, /Aumente o contexto ou reduza a saída/);
      assert.equal(leitura.estiloPadrao, 'custom');

      await page.goto(segundo.base + '/#biblioteca');
      await page.waitForSelector('#corpo-biblioteca tr[data-id="ep-1"]');
      assert.equal(await page.locator('#aviso-versao').isVisible(), false);
      await page.locator('#corpo-biblioteca tr[data-id="ep-1"] input[type="checkbox"]').check();
      await page.locator('#gerar-resumos-estilo').click();
      await menuPronto('#menu-estilo-biblioteca');
      const menu = await lerMenu('#menu-estilo-biblioteca');
      assert.equal(menu.opcoes, 9, 'as opções não somem por configuração inválida');
      assert.equal(menu.padrao, 'custom');
      assert.equal(menu.erro, null);
      await page.keyboard.press('Escape');
      // Gerar com configuração inválida: erro compreensível, nenhum trabalho criado.
      await page.locator('#gerar-resumos-selecao').click();
      await page.locator('#dialogo-resumos[open]').waitFor();
      await page.waitForFunction(() => document.querySelector('#resumos-erro').textContent.length > 0);
      assert.match(await page.locator('#resumos-erro').textContent(), /A configuração de IA salva é inválida/);
      await page.locator('#resumos-fechar').click();

      // Configurações: provedores carregam, o motivo aparece e salvar corrige.
      await page.locator('[data-aba="configuracoes"]').click();
      await page.waitForFunction(() => document.querySelector('#formulario-ia')?.getAttribute('aria-busy') === 'false');
      await dormir(400);
      let configuracoes = await lerConfiguracoes();
      assert.equal(configuracoes.provedores, 4, 'a lista de provedores não pode depender da configuração salva');
      assert.match(configuracoes.resultado, /A configuração salva é inválida: Aumente o contexto/);
      assert.equal(configuracoes.opcoes.length, 9);
      assert.equal(configuracoes.desabilitado, true, 'sem configuração válida não se salva o padrão');
      await page.locator('#ia-provedor').selectOption('compativel');
      await page.locator('#ia-modelo').fill('fixture');
      await page.locator('#ia-endpoint').fill(endpoint);
      await page.locator('#ia-prompt').fill(COMANDO);
      await page.locator('#ia-salvar').click();
      await page.waitForFunction(() => document.querySelector('#ia-resultado').textContent === 'Configuração de IA salva.');
      await page.waitForFunction(() => !document.querySelector('#ia-estilo-padrao').disabled);
      configuracoes = await lerConfiguracoes();
      assert.equal(configuracoes.valor, 'custom');
      assert.equal(configuracoes.erro, null);
      await page.locator('#ia-estilo-padrao').selectOption('bullets');
      await page.waitForFunction(() => document.querySelector('#ia-resultado').textContent.includes('Estilo padrão salvo: Tópicos.'));
      const salva = await segundo.req('/api/resumos/configuracao');
      assert.equal(salva.configuracaoInvalida, null);
      assert.equal(salva.estiloPadrao, 'bullets');
      assert.equal(salva.configuracao.prompt, COMANDO);

      await page.locator('[data-aba="biblioteca"]').click();
      await page.locator('#abrir-adicionar-link').click();
      await page.locator('#dialogo-adicionar').waitFor({ state: 'visible' });
      await page.locator('#adicionar-url').fill('https://www.youtube.com/watch?v=novo0000001');
      await page.locator('#adicionar-resumir').check();
      await page.waitForFunction(() => document.querySelector('#adicionar-estilo').options.length === 9);
      assert.equal(await page.locator('#adicionar-estilo').inputValue(), 'bullets');
      await page.locator('#cancelar-adicionar').click();
    } finally { await segundo.app.encerrar(); }
  });

  console.log(`\n${total - falhas.length}/${total} cenários aprovados`);
  assert.deepEqual(erros, [], 'nenhuma exceção de JavaScript na página');
  if (falhas.length) { console.error('FALHAS:', falhas.join(' | ')); process.exitCode = 1; }
} finally {
  await browser?.close();
  await principal?.app.encerrar().catch(() => {});
  mock.close();
}
