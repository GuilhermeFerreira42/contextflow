import { createHash, randomUUID } from 'node:crypto';
import type { EstadoResumoAutomatico, EstadoTrabalho, ResultadoItem, TipoTrabalho, TrabalhoDetalhado } from '@contextflow/compartilhado';
import { ErroDominio, ErroNaoEncontrado, ErroValidacao } from '../nucleo/erros.ts';
import { RESULTADOS_ITEM, classificarTrabalho, contarResultados, terminados } from '../modulos/trabalhos/classificacao.ts';
import type { Banco } from './banco.ts';

/** Item de um pai, já classificado pelo resultado real. */
interface ItemClassificado {
    id: string;
    estado: EstadoTrabalho;
    classificacao: ResultadoItem;
    /** O vídeo deste item está na Biblioteca agora. */
    naBiblioteca: boolean;
}
export interface RegistroTrabalho {
    id: string;
    tipo: TipoTrabalho;
    estado: EstadoTrabalho;
    escopo: string;
    youtube_id: string | null;
    pai_id: string | null;
    fase: string;
    tentativas: number;
    progresso: number | null;
    erro: string | null;
    erro_codigo: string | null;
    erro_http: number | null;
    resultado: string | null;
    cancelamento: number;
    descoberto: number;
    dono: string | null;
    geracao: number;
    criado_em: string;
    atualizado_em: string;
    iniciado_em: string | null;
    finalizado_em: string | null;
}
export const erroCancelado = () => new ErroDominio('trabalho_cancelado', 'Trabalho cancelado.', 409);
const terminais = new Set(['concluido', 'falhou', 'cancelado']);
export class RepositorioTrabalhos {
    readonly banco: Banco;
    /**
     * Observador das transições terminais (notificações). É chamado dentro da
     * mesma transação que grava o estado final: a notificação e o fim do
     * trabalho são gravados juntos, ou nenhum dos dois.
     */
    #aoTerminal: ((id: string) => void) | null = null;
    constructor(banco: Banco) { this.banco = banco; }
    definirObservadorTerminal(observador: ((id: string) => void) | null): void { this.#aoTerminal = observador; }
    tituloPlaylist(id: string, titulo: string): void {
        this.banco.db.prepare("UPDATE trabalhos SET escopo=json_set(escopo,'$.titulo',?) WHERE id=?").run(titulo,id);
    }
    ativosDoVideo(youtubeId: string): string[] {
        return (this.banco.db.prepare("SELECT id FROM trabalhos WHERE youtube_id=? AND estado IN ('na-fila','executando')").all(youtubeId) as unknown as {id:string}[]).map(r => r.id);
    }
    ativos(): number {
        return Number(this.banco.db.prepare("SELECT COUNT(*) n FROM trabalhos WHERE pai_id IS NULL AND estado IN ('na-fila','executando')").get()!.n);
    }
    registro(id: string): RegistroTrabalho {
        const r = this.banco.db.prepare('SELECT * FROM trabalhos WHERE id=?').get(id) as unknown as RegistroTrabalho | undefined;
        if (!r)
            throw new ErroNaoEncontrado('Trabalho não encontrado.');
        return r;
    }
    detalhe(id: string): TrabalhoDetalhado {
        const r = this.registro(id);
        const temItens = r.pai_id === null && (r.tipo === 'importar-playlist' || r.tipo === 'importar-lote');
        const contadores = contarResultados(temItens ? this.#filhosClassificados(r.id) : []);
        const resultado = r.resultado ? JSON.parse(r.resultado) : null;
        const classificacao = r.tipo === 'importar-video' ? classificarTrabalho({ estado: r.estado, resultado }) : undefined;
        const escopo = JSON.parse(r.escopo);
        /*
         * Resumos automáticos pedidos na importação: o do próprio trabalho e
         * os dos itens de playlist/lote. Só os IDs — o cartão de
         * acompanhamento usa isto para seguir as gerações depois de um F5,
         * sem precisar listar os itens de cada pai.
         */
        const resumosAutomaticos = (this.banco.db.prepare(`SELECT json_extract(resultado,'$.resumoAutomatico.trabalhoId') AS id
      FROM trabalhos WHERE (id=? OR pai_id=?) AND resultado IS NOT NULL
        AND json_extract(resultado,'$.resumoAutomatico.trabalhoId') IS NOT NULL ORDER BY criado_em, id`).all(id, id) as unknown as { id: string }[]).map(l => l.id);
        /*
         * O vídeo deste trabalho que está na Biblioteca AGORA. A ação "Abrir na
         * Biblioteca" só aparece quando existe — o histórico guarda a importação
         * mesmo depois de o vídeo ser removido, e um item pode ter falhado sem
         * nunca criar vídeo. A procura é pelo ID do YouTube (chave natural do
         * trabalho); sem ele, pelo ID interno já resolvido.
         */
        const videoIdResolvido = resultado?.video?.id ?? resultado?.videoId ?? escopo.videoId ?? null;
        const videoBiblioteca = (r.youtube_id
            ? this.banco.db.prepare('SELECT id FROM videos WHERE youtube_id=?').get(r.youtube_id)
            : videoIdResolvido
                ? this.banco.db.prepare('SELECT id FROM videos WHERE id=?').get(videoIdResolvido)
                : undefined) as { id: string } | undefined;
        return { id: r.id, tipo: r.tipo, estado: r.estado, progresso: r.progresso, tentativas: r.tentativas,
            erro: r.erro, criadoEm: r.criado_em, atualizadoEm: r.atualizado_em, fase: r.fase,
            titulo: resultado?.video?.titulo ?? escopo.titulo ?? escopo.url ?? 'Lote de vídeos',
            paiId: r.pai_id, videoId: resultado?.video?.id ?? resultado?.videoId ?? escopo.videoId ?? null, resultado,
            videoIdBiblioteca: videoBiblioteca?.id ?? null,
            cancelamentoSolicitado: Boolean(r.cancelamento), erroCodigo: r.erro_codigo,
            iniciadoEm: r.iniciado_em, finalizadoEm: r.finalizado_em, contadores,
            ...(classificacao ? { classificacao } : {}),
            // Só o pai de uma playlist tem fase de descoberta; para os demais
            // trabalhos (lote, item, vídeo avulso, resumo) não há o que
            // descobrir e o valor precisa dizer isso, ou a interface os
            // trataria como "lendo playlist".
            descoberto: r.tipo === 'importar-playlist' && r.pai_id === null ? Boolean(r.descoberto) : true,
            resumoAutomatico: this.#resumoAutomatico(resultado),
            resumosAutomaticos };
    }
    /**
     * Itens de um pai classificados pelo resultado real (`classificarTrabalho`).
     *
     * A regra é uma só, em TS: o SQL só extrai do JSON o que a classificação
     * lê. `naBiblioteca` é o fato do presente (o vídeo está na Biblioteca
     * agora), separado da categoria (o que a importação fez).
     */
    #filhosClassificados(paiId: string, apenasFinalizados = false): ItemClassificado[] {
        const linhas = this.banco.db.prepare(`SELECT t.id, t.estado,
      json_extract(t.resultado,'$.video.id') AS video_id,
      json_extract(t.resultado,'$.transcricao.estado') AS transcricao_estado,
      json_extract(t.resultado,'$.efeito') AS efeito,
      json_extract(t.resultado,'$.criado') AS criado,
      EXISTS(SELECT 1 FROM videos v WHERE v.youtube_id = t.youtube_id) AS na_biblioteca
      FROM trabalhos t WHERE t.pai_id = ?${apenasFinalizados ? ' AND t.finalizado_em IS NOT NULL' : ''}
      ORDER BY ${apenasFinalizados ? 't.finalizado_em DESC, t.id DESC' : 't.criado_em DESC, t.id DESC'}`).all(paiId) as unknown as {
            id: string;
            estado: EstadoTrabalho;
            video_id: string | null;
            transcricao_estado: string | null;
            efeito: string | null;
            criado: number | null;
            na_biblioteca: number;
        }[];
        return linhas.map(l => ({
            id: l.id,
            estado: l.estado,
            naBiblioteca: Boolean(l.na_biblioteca),
            classificacao: classificarTrabalho({
                estado: l.estado,
                resultado: {
                    video: l.video_id === null ? null : { id: l.video_id },
                    transcricao: l.transcricao_estado === null ? null : { estado: l.transcricao_estado },
                    efeito: l.efeito,
                    criado: l.criado === null ? undefined : Boolean(l.criado),
                },
            }),
        }));
    }
    /**
     * Resultado do resumo automático pedido na importação — resultado próprio,
     * lido do trabalho de resumo. Nunca é o estado da importação: um resumo
     * que falha ou não é gerado não transforma uma importação bem-sucedida.
     */
    #resumoAutomatico(resultado: unknown): TrabalhoDetalhado['resumoAutomatico'] {
        const pedido = (resultado as { resumoAutomatico?: { trabalhoId?: unknown; mensagem?: unknown } } | null)?.resumoAutomatico;
        if (!pedido || typeof pedido !== 'object')
            return null;
        const trabalhoId = typeof pedido.trabalhoId === 'string' ? pedido.trabalhoId : null;
        if (!trabalhoId)
            return { estado: 'nao-gerado', trabalhoId: null, mensagem: typeof pedido.mensagem === 'string' ? pedido.mensagem : 'O resumo automático não foi gerado.' };
        const resumo = this.banco.db.prepare('SELECT estado,erro FROM trabalhos WHERE id=?').get(trabalhoId) as { estado: string; erro: string | null } | undefined;
        if (!resumo)
            return { estado: 'desconhecido', trabalhoId, mensagem: 'O registro do resumo automático foi removido do histórico.' };
        const estado: EstadoResumoAutomatico = resumo.estado === 'concluido' ? 'pronto' : resumo.estado as EstadoResumoAutomatico;
        return { estado, trabalhoId, mensagem: resumo.estado === 'falhou' ? resumo.erro : null };
    }
    pagina(op: {
        estado?: string;
        ativos?: boolean;
        cursor?: string;
        limite?: number;
        paiId?: string;
        raizes?: boolean;
        /** Filtra os itens de um pai pelo resultado real (`classificarTrabalho`). */
        resultado?: string;
        /** `finalizados`: só itens terminais, do que terminou por último para o primeiro. */
        ordem?: string;
    } = {}) {
        const limite = op.limite ?? 50;
        if (!Number.isInteger(limite) || limite < 1 || limite > 100)
            throw new ErroValidacao('Limite deve estar entre 1 e 100.');
        if (op.ordem !== undefined && op.ordem !== 'finalizados')
            throw new ErroValidacao('Ordem de itens inválida.');
        if (op.resultado !== undefined && !(RESULTADOS_ITEM as readonly string[]).includes(op.resultado))
            throw new ErroValidacao('Resultado de item inválido.');
        if (op.estado && !['na-fila', 'executando', 'concluido', 'falhou', 'cancelado'].includes(op.estado))
            throw new ErroValidacao('Estado de trabalho inválido.');
        /*
         * Filtro por resultado e ordem de finalizados são resolvidos sobre os
         * itens classificados do pai (a categoria não é uma coluna): o cursor
         * é a posição do último item entregue nessa mesma ordem.
         */
        if (op.paiId && (op.resultado !== undefined || op.ordem === 'finalizados')) {
            this.registro(op.paiId);
            const alvo = this.#filhosClassificados(op.paiId, op.ordem === 'finalizados')
                .filter(i => (!op.estado || i.estado === op.estado) && (!op.resultado || i.classificacao === op.resultado));
            let inicio = 0;
            if (op.cursor) {
                const posicao = alvo.findIndex(i => i.id === op.cursor);
                if (posicao < 0)
                    throw new ErroValidacao('Cursor inválido. Recarregue a consulta.');
                inicio = posicao + 1;
            }
            const pagina = alvo.slice(inicio, inicio + limite + 1);
            return { itens: pagina.slice(0, limite).map(i => this.detalhe(i.id)), proximoCursor: pagina.length > limite ? pagina[limite - 1]!.id : null };
        }
        const clausulas: string[] = [];
        const args: (string | number)[] = [];
        if (op.ativos)
            clausulas.push("estado IN ('na-fila','executando')");
        if (op.estado) {
            clausulas.push('estado=?');
            args.push(op.estado);
        }
        if (op.raizes)
            clausulas.push('pai_id IS NULL');
        if (op.paiId) {
            this.registro(op.paiId);
            clausulas.push('pai_id=?');
            args.push(op.paiId);
        }
        if (op.cursor) {
            const r = this.registro(op.cursor);
            clausulas.push('(criado_em<? OR (criado_em=? AND id<?))');
            args.push(r.criado_em, r.criado_em, r.id);
        }
        const ids = this.banco.db.prepare(`SELECT id FROM trabalhos ${clausulas.length ? 'WHERE ' + clausulas.join(' AND ') : ''}
      ORDER BY criado_em DESC,id DESC LIMIT ?`).all(...args, limite + 1) as unknown as {
            id: string;
        }[];
        return { itens: ids.slice(0, limite).map(r => this.detalhe(r.id)), proximoCursor: ids.length > limite ? ids[limite - 1]!.id : null };
    }
    inserir(tipo: TipoTrabalho, escopo: Record<string, unknown>, youtubeId: string | null = null, paiId: string | null = null): string {
        if (paiId && youtubeId) {
            const existe = this.banco.db.prepare('SELECT id FROM trabalhos WHERE pai_id=? AND youtube_id=?').get(paiId, youtubeId) as {
                id: string;
            } | undefined;
            if (existe)
                return existe.id;
        }
        if (paiId && !youtubeId && escopo.posicao !== undefined) {
            const existe = this.banco.db.prepare("SELECT id FROM trabalhos WHERE pai_id=? AND youtube_id IS NULL AND json_extract(escopo,'$.posicao')=?").get(paiId, Number(escopo.posicao)) as {
                id: string;
            } | undefined;
            if (existe)
                return existe.id;
        }
        const id = randomUUID(), agora = new Date().toISOString();
        // No lote a descoberta é o próprio aceite: os itens nascem junto com o
        // pai, então o total é conhecido desde o início e o progresso é real.
        const descoberto = tipo === 'importar-lote' && paiId === null;
        this.banco.db.prepare(`INSERT INTO trabalhos(id,tipo,estado,escopo,youtube_id,pai_id,descoberto,fase,criado_em,atualizado_em)
      VALUES(?,?,'na-fila',?,?,?,?,?,?,?)`).run(id, tipo, JSON.stringify(escopo), youtubeId, paiId, descoberto ? 1 : 0, descoberto ? 'aguardando-itens' : 'aguardando', agora, agora);
        return id;
    }
    requisicao(chave: string, operacao: string, corpo: unknown, acao: () => string): string {
        if (!/^[A-Za-z0-9_-]{1,150}$/.test(chave))
            throw new ErroValidacao('Informe chaveRequisicao válida (1 a 150 letras, números, hífen ou sublinhado).');
        const hash = createHash('sha256').update(JSON.stringify(corpo)).digest('hex');
        return this.banco.executarTransacao(() => {
            const r = this.banco.db.prepare('SELECT * FROM requisicoes_trabalho WHERE chave=?').get(chave) as {
                operacao: string;
                corpo_hash: string;
                trabalho_id: string;
            } | undefined;
            if (r) {
                if (r.operacao !== operacao || r.corpo_hash !== hash)
                    throw new ErroDominio('chave_conflitante', 'Esta chave já foi usada para outra solicitação.', 409);
                return r.trabalho_id;
            }
            const id = acao();
            this.banco.db.prepare('INSERT INTO requisicoes_trabalho VALUES(?,?,?,?)').run(chave, operacao, hash, id);
            return id;
        });
    }
    lease(dono: string, duracao = 30000, agora = Date.now()): boolean {
        return this.banco.executarTransacao(() => {
            const atual = this.banco.db.prepare('SELECT dono,expira FROM executor_fila WHERE id=1').get() as {
                dono: string;
                expira: number;
            } | undefined;
            if (atual && atual.dono !== dono && atual.expira > agora)
                return false;
            if (!atual || atual.dono !== dono) {
                const data = new Date(agora).toISOString();
                this.banco.db.prepare(`UPDATE tentativas_trabalho SET finalizado_em=?,estado='interrompido',erro='Execução interrompida.'
          WHERE finalizado_em IS NULL`).run(data);
                this.banco.db.prepare(`UPDATE trabalhos SET estado=CASE cancelamento WHEN 1 THEN 'cancelado' ELSE 'na-fila' END,
          dono=NULL,geracao=geracao+1,fase='aguardando',atualizado_em=? WHERE estado='executando'`).run(data);
            }
            this.banco.db.prepare(`INSERT INTO executor_fila VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET dono=excluded.dono,expira=excluded.expira`).run(dono, agora + duracao);
            return true;
        });
    }
    liberarLease(dono: string): void { this.banco.db.prepare('DELETE FROM executor_fila WHERE dono=?').run(dono); }
    possuiLease(dono: string): boolean {
        return Boolean(this.banco.db.prepare('SELECT id FROM executor_fila WHERE dono=? AND expira>?').get(dono, Date.now()));
    }
    claim(dono: string): RegistroTrabalho | null {
        return this.banco.executarTransacao(() => {
            if (!this.possuiLease(dono))
                return null;
            const r = this.banco.db.prepare(`SELECT * FROM trabalhos j WHERE estado='na-fila' AND cancelamento=0
        AND (youtube_id IS NULL OR NOT EXISTS(SELECT 1 FROM trabalhos a WHERE a.estado='executando'
          AND a.youtube_id=j.youtube_id AND a.id<>j.id))
        ORDER BY criado_em,id LIMIT 1`).get() as unknown as RegistroTrabalho | undefined;
            if (!r)
                return null;
            const agora = new Date().toISOString();
            this.banco.db.prepare(`UPDATE trabalhos SET estado='executando',dono=?,geracao=geracao+1,tentativas=tentativas+1,
        iniciado_em=?,atualizado_em=?,erro=NULL,erro_codigo=NULL WHERE id=? AND estado='na-fila'`).run(dono, agora, agora, r.id);
            const atual = this.registro(r.id);
            this.banco.db.prepare('INSERT INTO tentativas_trabalho(trabalho_id,numero,iniciado_em) VALUES(?,?,?)').run(r.id, atual.tentativas, agora);
            return atual;
        });
    }
    conferir(r: RegistroTrabalho): void {
        const atual = this.registro(r.id);
        if (atual.cancelamento)
            throw erroCancelado();
        if (atual.estado !== 'executando' || atual.geracao !== r.geracao || atual.dono !== r.dono || !this.possuiLease(r.dono!))
            throw new ErroDominio('execucao_obsoleta', 'Execução substituída por outra instância.', 409);
    }
    fase(r: RegistroTrabalho, fase: string): void {
        this.conferirEGravar(r, () => this.banco.db.prepare('UPDATE trabalhos SET fase=?,atualizado_em=? WHERE id=?').run(fase, new Date().toISOString(), r.id));
    }
    conferirEGravar(r: RegistroTrabalho, gravar: () => void): void {
        this.banco.executarTransacao(() => { this.conferir(r); gravar(); });
    }
    concluir(r: RegistroTrabalho, resultado: unknown, gravar?: () => void, falha?: {
        codigo: string;
        mensagem: string;
        status?: number;
    }): void {
        this.banco.executarTransacao(() => { this.conferir(r); gravar?.(); this.#terminal(r.id, falha ? 'falhou' : 'concluido', falha?.mensagem ?? null, falha?.codigo ?? null, resultado, falha?.status ?? null); });
    }
    #terminal(id: string, estado: EstadoTrabalho, erro: string | null = null, codigo: string | null = null, resultado?: unknown, erroHttp: number | null = null): void {
        const r = this.registro(id), agora = new Date().toISOString();
        if (terminais.has(r.estado))
            return;
        this.banco.db.prepare(`UPDATE trabalhos SET estado=?,fase='finalizado',erro=?,erro_codigo=?,erro_http=?,
      resultado=COALESCE(?,resultado),progresso=CASE WHEN ?='concluido' AND tipo<>'gerar-resumo' THEN 1 ELSE progresso END,
      atualizado_em=?,finalizado_em=? WHERE id=?`).run(estado, erro, codigo, erroHttp, resultado === undefined ? null : JSON.stringify(resultado), estado, agora, agora, id);
        this.banco.db.prepare('UPDATE tentativas_trabalho SET finalizado_em=?,estado=?,erro=? WHERE trabalho_id=? AND numero=?').run(agora, estado, erro, id, r.tentativas);
        this.#aoTerminal?.(id);
    }
    falhar(r: RegistroTrabalho, erro: unknown, gravar?: () => void): void {
        this.banco.executarTransacao(() => {
            const atual = this.registro(r.id);
            if (atual.estado !== 'executando' || atual.geracao !== r.geracao || atual.dono !== r.dono || !this.possuiLease(r.dono!))
                return;
            gravar?.();
            const cancelado = atual.cancelamento || (erro instanceof ErroDominio && erro.codigo === 'trabalho_cancelado');
            this.#terminal(r.id, cancelado ? 'cancelado' : 'falhou', cancelado ? 'Trabalho cancelado.' : erro instanceof ErroDominio ? erro.message : 'Falha interna no trabalho.', cancelado ? 'trabalho_cancelado' : erro instanceof ErroDominio ? erro.codigo : 'erro_interno', undefined, cancelado ? 409 : erro instanceof ErroDominio ? erro.statusHttp : 500);
        });
    }
    cancelar(id: string): void {
        this.registro(id);
        this.banco.executarTransacao(() => {
            const filhos = this.banco.db.prepare(`WITH RECURSIVE arvore(id) AS (SELECT ? UNION ALL SELECT t.id FROM trabalhos t JOIN arvore a ON t.pai_id=a.id)
        SELECT id FROM arvore`).all(id) as unknown as {
                id: string;
            }[];
            for (const f of filhos) {
                const r = this.registro(f.id);
                if (terminais.has(r.estado))
                    continue;
                this.banco.db.prepare('UPDATE trabalhos SET cancelamento=1,atualizado_em=? WHERE id=?').run(new Date().toISOString(), f.id);
                if (r.estado === 'na-fila')
                    this.#terminal(f.id, 'cancelado', 'Trabalho cancelado.', 'trabalho_cancelado');
            }
        });
    }
    repetir(id: string, chave: string): string {
        return this.requisicao(chave, 'repetir', { id }, () => {
            const r = this.registro(id);
            /*
             * Recuperação de `sem-legenda`: o vídeo está gravado e a legenda
             * pode ter voltado. Um item que CONCLUIU sem legenda também pode
             * ser repetido — é a recuperação que a interface oferece. As
             * demais conclusões não se repetem.
             */
            const semLegenda = r.estado === 'concluido'
                && classificarTrabalho({ estado: r.estado, resultado: r.resultado ? JSON.parse(r.resultado) : null }) === 'sem-legenda';
            if (!['falhou', 'cancelado'].includes(r.estado) && !semLegenda)
                return id;
            const ids = this.banco.db.prepare('SELECT id FROM trabalhos WHERE pai_id=? AND estado IN (\'falhou\',\'cancelado\')').all(id) as unknown as {
                id: string;
            }[];
            const agora = new Date().toISOString();
            for (const f of [...ids, { id }])
                this.banco.db.prepare(`UPDATE trabalhos SET estado='na-fila',cancelamento=0,
        fase='aguardando',erro=NULL,erro_codigo=NULL,erro_http=NULL,resultado=NULL,finalizado_em=NULL,progresso=NULL,atualizado_em=? WHERE id=?`).run(agora, f.id);
            /*
             * Item repetido dentro de um pai já encerrado: o pai volta à fila
             * (com os itens que já terminaram preservados) para agregar de
             * novo. Sem isto, o item seria reprocessado e o resumo do pai
             * ficaria congelado no resultado anterior.
             */
            if (r.pai_id) {
                const pai = this.registro(r.pai_id);
                if (terminais.has(pai.estado))
                    this.banco.db.prepare(`UPDATE trabalhos SET estado='na-fila',cancelamento=0,fase='aguardando-itens',
          erro=NULL,erro_codigo=NULL,erro_http=NULL,finalizado_em=NULL,progresso=NULL,atualizado_em=? WHERE id=?`).run(agora, pai.id);
            }
            return id;
        });
    }
    descoberto(r: RegistroTrabalho): void {
        this.conferirEGravar(r, () => this.banco.db.prepare("UPDATE trabalhos SET descoberto=1,fase='aguardando-itens' WHERE id=?").run(r.id));
    }
    agregar(dono: string, ativos: ReadonlySet<string> = new Set()): void {
        this.banco.executarTransacao(() => {
            if (!this.possuiLease(dono))
                return;
            const pais = this.banco.db.prepare("SELECT id FROM trabalhos WHERE estado='executando' AND tipo IN ('importar-playlist','importar-lote')").all() as unknown as {
                id: string;
            }[];
            for (const p of pais) {
                if (ativos.has(p.id))
                    continue;
                const r = this.registro(p.id);
                if (!r.descoberto && !r.cancelamento)
                    continue;
                const c = contarResultados(this.#filhosClassificados(p.id));
                const fim = terminados(c);
                this.banco.db.prepare('UPDATE trabalhos SET progresso=? WHERE id=?').run(r.descoberto ? (c.total ? fim / c.total : 1) : null, p.id);
                // O pai só falha por falha REAL de item: legenda ausente ou
                // falha de legenda é `sem-legenda` e item cancelado não é falha.
                if (fim === c.total)
                    this.#terminal(p.id, r.cancelamento ? 'cancelado' : c.falhos ? 'falhou' : 'concluido', c.falhos ? 'Alguns itens falharam.' : null, c.falhos ? 'itens_falharam' : null);
            }
        });
    }
    /**
     * Contagens do histórico por categoria — o que a limpeza oferece.
     *
     * "Falha" e "cancelado" são estados do trabalho. "Repetido" é derivado:
     * uma raiz com mais de uma tentativa registrada em `tentativas_trabalho`
     * significa que a mesma importação foi refeita; nenhuma linha é
     * considerada "excluída", porque esse estado não existe no domínio.
     */
    historicoResumo(): {
        total: number; concluido: number; falhou: number; cancelado: number; ativo: number;
        repetido: number; comFilhos: number;
    } {
        const contagem = this.banco.db.prepare(`
          SELECT estado, COUNT(*) n FROM trabalhos WHERE pai_id IS NULL GROUP BY estado
        `).all() as unknown as { estado: string; n: number }[];
        const por = (estado: string) => Number(contagem.find(c => c.estado === estado)?.n ?? 0);
        const repetido = Number((this.banco.db.prepare(`
          SELECT COUNT(*) n FROM (
            SELECT pai_id, youtube_id FROM trabalhos
            WHERE pai_id IS NOT NULL AND youtube_id IS NOT NULL
            GROUP BY pai_id, youtube_id HAVING COUNT(*) > 1
          )
        `).get() as { n: number }).n);
        const comFilhos = Number((this.banco.db.prepare(`
          SELECT COUNT(*) n FROM trabalhos p WHERE p.pai_id IS NULL
            AND EXISTS(SELECT 1 FROM trabalhos f WHERE f.pai_id = p.id)
        `).get() as { n: number }).n);
        return {
          total: por('concluido') + por('falhou') + por('cancelado'),
          concluido: por('concluido'), falhou: por('falhou'), cancelado: por('cancelado'),
          ativo: por('na-fila') + por('executando'),
          repetido, comFilhos,
        };
    }

    /**
     * Remove entradas do histórico.
     *
     * Só trabalhos TERMINAIS e raízes. Trabalho ativo é recusado — apagar um
     * trabalho em execução deixaria o executor tentando gravar num id que não
     * existe. O que é apagado é a entrada de fila (mais tentativas e chaves de
     * requisição); vídeo, transcrição, resumo e coleções ficam intactos:
     * `videos` não tem FK daqui, e `biblioteca.remover` é outro caminho.
     *
     * Devolve quantos saíram e quais estados, para a UI confirmar.
     */
    /**
     * Apaga as linhas de trabalho dadas (raízes + filhos) e seus dependentes.
     *
     * Existe como método próprio porque DUAS operações precisam da mesma
     * limpeza: a limpeza por categoria e a remoção individual. Duplicar a
     * ordem de DELETE é como se cria órfão de FK.
     *
     * `requisicoes_trabalho` sai junto: sem isso, repetir a mesma
     * `chaveRequisicao` encontraria uma chave apontando para um trabalho
     * inexistente e devolveria 404 em vez de criar a operação.
     */
    #apagarTrabalhos(ids: string[]): void {
        if (!ids.length) return;
        const marcas = ids.map(() => '?').join(',');
        this.banco.db.prepare(`DELETE FROM tentativas_trabalho WHERE trabalho_id IN (
          SELECT id FROM trabalhos WHERE pai_id IN (${marcas}) OR id IN (${marcas})
        )`).run(...ids, ...ids);
        this.banco.db.prepare(`DELETE FROM resumos_execucoes WHERE trabalho_id IN (
          SELECT id FROM trabalhos WHERE pai_id IN (${marcas}) OR id IN (${marcas})
        )`).run(...ids, ...ids);
        this.banco.db.prepare(`DELETE FROM requisicoes_trabalho WHERE trabalho_id IN (
          SELECT id FROM trabalhos WHERE pai_id IN (${marcas}) OR id IN (${marcas})
        )`).run(...ids, ...ids);
        this.banco.db.prepare(`DELETE FROM trabalhos WHERE pai_id IN (${marcas})`).run(...ids);
        this.banco.db.prepare(`DELETE FROM trabalhos WHERE id IN (${marcas})`).run(...ids);
    }

    /**
     * Remove UM trabalho do histórico.
     *
     * Só trabalho terminal: apagar um trabalho em execução deixaria o executor
     * gravando num id que não existe. Recusa com 409 (conflito de estado, não
     * erro de entrada) — o cliente deve cancelar antes.
     *
     * Não toca em `videos`: remover do histórico ≠ remover da biblioteca.
     */
    removerDoHistorico(id: string): { removido: true; filhos: number } {
        const registro = this.registro(id);
        if (registro.estado === 'na-fila' || registro.estado === 'executando') {
            throw new ErroDominio('trabalho_ativo',
                'Este trabalho ainda está em andamento. Cancele antes de remover do histórico.', 409);
        }
        return this.banco.executarTransacao(() => {
            const filhos = Number((this.banco.db
                .prepare('SELECT COUNT(*) n FROM trabalhos WHERE pai_id=?')
                .get(id) as { n: number }).n);
            this.#apagarTrabalhos([id]);
            return { removido: true as const, filhos };
        });
    }

    limparHistorico(estados: string[]): { removidos: number; estados: string[]; preservados: number } {
        const permitidos = ['concluido', 'falhou', 'cancelado'];
        const pedidos = estados.filter(e => permitidos.includes(e));
        if (!pedidos.length) throw new ErroValidacao('Escolha ao menos uma categoria: concluido, falhou ou cancelado.');
        const marcadores = pedidos.map(() => '?').join(',');
        return this.banco.executarTransacao(() => {
          const alvos = this.banco.db
            .prepare(`SELECT id FROM trabalhos WHERE pai_id IS NULL AND estado IN (${marcadores})`)
            .all(...pedidos) as unknown as { id: string }[];
          // Ativos nunca entram: estão fora dos estados pedidos por construção,
          // mas a contagem é explícita para a resposta dizer o que sobrou.
          const preservados = Number((this.banco.db
            .prepare("SELECT COUNT(*) n FROM trabalhos WHERE pai_id IS NULL AND estado IN ('na-fila','executando')")
            .get() as { n: number }).n);
          if (!alvos.length) return { removidos: 0, estados: pedidos, preservados };
          const ids = alvos.map(a => a.id);
          this.#apagarTrabalhos(ids);
          return { removidos: ids.length, estados: pedidos, preservados };
        });
    }

}
