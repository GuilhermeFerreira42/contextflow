#!/usr/bin/env python3
"""Valida, no proxy LiteLLM real, o contrato "Raciocínio nos resumos" do ContextFlow.

Este script é para o proprietário do ambiente: ele confere, no proxy de verdade,
o que os testes automatizados conferem em um provedor controlado. Faz duas
coisas e nenhuma outra:

1. LEITURA: consulta `/model/info` (ou `/v1/model/info`) e confere se TODOS os
   destinos do grupo informado declaram
   `model_info.contextflow_raciocinio.desativar.parametros`.
2. UMA CHAMADA DE GERAÇÃO mínima com o cabeçalho
   `X-ContextFlow-Raciocinio: desativado` (prompt fixo curto, saída pequena) e
   confere: HTTP 200, cabeçalho de confirmação `x-contextflow-raciocinio:
   desativado` na resposta e presença de texto final.

Com `--comparar`, faz uma segunda chamada SEM o cabeçalho, para mostrar a
diferença. Nada é repetido em caso de falha: o contrato não tem retentativa.

O script não imprime chave, prompt, raciocínio nem texto de resposta — só
metadados técnicos (status, cabeçalhos do contrato, presença e tamanho do texto
final e do raciocínio, `finish_reason` e uso). Não altera nenhuma configuração.
Redirecionamentos não são seguidos: a chave não sai do endereço informado.

Só usa a biblioteca padrão do Python 3.

Exemplos:

    export LITELLM_API_KEY=...        # opcional em proxy sem autenticação
    python validar_contrato.py --base-url http://127.0.0.1:4000 --model meu-pool
    python validar_contrato.py --base-url http://127.0.0.1:4000 --model meu-pool --comparar

Saída: 0 = contrato confirmado de ponta a ponta; 1 = contrato não atendido;
2 = erro de uso ou de conexão.
"""

import argparse
import json
import os
import re
import ssl
import sys
import time
import urllib.error
import urllib.request

CABECALHO = "X-ContextFlow-Raciocinio"
VALOR_DESATIVADO = "desativado"
CAMPO_MODEL_INFO = "contextflow_raciocinio"
VERSAO_CONTRATO = 1
PROMPT = "Responda apenas com a palavra OK."
LIMITE_LEITURA = 2_000_000

# Os mesmos nomes que o gancho e o motor recusam em uma declaração.
NOMES_RESERVADOS = frozenset({
    "model", "messages", "custom_llm_provider", "api_base", "api_key",
    "stream", "timeout", "client", "metadata", "litellm_metadata",
    "litellm_call_id", "litellm_logging_obj", "proxy_server_request",
    "extra_body", "allowed_openai_params", "additional_drop_params",
    "drop_params", "max_retries", "caching", "user_api_key", "secret_fields",
})

CODIGO_EXATO = re.compile(r"^contextflow_raciocinio_[a-z_]+$")
CODIGO_NO_TEXTO = re.compile(r"contextflow_raciocinio_[a-z_]+")


class ErroConexao(Exception):
    """Não foi possível falar com o proxy (rede, DNS, tempo limite, TLS)."""


