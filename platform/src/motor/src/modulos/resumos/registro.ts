/**
 * Registro em arquivo das chamadas ao provedor de resumos.
 *
 * Uma linha JSON por chamada em `<pasta de dados>/logs/resumos.jsonl`, com os
 * mesmos metadados técnicos do console. Serve para investigar respostas de
 * HTTP 200 sem texto final sem depender do terminal onde o motor roda.
 *
 * Privacidade: o arquivo nunca recebe transcrição, prompt, raciocínio, texto
 * da resposta, corpo de erro nem credenciais. O modo `verboso` (temporário,
 * SPEC 2026-12-21) acrescenta o formato completo da resposta, o `usage` e os
 * cabeçalhos — ainda só metadados técnicos.
 */
import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { cabecalhosTecnicos, descreverFormatoCompleto, usoTecnico, type DiagnosticoChamada } from './diagnostico.ts';

export type ModoRegistro = 'padrao' | 'verboso';

/** Material bruto da chamada, do qual só se extraem metadados técnicos. */
export interface BrutoChamada {
  json?: unknown;
  cabecalhos?: Headers | null;
  /** Chave configurada: qualquer cabeçalho que a contenha é redigido. */
  segredo?: string | null;
}

export interface RegistroChamadas {
  readonly arquivo: string;
  readonly modo: ModoRegistro;
  registrar(diagnostico: DiagnosticoChamada, bruto?: BrutoChamada): void;
}

export const pastaRegistroChamadas = (pastaDados: string): string => join(pastaDados, 'logs');
export const arquivoRegistroChamadas = (pastaDados: string): string => join(pastaRegistroChamadas(pastaDados), 'resumos.jsonl');

function detalhe(bruto: BrutoChamada): Record<string, unknown> {
  const saida: Record<string, unknown> = {};
  if (bruto.json !== undefined) {
    saida.formatoCompleto = descreverFormatoCompleto(bruto.json);
    saida.usoCompleto = usoTecnico((bruto.json as { usage?: unknown } | null)?.usage);
  }
  if (bruto.cabecalhos) saida.cabecalhos = cabecalhosTecnicos(bruto.cabecalhos, bruto.segredo ?? null);
  return saida;
}

export function criarRegistroChamadas(op: {
  pastaDados: string; modo: ModoRegistro; limiteBytes?: number; aoFalhar?: (motivo: string) => void;
}): RegistroChamadas {
  const arquivo = arquivoRegistroChamadas(op.pastaDados);
  const limite = op.limiteBytes ?? 5 * 1024 * 1024;
  let avisou = false;
  return {
    arquivo,
    modo: op.modo,
    registrar(diagnostico: DiagnosticoChamada, bruto: BrutoChamada = {}): void {
      try {
        mkdirSync(pastaRegistroChamadas(op.pastaDados), { recursive: true, mode: 0o700 });
        try { if (statSync(arquivo).size >= limite) renameSync(arquivo, `${arquivo}.1`); }
        catch { /* ainda não existe — ou não pode ser lido; a escrita abaixo decide */ }
        const linha: Record<string, unknown> = { momento: new Date().toISOString(), ...diagnostico };
        if (op.modo === 'verboso') linha.detalhe = detalhe(bruto);
        appendFileSync(arquivo, `${JSON.stringify(linha)}\n`, { mode: 0o600 });
      } catch (erro) {
        // Falha de arquivo nunca interrompe a geração; avisa uma única vez.
        if (avisou) return;
        avisou = true;
        op.aoFalhar?.(erro instanceof Error ? erro.message : String(erro));
      }
    },
  };
}
