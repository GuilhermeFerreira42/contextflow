/**
 * Estilos de resumo, versões e seleção da Biblioteca (SPEC f6-presets-e-rolagem-resumos).
 *
 * Provedor HTTP controlado: nenhum teste aqui chama serviço ou modelo real.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { Banco, MIGRACOES } from '../../src/motor/src/persistencia/banco.ts';
import { idVersaoLegada } from '../../src/motor/src/persistencia/migracao-7-estilos-resumo.ts';
import { RepositorioResumosLeituraSqlite } from '../../src/motor/src/persistencia/repositorio-resumos-leitura.ts';
import { RepositorioTranscricoesSqlite } from '../../src/motor/src/persistencia/repositorio-transcricoes.ts';

const tmp = fileURLToPath(new URL('../.tmp/', import.meta.url));
mkdirSync(tmp, { recursive: true });
const esperar = (ms: number) => new Promise(ok => setTimeout(ok, ms));
const ESPERADOS = ['custom', 'paragraph', 'bullets', 'executive', 'academic', 'study', 'action', 'tldr', 'eli5'];

async function ambiente(t: { after: (fn: () => Promise<void>) => void }) {
  const pasta = mkdtempSync(join(tmp, 'estilos-'));
  const pedidos: Array<{ url: string; corpo: any; auth: string | undefined }> = [];
  const modo = { status: 200, bloquear: false, texto: 'Resumo controlado.' };
  const mock = createServer(async (req, res) => {
    const partes: Buffer[] = []; for await (const p of req) partes.push(Buffer.from(p));
    const corpo = partes.length ? JSON.parse(Buffer.concat(partes).toString()) : null;
    pedidos.push({ url: req.url!, corpo, auth: String(req.headers.authorization ?? req.headers['x-api-key'] ?? '') });
    if (modo.bloquear) return;
    res.writeHead(modo.status, { 'content-type': 'application/json' });
    if (modo.status !== 200) { res.end(JSON.stringify({ error: { message: 'Não propagar corpo privado do provedor.' } })); return; }
    res.end(JSON.stringify({ choices: [{ message: { content: modo.texto }, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 8 } }));
  });
  await new Promise<void>(ok => mock.listen(0, '127.0.0.1', ok));
  const urlMock = `http://127.0.0.1:${(mock.address() as { port: number }).port}`;
  const criar = () => criarAplicacao(carregarConfig({ CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste' }), {
    httpIA: (entrada, opcoes) => fetch(`${urlMock}${new URL(String(entrada)).pathname}`, opcoes),
  });
  let app = criar();
  app.iniciarPersistencia();
  await new Promise<void>(ok => app.servidor.listen(0, '127.0.0.1', ok));
  let base = `http://127.0.0.1:${(app.servidor.address() as { port: number }).port}`;
  const reiniciar = async () => {
    await app.encerrar();
    app = criar(); app.iniciarPersistencia();
    await new Promise<void>(ok => app.servidor.listen(0, '127.0.0.1', ok));
    base = `http://127.0.0.1:${(app.servidor.address() as { port: number }).port}`;
  };
  t.after(async () => { await app.encerrar(); mock.closeAllConnections(); await new Promise<void>(ok => mock.close(() => ok())); });
  const api = async (caminho: string, corpo?: unknown, metodo?: string) => {
    const res = await fetch(base + caminho, { method: metodo ?? (corpo === undefined ? 'GET' : 'POST'),
      headers: { 'content-type': 'application/json' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    return { status: res.status, ...await res.json() as any };
  };
  const config = (extra = {}) => ({ provedor: 'compativel', modelo: 'fixture', baseUrl: urlMock,
    prompt: 'COMANDO-PERSONALIZADO sem inventar: {transcricao}', versaoPrompt: 'v1', contexto: 2048, maxSaida: 128,
    concorrencia: 1, timeoutSegundos: 1, ...extra });
  const fonte = async (id = 'v1', texto = 'Fonte de teste. Segunda frase da fonte.') => {
    if (!app.banco.db.prepare('SELECT 1 FROM videos WHERE id=?').get(id)) app.banco.db.prepare(`INSERT INTO videos
      (id,youtube_id,titulo,duracao_segundos,url,estado,criado_em,atualizado_em) VALUES(?,?,?,120,?,'pronto','2026','2026')`).run(id, id.padEnd(11, 'x'), `Vídeo ${id}`, `https://youtu.be/${id.padEnd(11, 'x')}`);
    if (texto) await new RepositorioTranscricoesSqlite(app.banco.db).salvar({ videoId: id, idioma: 'pt', origem: 'manual', estado: 'pronta', atualizadoEm: new Date().toISOString(), segmentos: [{ inicioMs: 0, fimMs: 4000, texto }] });
  };
  /** Estima e confirma. `estilo` ausente = cliente antigo (Personalizado). */
  const gerar = async (ids: string[] = ['v1'], opcoes: { estilo?: string; novaVersao?: boolean; chave?: string; assinatura?: string } = {}) => {
    const { estilo, novaVersao, chave = randomUUID(), assinatura } = opcoes;
    const entrada = { videoIds: ids, ...(estilo ? { estilo } : {}), ...(novaVersao ? { novaVersao: true } : {}) };
    const estimativa = await api('/api/resumos/estimar', entrada);
    const corpo = { ...entrada, confirmarCusto: true, chaveRequisicao: chave, assinaturaEstimativa: assinatura ?? estimativa.dados?.assinaturaEstimativa };
    const resposta = await api('/api/resumos/gerar', corpo);
    return { resposta, corpo, estimativa: estimativa.dados, statusEstimativa: estimativa.status };
  };
  const terminal = async (id: string) => {
    const fim = Date.now() + 15000;
    while (Date.now() < fim) {
      const r = await api(`/api/trabalhos/${id}`);
      if (['concluido', 'falhou', 'cancelado'].includes(r.dados.estado)) return r.dados;
      await esperar(30);
    }
    throw new Error('Trabalho não terminou no prazo do teste.');
  };
  const historico = async (id = 'v1') => (await api(`/api/resumos/${id}`)).dados;
  const grade = async (id = 'v1') => (await api(`/api/biblioteca/${id}/resumo`)).dados;
  const trabalhosResumo = () => Number(app.banco.db.prepare("SELECT COUNT(*) n FROM trabalhos WHERE tipo='gerar-resumo'").get()!.n);
  // `app` é um getter: `reiniciar` troca a aplicação, e `a.app` precisa ser a atual.
  return { get app() { return app; }, pasta, base, urlMock, api, config, fonte, gerar, terminal, historico, grade, trabalhosResumo, pedidos, modo, reiniciar };
}

