/**
 * `GET /api/biblioteca/ids` (SPEC f7-selecao-resultados-notificacoes, item 1).
 *
 * "Selecionar todos os resultados" precisa dos IDs de TODO o conjunto da
 * consulta, e esse conjunto tem de ser exatamente o que a listagem paginada
 * mostra — com ou sem filtro. O teste compara as duas rotas, página a página,
 * em vários filtros, e confere o contrato do repositório em memória.
 *
 * Sem serviço, modelo ou YouTube real: os vídeos entram direto nas tabelas.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Video } from '@contextflow/compartilhado';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { RepositorioBibliotecaMemoria } from '../../src/motor/src/modulos/biblioteca/repositorio-memoria.ts';
import type { FiltroBiblioteca } from '../../src/motor/src/modulos/biblioteca/repositorio.ts';

const TOTAL = 620; // mais de uma página: a listagem entrega 500 por vez
const pasta = mkdtempSync(join(tmpdir(), 'contextflow-ids-'));
const app = criarAplicacao(carregarConfig({ CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste', CONTEXTFLOW_DADOS: pasta }));
app.iniciarPersistencia();

const video = (i: number): Video => ({
  id: `ids-${String(i).padStart(3, '0')}`,
  youtubeId: `y${String(i).padStart(10, '0')}`,
  titulo: `Vídeo ${String((i * 197) % TOTAL).padStart(3, '0')}`,
  canalId: i < 520 ? 'canal-alfa' : 'canal-beta',
  canalNome: i < 520 ? 'Canal Alfa' : 'Canal Beta',
  duracaoSegundos: 60 + (i * 37) % 900,
  url: `https://youtu.be/y${String(i).padStart(10, '0')}`,
  miniaturaUrl: null,
  publicadoEm: null,
  estado: i % 50 === 49 ? 'parcial' : 'pronto',
  criadoEm: new Date(Date.UTC(2026, 0, 1 + (i * 7) % 28, (i * 13) % 24, 0, 0)).toISOString(),
  atualizadoEm: '2026-01-01T00:00:00.000Z',
});

{
  const inserir = app.banco.db.prepare(`INSERT INTO videos(id,youtube_id,titulo,canal_id,canal_nome,duracao_segundos,url,miniatura_url,publicado_em,estado,criado_em,atualizado_em)
    VALUES(?,?,?,?,?,?,?,NULL,NULL,?,?,?)`);
  const versao = app.banco.db.prepare(`INSERT INTO resumos_versoes
    (id,video_id,estilo,revisao_instrucoes,revisao_transcricao,provedor,modelo,texto,estado,erro,trabalho_id,criado_em,atualizado_em)
    VALUES(?,?,'bullets','rev-1','transc-1','teste','modelo','Resumo.','pronto',NULL,NULL,?,?)`);
  for (let i = 0; i < TOTAL; i++) {
    const v = video(i);
    inserir.run(v.id, v.youtubeId, v.titulo, v.canalId, v.canalNome, v.duracaoSegundos, v.url, v.estado, v.criadoEm, v.atualizadoEm);
    // Um terço dos vídeos tem resumo pronto.
    if (i % 3 === 0) versao.run(`ver-${i}`, v.id, v.criadoEm, v.criadoEm);
  }
  // Uma coleção com parte dos vídeos.
  app.banco.db.prepare('INSERT INTO colecoes(id,titulo) VALUES(?,?)').run('col-ids', 'Coleção de prova');
  for (let i = 0; i < TOTAL; i += 2) app.banco.db.prepare('INSERT INTO colecao_videos(colecao_id,video_id) VALUES(?,?)').run('col-ids', video(i).id);
}

await new Promise<void>(ok => app.servidor.listen(0, '127.0.0.1', () => ok()));
const base = `http://127.0.0.1:${(app.servidor.address() as { port: number }).port}`;
const pedir = async (caminho: string) => {
  const r = await fetch(base + caminho);
  return { status: r.status, corpo: (await r.json()) as { ok: boolean; dados?: any; erro?: { codigo: string; mensagem: string } } };
};

/** IDs de todo o conjunto, lidos pela listagem paginada (o que a grade mostra). */
async function idsPaginados(parametros: Record<string, string>): Promise<{ ids: string[]; total: number }> {
  const ids: string[] = [];
  let total = 0;
  for (let cursor: string | null = null; ;) {
    const q = new URLSearchParams({ ...parametros, limite: '500' });
    if (cursor) q.set('cursor', cursor);
    const { status, corpo } = await pedir(`/api/biblioteca?${q}`);
    assert.equal(status, 200, `listagem: ${JSON.stringify(corpo.erro)}`);
    ids.push(...corpo.dados.itens.map((v: Video) => v.id));
    total = corpo.dados.total;
    cursor = corpo.dados.proximoCursor;
    if (!cursor) break;
  }
  return { ids, total };
}

