/**
 * Expressões SQL sobre o resumo EXIBIDO de um vídeo.
 *
 * Fonte única para a Biblioteca: o filtro "Com resumo"/"Sem resumo", o campo
 * `temResumo` da lista e a coluna de ordenação "Conteúdo do resumo" precisam
 * concordar entre si. A regra é a da leitura de resumo
 * (`repositorio-resumos-leitura.ts`): a versão fixada pelo usuário, se estiver
 * pronta; senão a versão pronta mais recente, com o texto mais longo como
 * desempate; e as linhas legadas prontas que ainda não têm versão.
 *
 * O rótulo da "Situação do resumo" é montado em
 * `modulos/biblioteca/situacao-resumo.ts` a partir destas expressões.
 *
 * `video` é a expressão SQL que identifica o vídeo (`videos.id` na lista).
 */
import { CLAUSULA_LEGADO_SEM_VERSAO } from './repositorio-resumos-leitura.ts';

/**
 * O vídeo tem resumo pronto em algum estilo. Versão pendente, em processamento
 * ou com falha NÃO conta — é o que define "Sem resumo". A projeção `tem_resumo`
 * é mantida por gatilhos sobre a tabela legada e não é usada aqui: a decisão
 * fica na fonte (versões + linhas legadas prontas).
 */
export const sqlResumoPronto = (video: string) => `EXISTS(
  SELECT 1 FROM resumos_versoes rv WHERE rv.video_id = ${video} AND rv.estado = 'pronto'
) OR EXISTS(
  SELECT 1 FROM resumos r WHERE r.video_id = ${video} AND r.estado = 'pronto'
)`;

/**
 * Estado MAIS RECENTE do resumo do vídeo, entre versões e linhas legadas (as
 * duas fontes: uma versão pode existir sem a projeção legada). Empate de data
 * — a mesma geração nas duas tabelas — resolve por `processando`, depois
 * `erro`, depois o resto, para que uma geração em andamento nunca seja
 * encoberta por um estado anterior de mesma data.
 *
 * A "Situação do resumo" só consulta este estado quando NÃO há versão pronta
 * (ver `situacao-resumo.ts`).
 */
export const sqlEstadoResumo = (video: string) => `(SELECT estado FROM (
  SELECT rv.estado AS estado, rv.atualizado_em AS atualizado_em FROM resumos_versoes rv WHERE rv.video_id = ${video}
  UNION ALL
  SELECT r.estado, r.atualizado_em FROM resumos r WHERE r.video_id = ${video}
) ORDER BY atualizado_em DESC, CASE estado WHEN 'processando' THEN 0 WHEN 'erro' THEN 1 ELSE 2 END LIMIT 1)`;

/** Texto bruto da versão exibida; `NULL` quando não há versão pronta. */
export const sqlTextoResumoExibido = (video: string) => `COALESCE(
  (SELECT v.texto FROM resumos_selecoes s JOIN resumos_versoes v ON v.id = s.versao_id
    WHERE s.video_id = ${video} AND v.estado = 'pronto'),
  (SELECT texto FROM (
    SELECT rv.texto AS texto, rv.atualizado_em AS atualizado_em, length(COALESCE(rv.texto, '')) AS tamanho
      FROM resumos_versoes rv WHERE rv.video_id = ${video} AND rv.estado = 'pronto'
    UNION ALL
    SELECT r.texto, r.atualizado_em, length(COALESCE(r.texto, ''))
      FROM resumos r WHERE r.video_id = ${video} AND r.estado = 'pronto' AND ${CLAUSULA_LEGADO_SEM_VERSAO}
  ) ORDER BY atualizado_em DESC, tamanho DESC LIMIT 1)
)`;

/**
 * Instante em que o resumo EXIBIDO do vídeo ficou pronto (`atualizado_em` da
 * mesma versão que `sqlTextoResumoExibido` escolhe); `NULL` quando não há
 * resumo pronto.
 *
 * SPEC f8, fatia 2: é a coluna "Resumo em" da grade. O valor é GRAVADO em
 * `videos.resumo_em` (gatilhos da migração 9) para que ordenar e filtrar leiam
 * uma coluna, sem calcular por linha. Esta expressão é a fonte única: a
 * migração a usa no preenchimento e nos gatilhos, e o teste confere que a
 * coluna gravada concorda com a leitura do resumo exibido.
 */
export const sqlResumoExibidoEm = (video: string) => `COALESCE(
  (SELECT v.atualizado_em FROM resumos_selecoes s JOIN resumos_versoes v ON v.id = s.versao_id
    WHERE s.video_id = ${video} AND v.estado = 'pronto'),
  (SELECT atualizado_em FROM (
    SELECT rv.atualizado_em AS atualizado_em, length(COALESCE(rv.texto, '')) AS tamanho
      FROM resumos_versoes rv WHERE rv.video_id = ${video} AND rv.estado = 'pronto'
    UNION ALL
    SELECT r.atualizado_em, length(COALESCE(r.texto, ''))
      FROM resumos r WHERE r.video_id = ${video} AND r.estado = 'pronto' AND ${CLAUSULA_LEGADO_SEM_VERSAO}
  ) ORDER BY atualizado_em DESC, tamanho DESC LIMIT 1)
)`;
