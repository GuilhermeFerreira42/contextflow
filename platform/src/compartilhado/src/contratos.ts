/**
 * Contratos públicos compartilhados entre o motor (backend) e a interface (frontend).
 *
 * Regra do projeto: nenhum dos dois lados importa detalhes internos do outro.
 * Tudo o que atravessa a fronteira HTTP está declarado aqui.
 */

// ---------------------------------------------------------------------------
// Identidade e estados
// ---------------------------------------------------------------------------

/** Identificador interno imutável de um vídeo. Nunca é o ID do YouTube. */
export type IdVideo = string;

/** Estados de um item na biblioteca. */
export type EstadoVideo = 'novo' | 'importando' | 'pronto' | 'parcial' | 'erro';

/** Proveniência da transcrição — o usuário precisa saber o que está lendo. */
export type OrigemTranscricao = 'manual' | 'auto' | 'importado';

/** Estado da transcrição. `indisponivel` é explícito: não fingimos conclusão. */
export type EstadoTranscricao = 'pendente' | 'pronta' | 'indisponivel' | 'erro';

/** Estado de um resumo gerado por IA. */
export type EstadoResumo = 'pendente' | 'processando' | 'pronto' | 'erro';

// ---------------------------------------------------------------------------
// Entidades
// ---------------------------------------------------------------------------

export interface Video {
  id: IdVideo;
  youtubeId: string;
  titulo: string;
  canalId: string | null;
  canalNome: string | null;
  duracaoSegundos: number | null;
  url: string;
  miniaturaUrl: string | null;
  publicadoEm: string | null; // ISO-8601
  estado: EstadoVideo;
  criadoEm: string; // ISO-8601
  atualizadoEm: string; // ISO-8601
  /** F5: IDs das coleções às quais o vídeo pertence. */
  colecaoIds?: string[];
  playlistIds?: string[];
  /** F5: atalho para UI evitar join com tabela resumos. */
  temResumo?: boolean;
  /** F6: estado mais recente do resumo (versões + linhas legadas), sem carregar seu texto na consulta. */
  estadoResumo?: EstadoResumo;
  /**
   * Rótulo da situação do resumo ("Pronto", "Gerando", "Falhou", "Sem resumo"),
   * decidido pelo motor — a grade exibe este valor, não classifica por conta própria.
   */
  situacaoResumo?: string;
  /** Id da situação no catálogo de `GET /api/biblioteca/situacoes-resumo`. */
  situacaoResumoId?: string;
  /**
   * Situação da transcrição na consulta da Biblioteca, sem segmentos. Só vem
   * quando a transcrição NÃO está pronta: é o que permite à grade dizer por
   * que um vídeo está `parcial` em vez de mostrar só o selo.
   */
  transcricao?: SituacaoTranscricao;
  /**
   * F8, fatia 2: data/hora em que o vídeo foi marcado como lido (ISO-8601);
   * `null`/ausente = não lido. Só a ação explícita escreve aqui: regerar o
   * resumo não volta o vídeo para "não lido". Sempre presente na consulta da
   * Biblioteca.
   */
  lidoEm?: string | null;
  /**
   * F8, fatia 2: instante em que o resumo EXIBIDO na grade ficou pronto
   * (coluna "Resumo em"); `null`/ausente = sem resumo pronto. Valor gravado
   * em `videos.resumo_em` pelos gatilhos da migração 9. Sempre presente na
   * consulta da Biblioteca.
   */
  resumoEm?: string | null;
}

/** Situação da transcrição de um vídeo, como a consulta da Biblioteca a informa. */
export interface SituacaoTranscricao {
  estado: EstadoTranscricao;
  /** Motivo legível da ausência/falha. Nunca vazio em `indisponivel`. */
  motivo: string | null;
  codigoMotivo?: string | null;
}

export interface SegmentoTranscricao {
  inicioMs: number;
  fimMs: number;
  texto: string;
}

export interface Transcricao {
  videoId: IdVideo;
  idioma: string; // BCP-47, ex.: 'pt-BR'
  origem: OrigemTranscricao;
  estado: EstadoTranscricao;
  segmentos: SegmentoTranscricao[];
  /** Mensagem legível quando não há legenda. Nunca vazio em `indisponivel`. */
  motivo: string | null;
  codigoMotivo?: string | null;
  atualizadoEm: string;
}

