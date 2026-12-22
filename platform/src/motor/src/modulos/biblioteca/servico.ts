/** Biblioteca: regras de consulta e ações por identidade; SQL fica nos repositórios. */
import { randomUUID } from 'node:crypto';
import type { Video, Colecao, AcaoLote } from '@contextflow/compartilhado';
import { ErroDominio, ErroNaoEncontrado, ErroValidacao } from '../../nucleo/erros.ts';
import { CAMPOS_ORDENACAO, type FiltroBiblioteca, type PaginaBiblioteca, type PosicoesBiblioteca, type RepositorioBiblioteca, type ResultadoLoteLeitura } from './repositorio.ts';
import { SITUACOES_RESUMO, type SituacaoResumo, type SituacaoResumoId } from './situacao-resumo.ts';
import type { RepositorioColecoes } from '../../persistencia/repositorio-colecoes.ts';

export function validarIds(entrada: unknown): string[] {
  if (!Array.isArray(entrada) || !entrada.length || !entrada.every(id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,150}$/.test(id)))
    throw new ErroValidacao('Informe uma lista não vazia de IDs válidos.');
  return [...new Set(entrada as string[])];
}

/** Ordenação da consulta — a mesma validação para a lista, os IDs e as posições. */
function validarOrdenacao(entrada: ParametrosConsulta): void {
  if (entrada.ordenacao && !(CAMPOS_ORDENACAO as readonly string[]).includes(entrada.ordenacao)) throw new ErroValidacao('Ordenação inválida.');
  if (entrada.ordenacaoDirecao && !['asc','desc'].includes(entrada.ordenacaoDirecao)) throw new ErroValidacao('Direção deve ser asc ou desc.');
}
export interface ResultadoLote {
  processados: number;
  falhas: { id: string; codigo: string; mensagem: string }[];
  trabalhoId?: string;
}
/** Parâmetros das rotas de consulta da biblioteca (lista e IDs). */
export interface ParametrosConsulta {
  busca?: string; estado?: string; canalId?: string; colecaoId?: string; playlistId?: string; temResumo?: boolean;
  /** Um vídeo específico, combinado com os demais filtros (visibilidade sob o filtro atual). */
  videoId?: string;
  /** Situações do resumo (múltipla), separadas por vírgula: ids de `SITUACOES_RESUMO`. */
  situacoes?: string;
  importadoDe?: string; importadoAte?: string;
  /** F8, fatia 2: `true` = só lidos, `false` = só não lidos, ausente = todos. */
  lido?: boolean;
  /** F8, fatia 2: período do resumo exibido (coluna "Resumo em"), ISO 8601, semiaberto. */
  resumoDe?: string; resumoAte?: string;
  ordenacao?: string; ordenacaoDirecao?: string; cursor?: string; limite?: string;
}

/** Data/hora ISO 8601 válida (com ou sem hora). O texto é comparado no banco. */
const DATA_ISO = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
function instanteIso(valor: string, campo: string): string {
  // `Date.parse` aceita 30/02 e 31/04 (rola para o mês seguinte): a data do
  // calendário é conferida componente a componente.
  const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor);
  const ano = Number(partes?.[1]), mes = Number(partes?.[2]), dia = Number(partes?.[3]);
  const calendario = new Date(Date.UTC(ano, mes - 1, dia));
  const dataExiste = Boolean(partes) && calendario.getUTCFullYear() === ano
    && calendario.getUTCMonth() === mes - 1 && calendario.getUTCDate() === dia;
  if (!DATA_ISO.test(valor) || !dataExiste || Number.isNaN(Date.parse(valor))) {
    throw new ErroValidacao(`${campo} deve ser uma data/hora ISO 8601 válida.`);
  }
  return valor;
}

