/**
 * Integração entre a fila e as notificações (SPEC f7-selecao-resultados-notificacoes, item 3).
 *
 * `registrarTerminal` é o gancho da transição terminal de um trabalho: roda
 * dentro da mesma transação de quem termina o trabalho, então a notificação
 * e o estado final são gravados juntos — ou nenhum dos dois. É por isso que
 * polling, mudança de fase e porcentagem nunca criam notificação: só o fim
 * do trabalho passa por aqui.
 *
 * Quem notifica:
 *  - trabalho RAIZ de importação (vídeo avulso, playlist, lote). Item de
 *    playlist/lote nunca notifica: um playlist grande dá uma notificação, com
 *    as contagens, e não uma por item;
 *  - grupo de resumos (`lote:<chave>` de um pedido, `auto:<raiz>` dos
 *    resumos automáticos de uma importação): uma notificação quando o último
 *    trabalho do grupo termina. Trabalho sem grupo, ou repetido depois de o
 *    grupo já ter notificado, notifica sozinho.
 */
import type { Banco } from '../../persistencia/banco.ts';
import { ErroNaoEncontrado, ErroValidacao } from '../../nucleo/erros.ts';
import type { RegistroTrabalho, RepositorioTrabalhos } from '../../persistencia/repositorio-trabalhos.ts';
import { montarNotificacaoDeGrupo, montarNotificacaoDeTrabalho, type GrupoNotificacao, type GrupoResumos } from './regras.ts';
import { RepositorioNotificacoes, type NotificacaoLida } from './repositorio.ts';

interface LinhaGrupo {
  id: string;
  estado: string;
  erro_codigo: string | null;
  escopo: string;
}

export class ServicoNotificacoes {
  readonly #repo: RepositorioNotificacoes;
  readonly #trabalhos: RepositorioTrabalhos;
  readonly #banco: Banco;
  constructor(repo: RepositorioNotificacoes, trabalhos: RepositorioTrabalhos) {
    this.#repo = repo;
    this.#trabalhos = trabalhos;
    this.#banco = trabalhos.banco;
  }

  /** Transição terminal de um trabalho: cria a notificação que couber, uma única vez. */
  registrarTerminal(trabalhoId: string): void {
    const r = this.#trabalhos.registro(trabalhoId);
    if (r.pai_id !== null) return;
    if (r.tipo === 'gerar-resumo') this.#registrarResumo(r);
    else this.#registrarImportacao(r);
  }

