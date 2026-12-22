/**
 * Tipos dos módulos da interface que os testes importam diretamente.
 *
 * Por que existe: `tsconfig.json` tem `allowJs: false` e exclui
 * `src/interface/publico`, então `tsc` não consegue inferir os tipos — sem
 * isto, importar `markdown.js` num teste quebra o `npm run build`.
 *
 * Manter os tipos declarados aqui (e não soltos no teste) tem um efeito
 * colateral útil: o contrato do módulo fica explícito num só lugar.
 */

declare module '*/interface/publico/js/markdown.js' {
  /** Renderiza Markdown em `alvo` e devolve o texto puro resultante. */
  export function renderizarMarkdown(texto: string, alvo: HTMLElementLike): string;
  /** URL absoluta permitida (http/https/mailto) ou `null`. */
  export function urlSegura(bruta: unknown): string | null;

  /** Só o que o renderizador usa do elemento — não é o DOM completo. */
  export interface HTMLElementLike {
    replaceChildren(...nos: unknown[]): void;
    append(...nos: unknown[]): void;
    textContent: string;
  }
}

declare module '*/interface/publico/js/previa-resumo.js' {
  /** Intervalo entre duas leituras da prévia enquanto o trabalho está ativo. */
  export const INTERVALO_PREVIA_MS: number;

  /** Retrato de `GET /api/trabalhos/:id/previa` — só o que a interface usa. */
  export interface RetratoPrevia {
    ativa: boolean;
    /** Só existe quando `ativa` (o motor responde `{ ativa: false }` no fim). */
    versao?: number;
    semMudanca?: boolean;
    etapa?: string;
    parte?: number | null;
    total?: number | null;
    final?: boolean;
    modo?: 'aguardando' | 'gerando' | 'pensando' | 'escrevendo';
    inicioEtapa?: number;
    trecho?: string;
    texto?: string | null;
    fluxo?: boolean | null;
  }

  /** Só o que os blocos de prévia usam do elemento — não é o DOM completo. */
  export interface ElementoPrevia {
    className: string;
    hidden: boolean;
    dataset: Record<string, string>;
    textContent: string;
    setAttribute(nome: string, valor: string): void;
    removeAttribute(nome: string): void;
    append(...nos: unknown[]): void;
    remove(): void;
  }

  /** Etapa em linguagem simples (`Pensando… · Parte 2 de 5`). */
  export function rotuloPrevia(previa: RetratoPrevia | null | undefined): string;
  /** Tempo desde o começo da etapa (`há 12s`, `há 1min 5s`). */
  export function tempoDecorrido(ms: number): string;

  export interface ClientePrevia {
    /** `ouvinte(retrato)` recebe o retrato atual, cada mudança e `null` no fim. */
    acompanhar(id: string, ouvinte: (retrato: RetratoPrevia | null) => void): () => void;
    obter(id: string): RetratoPrevia | null;
    pararTodos(): void;
    readonly ids: string[];
  }
  export function criarClientePrevia(opcoes: {
    api: (caminho: string) => Promise<RetratoPrevia>;
    intervaloMs?: number;
  }): ClientePrevia;

  export interface BlocoPrevia {
    elemento: ElementoPrevia;
    atualizar(retrato: RetratoPrevia | null): void;
    destruir(): void;
  }
  export interface FaixaPrevia {
    elemento: ElementoPrevia;
    atualizar(retrato: RetratoPrevia | null): void;
  }
  export function criarBlocoPrevia(): BlocoPrevia;
  export function criarFaixaPrevia(): FaixaPrevia;
}

declare module '*/interface/publico/js/preferencias-leitura.js' {
  export const CHAVE_VISUAL: string;
  export const LEITURA_PADRAO: Readonly<{ mostrarTempos: boolean; textoCorrido: boolean }>;
  export const FONTE_RESUMO: Readonly<{ minima: number; maxima: number; padrao: number; passo: number }>;
  export function lerVisual(): Record<string, unknown>;
  export function mesclarVisual(campos: Record<string, unknown>): boolean;
  export function lerLeitura(): { mostrarTempos: boolean; textoCorrido: boolean };
  export function salvarLeitura(leitura: { mostrarTempos?: boolean; textoCorrido?: boolean }): boolean;
  export function lerFonteResumo(): number;
  export function salvarFonteResumo(px: number): boolean;
}
