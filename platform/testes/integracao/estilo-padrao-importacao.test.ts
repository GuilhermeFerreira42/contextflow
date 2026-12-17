/**
 * Estilo padrão e escolha de estilo na importação
 * (SPEC f6-estilo-padrao-e-selecao-resumos, fatia 1 — motor).
 *
 * Provedor HTTP controlado e ingestão simulada: nenhum serviço, modelo ou
 * YouTube real. Cada teste usa uma pasta de dados descartável.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { criarAplicacao, type Aplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { ErroDominio } from '../../src/motor/src/nucleo/erros.ts';
import { listarEstilos } from '../../src/motor/src/modulos/resumos/estilos.ts';
import type { ExecutorYtdlp } from '../../src/motor/src/integracoes/ytdlp.ts';

const tmp = fileURLToPath(new URL('../.tmp/', import.meta.url));
mkdirSync(tmp, { recursive: true });
const esperar = (ms: number) => new Promise(ok => setTimeout(ok, ms));
const COMANDO = 'COMANDO-PERSONALIZADO: resuma sem inventar.\n\nTranscrição:\n{transcricao}';
/** Trecho próprio de cada preset (entre o cabeçalho comum e a fonte): identifica o estilo recebido pelo provedor. */
const MARCA_COMUM = 'Título: {titulo}. Canal: {canal}. Duração: {duracao}.\n';
const formatoDe = (instrucoes: string) =>
  instrucoes.slice(instrucoes.indexOf(MARCA_COMUM) + MARCA_COMUM.length, instrucoes.indexOf('\n\nTranscrição:'));
const PRESETS = listarEstilos().filter(e => e.instrucoes !== null).map(e => ({ id: e.id, formato: formatoDe(e.instrucoes!) }));
const estilosNoPrompt = (prompt: string) => [
  ...PRESETS.filter(p => prompt.includes(p.formato)).map(p => p.id),
  ...(prompt.includes('COMANDO-PERSONALIZADO') ? ['custom'] : []),
];

interface VideoFixture { semLegenda?: boolean; falhar?: boolean }
const VIDEOS: Record<string, VideoFixture> = {
  vidnorm0001: {},
  vidnorm0002: {},
  vidsemleg01: { semLegenda: true },
  vidfalha001: { falhar: true },
};

