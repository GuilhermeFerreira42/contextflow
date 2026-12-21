/**
 * Regras de notificação (SPEC f7-selecao-resultados-notificacoes, item 3).
 *
 * Funções puras: recebem o que o trabalho terminou e devolvem o evento e o
 * texto. Nada sensível é copiado — o motivo da falha vem de um catálogo fixo
 * por código de erro; chave de provedor, comando/prompt personalizado,
 * transcrição, resumo, endpoint e a mensagem bruta do erro nunca entram na
 * notificação. O detalhe completo continua no trabalho, em Importações.
 */
import type { ContadoresTrabalho, EstadoTrabalho, ResultadoItem, TipoTrabalho } from '@contextflow/compartilhado';

export type TipoNotificacao = 'importacao' | 'playlist' | 'lote' | 'resumo';
export type EventoNotificacao = 'concluido' | 'parcial' | 'falhou' | 'cancelado';

/**
 * Grupos do painel de notificações (SPEC f8, fatia 3): "Importações" reúne
 * vídeo, playlist e lote; "Resumos" reúne os avisos de resumo. A divisão é
 * definida aqui, uma única vez: repositório, serviço e interface leem daqui.
 */
export type GrupoNotificacao = 'importacoes' | 'resumos';
export const TIPOS_POR_GRUPO: Readonly<Record<GrupoNotificacao, readonly TipoNotificacao[]>> = {
  importacoes: ['importacao', 'playlist', 'lote'],
  resumos: ['resumo'],
};
export function grupoDoTipo(tipo: TipoNotificacao): GrupoNotificacao {
  return tipo === 'resumo' ? 'resumos' : 'importacoes';
}

export interface NovaNotificacao {
  /** Identidade da transição: `trabalho:<id>:<n>` ou `grupo:<grupo>`. Única no banco. */
  chave: string;
  tipo: TipoNotificacao;
  evento: EventoNotificacao;
  trabalhoId: string | null;
  videoId: string | null;
  titulo: string;
  descricao: string;
  /** Identificação do vídeo ou do trabalho, até 200 caracteres. */
  referencia: string;
  /** Motivo da falha pelo catálogo; `null` quando não há falha. */
  detalhe: string | null;
}

const LIMITE_REFERENCIA = 200;

/** Motivos por código de erro. Texto fixo: a mensagem original não é copiada. */
const MOTIVOS: Readonly<Record<string, string>> = {
  sem_legenda: 'Não foi possível obter a legenda.',
  video_indisponivel: 'O vídeo não está disponível.',
  limite_youtube: 'O YouTube limitou as solicitações.',
  playlist_ilegivel: 'Não foi possível ler a playlist.',
  itens_falharam: 'Alguns itens falharam.',
  indisponivel: 'Um serviço necessário não estava disponível.',
  execucao_obsoleta: 'A execução foi substituída por outra instância.',
  ingestao_falhou: 'A importação não pôde ser concluída.',
  provedor_nao_configurado: 'O provedor de resumos não está configurado.',
  chave_ausente: 'O provedor de resumos está sem chave configurada.',
  auth_invalido: 'O provedor recusou a autenticação.',
  rate_limit: 'O provedor limitou as solicitações.',
  provedor_indisponivel: 'O provedor está indisponível.',
  requisicao_provedor_invalida: 'O provedor recusou o pedido.',
  resposta_invalida: 'O provedor devolveu uma resposta inválida.',
  timeout_provedor: 'O provedor não respondeu a tempo.',
  rede_provedor: 'Não foi possível falar com o provedor.',
  contexto_excedido: 'O conteúdo excede o contexto aprovado.',
  resumo_vazio: 'O provedor devolveu um resumo vazio.',
  resumo_recusado: 'O provedor recusou o conteúdo.',
  saida_incompleta: 'O resumo saiu incompleto.',
  configuracao_invalida: 'A configuração de resumos salva é inválida.',
  snapshot_ausente: 'A fonte desta geração não está mais disponível.',
};