/* ------------------------------------------------------------------ migração */

function baseLegada() {
  const pasta = mkdtempSync(join(tmp, 'migracao-7-'));
  const b = Banco.abrir({ arquivo: join(pasta, 'base.db') });
  b.migrar(MIGRACOES.filter(m => m.versao < 7));
  b.db.exec(`
    INSERT INTO videos(id,youtube_id,titulo,url,estado,criado_em,atualizado_em) VALUES
      ('v1','aaaaaaaaaaa','Mesmo título','https://youtu.be/aaaaaaaaaaa','pronto','2026','2026'),
      ('v2','bbbbbbbbbbb','Mesmo título','https://youtu.be/bbbbbbbbbbb','pronto','2026','2026'),
      ('v3','ccccccccccc','Sem resumo','https://youtu.be/ccccccccccc','pronto','2026','2026'),
      ('v4','ddddddddddd','Só falha','https://youtu.be/ddddddddddd','pronto','2026','2026');
    INSERT INTO resumos VALUES
      ('v1','local','modelo','v1','r1','Resumo antigo e longo do vídeo um.','pronto',NULL,'2026-01-01','2026-01-01'),
      ('v1','local','modelo','v2','r1','Resumo novo do vídeo um.','pronto',NULL,'2026-01-02','2026-01-02'),
      ('v2','local','modelo','v1','r1','Resumo antigo e longo do vídeo um.','pronto',NULL,'2026-01-03','2026-01-03'),
      ('v4','local','modelo','v1','r1',NULL,'erro','Falha anterior.','2026-01-04','2026-01-04');
  `);
  return { b, pasta };
}

