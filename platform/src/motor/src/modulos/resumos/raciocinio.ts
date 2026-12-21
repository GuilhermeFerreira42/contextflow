/**
 * Contrato "Raciocínio nos resumos" — regras do lado do ContextFlow.
 *
 * Este módulo guarda só o que o ContextFlow precisa saber do contrato: o
 * cabeçalho que expressa a preferência, o que é uma declaração válida de
 * destino, como verificar o suporte antes de qualquer chamada e como confirmar
 * que o proxy aplicou a preferência. A tradução por destino (qual parâmetro
 * desliga o raciocínio de cada modelo) é configuração externa do proxy
 * LiteLLM — `platform/exemplos/litellm` — e nunca um catálogo aqui.
 */
import { ErroDominio } from '../../nucleo/erros.ts';

export type PreferenciaRaciocinio = 'padrao' | 'desativar';
export const CABECALHO_RACIOCINIO = 'x-contextflow-raciocinio';
export const VALOR_DESATIVADO = 'desativado';
export const CAMPO_MODEL_INFO = 'contextflow_raciocinio';
export const VERSAO_CONTRATO = 1;

/** Nomes que uma declaração de destino não pode usar (transporte do LiteLLM). */
const NOMES_RESERVADOS = new Set([
  'model', 'messages', 'custom_llm_provider', 'api_base', 'api_key', 'stream', 'timeout',
  'client', 'metadata', 'litellm_metadata', 'litellm_call_id', 'litellm_logging_obj',
  'proxy_server_request', 'extra_body', 'allowed_openai_params', 'additional_drop_params',
  'drop_params', 'max_retries', 'caching', 'user_api_key', 'secret_fields',
]);
const TTL_POSITIVO_MS = 60_000;
const TIMEOUT_VERIFICACAO_MS = 15_000;
const ORIENTACAO = 'Configure o proxy LiteLLM conforme platform/exemplos/litellm ou volte para "Padrão do provedor".';

export const preferenciaValida = (valor: unknown): valor is PreferenciaRaciocinio => valor === 'padrao' || valor === 'desativar';
const objeto = (valor: unknown): valor is Record<string, unknown> => !!valor && typeof valor === 'object' && !Array.isArray(valor);

/** Parâmetros que um destino declara para desativar o raciocínio, ou `null`. */
export function parametrosDeclarados(modelInfo: unknown): Record<string, unknown> | null {
  if (!objeto(modelInfo)) return null;
  const bloco = modelInfo[CAMPO_MODEL_INFO];
  if (!objeto(bloco) || (bloco.versao !== undefined && bloco.versao !== VERSAO_CONTRATO)) return null;
  const desativar = bloco.desativar;
  if (!objeto(desativar)) return null;
  const parametros = desativar.parametros;
  if (!objeto(parametros) || !Object.keys(parametros).length) return null;
  return parametros;
}

export const declaracaoValida = (parametros: Record<string, unknown> | null): parametros is Record<string, unknown> =>
  parametros !== null && Object.keys(parametros).every(nome => typeof nome === 'string' && nome.length > 0 && !NOMES_RESERVADOS.has(nome));

export interface SuporteRaciocinio { suportado: boolean; mensagem: string; destinos: number }
const semSuporte = (mensagem: string): SuporteRaciocinio => ({ suportado: false, mensagem: `${mensagem} ${ORIENTACAO}`, destinos: 0 });

/** Nomes técnicos dos destinos sem declaração, para a mensagem (no máximo 5). */
function nomesDosDestinos(destinos: unknown[]): string {
  const nomes = new Set<string>();
  for (const destino of destinos) {
    const modelo = objeto(destino) && objeto(destino.litellm_params) ? destino.litellm_params.model : undefined;
    if (typeof modelo === 'string' && modelo && modelo.length <= 160) nomes.add(modelo);
    if (nomes.size >= 5) break;
  }
  return [...nomes].join(', ');
}