export function motivoDaFalha(codigo: string | null | undefined, tipo: TipoNotificacao): string | null {
  if (!codigo) return null;
  return MOTIVOS[codigo] ?? (tipo === 'resumo' ? 'Não foi possível concluir a geração do resumo.' : 'Não foi possível concluir a importação.');
}

/**
 * Motivo que a notificação mostra: o do catálogo quando há código de erro; sem
 * código, um motivo fixo do evento. Nunca é a mensagem original do erro.
 */
function motivoDoEvento(tipo: TipoNotificacao, evento: EventoNotificacao, codigo: string | null | undefined): string | null {
  if (evento === 'concluido' || evento === 'cancelado') return null;
  const doCatalogo = motivoDaFalha(codigo, tipo);
  if (doCatalogo) return doCatalogo;
  if (evento === 'parcial') {
    if (tipo === 'importacao') return 'Não foi possível obter a legenda.';
    if (tipo === 'resumo') return 'Algumas gerações não foram concluídas.';
    return 'Alguns itens ficaram sem legenda.';
  }
  return tipo === 'resumo' ? 'Não foi possível concluir a geração do resumo.' : 'Não foi possível concluir a importação.';
}

const limitar = (texto: string): string => (texto.length > LIMITE_REFERENCIA ? texto.slice(0, LIMITE_REFERENCIA - 1) + '…' : texto);

const plural = (n: number, um: string, muitos: string): string => (n === 1 ? um : muitos);

/** O que a notificação precisa saber de um trabalho que terminou. */
export interface TrabalhoEncerrado {
  id: string;
  tipo: TipoTrabalho;
  estado: EstadoTrabalho;
  erroCodigo: string | null;
  /** Identificação: título do vídeo, da playlist ou a URL do pedido. */
  referencia: string;
  /** Vídeo na Biblioteca agora, quando o trabalho é de um vídeo só. */
  videoId: string | null;
  classificacao?: ResultadoItem;
  contadores?: ContadoresTrabalho;
}

export function tipoDaNotificacao(tipo: TipoTrabalho): TipoNotificacao {
  return tipo === 'importar-playlist' ? 'playlist' : tipo === 'importar-lote' ? 'lote' : tipo === 'gerar-resumo' ? 'resumo' : 'importacao';
}

/**
 * Evento do trabalho. Conclusão parcial é o caso em que algo foi entregue
 * com ressalva: vídeo gravado sem legenda, ou parte dos itens de um
 * playlist/lote sem legenda, com falha ou cancelada.
 */
export function eventoDoTrabalho(t: TrabalhoEncerrado): EventoNotificacao {
  if (t.estado === 'cancelado') return 'cancelado';
  if (t.tipo === 'gerar-resumo') return t.estado === 'concluido' ? 'concluido' : 'falhou';
  if (t.tipo === 'importar-video') {
    if (t.classificacao === 'sem-legenda') return 'parcial';
    return t.estado === 'concluido' ? 'concluido' : 'falhou';
  }
  const c = t.contadores;
  if (t.estado === 'concluido') return c && c.semLegenda > 0 ? 'parcial' : 'concluido';
  // Pai com itens: só é falha total quando nenhum item escapou da falha.
  if (c && c.total > 0 && c.falhos < c.total) return 'parcial';
  return 'falhou';
}