test('migração 7: carga legada vira Personalizado, preserva a versão exibida e não cruza vídeos de mesmo título', async () => {
  const { b, pasta } = baseLegada();
  try {
    // O que a Biblioteca apresentava antes da migração, pela ordenação legada.
    const antes = b.db.prepare(`SELECT texto FROM resumos WHERE video_id='v1'
      ORDER BY CASE estado WHEN 'pronto' THEN 0 WHEN 'processando' THEN 1 ELSE 2 END,
               atualizado_em DESC, length(COALESCE(texto,'')) DESC LIMIT 1`).get() as { texto: string };
    assert.equal(antes.texto, 'Resumo novo do vídeo um.', 'antes da migração a grade mostra o pronto mais recente');
    const leitura = new RepositorioResumosLeituraSqlite(b.db);

    // Este teste é da migração 7: sobe só até ela, mesmo havendo versões depois.
    const ate7 = MIGRACOES.filter(m => m.versao <= 7);
    assert.equal(b.migrar(ate7), 1);
    assert.equal(b.versaoAtual(), 7);
    assert.equal(readdirSync(join(pasta, 'backups')).length, 1, 'backup da base anterior');
    assert.equal(b.migrar(ate7), 0, 'migração idempotente');

    const versoes = b.db.prepare('SELECT * FROM resumos_versoes ORDER BY video_id, criado_em').all() as any[];
    assert.equal(versoes.length, 4);
    assert.ok(versoes.every(v => v.estilo === 'custom'), 'sem inferir estilo pelo corpo');
    assert.equal(versoes.find(v => v.video_id === 'v2')!.texto, 'Resumo antigo e longo do vídeo um.');
    assert.equal(versoes.filter(v => v.video_id === 'v1').length, 2, 'vínculo pelo video_id da própria linha');
    assert.equal(versoes.find(v => v.video_id === 'v4')!.estado, 'erro');
    assert.equal(versoes.find(v => v.video_id === 'v4')!.erro, 'Falha anterior.');
    const nova = versoes.find(v => v.video_id === 'v1' && v.revisao_instrucoes === 'v2')!;
    assert.equal(nova.id, idVersaoLegada('v1', 'local', 'modelo', 'v2', 'r1'), 'identidade determinística');
    assert.equal(nova.criado_em, '2026-01-02');
    assert.equal(nova.atualizado_em, '2026-01-02');

    const depois = await leitura.porVideo('v1');
    assert.equal(depois?.texto, antes.texto, 'a versão que a Biblioteca apresentava continua apresentada');
    assert.equal(depois?.versaoId, idVersaoLegada('v1', 'local', 'modelo', 'v2', 'r1'));
    assert.equal(depois?.estilo, 'custom');
    assert.equal(depois?.fixada, false);
    assert.equal(await leitura.porVideo('v3'), null, 'sem versão pronta, a ausência é mantida');
    const falha = await leitura.porVideo('v4');
    assert.equal(falha?.texto, null);
    assert.equal(falha?.estado, 'erro');
    assert.equal(b.db.prepare('SELECT COUNT(*) n FROM resumos_selecoes').get()!.n, 0, 'migração não fixa versão');
  } finally { b.fechar(); }
});

