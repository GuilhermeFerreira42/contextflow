import type { Driver, Migracao } from './banco.ts';

/**
 * Migração 8: notificações persistentes (SPEC f7-selecao-resultados-notificacoes, item 3).
 *
 * A notificação é um registro do que terminou (importação, playlist/lote ou
 * resumo), criado pelo motor na transição terminal do trabalho — nunca pela
 * interface. Por isso sobrevive a recarregar e a reiniciar o aplicativo.
 *
 * Sem chave estrangeira para `videos` nem para `trabalhos`: remover o vídeo
 * ou limpar o histórico de importações NÃO apaga a notificação. A ligação é
 * por id e a disponibilidade é resolvida na leitura (`videoDisponivel`,
 * `trabalhoDisponivel`); quando o destino não existe mais, a notificação
 * explica e mantém o restante.
 *
 * `chave` é única: é a garantia de que a mesma transição não gera duas
 * notificações.
 */
export const MIGRACAO_8_NOTIFICACOES: Migracao = {
  versao: 8,
  descricao: 'notificacoes persistentes de importacao, playlist/lote e resumo',
  aplicar(db) {
    // A listagem ordena por criado_em e desempata pela ordem de inserção (rowid).
    db.exec(`
      CREATE TABLE notificacoes (
        id TEXT PRIMARY KEY,
        chave TEXT NOT NULL UNIQUE,
        tipo TEXT NOT NULL,
        evento TEXT NOT NULL,
        trabalho_id TEXT,
        video_id TEXT,
        titulo TEXT NOT NULL,
        descricao TEXT NOT NULL,
        referencia TEXT NOT NULL,
        detalhe TEXT,
        lida INTEGER NOT NULL DEFAULT 0,
        criado_em TEXT NOT NULL,
        lido_em TEXT
      );
      CREATE INDEX notificacoes_ordem ON notificacoes(criado_em DESC);
      CREATE INDEX notificacoes_trabalho ON notificacoes(trabalho_id);
    `);
  },
  reverter(db) {
    db.exec('DROP TABLE notificacoes;');
  },
};
