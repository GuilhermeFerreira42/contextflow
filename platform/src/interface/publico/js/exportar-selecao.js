/**
 * Montagem do conteúdo da seleção para copiar e exportar (SPEC 2026-12-22).
 *
 * Sem DOM e sem rede: recebe os itens que o motor devolveu
 * (`POST /api/biblioteca/conteudo`) e devolve texto, nomes de arquivo e a
 * mensagem de resultado. Quem copia, baixa e mostra é a Biblioteca.
 *
 * Regras:
 *  - cada bloco começa com o título do vídeo e tem uma linha em branco antes
 *    do conteúdo; blocos são separados por uma linha em branco;
 *  - resumo em TXT e na cópia: texto puro (o mesmo do "Copiar" da linha);
 *    em MD: o Markdown original, com `# Título`;
 *  - transcrição: segmentos na ordem, um por linha, com o tempo inicial
 *    legível — `[12:34] texto` em TXT e na cópia, `**[12:34]** texto` em MD;
 *  - nenhum metadado além do título.
 */
import { textoPuroDeMarkdown } from './texto-puro.js';

export const TIPOS_CONTEUDO = Object.freeze(['resumo', 'transcricao']);
export const FORMATOS = Object.freeze(['txt', 'md']);

/** Parte do título que cabe no nome do arquivo, em caracteres. */
export const LIMITE_TITULO = 100;

const SUFIXO = { resumo: 'resumo', transcricao: 'transcricao' };
const O_QUE = { resumo: 'resumo', transcricao: 'transcrição' };
const MOTIVOS = {
  sem_resumo: { um: 'sem resumo', muitos: 'sem resumo' },
  sem_transcricao: { um: 'sem transcrição', muitos: 'sem transcrição' },
  nao_encontrado: { um: 'não encontrado', muitos: 'não encontrados' },
};

/** `1 vídeo` / `N vídeos`. */
const videos = n => (n === 1 ? '1 vídeo' : `${n} vídeos`);

/** Título em uma linha só. */
const tituloDeBloco = titulo => String(titulo ?? '').replace(/\s+/g, ' ').trim();

/**
 * Tempo inicial legível: `[12:34]` até 59:59 e `[1:12:34]` a partir de uma
 * hora. Segundos arredondados para baixo; valor inválido vira `[00:00]`.
 */
export function tempoLegivel(ms) {
  const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  const horas = Math.floor(total / 3600);
  const minutos = Math.floor((total % 3600) / 60);
  const segundos = total % 60;
  const dois = n => String(n).padStart(2, '0');
  return horas > 0 ? `[${horas}:${dois(minutos)}:${dois(segundos)}]` : `[${dois(minutos)}:${dois(segundos)}]`;
}

/** O item tem o conteúdo pedido? (Ausência vem declarada em `motivo`.) */
export function temConteudo(item, tipo) {
  if (!item || item.motivo !== null) return false;
  return tipo === 'resumo'
    ? typeof item.texto === 'string' && item.texto.trim().length > 0
    : Array.isArray(item.segmentos) && item.segmentos.length > 0;
}

/** Itens com conteúdo, na ordem em que vieram. */
export function itensComConteudo(itens, tipo) {
  return itens.filter(item => temConteudo(item, tipo));
}

/** Quantos itens ficaram de fora por cada motivo. */
export function contarMotivos(itens) {
  const contagem = { sem_resumo: 0, sem_transcricao: 0, nao_encontrado: 0 };
  for (const item of itens) if (item?.motivo && item.motivo in contagem) contagem[item.motivo]++;
  return contagem;
}

/** Corpo de um item: resumo ou transcrição, em texto puro (TXT/cópia) ou MD. */
export function conteudoDoItem(item, tipo, formato) {
  if (tipo === 'resumo') {
    return formato === 'md' ? String(item.texto ?? '').replace(/\r\n?/g, '\n').trim() : textoPuroDeMarkdown(item.texto);
  }
  return (item.segmentos ?? []).map((segmento) => {
    const tempo = tempoLegivel(segmento?.inicioMs);
    const texto = String(segmento?.texto ?? '').replace(/\s+/g, ' ').trim();
    const marca = formato === 'md' ? `**${tempo}**` : tempo;
    return texto ? `${marca} ${texto}` : marca;
  }).join('\n');
}

/** Bloco de um vídeo: título, linha em branco e conteúdo. */
export function blocoDoItem(item, tipo, formato) {
  const titulo = tituloDeBloco(item.titulo);
  const corpo = conteudoDoItem(item, tipo, formato);
  return formato === 'md' ? `# ${titulo}\n\n${corpo}` : `${titulo}\n\n${corpo}`;
}

/**
 * Texto da cópia: blocos de quem tem conteúdo, na ordem dos itens, separados
 * por uma linha em branco. Sem Markdown.
 */
export function montarTextoDeCopia(itens, tipo) {
  return itensComConteudo(itens, tipo).map(item => blocoDoItem(item, tipo, 'txt')).join('\n\n');
}

