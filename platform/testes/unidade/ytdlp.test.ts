import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizarDataPublicacao, traduzirErroYtdlp, Ytdlp } from '../../src/motor/src/integracoes/ytdlp.ts';
import { ErroDominio, ErroIndisponivel } from '../../src/motor/src/nucleo/erros.ts';

/* -------------------------------------------------------- tradução de erro -- */

function codigo(stderr: string): string {
  return traduzirErroYtdlp(stderr).codigo;
}

test('traduz vídeo privado', () => {
  const erro = traduzirErroYtdlp('ERROR: [youtube] abc: Private video. Sign in if you have access');
  assert.equal(erro.codigo, 'video_indisponivel');
  assert.equal(erro.statusHttp, 502);
});

test('traduz vídeo removido', () => {
  assert.equal(codigo('ERROR: Video unavailable'), 'video_indisponivel');
  assert.equal(codigo('This video has been removed by the uploader'), 'video_indisponivel');
});

test('traduz restrição de membros e de idade', () => {
  assert.equal(codigo('Join this channel to get access'), 'video_indisponivel');
  assert.equal(codigo('Sign in to confirm your age'), 'video_indisponivel');
});

test('traduz falha de rede para indisponível, não para erro de vídeo', () => {
  const erro = traduzirErroYtdlp(
    'TLS/SSL connection has been closed (EOF) (_ssl.c:992)',
  );
  assert.ok(erro instanceof ErroIndisponivel, 'deve ser 503, não 502');
  assert.equal(erro.statusHttp, 503);
});

test('erro desconhecido vira ingestao_falhou sem vazar o texto cru', () => {
  const erro = traduzirErroYtdlp('algo muito estranho aconteceu');
  assert.equal(erro.codigo, 'ingestao_falhou');
  assert.ok(!erro.message.toLowerCase().includes('estranho'), 'não repete o texto do yt-dlp');
});

test('tradução é sempre ErroDominio com código estável', () => {
  for (const texto of ['', 'xxx', 'Private video', 'SSL error']) {
    assert.ok(traduzirErroYtdlp(texto) instanceof ErroDominio);
  }
});

test('traduz "requested format is not available" para formato_indisponivel', () => {
  const erro = traduzirErroYtdlp("ERROR: [youtube] dQw4w9WgXcQ: Requested format is not available. Use --list-formats for a list of available formats");
  assert.equal(erro.codigo, 'formato_indisponivel');
  assert.equal(erro.statusHttp, 502);
  assert.match(erro.message, /formato.*não.*disponível/i);
});

/* ------------------------------------------------------------ data de publicação -- */

test('normaliza upload_date do yt-dlp', () => {
  assert.equal(normalizarDataPublicacao('20240115'), '2024-01-15T00:00:00.000Z');
  assert.equal(normalizarDataPublicacao('19991231'), '1999-12-31T00:00:00.000Z');
});

test('rejeita data inválida ou ausente', () => {
  assert.equal(normalizarDataPublicacao(undefined), null);
  assert.equal(normalizarDataPublicacao(''), null);
  assert.equal(normalizarDataPublicacao('2024-01-15'), null, 'formato diferente não é aceito');
  assert.equal(normalizarDataPublicacao('20241315'), null, 'mês 13');
  assert.equal(normalizarDataPublicacao('20240132'), null, 'dia 32');
});

/* ------------------------------------------- regressão: TLS não é "privado" -- */

test('erro real de TLS do sandbox NÃO é classificado como restrição de idade', () => {
  // Mensagem literal coletada em execução real em 19/11/2025.
  const stderr =
    'ERROR: [youtube] dQw4w9WgXcQ: Unable to download API page: TLS/SSL connection ' +
    'has been closed (EOF) (_ssl.c:992) (caused by SSLError(...))';

  const erro = traduzirErroYtdlp(stderr);
  assert.equal(erro.codigo, 'indisponivel', 'é problema de conexão, não de vídeo');
  assert.equal(erro.statusHttp, 503);
  assert.match(erro.message, /conexão|internet/i);
  assert.ok(!/idade/i.test(erro.message), 'não pode falar em restrição de idade');
});

test('mensagem com a palavra "age" em outro contexto não vira restrição de idade', () => {
  // "page" contém "age" — a regra antiga dava falso positivo aqui.
  const erro = traduzirErroYtdlp('ERROR: Unable to download webpage: HTTP Error 403');
  assert.notEqual(erro.message, 'Este vídeo tem restrição de idade.');
});
test('mensagem real de vídeo indisponível é traduzida sem erro genérico', () => {
  const erro = traduzirErroYtdlp('ERROR: [youtube] BaW_jenozKc: This video is unavailable');
  assert.equal(erro.codigo, 'video_indisponivel');
  assert.equal(erro.message, 'Este vídeo não está mais disponível.');
});

test('HTTP 429 conserva código próprio para retry sem fingir ausência de legenda', () => {
  const erro = traduzirErroYtdlp("ERROR: Unable to download video subtitles for 'pt': HTTP Error 429: Too Many Requests");
  assert.equal(erro.codigo, 'limite_youtube');
  assert.equal(erro.statusHttp, 503);
  assert.match(erro.message, /Aguarde/);
});


/* ---- f3b: bot-detection separado de vídeo privado/membros ---- */

