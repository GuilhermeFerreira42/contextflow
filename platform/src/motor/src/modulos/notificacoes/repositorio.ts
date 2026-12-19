/**
 * Persistência das notificações (SPEC f7-selecao-resultados-notificacoes, item 3).
 *
 * Só a tabela `notificacoes`: listar (paginado), marcar lida, remover uma e
 * remover todas. Nenhuma operação toca vídeos, resumos, coleções ou
 * trabalhos — a disponibilidade do vídeo e do trabalho é apenas lida.
 */
import { randomUUID } from 'node:crypto';
import type { Banco } from '../../persistencia/banco.ts';
import { ErroValidacao } from '../../nucleo/erros.ts';
import { TIPOS_POR_GRUPO, grupoDoTipo, type GrupoNotificacao, type NovaNotificacao } from './regras.ts';

/** O que a API devolve por notificação. A `chave` interna não sai daqui. */
export interface Notificacao {
  id: string;
  tipo: NovaNotificacao['tipo'];
  evento: NovaNotificacao['evento'];
  trabalhoId: string | null;
  videoId: string | null;
  titulo: string;
  descricao: string;
  referencia: string;
  detalhe: string | null;
  lida: boolean;
  criadoEm: string;
  lidoEm: string | null;
}

export interface NotificacaoLida extends Notificacao {
  videoDisponivel: boolean;
  trabalhoDisponivel: boolean;
}

interface Linha {
  id: string; chave: string; tipo: string; evento: string; trabalho_id: string | null; video_id: string | null;
  titulo: string; descricao: string; referencia: string; detalhe: string | null;
  lida: number; criado_em: string; lido_em: string | null;
  video_disponivel?: number; trabalho_disponivel?: number;
}

const SELECT = `SELECT n.*,
  EXISTS(SELECT 1 FROM videos v WHERE v.id = n.video_id) AS video_disponivel,
  EXISTS(SELECT 1 FROM trabalhos t WHERE t.id = n.trabalho_id) AS trabalho_disponivel
  FROM notificacoes n`;

function paraNotificacao(l: Linha): NotificacaoLida {
  return {
    id: l.id, tipo: l.tipo as Notificacao['tipo'], evento: l.evento as Notificacao['evento'],
    trabalhoId: l.trabalho_id, videoId: l.video_id, titulo: l.titulo, descricao: l.descricao,
    referencia: l.referencia, detalhe: l.detalhe, lida: Boolean(l.lida), criadoEm: l.criado_em, lidoEm: l.lido_em,
    videoDisponivel: Boolean(l.video_disponivel), trabalhoDisponivel: Boolean(l.trabalho_disponivel),
  };
}

export class RepositorioNotificacoes {
  readonly #banco: Banco;
  constructor(banco: Banco) { this.#banco = banco; }

  /** Insere; devolve `null` quando a chave já existe (a mesma transição não notifica duas vezes). */
  inserir(n: NovaNotificacao): string | null {
    const id = randomUUID();
    const r = this.#banco.db.prepare(`INSERT OR IGNORE INTO notificacoes
      (id,chave,tipo,evento,trabalho_id,video_id,titulo,descricao,referencia,detalhe,lida,criado_em,lido_em)
      VALUES(?,?,?,?,?,?,?,?,?,?,0,?,NULL)`)
      .run(id, n.chave, n.tipo, n.evento, n.trabalhoId, n.videoId, n.titulo, n.descricao, n.referencia, n.detalhe, new Date().toISOString());
    return r.changes ? id : null;
  }

  contarDoTrabalho(trabalhoId: string): number {
    return Number(this.#banco.db.prepare('SELECT COUNT(*) n FROM notificacoes WHERE trabalho_id=?').get(trabalhoId)!.n);
  }

  existeChave(chave: string): boolean {
    return Boolean(this.#banco.db.prepare('SELECT 1 FROM notificacoes WHERE chave=?').get(chave));
  }

  /**
   * Página mais recente primeiro; o cursor é o id da última notificação da
   * página anterior. Empates de `criado_em` (mesmo milissegundo) são
   * desfeitos pela ordem de inserção (`rowid`), então a lista é estável e a
   * paginação não repete nem perde itens.
   *
   * `grupo` (SPEC f8, fatia 3) filtra pelo tipo antes de paginar: "Mostrar
   * mais" continua valendo dentro do filtro.
   */
  listar(op: { limite: number; cursor: string | null; grupo?: GrupoNotificacao | null }): { itens: NotificacaoLida[]; proximoCursor: string | null } {
    const params: unknown[] = [];
    const clausulas: string[] = [];
    if (op.cursor) {
      if (!this.#banco.db.prepare('SELECT 1 FROM notificacoes WHERE id=?').get(op.cursor)) throw new ErroValidacao('Cursor inválido.');
      clausulas.push('(n.criado_em, n.rowid) < (SELECT criado_em, rowid FROM notificacoes WHERE id=?)');
      params.push(op.cursor);
    }
    if (op.grupo) {
      const tipos = TIPOS_POR_GRUPO[op.grupo];
      clausulas.push(`n.tipo IN (${tipos.map(() => '?').join(',')})`);
      params.push(...tipos);
    }
    const onde = clausulas.length ? `WHERE ${clausulas.join(' AND ')}` : '';
    const linhas = this.#banco.db.prepare(`${SELECT} ${onde} ORDER BY n.criado_em DESC, n.rowid DESC LIMIT ?`)
      .all(...params as never[], op.limite + 1) as unknown as Linha[];
    const itens = linhas.slice(0, op.limite).map(paraNotificacao);
    return { itens, proximoCursor: linhas.length > op.limite ? itens.at(-1)!.id : null };
  }

  obter(id: string): NotificacaoLida | null {
    const linha = this.#banco.db.prepare(`${SELECT} WHERE n.id=?`).get(id) as unknown as Linha | undefined;
    return linha ? paraNotificacao(linha) : null;
  }

  contarNaoLidas(): number {
    return Number(this.#banco.db.prepare('SELECT COUNT(*) n FROM notificacoes WHERE lida=0').get()!.n);
  }

  /** Não lidas por grupo (SPEC f8, fatia 3): é o que os filtros e o sino mostram. */
  contarNaoLidasPorGrupo(): Record<GrupoNotificacao, number> {
    const porGrupo: Record<GrupoNotificacao, number> = { importacoes: 0, resumos: 0 };
    const linhas = this.#banco.db.prepare('SELECT tipo, COUNT(*) n FROM notificacoes WHERE lida=0 GROUP BY tipo').all() as unknown as { tipo: string; n: number }[];
    for (const linha of linhas) porGrupo[grupoDoTipo(linha.tipo as Notificacao['tipo'])] += Number(linha.n);
    return porGrupo;
  }

  total(): number {
    return Number(this.#banco.db.prepare('SELECT COUNT(*) n FROM notificacoes').get()!.n);
  }

  marcarLida(id: string): boolean {
    return this.#banco.db.prepare('UPDATE notificacoes SET lida=1, lido_em=COALESCE(lido_em,?) WHERE id=?')
      .run(new Date().toISOString(), id).changes > 0;
  }

  remover(id: string): boolean {
    return Number(this.#banco.db.prepare('DELETE FROM notificacoes WHERE id=?').run(id).changes) > 0;
  }

  limpar(): number {
    return Number(this.#banco.db.prepare('DELETE FROM notificacoes').run().changes);
  }
}
