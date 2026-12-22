/**
 * Leitura em lote do conteúdo da seleção — SPEC 2026-12-22.
 *
 * O que este teste prova, sem serviço, modelo ou YouTube real (os vídeos
 * entram direto nas tabelas):
 *
 *  - `POST /api/biblioteca/conteudo` devolve os itens na ordem dos IDs
 *    recebidos, sem repetir ID, e com `total = incluidos + pulados`;
 *  - o resumo é a MESMA versão exibida que a rota por vídeo devolve, em todo o
 *    acervo semeado: fixada, última pronta, linha legada, empate, versão
 *    pendente mais recente, texto vazio, versão com erro;
 *  - a transcrição é a MESMA que a rota por vídeo devolve, com os segmentos na
 *    ordem gravada; ausência e empate de idiomas são declarados;
 *  - ausência é motivo (`sem_resumo`, `sem_transcricao`, `nao_encontrado`),
 *    nunca erro, e um ID que não existe não derruba os demais;
 *  - corpo inválido e acima do teto são 422, com mensagem;
 *  - uma requisição para 120+ IDs, com tempo medido;
 *  - a leitura não escreve em tabela nenhuma, não cria trabalho, não gera
 *    notificação, não chama provedor e não deixa linha no registro de
 *    chamadas.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { LIMITE_IDS_CONTEUDO } from '../../src/motor/src/modulos/biblioteca/conteudo-selecao.ts';

const pasta = mkdtempSync(join(tmpdir(), 'contextflow-conteudo-selecao-'));
let chamadasAoProvedor = 0;
const app = criarAplicacao(
  carregarConfig({ CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste', CONTEXTFLOW_DADOS: pasta }),
  { httpIA: async () => { chamadasAoProvedor++; throw new Error('a leitura de conteúdo não chama provedor'); } },
);
app.iniciarPersistencia();
const db = app.banco.db;

const T = (dia: number, hora = 0, minuto = 0) => new Date(Date.UTC(2026, 2, dia, hora, minuto, 0)).toISOString();

const inserirVideo = db.prepare(`INSERT INTO videos(id,youtube_id,titulo,canal_id,canal_nome,duracao_segundos,url,miniatura_url,publicado_em,estado,criado_em,atualizado_em)
  VALUES(?,?,?,?,?,?,?,NULL,NULL,'pronto',?,?)`);
const inserirVersao = db.prepare(`INSERT INTO resumos_versoes
  (id,video_id,estilo,revisao_instrucoes,revisao_transcricao,provedor,modelo,texto,estado,erro,trabalho_id,criado_em,atualizado_em)
  VALUES(?,?,?,'rev-1','transc-1','teste','modelo',?,?,NULL,NULL,?,?)`);
const inserirLegado = db.prepare(`INSERT INTO resumos
  (video_id,provedor,modelo,versao_prompt,revisao_transcricao,texto,estado,erro,criado_em,atualizado_em)
  VALUES(?,?,?,?,?,?,?,NULL,?,?)`);
const inserirTranscricao = db.prepare(`INSERT INTO transcricoes(id,video_id,idioma,origem,estado,motivo,atualizado_em)
  VALUES(?,?,?,?,?,?,?)`);
const inserirSegmento = db.prepare('INSERT INTO segmentos(transcricao_id,ordem,inicio_ms,fim_ms,texto) VALUES(?,?,?,?,?)');
const fixar = db.prepare('INSERT INTO resumos_selecoes(video_id,versao_id,atualizado_em) VALUES(?,?,?)');

const video = (id: string, titulo: string, indice = 0) => {
  const youtubeId = `z${id.replace(/[^a-z0-9]/gi, '').padStart(10, '0').slice(-10)}`;
  inserirVideo.run(id, youtubeId, titulo, 'canal-alfa', 'Canal Alfa', 60 + indice, `https://youtu.be/${youtubeId}`, T(1 + (indice % 20), indice % 24), T(1));
};
const transcricaoPronta = (id: string, idioma = 'pt', origem = 'manual', segmentos: [number, number, string][] = [[0, 2000, 'Primeiro trecho.'], [754000, 760000, 'Depois de doze minutos.'], [4355000, 4360000, 'Depois de uma hora.']]) => {
  inserirTranscricao.run(`t-${id}-${idioma}`, id, idioma, origem, 'pronta', null, T(2));
  for (const [ordem, [inicio, fim, texto]] of segmentos.entries()) inserirSegmento.run(`t-${id}-${idioma}`, ordem, inicio, fim, texto);
};

const TOTAL = 120;
{
  db.exec('BEGIN');
  for (let i = 0; i < TOTAL; i++) {
    const id = `cs-${String(i).padStart(3, '0')}`;
    video(id, `Vídeo ${String(i).padStart(3, '0')}`, i);
    transcricaoPronta(id);
    const grupo = i % 5;
    if (grupo === 1) inserirVersao.run(`v-${i}-a`, id, 'bullets', `Resumo antigo de ${id}.`, 'pronto', T(2, 10), T(2, 10));
    if (grupo === 2) {
      inserirVersao.run(`v-${i}-a`, id, 'bullets', `Resumo do meio de ${id}.`, 'pronto', T(3, 12), T(3, 12));
      inserirVersao.run(`v-${i}-b`, id, 'topicos', `Resumo novo de ${id}.`, 'pronto', T(4, 15), T(4, 15));
    }
    if (grupo === 3) {
      // Versão pendente MAIS recente: o resumo pronto continua o exibido.
      inserirVersao.run(`v-${i}-a`, id, 'bullets', `Resumo pronto de ${id}.`, 'pronto', T(4, 9), T(4, 9));
      inserirVersao.run(`v-${i}-b`, id, 'topicos', null, 'pendente', T(5, 9), T(5, 9));
    }
    if (grupo === 4) {
      // Empate: mesma data e mesmo comprimento, textos diferentes.
      inserirVersao.run(`v-${i}-a`, id, 'bullets', `Empate A de ${id}.`, 'pronto', T(5, 9), T(5, 9));
      inserirVersao.run(`v-${i}-b`, id, 'topicos', `Empate B de ${id}.`, 'pronto', T(5, 9), T(5, 9));
    }
  }

  // Versão fixada, mais antiga que a última pronta.
  video('cs-fixado', 'Fixado');
  inserirVersao.run('v-fixado-antiga', 'cs-fixado', 'bullets', 'Resumo fixado.', 'pronto', T(2, 10), T(2, 10));
  inserirVersao.run('v-fixado-nova', 'cs-fixado', 'topicos', 'Resumo mais recente.', 'pronto', T(6, 10), T(6, 10));
  fixar.run('cs-fixado', 'v-fixado-antiga', T(6, 11));
  transcricaoPronta('cs-fixado');

  // Linha legada sem versão correspondente.
  video('cs-legado', 'Legado');
  inserirLegado.run('cs-legado', 'teste', 'modelo', 'rev-1', 'transc-1', 'Resumo legado.', 'pronto', T(2, 8), T(2, 8));
  transcricaoPronta('cs-legado');

  // Linha legada mais recente, com versão pronta de mesma chave e texto: a versão manda.
  video('cs-legado-com-versao', 'Legado com versão');
  inserirLegado.run('cs-legado-com-versao', 'teste', 'modelo', 'rev-1', 'transc-1', 'Mesmo texto.', 'pronto', T(7, 15), T(7, 15));
  inserirVersao.run('v-legado-com-versao', 'cs-legado-com-versao', 'bullets', 'Mesmo texto.', 'pronto', T(7, 14), T(7, 14));
  transcricaoPronta('cs-legado-com-versao');

  // Versão pronta com texto vazio e versão só com erro: ausência de resumo.
  video('cs-vazio', 'Texto vazio');
  inserirVersao.run('v-vazio', 'cs-vazio', 'bullets', '   \n  ', 'pronto', T(2, 10), T(2, 10));
  transcricaoPronta('cs-vazio');
  video('cs-erro', 'Só erro');
  inserirVersao.run('v-erro', 'cs-erro', 'bullets', null, 'erro', T(2, 10), T(2, 10));
  transcricaoPronta('cs-erro');
  video('cs-processando', 'Só processando');
  inserirVersao.run('v-processando', 'cs-processando', 'bullets', null, 'processando', T(2, 10), T(2, 10));
  transcricaoPronta('cs-processando');

  // Transcrições: ausente, pendente, indisponível, pronta sem segmentos.
  video('cs-sem-transcricao', 'Sem transcrição');
  video('cs-transcricao-pendente', 'Transcrição pendente');
  inserirTranscricao.run('t-pendente', 'cs-transcricao-pendente', 'pt', 'auto', 'pendente', null, T(2));
  video('cs-transcricao-indisponivel', 'Transcrição indisponível');
  inserirTranscricao.run('t-indisponivel', 'cs-transcricao-indisponivel', 'pt', 'auto', 'indisponivel', 'Não há legenda.', T(2));
  video('cs-transcricao-vazia', 'Transcrição sem segmentos');
  inserirTranscricao.run('t-vazia', 'cs-transcricao-vazia', 'pt', 'manual', 'pronta', null, T(2));
  for (const id of ['cs-sem-transcricao', 'cs-transcricao-pendente', 'cs-transcricao-indisponivel', 'cs-transcricao-vazia']) {
    inserirVersao.run(`v-${id}`, id, 'bullets', `Resumo de ${id}.`, 'pronto', T(2, 10), T(2, 10));
  }

  // Dois idiomas prontos de mesma origem (empate) e dois de origens diferentes.
  video('cs-dois-idiomas', 'Dois idiomas');
  transcricaoPronta('cs-dois-idiomas', 'pt', 'auto', [[0, 1000, 'Português.']]);
  transcricaoPronta('cs-dois-idiomas', 'en', 'auto', [[0, 1000, 'English.']]);
  video('cs-origens', 'Duas origens');
  transcricaoPronta('cs-origens', 'pt', 'auto', [[0, 1000, 'Automática.']]);
  transcricaoPronta('cs-origens', 'en', 'manual', [[0, 1000, 'Manual.']]);

  // Segmentos fora da ordem do tempo: a ordem gravada é a que vale.
  video('cs-ordem', 'Ordem gravada');
  inserirTranscricao.run('t-ordem', 'cs-ordem', 'pt', 'manual', 'pronta', null, T(2));
  inserirSegmento.run('t-ordem', 0, 60000, 61000, 'Segundo no tempo, primeiro na ordem.');
  inserirSegmento.run('t-ordem', 1, 5000, 6000, 'Primeiro no tempo, segundo na ordem.');
  db.exec('COMMIT');
}

await new Promise<void>(ok => app.servidor.listen(0, '127.0.0.1', () => ok()));
const base = `http://127.0.0.1:${(app.servidor.address() as { port: number }).port}`;
const pedir = async (caminho: string, init?: RequestInit) => {
  const r = await fetch(base + caminho, { ...(init ? { ...init, headers: { 'content-type': 'application/json', ...(init.headers ?? {}) } } : {}) });
  return { status: r.status, corpo: (await r.json()) as { ok: boolean; dados?: any; erro?: { codigo: string; mensagem: string } } };
};
const conteudo = (corpo: unknown) => pedir('/api/biblioteca/conteudo', { method: 'POST', body: JSON.stringify(corpo) });
const resumoPorVideo = async (id: string) => (await pedir(`/api/biblioteca/${id}/resumo`)).corpo.dados as { estado: string; texto: string | null; fixada?: boolean };
const transcricaoPorVideo = async (id: string) => (await pedir(`/api/biblioteca/${id}/transcricao`)).corpo.dados as { estado: string; segmentos: { inicioMs: number; fimMs: number; texto: string }[] };

const TODOS = (await pedir('/api/biblioteca?limite=500')).corpo.dados.itens.map((v: { id: string }) => v.id) as string[];
assert.equal(TODOS.length, TOTAL + 13, 'acervo semeado: 120 da série mais 13 casos');
const CASOS: { id: string; motivo: string | null; texto: string | null }[] = [
  { id: 'cs-fixado', motivo: null, texto: 'Resumo fixado.' },
  { id: 'cs-legado', motivo: null, texto: 'Resumo legado.' },
  { id: 'cs-legado-com-versao', motivo: null, texto: 'Mesmo texto.' },
  { id: 'cs-vazio', motivo: 'sem_resumo', texto: null },
  { id: 'cs-erro', motivo: 'sem_resumo', texto: null },
  { id: 'cs-processando', motivo: 'sem_resumo', texto: null },
  { id: 'cs-000', motivo: 'sem_resumo', texto: null },
  { id: 'cs-001', motivo: null, texto: 'Resumo antigo de cs-001.' },
  { id: 'cs-002', motivo: null, texto: 'Resumo novo de cs-002.' },
  { id: 'cs-003', motivo: null, texto: 'Resumo pronto de cs-003.' },
];

/* ---------------------------------------------------------------- resumo ---- */

