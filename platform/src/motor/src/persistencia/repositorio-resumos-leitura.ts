/**
 * Leitura de resumos para a interface.
 *
 * A F6 é quem ESCREVE resumo. Aqui só se lê, porque a Biblioteca precisa exibir
 * o que já existe sem inventar nada. Quando não há resumo, devolve `null` — a
 * interface mostra estado explícito, nunca um vazio mudo.
 *
 * Com as versões por estilo (migração 7), a leitura resolve a versão exibida
 * nesta ordem:
 *  1. a versão fixada pelo usuário ("Exibir na Biblioteca"), se estiver pronta;
 *  2. sem fixação, a mesma escolha de antes: pronto primeiro, depois o mais
 *     recente, e o texto mais longo como desempate — agora entre versões;
 *  3. linhas legadas de `resumos` que ainda não têm versão correspondente
 *     (carga antiga fora da migração), para que nada desapareça da tela.
 */
import type { Resumo } from '@contextflow/compartilhado';
import type { Driver } from './banco.ts';

interface LinhaResumo {
  id: string | null;
  video_id: string;
  estilo: string | null;
  revisao_instrucoes: string;
  revisao_transcricao: string;
  provedor: string;
  modelo: string;
  texto: string | null;
  estado: Resumo['estado'];
  erro: string | null;
  criado_em: string;
  atualizado_em: string;
}

/** Resumo exibido pela Biblioteca, com a identidade da versão que o originou. */
export interface ResumoExibido extends Resumo {
  /** ID estável da versão exibida; `null` em linha legada sem versão. */
  versaoId: string | null;
  /** Estilo (aba) da versão exibida. */
  estilo: string | null;
  /** A versão exibida foi fixada pelo usuário. */
  fixada: boolean;
}

export interface RepositorioResumosLeitura {
  /** Resumo exibido do vídeo: o fixado; senão o pronto mais recente. */
  porVideo(videoId: string): Promise<ResumoExibido | null>;
  /** Texto curto para a linha da Biblioteca, sem carregar o texto inteiro. */
  previaPorVideo(videoIds: string[]): Promise<Map<string, string>>;
}

const ORDEM = `CASE estado WHEN 'pronto' THEN 0 WHEN 'processando' THEN 1 ELSE 2 END,
               atualizado_em DESC,
               -- Entre prontos, exibir o mais recente; comprimento desempata
               -- registros legados com a mesma data.
               length(COALESCE(texto,'')) DESC`;

/**
 * Versões do vídeo + linhas legadas ainda não representadas por versão.
 *
 * Uma linha legada só some quando existe versão PRONTA com o MESMO texto e a
 * mesma chave: assim a carga da migração não aparece duplicada, e uma linha
 * antiga que ficou sem versão (por exemplo, resumo pronto anterior a uma nova
 * versão do mesmo estilo) continua visível.
 */
export const CLAUSULA_LEGADO_SEM_VERSAO = `NOT EXISTS (
       SELECT 1 FROM resumos_versoes v
        WHERE v.video_id = r.video_id AND v.provedor = r.provedor AND v.modelo = r.modelo
          AND v.revisao_instrucoes = r.versao_prompt AND v.revisao_transcricao = r.revisao_transcricao
          AND v.estado = 'pronto' AND v.texto IS r.texto
     )`;

const UNIAO = `
  SELECT id, video_id, estilo, revisao_instrucoes, revisao_transcricao,
         provedor, modelo, texto, estado, erro, criado_em, atualizado_em
    FROM resumos_versoes WHERE video_id = ?
  UNION ALL
  SELECT NULL, r.video_id, 'custom', r.versao_prompt, r.revisao_transcricao,
         r.provedor, r.modelo, r.texto, r.estado, r.erro, r.criado_em, r.atualizado_em
    FROM resumos r
   WHERE r.video_id = ? AND ${CLAUSULA_LEGADO_SEM_VERSAO}`;

function paraResumo(linha: LinhaResumo, fixada: boolean): ResumoExibido {
  return {
    videoId: linha.video_id,
    provedor: linha.provedor,
    modelo: linha.modelo,
    versaoPrompt: linha.revisao_instrucoes,
    revisaoTranscricao: linha.revisao_transcricao,
    texto: linha.texto,
    estado: linha.estado,
    erro: linha.erro,
    criadoEm: linha.criado_em,
    atualizadoEm: linha.atualizado_em,
    versaoId: linha.id,
    estilo: linha.estilo,
    fixada,
  };
}

export class RepositorioResumosLeituraSqlite implements RepositorioResumosLeitura {
  readonly #db: Driver;

  constructor(db: Driver) {
    this.#db = db;
  }

  async porVideo(videoId: string): Promise<ResumoExibido | null> {
    const fixada = this.#db
      .prepare(
        `SELECT v.id, v.video_id, v.estilo, v.revisao_instrucoes, v.revisao_transcricao,
                v.provedor, v.modelo, v.texto, v.estado, v.erro, v.criado_em, v.atualizado_em
           FROM resumos_selecoes s JOIN resumos_versoes v ON v.id = s.versao_id
          WHERE s.video_id = ? AND v.estado = 'pronto'`,
      )
      .get(videoId) as unknown as LinhaResumo | undefined;
    if (fixada) return paraResumo(fixada, true);

    const linha = this.#db
      .prepare(`SELECT * FROM (${UNIAO}) ORDER BY ${ORDEM} LIMIT 1`)
      .get(videoId, videoId) as unknown as LinhaResumo | undefined;
    return linha ? paraResumo(linha, false) : null;
  }

  /**
   * Prévia em lote: uma consulta para N vídeos, em vez de N consultas.
   *
   * Resolve a MESMA versão que `porVideo`: a fixada, se existir; senão a de
   * texto mais longo entre as prontas (um vídeo pode ter resumo de mais de um
   * provedor/modelo, e a chave é composta). O corte em 700 caracteres é no
   * BANCO, para não trafegar texto inteiro em 500 linhas — é prévia, não a
   * leitura integral, que vem da rota por vídeo.
   */
  async previaPorVideo(videoIds: string[]): Promise<Map<string, string>> {
    const mapa = new Map<string, string>();
    if (videoIds.length === 0) return mapa;

    const marcadores = videoIds.map(() => '?').join(',');
    const fixadas = this.#db
      .prepare(
        `SELECT s.video_id, substr(v.texto, 1, 700) AS texto
           FROM resumos_selecoes s JOIN resumos_versoes v ON v.id = s.versao_id
          WHERE v.estado = 'pronto' AND v.texto IS NOT NULL AND s.video_id IN (${marcadores})`,
      )
      .all(...videoIds) as unknown as Array<{ video_id: string; texto: string }>;
    for (const linha of fixadas) mapa.set(linha.video_id, linha.texto);

    // Agregação explícita em vez de `ORDER BY` + primeiro-que-chega: um vídeo
    // pode ter resumo de mais de um provedor/modelo (a chave é composta), e a
    // prévia precisa ser o texto mais completo — o "ver resumo completo" só
    // faz sentido se o texto exibido for o que será lido no painel.
    const linhas = this.#db
      .prepare(
        `SELECT video_id, substr(MAX(texto), 1, 700) AS texto
           FROM resumos
          WHERE estado = 'pronto' AND texto IS NOT NULL AND video_id IN (${marcadores})
          GROUP BY video_id
          ORDER BY length(MAX(texto)) DESC`,
      )
      .all(...videoIds) as unknown as Array<{ video_id: string; texto: string }>;

    for (const linha of linhas) if (!mapa.has(linha.video_id)) mapa.set(linha.video_id, linha.texto);
    return mapa;
  }
}
