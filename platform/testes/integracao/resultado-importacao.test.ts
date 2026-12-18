/**
 * Resultado real de playlist/lote e appearance progressiva — motor
 * (SPEC f6-regressao-estilos-filtros-colunas-importacoes, itens 3 e 4).
 *
 * Ingestão simulada por `executorYtdlp` dublê e provedor de IA controlado:
 * nenhum serviço, modelo ou YouTube real. Cada teste usa pasta descartável.
 */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createServer, type Server } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { ErroDominio } from '../../src/motor/src/nucleo/erros.ts';
import { classificarTrabalho } from '../../src/motor/src/modulos/trabalhos/classificacao.ts';
import type { ExecutorYtdlp, ItemPlaylist } from '../../src/motor/src/integracoes/ytdlp.ts';

const tmp = fileURLToPath(new URL('../.tmp/', import.meta.url));
mkdirSync(tmp, { recursive: true });
const dormir = (ms: number) => new Promise(ok => setTimeout(ok, ms));
const url = (id: string) => `https://www.youtube.com/watch?v=${id}`;

interface Fixture { semLegenda?: boolean; legendaFalha?: boolean; indisponivel?: boolean }
const VIDEOS: Record<string, Fixture> = {
  vidnovo0001: {}, vidnovo0002: {}, vidnovo0003: {}, vidnovo0004: {}, vidnovo0005: {},
  videxist001: {}, vidatual001: { legendaFalha: true },
  vidsemleg01: { semLegenda: true },
  vidlegfal01: { legendaFalha: true },
  vidindisp01: { indisponivel: true },
  vidresumo01: {},
};

interface Portao { aPartirDe: number; chegou: () => void; soltar: () => void; promessa: Promise<void> }

function criarExecutor(VIDEOS: Record<string, Fixture>) {
  const chamadas: string[] = [];
  let chegadas = 0;
  let portaoGeral: Portao | null = null;
  let segurarDescoberta: Portao | null = null;
  const playlist: ItemPlaylist[] = [];

  const abrirPortao = (aPartirDe: number): Portao => {
    let chegou!: () => void;
    let soltar!: () => void;
    const promessa = new Promise<void>(ok => { soltar = ok; });
    return { aPartirDe, chegou, soltar, promessa };
  };

  const executor: ExecutorYtdlp = {
    async disponivel() { return { disponivel: true, versao: 'fixture', caminho: 'fixture' }; },
    async inspecionar(entrada, sinal) {
      const id = new URL(entrada).searchParams.get('v')!;
      chamadas.push(entrada);
      chegadas++;
      // Portão por ordem de chegada: a ordem de claim entre itens do mesmo
      // milissegundo é aleatória, então o teste segura pela chegada, não pelo id.
      if (portaoGeral && chegadas >= portaoGeral.aPartirDe) { portaoGeral.chegou(); await portaoGeral.promessa; }
      const item = VIDEOS[id];
      if (!item || item.indisponivel) throw new ErroDominio('video_indisponivel', 'Este vídeo não está disponível.', 502);
      return { id, titulo: `Vídeo ${id}`, canalId: 'canal-fixture', canalNome: 'Canal fixture', duracaoSegundos: 120,
        miniaturaUrl: null, publicadoEm: null, legendasManuais: [], legendasAutomaticas: ['pt'] };
    },
    async baixarLegenda(entrada, _idiomas, sinal) {
      const id = new URL(entrada).searchParams.get('v')!;
      const item = VIDEOS[id];
      if (item?.legendaFalha) throw new ErroDominio('limite_youtube', 'O YouTube limitou as solicitações.', 503);
      if (item?.semLegenda) return null;
      return { idioma: 'pt', origem: 'manual', segmentos: [{ inicioMs: 0, fimMs: 4000, texto: `FONTE-RESOLVIDA-${id}. Segunda frase.` }] };
    },
    async descobrirPlaylist(_url, aoItem, sinal) {
      // Emite os dois primeiros itens e só então espera: é o estado "lendo
      // playlist" com itens já encontrados e total ainda desconhecido.
      for (const item of playlist.slice(0, 2)) aoItem(item);
      if (segurarDescoberta) { segurarDescoberta.chegou(); await segurarDescoberta.promessa; }
      for (const item of playlist.slice(2)) {
        if (sinal?.aborted) throw new ErroDominio('trabalho_cancelado', 'Cancelado.', 409);
        aoItem(item);
      }
    },
  };

  return {
    executor, chamadas, playlist,
    chamadasDe: (id: string) => chamadas.filter(c => c === url(id)).length,
    limparChamadas: () => { chamadas.length = 0; },
    /** Segura na inspeção quem chegar a partir da N-ésima vez, até `soltar()`. */
    segurarChegadas(aPartirDe: number) {
      const p = abrirPortao(aPartirDe);
      portaoGeral = p;
      return { chegou: new Promise<void>(ok => { p.chegou = ok; }), soltar: () => { portaoGeral = null; p.soltar(); } };
    },
    /** Segura a descoberta depois dos dois primeiros itens. */
    segurarDescoberta() {
      const p = abrirPortao(0);
      segurarDescoberta = p;
      return { chegou: new Promise<void>(ok => { p.chegou = ok; }), soltar: () => { segurarDescoberta = null; p.soltar(); } };
    },
    soltarTodos() { portaoGeral?.soltar(); portaoGeral = null; segurarDescoberta?.soltar(); segurarDescoberta = null; },
  };
}