export interface Resumo {
  videoId: IdVideo;
  provedor: string;
  modelo: string;
  versaoPrompt: string;
  /** Revisão da transcrição usada; garante rastreabilidade do que foi resumido. */
  revisaoTranscricao: string;
  texto: string | null;
  estado: EstadoResumo;
  erro: string | null;
  criadoEm: string;
  atualizadoEm: string;
  /**
   * Identidade da versão exibida (migração 7). `null` em linha legada sem
   * versão; ausente em respostas de quem não resolve versão.
   */
  versaoId?: string | null;
  /** Estilo (aba) da versão exibida. */
  estilo?: string | null;
  /** A versão exibida foi fixada pelo usuário ("Exibir na Biblioteca"). */
  fixada?: boolean;
}

/**
 * Versão de resumo: uma geração concluída, imutável, ligada a um estilo estável.
 * `id: null` marca linha legada sem versão — visível no histórico, não fixável.
 */
export interface VersaoResumo {
  id: string | null;
  videoId: IdVideo;
  estilo: string;
  rotuloEstilo: string;
  revisaoInstrucoes: string;
  revisaoTranscricao: string;
  provedor: string;
  modelo: string;
  texto: string | null;
  estado: EstadoResumo;
  erro: string | null;
  criadoEm: string;
  atualizadoEm: string;
  /** A transcrição atual do vídeo difere da usada nesta versão. */
  desatualizado: boolean;
  /** É a versão fixada para exibição na Biblioteca. */
  selecionada: boolean;
}

export interface Colecao {
  id: string;
  titulo: string;
  contagem: number;
}

/** F5: ações em lote disponíveis na Biblioteca. */
export type AcaoLote = 'reimportar' | 'remover' | 'colecao';

// ---------------------------------------------------------------------------
// Trabalhos (fila persistente)
// ---------------------------------------------------------------------------

export type TipoTrabalho = 'importar-video' | 'importar-playlist' | 'importar-lote' | 'gerar-resumo';
export type EstadoTrabalho = 'na-fila' | 'executando' | 'concluido' | 'falhou' | 'cancelado';

export interface Trabalho {
  id: string;
  tipo: TipoTrabalho;
  estado: EstadoTrabalho;
  /** 0..1, ou null quando indeterminado. */
  progresso: number | null;
  tentativas: number;
  erro: string | null;
  criadoEm: string;
  atualizadoEm: string;
}

/**
 * Resultado real de um item de importação (`classificarTrabalho`, no motor).
 * A interface exibe este valor; não classifica por conta própria.
 *
 *  - `adicionado`     — o vídeo foi criado por esta importação;
 *  - `ja-existente`   — o vídeo já existia e nada foi alterado (nunca é falha);
 *  - `atualizado`     — o vídeo já existia e teve metadados/transcrição gravados;
 *  - `sem-legenda`    — vídeo gravado, legenda ausente ou falha ao obtê-la;
 *  - `falhou`         — falha real: o vídeo não foi gravado;
 *  - `cancelado`, `na-fila`, `executando` — estados do trabalho.
 */
export type ResultadoItem =
  | 'na-fila' | 'executando'
  | 'adicionado' | 'ja-existente' | 'atualizado'
  | 'sem-legenda' | 'falhou' | 'cancelado';

/** Efeito de uma importação sobre o vídeo — gravado no resultado pela ingestão. */
export type EfeitoImportacao = 'adicionado' | 'atualizado' | 'ja-existente';

/** Estado do resumo automático pedido na importação — resultado próprio, à parte da importação. */
export type EstadoResumoAutomatico =
  | 'na-fila' | 'executando' | 'pronto' | 'falhou' | 'cancelado'
  /** Não foi gerado: `mensagem` diz o motivo. */
  | 'nao-gerado'
  /** O trabalho de resumo saiu do histórico; o motor não afirma mais nada. */
  | 'desconhecido';

export interface ResultadoResumoAutomatico {
  estado: EstadoResumoAutomatico;
  trabalhoId: string | null;
  /** Motivo de não ter sido gerado, ou erro da geração. */
  mensagem: string | null;
}