function descreverColetivo(tipo: 'playlist' | 'lote', evento: EventoNotificacao, c: ContadoresTrabalho | undefined, estado: EstadoTrabalho): { titulo: string; descricao: string } {
  const doNome = tipo === 'playlist' ? 'da playlist' : 'do lote';
  const total = c?.total ?? 0;
  const importados = (c?.adicionados ?? 0) + (c?.atualizados ?? 0) + (c?.jaExistentes ?? 0) + (c?.semLegenda ?? 0);
  const videos = (n: number) => `${n} ${plural(n, 'vídeo', 'vídeos')}`;
  const item = (n: number | undefined, um: string, muitos: string) => (n ? [`${n} ${plural(n, um, muitos)}`] : []);
  /*
   * SPEC f8, fatia 3: os contadores que o proprietário pediu, na ordem do
   * pedido — adicionados, já existiam, atualizados, falharam. Só os maiores
   * que zero. "Sem legenda" e "cancelados" continuam como ressalvas: explicam
   * o evento "parcial" e não são contadores de resultado.
   */
  const contadores = [
    ...item(c?.adicionados, 'adicionado', 'adicionados'),
    ...item(c?.jaExistentes, 'já existia', 'já existiam'),
    ...item(c?.atualizados, 'atualizado', 'atualizados'),
    ...item(c?.falhos, 'falhou', 'falharam'),
  ];
  const ressalvas = [
    ...item(c?.semLegenda, 'sem legenda', 'sem legenda'),
    ...item(c?.cancelados, 'cancelado', 'cancelados'),
  ];
  const resumo = `${videos(total)}${contadores.length ? ` — ${contadores.join(', ')}` : ''}`
    + `${ressalvas.length ? `${contadores.length ? '; ' : ' — '}${ressalvas.join('; ')}` : ''}`;
  switch (evento) {
    case 'concluido':
      return { titulo: tipo === 'playlist' ? 'Playlist importada' : 'Lote importado', descricao: `A importação ${doNome} terminou: ${resumo}.` };
    case 'parcial':
      // Concluída com itens sem legenda; parcial de verdade quando algum item falhou.
      return { titulo: estado === 'falhou' ? 'Importação parcial' : 'Importação concluída com ressalvas', descricao: `A importação ${doNome} terminou com ressalvas: ${resumo}.` };
    case 'cancelado':
      return { titulo: 'Importação cancelada', descricao: `A importação ${doNome} foi cancelada${total ? `: ${importados} de ${videos(total)} ${plural(importados, 'está', 'estão')} na Biblioteca` : ''}.` };
    default:
      return { titulo: 'Falha na importação', descricao: total ? `A importação ${doNome} não pôde ser concluída: ${resumo}.` : `A importação ${doNome} não pôde ser concluída.` };
  }
}

function descreverResumo(evento: EventoNotificacao): { titulo: string; descricao: string } {
  if (evento === 'concluido') return { titulo: 'Resumo concluído', descricao: 'O resumo do vídeo foi gerado.' };
  if (evento === 'cancelado') return { titulo: 'Geração cancelada', descricao: 'A geração do resumo foi cancelada.' };
  return { titulo: 'Falha ao gerar resumo', descricao: 'Não foi possível gerar o resumo do vídeo.' };
}

function descrever(tipo: TipoNotificacao, evento: EventoNotificacao, t: TrabalhoEncerrado): { titulo: string; descricao: string } {
  if (tipo === 'playlist' || tipo === 'lote') return descreverColetivo(tipo, evento, t.contadores, t.estado);
  if (tipo === 'resumo') return descreverResumo(evento);
  if (evento === 'concluido') {
    /*
     * SPEC f8, fatia 3: o vídeo que já estava na Biblioteca não pode ser
     * anunciado como "adicionado". A classificação vem do motor
     * (`classificarTrabalho`) e é a única fonte desta decisão.
     */
    if (t.classificacao === 'ja-existente') return { titulo: 'Já estava na Biblioteca', descricao: 'O vídeo já estava na Biblioteca. Nenhum vídeo novo foi adicionado.' };
    if (t.classificacao === 'atualizado') return { titulo: 'Importação concluída', descricao: 'O vídeo já estava na Biblioteca e foi atualizado.' };
    return { titulo: 'Importação concluída', descricao: 'O vídeo foi importado para a Biblioteca.' };
  }
  if (evento === 'parcial') return { titulo: 'Vídeo importado sem legenda', descricao: 'O vídeo está na Biblioteca, mas a legenda não pôde ser obtida.' };
  if (evento === 'cancelado') return { titulo: 'Importação cancelada', descricao: t.videoId ? 'A importação foi cancelada; o vídeo está na Biblioteca.' : 'A importação foi cancelada antes de terminar.' };
  return { titulo: 'Falha na importação', descricao: 'Não foi possível importar o vídeo.' };
}

