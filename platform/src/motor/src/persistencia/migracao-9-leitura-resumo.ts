import type { Driver, Migracao } from './banco.ts';
import { sqlResumoExibidoEm } from './resumo-exibido-sql.ts';

/**
 * Migração 9: estado de leitura por vídeo e instante do resumo exibido
 * (SPEC f8-estado-de-leitura-e-resumo-em, contrato 3.1).
 *
 * Duas colunas em `videos`, as duas opcionais por natureza (`NULL`):
 *
 *  - `lido_em`: data/hora em que o vídeo foi marcado como lido. Só a ação
 *    explícita escreve aqui — regerar o resumo, reimportar ou fixar outra
 *    versão não mexe no estado de leitura.
 *  - `resumo_em`: instante em que o resumo EXIBIDO na grade ficou pronto. É
 *    a coluna "Resumo em": ordenar e filtrar passam a ler um valor gravado,
 *    sem subconsulta por linha.
 *
 * `resumo_em` é mantido por gatilhos, e não pela aplicação, porque o resumo
 * exibido muda por vários caminhos (versão que fica pronta, versão fixada ou
 * desafixada, linha legada, remoção) e todos precisam deixar a coluna
 * correta, inclusive cargas feitas direto no banco.
 *
 * A regra é a mesma de `sqlTextoResumoExibido` (versão fixada pronta; senão a
 * pronta mais recente, com o texto mais longo como desempate; mais as linhas
 * legadas ainda sem versão), trocando o texto por `atualizado_em`.
 *
 * O backup da base anterior é feito por `Banco.migrar()` (VACUUM INTO) antes
 * de qualquer migração pendente.
 */

/** Recalcula `resumo_em` do(s) vídeo(s) indicado(s) no corpo do gatilho. */
const recalcular = (onde: string) => `UPDATE videos SET resumo_em = ${sqlResumoExibidoEm('videos.id')} WHERE ${onde};`;

/**
 * Tabelas que mudam o resumo exibido. Todas têm `video_id`; a coluna `id` da
 * versão não é usada: o que importa é o vídeo afetado.
 */
const TABELAS = [
  ['resumos_versoes', 'versao'],
  ['resumos_selecoes', 'selecao'],
  ['resumos', 'legado'],
] as const;

const gatilhos = (): string => TABELAS.flatMap(([tabela, chave]) => [
  `CREATE TRIGGER videos_resumo_em_${chave}_inserido AFTER INSERT ON ${tabela}
     BEGIN ${recalcular('id = NEW.video_id')} END;`,
  `CREATE TRIGGER videos_resumo_em_${chave}_removido AFTER DELETE ON ${tabela}
     BEGIN ${recalcular('id = OLD.video_id')} END;`,
  // UPDATE pode trocar o vídeo da linha (OLD e NEW): recalcula os dois.
  `CREATE TRIGGER videos_resumo_em_${chave}_alterado AFTER UPDATE ON ${tabela}
     BEGIN ${recalcular('id IN (OLD.video_id, NEW.video_id)')} END;`,
]).join('\n');

export const MIGRACAO_9_LEITURA_RESUMO: Migracao = {
  versao: 9,
  descricao: 'estado de leitura por video e instante do resumo exibido na grade',
  aplicar(db: Driver) {
    db.exec(`
      ALTER TABLE videos ADD COLUMN lido_em TEXT;
      ALTER TABLE videos ADD COLUMN resumo_em TEXT;
      UPDATE videos SET resumo_em = ${sqlResumoExibidoEm('videos.id')};
      ${gatilhos()}
    `);
  },
  reverter(db: Driver) {
    // Os gatilhos são removidos antes: o SQLite não deixa apagar uma coluna
    // usada por um gatilho.
    db.exec(`
      ${TABELAS.map(([, chave]) => [
        `DROP TRIGGER IF EXISTS videos_resumo_em_${chave}_inserido;`,
        `DROP TRIGGER IF EXISTS videos_resumo_em_${chave}_removido;`,
        `DROP TRIGGER IF EXISTS videos_resumo_em_${chave}_alterado;`,
      ].join('\n')).join('\n')}
      ALTER TABLE videos DROP COLUMN resumo_em;
      ALTER TABLE videos DROP COLUMN lido_em;
    `);
  },
};
