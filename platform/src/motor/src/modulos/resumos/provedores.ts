import { setTimeout as esperar } from 'node:timers/promises';
import { ErroDominio } from '../../nucleo/erros.ts';
import type { Registrador } from '../../nucleo/registro.ts';
import type { ConfigResumo } from './configuracao.ts';
import { analisarResposta, anexarDiagnostico, descreverFormato, montarDiagnostico, type AnaliseResposta, type ClasseResposta, type DiagnosticoChamada, type FormatoResposta } from './diagnostico.ts';
import { AcumuladorFluxo, LIMITE_FLUXO_BYTES, pareceFluxo, type DeltaFluxo } from './fluxo.ts';
import { textoRaciocinio, type CapturaRaciocinio } from './captura-raciocinio.ts';
import type { BrutoChamada, RegistroChamadas } from './registro.ts';
import { CABECALHO_RACIOCINIO, VALOR_DESATIVADO, codigoContrato, lerConfirmacao, mensagemDoContrato, verificarSuporte, type PreferenciaRaciocinio, type SuporteRaciocinio } from './raciocinio.ts';

export interface UsoIA { entrada: number; saida: number; chamadas: number; aproximado: boolean }
export const tokensConservadores = (texto: string) => Buffer.byteLength(texto, 'utf8');

interface CorpoLido { json: any; formato: FormatoResposta | null; fluxo: boolean }

/**
 * Lê o corpo de uma resposta 200. Fluxo SSE quando o provedor o envia; JSON
 * quando responde sem fluxo (pedido com `stream: true` ignorado). O limite de
 * bytes vale para os dois, e o tempo limite/cancelamento da requisição
 * interrompe a leitura nos dois.
 */
async function lerCorpo(resposta: Response, aoDelta?: (delta: DeltaFluxo) => void): Promise<CorpoLido> {
  const leitor = resposta.body?.getReader();
  if (!leitor) throw new ErroDominio('resposta_invalida', 'O provedor devolveu uma resposta vazia.', 502);
  const decodificador = new TextDecoder('utf-8');
  const tipo = resposta.headers.get('content-type');
  let acumulado = '', fluxo: AcumuladorFluxo | null = null, decidido = false, tamanho = 0;
  try {
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      tamanho += value.length;
      if (tamanho > LIMITE_FLUXO_BYTES) throw new ErroDominio('resposta_invalida', 'Resposta do provedor acima do limite de segurança.', 502);
      const texto = decodificador.decode(value, { stream: true });
      if (!decidido) {
        // Só decide com o começo do corpo em mãos (um recorte pode ter
        // poucos caracteres); `data:` ou `event:` já bastam.
        acumulado += texto;
        if (acumulado.trim().length >= 8) {
          decidido = true;
          if (pareceFluxo(acumulado, tipo)) { fluxo = new AcumuladorFluxo(aoDelta); fluxo.escrever(acumulado); acumulado = ''; }
        }
      } else if (fluxo) fluxo.escrever(texto);
      else acumulado += texto;
    }
    const resto = decodificador.decode();
    if (!decidido) {
      if (pareceFluxo(acumulado + resto, tipo)) { fluxo = new AcumuladorFluxo(aoDelta); fluxo.escrever(acumulado + resto); acumulado = ''; }
      else acumulado += resto;
    } else if (fluxo) fluxo.escrever(resto);
    else acumulado += resto;
    if (fluxo) {
      const lido = fluxo.fim();
      if (lido.eventos === 0) throw new ErroDominio('resposta_invalida', 'O provedor devolveu uma resposta vazia.', 502);
      return { json: lido.json, formato: lido.formato, fluxo: true };
    }
    return { json: JSON.parse(acumulado), formato: null, fluxo: false };
  } catch (e) {
    await leitor.cancel().catch(() => {});
    if (e instanceof ErroDominio) throw e;
    if (e instanceof SyntaxError) throw new ErroDominio('resposta_invalida', 'O provedor não devolveu JSON válido.', 502);
    throw e;
  }
}

