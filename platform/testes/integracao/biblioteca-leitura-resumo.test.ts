/**
 * F8, fatia 2 — estado de leitura por vídeo e coluna "Resumo em"
 * (SPEC f8-estado-de-leitura-e-resumo-em, contratos 3.1 e 3.2).
 *
 * O que este teste prova, sem serviço, modelo ou YouTube real (os vídeos
 * entram direto nas tabelas):
 *
 *  - a migração 9 preenche `resumo_em` do acervo existente com a MESMA regra
 *    que decide o resumo exibido, cria os gatilhos e sabe reverter;
 *  - os gatilhos mantêm `resumo_em` em dia por todos os caminhos (versão que
 *    fica pronta, fixação, desafixação, remoção, linha legada);
 *  - a coluna gravada concorda com a leitura do resumo exibido;
 *  - `PATCH /api/biblioteca/:id/lido` grava e zera, é idempotente e não é
 *    afetado por regerar o resumo;
 *  - filtros `lido`, `resumoDe`, `resumoAte` e a ordenação `resumo_em` (com
 *    os sem resumo no fim) valem igual na lista, nos IDs e na posição;
 *  - o repositório em memória espelha os mesmos filtros e a mesma ordem.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Video } from '@contextflow/compartilhado';
import { Banco, MIGRACOES } from '../../src/motor/src/persistencia/banco.ts';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { RepositorioBibliotecaMemoria } from '../../src/motor/src/modulos/biblioteca/repositorio-memoria.ts';
import { RepositorioBibliotecaSqlite } from '../../src/motor/src/modulos/biblioteca/repositorio-sqlite.ts';
import { RepositorioResumosLeituraSqlite } from '../../src/motor/src/persistencia/repositorio-resumos-leitura.ts';

const TOTAL = 120; // mais de uma página de 50: exercita o cursor
const pasta = mkdtempSync(join(tmpdir(), 'contextflow-leitura-resumo-'));
const app = criarAplicacao(carregarConfig({ CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste', CONTEXTFLOW_DADOS: pasta }));
app.iniciarPersistencia();
const db = app.banco.db;

const inserirVideo = db.prepare(`INSERT INTO videos(id,youtube_id,titulo,canal_id,canal_nome,duracao_segundos,url,miniatura_url,publicado_em,estado,criado_em,atualizado_em)
  VALUES(?,?,?,?,?,?,?,NULL,NULL,'pronto',?,?)`);
const inserirVersao = db.prepare(`INSERT INTO resumos_versoes
  (id,video_id,estilo,revisao_instrucoes,revisao_transcricao,provedor,modelo,texto,estado,erro,trabalho_id,criado_em,atualizado_em)
  VALUES(?,?,'bullets','rev-1','transc-1','teste','modelo',?,?,NULL,NULL,?,?)`);
const inserirLegado = db.prepare(`INSERT INTO resumos
  (video_id,provedor,modelo,versao_prompt,revisao_transcricao,texto,estado,erro,criado_em,atualizado_em)
  VALUES(?,?,?,?,?,?,?,NULL,?,?)`);

const T = (dia: number, hora = 0, minuto = 0) => new Date(Date.UTC(2026, 2, dia, hora, minuto, 0)).toISOString();

/** Vídeo `i`: 1 em cada 5 não tem resumo; os demais têm instantes conhecidos. */
const video = (i: number): Video => ({
  id: `lr-${String(i).padStart(3, '0')}`,
  youtubeId: `z${String(i).padStart(10, '0')}`,
  titulo: `Vídeo ${String(i).padStart(3, '0')}`,
  canalId: i < TOTAL / 2 ? 'canal-alfa' : 'canal-beta',
  canalNome: i < TOTAL / 2 ? 'Canal Alfa' : 'Canal Beta',
  duracaoSegundos: 60 + (i * 37) % 900,
  url: `https://youtu.be/z${String(i).padStart(10, '0')}`,
  miniaturaUrl: null,
  publicadoEm: null,
  estado: 'pronto',
  criadoEm: T(1 + Math.floor(i / 4), i % 24), // grupos de quatro com a mesma data
  atualizadoEm: T(1),
});

