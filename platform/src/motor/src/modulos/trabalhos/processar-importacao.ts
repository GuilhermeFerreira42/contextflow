/**
 * Processamento de um trabalho de importação pela fila.
 *
 * Costura entre `ingestao` (descoberta e obtenção de conteúdo), `trabalhos`
 * (estados e repetição) e `resumos` (resumo automático). A SPEC F6, item 5,
 * pede que o arquivo principal seja composição e coordenação: a execução de
 * um item da fila vive aqui, e `aplicacao.ts` só injeta as dependências.
 */
import type { Registrador } from '../../nucleo/registro.ts';
import type { Banco } from '../../persistencia/banco.ts';
import { escreverResultadoIngestao, gravarResultadoIngestao } from '../../persistencia/resultado-ingestao.ts';
import type { RegistroTrabalho, RepositorioTrabalhos } from '../../persistencia/repositorio-trabalhos.ts';
import type { RepositorioTranscricoesSqlite } from '../../persistencia/repositorio-transcricoes.ts';
import type { RepositorioBibliotecaSqlite } from '../biblioteca/repositorio-sqlite.ts';
import type { ResultadoIngestao, ServicoIngestaoReal } from '../ingestao/servico.ts';
import type { ServicoResumos } from '../resumos/servico.ts';
import type { EscopoImportacao } from './servico.ts';

/** Só o que este módulo usa: o contrato fica explícito e testável. */
export interface DependenciasProcessadorImportacao {
  banco: Banco;
  repositorioTrabalhos: RepositorioTrabalhos;
  repositorioTranscricoes: Pick<RepositorioTranscricoesSqlite, 'porVideoSincrono'>;
  repositorioBiblioteca: Pick<RepositorioBibliotecaSqlite, 'porYoutubeIdSincrono' | 'inserirSincrono' | 'atualizarSincrono'>;
  ingestao: Pick<ServicoIngestaoReal, 'importar'>;
  resumos: Pick<ServicoResumos, 'enfileirarAoImportar'>;
  registrador: Pick<Registrador, 'aviso'>;
}

export function criarProcessadorImportacao(deps: DependenciasProcessadorImportacao) {
  const { banco, repositorioTrabalhos, repositorioTranscricoes, repositorioBiblioteca, ingestao, resumos, registrador } = deps;

  return async function processar(r: RegistroTrabalho, escopo: EscopoImportacao, sinal: AbortSignal): Promise<ResultadoIngestao> {
    /*
     * O resumo automático tem resultado próprio e NUNCA transforma uma
     * importação bem-sucedida em falha: se o enfileiramento falhar, o ponto
     * de salvamento é desfeito, o motivo fica no resultado e a importação
     * segue. A transação da conclusão continua sendo uma só.
     */
    const enfileirarResumo = (resultado: ResultadoIngestao) => {
      const transcricao = repositorioTranscricoes.porVideoSincrono(resultado.video.id);
      banco.db.exec('SAVEPOINT resumo_automatico');
      try {
        // Os resumos automáticos de uma playlist/lote formam um grupo pela raiz da importação.
        const pedido = resumos.enfileirarAoImportar(escopo.resumoAutomatico!, resultado.video, transcricao, `auto:${r.pai_id ?? r.id}`);
        banco.db.exec('RELEASE resumo_automatico');
        return pedido;
      } catch (erro) {
        banco.db.exec('ROLLBACK TO resumo_automatico');
        banco.db.exec('RELEASE resumo_automatico');
        registrador.aviso('resumo automático não enfileirado', { detalhe: String(erro) });
        return { mensagem: `Resumo não gerado: ${erro instanceof Error ? erro.message : 'não foi possível enfileirar a geração.'}` };
      }
    };
    const concluirImportacao = (resultado: ResultadoIngestao, gravar?: () => void) => {
      const t = resultado.transcricao;
      repositorioTrabalhos.concluir(r, resultado, () => {
        gravar?.();
        if (escopo.resumoAutomatico) resultado.resumoAutomatico = enfileirarResumo(resultado);
      }, t.erroCodigo ? { codigo: t.erroCodigo, mensagem: t.motivo!, status: t.erroHttp } : undefined);
    };
    const resultado = await ingestao.importar(escopo.url!, escopo.idiomas, {
      sinal, retomar: true,
      // Repetir um item `sem-legenda` é recuperação explícita: busca a legenda de novo.
      forcarLegenda: r.tentativas > 1,
      verificar: () => repositorioTrabalhos.conferir(r),
      fase: fase => repositorioTrabalhos.fase(r, fase),
      // A URL já está durável no trabalho; não criar vídeo Importando sem conteúdo.
      provisionar: () => repositorioTrabalhos.conferir(r),
      marcarErro: video => repositorioTrabalhos.conferirEGravar(r, () => {
        if (repositorioBiblioteca.porYoutubeIdSincrono(video.youtubeId)?.id === video.id) repositorioBiblioteca.atualizarSincrono(video);
      }),
      persistirResultado: (video, transcricao, resultado) => concluirImportacao(resultado, () => {
        if (!repositorioBiblioteca.porYoutubeIdSincrono(video.youtubeId)) repositorioBiblioteca.inserirSincrono(video);
        escreverResultadoIngestao(banco, video, transcricao);
      }),
    });
    // Para um vídeo já importado, a ingestão pode reutilizar a transcrição sem gravar novamente.
    if (escopo.resumoAutomatico && repositorioTrabalhos.registro(r.id).estado === 'executando') {
      concluirImportacao(resultado);
    }
    return resultado;
  };
}
