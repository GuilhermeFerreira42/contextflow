/**
 * Filtro de situação do resumo (SPEC f6-regressao-estilos-filtros-colunas-importacoes, item 1).
 *
 * Regra única (`modulos/biblioteca/situacao-resumo.ts`): a mesma expressão
 * classifica, filtra, ordena e alimenta o rótulo da lista. Sem serviço, modelo
 * ou YouTube real: os resumos entram direto nas tabelas.
 */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { Video } from '@contextflow/compartilhado';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { Banco } from '../../src/motor/src/persistencia/banco.ts';
import { RepositorioBibliotecaSqlite } from '../../src/motor/src/modulos/biblioteca/repositorio-sqlite.ts';
import { RepositorioBibliotecaMemoria } from '../../src/motor/src/modulos/biblioteca/repositorio-memoria.ts';
import type { FiltroBiblioteca, RepositorioBiblioteca } from '../../src/motor/src/modulos/biblioteca/repositorio.ts';
import { SITUACOES_RESUMO, idSituacaoResumo, rotuloSituacaoResumo, type SituacaoResumoId } from '../../src/motor/src/modulos/biblioteca/situacao-resumo.ts';

type Estado = 'pendente' | 'processando' | 'pronto' | 'erro';

const video = (i: number, sobrepor: Partial<Video> = {}): Video => ({
  id: `video-${String(i).padStart(2, '0')}`, youtubeId: String(i).padStart(11, '0'), titulo: `Vídeo ${i}`,
  canalId: `canal-${i % 2}`, canalNome: i % 3 ? 'Canal' : null, duracaoSegundos: i % 3 ? i * 10 : null,
  url: `https://youtube.com/watch?v=${String(i).padStart(11, '0')}`, miniaturaUrl: null,
  publicadoEm: null, estado: 'pronto',
  criadoEm: `2026-01-${String(i % 28 + 1).padStart(2, '0')}T00:00:00.000Z`,
  atualizadoEm: '2026-01-01T00:00:00.000Z', ...sobrepor,
});