const filtros: [string, Record<string, string>][] = [
  ['sem filtro (Biblioteca inteira)', {}],
  ['busca por título', { busca: 'Vídeo 01' }],
  ['canal', { canalId: 'canal-beta' }],
  ['estado', { estado: 'parcial' }],
  ['coleção', { colecaoId: 'col-ids' }],
  ['situação do resumo', { situacoes: 'pronto' }],
  ['situação combinada com canal', { situacoes: 'pronto,sem-resumo', canalId: 'canal-alfa' }],
  ['sem resumo (parâmetro antigo)', { temResumo: '0' }],
  ['intervalo de datas', { importadoDe: '2026-01-05T00:00:00.000Z', importadoAte: '2026-01-15T00:00:00.000Z' }],
  ['busca + canal + situação', { busca: 'Vídeo 1', canalId: 'canal-alfa', situacoes: 'pronto' }],
  ['um vídeo específico', { videoId: 'ids-007' }],
  ['resultado vazio', { busca: 'não existe em lugar nenhum' }],
];

for (const [nome, parametros] of filtros) {
  test(`IDs e listagem paginada concordam — ${nome}`, async () => {
    const q = new URLSearchParams(parametros);
    const { status, corpo } = await pedir(`/api/biblioteca/ids?${q}`);
    assert.equal(status, 200, `ids: ${JSON.stringify(corpo.erro)}`);
    const ids: string[] = corpo.dados.ids;
    assert.equal(corpo.dados.total, ids.length, 'total é o tamanho do conjunto');
    assert.equal(new Set(ids).size, ids.length, 'sem repetição');
    const paginado = await idsPaginados(parametros);
    assert.equal(ids.length, paginado.total, 'mesmo total da listagem');
    assert.deepEqual([...ids].sort(), [...paginado.ids].sort(), 'mesmo conjunto');
  });
}

test('a ordenação não muda o conjunto de IDs', async () => {
  const a = await pedir('/api/biblioteca/ids?ordenacao=titulo&ordenacaoDirecao=asc');
  const b = await pedir('/api/biblioteca/ids?ordenacao=criado_em&ordenacaoDirecao=desc&limite=10&cursor=ids-100');
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.deepEqual([...a.corpo.dados.ids].sort(), [...b.corpo.dados.ids].sort());
  assert.equal(a.corpo.dados.ids.length, TOTAL);
});

/*
 * SPEC 2026-12-22-ordem-da-tela: a cópia e a exportação seguem a ordem da
 * grade, e a grade é a listagem paginada. Os IDs de `/api/biblioteca/ids`
 * precisam sair na MESMA ordem dela — em cada ordenação e direção, inclusive
 * nas colunas calculadas —, ou a tela e o arquivo divergiriam.
 */
test('sem parâmetros, os IDs saem na ordem padrão da listagem', async () => {
  const { status, corpo } = await pedir('/api/biblioteca/ids');
  assert.equal(status, 200, `ids: ${JSON.stringify(corpo.erro)}`);
  const paginado = await idsPaginados({});
  assert.deepEqual(corpo.dados.ids, paginado.ids, 'mesma ordem da listagem');
  assert.equal(corpo.dados.ids[0], paginado.ids[0], 'o primeiro da tela é o primeiro da lista');
});

for (const campo of ['criado_em', 'titulo', 'canal', 'duracao', 'estado', 'resumo', 'resumo_estado', 'resumo_em']) {
  for (const direcao of ['asc', 'desc']) {
    test(`IDs na ordem da listagem — ${campo} ${direcao}`, async () => {
      const parametros = { ordenacao: campo, ordenacaoDirecao: direcao };
      const { status, corpo } = await pedir(`/api/biblioteca/ids?${new URLSearchParams(parametros)}`);
      assert.equal(status, 200, `ids: ${JSON.stringify(corpo.erro)}`);
      const paginado = await idsPaginados(parametros);
      assert.equal(corpo.dados.ids.length, paginado.ids.length, 'mesmo total da listagem');
      assert.deepEqual(corpo.dados.ids, paginado.ids, 'mesma ordem da listagem paginada');
    });
  }
}

