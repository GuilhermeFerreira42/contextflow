/**
 * Leitura de respostas em fluxo (SSE) no formato OpenAI/compatível.
 *
 * SPEC 2026-12-21 (streaming visual). O pedido passa a pedir `stream: true`
 * nos formatos OpenAI e compatível; aqui a resposta é reconstituída em dois
 * acumuladores separados — raciocínio e texto final — e devolvida no formato
 * de uma resposta única, para que a MESMA classificação de `diagnostico.ts`
 * continue valendo.
 *
 * O que sai daqui nunca é gravado: quem chama decide o que fazer com o texto.
 */
import { ErroDominio } from '../../nucleo/erros.ts';
import { formatoDeNomes, type FormatoResposta } from './diagnostico.ts';

/** Mesmo limite de segurança da leitura de JSON. */
export const LIMITE_FLUXO_BYTES = 32_000_000;

/** Pedaço novo de raciocínio ou de texto final, na ordem em que chegou. */
export interface DeltaFluxo { raciocinio?: string; texto?: string }

export interface RespostaFluxo {
  /** Resposta equivalente à de uma chamada sem fluxo. */
  json: any;
  /** Nomes das chaves vistas nos eventos (sem valores). */
  formato: FormatoResposta;
  raciocinio: string;
  texto: string;
  eventos: number;
  /** Houve `[DONE]` ou algum `finish_reason`. */
  completo: boolean;
}

const objeto = (valor: unknown): valor is Record<string, any> => !!valor && typeof valor === 'object' && !Array.isArray(valor);
const invalida = (mensagem: string) => new ErroDominio('resposta_invalida', mensagem, 502);

/** Texto de um delta: string, ou blocos `{ type: 'text', text }`. */
function textoDe(valor: unknown): string {
  if (typeof valor === 'string') return valor;
  if (!Array.isArray(valor)) return '';
  let saida = '';
  for (const bloco of valor) if (objeto(bloco) && bloco.type === 'text' && typeof bloco.text === 'string') saida += bloco.text;
  return saida;
}

/**
 * Acumulador incremental de eventos SSE. `escrever` aceita qualquer recorte
 * do fluxo — no meio da linha, do evento ou de um caractere UTF-8 (quem
 * decodifica deve usar `TextDecoder` em modo de fluxo).
 */
export class AcumuladorFluxo {
  #resto = '';
  #dados: string[] = [];
  #encerrado = false;
  #eventos = 0;
  #raciocinioContent = '';
  #raciocinio = '';
  #texto = '';
  #recusa = '';
  #ferramentas = 0;
  #finishReason: string | null = null;
  #uso: Record<string, unknown> | null = null;
  #erro: unknown = null;
  #id: unknown = null;
  #modelo: unknown = null;
  #criado: unknown = null;
  #objeto: unknown = null;
  #chaves: string[] = [];
  #chavesMensagem: string[] = [];
  #escolhas = 0;
  readonly #aoDelta: ((delta: DeltaFluxo) => void) | undefined;

