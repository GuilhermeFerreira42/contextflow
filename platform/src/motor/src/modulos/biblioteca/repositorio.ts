/**
 * Contrato do repositório de biblioteca.
 *
 * A persistência real (SQLite/arquivo + migrações) entra na F2. Aqui o contrato é
 * declarado e uma implementação em memória permite fechar F1 com teste real.
 * Trocar a implementação NÃO pode mudar este contrato.
 */
import type { IdVideo, Video } from '@contextflow/compartilhado';
import { rotuloSituacaoResumo, type SituacaoResumoId } from './situacao-resumo.ts';

export interface FiltroBiblioteca {
  busca?: string;
  /**
   * Restringe a consulta a UM vídeo, combinado com os demais filtros. Serve
   * para a interface saber se o filtro atual esconde um vídeo que acabou de
   * entrar, sem reimplementar a regra de filtro fora do motor.
   */
  videoId?: string;
  estado?: Video['estado'];
  canalId?: string;
  /** F5: filtro por vínculo exato com uma coleção. */
  colecaoId?: string;
  playlistId?: string;
  /** F5: filtro por presença de resumo. */
  temResumo?: boolean;
  /**
   * Filtro por situação do resumo (múltipla): ids do catálogo de
   * `situacao-resumo.ts`. Vazio ou ausente = todas as situações.
   */
  situacoes?: SituacaoResumoId[];
  /**
   * F5-UI: recorte por data de importação, usado pela árvore lateral
   * ("Data de importação" → Novembro 2026). ISO 8601, intervalo semiaberto
   * `[inicio, fim)`. Aditivo: quem não passar continua vendo tudo.
   */
  importadoDe?: string;
  importadoAte?: string;
  /**
   * F8, fatia 2: filtro de leitura. `true` = só lidos (`lido_em` preenchido);
   * `false` = só não lidos; ausente = todos.
   */
  lido?: boolean;
  /**
   * F8, fatia 2: recorte pelo instante do resumo exibido (coluna "Resumo em"),
   * ISO 8601, intervalo semiaberto `[resumoDe, resumoAte)`. Vídeo sem resumo
   * pronto nunca entra. Aditivo: quem não passar continua vendo tudo.
   */
  resumoDe?: string;
  resumoAte?: string;
  /**
   * Campo de ordenação. `resumo` ordena pelo texto da versão exibida (células
   * vazias sempre por último), `resumo_estado` pelo rótulo exibido na coluna
   * "Situação do resumo" e `resumo_em` pelo instante gravado em que o resumo
   * exibido ficou pronto (sem resumo sempre por último).
   */
  ordenacao?: 'criado_em' | 'titulo' | 'canal' | 'duracao' | 'estado' | 'resumo' | 'resumo_estado' | 'resumo_em';
  /** F5: direção da ordenação. */
  ordenacaoDirecao?: 'asc' | 'desc';
}

export interface PaginaBiblioteca {
  itens: Video[];
  total: number;
  /** Cursor opaco para a próxima página; null quando acabou. */
  proximoCursor: string | null;
}

/**
 * Um vídeo pedido e a posição dele no conjunto filtrado e ordenado — o que a
 * interface precisa para inserir a linha no lugar certo sem recarregar a
 * lista (SPEC f8, fatia 1).
 */
export interface PosicaoVideo {
  videoId: string;
  /** Índice base zero no conjunto; `null` quando o filtro esconde ou o vídeo não existe. */
  posicao: number | null;
  /** Vídeo completo (a mesma projeção da lista); `null` quando não existe. */
  video: Video | null;
}

export interface PosicoesBiblioteca {
  /** Tamanho do conjunto filtrado no momento da consulta. */
  total: number;
  itens: PosicaoVideo[];
}

/** Um vídeo cujo estado de leitura foi gravado, com a data/hora que ficou no banco. */
export interface LidoDefinido {
  videoId: string;
  lidoEm: string | null;
}

/**
 * Resultado da leitura em lote (SPEC 2026-12-20, §3.4). `processados` é
 * `definidos.length`; cada ID pedido está em `definidos` ou em `falhas` —
 * nunca nos dois. O bloco inteiro é desfeito se algo inesperado falhar, então
 * "erro" nunca significa "metade aplicada".
 */
export interface ResultadoLoteLeitura {
  lido: boolean;
  processados: number;
  definidos: LidoDefinido[];
  falhas: { id: string; codigo: string; mensagem: string }[];
}

