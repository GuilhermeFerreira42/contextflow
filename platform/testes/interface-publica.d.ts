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

  /** Formato padrão da exportação da seleção (SPEC 2026-12-22). */
  export const FORMATO_EXPORTACAO_PADRAO: 'txt';
  export function lerFormatoExportacao(): 'txt' | 'md';
  export function salvarFormatoExportacao(formato: string): boolean;
}

declare module '*/interface/publico/js/copiar-texto.js' {
  /** Texto puro de um resumo já renderizado, com os blocos separados. */
  export function textoPuroDe(raiz: unknown): string;
  /** Texto puro de um resumo em Markdown (renderiza e extrai do DOM). */
  export function textoPlano(markdown: string): string;
  /** Escreve na área de transferência; rejeita quando o navegador não deixa. */
  export function copiarTexto(texto: string): Promise<void>;
}

declare module '*/interface/publico/js/texto-puro.js' {
  /** Texto puro equivalente a `textoPlano`, sem criar nenhum nó. */
  export function textoPuroDeMarkdown(markdown: string): string;
}

declare module '*/interface/publico/js/exportar-selecao.js' {
  export type TipoConteudo = 'resumo' | 'transcricao';
  export type FormatoExportacao = 'txt' | 'md';
  export type MotivoSemConteudo = 'sem_resumo' | 'sem_transcricao' | 'nao_encontrado';

  /** Segmento de transcrição, como o motor devolve. */
  export interface SegmentoConteudo {
    inicioMs: number;
    fimMs?: number;
    texto: string;
  }

  /** Item da resposta de `POST /api/biblioteca/conteudo`. */
  export interface ItemConteudo {
    id: string;
    titulo: string | null;
    motivo: MotivoSemConteudo | null;
    texto?: string;
    segmentos?: SegmentoConteudo[];
  }

  export interface ArquivoExportado {
    nome: string;
    conteudo: string;
  }

  export const TIPOS_CONTEUDO: readonly TipoConteudo[];
  export const FORMATOS: readonly FormatoExportacao[];
  /** Parte do título que cabe no nome do arquivo, em caracteres. */
  export const LIMITE_TITULO: number;

  /** `[12:34]` até 59:59 e `[1:12:34]` a partir de uma hora. */
  export function tempoLegivel(ms: number): string;
  export function temConteudo(item: ItemConteudo, tipo: TipoConteudo): boolean;
  export function itensComConteudo(itens: ItemConteudo[], tipo: TipoConteudo): ItemConteudo[];
  export function contarMotivos(itens: ItemConteudo[]): Record<MotivoSemConteudo, number>;
  export function conteudoDoItem(item: ItemConteudo, tipo: TipoConteudo, formato: FormatoExportacao): string;
  export function blocoDoItem(item: ItemConteudo, tipo: TipoConteudo, formato: FormatoExportacao): string;
  export function montarTextoDeCopia(itens: ItemConteudo[], tipo: TipoConteudo): string;
  export function nomeSeguro(titulo: string | null | undefined): string;
  export function nomeDeArquivo(titulo: string, tipo: TipoConteudo, formato: FormatoExportacao): string;
  export function montarArquivos(itens: ItemConteudo[], tipo: TipoConteudo, formato: FormatoExportacao): ArquivoExportado[];
  export function nomeDoZip(tipo: TipoConteudo, data?: Date): string;
  export function mensagemDeResultado(opcoes: {
    acao: 'copiar' | 'exportar';
    tipo: TipoConteudo;
    total: number;
    incluidos: number;
    motivos?: Partial<Record<MotivoSemConteudo, number>>;
    arquivo?: string | null;
  }): string;
}

declare module '*/interface/publico/js/ordem-da-tela.js' {
  /**
   * IDs selecionados na ordem da tela (SPEC 2026-12-22-ordem-da-tela): quem
   * está em `idsDaTela` entra na posição da grade; quem não está vai para o
   * fim, na ordem de entrada. Não altera as entradas.
   */
  export function ordenarPelaTela(selecionados: Iterable<string>, idsDaTela: Iterable<string>): string[];
}

declare module '*/interface/publico/js/zip.js' {
  export interface EntradaZip {
    nome: string;
    /** Texto (codificado em UTF-8) ou bytes. */
    dados: string | Uint8Array;
  }

  /** CRC-32 de bytes ou de texto (codificado em UTF-8). */
  export function crc32(dados: string | Uint8Array): number;
  /** ZIP armazenado (método 0), com nomes em UTF-8. */
  export function criarZip(entradas: EntradaZip[], data?: Date): Uint8Array;
}
