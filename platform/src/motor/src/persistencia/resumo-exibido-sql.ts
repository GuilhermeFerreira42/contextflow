/**
 * Expressões SQL sobre o resumo EXIBIDO de um vídeo.
 *
 * Fonte única para a Biblioteca: o filtro "Com resumo"/"Sem resumo", o campo
 * `temResumo` da lista e as colunas de ordenação "Conteúdo do resumo" e
 * "Situação do resumo" precisam concordar entre si. A regra é a da leitura de
 * resumo (`repositorio-resumos-leitura.ts`): a versão fixada pelo usuário, se
 * estiver pronta; senão a versão pronta mais recente, com o texto mais longo
 * como desempate; e as linhas legadas prontas que ainda não têm versão.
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

/** Estado mais recente do resumo do vídeo: pronto, depois processando, depois o resto. */
export const sqlEstadoResumo = (video: string) => `(SELECT r.estado FROM resumos r WHERE r.video_id = ${video}
  ORDER BY CASE r.estado WHEN 'pronto' THEN 0 WHEN 'processando' THEN 1 ELSE 2 END, r.atualizado_em DESC LIMIT 1)`;

/** Rótulo exibido na coluna "Situação do resumo" — o mesmo que a grade mostra. */
export const sqlSituacaoResumo = (video: string) => `CASE
  WHEN ${sqlResumoPronto(video)} THEN 'Pronto'
  WHEN ${sqlEstadoResumo(video)} = 'processando' THEN 'Gerando'
  WHEN ${sqlEstadoResumo(video)} = 'erro' THEN 'Falhou'
  ELSE 'Sem resumo' END`;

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