test('resumo: a ordem é a dos IDs recebidos; ID repetido sai; total = incluidos + pulados', async () => {
  const ids = ['cs-002', 'cs-000', 'cs-fixado', 'cs-002', 'cs-003', 'cs-nao-existe'];
  const { status, corpo } = await conteudo({ ids, tipo: 'resumo' });
  assert.equal(status, 200, JSON.stringify(corpo.erro));
  assert.deepEqual(corpo.dados.itens.map((i: { id: string }) => i.id), ['cs-002', 'cs-000', 'cs-fixado', 'cs-003', 'cs-nao-existe']);
  assert.equal(corpo.dados.tipo, 'resumo');
  assert.equal(corpo.dados.total, 5);
  assert.equal(corpo.dados.incluidos, 3);
  assert.equal(corpo.dados.pulados, 2);
  assert.equal(corpo.dados.incluidos + corpo.dados.pulados, corpo.dados.total);
  assert.deepEqual(corpo.dados.itens.map((i: { motivo: string | null }) => i.motivo), [null, 'sem_resumo', null, null, 'nao_encontrado']);
  assert.equal(corpo.dados.itens[4].titulo, null, 'vídeo que não existe não tem título');
  assert.equal(corpo.dados.itens[0].texto, 'Resumo novo de cs-002.');
  assert.equal(corpo.dados.itens[0].titulo, 'Vídeo 002');
  assert.equal('segmentos' in corpo.dados.itens[0], false, 'resumo não traz segmentos');
});

