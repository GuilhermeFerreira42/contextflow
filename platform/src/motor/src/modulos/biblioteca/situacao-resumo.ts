/**
 * Situação do resumo — REGRA ÚNICA (SPEC f6-regressao-estilos-filtros-colunas-importacoes, item 1).
 *
 * Um vídeo tem uma situação, e ela é decidida aqui:
 *
 *  - tem versão pronta em algum estilo → **Pronto**, mesmo que outra geração
 *    esteja em andamento ou tenha falhado (o resumo disponível é mantido);
 *  - sem versão pronta: estado mais recente `processando` → **Gerando**;
 *    `erro` → **Falhou**; senão → **Sem resumo**.
 *
 * Versão pendente, em processamento ou com falha nunca conta como resumo
 * pronto. O rótulo sai de `sqlSituacaoResumo` (SQLite) ou do espelho
 * `rotuloSituacaoResumo` (memória); filtro, ordenação, o campo
 * `situacaoResumo` da lista e o selo da grade usam ESTA regra — a interface
 * não classifica por conta própria.
 */
import type { Video } from '@contextflow/compartilhado';
import { sqlEstadoResumo, sqlResumoPronto } from '../../persistencia/resumo-exibido-sql.ts';

export type SituacaoResumoId = 'pronto' | 'gerando' | 'falhou' | 'sem-resumo';

export interface SituacaoResumo {
  id: SituacaoResumoId;
  rotulo: string;
}

/** Catálogo de situações, na ordem em que a coluna ordena. */
export const SITUACOES_RESUMO: readonly SituacaoResumo[] = [
  { id: 'pronto', rotulo: 'Pronto' },
  { id: 'gerando', rotulo: 'Gerando' },
  { id: 'falhou', rotulo: 'Falhou' },
  { id: 'sem-resumo', rotulo: 'Sem resumo' },
];

const porId = (id: string): SituacaoResumo | undefined => SITUACOES_RESUMO.find(s => s.id === id);

/** Rótulo de um id do catálogo; `null` quando o id não existe (quem chama valida). */
export const rotuloDaSituacao = (id: string): string | null => porId(id)?.rotulo ?? null;

/** Id da situação de um vídeo — espelho em memória da expressão SQL. */
export const idSituacaoResumo = (v: Pick<Video, 'temResumo' | 'estadoResumo'>): SituacaoResumoId =>
  v.temResumo ? 'pronto' : v.estadoResumo === 'processando' ? 'gerando' : v.estadoResumo === 'erro' ? 'falhou' : 'sem-resumo';

/** Rótulo da situação de um vídeo — o mesmo que a grade mostra. */
export const rotuloSituacaoResumo = (v: Pick<Video, 'temResumo' | 'estadoResumo'>): string =>
  porId(idSituacaoResumo(v))!.rotulo;

/**
 * Expressão SQL do rótulo exibido na coluna "Situação do resumo". Os textos
 * vêm do catálogo acima, para que lista, filtro e ordenação nunca divirjam.
 */
export const sqlSituacaoResumo = (video: string) => `CASE
  WHEN ${sqlResumoPronto(video)} THEN '${porId('pronto')!.rotulo}'
  WHEN ${sqlEstadoResumo(video)} = 'processando' THEN '${porId('gerando')!.rotulo}'
  WHEN ${sqlEstadoResumo(video)} = 'erro' THEN '${porId('falhou')!.rotulo}'
  ELSE '${porId('sem-resumo')!.rotulo}' END`;
