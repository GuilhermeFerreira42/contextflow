/**
 * Repositório de biblioteca sobre SQLite.
 *
 * Implementa o MESMO contrato da F1 (`RepositorioBiblioteca`). A troca de
 * implementação não muda nada nos módulos consumidores.
 */
import type { EstadoTranscricao, IdVideo, Video } from '@contextflow/compartilhado';
import { ErroDominio } from '../../nucleo/erros.ts';
import type { Driver } from '../../persistencia/banco.ts';
import { ordemBiblioteca, type FiltroBiblioteca, type LidoDefinido, type PaginaBiblioteca, type PosicaoVideo, type PosicoesBiblioteca, type RepositorioBiblioteca, type ResultadoLoteLeitura } from './repositorio.ts';
import { sqlEstadoResumo, sqlResumoPronto, sqlTextoResumoExibido } from '../../persistencia/resumo-exibido-sql.ts';
import { SITUACOES_RESUMO, rotuloDaSituacao, sqlSituacaoResumo } from './situacao-resumo.ts';
import { textoVisivel } from './texto-visivel.ts';

/**
 * Estado de leitura de um vídeo: `lido` grava a data/hora atual só quando
 * ainda não havia uma (idempotente); `não lido` zera. A expressão é UMA para
 * a gravação individual e para a em lote (SPEC 2026-12-20, §3.4).
 */
const SQL_DEFINIR_LIDO = 'UPDATE videos SET lido_em = CASE WHEN ? THEN COALESCE(lido_em, ?) ELSE NULL END WHERE id = ?';

interface LinhaVideo {
  id: string;
  youtube_id: string;
  titulo: string;
  canal_id: string | null;
  canal_nome: string | null;
  duracao_segundos: number | null;
  url: string;
  miniatura_url: string | null;
  publicado_em: string | null;
  estado: Video['estado'];
  criado_em: string;
  atualizado_em: string;
  tem_resumo: number;
  colecao_ids: string;
  resumo_estado?: Video['estadoResumo'];
  situacao_resumo: string;
  transcricao_estado?: EstadoTranscricao;
  transcricao_motivo?: string | null;
  transcricao_codigo?: string | null;
  lido_em: string | null;
  resumo_em: string | null;
}

function paraVideo(linha: LinhaVideo): Video {
  return {
    id: linha.id,
    youtubeId: linha.youtube_id,
    titulo: linha.titulo,
    canalId: linha.canal_id,
    canalNome: linha.canal_nome,
    duracaoSegundos: linha.duracao_segundos,
    url: linha.url,
    miniaturaUrl: linha.miniatura_url,
    publicadoEm: linha.publicado_em,
    estado: linha.estado,
    criadoEm: linha.criado_em,
    atualizadoEm: linha.atualizado_em,
    temResumo: Boolean(linha.tem_resumo),
    colecaoIds: linha.colecao_ids ? JSON.parse(linha.colecao_ids) : [],
    // F8, fatia 2: colunas gravadas (migração 9); `null` = não lido / sem resumo.
    lidoEm: linha.lido_em ?? null,
    resumoEm: linha.resumo_em ?? null,
    ...(linha.resumo_estado ? { estadoResumo: linha.resumo_estado } : {}),
    // A situação vem da expressão SQL (regra única); o id sai do catálogo pelo rótulo.
    situacaoResumo: linha.situacao_resumo,
    situacaoResumoId: SITUACOES_RESUMO.find(s => s.rotulo === linha.situacao_resumo)?.id,
    // A transcrição só aparece quando NÃO está pronta: é o motivo legível de
    // um vídeo `parcial`. A mais recente vence quando há mais de um idioma.
    ...(linha.transcricao_estado && linha.transcricao_estado !== 'pronta'
      ? { transcricao: { estado: linha.transcricao_estado, motivo: linha.transcricao_motivo ?? null, codigoMotivo: linha.transcricao_codigo ?? null } }
      : {}),
  };
}

/*
 * `tem_resumo` e `resumo_estado` são calculados da fonte (versões + linhas
 * legadas), não da coluna projetada: o filtro "Sem resumo" e a coluna
 * "Situação do resumo" precisam dizer a mesma coisa.
 */