test('resumo: versão fixada, última pronta, legada, pendente mais recente, vazio e erro', async () => {
  const { status, corpo } = await conteudo({ ids: CASOS.map(c => c.id), tipo: 'resumo' });
  assert.equal(status, 200, JSON.stringify(corpo.erro));
  const porId = new Map<string, any>(corpo.dados.itens.map((i: any) => [i.id, i]));
  for (const caso of CASOS) {
    const item = porId.get(caso.id);
    assert.equal(item.motivo, caso.motivo, `motivo de ${caso.id}`);
    assert.equal(item.texto ?? null, caso.texto, `texto de ${caso.id}`);
    assert.equal('segmentos' in item, false);
  }
  assert.equal(porId.get('cs-fixado').texto, 'Resumo fixado.', 'a fixada vence a mais recente');
  assert.equal(porId.get('cs-003').texto, 'Resumo pronto de cs-003.', 'pendente mais recente não encobre a pronta');
});

test('resumo: o lote devolve a MESMA versão exibida que a rota por vídeo, em todo o acervo', async () => {
  const { corpo } = await conteudo({ ids: TODOS, tipo: 'resumo' });
  assert.equal(corpo.dados.itens.length, TODOS.length);
  for (const item of corpo.dados.itens) {
    const porVideo = await resumoPorVideo(item.id);
    if (porVideo.estado === 'pronto' && typeof porVideo.texto === 'string' && porVideo.texto.trim()) {
      assert.equal(item.motivo, null, `${item.id}: a rota por vídeo tem resumo pronto`);
      assert.equal(item.texto, porVideo.texto, `${item.id}: mesma versão exibida`);
    } else {
      assert.equal(item.motivo, 'sem_resumo', `${item.id}: a rota por vídeo não tem resumo pronto`);
      assert.equal(item.texto, undefined, `${item.id}: item sem conteúdo não carrega texto`);
    }
  }
  // O empate (mesma data e mesmo comprimento) é decidido pela leitura por vídeo.
  const empatados = corpo.dados.itens.filter((i: { id: string }) => /^cs-\d{3}$/.test(i.id) && Number(i.id.slice(3)) % 5 === 4);
  assert.equal(empatados.length, TOTAL / 5);
  for (const item of empatados) assert.match(item.texto, /^Empate [AB] de /, 'um dos textos empatados, o mesmo que a rota devolve');
});

