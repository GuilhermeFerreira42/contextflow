/**
 * Montagem do aplicativo: única função que conhece todos os módulos.
 *
 * Este é o ponto onde o monólito modular é "costurado". Nenhum módulo importa
 * outro módulo diretamente: eles recebem dependências por aqui.
 */
import { createHash, randomUUID } from 'node:crypto';
import { gravarResultadoIngestao } from './persistencia/resultado-ingestao.ts';
import { createServer, type Server } from 'node:http';
import type { Preferencias } from '@contextflow/compartilhado';
import type { ConfigMotor } from './nucleo/configuracao.ts';
import { criarServidorApi, Roteador, ResultadoHttp } from './nucleo/http.ts';
import { ErroDominio, ErroValidacao } from './nucleo/erros.ts';
import { criarRegistrador, type Registrador } from './nucleo/registro.ts';
import { injetarMetaContrato, lerArquivoPublico, servirEstatico } from './nucleo/estatico.ts';
import { RepositorioColecoes } from './persistencia/repositorio-colecoes.ts';
import { RepositorioResumosLeituraSqlite } from './persistencia/repositorio-resumos-leitura.ts';
import { ServicoBiblioteca } from './modulos/biblioteca/servico.ts';
import { lerConteudoDaSelecao } from './modulos/biblioteca/conteudo-selecao.ts';
import { RepositorioBibliotecaSqlite } from './modulos/biblioteca/repositorio-sqlite.ts';
import { Banco } from './persistencia/banco.ts';
import { ServicoIngestaoReal } from './modulos/ingestao/servico.ts';
import { registrarRotasIngestao } from './modulos/ingestao/rotas.ts';
import { RepositorioTranscricoesSqlite } from './persistencia/repositorio-transcricoes.ts';
import { Ytdlp, type ExecutorYtdlp } from './integracoes/ytdlp.ts';
import { FilaTrabalhos } from './modulos/trabalhos/servico.ts';
import { criarProcessadorImportacao } from './modulos/trabalhos/processar-importacao.ts';
import { registrarRotasTrabalhos } from './modulos/trabalhos/rotas.ts';
import { RepositorioNotificacoes } from './modulos/notificacoes/repositorio.ts';
import { ServicoNotificacoes } from './modulos/notificacoes/servico.ts';
import { registrarRotasNotificacoes } from './modulos/notificacoes/rotas.ts';
import { RepositorioTrabalhos } from './persistencia/repositorio-trabalhos.ts';
import { ServicoResumos, revisaoTranscricao } from './modulos/resumos/servico.ts';
import { ConfiguracaoResumos, PROVEDORES } from './modulos/resumos/configuracao.ts';
import { CONTRATO_ESTILOS, ESTILO_PADRAO, obterEstilo } from './modulos/resumos/estilos.ts';
import { ConfiguracaoYoutube } from './modulos/configuracao/youtube.ts';
import { ClienteProvedor } from './modulos/resumos/provedores.ts';
import { criarRegistroChamadas } from './modulos/resumos/registro.ts';
import { criarCapturaRaciocinio } from './modulos/resumos/captura-raciocinio.ts';
import { criarPreviaResumos } from './modulos/resumos/previa.ts';
import { limparCacheSuporteRaciocinio } from './modulos/resumos/raciocinio.ts';
import type { ServicoConfiguracao } from './modulos/configuracao/servico.ts';
import { RepositorioMiniaturas } from './persistencia/repositorio-miniaturas.ts';
import { ServicoMiniaturas } from './modulos/miniaturas/servico.ts';
import { ServicoReparoMiniaturas } from './modulos/miniaturas/reparo.ts';

export const VERSAO_API = '0.1.0';

/** Preferências padrão enquanto a F8 não traz persistência de configuração. */
function preferenciasPadrao(config: ConfigMotor): Preferencias {
  return {
    tema: 'grafite',
    pastaDados: config.pastaDados,
    provedorResumo: null,
    modeloResumo: null,
    promptResumo: null,
  };
}

export interface Aplicacao {
  servidor: Server;
  config: ConfigMotor;
  registrador: Registrador;
  banco: Banco;
  trabalhos: FilaTrabalhos;
  /** Abre o banco e aplica migrações; separado do listen para testes controlarem o ciclo. */
  iniciarPersistencia(): number;
  encerrar(): Promise<void>;
}

export interface OpcoesAplicacao {
  /** Transporte de capas injetável; produção usa fetch nativo. */
  httpMiniaturas?: typeof fetch;
  /** Transporte injetável para testar contratos de IA sem serviços pagos. */
  httpIA?: typeof fetch;
  /**
   * Injetável para teste: substitui o yt-dlp por um dublê. Em produção fica
   * indefinido e o adaptador real é criado com o binário do PATH.
   */
  executorYtdlp?: ExecutorYtdlp;
  concorrencia?: number;
}

