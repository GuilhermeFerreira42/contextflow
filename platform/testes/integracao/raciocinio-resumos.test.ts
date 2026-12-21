/**
 * "Raciocínio nos resumos" e contrato com o proxy LiteLLM (SPEC 2026-12-21).
 *
 * Provedor HTTP controlado que imita o proxy: `/model/info` com a declaração de
 * cada destino, o contrato do gancho (recusa de grupo sem declaração antes de
 * qualquer chamada, confirmação na resposta) e os modos de resposta observados
 * em 21/12/2026. Nenhum serviço, modelo ou chave real.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { RepositorioTranscricoesSqlite } from '../../src/motor/src/persistencia/repositorio-transcricoes.ts';
import { ClienteProvedor } from '../../src/motor/src/modulos/resumos/provedores.ts';
import { validarConfig } from '../../src/motor/src/modulos/resumos/configuracao.ts';
import { revisaoTranscricao } from '../../src/motor/src/modulos/resumos/servico.ts';
import type { Registrador } from '../../src/motor/src/nucleo/registro.ts';

const tmp = fileURLToPath(new URL('../.tmp/', import.meta.url));
mkdirSync(tmp, { recursive: true });
const esperar = (ms: number) => new Promise(ok => setTimeout(ok, ms));

const DECLARACAO = { contextflow_raciocinio: { desativar: { parametros: { chat_template_kwargs: { enable_thinking: false } } } } };
const destino = (modelName: string, modelo: string, declarado = true) => ({
  model_name: modelName,
  litellm_params: { model: modelo, api_base: 'http://127.0.0.1:9/v1' },
  ...(declarado ? { model_info: DECLARACAO } : {}),
});
type Modo = 'texto' | 'raciocinio' | 'vazio' | 'limite' | 'lento' | 'sem-confirmacao' | 'recusa-contrato' | 'recusa-contrato-500' | 'erro400' | 'erro503';
interface Pedido { metodo: string; caminho: string; cabecalhos: Record<string, string>; corpo: any }

async function ambiente(t: { after: (fn: () => Promise<void>) => void }) {
  const pasta = mkdtempSync(join(tmp, 'raciocinio-'));
  const pedidos: Pedido[] = [];
  const estado = {
    modo: 'texto' as Modo,
    infoStatus: 200,
    texto: 'RESUMO-FINAL-CONTROLADO',
    raciocinio: 'RACIOCINIO-PRIVADO-DO-PROVEDOR',
    destinos: [
      destino('pool-ok', 'nvidia_nim/nemotron-lab'), destino('pool-ok', 'openai/destino-a'),
      destino('pool-misto', 'openai/destino-a'), destino('pool-misto', 'openai/destino-c', false),
      destino('sem-declaracao', 'openai/destino-c', false),
    ],
  };
  const pendentes: Array<() => void> = [];
  const mock = createServer(async (req, res) => {
    const partes: Buffer[] = [];
    for await (const p of req) partes.push(Buffer.from(p));
    const corpo = partes.length ? JSON.parse(Buffer.concat(partes).toString()) : null;
    const caminho = req.url ?? '';
    const cabecalhos = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), String(v ?? '')]));
    pedidos.push({ metodo: req.method ?? 'GET', caminho, cabecalhos, corpo });
    const responder = (status: number, json: unknown, extras: Record<string, string> = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...extras });
      res.end(JSON.stringify(json));
    };
    if (req.method === 'GET' && /^\/(v1\/)?model\/info$/.test(caminho)) {
      if (estado.infoStatus !== 200) return responder(estado.infoStatus, { error: { message: 'CORPO-PRIVADO-DO-PROVEDOR' } });
      return responder(200, { data: estado.destinos });
    }
    if (req.method === 'GET') return responder(200, { data: [...new Set(estado.destinos.map(d => d.model_name))].map(id => ({ id })) });
    if (estado.modo === 'lento') {
      await new Promise<void>(ok => { pendentes.push(ok); res.on('close', () => ok()); });
      if (res.writableEnded || res.destroyed) return;
    }
    const preferencia = cabecalhos['x-contextflow-raciocinio'];
    const grupo = corpo?.model;
    const doGrupo = estado.destinos.filter(d => d.model_name === grupo);
    const declarados = doGrupo.filter(d => (d as { model_info?: unknown }).model_info);
    const chamada = pedidos.filter(p => p.metodo === 'POST').length;
    const litellm = {
      'x-litellm-version': '1.114.2', 'x-litellm-call-id': `call-lab-${chamada}`,
      'x-litellm-model-id': `id-${chamada}`, 'x-litellm-model-group': String(grupo),
      'x-litellm-model-name': doGrupo[0]?.litellm_params.model ?? 'desconhecido',
      'x-litellm-attempted-retries': '0', 'x-litellm-attempted-fallbacks': '0',
    };
    if (preferencia !== undefined && preferencia !== 'desativado') {
      return responder(400, { error: { message: 'valor inválido', type: 'invalid_request_error', code: 'contextflow_raciocinio_valor_invalido' } });
    }
    if (preferencia === 'desativado' && (doGrupo.length === 0 || declarados.length !== doGrupo.length)) {
      // Contrato do gancho: recusado antes de qualquer chamada ao destino.
      return responder(409, { error: { message: 'CORPO-PRIVADO-DO-PROVEDOR', type: 'invalid_request_error', code: 'contextflow_raciocinio_nao_suportado',
        provider_specific_fields: { error: { code: 'contextflow_raciocinio_nao_suportado', message: 'CORPO-PRIVADO-DO-PROVEDOR', type: 'contextflow_contrato' } } } });
    }
    const confirmado: Record<string, string> = preferencia === 'desativado' && estado.modo !== 'sem-confirmacao' ? { 'x-contextflow-raciocinio': 'desativado' } : {};
    const uso = { prompt_tokens: 31, completion_tokens: 7 };
    switch (estado.modo) {
      case 'raciocinio': return responder(200, { choices: [{ message: { content: null, reasoning_content: estado.raciocinio }, finish_reason: 'stop' }], usage: uso }, { ...litellm, ...confirmado });
      case 'vazio': return responder(200, { choices: [{ message: { content: null }, finish_reason: 'stop' }], usage: uso }, { ...litellm, ...confirmado });
      case 'limite': return responder(200, { choices: [{ message: { content: 'TEXTO-CORTADO' }, finish_reason: 'length' }], usage: uso }, { ...litellm, ...confirmado });
      case 'sem-confirmacao': return responder(200, { choices: [{ message: { content: estado.texto }, finish_reason: 'stop' }], usage: uso }, litellm);
      case 'recusa-contrato': return responder(409, { detail: { error: { code: 'contextflow_raciocinio_parametro_descartado', message: 'CORPO-PRIVADO-DO-PROVEDOR', type: 'contextflow_contrato' } } });
      case 'recusa-contrato-500': return responder(500, { error: { message: "litellm.InternalServerError: OpenAIException - falha simulada\n\nLiteLLM: model group 'pool-ok' failed with the error above. Fallback to sem-declaracao also failed: 409: {'error': {'code': 'contextflow_raciocinio_nao_suportado', 'message': 'CORPO-PRIVADO-DO-PROVEDOR', 'type': 'contextflow_contrato'}}", type: 'internal_server_error', param: null, code: '500' } });
      case 'erro400': return responder(400, { error: { message: 'CORPO-PRIVADO-DO-PROVEDOR', type: 'invalid_request_error', code: '400' } });
      case 'erro503': return responder(503, { error: { message: 'CORPO-PRIVADO-DO-PROVEDOR' } });
      default: return responder(200, { choices: [{ message: { content: estado.texto }, finish_reason: 'stop' }], usage: uso }, { ...litellm, ...confirmado });
    }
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
  const api = async (caminho: string, corpo?: unknown) => {
    const res = await fetch(base + caminho, { method: corpo === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    return { status: res.status, ...await res.json() as any };
  };
  const config = (extra: Record<string, unknown> = {}) => ({ provedor: 'compativel', modelo: 'pool-ok', baseUrl: urlMock,
    prompt: 'Resuma sem inventar: {transcricao}', versaoPrompt: 'v1', contexto: 2048, maxSaida: 128,
    concorrencia: 1, timeoutSegundos: 1, ...extra });
  const fonte = async (id = 'v1', texto = 'Fonte de teste. Segunda frase da fonte.') => {
    if (!app.banco.db.prepare('SELECT 1 FROM videos WHERE id=?').get(id)) app.banco.db.prepare(`INSERT INTO videos
      (id,youtube_id,titulo,duracao_segundos,url,estado,criado_em,atualizado_em) VALUES(?,?,?,120,?,'pronto','2026','2026')`).run(id, id.padEnd(11, 'x'), `Vídeo ${id}`, `https://youtu.be/${id.padEnd(11, 'x')}`);
    if (texto) await new RepositorioTranscricoesSqlite(app.banco.db).salvar({ videoId: id, idioma: 'pt', origem: 'manual', estado: 'pronta', atualizadoEm: new Date().toISOString(), segmentos: [{ inicioMs: 0, fimMs: 4000, texto }] });
  };
  const gerar = async (ids = ['v1'], chave = randomUUID(), opcoes: { novaVersao?: boolean } = {}) => {
    const entrada = { videoIds: ids, ...(opcoes.novaVersao ? { novaVersao: true } : {}) };
    const estimativa = await api('/api/resumos/estimar', entrada);
    assert.equal(estimativa.status, 200);
    const corpo = { ...entrada, confirmarCusto: true, chaveRequisicao: chave, assinaturaEstimativa: estimativa.dados.assinaturaEstimativa };
    const resposta = await api('/api/resumos/gerar', corpo);
    return { resposta, corpo, estimativa: estimativa.dados };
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
  const geracao = () => pedidos.filter(p => p.metodo === 'POST');
  const verificacoes = () => pedidos.filter(p => /^\/(v1\/)?model\/info$/.test(p.caminho));
  const liberar = () => { for (const ok of pendentes.splice(0)) ok(); };
  const ate = async (condicao: () => boolean, ms = 5000) => {
    const fim = Date.now() + ms;
    while (!condicao()) { if (Date.now() > fim) throw new Error('Condição não satisfeita no prazo do teste.'); await esperar(20); }
  };
  return { app, pasta, base, urlMock, api, config, fonte, gerar, terminal, reiniciar, pedidos, estado, geracao, verificacoes, liberar, ate };
}

const CHAVES_DO_CORPO = ['max_tokens', 'messages', 'model', 'stream'];

test('1. configuração antiga continua válida e a identidade de reuso não muda', async t => {
  const a = await ambiente(t);
  // Arquivo de configuração anterior à preferência (sem `raciocinio` e sem `estiloPadrao`).
  mkdirSync(join(a.pasta, 'ia'), { recursive: true });
  writeFileSync(join(a.pasta, 'ia/config.json'), JSON.stringify({ provedor: 'compativel', modelo: 'pool-ok', baseUrl: a.urlMock,
    prompt: 'Resuma sem inventar: {transcricao}', versaoPrompt: 'v1', contexto: 2048, maxSaida: 128, concorrencia: 1, timeoutSegundos: 1 }));
  const atual = await a.api('/api/resumos/configuracao');
  assert.equal(atual.status, 200);
  assert.equal(atual.dados.configuracao.raciocinio, 'padrao');
  assert.equal(atual.dados.configuracaoInvalida, null);

  // Resumo pronto gravado com a fórmula de identidade ANTERIOR à mudança.
  await a.fonte();
  const c = atual.dados.configuracao;
  const metadados = { id: 'v1', titulo: 'Vídeo v1', canalNome: null, duracaoSegundos: 120 };
  const versao = `${c.versaoPrompt}:${createHash('sha256').update(JSON.stringify({ provedor: c.provedor, modelo: c.modelo, baseUrl: c.baseUrl,
    prompt: c.prompt, contexto: c.contexto, maxSaida: c.maxSaida, metadados })).digest('hex').slice(0, 16)}`;
  const transcricao = await new RepositorioTranscricoesSqlite(a.app.banco.db).porVideo('v1');
  assert.ok(transcricao);
  a.app.banco.db.prepare('INSERT INTO resumos VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run('v1', c.provedor, c.modelo, versao, revisaoTranscricao(transcricao), 'RESUMO-LEGADO', 'pronto', null, '2026', '2026');
  const g = await a.gerar();
  assert.equal(g.resposta.status, 202);
  assert.deepEqual(g.resposta.dados.reutilizados, ['v1']);
  assert.equal(g.resposta.dados.trabalhos.length, 0);
  assert.equal(a.geracao().length, 0, 'reuso não chama o provedor');
  assert.equal(g.estimativa.itens[0].existente, true);

  // Cliente antigo que salva a configuração inteira sem o campo não apaga a preferência.
  await a.api('/api/resumos/configuracao', a.config({ raciocinio: 'desativar' }));
  assert.equal((await a.api('/api/resumos/configuracao', a.config())).dados.configuracao.raciocinio, 'desativar');
  // Valor explícito inválido é recusado e nada é gravado.
  for (const invalido of ['sempre', null, 1, true]) assert.equal((await a.api('/api/resumos/configuracao', a.config({ raciocinio: invalido }))).status, 422);
  assert.equal((await a.api('/api/resumos/configuracao')).dados.configuracao.raciocinio, 'desativar');
  // Preferência ilegível no disco resolve para o padrão do provedor, sem invalidar a configuração.
  const bruto = JSON.parse(readFileSync(join(a.pasta, 'ia/config.json'), 'utf8'));
  writeFileSync(join(a.pasta, 'ia/config.json'), JSON.stringify({ ...bruto, raciocinio: 'ilegivel' }));
  const tolerada = await a.api('/api/resumos/configuracao');
  assert.equal(tolerada.dados.configuracaoInvalida, null);
  assert.equal(tolerada.dados.configuracao.raciocinio, 'padrao');
});

test('2. preferência persiste na leitura, no salvamento isolado e após reiniciar o motor', async t => {
  const a = await ambiente(t);
  await a.api('/api/resumos/configuracao', a.config());
  const salvar = await a.api('/api/resumos/configuracao', { somenteRaciocinio: true, raciocinio: 'desativar' });
  assert.equal(salvar.status, 200);
  assert.equal(salvar.dados.configuracao.raciocinio, 'desativar');
  assert.equal((await a.api('/api/resumos/configuracao')).dados.configuracao.raciocinio, 'desativar');
  assert.equal(JSON.parse(readFileSync(join(a.pasta, 'ia/config.json'), 'utf8')).raciocinio, 'desativar');
  // O salvamento isolado não mexe nos demais campos.
  assert.equal(salvar.dados.configuracao.modelo, 'pool-ok');
  assert.equal(salvar.dados.configuracao.maxSaida, 128);
  await a.reiniciar();
  assert.equal((await a.api('/api/resumos/configuracao')).dados.configuracao.raciocinio, 'desativar');
  // A estimativa mostra a preferência que será aplicada.
  await a.fonte();
  assert.equal((await a.api('/api/resumos/estimar', { videoIds: ['v1'] })).dados.raciocinio, 'desativar');
  // Sem configuração salva, a preferência não pode ser alterada.
  const outro = await ambiente(t);
  const semConfig = await outro.api('/api/resumos/configuracao', { somenteRaciocinio: true, raciocinio: 'desativar' });
  assert.equal(semConfig.status, 422);
  // Valor inválido é recusado e o valor salvo não muda.
  assert.equal((await a.api('/api/resumos/configuracao', { somenteRaciocinio: true, raciocinio: 'sempre' })).status, 422);
  assert.equal((await a.api('/api/resumos/configuracao', { somenteRaciocinio: true })).status, 422);
  assert.equal((await a.api('/api/resumos/configuracao')).dados.configuracao.raciocinio, 'desativar');
});

test('3. "Padrão do provedor" não envia cabeçalho, parâmetro extra nem consulta o contrato', async t => {
  const a = await ambiente(t);
  await a.fonte();
  await a.api('/api/resumos/configuracao', a.config());
  assert.equal((await a.api('/api/resumos/estimar', { videoIds: ['v1'] })).dados.raciocinio, 'padrao');
  const g = await a.gerar();
  const fim = await a.terminal(g.resposta.dados.trabalhos[0].id);
  assert.equal(fim.estado, 'concluido');
  assert.equal(fim.resultado.raciocinio, 'padrao');
  assert.equal(a.geracao().length, 1);
  const p = a.geracao()[0]!;
  assert.equal(p.cabecalhos['x-contextflow-raciocinio'], undefined);
  assert.deepEqual(Object.keys(p.corpo).sort(), CHAVES_DO_CORPO);
  assert.equal(a.verificacoes().length, 0, 'padrão do provedor não verifica o contrato');
  assert.equal(fim.resultado.diagnostico[0].preferenciaConfirmada, null);
  assert.equal((await a.api('/api/biblioteca/v1/resumo')).dados.texto, 'RESUMO-FINAL-CONTROLADO');
});

test('4. "Desativar raciocínio" com destino declarado: cabeçalho, confirmação e resumo salvo', async t => {
  const a = await ambiente(t);
  await a.fonte();
  await a.api('/api/resumos/configuracao', a.config({ raciocinio: 'desativar', apiKey: 'CHAVE-FICTICIA-DE-TESTE' }));
  const g = await a.gerar();
  const fim = await a.terminal(g.resposta.dados.trabalhos[0].id);
  assert.equal(fim.estado, 'concluido');
  assert.equal(fim.resultado.raciocinio, 'desativar');
  assert.equal(a.geracao().length, 1);
  const p = a.geracao()[0]!;
  assert.equal(p.cabecalhos['x-contextflow-raciocinio'], 'desativado');
  assert.equal(p.cabecalhos.authorization, 'Bearer CHAVE-FICTICIA-DE-TESTE');
  assert.deepEqual(Object.keys(p.corpo).sort(), CHAVES_DO_CORPO, 'nenhum parâmetro de raciocínio no corpo');
  // A verificação é leitura, acontece antes da chamada e usa a mesma chave.
  assert.equal(a.verificacoes().length, 1);
  assert.equal(a.verificacoes()[0]!.cabecalhos.authorization, 'Bearer CHAVE-FICTICIA-DE-TESTE');
  assert.equal(a.pedidos.indexOf(a.verificacoes()[0]!) < a.pedidos.indexOf(p), true);
  const d = fim.resultado.diagnostico[0];
  assert.equal(d.preferencia, 'desativar');
  assert.equal(d.preferenciaConfirmada, true);
  assert.equal(d.versaoProxy, '1.114.2');
  assert.equal(d.correlacaoId, 'call-lab-1');
  assert.deepEqual(d.destino, { id: 'id-1', nome: 'nvidia_nim/nemotron-lab', grupo: 'pool-ok' });
  assert.equal(d.retentativas, 0);
  assert.equal(d.fallbacks, 0);
  assert.equal((await a.api('/api/biblioteca/v1/resumo')).dados.texto, 'RESUMO-FINAL-CONTROLADO');

  // Sem o cabeçalho de confirmação: nada é salvo, uma única chamada, e o resumo anterior fica.
  a.estado.modo = 'sem-confirmacao';
  const g2 = await a.gerar(['v1'], randomUUID(), { novaVersao: true });
  const fim2 = await a.terminal(g2.resposta.dados.trabalhos[0].id);
  assert.equal(fim2.estado, 'falhou');
  assert.equal(fim2.erroCodigo, 'raciocinio_nao_confirmado');
  assert.equal(a.geracao().length, 2, 'não repete');
  assert.equal(a.verificacoes().length, 1, 'a verificação positiva vale por 60 s');
  assert.equal((await a.api('/api/biblioteca/v1/resumo')).dados.texto, 'RESUMO-FINAL-CONTROLADO');

  // Recusa do contrato pelo proxy (409 do gancho): código do contrato, sem repetição.
  a.estado.modo = 'recusa-contrato';
  const g3 = await a.gerar(['v1'], randomUUID(), { novaVersao: true });
  const fim3 = await a.terminal(g3.resposta.dados.trabalhos[0].id);
  assert.equal(fim3.erroCodigo, 'raciocinio_nao_suportado');
  assert.match(fim3.erro, /não chegaria ao destino como escrito/);
  assert.equal(a.geracao().length, 3);
});

test('5. destino desconhecido ou incompatível é recusado sem nenhuma chamada de geração', async t => {
  const a = await ambiente(t);
  await a.fonte();
  const tentar = async () => (await a.gerar()).resposta;
  // (a) modelo que não aparece em /model/info
  await a.api('/api/resumos/configuracao', a.config({ modelo: 'nao-cadastrado', raciocinio: 'desativar' }));
  let r = await tentar();
  assert.equal(r.status, 409);
  assert.equal(r.erro.codigo, 'raciocinio_nao_suportado');
  assert.match(r.erro.mensagem, /não aparece em \/model\/info/);
  assert.equal(a.geracao().length, 0);
  // (b) provedor que não é proxy: nenhum parâmetro é enviado às cegas
  await a.api('/api/resumos/configuracao', a.config({ provedor: 'ollama', modelo: 'pool-ok', raciocinio: 'desativar' }));
  r = await tentar();
  assert.equal(r.status, 409);
  assert.match(r.erro.mensagem, /OpenAI compatível/);
  assert.equal(a.pedidos.length, 1, 'nenhuma requisição ao provedor');
  // (c) /model/info indisponível nos dois caminhos
  a.estado.infoStatus = 404;
  await a.api('/api/resumos/configuracao', a.config({ modelo: 'pool-ok', raciocinio: 'desativar' }));
  r = await tentar();
  assert.equal(r.status, 409);
  assert.match(r.erro.mensagem, /não oferece \/model\/info/);
  // (d) chave sem permissão de leitura
  a.estado.infoStatus = 401;
  r = await tentar();
  assert.equal(r.status, 409);
  assert.match(r.erro.mensagem, /não permite ler \/model\/info/);
  // (e) destino sem declaração
  a.estado.infoStatus = 200;
  await a.api('/api/resumos/configuracao', a.config({ modelo: 'sem-declaracao', raciocinio: 'desativar' }));
  r = await tentar();
  assert.equal(r.status, 409);
  assert.match(r.erro.mensagem, /1 de 1 destino\(s\).*openai\/destino-c/);
  assert.equal(a.geracao().length, 0, 'nenhuma chamada de geração em nenhum dos casos');
  assert.equal((await a.api('/api/trabalhos')).dados.itens.filter((j: any) => j.tipo === 'gerar-resumo').length, 0, 'nenhum trabalho criado');
  // (f) o teste de conexão informa o suporte, sem gerar resumo
  await a.api('/api/resumos/configuracao', a.config({ modelo: 'pool-ok', raciocinio: 'desativar' }));
  const teste = await a.api('/api/resumos/testar', {});
  assert.equal(teste.status, 200);
  assert.equal(teste.dados.raciocinio.suportado, true);
  assert.match(teste.dados.mensagem, /Raciocínio: Contrato de raciocínio declarado por 2 destino\(s\)/);
  assert.equal(a.geracao().length, 0);
  await a.api('/api/resumos/configuracao', a.config({ modelo: 'sem-declaracao', raciocinio: 'desativar' }));
  const semSuporte = await a.api('/api/resumos/testar', {});
  assert.equal(semSuporte.dados.raciocinio.suportado, false);
  assert.equal(a.geracao().length, 0);
});

test('6. pool com destinos heterogêneos: sem aplicação parcial nem troca silenciosa', async t => {
  const a = await ambiente(t);
  await a.fonte();
  await a.api('/api/resumos/configuracao', a.config({ modelo: 'pool-misto', raciocinio: 'desativar' }));
  const g = await a.gerar();
  assert.equal(g.resposta.status, 409);
  assert.equal(g.resposta.erro.codigo, 'raciocinio_nao_suportado');
  assert.match(g.resposta.erro.mensagem, /1 de 2 destino\(s\) do grupo "pool-misto" não declaram.*openai\/destino-c/);
  assert.equal(a.geracao().length, 0, 'nenhum destino do pool foi chamado');
  // A estimativa é leitura: não escolhe outro modelo nem cria trabalho.
  assert.equal((await a.api('/api/trabalhos')).dados.itens.length, 0);
  // Com todos os destinos declarados, o mesmo pool funciona.
  a.estado.destinos = a.estado.destinos.map(d => d.model_name === 'pool-misto' ? destino('pool-misto', d.litellm_params.model) : d);
  const g2 = await a.gerar();
  assert.equal(g2.resposta.status, 202);
  const fim = await a.terminal(g2.resposta.dados.trabalhos[0].id);
  assert.equal(fim.estado, 'concluido');
  assert.equal(a.geracao().length, 1);
  assert.equal(a.geracao()[0]!.corpo.model, 'pool-misto');
  assert.equal(a.geracao()[0]!.cabecalhos['x-contextflow-raciocinio'], 'desativado');
});

test('7. preferência alterada com o trabalho na fila não muda o pedido aceito', async t => {
  const a = await ambiente(t);
  await a.fonte();
  await a.api('/api/resumos/configuracao', a.config({ timeoutSegundos: 30 }));
  // Aceito com "Padrão do provedor"; a preferência muda enquanto o provedor segura a resposta.
  a.estado.modo = 'lento';
  const g = await a.gerar();
  const id = g.resposta.dados.trabalhos[0].id;
  await a.ate(() => a.geracao().length === 1);
  await a.api('/api/resumos/configuracao', { somenteRaciocinio: true, raciocinio: 'desativar' });
  assert.equal((await a.api('/api/resumos/configuracao')).dados.configuracao.raciocinio, 'desativar');
  a.estado.modo = 'texto'; a.liberar();
  const fim = await a.terminal(id);
  assert.equal(fim.estado, 'concluido');
  assert.equal(fim.resultado.raciocinio, 'padrao');
  assert.equal(a.geracao()[0]!.cabecalhos['x-contextflow-raciocinio'], undefined);
  assert.equal(a.verificacoes().length, 0, 'o snapshot aceito não verifica o contrato');

  // Caminho inverso: aceito com "Desativar raciocínio"; a preferência volta ao padrão.
  await a.api('/api/resumos/configuracao', { somenteRaciocinio: true, raciocinio: 'padrao' });
  await a.api('/api/resumos/configuracao', a.config({ timeoutSegundos: 30, raciocinio: 'desativar' }));
  a.estado.modo = 'lento';
  const g2 = await a.gerar(['v1'], randomUUID(), { novaVersao: true });
  const id2 = g2.resposta.dados.trabalhos[0].id;
  await a.ate(() => a.geracao().length === 2);
  await a.api('/api/resumos/configuracao', { somenteRaciocinio: true, raciocinio: 'padrao' });
  a.estado.modo = 'texto'; a.liberar();
  const fim2 = await a.terminal(id2);
  assert.equal(fim2.estado, 'concluido');
  assert.equal(fim2.resultado.raciocinio, 'desativar');
  assert.equal(a.geracao()[1]!.cabecalhos['x-contextflow-raciocinio'], 'desativado');
  assert.equal(fim2.resultado.diagnostico[0].preferenciaConfirmada, true);
});

test('8. reuso, versões e resumos anteriores são preservados ao trocar a preferência', async t => {
  const a = await ambiente(t);
  await a.fonte();
  await a.api('/api/resumos/configuracao', a.config());
  const g1 = await a.gerar();
  assert.equal((await a.terminal(g1.resposta.dados.trabalhos[0].id)).estado, 'concluido');
  const original = (await a.api('/api/biblioteca/v1/resumo')).dados.texto;
  assert.equal(original, 'RESUMO-FINAL-CONTROLADO');

  // Com "Desativar raciocínio" o resumo feito sob o padrão não é reutilizado.
  await a.api('/api/resumos/configuracao', { somenteRaciocinio: true, raciocinio: 'desativar' });
  a.estado.texto = 'RESUMO-SEM-RACIOCINIO';
  const g2 = await a.gerar();
  assert.deepEqual(g2.resposta.dados.reutilizados, []);
  assert.equal(g2.resposta.dados.trabalhos.length, 1);
  assert.equal((await a.terminal(g2.resposta.dados.trabalhos[0].id)).estado, 'concluido');
  assert.equal(a.geracao().length, 2);
  assert.equal(a.geracao()[1]!.cabecalhos['x-contextflow-raciocinio'], 'desativado');

  // De volta ao padrão: o resumo original volta a ser reutilizado, sem nova chamada.
  await a.api('/api/resumos/configuracao', { somenteRaciocinio: true, raciocinio: 'padrao' });
  const g3 = await a.gerar();
  assert.deepEqual(g3.resposta.dados.reutilizados, ['v1']);
  assert.equal(g3.resposta.dados.trabalhos.length, 0);
  assert.equal(a.geracao().length, 2);

  // Histórico: duas versões, cada uma com o seu texto; a original não foi sobrescrita.
  const h = await a.api('/api/resumos/v1');
  assert.equal(h.dados.versoes.length, 2);
  assert.deepEqual(h.dados.versoes.map((v: any) => v.texto).sort(), ['RESUMO-FINAL-CONTROLADO', 'RESUMO-SEM-RACIOCINIO']);
  assert.equal(h.dados.itens.length, 2);
  assert.ok(h.dados.versoes.every((v: any) => v.estado === 'pronto'));
  // "Outra versão" continua sendo uma ação explícita, com a preferência atual.
  const g4 = await a.gerar(['v1'], randomUUID(), { novaVersao: true });
  assert.equal(g4.resposta.dados.trabalhos.length, 1);
  assert.equal((await a.terminal(g4.resposta.dados.trabalhos[0].id)).estado, 'concluido');
  assert.equal((await a.api('/api/resumos/v1')).dados.versoes.length, 3);
});

test('9. 200 apenas com raciocínio (caso observado): uma única chamada, resumo_so_raciocinio, nada salvo', async t => {
  const a = await ambiente(t);
  await a.fonte('v1', 'TRANSCRICAO-PRIVADA-DO-USUARIO. Segunda frase. Terceira frase.');
  await a.api('/api/resumos/configuracao', a.config());
  a.estado.modo = 'raciocinio';
  const g = await a.gerar();
  const fim = await a.terminal(g.resposta.dados.trabalhos[0].id);
  assert.equal(fim.estado, 'falhou');
  assert.equal(fim.erroCodigo, 'resumo_so_raciocinio');
  assert.equal(a.geracao().length, 1, 'uma única chamada: o provedor já respondeu');
  assert.equal((await a.api('/api/biblioteca/v1')).dados.temResumo, false);
  const h = await a.api('/api/resumos/v1');
  assert.equal(h.dados.versoes[0].estado, 'erro');
  assert.equal(h.dados.versoes[0].texto, null);
  assert.ok(!JSON.stringify(h).includes('RACIOCINIO-PRIVADO'), 'raciocínio nunca vira resumo');
  const d = fim.resultado.diagnostico[0];
  assert.equal(d.resultado, 'so_raciocinio');
  assert.equal(d.temRaciocinio, true);
  assert.equal(d.tamanhoRaciocinio, Buffer.byteLength('RACIOCINIO-PRIVADO-DO-PROVEDOR'));
  assert.equal(d.temTexto, false);
  assert.equal(d.tamanhoTexto, 0);
  assert.equal(d.finishReason, 'stop');
  assert.equal(d.statusHttp, 200);
  assert.equal(d.codigo, 'resumo_so_raciocinio');
  assert.match(fim.erro, /apenas raciocínio/);

  // Com a preferência ativa e confirmada pelo proxy, a classificação é a mesma.
  await a.api('/api/resumos/configuracao', { somenteRaciocinio: true, raciocinio: 'desativar' });
  const g2 = await a.gerar();
  const fim2 = await a.terminal(g2.resposta.dados.trabalhos[0].id);
  assert.equal(fim2.erroCodigo, 'resumo_so_raciocinio');
  assert.equal(a.geracao().length, 2);
  assert.match(fim2.erro, /aplicado e confirmado pelo proxy/);
  assert.equal(fim2.resultado.diagnostico[0].preferenciaConfirmada, true);
});

test('10. texto válido, vazio, limite de saída, tempo limite e cancelamento', async t => {
  const a = await ambiente(t);
  await a.fonte();
  await a.api('/api/resumos/configuracao', a.config());
  const nova = async () => {
    const g = await a.gerar(['v1'], randomUUID(), { novaVersao: true });
    assert.equal(g.resposta.status, 202);
    return a.terminal(g.resposta.dados.trabalhos[0].id);
  };
  // Texto final válido
  const ok = await nova();
  assert.equal(ok.estado, 'concluido');
  assert.deepEqual(ok.resultado.uso, { entrada: 31, saida: 7, chamadas: 1, aproximado: false });
  assert.equal(ok.resultado.diagnostico[0].resultado, 'texto');
  // 200 sem texto e sem raciocínio
  a.estado.modo = 'vazio';
  const vazio = await nova();
  assert.equal(vazio.erroCodigo, 'resumo_vazio');
  assert.equal(vazio.resultado.diagnostico[0].resultado, 'vazia');
  assert.equal(a.geracao().length, 2);
  // Saída cortada, mesmo com texto parcial: nada é salvo
  a.estado.modo = 'limite';
  const limite = await nova();
  assert.equal(limite.erroCodigo, 'saida_incompleta');
  assert.equal(limite.resultado.diagnostico[0].finishReason, 'length');
  assert.equal(a.geracao().length, 3);
  // Tempo limite: três tentativas, sem salvar nada
  a.estado.modo = 'lento';
  const lento = await nova();
  assert.equal(lento.erroCodigo, 'timeout_provedor');
  assert.equal(a.geracao().length, 6);
  assert.equal(lento.resultado.diagnostico.length, 3);
  assert.ok(lento.resultado.diagnostico.every((x: any) => x.statusHttp === null && x.codigo === 'timeout_provedor'));
  // Cancelamento durante a chamada
  const g = await a.gerar(['v1'], randomUUID(), { novaVersao: true });
  const id = g.resposta.dados.trabalhos[0].id;
  await a.ate(() => a.geracao().length === 7);
  await a.api(`/api/trabalhos/${id}/cancelar`, {});
  const cancelado = await a.terminal(id);
  assert.equal(cancelado.estado, 'cancelado');
  // O resumo válido anterior continua intacto e visível.
  const resumo = await a.api('/api/biblioteca/v1/resumo');
  assert.equal(resumo.dados.texto, 'RESUMO-FINAL-CONTROLADO');
  assert.equal(resumo.dados.estado, 'pronto');
  const h = await a.api('/api/resumos/v1');
  assert.equal(h.dados.versoes.filter((v: any) => v.estado === 'pronto').length, 1);
  assert.equal(h.dados.versoes.filter((v: any) => v.estado === 'erro').length, 4, 'vazio, limite, tempo limite e cancelado');
});

test('11. diagnóstico registra metadados técnicos, sem conteúdo pessoal nem credenciais', async t => {
  const a = await ambiente(t);
  const registros: Array<{ nivel: string; contexto: any }> = [];
  const registrar = (nivel: string) => (_m: string, contexto?: Record<string, unknown>) => { registros.push({ nivel, contexto }); };
  const registrador: Registrador = { debug: registrar('debug'), info: registrar('info'), aviso: registrar('aviso'), erro: registrar('erro') };
  const cliente = new ClienteProvedor((url, op) => fetch(`${a.urlMock}${new URL(String(url)).pathname}`, op), registrador);
  const c = validarConfig(a.config({ raciocinio: 'desativar', prompt: 'INSTRUCOES-PRIVADAS: {transcricao}' }));
  const concluir = () => cliente.completar(c, 'CHAVE-FICTICIA-DE-TESTE', 'TRANSCRICAO-PRIVADA-DO-USUARIO', AbortSignal.timeout(5000), () => {});

  const ok = await concluir();
  assert.equal(ok.texto, 'RESUMO-FINAL-CONTROLADO');
  a.estado.modo = 'erro400';
  await assert.rejects(concluir(), { codigo: 'requisicao_provedor_invalida' });
  // Recusa do contrato embutida no erro do destino principal (fallback): uma única chamada.
  a.estado.modo = 'recusa-contrato-500';
  const antes = a.geracao().length;
  await assert.rejects(concluir(), { codigo: 'raciocinio_nao_suportado' });
  assert.equal(a.geracao().length, antes + 1);
  a.estado.modo = 'texto';

  // Pelo aplicativo: o resultado do trabalho também só traz metadados.
  await a.fonte('v1', 'TRANSCRICAO-PRIVADA-DO-USUARIO');
  await a.api('/api/resumos/configuracao', a.config({ raciocinio: 'desativar', prompt: 'INSTRUCOES-PRIVADAS: {transcricao}', apiKey: 'CHAVE-FICTICIA-DE-TESTE' }));
  const g = await a.gerar();
  const fim = await a.terminal(g.resposta.dados.trabalhos[0].id);
  assert.equal(fim.estado, 'concluido');

  const texto = JSON.stringify({ registros, diagnostico: fim.resultado.diagnostico, resultado: fim.resultado, erro: fim.erro });
  for (const segredo of ['TRANSCRICAO-PRIVADA', 'INSTRUCOES-PRIVADAS', 'CHAVE-FICTICIA-DE-TESTE', 'RACIOCINIO-PRIVADO', 'RESUMO-FINAL-CONTROLADO', 'CORPO-PRIVADO-DO-PROVEDOR']) {
    assert.ok(!texto.includes(segredo), `o diagnóstico não pode conter: ${segredo}`);
  }
  // Metadados técnicos presentes e corretos.
  const d = ok.diagnostico;
  assert.equal(d.provedor, 'compativel');
  assert.equal(d.modelo, 'pool-ok');
  assert.equal(d.preferencia, 'desativar');
  assert.equal(d.preferenciaConfirmada, true);
  assert.equal(d.tentativa, 1);
  assert.equal(d.statusHttp, 200);
  assert.equal(d.finishReason, 'stop');
  assert.equal(d.temTexto, true);
  assert.equal(d.tamanhoTexto, Buffer.byteLength('RESUMO-FINAL-CONTROLADO'));
  assert.equal(d.temRaciocinio, false);
  assert.equal(d.tamanhoRaciocinio, 0);
  assert.deepEqual(d.usoInformado, { entrada: 31, saida: 7 });
  assert.equal(d.versaoProxy, '1.114.2');
  assert.equal(d.correlacaoId, 'call-lab-1');
  assert.deepEqual(d.destino, { id: 'id-1', nome: 'nvidia_nim/nemotron-lab', grupo: 'pool-ok' });
  assert.equal(d.retentativas, 0);
  assert.equal(d.fallbacks, 0);
  assert.equal(d.resultado, 'texto');
  assert.equal(d.codigo, null);
  assert.equal(typeof d.duracaoMs, 'number');
  // Registro: uma linha por chamada, com nível conforme o resultado.
  assert.deepEqual(registros.map(r => r.nivel), ['info', 'aviso', 'aviso']);
  assert.equal(registros[1]!.contexto.codigo, 'requisicao_provedor_invalida');
  assert.equal(registros[1]!.contexto.statusHttp, 400);
  assert.equal(registros[2]!.contexto.codigo, 'raciocinio_nao_suportado');
  assert.equal(registros[2]!.contexto.statusHttp, 500);
  // A chave do provedor nunca aparece em cabeçalho registrado no diagnóstico.
  assert.equal(JSON.stringify(fim.resultado.diagnostico).includes('Bearer'), false);
});