test('migração 7: versão pronta é imutável no banco; estados anteriores seguem atualizáveis', () => {
  const { b } = baseLegada();
  try {
    b.migrar();
    const pronta = b.db.prepare("SELECT id FROM resumos_versoes WHERE estado='pronto' LIMIT 1").get() as { id: string };
    for (const sql of [
      'UPDATE resumos_versoes SET texto=? WHERE id=?',
      "UPDATE resumos_versoes SET estado='erro' WHERE id=?",
      "UPDATE resumos_versoes SET estilo='bullets' WHERE id=?",
      'UPDATE resumos_versoes SET modelo=? WHERE id=?',
    ]) {
      const stmt = b.db.prepare(sql);
      assert.throws(() => (sql.includes('?') && sql.indexOf('?') === sql.lastIndexOf('?') ? stmt.run(pronta.id) : stmt.run('alterado', pronta.id)), /imutável/);
    }
    const falhou = b.db.prepare("SELECT id FROM resumos_versoes WHERE estado='erro'").get() as { id: string };
    b.db.prepare("UPDATE resumos_versoes SET estado='pronto', texto='Agora pronto' WHERE id=?").run(falhou.id);
    assert.equal(b.db.prepare('SELECT texto FROM resumos_versoes WHERE id=?').get(falhou.id)!.texto, 'Agora pronto');
    // Texto idêntico não é alteração: o gatilho compara conteúdo, não a instrução.
    b.db.prepare("UPDATE resumos_versoes SET atualizado_em='2026-02-02' WHERE id=?").run(pronta.id);
    assert.equal(b.db.prepare('SELECT atualizado_em FROM resumos_versoes WHERE id=?').get(pronta.id)!.atualizado_em, '2026-02-02');
  } finally { b.fechar(); }
});

