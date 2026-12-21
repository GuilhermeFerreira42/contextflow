/**
 * Rotas HTTP de `/api/ingestao`: validação de URL, diagnóstico do yt-dlp e
 * criação de trabalhos de importação (vídeo e lote).
 *
 * A ingestão descobre e obtém conteúdo; quem executa é a fila de
 * `trabalhos`. Estas rotas só traduzem HTTP em pedidos de trabalho.
 */
import { randomUUID } from 'node:crypto';
import { ErroValidacao } from '../../nucleo/erros.ts';
import { ResultadoHttp, type Roteador } from '../../nucleo/http.ts';
import type { Registrador } from '../../nucleo/registro.ts';
import type { ExecutorYtdlp } from '../../integracoes/ytdlp.ts';
import { validarIdiomas, type FilaTrabalhos } from '../trabalhos/servico.ts';
import { extrairVideos } from './extrair-videos.ts';
import { normalizarUrlVideo } from './servico.ts';

export interface DependenciasRotasIngestao {
  trabalhos: FilaTrabalhos;
  executor: ExecutorYtdlp;
  idiomasLegenda: string[];
  registrador: Registrador;
  /**
   * SPEC f8, fatia 3: leitura local de "este vídeo já está na Biblioteca?".
   * Só o id interno e o título; `null` quando não está. Opcional para não
   * quebrar quem monta estas rotas sem a biblioteca.
   */
  videoExistente?: (youtubeId: string) => { id: string; titulo: string } | null;
}

export function registrarRotasIngestao(roteador: Roteador, deps: DependenciasRotasIngestao): void {
  const { trabalhos, executor, idiomasLegenda, registrador, videoExistente } = deps;

  roteador
    .postar('/api/ingestao/validar', ({ requisicao }) => {
      const corpo = requisicao.corpo as { url?: unknown } | undefined;
      if (!corpo || typeof corpo.url !== 'string') {
        return { valido: false, motivo: 'Campo "url" ausente ou não textual' };
      }
      // Validação puramente local: forma da URL e id do vídeo. Não chama rede,
      // para o botão responder na hora mesmo sem internet.
      const { youtubeId, url } = normalizarUrlVideo(corpo.url);
      // SPEC f8, fatia 3: o vídeo já está na Biblioteca? Leitura do banco, sem
      // rede. É um retrato do momento: o resultado da importação é a verdade.
      const existente = videoExistente?.(youtubeId) ?? null;
      return {
        valido: true, youtubeId, urlNormalizada: url,
        jaExiste: Boolean(existente), videoId: existente?.id ?? null, titulo: existente?.titulo ?? null,
      };
    })
    .obter('/api/ingestao/diagnostico', async () => {
      const estado = await executor.disponivel();
      return {
        ytdlp: estado,
        idiomas: idiomasLegenda,
        mensagem: estado.disponivel
          ? `yt-dlp ${estado.versao ?? ''} pronto`
          : 'yt-dlp não encontrado. A importação real exige o binário no PATH ou CONTEXTFLOW_YTDLP.',
      };
    })
    .postar('/api/ingestao/importar', async ({ requisicao }) => {
      const corpo = requisicao.corpo as { url?: unknown; idiomas?: unknown } | undefined;
      if (!corpo || typeof corpo.url !== 'string') {
        throw new ErroValidacao('Corpo obrigatório com o campo "url"');
      }
      const idiomas = validarIdiomas(corpo.idiomas);
      const trabalho = await trabalhos.criar('importar-video', { url: corpo.url, idiomas, chaveRequisicao: randomUUID() });
      const resultado = await trabalhos.aguardar(trabalho.id);
      registrador.info('ingestão concluída', {
        youtubeId: resultado.video.youtubeId,
        estado: resultado.video.estado,
        origemLegenda: resultado.transcricao.origem,
        segmentos: resultado.transcricao.quantidadeSegmentos,
        criado: resultado.criado,
      });
      return resultado;
    })
    .postar('/api/ingestao/lote', async ({ requisicao }) => {
      const corpo = requisicao.corpo;
      if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) throw new ErroValidacao('Informe URLs e chaveRequisicao.');
      const entrada = corpo as Record<string, unknown>;
      const { texto, ...escopo } = entrada;
      if ('texto' in entrada && 'urls' in entrada) throw new ErroValidacao('Envie texto ou URLs, uma opção por vez.');
      const extraido = 'texto' in entrada ? extrairVideos(texto) : null;
      const trabalho = await trabalhos.criar('importar-lote', extraido ? { ...escopo, urls: extraido.urls } : escopo);
      return new ResultadoHttp(extraido ? { ...trabalho, lote: extraido.lote } : trabalho, 202, { location: `/api/trabalhos/${trabalho.id}` });
    });
}
