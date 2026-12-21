/**
 * Prioridade 0 — as opções de estilo não podem desaparecer
 * (SPEC f6-regressao-estilos-filtros-colunas-importacoes, §2.3 e §2.4) — motor.
 *
 * Pasta de dados descartável; nenhum serviço, modelo ou YouTube real.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { criarAplicacao, type Aplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import { injetarMetaContrato } from '../../src/motor/src/nucleo/estatico.ts';
import { CONTRATO_ESTILOS } from '../../src/motor/src/modulos/resumos/estilos.ts';
import type { ExecutorYtdlp } from '../../src/motor/src/integracoes/ytdlp.ts';

const tmp = fileURLToPath(new URL('../.tmp/', import.meta.url));
mkdirSync(tmp, { recursive: true });
const COMANDO = 'COMANDO-PERSONALIZADO: resuma sem inventar.\n\nTranscrição:\n{transcricao}';

const executor: ExecutorYtdlp = {
  async disponivel() { return { disponivel: true, versao: 'fixture', caminho: 'fixture' }; },
  async inspecionar(url) {
    const id = new URL(url).searchParams.get('v')!;
    return { id, titulo: `Vídeo ${id}`, canalId: 'c', canalNome: 'Canal', duracaoSegundos: 60, miniaturaUrl: null, publicadoEm: null, legendasManuais: [], legendasAutomaticas: ['pt'] };
  },
  async baixarLegenda(url) {
    const id = new URL(url).searchParams.get('v')!;
    return { idioma: 'pt', origem: 'manual', segmentos: [{ inicioMs: 0, fimMs: 4000, texto: `FONTE-RESOLVIDA-${id}.` }] };
  },
  async descobrirPlaylist() {},
};

async function ambiente(t: { after: (fn: () => Promise<void>) => void }, antes?: (pasta: string) => void) {
  const pasta = mkdtempSync(join(tmp, 'estilos-recuperacao-'));
  antes?.(pasta);
  const app: Aplicacao = criarAplicacao(carregarConfig({ CONTEXTFLOW_DADOS: pasta, CONTEXTFLOW_PORTA: '0', CONTEXTFLOW_AMBIENTE: 'teste' }), { executorYtdlp: executor });
  app.iniciarPersistencia();
  await new Promise<void>(ok => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${(app.servidor.address() as { port: number }).port}`;
  t.after(() => app.encerrar());
  const api = async (caminho: string, corpo?: unknown, metodo?: string) => {
    const res = await fetch(base + caminho, { method: metodo ?? (corpo === undefined ? 'GET' : 'POST'),
      headers: { 'content-type': 'application/json' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    return { status: res.status, ...await res.json() as any };
  };
  const config = (extra: Record<string, unknown> = {}) => ({ provedor: 'compativel', modelo: 'fixture', baseUrl: 'http://127.0.0.1:9',
    prompt: COMANDO, versaoPrompt: 'v1', contexto: 16384, maxSaida: 1024, concorrencia: 1, timeoutSegundos: 5, ...extra });
  return { app, base, api, config, pasta };
}

/** Arquivo aceito pela regra anterior a 1c7ccae (maxSaida <= contexto/3) e recusado pela atual. */
const configAntiga = () => ({
  provedor: 'compativel', modelo: 'fixture', baseUrl: 'http://127.0.0.1:9', versaoPrompt: 'v1',
  prompt: 'INSTRUCOES ANTIGAS. '.repeat(140) + '\n\nTranscrição:\n{transcricao}',
  contexto: 4096, maxSaida: 1024, concorrencia: 1, timeoutSegundos: 5, precoEntrada: null, precoSaida: null,
});
const gravar = (pasta: string, valor: unknown) => {
  mkdirSync(join(pasta, 'ia'), { recursive: true });
  writeFileSync(join(pasta, 'ia/config.json'), typeof valor === 'string' ? valor : JSON.stringify(valor));
};

test('catálogo traz os nove estilos e a versão de contrato', async t => {
  const { api } = await ambiente(t);
  const r = await api('/api/resumos/estilos');
  assert.equal(r.status, 200);
  assert.equal(r.dados.estilos.length, 9);
  assert.equal(r.dados.contratoEstilos, CONTRATO_ESTILOS);
});

test('HTML servido declara a versão de contrato do motor; arquivos JS não são alterados', async t => {
  const { base } = await ambiente(t);
  const html = await (await fetch(base + '/')).text();
  assert.match(html, new RegExp(`<meta name="contextflow-contrato" content="${CONTRATO_ESTILOS}">`));
  const js = await (await fetch(base + '/js/aplicacao.js')).text();
  assert.ok(!js.includes('contextflow-contrato" content='), 'o JS não recebe a meta');
});

