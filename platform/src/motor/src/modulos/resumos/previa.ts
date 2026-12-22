/**
 * Prévia efêmera da geração de resumo (SPEC 2026-12-21, streaming visual).
 *
 * Estado só em memória, por trabalho: o que a interface mostra enquanto a
 * geração acontece. Nunca vai para banco, histórico, Biblioteca, log comum
 * nem área de transferência, e some quando o trabalho termina, falha ou é
 * cancelado.
 *
 * O raciocínio é temporário: sai da prévia assim que o texto final começa.
 * Sem raciocínio, `trecho` fica vazio — nada é inventado.
 */
export type ModoPrevia = 'aguardando' | 'gerando' | 'pensando' | 'escrevendo';

export interface PreviaPublica {
  ativa: true;
  versao: number;
  /** `true` quando quem perguntou já tinha esta versão. */
  semMudanca?: boolean;
  trabalhoId: string;
  videoId: string;
  /** Rótulo da etapa no motor. */
  etapa: string;
  parte: number | null;
  total: number | null;
  /** `true` só na chamada que produz o texto final. */
  final: boolean;
  modo: ModoPrevia;
  /** Instante (ms) em que a chamada atual começou. */
  inicioEtapa: number;
  /** Cauda recente do raciocínio ou do texto da chamada atual. */
  trecho: string;
  /** Texto final parcial — só quando `final`. */
  texto: string | null;
  /** `true` em fluxo; `false` quando o provedor respondeu sem fluxo; `null` antes da resposta. */
  fluxo: boolean | null;
}

/** Versão igual à que quem pergunta já tem: nada muda, o texto não é repetido. */
export interface PreviaSemMudanca { ativa: true; versao: number; semMudanca: true }
export type RespostaPrevia = PreviaPublica | PreviaSemMudanca;

export interface PreviaResumos {
  iniciar(trabalhoId: string, videoId: string): void;
  /** Mudança de etapa sem nova chamada (espera de capacidade). */
  etapa(trabalhoId: string, etapa: string): void;
  chamada(trabalhoId: string, info: { etapa: string; parte: number | null; total: number | null; final: boolean }): void;
  /** Nova tentativa da mesma chamada: limpa o que a anterior tinha mostrado. */
  reiniciar(trabalhoId: string): void;
  delta(trabalhoId: string, delta: { raciocinio?: string; texto?: string }): void;
  semFluxo(trabalhoId: string): void;
  encerrar(trabalhoId: string): void;
  obter(trabalhoId: string, desde?: number | null): RespostaPrevia | null;
}

/** Caracteres recentes guardados para a faixa. */
export const CAUDA_CARACTERES = 600;
/** Teto do texto final parcial mantido na prévia. */
export const LIMITE_TEXTO_PREVIA = 200_000;
/** Intervalo mínimo entre duas versões publicadas. */
export const INTERVALO_PUBLICACAO_MS = 100;

interface Estado {
  trabalhoId: string;
  videoId: string;
  etapa: string;
  parte: number | null;
  total: number | null;
  final: boolean;
  modo: ModoPrevia;
  inicioEtapa: number;
  fluxo: boolean | null;
  raciocinio: string;
  texto: string;
  versao: number;
  ultimaPublicacao: number;
  /** Mudança que esperou o intervalo mínimo e ainda não virou versão. */
  pendente: boolean;
}

export function criarPreviaResumos(): PreviaResumos {
  const mapa = new Map<string, Estado>();

  const publicar = (e: Estado, imediato: boolean): void => {
    const agora = Date.now();
    // No intervalo mínimo a mudança fica pendente: o último estado nunca se
    // perde por causa do limite de versões (quem lê publica o que ficou).
    if (!imediato && agora - e.ultimaPublicacao < INTERVALO_PUBLICACAO_MS) { e.pendente = true; return; }
    e.versao++;
    e.ultimaPublicacao = agora;
    e.pendente = false;
  };
  const trecho = (e: Estado): string =>
    e.modo === 'pensando' ? e.raciocinio : e.modo === 'escrevendo' ? e.texto.slice(-CAUDA_CARACTERES) : '';

  return {
    iniciar(trabalhoId, videoId) {
      const agora = Date.now();
      mapa.set(trabalhoId, {
        trabalhoId, videoId, etapa: 'Preparando a geração', parte: null, total: null, final: false,
        modo: 'aguardando', inicioEtapa: agora, fluxo: null, raciocinio: '', texto: '', versao: 1, ultimaPublicacao: agora, pendente: false,
      });
    },
    etapa(trabalhoId, etapa) {
      const e = mapa.get(trabalhoId);
      if (!e) return;
      // A espera é avisada a cada poucos instantes: o relógio só reinicia
      // quando a etapa muda de fato.
      if (e.etapa !== etapa) { e.etapa = etapa; e.inicioEtapa = Date.now(); }
      e.modo = 'aguardando';
      publicar(e, true);
    },
    chamada(trabalhoId, info) {
      const e = mapa.get(trabalhoId);
      if (!e) return;
      e.etapa = info.etapa; e.parte = info.parte; e.total = info.total; e.final = info.final;
      e.modo = 'gerando';
      e.inicioEtapa = Date.now();
      e.fluxo = null;
      e.raciocinio = ''; e.texto = '';
      publicar(e, true);
    },
    reiniciar(trabalhoId) {
      const e = mapa.get(trabalhoId);
      if (!e) return;
      // O relógio da etapa continua: é a mesma etapa, em outra tentativa.
      e.modo = 'gerando';
      e.fluxo = null;
      e.raciocinio = ''; e.texto = '';
      publicar(e, true);
    },
    delta(trabalhoId, delta) {
      const e = mapa.get(trabalhoId);
      if (!e) return;
      e.fluxo = true;
      if (delta.raciocinio && e.modo !== 'escrevendo') {
        e.raciocinio = (e.raciocinio + delta.raciocinio).slice(-CAUDA_CARACTERES);
        e.modo = 'pensando';
        publicar(e, false);
      }
      if (delta.texto) {
        e.modo = 'escrevendo';
        e.texto = e.final
          ? (e.texto + delta.texto).slice(0, LIMITE_TEXTO_PREVIA)
          : (e.texto + delta.texto).slice(-CAUDA_CARACTERES);
        publicar(e, false);
      }
    },
    semFluxo(trabalhoId) {
      const e = mapa.get(trabalhoId);
      if (!e || e.fluxo === false) return;
      e.fluxo = false;
      publicar(e, true);
    },
    encerrar(trabalhoId) { mapa.delete(trabalhoId); },
    obter(trabalhoId, desde) {
      const e = mapa.get(trabalhoId);
      if (!e) return null;
      if (e.pendente) publicar(e, false);
      if (desde !== null && desde !== undefined && desde === e.versao) return { ativa: true, versao: e.versao, semMudanca: true };
      const base: PreviaPublica = {
        ativa: true, versao: e.versao, trabalhoId: e.trabalhoId, videoId: e.videoId,
        etapa: e.etapa, parte: e.parte, total: e.total, final: e.final, modo: e.modo, inicioEtapa: e.inicioEtapa,
        trecho: trecho(e), texto: e.final ? e.texto : null, fluxo: e.fluxo,
      };
      return base;
    },
  };
}