/**
 * Parâmetros de filtro das rotas da biblioteca — uma leitura única para a
 * lista e para os IDs, para que os dois conjuntos sejam o mesmo.
 */
function filtroDaConsulta(consulta: URLSearchParams) {
  if (consulta.has('temResumo') && !['0','1'].includes(consulta.get('temResumo')!)) throw new ErroValidacao('temResumo deve ser 0 ou 1.');
  // F8, fatia 2: filtro de leitura (1 = lidos, 0 = não lidos).
  if (consulta.has('lido') && !['0','1'].includes(consulta.get('lido')!)) throw new ErroValidacao('lido deve ser 0 ou 1.');
  return {
    busca: consulta.get('busca') ?? undefined,
    videoId: consulta.get('videoId') ?? undefined,
    estado: consulta.get('estado') ?? undefined,
    canalId: consulta.get('canalId') ?? undefined,
    colecaoId: consulta.get('colecaoId') ?? undefined,
    playlistId: consulta.get('playlistId') ?? undefined,
    temResumo: consulta.get('temResumo') === '1' ? true : consulta.get('temResumo') === '0' ? false : undefined,
    situacoes: consulta.get('situacoes') ?? undefined,
    importadoDe: consulta.get('importadoDe') ?? undefined,
    importadoAte: consulta.get('importadoAte') ?? undefined,
    lido: consulta.get('lido') === '1' ? true : consulta.get('lido') === '0' ? false : undefined,
    resumoDe: consulta.get('resumoDe') ?? undefined,
    resumoAte: consulta.get('resumoAte') ?? undefined,
  };
}