  constructor(aoDelta?: (delta: DeltaFluxo) => void) { this.#aoDelta = aoDelta; }

  escrever(texto: string): void {
    if (!texto || this.#encerrado) return;
    const partes = (this.#resto + texto).split('\n');
    this.#resto = partes.pop() ?? '';
    for (const linha of partes) {
      this.#linha(linha);
      if (this.#encerrado) { this.#resto = ''; return; }
    }
  }

  fim(): RespostaFluxo {
    if (!this.#encerrado) {
      if (this.#resto) { const resto = this.#resto; this.#resto = ''; this.#linha(resto); }
      this.#despachar();
    }
    const mensagem: Record<string, unknown> = { role: 'assistant', content: this.#texto };
    if (this.#raciocinioContent) mensagem.reasoning_content = this.#raciocinioContent;
    if (this.#raciocinio) mensagem.reasoning = this.#raciocinio;
    if (this.#recusa) mensagem.refusal = this.#recusa;
    // Só a presença e a quantidade importam para a classificação; nomes e
    // argumentos de ferramentas não são guardados.
    if (this.#ferramentas) mensagem.tool_calls = Array.from({ length: this.#ferramentas }, () => ({ type: 'function' }));
    const json: Record<string, unknown> = { choices: [{ index: 0, message: mensagem, finish_reason: this.#finishReason }] };
    if (this.#id !== null) json.id = this.#id;
    if (this.#modelo !== null) json.model = this.#modelo;
    if (this.#criado !== null) json.created = this.#criado;
    if (this.#objeto !== null) json.object = this.#objeto;
    if (this.#uso) json.usage = this.#uso;
    if (this.#erro !== null) json.error = this.#erro;
    return {
      json,
      formato: formatoDeNomes(this.#chaves, this.#chavesMensagem, this.#escolhas, this.#modelo, this.#id),
      raciocinio: this.#raciocinioContent || this.#raciocinio,
      texto: this.#texto,
      eventos: this.#eventos,
      completo: this.#encerrado || this.#finishReason !== null,
    };
  }

  #linha(linha: string): void {
    const limpa = linha.endsWith('\r') ? linha.slice(0, -1) : linha;
    if (limpa === '') { this.#despachar(); return; }
    if (limpa.startsWith(':')) return; // comentário (keep-alive)
    const doisPontos = limpa.indexOf(':');
    const campo = doisPontos < 0 ? limpa : limpa.slice(0, doisPontos);
    // `event:`, `id:`, `retry:` e nomes desconhecidos não mudam o conteúdo.
    if (campo !== 'data') return;
    let valor = doisPontos < 0 ? '' : limpa.slice(doisPontos + 1);
    if (valor.startsWith(' ')) valor = valor.slice(1);
    this.#dados.push(valor);
  }

  #despachar(): void {
    if (!this.#dados.length) return;
    const dados = this.#dados.join('\n');
    this.#dados = [];
    if (dados.trim() === '[DONE]') { this.#encerrado = true; return; }
    let json: unknown;
    try { json = JSON.parse(dados); }
    catch { throw invalida('O provedor enviou no fluxo um evento que não é JSON válido.'); }
    this.#acumular(json);
  }

  #acumular(json: unknown): void {
    if (!objeto(json)) throw invalida('O provedor enviou no fluxo um evento que não é um objeto JSON.');
    this.#eventos++;
    this.#chaves.push(...Object.keys(json));
    if (this.#id === null && json.id !== undefined) this.#id = json.id;
    if (this.#modelo === null && json.model !== undefined) this.#modelo = json.model;
    if (json.created !== undefined) this.#criado = json.created;
    if (json.object !== undefined) this.#objeto = json.object;
    if (objeto(json.error)) this.#erro = json.error;
    if (objeto(json.usage)) this.#uso = json.usage;
    const escolhas = Array.isArray(json.choices) ? json.choices : [];
    if (escolhas.length > this.#escolhas) this.#escolhas = escolhas.length;
    const escolha = escolhas[0];
    if (!objeto(escolha)) return;
    if (typeof escolha.finish_reason === 'string') this.#finishReason = escolha.finish_reason;
    // `delta` é a forma do fluxo; `message` aparece em alguns proxies.
    const delta = objeto(escolha.delta) ? escolha.delta : objeto(escolha.message) ? escolha.message : null;
    if (!delta) return;
    this.#chavesMensagem.push(...Object.keys(delta));
    const raciocinioContent = textoDe(delta.reasoning_content);
    const raciocinio = textoDe(delta.reasoning);
    const texto = textoDe(delta.content);
    if (typeof delta.refusal === 'string') this.#recusa += delta.refusal;
    if (Array.isArray(delta.tool_calls)) this.#ferramentas += delta.tool_calls.length;
    if (raciocinioContent) this.#raciocinioContent += raciocinioContent;
    if (raciocinio) this.#raciocinio += raciocinio;
    // A prévia recebe um texto por vez: o mesmo raciocínio não entra duas
    // vezes quando o provedor o repete nos dois campos.
    const novoRaciocinio = raciocinioContent || raciocinio;
    if (novoRaciocinio) this.#aoDelta?.({ raciocinio: novoRaciocinio });
    if (texto) { this.#texto += texto; this.#aoDelta?.({ texto }); }
  }
}

/**
 * O corpo começa como fluxo? Decide pelo `content-type` e pelo início do
 * corpo — nunca por suposição: um provedor que ignore `stream: true` responde
 * JSON e é lido como JSON.
 */
export function pareceFluxo(inicio: string, contentType: string | null): boolean {
  const texto = inicio.trimStart();
  if (texto.startsWith('{') || texto.startsWith('[')) return false;
  if (texto.startsWith('data:') || texto.startsWith('event:') || texto.startsWith(':')) return true;
  return /text\/event-stream/i.test(contentType ?? '');
}
