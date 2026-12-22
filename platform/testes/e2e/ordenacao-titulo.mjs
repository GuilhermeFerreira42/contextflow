/**
 * Ordenação por título no cabeçalho "Vídeo" (SPEC f6-ajustes-ordem-ordenacao-situacao, item 2)
 * em Chromium real via Playwright.
 *
 * Aplicação e SQLite descartáveis; vídeos entram direto no banco. Nenhum
 * serviço, modelo ou YouTube real. Evidências (capturas) vão para
 * `CONTEXTFLOW_EVIDENCIAS` ou para a pasta temporária.
 *
 * Execução: `npm run test:e2e:ordenacao-titulo`
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { chromium } from 'playwright';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
mkdirSync(join(raiz, 'testes/.tmp'), { recursive: true });
const pasta = mkdtempSync(join(raiz, 'testes/.tmp/ordenacao-titulo-'));
const evidencia = resolve(process.env.CONTEXTFLOW_EVIDENCIAS ?? pasta);
mkdirSync(evidencia, { recursive: true });

/* ----------------------------------------------------------------- dados */

const TOTAL = 620;      // mais de uma página: a grade carrega 500 por vez
const DO_CANAL = 520;   // o recorte por canal também tem mais de uma página
const dados = [];
for (let i = 0; i < TOTAL; i++) {
  // O título é uma permutação do índice: a ordem de criação não é a do título.
  const numero = (i * 197) % TOTAL;
  dados.push({
    id: `tit-${String(i).padStart(3, '0')}`,
    youtubeId: `t${String(i).padStart(10, '0')}`,
    titulo: `Vídeo ${String(numero).padStart(3, '0')}`,
    canalId: i < DO_CANAL ? 'canal-alfa' : 'canal-beta',
    canalNome: i < DO_CANAL ? 'Canal Alfa' : 'Canal Beta',
    duracaoSegundos: 60 + (i * 37) % 900,
    criadoEm: new Date(Date.UTC(2026, 0, 1 + (i * 7) % 28, (i * 13) % 24, (i * 29) % 60)).toISOString(),
  });
}
const porId = id => dados.find(d => d.id === id);
/** Títulos só diferem nos dígitos: a ordem de texto é a do motor (`COLLATE NOCASE`). */
const porTitulo = (a, b) => (a.titulo < b.titulo ? -1 : a.titulo > b.titulo ? 1 : 0);
const ordemTitulo = (lista, direcao) => {
  const ids = [...lista].sort(porTitulo).map(d => d.id);
  return direcao === 'asc' ? ids : ids.reverse();
};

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
/** Ordem completa que o motor devolve, página por página. */
const ordemDaApi = async parametros => {
  const ids = [];
  for (let cursor = null; ;) {
    const q = new URLSearchParams({ limite: '500', ...parametros });
    if (cursor) q.set('cursor', cursor);
    const pagina = await req(`/api/biblioteca?${q}`);
    ids.push(...pagina.itens.map(v => v.id));
    cursor = pagina.proximoCursor;
    if (!cursor) break;
  }
  return ids;
};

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
  catch (e) { falhas.push(nome); console.error(`FAIL ${nome}: ${e.stack}`); await page.screenshot({ path: join(evidencia, `ordenacao-titulo-falha-${total}.png`) }).catch(() => {}); }
  finally { await page.setViewportSize({ width: 1440, height: 1000 }).catch(() => {}); }
};

