"""Gancho do proxy LiteLLM para o contrato "Raciocínio nos resumos" do ContextFlow.

Papel (exclusivamente no proxy): receber a preferência global que o ContextFlow
envia no cabeçalho HTTP `X-ContextFlow-Raciocinio` e aplicar ao destino
realmente selecionado os parâmetros que esse destino declara em
`model_info.contextflow_raciocinio.desativar.parametros`.

Regras do contrato (versão 1):

1. Sem o cabeçalho, o gancho não altera nada. "Padrão do provedor" no
   ContextFlow significa nenhum cabeçalho e nenhum parâmetro.
2. Com `desativado`, TODOS os destinos do grupo precisam declarar parâmetros.
   Se algum não declarar, o pedido é recusado antes de qualquer chamada
   (HTTP 409, código `contextflow_raciocinio_nao_suportado`): não há aplicação
   parcial nem troca de destino.
3. O destino selecionado recebe os parâmetros declarados exatamente como
   escritos. O gancho simula o mapeamento do próprio LiteLLM para aquele
   destino e recusa o pedido (HTTP 409,
   `contextflow_raciocinio_parametro_descartado`) quando o LiteLLM não
   aceitaria os parâmetros como estão: se os traduzisse, os descartasse em
   silêncio (`drop_params`) ou os recusasse. O gancho nunca contorna essa
   verificação enviando os parâmetros por `extra_body`.
4. Toda resposta bem-sucedida a um pedido com `desativado` recebe o cabeçalho
   `x-contextflow-raciocinio: desativado`. O ContextFlow só considera o
   raciocínio desativado quando vê esse cabeçalho.

Como registrar no `config.yaml` do proxy (trecho; não substitua o arquivo):

    litellm_settings:
      callbacks: contextflow_raciocinio.instancia

O módulo precisa estar no caminho de importação do processo do proxy (por
exemplo, na mesma pasta do `config.yaml`, iniciando o proxy a partir dela).

Validado contra LiteLLM 1.114.2 (proxy) com destino HTTP controlado.
Não registra prompts, respostas, raciocínio nem credenciais.
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import HTTPException
from litellm.integrations.custom_logger import CustomLogger

CABECALHO = "x-contextflow-raciocinio"
VALOR_DESATIVADO = "desativado"
CAMPO_MODEL_INFO = "contextflow_raciocinio"
VERSAO_CONTRATO = 1
TIPOS_CHAMADA = ("acompletion", "completion")

# Nomes que a declaração não pode usar: são do transporte do LiteLLM ou da
# própria chamada. Aceitá-los permitiria, por exemplo, redirecionar a chamada
# para outro `api_base` ou trocar a credencial.
NOMES_RESERVADOS = frozenset({
    "model", "messages", "custom_llm_provider", "api_base", "api_key",
    "stream", "timeout", "client", "metadata", "litellm_metadata",
    "litellm_call_id", "litellm_logging_obj", "proxy_server_request",
    "extra_body", "allowed_openai_params", "additional_drop_params",
    "drop_params", "max_retries", "caching", "user_api_key", "secret_fields",
})

log = logging.getLogger("contextflow.raciocinio")


def _recusa(status: int, codigo: str, mensagem: str) -> HTTPException:
    """Exceção que o proxy devolve ao cliente com o código do contrato."""
    return HTTPException(
        status_code=status,
        detail={"error": {"code": codigo, "message": mensagem, "type": "contextflow_contrato"}},
    )


def _cabecalho(dados: Any, nome: str, alternativa: Any = None) -> str | None:
    """Lê um cabeçalho da requisição original (minúsculas ou não)."""
    candidatos: list[Any] = []
    if isinstance(dados, dict):
        requisicao = dados.get("proxy_server_request")
        if isinstance(requisicao, dict):
            candidatos.append(requisicao.get("headers"))
        metadados = dados.get("metadata")
        if isinstance(metadados, dict):
            candidatos.append(metadados.get("headers"))
            solicitante = metadados.get("requester_metadata")
            if isinstance(solicitante, dict):
                candidatos.append(solicitante.get("headers"))
    candidatos.append(alternativa)
    alvo = nome.lower()
    for cabecalhos in candidatos:
        if not isinstance(cabecalhos, dict):
            continue
        for chave, valor in cabecalhos.items():
            if isinstance(chave, str) and chave.lower() == alvo and valor is not None:
                return str(valor)
    return None


def _pediu_desativar(dados: Any, alternativa: Any = None) -> bool:
    valor = _cabecalho(dados, CABECALHO, alternativa)
    return valor is not None and valor.strip().lower() == VALOR_DESATIVADO


def parametros_declarados(model_info: Any) -> dict[str, Any] | None:
    """Parâmetros declarados para desativar o raciocínio, ou None."""
    if not isinstance(model_info, dict):
        return None
    bloco = model_info.get(CAMPO_MODEL_INFO)
    if not isinstance(bloco, dict):
        return None
    if bloco.get("versao", VERSAO_CONTRATO) != VERSAO_CONTRATO:
        return None
    desativar = bloco.get("desativar")
    if not isinstance(desativar, dict):
        return None
    parametros = desativar.get("parametros")
    if not isinstance(parametros, dict) or not parametros:
        return None
    return parametros


def _declaracao_valida(parametros: Any) -> bool:
    if not isinstance(parametros, dict) or not parametros:
        return False
    for nome in parametros:
        if not isinstance(nome, str) or not nome or nome in NOMES_RESERVADOS:
            return False
    return True


def _destinos_do_grupo(modelo: Any) -> list[dict[str, Any]]:
    """Todos os destinos cadastrados no proxy para o nome do grupo."""
    if not isinstance(modelo, str) or not modelo:
        return []
    try:
        from litellm.proxy.proxy_server import llm_router
    except Exception:  # noqa: BLE001 - sem proxy carregado não há o que verificar
        return []
    if llm_router is None:
        return []
    try:
        lista = llm_router.get_model_list(model_name=modelo)
    except Exception:  # noqa: BLE001
        return []
    return [item for item in (lista or []) if isinstance(item, dict)]


def _nome_do_destino(destino: dict[str, Any]) -> str:
    params = destino.get("litellm_params")
    if isinstance(params, dict) and params.get("model"):
        return str(params["model"])
    info = destino.get("model_info")
    if isinstance(info, dict) and info.get("id"):
        return f"id {str(info['id'])[:12]}"
    return "destino sem nome"


def _provedor(kwargs: dict[str, Any]) -> str | None:
    provedor = kwargs.get("custom_llm_provider")
    if isinstance(provedor, str) and provedor:
        return provedor
    try:
        from litellm.litellm_core_utils.get_llm_provider_logic import get_llm_provider
        _, provedor, _, _ = get_llm_provider(model=kwargs.get("model"))
        return provedor
    except Exception:  # noqa: BLE001
        return None


def _mapeamento(argumentos: dict[str, Any], parametros: dict[str, Any]) -> dict[str, Any] | None:
    """Simula o mapeamento do LiteLLM; None quando ele recusa os parâmetros."""
    from litellm.exceptions import UnsupportedParamsError
    from litellm.utils import get_optional_params
    try:
        return get_optional_params(**argumentos, **parametros)
    except UnsupportedParamsError:
        return None
    except Exception as erro:  # noqa: BLE001 - não é possível verificar
        log.warning("contextflow_raciocinio: verificação falhou (%s)", type(erro).__name__)
        return None


def _contem(alvo: Any, parametros: dict[str, Any]) -> bool:
    return isinstance(alvo, dict) and all(
        chave in alvo and alvo[chave] == valor for chave, valor in parametros.items()
    )


def _aplicar(kwargs: dict[str, Any], parametros: dict[str, Any]) -> None:
    """Injeta os parâmetros declarados, ou recusa se não chegariam como escritos.

    A verificação usa a MESMA função de mapeamento que o LiteLLM usa na chamada
    real (`get_optional_params`), com o modelo e o provedor do destino e as
    opções de descarte que a chamada carrega. Só aceita quando o resultado
    contém os parâmetros declarados com os mesmos valores — no topo ou dentro
    do `extra_body` que o próprio LiteLLM montou (é assim que os provedores
    que passam pelo SDK OpenAI recebem parâmetros fora do padrão OpenAI).
    """
    provedor = _provedor(kwargs)
    if not provedor:
        raise _recusa(
            409,
            "contextflow_raciocinio_parametro_descartado",
            f"Não foi possível identificar o provedor do destino {kwargs.get('model')} "
            "para verificar o mapeamento dos parâmetros declarados.",
        )
    argumentos: dict[str, Any] = {"model": kwargs.get("model"), "custom_llm_provider": provedor}
    for nome in ("allowed_openai_params", "additional_drop_params", "drop_params"):
        if kwargs.get(nome) is not None:
            argumentos[nome] = kwargs[nome]

    mapeado = _mapeamento(argumentos, parametros)
    if mapeado is not None and (_contem(mapeado, parametros) or _contem(mapeado.get("extra_body"), parametros)):
        for chave, valor in parametros.items():
            kwargs[chave] = valor
        return

    raise _recusa(
        409,
        "contextflow_raciocinio_parametro_descartado",
        f"Os parâmetros declarados para desativar o raciocínio não chegariam ao destino "
        f"{kwargs.get('model')} como escritos (o LiteLLM os traduziria, descartaria ou recusaria). "
        "Revise model_info.contextflow_raciocinio.desativar.parametros desse destino.",
    )


class ContratoRaciocinio(CustomLogger):
    """Gancho registrado em `litellm_settings.callbacks`."""

    async def async_pre_call_hook(self, user_api_key_dict, cache, data, call_type):
        if call_type not in TIPOS_CHAMADA or not isinstance(data, dict):
            return data
        bruto = _cabecalho(data, CABECALHO)
        if bruto is None:
            return data
        if bruto.strip().lower() != VALOR_DESATIVADO:
            raise _recusa(
                400,
                "contextflow_raciocinio_valor_invalido",
                f"Valor de {CABECALHO} não reconhecido. Use \"{VALOR_DESATIVADO}\" ou omita o cabeçalho.",
            )

        modelo = data.get("model")
        destinos = _destinos_do_grupo(modelo)
        if not destinos:
            raise _recusa(
                409,
                "contextflow_raciocinio_nao_suportado",
                f"O grupo \"{modelo}\" não tem destinos cadastrados no proxy; "
                "não é possível verificar o contrato de raciocínio.",
            )
        sem_declaracao = [
            destino for destino in destinos
            if not _declaracao_valida(parametros_declarados(destino.get("model_info")))
        ]
        if sem_declaracao:
            nomes = ", ".join(sorted({_nome_do_destino(destino) for destino in sem_declaracao}))
            raise _recusa(
                409,
                "contextflow_raciocinio_nao_suportado",
                f"{len(sem_declaracao)} de {len(destinos)} destino(s) do grupo \"{modelo}\" não declaram "
                f"model_info.{CAMPO_MODEL_INFO}.desativar.parametros: {nomes}. "
                "O pedido foi recusado antes de qualquer chamada.",
            )
        return data

    async def async_pre_call_deployment_hook(self, kwargs, call_type):
        if call_type not in TIPOS_CHAMADA or not isinstance(kwargs, dict):
            return kwargs
        if not _pediu_desativar(kwargs):
            return kwargs
        parametros = parametros_declarados(kwargs.get("model_info"))
        if not _declaracao_valida(parametros):
            raise _recusa(
                409,
                "contextflow_raciocinio_nao_suportado",
                f"O destino selecionado ({kwargs.get('model')}) não declara "
                f"model_info.{CAMPO_MODEL_INFO}.desativar.parametros; o pedido foi recusado "
                "para não trocar de destino nem afirmar que o raciocínio foi desativado.",
            )
        _aplicar(kwargs, parametros)
        return kwargs

    async def async_post_call_response_headers_hook(self, data, user_api_key_dict, response, request_headers=None):
        if response is None:
            return None
        if _pediu_desativar(data, request_headers):
            return {CABECALHO: VALOR_DESATIVADO}
        return None


instancia = ContratoRaciocinio()