export interface ContadoresTrabalho {
  total: number;
  naFila: number;
  executando: number;
  adicionados: number;
  jaExistentes: number;
  atualizados: number;
  semLegenda: number;
  /** Falhas reais: itens sem vídeo gravado. Legenda ausente/falha é `semLegenda`. */
  falhos: number;
  cancelados: number;
  /** Itens com vídeo na Biblioteca agora (não é a soma das categorias). */
  concluidos: number;
}

export interface TrabalhoDetalhado extends Trabalho {
  titulo: string;
  fase: string;
  paiId: string | null;
  videoId: string | null;
  /**
   * ID do vídeo deste trabalho que está na Biblioteca agora; `null` quando não
   * está (ainda não importado, item que falhou ou vídeo removido). É o que
   * habilita "Abrir na Biblioteca" — inclusive para vídeo sem resumo.
   */
  videoIdBiblioteca: string | null;
  cancelamentoSolicitado: boolean;
  erroCodigo: string | null;
  resultado: unknown;
  iniciadoEm: string | null;
  finalizadoEm: string | null;
  /**
   * Contagem dos itens por resultado real. Invariante:
   * `total = naFila + executando + adicionados + jaExistentes + atualizados + semLegenda + falhos + cancelados`.
   */
  contadores: ContadoresTrabalho;
  /**
   * Resultado real deste item (`importar-video`). Ausente em pais de
   * playlist/lote e em trabalhos de resumo, que não são itens.
   */
  classificacao?: ResultadoItem;
  /**
   * A leitura da playlist terminou? Enquanto falso, o total ainda não é
   * conhecido: a interface mostra itens encontrados, sem percentual.
   */
  descoberto: boolean;
  /** Resultado do resumo automático pedido na importação; `null` quando não foi pedido. */
  resumoAutomatico: ResultadoResumoAutomatico | null;
  /**
   * IDs dos trabalhos de resumo criados pela importação deste trabalho e dos
   * seus itens. Leitura: acompanhar essas gerações não gera nem repete nada.
   */
  resumosAutomaticos?: string[];
}

// ---------------------------------------------------------------------------
// Configuração (preferências e segredos são separados de propósito)
// ---------------------------------------------------------------------------

export interface Preferencias {
  tema: 'grafite';
  pastaDados: string | null;
  provedorResumo: string | null;
  modeloResumo: string | null;
  promptResumo: string | null;
  /** ID estável do estilo padrão de resumo; Personalizado quando não há preferência. */
  estiloPadraoResumo?: string | null;
}

// ---------------------------------------------------------------------------
// Leitura em lote do conteúdo da seleção (SPEC 2026-12-22)
// ---------------------------------------------------------------------------

/** O que a seleção pede para ler: o resumo exibido ou a transcrição. */
export type ConteudoSelecao = 'resumo' | 'transcricao';

/**
 * Por que um vídeo pedido não entrou no resultado. Ausência é declarada, não
 * é erro: o vídeo existe, mas não tem o conteúdo pedido.
 */
export type MotivoSemConteudo = 'sem_resumo' | 'sem_transcricao' | 'nao_encontrado';

/** Um vídeo pedido na leitura em lote. `motivo: null` = tem conteúdo. */
export interface ItemConteudoSelecao {
  id: IdVideo;
  /** Título do vídeo; `null` quando o vídeo não existe mais. */
  titulo: string | null;
  motivo: MotivoSemConteudo | null;
  /** Resumo: Markdown da versão exibida (a fixada pronta; senão a última pronta). */
  texto?: string;
  /** Transcrição: segmentos na ordem gravada. */
  segmentos?: SegmentoTranscricao[];
}

/**
 * Resposta de `POST /api/biblioteca/conteudo`. `itens` segue a ordem dos IDs
 * recebidos; `total = incluidos + pulados`.
 */
export interface ConteudoDaSelecao {
  tipo: ConteudoSelecao;
  total: number;
  incluidos: number;
  pulados: number;
  itens: ItemConteudoSelecao[];
}

// ---------------------------------------------------------------------------
// Protocolo HTTP — envelope único de resposta
// ---------------------------------------------------------------------------

export interface RespostaOk<T> {
  ok: true;
  dados: T;
}

export interface RespostaErro {
  ok: false;
  erro: {
    /** Código estável para a interface tratar sem comparar texto. */
    codigo: string;
    mensagem: string;
  };
}

export type Resposta<T> = RespostaOk<T> | RespostaErro;
