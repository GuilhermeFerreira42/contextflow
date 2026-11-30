/**
 * Adaptador do yt-dlp: a única parte do sistema que executa um processo externo.
 *
 * Regras que a F3 estabelece e que **não** podem ser afrouxadas:
 *  - `spawn` com array de argumentos e `shell: false` — a URL nunca é
 *    concatenada numa linha de comando.
 *  - Timeout por operação com `kill` real do processo filho.
 *  - Todo arquivo temporário vive num diretório próprio criado com `mkdtemp` e
 *    é apagado no `finally`, inclusive quando dá erro.
 *  - Erro do yt-dlp é traduzido para erro de domínio; o texto cru fica no log.
 */
import { spawn } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';

import { ErroDominio, ErroIndisponivel } from '../nucleo/erros.ts';
import { normalizarLegenda } from './legendas.ts';
import type { SegmentoTranscricao } from '@contextflow/compartilhado';

// ------------------------------------------------------------------ tipos ----

export interface MetadadosYtdlp {
  id: string;
  titulo: string;
  canalId: string | null;
  canalNome: string | null;
  duracaoSegundos: number | null;
  miniaturaUrl: string | null;
  publicadoEm: string | null;
  idiomaAudio?: string | null;
  legendasManuais: string[];
  legendasAutomaticas: string[];
}

export interface LegendaBaixada {
  idioma: string;
  origem: 'manual' | 'auto';
  segmentos: SegmentoTranscricao[];
}

export interface ExecutorYtdlp {
  disponivel(): Promise<{ disponivel: boolean; versao: string | null; caminho: string }>;
  inspecionar(url: string, sinal?: AbortSignal): Promise<MetadadosYtdlp>;
  baixarLegenda(url: string, idiomas: string[], sinal?: AbortSignal): Promise<LegendaBaixada | null>;
  descobrirPlaylist?(url: string, aoItem: (item: ItemPlaylist) => void, sinal?: AbortSignal): Promise<void>;
  testarCookies?(opcoes?: { cookiesBrowser?: string; cookiesArquivo?: string }): Promise<{ ok: boolean; mensagem: string }>;
}

export interface ItemPlaylist { youtubeId: string | null; titulo: string; posicao: number; playlistTitulo?: string; }

export interface OpcoesYtdlp {
  binario?: string;
  timeoutMs?: number;
  registrarErro?: (mensagem: string) => void;
  /** Injetável nos testes: substitui a execução real do processo. */
  executar?: typeof executarProcesso;
  /**
   * Navegador cujos cookies serão usados via `--cookies-from-browser`.
   * Sobrepõe `CONTEXTFLOW_YTDLP_COOKIES_BROWSER`. Valores aceitos: chrome,
   * firefox, edge, brave, opera, safari.
   */
  cookiesBrowser?: string;
  /**
   * Caminho absoluto para arquivo cookies.txt exportado manualmente.
   * Sobrepõe `CONTEXTFLOW_YTDLP_COOKIES_FILE`. Só é usado quando
   * `cookiesBrowser` não estiver definido.
   */
  cookiesArquivo?: string;
  /**
   * Provedor dinâmico de cookies para evitar reiniciar o processo ao alterar na UI.
   */
  obterCookiesDinamicos?: () => Promise<{ cookiesBrowser?: string; cookiesArquivo?: string }> | { cookiesBrowser?: string; cookiesArquivo?: string };
}

// --------------------------------------------------------------- execução ----

interface ResultadoProcesso {
  codigo: number;
  stdout: string;
  stderr: string;
}