test('bot-detection ("sign in to confirm") vira limite_youtube 503, não video_indisponivel', () => {
  const erro = traduzirErroYtdlp(
    "ERROR: [youtube] dQw4w9WgXcQ: Sign in to confirm you're not a bot. " +
    "Use --cookies-from-browser or --cookies for the authentication.",
  );
  assert.equal(erro.codigo, 'limite_youtube');
  assert.equal(erro.statusHttp, 503);
  assert.match(erro.message, /CONTEXTFLOW_YTDLP_COOKIES_BROWSER/);
});

test('bot-detection (variante "confirm you\'re not a bot") também vira limite_youtube', () => {
  const erro = traduzirErroYtdlp("Please confirm you're not a bot before continuing.");
  assert.equal(erro.codigo, 'limite_youtube');
  assert.equal(erro.statusHttp, 503);
});

test('"sign in" genérico sem "confirm" continua sendo video_indisponivel', () => {
  // Usado quando vídeo requer login mas NÃO é bot-detection
  const erro = traduzirErroYtdlp('ERROR: [youtube] abc: This video requires you to sign in.');
  assert.equal(erro.codigo, 'video_indisponivel');
  assert.equal(erro.statusHttp, 502);
});

test('vídeo privado com "sign in" não é confundido com bot-detection', () => {
  // A detecção de "private video" vem antes de "sign in to confirm"
  const erro = traduzirErroYtdlp('ERROR: Private video. Sign in to confirm access.');
  assert.equal(erro.codigo, 'video_indisponivel');
  assert.equal(erro.statusHttp, 502);
});

/* ---- f3b: cookies e retry com mweb ---- */

const URL_FIXTURE = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const META_OK = JSON.stringify({ id: 'dQw4w9WgXcQ', title: 'Never Gonna Give You Up' });

test('cookies-from-browser são injetados nos args de inspecionar', async () => {
  const argsChamados: string[][] = [];
  const y = new Ytdlp({
    cookiesBrowser: 'firefox',
    executar: async (_bin, args) => { argsChamados.push(args); return { codigo: 0, stdout: META_OK, stderr: '' }; },
  });
  await y.inspecionar(URL_FIXTURE);
  assert.ok(argsChamados[0]!.includes('--cookies-from-browser'), 'deve incluir --cookies-from-browser');
  assert.ok(argsChamados[0]!.includes('firefox'), 'deve incluir o navegador');
});

test('cookies-from-browser de arquivo são injetados nos args de inspecionar', async () => {
  const argsChamados: string[][] = [];
  const y = new Ytdlp({
    cookiesArquivo: '/home/user/cookies.txt',
    executar: async (_bin, args) => { argsChamados.push(args); return { codigo: 0, stdout: META_OK, stderr: '' }; },
  });
  await y.inspecionar(URL_FIXTURE);
  assert.ok(argsChamados[0]!.includes('--cookies'), 'deve incluir --cookies');
  assert.ok(argsChamados[0]!.includes('/home/user/cookies.txt'), 'deve incluir o caminho');
});

test('bot-detection sem cookies dispara retry automático com mweb', async () => {
  const argsChamados: string[][] = [];
  const y = new Ytdlp({
    executar: async (_bin, args) => {
      argsChamados.push(args);
      // Primeira chamada: bot-detection. Segunda (mweb): sucesso.
      if (argsChamados.length === 1) return { codigo: 1, stdout: '', stderr: "Sign in to confirm you're not a bot" };
      return { codigo: 0, stdout: META_OK, stderr: '' };
    },
  });
  const meta = await y.inspecionar(URL_FIXTURE);
  assert.equal(meta.id, 'dQw4w9WgXcQ');
  assert.equal(argsChamados.length, 2);
  assert.ok(argsChamados[1]!.includes('--extractor-args'), 'retry deve ter --extractor-args');
  assert.ok(argsChamados[1]!.some(a => a.includes('mweb')), 'retry deve usar mweb');
});

test('bot-detection sem cookies: retry mweb também falha → propaga erro original', async () => {
  let chamadas = 0;
  const y = new Ytdlp({
    executar: async () => {
      chamadas++;
      return { codigo: 1, stdout: '', stderr: "Sign in to confirm you're not a bot" };
    },
  });
  await assert.rejects(y.inspecionar(URL_FIXTURE), { codigo: 'limite_youtube' });
  assert.equal(chamadas, 2, 'deve ter tentado exatamente 2 vezes');
});

test('bot-detection COM cookies não dispara retry mweb', async () => {
  let chamadas = 0;
  const y = new Ytdlp({
    cookiesBrowser: 'chrome',
    executar: async () => {
      chamadas++;
      return { codigo: 1, stdout: '', stderr: "Sign in to confirm you're not a bot" };
    },
  });
  await assert.rejects(y.inspecionar(URL_FIXTURE), { codigo: 'limite_youtube' });
  assert.equal(chamadas, 1, 'com cookies configurados, não deve retentar');
});

test('navegador inválido em cookiesBrowser não causa crash, apenas ignora cookies', async () => {
  const avisos: string[] = [];
  const y = new Ytdlp({
    cookiesBrowser: 'naoexiste',
    registrarErro: (m) => avisos.push(m),
    executar: async (_bin, args) => {
      // Não deve ter --cookies-from-browser nos args
      assert.ok(!args.includes('--cookies-from-browser'), 'navegador inválido não deve injetar cookie');
      return { codigo: 0, stdout: META_OK, stderr: '' };
    },
  });
  await y.inspecionar(URL_FIXTURE);
  assert.ok(avisos.some(a => a.includes('não é um navegador suportado')), 'deve emitir aviso');
});