/** Regra pura: todos os destinos do modelo configurado declaram o contrato? */
export function analisarDeclaracoes(json: unknown, modelo: string): SuporteRaciocinio {
  const lista = objeto(json) ? json.data : undefined;
  if (!Array.isArray(lista)) return semSuporte('O proxy não devolveu a lista de destinos em /model/info.');
  const doModelo = lista.filter(item => objeto(item) && item.model_name === modelo);
  if (!doModelo.length) return semSuporte(`O modelo "${modelo}" não aparece em /model/info do proxy; não há destino para verificar.`);
  const semDeclaracao = doModelo.filter(item => !declaracaoValida(parametrosDeclarados((item as Record<string, unknown>).model_info)));
  if (semDeclaracao.length) {
    const nomes = nomesDosDestinos(semDeclaracao);
    return semSuporte(`${semDeclaracao.length} de ${doModelo.length} destino(s) do grupo "${modelo}" não declaram `
      + `model_info.${CAMPO_MODEL_INFO}.desativar.parametros${nomes ? `: ${nomes}` : ''}.`);
  }
  return { suportado: true, mensagem: `Contrato de raciocínio declarado por ${doModelo.length} destino(s) do grupo "${modelo}".`, destinos: doModelo.length };
}

const CODIGO_EXATO = /^contextflow_raciocinio_[a-z_]+$/;
const CODIGO_NO_TEXTO = /contextflow_raciocinio_[a-z_]+/;

/**
 * Código do contrato devolvido pelo proxy em uma resposta de erro, ou `null`.
 *
 * Além dos campos `code`, o texto da mensagem é vasculhado: quando o destino
 * principal falha e o de fallback é recusado pelo contrato, o LiteLLM devolve o
 * erro do principal (5xx) com a recusa do fallback embutida na mensagem
 * (verificado no laboratório, 21/12/2026). Só o vocabulário do contrato é
 * extraído; o resto do corpo é descartado.
 */
export function codigoContrato(json: unknown): string | null {
  if (!objeto(json)) return null;
  const erro = objeto(json.error) ? json.error : null;
  const interno = erro && objeto(erro.provider_specific_fields) && objeto(erro.provider_specific_fields.error) ? erro.provider_specific_fields.error : null;
  const detalhe = objeto(json.detail) && objeto(json.detail.error) ? json.detail.error : null;
  for (const candidato of [interno?.code, erro?.code, detalhe?.code, json.code]) {
    if (typeof candidato === 'string' && CODIGO_EXATO.test(candidato)) return candidato;
  }
  for (const texto of [erro?.message, erro?.msg, detalhe?.message, json.message, typeof json.detail === 'string' ? json.detail : null]) {
    if (typeof texto !== 'string') continue;
    const achado = CODIGO_NO_TEXTO.exec(texto);
    if (achado) return achado[0];
  }
  return null;
}

const MENSAGENS_DO_CONTRATO: Record<string, string> = {
  contextflow_raciocinio_nao_suportado: 'O proxy recusou o pedido: algum destino do grupo não declara o contrato de raciocínio.',
  contextflow_raciocinio_parametro_descartado: 'O proxy recusou o pedido: o parâmetro declarado para desativar o raciocínio não chegaria ao destino como escrito.',
  contextflow_raciocinio_valor_invalido: 'O proxy não reconheceu o cabeçalho de preferência de raciocínio.',
};
export function mensagemDoContrato(codigo: string): string {
  return `${MENSAGENS_DO_CONTRATO[codigo] ?? 'O proxy recusou o pedido por causa do contrato de raciocínio.'} ${ORIENTACAO}`;
}

export interface ConfirmacaoRaciocinio {
  confirmado: boolean;
  versaoProxy: string | null;
  correlacaoId: string | null;
  destino: { id: string | null; nome: string | null; grupo: string | null };
  retentativas: number | null;
  fallbacks: number | null;
}
const textoCurto = (cabecalhos: Headers, nome: string): string | null => {
  const valor = cabecalhos.get(nome);
  if (!valor) return null;
  const limpo = valor.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 200);
  return limpo || null;
};
const inteiro = (cabecalhos: Headers, nome: string): number | null => {
  const valor = cabecalhos.get(nome);
  const numero = valor === null ? Number.NaN : Number(valor);
  return Number.isInteger(numero) && numero >= 0 ? numero : null;
};

