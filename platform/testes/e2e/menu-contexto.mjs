/**
 * Menu de contexto da Biblioteca e da lateral — SPEC 2026-12-23-menu-contexto.
 * Motor, SQLite e Chromium reais; vídeos descartáveis e nenhum YouTube/modelo real.
 * Execution: npm run test:e2e:menu-contexto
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
const pasta = mkdtempSync(join(raiz, 'testes/.tmp/menu-contexto-'));
const evidencia = resolve(process.env.CONTEXTFLOW_EVIDENCIAS ?? pasta);
mkdirSync(evidencia, { recursive: true });

const app = criarAplicacao(carregarConfig({ ...process.env, CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste' }));
app.iniciarPersistencia();
const db = app.banco.db;
const agora = '2026-01-01T00:00:00.000Z';

const videos = [
  { id: 'mc-1', yt: 'mc000000001', titulo: 'Vídeo com conteúdo', canal: 'canal-alfa', url: 'https://www.youtube.com/watch?v=mc000000001', resumo: 'RESUMO-CONTEXTO', segmentos: true },
  { id: 'mc-2', yt: 'mc000000002', titulo: 'Vídeo sem conteúdo', canal: 'canal-alfa', url: 'not-a-url', resumo: null, segmentos: false },
  { id: 'mc-3', yt: 'mc000000003', titulo: 'Vídeo de coleção', canal: 'canal-alfa', url: 'https://youtu.be/mc000000003', resumo: null, segmentos: true },
  { id: 'mc-4', yt: 'mc000000004', titulo: 'Vídeo de outro host', canal: 'canal-url', url: 'https://example.com/contexto', resumo: null, segmentos: true },
  { id: 'mc-5', yt: 'mc000000005', titulo: 'Vídeo para remover', canal: 'canal-beta', url: 'https://youtu.be/mc000000005', resumo: null, segmentos: false },
];
{
  const inserir = db.prepare(`INSERT INTO videos(id,youtube_id,titulo,canal_id,canal_nome,duracao_segundos,url,miniatura_url,publicado_em,estado,criado_em,atualizado_em)
    VALUES(?,?,?,?,?,?,?,NULL,NULL,'pronto',?,?)`);
  const inserirT = db.prepare(`INSERT INTO transcricoes(id,video_id,idioma,origem,estado,motivo,atualizado_em) VALUES(?,?,'pt','manual','pronta',NULL,?)`);
  const inserirS = db.prepare('INSERT INTO segmentos(transcricao_id,ordem,inicio_ms,fim_ms,texto) VALUES(?,?,?,?,?)');
  const inserirV = db.prepare(`INSERT INTO resumos_versoes(id,video_id,estilo,revisao_instrucoes,revisao_transcricao,provedor,modelo,texto,estado,erro,trabalho_id,criado_em,atualizado_em)
    VALUES(?,?,'custom','r1','x','fixture','fixture',?,'pronto',NULL,NULL,?,?)`);
  db.exec('BEGIN');
  for (const [indice, video] of videos.entries()) {
    const criado = new Date(Date.UTC(2026, 0, 1, indice)).toISOString();
    const nomeCanal = video.canal === 'canal-alfa' ? 'Canal Alfa' : video.canal === 'canal-beta' ? 'Canal Beta' : 'Canal URL';
    inserir.run(video.id, video.yt, video.titulo, video.canal, nomeCanal, 60, video.url, criado, criado);
    if (video.segmentos) {
      inserirT.run(`t-${video.id}`, video.id, criado);
      inserirS.run(`t-${video.id}`, 0, 0, 2000, `Trecho controlado de ${video.id}.`);
      inserirS.run(`t-${video.id}`, 1, 61000, 63000, `Segundo trecho de ${video.id}.`);
    }
    if (video.resumo) inserirV.run(randomUUID(), video.id, video.resumo, criado, criado);
  }
  db.prepare("INSERT INTO colecoes(id,titulo) VALUES('ctx-colecao','Coleção contexto'),('ctx-destino','Coleção destino'),('ctx-excluir','Coleção remover')").run();
  db.prepare("INSERT INTO colecao_videos(colecao_id,video_id) VALUES('ctx-colecao','mc-3'),('ctx-excluir','mc-5')").run();
  // Uma playlist existe para exercitar o nó; o contrato atual não expõe url.
  db.prepare(`INSERT INTO trabalhos(id,tipo,estado,escopo,youtube_id,pai_id,criado_em,atualizado_em)
    VALUES('playlist-ctx','importar-playlist','concluido',? ,NULL,NULL,?,?)`)
    .run(JSON.stringify({ url: 'https://www.youtube.com/playlist?list=PL-contexto', titulo: 'Playlist contexto' }), agora, agora);
  db.prepare(`INSERT INTO trabalhos(id,tipo,estado,escopo,youtube_id,pai_id,criado_em,atualizado_em)
    VALUES('item-ctx','importar-video','concluido','{}',?, 'playlist-ctx',?,?)`)
    .run(videos[0].yt, agora, agora);
  db.exec('COMMIT');
}
await new Promise(ok => app.servidor.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${app.servidor.address().port}`;

let browser, page;
const erros = [], falhas = [], dialogos = [];
let total = 0;
let respostaDialogo = null;
const teste = async (nome, fn) => {
  if (process.env.APENAS && !nome.includes(process.env.APENAS)) return;
  total++;
  try { await fn(); console.log(`PASS ${nome}`); }
  catch (erro) {
    falhas.push(nome);
    console.error(`FAIL ${nome}: ${erro.stack}`);
    await page?.screenshot({ path: join(evidencia, `menu-contexto-falha-${total}.png`) }).catch(() => {});
  }
};
const esperar = async (fn, mensagem = 'condição não realizada') => {
  for (let i = 0; i < 100; i++) {
    if (await fn()) return;
    await new Promise(ok => setTimeout(ok, 50));
  }
  assert.fail(mensagem);
};
const menu = () => page.locator('#menu-contexto');
const submenu = () => page.locator('#menu-contexto-submenu');
const acao = id => menu().locator(`[data-acao="${id}"]`);
const subacao = id => submenu().locator(`[data-acao="${id}"]`);
const linha = id => page.locator(`#corpo-biblioteca tr[data-id="${id}"]`);
const abrirLinha = async (id, modo = 'botao') => {
  if (modo === 'direito') await linha(id).click({ button: 'right' });
  else await linha(id).locator('.botao-contexto').click();
  await menu().waitFor({ state: 'visible' });
  await menu().locator('.menu-contexto-item').first().waitFor({ state: 'visible' });
};
const fecharMenu = async () => {
  if (await menu().isVisible()) await page.keyboard.press('Escape');
  await menu().waitFor({ state: 'hidden' });
};
const limparFiltros = async () => {
  await fecharMenu();
  const esperado = Number(db.prepare('SELECT COUNT(*) AS n FROM videos').get().n);
  if (await page.locator('#limpar-filtros').isHidden()) return;
  await page.locator('#limpar-filtros').click();
  await page.waitForFunction(total => document.querySelector('#biblioteca-viewport')?.dataset.total === String(total)
    && document.querySelector('#biblioteca-viewport')?.getAttribute('aria-busy') === 'false', esperado);
};
const abrirGrupo = async grupo => {
  const seletor = grupo === 'todos' ? '.secao-todos' : `.grupo-arvore[data-grupo="${grupo}"]`;
  const filhos = page.locator(`${seletor} .grupo-filhos`);
  if (await filhos.isHidden()) await page.locator(`${seletor} .grupo-cabecalho`).click();
  await filhos.waitFor({ state: 'visible' });
};

try {
  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(p => p && existsSync(p)) ?? undefined;
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1100, height: 700 }, reducedMotion: 'reduce' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', erro => erros.push(erro.message));
  page.on('dialog', async dialogo => {
    dialogos.push({ tipo: dialogo.type(), mensagem: dialogo.message() });
    const resposta = respostaDialogo;
    respostaDialogo = null;
    if (!resposta) await dialogo.dismiss();
    else if (resposta.tipo === dialogo.type()) await dialogo.accept(resposta.texto ?? '');
    else await dialogo.dismiss();
  });
  // Só este nó recebe URL no contrato simulado; os demais continuam sem URL.
  await page.route('**/api/biblioteca/canais', async route => {
    const resposta = await route.fetch();
    const json = await resposta.json();
    json.dados.itens = json.dados.itens.map(item => item.id === 'canal-url'
      ? { ...item, url: 'https://www.youtube.com/@contexto' } : item);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(json) });
  });
  await page.goto(base + '/#biblioteca');
  await linha('mc-1').waitFor();
  await page.waitForFunction(() => document.querySelector('#biblioteca-viewport')?.dataset.total === '5'
    && document.querySelector('#biblioteca-viewport')?.getAttribute('aria-busy') === 'false');

  await teste('menu fixo, roles, separadores, teclado, Escape e foco', async () => {
    await abrirLinha('mc-1');
    assert.equal(await menu().getAttribute('role'), 'menu');
    assert.ok(await menu().locator('[role="menuitem"]').count() >= 7);
    assert.ok(await menu().locator('[role="separator"]').count() >= 2);
    const caixa = await menu().boundingBox();
    assert.ok(caixa.x >= 0 && caixa.y >= 0 && caixa.x + caixa.width <= 1100 && caixa.y + caixa.height <= 700);
    await page.keyboard.press('ArrowDown');
    assert.ok(await page.evaluate(() => document.activeElement?.getAttribute('role') === 'menuitem'));
    await page.keyboard.press('Escape');
    await menu().waitFor({ state: 'hidden' });
    assert.ok(await page.evaluate(() => document.activeElement?.classList.contains('botao-contexto')));
    await linha('mc-1').locator('.botao-contexto').focus();
    await page.keyboard.press('Shift+F10');
    await menu().waitFor({ state: 'visible' });
    await menu().locator('.menu-contexto-item').first().waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await menu().waitFor({ state: 'hidden' });
  });

  await teste('vídeo da lateral reutiliza o contexto da coleção', async () => {
    await limparFiltros();
    await abrirGrupo('colecoes');
    const noColecao = page.locator('.grupo-arvore[data-grupo="colecoes"] .no-linha:has(.no-arvore[data-valor="ctx-colecao"])');
    await noColecao.locator('.botao-expandir-no').click();
    const video = page.locator('.grupo-arvore[data-grupo="colecoes"] .no-video[data-video="mc-3"]');
    await video.waitFor({ state: 'visible' });
    await video.click({ button: 'right' });
    await menu().waitFor({ state: 'visible' });
    await acao('remover-desta-colecao').waitFor({ state: 'visible' });
    await fecharMenu();
  });

  await teste('conteúdo pronto habilita cópia; ausência e host inválido não habilitam falsa ação', async () => {
    await abrirLinha('mc-1', 'direito');
    assert.ok(await acao('copiar-resumo').isEnabled());
    assert.ok(await acao('copiar-transcricao').isEnabled());
    assert.ok(await acao('copiar-link').isEnabled());
    assert.equal(await acao('abrir-youtube').count(), 1);
    assert.equal(await acao('abrir-youtube').getAttribute('target'), '_blank');
    assert.match(await acao('abrir-youtube').getAttribute('rel'), /noopener/);
    await acao('copiar-resumo').click();
    await page.waitForFunction(() => document.querySelector('#resultado-biblioteca')?.textContent.includes('Copiado'));
    const resumo = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(resumo, /RESUMO-CONTEXTO/);
    await abrirLinha('mc-1', 'direito');
    await acao('copiar-transcricao').click();
    const transcricao = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(transcricao, /\[00:00\] Trecho controlado de mc-1/);
    assert.match(transcricao, /\[01:01\] Segundo trecho de mc-1/);
    await abrirLinha('mc-2', 'direito');
    assert.ok(await acao('copiar-resumo').isDisabled());
    assert.ok(await acao('copiar-transcricao').isDisabled());
    assert.equal(await acao('abrir-youtube').count(), 0);
    assert.equal(await acao('copiar-link').count(), 0);
    assert.match(await acao('copiar-resumo').textContent(), /Sem resumo pronto/);
    await abrirLinha('mc-4', 'direito');
    assert.equal(await acao('abrir-youtube').count(), 0, 'host não YouTube não vira link do YouTube');
    assert.ok(await acao('copiar-link').isEnabled());
    await acao('copiar-link').click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'https://example.com/contexto');
  });

  await teste('abrir painel e alternar lido usam os callbacks existentes', async () => {
    await limparFiltros();
    await abrirLinha('mc-1', 'direito');
    await acao('abrir-painel').click();
    await page.locator('#painel-leitura').waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.querySelector('#painel-titulo')?.textContent === 'Vídeo com conteúdo');
    assert.equal(await page.locator('#painel-titulo').textContent(), 'Vídeo com conteúdo');
    await page.locator('#fechar-painel').click();
    await abrirLinha('mc-1', 'direito');
    await acao('alternar-lido').click();
    await esperar(() => Boolean(db.prepare("SELECT lido_em FROM videos WHERE id='mc-1'").get()?.lido_em), 'leitura não foi gravada');
    await page.waitForFunction(() => document.querySelector('#corpo-biblioteca tr[data-id="mc-1"]')?.dataset.lido === 'true');
    assert.equal(await linha('mc-1').getAttribute('data-lido'), 'true');
    await abrirLinha('mc-1', 'direito');
    assert.equal(await acao('alternar-lido').textContent(), 'Marcar como não lido');
    await acao('alternar-lido').click();
    await esperar(() => db.prepare("SELECT lido_em FROM videos WHERE id='mc-1'").get()?.lido_em === null, 'não lido não foi gravado');
  });

  await teste('gerar resumo reutiliza a estimativa da aplicação, sem modelo real', async () => {
    let corpo = null;
    await page.route('**/api/resumos/estimar', async route => {
      corpo = route.request().postDataJSON();
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, dados: {
        itens: [{ videoId: 'mc-3', titulo: 'Vídeo de coleção', elegivel: true, motivo: null, existente: false,
          tokensEntrada: 10, tokensSaida: 20, partes: 1, chamadasMaximas: 1, custoEstimado: null }],
        totalCusto: null, rotuloEstilo: 'Personalizado', estilo: 'custom', novaVersao: false,
       raciocinio: 'desativar', aviso: 'Estimativa controlada.', assinaturaEstimativa: 'ctx',
      } }) });
    });
    await abrirLinha('mc-3', 'direito');
    assert.ok(await acao('gerar-resumo').isEnabled());
    await acao('gerar-resumo').click();
    await page.locator('#dialogo-resumos').waitFor({ state: 'visible' });
    await page.waitForFunction(() => !document.querySelector('#resumos-confirmar')?.disabled);
    assert.deepEqual(corpo.videoIds, ['mc-3']);
    await page.locator('#resumos-fechar').click();
    await page.unroute('**/api/resumos/estimar');
  });

  await teste('submenu adiciona à coleção e remover desta coleção preserva o vídeo', async () => {
    await limparFiltros();
    if (await page.locator('#painel-filtros').isHidden()) await page.locator('#abrir-filtros').click();
    await page.selectOption('#filtro-colecao', 'ctx-colecao');
    await page.waitForFunction(() => document.querySelector('#biblioteca-viewport')?.dataset.total === '1');
    await abrirLinha('mc-3', 'direito');
    await acao('adicionar-colecao').click();
    await submenu().waitFor({ state: 'visible' });
    await subacao('colecao-ctx-destino').waitFor({ state: 'visible' });
    await subacao('colecao-ctx-destino').click();
    await esperar(() => Boolean(db.prepare("SELECT 1 FROM colecao_videos WHERE colecao_id='ctx-destino' AND video_id='mc-3'").get()), 'vínculo de destino não foi criado');
    assert.ok(db.prepare("SELECT 1 FROM videos WHERE id='mc-3'").get());
    await abrirLinha('mc-3', 'direito');
    assert.equal(await acao('remover-desta-colecao').count(), 1);
    await acao('remover-desta-colecao').click();
    await esperar(() => !db.prepare("SELECT 1 FROM colecao_videos WHERE colecao_id='ctx-colecao' AND video_id='mc-3'").get(), 'vínculo de origem não foi removido');
    assert.ok(db.prepare("SELECT 1 FROM videos WHERE id='mc-3'").get(), 'desvincular não pode apagar o vídeo');
    assert.ok(db.prepare("SELECT 1 FROM colecao_videos WHERE colecao_id='ctx-destino' AND video_id='mc-3'").get());
  });

  await teste('Nova coleção do submenu cria e vincula o vídeo do contexto', async () => {
    await limparFiltros();
    await abrirLinha('mc-3', 'direito');
    await acao('adicionar-colecao').click();
    await submenu().waitFor({ state: 'visible' });
    await subacao('nova-colecao').click();
    await page.locator('#criar-colecao').waitFor({ state: 'visible' });
    await page.locator('#nome-colecao').fill('Nova do contexto');
    await page.locator('#formulario-colecao').evaluate(form => form.requestSubmit());
    await esperar(() => Boolean(db.prepare("SELECT id FROM colecoes WHERE titulo='Nova do contexto'").get()), 'coleção não foi criada');
    const colecao = db.prepare("SELECT id FROM colecoes WHERE titulo='Nova do contexto'").get();
    await esperar(() => Boolean(db.prepare('SELECT 1 FROM colecao_videos WHERE colecao_id=? AND video_id=?').get(colecao.id, 'mc-3')), 'vídeo não foi vinculado à nova coleção');
  });

  await teste('remover da biblioteca pede confirmação explícita e preserva a coleção', async () => {
    await limparFiltros();
    await abrirLinha('mc-5', 'direito');
    await acao('remover-biblioteca').click();
    await page.locator('#confirmar-remocao').waitFor({ state: 'visible' });
    assert.match(await page.locator('#descricao-remocao').textContent(), /As coleções não serão apagadas/);
    await page.locator('#cancelar-remocao').click();
    assert.ok(db.prepare("SELECT 1 FROM videos WHERE id='mc-5'").get());
    await abrirLinha('mc-5', 'direito');
    await acao('remover-biblioteca').click();
    await page.locator('#confirmar-remocao-botao').click();
    await esperar(() => !db.prepare("SELECT 1 FROM videos WHERE id='mc-5'").get(), 'vídeo não foi removido');
    assert.ok(db.prepare("SELECT 1 FROM colecoes WHERE id='ctx-excluir'").get(), 'remover vídeo não pode apagar coleção');
  });

  await teste('lateral reutiliza coleção e só oferece YouTube com URL válida fornecida', async () => {
    await limparFiltros();
    await abrirGrupo('colecoes');
    const colecao = page.locator('.no-arvore[data-grupo="colecoes"][data-valor="ctx-excluir"]');
    await colecao.click({ button: 'right' });
    await menu().waitFor({ state: 'visible' });
    assert.equal(await acao('renomear').count(), 1);
    assert.equal(await acao('esvaziar').count(), 1);
    assert.equal(await acao('excluir').count(), 1);
    respostaDialogo = { tipo: 'prompt', texto: 'Coleção renomeada pelo contexto' };
    await acao('renomear').click();
    await page.waitForFunction(() => [...document.querySelectorAll('.no-arvore[data-grupo="colecoes"] .rotulo-no')].some(n => n.textContent === 'Coleção renomeada pelo contexto'));
    await abrirGrupo('canais');
    const canalSemUrl = page.locator('.no-arvore[data-grupo="canais"][data-valor="canal-alfa"]');
    await canalSemUrl.click({ button: 'right' });
    await menu().waitFor({ state: 'visible' });
    assert.equal(await acao('abrir-youtube').count(), 0);
    await acao('filtrar-no').click();
    await page.waitForFunction(() => document.querySelector('#filtro-canal')?.value === 'canal-alfa');
    await abrirGrupo('canais');
    const canalComUrl = page.locator('.no-arvore[data-grupo="canais"][data-valor="canal-url"]');
    await canalComUrl.click({ button: 'right' });
    await menu().waitFor({ state: 'visible' });
    assert.equal(await acao('abrir-youtube').getAttribute('href'), 'https://www.youtube.com/@contexto');
    await fecharMenu();
    await abrirGrupo('playlists');
    const playlist = page.locator('.no-arvore[data-grupo="playlists"][data-valor="PL-contexto"]');
    await playlist.click({ button: 'right' });
    await menu().waitFor({ state: 'visible' });
    assert.equal(await acao('abrir-youtube').count(), 0);
    await acao('filtrar-no').click();
    await page.waitForFunction(() => document.querySelector('#filtro-playlist')?.value === 'PL-contexto');
  });

  await teste('token descarta resposta atrasada e submenu funciona por teclado', async () => {
    await limparFiltros();
    let liberarPrimeira;
    const porta = new Promise(ok => { liberarPrimeira = ok; });
    let pedidos = 0;
    await page.route('**/api/biblioteca/conteudo', async route => {
      pedidos++;
      if (pedidos === 1) await porta;
      await route.continue();
    });
    const primeiraRequisicao = page.waitForRequest(req => new URL(req.url()).pathname === '/api/biblioteca/conteudo');
    await linha('mc-1').locator('.botao-contexto').click();
    const primeira = await primeiraRequisicao;
    const primeiraResposta = page.waitForResponse(resposta => resposta.request() === primeira);
    await linha('mc-2').locator('.botao-contexto').click();
    liberarPrimeira();
    await primeiraResposta;
    await menu().locator('.menu-contexto-item').first().waitFor({ state: 'visible' });
    await page.waitForTimeout(100);
    assert.match(await menu().getAttribute('aria-label'), /Vídeo sem conteúdo/);
    assert.ok(await acao('copiar-resumo').isDisabled(), 'resposta do vídeo anterior não pode habilitar ação');
    await page.unroute('**/api/biblioteca/conteudo');
    await fecharMenu();

    await abrirLinha('mc-1', 'direito');
    await acao('adicionar-colecao').focus();
    await page.keyboard.press('ArrowRight');
    await submenu().waitFor({ state: 'visible' });
    await submenu().locator('[role="menuitem"]').first().waitFor({ state: 'visible' });
    assert.ok(await page.evaluate(() => document.querySelector('#menu-contexto-submenu')?.contains(document.activeElement)));
    await page.keyboard.press('ArrowLeft');
    assert.ok(await submenu().isHidden());
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.acao), 'adicionar-colecao');
    await page.keyboard.press('Escape');
    await menu().waitFor({ state: 'hidden' });
  });

  await teste('falha de carga não habilita ação e permite tentar de novo', async () => {
    await limparFiltros();
    let falhar = true;
    await page.route('**/api/biblioteca/conteudo', async route => {
      if (falhar) {
        falhar = false;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: false, erro: { mensagem: 'falha controlada' } }) });
      } else await route.continue();
    });
    await linha('mc-1').locator('.botao-contexto').click();
    await menu().locator('.menu-contexto-erro').waitFor({ state: 'visible' });
    assert.equal(await acao('abrir-painel').count(), 0);
    await page.unroute('**/api/biblioteca/conteudo');
    await menu().getByRole('menuitem', { name: 'Tentar de novo' }).click();
    await acao('abrir-painel').waitFor({ state: 'visible' });
    await fecharMenu();
  });

  await teste('clique fora, rolagem e redimensionamento fecham o menu', async () => {
    await limparFiltros();
    await abrirLinha('mc-1');
    await page.locator('#busca').click();
    await menu().waitFor({ state: 'hidden' });
    await abrirLinha('mc-1');
    await page.locator('#biblioteca-viewport').evaluate(el => { el.scrollTop = 20; el.dispatchEvent(new Event('scroll', { bubbles: true })); });
    await menu().waitFor({ state: 'hidden' });
    await abrirLinha('mc-1');
    await page.setViewportSize({ width: 900, height: 600 });
    await menu().waitFor({ state: 'hidden' });
    await page.setViewportSize({ width: 1100, height: 700 });
  });

  await teste('nenhuma exceção JavaScript', async () => assert.deepEqual(erros, []));
  console.log(`\n${total - falhas.length}/${total} cenários de menu de contexto aprovados.`);
  console.log(`evidências: ${evidencia}`);
} finally {
  await browser?.close();
  await app.encerrar();
}
process.exit(falhas.length ? 1 : 0);
