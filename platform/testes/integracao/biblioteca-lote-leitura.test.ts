/**
 * SPEC 2026-12-20, §3.4 — leitura em lote (`POST /api/biblioteca/lido`).
 *
 * O que este teste prova, sem serviço, modelo ou YouTube real (os vídeos
 * entram direto na tabela):
 *
 *  - o estado pedido vale para TODOS os IDs: seleção mista não inverte
 *    ninguém, e quem já estava no estado pedido mantém a data (idempotente);
 *  - a gravação é a mesma da rota individual (`PATCH /api/biblioteca/:id/lido`);
 *  - corpo inválido é 422 e nada é gravado;
 *  - ID inexistente é falha daquele ID, não do bloco;
 *  - uma transação por requisição: erro inesperado desfaz o bloco inteiro e
 *    responde 500 — "erro" nunca significa "metade aplicada";
 *  - os filtros "Lidos" e "Não lidos" refletem o lote; o estado sobrevive a
 *    reabrir o motor;
 *  - o repositório em memória espelha o mesmo contrato.
 */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Video } from '@contextflow/compartilhado';
import { criarAplicacao, type Aplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { RepositorioBibliotecaMemoria } from '../../src/motor/src/modulos/biblioteca/repositorio-memoria.ts';

const TOTAL = 24;
const pasta = mkdtempSync(join(tmpdir(), 'contextflow-lote-leitura-'));
const abrir = (): Aplicacao => criarAplicacao(carregarConfig({ CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste', CONTEXTFLOW_DADOS: pasta }));
const app = abrir();
app.iniciarPersistencia();
const db = app.banco.db;

const inserirVideo = db.prepare(`INSERT INTO videos(id,youtube_id,titulo,canal_id,canal_nome,duracao_segundos,url,miniatura_url,publicado_em,estado,criado_em,atualizado_em)
  VALUES(?,?,?,?,?,?,?,NULL,NULL,'pronto',?,?)`);

const T = (dia: number, hora = 0) => new Date(Date.UTC(2026, 2, dia, hora, 0, 0)).toISOString();
const idDe = (i: number) => `ll-${String(i).padStart(3, '0')}`;
const video = (i: number): Video => ({
  id: idDe(i),
  youtubeId: `y${String(i).padStart(10, '0')}`,
  titulo: `Vídeo ${String(i).padStart(3, '0')}`,
  canalId: 'canal-alfa',
  canalNome: 'Canal Alfa',
  duracaoSegundos: 60 + i,
  url: `https://youtu.be/y${String(i).padStart(10, '0')}`,
  miniaturaUrl: null,
  publicadoEm: null,
  estado: 'pronto',
  criadoEm: T(1 + Math.floor(i / 4), i % 24),
  atualizadoEm: T(1),
});
for (let i = 0; i < TOTAL; i++) {
  const v = video(i);
  inserirVideo.run(v.id, v.youtubeId, v.titulo, v.canalId, v.canalNome, v.duracaoSegundos, v.url, v.criadoEm, v.atualizadoEm);
}

await new Promise<void>(ok => app.servidor.listen(0, '127.0.0.1', () => ok()));
const base = `http://127.0.0.1:${(app.servidor.address() as { port: number }).port}`;
const pedir = async (caminho: string, init?: RequestInit) => {
  const r = await fetch(base + caminho, { ...(init ? { ...init, headers: { 'content-type': 'application/json', ...(init.headers ?? {}) } } : {}) });
  return { status: r.status, corpo: (await r.json()) as { ok: boolean; dados?: any; erro?: { codigo: string; mensagem: string } } };
};
const lote = (corpo: unknown) => pedir('/api/biblioteca/lido', { method: 'POST', body: JSON.stringify(corpo) });
const patch = (id: string, corpo: unknown) => pedir(`/api/biblioteca/${id}/lido`, { method: 'PATCH', body: JSON.stringify(corpo) });
const lidoEmNoBanco = (id: string): string | null => (db.prepare('SELECT lido_em FROM videos WHERE id = ?').get(id) as { lido_em: string | null }).lido_em;
const lidosNoBanco = (): number => (db.prepare('SELECT COUNT(*) AS n FROM videos WHERE lido_em IS NOT NULL').get() as { n: number }).n;
const zerar = () => db.prepare('UPDATE videos SET lido_em = NULL').run();
const todos = Array.from({ length: TOTAL }, (_, i) => idDe(i));

after(async () => {
  await app.encerrar();
  rmSync(pasta, { recursive: true, force: true });
});

/* ------------------------------------------------------------ contrato ---- */

test('lote marca e desmarca todos os IDs pedidos, sem inverter ninguém', async () => {
  zerar();
  const { status, corpo } = await lote({ ids: todos, lido: true });
  assert.equal(status, 200, JSON.stringify(corpo.erro));
  assert.equal(corpo.ok, true);
  assert.equal(corpo.dados.lido, true);
  assert.equal(corpo.dados.processados, TOTAL);
  assert.equal(corpo.dados.definidos.length, TOTAL);
  assert.deepEqual(corpo.dados.falhas, []);
  assert.deepEqual(corpo.dados.definidos.map((d: { videoId: string }) => d.videoId), todos, 'na ordem pedida');
  for (const d of corpo.dados.definidos) {
    assert.ok(!Number.isNaN(Date.parse(d.lidoEm)), `data/hora ISO: ${d.videoId}`);
    assert.equal(lidoEmNoBanco(d.videoId), d.lidoEm, 'o devolvido é o que ficou gravado');
  }
  assert.equal(lidosNoBanco(), TOTAL);

  const desfeito = await lote({ ids: todos, lido: false });
  assert.equal(desfeito.status, 200);
  assert.equal(desfeito.corpo.dados.lido, false);
  assert.equal(desfeito.corpo.dados.processados, TOTAL);
  for (const d of desfeito.corpo.dados.definidos) assert.equal(d.lidoEm, null);
  assert.equal(lidosNoBanco(), 0);
});

test('seleção mista: o estado pedido vale para todos; quem já estava nele mantém a data', async () => {
  zerar();
  // Três já lidos (com data conhecida), três não lidos, o resto fora do lote.
  const antes = await Promise.all([0, 1, 2].map(async i => (await patch(idDe(i), { lido: true })).corpo.dados.lidoEm as string));
  const ids = [0, 1, 2, 3, 4, 5].map(idDe);
  const { status, corpo } = await lote({ ids, lido: true });
  assert.equal(status, 200);
  assert.equal(corpo.dados.processados, 6);
  assert.deepEqual(corpo.dados.falhas, []);
  const definidos = new Map(corpo.dados.definidos.map((d: { videoId: string; lidoEm: string | null }) => [d.videoId, d.lidoEm]));
  for (const [i, data] of antes.entries()) assert.equal(definidos.get(idDe(i)), data, 'idempotente: a data da leitura não muda');
  for (const i of [3, 4, 5]) assert.ok(definidos.get(idDe(i)), 'não lido passa a lido');
  assert.equal(lidosNoBanco(), 6, 'ninguém de fora do lote foi mexido');

  // O lote de "não lidos" com seleção mista zera todos — não alterna.
  const desfeito = await lote({ ids, lido: false });
  assert.equal(desfeito.corpo.dados.processados, 6);
  assert.equal(lidosNoBanco(), 0);

  // Repetir o mesmo pedido é idempotente no lote inteiro.
  const primeiro = await lote({ ids, lido: true });
  const segundo = await lote({ ids, lido: true });
  assert.deepEqual(segundo.corpo.dados.definidos, primeiro.corpo.dados.definidos);
});

test('a gravação do lote é a mesma da rota individual', async () => {
  zerar();
  const individual = await patch(idDe(7), { lido: true });
  assert.equal(individual.status, 200);
  const emLote = await lote({ ids: [idDe(7)], lido: true });
  assert.equal(emLote.status, 200);
  assert.equal(emLote.corpo.dados.definidos[0].lidoEm, individual.corpo.dados.lidoEm, 'lote não regrava quem já está no estado');
  const zerado = await lote({ ids: [idDe(7)], lido: false });
  assert.equal(zerado.corpo.dados.definidos[0].lidoEm, null);
  assert.equal((await patch(idDe(7), { lido: false })).corpo.dados.lidoEm, null);
  assert.equal(lidoEmNoBanco(idDe(7)), null);
});

test('corpo inválido é 422 e nada é gravado', async () => {
  zerar();
  const corpos: unknown[] = [
    undefined, null, {}, { lido: true }, { ids: todos }, { ids: [], lido: true }, { ids: 'x', lido: true },
    { ids: [idDe(0)], lido: 'sim' }, { ids: [idDe(0)], lido: 1 }, { ids: [idDe(0)], lido: null },
    { ids: [''], lido: true }, { ids: ['tem espaço'], lido: true }, { ids: [123], lido: true }, { ids: [idDe(0), null], lido: true },
  ];
  for (const corpo of corpos) {
    const { status, corpo: resposta } = await lote(corpo);
    assert.equal(status, 422, `esperava 422 para ${JSON.stringify(corpo)}`);
    assert.equal(resposta.ok, false);
    assert.equal(resposta.erro!.codigo, 'validacao');
  }
  assert.equal(lidosNoBanco(), 0, 'nenhuma recusa grava');
  // JSON inválido e corpo grande continuam com os mesmos códigos do servidor.
  const invalido = await fetch(`${base}/api/biblioteca/lido`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{ids:' });
  assert.equal(invalido.status, 400);
  assert.equal((await invalido.json() as { erro: { codigo: string } }).erro.codigo, 'json_invalido');
});

test('ID inexistente é falha daquele ID, não do bloco', async () => {
  zerar();
  const ids = [idDe(0), 'll-nao-existe', idDe(1), 'll-tambem-nao'];
  const { status, corpo } = await lote({ ids, lido: true });
  assert.equal(status, 200, JSON.stringify(corpo.erro));
  assert.equal(corpo.dados.processados, 2);
  assert.deepEqual(corpo.dados.definidos.map((d: { videoId: string }) => d.videoId), [idDe(0), idDe(1)]);
  assert.deepEqual(corpo.dados.falhas.map((f: { id: string }) => f.id), ['ll-nao-existe', 'll-tambem-nao']);
  for (const f of corpo.dados.falhas) {
    assert.equal(f.codigo, 'nao_encontrado');
    assert.match(f.mensagem, /inexistente/);
  }
  assert.equal(lidosNoBanco(), 2, 'só os dois que existem foram gravados');
  assert.equal((await patch('ll-nao-existe', { lido: true })).status, 404, 'a rota individual continua respondendo 404');
});

test('IDs repetidos contam uma vez', async () => {
  zerar();
  const { corpo } = await lote({ ids: [idDe(0), idDe(0), idDe(1)], lido: true });
  assert.equal(corpo.dados.processados, 2);
  assert.deepEqual(corpo.dados.definidos.map((d: { videoId: string }) => d.videoId), [idDe(0), idDe(1)]);
});

/* ---------------------------------------------------------- transação ---- */

test('erro inesperado desfaz o bloco inteiro: uma transação por requisição', async () => {
  zerar();
  // Gatilho só do teste: a atualização de `ll-003` falha no meio do bloco.
  db.exec(`CREATE TRIGGER falha_lote BEFORE UPDATE ON videos WHEN NEW.id = 'll-003'
    BEGIN SELECT RAISE(ABORT, 'falha simulada no meio do lote'); END`);
  try {
    const ids = [idDe(0), idDe(1), idDe(2), idDe(3), idDe(4)].reverse(); // o que falha vem depois de dois êxitos
    const { status, corpo } = await lote({ ids, lido: true });
    assert.equal(status, 500);
    assert.equal(corpo.ok, false);
    assert.equal(corpo.erro!.codigo, 'erro_interno');
    assert.equal(lidosNoBanco(), 0, 'nada do bloco ficou gravado');
    for (const id of ids) assert.equal(lidoEmNoBanco(id), null, `${id} não pode ter sobrado`);

    // A falha não deixou a transação aberta: o próximo lote funciona.
    const depois = await lote({ ids: [idDe(5), idDe(6)], lido: true });
    assert.equal(depois.status, 200);
    assert.equal(lidosNoBanco(), 2);
  } finally {
    db.exec('DROP TRIGGER falha_lote');
    zerar();
  }
});

test('bloco grande: 5.001 IDs em uma requisição, uma transação', async () => {
  const grandes = db.prepare(`INSERT INTO videos(id,youtube_id,titulo,canal_id,canal_nome,duracao_segundos,url,miniatura_url,publicado_em,estado,criado_em,atualizado_em)
    VALUES(?,?,?,'canal-alfa','Canal Alfa',60,?,NULL,NULL,'pronto',?,?)`);
  const ids: string[] = [];
  db.exec('BEGIN');
  for (let i = 0; i < 5001; i++) {
    const id = `ll-g${String(i).padStart(4, '0')}`;
    ids.push(id);
    grandes.run(id, `g${String(i).padStart(10, '0')}`, `Grande ${i}`, `https://youtu.be/g${String(i).padStart(10, '0')}`, T(1), T(1));
  }
  db.exec('COMMIT');
  try {
    const { status, corpo } = await lote({ ids, lido: true });
    assert.equal(status, 200, JSON.stringify(corpo.erro));
    assert.equal(corpo.dados.processados, 5001);
    assert.equal(corpo.dados.falhas.length, 0);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM videos WHERE id LIKE 'll-g%' AND lido_em IS NOT NULL").get() as { n: number }).n, 5001);
    const desfeito = await lote({ ids, lido: false });
    assert.equal(desfeito.corpo.dados.processados, 5001);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM videos WHERE id LIKE 'll-g%' AND lido_em IS NOT NULL").get() as { n: number }).n, 0);
  } finally {
    db.exec("DELETE FROM videos WHERE id LIKE 'll-g%'");
  }
});

/* ------------------------------------------------- filtros e reinício ---- */

test('filtros "Lidos" e "Não lidos" refletem o lote; o estado sobrevive a reabrir o motor', async () => {
  zerar();
  const ids = [0, 4, 8, 12, 16, 20].map(idDe);
  assert.equal((await lote({ ids, lido: true })).status, 200);
  const lidos = await pedir('/api/biblioteca?lido=1&limite=500');
  const naoLidos = await pedir('/api/biblioteca?lido=0&limite=500');
  assert.deepEqual(lidos.corpo.dados.itens.map((v: Video) => v.id).sort(), [...ids].sort());
  assert.equal(naoLidos.corpo.dados.total, TOTAL - ids.length);
  for (const v of lidos.corpo.dados.itens) assert.ok(v.lidoEm, 'a lista mostra o estado');
  for (const v of naoLidos.corpo.dados.itens) assert.equal(v.lidoEm, null);

  // Segunda aplicação sobre o mesmo arquivo: o que um reinício do motor faz.
  const app2 = abrir();
  app2.iniciarPersistencia();
  await new Promise<void>(ok => app2.servidor.listen(0, '127.0.0.1', () => ok()));
  const base2 = `http://127.0.0.1:${(app2.servidor.address() as { port: number }).port}`;
  try {
    const r = await fetch(`${base2}/api/biblioteca?lido=1&limite=500`);
    const corpo = await r.json() as { dados: { itens: Video[] } };
    assert.deepEqual(corpo.dados.itens.map(v => v.id).sort(), [...ids].sort());
    const r2 = await fetch(`${base2}/api/biblioteca/lido`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids, lido: false }),
    });
    assert.equal(r2.status, 200);
    assert.equal(lidosNoBanco(), 0, 'o lote do motor reaberto grava no mesmo arquivo');
  } finally {
    await app2.encerrar();
  }
});

test('a rota em lote não concorre com POST /api/biblioteca/lote nem com PATCH /:id/lido', async () => {
  zerar();
  assert.equal((await patch(idDe(0), { lido: true })).status, 200);
  assert.equal((await lote({ ids: [idDe(1)], lido: true })).status, 200);
  const removido = await pedir('/api/biblioteca/lote', { method: 'POST', body: JSON.stringify({ acao: 'remover', ids: [idDe(2)] }) });
  assert.equal(removido.status, 200);
  assert.equal(removido.corpo.dados.processados, 1);
  assert.equal(lidosNoBanco(), 2, 'a remoção não mexe na leitura dos outros');
  assert.equal((await pedir('/api/biblioteca/lido')).status, 404, 'a rota só aceita POST');
  // "lido" não é uma ação de lote aceita pela rota antiga.
  const invalida = await pedir('/api/biblioteca/lote', { method: 'POST', body: JSON.stringify({ acao: 'lido', ids: [idDe(3)] }) });
  assert.equal(invalida.status, 422);
});

/* ------------------------------------------------- repositório memória ---- */

test('repositório em memória espelha o contrato do lote', async () => {
  const repo = new RepositorioBibliotecaMemoria();
  for (let i = 0; i < 3; i++) await repo.inserir(video(i));
  const primeiro = await repo.definirLidoEmLote([idDe(0), idDe(1)], true);
  assert.equal(primeiro.lido, true);
  assert.equal(primeiro.processados, 2);
  assert.deepEqual(primeiro.falhas, []);
  const deNovo = await repo.definirLidoEmLote([idDe(0), idDe(1)], true);
  assert.deepEqual(deNovo.definidos, primeiro.definidos, 'idempotente');
  const comFalha = await repo.definirLidoEmLote([idDe(0), 'll-nao-existe', idDe(2)], false);
  assert.equal(comFalha.processados, 2);
  assert.deepEqual(comFalha.falhas.map(f => f.id), ['ll-nao-existe']);
  assert.equal((await repo.porId(idDe(0)))?.lidoEm, null);
  assert.equal((await repo.porId(idDe(2)))?.lidoEm, null);
});