{
  for (let i = 0; i < TOTAL; i++) {
    const v = video(i);
    inserirVideo.run(v.id, v.youtubeId, v.titulo, v.canalId, v.canalNome, v.duracaoSegundos, v.url, v.criadoEm, v.atualizadoEm);
    const grupo = i % 5;
    if (grupo === 1) inserirVersao.run(`ver-${i}-a`, v.id, 'Resumo antigo.', 'pronto', T(2, 10), T(2, 10));
    if (grupo === 2) inserirVersao.run(`ver-${i}-a`, v.id, 'Resumo do meio.', 'pronto', T(3, 12), T(3, 12));
    if (grupo === 3) inserirVersao.run(`ver-${i}-a`, v.id, 'Resumo novo.', 'pronto', T(4, 15), T(4, 15));
    if (grupo === 4) {
      // Empate de data: o texto mais longo desempata.
      inserirVersao.run(`ver-${i}-a`, v.id, 'Curto.', 'pronto', T(5, 9), T(5, 9));
      inserirVersao.run(`ver-${i}-b`, v.id, 'Texto bem mais longo, que vence o empate.', 'pronto', T(5, 9), T(5, 9));
    }
  }
}

await new Promise<void>(ok => app.servidor.listen(0, '127.0.0.1', () => ok()));
const base = `http://127.0.0.1:${(app.servidor.address() as { port: number }).port}`;
const pedir = async (caminho: string, init?: RequestInit) => {
  const r = await fetch(base + caminho, { ...(init ? { ...init, headers: { 'content-type': 'application/json', ...(init.headers ?? {}) } } : {}) });
  return { status: r.status, corpo: (await r.json()) as { ok: boolean; dados?: any; erro?: { codigo: string; mensagem: string } } };
};
const patch = (id: string, corpo: unknown) => pedir(`/api/biblioteca/${id}/lido`, { method: 'PATCH', body: JSON.stringify(corpo) });
const consulta = (parametros: Record<string, string> = {}) => `/api/biblioteca?${new URLSearchParams({ limite: '500', ...parametros })}`;

/** Ordem completa da listagem paginada (a que a grade mostra). */
async function ordemPaginada(parametros: Record<string, string>): Promise<{ ids: string[]; total: number; itens: Video[] }> {
  const ids: string[] = [];
  const itens: Video[] = [];
  let total = 0;
  for (let cursor: string | null = null; ;) {
    const q = new URLSearchParams({ ...parametros, limite: '50' });
    if (cursor) q.set('cursor', cursor);
    const { status, corpo } = await pedir(`/api/biblioteca?${q}`);
    assert.equal(status, 200, `listagem: ${JSON.stringify(corpo.erro)}`);
    itens.push(...corpo.dados.itens);
    ids.push(...corpo.dados.itens.map((v: Video) => v.id));
    total = corpo.dados.total;
    cursor = corpo.dados.proximoCursor;
    if (!cursor) break;
  }
  return { ids, total, itens };
}

/* ------------------------------------------------------------- migração ---- */