test('migração 7: reversão só é aceita sem versão nova e sem seleção; apagar vídeo cascateia', () => {
  const { b } = baseLegada();
  try {
    b.migrar();
    b.db.prepare('DELETE FROM videos WHERE id=?').run('v1');
    assert.equal(b.db.prepare("SELECT COUNT(*) n FROM resumos_versoes WHERE video_id='v1'").get()!.n, 0, 'versões seguem o vídeo');
    b.reverterPara(6);
    assert.equal(b.versaoAtual(), 6);
    assert.equal(b.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='resumos_versoes'").get(), undefined);
    assert.equal(b.db.prepare('SELECT COUNT(*) n FROM resumos').get()!.n, 2, 'resumos legados permanecem');
  } finally { b.fechar(); }

  for (const [preparar, motivo] of [
    [(b: Banco) => b.db.prepare(`INSERT INTO resumos_versoes VALUES('nova','v3','bullets','preset:bullets:1:x','r1','p','m','Texto de outra versão','pronto',NULL,NULL,'2026','2026')`).run(), 'versão nova'],
    [(b: Banco) => b.db.prepare(`INSERT INTO resumos_selecoes VALUES('v1',?,'2026')`).run(idVersaoLegada('v1', 'local', 'modelo', 'v1', 'r1')), 'seleção'],
  ] as const) {
    const { b } = baseLegada();
    try {
      b.migrar();
      preparar(b);
      assert.throws(() => b.reverterPara(6), /versões ou seleções/, motivo);
      assert.equal(b.versaoAtual(), 7, 'recusa não deixa o banco pela metade');
    } finally { b.fechar(); }
  }
});

/* ------------------------------------------------------------------- estilos */

test('catálogo: nove estilos, Parágrafo único, Personalizado sem instrução própria', async t => {
  const a = await ambiente(t);
  const { estilos } = (await a.api('/api/resumos/estilos')).dados;
  assert.deepEqual(estilos.map((e: any) => e.id), ESPERADOS);
  assert.equal(estilos.filter((e: any) => e.id === 'paragraph').length, 1, 'Parágrafo e texto corrido são o mesmo estilo');
  assert.match(estilos.find((e: any) => e.id === 'paragraph').instrucoes, /texto corrido/);
  const custom = estilos.find((e: any) => e.id === 'custom');
  assert.equal(custom.instrucoes, null);
  assert.equal(custom.padrao, true);
  for (const e of estilos.filter((x: any) => x.id !== 'custom')) {
    assert.ok(e.revisao, 'revisão identificável');
    assert.match(e.instrucoes, /Não invente fatos/);
    assert.match(e.instrucoes, /\{transcricao\}/);
    assert.ok(!e.instrucoes.includes('COMANDO-PERSONALIZADO'), 'preset não carrega o comando do Personalizado');
  }
  assert.match(estilos.find((e: any) => e.id === 'action').instrucoes, /Só explicite compromissos/);
});

test('estimativa: estilo entra na assinatura; ausência equivale a Personalizado; estilo inválido é recusado', async t => {
  const a = await ambiente(t);
  await a.fonte();
  await a.api('/api/resumos/configuracao', a.config());
  const antiga = await a.api('/api/resumos/estimar', { videoIds: ['v1'] });
  assert.equal(antiga.dados.estilo, 'custom');
  assert.equal(antiga.dados.rotuloEstilo, 'Personalizado');
  const explicita = await a.api('/api/resumos/estimar', { videoIds: ['v1'], estilo: 'custom' });
  assert.equal(explicita.dados.assinaturaEstimativa, antiga.dados.assinaturaEstimativa, 'cliente antigo e Personalizado explícito são o mesmo pedido');
  const bullets = await a.api('/api/resumos/estimar', { videoIds: ['v1'], estilo: 'bullets' });
  assert.equal(bullets.dados.estilo, 'bullets');
  assert.match(bullets.dados.revisaoInstrucoes, /^preset:bullets:1:[0-9a-f]{16}$/);
  const outra = await a.api('/api/resumos/estimar', { videoIds: ['v1'], estilo: 'bullets', novaVersao: true });
  assert.equal(outra.dados.novaVersao, true);
  assert.equal(outra.dados.itens[0].existente, false);
  assert.equal(new Set([antiga.dados.assinaturaEstimativa, bullets.dados.assinaturaEstimativa, outra.dados.assinaturaEstimativa]).size, 3);
  assert.equal((await a.api('/api/resumos/estimar', { videoIds: ['v1'], estilo: 'resumo-inexistente' })).status, 422);
  assert.equal((await a.api('/api/resumos/estimar', { videoIds: ['v1'], novaVersao: 'sim' })).status, 422);
  assert.equal(a.trabalhosResumo(), 0, 'estimar não enfileira');
  assert.equal(a.pedidos.length, 0, 'estimar não chama o provedor');
});

test('geração por estilo: o snapshot usa as instruções do estilo confirmado e a versão registra estilo e revisão', async t => {
  const a = await ambiente(t);
  await a.fonte();
  await a.api('/api/resumos/configuracao', a.config());
  a.modo.texto = 'TEXTO-BULLETS';
  const g = await a.gerar(['v1'], { estilo: 'bullets' });
  assert.equal(g.resposta.status, 202);
  const fim = await a.terminal(g.resposta.dados.trabalhos[0].id);
  assert.equal(fim.estado, 'concluido');
  assert.equal(fim.resultado.estilo, 'bullets');

  const enviado = a.pedidos.at(-1)!.corpo.messages[0].content as string;
  assert.match(enviado, /lista hierárquica/);
  assert.match(enviado, /Fonte de teste/);
  assert.ok(!enviado.includes('COMANDO-PERSONALIZADO'), 'preset não recebe o comando do Personalizado');

  const h = await a.historico();
  assert.equal(h.versoes.length, 1);
  const v = h.versoes[0];
  assert.equal(v.estilo, 'bullets');
  assert.equal(v.rotuloEstilo, 'Tópicos');
  assert.equal(v.estado, 'pronto');
  assert.equal(v.texto, 'TEXTO-BULLETS');
  assert.equal(v.revisaoInstrucoes, g.estimativa.revisaoInstrucoes);
  assert.equal(v.desatualizado, false);
  assert.equal(v.selecionada, false);
  assert.equal(h.itens.length, 1, 'projeção legada preservada');
  assert.equal(h.itens[0].versaoPrompt, v.revisaoInstrucoes);

  const execucao = a.app.banco.db.prepare('SELECT snapshot FROM resumos_execucoes WHERE trabalho_id=?').get(fim.id) as { snapshot: string };
  const snapshot = JSON.parse(execucao.snapshot);
  assert.equal(snapshot.estilo, 'bullets');
  assert.equal(snapshot.versaoId, v.id);
  assert.match(snapshot.instrucoes, /lista hierárquica/);

  const g2 = await a.gerar(['v1'], { estilo: 'bullets' });
  assert.deepEqual(g2.resposta.dados.reutilizados, ['v1']);
  assert.equal(a.pedidos.length, 1, 'pedido equivalente não chama o provedor de novo');
});

test('dois estilos no mesmo vídeo: cada aba tem a sua versão; fixar uma versão não é substituído por outra geração', async t => {
  const a = await ambiente(t);
  await a.fonte(); await a.fonte('v2');
  await a.api('/api/resumos/configuracao', a.config());

  a.modo.texto = 'TEXTO-CUSTOM';
  const custom = await a.gerar(['v1']);
  assert.equal((await a.terminal(custom.resposta.dados.trabalhos[0].id)).estado, 'concluido');
  await esperar(5);
  a.modo.texto = 'TEXTO-ELI5';
  const eli5 = await a.gerar(['v1'], { estilo: 'eli5' });
  assert.equal((await a.terminal(eli5.resposta.dados.trabalhos[0].id)).estado, 'concluido');

  let h = await a.historico();
  assert.deepEqual(h.versoes.map((v: any) => v.estilo).sort(), ['custom', 'eli5']);
  const versaoCustom = h.versoes.find((v: any) => v.estilo === 'custom');
  assert.equal(versaoCustom.texto, 'TEXTO-CUSTOM');
  let g = await a.grade();
  assert.equal(g.texto, 'TEXTO-ELI5', 'sem fixação, a grade mostra o pronto mais recente');
  assert.equal(g.estilo, 'eli5');
  assert.equal(g.fixada, false);

  // Vínculos inválidos são recusados antes de aceitar a seleção.
  const v2 = await a.gerar(['v2'], { estilo: 'study' });
  const idV2 = (await a.terminal(v2.resposta.dados.trabalhos[0].id)).resultado.versaoId as string;
  assert.equal((await a.api('/api/resumos/v1/selecao', { versaoId: idV2 })).status, 422, 'versão de outro vídeo');
  assert.equal((await a.api('/api/resumos/v1/selecao', { versaoId: 'nao-existe' })).status, 404);
  assert.equal((await a.api('/api/resumos/v1/selecao', { versaoId: 'id com espaço' })).status, 422);
  assert.equal((await a.api('/api/resumos/nao-existe/selecao', { versaoId: versaoCustom.id })).status, 404);

  const fixa = await a.api('/api/resumos/v1/selecao', { versaoId: versaoCustom.id });
  assert.equal(fixa.status, 200);
  g = await a.grade();
  assert.equal(g.texto, 'TEXTO-CUSTOM');
  assert.equal(g.estilo, 'custom');
  assert.equal(g.fixada, true);
  assert.equal(g.versaoId, versaoCustom.id);

  await esperar(5);
  a.modo.texto = 'TEXTO-EXECUTIVO';
  const executivo = await a.gerar(['v1'], { estilo: 'executive' });
  assert.equal((await a.terminal(executivo.resposta.dados.trabalhos[0].id)).estado, 'concluido');
  g = await a.grade();
  assert.equal(g.texto, 'TEXTO-CUSTOM', 'geração em outra aba não substitui a versão fixada');
  h = await a.historico();
  assert.equal(h.versoes.length, 3);
  assert.deepEqual(h.versoes.filter((v: any) => v.selecionada).map((v: any) => v.id), [versaoCustom.id]);
  assert.equal(h.selecionada, versaoCustom.id);

  // A prévia em lote resolve a mesma versão que a leitura por vídeo.
  const leitura = new RepositorioResumosLeituraSqlite(a.app.banco.db);
  assert.equal((await leitura.previaPorVideo(['v1', 'v2'])).get('v1'), 'TEXTO-CUSTOM', 'prévia segue a versão fixada');
  assert.equal((await leitura.previaPorVideo(['v1', 'v2'])).get('v2'), (await leitura.porVideo('v2'))!.texto);

  await a.reiniciar();
  assert.equal((await a.grade()).texto, 'TEXTO-CUSTOM', 'a seleção persiste após reabrir');
  assert.equal((await a.api('/api/resumos/v1/selecao', undefined, 'DELETE')).status, 200);
  assert.equal((await a.grade()).texto, 'TEXTO-EXECUTIVO', 'sem fixação volta o pronto mais recente');
  // `reiniciar` fechou o banco anterior: a leitura usa o novo.
  assert.equal((await new RepositorioResumosLeituraSqlite(a.app.banco.db).previaPorVideo(['v1'])).get('v1'), 'TEXTO-EXECUTIVO');
});

test('duas versões do mesmo estilo: histórico preserva ambas; falha não apaga a anterior; repetir retoma o mesmo trabalho', async t => {
  const a = await ambiente(t);
  await a.fonte();
  await a.api('/api/resumos/configuracao', a.config());
  a.modo.texto = 'VERSAO-1';
  const primeira = await a.gerar();
  const t1 = await a.terminal(primeira.resposta.dados.trabalhos[0].id);
  assert.equal(t1.estado, 'concluido');

  // Ação explícita de gerar outra versão: exige estimativa própria.
  const semEstimativa = await a.gerar(['v1'], { novaVersao: true, assinatura: primeira.estimativa.assinaturaEstimativa });
  assert.equal(semEstimativa.resposta.status, 409);
  assert.equal(a.trabalhosResumo(), 1);

  a.modo.texto = 'VERSAO-2';
  const chave = randomUUID();
  const segunda = await a.gerar(['v1'], { novaVersao: true, chave });
  assert.equal(segunda.estimativa.itens[0].existente, false);
  const t2 = await a.terminal(segunda.resposta.dados.trabalhos[0].id);
  assert.equal(t2.estado, 'concluido');
  assert.notEqual(t2.resultado.versaoId, t1.resultado.versaoId, 'identidade nova');
  assert.equal(a.pedidos.length, 2);

  // A mesma chave de requisição não cria dois trabalhos.
  const repetida = await a.api('/api/resumos/gerar', segunda.corpo);
  assert.equal(repetida.status, 202);
  assert.equal(repetida.dados.trabalhos[0].id, t2.id);
  assert.equal(a.trabalhosResumo(), 2);
  assert.equal(a.pedidos.length, 2);

  let h = await a.historico();
  assert.deepEqual(h.versoes.map((v: any) => v.texto).sort(), ['VERSAO-1', 'VERSAO-2']);
  assert.ok(h.versoes.every((v: any) => v.estilo === 'custom'));
  assert.equal(h.itens.length, 1, 'a projeção legada guarda uma entrada por chave');
  assert.equal((await a.grade()).texto, 'VERSAO-2');

  // Falha na terceira versão: as anteriores continuam prontas e com texto.
  a.modo.status = 401;
  const terceira = await a.gerar(['v1'], { novaVersao: true });
  const t3 = await a.terminal(terceira.resposta.dados.trabalhos[0].id);
  assert.equal(t3.estado, 'falhou');
  assert.equal(t3.erroCodigo, 'auth_invalido');
  h = await a.historico();
  assert.equal(h.versoes.length, 3);
  const falhou = h.versoes.find((v: any) => v.estado === 'erro');
  assert.equal(falhou.estado, 'erro');
  assert.equal(falhou.texto, null);
  assert.match(falhou.erro, /autenticação/);
  assert.deepEqual(h.versoes.filter((v: any) => v.estado === 'pronto').map((v: any) => v.texto).sort(), ['VERSAO-1', 'VERSAO-2']);
  assert.equal((await a.api('/api/biblioteca/v1')).dados.temResumo, true);
  assert.equal((await a.grade()).texto, 'VERSAO-2');
  assert.equal((await a.api('/api/resumos/v1/selecao', { versaoId: falhou.id })).status, 409, 'versão com erro não pode ser fixada');

  // Repetir retoma aquele trabalho e a mesma versão, sem descartar as prontas.
  a.modo.status = 200; a.modo.texto = 'VERSAO-3';
  await a.api(`/api/trabalhos/${t3.id}/repetir`, { chaveRequisicao: randomUUID() });
  const repetido = await a.terminal(t3.id);
  assert.equal(repetido.estado, 'concluido');
  assert.equal(repetido.resultado.versaoId, falhou.id);
  h = await a.historico();
  assert.equal(h.versoes.length, 3);
  assert.equal(h.versoes.find((v: any) => v.id === falhou.id).texto, 'VERSAO-3');
});

test('ler histórico, listar estilos e fixar versão não enfileiram nem chamam o provedor', async t => {
  const a = await ambiente(t);
  await a.fonte();
  await a.api('/api/resumos/configuracao', a.config());
  const g = await a.gerar();
  const fim = await a.terminal(g.resposta.dados.trabalhos[0].id);
  const chamadas = a.pedidos.length, trabalhos = a.trabalhosResumo();
  const versaoId = fim.resultado.versaoId as string;

  await a.historico();
  await a.api('/api/resumos/estilos');
  await a.grade();
  assert.equal((await a.api('/api/resumos/v1/selecao', { versaoId })).status, 200);
  await a.grade();
  await a.api('/api/resumos/v1/selecao', undefined, 'DELETE');
  assert.equal(a.pedidos.length, chamadas);
  assert.equal(a.trabalhosResumo(), trabalhos);

  // Remover o trabalho do histórico não apaga a versão: só desliga o vínculo.
  assert.equal((await a.api(`/api/trabalhos/${fim.id}`, undefined, 'DELETE')).status, 200);
  const h = await a.historico();
  assert.equal(h.versoes.length, 1);
  assert.equal(h.versoes[0].id, versaoId);
  assert.equal(h.versoes[0].texto, fim.resultado.uso ? 'Resumo controlado.' : '');
});

test('trabalho antigo sem estilo, retomado depois da migração, cria versão de Personalizado', async t => {
  const a = await ambiente(t);
  await a.fonte();
  const config = (await a.api('/api/resumos/configuracao', a.config())).dados.configuracao;
  const transcricao = await new RepositorioTranscricoesSqlite(a.app.banco.db).porVideo('v1');
  const id = randomUUID(), agora = new Date().toISOString();
  const snapshotAntigo = { config, video: { id: 'v1', titulo: 'Vídeo v1', canalNome: null, duracaoSegundos: 120 },
    transcricao, revisao: 'revisao-antiga', versao: 'v-antiga:0000000000000000', assinatura: 'assinatura-antiga', limiteChamadas: 1 };
  a.app.banco.db.prepare(`INSERT INTO trabalhos(id,tipo,estado,escopo,youtube_id,fase,criado_em,atualizado_em)
    VALUES(?,'gerar-resumo','na-fila',?,?, 'aguardando', ?, ?)`).run(id, JSON.stringify({ videoId: 'v1', titulo: 'Resumo: Vídeo v1', assinatura: 'assinatura-antiga' }), 'v1xxxxxxxxx', agora, agora);
  a.app.banco.db.prepare('INSERT INTO resumos_execucoes VALUES(?,?,?,NULL,?)').run(id, 'v1', JSON.stringify(snapshotAntigo), agora);

  a.modo.texto = 'RETOMADO';
  const fim = await a.terminal(id);
  assert.equal(fim.estado, 'concluido');
  const h = await a.historico();
  assert.equal(h.versoes.length, 1);
  assert.equal(h.versoes[0].estilo, 'custom');
  assert.equal(h.versoes[0].texto, 'RETOMADO');
  assert.equal(h.versoes[0].id, fim.resultado.versaoId);
  assert.equal((await a.grade()).versaoId, fim.resultado.versaoId);
});
