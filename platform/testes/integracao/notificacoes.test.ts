/**
 * Notificações persistentes — motor, ponta a ponta
 * (SPEC f7-selecao-resultados-notificacoes, item 3).
 *
 * Ingestão simulada por `executorYtdlp` dublê e provedor de IA controlado:
 * nenhum serviço, modelo ou YouTube real. Cada teste usa uma pasta de dados
 * descartável e um motor novo.
 */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createServer, type Server } from 'node:http';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { TrabalhoDetalhado } from '@contextflow/compartilhado';
import { criarAplicacao, type Aplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { ErroDominio } from '../../src/motor/src/nucleo/erros.ts';
import { RepositorioNotificacoes } from '../../src/motor/src/modulos/notificacoes/repositorio.ts';
import type { ExecutorYtdlp, ItemPlaylist } from '../../src/motor/src/integracoes/ytdlp.ts';

const tmp = fileURLToPath(new URL('../.tmp/', import.meta.url));
mkdirSync(tmp, { recursive: true });
const dormir = (ms: number) => new Promise(ok => setTimeout(ok, ms));
const url = (id: string) => `https://www.youtube.com/watch?v=${id}`;

interface Fixture { semLegenda?: boolean; legendaFalha?: boolean; indisponivel?: boolean }
const VIDEOS: Record<string, Fixture> = {
  vidok000001: {}, vidok000002: {}, vidok000003: {}, vidok000004: {},
  vidsemleg01: { semLegenda: true },
  vidlegfal01: { legendaFalha: true },
  vidindisp01: { indisponivel: true },
};

interface Portao { aPartirDe: number; chegou: () => void; soltar: () => void; promessa: Promise<void> }
function abrirPortao(aPartirDe: number): Portao {
  let chegou!: () => void;
  let soltar!: () => void;
  const promessa = new Promise<void>(ok => { soltar = ok; });
  return { aPartirDe, chegou, soltar, promessa };
}

function criarExecutor() {
  const playlist: ItemPlaylist[] = [];
  let chegadas = 0;
  let portao: Portao | null = null;
  const executor: ExecutorYtdlp = {
    async disponivel() { return { disponivel: true, versao: 'fixture', caminho: 'fixture' }; },
    async inspecionar(entrada, sinal) {
      const id = new URL(entrada).searchParams.get('v')!;
      chegadas++;
      if (portao && chegadas >= portao.aPartirDe) {
        portao.chegou();
        await Promise.race([
          portao.promessa,
          new Promise<never>((_, falhar) => sinal?.addEventListener('abort', () => falhar(new ErroDominio('trabalho_cancelado', 'Cancelado.', 409)), { once: true })),
        ]);
      }
      const item = VIDEOS[id];
      if (!item || item.indisponivel) throw new ErroDominio('video_indisponivel', 'MENSAGEM-BRUTA-NAO-COPIAR: este vídeo não está disponível.', 502);
      return { id, titulo: `Vídeo ${id}`, canalId: 'canal-fixture', canalNome: 'Canal fixture', duracaoSegundos: 120,
        miniaturaUrl: null, publicadoEm: null, legendasManuais: [], legendasAutomaticas: ['pt'] };
    },
    async baixarLegenda(entrada) {
      const id = new URL(entrada).searchParams.get('v')!;
      if (VIDEOS[id]?.legendaFalha) throw new ErroDominio('limite_youtube', 'MENSAGEM-BRUTA-NAO-COPIAR: o YouTube limitou as solicitações.', 503);
      if (VIDEOS[id]?.semLegenda) return null;
      return { idioma: 'pt', origem: 'manual', segmentos: [{ inicioMs: 0, fimMs: 4000, texto: `TRANSCRICAO-SECRETA-${id}. Segunda frase.` }] };
    },
    async descobrirPlaylist(_url, aoItem, sinal) {
      for (const item of playlist) {
        if (sinal?.aborted) throw new ErroDominio('trabalho_cancelado', 'Cancelado.', 409);
        aoItem(item);
      }
    },
  };
  return {
    executor, playlist,
    /** Segura na inspeção quem chegar a partir da N-ésima vez, até `soltar()`. */
    segurarChegadas(aPartirDe: number) {
      const p = abrirPortao(aPartirDe);
      portao = p;
      return { chegou: new Promise<void>(ok => { p.chegou = ok; }), soltar: () => { portao = null; p.soltar(); } };
    },
    soltarTodos() { portao?.soltar(); portao = null; },
  };
}

async function ambiente(t: TestContext) {
  const pasta = mkdtempSync(join(tmp, 'notificacoes-'));
  const ex = criarExecutor();
  const modo = {
    /** Atraso (ms) na resposta cujo pedido contém este trecho. */
    atrasar: null as string | null, atrasoMs: 0,
    /** Falha (503) quando o pedido contém este trecho. */
    falhar: null as string | null,
    texto: 'RESUMO-SECRETO gerado pelo servidor de teste.',
  };
  const mock: Server = createServer(async (req, res) => {
    const partes: Buffer[] = [];
    for await (const p of req) partes.push(Buffer.from(p));
    const corpo = partes.length ? JSON.parse(Buffer.concat(partes).toString()) : null;
    const caminho = req.url ?? '';
    if (req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(caminho.endsWith('/api/tags') ? '{"models":[{"name":"fixture"}]}' : '{"data":[{"id":"fixture"}]}');
      return;
    }
    const prompt = String(corpo?.messages?.[0]?.content ?? '');
    const responder = () => {
      if (modo.falhar && prompt.includes(modo.falhar)) {
        res.writeHead(503, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'CORPO-PRIVADO-DO-PROVEDOR' } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(caminho.endsWith('/api/chat')
        ? { message: { content: modo.texto }, done: true, done_reason: 'stop', prompt_eval_count: 12, eval_count: 8 }
        : { choices: [{ message: { content: modo.texto }, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 8 } }));
    };
    if (modo.atrasar && prompt.includes(modo.atrasar)) { await dormir(modo.atrasoMs); if (res.writableEnded || res.destroyed) return; }
    responder();
  });
  await new Promise<void>(ok => mock.listen(0, '127.0.0.1', ok));
  const urlMock = `http://127.0.0.1:${(mock.address() as { port: number }).port}`;
  const criar = () => criarAplicacao(carregarConfig({ CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste' }), {
    executorYtdlp: ex.executor, concorrencia: 1,
    httpIA: (entrada: Parameters<typeof fetch>[0], op: Parameters<typeof fetch>[1]) => fetch(`${urlMock}${new URL(String(entrada)).pathname}`, op),
  });
  let app: Aplicacao = criar();
  app.iniciarPersistencia();
  await new Promise<void>(ok => app.servidor.listen(0, '127.0.0.1', ok));
  let base = `http://127.0.0.1:${(app.servidor.address() as { port: number }).port}`;
  t.after(async () => {
    ex.soltarTodos();
    await app.encerrar();
    mock.closeAllConnections();
    await new Promise<void>(ok => mock.close(() => ok()));
  });

  type Resposta = { status: number; dados: any };
  const api = async (caminho: string, corpo?: unknown, metodo?: string): Promise<Resposta> => {
    const res = await fetch(base + caminho, {
      method: metodo ?? (corpo === undefined ? 'GET' : 'POST'),
      headers: { 'content-type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    return { status: res.status, ...(await res.json() as { dados: any }) };
  };
  const contar = (sql: string, ...parametros: unknown[]): number =>
    Number((app.banco.db.prepare(sql).get(...parametros as never[]) as { n: number }).n);
  const esperar = async (condicao: () => boolean | Promise<boolean>, prazo = 10000) => {
    const fim = Date.now() + prazo;
    while (Date.now() < fim) {
      if (await condicao()) return;
      await dormir(25);
    }
    throw new Error('Condição não atingida no prazo do teste.');
  };
  const terminal = async (id: string): Promise<TrabalhoDetalhado> => {
    let r: Resposta | null = null;
    await esperar(async () => {
      r = await api(`/api/trabalhos/${id}`);
      return ['concluido', 'falhou', 'cancelado'].includes(r.dados.estado);
    }, 20000);
    return r!.dados;
  };
  const filaVazia = () => esperar(() => contar("SELECT COUNT(*) n FROM trabalhos WHERE estado IN ('na-fila','executando')") === 0, 20000);
  return {
    get app() { return app; },
    ex, modo, urlMock, api, contar, esperar, terminal, filaVazia,
    criarTrabalho: async (tipo: string, escopo: Record<string, unknown>) => {
      const r = await api('/api/trabalhos', { tipo, escopo: { chaveRequisicao: randomUUID(), ...escopo } });
      assert.equal(r.status, 202, JSON.stringify(r));
      return r.dados as TrabalhoDetalhado;
    },
    importar: async (id: string) => terminal((await (async () => {
      const r = await api('/api/trabalhos', { tipo: 'importar-video', escopo: { url: url(id), chaveRequisicao: randomUUID() } });
      assert.equal(r.status, 202, JSON.stringify(r));
      return r;
    })()).dados.id),
    reiniciar: async () => {
      await app.encerrar();
      app = criar();
      app.iniciarPersistencia();
      await new Promise<void>(ok => app.servidor.listen(0, '127.0.0.1', ok));
      base = `http://127.0.0.1:${(app.servidor.address() as { port: number }).port}`;
    },
    notificacoes: async (consulta = '') => (await api(`/api/notificacoes${consulta}`)).dados as {
      itens: Array<Record<string, any>>; proximoCursor: string | null; naoLidas: number; total: number;
      naoLidasPorGrupo: { importacoes: number; resumos: number };
    },
    configurarIA: async (extra: Record<string, unknown> = {}) => {
      const r = await api('/api/resumos/configuracao', {
        provedor: 'ollama', modelo: 'fixture', baseUrl: urlMock,
        prompt: 'COMANDO-SECRETO: resuma sem inventar.\n\nTranscrição:\n{transcricao}',
        versaoPrompt: 'v1', contexto: 2048, maxSaida: 128, concorrencia: 1, timeoutSegundos: 5, ...extra,
      });
      assert.equal(r.status, 200, JSON.stringify(r));
    },
    gerarResumos: async (videoIds: string[]) => {
      const estimativa = await api('/api/resumos/estimar', { videoIds });
      assert.equal(estimativa.status, 200, JSON.stringify(estimativa));
      const resposta = await api('/api/resumos/gerar', { videoIds, confirmarCusto: true, chaveRequisicao: randomUUID(), assinaturaEstimativa: estimativa.dados.assinaturaEstimativa });
      assert.equal(resposta.status, 202, JSON.stringify(resposta));
      return resposta.dados.trabalhos as Array<{ id: string; videoId: string }>;
    },
  };
}
type Ambiente = Awaited<ReturnType<typeof ambiente>>;

const CAMPOS_ITEM = ['criadoEm', 'descricao', 'detalhe', 'evento', 'id', 'lida', 'lidoEm', 'referencia', 'tipo', 'titulo', 'trabalhoDisponivel', 'trabalhoId', 'videoDisponivel', 'videoId'];

test('uma notificação por evento terminal; polling, fase e porcentagem não criam nenhuma', async t => {
  const a = await ambiente(t);
  const portao = a.ex.segurarChegadas(1);
  const escopo = { url: url('vidok000001'), chaveRequisicao: randomUUID() };
  const j = await a.criarTrabalho('importar-video', escopo);
  await portao.chegou;
  // Polling enquanto o trabalho está em execução: nada de notificação.
  for (let i = 0; i < 8; i++) {
    const d = await a.api(`/api/trabalhos/${j.id}`);
    assert.equal(d.dados.estado, 'executando');
    assert.equal((await a.notificacoes()).total, 0);
    await dormir(20);
  }
  portao.soltar();
  const fim = await a.terminal(j.id);
  assert.equal(fim.estado, 'concluido');
  // Consultar de novo o trabalho e a lista não cria nada; reenviar o pedido com a mesma chave devolve o mesmo trabalho.
  for (let i = 0; i < 5; i++) await a.api(`/api/trabalhos/${j.id}`);
  const reenviado = await a.api('/api/trabalhos', { tipo: 'importar-video', escopo });
  assert.equal(reenviado.dados.id, j.id);
  await a.filaVazia();

  const { itens, naoLidas, total, proximoCursor, naoLidasPorGrupo } = await a.notificacoes();
  assert.equal(total, 1);
  assert.equal(naoLidas, 1);
  assert.equal(proximoCursor, null);
  assert.deepEqual(naoLidasPorGrupo, { importacoes: 1, resumos: 0 });
  const [n] = itens;
  assert.deepEqual(Object.keys(n!).sort(), CAMPOS_ITEM);
  assert.equal(n!.tipo, 'importacao');
  assert.equal(n!.evento, 'concluido');
  assert.equal(n!.titulo, 'Importação concluída');
  assert.equal(n!.descricao, 'O vídeo foi importado para a Biblioteca.');
  assert.equal(n!.detalhe, null);
  assert.equal(n!.referencia, 'Vídeo vidok000001');
  assert.equal(n!.trabalhoId, j.id);
  assert.ok(n!.videoId);
  assert.equal(n!.videoId, fim.videoIdBiblioteca);
  assert.equal(n!.videoDisponivel, true);
  assert.equal(n!.trabalhoDisponivel, true);
  assert.equal(n!.lida, false);
  assert.equal(n!.lidoEm, null);
  assert.ok(!Number.isNaN(Date.parse(n!.criadoEm)));
});

test('vídeo avulso: sem legenda é parcial, indisponível é falha, cancelado é cancelado', async t => {
  const a = await ambiente(t);
  // Legenda ausente: o vídeo entra na Biblioteca e o trabalho conclui sem erro.
  const semLegenda = await a.importar('vidsemleg01');
  assert.equal(semLegenda.estado, 'concluido');
  assert.equal(semLegenda.classificacao, 'sem-legenda');
  assert.ok(semLegenda.videoIdBiblioteca);
  const indisponivel = await a.importar('vidindisp01');
  assert.equal(indisponivel.estado, 'falhou');
  assert.equal(indisponivel.videoIdBiblioteca, null);
  // Legenda que falha ao obter: o vídeo fica gravado e o trabalho falha.
  const legendaFalha = await a.importar('vidlegfal01');
  assert.equal(legendaFalha.estado, 'falhou');
  assert.equal(legendaFalha.classificacao, 'sem-legenda');
  assert.equal(legendaFalha.erroCodigo, 'limite_youtube');

  const portao = a.ex.segurarChegadas(4);
  const j = await a.criarTrabalho('importar-video', { url: url('vidok000002') });
  await portao.chegou;
  const cancelamento = await a.api(`/api/trabalhos/${j.id}/cancelar`, {});
  assert.equal(cancelamento.status, 202);
  const cancelado = await a.terminal(j.id);
  portao.soltar();
  assert.equal(cancelado.estado, 'cancelado');

  const { itens, total } = await a.notificacoes();
  assert.equal(total, 4);
  // Do mais novo para o mais antigo.
  assert.deepEqual(itens.map(n => [n.evento, n.titulo, n.videoId !== null, n.detalhe, n.descricao]), [
    ['cancelado', 'Importação cancelada', false, null, 'A importação foi cancelada antes de terminar.'],
    ['parcial', 'Vídeo importado sem legenda', true, 'O YouTube limitou as solicitações.', 'O vídeo está na Biblioteca, mas a legenda não pôde ser obtida.'],
    ['falhou', 'Falha na importação', false, 'O vídeo não está disponível.', 'Não foi possível importar o vídeo.'],
    ['parcial', 'Vídeo importado sem legenda', true, 'Não foi possível obter a legenda.', 'O vídeo está na Biblioteca, mas a legenda não pôde ser obtida.'],
  ]);
  assert.equal(itens[3]!.videoId, semLegenda.videoIdBiblioteca);
  assert.equal(itens[3]!.videoDisponivel, true);
  assert.equal(itens[2]!.trabalhoId, indisponivel.id);
  assert.equal(itens[1]!.videoId, legendaFalha.videoIdBiblioteca);
  assert.equal(itens[0]!.trabalhoId, j.id);
});

test('playlist: uma notificação com as contagens; itens não notificam', async t => {
  const a = await ambiente(t);
  a.ex.playlist.push(
    { youtubeId: 'vidok000001', titulo: 'Um', posicao: 0, playlistTitulo: 'Playlist fixture' },
    { youtubeId: 'vidok000002', titulo: 'Dois', posicao: 1 },
    { youtubeId: 'vidsemleg01', titulo: 'Sem legenda', posicao: 2 },
    { youtubeId: 'vidindisp01', titulo: 'Indisponível', posicao: 3 },
  );
  // Segura a partir da 3ª inspeção: dois itens já terminaram, os outros não.
  const portao = a.ex.segurarChegadas(3);
  const pai = await a.criarTrabalho('importar-playlist', { url: 'https://www.youtube.com/playlist?list=PLnotificacoes' });
  await portao.chegou;
  await a.esperar(() => a.contar("SELECT COUNT(*) n FROM trabalhos WHERE pai_id=? AND estado IN ('concluido','falhou','cancelado')", pai.id) === 2);
  assert.equal((await a.notificacoes()).total, 0, 'item de playlist não notifica');
  portao.soltar();
  const fim = await a.terminal(pai.id);
  assert.equal(fim.estado, 'falhou');
  assert.deepEqual([fim.contadores.total, fim.contadores.falhos, fim.contadores.semLegenda], [4, 1, 1]);

  const { itens, total } = await a.notificacoes();
  assert.equal(total, 1, 'uma notificação pela playlist inteira');
  const [n] = itens;
  assert.equal(n!.tipo, 'playlist');
  assert.equal(n!.evento, 'parcial');
  assert.equal(n!.titulo, 'Importação parcial');
  assert.equal(n!.descricao, 'A importação da playlist terminou com ressalvas: 4 vídeos — 2 adicionados, 1 falhou; 1 sem legenda.');
  assert.equal(n!.detalhe, 'Alguns itens falharam.');
  assert.equal(n!.referencia, 'Playlist fixture');
  assert.equal(n!.trabalhoId, pai.id);
  assert.equal(n!.videoId, null);
  assert.equal(n!.trabalhoDisponivel, true);
  // Nenhum item virou notificação.
  const ids = (a.app.banco.db.prepare('SELECT trabalho_id FROM notificacoes').all() as unknown as { trabalho_id: string }[]).map(l => l.trabalho_id);
  assert.deepEqual(ids, [pai.id]);
});

test('lote com resumos automáticos: uma notificação do lote e uma dos resumos', async t => {
  const a = await ambiente(t);
  await a.configurarIA();
  const lote = await a.api('/api/ingestao/lote', { urls: [url('vidok000001'), url('vidok000002')], chaveRequisicao: randomUUID(), resumirAoImportar: true });
  assert.equal(lote.status, 202, JSON.stringify(lote));
  const fim = await a.terminal(lote.dados.id);
  assert.equal(fim.estado, 'concluido');
  assert.equal(fim.resumosAutomaticos!.length, 2);
  await a.filaVazia();

  const { itens, total } = await a.notificacoes();
  assert.equal(total, 2);
  const porTipo = Object.fromEntries(itens.map(n => [n.tipo, n]));
  assert.equal(porTipo.lote!.evento, 'concluido');
  assert.equal(porTipo.lote!.titulo, 'Lote importado');
  assert.equal(porTipo.lote!.descricao, 'A importação do lote terminou: 2 vídeos — 2 adicionados.');
  assert.equal(porTipo.lote!.trabalhoId, lote.dados.id);
  assert.equal(porTipo.lote!.videoId, null);
  assert.equal(porTipo.resumo!.evento, 'concluido');
  assert.equal(porTipo.resumo!.titulo, 'Resumos automáticos concluídos');
  assert.equal(porTipo.resumo!.descricao, 'Os 2 resumos automáticos foram gerados.');
  assert.equal(porTipo.resumo!.videoId, null);
  assert.ok(fim.resumosAutomaticos!.includes(porTipo.resumo!.trabalhoId), 'o vínculo é um trabalho do grupo');
});

test('lote de resumos: uma notificação quando o último termina; com falha, parcial', async t => {
  const a = await ambiente(t);
  await a.configurarIA();
  const videos = [await a.importar('vidok000001'), await a.importar('vidok000002'), await a.importar('vidok000003'), await a.importar('vidok000004')];
  const ids = videos.map(v => v.videoIdBiblioteca!);
  assert.equal((await a.notificacoes()).total, 4);

  // O segundo resumo demora: quando o primeiro termina, ainda não há notificação do lote.
  a.modo.atrasar = 'TRANSCRICAO-SECRETA-vidok000002';
  a.modo.atrasoMs = 700;
  const lote = await a.gerarResumos([ids[0]!, ids[1]!]);
  assert.equal(lote.length, 2);
  await a.esperar(() => a.contar("SELECT COUNT(*) n FROM trabalhos WHERE tipo='gerar-resumo' AND estado IN ('concluido','falhou','cancelado')") === 1);
  assert.equal((await a.notificacoes()).total, 4, 'o primeiro resumo do lote não notifica sozinho');
  await a.filaVazia();
  let lista = await a.notificacoes();
  assert.equal(lista.total, 5);
  assert.equal(lista.itens[0]!.tipo, 'resumo');
  assert.equal(lista.itens[0]!.evento, 'concluido');
  assert.equal(lista.itens[0]!.titulo, 'Resumos concluídos');
  assert.equal(lista.itens[0]!.descricao, 'Os 2 resumos foram gerados.');
  assert.equal(lista.itens[0]!.videoId, null);

  // Lote com um resumo que falha: parcial, com contagens.
  a.modo.atrasar = null;
  a.modo.falhar = 'TRANSCRICAO-SECRETA-vidok000004';
  const parcial = await a.gerarResumos([ids[2]!, ids[3]!]);
  assert.equal(parcial.length, 2);
  await a.filaVazia();
  lista = await a.notificacoes();
  assert.equal(lista.total, 6);
  assert.equal(lista.itens[0]!.evento, 'parcial');
  assert.equal(lista.itens[0]!.titulo, 'Resumos concluídos parcialmente');
  assert.equal(lista.itens[0]!.descricao, '1 resumo de 2 foi gerado; 1 falhou.');
  assert.equal(lista.itens[0]!.detalhe, 'O provedor está indisponível.');
});

test('vídeo que já estava na Biblioteca: a notificação diz isso, o vídeo não é duplicado (SPEC f8, fatia 3)', async t => {
  const a = await ambiente(t);
  const primeiro = await a.importar('vidok000001');
  assert.equal(primeiro.classificacao, 'adicionado');
  const antes = await a.notificacoes();
  assert.equal(antes.itens[0]!.titulo, 'Importação concluída');

  const segundo = await a.importar('vidok000001');
  assert.equal(segundo.estado, 'concluido');
  assert.equal(segundo.classificacao, 'ja-existente');
  assert.equal(segundo.videoIdBiblioteca, primeiro.videoIdBiblioteca, 'é o mesmo vídeo');
  assert.equal(a.contar('SELECT COUNT(*) n FROM videos'), 1, 'nenhum vídeo duplicado');
  assert.equal(a.contar('SELECT COUNT(*) n FROM transcricoes'), 1);

  const { itens, total, naoLidasPorGrupo } = await a.notificacoes();
  assert.equal(total, 2, 'a notificação continua sendo criada');
  const [n] = itens;
  assert.equal(n!.tipo, 'importacao');
  assert.equal(n!.evento, 'concluido');
  assert.equal(n!.titulo, 'Já estava na Biblioteca');
  assert.equal(n!.descricao, 'O vídeo já estava na Biblioteca. Nenhum vídeo novo foi adicionado.');
  assert.equal(n!.detalhe, null);
  assert.equal(n!.videoId, primeiro.videoIdBiblioteca, 'a ação "Abrir vídeo" continua');
  assert.equal(n!.videoDisponivel, true);
  assert.equal(n!.trabalhoId, segundo.id);
  assert.deepEqual(naoLidasPorGrupo, { importacoes: 2, resumos: 0 });

  // Repetir o mesmo pedido não cria uma terceira notificação sem nova transição.
  const reenviado = await a.api('/api/trabalhos', { tipo: 'importar-video', escopo: { url: url('vidok000001'), chaveRequisicao: randomUUID() } });
  assert.equal(reenviado.status, 202);
  await a.terminal(reenviado.dados.id);
  await a.filaVazia();
  assert.equal((await a.notificacoes()).total, 3, 'cada transição terminal tem a sua notificação');
  assert.equal(a.contar('SELECT COUNT(*) n FROM videos'), 1);
});

test('API: filtro por grupo, contagem de não lidas por grupo e paginação dentro do filtro (SPEC f8, fatia 3)', async t => {
  const a = await ambiente(t);
  await a.configurarIA();
  const um = await a.importar('vidok000001');
  const dois = await a.importar('vidok000002');
  a.ex.playlist.push({ youtubeId: 'vidok000003', titulo: 'Três', posicao: 0, playlistTitulo: 'Playlist fixture' });
  const playlist = await a.criarTrabalho('importar-playlist', { url: 'https://www.youtube.com/playlist?list=PLgrupos' });
  await a.terminal(playlist.id);
  await a.gerarResumos([um.videoIdBiblioteca!, dois.videoIdBiblioteca!]);
  await a.filaVazia();

  const todas = await a.notificacoes();
  assert.deepEqual(todas.itens.map(n => n.tipo).sort(), ['importacao', 'importacao', 'playlist', 'resumo']);
  assert.equal(todas.total, 4);
  assert.equal(todas.naoLidas, 4);
  assert.deepEqual(todas.naoLidasPorGrupo, { importacoes: 3, resumos: 1 });

  const importacoes = await a.notificacoes('?grupo=importacoes');
  assert.deepEqual(importacoes.itens.map(n => n.tipo).sort(), ['importacao', 'importacao', 'playlist']);
  assert.equal(importacoes.proximoCursor, null);
  // Os totais continuam globais: o sino mostra o total, os filtros mostram a divisão.
  assert.equal(importacoes.total, 4);
  assert.equal(importacoes.naoLidas, 4);
  assert.deepEqual(importacoes.naoLidasPorGrupo, { importacoes: 3, resumos: 1 });

  const resumos = await a.notificacoes('?grupo=resumos');
  assert.deepEqual(resumos.itens.map(n => n.tipo), ['resumo']);
  assert.equal(resumos.total, 4);

  // "Mostrar mais" pagina dentro do filtro.
  const p1 = await a.notificacoes('?grupo=importacoes&limite=2');
  assert.equal(p1.itens.length, 2);
  assert.equal(p1.proximoCursor, p1.itens.at(-1)!.id);
  const p2 = await a.notificacoes(`?grupo=importacoes&limite=2&cursor=${p1.proximoCursor}`);
  assert.equal(p2.itens.length, 1);
  assert.equal(p2.proximoCursor, null);
  const ids = [...p1.itens, ...p2.itens].map(n => n.id);
  assert.equal(new Set(ids).size, 3);
  assert.ok([...p1.itens, ...p2.itens].every(n => n.tipo !== 'resumo'));

  // Ler muda a contagem do grupo; "Limpar tudo" zera os dois grupos.
  const doResumo = resumos.itens[0]!;
  assert.equal((await a.api(`/api/notificacoes/${doResumo.id}/ler`, {})).status, 200);
  const depois = await a.notificacoes('?grupo=importacoes');
  assert.equal(depois.naoLidas, 3);
  assert.deepEqual(depois.naoLidasPorGrupo, { importacoes: 3, resumos: 0 });
  assert.deepEqual((await a.notificacoes('?grupo=resumos')).itens.map(n => n.lida), [true]);

  const limpeza = await a.api('/api/notificacoes', undefined, 'DELETE');
  assert.deepEqual(limpeza.dados, { removidas: 4 }, '"Limpar tudo" limpa todos os grupos');
  const vazia = await a.notificacoes();
  assert.deepEqual([vazia.total, vazia.naoLidas, vazia.naoLidasPorGrupo], [0, 0, { importacoes: 0, resumos: 0 }]);
  assert.deepEqual((await a.notificacoes('?grupo=resumos')).itens, []);
});

test('persistência: a lista sobrevive a recarregar e a reiniciar o motor', async t => {
  const a = await ambiente(t);
  await a.importar('vidok000001');
  await a.importar('vidindisp01');
  const antes = await a.notificacoes();
  assert.equal(antes.total, 2);
  await a.reiniciar();
  const depois = await a.notificacoes();
  assert.deepEqual(depois.itens.map(n => n.id), antes.itens.map(n => n.id));
  assert.deepEqual(depois.itens.map(n => [n.evento, n.referencia, n.criadoEm]), antes.itens.map(n => [n.evento, n.referencia, n.criadoEm]));
  assert.equal(depois.naoLidas, 2);

  const lida = await a.api(`/api/notificacoes/${antes.itens[0]!.id}/ler`, {});
  assert.equal(lida.status, 200);
  await a.reiniciar();
  const final = await a.notificacoes();
  assert.equal(final.naoLidas, 1);
  assert.equal(final.itens.find(n => n.id === antes.itens[0]!.id)!.lida, true);
  assert.equal(final.itens.find(n => n.id === antes.itens[1]!.id)!.lida, false);
});

test('ler, remover uma e limpar tudo não tocam vídeos, resumos, coleções nem histórico', async t => {
  const a = await ambiente(t);
  await a.configurarIA();
  const um = await a.importar('vidok000001');
  const dois = await a.importar('vidok000002');
  await a.gerarResumos([um.videoIdBiblioteca!]);
  await a.filaVazia();
  const colecao = await a.api('/api/colecoes', { titulo: 'Coleção de teste' });
  assert.equal(colecao.status, 200, JSON.stringify(colecao));
  const vinculo = await a.api(`/api/colecoes/${colecao.dados.id}/videos`, { videoIds: [um.videoIdBiblioteca] });
  assert.equal(vinculo.status, 200, JSON.stringify(vinculo));

  const retrato = () => ({
    videos: a.contar('SELECT COUNT(*) n FROM videos'),
    transcricoes: a.contar('SELECT COUNT(*) n FROM transcricoes'),
    resumos: a.contar('SELECT COUNT(*) n FROM resumos'),
    versoes: a.contar('SELECT COUNT(*) n FROM resumos_versoes'),
    colecoes: a.contar('SELECT COUNT(*) n FROM colecoes'),
    vinculos: a.contar('SELECT COUNT(*) n FROM colecao_videos'),
    trabalhos: a.contar('SELECT COUNT(*) n FROM trabalhos'),
  });
  const antes = retrato();
  let lista = await a.notificacoes();
  assert.equal(lista.total, 3);
  assert.equal(lista.naoLidas, 3);
  const alvo = lista.itens.find(n => n.tipo === 'resumo')!;

  // Ler: marca, não exclui.
  const lida = await a.api(`/api/notificacoes/${alvo.id}/ler`, {});
  assert.equal(lida.status, 200);
  assert.equal(lida.dados.lida, true);
  assert.ok(lida.dados.lidoEm);
  const lidoEm = lida.dados.lidoEm;
  lista = await a.notificacoes();
  assert.equal(lista.total, 3);
  assert.equal(lista.naoLidas, 2);
  assert.equal(lista.itens.find(n => n.id === alvo.id)!.lida, true);
  assert.equal((await a.api(`/api/notificacoes/${alvo.id}/ler`, {})).dados.lidoEm, lidoEm, 'ler de novo não muda a data');
  assert.equal((await a.api('/api/notificacoes/nao-existe/ler', {})).status, 404);
  assert.deepEqual(retrato(), antes);

  // Remover uma.
  const removida = await a.api(`/api/notificacoes/${alvo.id}`, undefined, 'DELETE');
  assert.equal(removida.status, 200);
  assert.deepEqual(removida.dados, { removida: true });
  lista = await a.notificacoes();
  assert.equal(lista.total, 2);
  assert.equal(lista.naoLidas, 2, 'a removida era a que já estava lida');
  assert.equal((await a.api(`/api/notificacoes/${alvo.id}`, undefined, 'DELETE')).status, 404);
  assert.deepEqual(retrato(), antes);

  // Limpar tudo.
  const limpeza = await a.api('/api/notificacoes', undefined, 'DELETE');
  assert.equal(limpeza.status, 200);
  assert.deepEqual(limpeza.dados, { removidas: 2 });
  lista = await a.notificacoes();
  assert.deepEqual([lista.total, lista.naoLidas, lista.itens.length, lista.proximoCursor], [0, 0, 0, null]);
  assert.deepEqual(retrato(), antes);
  assert.equal(a.contar('SELECT COUNT(*) n FROM videos WHERE id=?', dois.videoIdBiblioteca), 1);
});

test('API: limite e cursor são validados; a paginação não repete nem perde itens', async t => {
  const a = await ambiente(t);
  await a.importar('vidok000001');
  const repo = new RepositorioNotificacoes(a.app.banco);
  for (let i = 0; i < 24; i++) {
    assert.ok(repo.inserir({ chave: `sintetica-${i}`, tipo: 'importacao', evento: 'concluido', trabalhoId: null, videoId: null,
      titulo: 'Importação concluída', descricao: 'O vídeo foi importado para a Biblioteca.', referencia: `Vídeo sintético ${i}`, detalhe: null }));
  }
  for (const consulta of ['?limite=0', '?limite=101', '?limite=abc', '?limite=1.5', '?cursor=nao-existe', '?grupo=invalido', '?grupo=todas']) {
    assert.equal((await a.api(`/api/notificacoes${consulta}`)).status, 422, consulta);
  }
  const p1 = await a.notificacoes('?limite=20');
  assert.equal(p1.itens.length, 20);
  assert.equal(p1.total, 25);
  assert.equal(p1.naoLidas, 25);
  assert.ok(p1.proximoCursor);
  assert.equal(p1.proximoCursor, p1.itens.at(-1)!.id);
  const p2 = await a.notificacoes(`?limite=20&cursor=${p1.proximoCursor}`);
  assert.equal(p2.itens.length, 5);
  assert.equal(p2.proximoCursor, null);
  const ids = [...p1.itens, ...p2.itens].map(n => n.id);
  assert.equal(new Set(ids).size, 25);
  // Sem `limite`, a página é de 20.
  assert.equal((await a.notificacoes()).itens.length, 20);
  // Os mais novos primeiro: a importação real (mais antiga) está na última página.
  assert.ok(p2.itens.some(n => n.referencia === 'Vídeo vidok000001'));
});

test('vídeo removido e histórico limpo: a notificação explica e mantém o restante', async t => {
  const a = await ambiente(t);
  const um = await a.importar('vidok000001');
  const dois = await a.importar('vidok000002');
  const remocao = await a.api('/api/biblioteca/lote', { acao: 'remover', ids: [um.videoIdBiblioteca] });
  assert.equal(remocao.status, 200, JSON.stringify(remocao));
  assert.equal(remocao.dados.processados, 1);

  let lista = await a.notificacoes();
  assert.equal(lista.total, 2, 'remover vídeo não apaga notificação');
  const doUm = lista.itens.find(n => n.videoId === um.videoIdBiblioteca)!;
  const doDois = lista.itens.find(n => n.videoId === dois.videoIdBiblioteca)!;
  assert.equal(doUm.videoDisponivel, false);
  assert.equal(doUm.trabalhoDisponivel, true);
  assert.equal(doUm.descricao, 'O vídeo foi importado para a Biblioteca.');
  assert.equal(doUm.titulo, 'Importação concluída');
  assert.ok(doUm.criadoEm);
  assert.equal(doDois.videoDisponivel, true);

  const limpeza = await a.api('/api/trabalhos/historico', { estados: ['concluido', 'falhou', 'cancelado'] }, 'DELETE');
  assert.equal(limpeza.status, 200, JSON.stringify(limpeza));
  lista = await a.notificacoes();
  assert.equal(lista.total, 2, 'limpar o histórico não apaga notificação');
  assert.ok(lista.itens.every(n => n.trabalhoDisponivel === false), 'sem trabalho, o painel explica e mantém o restante');
  assert.equal(lista.itens.find(n => n.videoId === dois.videoIdBiblioteca)!.videoDisponivel, true);
  assert.equal(lista.itens.find(n => n.videoId === um.videoIdBiblioteca)!.videoDisponivel, false);
});

test('nenhuma notificação guarda chave, comando, transcrição, resumo, endpoint ou mensagem bruta', async t => {
  const a = await ambiente(t);
  // Endpoint próprio com chave: provedor compatível com OpenAI.
  await a.configurarIA({ provedor: 'compativel', apiKey: 'CHAVE-SECRETA-123', timeoutSegundos: 5 });
  const comResumo = await a.api('/api/trabalhos', { tipo: 'importar-video', escopo: { url: url('vidok000001'), chaveRequisicao: randomUUID(), resumirAoImportar: true } });
  assert.equal(comResumo.status, 202, JSON.stringify(comResumo));
  await a.terminal(comResumo.dados.id);
  await a.filaVazia();
  await a.importar('vidindisp01');
  a.modo.falhar = 'TRANSCRICAO-SECRETA-vidok000002';
  const dois = await a.importar('vidok000002');
  await a.gerarResumos([dois.videoIdBiblioteca!]);
  await a.filaVazia();

  const linhas = a.app.banco.db.prepare('SELECT * FROM notificacoes').all();
  assert.equal(linhas.length, 5, 'importação com resumo automático (2), falha de importação, importação e falha de resumo');
  const bruto = JSON.stringify(linhas);
  for (const marcador of ['COMANDO-SECRETO', 'TRANSCRICAO-SECRETA', 'RESUMO-SECRETO', 'MENSAGEM-BRUTA', 'CORPO-PRIVADO', 'CHAVE-SECRETA', a.urlMock, 'Bearer', '127.0.0.1']) {
    assert.ok(!bruto.includes(marcador), `notificação não pode conter ${marcador}`);
  }
  const { itens } = await a.notificacoes();
  assert.deepEqual(itens.map(n => [n.tipo, n.evento]).sort(), [['importacao', 'concluido'], ['importacao', 'concluido'], ['importacao', 'falhou'], ['resumo', 'concluido'], ['resumo', 'falhou']]);
  assert.ok(itens.every(n => n.titulo && n.descricao && n.referencia));
});

test('transição terminal e notificação são atômicas: sem notificação, não há estado final', async t => {
  const a = await ambiente(t);
  a.app.banco.db.exec(`CREATE TRIGGER falha_notificacao BEFORE INSERT ON notificacoes BEGIN SELECT RAISE(ABORT, 'falha de teste'); END;`);
  const j = await a.criarTrabalho('importar-video', { url: url('vidok000001') });
  await dormir(600);
  const d = await a.api(`/api/trabalhos/${j.id}`);
  assert.equal(d.dados.estado, 'executando');
  assert.equal(d.dados.finalizadoEm, null);
  assert.equal(a.contar('SELECT COUNT(*) n FROM notificacoes'), 0);
  assert.equal(a.contar("SELECT COUNT(*) n FROM videos WHERE youtube_id='vidok000001'"), 0, 'o vídeo gravado na mesma transação também foi desfeito');

  // Sem a falha, o trabalho volta à fila ao reiniciar o motor e termina com a notificação.
  a.app.banco.db.exec('DROP TRIGGER falha_notificacao;');
  await a.reiniciar();
  const fim = await a.terminal(j.id);
  assert.equal(fim.estado, 'concluido');
  assert.equal((await a.notificacoes()).total, 1);
});