/* ------------------------------------------------------------ transcrição ---- */

test('transcrição: segmentos na ordem gravada, com tempo; ausências declaradas', async () => {
  const ids = ['cs-ordem', 'cs-dois-idiomas', 'cs-origens', 'cs-sem-transcricao', 'cs-transcricao-pendente', 'cs-transcricao-indisponivel', 'cs-transcricao-vazia', 'cs-000', 'cs-nao-existe'];
  const { status, corpo } = await conteudo({ ids, tipo: 'transcricao' });
  assert.equal(status, 200, JSON.stringify(corpo.erro));
  const porId = new Map<string, any>(corpo.dados.itens.map((i: any) => [i.id, i]));
  assert.deepEqual(corpo.dados.itens.map((i: { motivo: string | null }) => i.motivo), [null, null, null, 'sem_transcricao', 'sem_transcricao', 'sem_transcricao', 'sem_transcricao', null, 'nao_encontrado']);
  assert.equal(corpo.dados.incluidos, 4);
  assert.equal(corpo.dados.pulados, 5);
  assert.deepEqual(porId.get('cs-ordem').segmentos.map((s: { texto: string }) => s.texto), ['Segundo no tempo, primeiro na ordem.', 'Primeiro no tempo, segundo na ordem.']);
  assert.deepEqual(porId.get('cs-000').segmentos[1], { inicioMs: 754000, fimMs: 760000, texto: 'Depois de doze minutos.' });
  assert.equal('texto' in porId.get('cs-000'), false, 'transcrição não traz texto de resumo');
  assert.equal(porId.get('cs-origens').segmentos[0].texto, 'Manual.', 'origem manual vence a automática');
  for (const id of ids) assert.equal(porId.get(id).titulo, id === 'cs-nao-existe' ? null : (await pedir(`/api/biblioteca/${id}`)).corpo.dados.titulo);
});

