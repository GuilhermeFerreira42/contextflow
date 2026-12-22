/**
 * Implementação provisória em memória, usada na F1 para fechar o esqueleto com teste.
 * Ela existe para validar o contrato — será substituída na F2 pela persistente.
 */
import type { IdVideo, Video } from '@contextflow/compartilhado';
import { ErroDominio } from '../../nucleo/erros.ts';
import { compararVideos, ordemBiblioteca, type FiltroBiblioteca, type LidoDefinido, type PaginaBiblioteca, type PosicoesBiblioteca, type RepositorioBiblioteca, type ResultadoLoteLeitura } from './repositorio.ts';
import { idSituacaoResumo, rotuloSituacaoResumo } from './situacao-resumo.ts';

/** Cópia com a situação do resumo decidida pela regra única (espelho do SQL). */
const comSituacao = (v: Video): Video => ({ ...v, situacaoResumo: rotuloSituacaoResumo(v), situacaoResumoId: idSituacaoResumo(v) });

export class RepositorioBibliotecaMemoria implements RepositorioBiblioteca {
  private porIdMapa = new Map<IdVideo, Video>();

  async inserir(video: Video): Promise<void> {
    if (this.porIdMapa.has(video.id)) throw new Error(`vídeo duplicado por id: ${video.id}`);
    for (const existente of this.porIdMapa.values()) {
      if (existente.youtubeId === video.youtubeId) {
        throw new Error(`vídeo duplicado por youtubeId: ${video.youtubeId}`);
      }
    }
    this.porIdMapa.set(video.id, { ...video });
  }

  async atualizar(video: Video): Promise<void> {
    if (!this.porIdMapa.has(video.id)) throw new Error(`vídeo inexistente: ${video.id}`);
    this.porIdMapa.set(video.id, { ...video });
  }

  async porId(id: IdVideo): Promise<Video | null> {
    const v = this.porIdMapa.get(id);
    return v ? comSituacao(v) : null;
  }

  async porYoutubeId(youtubeId: string): Promise<Video | null> {
    for (const v of this.porIdMapa.values()) if (v.youtubeId === youtubeId) return comSituacao(v);
    return null;
  }