export function executarProcesso(
  binario: string, args: string[], timeoutMs: number, aoErro: (mensagem: string) => void,
  sinal?: AbortSignal, aoLinha?: (linha: string) => void,
): Promise<ResultadoProcesso> {
  return new Promise((resolver, rejeitar) => {
    if (sinal?.aborted) { rejeitar(erroAbortado()); return; }
    const filho = spawn(binario, args, { shell: false, windowsHide: true });
    let erroFinal: Error | null = null;
    let stdout = '', stderr = '', linha = '';
    const saida = new StringDecoder('utf8'), erros = new StringDecoder('utf8');
    const interromper = (erro: Error) => { erroFinal ??= erro; filho.kill('SIGKILL'); };
    const abortar = () => interromper(erroAbortado());
    const temporizador = setTimeout(() => interromper(new ErroDominio(
      'ytdlp_timeout', `O YouTube não respondeu em ${Math.round(timeoutMs / 1000)} s. Tente de novo.`, 504,
    )), timeoutMs);
    const consumir = (texto: string) => {
      if (!aoLinha) { stdout += texto; return; }
      linha += texto;
      let corte: number;
      while ((corte = linha.indexOf('\n')) >= 0) {
        const atual = linha.slice(0, corte).trim(); linha = linha.slice(corte + 1);
        if (atual) aoLinha(atual);
      }
    };
    sinal?.addEventListener('abort', abortar, { once: true });
    if (sinal?.aborted) abortar();
    filho.stdout?.on('data', (bloco: Buffer) => {
      try { consumir(saida.write(bloco)); } catch (erro) { interromper(erro instanceof Error ? erro : new Error('Saída inválida.')); }
    });
    filho.stderr?.on('data', (bloco: Buffer) => { stderr += erros.write(bloco); });
    filho.on('error', (erro: NodeJS.ErrnoException) => {
      erroFinal = new ErroIndisponivel(erro.code === 'ENOENT'
        ? 'O yt-dlp não está instalado ou não está no PATH. Instale com "pip install -U yt-dlp" ou defina CONTEXTFLOW_YTDLP com o caminho do executável.'
        : 'Não foi possível executar o yt-dlp. Verifique a instalação.');
    });
    // Só finalizar depois de close: temporários nunca são apagados com o filho ainda escrevendo.
    filho.on('close', (codigo) => {
      clearTimeout(temporizador); sinal?.removeEventListener('abort', abortar);
      try { consumir(saida.end()); if (aoLinha && linha.trim() && !erroFinal) aoLinha(linha.trim()); }
      catch (erro) { erroFinal ??= erro instanceof Error ? erro : new Error('Saída inválida.'); }
      stderr += erros.end();
      if (stderr.trim()) aoErro(stderr.trim());
      if (erroFinal) rejeitar(erroFinal); else resolver({ codigo: codigo ?? -1, stdout, stderr });
    });
  });
}

function erroAbortado(): ErroDominio { return new ErroDominio('trabalho_cancelado', 'Importação cancelada.', 409); }

// ------------------------------------------------------------ tradução -------

/**
 * Traduz o erro do yt-dlp em erro de domínio. A ordem importa: as mensagens
 * mais específicas primeiro.
 */
