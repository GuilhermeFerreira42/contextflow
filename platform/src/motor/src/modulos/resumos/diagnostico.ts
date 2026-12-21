/**
 * Diagnóstico das respostas do provedor de resumos.
 *
 * Classifica a resposta e mede campos — nunca devolve o raciocínio como texto.
 * O que sai daqui é o que o motor registra: metadados técnicos, sem
 * transcrição, prompt, raciocínio, resposta completa nem credenciais.
 */
import type { ConfirmacaoRaciocinio, PreferenciaRaciocinio } from './raciocinio.ts';

export type ClasseResposta = 'texto' | 'vazia' | 'so_raciocinio' | 'limite' | 'recusada' | 'ferramenta' | 'invalida';

export interface AnaliseResposta {
  classe: ClasseResposta;
  /** Texto final utilizável — só quando `classe` é `texto`. */
  texto: string | null;
  finishReason: string | null;
  temRaciocinio: boolean;
  tamanhoRaciocinio: number;
  tamanhoTexto: number;
  uso: { entrada: number | null; saida: number | null };
}

const objeto = (valor: unknown): valor is Record<string, any> => !!valor && typeof valor === 'object' && !Array.isArray(valor);
const bytes = (valor: unknown): number => typeof valor === 'string' ? Buffer.byteLength(valor, 'utf8') : 0;
const numero = (valor: unknown): number | null => typeof valor === 'number' && Number.isFinite(valor) && valor >= 0 ? valor : null;

function textoDosBlocos(conteudo: unknown): string | null {
  if (!Array.isArray(conteudo)) return null;
  const textos = conteudo
    .filter(bloco => objeto(bloco) && bloco.type === 'text' && typeof bloco.text === 'string')
    .map(bloco => bloco.text as string);
  return textos.length ? textos.join('\n') : null;
}

/** Presença e tamanho do raciocínio em uma mensagem OpenAI/compatível. */
function raciocinioDaMensagem(mensagem: unknown): { presente: boolean; tamanho: number } {
  if (!objeto(mensagem)) return { presente: false, tamanho: 0 };
  let tamanho = bytes(mensagem.reasoning_content) + bytes(mensagem.reasoning);
  for (const lista of [mensagem.thinking_blocks, mensagem.content]) {
    if (!Array.isArray(lista)) continue;
    for (const bloco of lista) {
      if (objeto(bloco) && (bloco.type === 'thinking' || bloco.type === 'redacted_thinking')) tamanho += bytes(bloco.thinking) + bytes(bloco.data);
    }
  }
  return { presente: tamanho > 0, tamanho };
}

function raciocinioAnthropic(resposta: Record<string, any>): { presente: boolean; tamanho: number } {
  let tamanho = 0;
  if (Array.isArray(resposta.content)) {
    for (const bloco of resposta.content) {
      if (objeto(bloco) && (bloco.type === 'thinking' || bloco.type === 'redacted_thinking')) tamanho += bytes(bloco.thinking) + bytes(bloco.data);
    }
  }
  return { presente: tamanho > 0, tamanho };
}

function raciocinioOllama(resposta: Record<string, any>): { presente: boolean; tamanho: number } {
  const tamanho = objeto(resposta.message) ? bytes(resposta.message.thinking) : 0;
  return { presente: tamanho > 0, tamanho };
}

/**
 * Classifica a resposta do provedor. `so_raciocinio` é a situação observada em
 * 21/12/2026: HTTP 200, `finish_reason: "stop"`, `reasoning_content` presente
 * e nenhum texto final. `vazia` é 200 sem texto e sem raciocínio.
 */
