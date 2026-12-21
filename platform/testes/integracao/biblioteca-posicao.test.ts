/**
 * `GET /api/biblioteca/posicao` e leitura barata do resumo (SPEC
 * f8-atualizacao-biblioteca-por-linha, contratos 3.1 e 3.2).
 *
 * A Biblioteca insere a linha nova no índice que o motor informa; se esse
 * índice não for exatamente o da listagem paginada (com os mesmos filtros,
 * ordenação e desempate), a linha entra fora de ordem. O teste compara as duas
 * rotas em vários filtros e ordenações, e confere o contrato do repositório
 * em memória.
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
const pasta = mkdtempSync(join(tmpdir(), 'contextflow-posicao-'));
const app = criarAplicacao(carregarConfig({ CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste', CONTEXTFLOW_DADOS: pasta }));
app.iniciarPersistencia();

/** Datas em grupos de três iguais e títulos repetidos: exercitam o desempate. */
const video = (i: number): Video => ({
  id: `pos-${String(i).padStart(3, '0')}`,
  youtubeId: `y${String(i).padStart(10, '0')}`,
  titulo: `Vídeo ${String((i * 197) % 200).padStart(3, '0')}`,
  canalId: i < 520 ? 'canal-alfa' : 'canal-beta',
  canalNome: i < 520 ? (i % 2 ? 'Canal Alfa' : 'Canal Alfa 2') : 'Canal Beta',
  duracaoSegundos: i % 7 === 0 ? null : 60 + (i * 37) % 900,
  url: `https://youtu.be/y${String(i).padStart(10, '0')}`,
  miniaturaUrl: null,
  publicadoEm: null,
  estado: i % 50 === 49 ? 'parcial' : 'pronto',
  criadoEm: new Date(Date.UTC(2026, 0, 1 + Math.floor(i / 3) % 28, (Math.floor(i / 3) * 13) % 24, 0, 0)).toISOString(),
  atualizadoEm: '2026-01-01T00:00:00.000Z',
});

{
  const inserir = app.banco.db.prepare(`INSERT INTO videos(id,youtube_id,titulo,canal_id,canal_nome,duracao_segundos,url,miniatura_url,publicado_em,estado,criado_em,atualizado_em)
    VALUES(?,?,?,?,?,?,?,NULL,NULL,?,?,?)`);
  const versao = app.banco.db.prepare(`INSERT INTO resumos_versoes
    (id,video_id,estilo,revisao_instrucoes,revisao_transcricao,provedor,modelo,texto,estado,erro,trabalho_id,criado_em,atualizado_em)
    VALUES(?,?,'bullets','rev-1','transc-1','teste','modelo','Resumo.','pronto',NULL,NULL,?,?)`);
  const transcricao = app.banco.db.prepare(`INSERT INTO transcricoes(id,video_id,idioma,origem,estado,motivo,atualizado_em) VALUES(?,?,'pt','manual','pronta',NULL,?)`);
  const segmento = app.banco.db.prepare('INSERT INTO segmentos(transcricao_id,ordem,inicio_ms,fim_ms,texto) VALUES(?,?,?,?,?)');
  for (let i = 0; i < TOTAL; i++) {
    const v = video(i);
    inserir.run(v.id, v.youtubeId, v.titulo, v.canalId, v.canalNome, v.duracaoSegundos, v.url, v.estado, v.criadoEm, v.atualizadoEm);
    if (i % 3 === 0) versao.run(`ver-${i}`, v.id, v.criadoEm, v.criadoEm);
    if (i < 5) {
      transcricao.run(`tr-${i}`, v.id, v.criadoEm);
      for (let s = 0; s < 4; s++) segmento.run(`tr-${i}`, s, s * 4000, s * 4000 + 3900, `Trecho ${s}.`);
    }
  }
  app.banco.db.prepare('INSERT INTO colecoes(id,titulo) VALUES(?,?)').run('col-pos', 'Coleção de prova');
  for (let i = 0; i < TOTAL; i += 2) app.banco.db.prepare('INSERT INTO colecao_videos(colecao_id,video_id) VALUES(?,?)').run('col-pos', video(i).id);
}