export function traduzirErroYtdlp(stderr: string): ErroDominio {
  const texto = stderr.toLowerCase();

  if (texto.includes('http error 429') || texto.includes('too many requests')) {
    return new ErroDominio('limite_youtube', 'O YouTube limitou as solicitações. Aguarde antes de repetir a importação.', 503);
  }

  // ORDEM IMPORTA. Problemas de rede/TLS vêm primeiro: o texto de um erro de
  // rede costuma conter "unable to download", e o de restrição de idade contém
  // "age" em qualquer frase. Classificar antes de olhar a condição específica
  // produz diagnóstico errado — o usuário recebe "restrição de idade" quando o
  // problema é a conexão.
  const rede =
    texto.includes('ssl') ||
    texto.includes('tls') ||
    texto.includes('connection reset') ||
    texto.includes('connection refused') ||
    texto.includes('connection has been closed') ||
    texto.includes('timed out') ||
    texto.includes('getaddrinfo') ||
    texto.includes('name or service not known') ||
    texto.includes('temporary failure in name resolution');

  if (rede) {
    return new ErroIndisponivel(
      'Não foi possível alcançar o YouTube: a conexão foi recusada ou encerrada. ' +
        'Verifique sua internet, proxy ou firewall.',
    );
  }

  // Restrição de idade: só quando a mensagem fala explicitamente em confirmar
  // idade. `age` sozinho aparece em mensagens irrelevantes.
  if (
    texto.includes('sign in to confirm your age') ||
    texto.includes('confirm your age') ||
    texto.includes('age-restricted') ||
    texto.includes('inappropriate for some users')
  ) {
    return new ErroDominio('video_indisponivel', 'Este vídeo tem restrição de idade.', 502);
  }

  if (texto.includes('private video')) {
    return new ErroDominio('video_indisponivel', 'Este vídeo é privado.', 502);
  }
  if (texto.includes('members-only') || texto.includes('join this channel')) {
    return new ErroDominio('video_indisponivel', 'Este vídeo é exclusivo para membros do canal.', 502);
  }
  if (
    texto.includes('video unavailable') ||
    texto.includes('this video is unavailable') ||
    texto.includes('has been removed') ||
    texto.includes('does not exist') ||
    texto.includes('no longer available')
  ) {
    return new ErroDominio('video_indisponivel', 'Este vídeo não está mais disponível.', 502);
  }
  if (texto.includes('unable to download') || texto.includes('http error')) {
    return new ErroIndisponivel('O YouTube não entregou os dados. Tente de novo em instantes.');
  }

    // Formato solicitado não disponível — erro comum ao testar cookies com vídeo específico
    if (texto.includes('requested format is not available') || texto.includes('use --list-formats')) {
      return new ErroDominio(
        'formato_indisponivel',
        'O formato de vídeo solicitado não está disponível. Tente outro vídeo ou verifique os cookies.',
        502,
      );
    }

  // Detecção de bot: "sign in to confirm you're not a bot" — não é restrição do vídeo.
  // O texto "sign in to confirm" aparece ANTES de checar "sign in" genérico,
  // porque "sign in to confirm" também contém "sign in".
  if (
    texto.includes('sign in to confirm') ||
    texto.includes("confirm you're not a bot") ||
    texto.includes('confirm that you are not a bot')
  ) {
    return new ErroDominio(
      'limite_youtube',
      'O YouTube bloqueou a requisição como bot. Configure a variável ' +
        'CONTEXTFLOW_YTDLP_COOKIES_BROWSER (ex.: chrome, firefox, edge) ' +
        'para usar cookies do navegador e contornar o bloqueio.',
      503,
    );
  }
  if (texto.includes('sign in') || texto.includes('cookies')) {
    return new ErroDominio(
      'video_indisponivel',
      'O YouTube pediu autenticação (vídeo privado, de membros ou com verificação).',
      502,
    );
  }
  return new ErroDominio('ingestao_falhou', 'A ingestão falhou. Veja o log para o detalhe.', 502);
}

// ------------------------------------------------------------- adaptador -----

interface JsonYtdlp {
  id?: string;
  title?: string;
  channel_id?: string;
  channel?: string;
  uploader_id?: string;
  uploader?: string;
  duration?: number;
  thumbnail?: string;
  upload_date?: string;
  language?: string;
  subtitles?: Record<string, unknown>;
  automatic_captions?: Record<string, unknown>;
}

export class Ytdlp implements ExecutorYtdlp {
  readonly #executar: typeof executarProcesso;
  readonly #binario: string;
  readonly #timeoutMs: number;
  readonly #aoErro: (mensagem: string) => void;
  readonly #opcoesBase: OpcoesYtdlp;
  readonly #obterCookiesDinamicos?: () => Promise<{ cookiesBrowser?: string; cookiesArquivo?: string }> | { cookiesBrowser?: string; cookiesArquivo?: string };

  constructor(opcoes: OpcoesYtdlp = {}) {
    this.#executar = opcoes.executar ?? executarProcesso;
    this.#binario = opcoes.binario ?? process.env.CONTEXTFLOW_YTDLP ?? 'yt-dlp';
    this.#timeoutMs = opcoes.timeoutMs ?? Number(process.env.CONTEXTFLOW_YTDLP_TIMEOUT ?? 60_000);
    this.#aoErro = opcoes.registrarErro ?? (() => {});
    this.#opcoesBase = opcoes;
    this.#obterCookiesDinamicos = opcoes.obterCookiesDinamicos;
  }