async function ambiente(t: TestContext, opcoes: { concorrencia?: number; comIA?: boolean } = {}) {
  const pasta = mkdtempSync(join(tmp, 'resultado-importacao-'));
  // Cópia própria das fixtures: o que um teste muda não vaza para o seguinte.
  const videos: Record<string, Fixture> = { ...VIDEOS };
  const ex = criarExecutor(videos);
  const modo = { status: 200 };
  let mock: Server | null = null;
  let baseMock = '';
  if (opcoes.comIA) {
    mock = createServer(async (req, res) => {
      const partes: Buffer[] = [];
      for await (const p of req) partes.push(Buffer.from(p));
      if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"fixture"}]}'); return; }
      void partes;
      res.writeHead(modo.status, { 'content-type': 'application/json' });
      if (modo.status !== 200) { res.end(JSON.stringify({ error: { message: 'Falha controlada.' } })); return; }
      res.end(JSON.stringify({ choices: [{ message: { content: 'RESUMO-CONTROLADO.' }, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 8 } }));
    });
    await new Promise<void>(ok => mock!.listen(0, '127.0.0.1', ok));
    baseMock = `http://127.0.0.1:${(mock.address() as { port: number }).port}`;
  }
  const app = criarAplicacao(carregarConfig({ CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste' }), {
    executorYtdlp: ex.executor, concorrencia: opcoes.concorrencia ?? 2,
    ...(mock ? { httpIA: (entrada: Parameters<typeof fetch>[0], op: Parameters<typeof fetch>[1]) => fetch(`${baseMock}${new URL(String(entrada)).pathname}`, op) } : {}),
  });
  app.iniciarPersistencia();
  await new Promise<void>(ok => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${(app.servidor.address() as { port: number }).port}`;
  t.after(async () => {
    ex.soltarTodos();
    await app.encerrar();
    if (mock) { mock.closeAllConnections(); await new Promise<void>(ok => mock!.close(() => ok())); }
    rmSync(pasta, { recursive: true, force: true });
  });

  /* eslint-disable @typescript-eslint/no-explicit-any */
  const api = async (caminho: string, corpo?: unknown, metodo?: string) => {
    const res = await fetch(base + caminho, { method: metodo ?? (corpo === undefined ? 'GET' : 'POST'),
      headers: { 'content-type': 'application/json' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    return { status: res.status, ...await res.json() as any };
  };
  const criarTrabalho = async (tipo: string, escopo: Record<string, unknown>) => {
    const r = await api('/api/trabalhos', { tipo, escopo: { chaveRequisicao: randomUUID(), ...escopo } });
    assert.equal(r.status, 202, JSON.stringify(r));
    return r.dados as any;
  };
  const lote = (ids: string[], extra: Record<string, unknown> = {}) => criarTrabalho('importar-lote', { urls: ids.map(url), ...extra });
  const obter = async (id: string) => (await api(`/api/trabalhos/${id}`)).dados as any;
  const terminal = async (id: string) => {
    const fim = Date.now() + 20000;
    while (Date.now() < fim) {
      const j = await obter(id);
      if (['concluido', 'falhou', 'cancelado'].includes(j.estado)) return j;
      await dormir(25);
    }
    throw new Error('Trabalho não terminou no prazo do teste.');
  };
  const ate = async <T>(ler: () => Promise<T>, aceitar: (v: T) => boolean, limite = 15000): Promise<T> => {
    const fim = Date.now() + limite;
    for (;;) {
      const v = await ler();
      if (aceitar(v)) return v;
      if (Date.now() > fim) throw new Error('Condição não atingida no prazo.');
      await dormir(25);
    }
  };
  const itens = async (pai: string, consulta = '') => {
    const todos: any[] = [];
    let cursor: string | null = null;
    do {
      const p = await api(`/api/trabalhos/${pai}/itens?limite=100${consulta}${cursor ? '&cursor=' + cursor : ''}`);
      assert.equal(p.status, 200, JSON.stringify(p));
      todos.push(...p.dados.itens); cursor = p.dados.proximoCursor;
    } while (cursor);
    return todos;
  };
  const configurarIA = () => api('/api/resumos/configuracao', { provedor: 'compativel', modelo: 'fixture', baseUrl: baseMock,
    prompt: 'COMANDO {transcricao}', versaoPrompt: 'v1', contexto: 2048, maxSaida: 128, concorrencia: 1, timeoutSegundos: 5 });
  const trabalhosResumo = () => Number((app.banco.db.prepare("SELECT COUNT(*) n FROM trabalhos WHERE tipo='gerar-resumo'").get() as { n: number }).n);
  return { app, api, ex, modo, VIDEOS: videos, criarTrabalho, lote, obter, terminal, ate, itens, configurarIA, trabalhosResumo };
}

test('playlist mista: classificação pelo resultado real, contadores coerentes e filtro por resultado', async t => {
  const a = await ambiente(t, { concorrencia: 1 });
  // Pré-existentes: um vídeo pronto e um cuja legenda falhou antes.
  assert.equal((await a.terminal((await a.criarTrabalho('importar-video', { url: url('videxist001') })).id)).classificacao, 'adicionado');
  const antes = await a.terminal((await a.criarTrabalho('importar-video', { url: url('vidatual001') })).id);
  assert.equal(antes.estado, 'falhou');
  assert.equal(antes.classificacao, 'sem-legenda', 'falha de legenda com vídeo gravado');
  a.VIDEOS.vidatual001 = {}; // a legenda volta
  a.ex.limparChamadas();
  a.ex.playlist.push(
    { youtubeId: 'vidnovo0001', titulo: 'Novo', posicao: 0, playlistTitulo: 'Playlist fixture' },
    { youtubeId: 'videxist001', titulo: 'Já existe', posicao: 1 },
    { youtubeId: 'vidatual001', titulo: 'Atualiza', posicao: 2 },
    { youtubeId: 'vidsemleg01', titulo: 'Sem legenda', posicao: 3 },
    { youtubeId: 'vidlegfal01', titulo: 'Legenda falha', posicao: 4 },
    { youtubeId: 'vidindisp01', titulo: 'Indisponível', posicao: 5 },
  );
  const pai = await a.criarTrabalho('importar-playlist', { url: 'https://www.youtube.com/playlist?list=PLresultado' });
  const fim = await a.terminal(pai.id);
  // Uma falha real entre os itens: o pai falha. Legenda ausente/falha não conta.
  assert.equal(fim.estado, 'falhou');
  assert.equal(fim.erroCodigo, 'itens_falharam');
  assert.deepEqual(fim.contadores, {
    total: 6, naFila: 0, executando: 0, adicionados: 1, jaExistentes: 1, atualizados: 1,
    semLegenda: 2, falhos: 1, cancelados: 0, concluidos: 5,
  });
  const soma = fim.contadores.naFila + fim.contadores.executando + fim.contadores.adicionados + fim.contadores.jaExistentes
    + fim.contadores.atualizados + fim.contadores.semLegenda + fim.contadores.falhos + fim.contadores.cancelados;
  assert.equal(soma, fim.contadores.total, 'a soma das oito categorias é o total');
  assert.equal(fim.classificacao, undefined, 'pai de playlist não é item');

  const itens = await a.itens(pai.id);
  assert.equal(itens.length, 6);
  const porYoutube = (id: string) => itens.find(i => i.resultado?.video?.youtubeId === id);
  assert.equal(porYoutube('vidnovo0001').classificacao, 'adicionado');
  assert.equal(porYoutube('videxist001').classificacao, 'ja-existente');
  assert.equal(porYoutube('vidatual001').classificacao, 'atualizado');
  assert.equal(porYoutube('vidsemleg01').classificacao, 'sem-legenda');
  assert.equal(porYoutube('vidlegfal01').classificacao, 'sem-legenda');
  // A classificação devolvida é a da regra única, aplicada ao próprio item.
  for (const item of itens) assert.equal(item.classificacao, classificarTrabalho({ estado: item.estado, resultado: item.resultado }));
  // Vídeo já existente não custou rede; o atualizado custou.
  assert.equal(a.ex.chamadasDe('videxist001'), 0);
  assert.equal(a.ex.chamadasDe('vidatual001'), 1);

  // Legenda que falha: o trabalho falha, mas o vídeo está gravado e o motivo fica.
  const legFalha = porYoutube('vidlegfal01');
  assert.equal(legFalha.estado, 'falhou');
  assert.equal(legFalha.erroCodigo, 'limite_youtube');
  assert.ok(legFalha.videoIdBiblioteca, 'vídeo gravado');
  assert.match(legFalha.resultado.transcricao.motivo, /limitou/);
  // Legenda ausente: conclui, sem erro, com o motivo.
  const semLegenda = porYoutube('vidsemleg01');
  assert.equal(semLegenda.estado, 'concluido');
  assert.equal(semLegenda.erro, null);
  assert.match(semLegenda.resultado.transcricao.motivo, /não tem legenda/);
  // Falha real: nenhum vídeo.
  const indisponivel = itens.find(i => i.titulo === 'Indisponível')!;
  assert.equal(indisponivel.classificacao, 'falhou');
  assert.equal(indisponivel.estado, 'falhou');
  assert.equal(indisponivel.videoIdBiblioteca, null);
  assert.equal(indisponivel.resultado, null);
  assert.ok(indisponivel.erro, 'falha informa o motivo');

  // Filtro por resultado (antes da paginação) e ordem de finalizados.
  const filtrar = async (resultado: string) => (await a.api(`/api/trabalhos/${pai.id}/itens?resultado=${resultado}&limite=100`)).dados;
  assert.deepEqual((await filtrar('sem-legenda')).itens.map((i: any) => i.id).sort(), [semLegenda.id, legFalha.id].sort());
  assert.deepEqual((await filtrar('adicionado')).itens.map((i: any) => i.id), [porYoutube('vidnovo0001').id]);
  assert.deepEqual((await filtrar('falhou')).itens.map((i: any) => i.id), [indisponivel.id]);
  assert.deepEqual((await filtrar('ja-existente')).itens.map((i: any) => i.id), [porYoutube('videxist001').id]);
  assert.deepEqual((await filtrar('atualizado')).itens.map((i: any) => i.id), [porYoutube('vidatual001').id]);
  assert.equal((await filtrar('sem-legenda')).proximoCursor, null);
  assert.equal((await a.api(`/api/trabalhos/${pai.id}/itens?resultado=nao-existe`)).status, 422);
  assert.equal((await a.api(`/api/trabalhos/${pai.id}/itens?ordem=invalida`)).status, 422);
  const finalizados = (await a.api(`/api/trabalhos/${pai.id}/itens?ordem=finalizados&limite=100`)).dados.itens as any[];
  assert.equal(finalizados.length, 6);
  for (let i = 1; i < finalizados.length; i++) assert.ok(finalizados[i - 1]!.finalizadoEm >= finalizados[i]!.finalizadoEm, 'mais recente primeiro');
});

test('paginação do filtro por resultado não repete nem pula itens', async t => {
  const a = await ambiente(t);
  const pai = await a.lote(['vidnovo0001', 'vidnovo0002', 'vidnovo0003', 'vidnovo0004', 'vidnovo0005']);
  await a.terminal(pai.id);
  const ids: string[] = [];
  let cursor: string | null = null;
  let paginas = 0;
  do {
    const p = await a.api(`/api/trabalhos/${pai.id}/itens?resultado=adicionado&limite=2${cursor ? '&cursor=' + cursor : ''}`);
    assert.equal(p.status, 200);
    assert.ok(p.dados.itens.length <= 2);
    ids.push(...p.dados.itens.map((i: any) => i.id));
    cursor = p.dados.proximoCursor;
    paginas++;
  } while (cursor);
  assert.equal(paginas, 3);
  assert.equal(new Set(ids).size, 5);
  assert.deepEqual([...ids].sort(), (await a.itens(pai.id)).map(i => i.id).sort());
  assert.equal((await a.api(`/api/trabalhos/${pai.id}/itens?resultado=adicionado&limite=2&cursor=nao-existe`)).status, 422);
});

test('vídeo já existente nunca é falha: o pai conclui quando só há sem-legenda', async t => {
  const a = await ambiente(t);
  const primeiro = await a.terminal((await a.criarTrabalho('importar-video', { url: url('vidlegfal01') })).id);
  assert.equal(primeiro.estado, 'falhou');
  assert.equal(primeiro.classificacao, 'sem-legenda');
  assert.ok(primeiro.videoIdBiblioteca);
  // Reapresentação com a legenda ainda falhando: o vídeo já existe.
  const pai = await a.lote(['vidlegfal01']);
  const fim = await a.terminal(pai.id);
  assert.equal(fim.estado, 'concluido');
  assert.equal(fim.erroCodigo, null);
  assert.deepEqual(fim.contadores, {
    total: 1, naFila: 0, executando: 0, adicionados: 0, jaExistentes: 0, atualizados: 0,
    semLegenda: 1, falhos: 0, cancelados: 0, concluidos: 1,
  });
  const [item] = await a.itens(pai.id);
  assert.equal(item!.classificacao, 'sem-legenda');
  assert.equal(item!.videoIdBiblioteca, primeiro.videoIdBiblioteca);
  // Lote só com legenda ausente também conclui.
  const sem = await a.terminal((await a.lote(['vidsemleg01'])).id);
  assert.equal(sem.estado, 'concluido');
  assert.equal(sem.contadores.semLegenda, 1);
  assert.equal(sem.contadores.falhos, 0);
});

test('descoberta: sem percentual e com itens encontrados; depois, progresso real', async t => {
  const a = await ambiente(t, { concorrencia: 1 });
  a.ex.playlist.push(
    { youtubeId: 'vidnovo0001', titulo: 'Um', posicao: 0 },
    { youtubeId: 'vidnovo0002', titulo: 'Dois', posicao: 1 },
    { youtubeId: 'vidnovo0003', titulo: 'Três', posicao: 2 },
  );
  const descoberta = a.ex.segurarDescoberta();
  const demais = a.ex.segurarChegadas(2); // o primeiro item passa, os seguintes ficam retidos
  const pai = await a.criarTrabalho('importar-playlist', { url: 'https://www.youtube.com/playlist?list=PLdescoberta' });
  await descoberta.chegou;
  // Lendo a playlist: dois itens encontrados, total desconhecido, sem percentual.
  const lendo = await a.ate(() => a.obter(pai.id), j => j.fase === 'descobrindo' && j.contadores.total === 2);
  assert.equal(lendo.descoberto, false);
  assert.equal(lendo.progresso, null);
  assert.equal(lendo.estado, 'executando');
  assert.equal(lendo.contadores.naFila + lendo.contadores.executando + lendo.contadores.adicionados, 2);

  descoberta.soltar();
  // Descoberta concluída: total conhecido; um item terminou, dois estão retidos.
  const meio = await a.ate(() => a.obter(pai.id), j => j.descoberto && j.contadores.adicionados === 1 && j.contadores.executando === 1 && j.contadores.naFila === 1);
  assert.equal(meio.contadores.total, 3);
  assert.equal(meio.fase, 'aguardando-itens');
  const comProgresso = await a.ate(() => a.obter(pai.id), j => j.progresso !== null);
  assert.ok(Math.abs(comProgresso.progresso! - 1 / 3) < 1e-9, `progresso real: ${comProgresso.progresso}`);
  demais.soltar();
  const fim = await a.terminal(pai.id);
  assert.equal(fim.estado, 'concluido');
  assert.equal(fim.descoberto, true);
  assert.equal(fim.progresso, 1);

  // No lote a descoberta é o aceite: o total já é conhecido na resposta 202.
  const lote = await a.lote(['vidnovo0004', 'vidnovo0005']);
  assert.equal(lote.descoberto, true);
  assert.equal(lote.contadores.total, 2);
  await a.terminal(lote.id);
});

test('descoberto só é falso para o pai de playlist ainda em leitura', async t => {
  const a = await ambiente(t, { comIA: true });
  // Vídeo avulso: não há o que descobrir.
  const video = await a.criarTrabalho('importar-video', { url: url('vidnovo0001') });
  assert.equal(video.descoberto, true);
  assert.equal((await a.terminal(video.id)).descoberto, true);

  // Lote: a descoberta é o aceite; os itens também não têm fase de descoberta.
  const lote = await a.lote(['vidnovo0002', 'vidnovo0003']);
  assert.equal(lote.descoberto, true);
  await a.terminal(lote.id);
  for (const item of await a.itens(lote.id)) assert.equal(item.descoberto, true, 'item de lote');

  // Playlist: depois da leitura, o pai e os itens estão descobertos.
  a.ex.playlist.push(
    { youtubeId: 'vidnovo0004', titulo: 'Um', posicao: 0 },
    { youtubeId: 'vidnovo0005', titulo: 'Dois', posicao: 1 },
  );
  const pai = await a.criarTrabalho('importar-playlist', { url: 'https://www.youtube.com/playlist?list=PLsemdescoberta' });
  assert.equal((await a.terminal(pai.id)).descoberto, true);
  for (const item of await a.itens(pai.id)) assert.equal(item.descoberto, true, 'item de playlist');

  // Resumo automático: é um trabalho próprio, sem descoberta.
  assert.equal((await a.configurarIA()).status, 200);
  const comResumo = await a.terminal((await a.criarTrabalho('importar-video', { url: url('vidresumo01'), resumirAoImportar: true, estilo: 'executive' })).id);
  const resumoId = comResumo.resumoAutomatico.trabalhoId;
  assert.ok(resumoId, 'trabalho de resumo criado');
  const resumo = await a.terminal(resumoId);
  assert.equal(resumo.estado, 'concluido');
  assert.equal(resumo.descoberto, true, 'trabalho de resumo');
});

test('resumo automático tem resultado próprio e nunca transforma importação bem-sucedida em falha', async t => {
  const a = await ambiente(t, { comIA: true });
  assert.equal((await a.configurarIA()).status, 200);
  const pai = await a.lote(['vidnovo0001', 'vidsemleg01'], { resumirAoImportar: true, estilo: 'executive' });
  const fim = await a.terminal(pai.id);
  assert.equal(fim.estado, 'concluido');
  const itens = await a.itens(pai.id);
  const comLegenda = itens.find(i => i.resultado?.video?.youtubeId === 'vidnovo0001')!;
  const semLegenda = itens.find(i => i.resultado?.video?.youtubeId === 'vidsemleg01')!;
  // Sem transcrição: não gerado, com o motivo; a importação segue concluída.
  assert.equal(semLegenda.classificacao, 'sem-legenda');
  assert.equal(semLegenda.estado, 'concluido');
  assert.equal(semLegenda.resumoAutomatico.estado, 'nao-gerado');
  assert.equal(semLegenda.resumoAutomatico.trabalhoId, null);
  assert.match(semLegenda.resumoAutomatico.mensagem, /sem transcrição/);
  // Com transcrição: o resumo é um trabalho próprio e termina pronto.
  const resumoId = comLegenda.resumoAutomatico.trabalhoId;
  assert.ok(resumoId, 'trabalho de resumo criado');
  assert.equal((await a.terminal(resumoId)).estado, 'concluido');
  const depois = await a.obter(comLegenda.id);
  assert.equal(depois.resumoAutomatico.estado, 'pronto');
  assert.equal(depois.resumoAutomatico.mensagem, null);
  assert.equal(depois.classificacao, 'adicionado');
  // Pedido sem resumo automático: resultado nulo.
  const semPedido = await a.terminal((await a.criarTrabalho('importar-video', { url: url('vidnovo0002') })).id);
  assert.equal(semPedido.resumoAutomatico, null);

  // Provedor falhando: o resumo falha, a importação não.
  a.modo.status = 500;
  const falhouResumo = await a.terminal((await a.criarTrabalho('importar-video', { url: url('vidnovo0003'), resumirAoImportar: true, estilo: 'executive' })).id);
  assert.equal(falhouResumo.estado, 'concluido');
  assert.equal(falhouResumo.classificacao, 'adicionado');
  assert.ok(falhouResumo.videoIdBiblioteca);
  assert.equal((await a.terminal(falhouResumo.resumoAutomatico.trabalhoId)).estado, 'falhou');
  const depoisDaFalha = await a.obter(falhouResumo.id);
  assert.equal(depoisDaFalha.estado, 'concluido', 'a falha do resumo não vira falha da importação');
  assert.equal(depoisDaFalha.classificacao, 'adicionado');
  assert.equal(depoisDaFalha.resumoAutomatico.estado, 'falhou');
  assert.ok(depoisDaFalha.resumoAutomatico.mensagem, 'a falha do resumo tem motivo');
  a.modo.status = 200;

  // Falha ao enfileirar o resumo: a importação conclui e nada de resumo fica pela metade.
  a.app.banco.db.exec(`CREATE TRIGGER falha_resumo BEFORE INSERT ON resumos_execucoes BEGIN SELECT RAISE(ABORT, 'falha simulada ao enfileirar'); END`);
  const antes = a.trabalhosResumo();
  const versoesAntes = Number((a.app.banco.db.prepare('SELECT COUNT(*) n FROM resumos_versoes').get() as { n: number }).n);
  const semEnfileirar = await a.terminal((await a.criarTrabalho('importar-video', { url: url('vidnovo0004'), resumirAoImportar: true, estilo: 'executive' })).id);
  assert.equal(semEnfileirar.estado, 'concluido');
  assert.equal(semEnfileirar.classificacao, 'adicionado');
  assert.ok(semEnfileirar.videoIdBiblioteca, 'o vídeo entrou na Biblioteca');
  assert.equal(semEnfileirar.resumoAutomatico.estado, 'nao-gerado');
  assert.match(semEnfileirar.resumoAutomatico.mensagem, /Resumo não gerado/);
  assert.equal(a.trabalhosResumo(), antes, 'nenhum trabalho de resumo pela metade');
  assert.equal(Number((a.app.banco.db.prepare('SELECT COUNT(*) n FROM resumos_versoes').get() as { n: number }).n), versoesAntes, 'nenhuma versão pela metade');
});

test('repetir item de pai concluído reabre o pai e reagrega o resultado', async t => {
  const a = await ambiente(t, { concorrencia: 1 });
  const pai = await a.lote(['vidlegfal01', 'vidnovo0001']);
  const fim = await a.terminal(pai.id);
  assert.equal(fim.estado, 'concluido');
  assert.equal(fim.contadores.semLegenda, 1);
  const item = (await a.itens(pai.id)).find(i => i.resultado?.video?.youtubeId === 'vidlegfal01')!;
  assert.equal(item.classificacao, 'sem-legenda');
  assert.equal(item.estado, 'falhou');

  a.VIDEOS.vidlegfal01 = {}; // a legenda volta
  const chave = randomUUID();
  const repetido = await a.api(`/api/trabalhos/${item.id}/repetir`, { chaveRequisicao: chave });
  assert.equal(repetido.status, 202);
  assert.equal(repetido.dados.estado, 'na-fila');
  const reaberto = await a.obter(pai.id);
  assert.ok(['na-fila', 'executando'].includes(reaberto.estado), `pai reaberto: ${reaberto.estado}`);
  const fim2 = await a.terminal(pai.id);
  assert.equal(fim2.estado, 'concluido');
  assert.deepEqual(fim2.contadores, {
    total: 2, naFila: 0, executando: 0, adicionados: 1, jaExistentes: 0, atualizados: 1,
    semLegenda: 0, falhos: 0, cancelados: 0, concluidos: 2,
  });
  const depois = (await a.itens(pai.id)).find(i => i.resultado?.video?.youtubeId === 'vidlegfal01')!;
  assert.equal(depois.classificacao, 'atualizado');
  assert.equal(depois.tentativas, 2);
  // A mesma chave não repete de novo.
  const deNovo = await a.api(`/api/trabalhos/${item.id}/repetir`, { chaveRequisicao: chave });
  assert.equal(deNovo.dados.tentativas, 2);
  assert.equal((await a.obter(pai.id)).estado, 'concluido');
});

test('recuperação: item sem legenda que concluiu também pode ser repetido', async t => {
  const a = await ambiente(t, { concorrencia: 1 });
  const pai = await a.lote(['vidsemleg01', 'vidnovo0001']);
  const fim = await a.terminal(pai.id);
  assert.equal(fim.estado, 'concluido');
  const item = (await a.itens(pai.id)).find(i => i.resultado?.video?.youtubeId === 'vidsemleg01')!;
  assert.equal(item.estado, 'concluido');
  assert.equal(item.classificacao, 'sem-legenda');

  // Concluído COM transcrição não se repete: a chave devolve o mesmo trabalho, na fila.
  const pronto = (await a.itens(pai.id)).find(i => i.resultado?.video?.youtubeId === 'vidnovo0001')!;
  const nada = await a.api(`/api/trabalhos/${pronto.id}/repetir`, { chaveRequisicao: randomUUID() });
  assert.equal(nada.status, 200, 'nada foi reenfileirado');
  assert.equal(nada.dados.estado, 'concluido');
  assert.equal(nada.dados.tentativas, 1);

  // Sem legenda: repetir reabre o item e o pai; a legenda voltou.
  a.VIDEOS.vidsemleg01 = {};
  const repetido = await a.api(`/api/trabalhos/${item.id}/repetir`, { chaveRequisicao: randomUUID() });
  assert.equal(repetido.status, 202);
  assert.equal(repetido.dados.estado, 'na-fila');
  const fim2 = await a.terminal(pai.id);
  assert.equal(fim2.estado, 'concluido');
  const depois = (await a.itens(pai.id)).find(i => i.id === item.id)!;
  assert.equal(depois.classificacao, 'atualizado');
  assert.equal(depois.tentativas, 2);
  assert.equal(depois.resultado.transcricao.estado, 'pronta');
});

test('concluidos é o que está na Biblioteca agora; item cancelado não é falha do pai', async t => {
  const a = await ambiente(t, { concorrencia: 1 });
  const retidos = a.ex.segurarChegadas(1);
  const pai = await a.lote(['vidnovo0001', 'vidnovo0002']);
  await retidos.chegou;
  const itens = await a.ate(() => a.itens(pai.id), l => l.some(i => i.estado === 'executando') && l.some(i => i.estado === 'na-fila'));
  // Com concorrência 1 e o primeiro retido, o outro continua na fila.
  const segundo = itens.find(i => i.estado === 'na-fila')!;
  assert.equal((await a.obter(segundo.id)).estado, 'na-fila');
  // Cancelar só o segundo item: o pai não foi cancelado.
  assert.equal((await a.api(`/api/trabalhos/${segundo.id}/cancelar`, {})).status, 200);
  retidos.soltar();
  const fim = await a.terminal(pai.id);
  assert.equal(fim.estado, 'concluido', 'cancelar um item não é falha do pai');
  assert.deepEqual(fim.contadores, {
    total: 2, naFila: 0, executando: 0, adicionados: 1, jaExistentes: 0, atualizados: 0,
    semLegenda: 0, falhos: 0, cancelados: 1, concluidos: 1,
  });
  // O vídeo sai da Biblioteca: a categoria fica, `concluidos` acompanha o presente.
  const [primeiro] = (await a.itens(pai.id)).filter(i => i.classificacao === 'adicionado');
  assert.ok(primeiro!.videoIdBiblioteca);
  assert.equal((await a.api('/api/biblioteca/lote', { acao: 'remover', ids: [primeiro.videoIdBiblioteca] })).status, 200);
  const depois = await a.obter(pai.id);
  assert.equal(depois.contadores.adicionados, 1);
  assert.equal(depois.contadores.concluidos, 0);
  assert.equal((await a.obter(primeiro.id)).videoIdBiblioteca, null);
});

test('biblioteca: videoId combina com os filtros e vídeo sem transcrição traz o motivo', async t => {
  const a = await ambiente(t);
  await a.terminal((await a.lote(['vidnovo0001', 'vidsemleg01', 'vidlegfal01'])).id);
  const lista = (await a.api('/api/biblioteca?limite=100')).dados;
  const porYoutube = (id: string) => lista.itens.find((v: any) => v.youtubeId === id);
  const pronto = porYoutube('vidnovo0001');
  const semLegenda = porYoutube('vidsemleg01');
  const legFalha = porYoutube('vidlegfal01');
  assert.equal(pronto.estado, 'pronto');
  assert.equal(pronto.transcricao, undefined, 'transcrição pronta não precisa de motivo');
  for (const v of [semLegenda, legFalha]) {
    assert.equal(v.estado, 'parcial');
    assert.equal(v.transcricao.estado, 'indisponivel');
    assert.ok(v.transcricao.motivo, 'motivo compreensível');
  }
  assert.match(semLegenda.transcricao.motivo, /não tem legenda/);
  assert.match(legFalha.transcricao.motivo, /limitou/);
  assert.equal(legFalha.transcricao.codigoMotivo, 'limite_youtube');

  // Um vídeo, combinado com os filtros: visível → 1; escondido pelo filtro → 0.
  const visivel = await a.api(`/api/biblioteca?videoId=${semLegenda.id}&limite=1`);
  assert.equal(visivel.dados.total, 1);
  assert.equal(visivel.dados.itens[0].id, semLegenda.id);
  const escondido = await a.api(`/api/biblioteca?videoId=${semLegenda.id}&estado=pronto&limite=1`);
  assert.equal(escondido.dados.total, 0);
  assert.deepEqual(escondido.dados.itens, []);
  const porBusca = await a.api(`/api/biblioteca?videoId=${pronto.id}&busca=${encodeURIComponent('Vídeo vidnovo0001')}&limite=1`);
  assert.equal(porBusca.dados.total, 1);
  assert.equal((await a.api('/api/biblioteca?videoId=abc!')).status, 422);
});