  #registrarImportacao(r: RegistroTrabalho): void {
    const detalhe = this.#trabalhos.detalhe(r.id);
    this.#repo.inserir(montarNotificacaoDeTrabalho(this.#chaveDoTrabalho(r.id), {
      id: r.id, tipo: r.tipo, estado: r.estado, erroCodigo: r.erro_codigo,
      referencia: detalhe.titulo, videoId: detalhe.videoIdBiblioteca,
      classificacao: detalhe.classificacao, contadores: detalhe.contadores,
    }));
  }

  #registrarResumo(r: RegistroTrabalho): void {
    const escopo = this.#escopo(r);
    const grupo = typeof escopo.grupo === 'string' && escopo.grupo ? escopo.grupo : null;
    if (grupo) {
      const chaveDoGrupo = `grupo:${grupo}`;
      // O grupo já avisou (a notificação pode ter sido removida pelo usuário:
      // a marca no escopo fica). Então este é um trabalho repetido: avisa sozinho.
      const jaNotificou = Boolean(escopo.grupoNotificado) || this.#repo.existeChave(chaveDoGrupo);
      if (!jaNotificou) {
        // Ainda há trabalho do grupo por terminar: quem notifica é o último.
        if (this.#grupoAtivo(grupo)) return;
        this.#repo.inserir(montarNotificacaoDeGrupo(this.#resumoDoGrupo(grupo, chaveDoGrupo)));
        this.#banco.db.prepare(`UPDATE trabalhos SET escopo=json_set(escopo,'$.grupoNotificado',1)
          WHERE tipo='gerar-resumo' AND json_extract(escopo,'$.grupo')=?`).run(grupo);
        return;
      }
    }
    const videoId = typeof escopo.videoId === 'string' && escopo.videoId ? escopo.videoId : null;
    this.#repo.inserir(montarNotificacaoDeTrabalho(this.#chaveDoTrabalho(r.id), {
      id: r.id, tipo: r.tipo, estado: r.estado, erroCodigo: r.erro_codigo,
      referencia: this.#tituloDoVideo(videoId) ?? this.#trabalhos.detalhe(r.id).titulo, videoId,
    }));
  }

  /** Cada transição terminal genuína de um trabalho tem a sua chave. */
  #chaveDoTrabalho(id: string): string {
    return `trabalho:${id}:${this.#repo.contarDoTrabalho(id) + 1}`;
  }

  #escopo(r: RegistroTrabalho): Record<string, unknown> {
    try { return JSON.parse(r.escopo) as Record<string, unknown>; } catch { return {}; }
  }

  #grupoAtivo(grupo: string): boolean {
    return Number(this.#banco.db.prepare(`SELECT COUNT(*) n FROM trabalhos
      WHERE tipo='gerar-resumo' AND json_extract(escopo,'$.grupo')=? AND estado IN ('na-fila','executando')`).get(grupo)!.n) > 0;
  }

  #resumoDoGrupo(grupo: string, chave: string): GrupoResumos {
    const linhas = this.#banco.db.prepare(`SELECT id, estado, erro_codigo, escopo FROM trabalhos
      WHERE tipo='gerar-resumo' AND json_extract(escopo,'$.grupo')=? ORDER BY criado_em, rowid`).all(grupo) as unknown as LinhaGrupo[];
    const primeiro = linhas[0]!;
    const escopo = this.#escopo({ escopo: primeiro.escopo } as RegistroTrabalho);
    const videoId = linhas.length === 1 && typeof escopo.videoId === 'string' ? escopo.videoId : null;
    const automatico = grupo.startsWith('auto:');
    return {
      chave, automatico, total: linhas.length,
      concluidos: linhas.filter(l => l.estado === 'concluido').length,
      falhos: linhas.filter(l => l.estado === 'falhou').length,
      cancelados: linhas.filter(l => l.estado === 'cancelado').length,
      trabalhoId: primeiro.id, videoId,
      referencia: linhas.length === 1
        ? this.#tituloDoVideo(videoId) ?? 'Resumo de vídeo'
        : automatico ? `Resumos automáticos de ${linhas.length} vídeos` : `Resumos de ${linhas.length} vídeos`,
      erroCodigo: linhas.find(l => l.estado === 'falhou')?.erro_codigo ?? null,
    };
  }

  #tituloDoVideo(id: string | null): string | null {
    if (!id) return null;
    const linha = this.#banco.db.prepare('SELECT titulo FROM videos WHERE id=?').get(id) as { titulo: string } | undefined;
    return linha?.titulo ?? null;
  }

  /* ------------------------------------------------------------- leitura */

  /**
   * Lista paginada. `grupo` (SPEC f8, fatia 3) recorta os itens por
   * "importacoes" ou "resumos"; `naoLidas`, `total` e `naoLidasPorGrupo`
   * continuam globais, porque o sino mostra o total e os filtros mostram a
   * divisão.
   */
  listar(op: { limite?: string; cursor?: string; grupo?: string }): {
    itens: NotificacaoLida[]; proximoCursor: string | null; naoLidas: number; total: number;
    naoLidasPorGrupo: Record<GrupoNotificacao, number>;
  } {
    const limite = op.limite === undefined ? 20 : Number(op.limite);
    if (!Number.isInteger(limite) || limite < 1 || limite > 100) throw new ErroValidacao('limite deve ser inteiro entre 1 e 100');
    const grupo = op.grupo === undefined || op.grupo === '' ? null : op.grupo;
    if (grupo !== null && grupo !== 'importacoes' && grupo !== 'resumos') throw new ErroValidacao('grupo deve ser importacoes ou resumos');
    const pagina = this.#repo.listar({ limite, cursor: op.cursor ?? null, grupo });
    return {
      ...pagina, naoLidas: this.#repo.contarNaoLidas(), total: this.#repo.total(),
      naoLidasPorGrupo: this.#repo.contarNaoLidasPorGrupo(),
    };
  }

  marcarLida(id: string): NotificacaoLida {
    if (!this.#repo.marcarLida(id)) throw new ErroNaoEncontrado('Notificação não encontrada.');
    return this.#repo.obter(id)!;
  }

  remover(id: string): { removida: true } {
    if (!this.#repo.remover(id)) throw new ErroNaoEncontrado('Notificação não encontrada.');
    return { removida: true };
  }

  /** Remove todas as notificações. Vídeos, resumos, coleções e histórico de trabalhos não são tocados. */
  limpar(): { removidas: number } {
    return { removidas: this.#repo.limpar() };
  }
}
