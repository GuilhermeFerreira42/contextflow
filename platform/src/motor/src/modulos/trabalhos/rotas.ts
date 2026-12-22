/**
 * Rotas HTTP de `/api/trabalhos`: fila, estados, progresso, cancelamento,
 * repetição, itens e histórico.
 *
 * A ordem de registro é a ordem de casamento do roteador: as rotas literais
 * (`/historico`) vêm antes do curinga (`/:id`). `aplicacao.ts` chama esta
 * função no mesmo ponto da cadeia onde as rotas viviam.
 */
import type { TipoTrabalho } from '@contextflow/compartilhado';
import { ErroValidacao } from '../../nucleo/erros.ts';
import { ResultadoHttp, type Roteador } from '../../nucleo/http.ts';
import type { Registrador } from '../../nucleo/registro.ts';
import type { RepositorioTrabalhos } from '../../persistencia/repositorio-trabalhos.ts';
import type { FilaTrabalhos } from './servico.ts';
import type { PreviaResumos } from '../resumos/previa.ts';

export interface DependenciasRotasTrabalhos {
  trabalhos: FilaTrabalhos;
  repositorio: RepositorioTrabalhos;
  registrador: Registrador;
  /** Prévia efêmera da geração de resumo (SPEC 2026-12-21, streaming visual). */
  previa: PreviaResumos;
}

export function registrarRotasTrabalhos(roteador: Roteador, deps: DependenciasRotasTrabalhos): void {
  const { trabalhos, repositorio, registrador, previa } = deps;

  roteador
    .postar('/api/trabalhos', async ({ requisicao }) => {
      const corpo = requisicao.corpo as { tipo?: unknown; escopo?: unknown } | undefined;
      if (!corpo || typeof corpo.tipo !== 'string' || !corpo.escopo || typeof corpo.escopo !== 'object' || Array.isArray(corpo.escopo))
        throw new ErroValidacao('Informe tipo e escopo do trabalho.');
      const trabalho = await trabalhos.criar(corpo.tipo as TipoTrabalho, corpo.escopo as Record<string, unknown>);
      return new ResultadoHttp(trabalho, 202, { location: `/api/trabalhos/${trabalho.id}` });
    })
    /*
     * Histórico de importações: contagens por categoria e limpeza.
     *
     * Limpar o histórico NÃO apaga vídeo, transcrição nem resumo — só a
     * entrada de fila. Vídeo, transcrição e resumo têm seus próprios comandos
     * (remover da Biblioteca, reimportar). Registrar isso aqui é o que impede
     * tratar as duas coisas como sinônimos.
     */
    .obter('/api/trabalhos/historico/resumo', () => repositorio.historicoResumo())
    .remover('/api/trabalhos/historico', async ({ requisicao }) => {
      const corpo = requisicao.corpo as { estados?: unknown } | undefined;
      const estados = Array.isArray(corpo?.estados) ? corpo.estados.filter((e): e is string => typeof e === 'string') : [];
      if (!estados.length) throw new ErroValidacao('Informe os estados a limpar (concluido, falhou, cancelado).');
      const resultado = repositorio.limparHistorico(estados);
      registrador.info('histórico de importações limpo', resultado);
      return resultado;
    })
    /*
     * Remoção de UM trabalho do histórico.
     *
     * ORDEM IMPORTA: esta rota fica DEPOIS de `/api/trabalhos/historico`.
     * O roteador casa por caminho, então `:id` captura a palavra "historico"
     * e a limpeza por categoria nunca seria alcançada (foi o que a suíte
     * pegou: 404 em vez de 422/200). Rota literal sempre antes de curinga.
     *
     * Remover do histórico NÃO apaga vídeo, coleção nem arquivo baixado.
     * Trabalho ativo é recusado com 409 — cancelar é operação explícita.
     */
    .remover('/api/trabalhos/:id', async ({ requisicao }) => {
      const id = requisicao.caminho.split('/')[3]!;
      const resultado = repositorio.removerDoHistorico(id);
      registrador.info('trabalho removido do histórico', { id, filhos: resultado.filhos });
      return resultado;
    })
    .obter('/api/trabalhos', ({ requisicao }) => repositorio.pagina({
      ativos: requisicao.consulta.get('ativos') === '1',
      raizes: requisicao.consulta.get('raizes') === '1', estado: requisicao.consulta.get('estado') ?? undefined, cursor: requisicao.consulta.get('cursor') ?? undefined,
      limite: Number(requisicao.consulta.get('limite') ?? 50),
    }))
    .obter('/api/trabalhos/:id', ({ requisicao }) => repositorio.detalhe(requisicao.caminho.split('/')[3]!))
    /*
     * Prévia da geração (SPEC 2026-12-21, streaming visual): só o que está em
     * memória, e só enquanto o trabalho de resumo está em execução. `desde`
     * é a versão que quem pergunta já tem: versão igual responde
     * `semMudanca`, sem repetir o texto. Trabalho que não existe → 404; que
     * não é de resumo → `{ ativa: false }`.
     */
    .obter('/api/trabalhos/:id/previa', ({ requisicao }) => {
      const id = requisicao.caminho.split('/')[3]!;
      const trabalho = repositorio.registro(id);
      if (trabalho.tipo !== 'gerar-resumo') return { ativa: false };
      const desde = Number(requisicao.consulta.get('desde') ?? Number.NaN);
      return previa.obter(id, Number.isInteger(desde) && desde >= 0 ? desde : null) ?? { ativa: false };
    })
    .obter('/api/trabalhos/:id/itens', ({ requisicao }) => repositorio.pagina({
      paiId: requisicao.caminho.split('/')[3]!, cursor: requisicao.consulta.get('cursor') ?? undefined,
      estado: requisicao.consulta.get('estado') ?? undefined,
      resultado: requisicao.consulta.get('resultado') ?? undefined,
      ordem: requisicao.consulta.get('ordem') ?? undefined,
      limite: Number(requisicao.consulta.get('limite') ?? 50),
    }))
    .postar('/api/trabalhos/:id/cancelar', async ({ requisicao }) => {
      const id = requisicao.caminho.split('/')[3]!; await trabalhos.cancelar(id);
      const trabalho = repositorio.detalhe(id);
      return new ResultadoHttp(trabalho, trabalho.estado === 'executando' ? 202 : 200);
    })
    .postar('/api/trabalhos/:id/repetir', async ({ requisicao }) => {
      const corpo = requisicao.corpo as { chaveRequisicao?: unknown } | undefined;
      const trabalho = await trabalhos.repetir(requisicao.caminho.split('/')[3]!, String(corpo?.chaveRequisicao ?? ''));
      return new ResultadoHttp(trabalho, trabalho.estado === 'na-fila' ? 202 : 200);
    });
}