/**
 * Título seguro para nome de arquivo no Windows: sem `\ / : * ? " < > |` e
 * sem caracteres de controle, sem ponto ou espaço no fim, em uma linha só e
 * limitado a `LIMITE_TITULO` caracteres. Título que sobra vazio vira `video`.
 */
export function nomeSeguro(titulo) {
  const limpo = String(titulo ?? '')
    .replace(/\s+/g, ' ') // quebras de linha e espaços duplos viram um espaço
    .replace(/[\u0000-\u001f\u007f]/g, '') // demais caracteres de controle
    .replace(/[\\/:*?"<>|]/g, '') // proibidos no Windows
    .replace(/ {2,}/g, ' ') // espaços que sobraram da remoção
    .trim()
    .replace(/[. ]+$/g, '');
  const cortado = [...limpo].slice(0, LIMITE_TITULO).join('').replace(/[. ]+$/g, '');
  return cortado || 'video';
}

/** `Titulo do video - resumo.txt`, `Titulo do video - transcricao.md`. */
export function nomeDeArquivo(titulo, tipo, formato) {
  return `${nomeSeguro(titulo)} - ${SUFIXO[tipo]}.${formato}`;
}

/**
 * Um arquivo por vídeo com conteúdo, na ordem dos itens. Colisão de nome
 * (comparada sem diferenciar maiúsculas, como no Windows) recebe ` (2)`,
 * ` (3)` antes do sufixo. Cada arquivo termina com uma quebra de linha.
 */
export function montarArquivos(itens, tipo, formato) {
  const usados = new Set();
  const arquivos = [];
  for (const item of itensComConteudo(itens, tipo)) {
    const base = nomeSeguro(item.titulo);
    const sufixo = ` - ${SUFIXO[tipo]}.${formato}`;
    let nome = `${base}${sufixo}`;
    let numero = 2;
    while (usados.has(nome.toLowerCase())) nome = `${base} (${numero++})${sufixo}`;
    usados.add(nome.toLowerCase());
    arquivos.push({ nome, conteudo: `${blocoDoItem(item, tipo, formato)}\n` });
  }
  return arquivos;
}

/** `contextflow-resumos-20261222-1030.zip`, `contextflow-transcricoes-…` (hora local). */
export function nomeDoZip(tipo, data = new Date()) {
  const dois = n => String(n).padStart(2, '0');
  const carimbo = `${data.getFullYear()}${dois(data.getMonth() + 1)}${dois(data.getDate())}-${dois(data.getHours())}${dois(data.getMinutes())}`;
  return `contextflow-${tipo === 'resumo' ? 'resumos' : 'transcricoes'}-${carimbo}.zip`;
}

/**
 * Mensagem da linha de status. `acao` é `copiar` ou `exportar`; `motivos` é a
 * contagem de `contarMotivos`; `arquivo` é o nome do que foi baixado.
 *
 *  - tudo com conteúdo: `Copiados 5 vídeos.` / `Exportado 1 vídeo. Arquivo: …`;
 *  - parcial: `Copiados 3 de 5 vídeos. 2 sem resumo foram pulados.` (com
 *    motivos diferentes: `1 sem resumo, 1 sem transcrição e 1 não encontrado
 *    foram pulados.`);
 *  - nenhum: `Nenhum dos 5 vídeos selecionados tem resumo. Nada foi copiado.`
 */
export function mensagemDeResultado({ acao, tipo, total, incluidos, motivos = {}, arquivo = null }) {
  const pulados = total - incluidos;
  if (incluidos === 0) {
    const quem = total === 1
      ? `O vídeo selecionado não tem ${O_QUE[tipo]}.`
      : `Nenhum dos ${total} vídeos selecionados tem ${O_QUE[tipo]}.`;
    return `${quem} ${acao === 'copiar' ? 'Nada foi copiado.' : 'Nada foi exportado.'}`;
  }
  const verbo = acao === 'copiar'
    ? (incluidos === 1 ? 'Copiado' : 'Copiados')
    : (incluidos === 1 ? 'Exportado' : 'Exportados');
  const partes = [pulados === 0 ? `${verbo} ${videos(incluidos)}.` : `${verbo} ${incluidos} de ${videos(total)}.`];
  if (pulados > 0) {
    const grupos = Object.entries(motivos)
      .filter(([, quantidade]) => quantidade > 0)
      .map(([motivo, quantidade]) => `${quantidade} ${quantidade === 1 ? MOTIVOS[motivo].um : MOTIVOS[motivo].muitos}`);
    const lista = grupos.length > 1 ? `${grupos.slice(0, -1).join(', ')} e ${grupos.at(-1)}` : grupos[0];
    partes.push(`${lista} ${pulados === 1 ? 'foi pulado' : 'foram pulados'}.`);
  }
  if (arquivo) partes.push(`Arquivo: ${arquivo}.`);
  return partes.join(' ');
}