test('com filtro e ordenação, os IDs saem na ordem da listagem daquele recorte', async () => {
  const parametros = { canalId: 'canal-beta', ordenacao: 'titulo', ordenacaoDirecao: 'desc' };
  const { status, corpo } = await pedir(`/api/biblioteca/ids?${new URLSearchParams(parametros)}`);
  assert.equal(status, 200, `ids: ${JSON.stringify(corpo.erro)}`);
  const paginado = await idsPaginados(parametros);
  assert.deepEqual(corpo.dados.ids, paginado.ids);
  assert.ok(corpo.dados.ids.length > 0 && corpo.dados.ids.length < TOTAL, 'o recorte é menor que a biblioteca');
});

test('a rota literal não é capturada por /api/biblioteca/:id', async () => {
  const { corpo } = await pedir('/api/biblioteca/ids');
  assert.ok(Array.isArray(corpo.dados.ids), 'devolve lista de IDs, não um vídeo');
  assert.equal(corpo.dados.ids.length, TOTAL);
  const video = await pedir('/api/biblioteca/ids-007');
  assert.equal(video.status, 200);
  assert.equal(video.corpo.dados.id, 'ids-007');
});

test('erros de validação são os mesmos da listagem', async () => {
  for (const caminho of ['/api/biblioteca/ids?situacoes=inexistente', '/api/biblioteca?situacoes=inexistente']) {
    const { status, corpo } = await pedir(caminho);
    assert.equal(status, 422, caminho);
    assert.equal(corpo.ok, false);
  }
  for (const caminho of ['/api/biblioteca/ids?temResumo=2', '/api/biblioteca?temResumo=2']) {
    assert.equal((await pedir(caminho)).status, 422, caminho);
  }
  assert.equal((await pedir('/api/biblioteca/ids?estado=nao-existe')).status, 422);
  // SPEC 2026-12-22-ordem-da-tela: a ordenação passou a valer para os IDs.
  for (const caminho of ['/api/biblioteca/ids?ordenacao=inexistente', '/api/biblioteca?ordenacao=inexistente']) {
    const { status, corpo } = await pedir(caminho);
    assert.equal(status, 422, caminho);
    assert.equal(corpo.erro?.mensagem, 'Ordenação inválida.');
  }
  for (const caminho of ['/api/biblioteca/ids?ordenacaoDirecao=diagonal', '/api/biblioteca?ordenacaoDirecao=diagonal']) {
    const { status, corpo } = await pedir(caminho);
    assert.equal(status, 422, caminho);
    assert.equal(corpo.erro?.mensagem, 'Direção deve ser asc ou desc.');
  }
  assert.equal((await pedir('/api/biblioteca/ids?ordenacao=titulo')).status, 200, 'só o campo, direção padrão');
});

test('contrato do repositório em memória: listarIds devolve o conjunto na ordem de consultar', async () => {
  const repo = new RepositorioBibliotecaMemoria();
  for (let i = 0; i < 40; i++) await repo.inserir(video(i));
  const filtro: FiltroBiblioteca = { canalId: 'canal-alfa', busca: 'Vídeo 0' };
  const pagina = await repo.consultar({ filtro, cursor: null, limite: 7 });
  const ids = await repo.listarIds(filtro);
  assert.equal(ids.length, pagina.total);
  assert.deepEqual(ids.slice(0, 7), pagina.itens.map(v => v.id), 'os primeiros são os da primeira página, na ordem');
  const todos = async (f: FiltroBiblioteca) => (await repo.consultar({ filtro: f, cursor: null, limite: 500 })).itens.map(v => v.id);
  assert.deepEqual(ids, await todos(filtro));
  assert.deepEqual(await repo.listarIds({}), await todos({}), 'sem filtro, o padrão da listagem');
  const porTitulo: FiltroBiblioteca = { ordenacao: 'titulo', ordenacaoDirecao: 'asc' };
  assert.deepEqual(await repo.listarIds(porTitulo), await todos(porTitulo), 'com ordenação');
});

test.after(async () => {
  await app.encerrar();
  rmSync(pasta, { recursive: true, force: true });
});