test('injetarMetaContrato é idempotente e funciona sem <head>', () => {
  const uma = injetarMetaContrato('<html><head><title>x</title></head></html>', 2);
  assert.match(uma, /<head>\s*<meta name="contextflow-contrato" content="2">/);
  assert.equal(injetarMetaContrato(uma, 2), uma);
  assert.equal(injetarMetaContrato('<p>sem head</p>', 2), '<meta name="contextflow-contrato" content="2">\n<p>sem head</p>');
});

test('configuração salva que a leitura atual recusa: leitura pública não falha e preserva o estilo padrão', async t => {
  const { api } = await ambiente(t, pasta => gravar(pasta, { ...configAntiga(), estiloPadrao: 'bullets' }));
  const r = await api('/api/resumos/configuracao');
  assert.equal(r.status, 200, 'a leitura pública não devolve 422');
  assert.equal(r.dados.configuracao, null);
  assert.match(r.dados.configuracaoInvalida.motivo, /Aumente o contexto ou reduza a saída/);
  assert.equal(r.dados.estiloPadrao, 'bullets', 'a preferência de estilo continua legível');
  assert.equal(r.dados.promptPadrao.length > 0, true);
});

test('configuração salva inválida: salvar completo corrige; somenteEstilo e somentePrompt pedem nova gravação', async t => {
  const { api, config } = await ambiente(t, pasta => gravar(pasta, { ...configAntiga(), estiloPadrao: 'bullets' }));
  const estilo = await api('/api/resumos/configuracao', { somenteEstilo: true, estiloPadrao: 'executive' });
  assert.equal(estilo.status, 409);
  assert.equal(estilo.erro.codigo, 'configuracao_invalida');
  assert.match(estilo.erro.mensagem, /Salve novamente o provedor e o modelo antes de alterar o estilo padrão/);
  const prompt = await api('/api/resumos/configuracao', { somentePrompt: true, prompt: COMANDO });
  assert.equal(prompt.status, 409);
  assert.equal(prompt.erro.codigo, 'configuracao_invalida');

  // A gravação completa não depende da leitura antiga e mantém o padrão salvo.
  const salva = await api('/api/resumos/configuracao', config());
  assert.equal(salva.status, 200);
  assert.equal(salva.dados.configuracaoInvalida, null);
  assert.equal(salva.dados.configuracao.prompt, COMANDO);
  assert.equal(salva.dados.estiloPadrao, 'bullets');
  const depois = await api('/api/resumos/configuracao', { somenteEstilo: true, estiloPadrao: 'executive' });
  assert.equal(depois.status, 200);
  assert.equal(depois.dados.estiloPadrao, 'executive');
});

test('config.json ilegível: leitura pública explica e a gravação completa substitui', async t => {
  const { api, config } = await ambiente(t, pasta => gravar(pasta, '{ isto não é json'));
  const r = await api('/api/resumos/configuracao');
  assert.equal(r.status, 200);
  assert.equal(r.dados.configuracao, null);
  assert.ok(r.dados.configuracaoInvalida.motivo.length > 0);
  assert.equal(r.dados.estiloPadrao, 'custom');
  const salva = await api('/api/resumos/configuracao', config());
  assert.equal(salva.status, 200);
  assert.equal(salva.dados.configuracaoInvalida, null);
  assert.equal(salva.dados.configuracao.modelo, 'fixture');
});

test('gerar com configuração salva inválida: erro de domínio compreensível, nenhum trabalho criado', async t => {
  const { app, api } = await ambiente(t, pasta => gravar(pasta, configAntiga()));
  app.banco.db.prepare(`INSERT INTO videos(id,youtube_id,titulo,url,estado,criado_em,atualizado_em)
    VALUES('v1','vidnorm0001','Vídeo','https://youtu.be/vidnorm0001','pronto','2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z')`).run();
  const r = await api('/api/resumos/estimar', { videoIds: ['v1'], estilo: 'bullets' });
  assert.equal(r.status, 422);
  assert.equal(r.erro.codigo, 'configuracao_invalida');
  assert.match(r.erro.mensagem, /A configuração de IA salva é inválida:.*Corrija em Configurações\./s);
  const jobs = await api('/api/trabalhos?limite=100');
  assert.equal(jobs.dados.itens.length, 0);
});
