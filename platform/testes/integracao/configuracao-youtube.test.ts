import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { criarAplicacao, type Aplicacao } from '../../src/motor/src/aplicacao.ts';
import { carregarConfig } from '../../src/motor/src/nucleo/configuracao.ts';
import type { ExecutorYtdlp, LegendaBaixada, MetadadosYtdlp } from '../../src/motor/src/integracoes/ytdlp.ts';
import type { ConfigYoutubePublica } from '../../src/motor/src/modulos/configuracao/youtube.ts';

class DubleExecutorYtdlp implements ExecutorYtdlp {
  ultimoTesteCookies?: { cookiesBrowser?: string; cookiesArquivo?: string };

  async disponivel() {
    return { disponivel: true, versao: '2026.03.17', caminho: 'yt-dlp' };
  }

  async inspecionar(): Promise<MetadadosYtdlp> {
    return {
      id: 'dQw4w9WgXcQ',
      titulo: 'Vídeo Teste',
      canalId: 'UCteste',
      canalNome: 'Canal Teste',
      duracaoSegundos: 120,
      miniaturaUrl: null,
      publicadoEm: null,
      legendasManuais: [],
      legendasAutomaticas: [],
    };
  }

  async baixarLegenda(): Promise<LegendaBaixada | null> {
    return null;
  }

  async testarCookies(opcoes?: { cookiesBrowser?: string; cookiesArquivo?: string }): Promise<{ ok: boolean; mensagem: string }> {
    this.ultimoTesteCookies = opcoes;
    if (opcoes?.cookiesBrowser === 'bloqueado') {
      return { ok: false, mensagem: 'Navegador bloqueado.' };
    }
    return { ok: true, mensagem: 'Sessão verificada com sucesso.' };
  }
}

const executor = new DubleExecutorYtdlp();
let app: Aplicacao;
let base: string;
const pastaTeste = fileURLToPath(new URL('../.tmp/dados-config-youtube', import.meta.url));

before(async () => {
  rmSync(pastaTeste, { recursive: true, force: true });
  const config = carregarConfig({
    CONTEXTFLOW_PORTA: '0',
    CONTEXTFLOW_AMBIENTE: 'teste',
    CONTEXTFLOW_DADOS: pastaTeste,
  });
  app = criarAplicacao(config, { executorYtdlp: executor });
  app.iniciarPersistencia();
  await new Promise<void>((ok) => app.servidor.listen(0, '127.0.0.1', () => ok()));
  const endereco = app.servidor.address();
  const porta = typeof endereco === 'object' && endereco ? endereco.port : 0;
  base = `http://127.0.0.1:${porta}`;
});

after(async () => {
  await app.encerrar();
  rmSync(pastaTeste, { recursive: true, force: true });
});

test('GET /api/configuracoes/youtube retorna estado inicial desativado', async () => {
  const resp = await fetch(`${base}/api/configuracoes/youtube`);
  assert.equal(resp.status, 200);
  const json = (await resp.json()) as { ok: boolean; dados: ConfigYoutubePublica };
  assert.equal(json.ok, true);
  assert.equal(json.dados.cookiesBrowser, null);
  assert.equal(json.dados.temCookiesArquivo, false);
  assert.ok(Array.isArray(json.dados.navegadores));
  assert.ok(json.dados.navegadores.some(n => n.id === 'chrome'));
});

test('POST /api/configuracoes/youtube salva navegador selecionado', async () => {
  const resp = await fetch(`${base}/api/configuracoes/youtube`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cookiesBrowser: 'chrome' }),
  });
  assert.equal(resp.status, 200);
  const json = (await resp.json()) as { ok: boolean; dados: ConfigYoutubePublica };
  assert.equal(json.ok, true);
  assert.equal(json.dados.cookiesBrowser, 'chrome');

  // Confirma com GET
  const getResp = await fetch(`${base}/api/configuracoes/youtube`);
  const getJson = (await getResp.json()) as { ok: boolean; dados: ConfigYoutubePublica };
  assert.equal(getJson.dados.cookiesBrowser, 'chrome');
});

test('POST /api/configuracoes/youtube salva e remove cookies em texto', async () => {
  // Salva arquivo de cookies
  const respSalva = await fetch(`${base}/api/configuracoes/youtube`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      cookiesBrowser: '',
      cookiesTexto: '# Netscape HTTP Cookie File\n.youtube.com TRUE / FALSE 1796065110 SID abc',
    }),
  });
  const jsonSalva = (await respSalva.json()) as { ok: boolean; dados: ConfigYoutubePublica };
  assert.equal(jsonSalva.dados.temCookiesArquivo, true);
  assert.equal(jsonSalva.dados.cookiesBrowser, null);

  // Remove arquivo de cookies
  const respRemove = await fetch(`${base}/api/configuracoes/youtube`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      removerCookiesArquivo: true,
    }),
  });
  const jsonRemove = (await respRemove.json()) as { ok: boolean; dados: ConfigYoutubePublica };
  assert.equal(jsonRemove.dados.temCookiesArquivo, false);
});

test('POST /api/configuracoes/youtube rejeita navegador inválido', async () => {
  const resp = await fetch(`${base}/api/configuracoes/youtube`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cookiesBrowser: 'safari-invalido' }),
  });
  assert.equal(resp.status, 422);
  const json = (await resp.json()) as { ok: boolean; erro: { codigo: string; mensagem: string } };
  assert.equal(json.ok, false);
  assert.match(json.erro.mensagem, /Navegador não suportado/i);
});

test('POST /api/configuracoes/youtube/testar aciona a validação de cookies', async () => {
  const resp = await fetch(`${base}/api/configuracoes/youtube/testar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cookiesBrowser: 'edge' }),
  });
  assert.equal(resp.status, 200);
  const json = (await resp.json()) as { ok: boolean; dados: { ok: boolean; mensagem: string } };
  assert.equal(json.ok, true);
  assert.equal(json.dados.ok, true);
  assert.match(json.dados.mensagem, /Sessão verificada com sucesso/);
  assert.equal(executor.ultimoTesteCookies?.cookiesBrowser, 'edge');
});