class SemRedirecionamento(urllib.request.HTTPRedirectHandler):
    """Não segue redirecionamentos: a chave não pode ir para outro endereço."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def limpar(texto, limite=300):
    """Texto de uma linha, sem caracteres de controle e limitado."""
    return re.sub(r"[\u0000-\u001f\u007f]", " ", str(texto)).strip()[:limite]


def objeto(valor):
    return isinstance(valor, dict)


def parametros_declarados(model_info):
    """Parâmetros declarados pelo destino, ou None."""
    if not objeto(model_info):
        return None
    bloco = model_info.get(CAMPO_MODEL_INFO)
    if not objeto(bloco) or bloco.get("versao", VERSAO_CONTRATO) != VERSAO_CONTRATO:
        return None
    desativar = bloco.get("desativar")
    if not objeto(desativar):
        return None
    parametros = desativar.get("parametros")
    if not objeto(parametros) or not parametros:
        return None
    return parametros


def declaracao_valida(parametros):
    return (
        objeto(parametros)
        and bool(parametros)
        and all(isinstance(nome, str) and nome and nome not in NOMES_RESERVADOS for nome in parametros)
    )


def codigo_contrato(json_erro):
    """Código do contrato em uma resposta de erro do proxy, ou None."""
    if not objeto(json_erro):
        return None
    erro = json_erro.get("error") if objeto(json_erro.get("error")) else None
    interno = erro.get("provider_specific_fields", {}).get("error") if erro and objeto(erro.get("provider_specific_fields")) else None
    detalhe = json_erro.get("detail", {}).get("error") if objeto(json_erro.get("detail")) else None
    for candidato in (
        interno.get("code") if objeto(interno) else None,
        erro.get("code") if erro else None,
        detalhe.get("code") if objeto(detalhe) else None,
        json_erro.get("code"),
    ):
        if isinstance(candidato, str) and CODIGO_EXATO.match(candidato):
            return candidato
    textos = [
        erro.get("message") if erro else None,
        erro.get("msg") if erro else None,
        detalhe.get("message") if objeto(detalhe) else None,
        json_erro.get("message"),
        json_erro.get("detail") if isinstance(json_erro.get("detail"), str) else None,
    ]
    for texto in textos:
        if isinstance(texto, str):
            achado = CODIGO_NO_TEXTO.search(texto)
            if achado:
                return achado.group(0)
    return None


class Cliente:
    def __init__(self, base_url, chave, timeout, inseguro):
        self.base = base_url.rstrip("/")
        self.chave = chave
        self.timeout = timeout
        contexto = ssl._create_unverified_context() if inseguro else None
        self.abridor = urllib.request.build_opener(SemRedirecionamento(), urllib.request.HTTPSHandler(context=contexto))

    def pedir(self, metodo, caminho, corpo=None, preferencia=False):
        """Devolve (status, cabecalhos, json_ou_None, texto_bruto, duracao_ms)."""
        cabecalhos = {"accept": "application/json"}
        dados = None
        if corpo is not None:
            cabecalhos["content-type"] = "application/json"
            dados = json.dumps(corpo).encode("utf-8")
        if self.chave:
            cabecalhos["authorization"] = "Bearer " + self.chave
        if preferencia:
            cabecalhos[CABECALHO] = VALOR_DESATIVADO
        requisicao = urllib.request.Request(self.base + caminho, data=dados, headers=cabecalhos, method=metodo)
        inicio = time.monotonic()
        try:
            with self.abridor.open(requisicao, timeout=self.timeout) as resposta:
                bruto = resposta.read(LIMITE_LEITURA)
                status, cabecalhos_resposta = resposta.status, dict(resposta.headers.items())
        except urllib.error.HTTPError as erro:
            bruto = erro.read(LIMITE_LEITURA)
            status, cabecalhos_resposta = erro.code, dict(erro.headers.items()) if erro.headers else {}
        duracao_ms = int((time.monotonic() - inicio) * 1000)
        try:
            json_ = json.loads(bruto.decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            json_ = None
        return status, {k.lower(): v for k, v in cabecalhos_resposta.items()}, json_, bruto, duracao_ms


def ler_destinos(cliente, modelo):
    """Lista de destinos do grupo em /model/info, ou (None, motivo)."""
    for caminho in ("/model/info", "/v1/model/info"):
        try:
            status, _, json_, bruto, _ = cliente.pedir("GET", caminho)
        except (urllib.error.URLError, OSError) as erro:
            raise ErroConexao("não foi possível conectar ao proxy em {} ({})".format(caminho, limpar(erro, 160)))
        if status == 404:
            continue
        if status in (401, 403):
            return None, "a chave não permite ler {} (HTTP {})".format(caminho, status)
        if status != 200:
            return None, "{} respondeu HTTP {}".format(caminho, status)
        if not objeto(json_) or not isinstance(json_.get("data"), list):
            return None, "{} não devolveu a lista de destinos em JSON".format(caminho)
        do_grupo = [item for item in json_["data"] if objeto(item) and item.get("model_name") == modelo]
        if not do_grupo:
            return [], "o modelo \"{}\" não aparece em {} (grupos: {})".format(
                modelo, caminho, ", ".join(sorted({limpar(item.get("model_name"), 80) for item in json_["data"] if objeto(item)})) or "nenhum")
        return do_grupo, caminho
    return None, "o endpoint não oferece /model/info nem /v1/model/info"


def texto_final(json_):
    """(presente, tamanho, finish_reason, raciocínio presente, tamanho do raciocínio)."""
    if not objeto(json_):
        return False, 0, None, False, 0
    escolhas = json_.get("choices")
    escolha = escolhas[0] if isinstance(escolhas, list) and escolhas and objeto(escolhas[0]) else {}
    mensagem = escolha.get("message") if objeto(escolha.get("message")) else {}
    conteudo = mensagem.get("content")
    if isinstance(conteudo, list):
        conteudo = "".join(bloco.get("text", "") for bloco in conteudo if objeto(bloco) and bloco.get("type") == "text")
    texto = conteudo if isinstance(conteudo, str) else ""
    raciocinio = mensagem.get("reasoning_content")
    if not isinstance(raciocinio, str):
        raciocinio = ""
    return bool(texto.strip()), len(texto), escolha.get("finish_reason"), bool(raciocinio.strip()), len(raciocinio)


def gerar(cliente, modelo, max_tokens, preferencia):
    """Uma chamada de geração. Devolve um dicionário de metadados técnicos."""
    corpo = {"model": modelo, "messages": [{"role": "user", "content": PROMPT}], "max_tokens": max_tokens, "stream": False}
    try:
        status, cabecalhos, json_, bruto, duracao_ms = cliente.pedir("POST", "/chat/completions", corpo, preferencia)
    except (urllib.error.URLError, OSError) as erro:
        raise ErroConexao("não foi possível conectar ao proxy em /chat/completions ({})".format(limpar(erro, 160)))
    presente, tamanho, finish, tem_raciocinio, tamanho_raciocinio = texto_final(json_)
    uso = json_.get("usage") if objeto(json_) and objeto(json_.get("usage")) else {}
    motivo = None
    if status != 200:
        if objeto(json_):
            erro = json_.get("error") if objeto(json_.get("error")) else json_.get("detail")
            motivo = limpar(erro.get("message") if objeto(erro) else erro, 300) or None
        if motivo is None:
            motivo = limpar(bruto.decode("utf-8", "replace"), 300) or None
    return {
        "status": status, "duracao_ms": duracao_ms,
        "confirmado": cabecalhos.get("x-contextflow-raciocinio", "").strip().lower() == VALOR_DESATIVADO,
        "versao_proxy": limpar(cabecalhos.get("x-litellm-version", ""), 40) or None,
        "destino": limpar(cabecalhos.get("x-litellm-model-name", "") or cabecalhos.get("x-litellm-model-id", ""), 120) or None,
        "retentativas": cabecalhos.get("x-litellm-attempted-retries"),
        "fallbacks": cabecalhos.get("x-litellm-attempted-fallbacks"),
        "texto_presente": presente, "tamanho_texto": tamanho, "finish_reason": limpar(finish, 40) or None,
        "raciocinio_presente": tem_raciocinio, "tamanho_raciocinio": tamanho_raciocinio,
        "tokens": (uso.get("prompt_tokens"), uso.get("completion_tokens")),
        "codigo_contrato": codigo_contrato(json_) if status != 200 else None,
        "motivo": motivo,
    }


def mostrar(titulo, resultado):
    print("\n{}".format(titulo))
    print("  status HTTP: {}".format(resultado["status"]))
    print("  confirmação (x-contextflow-raciocinio: desativado): {}".format("sim" if resultado["confirmado"] else "não"))
    print("  texto final: {} ({} caractere(s))".format("presente" if resultado["texto_presente"] else "AUSENTE", resultado["tamanho_texto"]))
    print("  raciocínio na resposta: {} ({} caractere(s))".format("presente" if resultado["raciocinio_presente"] else "ausente", resultado["tamanho_raciocinio"]))
    print("  finish_reason: {} · duração: {} ms".format(resultado["finish_reason"] or "—", resultado["duracao_ms"]))
    entrada, saida = resultado["tokens"]
    print("  uso informado: entrada {} · saída {}".format(entrada if entrada is not None else "—", saida if saida is not None else "—"))
    print("  versão do proxy: {} · destino: {}".format(resultado["versao_proxy"] or "não informada", resultado["destino"] or "não informado"))
    print("  retentativas: {} · fallbacks: {}".format(resultado["retentativas"] or "—", resultado["fallbacks"] or "—"))
    if resultado["codigo_contrato"]:
        print("  código do contrato: {}".format(resultado["codigo_contrato"]))
    if resultado["motivo"]:
        print("  motivo informado pelo proxy: {}".format(resultado["motivo"]))


def principal():
    parser = argparse.ArgumentParser(description="Valida o contrato de raciocínio do ContextFlow em um proxy LiteLLM real.")
    parser.add_argument("--base-url", required=True, help="endereço do proxy, como no ContextFlow (ex.: http://127.0.0.1:4000)")
    parser.add_argument("--model", required=True, help="nome do grupo cadastrado no proxy (ex.: meu-pool)")
    parser.add_argument("--api-key-env", default="LITELLM_API_KEY", help="variável de ambiente com a chave (padrão: LITELLM_API_KEY)")
    parser.add_argument("--max-tokens", type=int, default=256, help="saída máxima da chamada de validação (padrão: 256)")
    parser.add_argument("--timeout", type=float, default=180, help="tempo limite por requisição, em segundos (padrão: 180)")
    parser.add_argument("--comparar", action="store_true", help="faz também uma chamada SEM o cabeçalho, para comparar")
    parser.add_argument("--insecure", action="store_true", help="não verifica o certificado TLS (use só em proxy local com certificado próprio)")
    args = parser.parse_args()

    if not re.match(r"^https?://", args.base_url):
        print("Erro: --base-url precisa começar com http:// ou https://.", file=sys.stderr)
        return 2
    if not args.model or len(args.model) > 160 or re.search(r"[\r\n]", args.model):
        print("Erro: --model inválido.", file=sys.stderr)
        return 2
    if args.max_tokens < 16 or args.max_tokens > 8192:
        print("Erro: --max-tokens deve estar entre 16 e 8192.", file=sys.stderr)
        return 2

    chave = os.environ.get(args.api_key_env, "").strip()
    cliente = Cliente(args.base_url, chave, args.timeout, args.insecure)
    print("Proxy: {} · grupo: {} · chave: {}".format(args.base_url.rstrip("/"), args.model, "informada" if chave else "não informada"))

    # 1. Leitura: todos os destinos do grupo declaram o contrato?
    try:
        destinos, detalhe = ler_destinos(cliente, args.model)
    except ErroConexao as erro:
        print("\n[ERRO] {}.".format(erro))
        print("RESULTADO: contrato não verificado.")
        return 2
    if destinos is None:
        print("\n[FALHA] Leitura de /model/info: {}.".format(detalhe))
        print("RESULTADO: contrato não verificado.")
        return 1
    if not destinos:
        print("\n[FALHA] {}".format(detalhe))
        print("RESULTADO: contrato não atendido.")
        return 1
    print("\n1. Declaração dos destinos (leitura de {}):".format(detalhe))
    faltam = 0
    for destino in destinos:
        params = destino.get("litellm_params") if objeto(destino.get("litellm_params")) else {}
        info = destino.get("model_info") if objeto(destino.get("model_info")) else {}
        nome = limpar(params.get("model") or info.get("id"), 120) or "destino sem nome"
        declarados = parametros_declarados(destino.get("model_info"))
        if declaracao_valida(declarados):
            print("  [OK] {} declara {}".format(nome, limpar(json.dumps(declarados, ensure_ascii=False), 160)))
        else:
            faltam += 1
            motivo = "usa nome reservado" if declarados else "não declara model_info.{}.desativar.parametros".format(CAMPO_MODEL_INFO)
            print("  [FALHA] {} {}".format(nome, motivo))
    if faltam:
        print("\n[FALHA] {} de {} destino(s) do grupo não declaram o contrato. O ContextFlow recusa a geração antes de qualquer chamada.".format(faltam, len(destinos)))
        print("RESULTADO: contrato não atendido.")
        return 1

    # 2. Uma chamada de geração com o cabeçalho.
    try:
        com = gerar(cliente, args.model, args.max_tokens, True)
    except ErroConexao as erro:
        print("\n[ERRO] {}.".format(erro))
        print("RESULTADO: contrato não verificado.")
        return 2
    mostrar("2. Geração COM o cabeçalho {}: {}".format(CABECALHO, VALOR_DESATIVADO), com)
    if com["status"] != 200:
        print("\n[FALHA] O proxy recusou o pedido (HTTP {}).".format(com["status"]))
        print("RESULTADO: contrato não atendido.")
        return 1
    if not com["confirmado"]:
        print("\n[FALHA] A resposta não trouxe o cabeçalho de confirmação. O ContextFlow trata isso como "
              "raciocínio não confirmado e não salva o resumo.")
        print("RESULTADO: contrato não atendido.")
        return 1
    if not com["texto_presente"]:
        print("\n[FALHA] A resposta veio sem texto final. Confira se os parâmetros declarados são os que "
              "desligam o raciocínio desse modelo.")
        print("RESULTADO: contrato não atendido.")
        return 1

    if args.comparar:
        try:
            sem = gerar(cliente, args.model, args.max_tokens, False)
        except ErroConexao as erro:
            print("\n[AVISO] Comparação não realizada: {}.".format(erro))
            sem = None
        if sem is not None:
            mostrar("3. Geração SEM o cabeçalho (comparação; o gancho não altera nada)", sem)
        if sem is not None and sem["status"] == 200 and sem["confirmado"]:
            print("\n[AVISO] A resposta sem o cabeçalho também trouxe confirmação; isso não deveria acontecer.")

    print("\n[OK] {} destino(s) declaram o contrato; o proxy confirmou a preferência e devolveu texto final.".format(len(destinos)))
    print("RESULTADO: contrato confirmado.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(principal())
    except KeyboardInterrupt:
        print("\nInterrompido.", file=sys.stderr)
        sys.exit(2)