  /** Espelho das condições do SQLite: o mesmo filtro decide a lista e os IDs. */
  #filtrados(filtro: FiltroBiblioteca): Video[] {
    return [...this.porIdMapa.values()]
      .filter((v) => (!filtro.videoId || v.id === filtro.videoId))
      .filter((v) => (!filtro.estado || v.estado === filtro.estado))
      .filter((v) => (!filtro.canalId || v.canalId === filtro.canalId))
      .filter((v) => {
        if (!filtro.busca) return true;
        const alvo = `${v.titulo} ${v.canalNome ?? ''}`.toLowerCase();
        return alvo.includes(filtro.busca.toLowerCase());
      })
      .filter((v) => (!filtro.colecaoId || (v.colecaoIds ?? []).includes(filtro.colecaoId)))
      .filter((v) => (!filtro.playlistId || (v.playlistIds ?? []).includes(filtro.playlistId)))
      .filter((v) => (filtro.temResumo === undefined || Boolean(v.temResumo) === filtro.temResumo))
      .filter((v) => (!filtro.situacoes?.length || filtro.situacoes.includes(idSituacaoResumo(v))))
      .filter((v) => (!filtro.importadoDe || v.criadoEm >= filtro.importadoDe))
      .filter((v) => (!filtro.importadoAte || v.criadoEm < filtro.importadoAte))
      // F8, fatia 2: leitura e período do resumo exibido (espelho do SQLite).
      .filter((v) => (filtro.lido === undefined || Boolean(v.lidoEm) === filtro.lido))
      .filter((v) => (!filtro.resumoDe || (v.resumoEm != null && v.resumoEm >= filtro.resumoDe)))
      .filter((v) => (!filtro.resumoAte || (v.resumoEm != null && v.resumoEm < filtro.resumoAte)));
  }

  /** Espelho do SQLite: os IDs do conjunto, na mesma ordem de `consultar`. */
  async listarIds(filtro: FiltroBiblioteca): Promise<string[]> {
    return this.#filtrados(filtro).sort((a, b) => compararVideos(a, b, filtro)).map((v) => v.id);
  }

  /** SPEC 2026-12-22: espelho do SQLite — sem filtro; ID inexistente não volta. */
  async titulosPorIds(ids: string[]): Promise<Map<string, string>> {
    const mapa = new Map<string, string>();
    for (const id of ids) {
      const video = this.porIdMapa.get(id);
      if (video) mapa.set(id, video.titulo);
    }
    return mapa;
  }

  /** Espelho do SQLite: a posição é o índice na mesma ordem de `consultar`. */
  async posicoes(filtro: FiltroBiblioteca, ids: string[]): Promise<PosicoesBiblioteca> {
    const { campo } = ordemBiblioteca(filtro);
    if (campo === 'resumo' || campo === 'resumo_estado') {
      throw new ErroDominio('validacao', 'A posição não é calculada para esta ordenação.', 422);
    }
    const todos = this.#filtrados(filtro).sort((a, b) => compararVideos(a, b, filtro));
    const ordem = new Map(todos.map((v, indice) => [v.id, indice]));
    return {
      total: todos.length,
      itens: ids.map((id) => {
        const video = this.porIdMapa.get(id) ?? null;
        return { videoId: id, posicao: ordem.get(id) ?? null, video: video ? comSituacao(video) : null };
      }),
    };
  }

  async consultar(opcoes: { filtro: FiltroBiblioteca; cursor: string | null; limite: number }): Promise<PaginaBiblioteca> {
    const { filtro, cursor, limite } = opcoes;
    const todos = this.#filtrados(filtro).sort((a,b) => compararVideos(a,b,filtro));

    let inicio = 0;
    if (cursor) {
      const indice = todos.findIndex((v) => v.id === cursor);
      if (indice < 0) throw new Error(`cursor inválido: ${cursor}`);
      inicio = indice + 1;
    }

    const itens = todos.slice(inicio, inicio + limite).map(comSituacao);
    const ultimo = itens.at(-1);
    const temMais = inicio + limite < todos.length;
    return { itens, total: todos.length, proximoCursor: temMais && ultimo ? ultimo.id : null };
  }

  async remover(id: IdVideo): Promise<void> { this.porIdMapa.delete(id); }

  /** F8, fatia 2: marca como lido (grava a data/hora atual) ou não lido (zera). */
  async definirLido(id: IdVideo, lido: boolean): Promise<{ videoId: string; lido: boolean; lidoEm: string | null }> {
    const video = this.porIdMapa.get(id);
    if (!video) throw new ErroDominio('nao_encontrado', `Vídeo inexistente: ${id}`, 404);
    // Marcar de novo um vídeo já lido preserva a data da leitura (idempotente).
    video.lidoEm = lido ? video.lidoEm ?? new Date().toISOString() : null;
    return { videoId: id, lido, lidoEm: video.lidoEm };
  }

  /** SPEC 2026-12-20, §3.4: mesma regra de `definirLido`; ID inexistente é falha daquele ID. */
  async definirLidoEmLote(ids: IdVideo[], lido: boolean): Promise<ResultadoLoteLeitura> {
    const definidos: LidoDefinido[] = [];
    const falhas: ResultadoLoteLeitura['falhas'] = [];
    for (const id of ids) {
      const video = this.porIdMapa.get(id);
      if (!video) {
        falhas.push({ id, codigo: 'nao_encontrado', mensagem: `Vídeo inexistente: ${id}` });
        continue;
      }
      video.lidoEm = lido ? video.lidoEm ?? new Date().toISOString() : null;
      definidos.push({ videoId: id, lidoEm: video.lidoEm });
    }
    return { lido, processados: definidos.length, definidos, falhas };
  }

  async contagem(): Promise<number> {
    return this.porIdMapa.size;
  }
}
