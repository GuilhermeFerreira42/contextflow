/**
 * Notificações persistentes — SPEC f7-selecao-resultados-notificacoes, item 3.
 *
 * App real (motor e interface no mesmo processo), dados descartáveis e Chromium
 * real em desktop e tela estreita. Ingestão simulada por `executorYtdlp` dublê
 * (com portão para segurar itens) e provedor de IA controlado: nenhum serviço,
 * modelo ou YouTube real.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { ErroDominio } from '../../src/motor/src/nucleo/erros.ts';

mkdirSync(resolve('testes/.tmp'), { recursive: true });
const pasta = mkdtempSync(resolve('testes/.tmp/notificacoes-'));
const evidencia = resolve(process.env.CONTEXTFLOW_EVIDENCIAS ?? pasta);
mkdirSync(evidencia, { recursive: true });
const dormir = (ms) => new Promise(ok => setTimeout(ok, ms));
const url = (id) => `https://www.youtube.com/watch?v=${id}`;

/* ------------------------------------------------------------- dublês ---- */

const VIDEOS = {
  vidN0000001: {}, vidN0000002: {}, vidN0000003: {}, vidN0000004: {},
  vidN0000005: {}, vidN0000006: {}, vidN0000007: {},
  vidNsemleg1: { semLegenda: true }, vidNindisp1: { indisponivel: true },
};

function criarPortao() {
  let chegou; let soltar;
  const promessa = new Promise(ok => { soltar = ok; });
  return { chegou: new Promise(ok => { chegou = ok; }), soltar, promessa, chegouResolver: () => chegou() };
}

const playlist = [];
let chegadas = 0;
let portaoChegadas = null;

const executor = {
  async disponivel() { return { disponivel: true, versao: 'fixture', caminho: 'fixture' }; },
  async inspecionar(entrada, sinal) {
    const id = new URL(entrada).searchParams.get('v');
    chegadas++;
    if (portaoChegadas && chegadas >= portaoChegadas.aPartirDe) {
      portaoChegadas.portao.chegouResolver();
      await Promise.race([
        portaoChegadas.portao.promessa,
        new Promise((_, falhar) => sinal?.addEventListener('abort', () => falhar(new ErroDominio('trabalho_cancelado', 'Cancelado.', 409)), { once: true })),
      ]);
    }
    const item = VIDEOS[id];
    if (!item || item.indisponivel) throw new ErroDominio('video_indisponivel', 'Este vídeo não está disponível.', 502);
    return { id, titulo: `Vídeo ${id}`, canalId: 'canal-alfa', canalNome: 'Canal Alfa', duracaoSegundos: 120,
      miniaturaUrl: null, publicadoEm: null, legendasManuais: [], legendasAutomaticas: ['pt'] };
  },
  async baixarLegenda(entrada) {
    const id = new URL(entrada).searchParams.get('v');
    if (VIDEOS[id]?.semLegenda) return null;
    return { idioma: 'pt', origem: 'manual', segmentos: [{ inicioMs: 0, fimMs: 4000, texto: `FONTE-RESOLVIDA-${id}. Segunda frase.` }] };
  },
  async descobrirPlaylist(_url, aoItem, sinal) {
    for (const item of playlist) {
      if (sinal?.aborted) throw new ErroDominio('trabalho_cancelado', 'Cancelado.', 409);
      aoItem(item);
    }
  },
};
const segurarChegadas = (aPartirDe) => { chegadas = 0; portaoChegadas = { aPartirDe, portao: criarPortao() }; return portaoChegadas.portao; };
const soltarTodos = () => { portaoChegadas?.portao.soltar(); portaoChegadas = null; };

const mock = createServer(async (req, res) => {
  for await (const parte of req) void parte;
  res.writeHead(200, { 'content-type': 'application/json' });
  if (req.method === 'GET') { res.end('{"models":[{"name":"fixture"}]}'); return; }
  res.end(JSON.stringify({ message: { content: 'RESUMO-CONTROLADO.' }, done: true, done_reason: 'stop', prompt_eval_count: 12, eval_count: 8 }));
});
await new Promise(ok => mock.listen(0, '127.0.0.1', ok));
const baseMock = `http://127.0.0.1:${mock.address().port}`;

/* ----------------------------------------------------------- aplicação ---- */