const COLUNAS = `id, youtube_id, titulo, canal_id, canal_nome, duracao_segundos, url,
                 miniatura_url, publicado_em, estado, criado_em, atualizado_em,
                 (${sqlResumoPronto('videos.id')}) AS tem_resumo, colecao_ids,
                 lido_em, resumo_em,
                 ${sqlEstadoResumo('videos.id')} AS resumo_estado,
                 ${sqlSituacaoResumo('videos.id')} AS situacao_resumo,
                 (SELECT tr.estado FROM transcricoes tr WHERE tr.video_id=videos.id ORDER BY tr.atualizado_em DESC LIMIT 1) AS transcricao_estado,
                 (SELECT tr.motivo FROM transcricoes tr WHERE tr.video_id=videos.id ORDER BY tr.atualizado_em DESC LIMIT 1) AS transcricao_motivo,
                 (SELECT tr.codigo_motivo FROM transcricoes tr WHERE tr.video_id=videos.id ORDER BY tr.atualizado_em DESC LIMIT 1) AS transcricao_codigo`;

/**
 * Expressão SQL da ordenação — fonte única para a listagem paginada e para o
 * cálculo de posição (SPEC f8, fatia 1): as duas precisam concordar, ou a
 * linha inserida na posição informada ficaria fora da ordem da lista.
 *
 * `semTexto` marca as colunas com célula vazia ("Conteúdo do resumo" e
 * "Resumo em"), que vão para o fim nas duas direções. "Resumo em" é a coluna
 * GRAVADA `resumo_em` (migração 9): ordenar por ela não calcula nada por linha.
 */
function expressaoDaOrdenacao(campo: string): { expressao: string; semTexto: string | null } {
  const expressoes: Record<string, string> = { criado_em: 'criado_em', titulo: 'titulo COLLATE NOCASE',
    canal: "COALESCE(canal_nome,'') COLLATE NOCASE", duracao: 'COALESCE(duracao_segundos,-1)', estado: 'estado COLLATE NOCASE',
    resumo: `cf_texto_visivel(${sqlTextoResumoExibido('videos.id')}) COLLATE NOCASE`,
    resumo_estado: `(${sqlSituacaoResumo('videos.id')}) COLLATE NOCASE`,
    resumo_em: 'resumo_em' };
  const expressao = expressoes[campo];
  if (!expressao) throw new ErroDominio('validacao', 'Ordenação inválida.', 422);
  const semTexto = campo === 'resumo' ? `(${expressao} IS NULL OR ${expressao} = '')` : campo === 'resumo_em' ? '(resumo_em IS NULL)' : null;
  return { expressao, semTexto };
}

/**
 * ORDER BY da listagem — fonte única para `consultar` e `listarIds` (SPEC
 * 2026-12-22-ordem-da-tela): os IDs de "todos os resultados" precisam sair na
 * MESMA ordem que a grade mostra, ou a cópia e a exportação não seguiriam a
 * tela. Sem `ordenacao`, vale o padrão da listagem (`criado_em DESC, id ASC`).
 */
function ordemDaListagem(filtro: FiltroBiblioteca): string {
  const { campo, direcao } = ordemBiblioteca(filtro);
  const { expressao, semTexto } = expressaoDaOrdenacao(campo);
  return `${semTexto ? `${semTexto} ASC, ` : ''}${expressao} ${direcao === 'asc' ? 'ASC' : 'DESC'}, ${campo === 'criado_em' ? '' : 'criado_em DESC, '}id ASC`;
}

export class RepositorioBibliotecaSqlite implements RepositorioBiblioteca {
  private readonly db: Driver;

  constructor(db: Driver) {
    this.db = db;
    /*
     * Ordenar "Conteúdo do resumo" é ordenar pelo texto que o leitor vê, sem
     * os marcadores de Markdown. A conversão roda em JS, registrada como função
     * SQL determinística; `NULL` (célula vazia) continua `NULL`.
     */
    db.function('cf_texto_visivel', { deterministic: true }, valor => textoVisivel(valor === null || valor === undefined ? null : String(valor)));
  }

  async inserir(video: Video): Promise<void> { this.inserirSincrono(video); }