/** O que cada classe de resposta sem texto final vira: código, mensagem, status. */
const ERROS: Record<Exclude<ClasseResposta, 'texto'>, [string, string, number]> = {
  vazia: ['resumo_vazio', 'O provedor respondeu com sucesso HTTP, mas não devolveu texto final para o resumo.', 502],
  so_raciocinio: ['resumo_so_raciocinio', 'O provedor devolveu apenas raciocínio, sem texto final, e o resumo não foi salvo. '
    + 'Se o modelo usa raciocínio por padrão, "Desativar raciocínio" em Configurações só tem efeito com o contrato configurado no proxy LiteLLM.', 502],
  limite: ['saida_incompleta', 'O limite de saída interrompeu o resumo. Aumente esse limite e confirme uma nova estimativa.', 422],
  recusada: ['resumo_recusado', 'O provedor recusou ou filtrou a geração do resumo.', 422],
  ferramenta: ['resposta_invalida', 'O provedor solicitou uma ferramenta durante a geração do resumo.', 502],
  invalida: ['resposta_invalida', 'O provedor não devolveu um resumo em formato válido.', 502],
};
const SO_RACIOCINIO_COM_PREFERENCIA = 'O provedor devolveu apenas raciocínio, mesmo com "Desativar raciocínio" aplicado e confirmado pelo proxy, '
  + 'e o resumo não foi salvo. Confira se os parâmetros declarados para o destino são os que desligam o raciocínio desse modelo.';
const RECUSA_400 = 'O provedor recusou o pedido. Confira modelo, contexto e limites de saída.';
const RECUSA_400_COM_PREFERENCIA = `${RECUSA_400} Se a recusa mencionar o parâmetro de raciocínio, revise a declaração desse destino no proxy.`;
/** Só falhas de transporte ou de disponibilidade se repetem; 200 sem texto não. */
const REPETIVEIS = ['rate_limit', 'provedor_indisponivel', 'timeout_provedor', 'rede_provedor'];

/**
 * Lê o corpo de uma resposta de erro só para reconhecer o código do contrato
 * (limite de 256 KB; acima disso a leitura para e o corpo é descartado).
 */
async function lerCodigoContrato(resposta: Response): Promise<string | null> {
  const leitor = resposta.body?.getReader();
  if (!leitor) return null;
  const partes: Uint8Array[] = [];
  let tamanho = 0;
  try {
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      tamanho += value.length;
      if (tamanho > 262_144) { await leitor.cancel().catch(() => {}); return null; }
      partes.push(value);
    }
    return codigoContrato(JSON.parse(Buffer.concat(partes).toString('utf8')));
  } catch {
    await leitor.cancel().catch(() => {});
    return null;
  }
}

interface FalhaTentativa { tentativa: number; status: number | null; cabecalhos: Headers | null; duracaoMs: number; erro: unknown }
const codigoDoErro = (erro: unknown): string | null => erro instanceof ErroDominio ? erro.codigo : erro instanceof Error ? erro.name : null;

export class ClienteProvedor {
  readonly http: typeof fetch;
  readonly #registrador: Registrador | null;
  readonly #registro: RegistroChamadas | null;
  readonly #captura: CapturaRaciocinio | null;
  constructor(http: typeof fetch = fetch, registrador: Registrador | null = null, registro: RegistroChamadas | null = null,
    captura: CapturaRaciocinio | null = null) {
    this.http = http; this.#registrador = registrador; this.#registro = registro; this.#captura = captura;
  }

