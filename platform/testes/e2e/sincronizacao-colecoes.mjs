/**
 * Sincronização das coleções entre os módulos da interface — SPEC
 * 2026-12-23-sincronizacao-colecoes-interface.
 *
 * App real (motor e interface no mesmo processo), dados descartáveis e Chromium
 * real. Os vídeos entram direto no banco. Nenhum serviço, modelo ou YouTube
 * real. Evidências (capturas) vão para `CONTEXTFLOW_EVIDENCIAS` ou para a
 * pasta temporária.
 *
 * Execução: `npm run test:e2e:sincronizacao-colecoes`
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
const pasta = mkdtempSync(join(raiz, 'testes/.tmp/sincronizacao-colecoes-'));
const evidencia = resolve(process.env.CONTEXTFLOW_EVIDENCIAS ?? pasta);
mkdirSync(evidencia, { recursive: true });

/* ----------------------------------------------------------------- dados */

const TOTAL = 12;
const dados = Array.from({ length: TOTAL }, (_, i) => {
  const canal = i < 6 ? 'canal-alfa' : 'canal-beta';
  return {
    id: `sc-${String(i).padStart(3, '0')}`,
    youtubeId: `c${String(i).padStart(10, '0')}`,
    titulo: `Vídeo ${String(i).padStart(3, '0')}`,
    canalId: canal,
    canalNome: canal === 'canal-alfa' ? 'Canal Alfa' : 'Canal Beta',
    duracaoSegundos: 60 + i,
    criadoEm: new Date(Date.UTC(2026, 0, 1, i)).toISOString(),
  };
});