export function criarAplicacao(config: ConfigMotor, opcoes: OpcoesAplicacao = {}): Aplicacao {
  const registrador = criarRegistrador(config.ambiente === 'teste' ? 'erro' : 'info');

  // Persistência: aberta por iniciarPersistencia(), para o teste controlar o ciclo.
  const banco = Banco.abrir({ arquivo: Banco.arquivoPadrao(config.pastaDados) });
  const repositorioBiblioteca = new RepositorioBibliotecaSqlite(banco.db);
  const biblioteca = new ServicoBiblioteca(repositorioBiblioteca, {
    colecoes: new RepositorioColecoes(banco),
    reimportar: async (videos, chaveRequisicao) => (await trabalhos.criar('importar-lote', {urls:videos.map(v=>v.url),chaveRequisicao})).id,
    cancelarImportacoes: async youtubeId => {
      for (const id of repositorioTrabalhos.ativosDoVideo(youtubeId)) await trabalhos.cancelar(id);
    },
  });

  const repositorioTranscricoes = new RepositorioTranscricoesSqlite(banco.db);
  /**
   * Miniaturas: copia local da capa. O projeto usa `--skip-download`, então
   * sem isso a capa era sempre a URL do CDN — que expira e deixa a linha sem
   * imagem. A pasta fica na pasta de dados, junto do banco, e continua fora do
   * Git.
   */
  const miniaturas = new ServicoMiniaturas({
    http: opcoes.httpMiniaturas,
    pastaDados: config.pastaDados,
    repositorio: new RepositorioMiniaturas(banco.db),
    buscarUrlDoVideo: async videoId => repositorioBiblioteca.porId(videoId),
    registrarErro: (mensagem, detalhe) => registrador.aviso('miniaturas', { mensagem, detalhe: String(detalhe) }),
  });
  const repositorioResumosLeitura = new RepositorioResumosLeituraSqlite(banco.db);
  const configuracaoYoutube = new ConfiguracaoYoutube(config.pastaDados);
  const executorYtdlp =
    opcoes.executorYtdlp ??
    new Ytdlp({
      registrarErro: (mensagem) =>
        registrador.aviso('yt-dlp', { detalhe: mensagem.split('\n').at(-1) ?? mensagem }),
      obterCookiesDinamicos: () => configuracaoYoutube.obterOpcoesYtdlp(),
    });
  const ingestao = new ServicoIngestaoReal({
    repositorio: repositorioBiblioteca,
    transcricoes: repositorioTranscricoes,
    executor: executorYtdlp,
    persistirResultado: (video, transcricao) => gravarResultadoIngestao(banco, video, transcricao),
    idiomas: config.idiomasLegenda,
  });

  const repositorioTrabalhos = new RepositorioTrabalhos(banco);
  // Notificações nascem na transição terminal do trabalho, na mesma transação.
  const notificacoes = new ServicoNotificacoes(new RepositorioNotificacoes(banco), repositorioTrabalhos);
  repositorioTrabalhos.definirObservadorTerminal(id => notificacoes.registrarTerminal(id));
  const configuracaoResumos = new ConfiguracaoResumos(config.pastaDados);
  // Registro em arquivo das chamadas ao provedor: metadados técnicos, uma linha por chamada.
  const registroChamadas = criarRegistroChamadas({ pastaDados: config.pastaDados, modo: config.registroResumos,
    aoFalhar: motivo => registrador.aviso('Registro de chamadas de resumos não gravado.', { motivo }) });
  registrador.info('Registro de chamadas de resumos.', { arquivo: registroChamadas.arquivo, modo: registroChamadas.modo });
  // Captura opcional do raciocínio (SPEC 2026-12-21, captura): desligada por padrão.
  const capturaRaciocinio = config.salvarRaciocinio
    ? criarCapturaRaciocinio({ pastaDados: config.pastaDados, aoFalhar: motivo => registrador.aviso('Captura do raciocínio não gravada.', { motivo }) })
    : null;
  if (capturaRaciocinio) {
    registrador.aviso('Captura de raciocínio ligada: o texto de raciocínio das respostas sem texto final será salvo em disco.', { pasta: capturaRaciocinio.pasta });
  }
  // Prévia efêmera da geração (SPEC 2026-12-21, streaming visual): só memória,
  // lida pelas rotas de trabalhos enquanto o resumo está sendo gerado.
  const previaResumos = criarPreviaResumos();
  const resumos = new ServicoResumos({ banco, trabalhos: repositorioTrabalhos, configuracao: configuracaoResumos,
    videos: repositorioBiblioteca, transcricoes: repositorioTranscricoes, previa: previaResumos,
    cliente: new ClienteProvedor(opcoes.httpIA, registrador, registroChamadas, capturaRaciocinio) });
  const trabalhos = new FilaTrabalhos({
    repositorio: repositorioTrabalhos, executor: executorYtdlp,
    concorrencia: opcoes.concorrencia ?? Number(process.env.CONTEXTFLOW_CONCORRENCIA ?? 2),
    registrarErro: () => registrador.erro('Falha ao processar a fila.'),
    processarResumo: (r, sinal) => resumos.processar(r, sinal),
    falharResumo: (r, erro) => resumos.marcarErro(r, erro),
    // O aceite da importação congela configuração e estilo no escopo do pai.
    // O validador injetado mantém o catálogo dentro do módulo de resumos.
    configurarResumoAoImportar: estilo => resumos.configurarAoImportar(estilo),
    validarEstilo: id => obterEstilo(id).id,
    criarResumo: async entrada => {
      const lote = await resumos.gerar({ ...entrada, videoIds: entrada.videoIds ?? [entrada.videoId] });
      if (!lote.trabalhos[0]) throw new ErroDominio('resumo_existente', 'Este resumo já está pronto e foi preservado.', 409);
      return repositorioTrabalhos.detalhe(lote.trabalhos[0].id);
    },
    // A execução de um item de importação vive em `trabalhos/processar-importacao.ts`.
    processar: criarProcessadorImportacao({
      banco,
      repositorioTrabalhos,
      repositorioTranscricoes,
      repositorioBiblioteca,
      ingestao,
      resumos,
      registrador,
    }),
  });
  const configuracao = null as ServicoConfiguracao | null;

  const roteador = new Roteador()
    .obter('/api/saude', () => ({
      versao: VERSAO_API,
      ambiente: config.ambiente,
      plataforma: process.platform,
      node: process.version,
      pastaDados: config.pastaDados,
      importacoesAtivas: repositorioTrabalhos.ativos(),
      modulos: {
        biblioteca: 'sqlite',
        ingestao: 'yt-dlp',
        trabalhos: trabalhos ? 'ativo' : 'pendente',
        resumos: resumos ? 'ativo' : 'pendente',
        configuracao: configuracao ? 'ativo' : 'pendente',
        notificacoes: 'ativo',
      },
    }))
    .obter('/api/biblioteca', async ({ requisicao }) => {
      const { consulta } = requisicao;
      const pagina = await biblioteca.consultar({
        ...filtroDaConsulta(consulta),
        ordenacao: consulta.get('ordenacao') ?? undefined,
        ordenacaoDirecao: consulta.get('ordenacaoDirecao') ?? undefined,
        cursor: consulta.get('cursor') ?? undefined,
        limite: consulta.get('limite') ?? undefined,
      });
      // A capa local substitui a URL remota quando já existe cópia. A lista
      // não dispara download: só aponta para o que já foi buscado.
      miniaturas.aplicarEmVideos(pagina.itens);
      return pagina;
    })
    /*
     * SPEC f7, item 1: IDs de todo o conjunto de resultados, com os MESMOS
     * filtros da lista. SPEC 2026-12-22-ordem-da-tela: também a MESMA
     * ordenação — os IDs saem na ordem em que a grade mostra. Rota literal
     * antes de `/api/biblioteca/:id` — o roteador casa por caminho, na ordem
     * de registro.
     */
    .obter('/api/biblioteca/ids', ({ requisicao }) => biblioteca.listarIds({
      ...filtroDaConsulta(requisicao.consulta),
      ordenacao: requisicao.consulta.get('ordenacao') ?? undefined,
      ordenacaoDirecao: requisicao.consulta.get('ordenacaoDirecao') ?? undefined,
    }))
    /*
     * SPEC f8, fatia 1: posição de vídeos no conjunto filtrado e ordenado, com
     * o vídeo completo. É o que permite à Biblioteca inserir a linha nova no
     * lugar certo sem recarregar a lista. Rota literal antes de
     * `/api/biblioteca/:id`, pelo mesmo motivo de `/ids`.
     */
    .obter('/api/biblioteca/posicao', async ({ requisicao }) => {
      const ids = (requisicao.consulta.get('videoIds') ?? '').split(',').map((id) => id.trim()).filter(Boolean);
      const resultado = await biblioteca.posicoes({
        ...filtroDaConsulta(requisicao.consulta),
        ordenacao: requisicao.consulta.get('ordenacao') ?? undefined,
        ordenacaoDirecao: requisicao.consulta.get('ordenacaoDirecao') ?? undefined,
      }, ids);
      miniaturas.aplicarEmVideos(resultado.itens.flatMap((item) => (item.video ? [item.video] : [])));
      return resultado;
    })
    .obter('/api/biblioteca/situacoes-resumo', () => biblioteca.listarSituacoesResumo())
    .obter('/api/biblioteca/playlists', () => biblioteca.listarPlaylists())
    .obter('/api/biblioteca/canais', () => biblioteca.listarCanais())
    .obter('/api/biblioteca/meses', () => biblioteca.listarMeses())
    .obter('/api/biblioteca/:id', async ({ requisicao }) => {
      const id = requisicao.caminho.split('/').at(-1)!;
      const video = await biblioteca.obter(id);
      miniaturas.aplicarEmVideos([video]);
      return video;
    })
    /*
     * SPEC f8, fatia 2: estado de leitura por vídeo. Informa o estado
     * desejado (`lido: true | false`) — não alterna — e devolve a data/hora
     * gravada. Regerar o resumo não passa por aqui.
     */
    .patchar('/api/biblioteca/:id/lido', async ({ requisicao }) => {
      const id = requisicao.caminho.split('/')[3]!;
      const corpo = requisicao.corpo as { lido?: unknown } | undefined;
      if (typeof corpo?.lido !== 'boolean') throw new ErroValidacao('Informe lido (verdadeiro ou falso).');
      return biblioteca.definirLido(id, corpo.lido);
    })
    /*
     * SPEC 2026-12-20, §3.4: leitura em lote. Mesma gravação da rota
     * individual, em UMA transação por requisição: erro inesperado desfaz o
     * bloco inteiro e responde 500. ID inexistente é falha daquele ID.
     */
    .postar('/api/biblioteca/lido', async ({ requisicao }) => {
      const corpo = requisicao.corpo as { ids?: unknown; lido?: unknown } | undefined;
      if (!corpo || typeof corpo !== 'object') throw new ErroValidacao('Informe ids e lido.');
      return biblioteca.definirLidoEmLote(corpo.ids, corpo.lido);
    })
    .postar('/api/biblioteca/lote', async ({ requisicao }) => {
      const corpo = requisicao.corpo as { acao: import('@contextflow/compartilhado').AcaoLote; ids: string[]; colecaoId?: string; chaveRequisicao?: string } | undefined;
      if (!corpo || !corpo.acao || !Array.isArray(corpo.ids) || corpo.ids.length === 0) {
        throw new ErroValidacao('Informe acao e ids (array não vazio).');
      }
      if (!['reimportar', 'remover', 'colecao'].includes(corpo.acao)) {
        throw new ErroValidacao('Ação inválida: reimportar, remover ou colecao.');
      }
      if (corpo.acao === 'colecao' && !corpo.colecaoId) {
        throw new ErroValidacao('colecaoId obrigatório para ação "colecao".');
      }
      return biblioteca.acaoLote(corpo.acao, corpo.ids, corpo.colecaoId, corpo.chaveRequisicao);
    })
    /*
     * SPEC 2026-12-22: leitura em lote do conteúdo da seleção — resumo
     * exibido ou transcrição, na ordem dos IDs recebidos. Somente leitura.
     */
    .postar('/api/biblioteca/conteudo', ({ requisicao }) => lerConteudoDaSelecao(
      { videos: repositorioBiblioteca, resumos: repositorioResumosLeitura, transcricoes: repositorioTranscricoes },
      requisicao.corpo,
    ))
    .obter('/api/colecoes', async () => {
      return biblioteca.listarColecoes();
    })
    /*
     * Ciclo de vida completo da coleção (F6-B, item 8).
     *
     * A distinção que a interface precisa deixar clara e o servidor garante:
     *   PATCH  = renomear (nada sai do lugar);
     *   DELETE = excluir a COLEÇÃO (vídeos continuam na biblioteca);
     *   DELETE /videos/:videoId = desvincular UM vídeo;
     *   DELETE /videos = esvaziar (desvincula todos, mantém a coleção).
     * Nenhuma delas apaga vídeo, transcrição ou resumo.
     */
    .obter('/api/colecoes/:id', async ({ requisicao }) => {
      return biblioteca.obterColecao(requisicao.caminho.split('/')[3]!);
    })
    .patchar('/api/colecoes/:id', async ({ requisicao }) => {
      const id = requisicao.caminho.split('/')[3]!;
      const corpo = requisicao.corpo as { titulo?: unknown } | undefined;
      if (typeof corpo?.titulo !== 'string' || !corpo.titulo.trim()) {
        throw new ErroValidacao('Título da coleção obrigatório.');
      }
      return biblioteca.renomearColecao(id, corpo.titulo);
    })
    .remover('/api/colecoes/:id', async ({ requisicao }) => {
      const id = requisicao.caminho.split('/')[3]!;
      const resultado = await biblioteca.excluirColecao(id);
      registrador.info('coleção excluída', { id, desvinculados: resultado.desvinculados });
      return resultado;
    })
    .remover('/api/colecoes/:id/videos', async ({ requisicao }) => {
      const id = requisicao.caminho.split('/')[3]!;
      const resultado = await biblioteca.esvaziarColecao(id);
      registrador.info('coleção esvaziada', { id, removidos: resultado.removidos });
      return resultado;
    })
    .postar('/api/colecoes', async ({ requisicao }) => {
      const corpo = requisicao.corpo as { titulo?: unknown } | undefined;
      if (!corpo || typeof corpo.titulo !== 'string' || corpo.titulo.trim().length === 0) {
        throw new ErroValidacao('Título da coleção obrigatório.');
      }
      return biblioteca.criarColecao(corpo.titulo.trim());
    })
    .postar('/api/colecoes/:id/videos', async ({ requisicao }) => {
      const id = requisicao.caminho.split('/')[3]!;
      const corpo = requisicao.corpo as { videoIds?: unknown } | undefined;
      if (!corpo || !Array.isArray(corpo.videoIds) || corpo.videoIds.length === 0) {
        throw new ErroValidacao('Informe videoIds (array não vazio).');
      }
      return biblioteca.adicionarVideosColecao(id, corpo.videoIds as string[]);
    })
    .remover('/api/colecoes/:id/videos/:videoId', async ({ requisicao }) => {
      const partes = requisicao.caminho.split('/');
      const id = partes[3]!;
      const videoId = partes[5]!;
      return biblioteca.removerVideoColecao(id, videoId);
    })
    .obter('/api/configuracoes', async () => {
      const ia = await configuracaoResumos.obter();
      return { ...preferenciasPadrao(config), provedorResumo: ia?.provedor ?? null, modeloResumo: ia?.modelo ?? null, promptResumo: ia?.prompt ?? null,
        estiloPadraoResumo: ia?.estiloPadrao ?? ESTILO_PADRAO };
    })
    .obter('/api/configuracoes/youtube', () => configuracaoYoutube.publica())
    .postar('/api/configuracoes/youtube', async ({ requisicao }) => {
      const salva = await configuracaoYoutube.salvar(requisicao.corpo);
      registrador.info('configuração de cookies do youtube salva', { browser: salva.cookiesBrowser, temArquivo: salva.temCookiesArquivo });
      return salva;
    })
    .postar('/api/configuracoes/youtube/testar', async ({ requisicao }) => {
      if (executorYtdlp.testarCookies) {
        const corpo = requisicao.corpo as Record<string, unknown> | undefined;
        let opcoesTeste: { cookiesBrowser?: string; cookiesArquivo?: string } | undefined;
        if (typeof corpo?.cookiesBrowser === 'string' && corpo.cookiesBrowser) {
          opcoesTeste = { cookiesBrowser: corpo.cookiesBrowser };
        }
        return executorYtdlp.testarCookies(opcoesTeste);
      }
      return { ok: true, mensagem: 'yt-dlp verificado com sucesso.' };
    })
    .obter('/api/resumos/provedores', () => ({ provedores: PROVEDORES }))
    .obter('/api/resumos/configuracao', () => configuracaoResumos.publica())
    .postar('/api/resumos/configuracao', async ({ requisicao }) => {
      const publica = await configuracaoResumos.salvar(requisicao.corpo);
      // Destino, modelo ou preferência mudaram: a verificação positiva não vale mais.
      limparCacheSuporteRaciocinio();
      return publica;
    })
    .postar('/api/resumos/testar', () => resumos.testar())
    .postar('/api/resumos/estimar', ({ requisicao }) => resumos.estimar(requisicao.corpo))
    .postar('/api/resumos/gerar', async ({ requisicao }) => new ResultadoHttp(await resumos.gerar(requisicao.corpo), 202))
    /*
     * Estilos e seleção da Biblioteca (SPEC f6-presets-e-rolagem-resumos).
     *
     * A rota literal `/estilos` vem ANTES de `/:videoId`: o roteador casa por
     * caminho, então o curinga capturaria a palavra "estilos".
     *
     * Estimar/gerar aceitam `estilo` (ausente = Personalizado, cliente antigo)
     * e `novaVersao` (ação explícita de gerar outra versão do mesmo estilo).
     * Ler histórico, trocar de aba e fixar versão não passam por estas rotas:
     * nenhuma delas chama o provedor de IA.
     */
    .obter('/api/resumos/estilos', () => resumos.estilos())
    .obter('/api/resumos/:videoId', ({ requisicao }) => resumos.historico(decodeURIComponent(requisicao.caminho.split('/').at(-1)!)))
    .postar('/api/resumos/:videoId/selecao', ({ requisicao }) =>
      resumos.selecionar(decodeURIComponent(requisicao.caminho.split('/')[3]!), (requisicao.corpo as { versaoId?: unknown } | undefined)?.versaoId))
    .remover('/api/resumos/:videoId/selecao', ({ requisicao }) => resumos.limparSelecao(decodeURIComponent(requisicao.caminho.split('/')[3]!)))
    .postar('/api/biblioteca', async ({ requisicao }) => {
      // Ponto de escrita da biblioteca. Na F3 quem chama é o módulo de ingestão;
      // por enquanto permite criar um registro válido para provar persistência real.
      const corpo = requisicao.corpo as Record<string, unknown> | undefined;
      if (!corpo) throw new ErroValidacao('Corpo obrigatório');

      const youtubeId = typeof corpo.youtubeId === 'string' ? corpo.youtubeId.trim() : '';
      const titulo = typeof corpo.titulo === 'string' ? corpo.titulo.trim() : '';
      if (!/^[A-Za-z0-9_-]{11}$/.test(youtubeId)) {
        throw new ErroValidacao('youtubeId inválido: esperado 11 caracteres do YouTube');
      }
      if (titulo.length === 0 || titulo.length > 500) {
        throw new ErroValidacao('titulo obrigatório (1..500 caracteres)');
      }

      const agora = new Date().toISOString();
      const registro = {
        id: randomUUID(),
        youtubeId,
        titulo,
        canalId: typeof corpo.canalId === 'string' ? corpo.canalId : null,
        canalNome: typeof corpo.canalNome === 'string' ? corpo.canalNome : null,
        duracaoSegundos: typeof corpo.duracaoSegundos === 'number' ? corpo.duracaoSegundos : null,
        url: `https://www.youtube.com/watch?v=${youtubeId}`,
        miniaturaUrl: typeof corpo.miniaturaUrl === 'string' ? corpo.miniaturaUrl : null,
        publicadoEm: typeof corpo.publicadoEm === 'string' ? corpo.publicadoEm : null,
        estado: 'pronto' as const,
        criadoEm: agora,
        atualizadoEm: agora,
      };
      await repositorioBiblioteca.inserir(registro);
      return registro;
    })
;

  /*
   * Rotas por módulo. A ordem de registro é a ordem de casamento do roteador;
   * nenhuma outra rota coincide com `/api/ingestao` ou `/api/trabalhos`, então
   * o agrupamento não altera o que é atendido. Dentro de cada grupo, rota
   * literal continua vindo antes do curinga.
   */
  registrarRotasIngestao(roteador, {
    trabalhos, executor: executorYtdlp, idiomasLegenda: config.idiomasLegenda, registrador,
    // SPEC f8, fatia 3: o aviso "já estava na Biblioteca" antes de enfileirar.
    videoExistente: youtubeId => {
      const video = repositorioBiblioteca.porYoutubeIdSincrono(youtubeId);
      return video ? { id: video.id, titulo: video.titulo } : null;
    },
  });
  registrarRotasTrabalhos(roteador, { trabalhos, repositorio: repositorioTrabalhos, registrador, previa: previaResumos });
  registrarRotasNotificacoes(roteador, { notificacoes });

  roteador
    .obter('/api/biblioteca/:id/transcricao', async ({ requisicao }) => {
      const partes = requisicao.caminho.split('/');
      const id = partes.at(-2)!;
      await biblioteca.obter(id); // 404 se o vídeo não existe
      const transcricao = await repositorioTranscricoes.porVideo(id);
      return transcricao ?? { videoId: id, idioma: '', origem: 'auto', estado: 'pendente', segmentos: [], motivo: 'Transcrição ainda não importada.', atualizadoEm: '' };
    })
    /*
     * Reparo em lote de miniaturas (F6-B, parte D-2).
     *
     * Varre a biblioteca e tenta recuperar as capas que faltam, usando o MESMO
     * serviço da recuperação individual (`garantir`) — com o limite de
     * tentativas, a deduplicação e os candidatos que a F6-A definiu. Nenhuma
     * URL é inferida para fonte que não seja YouTube.
     *
     * Por que síncrona: o relatório é a informação útil ("3 recuperadas, 2 sem
     * candidato"). Criar um tipo de trabalho só para isto faria o usuário caçar
     * o resultado em Importações, e a operação é limitada pela quantidade de
     * vídeos sem capa — pequena por definição, já que o caminho normal
     * (`garantir`) roda na importação.
     *
     * `forcar: true` refaz até quem já tem imagem (arte trocada na origem);
     * é decisão explícita do usuário, nunca padrão.
     */
    .postar('/api/miniaturas/reparar', async ({ requisicao }) => {
      const forcar = (requisicao.corpo as { forcar?: unknown } | undefined)?.forcar === true;
      const servico = new ServicoReparoMiniaturas({
        // A listagem varre os ids na ordem padrão. `limite: 200` cabe no que
        // `consultar` aceita (máximo 500) e mantém o cursor pequeno.
        listarVideoIds: async ({ cursor, limite }) => {
          const pagina = await biblioteca.consultar({ cursor: cursor ?? undefined, limite: String(limite) });
          return { ids: pagina.itens.map((v) => v.id), proximoCursor: pagina.proximoCursor ?? null };
        },
        // `forcar` do REPARO não é o mesmo do `garantir`.
        //
        // `garantir(id, { forcar })` com forcar=false retorna cedo quando já
        // existe arquivo — e retornar cedo é `ok: true`. Passar `forcar: true`
        // para rebaixar capas boas seria errado. Então:
        //   - vídeo sem cópia local: `forcar: false` (caminho normal de busca);
        //   - vídeo com cópia e `forcar` pedido: `forcar: true` (refaz).
        // O filtro de quem entra na varredura é `temCopiaLocal` abaixo.
        garantir: (videoId, opcoes) => miniaturas.garantir(videoId, opcoes),
        temCopiaLocal: (videoId) => miniaturas.temCopiaLocal(videoId),
        /*
         * Quem pode ser tentado.
         *
         * `youtube_id` é obrigatório no schema, então "tem youtubeId" não
         * distingue nada — todo vídeo tem. O que decide é haver candidato
         * legítimo: ou a capa é do CDN, ou é um caminho local (sem host, logo
         * derivável do youtubeId). Uma URL absoluta de outro host é a fonte
         * que o usuário importou: a spec proíbe inventar candidato para ela,
         * e tentar de novo só gastaria uma das três tentativas.
         */
        podeTentar: async (videoId) => {
          const video = await biblioteca.obter(videoId);
          if (!video.youtubeId || !/^[A-Za-z0-9_-]{11}$/.test(video.youtubeId)) return false;
          const registro = miniaturas.temCopiaLocal(videoId);
          if (registro) return true;
          const capa = video.miniaturaUrl;
          if (!capa) return true; // sem capa informada: nada a inferir, será declarado
          try {
            const host = new URL(capa).hostname;
            return host === 'ytimg.com' || host.endsWith('.ytimg.com');
          } catch {
            return true; // caminho local: derivável
          }
        },
        aoProgredir: (estado) => registrador.debug('reparo de miniaturas', estado),
      });
      const resultado = await servico.reparar({ forcar });
      registrador.info('reparo de miniaturas concluído', {
        total: resultado.total, recuperados: resultado.recuperados, falhas: resultado.falhas.length,
      });
      return resultado;
    })
    .postar('/api/miniaturas/:id/buscar', async ({ requisicao }) => {
      const id = requisicao.caminho.split('/').at(-2)!;
      await biblioteca.obter(id); // 404 se o vídeo não existe
      // `forcar` só quando o cliente pede: reimportação troca a URL e merece
      // nova tentativa; a rolagem normal não.
      const forcar = (requisicao.corpo as { forcar?: unknown } | undefined)?.forcar === true;
      const resultado = await miniaturas.garantir(id, { forcar });
      return new ResultadoHttp(
        { videoId: id, ok: resultado.ok, motivo: resultado.ok ? null : resultado.motivo ?? 'indisponível',
          miniaturaUrl: miniaturas.urlPublica(id) },
        resultado.ok ? 200 : 404,
      );
    })
    .obter('/api/biblioteca/:id/resumo', async ({ requisicao }) => {
      const partes = requisicao.caminho.split('/');
      const id = partes.at(-2)!;
      await biblioteca.obter(id); // 404 se o vídeo não existe
      const resumo = await repositorioResumosLeitura.porVideo(id);
      if (!resumo) {
        // Sem resumo não é erro de servidor: é ausência declarada, e a F6 é
        // quem vai preencher. Devolver 404 aqui deixaria a interface confusa
        // entre "não existe" e "falhou".
        return { videoId: id, estado: 'pendente' as const, texto: null, provedor: null, modelo: null, atualizadoEm: null, versaoId: null, estilo: null, fixada: false };
      }
      /*
       * SPEC f8, fatia 1: saber se a transcrição mudou desde a versão exige
       * carregar todos os trechos e calcular o hash (medido: ~30 ms com 15 mil
       * trechos, por linha da grade, a cada recarga). A grade não usa esse
       * campo; só o painel de leitura, que pede `?desatualizado=1`.
       */
      if (requisicao.consulta.get('desatualizado') !== '1') return resumo;
      const transcricao = await repositorioTranscricoes.porVideo(id);
      return { ...resumo, desatualizado: transcricao ? revisaoTranscricao(transcricao) !== resumo.revisaoTranscricao : true };
    });

  const servidorApi = criarServidorApi(roteador, registrador);

  // O mesmo servidor atende API e interface: uma porta, uma origem, sem CORS.
  const servidor = createServer((req, res) => {
    const caminho = new URL(req.url ?? '/', 'http://localhost').pathname;
    // Imagem é binária: o roteador sempre responde JSON, então a miniatura é
    // servida aqui, antes dele.
    const miniatura = /^\/api\/miniaturas\/([^/]+)$/.exec(caminho);
    if (miniatura && req.method === 'GET') {
      void miniaturas.bytes(decodeURIComponent(miniatura[1]!)).then((achado) => {
        if (!achado) {
          res.writeHead(404, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
          res.end(JSON.stringify({ ok: false, erro: { codigo: 'sem_miniatura', mensagem: 'Miniatura ainda não foi baixada.' } }));
          return;
        }
        const etag = `"${createHash('sha256').update(achado.dados).digest('hex')}"`;
        res.setHeader('cache-control', 'private, no-cache');
        res.setHeader('etag', etag);
        if (req.headers['if-none-match'] === etag) {
          res.writeHead(304); res.end(); return;
        }
        res.writeHead(200, {
          'content-type': achado.contentType,
          // A rota é estável por vídeo; revalidar permite recuperar/trocar a capa.
          'content-length': achado.dados.length,
        });
        res.end(achado.dados);
      }).catch(() => {
        res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('falha ao ler miniatura');
      });
      return;
    }
    if (caminho.startsWith('/api/')) {
      servidorApi.emit('request', req, res);
      return;
    }
    // O HTML servido leva a versão de contrato do motor: a interface compara
    // com a própria para avisar quando o processo em execução é mais antigo.
    const htmlComContrato = async () => injetarMetaContrato(await lerArquivoPublico(config.pastaInterface, 'index.html'), CONTRATO_ESTILOS);
    void servirEstatico(config.pastaInterface, caminho, res, htmlComContrato)
      .then((serviu) => {
        if (!serviu) {
          // Fallback de SPA: qualquer rota desconhecida devolve a interface.
          void htmlComContrato()
            .then((html) => {
              res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
              res.end(html);
            })
            .catch(() => {
              res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
              res.end('Interface não encontrada');
            });
        }
      });
  });

  return {
    servidor,
    config,
    registrador,
    banco,
    trabalhos,
    iniciarPersistencia: () => {
      const aplicadas = banco.migrar();
      trabalhos.iniciar();
      registrador.info('persistência pronta', {
        arquivo: Banco.arquivoPadrao(config.pastaDados),
        migracoesAplicadas: aplicadas,
        versaoSchema: banco.versaoAtual(),
      });
      return aplicadas;
    },
    encerrar: async () => {
      const fechado = new Promise<void>(ok => servidor.close(() => ok()));
      servidor.closeAllConnections?.();
      await trabalhos.encerrar();
      await fechado;
      banco.fechar();
    },
  };
}
