/**
 * Classificação pelo resultado real de um item de importação.
 *
 * Por que existe: o estado do trabalho (`concluido`, `falhou`) não diz o que
 * aconteceu com o VÍDEO. Um item `falhou` pode ter gravado o vídeo e só não
 * ter conseguido a legenda; um item `concluido` pode não ter criado nada de
 * novo porque o vídeo já existia. Esta é a regra única que traduz
 * (estado + resultado) em uma das oito categorias — contadores, filtro por
 * resultado e linha da interface leem daqui, ninguém recalcula.
 *
 * Regra central: vídeo já existente nunca é falha; vídeo gravado sem legenda
 * (ausente ou falha ao obter) é `sem-legenda`, com o motivo preservado no
 * resultado e recuperação oferecida pelo fluxo de repetir.
 */
import type { ContadoresTrabalho, EfeitoImportacao, EstadoTrabalho, ResultadoItem } from '@contextflow/compartilhado';

/** Categorias na ordem em que o resumo final as apresenta. */
export const RESULTADOS_ITEM: readonly ResultadoItem[] = [
  'na-fila', 'executando', 'adicionado', 'ja-existente', 'atualizado', 'sem-legenda', 'falhou', 'cancelado',
];

export interface EntradaClassificacao {
  estado: EstadoTrabalho;
  /**
   * Resultado persistido do trabalho, já decodificado (`null` quando não há).
   * Só são lidos: `video.id`, `transcricao.estado`, `efeito` e `criado`.
   */
  resultado?: unknown;
}

interface ResultadoLido {
  video?: { id?: unknown } | null;
  transcricao?: { estado?: unknown } | null;
  efeito?: unknown;
  criado?: unknown;
}

function ler(resultado: unknown): ResultadoLido | null {
  return resultado && typeof resultado === 'object' ? resultado as ResultadoLido : null;
}

/**
 * Classifica um item pelo que realmente aconteceu.
 *
 * `resultado` ausente em trabalho `concluido` (linha antiga sem resultado)
 * é tratado como `adicionado`: o trabalho terminou sem erro registrado.
 */
export function classificarTrabalho(entrada: EntradaClassificacao): ResultadoItem {
  const { estado } = entrada;
  if (estado === 'na-fila') return 'na-fila';
  if (estado === 'executando') return 'executando';
  if (estado === 'cancelado') return 'cancelado';

  const r = ler(entrada.resultado);
  // "Vídeo gravado" é um fato do resultado, não do estado: a legenda pode
  // ter falhado depois de o vídeo estar na Biblioteca.
  const videoGravado = typeof r?.video?.id === 'string' && r.video.id.length > 0;
  const semLegenda = videoGravado && r?.transcricao?.estado === 'indisponivel';

  if (estado === 'falhou') return semLegenda ? 'sem-legenda' : 'falhou';
  if (semLegenda) return 'sem-legenda';

  const efeito = r?.efeito;
  if (efeito === 'atualizado' || efeito === 'ja-existente' || efeito === 'adicionado') return efeito;
  // Resultado antigo (sem `efeito`): `criado: false` era a reapresentação.
  return r?.criado === false ? 'ja-existente' : 'adicionado';
}

/** Contadores de um trabalho sem itens (vídeo avulso, resumo, pai vazio). */
export function contadoresVazios(): ContadoresTrabalho {
  return {
    total: 0, naFila: 0, executando: 0, adicionados: 0, jaExistentes: 0, atualizados: 0,
    semLegenda: 0, falhos: 0, cancelados: 0, concluidos: 0,
  };
}

/**
 * Contagem por categoria. Cada item entra em exatamente uma categoria, então
 * a soma das oito é o total. `concluidos` é a contagem à parte dos itens cujo
 * vídeo está na Biblioteca agora (`naBiblioteca`).
 */
export function contarResultados(
  itens: ReadonlyArray<{ classificacao: ResultadoItem; naBiblioteca: boolean }>,
): ContadoresTrabalho {
  const c = contadoresVazios();
  c.total = itens.length;
  for (const item of itens) {
    switch (item.classificacao) {
      case 'na-fila': c.naFila++; break;
      case 'executando': c.executando++; break;
      case 'adicionado': c.adicionados++; break;
      case 'ja-existente': c.jaExistentes++; break;
      case 'atualizado': c.atualizados++; break;
      case 'sem-legenda': c.semLegenda++; break;
      case 'falhou': c.falhos++; break;
      case 'cancelado': c.cancelados++; break;
    }
    if (item.naBiblioteca) c.concluidos++;
  }
  return c;
}

/** Itens que já terminaram (não estão na fila nem em execução). */
export function terminados(c: ContadoresTrabalho): number {
  return c.total - c.naFila - c.executando;
}