const app = criarAplicacao(carregarConfig({ ...process.env, CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste' }));
app.iniciarPersistencia();
{
  const inserir = app.banco.db.prepare(`INSERT INTO videos(id,youtube_id,titulo,canal_id,canal_nome,duracao_segundos,url,miniatura_url,publicado_em,estado,criado_em,atualizado_em)
    VALUES(?,?,?,?,?,?,?,NULL,NULL,'pronto',?,?)`);
  for (const d of dados) inserir.run(d.id, d.youtubeId, d.titulo, d.canalId, d.canalNome, d.duracaoSegundos, `https://youtu.be/${d.youtubeId}`, d.criadoEm, d.criadoEm);
}
await new Promise(ok => app.servidor.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${app.servidor.address().port}`;

/* ------------------------------------------------------------------ teste */

let browser, page;
const falhas = [], erros = [];
let total = 0;
const teste = async (nome, fn) => {
  // `APENAS=trecho` roda só os cenários cujo nome contém o trecho (depuração).
  if (process.env.APENAS && !nome.includes(process.env.APENAS)) return;
  total++;
  try { await fn(); console.log(`PASS ${nome}`); }
  catch (e) {
    falhas.push(nome);
    console.error(`FAIL ${nome}: ${e.stack}`);
    await page.screenshot({ path: join(evidencia, `sincronizacao-colecoes-falha-${total}.png`) }).catch(() => {});
  }
};

try {
  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(p => p && existsSync(p)) ?? undefined;
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', e => erros.push(e.message));
  // `load` só dispara quando o documento é carregado de novo. A troca de hash
  // (`history.replaceState` ao abrir a tela) não é recarregamento.
  let carregamentos = 0;
  page.on('load', () => { carregamentos++; });
  const pedidosDeColecao = [];
  page.on('request', req => {
    const url = new URL(req.url());
    if (url.pathname === '/api/biblioteca' && url.searchParams.has('colecaoId')) {
      pedidosDeColecao.push({
        id: url.searchParams.get('colecaoId'),
        limite: url.searchParams.get('limite'),
        cursor: url.searchParams.get('cursor'),
      });
    }
  });

  /* ---------------------------------------------------------- utilidades */

  /*
   * A árvore usa `window.prompt`/`window.confirm` de propósito. Um único
   * ouvinte responde ao que o cenário programou; um diálogo que ninguém
   * programou é recusado e fica registrado.
   */
  const dialogos = [];
  let respostaProgramada = null;
  page.on('dialog', async d => {
    const r = respostaProgramada;
    respostaProgramada = null;
    dialogos.push({ tipo: d.type(), mensagem: d.message() });
    if (!r) { await d.dismiss(); return; }
    await d.accept(r.texto);
  });
  const responder = (tipo, texto) => { respostaProgramada = { tipo, texto }; };

  const esperarTotal = n => page.waitForFunction(t => {
    const v = document.querySelector('#biblioteca-viewport');
    return v?.dataset.total === String(t) && v.getAttribute('aria-busy') === 'false';
  }, n);
  const esperarContador = (n, resultados) => page.waitForFunction(([n, r]) =>
    document.querySelector('#contador-selecao')?.textContent === `${n} selecionados · ${r} resultados`, [n, resultados]);
  const esperarResultado = texto => page.waitForFunction(t => document.querySelector('#resultado-biblioteca')?.textContent.includes(t), texto);

  /** O que os três lugares mostram agora, lido de uma vez. */
  const retrato = () => page.evaluate(() => {
    const opcoes = id => Object.fromEntries([...document.querySelectorAll(`#${id} option`)].map(o => [o.value, o.textContent]));
    const arvore = Object.fromEntries([...document.querySelectorAll('#arvore-grupos .no-arvore[data-grupo="colecoes"][data-valor]')].map(n => [n.dataset.valor, {
      rotulo: n.querySelector('.rotulo-no').textContent,
      contagem: n.querySelector('.contagem-grupo').textContent,
      ativo: n.classList.contains('ativo'),
    }]));
    return {
      arvore,
      destino: opcoes('colecao-destino'),
      filtro: opcoes('filtro-colecao'),
      modal: opcoes('adicionar-colecao-destino'),
      destinoValor: document.querySelector('#colecao-destino').value,
      filtroValor: document.querySelector('#filtro-colecao').value,
      modalValor: document.querySelector('#adicionar-colecao-destino').value,
      ativos: document.querySelectorAll('#arvore-grupos .no-arvore.ativo').length,
      total: Number(document.querySelector('#biblioteca-viewport').dataset.total),
    };
  });

  /**
   * A coleção aparece (ou some) com o mesmo nome e a mesma contagem na árvore,
   * no bloco "Coleções", no filtro da Biblioteca e na janela "Adicionar link".
   * A janela é lida FECHADA: o clique em "Adicionar link" também atualiza as
   * coleções, e ler depois de abrir não provaria a sincronização.
   */
  const esperarSincronia = (id, { rotulo = null, contagem = null } = {}) => page.waitForFunction(([id, rotulo, contagem]) => {
    const opcao = s => [...document.querySelectorAll(`#${s} option`)].find(o => o.value === id)?.textContent ?? null;
    const no = document.querySelector(`#arvore-grupos .no-arvore[data-grupo="colecoes"][data-valor="${id}"]`);
    if (rotulo === null) return !no && opcao('colecao-destino') === null && opcao('filtro-colecao') === null && opcao('adicionar-colecao-destino') === null;
    const arvore = no && no.querySelector('.rotulo-no').textContent === rotulo && no.querySelector('.contagem-grupo').textContent === String(contagem);
    const biblioteca = opcao('colecao-destino') === `${rotulo} (${contagem})` && opcao('filtro-colecao') === `${rotulo} (${contagem})`;
    return Boolean(arvore && biblioteca && opcao('adicionar-colecao-destino') === rotulo);
  }, [id, rotulo, contagem]);
  const conferir = async (id, esperado) => {
    try { await esperarSincronia(id, esperado); }
    catch (erro) { assert.fail(`coleção ${id} fora de sincronia; retrato: ${JSON.stringify(await retrato())}\n${erro.message}`); }
  };

  /* Árvore lateral */
  const abrirGrupoColecoes = async () => {
    const filhos = page.locator('#arvore-grupos .grupo-arvore[data-grupo="colecoes"] .grupo-filhos');
    if (await filhos.isHidden()) await page.locator('#arvore-grupos .grupo-arvore[data-grupo="colecoes"] .grupo-cabecalho').click();
    await filhos.waitFor({ state: 'visible' });
  };
  const criarNaArvore = async nome => {
    await abrirGrupoColecoes();
    const antes = dialogos.length;
    responder('prompt', nome);
    await page.locator('#arvore-grupos .grupo-arvore[data-grupo="colecoes"] .botao-criar-grupo').click();
    await page.waitForFunction(n => [...document.querySelectorAll('#arvore-grupos .no-arvore[data-grupo="colecoes"][data-valor] .rotulo-no')].some(e => e.textContent === n), nome);
    assert.equal(dialogos.length, antes + 1, 'criar na árvore pede o nome');
    assert.equal(dialogos.at(-1).tipo, 'prompt');
    return idDaColecao(nome);
  };
  const acaoNaArvore = async (id, rotulo, tipo, texto) => {
    await abrirGrupoColecoes();
    const linha = page.locator(`#arvore-grupos .no-linha:has(.no-arvore[data-grupo="colecoes"][data-valor="${id}"])`);
    await linha.locator('details.menu-no > summary').click();
    const antes = dialogos.length;
    responder(tipo, texto);
    await linha.getByRole('menuitem', { name: new RegExp(`^${rotulo}`) }).click();
    assert.equal(dialogos.length, antes + 1, `a ação "${rotulo}" pede confirmação`);
    return dialogos.at(-1);
  };
  const clicarNoNaArvore = async id => {
    await abrirGrupoColecoes();
    await page.locator(`#arvore-grupos .no-arvore[data-grupo="colecoes"][data-valor="${id}"]`).click();
  };

  const linhaDaColecao = id => page.locator(`#arvore-grupos .no-linha:has(.no-arvore[data-grupo="colecoes"][data-valor="${id}"])`);
  const contarPedidos = id => pedidosDeColecao.filter(p => p.id === id).length;

  /** A lista de vídeos é o irmão seguinte da linha do nó, sem outro cache. */
  const titulosDaColecao = id => page.evaluate(id => {
    const no = document.querySelector(`#arvore-grupos .no-arvore[data-grupo="colecoes"][data-valor="${id}"]`);
    const lista = no?.closest('.no-linha')?.nextElementSibling;
    if (!lista?.classList.contains('arvore-videos')) return null;
    return [...lista.querySelectorAll('.no-video .rotulo-no')].map(n => n.textContent);
  }, id);

  const listaDaColecaoExiste = id => page.evaluate(id => {
    const no = document.querySelector(`#arvore-grupos .no-arvore[data-grupo="colecoes"][data-valor="${id}"]`);
    return Boolean(no?.closest('.no-linha')?.nextElementSibling?.classList.contains('arvore-videos'));
  }, id);

  const esperarLista = async (id, esperados) => {
    await page.waitForFunction(([id, esperados]) => {
      const no = document.querySelector(`#arvore-grupos .no-arvore[data-grupo="colecoes"][data-valor="${id}"]`);
      const lista = no?.closest('.no-linha')?.nextElementSibling;
      if (!lista?.classList.contains('arvore-videos')) return false;
      const titulos = [...lista.querySelectorAll('.no-video .rotulo-no')].map(n => n.textContent);
      if (!esperados.length) return !titulos.length && lista.textContent.includes('nenhum vídeo');
      return JSON.stringify(titulos.sort()) === JSON.stringify([...esperados].sort());
    }, [id, esperados]);
  };

  const expandirVideos = async id => {
    await abrirGrupoColecoes();
    const botao = linhaDaColecao(id).locator('.botao-expandir-no');
    if (await botao.getAttribute('aria-expanded') !== 'true') await botao.click();
    await page.waitForFunction(id => {
      const no = document.querySelector(`#arvore-grupos .no-arvore[data-grupo="colecoes"][data-valor="${id}"]`);
      return no?.closest('.no-linha')?.querySelector('.botao-expandir-no')?.getAttribute('aria-expanded') === 'true'
        && no.closest('.no-linha')?.nextElementSibling?.classList.contains('arvore-videos');
    }, id);
  };

  const recolherVideos = async id => {
    const botao = linhaDaColecao(id).locator('.botao-expandir-no');
    if (await botao.getAttribute('aria-expanded') === 'true') await botao.click();
    await page.waitForFunction(id => {
      const no = document.querySelector(`#arvore-grupos .no-arvore[data-grupo="colecoes"][data-valor="${id}"]`);
      return no?.closest('.no-linha')?.querySelector('.botao-expandir-no')?.getAttribute('aria-expanded') === 'false'
        && !no.closest('.no-linha')?.nextElementSibling?.classList.contains('arvore-videos');
    }, id);
  };

  /** Id de uma coleção pelo rótulo do nó (só nós de coleção, não os vídeos). */
  const idDaColecao = nome => page.evaluate(n => [...document.querySelectorAll('#arvore-grupos .no-arvore[data-grupo="colecoes"][data-valor]')].find(x => x.querySelector('.rotulo-no').textContent === n)?.dataset.valor, nome);

  /* Biblioteca */
  const marcar = id => page.locator(`#corpo-biblioteca tr[data-id="${id}"] input[type="checkbox"]`).check();
  const abrirColecoes = async () => {
    if (await page.locator('#abrir-colecoes').isVisible()) {
      await page.locator('#abrir-colecoes').click();
      await page.locator('#bloco-colecoes').waitFor({ state: 'visible' });
    }
  };
  const abrirFiltros = async () => {
    if (await page.locator('#painel-filtros').isHidden()) await page.locator('#abrir-filtros').click();
    await page.locator('#painel-filtros').waitFor({ state: 'visible' });
  };
  const filtrarPorColecao = async (id, total) => {
    await abrirFiltros();
    await page.locator('#filtro-colecao').selectOption(id);
    await esperarTotal(total);
  };
  /** Cada cenário que marca linhas começa sem filtro de coleção. */
  const voltarParaTudo = async () => {
    if (await page.locator('#filtro-colecao').inputValue() !== '') {
      await abrirFiltros();
      await page.locator('#filtro-colecao').selectOption('');
      await esperarTotal(TOTAL);
    }
  };
  const limparSelecao = async resultados => {
    // Depois de uma ação em lote a seleção já sai desmarcada: o botão fica
    // visível, porém desativado.
    const botao = page.locator('#limpar-selecao');
    if (await botao.isVisible() && await botao.isEnabled()) await botao.click();
    await esperarContador(0, resultados);
  };
  /** O bloco "Coleções" vive no grupo de lote, que só aparece com seleção. */
  const criarNoBloco = async nome => {
    if (await page.locator('#grupo-lote').isHidden()) {
      await marcar(dados[0].id);
      await page.locator('#grupo-lote').waitFor({ state: 'visible' });
    }
    await abrirColecoes();
    await page.locator('#nova-colecao').click();
    await page.locator('#nome-colecao').fill(nome);
    await page.locator('#formulario-colecao button[type=submit]').click();
    await page.waitForFunction(n => [...document.querySelectorAll('#colecao-destino option')].some(o => o.textContent.startsWith(n)), nome);
    return page.evaluate(n => [...document.querySelectorAll('#colecao-destino option')].find(o => o.textContent.startsWith(n)).value, nome);
  };
  /** Adiciona os vídeos marcados à coleção e espera a sincronização. */
  const adicionarSelecionados = async (id, quantidade) => {
    await abrirColecoes();
    await page.locator('#colecao-destino').selectOption(id);
    await page.locator('#adicionar-colecao').click();
    await esperarResultado(`${quantidade} IDs processados`);
  };
  /** Escolhe o destino na janela "Adicionar link" e fecha (o valor fica). */
  const escolherDestinoNaJanela = async id => {
    await page.locator('#abrir-adicionar-link').click();
    await page.locator('#dialogo-adicionar').waitFor({ state: 'visible' });
    await page.locator('#adicionar-colecao-destino').selectOption(id);
    await page.locator('#fechar-adicionar').click();
    await page.locator('#dialogo-adicionar').waitFor({ state: 'hidden' });
  };
  const subLinha = id => page.locator(`#corpo-biblioteca tr[data-id="${id}"] .video-sub`).textContent();

  await page.goto(base + '/#biblioteca');
  await page.locator('#corpo-biblioteca tr[data-id]').first().waitFor();
  await esperarTotal(TOTAL);
  // Marcador de sessão: qualquer F5 apaga esta variável.
  await page.evaluate(() => { window.__semF5 = true; });

  await teste('Estado inicial: nenhum lugar mostra coleção', async () => {
    const r = await retrato();
    assert.deepEqual(r.arvore, {});
    assert.deepEqual(Object.values(r.destino), ['Escolha uma coleção']);
    assert.deepEqual(Object.values(r.filtro), ['Todas']);
    assert.deepEqual(Object.values(r.modal), ['Biblioteca principal (sem coleção)']);
    assert.equal(r.total, TOTAL);
  });

  await teste('Criar no bloco "Coleções" aparece na árvore, no filtro e na janela "Adicionar link"', async () => {
    const id = await criarNoBloco('Do bloco');
    await conferir(id, { rotulo: 'Do bloco', contagem: 0 });
    const r = await retrato();
    assert.equal(r.destinoValor, id, 'a coleção criada vira o destino');
    assert.equal(r.filtro[id], 'Do bloco (0)');
    assert.equal(r.modal[id], 'Do bloco', 'a janela já está atualizada antes de abrir');
    await page.screenshot({ path: join(evidencia, 'sincronizacao-colecoes-01-bloco.png') });
  });

  await teste('Criar na árvore aparece no bloco "Coleções", no filtro e na janela', async () => {
    const antes = await retrato();
    const id = await criarNaArvore('Da árvore');
    await conferir(id, { rotulo: 'Da árvore', contagem: 0 });
    const r = await retrato();
    assert.equal(r.destino[id], 'Da árvore (0)');
    assert.equal(r.filtro[id], 'Da árvore (0)');
    assert.equal(r.modal[id], 'Da árvore');
    assert.equal(r.destinoValor, antes.destinoValor, 'o destino escolhido continua');
  });

  await teste('Renomear na árvore troca o nome no bloco, no filtro e na janela e mantém o valor escolhido', async () => {
    const id = await criarNaArvore('Para renomear');
    await conferir(id, { rotulo: 'Para renomear', contagem: 0 });
    // Os três seletores passam a apontar para esta coleção.
    await abrirColecoes();
    await page.locator('#colecao-destino').selectOption(id);
    await filtrarPorColecao(id, 0);
    await escolherDestinoNaJanela(id);
    assert.equal((await retrato()).modalValor, id);

    const dialogo = await acaoNaArvore(id, 'Renomear', 'prompt', 'Renomeada');
    assert.equal(dialogo.tipo, 'prompt');
    await conferir(id, { rotulo: 'Renomeada', contagem: 0 });
    const r = await retrato();
    assert.equal(r.arvore[id].rotulo, 'Renomeada');
    assert.equal(r.destino[id], 'Renomeada (0)');
    assert.equal(r.filtro[id], 'Renomeada (0)');
    assert.equal(r.modal[id], 'Renomeada');
    assert.equal(r.destinoValor, id, 'destino preservado');
    assert.equal(r.filtroValor, id, 'filtro preservado');
    assert.equal(r.modalValor, id, 'destino da janela preservado');
    const chips = await page.locator('#chips-filtros').textContent();
    assert.match(chips, /Coleção: Renomeada/, 'o chip do filtro mostra o nome novo');
    assert.doesNotMatch(chips, /Para renomear/, 'e não o antigo');
    await page.screenshot({ path: join(evidencia, 'sincronizacao-colecoes-02-renomeada.png') });

    await abrirFiltros();
    await page.locator('#filtro-colecao').selectOption('');
    await esperarTotal(TOTAL);
  });

  await teste('Adicionar vídeos: contagem e lista expandida acompanham sem F5', async () => {
    const id = await criarNaArvore('Dos vídeos');
    await conferir(id, { rotulo: 'Dos vídeos', contagem: 0 });
    await voltarParaTudo();
    await expandirVideos(id);
    await esperarLista(id, []);
    for (const video of dados.slice(0, 3)) await marcar(video.id);
    await esperarContador(3, TOTAL);
    await adicionarSelecionados(id, 3);
    await conferir(id, { rotulo: 'Dos vídeos', contagem: 3 });
    await esperarLista(id, ['Vídeo 000', 'Vídeo 001', 'Vídeo 002']);
    assert.match(await subLinha('sc-000'), /1 coleção/, 'a linha mostra o vínculo');
    assert.match(await subLinha('sc-003'), /^c0000000003$/, 'quem ficou de fora não mostra coleção');
    await limparSelecao(TOTAL);
  });

  await teste('Retirar vídeos: contagem igual nos dois lugares e a lista filtrada acompanha', async () => {
    const id = await idDaColecao('Dos vídeos');
    await filtrarPorColecao(id, 3);
    await marcar('sc-000');
    await esperarContador(1, 3);
    await esperarLista(id, ['Vídeo 000', 'Vídeo 001', 'Vídeo 002']);
    await abrirColecoes();
    await page.locator('#desvincular-colecao').click();
    await esperarResultado('1 IDs processados');
    await conferir(id, { rotulo: 'Dos vídeos', contagem: 2 });
    await esperarLista(id, ['Vídeo 001', 'Vídeo 002']);
    await esperarTotal(2);
    assert.equal(await page.locator('#corpo-biblioteca tr[data-id="sc-000"]').count(), 0, 'o vídeo retirado sai da lista filtrada');
  });

  await teste('Esvaziar pela árvore: contagem zera nos dois lugares e a lista filtrada esvazia', async () => {
    const id = await idDaColecao('Dos vídeos');
    const dialogo = await acaoNaArvore(id, 'Esvaziar coleção', 'confirm');
    assert.equal(dialogo.tipo, 'confirm');
    assert.match(dialogo.mensagem, /Os 2 vídeos saem da coleção/);
    await conferir(id, { rotulo: 'Dos vídeos', contagem: 0 });
    await esperarLista(id, []);
    await esperarTotal(0);
    const r = await retrato();
    assert.equal(r.filtroValor, id, 'a coleção continua existindo: o filtro fica');
    await page.screenshot({ path: join(evidencia, 'sincronizacao-colecoes-03-esvaziada.png') });

    await abrirFiltros();
    await page.locator('#filtro-colecao').selectOption('');
    await esperarTotal(TOTAL);
    assert.doesNotMatch(await subLinha('sc-001'), /coleção/, 'a linha não mostra mais o vínculo');
  });

  await teste('Excluir a coleção selecionada na árvore: some dos três seletores, limpa filtro e marcação', async () => {
    const id = await criarNaArvore('Para excluir');
    await conferir(id, { rotulo: 'Para excluir', contagem: 0 });
    await voltarParaTudo();
    for (const video of dados.slice(6, 8)) await marcar(video.id);
    await esperarContador(2, TOTAL);
    await adicionarSelecionados(id, 2);
    await conferir(id, { rotulo: 'Para excluir', contagem: 2 });
    await limparSelecao(TOTAL);
    await escolherDestinoNaJanela(id);

    await clicarNoNaArvore(id);
    await esperarTotal(2);
    await esperarLista(id, ['Vídeo 006', 'Vídeo 007']);
    const pedidosAntesExclusao = contarPedidos(id);
    const antes = await retrato();
    assert.equal(antes.filtroValor, id, 'o nó da árvore filtra a lista');
    assert.equal(antes.arvore[id].ativo, true, 'o nó fica marcado');
    assert.equal(antes.destinoValor, id);
    assert.equal(antes.modalValor, id);

    const dialogo = await acaoNaArvore(id, 'Excluir coleção', 'confirm');
    assert.match(dialogo.mensagem, /os vídeos, suas transcrições e resumos continuam na biblioteca/i);
    await conferir(id);
    await esperarTotal(TOTAL);
    const r = await retrato();
    assert.equal(r.filtroValor, '', 'filtro limpo');
    assert.equal(r.destinoValor, '', 'destino limpo');
    assert.equal(r.modalValor, '', 'destino da janela limpo');
    assert.equal(r.ativos, 0, 'nenhum nó marcado');
    assert.equal(r.total, TOTAL, 'a lista volta a mostrar tudo');
    assert.equal(contarPedidos(id), pedidosAntesExclusao, 'a coleção excluída não é relida');
    assert.doesNotMatch(await subLinha('sc-006'), /coleção/, 'a linha não mostra mais o vínculo');
    await page.screenshot({ path: join(evidencia, 'sincronizacao-colecoes-04-excluida.png') });
  });

  await teste('Excluir a coleção do filtro escolhido só pelo seletor: o filtro cai e a lista volta a mostrar tudo', async () => {
    const id = await criarNaArvore('Só pelo filtro');
    await conferir(id, { rotulo: 'Só pelo filtro', contagem: 0 });
    await voltarParaTudo();
    await marcar('sc-011');
    await esperarContador(1, TOTAL);
    await adicionarSelecionados(id, 1);
    await conferir(id, { rotulo: 'Só pelo filtro', contagem: 1 });
    await limparSelecao(TOTAL);

    await filtrarPorColecao(id, 1);
    const antes = await retrato();
    assert.equal(antes.filtroValor, id);
    assert.equal(antes.ativos, 0, 'a árvore não tem nó marcado');

    await acaoNaArvore(id, 'Excluir coleção', 'confirm');
    await conferir(id);
    await esperarTotal(TOTAL);
    const r = await retrato();
    assert.equal(r.filtroValor, '', 'o filtro que ficou sem coleção cai para "Todas"');
    assert.equal(r.total, TOTAL);
    assert.equal(r.ativos, 0);
  });

  await teste('Nó recolhido preserva o cache e não faz requisição ao mudar vínculos', async () => {
    const id = await criarNaArvore('Recolhida');
    await conferir(id, { rotulo: 'Recolhida', contagem: 0 });
    await voltarParaTudo();
    await expandirVideos(id);
    await esperarLista(id, []);
    await recolherVideos(id);
    const pedidosAntes = contarPedidos(id);

    await marcar(dados[9].id);
    await esperarContador(1, TOTAL);
    await adicionarSelecionados(id, 1);
    await conferir(id, { rotulo: 'Recolhida', contagem: 1 });
    assert.equal(contarPedidos(id), pedidosAntes, 'nenhuma leitura para o nó recolhido');
    assert.equal(await listaDaColecaoExiste(id), false, 'a lista continua fechada');
    await limparSelecao(TOTAL);
  });

  await teste('Resposta atrasada não repõe a lista depois de uma nova invalidação', async () => {
    const id = await criarNaArvore('Corrida da lista');
    await conferir(id, { rotulo: 'Corrida da lista', contagem: 0 });
    await voltarParaTudo();
    for (const video of dados.slice(0, 2)) await marcar(video.id);
    await esperarContador(2, TOTAL);
    await adicionarSelecionados(id, 2);
    await conferir(id, { rotulo: 'Corrida da lista', contagem: 2 });
    await limparSelecao(TOTAL);
    await expandirVideos(id);
    await esperarLista(id, ['Vídeo 000', 'Vídeo 001']);

    let liberar;
    const liberacao = new Promise(resolve => { liberar = resolve; });
    let avisarRetida;
    const retida = new Promise(resolve => { avisarRetida = resolve; });
    let avisarConcluida;
    const concluida = new Promise(resolve => { avisarConcluida = resolve; });
    let requisicaoAntiga;
    let pedidos = 0;
    const rota = '**/api/biblioteca?*';
    await page.route(rota, async route => {
      const url = new URL(route.request().url());
      if (url.searchParams.get('colecaoId') !== id || url.searchParams.get('limite') !== '50') {
        await route.continue();
        return;
      }
      pedidos++;
      if (pedidos > 1) {
        await route.continue();
        return;
      }
      requisicaoAntiga = route.request();
      const resposta = await route.fetch();
      const corpo = await resposta.body();
      avisarRetida();
      await liberacao;
      await route.fulfill({ status: resposta.status(), headers: resposta.headers(), body: corpo });
      avisarConcluida();
    });

    try {
      await marcar(dados[2].id);
      await esperarContador(1, TOTAL);
      await adicionarSelecionados(id, 1);
      await retida;

      // Esvazia enquanto a primeira recarga está retida: a segunda carga deve
      // vencer e a resposta antiga, com três vídeos, não pode reaparecer.
      const dialogo = await acaoNaArvore(id, 'Esvaziar coleção', 'confirm');
      assert.match(dialogo.mensagem, /Os 3 vídeos saem da coleção/);
      await esperarLista(id, []);
      await page.waitForFunction(() => document.querySelector('#arvore-aviso')?.textContent.includes('3 vídeo(s) removido(s)'));

      const terminoAntigo = page.waitForEvent('requestfinished', { predicate: req => req === requisicaoAntiga });
      liberar();
      await terminoAntigo;
      await concluida;
      await esperarLista(id, []);
      assert.equal(pedidos, 2, 'as duas invalidações geraram somente as duas cargas');
    } finally {
      liberar();
      await page.unroute(rota).catch(() => {});
    }
  });

  await teste('Nenhum recarregamento da página e nenhuma exceção JavaScript', async () => {
    assert.equal(await page.evaluate(() => window.__semF5), true, 'a página não foi recarregada');
    assert.equal(carregamentos, 1, 'um único carregamento do documento');
    assert.deepEqual(erros, []);
  });

  console.log(`\n${total - falhas.length}/${total} cenários de sincronização de coleções aprovados. Vídeos inseridos direto no banco; não é serviço/modelo real.`);
  console.log(`evidências: ${evidencia}`);
} finally {
  await browser?.close();
  await app.encerrar();
}
process.exit(falhas.length ? 1 : 0);