async function ambiente(t: { after: (fn: () => Promise<void>) => void }) {
  const pasta = mkdtempSync(join(tmp, 'estilo-padrao-'));
  const ref: { app?: Aplicacao } = {};
  const pedidos: Array<{ estilos: string[]; comando: boolean; fonte: string | null; segmentos: number }> = [];
  const pendentes: Array<() => void> = [];
  let aoChegar: (() => void) | null = null;
  const modo = {
    status: 200, texto: 'Resumo controlado.', segurar: false,
    /** Segura a ingestão simulada até `soltar()`; abortar (motor encerrando) solta com cancelamento. */
    espera(sinal?: AbortSignal): Promise<void> {
      if (!modo.segurar) return Promise.resolve();
      return new Promise<void>((ok, falhar) => {
        pendentes.push(ok);
        sinal?.addEventListener('abort', () => falhar(new ErroDominio('trabalho_cancelado', 'Importação cancelada.', 409)), { once: true });
        aoChegar?.(); aoChegar = null;
      });
    },
    soltar() { modo.segurar = false; for (const p of pendentes.splice(0)) p(); },
    esperarChegada: () => new Promise<void>(ok => { aoChegar = ok; }),
  };
  const mock = createServer(async (req, res) => {
    const partes: Buffer[] = [];
    for await (const p of req) partes.push(Buffer.from(p));
    const corpo = partes.length ? JSON.parse(Buffer.concat(partes).toString()) : null;
    if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"fixture"}]}'); return; }
    const prompt = String(corpo?.messages?.[0]?.content ?? '');
    // A fonte não é registrada: só o estilo detectado, o comando e a presença da transcrição.
    pedidos.push({
      estilos: estilosNoPrompt(prompt), comando: prompt.includes('COMANDO-PERSONALIZADO'),
      fonte: (prompt.match(/FONTE-RESOLVIDA-[\w-]+/) ?? [null])[0]!,
      segmentos: Number((ref.app?.banco.db.prepare('SELECT COUNT(*) n FROM segmentos').get() as { n: number } | undefined)?.n ?? 0),
    });
    res.writeHead(modo.status, { 'content-type': 'application/json' });
    if (modo.status !== 200) { res.end(JSON.stringify({ error: { message: 'Falha controlada.' } })); return; }
    res.end(JSON.stringify({ choices: [{ message: { content: modo.texto }, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 8 } }));
  });
  await new Promise<void>(ok => mock.listen(0, '127.0.0.1', ok));
  const urlMock = `http://127.0.0.1:${(mock.address() as { port: number }).port}`;

  const executor: ExecutorYtdlp = {
    async disponivel() { return { disponivel: true, versao: 'fixture', caminho: 'fixture' }; },
    async inspecionar(url, sinal) {
      const id = new URL(url).searchParams.get('v')!;
      await modo.espera(sinal);
      const item = VIDEOS[id];
      if (!item || item.falhar) throw new ErroDominio('video_indisponivel', 'Este vídeo não está disponível.', 502);
      return { id, titulo: `Vídeo ${id}`, canalId: 'canal-fixture', canalNome: 'Canal fixture', duracaoSegundos: 120,
        miniaturaUrl: null, publicadoEm: null, legendasManuais: [], legendasAutomaticas: ['pt'] };
    },
    async baixarLegenda(url, _idiomas, sinal) {
      const id = new URL(url).searchParams.get('v')!;
      await modo.espera(sinal);
      if (VIDEOS[id]?.semLegenda) return null;
      return { idioma: 'pt', origem: 'manual', segmentos: [{ inicioMs: 0, fimMs: 4000, texto: `FONTE-RESOLVIDA-${id}. Segunda frase da fonte.` }] };
    },
    async descobrirPlaylist(_url, aoItem) {
      aoItem({ youtubeId: 'vidnorm0001', titulo: 'Item 1', posicao: 0, playlistTitulo: 'Playlist fixture' });
      aoItem({ youtubeId: 'vidsemleg01', titulo: 'Item 2', posicao: 1 });
      aoItem({ youtubeId: 'vidnorm0002', titulo: 'Item 3', posicao: 2 });
      aoItem({ youtubeId: 'vidfalha001', titulo: 'Item 4', posicao: 3 });
    },
  };
  const criar = () => {
    const novo = criarAplicacao(carregarConfig({ CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste' }), {
      executorYtdlp: executor,
      httpIA: (entrada, opcoes) => fetch(`${urlMock}${new URL(String(entrada)).pathname}`, opcoes),
    });
    ref.app = novo;
    return novo;
  };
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
  t.after(async () => { modo.soltar(); await app.encerrar(); mock.closeAllConnections(); await new Promise<void>(ok => mock.close(() => ok())); });

  const api = async (caminho: string, corpo?: unknown, metodo?: string) => {
    const res = await fetch(base + caminho, { method: metodo ?? (corpo === undefined ? 'GET' : 'POST'),
      headers: { 'content-type': 'application/json' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    return { status: res.status, ...await res.json() as any };
  };
  const config = (extra: Record<string, unknown> = {}) => ({ provedor: 'compativel', modelo: 'fixture', baseUrl: urlMock,
    prompt: COMANDO, versaoPrompt: 'v1', contexto: 2048, maxSaida: 128, concorrencia: 1, timeoutSegundos: 5, ...extra });
  const criarTrabalho = (tipo: string, escopo: Record<string, unknown>) => api('/api/trabalhos', { tipo, escopo: { chaveRequisicao: randomUUID(), ...escopo } });
  const terminal = async (id: string) => {
    const fim = Date.now() + 20000;
    while (Date.now() < fim) {
      const r = await api(`/api/trabalhos/${id}`);
      if (['concluido', 'falhou', 'cancelado'].includes(r.dados.estado)) return r.dados;
      await esperar(30);
    }
    throw new Error('Trabalho não terminou no prazo do teste.');
  };
  const itens = async (pai: string) => {
    const todos: any[] = [];
    let cursor: string | null = null;
    do {
      const p = await api(`/api/trabalhos/${pai}/itens?limite=100${cursor ? '&cursor=' + cursor : ''}`);
      todos.push(...p.dados.itens); cursor = p.dados.proximoCursor;
    } while (cursor);
    return todos;
  };
  const contar = (sql: string, ...args: string[]) => Number((app.banco.db.prepare(sql).get(...args) as { n: number }).n);
  const trabalhosResumo = () => contar("SELECT COUNT(*) n FROM trabalhos WHERE tipo='gerar-resumo'");
  /** Estima e confirma uma geração manual com estilo explícito. */
  const gerar = async (videoId: string, estilo: string) => {
    const entrada = { videoIds: [videoId], estilo };
    const estimativa = await api('/api/resumos/estimar', entrada);
    const r = await api('/api/resumos/gerar', { ...entrada, confirmarCusto: true, chaveRequisicao: randomUUID(), assinaturaEstimativa: estimativa.dados.assinaturaEstimativa });
    return r.dados.trabalhos[0];
  };
  // `app` é um getter: `reiniciar` troca a aplicação, e quem usa `a.app` precisa da atual.
  return { get app() { return app; }, pasta, api, config, criarTrabalho, terminal, itens, contar, trabalhosResumo, gerar, pedidos, modo, reiniciar };
}

test('preferência: sem preferência usa Personalizado; Tópicos sobrevive a reinício; ID inválido é recusado; ID removido resolve para Personalizado', async t => {
  const a = await ambiente(t);
  // Instalação sem configuração nenhuma.
  assert.equal((await a.api('/api/resumos/configuracao')).dados.estiloPadrao, 'custom');
  // Configuração antiga, de cliente que não envia o campo.
  await a.api('/api/resumos/configuracao', a.config());
  assert.equal((await a.api('/api/resumos/configuracao')).dados.estiloPadrao, 'custom');
  assert.equal((await a.api('/api/configuracoes')).dados.estiloPadraoResumo, 'custom');
  // Salvar Tópicos só com o estilo.
  const salvo = await a.api('/api/resumos/configuracao', { somenteEstilo: true, estiloPadrao: 'bullets' });
  assert.equal(salvo.status, 200);
  assert.equal(salvo.dados.estiloPadrao, 'bullets');
  assert.equal(salvo.dados.configuracao.estiloPadrao, 'bullets');
  // Cliente antigo salvando a configuração inteira não apaga a preferência; o autosave do comando também não.
  await a.api('/api/resumos/configuracao', a.config({ modelo: 'fixture-2' }));
  await a.api('/api/resumos/configuracao', { somentePrompt: true, prompt: 'Comando novo {transcricao}' });
  assert.equal((await a.api('/api/resumos/configuracao')).dados.estiloPadrao, 'bullets');
  // Persistência em disco e após reiniciar o motor.
  const caminho = join(a.pasta, 'ia', 'config.json');
  assert.equal(JSON.parse(readFileSync(caminho, 'utf8')).estiloPadrao, 'bullets');
  await a.reiniciar();
  assert.equal((await a.api('/api/resumos/configuracao')).dados.estiloPadrao, 'bullets');
  assert.equal((await a.api('/api/configuracoes')).dados.estiloPadraoResumo, 'bullets');
  // ID explícito inválido: recusado, nada muda.
  for (const corpo of [{ somenteEstilo: true, estiloPadrao: 'nao-existe' }, { ...a.config(), estiloPadrao: 'nao-existe' }, { somenteEstilo: true, estiloPadrao: 7 }]) {
    const r = await a.api('/api/resumos/configuracao', corpo);
    assert.equal(r.status, 422, JSON.stringify(corpo));
    assert.equal(r.erro.codigo, 'validacao');
    assert.match(r.erro.mensagem, /Estilo de resumo inválido/);
  }
  assert.equal((await a.api('/api/resumos/configuracao')).dados.estiloPadrao, 'bullets');
  // Valor salvo que deixou de existir: Personalizado, sem erro.
  writeFileSync(caminho, JSON.stringify({ ...JSON.parse(readFileSync(caminho, 'utf8')), estiloPadrao: 'estilo-removido' }));
  await a.reiniciar();
  assert.equal((await a.api('/api/resumos/configuracao')).dados.estiloPadrao, 'custom');
});

test('sem provedor configurado: preferência e importação com resumo são recusadas antes de enfileirar; desmarcada, só ingere', async t => {
  const a = await ambiente(t);
  const pref = await a.api('/api/resumos/configuracao', { somenteEstilo: true, estiloPadrao: 'bullets' });
  assert.equal(pref.status, 422);
  assert.match(pref.erro.mensagem, /Salve primeiro o provedor e o modelo/);
  const comResumo = await a.criarTrabalho('importar-video', { url: 'https://youtu.be/vidnorm0001', resumirAoImportar: true, estilo: 'bullets' });
  assert.equal(comResumo.status, 412);
  assert.equal(comResumo.erro.codigo, 'provedor_nao_configurado');
  assert.equal(a.contar('SELECT COUNT(*) n FROM trabalhos'), 0);
  // Desmarcada, a importação segue apenas com ingestão.
  const semResumo = await a.criarTrabalho('importar-video', { url: 'https://youtu.be/vidnorm0001' });
  assert.equal(semResumo.status, 202);
  const fim = await a.terminal(semResumo.dados.id);
  assert.equal(fim.estado, 'concluido');
  assert.equal(fim.resultado.resumoAutomatico, undefined);
  assert.deepEqual(fim.resumosAutomaticos, []);
  await esperar(300);
  assert.equal(a.trabalhosResumo(), 0);
  assert.equal(a.pedidos.length, 0);
});

test('estimar e gerar: ausência de estilo é Personalizado mesmo com preferência salva; ID inválido é recusado antes de enfileirar', async t => {
  const a = await ambiente(t);
  await a.api('/api/resumos/configuracao', a.config());
  const imp = await a.criarTrabalho('importar-video', { url: 'https://youtu.be/vidnorm0001' });
  const videoId = (await a.terminal(imp.dados.id)).videoId;
  // A preferência global não muda o contrato legado: quem omite estilo recebe Personalizado.
  await a.api('/api/resumos/configuracao', { somenteEstilo: true, estiloPadrao: 'bullets' });
  const semEstilo = await a.api('/api/resumos/estimar', { videoIds: [videoId] });
  assert.equal(semEstilo.dados.estilo, 'custom');
  assert.equal(semEstilo.dados.rotuloEstilo, 'Personalizado');
  const gerado = await a.api('/api/resumos/gerar', { videoIds: [videoId], confirmarCusto: true, chaveRequisicao: randomUUID(), assinaturaEstimativa: semEstilo.dados.assinaturaEstimativa });
  assert.equal(gerado.status, 202);
  assert.equal((await a.terminal(gerado.dados.trabalhos[0].id)).estado, 'concluido');
  assert.deepEqual(a.pedidos.map(p => p.estilos), [['custom']]);
  // ID explícito inválido: recusado na estimativa e na geração, sem trabalho e sem chamada.
  const antes = a.trabalhosResumo();
  const entradas: Array<[string, Record<string, unknown>]> = [
    ['/api/resumos/estimar', { videoIds: [videoId], estilo: 'nao-existe' }],
    ['/api/resumos/gerar', { videoIds: [videoId], estilo: 'nao-existe', confirmarCusto: true, chaveRequisicao: randomUUID(), assinaturaEstimativa: 'x' }],
  ];
  for (const [rota, corpo] of entradas) {
    const r = await a.api(rota, corpo);
    assert.equal(r.status, 422, rota);
    assert.match(r.erro.mensagem, /Estilo de resumo inválido/);
  }
  assert.equal(a.trabalhosResumo(), antes);
  assert.equal(a.pedidos.length, 1);
});

test('importação individual: estilo explícito é validado antes do aceite e congelado; o provedor recebe o estilo aceito, depois da transcrição', async t => {
  const a = await ambiente(t);
  await a.api('/api/resumos/configuracao', a.config());
  // ID inválido: recusado antes de enfileirar.
  const ruim = await a.criarTrabalho('importar-video', { url: 'https://youtu.be/vidnorm0001', resumirAoImportar: true, estilo: 'nao-existe' });
  assert.equal(ruim.status, 422);
  assert.equal(a.contar('SELECT COUNT(*) n FROM trabalhos'), 0);
  // Estilo válido, aceito com a transcrição ainda por vir.
  a.modo.segurar = true;
  const aceito = await a.criarTrabalho('importar-video', { url: 'https://youtu.be/vidnorm0001', resumirAoImportar: true, estilo: 'study' });
  assert.equal(aceito.status, 202);
  await a.modo.esperarChegada();
  // Trocar o padrão e o comando depois do aceite não muda o que foi aceito.
  await a.api('/api/resumos/configuracao', { somenteEstilo: true, estiloPadrao: 'tldr' });
  await a.api('/api/resumos/configuracao', a.config({ prompt: 'COMANDO-NOVO {transcricao}' }));
  a.modo.soltar();
  const importacao = await a.terminal(aceito.dados.id);
  assert.equal(importacao.estado, 'concluido');
  const resumoId = importacao.resultado.resumoAutomatico.trabalhoId;
  assert.ok(resumoId, 'o resumo foi enfileirado ao concluir a importação');
  assert.deepEqual(importacao.resumosAutomaticos, [resumoId]);
  assert.equal((await a.terminal(resumoId)).estado, 'concluido');
  assert.deepEqual(a.pedidos.map(p => p.estilos), [['study']]);
  assert.equal(a.pedidos[0]!.comando, false, 'o comando novo não entrou no pedido aceito');
  assert.equal(a.pedidos[0]!.fonte, 'FONTE-RESOLVIDA-vidnorm0001');
  assert.ok(a.pedidos[0]!.segmentos > 0, 'o provedor só foi chamado depois da transcrição existir');
  const hist = (await a.api(`/api/resumos/${importacao.videoId}`)).dados;
  assert.equal(hist.versoes[0].estilo, 'study');
  assert.equal(hist.versoes[0].estado, 'pronto');
});

test('importação: cliente antigo sem estilo usa Personalizado; mesma chave não duplica; chave com escopo diferente conflita', async t => {
  const a = await ambiente(t);
  await a.api('/api/resumos/configuracao', a.config());
  await a.api('/api/resumos/configuracao', { somenteEstilo: true, estiloPadrao: 'bullets' });
  const escopo = { url: 'https://youtu.be/vidnorm0001', chaveRequisicao: randomUUID(), resumirAoImportar: true };
  const primeiro = await a.api('/api/trabalhos', { tipo: 'importar-video', escopo });
  assert.equal(primeiro.status, 202);
  const fim = await a.terminal(primeiro.dados.id);
  await a.terminal(fim.resultado.resumoAutomatico.trabalhoId);
  assert.deepEqual(a.pedidos.map(p => p.estilos), [['custom']]);
  assert.equal(a.pedidos[0]!.comando, true);
  // Repetir o envio com a mesma chave e o mesmo conteúdo: mesmo trabalho, nada novo.
  const repetido = await a.api('/api/trabalhos', { tipo: 'importar-video', escopo });
  assert.equal(repetido.dados.id, primeiro.dados.id);
  await esperar(300);
  assert.equal(a.trabalhosResumo(), 1);
  assert.equal(a.pedidos.length, 1);
  // Mesma chave, escopo diferente (outro estilo): conflito vigente.
  const conflito = await a.api('/api/trabalhos', { tipo: 'importar-video', escopo: { ...escopo, estilo: 'bullets' } });
  assert.equal(conflito.status, 409);
  assert.equal(conflito.erro.codigo, 'chave_conflitante');
  // Desmarcada: apenas ingestão.
  const sem = await a.criarTrabalho('importar-video', { url: 'https://youtu.be/vidnorm0002' });
  const fimSem = await a.terminal(sem.dados.id);
  assert.equal(fimSem.estado, 'concluido');
  assert.equal(fimSem.resultado.resumoAutomatico, undefined);
  await esperar(300);
  assert.equal(a.trabalhosResumo(), 1);
  assert.equal(a.pedidos.length, 1);
});

test('playlist: um estilo para todos os itens elegíveis; sem legenda e falho não geram; preferência alterada após o aceite não muda os itens', async t => {
  const a = await ambiente(t);
  await a.api('/api/resumos/configuracao', a.config());
  a.modo.segurar = true;
  const aceito = await a.criarTrabalho('importar-playlist', { url: 'https://www.youtube.com/playlist?list=PLfixture', resumirAoImportar: true, estilo: 'executive' });
  assert.equal(aceito.status, 202);
  await a.modo.esperarChegada();
  // Preferência e comando mudam depois do aceite, antes de processar os itens.
  await a.api('/api/resumos/configuracao', { somenteEstilo: true, estiloPadrao: 'tldr' });
  await a.api('/api/resumos/configuracao', a.config({ prompt: 'COMANDO-NOVO {transcricao}' }));
  a.modo.soltar();
  const pai = await a.terminal(aceito.dados.id);
  assert.equal(pai.estado, 'falhou');
  assert.equal(pai.erroCodigo, 'itens_falharam');
  const lista = await a.itens(pai.id);
  assert.equal(lista.length, 4);
  const porYoutube = (id: string) => lista.find((i: any) => i.resultado?.video?.youtubeId === id);
  const normal1 = porYoutube('vidnorm0001'), normal2 = porYoutube('vidnorm0002'), semLegenda = porYoutube('vidsemleg01');
  assert.ok(normal1 && normal2 && semLegenda, 'os três itens com metadados foram importados');
  assert.equal(semLegenda.estado, 'concluido');
  assert.match(semLegenda.resultado.resumoAutomatico.mensagem, /sem transcrição/);
  assert.equal(semLegenda.resultado.transcricao.estado, 'indisponivel');
  const falhou = lista.find((i: any) => i.estado === 'falhou');
  assert.ok(falhou, 'o item indisponível falhou');
  assert.equal(falhou.resultado, null);
  assert.deepEqual(
    { total: pai.contadores.total, concluidos: pai.contadores.concluidos, falhos: pai.contadores.falhos, semLegenda: pai.contadores.semLegenda },
    { total: 4, concluidos: 3, falhos: 1, semLegenda: 1 });
  // Um resumo por item elegível, no estilo aceito.
  assert.equal(pai.resumosAutomaticos.length, 2);
  for (const id of pai.resumosAutomaticos) assert.equal((await a.terminal(id)).estado, 'concluido');
  assert.deepEqual(a.pedidos.map(p => p.estilos), [['executive'], ['executive']]);
  assert.ok(a.pedidos.every(p => !p.comando));
  assert.deepEqual(a.pedidos.map(p => p.fonte).sort(), ['FONTE-RESOLVIDA-vidnorm0001', 'FONTE-RESOLVIDA-vidnorm0002']);
  assert.equal(a.trabalhosResumo(), 2);
});

test('lote: mesma chave não duplica; retomada do pai após reiniciar o motor não duplica itens nem chamadas', async t => {
  const a = await ambiente(t);
  await a.api('/api/resumos/configuracao', a.config());
  const corpo = { urls: ['https://youtu.be/vidnorm0001', 'https://youtu.be/vidsemleg01', 'https://youtu.be/vidnorm0002'],
    chaveRequisicao: randomUUID(), resumirAoImportar: true, estilo: 'bullets' };
  a.modo.segurar = true;
  const primeiro = await a.api('/api/ingestao/lote', corpo);
  assert.equal(primeiro.status, 202);
  await a.modo.esperarChegada();
  // Reenvio com a mesma chave e o mesmo conteúdo enquanto o pai está ativo: mesmo trabalho, mesmos itens.
  const reenviado = await a.api('/api/ingestao/lote', corpo);
  assert.equal(reenviado.dados.id, primeiro.dados.id);
  assert.equal(a.contar('SELECT COUNT(*) n FROM trabalhos WHERE pai_id=?', primeiro.dados.id), 3);
  // Motor reiniciado com o pai e os itens ainda por concluir.
  await a.reiniciar();
  a.modo.soltar();
  const pai = await a.terminal(primeiro.dados.id);
  assert.equal(pai.estado, 'concluido');
  assert.equal(a.contar('SELECT COUNT(*) n FROM trabalhos WHERE pai_id=?', pai.id), 3);
  assert.equal(a.contar('SELECT COUNT(*) n FROM videos'), 3);
  assert.equal(pai.resumosAutomaticos.length, 2);
  for (const id of pai.resumosAutomaticos) assert.equal((await a.terminal(id)).estado, 'concluido');
  assert.deepEqual(a.pedidos.map(p => p.estilos), [['bullets'], ['bullets']]);
  assert.equal(a.trabalhosResumo(), 2);
  // Reenvio depois de concluir: nada novo.
  const depois = await a.api('/api/ingestao/lote', corpo);
  assert.equal(depois.dados.id, primeiro.dados.id);
  await esperar(300);
  assert.equal(a.trabalhosResumo(), 2);
  assert.equal(a.pedidos.length, 2);
});

test('identidade por vídeo, estilo e fonte: outro estilo é geração distinta; o mesmo estilo já pronto é reaproveitado na importação', async t => {
  const a = await ambiente(t);
  await a.api('/api/resumos/configuracao', a.config());
  const imp = await a.criarTrabalho('importar-video', { url: 'https://youtu.be/vidnorm0001' });
  const videoId = (await a.terminal(imp.dados.id)).videoId;
  const estudo = await a.gerar(videoId, 'study');
  assert.equal((await a.terminal(estudo.id)).estado, 'concluido');
  assert.deepEqual(a.pedidos.map(p => p.estilos), [['study']]);
  // Importar de novo pedindo o mesmo estilo: reaproveita, não chama o provedor.
  const mesmo = await a.criarTrabalho('importar-video', { url: 'https://youtu.be/vidnorm0001', resumirAoImportar: true, estilo: 'study' });
  const fimMesmo = await a.terminal(mesmo.dados.id);
  assert.match(fimMesmo.resultado.resumoAutomatico.mensagem, /já está pronto/);
  await esperar(300);
  assert.equal(a.pedidos.length, 1);
  // Outro estilo: geração distinta.
  const outro = await a.criarTrabalho('importar-video', { url: 'https://youtu.be/vidnorm0001', resumirAoImportar: true, estilo: 'eli5' });
  const fimOutro = await a.terminal(outro.dados.id);
  await a.terminal(fimOutro.resultado.resumoAutomatico.trabalhoId);
  assert.deepEqual(a.pedidos.map(p => p.estilos), [['study'], ['eli5']]);
  const hist = (await a.api(`/api/resumos/${videoId}`)).dados;
  assert.equal(hist.versoes.filter((v: any) => v.estado === 'pronto').length, 2);
});

test('falha do resumo: fica visível na fila, preserva a importação concluída e as versões anteriores; depois recupera', async t => {
  const a = await ambiente(t);
  await a.api('/api/resumos/configuracao', a.config());
  const imp = await a.criarTrabalho('importar-video', { url: 'https://youtu.be/vidnorm0001' });
  const videoId = (await a.terminal(imp.dados.id)).videoId;
  // Versão anterior pronta, de outro estilo.
  const anterior = await a.gerar(videoId, 'paragraph');
  assert.equal((await a.terminal(anterior.id)).estado, 'concluido');
  // Provedor falha durante a importação com resumo.
  a.modo.status = 500;
  const comResumo = await a.criarTrabalho('importar-video', { url: 'https://youtu.be/vidnorm0001', resumirAoImportar: true, estilo: 'action' });
  const importacao = await a.terminal(comResumo.dados.id);
  assert.equal(importacao.estado, 'concluido', 'a importação concluída é preservada');
  const resumo = await a.terminal(importacao.resultado.resumoAutomatico.trabalhoId);
  assert.equal(resumo.estado, 'falhou');
  assert.ok(resumo.erro, 'a falha fica visível no trabalho da fila');
  assert.equal((await a.api(`/api/biblioteca/${videoId}`)).dados.estado, 'pronto');
  const porEstilo = (estilo: string) => (hist: any) => hist.versoes.filter((v: any) => v.estilo === estilo);
  let hist = (await a.api(`/api/resumos/${videoId}`)).dados;
  assert.equal(porEstilo('paragraph')(hist)[0].estado, 'pronto');
  assert.equal(porEstilo('action')(hist)[0].estado, 'erro');
  // Recuperar: o provedor volta e um novo envio do mesmo estilo gera outra versão.
  a.modo.status = 200;
  const novo = await a.criarTrabalho('importar-video', { url: 'https://youtu.be/vidnorm0001', resumirAoImportar: true, estilo: 'action' });
  const novaImportacao = await a.terminal(novo.dados.id);
  assert.equal((await a.terminal(novaImportacao.resultado.resumoAutomatico.trabalhoId)).estado, 'concluido');
  hist = (await a.api(`/api/resumos/${videoId}`)).dados;
  assert.equal(porEstilo('paragraph')(hist)[0].estado, 'pronto', 'a versão anterior continua');
  assert.equal(porEstilo('action')(hist).filter((v: any) => v.estado === 'pronto').length, 1);
  assert.equal(porEstilo('action')(hist).filter((v: any) => v.estado === 'erro').length, 1);
});
