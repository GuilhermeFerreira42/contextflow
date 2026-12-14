import { createHash } from 'node:crypto';
import type { Driver, Migracao } from './banco.ts';

/**
 * Migração 7: versões imutáveis de resumo por estilo e seleção da Biblioteca.
 *
 * Por que uma tabela nova, e não colunas em `resumos`: a chave de `resumos`
 * (vídeo, provedor, modelo, versão do prompt, revisão da transcrição) identifica
 * UMA entrada por combinação — não comporta duas versões do mesmo estilo. E as
 * dez colunas de `resumos` são lidas por importadores e testes antigos com
 * `INSERT INTO resumos VALUES(...)` posicional; acrescentar coluna quebraria
 * esses leitores. `resumos` continua como projeção legada (e alimenta
 * `tem_resumo`/`resumo_estado`); `resumos_versoes` é a fonte das versões.
 *
 * O que a migração faz com o acervo existente:
 *  - cada linha de `resumos` vira UMA versão de Personalizado, com o mesmo
 *    texto, estado, erro, datas, provedor, modelo e revisões. Nada é inferido
 *    a partir do corpo do texto;
 *  - o vínculo é pelo `video_id` da própria linha (chave estrangeira): dois
 *    vídeos de mesmo título nunca trocam dados;
 *  - a versão que a Biblioteca apresentava continua sendo a apresentada: as
 *    datas e os textos são preservados e a leitura mantém a mesma ordenação.
 *    Versão sem estado pronto continua sem texto exibido.
 *
 * O backup da base anterior é feito por `Banco.migrar()` (VACUUM INTO) antes
 * de qualquer migração pendente — aqui não há caminho que toque base existente
 * sem passar por ele.
 */

/** Identidade determinística da versão legada: a mesma linha gera sempre o mesmo ID. */
export function idVersaoLegada(videoId: string, provedor: string, modelo: string, versaoPrompt: string, revisaoTranscricao: string): string {
  const digest = createHash('sha256')
    .update(JSON.stringify([videoId, provedor, modelo, versaoPrompt, revisaoTranscricao]))
    .digest('hex');
  return `legado-${digest.slice(0, 32)}`;
}

interface LinhaLegada {
  video_id: string; provedor: string; modelo: string; versao_prompt: string; revisao_transcricao: string;
  texto: string | null; estado: string; erro: string | null; criado_em: string; atualizado_em: string;
}

export const MIGRACAO_7_ESTILOS_RESUMO: Migracao = {
  versao: 7,
  descricao: 'versoes imutaveis de resumo por estilo e selecao da grade',
  aplicar(db) {
    db.exec(`
      CREATE TABLE resumos_versoes (
        id                 TEXT PRIMARY KEY,
        video_id           TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
        estilo             TEXT NOT NULL,
        revisao_instrucoes TEXT NOT NULL,
        revisao_transcricao TEXT NOT NULL,
        provedor           TEXT NOT NULL,
        modelo             TEXT NOT NULL,
        texto              TEXT,
        estado             TEXT NOT NULL CHECK(estado IN ('pendente','processando','pronto','erro')),
        erro               TEXT,
        trabalho_id        TEXT REFERENCES trabalhos(id) ON DELETE SET NULL,
        criado_em          TEXT NOT NULL,
        atualizado_em      TEXT NOT NULL
      );
      CREATE INDEX resumos_versoes_video ON resumos_versoes(video_id, estilo, atualizado_em DESC);
      CREATE TABLE resumos_selecoes (
        video_id      TEXT PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE,
        versao_id     TEXT NOT NULL REFERENCES resumos_versoes(id) ON DELETE CASCADE,
        atualizado_em TEXT NOT NULL
      );
      /*
       * Conteúdo salvo é imutável: uma versão pronta não troca texto, estilo,
       * revisões, proveniência, vídeo nem ID, e não volta para outro estado.
       * Estados anteriores (pendente/processando/erro) seguem atualizáveis —
       * é assim que uma falha vira pronto ao repetir o trabalho.
       */
      CREATE TRIGGER resumos_versoes_imutavel BEFORE UPDATE ON resumos_versoes
        WHEN OLD.estado = 'pronto' AND (
          NEW.texto IS NOT OLD.texto OR NEW.estado <> 'pronto'
          OR NEW.estilo <> OLD.estilo OR NEW.revisao_instrucoes <> OLD.revisao_instrucoes
          OR NEW.revisao_transcricao <> OLD.revisao_transcricao
          OR NEW.provedor <> OLD.provedor OR NEW.modelo <> OLD.modelo
          OR NEW.video_id <> OLD.video_id OR NEW.id <> OLD.id
        )
        BEGIN SELECT RAISE(ABORT, 'versão pronta de resumo é imutável'); END;
    `);

    // Carga legada: uma versão de Personalizado por linha de `resumos`.
    const linhas = db.prepare('SELECT * FROM resumos').all() as unknown as LinhaLegada[];
    const inserir = db.prepare(`
      INSERT INTO resumos_versoes
        (id, video_id, estilo, revisao_instrucoes, revisao_transcricao, provedor, modelo, texto, estado, erro, trabalho_id, criado_em, atualizado_em)
      VALUES (?, ?, 'custom', ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
      ON CONFLICT(id) DO NOTHING
    `);
    for (const l of linhas) {
      inserir.run(
        idVersaoLegada(l.video_id, l.provedor, l.modelo, l.versao_prompt, l.revisao_transcricao),
        l.video_id, l.versao_prompt, l.revisao_transcricao, l.provedor, l.modelo,
        l.texto, l.estado, l.erro, l.criado_em, l.atualizado_em,
      );
    }
  },
  reverter(db) {
    // Downgrade não pode descartar em silêncio o que a versão nova criou.
    // Só é reversível quando toda versão tem exatamente o mesmo conteúdo na
    // tabela legada (ou seja, a base só tem o que a migração trouxe) e não há
    // seleção feita pelo usuário. Caso contrário: restaure o backup anterior.
    const nova = db.prepare(`
      SELECT 1 FROM resumos_versoes v WHERE NOT EXISTS (
        SELECT 1 FROM resumos r
         WHERE r.video_id = v.video_id AND r.provedor = v.provedor AND r.modelo = v.modelo
           AND r.versao_prompt = v.revisao_instrucoes AND r.revisao_transcricao = v.revisao_transcricao
           AND r.texto IS v.texto AND r.estado = v.estado
      ) LIMIT 1
    `).get();
    if (nova || db.prepare('SELECT 1 FROM resumos_selecoes LIMIT 1').get()) {
      throw new Error('Reversão perderia versões ou seleções de resumo. Restaure o backup anterior à migração.');
    }
    db.exec(`
      DROP TRIGGER IF EXISTS resumos_versoes_imutavel;
      DROP TABLE IF EXISTS resumos_selecoes;
      DROP INDEX IF EXISTS resumos_versoes_video;
      DROP TABLE IF EXISTS resumos_versoes;
    `);
  },
};
