import { mkdir, readFile, writeFile, rm, chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { ErroValidacao } from '../../nucleo/erros.ts';

export const NAVEGADORES_SUPORTADOS = [
  { id: '', nome: 'Desativado (padrão)' },
  { id: 'chrome', nome: 'Google Chrome' },
  { id: 'edge', nome: 'Microsoft Edge' },
  { id: 'firefox', nome: 'Mozilla Firefox' },
  { id: 'brave', nome: 'Brave' },
  { id: 'opera', nome: 'Opera' },
  { id: 'chromium', nome: 'Chromium' },
] as const;

export interface ConfigYoutube {
  cookiesBrowser: string | null;
}

export interface ConfigYoutubePublica {
  cookiesBrowser: string | null;
  temCookiesArquivo: boolean;
  navegadores: typeof NAVEGADORES_SUPORTADOS;
}

export class ConfiguracaoYoutube {
  readonly pastaDados: string;
  readonly #caminhoConfig: string;
  readonly #caminhoCookies: string;
  #cache: ConfigYoutube | null = null;

  constructor(pastaDados: string) {
    this.pastaDados = pastaDados;
    this.#caminhoConfig = join(pastaDados, 'youtube-config.json');
    this.#caminhoCookies = join(pastaDados, 'youtube-cookies.txt');
  }

  get caminhoArquivoCookies(): string {
    return this.#caminhoCookies;
  }

  async obter(): Promise<ConfigYoutube> {
    if (this.#cache) return this.#cache;
    try {
      const conteudo = await readFile(this.#caminhoConfig, 'utf8');
      const dados = JSON.parse(conteudo) as Partial<ConfigYoutube>;
      this.#cache = {
        cookiesBrowser: typeof dados.cookiesBrowser === 'string' && dados.cookiesBrowser.trim() ? dados.cookiesBrowser.trim() : null,
      };
    } catch {
      this.#cache = { cookiesBrowser: null };
    }
    return this.#cache;
  }

  async temArquivoCookies(): Promise<boolean> {
    try {
      const conteudo = await readFile(this.#caminhoCookies, 'utf8');
      return conteudo.trim().length > 0;
    } catch {
      return false;
    }
  }

  async publica(): Promise<ConfigYoutubePublica> {
    const config = await this.obter();
    const temCookiesArquivo = await this.temArquivoCookies();
    return {
      cookiesBrowser: config.cookiesBrowser,
      temCookiesArquivo,
      navegadores: NAVEGADORES_SUPORTADOS,
    };
  }

  async salvar(entrada: unknown): Promise<ConfigYoutubePublica> {
    if (!entrada || typeof entrada !== 'object') {
      throw new ErroValidacao('Dados inválidos para configuração de YouTube.');
    }
    const e = entrada as Record<string, unknown>;

    let browser: string | null = null;
    if (typeof e.cookiesBrowser === 'string') {
      const valor = e.cookiesBrowser.trim().toLowerCase();
      if (valor) {
        if (!NAVEGADORES_SUPORTADOS.some(n => n.id === valor)) {
          throw new ErroValidacao('Navegador não suportado.');
        }
        browser = valor;
      }
    }

    await mkdir(this.pastaDados, { recursive: true, mode: 0o700 });

    if (e.removerCookiesArquivo === true) {
      await rm(this.#caminhoCookies, { force: true }).catch(() => {});
    } else if (typeof e.cookiesTexto === 'string' && e.cookiesTexto.trim()) {
      await writeFile(this.#caminhoCookies, e.cookiesTexto.trim(), { mode: 0o600, encoding: 'utf8' });
      if (process.platform !== 'win32') await chmod(this.#caminhoCookies, 0o600);
    }

    this.#cache = { cookiesBrowser: browser };
    await writeFile(this.#caminhoConfig, JSON.stringify(this.#cache, null, 2), { mode: 0o600, encoding: 'utf8' });
    if (process.platform !== 'win32') await chmod(this.#caminhoConfig, 0o600);

    return this.publica();
  }

  async obterOpcoesYtdlp(): Promise<{ cookiesBrowser?: string; cookiesArquivo?: string }> {
    const config = await this.obter();
    const temArquivo = await this.temArquivoCookies();
    if (config.cookiesBrowser) {
      return { cookiesBrowser: config.cookiesBrowser };
    }
    if (temArquivo) {
      return { cookiesArquivo: this.#caminhoCookies };
    }
    return {};
  }
}
