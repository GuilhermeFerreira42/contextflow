/**
 * Registro das chamadas ao provedor de resumos (SPEC 2026-12-21, diagnóstico).
 *
 * Provedor HTTP controlado que devolve as formas observadas em 21/12/2026:
 * 200 sem texto final, 200 só com raciocínio e 200 com texto. Nenhum serviço,
 * modelo ou chave real; dados descartáveis em `testes/.tmp`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { RepositorioTranscricoesSqlite } from '../../src/motor/src/persistencia/repositorio-transcricoes.ts';
import { ClienteProvedor } from '../../src/motor/src/modulos/resumos/provedores.ts';
import { validarConfig } from '../../src/motor/src/modulos/resumos/configuracao.ts';
import { descreverFormato, descreverFormatoCompleto } from '../../src/motor/src/modulos/resumos/diagnostico.ts';
import { arquivoRegistroChamadas, criarRegistroChamadas } from '../../src/motor/src/modulos/resumos/registro.ts';
import type { Registrador } from '../../src/motor/src/nucleo/registro.ts';

const tmp = fileURLToPath(new URL('../.tmp/', import.meta.url));
mkdirSync(tmp, { recursive: true });
const esperar = (ms: number) => new Promise(ok => setTimeout(ok, ms));

const SEGREDO = 'CHAVE-FICTICIA-DE-TESTE';
const INSTRUCOES = 'INSTRUCOES-PRIVADAS: {transcricao}';
const FONTE = 'TRANSCRICAO-PRIVADA-DO-USUARIO. Segunda frase da fonte.';
const RESUMO = 'RESUMO-FINAL-CONTROLADO';
const RACIOCINIO = 'RACIOCINIO-PRIVADO-DO-PROVEDOR';
const TEXTO_OCULTO = 'TEXTO-EM-CAMPO-DESCONHECIDO';
const LITELLM = { 'x-litellm-version': '1.114.2', 'x-litellm-call-id': 'call-lab-1', 'x-litellm-model-id': 'id-1', 'x-litellm-model-group': 'pool-ok' };
const COM_TEXTO = { status: 200, json: { choices: [{ message: { content: RESUMO }, finish_reason: 'stop' }], usage: { prompt_tokens: 31, completion_tokens: 7 } }, cabecalhos: LITELLM };

interface Resposta { status: number; json?: unknown; cabecalhos?: Record<string, string> }

async function ambiente(t: { after: (fn: () => Promise<void>) => void }, op: { modo?: 'padrao' | 'verboso'; responder: () => Resposta }) {
  const pasta = mkdtempSync(join(tmp, 'registro-'));
  const pedidos: Array<{ caminho: string; corpo: any }> = [];
  const mock = createServer(async (req, res) => {
    const partes: Buffer[] = [];
    for await (const p of req) partes.push(Buffer.from(p));
    const corpo = partes.length ? JSON.parse(Buffer.concat(partes).toString()) : null;
    if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"pool-ok"}]}'); return; }
    pedidos.push({ caminho: req.url ?? '', corpo });
    const r = op.responder();
    res.writeHead(r.status, { 'content-type': 'application/json', ...(r.cabecalhos ?? {}) });
    res.end(JSON.stringify(r.json ?? {}));
  });
  await new Promise<void>(ok => mock.listen(0, '127.0.0.1', ok));
  const urlMock = `http://127.0.0.1:${(mock.address() as { port: number }).port}`;
  const app = criarAplicacao(carregarConfig({ CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste',
    CONTEXTFLOW_LOG_RESUMOS: op.modo ?? 'verboso' }), {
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
  const config = { provedor: 'compativel', modelo: 'pool-ok', baseUrl: urlMock, prompt: INSTRUCOES, versaoPrompt: 'v1', contexto: 2048,
    maxSaida: 128, concorrencia: 1, timeoutSegundos: 2, apiKey: SEGREDO };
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
    const resposta = await api('/api/resumos/gerar', { ...entrada, confirmarCusto: true, chaveRequisicao: randomUUID(),
      assinaturaEstimativa: estimativa.dados.assinaturaEstimativa });
    return resposta.dados.trabalhos[0].id as string;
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
  const arquivo = arquivoRegistroChamadas(pasta);
  const linhas = () => existsSync(arquivo) ? readFileSync(arquivo, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
  return { app, pasta, base, urlMock, api, config, fonte, gerar, terminal, pedidos, arquivo, linhas };
}

test('1. 200 sem texto em campo desconhecido: resumo_vazio, pedido e formato no diagnóstico, sem conteúdo', async t => {
  const a = await ambiente(t, { responder: () => ({ status: 200, cabecalhos: LITELLM, json: {
    id: 'chatcmpl-lab-1', model: 'nvidia/nemotron-3-ultra-550b-a55b',
    choices: [{ message: { role: 'assistant', content: null, analise: TEXTO_OCULTO }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 31, completion_tokens: 7 },
  } }) });
  await a.fonte('v1', FONTE);
  await a.api('/api/resumos/configuracao', a.config);
  const fim = await a.terminal(await a.gerar());
  assert.equal(fim.estado, 'falhou');
  assert.equal(fim.erroCodigo, 'resumo_vazio');
  const d = fim.resultado.diagnostico[0];
  assert.equal(d.resultado, 'vazia');
  assert.equal(d.temTexto, false);
  assert.equal(d.temRaciocinio, false);
  // O formato mostra o campo desconhecido (`analise`) sem o valor.
  assert.deepEqual(d.formato, { chaves: ['id', 'model', 'choices', 'usage'], outras: 0, mensagem: ['role', 'content', 'analise'],
    mensagemOutras: 0, escolhas: 1, modeloRespondido: 'nvidia/nemotron-3-ultra-550b-a55b', idResposta: 'chatcmpl-lab-1' });
  const enviado = a.pedidos[0]!.corpo.messages[0].content as string;
  assert.ok(enviado.includes(FONTE), 'o pedido leva a transcrição — só o provedor a vê');
  assert.deepEqual(d.pedido, { promptBytes: Buffer.byteLength(enviado), maxSaida: 128, chamada: 1, etapa: 'Gerando resumo' });
  const texto = JSON.stringify(fim.resultado);
  for (const segredo of [FONTE, INSTRUCOES, SEGREDO, TEXTO_OCULTO]) {
    assert.ok(!texto.includes(segredo), `o diagnóstico não pode conter: ${segredo}`);
  }
});

test('2. modo verboso: uma linha por chamada com formato completo, usage e cabeçalhos; sensíveis redigidos', async t => {
  const a = await ambiente(t, { responder: () => ({ status: 200, json: {
    choices: [{ message: { content: '', reasoning_content: RACIOCINIO }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 31, completion_tokens: 8192, completion_tokens_details: { reasoning_tokens: 8192 } },
  }, cabecalhos: { ...LITELLM, 'set-cookie': 'sessao=NAO-PODE-APARECER', 'x-api-key': SEGREDO, 'x-echo': `eco ${SEGREDO}` } }) });
  await a.fonte('v1', FONTE);
  await a.api('/api/resumos/configuracao', a.config);
  const fim = await a.terminal(await a.gerar());
  assert.equal(fim.erroCodigo, 'resumo_so_raciocinio');
  const linhas = a.linhas();
  assert.equal(linhas.length, 1);
  const [l] = linhas;
  assert.equal(l.resultado, 'so_raciocinio');
  assert.equal(l.tamanhoRaciocinio, Buffer.byteLength(RACIOCINIO));
  assert.equal(l.preferencia, 'padrao');
  assert.ok(l.detalhe.formatoCompleto.includes(`$.choices[0].message.reasoning_content: texto(${Buffer.byteLength(RACIOCINIO)})`));
  assert.ok(l.detalhe.formatoCompleto.includes('$.choices[0].message.content: texto(0)'));
  assert.deepEqual(l.detalhe.usoCompleto, { prompt_tokens: 31, completion_tokens: 8192, completion_tokens_details: { reasoning_tokens: 8192 } });
  assert.equal(l.detalhe.cabecalhos['x-litellm-version'], '1.114.2');
  assert.equal(l.detalhe.cabecalhos['set-cookie'], '[redigido]');
  assert.equal(l.detalhe.cabecalhos['x-api-key'], '[redigido]');
  assert.equal(l.detalhe.cabecalhos['x-echo'], '[redigido]');
  const bruto = readFileSync(a.arquivo, 'utf8');
  for (const segredo of [FONTE, INSTRUCOES, SEGREDO, RACIOCINIO, 'NAO-PODE-APARECER']) {
    assert.ok(!bruto.includes(segredo), `o arquivo não pode conter: ${segredo}`);
  }
});

test('3. modo padrão: linhas sem detalhe, com pedido e formato', async t => {
  const a = await ambiente(t, { modo: 'padrao', responder: () => COM_TEXTO });
  await a.fonte('v1', FONTE);
  await a.api('/api/resumos/configuracao', a.config);
  const fim = await a.terminal(await a.gerar());
  assert.equal(fim.estado, 'concluido');
  const linhas = a.linhas();
  assert.equal(linhas.length, 1);
  assert.equal('detalhe' in linhas[0], false);
  assert.deepEqual(linhas[0].formato.mensagem, ['content']);
  assert.equal(linhas[0].pedido.etapa, 'Gerando resumo');
  assert.equal(typeof linhas[0].momento, 'string');
  assert.ok(!readFileSync(a.arquivo, 'utf8').includes(RESUMO), 'o texto da resposta não entra no arquivo');
});

test('4. mapa de chamadas: etapas das partes e da consolidação, em ordem', async t => {
  const a = await ambiente(t, { responder: () => COM_TEXTO });
  await a.fonte('v1', FONTE.repeat(200));
  await a.api('/api/resumos/configuracao', a.config);
  const fim = await a.terminal(await a.gerar());
  assert.equal(fim.estado, 'concluido');
  const linhas = a.linhas();
  const partes = linhas.filter(l => String(l.pedido.etapa).startsWith('Resumindo parte'));
  assert.ok(partes.length >= 2, 'a fonte longa foi dividida');
  assert.deepEqual(partes.map(l => l.pedido.etapa), partes.map((_, i) => `Resumindo parte ${i + 1}/${partes.length}`));
  assert.equal(linhas.at(-1).pedido.etapa, 'Consolidando resumo');
  assert.deepEqual(linhas.map(l => l.pedido.chamada), linhas.map((_, i) => i + 1));
  assert.ok(linhas.every(l => l.pedido.promptBytes > 0 && l.pedido.maxSaida === 128));
  assert.equal(linhas.length, a.pedidos.length, 'uma linha por chamada ao provedor');
});

test('5. nomes de chave inesperados não entram no formato; limites do formato completo', () => {
  const longo = 'a'.repeat(70);
  const resposta = { 'TEXTO SECRETO COM ESPAÇOS': 1, 'análise': 2, [longo]: 3, choices: [{ message: { [longo]: 'x', 'análise': null, content: null } }], usage: {} };
  const f = descreverFormato(resposta);
  assert.deepEqual(f.chaves, ['choices', 'usage']);
  assert.equal(f.outras, 3);
  assert.deepEqual(f.mensagem, ['content']);
  assert.equal(f.mensagemOutras, 2);
  const completo = descreverFormatoCompleto(resposta);
  assert.ok(completo.includes('$.?: number'));
  assert.ok(completo.includes('$.choices[0].message.?: texto(1)'));
  assert.ok(completo.includes('$.choices[0].message.?: nulo'));
  const texto = completo.join('\n');
  for (const segredo of ['SECRETO', 'análise', longo]) assert.ok(!texto.includes(segredo), `o formato não pode conter: ${segredo}`);
  // Um nome que parece nome de campo é escrito como nome — é o que torna o
  // formato útil (`reasoning_content`, `analise`); valor nunca é escrito.
  assert.deepEqual(descreverFormato({ analise: 'TEXTO-OCULTO' }).chaves, ['analise']);
  assert.ok(!JSON.stringify(descreverFormato({ analise: 'TEXTO-OCULTO' })).includes('TEXTO-OCULTO'));
  // Lista grande: os dois primeiros itens e a contagem do resto.
  assert.ok(descreverFormatoCompleto({ blocos: [1, 2, 3, 4] }).includes('$.blocos[2..3]: mais 2 item(ns)'));
  // Profundidade e quantidade de entradas têm teto.
  const fundo = descreverFormatoCompleto({ a: { b: { c: { d: { e: { f: { g: 1 } } } } } } });
  assert.ok(!fundo.some(l => l.includes('.g')));
  const muitos = descreverFormatoCompleto(Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`k${i}`, i])));
  assert.equal(muitos.at(-1), '(limite de entradas atingido)');
  assert.ok(muitos.length <= 201);
});

test('6. falha ao gravar o arquivo não interrompe a geração', async t => {
  const a = await ambiente(t, { responder: () => COM_TEXTO });
  await a.fonte('v1', FONTE);
  await a.api('/api/resumos/configuracao', a.config);
  // `logs` vira um arquivo: a pasta do registro não pode ser criada.
  writeFileSync(join(a.pasta, 'logs'), 'bloqueio');
  const fim = await a.terminal(await a.gerar());
  assert.equal(fim.estado, 'concluido');
  assert.equal(a.pedidos.length, 1);
});

test('7. rotação: arquivo acima do limite vira .1', () => {
  const pasta = mkdtempSync(join(tmp, 'registro-rotacao-'));
  const r = criarRegistroChamadas({ pastaDados: pasta, modo: 'padrao', limiteBytes: 1500 });
  const diagnostico = (n: number) => ({
    provedor: 'compativel', modelo: `modelo-${n}`, preferencia: 'padrao', preferenciaConfirmada: null, pedido: null, tentativa: 1,
    duracaoMs: n, statusHttp: 200, finishReason: 'stop', temTexto: true, tamanhoTexto: n, temRaciocinio: false, tamanhoRaciocinio: 0,
    usoInformado: { entrada: 1, saida: 1 }, formato: null, correlacaoId: null, versaoProxy: null, destino: null,
    retentativas: null, fallbacks: null, resultado: 'texto', codigo: null,
  } as any);
  for (let i = 0; i < 8; i++) r.registrar(diagnostico(i));
  const atual = readFileSync(r.arquivo, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
  const anterior = readFileSync(`${r.arquivo}.1`, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
  assert.ok(existsSync(`${r.arquivo}.1`));
  assert.ok(atual.length < 8 && anterior.length >= 1);
  const ultimo = atual[atual.length - 1], anteriorUltimo = anterior[anterior.length - 1];
  assert.equal(ultimo.modelo, 'modelo-7');
  assert.equal(anteriorUltimo.modelo, `modelo-${Number(atual[0].modelo.split('-')[1]) - 1}`);
  assert.equal('detalhe' in atual[0], false);
});

test('8. linha do console e diagnóstico direto recebem o contexto da chamada', async t => {
  const a = await ambiente(t, { responder: () => COM_TEXTO });
  const registros: Array<{ nivel: string; contexto: any }> = [];
  const registrar = (nivel: string) => (_m: string, contexto?: Record<string, unknown>) => { registros.push({ nivel, contexto }); };
  const registrador: Registrador = { debug: registrar('debug'), info: registrar('info'), aviso: registrar('aviso'), erro: registrar('erro') };
  const cliente = new ClienteProvedor((url, op) => fetch(`${a.urlMock}${new URL(String(url)).pathname}`, op), registrador);
  const c = validarConfig(a.config);
  const ok = await cliente.completar(c, SEGREDO, 'FONTE-DIRETA', AbortSignal.timeout(5000), () => {}, { chamada: 3, etapa: 'Resumindo parte 3/5' });
  assert.equal(ok.texto, RESUMO);
  assert.deepEqual(ok.diagnostico.pedido, { promptBytes: Buffer.byteLength('FONTE-DIRETA'), maxSaida: 128, chamada: 3, etapa: 'Resumindo parte 3/5' });
  assert.deepEqual(ok.diagnostico.formato!.chaves, ['choices', 'usage']);
  assert.equal(registros.length, 1);
  assert.equal(registros[0]!.nivel, 'info');
  assert.deepEqual(registros[0]!.contexto.pedido, ok.diagnostico.pedido);
  assert.ok(!JSON.stringify(registros).includes('FONTE-DIRETA'));
  // Sem contexto, ordem e etapa ficam nulas.
  const sem = await cliente.completar(c, SEGREDO, 'FONTE-DIRETA', AbortSignal.timeout(5000), () => {});
  assert.deepEqual(sem.diagnostico.pedido, { promptBytes: Buffer.byteLength('FONTE-DIRETA'), maxSaida: 128, chamada: null, etapa: null });
});
