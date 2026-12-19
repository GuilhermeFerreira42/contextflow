/**
 * Revisão da Biblioteca e de Importações (SPEC f6-revisao-biblioteca-importacoes).
 *
 * Filtro "Com resumo"/"Sem resumo" decidido pelas versões, ordenação por todos
 * os cabeçalhos e `videoIdBiblioteca` no detalhe do trabalho. Ingestão simulada
 * por `executorYtdlp` dublê; nenhum serviço, modelo ou YouTube real.
 */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Video } from '@contextflow/compartilhado';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { ErroDominio } from '../../src/motor/src/nucleo/erros.ts';
import { Banco } from '../../src/motor/src/persistencia/banco.ts';
import { RepositorioBibliotecaSqlite } from '../../src/motor/src/modulos/biblioteca/repositorio-sqlite.ts';
import { CAMPOS_ORDENACAO } from '../../src/motor/src/modulos/biblioteca/repositorio.ts';
import { rotuloSituacaoResumo } from '../../src/motor/src/modulos/biblioteca/situacao-resumo.ts';
import { textoVisivel } from '../../src/motor/src/modulos/biblioteca/texto-visivel.ts';

type Estado = 'pendente' | 'processando' | 'pronto' | 'erro';

const video = (i: number, sobrepor: Partial<Video> = {}): Video => ({
  id: `video-${String(i).padStart(2, '0')}`, youtubeId: String(i).padStart(11, '0'), titulo: `Grupo ${i % 4}`,
  canalId: `canal-${i % 2}`, canalNome: i % 3 ? 'Canal' : null, duracaoSegundos: i % 3 ? i * 10 : null,
  url: `https://youtube.com/watch?v=${String(i).padStart(11, '0')}`, miniaturaUrl: null,
  publicadoEm: null, estado: i % 2 ? 'parcial' : 'pronto',
  criadoEm: `2026-01-${String(i % 5 + 1).padStart(2, '0')}T00:00:00.000Z`,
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
  const fixar = (videoId: string, versaoId: string) =>
    banco.db.prepare('INSERT INTO resumos_selecoes (video_id,versao_id,atualizado_em) VALUES(?,?,?)').run(videoId, versaoId, '2026-01-10T00:00:00.000Z');
  return { banco, repo, versao, legado, fixar };
}

/** Percorre todas as páginas por cursor e devolve os ids na ordem. */
async function percorrer(repo: RepositorioBibliotecaSqlite, filtro: Parameters<RepositorioBibliotecaSqlite['consultar']>[0]['filtro'], limite: number) {
  const ids: string[] = [];
  const totais = new Set<number>();
  let cursor: string | null = null;
  do {
    const pagina = await repo.consultar({ filtro, cursor, limite });
    ids.push(...pagina.itens.map(v => v.id));
    totais.add(pagina.total);
    cursor = pagina.proximoCursor;
    assert.ok(ids.length <= 200, 'cursor entrou em ciclo');
  } while (cursor);
  return { ids, totais: [...totais] };
}

const ascii = (v: string) => v.replace(/[A-Z]/g, c => c.toLowerCase());
const compararTexto = (a: string, b: string) => (ascii(a) < ascii(b) ? -1 : ascii(a) > ascii(b) ? 1 : 0);

test('revisão: "Sem resumo" é quem não tem versão pronta em nenhum estilo — pendente e falha contam; vale para o conjunto inteiro', async () => {
  const { banco, repo, versao, legado } = ambienteBanco();
  try {
    for (let i = 1; i <= 7; i++) await repo.inserir(video(i));
    const v = (i: number) => `video-${String(i).padStart(2, '0')}`;
    versao({ id: 'r1', videoId: v(1), estado: 'pronto', texto: 'Resumo em Tópicos', atualizadoEm: '2026-02-01T00:00:00.000Z' });
    versao({ id: 'r2', videoId: v(2), estilo: 'custom', estado: 'pronto', texto: 'Resumo personalizado', atualizadoEm: '2026-02-01T00:00:00.000Z' });
    versao({ id: 'r3', videoId: v(2), estilo: 'executive', estado: 'pendente', atualizadoEm: '2026-02-02T00:00:00.000Z' });
    versao({ id: 'r4', videoId: v(3), estado: 'processando', atualizadoEm: '2026-02-02T00:00:00.000Z' });
    versao({ id: 'r5', videoId: v(4), estado: 'erro', atualizadoEm: '2026-02-02T00:00:00.000Z' });
    // video-5: nada. video-6: só linha legada pronta. video-7: legada com falha.
    legado(v(6), 'pronto', 'Resumo antigo', '2026-02-01T00:00:00.000Z');
    legado(v(7), 'erro', null, '2026-02-01T00:00:00.000Z');
    // A coluna projetada é corrompida de propósito: a decisão não pode depender dela.
    banco.db.prepare('UPDATE videos SET tem_resumo = 1 WHERE id = ?').run(v(3));
    banco.db.prepare('UPDATE videos SET tem_resumo = 0 WHERE id = ?').run(v(1));

    const sem = await percorrer(repo, { temResumo: false }, 2);
    assert.deepEqual([...sem.ids].sort(), [v(3), v(4), v(5), v(7)]);
    assert.deepEqual(sem.totais, [4], 'o total é o do filtro, não o da página');
    const com = await percorrer(repo, { temResumo: true }, 2);
    assert.deepEqual([...com.ids].sort(), [v(1), v(2), v(6)]);
    // Combina com outro filtro e continua valendo para o conjunto inteiro.
    const combinado = await percorrer(repo, { temResumo: false, canalId: 'canal-1' }, 1);
    assert.deepEqual([...combinado.ids].sort(), [v(3), v(5), v(7)], 'só os sem resumo do canal escolhido');
    assert.deepEqual(combinado.totais, [3]);
    // O campo da lista acompanha a mesma decisão.
    assert.equal((await repo.porId(v(3)))!.temResumo, false);
    assert.equal((await repo.porId(v(1)))!.temResumo, true);
    assert.equal((await repo.porId(v(6)))!.temResumo, true);
  } finally { banco.fechar(); }
});

test('revisão: "Conteúdo do resumo" ordena pelo texto exibido (fixada > pronta mais recente), sem marcadores; vazias no fim nas duas direções', async () => {
  const { banco, repo, versao, legado, fixar } = ambienteBanco();
  try {
    const datas = ['01', '02', '03', '04', '05', '06', '07', '08'];
    for (let i = 1; i <= 8; i++) await repo.inserir(video(i, { criadoEm: `2026-02-${datas[i - 1]}T00:00:00.000Z`, titulo: `Vídeo ${i}`, canalNome: 'Canal', estado: 'pronto' }));
    const v = (i: number) => `video-${String(i).padStart(2, '0')}`;
    // video-1: duas prontas; a fixada é a antiga — é ela que a grade mostra.
    versao({ id: 'z-antiga', videoId: v(1), estado: 'pronto', texto: 'Zebra fixada', atualizadoEm: '2026-03-01T00:00:00.000Z' });
    versao({ id: 'z-nova', videoId: v(1), estado: 'pronto', texto: 'Abelha nova', atualizadoEm: '2026-03-05T00:00:00.000Z' });
    fixar(v(1), 'z-antiga');
    versao({ id: 'b', videoId: v(2), estado: 'pronto', texto: '## Banana\n- primeiro ponto', atualizadoEm: '2026-03-02T00:00:00.000Z' });
    versao({ id: 'c', videoId: v(3), estado: 'pronto', texto: '**Caju**', atualizadoEm: '2026-03-03T00:00:00.000Z' });
    legado(v(4), 'pronto', 'Dado', '2026-03-04T00:00:00.000Z');
    versao({ id: 'e', videoId: v(5), estado: 'pendente', texto: 'Em fila', atualizadoEm: '2026-03-05T00:00:00.000Z' });
    versao({ id: 'f', videoId: v(6), estado: 'erro', atualizadoEm: '2026-03-06T00:00:00.000Z' });
    // video-7: nada. video-8: pronta, mas sem texto.
    versao({ id: 'h', videoId: v(8), estado: 'pronto', texto: '', atualizadoEm: '2026-03-08T00:00:00.000Z' });

    const vazias = [v(8), v(7), v(6), v(5)]; // desempate: criado_em DESC, id ASC
    const asc = await percorrer(repo, { ordenacao: 'resumo', ordenacaoDirecao: 'asc' }, 2);
    assert.deepEqual(asc.ids, [v(2), v(3), v(4), v(1), ...vazias]);
    assert.deepEqual(asc.totais, [8]);
    const desc = await percorrer(repo, { ordenacao: 'resumo', ordenacaoDirecao: 'desc' }, 3);
    assert.deepEqual(desc.ids, [v(1), v(4), v(3), v(2), ...vazias]);
    // A chave é o texto visível: o cabeçalho "##" não vem antes de "Caju".
    assert.deepEqual(['## Banana\n- primeiro ponto', '**Caju**', 'Dado', 'Zebra fixada'].map(textoVisivel), ['Banana primeiro ponto', 'Caju', 'Dado', 'Zebra fixada']);
  } finally { banco.fechar(); }
});

test('revisão: "Situação do resumo" ordena pelo rótulo exibido (Pronto, Gerando, Falhou, Sem resumo)', async () => {
  const { banco, repo, versao, legado } = ambienteBanco();
  try {
    const dias = ['01', '02', '03', '04', '05', '06'];
    for (let i = 1; i <= 6; i++) await repo.inserir(video(i, { criadoEm: `2026-03-${dias[i - 1]}T00:00:00.000Z`, titulo: `Vídeo ${i}`, canalNome: 'Canal', estado: 'pronto' }));
    const v = (i: number) => `video-${String(i).padStart(2, '0')}`;
    versao({ id: 'p1', videoId: v(1), estado: 'pronto', texto: 'Pronto', atualizadoEm: '2026-03-01T00:00:00.000Z' });
    legado(v(2), 'processando', null, '2026-03-02T00:00:00.000Z');
    legado(v(3), 'erro', null, '2026-03-03T00:00:00.000Z');
    // video-4: nada. video-5: na fila (pendente). video-6: pronto e uma falha depois.
    legado(v(5), 'pendente', null, '2026-03-05T00:00:00.000Z');
    versao({ id: 'p6', videoId: v(6), estado: 'pronto', texto: 'Pronto', atualizadoEm: '2026-03-06T00:00:00.000Z' });
    legado(v(6), 'erro', null, '2026-03-07T00:00:00.000Z');

    const asc = await percorrer(repo, { ordenacao: 'resumo_estado', ordenacaoDirecao: 'asc' }, 2);
    assert.deepEqual(asc.ids, [v(3), v(2), v(6), v(1), v(5), v(4)]);
    const desc = await percorrer(repo, { ordenacao: 'resumo_estado', ordenacaoDirecao: 'desc' }, 2);
    assert.deepEqual(desc.ids, [v(5), v(4), v(6), v(1), v(2), v(3)]);
    // O rótulo da regra é o mesmo que a grade usa.
    assert.equal(rotuloSituacaoResumo({ temResumo: true }), 'Pronto');
    assert.equal(rotuloSituacaoResumo({ temResumo: false, estadoResumo: 'processando' }), 'Gerando');
    assert.equal(rotuloSituacaoResumo({ temResumo: false, estadoResumo: 'erro' }), 'Falhou');
    assert.equal(rotuloSituacaoResumo({ temResumo: false, estadoResumo: 'pendente' }), 'Sem resumo');
    assert.equal(rotuloSituacaoResumo({ temResumo: false }), 'Sem resumo');
    assert.equal((await repo.porId(v(2)))!.estadoResumo, 'processando');
  } finally { banco.fechar(); }
});

for (const campo of CAMPOS_ORDENACAO) {
  for (const direcao of ['asc', 'desc'] as const) {
    test(`revisão: paginação estável por ${campo} ${direcao} com empates, nulos e mais de uma página`, async () => {
      const { banco, repo, versao, legado } = ambienteBanco();
      try {
        for (let i = 0; i < 25; i++) await repo.inserir(video(i));
        for (let i = 0; i < 25; i++) {
          const id = `video-${String(i).padStart(2, '0')}`;
          if (i % 5 === 0) versao({ id: `v-${i}`, videoId: id, estado: 'pronto', texto: `Texto ${i % 3}`, atualizadoEm: '2026-02-01T00:00:00.000Z' });
          else if (i % 5 === 1) legado(id, 'erro', null, '2026-02-01T00:00:00.000Z');
          else if (i % 5 === 2) legado(id, 'processando', null, '2026-02-01T00:00:00.000Z');
        }
        const filtro = { ordenacao: campo, ordenacaoDirecao: direcao };
        const referencia = await repo.consultar({ filtro, cursor: null, limite: 100 });
        const paginado = await percorrer(repo, filtro, 3);
        assert.deepEqual(paginado.ids, referencia.itens.map(v => v.id), 'cursor não repete nem pula');
        assert.equal(new Set(paginado.ids).size, 25);
        assert.deepEqual(paginado.totais, [25]);

        // Ordem esperada calculada aqui, a partir dos mesmos dados.
        const chave = (v: Video): string | number => {
          switch (campo) {
            case 'criado_em': return v.criadoEm;
            case 'titulo': return v.titulo;
            case 'canal': return v.canalNome ?? '';
            case 'duracao': return v.duracaoSegundos ?? -1;
            case 'estado': return v.estado;
            default: return rotuloSituacaoResumo(v);
          }
        };
        const textos = new Map(referencia.itens.map(v => [v.id, v.temResumo ? textoVisivel(`Texto ${Number(v.id.slice(6)) % 3}`) : null]));
        const esperado = [...referencia.itens].sort((a, b) => {
          if (campo === 'resumo') {
            const ta = textos.get(a.id) ?? null, tb = textos.get(b.id) ?? null;
            const va = ta === null ? 1 : 0, vb = tb === null ? 1 : 0;
            if (va !== vb) return va - vb; // vazias por último nas duas direções
            if (ta !== null && tb !== null && ta !== tb) return compararTexto(ta, tb) * (direcao === 'asc' ? 1 : -1);
          } else if (campo === 'resumo_em') {
            // F8, fatia 2: a coluna gravada `resumo_em` (gatilhos da migração 9); sem resumo por último.
            const ta = a.resumoEm ?? null, tb = b.resumoEm ?? null;
            const va = ta === null ? 1 : 0, vb = tb === null ? 1 : 0;
            if (va !== vb) return va - vb;
            if (ta !== null && tb !== null && ta !== tb) return compararTexto(ta, tb) * (direcao === 'asc' ? 1 : -1);
          } else {
            const ka = chave(a), kb = chave(b);
            const c = typeof ka === 'number' && typeof kb === 'number' ? ka - kb : compararTexto(String(ka), String(kb));
            if (c) return c * (direcao === 'asc' ? 1 : -1);
          }
          if (a.criadoEm !== b.criadoEm) return a.criadoEm > b.criadoEm ? -1 : 1;
          return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
        }).map(v => v.id);
        assert.deepEqual(paginado.ids, esperado);
      } finally { banco.fechar(); }
    });
  }
}

/* ---------------------------------------------------------------- HTTP ---- */

const VIDEOS: Record<string, { falhar?: boolean }> = { vidnorm0001: {}, vidnorm0002: {}, vidfalha001: { falhar: true } };

async function ambiente(t: TestContext) {
  const pasta = await mkdtemp(join(tmpdir(), 'contextflow-revisao-'));
  const app = criarAplicacao(carregarConfig({ CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste', CONTEXTFLOW_DADOS: pasta }), {
    executorYtdlp: {
      async disponivel() { return { disponivel: true, versao: 'teste', caminho: 'dublê' }; },
      async inspecionar(url: string) {
        const id = new URL(url).searchParams.get('v')!;
        if (VIDEOS[id]?.falhar) throw new ErroDominio('video_indisponivel', 'Este vídeo não está disponível.', 502);
        return { id, titulo: `Vídeo ${id}`, canalId: 'c', canalNome: 'Canal', duracaoSegundos: 120, miniaturaUrl: null,
          publicadoEm: null, legendasManuais: [], legendasAutomaticas: ['pt'] };
      },
      async baixarLegenda(url: string) {
        const id = new URL(url).searchParams.get('v')!;
        return { idioma: 'pt', origem: 'manual' as const, segmentos: [{ inicioMs: 0, fimMs: 4000, texto: `Fonte ${id}.` }] };
      },
      async descobrirPlaylist(_url: string, aoItem: (item: { youtubeId: string; titulo: string; posicao: number }) => void) {
        aoItem({ youtubeId: 'vidnorm0001', titulo: 'Item 1', posicao: 0 });
        aoItem({ youtubeId: 'vidfalha001', titulo: 'Item 2', posicao: 1 });
      },
    },
  });
  app.iniciarPersistencia();
  await new Promise<void>(ok => app.servidor.listen(0, '127.0.0.1', ok));
  const endereco = app.servidor.address();
  assert.ok(endereco && typeof endereco === 'object');
  const base = `http://127.0.0.1:${endereco.port}`;
  t.after(async () => { await app.encerrar(); assert.equal(resolve(dirname(pasta)), resolve(tmpdir())); await rm(pasta, { recursive: true, force: true }); });
  const req = async (caminho: string, corpo?: unknown) => {
    const r = await fetch(base + caminho, { method: corpo === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    return { status: r.status, json: await r.json() as { ok: boolean; dados?: any; erro?: { codigo: string; mensagem: string } } };
  };
  const terminal = async (id: string) => {
    for (let i = 0; i < 600; i++) {
      const j = (await req(`/api/trabalhos/${id}`)).json.dados;
      if (['concluido', 'falhou', 'cancelado'].includes(j.estado)) return j;
      await new Promise(ok => setTimeout(ok, 20));
    }
    throw new Error('Trabalho não terminou no prazo do teste.');
  };
  return { app, base, req, terminal };
}

test('revisão: a API aceita os novos campos de ordenação e mantém as validações', async t => {
  const a = await ambiente(t);
  const repo = new RepositorioBibliotecaSqlite(a.app.banco.db);
  for (let i = 1; i <= 3; i++) await repo.inserir(video(i));
  a.app.banco.db.prepare(`INSERT INTO resumos_versoes
    (id,video_id,estilo,revisao_instrucoes,revisao_transcricao,provedor,modelo,texto,estado,erro,trabalho_id,criado_em,atualizado_em)
    VALUES('x','video-02','bullets','rev','tr','teste','modelo','Resumo','pronto',NULL,NULL,'2026-02-01','2026-02-01')`).run();
  for (const query of ['ordenacao=resumo&ordenacaoDirecao=asc', 'ordenacao=resumo&ordenacaoDirecao=desc', 'ordenacao=resumo_estado']) {
    const r = await a.req(`/api/biblioteca?${query}`);
    assert.equal(r.status, 200, query);
    assert.equal(r.json.dados!.total, 3);
  }
  assert.deepEqual((await a.req('/api/biblioteca?temResumo=1')).json.dados!.itens.map((v: Video) => v.id), ['video-02']);
  assert.deepEqual((await a.req('/api/biblioteca?temResumo=0&ordenacao=resumo_estado')).json.dados!.itens.map((v: Video) => v.id).sort(), ['video-01', 'video-03']);
  for (const query of ['ordenacao=sql', 'ordenacao=resumo_invalido', 'ordenacaoDirecao=up', 'temResumo=sim']) {
    assert.equal((await a.req(`/api/biblioteca?${query}`)).status, 422, query);
  }
});

test('revisão: videoIdBiblioteca aponta o vídeo que está na Biblioteca — individual, item de playlist, resumo; null quando não existe', async t => {
  const a = await ambiente(t);
  // Vídeo individual.
  const individual = (await a.req('/api/trabalhos', { tipo: 'importar-video', escopo: { url: 'https://youtu.be/vidnorm0001', chaveRequisicao: randomUUID() } })).json.dados!;
  const fimIndividual = await a.terminal(individual.id);
  const video = (await a.req('/api/biblioteca?limite=10')).json.dados!.itens[0] as Video;
  assert.equal(video.youtubeId, 'vidnorm0001');
  assert.equal(fimIndividual.videoIdBiblioteca, video.id, 'vídeo individual, mesmo sem resumo');
  assert.equal(fimIndividual.videoId, video.id);

  // Playlist: o pai não tem vídeo; o item importado tem; o item que falhou não.
  const playlist = (await a.req('/api/trabalhos', { tipo: 'importar-playlist', escopo: { url: 'https://www.youtube.com/playlist?list=PLrevisao01', chaveRequisicao: randomUUID() } })).json.dados!;
  const fimPlaylist = await a.terminal(playlist.id);
  assert.equal(fimPlaylist.videoIdBiblioteca, null, 'o pai da playlist não é um vídeo');
  const itens = (await a.req(`/api/trabalhos/${playlist.id}/itens?limite=100`)).json.dados!.itens as Array<{ estado: string; videoIdBiblioteca: string | null; resultado: any }>;
  assert.equal(itens.length, 2);
  const importado = itens.find(i => i.estado === 'concluido')!;
  const falhou = itens.find(i => i.estado === 'falhou')!;
  assert.equal(importado.videoIdBiblioteca, video.id, 'item já existente na Biblioteca');
  assert.equal(falhou.videoIdBiblioteca, null, 'item que falhou nunca criou vídeo');

  // Trabalho de resumo: o vídeo está na Biblioteca.
  const resumo = a.app.trabalhos.repositorio.inserir('gerar-resumo', { videoId: video.id, titulo: 'Resumo', assinatura: 'x', estilo: 'bullets' }, video.youtubeId);
  assert.equal(a.app.trabalhos.repositorio.detalhe(resumo).videoIdBiblioteca, video.id);

  // Depois de remover o vídeo da Biblioteca, o histórico continua, mas a ação some.
  assert.equal((await a.req('/api/biblioteca/lote', { acao: 'remover', ids: [video.id] })).status, 200);
  assert.equal((await a.req(`/api/trabalhos/${individual.id}`)).json.dados!.videoIdBiblioteca, null);
  assert.equal((await a.req(`/api/trabalhos/${playlist.id}/itens?limite=100`)).json.dados!.itens.find((i: any) => i.estado === 'concluido').videoIdBiblioteca, null);
  assert.equal(a.app.trabalhos.repositorio.detalhe(resumo).videoIdBiblioteca, null);
});