interface DependenciasBiblioteca {
  colecoes?: RepositorioColecoes;
  reimportar?: (videos: Video[], chave: string) => Promise<string>;
  cancelarImportacoes?: (youtubeId: string) => Promise<void>;
}
export class ServicoBiblioteca {
  readonly #repositorio: RepositorioBiblioteca;
  readonly #dependencias: DependenciasBiblioteca;
  constructor(repositorio: RepositorioBiblioteca, dependencias: DependenciasBiblioteca = {}) {
    this.#repositorio = repositorio; this.#dependencias = dependencias;
  }
  /**
   * Filtro da consulta — uma leitura única dos parâmetros, usada pela
   * listagem paginada e por `listarIds` (SPEC f7, item 1): "todos os
   * resultados" é exatamente o conjunto que a lista mostra.
   */
  #filtro(entrada: ParametrosConsulta): FiltroBiblioteca {
    if (entrada.estado && !['novo','importando','pronto','parcial','erro'].includes(entrada.estado)) throw new ErroValidacao('Estado de vídeo inválido.');
    if (entrada.playlistId && !/^[A-Za-z0-9_-]{2,150}$/.test(entrada.playlistId)) throw new ErroValidacao('Playlist inválida.');
    if (entrada.videoId && !/^[A-Za-z0-9_-]{1,150}$/.test(entrada.videoId)) throw new ErroValidacao('Vídeo inválido.');
    const situacoes = entrada.situacoes?.split(',').map(s => s.trim()).filter(Boolean) ?? [];
    if (situacoes.some(s => !SITUACOES_RESUMO.some(c => c.id === s))) throw new ErroValidacao('Situação de resumo inválida.');
    return {
      ...(entrada.busca ? {busca:entrada.busca} : {}), ...(entrada.videoId ? {videoId:entrada.videoId} : {}),
      ...(entrada.estado ? {estado:entrada.estado as Video['estado']} : {}),
      ...(entrada.canalId ? {canalId:entrada.canalId} : {}), ...(entrada.colecaoId ? {colecaoId:entrada.colecaoId} : {}),
      ...(entrada.playlistId ? {playlistId:entrada.playlistId} : {}),
      ...(entrada.temResumo !== undefined ? {temResumo:entrada.temResumo} : {}),
      ...(situacoes.length ? {situacoes:[...new Set(situacoes)] as SituacaoResumoId[]} : {}),
      ...(entrada.importadoDe ? {importadoDe:entrada.importadoDe} : {}), ...(entrada.importadoAte ? {importadoAte:entrada.importadoAte} : {}),
      ...(entrada.lido !== undefined ? {lido:entrada.lido} : {}),
      ...(entrada.resumoDe ? {resumoDe:instanteIso(entrada.resumoDe, 'resumoDe')} : {}),
      ...(entrada.resumoAte ? {resumoAte:instanteIso(entrada.resumoAte, 'resumoAte')} : {}),
      ...(entrada.ordenacao ? {ordenacao:entrada.ordenacao as FiltroBiblioteca['ordenacao']} : {}),
      ...(entrada.ordenacaoDirecao ? {ordenacaoDirecao:entrada.ordenacaoDirecao as FiltroBiblioteca['ordenacaoDirecao']} : {}),
    };
  }
  async consultar(entrada: ParametrosConsulta): Promise<PaginaBiblioteca> {
    const limite = entrada.limite === undefined ? 50 : Number(entrada.limite);
    if (!Number.isInteger(limite) || limite < 1 || limite > 500) throw new ErroValidacao('limite deve ser inteiro entre 1 e 500');
    validarOrdenacao(entrada);
    return this.#repositorio.consultar({filtro:this.#filtro(entrada), cursor:entrada.cursor ?? null, limite});
  }
  /**
   * IDs de todo o conjunto de resultados do filtro, sem paginação e sem
   * carregar vídeo, miniatura ou resumo, na ordem da listagem (SPEC
   * 2026-12-22-ordem-da-tela). `total` é o tamanho do conjunto.
   */
  async listarIds(entrada: ParametrosConsulta): Promise<{ ids: string[]; total: number }> {
    validarOrdenacao(entrada);
    const ids = await this.#repositorio.listarIds(this.#filtro(entrada));
    return { ids, total: ids.length };
  }
  /**
   * Posição de cada vídeo no conjunto filtrado e ordenado (SPEC f8, fatia 1).
   * Os MESMOS filtros e ordenação da listagem decidem a posição; o teto de 100
   * ids mantém a consulta barata e a URL dentro do limite do servidor.
   */
  async posicoes(entrada: ParametrosConsulta, ids: string[]): Promise<PosicoesBiblioteca> {
    const validos = validarIds(ids);
    if (validos.length > 100) throw new ErroValidacao('Informe no máximo 100 vídeos por consulta de posição.');
    validarOrdenacao(entrada);
    return this.#repositorio.posicoes(this.#filtro(entrada), validos);
  }
  async obter(id: string): Promise<Video> {
    const video = await this.#repositorio.porId(id);
    if (!video) throw new ErroNaoEncontrado(`Vídeo não encontrado: ${id}`);
    return video;
  }
  async total(): Promise<number> { return this.#repositorio.contagem(); }
  /**
   * F8, fatia 2: marca o vídeo como lido ou não lido. Informa o estado
   * desejado — não alterna. Regerar o resumo não mexe aqui.
   */
  async definirLido(id: string, lido: boolean): Promise<{ videoId: string; lido: boolean; lidoEm: string | null }> {
    if (typeof lido !== 'boolean') throw new ErroValidacao('Informe lido (verdadeiro ou falso).');
    return this.#repositorio.definirLido(id, lido);
  }
  /**
   * SPEC 2026-12-20, §3.4: leitura em lote. Informa o estado desejado para
   * TODOS os IDs — ninguém é invertido. A validação é a mesma das outras
   * ações em lote (`validarIds`): lista não vazia de IDs válidos, sem
   * repetidos; corpo inválido é 422 e nada é gravado.
   */
  async definirLidoEmLote(entradaIds: unknown, lido: unknown): Promise<ResultadoLoteLeitura> {
    if (typeof lido !== 'boolean') throw new ErroValidacao('Informe lido (verdadeiro ou falso).');
    const ids = validarIds(entradaIds);
    return this.#repositorio.definirLidoEmLote(ids, lido);
  }
  /** Catálogo de situações do resumo: a interface monta o filtro com estes ids e rótulos. */
  listarSituacoesResumo(): { itens: SituacaoResumo[] } { return { itens: [...SITUACOES_RESUMO] }; }
  async acaoLote(acao: AcaoLote, entradaIds: string[], colecaoId?: string, chaveRequisicao: string = randomUUID()): Promise<ResultadoLote> {
    const ids = validarIds(entradaIds);
    if (!['reimportar','remover','colecao'].includes(acao)) throw new ErroValidacao('Ação em lote inválida.');
    if (acao === 'colecao' && !colecaoId) throw new ErroValidacao('Escolha uma coleção.');
    const resultado: ResultadoLote = {processados:0,falhas:[]};
    const falha = (id: string, erro: unknown) => resultado.falhas.push({id,
      codigo:erro instanceof ErroDominio ? erro.codigo : 'erro_interno',
      mensagem:erro instanceof ErroDominio ? erro.message : 'Não foi possível concluir a operação.',
    });
    const reimportar: Video[] = [];
    for (const id of ids) {
      try {
        if (acao === 'reimportar') { reimportar.push(await this.obter(id)); continue; }
        if (acao === 'remover') {
          const existente = await this.#repositorio.porId(id);
          if (existente) await this.#dependencias.cancelarImportacoes?.(existente.youtubeId);
          await this.#repositorio.remover(id);
        } else await this.adicionarVideosColecao(colecaoId!, [id]);
        resultado.processados++;
      } catch (erro) { falha(id, erro); }
    }
    if (reimportar.length) {
      try {
        if (!this.#dependencias.reimportar) throw new ErroDominio('indisponivel', 'Fila de importação não disponível.', 503);
        resultado.trabalhoId = await this.#dependencias.reimportar(reimportar, chaveRequisicao);
        resultado.processados += reimportar.length;
      } catch (erro) { for (const v of reimportar) falha(v.id, erro); }
    }
    return resultado;
  }
  #colecoes(): RepositorioColecoes {
    if (!this.#dependencias.colecoes) throw new ErroDominio('indisponivel', 'Coleções não disponíveis.', 503);
    return this.#dependencias.colecoes;
  }
  async listarColecoes(): Promise<{itens:Colecao[]}> { return this.#colecoes().listar(); }
  async criarColecao(titulo: string): Promise<Colecao> { return this.#colecoes().criar(titulo); }
  async adicionarVideosColecao(id: string, entrada: string[]): Promise<{adicionados:number;jaExistiam:number}> {
    return this.#colecoes().adicionar(id, validarIds(entrada));
  }
  async removerVideoColecao(id: string, videoId: string): Promise<void> { this.#colecoes().remover(id, videoId); }
  async renomearColecao(id: string, titulo: string): Promise<Colecao> { return this.#colecoes().renomear(id, titulo); }
  async excluirColecao(id: string): Promise<{removida:true;desvinculados:number}> { return this.#colecoes().excluir(id); }
  async esvaziarColecao(id: string): Promise<{removidos:number}> { return this.#colecoes().esvaziar(id); }
  async obterColecao(id: string): Promise<Colecao> { return this.#colecoes().obter(id); }
  async listarPlaylists() { return this.#colecoes().playlists(); }
  async listarCanais() { return this.#colecoes().canais(); }
  async listarMeses() { return this.#colecoes().meses(); }
}
