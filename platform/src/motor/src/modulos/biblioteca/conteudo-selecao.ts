/**
 * Leitura em lote do conteúdo da seleção da Biblioteca (SPEC 2026-12-22).
 *
 * Uma requisição para a seleção inteira: título de cada vídeo e o conteúdo
 * pedido — o resumo EXIBIDO (o mesmo que a rota por vídeo devolve) ou a
 * transcrição. Somente leitura: não gera resumo, não chama provedor, não
 * troca versão e não grava nada. Ausência de conteúdo é declarada com motivo,
 * nunca um erro.
 *
 * A formatação (texto puro, Markdown, tempo legível) é da interface: aqui
 * volta a estrutura.
 */
import type { ConteudoDaSelecao, ConteudoSelecao, ItemConteudoSelecao } from '@contextflow/compartilhado';
import { ErroValidacao } from '../../nucleo/erros.ts';
import type { RepositorioResumosLeitura } from '../../persistencia/repositorio-resumos-leitura.ts';
import type { RepositorioTranscricoes } from '../../persistencia/repositorio-transcricoes.ts';
import type { RepositorioBiblioteca } from './repositorio.ts';
import { validarIds } from './servico.ts';

/**
 * Teto de IDs por requisição — o mesmo bloco das outras ações em lote da
 * barra. Acima disso a interface divide a seleção em blocos e soma o
 * resultado; o caso de 100+ selecionados é uma única requisição.
 */
export const LIMITE_IDS_CONTEUDO = 5000;

const TIPOS: readonly ConteudoSelecao[] = ['resumo', 'transcricao'];

export interface DependenciasConteudoSelecao {
  videos: RepositorioBiblioteca;
  resumos: RepositorioResumosLeitura;
  transcricoes: RepositorioTranscricoes;
}

/**
 * `corpo` = `{ ids: string[], tipo: "resumo" | "transcricao" }`.
 *
 * A resposta segue a ordem dos IDs recebidos (repetidos saem, fica a primeira
 * ocorrência): `total = incluidos + pulados`.
 */
export async function lerConteudoDaSelecao(dep: DependenciasConteudoSelecao, corpo: unknown): Promise<ConteudoDaSelecao> {
  if (!corpo || typeof corpo !== 'object') throw new ErroValidacao('Informe ids e tipo.');
  const { ids: entradaIds, tipo } = corpo as { ids?: unknown; tipo?: unknown };
  if (Array.isArray(entradaIds) && entradaIds.length > LIMITE_IDS_CONTEUDO) {
    // Milhar com ponto, como em português, sem depender de ICU.
    throw new ErroValidacao(`Selecione no máximo ${String(LIMITE_IDS_CONTEUDO).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} vídeos por vez.`);
  }
  if (!TIPOS.includes(tipo as ConteudoSelecao)) throw new ErroValidacao('Informe tipo: resumo ou transcricao.');
  const ids = validarIds(entradaIds);

  const titulos = await dep.videos.titulosPorIds(ids);
  const itens: ItemConteudoSelecao[] = [];
  let incluidos = 0;

  if (tipo === 'resumo') {
    const resumos = await dep.resumos.porVideos(ids);
    for (const id of ids) {
      const titulo = titulos.get(id);
      if (titulo === undefined) {
        itens.push({ id, titulo: null, motivo: 'nao_encontrado' });
        continue;
      }
      // A versão exibida só conta quando está PRONTA e tem texto: uma versão
      // pendente ou em processamento mais recente não encobre o resumo pronto
      // (a ordem já põe o pronto primeiro) e, sem nenhum pronto, é ausência.
      const resumo = resumos.get(id);
      const texto = resumo?.estado === 'pronto' ? resumo.texto : null;
      if (typeof texto !== 'string' || !texto.trim()) {
        itens.push({ id, titulo, motivo: 'sem_resumo' });
        continue;
      }
      itens.push({ id, titulo, motivo: null, texto });
      incluidos++;
    }
  } else {
    const transcricoes = await dep.transcricoes.porVideos(ids);
    for (const id of ids) {
      const titulo = titulos.get(id);
      if (titulo === undefined) {
        itens.push({ id, titulo: null, motivo: 'nao_encontrado' });
        continue;
      }
      const transcricao = transcricoes.get(id);
      if (!transcricao || transcricao.estado !== 'pronta' || transcricao.segmentos.length === 0) {
        itens.push({ id, titulo, motivo: 'sem_transcricao' });
        continue;
      }
      itens.push({ id, titulo, motivo: null, segmentos: transcricao.segmentos });
      incluidos++;
    }
  }

  return { tipo: tipo as ConteudoSelecao, total: ids.length, incluidos, pulados: ids.length - incluidos, itens };
}
