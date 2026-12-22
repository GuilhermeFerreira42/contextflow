/**
 * Streaming visual da geração de resumo (SPEC 2026-12-21).
 *
 * Provedor HTTP controlado que envia SSE em pedaços pequenos (cortando linha,
 * evento e caractere UTF-8), segura a resposta em pontos escolhidos e permite
 * derrubar a conexão no meio do fluxo. Dados descartáveis em `testes/.tmp`.
 * Nenhum serviço, modelo ou chave real.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { criarAplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { RepositorioTranscricoesSqlite } from '../../src/motor/src/persistencia/repositorio-transcricoes.ts';
import { arquivoRegistroChamadas } from '../../src/motor/src/modulos/resumos/registro.ts';

const tmp = fileURLToPath(new URL('../.tmp/', import.meta.url));
mkdirSync(tmp, { recursive: true });
const esperar = (ms: number) => new Promise(ok => setTimeout(ok, ms));

type Modo = 'fluxo' | 'json' | 'so-raciocinio' | 'vazio' | 'limite' | 'recusa' | 'ferramenta' | 'invalido' | 'erro400' | 'erro503' | 'lento';
interface Pedido { metodo: string; caminho: string; corpo: any }
interface Previa {
  ativa: boolean; versao?: number; semMudanca?: boolean; trabalhoId?: string; videoId?: string; etapa?: string;
  parte?: number | null; total?: number | null; final?: boolean; modo?: string; inicioEtapa?: number;
  trecho?: string; texto?: string | null; fluxo?: boolean | null;
}

async function ambiente(t: { after: (fn: () => Promise<void>) => void }, op: { salvar?: string } = {}) {
  const pasta = mkdtempSync(join(tmp, 'fluxo-'));
  const pedidos: Pedido[] = [];
  const estado = {
    modo: 'fluxo' as Modo,
    raciocinio: 'RACIOCINIO-PRIVADO-DO-PROVEDOR',
    /** Campo do delta em que o raciocínio vem (provedores usam um ou outro). */
    campoRaciocinio: 'reasoning_content' as 'reasoning_content' | 'reasoning',
    texto: 'Resumo final em português: ção, coração e café.',
    uso: true,
    /** Segura a resposta depois do raciocínio. */
    segurar: false,
    /** Segura a resposta depois do primeiro pedaço do texto. */
    segurarNoTexto: false,
    /** Bytes por pedaço escrito no fluxo. */
    corte: 7,
    /** Derruba a conexão depois do primeiro pedaço do texto da primeira chamada. */
    cortarConexao: false,
    tentativas: 0,
    /** Conexões fechadas antes de o provedor terminar de enviar. */
    interrompidas: 0,
    /** Pontos de espera que já foram liberados antes de chegarem. */
    solturas: 0,
  };
  const pendentes: Array<() => void> = [];
  // Cada liberação é consumida por uma espera: a que já está pendente ou a próxima.
  const soltar = (quantas = 1) => {
    const fila = pendentes.splice(0, quantas);
    for (const ok of fila) ok();
    estado.solturas += quantas - fila.length;
  };
  const liberar = () => { estado.segurar = false; estado.segurarNoTexto = false; soltar(10); };

  const mock = createServer(async (req, res) => {
    const partes: Buffer[] = [];
    for await (const p of req) partes.push(Buffer.from(p));
    const corpo = partes.length ? JSON.parse(Buffer.concat(partes).toString()) : null;
    pedidos.push({ metodo: req.method ?? 'GET', caminho: req.url ?? '', corpo });
    let terminou = false;
    res.on('close', () => { if (!terminou) estado.interrompidas++; for (const ok of pendentes.splice(0)) ok(); });
    const responder = (status: number, json: unknown) => { terminou = true; res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
    if (req.method === 'GET') return responder(200, { data: [{ id: 'pool-ok' }] });

    const chamada = ++estado.tentativas;
    const modo = estado.modo;
    const seguro = async (): Promise<boolean> => {
      if (estado.solturas === 0) await new Promise<void>(ok => { pendentes.push(ok); });
      else estado.solturas--;
      return !res.writableEnded && !res.destroyed;
    };
    if (modo === 'erro400') return responder(400, { error: { message: 'CORPO-PRIVADO-DO-PROVEDOR', code: '400' } });
    if (modo === 'erro503') return responder(503, { error: { message: 'CORPO-PRIVADO-DO-PROVEDOR' } });
    if (modo === 'lento') { await seguro(); return; }
    if (modo === 'json') {
      // Provedor que ignora `stream: true`: JSON de sempre, enviado em duas partes.
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"id":"json-1","model":"pool-ok","choices":[{"index":0,"message":{"role":"assistant","content":');
      if (!await seguro()) return;
      terminou = true;
      res.end(`"${estado.texto}","reasoning_content":null},"finish_reason":"stop"}],"usage":{"prompt_tokens":31,"completion_tokens":7}}`);
      return;
    }

    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', 'x-litellm-version': '1.114.2' });
    const ev = (json: unknown) => `data: ${JSON.stringify(json)}\n\n`;
    const pedaco = (campos: Record<string, unknown>, finish: string | null = null) =>
      ev({ id: 'fluxo-1', model: 'pool-ok', object: 'chat.completion.chunk', choices: [{ index: 0, delta: campos, finish_reason: finish }] });
    const raciocinio = estado.raciocinio ? `${estado.raciocinio}-${chamada}` : '';
    const texto = `${estado.texto}-${chamada}`;
    /** Envia em pedaços de `estado.corte` bytes: corta linha, evento e caractere UTF-8. */
    const enviar = async (fluxo: string): Promise<boolean> => {
      const bytes = Buffer.from(fluxo, 'utf8');
      for (let i = 0; i < bytes.length; i += estado.corte) {
        if (res.writableEnded || res.destroyed) return false;
        res.write(bytes.subarray(i, i + estado.corte));
        // Deixa o motor ler em andamento, com os pedaços já cortados.
        if (i % (estado.corte * 9) === 0) await esperar(1);
      }
      return true;
    };
    let fluxo = '';
    if (modo === 'so-raciocinio') fluxo = pedaco({ role: 'assistant', reasoning_content: raciocinio }) + pedaco({}, 'stop');
    else if (modo === 'vazio') fluxo = pedaco({ role: 'assistant' }) + pedaco({}, 'stop');
    else if (modo === 'limite') fluxo = pedaco({ role: 'assistant', content: 'TEXTO-CORTADO' }) + pedaco({}, 'length');
    else if (modo === 'recusa') fluxo = pedaco({ role: 'assistant', refusal: 'Não posso resumir este conteúdo.' }) + pedaco({}, 'content_filter');
    else if (modo === 'ferramenta') fluxo = pedaco({ role: 'assistant', tool_calls: [{ index: 0, id: 'x', function: { name: 'buscar' } }] }) + pedaco({}, 'tool_calls');
    else if (modo === 'invalido') fluxo = 'data: {evento quebrado\n\n';
    else {
      const cortar = estado.cortarConexao && chamada === 1;
      // 1) Raciocínio em dois pedaços (e um delta de texto vazio, como provedores reais mandam).
      const campo = estado.campoRaciocinio;
      if (!await enviar(pedaco({ role: 'assistant' })
        + pedaco({ [campo]: raciocinio.slice(0, 12) }) + pedaco({ [campo]: raciocinio.slice(12) })
        + pedaco({ content: '' }))) return;
      if (estado.segurar && !cortar && !await seguro()) return;
      // 2) Primeiro pedaço do texto final.
      if (!await enviar(pedaco({ content: texto.slice(0, 5) }))) return;
      if (cortar) {
        // Rede caiu no meio do fluxo: o motor lê o que já veio e a leitura falha.
        res.destroy();
        return;
      }
      if (estado.segurarNoTexto && !await seguro()) return;
      // 3) Resto do texto, fim e uso.
      fluxo = pedaco({ content: texto.slice(5) }) + pedaco({}, 'stop');
      if (estado.uso) fluxo += ev({ id: 'fluxo-1', model: 'pool-ok', choices: [], usage: { prompt_tokens: 31, completion_tokens: 7 } });
    }
    if (!await enviar(fluxo + 'data: [DONE]\n\n')) return;
    terminou = true;
    res.end();
  });
  await new Promise<void>(ok => mock.listen(0, '127.0.0.1', ok));
  const urlMock = `http://127.0.0.1:${(mock.address() as { port: number }).port}`;
  const app = criarAplicacao(carregarConfig({
    CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste',
    ...(op.salvar === undefined ? {} : { CONTEXTFLOW_SALVAR_RACIOCINIO: op.salvar }),
  }), { httpIA: (entrada, opcoes) => fetch(`${urlMock}${new URL(String(entrada)).pathname}`, opcoes) });
  app.iniciarPersistencia();
  await new Promise<void>(ok => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${(app.servidor.address() as { port: number }).port}`;
  t.after(async () => { liberar(); await app.encerrar(); mock.closeAllConnections(); await new Promise<void>(ok => mock.close(() => ok())); });

  const api = async (caminho: string, corpo?: unknown) => {
    const res = await fetch(base + caminho, { method: corpo === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    return { status: res.status, ...await res.json() as any };
  };
  const config = (extra: Record<string, unknown> = {}) => ({ provedor: 'compativel', modelo: 'pool-ok', baseUrl: urlMock,
    prompt: 'Resuma sem inventar: {transcricao}', versaoPrompt: 'v1', contexto: 2048, maxSaida: 128,
    concorrencia: 1, timeoutSegundos: 5, ...extra });
  const fonte = async (id = 'v1', texto = 'Fonte de teste. Segunda frase da fonte.') => {
    if (!app.banco.db.prepare('SELECT 1 FROM videos WHERE id=?').get(id)) app.banco.db.prepare(`INSERT INTO videos
      (id,youtube_id,titulo,duracao_segundos,url,estado,criado_em,atualizado_em) VALUES(?,?,?,120,?,'pronto','2026','2026')`).run(id, id.padEnd(11, 'x'), `Vídeo ${id}`, `https://youtu.be/${id.padEnd(11, 'x')}`);
    await new RepositorioTranscricoesSqlite(app.banco.db).salvar({ videoId: id, idioma: 'pt', origem: 'manual', estado: 'pronta', atualizadoEm: new Date().toISOString(), segmentos: [{ inicioMs: 0, fimMs: 4000, texto }] });
  };
  const gerar = async (ids = ['v1'], opcoes: { novaVersao?: boolean } = {}) => {
    const entrada = { videoIds: ids, ...(opcoes.novaVersao ? { novaVersao: true } : {}) };
    const estimativa = await api('/api/resumos/estimar', entrada);
    assert.equal(estimativa.status, 200);
    return api('/api/resumos/gerar', { ...entrada, confirmarCusto: true, chaveRequisicao: randomUUID(), assinaturaEstimativa: estimativa.dados.assinaturaEstimativa });
  };
  const terminal = async (id: string) => {
    const fim = Date.now() + 30000;
    while (Date.now() < fim) {
      const r = await api(`/api/trabalhos/${id}`);
      if (['concluido', 'falhou', 'cancelado'].includes(r.dados.estado)) return r.dados;
      await esperar(25);
    }
    throw new Error('Trabalho não terminou no prazo do teste.');
  };
  const previa = async (id: string, desde?: number) =>
    (await api(`/api/trabalhos/${id}/previa${desde === undefined ? '' : `?desde=${desde}`}`)).dados as Previa;
  /** Lê a prévia até a condição ser satisfeita (a publicação é limitada a 100 ms). */
  const previaAte = async (id: string, condicao: (p: Previa) => boolean, ms = 10000) => {
    const fim = Date.now() + ms;
    for (;;) {
      const p = await previa(id);
      if (p.ativa && condicao(p)) return p;
      if (Date.now() > fim) throw new Error(`Prévia não chegou ao estado esperado: ${JSON.stringify(p)}`);
      await esperar(20);
    }
  };
  const ate = async (condicao: () => boolean, ms = 5000) => {
    const fim = Date.now() + ms;
    while (!condicao()) { if (Date.now() > fim) throw new Error('Condição não satisfeita no prazo do teste.'); await esperar(20); }
  };
  /** Tudo o que está em qualquer tabela do banco, como texto. */
  const varrer = async () => {
    const tabelas = (app.banco.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as unknown as { name: string }[]).map(l => l.name);
    const partes: string[] = [];
    for (const tabela of tabelas) partes.push(JSON.stringify(app.banco.db.prepare(`SELECT * FROM "${tabela}"`).all()));
    return partes.join('\n');
  };
  /** Tabelas cujo conteúdo contém o texto. */
  const tabelasCom = async (texto: string) => {
    const tabelas = (app.banco.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as unknown as { name: string }[]).map(l => l.name);
    return tabelas.filter(tabela => JSON.stringify(app.banco.db.prepare(`SELECT * FROM "${tabela}"`).all()).includes(texto));
  };
  return { app, pasta, base, urlMock, api, config, fonte, gerar, terminal, previa, previaAte, ate, varrer, tabelasCom, soltar, liberar,
    pedidos, estado, geracao: () => pedidos.filter(p => p.metodo === 'POST') };
}

const CHAVES_DO_CORPO = ['max_tokens', 'messages', 'model', 'stream'];

test('1. fluxo com cortes: resumo salvo, raciocínio separado, uso quando informado', async t => {
  const a = await ambiente(t);
  await a.fonte('v1');
  await a.api('/api/resumos/configuracao', a.config());
  const g = await a.gerar();
  const fim = await a.terminal(g.dados.trabalhos[0].id);
  assert.equal(fim.estado, 'concluido');
  assert.equal(fim.progresso, null, 'resumo concluído não vira 100%');
  // O texto tem acento e ç: os pedaços de 7 bytes cortam caracteres UTF-8.
  assert.equal((await a.api('/api/biblioteca/v1/resumo')).dados.texto, `${a.estado.texto}-1`);
  const p = a.geracao()[0]!;
  assert.equal(p.corpo.stream, true, 'o pedido pede fluxo');
  assert.deepEqual(Object.keys(p.corpo).sort(), CHAVES_DO_CORPO, 'nenhum parâmetro novo no corpo');
  assert.deepEqual(fim.resultado.uso, { entrada: 31, saida: 7, chamadas: 1, aproximado: false });
  const d = fim.resultado.diagnostico[0];
  assert.deepEqual(d.usoInformado, { entrada: 31, saida: 7 });
  assert.equal(d.temRaciocinio, true);
  assert.equal(d.tamanhoRaciocinio, Buffer.byteLength(`${a.estado.raciocinio}-1`), 'o raciocínio não entra duas vezes');
  assert.equal(d.temTexto, true);
  assert.equal(d.resultado, 'texto');
  assert.equal(d.codigo, null);
  assert.deepEqual(d.formato.chaves, ['id', 'model', 'object', 'choices', 'usage']);
  assert.deepEqual(d.formato.mensagem, ['role', 'reasoning_content', 'content']);
  assert.equal(d.formato.modeloRespondido, 'pool-ok');

  // Sem uso informado no fluxo, e com o raciocínio no campo alternativo
  // (`reasoning`): estimativa, e o diagnóstico diz que o uso não veio.
  a.estado.uso = false;
  a.estado.campoRaciocinio = 'reasoning';
  const g2 = await a.gerar(['v1'], { novaVersao: true });
  const fim2 = await a.terminal(g2.dados.trabalhos[0].id);
  assert.equal(fim2.estado, 'concluido');
  assert.equal(fim2.resultado.uso.aproximado, true);
  assert.equal(fim2.resultado.uso.chamadas, 1);
  assert.equal(fim2.resultado.uso.saida, Buffer.byteLength(`${a.estado.texto}-2`));
  assert.deepEqual(fim2.resultado.diagnostico[0].usoInformado, { entrada: null, saida: null });
  assert.equal(fim2.resultado.diagnostico[0].formato.chaves.includes('usage'), false);
  assert.equal(fim2.resultado.diagnostico[0].temRaciocinio, true);
  assert.equal(fim2.resultado.diagnostico[0].tamanhoRaciocinio, Buffer.byteLength(`${a.estado.raciocinio}-2`));
  assert.deepEqual(fim2.resultado.diagnostico[0].formato.mensagem, ['role', 'reasoning', 'content']);
  assert.equal((await a.api('/api/biblioteca/v1/resumo')).dados.texto, `${a.estado.texto}-2`);
});

test('2. classes e erros preservados no fluxo; HTTP 200 sem texto final não se repete', async t => {
  const casos: Array<[Modo, string, number, string]> = [
    ['so-raciocinio', 'resumo_so_raciocinio', 1, 'so_raciocinio'],
    ['vazio', 'resumo_vazio', 1, 'vazia'],
    ['limite', 'saida_incompleta', 1, 'limite'],
    ['recusa', 'resumo_recusado', 1, 'recusada'],
    ['ferramenta', 'resposta_invalida', 1, 'ferramenta'],
    ['invalido', 'resposta_invalida', 1, 'falha'],
    ['erro400', 'requisicao_provedor_invalida', 1, 'falha'],
    ['erro503', 'provedor_indisponivel', 3, 'falha'],
    ['lento', 'timeout_provedor', 3, 'falha'],
  ];
  for (const [modo, codigo, chamadas, resultado] of casos) {
    const a = await ambiente(t);
    await a.fonte('v1');
    await a.api('/api/resumos/configuracao', a.config({ timeoutSegundos: 1 }));
    a.estado.modo = modo;
    const g = await a.gerar();
    const id = g.dados.trabalhos[0].id;
    const fim = await a.terminal(id);
    assert.equal(fim.estado, 'falhou', modo);
    assert.equal(fim.erroCodigo, codigo, modo);
    assert.equal(a.geracao().length, chamadas, `${modo}: quantidade de chamadas`);
    assert.equal((await a.api('/api/biblioteca/v1/resumo')).dados.texto, null, `${modo}: nada salvo`);
    assert.deepEqual(await a.previa(id), { ativa: false }, `${modo}: prévia removida`);
    const ultimo = fim.resultado.diagnostico.at(-1);
    assert.equal(ultimo.codigo, codigo, modo);
    assert.equal(ultimo.resultado, resultado, modo);
    if (modo === 'so-raciocinio') {
      assert.equal(ultimo.temRaciocinio, true);
      assert.equal(ultimo.temTexto, false);
      assert.match(fim.erro, /apenas raciocínio/);
    }
    if (modo === 'erro503' || modo === 'lento') assert.equal(fim.resultado.diagnostico.length, 3, `${modo}: uma entrada por tentativa`);
  }
});

test('3. cancelar interrompe a leitura do fluxo e limpa a prévia', async t => {
  const a = await ambiente(t);
  await a.fonte('v1');
  await a.api('/api/resumos/configuracao', a.config());
  a.estado.segurarNoTexto = true;
  const g = await a.gerar();
  const id = g.dados.trabalhos[0].id;
  const p = await a.previaAte(id, x => x.modo === 'escrevendo');
  assert.equal(p.final, true);
  assert.equal(p.texto, 'Resum', 'só o que o provedor já escreveu');
  assert.equal(p.trecho, 'Resum', 'o raciocínio saiu quando o texto começou');
  assert.equal(p.fluxo, true);
  assert.equal(a.estado.interrompidas, 0);

  const cancelado = await a.api(`/api/trabalhos/${id}/cancelar`, { chaveRequisicao: randomUUID() });
  assert.equal(cancelado.status, 202);
  const fim = await a.terminal(id);
  assert.equal(fim.estado, 'cancelado');
  await a.ate(() => a.estado.interrompidas === 1);
  assert.deepEqual(await a.previa(id), { ativa: false });
  assert.equal((await a.api('/api/biblioteca/v1/resumo')).dados.texto, null);
  const hist = await a.api('/api/resumos/v1');
  assert.equal(hist.dados.versoes[0].estado, 'erro');
  assert.equal(hist.dados.versoes[0].erro, 'Geração cancelada.');
});

test('4. retentativa limpa a prévia da tentativa anterior', async t => {
  const a = await ambiente(t);
  await a.fonte('v1');
  await a.api('/api/resumos/configuracao', a.config());
  a.estado.cortarConexao = true;
  a.estado.segurar = true;
  a.estado.segurarNoTexto = true;
  const g = await a.gerar();
  const id = g.dados.trabalhos[0].id;

  // Segunda tentativa, ainda no raciocínio: só o raciocínio dela aparece.
  const pensando = await a.previaAte(id, x => a.estado.tentativas === 2 && x.modo === 'pensando' && x.trecho === `${a.estado.raciocinio}-2`);
  assert.equal(pensando.texto, '', 'o texto da primeira tentativa não sobrou');
  a.soltar();
  const escrevendo = await a.previaAte(id, x => x.modo === 'escrevendo');
  assert.equal(escrevendo.texto, 'Resum', 'o texto não foi duplicado');
  assert.equal(escrevendo.trecho, 'Resum');
  a.liberar();
  const fim = await a.terminal(id);
  assert.equal(fim.estado, 'concluido');
  assert.equal(a.geracao().length, 2);
  assert.equal((await a.api('/api/biblioteca/v1/resumo')).dados.texto, `${a.estado.texto}-2`);
  // A falha da primeira tentativa fica no registro de chamadas; o resultado do
  // trabalho traz só a chamada que produziu o resumo.
  const linhas = readFileSync(arquivoRegistroChamadas(a.pasta), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual(linhas.map(l => l.codigo), ['rede_provedor', null]);
  assert.equal(linhas[0].statusHttp, 200, 'a resposta havia chegado; a conexão caiu no meio do fluxo');
  assert.equal(fim.resultado.diagnostico.length, 1);
  assert.equal(fim.resultado.diagnostico[0].resultado, 'texto');
  assert.deepEqual(await a.previa(id), { ativa: false });
});

test('5. provedor sem raciocínio e sem streaming: situação honesta, nada inventado', async t => {
  // (a) Em fluxo, sem raciocínio: antes do texto, só a etapa e o tempo.
  const a = await ambiente(t);
  await a.fonte('v1');
  await a.api('/api/resumos/configuracao', a.config());
  a.estado.raciocinio = '';
  a.estado.segurar = true;
  a.estado.segurarNoTexto = true;
  const g = await a.gerar();
  const id = g.dados.trabalhos[0].id;
  const antes = await a.previaAte(id, x => a.estado.tentativas === 1 && x.modo === 'gerando');
  assert.equal(antes.etapa, 'Gerando resumo');
  assert.equal(antes.trecho, '', 'sem raciocínio, nada é inventado');
  assert.equal(antes.texto, '');
  assert.equal(antes.fluxo, null, 'antes do primeiro conteúdo, nada é mostrado');
  a.soltar();
  const durante = await a.previaAte(id, x => x.modo === 'escrevendo');
  assert.equal(durante.texto, 'Resum');
  assert.equal(durante.trecho, 'Resum');
  a.liberar();
  assert.equal((await a.terminal(id)).estado, 'concluido');

  // (b) Sem streaming: o provedor ignora `stream: true` e responde JSON.
  const b = await ambiente(t);
  await b.fonte('v1');
  await b.api('/api/resumos/configuracao', b.config());
  b.estado.modo = 'json';
  b.estado.segurar = true; // segura a resposta no meio do corpo JSON
  const g2 = await b.gerar();
  const id2 = g2.dados.trabalhos[0].id;
  const p = await b.previaAte(id2, x => b.estado.tentativas === 1 && x.modo === 'gerando');
  assert.equal(p.trecho, '');
  assert.equal(p.texto, '');
  assert.equal(p.fluxo, null, 'JSON não é fluxo: nada de texto antes de pronto');
  assert.equal((await b.api('/api/biblioteca/v1/resumo')).dados.texto, null, 'nada antes de pronto');
  assert.equal(b.geracao()[0]!.corpo.stream, true);
  b.liberar();
  const fim = await b.terminal(id2);
  assert.equal(fim.estado, 'concluido');
  assert.equal((await b.api('/api/biblioteca/v1/resumo')).dados.texto, b.estado.texto);
  assert.equal(fim.resultado.diagnostico[0].formato.chaves.includes('usage'), true, 'JSON é lido como JSON');
  assert.deepEqual(await b.previa(id2), { ativa: false });
});

test('6. contrato da prévia: campos, semMudanca, 404 e trabalho que não é resumo', async t => {
  const a = await ambiente(t);
  await a.fonte('v1');
  await a.api('/api/resumos/configuracao', a.config());
  assert.equal((await a.api('/api/trabalhos/nao-existe/previa')).status, 404);
  a.estado.segurar = true;
  const g = await a.gerar();
  const id = g.dados.trabalhos[0].id;
  const p = await a.previaAte(id, x => x.modo === 'pensando' && x.trecho === `${a.estado.raciocinio}-1`);
  const emAndamento = (await a.api('/api/resumos/v1')).dados.versoes.find((v: any) => v.id !== null);
  assert.equal(emAndamento.estado, 'processando');
  assert.equal(emAndamento.trabalhoId, id, 'a versão em andamento aponta para o trabalho');
  assert.equal((await a.api('/api/resumos/v1')).dados.versoes.find((v: any) => v.id === null).trabalhoId, null, 'linha legada não inventa trabalho');
  assert.deepEqual(Object.keys(p).sort(), ['ativa', 'etapa', 'final', 'fluxo', 'inicioEtapa', 'modo', 'parte', 'texto', 'total', 'trabalhoId', 'trecho', 'versao', 'videoId']);
  assert.equal(p.ativa, true);
  assert.equal(p.trabalhoId, id);
  assert.equal(p.videoId, 'v1');
  assert.equal(p.etapa, 'Gerando resumo');
  assert.equal(p.parte, null);
  assert.equal(p.total, null);
  assert.equal(p.final, true);
  assert.equal(p.modo, 'pensando');
  assert.equal(p.fluxo, true);
  assert.equal(p.texto, '');
  assert.ok(Math.abs(Date.now() - (p.inicioEtapa ?? 0)) < 15000, 'inicioEtapa é o começo da chamada');

  const mesma = await a.previa(id, p.versao);
  assert.deepEqual(mesma, { ativa: true, versao: p.versao, semMudanca: true }, 'semMudanca não repete o texto');
  const antiga = await a.previa(id, 0);
  assert.equal(antiga.semMudanca, undefined);
  assert.equal(antiga.trecho, p.trecho);
  const invalido = await a.previa(id, -1);
  assert.equal(invalido.semMudanca, undefined, 'desde inválido é ignorado');

  a.liberar();
  await a.terminal(id);
  assert.deepEqual(await a.previa(id), { ativa: false });
  const pronta = (await a.api('/api/resumos/v1')).dados.versoes.find((v: any) => v.id !== null);
  assert.equal(pronta.estado, 'pronto');
  assert.equal(pronta.trabalhoId, id);

  const importacao = await a.api('/api/trabalhos', { tipo: 'importar-video', escopo: { url: 'https://youtu.be/aaaaaaaaaaa', chaveRequisicao: randomUUID() } });
  assert.equal(importacao.status, 202);
  assert.deepEqual(await a.previa(importacao.dados.id), { ativa: false });
});

test('7. partes: a faixa mostra a parte; o resumo parcial da parte nunca é o resumo final', async t => {
  const a = await ambiente(t);
  const fonte = Array.from({ length: 40 }, (_, i) => `Frase ${i} da transcrição com texto suficiente para dividir em partes.`).join(' ');
  await a.fonte('v1', fonte);
  await a.api('/api/resumos/configuracao', a.config());
  const estimativa = await a.api('/api/resumos/estimar', { videoIds: ['v1'] });
  const total = estimativa.dados.itens[0].partes as number;
  assert.ok(total >= 2, `a fonte precisa de pelo menos duas partes (${total})`);
  a.estado.segurar = true;
  a.estado.segurarNoTexto = true;
  const g = await a.gerar();
  const id = g.dados.trabalhos[0].id;
  a.soltar(); // passa o ponto do raciocínio da primeira parte
  for (let chamada = 1; chamada <= total + 1; chamada++) {
    const p = await a.previaAte(id, x => a.estado.tentativas === chamada && x.modo === 'escrevendo');
    if (chamada <= total) {
      assert.equal(p.parte, chamada);
      assert.equal(p.total, total);
      assert.equal(p.final, false);
      assert.equal(p.etapa, `Resumindo parte ${chamada}/${total}`);
      assert.equal(p.texto, null, 'o texto da parte não vai para o RESUMO');
      assert.equal(p.trecho, 'Resum', 'a faixa mostra o trecho da parte');
    } else {
      assert.equal(p.final, true);
      assert.equal(p.parte, null);
      assert.equal(p.total, null);
      assert.equal(p.etapa, 'Consolidando resumo');
      assert.equal(p.texto, 'Resum');
      assert.equal((await a.api('/api/biblioteca/v1/resumo')).dados.texto, null, 'nada salvo antes de pronto');
      assert.equal(JSON.stringify((await a.api('/api/resumos/v1')).dados).includes(a.estado.texto), false, 'as partes não viraram versão');
    }
    a.soltar(2); // o ponto do texto desta chamada e o do raciocínio da próxima
  }
  a.liberar();
  const fim = await a.terminal(id);
  assert.equal(fim.estado, 'concluido');
  assert.equal((await a.api('/api/biblioteca/v1/resumo')).dados.texto, `${a.estado.texto}-${total + 1}`);
  assert.equal(a.geracao().length, total + 1);
  assert.deepEqual(await a.previa(id), { ativa: false });
});

test('8. nada da prévia vai para banco, histórico, Biblioteca ou registro de chamadas', async t => {
  const a = await ambiente(t);
  const raciocinio = 'RACIOCINIO-SECRETO-DA-PREVIA';
  const transcricao = 'TRANSCRICAO-PRIVADA-DO-USUARIO. Segunda frase da fonte.';
  a.estado.raciocinio = raciocinio;
  a.estado.segurar = true;
  await a.fonte('v1', transcricao);
  await a.api('/api/resumos/configuracao', a.config());
  const g = await a.gerar();
  const id = g.dados.trabalhos[0].id;
  const p = await a.previaAte(id, x => x.modo === 'pensando' && x.trecho === `${raciocinio}-1`);
  assert.equal(p.texto, '', 'o raciocínio não vira resumo');

  // Durante a geração: nem banco, nem histórico, nem Biblioteca, nem trabalho.
  assert.equal((await a.varrer()).includes(raciocinio), false, 'banco, durante a geração');
  assert.equal(JSON.stringify((await a.api('/api/biblioteca?limite=100')).dados).includes(raciocinio), false);
  assert.equal(JSON.stringify((await a.api('/api/resumos/v1')).dados).includes(raciocinio), false);
  assert.equal(JSON.stringify((await a.api(`/api/trabalhos/${id}`)).dados).includes(raciocinio), false);

  a.liberar();
  const fim = await a.terminal(id);
  assert.equal(fim.estado, 'concluido');
  assert.equal((await a.varrer()).includes(raciocinio), false, 'banco, depois de pronto');
  assert.deepEqual((await a.tabelasCom(a.estado.texto)).sort(), ['resumos', 'resumos_versoes'], 'o texto final só existe como resumo');
  const jsonl = readFileSync(arquivoRegistroChamadas(a.pasta), 'utf8');
  assert.equal(jsonl.includes(raciocinio), false, 'resumos.jsonl sem raciocínio');
  assert.equal(jsonl.includes(transcricao), false, 'resumos.jsonl sem transcrição');
  assert.equal(jsonl.includes(a.estado.texto), false, 'resumos.jsonl sem texto da resposta');
  assert.equal(jsonl.trim().split('\n').length, 1, 'uma linha por chamada');
  assert.equal(JSON.stringify((await a.api('/api/biblioteca?limite=100')).dados).includes(raciocinio), false);
  assert.equal(JSON.stringify((await a.api('/api/resumos/v1')).dados).includes(raciocinio), false);
  assert.equal(JSON.stringify((await a.api(`/api/trabalhos/${id}`)).dados).includes(raciocinio), false);
  assert.deepEqual(await a.previa(id), { ativa: false }, 'a prévia some quando termina');
  assert.equal((await a.api('/api/biblioteca/v1/resumo')).dados.texto, `${a.estado.texto}-1`);
});

test('9. a captura opcional continua separada e igual: só o raciocínio da resposta sem texto final', async t => {
  const a = await ambiente(t, { salvar: '1' });
  await a.fonte('v1');
  await a.api('/api/resumos/configuracao', a.config());
  a.estado.modo = 'so-raciocinio';
  const g = await a.gerar();
  const fim = await a.terminal(g.dados.trabalhos[0].id);
  assert.equal(fim.erroCodigo, 'resumo_so_raciocinio');
  const pastaLogs = join(a.pasta, 'logs');
  const arquivos = readdirSync(pastaLogs).filter(n => /^raciocinio-.*\.txt$/.test(n));
  assert.equal(arquivos.length, 1, 'um arquivo por chamada');
  assert.equal(readFileSync(join(pastaLogs, arquivos[0]!), 'utf8'), `${a.estado.raciocinio}-1`);
  assert.equal(readFileSync(arquivoRegistroChamadas(a.pasta), 'utf8').includes(a.estado.raciocinio), false);
  assert.equal((await a.api('/api/biblioteca/v1/resumo')).dados.texto, null);
});