function ambienteBanco() {
  const banco = Banco.abrir({ arquivo: ':memory:' });
  banco.migrar();
  const repo = new RepositorioBibliotecaSqlite(banco.db);
  const versao = (v: { id: string; videoId: string; estilo?: string; estado: Estado; texto?: string | null; atualizadoEm: string }) =>
    banco.db.prepare(`INSERT INTO resumos_versoes
      (id,video_id,estilo,revisao_instrucoes,revisao_transcricao,provedor,modelo,texto,estado,erro,trabalho_id,criado_em,atualizado_em)
      VALUES(?,?,?,?,?,?,?,?,?,?,NULL,?,?)`)
      .run(v.id, v.videoId, v.estilo ?? 'bullets', 'rev-1', 'transc-1', 'teste', 'modelo', v.texto ?? null, v.estado,
        v.estado === 'erro' ? 'Falha controlada.' : null, v.atualizadoEm, v.atualizadoEm);
  /** Linha legada (tabela `resumos`): o que existia antes das versões por estilo. */
  const legado = (videoId: string, estado: Estado, texto: string | null, atualizadoEm: string) =>
    banco.db.prepare('INSERT INTO resumos VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(videoId, 'teste', 'modelo', 'v1', 'transc-1', texto, estado, estado === 'erro' ? 'Falha controlada.' : null, atualizadoEm, atualizadoEm);
  return { banco, repo, versao, legado };
}

/** Percorre todas as páginas por cursor e devolve os ids na ordem. */
async function percorrer(repo: RepositorioBiblioteca, filtro: FiltroBiblioteca, limite: number) {
  const ids: string[] = [];
  const totais = new Set<number>();
  let cursor: string | null = null;
  do {
    const pagina = await repo.consultar({ filtro, cursor, limite });
    ids.push(...pagina.itens.map(v => v.id));
    totais.add(pagina.total);
    cursor = pagina.proximoCursor;
    assert.ok(ids.length <= 5000, 'cursor entrou em ciclo');
  } while (cursor);
  return { ids, totais: [...totais] };
}

const id = (i: number) => `video-${String(i).padStart(2, '0')}`;
const ORDENADOS = [...SITUACOES_RESUMO].map(s => s.id).sort();

test('situação do resumo: regra única classifica por versões + linhas legadas; a lista traz o rótulo e o id', async () => {
  const { banco, repo, versao, legado } = ambienteBanco();
  try {
    for (let i = 1; i <= 10; i++) await repo.inserir(video(i));
    // 1: pronta e outra com falha depois — o resumo disponível é mantido.
    versao({ id: 'a1', videoId: id(1), estado: 'pronto', texto: 'Resumo', atualizadoEm: '2026-02-01T00:00:00.000Z' });
    versao({ id: 'a2', videoId: id(1), estilo: 'executive', estado: 'erro', atualizadoEm: '2026-02-03T00:00:00.000Z' });
    // 2: geração em andamento só na tabela de versões.
    versao({ id: 'b1', videoId: id(2), estado: 'processando', atualizadoEm: '2026-02-02T00:00:00.000Z' });
    // 3: falha só na tabela de versões.
    versao({ id: 'c1', videoId: id(3), estado: 'erro', atualizadoEm: '2026-02-02T00:00:00.000Z' });
    // 4: na fila (pendente) — ainda não é "Gerando".
    versao({ id: 'd1', videoId: id(4), estado: 'pendente', atualizadoEm: '2026-02-02T00:00:00.000Z' });
    // 5: nada. 6: só linha legada pronta. 7: legada em andamento + versão na fila.
    legado(id(6), 'pronto', 'Resumo antigo', '2026-02-01T00:00:00.000Z');
    legado(id(7), 'processando', null, '2026-02-02T00:00:00.000Z');
    versao({ id: 'g1', videoId: id(7), estado: 'pendente', atualizadoEm: '2026-02-02T00:00:00.000Z' });
    // 8: uma geração em andamento e outra que falhou depois — a mais recente é a que falhou.
    versao({ id: 'h1', videoId: id(8), estado: 'processando', atualizadoEm: '2026-02-02T00:00:00.000Z' });
    versao({ id: 'h2', videoId: id(8), estilo: 'study', estado: 'erro', atualizadoEm: '2026-02-04T00:00:00.000Z' });
    // 9: falha antiga e geração em andamento depois.
    versao({ id: 'i1', videoId: id(9), estado: 'erro', atualizadoEm: '2026-02-01T00:00:00.000Z' });
    versao({ id: 'i2', videoId: id(9), estilo: 'study', estado: 'processando', atualizadoEm: '2026-02-05T00:00:00.000Z' });
    // 10: versão pronta sem texto e uma falha mais recente — pronto é pronto.
    versao({ id: 'j1', videoId: id(10), estado: 'pronto', texto: '', atualizadoEm: '2026-02-01T00:00:00.000Z' });
    legado(id(10), 'erro', null, '2026-02-06T00:00:00.000Z');
    // A coluna projetada é corrompida de propósito: a decisão não pode depender dela.
    banco.db.prepare('UPDATE videos SET tem_resumo = 1 WHERE id = ?').run(id(3));
    banco.db.prepare('UPDATE videos SET tem_resumo = 0 WHERE id = ?').run(id(1));

    const esperado: Record<string, SituacaoResumoId> = {
      [id(1)]: 'pronto', [id(2)]: 'gerando', [id(3)]: 'falhou', [id(4)]: 'sem-resumo', [id(5)]: 'sem-resumo',
      [id(6)]: 'pronto', [id(7)]: 'gerando', [id(8)]: 'falhou', [id(9)]: 'gerando', [id(10)]: 'pronto',
    };
    const pagina = await repo.consultar({ filtro: {}, cursor: null, limite: 50 });
    assert.equal(pagina.total, 10);
    for (const v of pagina.itens) {
      assert.equal(v.situacaoResumoId, esperado[v.id], v.id);
      assert.equal(v.situacaoResumo, SITUACOES_RESUMO.find(s => s.id === esperado[v.id])!.rotulo, v.id);
      // O espelho em memória concorda com a expressão SQL, item a item.
      assert.equal(rotuloSituacaoResumo(v), v.situacaoResumo, v.id);
      assert.equal(idSituacaoResumo(v), v.situacaoResumoId, v.id);
    }
    assert.equal((await repo.porId(id(1)))!.temResumo, true, 'versão pronta continua pronta');
    assert.equal((await repo.porId(id(3)))!.temResumo, false, 'falha não é resumo pronto');
    assert.equal((await repo.porId(id(8)))!.estadoResumo, 'erro', 'estado mais recente');
    assert.equal((await repo.porId(id(2)))!.estadoResumo, 'processando');
  } finally { banco.fechar(); }
});

test('filtro de situação: múltipla, combina com outros filtros e vale para o conjunto inteiro antes da paginação', async () => {
  const { banco, repo, versao, legado } = ambienteBanco();
  try {
    // 120 vídeos: 4 situações × 2 canais × 15, com mais de uma página em qualquer recorte.
    const situacaoDe = new Map<string, SituacaoResumoId>();
    for (let i = 0; i < 120; i++) {
      await repo.inserir(video(i, { criadoEm: `2026-03-${String(i % 28 + 1).padStart(2, '0')}T${String(i % 24).padStart(2, '0')}:00:00.000Z` }));
      const v = id(i);
      const sorteio = i % 4;
      if (sorteio === 0) { versao({ id: `v-${i}`, videoId: v, estado: 'pronto', texto: `Texto ${i}`, atualizadoEm: '2026-02-01T00:00:00.000Z' }); situacaoDe.set(v, 'pronto'); }
      else if (sorteio === 1) { versao({ id: `v-${i}`, videoId: v, estado: 'processando', atualizadoEm: '2026-02-01T00:00:00.000Z' }); situacaoDe.set(v, 'gerando'); }
      else if (sorteio === 2) { legado(v, 'erro', null, '2026-02-01T00:00:00.000Z'); situacaoDe.set(v, 'falhou'); }
      else situacaoDe.set(v, 'sem-resumo');
    }
    const conjunto = (filtro: FiltroBiblioteca) => [...situacaoDe.entries()]
      .filter(([v, s]) => (!filtro.situacoes?.length || filtro.situacoes.includes(s))
        && (!filtro.canalId || `canal-${Number(v.slice(6)) % 2}` === filtro.canalId)
        && (filtro.temResumo === undefined || (s === 'pronto') === filtro.temResumo))
      .map(([v]) => v).sort();

    // Todas as combinações não vazias de situações (15), com paginação pequena.
    for (let mascara = 1; mascara < 16; mascara++) {
      const situacoes = ORDENADOS.filter((_, bit) => mascara & (1 << bit));
      const r = await percorrer(repo, { situacoes }, 7);
      assert.deepEqual([...r.ids].sort(), conjunto({ situacoes }), `situações ${situacoes.join(',')}`);
      assert.deepEqual(r.totais, [conjunto({ situacoes }).length], 'o total é o do filtro, não o da página');
      assert.equal(new Set(r.ids).size, r.ids.length, 'nenhum vídeo repetido entre páginas');
    }
    // Sem situação escolhida = todas.
    const tudo = await percorrer(repo, {}, 50);
    assert.deepEqual([...tudo.ids].sort(), conjunto({}));
    assert.deepEqual((await repo.consultar({ filtro: { situacoes: [] }, cursor: null, limite: 50 })).total, 120);

    // Combina com canal e com o filtro de disponibilidade.
    const combinado = await percorrer(repo, { situacoes: ['gerando', 'falhou'], canalId: 'canal-1' }, 3);
    assert.deepEqual([...combinado.ids].sort(), conjunto({ situacoes: ['gerando', 'falhou'], canalId: 'canal-1' }));
    const semResumo = await percorrer(repo, { situacoes: ['gerando', 'falhou', 'sem-resumo'], temResumo: false }, 5);
    assert.deepEqual([...semResumo.ids].sort(), conjunto({ situacoes: ['gerando', 'falhou', 'sem-resumo'], temResumo: false }));
    // "Com resumo" é exatamente a situação "Pronto".
    const comResumo = await percorrer(repo, { temResumo: true }, 5);
    assert.deepEqual([...comResumo.ids].sort(), conjunto({ situacoes: ['pronto'] }));

    // Ordenar pela coluna com o filtro ativo continua paginando sem repetir nem pular.
    const filtro = { situacoes: ['pronto', 'falhou'] as SituacaoResumoId[], ordenacao: 'resumo_estado' as const, ordenacaoDirecao: 'asc' as const };
    const referencia = await repo.consultar({ filtro, cursor: null, limite: 500 });
    const paginado = await percorrer(repo, filtro, 4);
    assert.deepEqual(paginado.ids, referencia.itens.map(v => v.id));
    assert.deepEqual(referencia.itens.map(v => v.situacaoResumo), referencia.itens.map(v => v.situacaoResumo).sort((a, b) => (a! < b! ? -1 : a! > b! ? 1 : 0)));
    assert.ok(referencia.itens.every(v => ['pronto', 'falhou'].includes(v.situacaoResumoId!)));

    // Id desconhecido nunca vira filtro silencioso.
    await assert.rejects(() => repo.consultar({ filtro: { situacoes: ['nao-existe' as SituacaoResumoId] }, cursor: null, limite: 10 }), /Situação de resumo inválida/);
  } finally { banco.fechar(); }
});

test('espelho em memória: o mesmo filtro e os mesmos rótulos do SQLite', async () => {
  const { banco, repo, versao, legado } = ambienteBanco();
  const memoria = new RepositorioBibliotecaMemoria();
  try {
    const estados: Array<{ temResumo: boolean; estadoResumo: Estado | undefined }> = [
      { temResumo: true, estadoResumo: 'pronto' },
      { temResumo: false, estadoResumo: 'processando' },
      { temResumo: false, estadoResumo: 'erro' },
      { temResumo: false, estadoResumo: 'pendente' },
      { temResumo: false, estadoResumo: undefined },
    ];
    for (let i = 0; i < 40; i++) {
      const estado = estados[i % 5]!;
      await repo.inserir(video(i));
      await memoria.inserir(video(i, { temResumo: estado.temResumo, ...(estado.estadoResumo ? { estadoResumo: estado.estadoResumo } : {}) }));
      if (i % 5 === 0) versao({ id: `v-${i}`, videoId: id(i), estado: 'pronto', texto: 'Resumo', atualizadoEm: '2026-02-01T00:00:00.000Z' });
      else if (i % 5 === 1) versao({ id: `v-${i}`, videoId: id(i), estado: 'processando', atualizadoEm: '2026-02-01T00:00:00.000Z' });
      else if (i % 5 === 2) legado(id(i), 'erro', null, '2026-02-01T00:00:00.000Z');
    }
    for (let mascara = 1; mascara < 16; mascara++) {
      const situacoes = ORDENADOS.filter((_, bit) => mascara & (1 << bit));
      const sql = await percorrer(repo, { situacoes }, 6);
      const mem = await percorrer(memoria, { situacoes }, 6);
      assert.deepEqual([...mem.ids].sort(), [...sql.ids].sort(), `situações ${situacoes.join(',')}`);
      assert.deepEqual(mem.totais, sql.totais);
    }
    const doSql = await repo.consultar({ filtro: {}, cursor: null, limite: 100 });
    const daMemoria = await memoria.consultar({ filtro: {}, cursor: null, limite: 100 });
    // A leitura por id também traz a situação, nos dois repositórios.
    for (let i = 0; i < 40; i += 5) {
      assert.equal((await memoria.porId(id(i)))!.situacaoResumoId, (await repo.porId(id(i)))!.situacaoResumoId, id(i));
    }
    const rotulos = (itens: Video[]) => Object.fromEntries(itens.map(v => [v.id, `${v.situacaoResumoId}:${v.situacaoResumo}`]));
    assert.deepEqual(rotulos(daMemoria.itens), rotulos(doSql.itens));
  } finally { banco.fechar(); }
});

/* ---------------------------------------------------------------- HTTP ---- */

async function ambiente(t: TestContext) {
  const pasta = await mkdtemp(join(tmpdir(), 'contextflow-situacao-'));
  const app = criarAplicacao(carregarConfig({ CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste', CONTEXTFLOW_DADOS: pasta }));
  app.iniciarPersistencia();
  await new Promise<void>(ok => app.servidor.listen(0, '127.0.0.1', ok));
  const endereco = app.servidor.address();
  assert.ok(endereco && typeof endereco === 'object');
  const base = `http://127.0.0.1:${endereco.port}`;
  t.after(async () => { await app.encerrar(); assert.equal(resolve(dirname(pasta)), resolve(tmpdir())); await rm(pasta, { recursive: true, force: true }); });
  const req = async (caminho: string) => {
    const r = await fetch(base + caminho);
    return { status: r.status, json: await r.json() as { ok: boolean; dados?: any; erro?: { codigo: string; mensagem: string } } };
  };
  return { app, req };
}

test('API: catálogo de situações, filtro múltiplo por situacoes e validação', async t => {
  const a = await ambiente(t);
  const repo = new RepositorioBibliotecaSqlite(a.app.banco.db);
  for (let i = 1; i <= 8; i++) await repo.inserir(video(i));
  const bd = a.app.banco.db;
  const versao = (videoId: string, estado: Estado, texto: string | null) => bd.prepare(`INSERT INTO resumos_versoes
    (id,video_id,estilo,revisao_instrucoes,revisao_transcricao,provedor,modelo,texto,estado,erro,trabalho_id,criado_em,atualizado_em)
    VALUES(?,?,'bullets','rev','tr','teste','modelo',?,?,NULL,NULL,'2026-02-01','2026-02-01')`).run(`${videoId}-v`, videoId, texto, estado);
  versao(id(1), 'pronto', 'Resumo');
  versao(id(2), 'pronto', 'Resumo');
  versao(id(3), 'processando', null);
  versao(id(4), 'erro', null);
  versao(id(5), 'pendente', null);

  const catalogo = await a.req('/api/biblioteca/situacoes-resumo');
  assert.equal(catalogo.status, 200);
  assert.deepEqual(catalogo.json.dados!.itens, [
    { id: 'pronto', rotulo: 'Pronto' }, { id: 'gerando', rotulo: 'Gerando' },
    { id: 'falhou', rotulo: 'Falhou' }, { id: 'sem-resumo', rotulo: 'Sem resumo' },
  ]);

  const lista = async (q: string) => {
    const r = await a.req(`/api/biblioteca?${q}`);
    assert.equal(r.status, 200, q);
    return { itens: r.json.dados!.itens as Video[], total: r.json.dados!.total as number };
  };
  const todos = await lista('limite=50');
  assert.equal(todos.total, 8);
  const porId = [...todos.itens].sort((a, b) => (a.id < b.id ? -1 : 1)); // a ordem padrão é por data de importação
  assert.deepEqual(porId.map(v => v.situacaoResumo), ['Pronto', 'Pronto', 'Gerando', 'Falhou', 'Sem resumo', 'Sem resumo', 'Sem resumo', 'Sem resumo']);
  assert.deepEqual(porId.map(v => v.situacaoResumoId), ['pronto', 'pronto', 'gerando', 'falhou', 'sem-resumo', 'sem-resumo', 'sem-resumo', 'sem-resumo']);

  const multiplas = await lista('situacoes=gerando,falhou');
  assert.deepEqual(multiplas.itens.map(v => v.id).sort(), [id(3), id(4)]);
  assert.equal(multiplas.total, 2);
  // Ordem e duplicatas não mudam o recorte; vazio não filtra.
  assert.deepEqual((await lista('situacoes=falhou,gerando,falhou')).itens.map(v => v.id).sort(), [id(3), id(4)]);
  assert.equal((await lista('situacoes=')).total, 8);
  assert.equal((await lista('situacoes=%20%20')).total, 8);
  // Combina com disponibilidade e com canal.
  assert.deepEqual((await lista('situacoes=pronto,sem-resumo&temResumo=0')).itens.map(v => v.id).sort(), [id(5), id(6), id(7), id(8)]);
  assert.deepEqual((await lista('situacoes=sem-resumo&canalId=canal-1')).itens.map(v => v.id).sort(), [id(5), id(7)]);
  // O total é o do filtro, não o da página.
  const pagina = await lista('situacoes=sem-resumo&limite=2');
  assert.equal(pagina.total, 4);
  assert.equal(pagina.itens.length, 2);

  for (const q of ['situacoes=nao-existe', 'situacoes=pronto,sql', 'situacoes=PRONTO']) {
    const r = await a.req(`/api/biblioteca?${q}`);
    assert.equal(r.status, 422, q);
    assert.equal(r.json.erro!.codigo, 'validacao');
    assert.match(r.json.erro!.mensagem, /Situação de resumo inválida/);
  }
});