export interface RepositorioBiblioteca {
  inserir(video: Video): Promise<void>;
  atualizar(video: Video): Promise<void>;
  porId(id: IdVideo): Promise<Video | null>;
  porYoutubeId(youtubeId: string): Promise<Video | null>;
  consultar(opcoes: { filtro: FiltroBiblioteca; cursor: string | null; limite: number }): Promise<PaginaBiblioteca>;
  /**
   * Todos os IDs que atendem ao filtro, sem paginação e sem carregar o vídeo.
   * É o que alimenta "Selecionar todos os resultados" (SPEC f7, item 1): a
   * seleção é feita por ID estável, não pelas linhas desenhadas. As MESMAS
   * condições de `consultar` decidem os dois conjuntos.
   *
   * SPEC 2026-12-22-ordem-da-tela: os IDs saem na MESMA ordem de `consultar`
   * (mesmo filtro, mesma ordenação; sem `ordenacao`, o padrão da listagem).
   */
  listarIds(filtro: FiltroBiblioteca): Promise<string[]>;
  /**
   * Posição de cada vídeo no conjunto filtrado e ordenado, com o vídeo
   * completo. A posição é a do MESMO desempate da listagem (`criado_em` e
   * `id`), então inserir a linha em `posicao` reproduz a ordem do motor.
   */
  posicoes(filtro: FiltroBiblioteca, ids: string[]): Promise<PosicoesBiblioteca>;
  /**
   * SPEC 2026-12-22: título de cada vídeo pedido, sem carregar o vídeo e sem
   * filtro — a seleção pode conter IDs fora da consulta atual. ID inexistente
   * simplesmente não volta no mapa.
   */
  titulosPorIds(ids: string[]): Promise<Map<string, string>>;
  /**
   * F8, fatia 2: marca o vídeo como lido (grava a data/hora atual) ou não
   * lido (zera). Informa o estado desejado — não alterna. Vídeo inexistente
   * é erro de domínio `nao_encontrado` (404).
   */
  definirLido(id: IdVideo, lido: boolean): Promise<{ videoId: string; lido: boolean; lidoEm: string | null }>;
  /**
   * SPEC 2026-12-20, §3.4: grava o estado de leitura de vários vídeos com a
   * MESMA expressão e a mesma idempotência de `definirLido`, em UMA transação:
   * erro inesperado desfaz o bloco inteiro. ID inexistente é falha daquele
   * ID (`nao_encontrado`), não do bloco.
   */
  definirLidoEmLote(ids: IdVideo[], lido: boolean): Promise<ResultadoLoteLeitura>;
  contagem(): Promise<number>;
  remover(id: IdVideo): Promise<void>;
}

export const CAMPOS_ORDENACAO = ['criado_em', 'titulo', 'canal', 'duracao', 'estado', 'resumo', 'resumo_estado', 'resumo_em'] as const;

export function ordemBiblioteca(filtro: FiltroBiblioteca) {
  const campo = filtro.ordenacao ?? 'criado_em';
  const direcao = filtro.ordenacaoDirecao ?? (campo === 'criado_em' ? 'desc' : 'asc');
  return { campo, direcao };
}

const compararTexto = (a: string, b: string) => {
  const ascii = (v: string) => v.replace(/[A-Z]/g, c => c.toLowerCase());
  const x = ascii(a), y = ascii(b);
  return x < y ? -1 : x > y ? 1 : 0;
};
export function compararVideos(a: Video, b: Video, filtro: FiltroBiblioteca): number {
  const { campo, direcao } = ordemBiblioteca(filtro);
  const sinal = direcao === 'asc' ? 1 : -1;
  let principal: number;
  switch (campo) {
    case 'titulo': principal = compararTexto(a.titulo, b.titulo); break;
    case 'canal': principal = compararTexto(a.canalNome ?? '', b.canalNome ?? ''); break;
    case 'duracao': principal = (a.duracaoSegundos ?? -1) - (b.duracaoSegundos ?? -1); break;
    case 'estado': principal = compararTexto(a.estado, b.estado); break;
    case 'resumo_estado': principal = compararTexto(rotuloSituacaoResumo(a), rotuloSituacaoResumo(b)); break;
    // O repositório em memória não guarda texto de resumo: a ordem fica pelo desempate estável.
    case 'resumo': principal = 0; break;
    case 'resumo_em': {
      const x = a.resumoEm ?? null, y = b.resumoEm ?? null;
      if (x === null || y === null) {
        // Sem resumo vai para o fim nas duas direções (espelho do SQLite).
        if (x !== y) return x === null ? 1 : -1;
        principal = 0;
      } else principal = x < y ? -1 : x > y ? 1 : 0;
      break;
    }
    default: principal = a.criadoEm < b.criadoEm ? -1 : a.criadoEm > b.criadoEm ? 1 : 0;
  }
  if (principal) return principal * sinal;
  if (a.criadoEm !== b.criadoEm) return a.criadoEm > b.criadoEm ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
