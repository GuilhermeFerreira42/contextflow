/**
 * Captura opcional do texto de raciocínio (SPEC 2026-12-21, captura).
 *
 * Exceção explícita e opt-in à regra de privacidade do registro: com
 * `CONTEXTFLOW_SALVAR_RACIOCINIO=1`, cada resposta classificada como
 * `so_raciocinio` tem o texto de `message.reasoning_content` (ou, se ausente,
 * `message.reasoning`) gravado sem alterações em
 * `<pasta de dados>/logs/raciocinio-<data-hora>-<id curto>.txt`.
 *
 * Só esse texto é gravado — nunca prompt, transcrição enviada, cabeçalhos,
 * chaves ou corpo de erro. Se a chave configurada aparecer no texto, ela é
 * redigida. O `resumos.jsonl` continua sem conteúdo. O arquivo pode conter
 * trechos da transcrição e fica fora do Git.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pastaRegistroChamadas } from './registro.ts';

export const MARCA_REDIGIDO = '[redigido]';
/** Abaixo disso a "chave" não é segredo, e redigi-la destruiria o texto. */
export const TAMANHO_MINIMO_CHAVE = 4;

const objeto = (valor: unknown): valor is Record<string, unknown> => !!valor && typeof valor === 'object' && !Array.isArray(valor);

/**
 * Texto de raciocínio da primeira escolha de uma resposta OpenAI/compatível,
 * exatamente como veio. `null` quando não há texto nesses campos — inclusive
 * nas formas do Ollama (`message.thinking`) e da Anthropic (blocos), fora
 * do escopo desta captura.
 */
export function textoRaciocinio(resposta: unknown): string | null {
  if (!objeto(resposta)) return null;
  const escolha = Array.isArray(resposta.choices) ? resposta.choices[0] : undefined;
  const mensagem = objeto(escolha) ? escolha.message : undefined;
  if (!objeto(mensagem)) return null;
  for (const campo of ['reasoning_content', 'reasoning'] as const) {
    const valor = mensagem[campo];
    if (typeof valor === 'string' && valor.length > 0) return valor;
  }
  return null;
}

const dois = (n: number): string => String(n).padStart(2, '0');
/** `AAAAMMDD-HHMMSS` em UTC — sem dois-pontos, para ser nome de arquivo válido. */
export function carimbo(d: Date): string {
  return `${d.getUTCFullYear()}${dois(d.getUTCMonth() + 1)}${dois(d.getUTCDate())}-${dois(d.getUTCHours())}${dois(d.getUTCMinutes())}${dois(d.getUTCSeconds())}`;
}

export interface CapturaRaciocinio {
  /** Pasta onde os arquivos são gravados. */
  readonly pasta: string;
  /** Grava um arquivo por chamada; devolve o caminho, ou `null` se falhou. */
  salvar(texto: string, chave: string | null): string | null;
}

export function criarCapturaRaciocinio(op: { pastaDados: string; aoFalhar: (motivo: string) => void }): CapturaRaciocinio {
  const pasta = pastaRegistroChamadas(op.pastaDados);
  return {
    pasta,
    salvar(texto, chave) {
      try {
        const protegido = chave && chave.length >= TAMANHO_MINIMO_CHAVE ? texto.replaceAll(chave, MARCA_REDIGIDO) : texto;
        const arquivo = join(pasta, `raciocinio-${carimbo(new Date())}-${randomUUID().replace(/-/g, '').slice(0, 8)}.txt`);
        mkdirSync(pasta, { recursive: true, mode: 0o700 });
        writeFileSync(arquivo, protegido, { encoding: 'utf8', mode: 0o600 });
        return arquivo;
      } catch (erro) {
        // A falha de escrita não muda o erro devolvido ao usuário.
        op.aoFalhar(erro instanceof Error ? erro.message : String(erro));
        return null;
      }
    },
  };
}