export function montarNotificacaoDeTrabalho(chave: string, t: TrabalhoEncerrado): NovaNotificacao {
  const tipo = tipoDaNotificacao(t.tipo);
  const evento = eventoDoTrabalho(t);
  const { titulo, descricao } = descrever(tipo, evento, t);
  return {
    chave, tipo, evento, trabalhoId: t.id, videoId: t.videoId, titulo, descricao,
    referencia: limitar(t.referencia || 'Trabalho'),
    detalhe: motivoDoEvento(tipo, evento, t.erroCodigo),
  };
}

/** Fim de um grupo de resumos (lote de um pedido, ou resumos automáticos de uma importação). */
export interface GrupoResumos {
  chave: string;
  automatico: boolean;
  total: number;
  concluidos: number;
  falhos: number;
  cancelados: number;
  /** Primeiro trabalho do grupo — é o vínculo com Importações. */
  trabalhoId: string;
  /** Vídeo, quando o grupo tem um só trabalho. */
  videoId: string | null;
  referencia: string;
  /** Código de erro do primeiro trabalho que falhou. */
  erroCodigo: string | null;
}

export function eventoDoGrupo(g: Pick<GrupoResumos, 'total' | 'concluidos' | 'falhos' | 'cancelados'>): EventoNotificacao {
  if (g.falhos === 0 && g.cancelados === 0) return 'concluido';
  if (g.concluidos === 0 && g.falhos === 0) return 'cancelado';
  if (g.concluidos === 0 && g.cancelados === 0) return 'falhou';
  return 'parcial';
}

export function montarNotificacaoDeGrupo(g: GrupoResumos): NovaNotificacao {
  const evento = eventoDoGrupo(g);
  const resumos = (n: number) => `${n} ${plural(n, 'resumo', 'resumos')}`;
  const automaticos = g.automatico ? ' automáticos' : '';
  let titulo: string;
  let descricao: string;
  if (g.total === 1) {
    // Grupo de um é um resumo de um vídeo: lê como tal.
    ({ titulo, descricao } = descreverResumo(evento));
  } else if (evento === 'concluido') {
    titulo = g.automatico ? 'Resumos automáticos concluídos' : 'Resumos concluídos';
    descricao = `Os ${resumos(g.total)}${automaticos} ${plural(g.total, 'foi gerado', 'foram gerados')}.`;
  } else if (evento === 'parcial') {
    titulo = 'Resumos concluídos parcialmente';
    descricao = `${resumos(g.concluidos)} de ${g.total} ${plural(g.concluidos, 'foi gerado', 'foram gerados')}; ${g.falhos} ${plural(g.falhos, 'falhou', 'falharam')}${g.cancelados ? `; ${g.cancelados} ${plural(g.cancelados, 'foi cancelado', 'foram cancelados')}` : ''}.`;
  } else if (evento === 'cancelado') {
    titulo = 'Geração cancelada';
    descricao = `As ${g.total} ${plural(g.total, 'geração', 'gerações')} de resumo${automaticos} ${plural(g.total, 'foi cancelada', 'foram canceladas')}.`;
  } else {
    titulo = 'Falha ao gerar resumos';
    descricao = `Nenhum dos ${resumos(g.total)}${automaticos} pôde ser gerado.`;
  }
  return {
    chave: g.chave, tipo: 'resumo', evento, trabalhoId: g.trabalhoId, videoId: g.videoId, titulo, descricao,
    referencia: limitar(g.referencia || 'Resumos'),
    detalhe: motivoDoEvento('resumo', evento, g.erroCodigo),
  };
}