test('migração 9: base na versão 8 ganha as colunas, preenche o acervo e sabe reverter', () => {
  const banco = Banco.abrir({ arquivo: ':memory:' });
  try {
    assert.equal(banco.migrar(MIGRACOES.filter(m => m.versao <= 8)), 8);
    const b = banco.db;
    const v = (id: string) => b.prepare(`INSERT INTO videos(id,youtube_id,titulo,url,estado,criado_em,atualizado_em) VALUES(?,?,?,?,'pronto',?,?)`)
      .run(id, `m9-${id}`, id, `https://youtu.be/${id}`, T(1), T(1));
    const versao = (id: string, videoId: string, texto: string | null, estado: string, quando: string) => b.prepare(`INSERT INTO resumos_versoes
      (id,video_id,estilo,revisao_instrucoes,revisao_transcricao,provedor,modelo,texto,estado,erro,trabalho_id,criado_em,atualizado_em)
      VALUES(?,?,'bullets','rev-1','transc-1','teste','modelo',?,?,NULL,NULL,?,?)`).run(id, videoId, texto, estado, quando, quando);
    const legado = (videoId: string, texto: string, quando: string) => b.prepare(`INSERT INTO resumos
      (video_id,provedor,modelo,versao_prompt,revisao_transcricao,texto,estado,erro,criado_em,atualizado_em)
      VALUES(?,'teste','modelo','rev-1','transc-1',?,'pronto',NULL,?,?)`).run(videoId, texto, quando, quando);

    v('m-antigo'); legado('m-antigo', 'Só a linha legada.', T(2, 8));
    v('m-pendente'); versao('m-pendente-1', 'm-pendente', null, 'pendente', T(2, 9));
    v('m-um'); versao('m-um-1', 'm-um', 'Um resumo.', 'pronto', T(2, 10));
    v('m-dois'); versao('m-dois-1', 'm-dois', 'Antigo.', 'pronto', T(2, 11)); versao('m-dois-2', 'm-dois', 'Recente.', 'pronto', T(3, 11));
    v('m-empate'); versao('m-empate-1', 'm-empate', 'Curto.', 'pronto', T(4, 9)); versao('m-empate-2', 'm-empate', 'Longo, que vence o empate.', 'pronto', T(4, 9));
    v('m-fixado'); versao('m-fixado-1', 'm-fixado', 'Antigo.', 'pronto', T(2, 12)); versao('m-fixado-2', 'm-fixado', 'Recente.', 'pronto', T(3, 12));
    b.prepare('INSERT INTO resumos_selecoes(video_id,versao_id,atualizado_em) VALUES(?,?,?)').run('m-fixado', 'm-fixado-1', T(3, 13));
    // A linha legada é MAIS recente, mas tem versão pronta com a mesma chave e o mesmo texto: quem manda é a versão.
    v('m-legado-com-versao'); legado('m-legado-com-versao', 'Mesmo texto.', T(2, 15)); versao('m-legado-com-versao-1', 'm-legado-com-versao', 'Mesmo texto.', 'pronto', T(2, 14));
    v('m-nada');

    assert.equal(banco.migrar(), 1, 'a migração 9 é a única pendente');
    assert.equal(banco.versaoAtual(), 9);
    const resumoEm = (id: string) => (b.prepare('SELECT resumo_em FROM videos WHERE id=?').get(id) as { resumo_em: string | null }).resumo_em;
    assert.equal(resumoEm('m-antigo'), T(2, 8), 'linha legada sem versão');
    assert.equal(resumoEm('m-pendente'), null, 'versão pendente não é resumo exibido');
    assert.equal(resumoEm('m-um'), T(2, 10));
    assert.equal(resumoEm('m-dois'), T(3, 11), 'o mais recente');
    assert.equal(resumoEm('m-empate'), T(4, 9));
    assert.equal(resumoEm('m-fixado'), T(2, 12), 'a versão fixada, não a mais recente');
    assert.equal(resumoEm('m-legado-com-versao'), T(2, 14));
    assert.equal(resumoEm('m-nada'), null);
    assert.equal((b.prepare('SELECT COUNT(*) n FROM videos WHERE lido_em IS NOT NULL').get() as { n: number }).n, 0, 'ninguém começa lido');
    const gatilhos = (b.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='trigger' AND name LIKE 'videos_resumo_em_%'").get() as { n: number }).n;
    assert.equal(gatilhos, 9);

    // Reversão: gatilhos e colunas saem; o acervo continua legível como antes.
    banco.reverterPara(8);
    assert.equal(banco.versaoAtual(), 8);
    assert.equal((b.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='trigger' AND name LIKE 'videos_resumo_em_%'").get() as { n: number }).n, 0);
    assert.equal((b.prepare('SELECT titulo FROM videos WHERE id=?').get('m-um') as { titulo: string }).titulo, 'm-um');
    assert.throws(() => b.prepare('SELECT resumo_em FROM videos').get(), /no such column/);
    assert.throws(() => b.prepare('SELECT lido_em FROM videos').get(), /no such column/);
    assert.equal((b.prepare('SELECT COUNT(*) n FROM videos').get() as { n: number }).n, 8, 'a reversão não apaga vídeos');

    // E dá para migrar de novo (a reversão não deixa estado sujo).
    assert.equal(banco.migrar(), 1);
    assert.equal(resumoEm('m-fixado'), T(2, 12));
  } finally {
    banco.fechar();
  }
});

/* -------------------------------------------------------------- gatilhos ---- */

test('gatilhos: resumo_em acompanha o resumo exibido por todos os caminhos', async () => {
  const id = 'lr-gatilhos';
  inserirVideo.run(id, 'zgatilhos000', 'Gatilhos', 'canal-alfa', 'Canal Alfa', 60, 'https://youtu.be/zgatilhos000', T(1), T(1));
  const coluna = () => (db.prepare('SELECT resumo_em FROM videos WHERE id=?').get(id) as { resumo_em: string | null }).resumo_em;
  const pelaApi = async () => (await pedir(`/api/biblioteca/${id}`)).corpo.dados.resumoEm as string | null;

  assert.equal(coluna(), null, 'vídeo novo começa sem resumo');
  assert.equal(await pelaApi(), null);

  // 1. versão enfileirada (pendente) e depois pronta.
  inserirVersao.run('g-1', id, null, 'pendente', T(6, 10), T(6, 10));
  assert.equal(coluna(), null, 'pendente não conta');
  db.prepare("UPDATE resumos_versoes SET texto='Primeiro.', estado='pronto', atualizado_em=? WHERE id='g-1'").run(T(6, 11));
  assert.equal(coluna(), T(6, 11), 'ficou pronta');
  assert.equal(await pelaApi(), T(6, 11));

  // 2. versão mais recente passa a ser a exibida.
  inserirVersao.run('g-2', id, 'Segundo.', 'pronto', T(7, 9), T(7, 9));
  assert.equal(coluna(), T(7, 9));
  // 3. fixar a antiga: a coluna volta no tempo.
  db.prepare('INSERT INTO resumos_selecoes(video_id,versao_id,atualizado_em) VALUES(?,?,?)').run(id, 'g-1', T(7, 10));
  assert.equal(coluna(), T(6, 11), 'versão fixada');
  // 4. desafixar: volta a mais recente.
  db.prepare('DELETE FROM resumos_selecoes WHERE video_id=?').run(id);
  assert.equal(coluna(), T(7, 9));
  // 5. versão com falha não encobre a pronta.
  inserirVersao.run('g-3', id, null, 'erro', T(8, 9), T(8, 9));
  assert.equal(coluna(), T(7, 9));
  // 6. remover a exibida: sobra a anterior.
  db.prepare("DELETE FROM resumos_versoes WHERE id='g-2'").run();
  assert.equal(coluna(), T(6, 11));
  // 7. linha legada sem versão correspondente entra na regra.
  db.prepare("DELETE FROM resumos_versoes WHERE id='g-1'").run();
  assert.equal(coluna(), null);
  inserirLegado.run(id, 'teste', 'modelo', 'rev-1', 'transc-1', 'Legado.', 'pronto', T(9, 9), T(9, 9));
  assert.equal(coluna(), T(9, 9), 'linha legada');
  // 8. remover a legada: volta a não ter resumo.
  db.prepare('DELETE FROM resumos WHERE video_id=?').run(id);
  assert.equal(coluna(), null);
  assert.equal(await pelaApi(), null);
});

test('a coluna gravada concorda com a leitura do resumo exibido', async () => {
  const leitura = new RepositorioResumosLeituraSqlite(db);
  const { itens } = await ordemPaginada({});
  assert.equal(itens.length, TOTAL + 1, 'os 120 semeados mais o vídeo dos gatilhos');
  for (const v of itens) {
    const exibido = await leitura.porVideo(v.id);
    const esperado = exibido?.estado === 'pronto' ? exibido.atualizadoEm : null;
    assert.equal(v.resumoEm ?? null, esperado, `resumoEm de ${v.id}`);
    assert.equal(v.lidoEm ?? null, null, `${v.id} começa não lido`);
  }
});

/* ----------------------------------------------------------------- lido ---- */

test('PATCH /api/biblioteca/:id/lido marca, desmarca e é idempotente', async () => {
  const id = 'lr-001';
  const marcado = await patch(id, { lido: true });
  assert.equal(marcado.status, 200, JSON.stringify(marcado.corpo.erro));
  assert.equal(marcado.corpo.dados.videoId, id);
  assert.equal(marcado.corpo.dados.lido, true);
  assert.ok(!Number.isNaN(Date.parse(marcado.corpo.dados.lidoEm)), 'data/hora ISO da leitura');
  const lidoEm = marcado.corpo.dados.lidoEm as string;

  // Informar o mesmo estado de novo não alterna nem apaga a data.
  const deNovo = await patch(id, { lido: true });
  assert.equal(deNovo.status, 200);
  assert.equal(deNovo.corpo.dados.lidoEm, lidoEm, 'idempotente: a data da leitura não muda');

  const lista = await pedir(consulta({ videoId: id }));
  assert.equal(lista.corpo.dados.itens[0].lidoEm, lidoEm, 'a lista mostra o estado');
  const porId = await pedir(`/api/biblioteca/${id}`);
  assert.equal(porId.corpo.dados.lidoEm, lidoEm);

  const desmarcado = await patch(id, { lido: false });
  assert.equal(desmarcado.status, 200);
  assert.equal(desmarcado.corpo.dados.lidoEm, null);
  assert.equal((await pedir(`/api/biblioteca/${id}`)).corpo.dados.lidoEm, null);
});

test('PATCH /api/biblioteca/:id/lido recusa vídeo inexistente e corpo inválido', async () => {
  assert.equal((await patch('lr-nao-existe', { lido: true })).status, 404);
  for (const corpo of [{}, { lido: 'sim' }, { lido: 1 }, null]) {
    const { status, corpo: c } = await patch('lr-002', corpo);
    assert.equal(status, 422, `corpo ${JSON.stringify(corpo)}`);
    assert.equal(c.ok, false);
  }
  // O vídeo continua não lido depois das recusas.
  assert.equal((await pedir('/api/biblioteca/lr-002')).corpo.dados.lidoEm, null);
});

test('regerar o resumo e reimportar não voltam o vídeo para "não lido"', async () => {
  // Vídeo próprio: não muda a distribuição de datas dos 120 semeados.
  const id = 'lr-regera';
  inserirVideo.run(id, 'zregera00000', 'Regera', 'canal-alfa', 'Canal Alfa', 60, 'https://youtu.be/zregera00000', T(1), T(1));
  inserirVersao.run('ver-regera-1', id, 'Resumo original.', 'pronto', T(2, 10), T(2, 10));
  const { corpo } = await patch(id, { lido: true });
  const lidoEm = corpo.dados.lidoEm as string;

  // Nova versão pronta (o gatilho mexe em resumo_em, não em lido_em).
  const antes = (await pedir(`/api/biblioteca/${id}`)).corpo.dados.resumoEm as string;
  assert.equal(antes, T(2, 10));
  inserirVersao.run('ver-regera-2', id, 'Resumo regerado.', 'pronto', T(10, 10), T(10, 10));
  const depois = (await pedir(`/api/biblioteca/${id}`)).corpo.dados;
  assert.notEqual(depois.resumoEm, antes, 'o resumo exibido mudou');
  assert.equal(depois.resumoEm, T(10, 10));
  assert.equal(depois.lidoEm, lidoEm, 'continua lido');

  // Reimportação (atualização do vídeo) também não mexe na leitura.
  const repositorio = new RepositorioBibliotecaSqlite(db);
  await repositorio.atualizar({ ...(depois as Video), titulo: 'Vídeo reimportado' });
  const reimportado = (await pedir(`/api/biblioteca/${id}`)).corpo.dados;
  assert.equal(reimportado.titulo, 'Vídeo reimportado');
  assert.equal(reimportado.lidoEm, lidoEm);
  assert.equal(reimportado.resumoEm, T(10, 10));
});

/* --------------------------------------------------------------- filtros ---- */

test('filtro de leitura: lido=1 e lido=0 dividem o conjunto; valor inválido é 422', async () => {
  for (const id of ['lr-000', 'lr-006', 'lr-012']) assert.equal((await patch(id, { lido: true })).status, 200);
  const todos = await ordemPaginada({});
  const lidos = await ordemPaginada({ lido: '1' });
  const naoLidos = await ordemPaginada({ lido: '0' });
  // `lr-regera` já foi marcado como lido no teste anterior.
  assert.deepEqual([...lidos.ids].sort(), ['lr-000', 'lr-006', 'lr-012', 'lr-regera']);
  assert.equal(lidos.total, 4);
  assert.equal(naoLidos.total, todos.total - 4);
  assert.ok(!naoLidos.ids.some(id => lidos.ids.includes(id)));
  assert.ok(lidos.itens.every(v => typeof v.lidoEm === 'string'));
  assert.ok(naoLidos.itens.every(v => v.lidoEm === null));

  // "Selecionar todos os resultados" e a posição usam o mesmo filtro.
  const ids = await pedir('/api/biblioteca/ids?lido=1');
  assert.deepEqual([...ids.corpo.dados.ids].sort(), [...lidos.ids].sort());
  assert.equal(ids.corpo.dados.total, 4);
  const posicao = await pedir('/api/biblioteca/posicao?lido=1&videoIds=lr-000,lr-006,lr-012,lr-001');
  const porId = new Map<string, any>(posicao.corpo.dados.itens.map((i: any) => [i.videoId, i]));
  assert.equal(porId.get('lr-006').posicao, lidos.ids.indexOf('lr-006'));
  assert.equal(porId.get('lr-001').posicao, null, 'não lido fica fora do filtro');
  assert.equal(porId.get('lr-001').video.id, 'lr-001', 'mas o vídeo volta');

  assert.equal((await pedir(consulta({ lido: '2' }))).status, 422);
  assert.equal((await pedir('/api/biblioteca/ids?lido=sim')).status, 422);
  assert.equal((await pedir('/api/biblioteca/posicao?lido=talvez&videoIds=lr-000')).status, 422);
});

test('filtro por período do resumo: semiaberto, sem resumo nunca entra, inválido é 422', async () => {
  // Grupo 1: T(2,10) · grupo 2: T(3,12) · grupo 3: T(4,15) · grupo 4: T(5,9) · grupo 0: sem resumo.
  // `lr-regera` (do teste anterior) tem resumo fora de qualquer período testado aqui.
  const de = await ordemPaginada({ resumoDe: T(3, 12) });
  assert.equal(de.total, TOTAL / 5 * 3 + 1, 'dos grupos 2, 3 e 4, mais o regerado');
  assert.ok(de.itens.every(v => v.resumoEm !== null && v.resumoEm! >= T(3, 12)));

  const ate = await ordemPaginada({ resumoAte: T(3, 12) });
  assert.equal(ate.total, TOTAL / 5, 'só o grupo 1: o limite superior é exclusivo');
  assert.ok(ate.itens.every(v => v.resumoEm === T(2, 10)));

  const janela = await ordemPaginada({ resumoDe: T(3, 12), resumoAte: T(5, 9) });
  assert.equal(janela.total, TOTAL / 5 * 2, 'grupos 2 e 3');
  assert.ok(janela.itens.every(v => v.resumoEm === T(3, 12) || v.resumoEm === T(4, 15)));

  // "Última hora" não tem limite superior; quem não tem resumo fica de fora.
  const ids = await pedir(`/api/biblioteca/ids?resumoDe=${encodeURIComponent(T(2, 10))}`);
  assert.equal(ids.corpo.dados.total, TOTAL / 5 * 4 + 1, 'todos os que têm resumo');

  for (const valor of ['ontem', '2026-13-01', '31/12/2026', '2026-02-30']) {
    assert.equal((await pedir(consulta({ resumoDe: valor }))).status, 422, `resumoDe=${valor}`);
    assert.equal((await pedir(consulta({ resumoAte: valor }))).status, 422, `resumoAte=${valor}`);
  }
  // Parâmetro vazio é o mesmo que não enviar (como os demais filtros).
  assert.equal((await pedir(consulta({ resumoDe: '' }))).status, 200);
  // Data sem hora é aceita (meio-dia UTC).
  assert.equal((await pedir(consulta({ resumoDe: '2026-03-03', resumoAte: '2026-03-04' }))).status, 200);
});

/* ------------------------------------------------------------- ordenação ---- */

test('ordenação resumo_em: mais recentes primeiro, sem resumo no fim nas duas direções', async () => {
  const desc = await ordemPaginada({ ordenacao: 'resumo_em', ordenacaoDirecao: 'desc' });
  const asc = await ordemPaginada({ ordenacao: 'resumo_em', ordenacaoDirecao: 'asc' });
  const comResumo = desc.itens.filter(v => v.resumoEm !== null).map(v => v.resumoEm!);
  assert.equal(comResumo.length, TOTAL / 5 * 4 + 1, 'os 96 semeados mais o regerado');
  assert.deepEqual(comResumo, [...comResumo].sort().reverse(), 'decrescente');
  assert.deepEqual(asc.itens.filter(v => v.resumoEm !== null).map(v => v.resumoEm!), [...comResumo].reverse(), 'crescente');
  for (const { itens, ids } of [desc, asc]) {
    const sem = itens.filter(v => v.resumoEm === null);
    assert.deepEqual(ids.slice(-sem.length), sem.map(v => v.id), 'os sem resumo fecham a lista');
    // Entre os sem resumo, o desempate é o da listagem: criado_em DESC, id ASC.
    const semOrdenados = [...sem]
      .sort((a, b) => (a.criadoEm === b.criadoEm ? a.id.localeCompare(b.id) : a.criadoEm > b.criadoEm ? -1 : 1))
      .map(v => v.id);
    assert.deepEqual(sem.map(v => v.id), semOrdenados);
  }
  // O primeiro da lista decrescente é o resumo mais recente de todos.
  assert.equal(desc.itens[0]!.id, 'lr-regera');
  assert.equal(desc.itens[0]!.resumoEm, T(10, 10));
});

test('posição e listagem paginada concordam na ordenação resumo_em', async () => {
  for (const [nome, parametros] of [
    ['decrescente', { ordenacao: 'resumo_em', ordenacaoDirecao: 'desc' }],
    ['crescente', { ordenacao: 'resumo_em', ordenacaoDirecao: 'asc' }],
    ['com filtro de leitura', { ordenacao: 'resumo_em', lido: '0' }],
    ['com período', { ordenacao: 'resumo_em', ordenacaoDirecao: 'asc', resumoDe: T(3), resumoAte: T(5) }],
    ['com canal', { ordenacao: 'resumo_em', canalId: 'canal-beta' }],
  ] as [string, Record<string, string>][]) {
    const { ids, total } = await ordemPaginada(parametros);
    for (let inicio = 0; inicio < ids.length; inicio += 100) {
      const bloco = ids.slice(inicio, inicio + 100);
      const q = new URLSearchParams({ ...parametros, videoIds: bloco.join(',') });
      const { status, corpo } = await pedir(`/api/biblioteca/posicao?${q}`);
      assert.equal(status, 200, `${nome}: ${JSON.stringify(corpo.erro)}`);
      assert.equal(corpo.dados.total, total, `${nome}: mesmo total da listagem`);
      for (const item of corpo.dados.itens) {
        assert.equal(item.posicao, ids.indexOf(item.videoId), `${nome}: posição de ${item.videoId}`);
        assert.ok(item.video.resumoEm === null || typeof item.video.resumoEm === 'string', 'resumoEm presente');
      }
    }
  }
});

test('a posição continua recusada para as ordenações calculadas por linha', async () => {
  for (const ordenacao of ['resumo', 'resumo_estado']) {
    const { status, corpo } = await pedir(`/api/biblioteca/posicao?ordenacao=${ordenacao}&videoIds=lr-000`);
    assert.equal(status, 422, ordenacao);
    assert.equal(corpo.ok, false);
  }
  assert.equal((await pedir(consulta({ ordenacao: 'resumo_em' }))).status, 200);
  assert.equal((await pedir(consulta({ ordenacao: 'resumo_amanha' }))).status, 422);
});

/* ------------------------------------------------------ espelho em memória ---- */

test('o repositório em memória espelha filtros e ordenação do SQLite', async () => {
  assert.equal((await patch('lr-020', { lido: true })).status, 200);
  const { itens } = await ordemPaginada({});
  const memoria = new RepositorioBibliotecaMemoria();
  for (const v of itens) await memoria.inserir(v);
  const marcado = await memoria.definirLido('lr-020', true);
  assert.equal(marcado.lido, true);
  assert.equal((await memoria.porId('lr-020'))!.lidoEm, marcado.lidoEm);
  await assert.rejects(() => memoria.definirLido('lr-nao-existe', true), /inexistente/);

  const casos: Record<string, string>[] = [
    { ordenacao: 'resumo_em', ordenacaoDirecao: 'desc' },
    { ordenacao: 'resumo_em', ordenacaoDirecao: 'asc' },
    { ordenacao: 'resumo_em', resumoDe: T(3), resumoAte: T(5) },
  ];
  for (const parametros of casos) {
    const { ids } = await ordemPaginada(parametros);
    const pagina = await memoria.consultar({
      filtro: { ordenacao: parametros.ordenacao as any, ordenacaoDirecao: parametros.ordenacaoDirecao as any,
        resumoDe: parametros.resumoDe, resumoAte: parametros.resumoAte },
      cursor: null,
      limite: 500,
    });
    assert.deepEqual(pagina.itens.map(v => v.id), ids, JSON.stringify(parametros));
  }
  const lidosSqlite = (await ordemPaginada({ lido: '1' })).ids;
  const lidosMemoria = await memoria.listarIds({ lido: true });
  assert.deepEqual([...lidosMemoria].sort(), [...lidosSqlite].sort());
  assert.equal((await memoria.listarIds({ lido: false })).length, itens.length - lidosSqlite.length);
});

test.after(() => {
  app.servidor.close();
  rmSync(pasta, { recursive: true, force: true });
});