  inserirSincrono(video: Video): void {
    try {
      this.db
        .prepare(
          `INSERT INTO videos (id,youtube_id,titulo,canal_id,canal_nome,duracao_segundos,url,miniatura_url,publicado_em,estado,criado_em,atualizado_em) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          video.id,
          video.youtubeId,
          video.titulo,
          video.canalId,
          video.canalNome,
          video.duracaoSegundos,
          video.url,
          video.miniaturaUrl,
          video.publicadoEm,
          video.estado,
          video.criadoEm,
          video.atualizadoEm,
        );
    } catch (erro) {
      const mensagem = erro instanceof Error ? erro.message : String(erro);
      if (mensagem.includes('UNIQUE constraint failed: videos.youtube_id')) {
        throw new ErroDominio('video_duplicado', `Vídeo já existe: ${video.youtubeId}`, 409);
      }
      if (mensagem.includes('UNIQUE constraint failed: videos.id')) {
        throw new ErroDominio('id_duplicado', `Identificador já usado: ${video.id}`, 409);
      }
      throw erro;
    }
  }

  async atualizar(video: Video): Promise<void> {
    this.atualizarSincrono(video);
  }

  /** Usado pela unidade de persistencia em transacao sincrona. */
  atualizarSincrono(video: Video): void {
    const resultado = this.db
      .prepare(
        `UPDATE videos SET youtube_id=?, titulo=?, canal_id=?, canal_nome=?, duracao_segundos=?,
          url=?, miniatura_url=?, publicado_em=?, estado=?, atualizado_em=? WHERE id=?`,
      )
      .run(
        video.youtubeId,
        video.titulo,
        video.canalId,
        video.canalNome,
        video.duracaoSegundos,
        video.url,
        video.miniaturaUrl,
        video.publicadoEm,
        video.estado,
        video.atualizadoEm,
        video.id,
      );
    if (resultado.changes === 0) throw new ErroDominio('nao_encontrado', `Vídeo inexistente: ${video.id}`, 404);
  }

  async porId(id: IdVideo): Promise<Video | null> {
    const linha = this.db.prepare(`SELECT ${COLUNAS} FROM videos WHERE id = ?`).get(id) as unknown as LinhaVideo | undefined;
    return linha ? paraVideo(linha) : null;
  }

  async porYoutubeId(youtubeId: string): Promise<Video | null> { return this.porYoutubeIdSincrono(youtubeId); }

  porYoutubeIdSincrono(youtubeId: string): Video | null {
    const linha = this.db.prepare(`SELECT ${COLUNAS} FROM videos WHERE youtube_id = ?`).get(youtubeId) as unknown as LinhaVideo | undefined;
    return linha ? paraVideo(linha) : null;
  }

  /**
   * Consulta paginada por cursor (keyset) — não por OFFSET.
   * O cursor é o par (criado_em, id), o que mantém a ordem estável mesmo com
   * inserções concorrentes e não desloca páginas.
   */
  /**
   * Condições e parâmetros do filtro — a MESMA função alimenta a listagem
   * paginada e `listarIds`, para que "todos os resultados" seja exatamente o
   * conjunto que a lista mostra, com ou sem filtro.
   */
  #condicoes(filtro: FiltroBiblioteca): { condicoes: string[]; params: unknown[] } {
      const condicoes: string[] = [];
      const params: unknown[] = [];

      if (filtro.estado) {
        condicoes.push('estado = ?');
        params.push(filtro.estado);
      }
      if (filtro.canalId) {
        condicoes.push('canal_id = ?');
        params.push(filtro.canalId);
      }
      if (filtro.videoId) {
        condicoes.push('videos.id = ?');
        params.push(filtro.videoId);
      }
      if (filtro.busca) {
        condicoes.push('(titulo LIKE ? OR canal_nome LIKE ?)');
        const alvo = `%${filtro.busca}%`;
        params.push(alvo, alvo);
      }
      if (filtro.colecaoId) {
        condicoes.push('EXISTS(SELECT 1 FROM colecao_videos cv WHERE cv.video_id=videos.id AND cv.colecao_id=?)');
        params.push(filtro.colecaoId);
      }
      if (filtro.playlistId) {
        condicoes.push(`EXISTS(SELECT 1 FROM trabalhos filho JOIN trabalhos pai ON filho.pai_id=pai.id
          WHERE filho.youtube_id=videos.youtube_id AND pai.tipo='importar-playlist' AND json_extract(pai.escopo,'$.url')=?)`);
        params.push(`https://www.youtube.com/playlist?list=${filtro.playlistId}`);
      }
      if (filtro.temResumo !== undefined) {
        // "Sem resumo" = nenhuma versão pronta em nenhum estilo (pendente ou com falha não contam).
        condicoes.push(`${filtro.temResumo ? '' : 'NOT '}(${sqlResumoPronto('videos.id')})`);
      }
      if (filtro.situacoes?.length) {
        // Múltipla: o vídeo entra se a SUA situação (a mesma da coluna) está entre as escolhidas.
        const rotulos = filtro.situacoes.map(rotuloDaSituacao);
        if (rotulos.some(r => r === null)) throw new ErroDominio('validacao', 'Situação de resumo inválida.', 422);
        condicoes.push(`(${sqlSituacaoResumo('videos.id')}) IN (${rotulos.map(() => '?').join(',')})`);
        params.push(...rotulos);
      }
      if (filtro.importadoDe) {
        condicoes.push('criado_em >= ?');
        params.push(filtro.importadoDe);
      }
      if (filtro.importadoAte) {
        condicoes.push('criado_em < ?');
        params.push(filtro.importadoAte);
      }
      // F8, fatia 2: leitura e período do resumo exibido — colunas gravadas.
      if (filtro.lido !== undefined) {
        condicoes.push(filtro.lido ? 'lido_em IS NOT NULL' : 'lido_em IS NULL');
      }
      if (filtro.resumoDe) {
        condicoes.push('resumo_em >= ?');
        params.push(filtro.resumoDe);
      }
      if (filtro.resumoAte) {
        condicoes.push('resumo_em < ?');
        params.push(filtro.resumoAte);
      }
    return { condicoes, params };
  }

  /** IDs do conjunto filtrado, na ordem da listagem (`ordemDaListagem`). */
  async listarIds(filtro: FiltroBiblioteca): Promise<string[]> {
    const { condicoes, params } = this.#condicoes(filtro);
    const onde = condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '';
    const linhas = this.db.prepare(`SELECT id FROM videos ${onde} ORDER BY ${ordemDaListagem(filtro)}`).all(...params as never[]) as unknown as { id: string }[];
    return linhas.map(l => l.id);
  }

  /**
   * SPEC 2026-12-22: títulos dos vídeos pedidos, em UMA consulta. Sem filtro:
   * a seleção pode conter IDs fora da consulta atual. ID inexistente não volta.
   */
  async titulosPorIds(ids: string[]): Promise<Map<string, string>> {
    const mapa = new Map<string, string>();
    if (ids.length === 0) return mapa;
    const marcadores = ids.map(() => '?').join(',');
    const linhas = this.db
      .prepare(`SELECT id, titulo FROM videos WHERE id IN (${marcadores})`)
      .all(...ids as never[]) as unknown as { id: string; titulo: string }[];
    for (const linha of linhas) mapa.set(linha.id, linha.titulo);
    return mapa;
  }

  /**
   * Posição de cada vídeo no conjunto filtrado e ordenado (SPEC f8, fatia 1).
   *
   * A posição é a quantidade de vídeos do conjunto que vêm ANTES do vídeo na
   * ordem da listagem — o mesmo desempate de `consultar` (`criado_em` e `id`).
   * Vídeo que o filtro esconde (ou que não existe) vem com `posicao: null`.
   *
   * Ordenar por "Conteúdo do resumo" ou "Situação do resumo" é recusado: as
   * duas expressões são calculadas por linha e a contagem custaria o mesmo
   * que recarregar a lista — a interface recarrega nesses casos. "Resumo em"
   * é aceito: o valor é gravado.
   */
  async posicoes(filtro: FiltroBiblioteca, ids: string[]): Promise<PosicoesBiblioteca> {
    const { condicoes, params } = this.#condicoes(filtro);
    const onde = condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '';
    const total = Number(this.db.prepare(`SELECT COUNT(*) n FROM videos ${onde}`).get(...params as never[])!.n);
    const { campo, direcao } = ordemBiblioteca(filtro);
    if (campo === 'resumo' || campo === 'resumo_estado') {
      throw new ErroDominio('validacao', 'A posição não é calculada para esta ordenação.', 422);
    }
    const { expressao, semTexto } = expressaoDaOrdenacao(campo);
    // Na ordem descendente, quem vem antes tem valor MAIOR (o cursor da
    // listagem usa o comparador oposto porque procura o que vem depois).
    const comparador = direcao === 'asc' ? '<' : '>';
    // "Vem antes" na ordem `expressao DIREÇÃO, criado_em DESC, id ASC`
    // (para `criado_em` a ordem é `criado_em DIREÇÃO, id ASC`). Com célula
    // vazia (`semTexto`), o vazio vem depois de tudo: quem tem valor vem
    // antes de quem não tem, e a referência sem valor só conta os com valor.
    const desempate = `((${expressao}) = ? AND (criado_em > ? OR (criado_em = ? AND id < ?)))`;
    // Com célula vazia, o desempate usa `IS` (aceita NULL): entre dois vídeos
    // sem resumo, quem vem antes é o de `criado_em` maior, como na listagem.
    const desempateSemTexto = `((${expressao}) IS ? AND (criado_em > ? OR (criado_em = ? AND id < ?)))`;
    const antes = campo === 'criado_em'
      ? `(criado_em ${comparador} ? OR (criado_em = ? AND id < ?))`
      : semTexto
        ? `((${semTexto}) < ? OR ((${semTexto}) = ? AND ((${expressao}) ${comparador} ? OR ${desempateSemTexto})))`
        : `((${expressao}) ${comparador} ? OR ${desempate})`;
    const contaAntes = this.db.prepare(`SELECT COUNT(*) n FROM videos ${onde ? `${onde} AND ` : 'WHERE '}${antes}`);
    const passaFiltro = this.db.prepare(`SELECT COUNT(*) n FROM videos ${onde ? `${onde} AND ` : 'WHERE '}videos.id = ?`);
    const referencia = this.db.prepare(`SELECT id, criado_em, ${expressao} AS valor${semTexto ? `, ${semTexto} AS sem_texto` : ''} FROM videos WHERE id = ?`);

    const itens: PosicaoVideo[] = [];
    for (const id of ids) {
      const video = await this.porId(id);
      if (!video) { itens.push({ videoId: id, posicao: null, video: null }); continue; }
      if (!Number((passaFiltro.get(...params as never[], id) as { n: number }).n)) { itens.push({ videoId: id, posicao: null, video }); continue; }
      const ref = referencia.get(id) as { id: string; criado_em: string; valor: string | number | null; sem_texto?: number };
      const valores = campo === 'criado_em'
        ? [ref.criado_em, ref.criado_em, ref.id]
        : semTexto
          ? [ref.sem_texto, ref.sem_texto, ref.valor, ref.valor, ref.criado_em, ref.criado_em, ref.id]
          : [ref.valor, ref.valor, ref.criado_em, ref.criado_em, ref.id];
      const posicao = Number((contaAntes.get(...params as never[], ...(valores as never[])) as { n: number }).n);
      itens.push({ videoId: id, posicao, video });
    }
    return { total, itens };
  }

  async consultar(opcoes: {
    filtro: FiltroBiblioteca;
    cursor: string | null;
    limite: number;
  }): Promise<PaginaBiblioteca> {
    const { filtro, cursor, limite } = opcoes;
    const { condicoes, params } = this.#condicoes(filtro);

    const total = Number(this.db.prepare(`SELECT COUNT(*) n FROM videos ${condicoes.length ? 'WHERE '+condicoes.join(' AND ') : ''}`).get(...params as never[])!.n);
    const { campo, direcao } = ordemBiblioteca(filtro);
    // "Conteúdo do resumo" e "Resumo em" têm célula vazia: ela vai para o fim nas duas direções.
    const { expressao, semTexto } = expressaoDaOrdenacao(campo);
    const comparador = direcao === 'asc' ? '>' : '<';
    if (cursor) {
      const referencia = this.db.prepare(`SELECT id,criado_em,${expressao} AS valor${semTexto ? `,${semTexto} AS sem_texto` : ''} FROM videos WHERE id=?`).get(cursor) as
        {id:string;criado_em:string;valor:string|number|null;sem_texto?:number}|undefined;
      if (!referencia) throw new ErroDominio('cursor_invalido', 'Cursor inválido. Recarregue a consulta.', 422);
      if (campo === 'criado_em') {
        condicoes.push(`(criado_em ${comparador} ? OR (criado_em=? AND id>?))`);
        params.push(referencia.criado_em,referencia.criado_em,referencia.id);
      } else if (semTexto) {
        // Ordem: (sem texto) ASC, valor na direção, criado_em DESC, id ASC. "Depois do cursor"
        // em "sem texto" é sempre maior (vazio só vem depois de preenchido).
        condicoes.push(`((${semTexto}) > ? OR ((${semTexto}) = ? AND ((${expressao}) ${comparador} ? OR ((${expressao}) IS ? AND (criado_em<? OR (criado_em=? AND id>?))))))`);
        params.push(referencia.sem_texto,referencia.sem_texto,referencia.valor,referencia.valor,referencia.criado_em,referencia.criado_em,referencia.id);
      } else {
        condicoes.push(`((${expressao}) ${comparador} ? OR ((${expressao})=? AND (criado_em<? OR (criado_em=? AND id>?))))`);
        params.push(referencia.valor,referencia.valor,referencia.criado_em,referencia.criado_em,referencia.id);
      }
    }
    const onde = condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '';

    // Pede limite+1 para saber se existe próxima página sem consulta extra.
    const linhas = this.db
      .prepare(`SELECT ${COLUNAS} FROM videos ${onde} ORDER BY ${ordemDaListagem(filtro)} LIMIT ?`)
      .all(...(params as never[]), limite + 1) as unknown as LinhaVideo[];

    const temMais = linhas.length > limite;
    const itens = linhas.slice(0, limite).map(paraVideo);
    return { itens, total, proximoCursor: temMais ? (itens.at(-1)?.id ?? null) : null };
  }

  async remover(id: IdVideo): Promise<void> { this.db.prepare('DELETE FROM videos WHERE id=?').run(id); }

  /**
   * F8, fatia 2: marca como lido (grava a data/hora atual) ou não lido
   * (zera). Informa o estado desejado — não alterna. Marcar de novo um vídeo
   * já lido preserva a data da leitura: é o que torna a ação idempotente.
   */
  async definirLido(id: IdVideo, lido: boolean): Promise<{ videoId: string; lido: boolean; lidoEm: string | null }> {
    const agora = new Date().toISOString();
    const resultado = this.db.prepare(SQL_DEFINIR_LIDO).run(lido ? 1 : 0, agora, id);
    if (resultado.changes === 0) throw new ErroDominio('nao_encontrado', `Vídeo inexistente: ${id}`, 404);
    const linha = this.db.prepare('SELECT lido_em FROM videos WHERE id = ?').get(id) as { lido_em: string | null };
    return { videoId: id, lido, lidoEm: linha.lido_em };
  }

  /**
   * SPEC 2026-12-20, §3.4: a MESMA expressão de `definirLido` (mesma
   * idempotência), em UMA transação por chamada. ID inexistente é falha
   * daquele ID; erro inesperado desfaz o bloco inteiro e sobe — quem chama
   * responde 500, e "erro" nunca significa "metade aplicada".
   */
  async definirLidoEmLote(ids: IdVideo[], lido: boolean): Promise<ResultadoLoteLeitura> {
    const agora = new Date().toISOString();
    const atualizar = this.db.prepare(SQL_DEFINIR_LIDO);
    const consultar = this.db.prepare('SELECT lido_em FROM videos WHERE id = ?');
    const definidos: LidoDefinido[] = [];
    const falhas: ResultadoLoteLeitura['falhas'] = [];
    this.emTransacao(() => {
      for (const id of ids) {
        if (atualizar.run(lido ? 1 : 0, agora, id).changes === 0) {
          falhas.push({ id, codigo: 'nao_encontrado', mensagem: `Vídeo inexistente: ${id}` });
          continue;
        }
        const linha = consultar.get(id) as { lido_em: string | null };
        definidos.push({ videoId: id, lidoEm: linha.lido_em });
      }
    });
    return { lido, processados: definidos.length, definidos, falhas };
  }

  /**
   * Transação explícita — o driver nativo não tem helper. Mesmo controle de
   * `Banco.executarTransacao`; aqui o repositório só tem o driver.
   */
  private emTransacao<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const resultado = fn();
      this.db.exec('COMMIT');
      return resultado;
    } catch (erro) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // rollback já aplicado pelo driver
      }
      throw erro;
    }
  }

  async contagem(): Promise<number> {
    const linha = this.db.prepare('SELECT COUNT(*) AS n FROM videos').get() as unknown as { n: number };
    return linha.n;
  }
}