export function analisarResposta(provedor: string, resposta: unknown): AnaliseResposta {
  const nada = { texto: null, temRaciocinio: false, tamanhoRaciocinio: 0, tamanhoTexto: 0, uso: { entrada: null, saida: null } };
  if (!objeto(resposta) || resposta.error) return { classe: 'invalida', finishReason: null, ...nada };

  const escolha = Array.isArray(resposta.choices) ? resposta.choices[0] : undefined;
  const mensagem = objeto(escolha) ? escolha.message : undefined;
  const bruto = provedor === 'ollama' ? resposta.done_reason
    : provedor === 'anthropic' ? resposta.stop_reason
      : objeto(escolha) ? escolha.finish_reason : undefined;
  const finishReason = typeof bruto === 'string' ? bruto : null;
  const raciocinio = provedor === 'ollama' ? raciocinioOllama(resposta)
    : provedor === 'anthropic' ? raciocinioAnthropic(resposta)
      : raciocinioDaMensagem(mensagem);
  const usage = objeto(resposta.usage) ? resposta.usage : {};
  const uso = {
    entrada: numero(provedor === 'ollama' ? resposta.prompt_eval_count : provedor === 'anthropic' ? usage.input_tokens : usage.prompt_tokens),
    saida: numero(provedor === 'ollama' ? resposta.eval_count : provedor === 'anthropic' ? usage.output_tokens : usage.completion_tokens),
  };
  const comum = { finishReason, temRaciocinio: raciocinio.presente, tamanhoRaciocinio: raciocinio.tamanho, uso };
  const semTexto = (classe: ClasseResposta): AnaliseResposta => ({ classe, texto: null, tamanhoTexto: 0, ...comum });
  const comTexto = (texto: string): AnaliseResposta => ({ classe: 'texto', texto, tamanhoTexto: bytes(texto), ...comum });
  const semFinal = (): ClasseResposta => raciocinio.presente ? 'so_raciocinio'
    : finishReason === null || finishReason === 'stop' || finishReason === 'end_turn' ? 'vazia' : 'invalida';

  if (finishReason === 'length' || finishReason === 'max_tokens') return semTexto('limite');
  if (finishReason === 'content_filter' || finishReason === 'refusal'
    || (objeto(mensagem) && typeof mensagem.refusal === 'string' && mensagem.refusal)) return semTexto('recusada');
  if (finishReason === 'tool_calls' || finishReason === 'function_call' || finishReason === 'tool_use'
    || (objeto(mensagem) && ((Array.isArray(mensagem.tool_calls) && mensagem.tool_calls.length > 0) || objeto(mensagem.function_call)))) {
    return semTexto('ferramenta');
  }

  if (provedor === 'ollama') {
    const m = resposta.message;
    if (!objeto(m) || (m.content !== undefined && m.content !== null && typeof m.content !== 'string')) return semTexto('invalida');
    const texto = typeof m.content === 'string' ? m.content.trim() : '';
    return texto ? comTexto(texto) : semTexto(semFinal());
  }
  if (provedor === 'anthropic') {
    const blocos = resposta.content;
    if (!Array.isArray(blocos) || blocos.some(bloco => !objeto(bloco) || typeof bloco.type !== 'string')) return semTexto('invalida');
    const texto = (textoDosBlocos(blocos) ?? '').trim();
    return texto ? comTexto(texto) : semTexto(semFinal());
  }

  if (!objeto(mensagem)) return semTexto('invalida');
  const conteudo = mensagem.content;
  if (typeof conteudo === 'string') {
    const texto = conteudo.trim();
    return texto ? comTexto(texto) : semTexto(semFinal());
  }
  if (conteudo === null || conteudo === undefined) return semTexto(semFinal());
  if (Array.isArray(conteudo)) {
    const texto = (textoDosBlocos(conteudo) ?? '').trim();
    if (texto) return comTexto(texto);
    // Lista só com blocos de texto em branco continua sendo resposta vazia.
    const soTexto = conteudo.every(bloco => objeto(bloco) && bloco.type === 'text' && typeof bloco.text === 'string');
    return semTexto(raciocinio.presente ? 'so_raciocinio' : soTexto ? semFinal() : 'invalida');
  }
  return semTexto('invalida');
}

export interface DiagnosticoChamada {
  provedor: string;
  modelo: string;
  preferencia: PreferenciaRaciocinio;
  /** `true` só quando o proxy confirmou a aplicação da preferência. */
  preferenciaConfirmada: boolean | null;
  tentativa: number;
  duracaoMs: number;
  statusHttp: number | null;
  finishReason: string | null;
  temTexto: boolean;
  tamanhoTexto: number;
  temRaciocinio: boolean;
  tamanhoRaciocinio: number;
  usoInformado: { entrada: number | null; saida: number | null };
  correlacaoId: string | null;
  versaoProxy: string | null;
  destino: { id: string | null; nome: string | null; grupo: string | null } | null;
  retentativas: number | null;
  fallbacks: number | null;
  resultado: ClasseResposta | 'falha';
  /** Código do erro de domínio, quando a chamada falhou. */
  codigo: string | null;
}

export function montarDiagnostico(entrada: {
  provedor: string; modelo: string; preferencia: PreferenciaRaciocinio; preferenciaConfirmada: boolean | null;
  tentativa: number; duracaoMs: number; statusHttp: number | null;
  confirmacao: ConfirmacaoRaciocinio | null; analise: AnaliseResposta | null; codigo: string | null;
}): DiagnosticoChamada {
  const { confirmacao, analise } = entrada;
  return {
    provedor: entrada.provedor, modelo: entrada.modelo, preferencia: entrada.preferencia,
    preferenciaConfirmada: entrada.preferenciaConfirmada, tentativa: entrada.tentativa,
    duracaoMs: entrada.duracaoMs, statusHttp: entrada.statusHttp,
    finishReason: analise?.finishReason ?? null,
    temTexto: analise?.classe === 'texto', tamanhoTexto: analise?.tamanhoTexto ?? 0,
    temRaciocinio: analise?.temRaciocinio ?? false, tamanhoRaciocinio: analise?.tamanhoRaciocinio ?? 0,
    usoInformado: analise?.uso ?? { entrada: null, saida: null },
    correlacaoId: confirmacao?.correlacaoId ?? null, versaoProxy: confirmacao?.versaoProxy ?? null,
    destino: confirmacao?.destino ?? null,
    retentativas: confirmacao?.retentativas ?? null, fallbacks: confirmacao?.fallbacks ?? null,
    resultado: analise?.classe ?? 'falha', codigo: entrada.codigo,
  };
}

/**
 * Diagnósticos das chamadas que causaram um erro de domínio. A propriedade é
 * não enumerável: não entra em `JSON.stringify` nem em mensagens de erro.
 */
const CHAVE = 'diagnosticoChamadas';
export function anexarDiagnostico(erro: unknown, diagnosticos: DiagnosticoChamada[]): void {
  if (erro && typeof erro === 'object' && diagnosticos.length) {
    Object.defineProperty(erro, CHAVE, { value: diagnosticos, enumerable: false, configurable: true });
  }
}
export function lerDiagnostico(erro: unknown): DiagnosticoChamada[] {
  const valor = erro && typeof erro === 'object' ? (erro as Record<string, unknown>)[CHAVE] : null;
  return Array.isArray(valor) ? valor as DiagnosticoChamada[] : [];
}