test('transcrição: o lote devolve a MESMA transcrição que a rota por vídeo, em todo o acervo', async () => {
  const { corpo } = await conteudo({ ids: TODOS, tipo: 'transcricao' });
  assert.equal(corpo.dados.itens.length, TODOS.length);
  for (const item of corpo.dados.itens) {
    const porVideo = await transcricaoPorVideo(item.id);
    if (porVideo.estado === 'pronta' && porVideo.segmentos.length > 0) {
      assert.equal(item.motivo, null, `${item.id}: a rota por vídeo tem transcrição pronta`);
      assert.deepEqual(item.segmentos, porVideo.segmentos, `${item.id}: mesmos segmentos, na mesma ordem`);
    } else {
      assert.equal(item.motivo, 'sem_transcricao', `${item.id}: a rota por vídeo não tem transcrição pronta`);
      assert.equal(item.segmentos, undefined, `${item.id}: item sem conteúdo não carrega segmentos`);
    }
  }
});

/* -------------------------------------------------------------- validação ---- */

test('corpo inválido é 422, com mensagem; nada é devolvido como conteúdo', async () => {
  for (const corpo of [undefined, null, {}, { tipo: 'resumo' }, { ids: [], tipo: 'resumo' }, { ids: 'cs-000', tipo: 'resumo' },
    { ids: ['cs-000'], tipo: 'transcricao ' }, { ids: ['cs-000'], tipo: 'audio' }, { ids: ['cs-000'] }, { ids: ['cs 000'], tipo: 'resumo' }, { ids: [1], tipo: 'resumo' }]) {
    const { status, corpo: c } = await conteudo(corpo);
    assert.equal(status, 422, `corpo ${JSON.stringify(corpo)}`);
    assert.equal(c.ok, false);
    assert.equal(typeof c.erro?.mensagem, 'string');
    assert.ok(!JSON.stringify(c).includes('Resumo'), 'nenhum conteúdo na resposta de erro');
  }
});