/** Metadados técnicos dos cabeçalhos de resposta do proxy (nenhum conteúdo). */
export function lerConfirmacao(cabecalhos: Headers): ConfirmacaoRaciocinio {
  return {
    confirmado: cabecalhos.get(CABECALHO_RACIOCINIO)?.trim().toLowerCase() === VALOR_DESATIVADO,
    versaoProxy: textoCurto(cabecalhos, 'x-litellm-version'),
    correlacaoId: textoCurto(cabecalhos, 'x-litellm-call-id') ?? textoCurto(cabecalhos, 'x-request-id'),
    destino: { id: textoCurto(cabecalhos, 'x-litellm-model-id'), nome: textoCurto(cabecalhos, 'x-litellm-model-name'), grupo: textoCurto(cabecalhos, 'x-litellm-model-group') },
    retentativas: inteiro(cabecalhos, 'x-litellm-attempted-retries'),
    fallbacks: inteiro(cabecalhos, 'x-litellm-attempted-fallbacks'),
  };
}

const cachePositivo = new Map<string, { expira: number; suporte: SuporteRaciocinio }>();
/** Descarta a verificação positiva (ao salvar a configuração ou em teste). */
export function limparCacheSuporteRaciocinio(): void { cachePositivo.clear(); }

interface AlvoVerificacao { provedor: string; modelo: string; baseUrl: string; raciocinio: PreferenciaRaciocinio }

/**
 * Verifica, só com leitura, se "Desativar raciocínio" tem suporte verificável.
 * Nunca chama o modelo: sem declaração para todos os destinos do grupo, ou sem
 * conseguir ler `/model/info`, o suporte é falso e o pedido é recusado antes.
 */
export async function verificarSuporte(http: typeof fetch, alvo: AlvoVerificacao, chave: string | null, sinal: AbortSignal): Promise<SuporteRaciocinio> {
  if (alvo.raciocinio !== 'desativar') return { suportado: true, mensagem: 'Padrão do provedor: nenhum parâmetro de raciocínio é enviado.', destinos: 0 };
  if (alvo.provedor !== 'compativel') {
    return semSuporte(`"Desativar raciocínio" só tem suporte verificável em um proxy LiteLLM (provedor OpenAI compatível); o provedor configurado é "${alvo.provedor}".`);
  }
  const chaveCache = `${alvo.baseUrl}|${alvo.modelo}`;
  const guardado = cachePositivo.get(chaveCache);
  if (guardado && guardado.expira > Date.now()) return guardado.suporte;
  cachePositivo.delete(chaveCache);

  const cabecalhos: Record<string, string> = { accept: 'application/json' };
  if (chave) cabecalhos.authorization = `Bearer ${chave}`;
  for (const caminho of ['/model/info', '/v1/model/info']) {
    let resposta: Response;
    try {
      resposta = await http(`${alvo.baseUrl}${caminho}`, {
        method: 'GET', headers: cabecalhos, redirect: 'error',
        signal: AbortSignal.any([sinal, AbortSignal.timeout(TIMEOUT_VERIFICACAO_MS)]),
      });
    } catch (erro) {
      if (sinal.aborted) throw new ErroDominio('trabalho_cancelado', 'Geração cancelada.', 409);
      return semSuporte('Não foi possível verificar o contrato de raciocínio no proxy (falha de conexão ou tempo limite).');
    }
    if (resposta.status === 404) { await resposta.body?.cancel(); continue; }
    if (!resposta.ok) {
      await resposta.body?.cancel();
      return semSuporte(resposta.status === 401 || resposta.status === 403
        ? 'A chave configurada não permite ler /model/info no proxy; sem isso o suporte a "Desativar raciocínio" não pode ser verificado.'
        : `Não foi possível verificar o contrato de raciocínio no proxy (HTTP ${resposta.status}).`);
    }
    let json: unknown;
    try { json = await resposta.json(); }
    catch { return semSuporte('O proxy não devolveu JSON válido em /model/info.'); }
    const suporte = analisarDeclaracoes(json, alvo.modelo);
    if (suporte.suportado) cachePositivo.set(chaveCache, { expira: Date.now() + TTL_POSITIVO_MS, suporte });
    return suporte;
  }
  return semSuporte('O endpoint não oferece /model/info; não é possível verificar o contrato de raciocínio (ele é implementado pelo proxy LiteLLM).');
}