  #registrar(diagnostico: DiagnosticoChamada, bruto?: BrutoChamada): void {
    if (this.#registrador) {
      const metodo = diagnostico.codigo ? 'aviso' : 'info';
      this.#registrador[metodo]('chamada ao provedor de resumos', { ...diagnostico });
    }
    this.#registro?.registrar(diagnostico, bruto);
  }

  async #pedir(c: ConfigResumo, chave: string | null, caminho: string, corpo: unknown, sinal: AbortSignal,
    fase: (f: string) => void, opcoes: { cabecalhos?: Record<string, string>; aoFalhar?: (falha: FalhaTentativa) => void;
      aoDelta?: (delta: DeltaFluxo) => void; aoIniciarTentativa?: () => void } = {}
  ): Promise<{ json: any; formato: FormatoResposta | null; fluxo: boolean; cabecalhos: Headers; tentativa: number; duracaoMs: number }> {
    if (['openai', 'anthropic'].includes(c.provedor) && !chave) throw new ErroDominio('chave_ausente', 'Configure a chave deste provedor e endpoint em Configurações.', 412);
    const cabecalhos: Record<string, string> = { 'content-type': 'application/json', ...opcoes.cabecalhos };
    if (c.provedor === 'anthropic') {
      cabecalhos['x-api-key'] = chave!;
      cabecalhos['anthropic-version'] = '2023-06-01';
    } else if (chave) cabecalhos.authorization = `Bearer ${chave}`;
    const maximo = corpo === undefined ? 1 : 3;
    for (let tentativa = 1; tentativa <= maximo; tentativa++) {
      if (sinal.aborted) throw new ErroDominio('trabalho_cancelado', 'Geração cancelada.', 409);
      let retryAfter = 0, status: number | null = null, cabecalhosResposta: Headers | null = null, duracaoMs = 0;
      const inicio = Date.now();
      try {
        // Cada tentativa começa do zero na prévia: o que a anterior mostrou
        // não pode sobrar na seguinte.
        opcoes.aoIniciarTentativa?.();
        fase(`Consultando provedor — tentativa ${tentativa}/${maximo}`);
        const timeout = AbortSignal.timeout(c.timeoutSegundos * 1000);
        const resposta = await this.http(`${c.baseUrl}${caminho}`, {
          method: corpo === undefined ? 'GET' : 'POST', headers: cabecalhos,
          body: corpo === undefined ? undefined : JSON.stringify(corpo),
          signal: AbortSignal.any([sinal, timeout]), redirect: 'error',
        });
        status = resposta.status; cabecalhosResposta = resposta.headers;
        if (!resposta.ok) {
          const segundos = Number(resposta.headers.get('retry-after'));
          retryAfter = Number.isFinite(segundos) ? Math.min(30000, Math.max(0, segundos * 1000)) : 0;
          // Com a preferência ativa, o corpo do erro é lido só para reconhecer o
          // código do contrato (em qualquer status: o fallback recusado chega
          // embutido no erro do destino principal); em qualquer outro caso o
          // corpo é descartado.
          const codigo = c.raciocinio === 'desativar' ? await lerCodigoContrato(resposta) : null;
          if (codigo) throw new ErroDominio('raciocinio_nao_suportado', mensagemDoContrato(codigo), 409);
          await resposta.body?.cancel().catch(() => {});
          if (status === 401 || status === 403) throw new ErroDominio('auth_invalido', 'O provedor recusou a autenticação. Confira a chave e as permissões.', status);
          if (status === 429) throw new ErroDominio('rate_limit', 'O provedor limitou as solicitações. Aguarde antes de repetir.', 429);
          if (status >= 500) throw new ErroDominio('provedor_indisponivel', 'O provedor está indisponível. Tente novamente mais tarde.', 502);
          throw new ErroDominio('requisicao_provedor_invalida', c.raciocinio === 'desativar' ? RECUSA_400_COM_PREFERENCIA : RECUSA_400, 422);
        }
        const lido = await lerCorpo(resposta, opcoes.aoDelta);
        if (sinal.aborted) throw new ErroDominio('trabalho_cancelado', 'Geração cancelada.', 409);
        duracaoMs = Date.now() - inicio;
        return { ...lido, cabecalhos: resposta.headers, tentativa, duracaoMs };
      } catch (erro) {
        duracaoMs = Date.now() - inicio;
        const falha = sinal.aborted ? new ErroDominio('trabalho_cancelado', 'Geração cancelada.', 409)
          : erro instanceof ErroDominio ? erro
            : erro instanceof Error && ['TimeoutError', 'AbortError'].includes(erro.name)
              ? new ErroDominio('timeout_provedor', 'O provedor excedeu o tempo limite.', 504)
              : new ErroDominio('rede_provedor', 'Não foi possível conectar ao provedor. Confira endpoint e conexão.', 503);
        // O diagnóstico de cada tentativa leva o código de domínio, não o erro bruto.
        opcoes.aoFalhar?.({ tentativa, status, cabecalhos: cabecalhosResposta, duracaoMs, erro: falha });
        if (falha.codigo === 'trabalho_cancelado' || !REPETIVEIS.includes(falha.codigo) || tentativa === maximo) throw falha;
        opcoes.aoIniciarTentativa?.();
        fase(`Aguardando nova tentativa do provedor (${tentativa + 1}/${maximo})`);
        try { await esperar(Math.max(retryAfter, 250 * 2 ** (tentativa - 1)), undefined, { signal: sinal }); }
        catch { throw new ErroDominio('trabalho_cancelado', 'Geração cancelada.', 409); }
      }
    }
    throw new Error('Número de tentativas inválido.');
  }

  /**
   * Suporte a "Desativar raciocínio" para a configuração: leitura pura, sem
   * chamar o modelo. `suportado: false` traz a mensagem para o usuário.
   */
  async suporteRaciocinio(c: ConfigResumo, chave: string | null, sinal: AbortSignal = AbortSignal.timeout(15000)): Promise<SuporteRaciocinio> {
    return verificarSuporte(this.http, { provedor: c.provedor, modelo: c.modelo, baseUrl: c.baseUrl, raciocinio: c.raciocinio === 'desativar' ? 'desativar' : 'padrao' }, chave, sinal);
  }

  async testar(c: ConfigResumo, chave: string | null) {
    const caminho = c.provedor === 'ollama' ? '/api/tags' : '/models';
    const { json: resposta } = await this.#pedir(c, chave, caminho, undefined, AbortSignal.timeout(15000), () => {});
    const lista = c.provedor === 'ollama' ? resposta?.models : resposta?.data;
    const modelos: string[] = Array.isArray(lista) ? [...new Set<string>(lista.map(m => m?.id ?? m?.name).filter((m): m is string => typeof m === 'string' && m.length > 0 && m.length <= 200))].slice(0, 200) : [];
    const encontrado = modelos.includes(c.modelo);
    let mensagem = `Conexão aceita pelo endpoint. Nenhum resumo foi solicitado.${modelos.length ? ` Modelos: ${modelos.join(', ')}.${encontrado ? '' : ' O modelo informado não consta nessa lista; confira o identificador.'}` : ' O endpoint não informou modelos; confira o identificador antes de gerar.'}`;
    const raciocinio = c.raciocinio === 'desativar' ? await this.suporteRaciocinio(c, chave) : null;
    if (raciocinio) mensagem += ` Raciocínio: ${raciocinio.mensagem}`;
    return { disponivel: true, modelos, modeloListado: encontrado, mensagem, raciocinio };
  }

  async completar(c: ConfigResumo, chave: string | null, prompt: string, sinal: AbortSignal, fase: (f: string) => void,
    contexto: { chamada?: number; etapa?: string; aoDelta?: (delta: DeltaFluxo) => void; aoIniciarTentativa?: () => void; aoSemFluxo?: () => void } = {}
  ): Promise<{ texto: string; uso: UsoIA; diagnostico: DiagnosticoChamada }> {
    const preferencia: PreferenciaRaciocinio = c.raciocinio === 'desativar' ? 'desativar' : 'padrao';
    const desativar = preferencia === 'desativar';
    const diagnosticos: DiagnosticoChamada[] = [];
    // Dados do pedido para o registro: tamanho e limites, nunca o prompt.
    const pedido = { promptBytes: tokensConservadores(prompt), maxSaida: c.maxSaida, chamada: contexto.chamada ?? null, etapa: contexto.etapa ?? null };
    const registrar = (diagnostico: DiagnosticoChamada, bruto?: BrutoChamada) => { diagnosticos.push(diagnostico); this.#registrar(diagnostico, bruto); };
    try {
      // Antes de qualquer chamada: sem suporte verificável, erro recuperável.
      const suporte = await verificarSuporte(this.http, { provedor: c.provedor, modelo: c.modelo, baseUrl: c.baseUrl, raciocinio: preferencia }, chave, sinal);
      if (!suporte.suportado) throw new ErroDominio('raciocinio_nao_suportado', suporte.mensagem, 409);

      const messages = [{ role: 'user', content: prompt }];
      const corpo = c.provedor === 'ollama'
        ? { model: c.modelo, messages, stream: false, options: { num_ctx: c.contexto, num_predict: c.maxSaida } }
        : c.provedor === 'anthropic'
          ? { model: c.modelo, max_tokens: c.maxSaida, messages }
          // SPEC 2026-12-21 (streaming visual): fluxo nos formatos OpenAI e
          // compatível, sem nenhum parâmetro novo no corpo.
          : { model: c.modelo, messages, stream: true, [c.provedor === 'openai' ? 'max_completion_tokens' : 'max_tokens']: c.maxSaida };
      const caminho = c.provedor === 'ollama' ? '/api/chat' : c.provedor === 'anthropic' ? '/messages' : '/chat/completions';
      const base = { provedor: c.provedor, modelo: c.modelo, preferencia };
      const { json, formato, fluxo, cabecalhos, tentativa, duracaoMs } = await this.#pedir(c, chave, caminho, corpo, sinal, fase, {
        // A preferência vai só no cabeçalho; nenhum parâmetro é acrescentado ao corpo.
        cabecalhos: desativar ? { [CABECALHO_RACIOCINIO]: VALOR_DESATIVADO } : {},
        aoDelta: contexto.aoDelta,
        aoIniciarTentativa: contexto.aoIniciarTentativa,
        aoFalhar: f => registrar(montarDiagnostico({ ...base, preferenciaConfirmada: null, pedido, tentativa: f.tentativa, duracaoMs: f.duracaoMs,
          statusHttp: f.status, confirmacao: f.cabecalhos ? lerConfirmacao(f.cabecalhos) : null, analise: null, codigo: codigoDoErro(f.erro) }),
        { cabecalhos: f.cabecalhos, segredo: chave }),
      });

      // Respondeu sem fluxo: a prévia passa a dizer isso, sem inventar texto.
      if (!fluxo) contexto.aoSemFluxo?.();
      const confirmacao = lerConfirmacao(cabecalhos);
      const analise: AnaliseResposta = analisarResposta(c.provedor, json);
      const semTexto = analise.classe !== 'texto';
      const diagnostico = montarDiagnostico({ ...base, preferenciaConfirmada: desativar ? confirmacao.confirmado : null, pedido, formato: formato ?? descreverFormato(json),
        tentativa, duracaoMs, statusHttp: 200, confirmacao, analise, codigo: semTexto ? ERROS[analise.classe as Exclude<ClasseResposta, 'texto'>][0] : null });
      const bruto = { json, cabecalhos, segredo: chave };
      if (analise.classe === 'so_raciocinio' && this.#captura) {
        // Exceção opcional (SPEC 2026-12-21, captura): só o texto do raciocínio,
        // em arquivo separado. Não muda a classificação nem o erro devolvido.
        const texto = textoRaciocinio(json);
        if (texto !== null) this.#captura.salvar(texto, chave);
      }
      if (desativar && !confirmacao.confirmado) {
        // Preferência pedida e não confirmada: nada é salvo, e o pedido não se repete.
        diagnostico.codigo = 'raciocinio_nao_confirmado';
        registrar(diagnostico, bruto);
        throw new ErroDominio('raciocinio_nao_confirmado', 'O proxy não confirmou a aplicação de "Desativar raciocínio" (cabeçalho '
          + `${CABECALHO_RACIOCINIO} ausente na resposta) e nenhum resumo foi salvo. Verifique se o gancho do contrato está registrado no proxy LiteLLM.`, 502);
      }
      registrar(diagnostico, bruto);
      if (semTexto) {
        // HTTP 200 sem texto final não se repete: o provedor já respondeu.
        const [codigo, mensagem, status] = ERROS[analise.classe as Exclude<ClasseResposta, 'texto'>];
        throw new ErroDominio(codigo, analise.classe === 'so_raciocinio' && desativar ? SO_RACIOCINIO_COM_PREFERENCIA : mensagem, status);
      }
      const entrada = analise.uso.entrada ?? tokensConservadores(prompt);
      const saida = analise.uso.saida ?? tokensConservadores(analise.texto!);
      return { texto: analise.texto!, uso: { entrada, saida, chamadas: 1, aproximado: analise.uso.entrada === null || analise.uso.saida === null }, diagnostico };
    } catch (erro) {
      anexarDiagnostico(erro, diagnosticos);
      throw erro;
    }
  }
}

export function dividirTexto(texto: string, limite: number): string[] {
  if (limite < 128) throw new ErroDominio('contexto_excedido', 'O prompt deixa pouco contexto para a transcrição. Reduza o prompt ou aumente o contexto.', 422);
  const partes: string[] = [];
  let trecho: string[] = [], bytes = 0;
  for (const caractere of texto) {
    const n = Buffer.byteLength(caractere);
    if (bytes + n > limite) { partes.push(trecho.join('')); trecho = []; bytes = 0; }
    trecho.push(caractere); bytes += n;
  }
  if (trecho.length) partes.push(trecho.join(''));
  if (partes.length > 100) throw new ErroDominio('contexto_excedido', 'Este texto exigiria mais de 100 partes. Aumente o contexto antes de gerar.', 422);
  return partes;
}