test('teto de IDs por requisição: 5.000 passam, 5.001 são recusados', async () => {
  assert.equal(LIMITE_IDS_CONTEUDO, 5000);
  const muitos = Array.from({ length: LIMITE_IDS_CONTEUDO }, (_, i) => `nao-existe-${i}`);
  const noTeto = await conteudo({ ids: muitos, tipo: 'resumo' });
  assert.equal(noTeto.status, 200, JSON.stringify(noTeto.corpo.erro));
  assert.equal(noTeto.corpo.dados.itens.length, LIMITE_IDS_CONTEUDO);
  assert.equal(noTeto.corpo.dados.incluidos, 0);
  assert.equal(noTeto.corpo.dados.pulados, LIMITE_IDS_CONTEUDO);

  const acima = await conteudo({ ids: [...muitos, 'mais-um'], tipo: 'resumo' });
  assert.equal(acima.status, 422);
  assert.match(acima.corpo.erro!.mensagem, /5\.000 vídeos/);
});

/* ----------------------------------------------------- uma leitura, tempo ---- */

test('seleção grande (120+): UMA requisição, tempo medido', async () => {
  const ids = TODOS;
  assert.ok(ids.length > 120);
  const inicio = performance.now();
  const { status, corpo } = await conteudo({ ids, tipo: 'resumo' });
  const ms = performance.now() - inicio;
  assert.equal(status, 200, JSON.stringify(corpo.erro));
  assert.equal(corpo.dados.itens.length, ids.length);
  assert.ok(corpo.dados.incluidos > 100);
  console.log(`  leitura em lote de ${ids.length} vídeos (resumo): ${ms.toFixed(1)} ms, ${corpo.dados.incluidos} incluídos`);
  assert.ok(ms < 5000, `tempo de leitura: ${ms.toFixed(1)} ms`);

  const inicioTranscricao = performance.now();
  const transcricoes = await conteudo({ ids, tipo: 'transcricao' });
  const msTranscricao = performance.now() - inicioTranscricao;
  assert.equal(transcricoes.status, 200);
  assert.ok(transcricoes.corpo.dados.incluidos > 100);
  console.log(`  leitura em lote de ${ids.length} vídeos (transcrição): ${msTranscricao.toFixed(1)} ms, ${transcricoes.corpo.dados.incluidos} incluídos`);
  assert.ok(msTranscricao < 5000, `tempo de leitura: ${msTranscricao.toFixed(1)} ms`);
});

/* ----------------------------------------------------------- sem escrita ---- */

test('a leitura não escreve, não cria trabalho, não notifica e não chama provedor', async () => {
  const tabelas = (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as unknown as { name: string }[]).map(t => t.name);
  const retrato = () => {
    const linhas: Record<string, unknown[]> = {};
    for (const tabela of tabelas) linhas[tabela] = db.prepare(`SELECT * FROM ${tabela}`).all();
    return JSON.stringify(linhas);
  };
  const antes = retrato();
  const arquivoRegistro = join(pasta, 'logs', 'resumos.jsonl');
  const registroAntes = existsSync(arquivoRegistro) ? readFileSync(arquivoRegistro, 'utf8') : null;

  for (const tipo of ['resumo', 'transcricao'] as const) {
    const { status } = await conteudo({ ids: TODOS, tipo });
    assert.equal(status, 200);
  }

  assert.equal(retrato(), antes, 'nenhuma tabela mudou');
  assert.equal((db.prepare('SELECT COUNT(*) n FROM trabalhos').get() as { n: number }).n, 0, 'nenhum trabalho criado');
  assert.equal(chamadasAoProvedor, 0, 'nenhum provedor chamado');
  const registroDepois = existsSync(arquivoRegistro) ? readFileSync(arquivoRegistro, 'utf8') : null;
  assert.equal(registroDepois, registroAntes, 'nada no registro de chamadas');
});

test.after(() => {
  app.servidor.close();
  rmSync(pasta, { recursive: true, force: true });
});