const criar = () => criarAplicacao(carregarConfig({ ...process.env, CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste' }), {
  executorYtdlp: executor,
  concorrencia: 1,
  httpIA: (entrada, opcoes) => fetch(`${baseMock}${new URL(String(entrada)).pathname}`, opcoes),
});
let app = criar();
app.iniciarPersistencia();
await new Promise(ok => app.servidor.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${app.servidor.address().port}`;

const api = async (caminho, corpo, metodo) => {
  const r = await fetch(base + caminho, { method: metodo ?? (corpo === undefined ? 'GET' : 'POST'), headers: { 'content-type': 'application/json' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
  const j = await r.json();
  assert.ok(r.ok, `${caminho}: ${JSON.stringify(j)}`);
  return j.dados;
};
const terminal = async (id) => {
  for (let i = 0; i < 600; i++) {
    const j = await api(`/api/trabalhos/${id}`);
    if (['concluido', 'falhou', 'cancelado'].includes(j.estado)) return j;
    await dormir(50);
  }
  throw new Error('Trabalho não terminou no prazo do teste.');
};
/** Importa um vídeo avulso pelo motor e devolve o trabalho terminado. */
const importar = async (id) => terminal((await api('/api/trabalhos', { tipo: 'importar-video', escopo: { url: url(id), chaveRequisicao: randomUUID() } })).id);
const notificacoes = () => api('/api/notificacoes?limite=100');
const contar = (sql, ...parametros) => Number(app.banco.db.prepare(sql).get(...parametros).n);

let browser, page;
const falhas = [], erros = [];
let total = 0;
const teste = async (nome, fn) => {
  total++;
  try { await fn(); console.log(`PASS ${nome}`); }
  catch (e) { falhas.push(nome); console.error(`FAIL ${nome}: ${e.stack}`); await page.screenshot({ path: join(evidencia, `notificacoes-falha-${total}.png`) }).catch(() => {}); }
  finally {
    soltarTodos();
    // Um cenário que falha não pode derrubar os seguintes: o painel de leitura
    // é modal e bloquearia os cliques.
    await page.locator('#painel-leitura').isVisible()
      .then(async (visivel) => {
        if (!visivel) return;
        await page.locator('#fechar-painel').click();
        await page.waitForFunction(() => document.querySelector('#painel-leitura').hidden);
      })
      .catch(() => {});
  }
};

try {
  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(p => p && existsSync(p));
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => erros.push(e.message));

  /* ---------------------------------------------------------- utilidades */

  const irPara = (aba) => page.locator(`[data-aba="${aba}"]`).click();
  const irParaBiblioteca = async () => {
    await irPara('biblioteca');
    await page.waitForFunction(() => document.querySelector('#biblioteca-viewport')?.getAttribute('aria-busy') === 'false');
  };
  /** O sino vive no cabeçalho da Biblioteca: garante que a tela está nela, em qualquer largura. */
  const garantirBiblioteca = async () => {
    if (await page.evaluate(() => document.body.dataset.telaAtual) !== 'biblioteca') await page.goto(`${base}#biblioteca`);
    await page.waitForFunction(() => document.body.dataset.telaAtual === 'biblioteca'
      && document.querySelector('#biblioteca-viewport')?.getAttribute('aria-busy') === 'false');
  };
  const contadorDoSino = () => page.evaluate(() => {
    const c = document.querySelector('#notificacoes-contador');
    return c.hidden ? '' : c.textContent;
  });
  /** Abre o sino e espera a lista recarregar do motor. */
  const abrirSino = async (quantidade) => {
    // O sino alterna: se o painel ficou aberto do cenário anterior, fecha antes.
    if (await page.locator('#painel-notificacoes').isVisible()) {
      await page.locator('#abrir-notificacoes').click();
      await page.waitForFunction(() => document.querySelector('#painel-notificacoes').hidden);
    }
    const resposta = page.waitForResponse(r => r.url().includes('/api/notificacoes') && r.request().method() === 'GET');
    await page.locator('#abrir-notificacoes').click();
    await resposta;
    await page.waitForFunction(n => document.querySelectorAll('#lista-notificacoes .notificacao').length === n, quantidade);
  };
  const itensDoPainel = () => page.evaluate(() => [...document.querySelectorAll('#lista-notificacoes .notificacao')].map(li => ({
    id: li.dataset.id,
    evento: li.dataset.evento,
    lida: li.dataset.lida === 'true',
    titulo: li.querySelector('.notificacao-titulo').textContent,
    descricao: li.querySelector('.notificacao-descricao').textContent,
    detalhe: li.querySelector('.notificacao-detalhe')?.textContent ?? null,
    referencia: li.querySelector('.notificacao-referencia').textContent,
    data: li.querySelector('.notificacao-data').textContent,
    naoLida: Boolean(li.querySelector('.notificacao-nao-lida')),
    indisponivel: [...li.querySelectorAll('.notificacao-indisponivel')].map(n => n.textContent),
    acoes: [...li.querySelectorAll('.notificacao-acoes button')].map(b => b.textContent),
  })));
  const caixa = (seletor) => page.evaluate((s) => {
    const r = document.querySelector(s).getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  }, seletor);

  await page.goto(base);
  await irParaBiblioteca();

  /* ------------------------------------------------------------ cenários */

  await teste('O sino fica logo após a busca, antes dos demais controles; sem não lidas, sem contador', async () => {
    const ordem = await page.evaluate(() => [...document.querySelectorAll('.topo-acoes > *:not([hidden])')].map(el => el.id || el.className.split(' ')[0]));
    assert.deepEqual(ordem, ['campo-busca', 'sino-notificacoes', 'abrir-filtros', 'abrir-adicionar-link']);
    const [busca, sino, filtros] = [await caixa('.campo-busca'), await caixa('#abrir-notificacoes'), await caixa('#abrir-filtros')];
    assert.ok(busca.right <= sino.left + 0.5, `busca termina em ${busca.right}, sino começa em ${sino.left}`);
    assert.ok(sino.right <= filtros.left + 0.5, `sino termina em ${sino.right}, filtros começam em ${filtros.left}`);
    assert.ok(Math.abs((busca.top + busca.bottom) / 2 - (sino.top + sino.bottom) / 2) < 2, 'na mesma linha');
    assert.equal(await contadorDoSino(), '');
    assert.equal(await page.locator('#abrir-notificacoes').getAttribute('aria-label'), 'Notificações');
    assert.equal(await page.locator('#painel-notificacoes').isHidden(), true);
    assert.equal((await notificacoes()).total, 0);
  });

  await teste('Importação concluída pelo formulário: uma notificação com descrição, data, identificação e marca de não lida', async () => {
    await irPara('importacoes');
    await page.locator('#url-video').fill(url('vidN0000001'));
    await page.locator('#botao-importar').click();
    await page.waitForFunction(() => document.querySelector('#resultado-validacao').dataset.tipo === 'ok', null, { timeout: 10000 });
    // A conclusão do trabalho sincroniza o sino, sem abrir o painel.
    await page.waitForFunction(() => {
      const c = document.querySelector('#notificacoes-contador');
      return !c.hidden && c.textContent === '1';
    });
    // Polling da tela de Importações e do sino: nada mais é criado.
    await page.waitForTimeout(2500);
    const lista = await notificacoes();
    assert.equal(lista.total, 1);
    assert.equal(lista.naoLidas, 1);

    await garantirBiblioteca();
    await abrirSino(1);
    const [n] = await itensDoPainel();
    assert.equal(n.evento, 'concluido');
    assert.equal(n.titulo, 'Importação concluída');
    assert.equal(n.descricao, 'O vídeo foi importado para a Biblioteca.');
    assert.equal(n.referencia, 'Vídeo vidN0000001');
    assert.match(n.data, /^\d{2}\/\d{2}\/\d{4},? \d{2}:\d{2}$/);
    assert.equal(n.naoLida, true);
    assert.equal(n.lida, false);
    assert.deepEqual(n.acoes, ['Abrir vídeo', 'Ver trabalho', 'Excluir']);
    assert.deepEqual(n.indisponivel, []);
    // O painel abre abaixo da linha de ações: não cobre o sino nem a busca.
    const [painel, sino, busca] = [await caixa('#painel-notificacoes'), await caixa('#abrir-notificacoes'), await caixa('.campo-busca')];
    assert.ok(painel.top >= sino.bottom && painel.top >= busca.bottom, `painel em ${painel.top}, sino até ${sino.bottom}, busca até ${busca.bottom}`);
  });

  await teste('Clicar marca como lida e abre o vídeo, sem excluir a notificação', async () => {
    const antes = (await notificacoes()).itens[0];
    await page.locator('#lista-notificacoes .notificacao-corpo').first().click();
    await page.waitForFunction(() => !document.querySelector('#painel-leitura').hidden && document.querySelector('#painel-titulo').textContent.includes('Vídeo vidN0000001'));
    assert.equal(await page.locator('#painel-notificacoes').isHidden(), true, 'o painel de notificações fecha ao abrir o destino');
    assert.equal(await contadorDoSino(), '');
    const depois = await notificacoes();
    assert.equal(depois.total, 1, 'manter após abrir é o padrão');
    assert.equal(depois.itens[0].id, antes.id);
    assert.equal(depois.itens[0].lida, true);
    assert.ok(depois.itens[0].lidoEm);
    assert.equal(depois.naoLidas, 0);
    await page.locator('#fechar-painel').click();
    await page.waitForFunction(() => document.querySelector('#painel-leitura').hidden);
  });

  await teste('"Ver trabalho" abre Importações com a linha do trabalho destacada', async () => {
    const alvo = (await notificacoes()).itens[0];
    await abrirSino(1);
    await page.locator('#lista-notificacoes [data-acao="trabalho"]').first().click();
    await page.waitForFunction(id => {
      const tr = document.querySelector(`#lista-trabalhos tr.trabalho[data-id="${id}"]`);
      return document.body.dataset.telaAtual === 'importacoes' && tr?.dataset.destaque === 'true';
    }, alvo.trabalhoId);
    assert.equal((await notificacoes()).total, 1, 'abrir o trabalho também não exclui');
  });

  await teste('Preferência "Remover após abrir": persiste e exclui só depois de navegar com sucesso', async () => {
    await irPara('configuracoes');
    assert.equal(await page.locator('#notificacoes-preferencia').inputValue(), 'manter', 'o padrão é manter');
    await page.locator('#notificacoes-preferencia').selectOption('remover');
    await page.waitForFunction(() => document.querySelector('#notificacoes-preferencia-resultado').textContent.includes('removida'));
    assert.equal(await page.evaluate(() => localStorage.getItem('contextflow.notificacoes.preferencia')), 'remover');
    await page.reload();
    await irPara('configuracoes');
    assert.equal(await page.locator('#notificacoes-preferencia').inputValue(), 'remover', 'a preferência sobrevive ao recarregamento');

    const trabalho = await importar('vidN0000002');
    const antes = await notificacoes();
    const nova = antes.itens.find(n => n.trabalhoId === trabalho.id);
    assert.ok(nova && !nova.lida);
    await irPara('biblioteca');
    await abrirSino(antes.total);
    // A remoção é assíncrona e só acontece depois que o vídeo abre. Ler o total
    // no mesmo instante corre contra a exclusão: a leitura do teste pode chegar
    // ao motor antes do DELETE do navegador. O teste espera a resposta do DELETE.
    const exclusao = page.waitForResponse(r => r.request().method() === 'DELETE' && r.url().endsWith(`/api/notificacoes/${nova.id}`));
    await page.locator(`#lista-notificacoes .notificacao[data-id="${nova.id}"] .notificacao-corpo`).click();
    await page.waitForFunction(() => !document.querySelector('#painel-leitura').hidden && document.querySelector('#painel-titulo').textContent.includes('Vídeo vidN0000002'));
    assert.equal((await exclusao).status(), 200, 'a remoção responde 200');
    const depois = await notificacoes();
    assert.equal(depois.total, antes.total - 1, 'removida depois de abrir com sucesso');
    assert.ok(!depois.itens.some(n => n.id === nova.id));
    await page.locator('#fechar-painel').click();
    await page.waitForFunction(() => document.querySelector('#painel-leitura').hidden);
  });

  await teste('Falha de navegação não exclui: a notificação fica, marcada como lida', async () => {
    const trabalho = await importar('vidN0000003');
    const antes = await notificacoes();
    const nova = antes.itens.find(n => n.trabalhoId === trabalho.id);
    await irPara('biblioteca');
    await abrirSino(antes.total);
    // O destino falha ao abrir (erro do motor), com "Remover após abrir" ativo.
    await page.route(`**/api/biblioteca/${nova.videoId}`, rota => rota.fulfill({
      status: 500, contentType: 'application/json',
      body: JSON.stringify({ ok: false, erro: { codigo: 'indisponivel', mensagem: 'Falha simulada.' } }),
    }));
    await page.locator(`#lista-notificacoes .notificacao[data-id="${nova.id}"] .notificacao-corpo`).click();
    await page.waitForFunction(() => document.querySelector('#painel-titulo').textContent === 'Não foi possível abrir');
    await page.waitForFunction(() => document.querySelector('#notificacoes-aviso').textContent.includes('A notificação foi mantida'));
    assert.equal(await page.locator('#painel-notificacoes').isVisible(), true, 'o painel continua aberto, com o motivo');
    const depois = await notificacoes();
    assert.equal(depois.total, antes.total, 'falha de navegação não exclui');
    assert.equal(depois.itens.find(n => n.id === nova.id).lida, true);
    // A lista é redesenhada ao marcar como lida: o foco do teclado não pode
    // cair no `body` — continua no item que foi clicado.
    await page.waitForFunction(id => document.activeElement?.closest?.('.notificacao')?.dataset.id === id, nova.id);
    await page.unroute(`**/api/biblioteca/${nova.videoId}`);
    await page.locator('#fechar-painel').click();
    await page.waitForFunction(() => document.querySelector('#painel-leitura').hidden);
  });

  await teste('Vídeo removido: a notificação explica a indisponibilidade e mantém o restante', async () => {
    const trabalho = await importar('vidN0000004');
    const remocao = await api('/api/biblioteca/lote', { acao: 'remover', ids: [trabalho.videoIdBiblioteca] });
    assert.equal(remocao.processados, 1);
    const antes = await notificacoes();
    const nova = antes.itens.find(n => n.trabalhoId === trabalho.id);
    assert.equal(nova.videoDisponivel, false);
    assert.equal(nova.trabalhoDisponivel, true);
    await irPara('biblioteca');
    await abrirSino(antes.total);
    const [n] = (await itensDoPainel()).filter(item => item.id === nova.id);
    assert.deepEqual(n.indisponivel, ['O vídeo foi removido da Biblioteca.']);
    assert.deepEqual(n.acoes, ['Ver trabalho', 'Excluir'], 'sem "Abrir vídeo"; o resto continua');
    assert.equal(n.descricao, 'O vídeo foi importado para a Biblioteca.');
    assert.equal(n.referencia, 'Vídeo vidN0000004');
    assert.match(n.data, /^\d{2}\/\d{2}\/\d{4},? \d{2}:\d{2}$/);
  });

  await teste('Excluir uma e Limpar tudo não apagam vídeos, resumos, coleções nem histórico', async () => {
    const retrato = () => ({
      videos: contar('SELECT COUNT(*) n FROM videos'),
      transcricoes: contar('SELECT COUNT(*) n FROM transcricoes'),
      resumos: contar('SELECT COUNT(*) n FROM resumos'),
      versoes: contar('SELECT COUNT(*) n FROM resumos_versoes'),
      colecoes: contar('SELECT COUNT(*) n FROM colecoes'),
      vinculos: contar('SELECT COUNT(*) n FROM colecao_videos'),
      trabalhos: contar('SELECT COUNT(*) n FROM trabalhos'),
    });
    const antes = retrato();
    const lista = await notificacoes();
    assert.ok(lista.total >= 2);

    // "Limpar tudo" recusado: nada muda.
    page.once('dialog', d => d.dismiss());
    await page.locator('#limpar-notificacoes').click();
    await page.waitForTimeout(200);
    assert.equal((await notificacoes()).total, lista.total, 'sem confirmação, nada é removido');

    const alvo = lista.itens[0];
    await page.locator(`#lista-notificacoes .notificacao[data-id="${alvo.id}"] [data-acao="excluir"]`).click();
    await page.waitForFunction(id => !document.querySelector(`#lista-notificacoes .notificacao[data-id="${id}"]`), alvo.id);
    assert.equal((await notificacoes()).total, lista.total - 1);
    assert.deepEqual(retrato(), antes);

    page.once('dialog', d => d.accept());
    await page.locator('#limpar-notificacoes').click();
    await page.waitForFunction(() => document.querySelector('#lista-notificacoes .notificacao-vazia')?.textContent === 'Nenhuma notificação.');
    const depois = await notificacoes();
    assert.deepEqual([depois.total, depois.naoLidas, depois.itens.length], [0, 0, 0]);
    assert.equal(await contadorDoSino(), '');
    assert.equal(await page.locator('#limpar-notificacoes').isHidden(), true);
    assert.deepEqual(retrato(), antes, 'limpar notificações não toca vídeos, resumos, coleções nem histórico');
  });

  await teste('Playlist: uma notificação com as contagens; itens não geram notificação', async () => {
    playlist.length = 0;
    playlist.push(...['vidN0000005', 'vidN0000006', 'vidNsemleg1', 'vidNindisp1'].map((id, posicao) => ({ youtubeId: id, titulo: `Item ${posicao + 1}`, posicao, playlistTitulo: 'Playlist fixture' })));
    const portao = segurarChegadas(3);
    const pai = await api('/api/trabalhos', { tipo: 'importar-playlist', escopo: { url: 'https://www.youtube.com/playlist?list=PLnotificacoes', chaveRequisicao: randomUUID() } });
    await portao.chegou;
    for (let i = 0; i < 300 && contar("SELECT COUNT(*) n FROM trabalhos WHERE pai_id=? AND estado IN ('concluido','falhou','cancelado')", pai.id) < 2; i++) await dormir(50);
    assert.equal(contar("SELECT COUNT(*) n FROM trabalhos WHERE pai_id=? AND estado IN ('concluido','falhou','cancelado')", pai.id), 2);
    // Dois itens já terminaram e o pai ainda não: nada no sino.
    await abrirSino(0);
    assert.equal((await notificacoes()).total, 0, 'item de playlist não notifica');
    portao.soltar();
    const fim = await terminal(pai.id);
    assert.equal(fim.estado, 'falhou');

    const lista = await notificacoes();
    assert.equal(lista.total, 1, 'uma notificação pela playlist inteira');
    const [n] = lista.itens;
    assert.equal(n.tipo, 'playlist');
    assert.equal(n.evento, 'parcial');
    assert.equal(n.titulo, 'Importação parcial');
    assert.equal(n.descricao, 'A importação da playlist terminou com ressalvas: 3 de 4 vídeos importados; 1 sem legenda; 1 com falha.');
    assert.equal(n.videoId, null);
    assert.equal(n.trabalhoId, pai.id);
    const filhos = app.banco.db.prepare('SELECT id FROM trabalhos WHERE pai_id=?').all(pai.id).map(l => l.id);
    assert.equal(contar('SELECT COUNT(*) n FROM notificacoes WHERE trabalho_id IN (' + filhos.map(() => '?').join(',') + ')', ...filhos), 0);

    await irPara('biblioteca');
    await abrirSino(1);
    const [item] = await itensDoPainel();
    assert.equal(item.titulo, 'Importação parcial');
    assert.deepEqual(item.acoes, ['Ver trabalho', 'Excluir'], 'playlist não aponta para um vídeo');
  });

  await teste('Resumo gerado: uma notificação quando o trabalho termina', async () => {
    await api('/api/resumos/configuracao', {
      provedor: 'ollama', modelo: 'fixture', baseUrl: baseMock,
      prompt: 'COMANDO-SECRETO: resuma sem inventar.\n\nTranscrição:\n{transcricao}',
      versaoPrompt: 'v1', contexto: 2048, maxSaida: 128, concorrencia: 1, timeoutSegundos: 5,
    });
    const antesDoResumo = (await notificacoes()).total;
    const video = await importar('vidN0000007');
    const estimativa = await api('/api/resumos/estimar', { videoIds: [video.videoIdBiblioteca] });
    const gerado = await api('/api/resumos/gerar', { videoIds: [video.videoIdBiblioteca], confirmarCusto: true, chaveRequisicao: randomUUID(), assinaturaEstimativa: estimativa.assinaturaEstimativa });
    const fim = await terminal(gerado.trabalhos[0].id);
    assert.equal(fim.estado, 'concluido');

    const antes = await notificacoes();
    assert.equal(antes.total, antesDoResumo + 2, 'a importação e o resumo');
    const resumo = antes.itens.find(n => n.tipo === 'resumo');
    assert.equal(resumo.evento, 'concluido');
    assert.equal(resumo.titulo, 'Resumo concluído');
    assert.equal(resumo.videoId, video.videoIdBiblioteca);
    await garantirBiblioteca();
    await abrirSino(antes.total);
    const item = (await itensDoPainel()).find(n => n.id === resumo.id);
    assert.deepEqual(item.acoes, ['Abrir vídeo', 'Ver trabalho', 'Excluir']);

    // Nada sensível na lista: transcrição, resumo, comando e endpoint ficam de fora.
    const texto = await page.locator('#painel-notificacoes').innerText();
    for (const marcador of ['FONTE-RESOLVIDA', 'RESUMO-CONTROLADO', 'COMANDO-SECRETO', baseMock]) {
      assert.ok(!texto.includes(marcador), `a lista não pode conter ${marcador}`);
    }
  });

  await teste('Persistência: as notificações sobrevivem a recarregar e a reiniciar o motor', async () => {
    const antes = await notificacoes();
    assert.ok(antes.total >= 2, `notificações antes: ${antes.total}`);
    await page.reload();
    await irParaBiblioteca();
    assert.equal(await contadorDoSino(), String(antes.naoLidas), 'o contador volta do motor');
    await abrirSino(antes.total);
    assert.deepEqual((await itensDoPainel()).map(n => n.id), antes.itens.map(n => n.id));

    // Reinício do motor na mesma pasta e na mesma porta.
    const porta = app.servidor.address().port;
    await app.encerrar();
    app = criar();
    app.iniciarPersistencia();
    await new Promise(ok => app.servidor.listen(porta, '127.0.0.1', ok));
    await page.reload();
    await irParaBiblioteca();
    await abrirSino(antes.total);
    assert.deepEqual((await itensDoPainel()).map(n => n.id), antes.itens.map(n => n.id));
    assert.equal((await notificacoes()).total, antes.total);
  });

  await teste('Tela estreita (390×844): o painel não cobre o sino nem a busca e fecha com Escape ou clique fora', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await garantirBiblioteca();
    await abrirSino((await notificacoes()).total);
    assert.equal(await page.locator('#painel-notificacoes').isVisible(), true);
    const [painel, sino, busca] = [await caixa('#painel-notificacoes'), await caixa('#abrir-notificacoes'), await caixa('.campo-busca')];
    assert.ok(painel.top >= sino.bottom && painel.top >= busca.bottom, `painel em ${painel.top}, sino até ${sino.bottom}, busca até ${busca.bottom}`);
    assert.ok(painel.left >= 0 && painel.right <= 390.5, `painel de ${painel.left} a ${painel.right}`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'sem rolagem horizontal');
    // O título continua alinhado à esquerda, como nas demais telas.
    const titulo = await caixa('.tela[data-tela-nome="biblioteca"] .topo-titulo');
    const acoes = await caixa('.tela[data-tela-nome="biblioteca"] .topo-acoes');
    assert.ok(Math.abs(titulo.left - acoes.left) < 1, `título em ${titulo.left}, ações em ${acoes.left}`);

    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('#painel-notificacoes').hidden);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'abrir-notificacoes', 'Escape devolve o foco ao sino');

    await page.locator('#abrir-notificacoes').click();
    await page.waitForFunction(() => !document.querySelector('#painel-notificacoes').hidden);
    // Clique fora: no título da tela, acima do painel.
    await page.locator('.tela[data-tela-nome="biblioteca"] .topo-titulo h1').click();
    await page.waitForFunction(() => document.querySelector('#painel-notificacoes').hidden);
    await page.setViewportSize({ width: 1440, height: 1000 });
  });

  await teste('Nenhuma exceção JavaScript na página', async () => {
    assert.deepEqual(erros, []);
  });

  if (falhas.length) console.error(`\n${falhas.length} falha(s): ${falhas.join(' | ')}`);
  console.log(`\n${total - falhas.length}/${total} cenários de notificações aprovados. Ingestão simulada; provedor HTTP controlado; não é serviço/modelo real.`);
  console.log(`evidências: ${evidencia}`);
  process.exitCode = falhas.length ? 1 : 0;
} catch (e) {
  console.error('Falha na preparação do teste:', e);
  process.exitCode = 1;
} finally {
  soltarTodos();
  await browser?.close().catch(() => {});
  await app.encerrar().catch(() => {});
  mock.closeAllConnections();
  await new Promise(ok => mock.close(() => ok()));
}