  async #obterArgsCookies(): Promise<string[]> {
    if (this.#obterCookiesDinamicos) {
      const dinamicos = await this.#obterCookiesDinamicos();
      const args = resolverArgsCookies({ ...this.#opcoesBase, ...dinamicos }, this.#aoErro);
      if (args.length > 0) return args;
    }
    return resolverArgsCookies(this.#opcoesBase, this.#aoErro);
  }

  async disponivel(): Promise<{ disponivel: boolean; versao: string | null; caminho: string }> {
    try {
      const resultado = await this.#executar(this.#binario, ['--version'], 10_000, this.#aoErro);
      const versao = resultado.stdout.trim().split('\n')[0] ?? null;
      return { disponivel: resultado.codigo === 0, versao, caminho: this.#binario };
    } catch {
      return { disponivel: false, versao: null, caminho: this.#binario };
    }
  }

  async testarCookies(opcoes?: { cookiesBrowser?: string; cookiesArquivo?: string }): Promise<{ ok: boolean; mensagem: string }> {
    const argsCookies = opcoes ? resolverArgsCookies(opcoes, this.#aoErro) : await this.#obterArgsCookies();
    if (argsCookies.length === 0) {
      return { ok: false, mensagem: 'Nenhum cookie ou navegador configurado para testar.' };
    }
    try {
      const args = [
        '--dump-single-json',
        '--skip-download',
        '--no-warnings',
        '--no-playlist',
        '--no-progress',
        ...argsCookies,
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      ];
      const resultado = await this.#executar(this.#binario, args, 15_000, this.#aoErro);
      if (resultado.codigo === 0) {
        return { ok: true, mensagem: 'Autenticação bem-sucedida! O yt-dlp conseguiu ler a sessão.' };
      }
      let detalhe = resultado.stderr.split('\n').filter(l => l.includes('ERROR:') || l.includes('could not') || l.includes('Could not')).join('; ') || resultado.stderr;
      if (detalhe.includes('Could not copy') && detalhe.includes('cookie database')) {
        detalhe = 'O navegador está aberto e bloqueou a leitura do banco de cookies. Feche o navegador para permitir a leitura ou cole o arquivo cookies.txt.';
      }
      return { ok: false, mensagem: `Falha na autenticação: ${detalhe}` };
    } catch (err: unknown) {
      const mensagem = err instanceof Error ? err.message : String(err);
      return { ok: false, mensagem: `Erro ao testar cookies: ${mensagem}` };
    }
  }

  async inspecionar(url: string, sinal?: AbortSignal): Promise<MetadadosYtdlp> {
    const argsCookies = await this.#obterArgsCookies();
    const argsBase = [
      '--dump-single-json',
      '--skip-download',
      '--no-warnings',
      '--no-playlist',
      '--no-progress',
      ...argsCookies,
    ];

    const resultado = await this.#executar(this.#binario, [...argsBase, url], this.#timeoutMs, this.#aoErro, sinal);
    if (resultado.codigo !== 0) {
      const erro = traduzirErroYtdlp(resultado.stderr);
      // Retry automático com cliente mweb quando bloqueio por bot e sem cookies configurados.
      if (erro.codigo === 'limite_youtube' && argsCookies.length === 0) {
        this.#aoErro('[ytdlp] bot-detection sem cookies: retentando com player_client=mweb');
        const argsRetry = [...argsBase, '--extractor-args', 'youtube:player_client=mweb', url];
        const retry = await this.#executar(this.#binario, argsRetry, this.#timeoutMs, this.#aoErro, sinal).catch(() => null);
        if (retry && retry.codigo === 0) {
          return this.#parsearMetadados(retry.stdout);
        }
      }
      throw erro;
    }

    return this.#parsearMetadados(resultado.stdout);
  }

  #parsearMetadados(stdout: string): MetadadosYtdlp {
    let dados: JsonYtdlp;
    try {
      dados = JSON.parse(stdout) as JsonYtdlp;
    } catch {
      throw new ErroDominio('ingestao_falhou', 'O yt-dlp devolveu dados ilegíveis.', 502);
    }

    if (typeof dados.id !== 'string' || typeof dados.title !== 'string') {
      throw new ErroDominio('ingestao_falhou', 'O yt-dlp não devolveu os metadados esperados.', 502);
    }

    return {
      id: dados.id,
      titulo: dados.title,
      canalId: dados.channel_id ?? dados.uploader_id ?? null,
      canalNome: dados.channel ?? dados.uploader ?? null,
      duracaoSegundos: typeof dados.duration === 'number' ? Math.round(dados.duration) : null,
      miniaturaUrl: dados.thumbnail ?? null,
      publicadoEm: normalizarDataPublicacao(dados.upload_date) ?? null,
      idiomaAudio: typeof dados.language === 'string' ? dados.language : null,
      legendasManuais: Object.keys(dados.subtitles ?? {}),
      legendasAutomaticas: Object.keys(dados.automatic_captions ?? {}),
    };
  }

  /**
   * Baixa a legenda no primeiro idioma que existir. Manual tem prioridade:
   * legendas automáticas são piores e o usuário precisa saber qual está lendo.
   */
  async baixarLegenda(url: string, idiomas: string[], sinal?: AbortSignal): Promise<LegendaBaixada | null> {
    const metadados = await this.inspecionar(url, sinal);

    const valida = (idioma: string) => /^[A-Za-z0-9][A-Za-z0-9._-]{0,40}$/.test(idioma) && idioma !== 'live_chat';
    const manuais = metadados.legendasManuais.filter(valida);
    const automaticas = metadados.legendasAutomaticas.filter(valida);
    const candidatas: Array<{ idioma: string; origem: 'manual' | 'auto' }> = [];
    const adicionar = (idioma: string | null, origem: 'manual' | 'auto') => {
      if (idioma && !candidatas.some(c => c.idioma === idioma && c.origem === origem)) candidatas.push({ idioma, origem });
    };
    adicionar(escolherIdioma(manuais, idiomas), 'manual');
    adicionar(escolherIdioma(automaticas, idiomas), 'auto');
    // '-orig' também pode ser de dublagem. Priorizar o idioma informado
    // pelo YouTube, sem afirmar que toda faixa '-orig' seja o áudio original.
    const baseAudio = metadados.idiomaAudio?.split('-')[0]?.toLowerCase();
    const originais = automaticas.filter(i => i.endsWith('-orig')).sort((a, b) =>
      Number(b.split('-')[0]?.toLowerCase() === baseAudio) - Number(a.split('-')[0]?.toLowerCase() === baseAudio));
    // Depois da preferência explícita, a alternativa sem tradução vem antes de outra tradução.
    const preferida = candidatas.shift();
    const restantes = candidatas.splice(0);
    if (preferida) candidatas.push(preferida);
    for (const i of originais) adicionar(i, 'auto');
    for (const c of restantes) adicionar(c.idioma, c.origem);
    for (const i of manuais) adicionar(i, 'manual');
    for (const i of automaticas) adicionar(i, 'auto');
    if (!candidatas.length) return null;
    let ultimo: unknown;
    let alternativaAposLimite = false;
    for (const { idioma, origem } of candidatas.slice(0, 3)) {
      if (sinal?.aborted) throw erroAbortado();
      if (alternativaAposLimite && !idioma.endsWith('-orig')) continue;
      try { return await this.#baixarFaixa(url, idioma, origem, sinal); }
      catch (erro) {
        ultimo = erro;
        if (!(erro instanceof ErroDominio) || ['video_indisponivel', 'trabalho_cancelado', 'ytdlp_timeout'].includes(erro.codigo)) throw erro;
        if (alternativaAposLimite) throw erro;
        if (erro.codigo === 'limite_youtube') alternativaAposLimite = true;
      }
    }
    throw ultimo;
  }

  async #baixarFaixa(url: string, idioma: string, origem: 'manual' | 'auto', sinal?: AbortSignal): Promise<LegendaBaixada> {
    const pasta = await mkdtemp(join(tmpdir(), 'contextflow-legenda-'));
    const argsCookies = await this.#obterArgsCookies();

    try {
      const args = [
        '--skip-download',
        origem === 'manual' ? '--write-subs' : '--write-auto-subs',
        '--sub-langs',
        '^' + idioma.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$',
        '--sub-format',
        'vtt/json3',
        '--no-warnings',
        '--no-playlist',
        '--no-progress',
        ...argsCookies,
        '-o',
        join(pasta, '%(id)s.%(ext)s'),
        url,
      ];

      const resultado = await this.#executar(this.#binario, args, this.#timeoutMs, this.#aoErro, sinal);
      if (resultado.codigo !== 0) throw traduzirErroYtdlp(resultado.stderr);

      const arquivos = await readdir(pasta);
      if (arquivos.length === 0) {
        throw new ErroDominio(
          'ingestao_falhou',
          'O yt-dlp não gravou o arquivo de legenda.',
          502,
        );
      }

      const nome = arquivos.find((a) => a.endsWith('.json3')) ?? arquivos.find((a) => a.endsWith('.vtt'));
      if (!nome) {
        throw new ErroDominio('ingestao_falhou', 'Formato de legenda não reconhecido.', 502);
      }

      const conteudo = await readFile(join(pasta, nome), 'utf8');
      const formato = nome.endsWith('.json3') ? 'json3' : 'vtt';
      const segmentos = normalizarLegenda(conteudo, formato);

      if (segmentos.length === 0) {
        throw new ErroDominio(
          'ingestao_falhou',
          'A legenda veio vazia depois da normalização.',
          502,
        );
      }

      return { idioma, origem, segmentos };
    } finally {
      await rm(pasta, { recursive: true, force: true }).catch(() => {});
    }
  }
  async descobrirPlaylist(url: string, aoItem: (item: ItemPlaylist) => void, sinal?: AbortSignal): Promise<void> {
    let posicao = 0;
    const argsCookies = await this.#obterArgsCookies();
    const resultado = await this.#executar(this.#binario, [
      '--flat-playlist', '--dump-json', '--skip-download', '--yes-playlist', '--no-warnings', '--no-progress',
      ...argsCookies,
      url,
    ], this.#timeoutMs, this.#aoErro, sinal, (linha) => {
      let item: { id?: unknown; title?: unknown; playlist_index?: unknown; playlist_title?: unknown };
      try { item = JSON.parse(linha); } catch { throw new ErroDominio('playlist_ilegivel', 'A playlist devolveu dados ilegíveis.', 502); }
      aoItem({ youtubeId: typeof item.id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(item.id) ? item.id : null,
        titulo: typeof item.title === 'string' ? item.title : 'Vídeo indisponível', posicao: posicao++, ...(typeof item.playlist_title === 'string' ? {playlistTitulo:item.playlist_title.slice(0,500)} : {}) });
    });
    if (resultado.codigo !== 0) throw traduzirErroYtdlp(resultado.stderr);
  }

}

// --------------------------------------------------------------- auxiliares --

const NAVEGADORES_VALIDOS = new Set(['chrome', 'firefox', 'edge', 'brave', 'opera', 'safari', 'chromium']);

/**
 * Resolve os argumentos de cookies para o yt-dlp com base nas opções e
 * variáveis de ambiente. Prioridade: opções explícitas > variáveis de ambiente.
 * Cookies nunca são logados; apenas uma confirmação de qual método foi escolhido.
 */
function resolverArgsCookies(opcoes: OpcoesYtdlp, aoErro: (mensagem: string) => void): string[] {
  const browser = opcoes.cookiesBrowser ?? process.env.CONTEXTFLOW_YTDLP_COOKIES_BROWSER ?? '';
  if (browser.trim()) {
    const valor = browser.trim().toLowerCase();
    if (!NAVEGADORES_VALIDOS.has(valor)) {
      aoErro(`[ytdlp] CONTEXTFLOW_YTDLP_COOKIES_BROWSER="${browser}" não é um navegador suportado (${[...NAVEGADORES_VALIDOS].join(', ')}). Cookies não serão usados.`);
      return [];
    }
    return ['--cookies-from-browser', valor];
  }
  const arquivo = opcoes.cookiesArquivo ?? process.env.CONTEXTFLOW_YTDLP_COOKIES_FILE ?? '';
  if (arquivo.trim()) {
    return ['--cookies', arquivo.trim()];
  }
  return [];
}

function escolherIdioma(disponiveis: string[], preferidos: string[]): string | null {
  for (const preferido of preferidos) {
    const exato = disponiveis.find((d) => d.toLowerCase() === preferido.toLowerCase());
    if (exato) return exato;
  }
  for (const preferido of preferidos) {
    const base = preferido.split('-')[0]!.toLowerCase();
    const parcial = disponiveis.find((d) => d.toLowerCase().split('-')[0] === base);
    if (parcial) return parcial;
  }
  // Sem correspondência exata: usar o primeiro disponível, mas só se houver
  if (disponiveis.length > 0) return disponiveis[0]!;
  return null;
}

/** `20240115` → `2024-01-15T00:00:00.000Z`; vazio/ inválido → null. */
export function normalizarDataPublicacao(bruta: string | undefined): string | null {
  if (!bruta || !/^\d{8}$/.test(bruta)) return null;
  const ano = Number(bruta.slice(0, 4));
  const mes = Number(bruta.slice(4, 6));
  const dia = Number(bruta.slice(6, 8));
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  if (Number.isNaN(data.getTime())) return null;
  return data.toISOString();
}