await new Promise<void>(ok => app.servidor.listen(0, '127.0.0.1', () => ok()));
const base = `http://127.0.0.1:${(app.servidor.address() as { port: number }).port}`;
const pedir = async (caminho: string) => {
  const r = await fetch(base + caminho);
  return { status: r.status, corpo: (await r.json()) as { ok: boolean; dados?: any; erro?: { codigo: string; mensagem: string } } };
};

/** Ordem completa da listagem paginada (o que a grade mostra). */
async function ordemPaginada(parametros: Record<string, string>): Promise<{ ids: string[]; total: number }> {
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

const casos: [string, Record<string, string>][] = [
  ['data, mais novos primeiro', {}],
  ['data, mais antigos primeiro', { ordenacao: 'criado_em', ordenacaoDirecao: 'asc' }],
  ['título crescente', { ordenacao: 'titulo', ordenacaoDirecao: 'asc' }],
  ['título decrescente', { ordenacao: 'titulo', ordenacaoDirecao: 'desc' }],
  ['canal', { ordenacao: 'canal', ordenacaoDirecao: 'asc' }],
  ['canal decrescente', { ordenacao: 'canal', ordenacaoDirecao: 'desc' }],
  ['duração (com vídeos sem duração)', { ordenacao: 'duracao', ordenacaoDirecao: 'asc' }],
  ['duração decrescente', { ordenacao: 'duracao', ordenacaoDirecao: 'desc' }],
  ['estado', { ordenacao: 'estado', ordenacaoDirecao: 'asc' }],
  ['com busca', { busca: 'Vídeo 01', ordenacao: 'titulo' }],
  ['com canal', { canalId: 'canal-beta', ordenacao: 'titulo', ordenacaoDirecao: 'desc' }],
  ['com coleção', { colecaoId: 'col-pos', ordenacao: 'duracao' }],
  ['com situação do resumo', { situacoes: 'pronto', ordenacao: 'criado_em', ordenacaoDirecao: 'asc' }],
  ['com intervalo de datas', { importadoDe: '2026-01-05T00:00:00.000Z', importadoAte: '2026-01-15T00:00:00.000Z', ordenacao: 'titulo' }],
  ['com estado', { estado: 'parcial', ordenacao: 'titulo' }],
];

for (const [nome, parametros] of casos) {
  test(`posição e listagem paginada concordam — ${nome}`, async () => {
    const { ids, total } = await ordemPaginada(parametros);
    // Pede em blocos de 100 (teto da rota) cobrindo todo o conjunto.
    for (let inicio = 0; inicio < ids.length; inicio += 100) {
      const bloco = ids.slice(inicio, inicio + 100);
      const q = new URLSearchParams({ ...parametros, videoIds: bloco.join(',') });
      const { status, corpo } = await pedir(`/api/biblioteca/posicao?${q}`);
      assert.equal(status, 200, `posição: ${JSON.stringify(corpo.erro)}`);
      assert.equal(corpo.dados.total, total, 'mesmo total da listagem');
      for (const item of corpo.dados.itens) {
        assert.equal(item.posicao, ids.indexOf(item.videoId), `posição de ${item.videoId}`);
        assert.equal(item.video.id, item.videoId, 'vídeo completo devolvido');
      }
    }
  });
}

test('vídeo que o filtro esconde vem sem posição, mas com o vídeo', async () => {
  const { status, corpo } = await pedir('/api/biblioteca/posicao?canalId=canal-beta&videoIds=pos-000,pos-600,pos-999');
  assert.equal(status, 200);
  const porId = new Map<string, any>(corpo.dados.itens.map((i: any) => [i.videoId, i]));
  const doCanal = await ordemPaginada({ canalId: 'canal-beta' });
  assert.equal(porId.get('pos-000').posicao, null, 'canal alfa não passa no filtro');
  assert.equal(porId.get('pos-000').video.titulo, video(0).titulo);
  assert.equal(porId.get('pos-600').posicao, doCanal.ids.indexOf('pos-600'), 'posição dentro do conjunto filtrado');
  assert.equal(porId.get('pos-999').posicao, null, 'não existe');
  assert.equal(porId.get('pos-999').video, null);
  assert.equal(corpo.dados.total, 100);
  assert.equal(corpo.dados.total, doCanal.total);
});

test('a posição é a do vídeo dentro do conjunto filtrado', async () => {
  const { ids } = await ordemPaginada({ busca: 'Vídeo 01' });
  const { corpo } = await pedir(`/api/biblioteca/posicao?busca=${encodeURIComponent('Vídeo 01')}&videoIds=${ids.at(-1)},${ids[0]}`);
  assert.equal(corpo.dados.itens[0].posicao, ids.length - 1);
  assert.equal(corpo.dados.itens[1].posicao, 0);
});

test('ordenação por resumo e situação do resumo é recusada (a interface recarrega)', async () => {
  for (const ordenacao of ['resumo', 'resumo_estado']) {
    const { status, corpo } = await pedir(`/api/biblioteca/posicao?ordenacao=${ordenacao}&videoIds=pos-000`);
    assert.equal(status, 422, ordenacao);
    assert.equal(corpo.ok, false);
  }
});

test('validação: lista vazia, id inválido e mais de 100 ids', async () => {
  assert.equal((await pedir('/api/biblioteca/posicao')).status, 422);
  assert.equal((await pedir('/api/biblioteca/posicao?videoIds=')).status, 422);
  assert.equal((await pedir('/api/biblioteca/posicao?videoIds=pos-000,nao%20existe')).status, 422);
  const muitos = Array.from({ length: 101 }, (_, i) => video(i).id).join(',');
  assert.equal((await pedir(`/api/biblioteca/posicao?videoIds=${muitos}`)).status, 422);
  const cem = Array.from({ length: 100 }, (_, i) => video(i).id).join(',');
  assert.equal((await pedir(`/api/biblioteca/posicao?videoIds=${cem}`)).status, 200);
  // Os mesmos filtros inválidos da listagem.
  assert.equal((await pedir('/api/biblioteca/posicao?videoIds=pos-000&situacoes=inexistente')).status, 422);
  assert.equal((await pedir('/api/biblioteca/posicao?videoIds=pos-000&estado=nao-existe')).status, 422);
});

test('a rota literal não é capturada por /api/biblioteca/:id', async () => {
  const { corpo } = await pedir('/api/biblioteca/posicao?videoIds=pos-007');
  assert.ok(Array.isArray(corpo.dados.itens), 'devolve posições, não um vídeo');
  const video7 = await pedir('/api/biblioteca/pos-007');
  assert.equal(video7.corpo.dados.id, 'pos-007');
});

test('resumo: sem `desatualizado=1` a transcrição não é carregada', async () => {
  const sem = await pedir('/api/biblioteca/pos-000/resumo');
  assert.equal(sem.status, 200);
  assert.equal(sem.corpo.dados.texto, 'Resumo.');
  assert.ok(!('desatualizado' in sem.corpo.dados), 'campo ausente: a transcrição não foi lida');
  const com = await pedir('/api/biblioteca/pos-000/resumo?desatualizado=1');
  assert.equal(com.status, 200);
  assert.equal(com.corpo.dados.desatualizado, true, 'revisão da transcrição não bate com a da versão');
  const semResumo = await pedir('/api/biblioteca/pos-001/resumo');
  assert.equal(semResumo.status, 200);
  assert.equal(semResumo.corpo.dados.estado, 'pendente');
  assert.equal((await pedir('/api/biblioteca/pos-999/resumo')).status, 404);
});

test('contrato do repositório em memória: posicoes devolve o índice de consultar', async () => {
  const repo = new RepositorioBibliotecaMemoria();
  for (let i = 0; i < 40; i++) await repo.inserir(video(i));
  const filtros: FiltroBiblioteca[] = [{}, { canalId: 'canal-alfa' }, { busca: 'Vídeo 0', ordenacao: 'titulo', ordenacaoDirecao: 'desc' }];
  for (const filtro of filtros) {
    const pagina = await repo.consultar({ filtro, cursor: null, limite: 500 });
    const { total, itens } = await repo.posicoes(filtro, pagina.itens.map((v) => v.id).concat('nao-existe'));
    assert.equal(total, pagina.total);
    for (const item of itens.slice(0, pagina.itens.length)) assert.equal(item.posicao, pagina.itens.findIndex((v) => v.id === item.videoId));
    assert.deepEqual(itens.at(-1), { videoId: 'nao-existe', posicao: null, video: null });
  }
  await assert.rejects(() => repo.posicoes({ ordenacao: 'resumo' }, ['pos-000']), /posição não é calculada/);
});

test.after(async () => {
  await app.encerrar();
  rmSync(pasta, { recursive: true, force: true });
});