try {
  const executavel = [process.env.CHROME_BIN, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
  browser = await chromium.launch({ executablePath: executavel, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', hasTouch: true });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => erros.push(e.message));

  /* ---------------------------------------------------------- utilidades */

  /** Biblioteca em estado limpo: ordem e ordenação padrão, sem herdar o cenário anterior. */
  const irParaBiblioteca = async () => {
    await page.goto(base + '/#biblioteca');
    await page.evaluate(() => {
      localStorage.removeItem('contextflow.biblioteca.visual');
      sessionStorage.removeItem('contextflow.biblioteca.ordem');
    });
    await page.reload();
    await page.locator('#corpo-biblioteca tr[data-id]').first().waitFor();
    await page.waitForFunction(() => document.querySelector('#biblioteca-viewport')?.getAttribute('aria-busy') === 'false');
  };
  const esperarTotal = n => page.waitForFunction(t => {
    const v = document.querySelector('#biblioteca-viewport');
    return v?.dataset.total === String(t) && v.getAttribute('aria-busy') === 'false';
  }, n);
  const primeiroId = () => page.locator('#corpo-biblioteca tr[data-id]').first().getAttribute('data-id');
  const clicarCabecalho = async (nome, fracao) => {
    const r = await page.locator(`th[data-coluna="${nome}"]`).boundingBox();
    await page.mouse.click(r.x + r.width * fracao, r.y + r.height / 2);
  };
  /** Executa a ação que recarrega a lista e espera a consulta e a primeira linha. */
  const ordenar = async (acao, primeiro) => {
    const resposta = page.waitForResponse(r => r.url().includes('/api/biblioteca?') && r.status() === 200);
    await acao();
    await resposta;
    await page.waitForFunction(id => {
      const v = document.querySelector('#biblioteca-viewport');
      return v?.getAttribute('aria-busy') === 'false' && document.querySelector('#corpo-biblioteca tr[data-id]')?.dataset.id === id;
    }, primeiro);
  };
  /** Seta visível, na direção certa, com `aria-sort` e `data-ordenacao-direcao`. */
  const conferirSeta = async (campo, direcao) => {
    const th = page.locator(`th[data-ordenacao="${campo}"]`);
    const alvo = direcao === 'asc' ? 'none' : 'matrix(-1, 0, 0, -1, 0, 0)';
    await page.waitForFunction(([c, t]) => {
      const el = document.querySelector(`th[data-ordenacao="${c}"] .seta-ordenacao`);
      return getComputedStyle(el).opacity === '1' && getComputedStyle(el).transform === t;
    }, [campo, alvo]);
    assert.equal(await th.getAttribute('aria-sort'), direcao === 'asc' ? 'ascending' : 'descending');
    assert.equal(await th.getAttribute('data-ordenacao-direcao'), direcao);
    assert.equal(await page.locator('th.ordenado').count(), 1, 'só uma coluna ordenada');
    const estilo = await th.locator('.seta-ordenacao').evaluate(el => {
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      return { largura: r.width, altura: r.height, texto: el.textContent };
    });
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
    const pintadas = porLinha.map((n, y) => [y, n]).filter(([, n]) => n > 0);
    assert.ok(pintadas.length >= 3, `linhas pintadas: ${JSON.stringify(porLinha)}`);
    const [, nTopo] = pintadas[0], [, nBase] = pintadas.at(-1);
    if (direcao === 'asc') assert.ok(nBase > nTopo, `crescente aponta para cima: ${JSON.stringify(porLinha)}`);
    else assert.ok(nTopo > nBase, `decrescente aponta para baixo: ${JSON.stringify(porLinha)}`);
  };
  /** Rola até o fim: a grade carrega a página seguinte e a última linha é a última do conjunto. */
  const irAoFim = async (ultimoId, totalDoConjunto) => {
    await page.evaluate(() => { const v = document.querySelector('#biblioteca-viewport'); v.scrollTop = v.scrollHeight; });
    await page.waitForFunction(t => document.querySelector('#biblioteca-viewport').dataset.carregados === String(t), totalDoConjunto);
    await page.waitForFunction(id => [...document.querySelectorAll('#corpo-biblioteca tr[data-id]')].at(-1)?.dataset.id === id, ultimoId);
  };
  const doisQuadros = () => page.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))));
  const idsDesenhados = () => page.evaluate(() => [...document.querySelectorAll('#corpo-biblioteca tr[data-id]')].map(tr => tr.dataset.id));
  /**
   * Rola até a linha `indice` e devolve a janela desenhada. A janela começa
   * poucas linhas acima da posição pedida. Se um redesenho já agendado tiver
   * congelado a posição anterior (comportamento existente do virtualizador:
   * `agendar` congela a posição do primeiro evento), um novo evento de scroll
   * redesenha; é o que um usuário faz ao continuar rolando.
   */
  const irPara = async (indice, esperada) => {
    await page.evaluate(i => { document.querySelector('#biblioteca-viewport').scrollTop = i * 136; }, indice);
    for (let tentativa = 0; ; tentativa++) {
      await doisQuadros();
      const ids = await idsDesenhados();
      const inicio = esperada.indexOf(ids[0]);
      if (inicio >= 0 && inicio <= indice && inicio >= indice - 3) return { ids, inicio };
      if (tentativa >= 4) assert.fail(`a janela não assentou na linha ${indice}: primeira linha ${ids[0]} (índice ${inicio})`);
      await page.evaluate(t => { document.querySelector('#biblioteca-viewport').scrollTop += (t % 2 ? -1 : 1); }, tentativa);
    }
  };
  /**
   * Percorre o conjunto de 20 em 20 linhas e confere, em cada parada, que as
   * linhas desenhadas são exatamente o trecho correspondente da ordem
   * esperada — é o que prova que a ordenação vale para o conjunto inteiro
   * antes da paginação, e não só para as linhas já carregadas.
   */
  const conferirOrdemAoRolar = async (esperada) => {
    // Só até onde a lista ainda consegue rolar: mais adiante o scroll é
    // limitado pela extensão da lista e a janela seria a mesma duas vezes.
    const maximo = await page.evaluate(() => { const v = document.querySelector('#biblioteca-viewport'); return v.scrollHeight - v.clientHeight; });
    const ultimoIndice = Math.min(esperada.length - 1, Math.floor((maximo - 38) / 136));
    let anterior = -1;
    for (let indice = 0; indice <= ultimoIndice; indice += 20) {
      const { ids, inicio } = await irPara(indice, esperada);
      assert.ok(inicio > anterior, `a janela avançou na ordem esperada (${inicio} > ${anterior})`);
      assert.deepEqual(ids, esperada.slice(inicio, inicio + ids.length), `trecho a partir de ${indice}`);
      anterior = inicio;
    }
  };
  const ordemCabecalho = () => page.evaluate(() => [...document.querySelectorAll('.tabela-biblioteca thead th')].map(th => th.dataset.coluna ?? 'selecao'));
  const larguraColuna = nome => page.locator(`th[data-coluna="${nome}"]`).evaluate(el => Math.round(el.getBoundingClientRect().width));

  const asc = ordemTitulo(dados, 'asc');
  const desc = ordemTitulo(dados, 'desc');
  const doCanal = dados.filter(d => d.canalId === 'canal-alfa');
  assert.equal(doCanal.length, DO_CANAL);

  /* ------------------------------------------------------------- cenários */

  await teste('Cabeçalho "Vídeo": qualquer ponto da célula ordena; a divisória não intercepta; seta e aria-sort nas duas direções', async () => {
    await irParaBiblioteca();
    const padrao = await ordemDaApi({});
    assert.equal(await primeiroId(), padrao[0]);
    assert.equal(await page.locator('th[data-ordenacao="titulo"]').getAttribute('aria-sort'), 'none');

    // Geometria: o botão cobre a célula até antes da divisória; nada fica por cima dele.
    const geo = await page.evaluate(() => {
      const th = document.querySelector('th[data-coluna="titulo"]');
      const botao = th.querySelector('button');
      const divisoria = th.querySelector('[role="separator"]');
      const t = th.getBoundingClientRect(), b = botao.getBoundingClientRect(), d = divisoria.getBoundingClientRect();
      const y = t.top + t.height / 2;
      const amostras = [];
      for (let x = t.left + 1; x <= d.left - 1; x += 6) {
        const e = document.elementFromPoint(x, y);
        amostras.push(Boolean(e) && (e === botao || botao.contains(e)));
      }
      return { th: [t.left, t.width, t.height], botao: [b.left, b.width, b.height], divisoria: [d.left, d.width],
        amostras, naDivisoria: document.elementFromPoint(d.left + d.width / 2, y) === divisoria };
    });
    assert.ok(geo.amostras.length >= 40, `pontos amostrados: ${geo.amostras.length}`);
    assert.ok(geo.amostras.every(Boolean), 'todos os pontos antes da divisória chegam ao botão de ordenação');
    assert.equal(geo.naDivisoria, true, 'a divisória continua sendo a divisória');
    assert.ok(geo.botao[0] <= geo.th[0] + 1, 'o botão começa na borda da célula');
    assert.ok(geo.botao[0] + geo.botao[1] <= geo.divisoria[0] + 0.5, 'o botão termina antes da divisória');
    assert.equal(Math.round(geo.botao[2]), 38, 'o botão ocupa a altura do cabeçalho');

    // 1º clique (sobre a palavra): A–Z.
    await ordenar(() => clicarCabecalho('titulo', 0.07), asc[0]);
    await conferirSeta('titulo', 'asc');
    await page.screenshot({ path: join(evidencia, 'ordenacao-titulo-01-asc.png') });
    // 2º clique (área vazia da célula): Z–A.
    await ordenar(() => clicarCabecalho('titulo', 0.6), desc[0]);
    await conferirSeta('titulo', 'desc');
    await page.screenshot({ path: join(evidencia, 'ordenacao-titulo-02-desc.png') });
    // 3º clique (junto da divisória, sem alcançá-la): A–Z de novo.
    const antes = await page.locator('th[data-coluna="titulo"]').boundingBox();
    const divisor = await page.locator('th[data-coluna="titulo"] [role="separator"]').boundingBox();
    await ordenar(() => page.mouse.click(divisor.x - 4, antes.y + antes.height / 2), asc[0]);
    await conferirSeta('titulo', 'asc');

    // Clique na divisória: redimensiona (sem mover, nada muda) e NÃO ordena.
    let pedidos = 0;
    const conta = r => { if (r.url().includes('/api/biblioteca?') && r.method() === 'GET') pedidos++; };
    page.on('request', conta);
    const largura = await larguraColuna('titulo');
    await page.mouse.click(divisor.x + divisor.width / 2, divisor.y + divisor.height / 2);
    await page.waitForTimeout(300);
    page.off('request', conta);
    assert.equal(pedidos, 0, 'clicar na divisória não recarrega a lista');
    assert.equal(await page.locator('th[data-ordenacao="titulo"]').getAttribute('aria-sort'), 'ascending', 'a ordenação não mudou');
    assert.equal(await larguraColuna('titulo'), largura, 'a largura não mudou');
    assert.equal(await primeiroId(), asc[0]);

    // Teclado: Enter e Espaço no botão também alternam.
    await page.locator('th[data-ordenacao="titulo"] button').focus();
    await ordenar(() => page.keyboard.press('Enter'), desc[0]);
    await conferirSeta('titulo', 'desc');
    await ordenar(() => page.keyboard.press('Space'), asc[0]);
    await conferirSeta('titulo', 'asc');
  });

  await teste('Ordena o conjunto filtrado inteiro antes de paginar (mais de uma página) nas duas direções; seleção e filtros preservados', async () => {
    await irParaBiblioteca();
    await page.locator('#abrir-filtros').click();
    await page.locator('#filtro-canal').selectOption('canal-alfa');
    await esperarTotal(DO_CANAL);
    assert.ok(DO_CANAL > 500, 'o recorte tem mais de uma página');

    // Duas linhas marcadas antes de ordenar.
    const ids = await page.evaluate(() => [...document.querySelectorAll('#corpo-biblioteca tr[data-id]')].slice(0, 2).map(tr => tr.dataset.id));
    for (const id of ids) await page.locator(`#corpo-biblioteca tr[data-id="${id}"] input[type="checkbox"]`).check();
    // `textContent`, não `innerText`: a barra compacta por medição e, com os
    // botões "Copiar" e "Exportar" (SPEC 2026-12-22), pode chegar ao nível 4,
    // que esconde "· N resultados" — o valor continua no texto do contador.
    assert.match(await page.locator('#contador-selecao').textContent(), new RegExp(`^2 selecionados · ${DO_CANAL} resultados`));

    const ascCanal = ordemTitulo(doCanal, 'asc');
    const descCanal = ordemTitulo(doCanal, 'desc');
    assert.deepEqual(await ordemDaApi({ canalId: 'canal-alfa', ordenacao: 'titulo', ordenacaoDirecao: 'asc' }), ascCanal);
    assert.deepEqual(await ordemDaApi({ canalId: 'canal-alfa', ordenacao: 'titulo', ordenacaoDirecao: 'desc' }), descCanal);
    assert.notEqual(ascCanal[0], descCanal[0]);

    await ordenar(() => clicarCabecalho('titulo', 0.5), ascCanal[0]);
    await conferirSeta('titulo', 'asc');
    await conferirOrdemAoRolar(ascCanal);
    await irAoFim(ascCanal.at(-1), DO_CANAL);
    const caudaAsc = await page.evaluate(() => [...document.querySelectorAll('#corpo-biblioteca tr[data-id]')].map(tr => tr.dataset.id));
    assert.deepEqual(caudaAsc, ascCanal.slice(ascCanal.length - caudaAsc.length), 'o fim da lista é o fim da ordem esperada');
    assert.equal(await page.locator('#corpo-biblioteca tr[data-id]').last().locator('.titulo-video').innerText(), porId(ascCanal.at(-1)).titulo);

    await ordenar(() => clicarCabecalho('titulo', 0.5), descCanal[0]);
    await conferirSeta('titulo', 'desc');
    await conferirOrdemAoRolar(descCanal);
    await irAoFim(descCanal.at(-1), DO_CANAL);
    const caudaDesc = await page.evaluate(() => [...document.querySelectorAll('#corpo-biblioteca tr[data-id]')].map(tr => tr.dataset.id));
    assert.deepEqual(caudaDesc, descCanal.slice(descCanal.length - caudaDesc.length), 'o fim da lista é o fim da ordem esperada');
    await page.screenshot({ path: join(evidencia, 'ordenacao-titulo-03-fim-desc.png') });

    // Filtros e seleção continuam como estavam.
    assert.equal(await page.locator('#filtro-canal').inputValue(), 'canal-alfa');
    assert.deepEqual(await page.locator('#chips-filtros .chip-texto').allInnerTexts(), ['Canal: Canal Alfa']);
    assert.match(await page.locator('#contador-selecao').textContent(), new RegExp(`^2 selecionados · ${DO_CANAL} resultados`));
    // As linhas marcadas mudaram de lugar na ordem; em cada uma delas a marca continua.
    for (const id of ids) {
      await irPara(descCanal.indexOf(id), descCanal);
      assert.equal(await page.locator(`#corpo-biblioteca tr[data-id="${id}"]`).evaluate(tr => tr.classList.contains('selecionada')), true, `linha ${id} continua marcada`);
      assert.equal(await page.locator(`#corpo-biblioteca tr[data-id="${id}"] input[type="checkbox"]`).isChecked(), true);
    }

    // Busca soma ao recorte; a ordenação vale para o conjunto filtrado.
    await page.locator('#busca').fill('Vídeo 1');
    const comBusca = ordemTitulo(doCanal.filter(d => d.titulo.includes('Vídeo 1')), 'asc');
    await esperarTotal(comBusca.length);
    await ordenar(() => clicarCabecalho('titulo', 0.5), comBusca[0]);
    await conferirSeta('titulo', 'asc');
    assert.equal(await page.locator('#contador').innerText(), `${comBusca.length} vídeos`);
    await page.locator('#limpar-selecao').click();
  });

  await teste('Independência: ordenar, mover colunas e redimensionar não se desfazem; outras colunas continuam ordenando', async () => {
    await irParaBiblioteca();
    await ordenar(() => clicarCabecalho('titulo', 0.5), asc[0]);
    await ordenar(() => clicarCabecalho('titulo', 0.5), desc[0]);

    // Mover a coluna Canal para o início (painel Visualização).
    await page.locator('#abrir-colunas').click();
    await page.locator('#painel-colunas').waitFor({ state: 'visible' });
    await page.locator('#colunas-lista [data-coluna-item="canal"] [data-direcao="cima"]').click();
    await page.locator('#fechar-visualizacao').click();
    assert.deepEqual(await ordemCabecalho(), ['selecao', 'canal', 'titulo', 'duracao', 'adicionado', 'estado', 'resumo', 'resumo-em', 'resumo-estado']);
    assert.equal(await page.locator('th[data-ordenacao="titulo"]').getAttribute('aria-sort'), 'descending', 'mover não muda a ordenação');
    assert.equal(await primeiroId(), desc[0]);

    // Redimensionar a coluna Vídeo pela divisória (mouse): +60 px.
    const largura = await larguraColuna('titulo');
    const caixa = await page.locator('th[data-coluna="titulo"] [role="separator"]').boundingBox();
    await page.mouse.move(caixa.x + caixa.width / 2, caixa.y + caixa.height / 2);
    await page.mouse.down();
    await page.mouse.move(caixa.x + caixa.width / 2 + 60, caixa.y + caixa.height / 2, { steps: 6 });
    await page.mouse.up();
    await page.waitForFunction(w => Math.round(document.querySelector('th[data-coluna="titulo"]').getBoundingClientRect().width) === w, largura + 60);
    assert.equal(await page.locator('th[data-ordenacao="titulo"]').getAttribute('aria-sort'), 'descending', 'redimensionar não muda a ordenação');
    assert.equal(await primeiroId(), desc[0]);
    assert.deepEqual(await ordemCabecalho(), ['selecao', 'canal', 'titulo', 'duracao', 'adicionado', 'estado', 'resumo', 'resumo-em', 'resumo-estado']);

    // O cabeçalho Vídeo, agora em outra posição, continua ordenando (Z–A → A–Z).
    await ordenar(() => clicarCabecalho('titulo', 0.5), asc[0]);
    await conferirSeta('titulo', 'asc');
    assert.equal(await larguraColuna('titulo'), largura + 60, 'a largura ficou');
    assert.deepEqual(await ordemCabecalho(), ['selecao', 'canal', 'titulo', 'duracao', 'adicionado', 'estado', 'resumo', 'resumo-em', 'resumo-estado']);

    // Outra coluna de dados ordena normalmente; Vídeo deixa de ser a ordenada.
    const duracao = await ordemDaApi({ ordenacao: 'duracao', ordenacaoDirecao: 'asc' });
    await ordenar(() => clicarCabecalho('duracao', 0.3), duracao[0]);
    assert.equal(await page.locator('th[data-ordenacao="duracao"]').getAttribute('aria-sort'), 'ascending');
    assert.equal(await page.locator('th[data-ordenacao="titulo"]').getAttribute('aria-sort'), 'none');
    await conferirSeta('duracao', 'asc');
    // Voltar a Vídeo: primeira vez na coluna → A–Z.
    await ordenar(() => clicarCabecalho('titulo', 0.5), asc[0]);
    await conferirSeta('titulo', 'asc');

    // Redimensionar pelo teclado também não mexe na ordenação.
    const divisor = page.locator('th[data-coluna="titulo"] [role="separator"]');
    await divisor.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(w => Math.round(document.querySelector('th[data-coluna="titulo"]').getBoundingClientRect().width) === w, largura + 80);
    assert.equal(await page.locator('th[data-ordenacao="titulo"]').getAttribute('aria-sort'), 'ascending');
    assert.equal(await primeiroId(), asc[0]);
    await page.screenshot({ path: join(evidencia, 'ordenacao-titulo-04-independencia.png') });

    // Recarregar: ordenação, ordem das colunas e largura continuam.
    await page.reload();
    await page.locator('#corpo-biblioteca tr[data-id]').first().waitFor();
    await page.waitForFunction(() => document.querySelector('#biblioteca-viewport')?.getAttribute('aria-busy') === 'false');
    assert.equal(await primeiroId(), asc[0]);
    await conferirSeta('titulo', 'asc');
    assert.deepEqual(await ordemCabecalho(), ['selecao', 'canal', 'titulo', 'duracao', 'adicionado', 'estado', 'resumo', 'resumo-em', 'resumo-estado']);
    assert.equal(await larguraColuna('titulo'), largura + 80);
  });

  await teste('Tela estreita (390×844): cabeçalho ordenável, seta visível, sem sobreposição nem rolagem horizontal', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await irParaBiblioteca();
    const geo = await page.evaluate(() => {
      const cabecalhos = [...document.querySelectorAll('.tabela-biblioteca thead th')].map(th => th.getBoundingClientRect());
      const sobrepostos = cabecalhos.flatMap((a, i) => cabecalhos.slice(i + 1).filter(b => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1).map(() => i));
      const th = document.querySelector('th[data-coluna="titulo"]');
      const b = th.querySelector('button').getBoundingClientRect(), d = th.querySelector('[role="separator"]').getBoundingClientRect();
      return { sobrepostos, botaoTerminaAntes: b.right <= d.left + 0.5, larguraBotao: b.width, larguraDivisoria: d.width };
    });
    assert.deepEqual(geo.sobrepostos, [], 'nenhum cabeçalho sobreposto');
    assert.equal(geo.botaoTerminaAntes, true);
    assert.ok(geo.larguraBotao >= 100 && geo.larguraDivisoria >= 8);

    await ordenar(() => clicarCabecalho('titulo', 0.12), asc[0]);
    await conferirSeta('titulo', 'asc');
    await ordenar(() => clicarCabecalho('titulo', 0.7), desc[0]);
    await conferirSeta('titulo', 'desc');
    // Toque no cabeçalho também ordena.
    const r = await page.locator('th[data-coluna="titulo"]').boundingBox();
    await ordenar(() => page.touchscreen.tap(r.x + r.width * 0.4, r.y + r.height / 2), asc[0]);
    await conferirSeta('titulo', 'asc');
    const estouro = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(estouro <= 0, `sem rolagem horizontal (${estouro}px)`);
    await page.screenshot({ path: join(evidencia, 'ordenacao-titulo-05-estreita.png') });
  });

  await teste('Nenhuma exceção JavaScript na página', async () => {
    assert.deepEqual(erros, []);
  });

  console.log(`\n${total - falhas.length}/${total} cenários de ordenação por título aprovados. Vídeos inseridos direto no banco; não é serviço/modelo real.`);
  console.log(`evidências: ${evidencia}`);
} finally {
  await browser?.close();
  await app.encerrar();
}
process.exit(falhas.length ? 1 : 0);
