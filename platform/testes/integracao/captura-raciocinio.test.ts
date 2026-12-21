/**
 * Captura opcional do texto de raciocínio (SPEC 2026-12-21, captura).
 *
 * Provedor HTTP controlado; dados descartáveis em `testes/.tmp`. A captura é a
 * única exceção à regra de privacidade do registro: grava só o texto de
 * `message.reasoning_content` (ou `message.reasoning`) em arquivo separado,
 * e só com `CONTEXTFLOW_SALVAR_RACIOCINIO=1`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { RepositorioTranscricoesSqlite } from '../../src/motor/src/persistencia/repositorio-transcricoes.ts';
import { arquivoRegistroChamadas, pastaRegistroChamadas } from '../../src/motor/src/modulos/resumos/registro.ts';
import { MARCA_REDIGIDO, carimbo, criarCapturaRaciocinio, textoRaciocinio } from '../../src/motor/src/modulos/resumos/captura-raciocinio.ts';

const tmp = fileURLToPath(new URL('../.tmp/', import.meta.url));
mkdirSync(tmp, { recursive: true });
const esperar = (ms: number) => new Promise(ok => setTimeout(ok, ms));

const SEGREDO = 'CHAVE-FICTICIA-DE-TESTE';
const FONTE = 'TRANSCRICAO-PRIVADA-DO-USUARIO. Segunda frase da fonte.';
// Espaços no começo e no fim, quebras de linha, aspas, tabulação e acento: o arquivo tem de sair idêntico.
const RACIOCINIO = '  Linha 1 do raciocínio: ação.\n\n<think>\nLinha 2 com "aspas" e tab\t.\n</think>\n';
const RACIOCINIO_2 = 'Segundo raciocínio, em message.reasoning.\n';
const USO = { prompt_tokens: 31, completion_tokens: 7 };
const resposta = (mensagem: Record<string, unknown>) => ({ status: 200, json: { id: 'chatcmpl-lab', model: 'meu-pool',
  choices: [{ index: 0, message: { role: 'assistant', ...mensagem }, finish_reason: 'stop' }], usage: USO } });
const SO_RACIOCINIO = resposta({ content: null, reasoning_content: RACIOCINIO, provider_specific_fields: { reasoning_content: RACIOCINIO } });
const SO_REASONING = resposta({ content: '', reasoning: RACIOCINIO_2 });
const COM_TEXTO = resposta({ content: 'RESUMO-FINAL-CONTROLADO' });
const TEXTO_E_RACIOCINIO = resposta({ content: 'RESUMO-FINAL-CONTROLADO', reasoning_content: RACIOCINIO });
const VAZIA = resposta({ content: null });

interface Resposta { status: number; json: unknown }

async function ambiente(t: { after: (fn: () => Promise<void>) => void }, op: { salvar?: string; responder: () => Resposta }) {
  const pasta = mkdtempSync(join(tmp, 'captura-'));
  const pedidos: Array<{ caminho: string; corpo: any }> = [];
  const mock = createServer(async (req, res) => {
    const partes: Buffer[] = [];
    for await (const p of req) partes.push(Buffer.from(p));
    if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"meu-pool"}]}'); return; }
    pedidos.push({ caminho: req.url ?? '', corpo: JSON.parse(Buffer.concat(partes).toString()) });
    const r = op.responder();
    res.writeHead(r.status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(r.json));
  });
  await new Promise<void>(ok => mock.listen(0, '127.0.0.1', ok));
  const urlMock = `http://127.0.0.1:${(mock.address() as { port: number }).port}`;
  const app = criarAplicacao(carregarConfig({ CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste',
    CONTEXTFLOW_SALVAR_RACIOCINIO: op.salvar }), {
    httpIA: (entrada, opcoes) => fetch(`${urlMock}${new URL(String(entrada)).pathname}`, opcoes),
  });
  app.iniciarPersistencia();
  await new Promise<void>(ok => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${(app.servidor.address() as { port: number }).port}`;
  t.after(async () => { await app.encerrar(); mock.closeAllConnections(); await new Promise<void>(ok => mock.close(() => ok())); });
  const api = async (caminho: string, corpo?: unknown) => {
    const res = await fetch(base + caminho, { method: corpo === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    return { status: res.status, ...await res.json() as any };
  };
  const config = { provedor: 'compativel', modelo: 'meu-pool', baseUrl: urlMock, prompt: 'Resuma sem inventar: {transcricao}', versaoPrompt: 'v1',
    contexto: 2048, maxSaida: 128, concorrencia: 1, timeoutSegundos: 2, apiKey: SEGREDO };
  const fonte = async (id: string, texto: string) => {
    app.banco.db.prepare(`INSERT INTO videos (id,youtube_id,titulo,duracao_segundos,url,estado,criado_em,atualizado_em)
      VALUES(?,?,?,120,?,'pronto','2026','2026')`).run(id, id.padEnd(11, 'x'), `Vídeo ${id}`, `https://youtu.be/${id.padEnd(11, 'x')}`);
    await new RepositorioTranscricoesSqlite(app.banco.db).salvar({ videoId: id, idioma: 'pt', origem: 'manual', estado: 'pronta',
      atualizadoEm: new Date().toISOString(), segmentos: [{ inicioMs: 0, fimMs: 4000, texto }] });
  };
  const gerar = async (id = 'v1') => {
    const entrada = { videoIds: [id] };
    const estimativa = await api('/api/resumos/estimar', entrada);
    assert.equal(estimativa.status, 200);
    const respostaGerar = await api('/api/resumos/gerar', { ...entrada, confirmarCusto: true, chaveRequisicao: randomUUID(),
      assinaturaEstimativa: estimativa.dados.assinaturaEstimativa });
    return respostaGerar.dados.trabalhos[0].id as string;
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
  const pastaLogs = pastaRegistroChamadas(pasta);
  const capturas = () => existsSync(pastaLogs) ? readdirSync(pastaLogs).filter(n => /^raciocinio-.*\.txt$/.test(n)).sort() : [];
  const ler = (nome: string) => readFileSync(join(pastaLogs, nome), 'utf8');
  const jsonl = () => { const arquivo = arquivoRegistroChamadas(pasta); return existsSync(arquivo) ? readFileSync(arquivo, 'utf8') : ''; };
  return { app, pasta, api, config, fonte, gerar, terminal, pedidos, pastaLogs, capturas, ler, jsonl };
}

test('1. opção desligada: nenhum .txt é criado', async t => {
  for (const salvar of [undefined, '0']) {
    const a = await ambiente(t, { salvar, responder: () => SO_RACIOCINIO });
    await a.fonte('v1', FONTE);
    await a.api('/api/resumos/configuracao', a.config);
    const fim = await a.terminal(await a.gerar());
    assert.equal(fim.erroCodigo, 'resumo_so_raciocinio');
    assert.deepEqual(a.capturas(), [], `sem .txt com CONTEXTFLOW_SALVAR_RACIOCINIO=${salvar}`);
  }
});

test('2. ligada, resposta só com raciocínio: um .txt com o texto exato; erro resumo_so_raciocinio; nada salvo', async t => {
  const a = await ambiente(t, { salvar: '1', responder: () => SO_RACIOCINIO });
  await a.fonte('v1', FONTE);
  await a.api('/api/resumos/configuracao', a.config);
  const fim = await a.terminal(await a.gerar());
  assert.equal(fim.estado, 'falhou');
  assert.equal(fim.erroCodigo, 'resumo_so_raciocinio');
  assert.match(fim.erro, /apenas raciocínio/);
  assert.equal(a.pedidos.length, 1, 'uma única chamada: o provedor já respondeu');
  const arquivos = a.capturas();
  assert.equal(arquivos.length, 1);
  assert.match(arquivos[0]!, /^raciocinio-\d{8}-\d{6}-[0-9a-f]{8}\.txt$/);
  assert.equal(a.ler(arquivos[0]!), RACIOCINIO, 'texto exato, sem alterações');
  // Nada salvo: sem resumo na Biblioteca e versão em erro sem texto.
  assert.equal((await a.api('/api/biblioteca/v1')).dados.temResumo, false);
  const historico = await a.api('/api/resumos/v1');
  assert.equal(historico.dados.versoes[0].estado, 'erro');
  assert.equal(historico.dados.versoes[0].texto, null);
  // O resumos.jsonl continua sem conteúdo.
  const jsonl = a.jsonl();
  assert.ok(jsonl.length > 0);
  assert.ok(!jsonl.includes('Linha 1 do raciocínio'));
  assert.ok(!jsonl.includes('TRANSCRICAO-PRIVADA'));
  assert.ok(!jsonl.includes(SEGREDO));
});

test('3. ligada, resposta com texto final ou totalmente vazia: nenhum .txt', async t => {
  for (const [caso, esperado] of [['texto', 'concluido'], ['texto e raciocínio', 'concluido'], ['vazia', 'resumo_vazio']] as const) {
    const a = await ambiente(t, { salvar: '1', responder: () => caso === 'texto' ? COM_TEXTO : caso === 'texto e raciocínio' ? TEXTO_E_RACIOCINIO : VAZIA });
    await a.fonte('v1', FONTE);
    await a.api('/api/resumos/configuracao', a.config);
    const fim = await a.terminal(await a.gerar());
    if (esperado === 'concluido') assert.equal(fim.estado, 'concluido', caso);
    else assert.equal(fim.erroCodigo, esperado, caso);
    assert.deepEqual(a.capturas(), [], `sem .txt em resposta com ${caso}`);
  }
});

test('4. chave presente no texto: redigida', async t => {
  const texto = `Início ${SEGREDO} meio ${SEGREDO} fim.`;
  const a = await ambiente(t, { salvar: '1', responder: () => resposta({ content: null, reasoning_content: texto }) });
  await a.fonte('v1', FONTE);
  await a.api('/api/resumos/configuracao', a.config);
  const fim = await a.terminal(await a.gerar());
  assert.equal(fim.erroCodigo, 'resumo_so_raciocinio');
  const [nome] = a.capturas();
  const conteudo = a.ler(nome!);
  assert.equal(conteudo, `Início ${MARCA_REDIGIDO} meio ${MARCA_REDIGIDO} fim.`);
  assert.ok(!conteudo.includes(SEGREDO));
});

test('5. falha de escrita: a geração termina com o mesmo erro de antes', async t => {
  const a = await ambiente(t, { salvar: '1', responder: () => SO_RACIOCINIO });
  await a.fonte('v1', FONTE);
  await a.api('/api/resumos/configuracao', a.config);
  // `logs` vira um arquivo: a pasta da captura não pode ser criada.
  writeFileSync(a.pastaLogs, 'bloqueio');
  const fim = await a.terminal(await a.gerar());
  assert.equal(fim.estado, 'falhou');
  assert.equal(fim.erroCodigo, 'resumo_so_raciocinio');
  assert.match(fim.erro, /apenas raciocínio/);
  assert.equal(fim.resultado.diagnostico[0].resultado, 'so_raciocinio');
  assert.equal(a.pedidos.length, 1);
});

test('6. um arquivo por chamada; sem reasoning_content, usa message.reasoning', async t => {
  let modo: 'content' | 'reasoning' = 'content';
  const a = await ambiente(t, { salvar: '1', responder: () => modo === 'content' ? SO_RACIOCINIO : SO_REASONING });
  await a.fonte('v1', FONTE);
  await a.fonte('v2', FONTE);
  await a.api('/api/resumos/configuracao', a.config);
  assert.equal((await a.terminal(await a.gerar('v1'))).erroCodigo, 'resumo_so_raciocinio');
  modo = 'reasoning';
  assert.equal((await a.terminal(await a.gerar('v2'))).erroCodigo, 'resumo_so_raciocinio');
  const arquivos = a.capturas();
  assert.equal(arquivos.length, 2, 'um arquivo por chamada');
  assert.equal(new Set(arquivos).size, 2);
  assert.deepEqual(arquivos.map(n => a.ler(n)).sort(), [RACIOCINIO, RACIOCINIO_2].sort());
  assert.equal(a.pedidos.length, 2);
});

test('7. ao iniciar com a opção ligada: aviso no console com a pasta', async t => {
  const pasta = mkdtempSync(join(tmp, 'captura-aviso-'));
  const criar = (salvar?: string) => {
    const linhas: string[] = [];
    const saida = process.stdout.write, erro = process.stderr.write;
    (process.stdout as unknown as { write: unknown }).write = (p: unknown) => { linhas.push(String(p)); return true; };
    (process.stderr as unknown as { write: unknown }).write = (p: unknown) => { linhas.push(String(p)); return true; };
    let app;
    try {
      app = criarAplicacao(carregarConfig({ CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'desenvolvimento',
        CONTEXTFLOW_SALVAR_RACIOCINIO: salvar }));
      app.iniciarPersistencia();
    } finally {
      (process.stdout as unknown as { write: unknown }).write = saida;
      (process.stderr as unknown as { write: unknown }).write = erro;
    }
    return { app, linhas };
  };
  const ligada = criar('1');
  t.after(() => ligada.app.encerrar());
  const aviso = ligada.linhas.map(l => { try { return JSON.parse(l); } catch { return null; } })
    .find(l => l?.nivel === 'aviso' && /Captura de raciocínio ligada/.test(l.mensagem));
  assert.ok(aviso, 'aviso de captura no console');
  assert.match(aviso.mensagem, /salvo em disco/);
  assert.equal(aviso.contexto.pasta, pastaRegistroChamadas(pasta));
  const desligada = criar();
  t.after(() => desligada.app.encerrar());
  assert.equal(desligada.linhas.some(l => /Captura de raciocínio ligada/.test(l)), false, 'sem aviso com a opção desligada');
});

test('8. variável: só o valor exato 1 liga; extração do texto e nome do arquivo', () => {
  assert.equal(carregarConfig({}).salvarRaciocinio, false);
  assert.equal(carregarConfig({ CONTEXTFLOW_SALVAR_RACIOCINIO: '1' }).salvarRaciocinio, true);
  for (const valor of ['0', 'true', 'sim', ' 1', '1 ', '01', 'yes', '', '1\n']) {
    assert.equal(carregarConfig({ CONTEXTFLOW_SALVAR_RACIOCINIO: valor }).salvarRaciocinio, false, `valor ${JSON.stringify(valor)}`);
  }
  assert.equal(textoRaciocinio({ choices: [{ message: { content: null, reasoning_content: 'A' } }] }), 'A');
  assert.equal(textoRaciocinio({ choices: [{ message: { reasoning: 'B' } }] }), 'B');
  assert.equal(textoRaciocinio({ choices: [{ message: { reasoning_content: '', reasoning: 'C' } }] }), 'C');
  assert.equal(textoRaciocinio({ choices: [{ message: { content: 'texto' } }] }), null);
  assert.equal(textoRaciocinio({ choices: [{ message: { reasoning_content: { objeto: 1 } } }] }), null);
  assert.equal(textoRaciocinio({ choices: [] }), null);
  assert.equal(textoRaciocinio({ message: { thinking: 'D' } }), null, 'forma do Ollama: fora do escopo');
  assert.equal(textoRaciocinio(null), null);

  assert.equal(carimbo(new Date('2026-12-21T18:42:07Z')), '20261221-184207');
  const pasta = mkdtempSync(join(tmp, 'captura-unidade-'));
  const falhas: string[] = [];
  const captura = criarCapturaRaciocinio({ pastaDados: pasta, aoFalhar: motivo => falhas.push(motivo) });
  const arquivo = captura.salvar('texto', null);
  assert.ok(arquivo, 'arquivo gravado');
  assert.match(arquivo.split(/[\\/]/).pop()!, /^raciocinio-\d{8}-\d{6}-[0-9a-f]{8}\.txt$/);
  assert.equal(readFileSync(arquivo, 'utf8'), 'texto');
  // Chave curta não é segredo: o texto fica intacto.
  const curto = captura.salvar('abc', 'ab');
  assert.equal(readFileSync(curto!, 'utf8'), 'abc');
  assert.deepEqual(falhas, []);
});
