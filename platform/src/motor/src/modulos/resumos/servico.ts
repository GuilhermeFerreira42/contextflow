import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import type { Resumo, Transcricao, Video } from '@contextflow/compartilhado';
import type { Banco } from '../../persistencia/banco.ts';
import { RepositorioTrabalhos, type RegistroTrabalho } from '../../persistencia/repositorio-trabalhos.ts';
import { CLAUSULA_LEGADO_SEM_VERSAO } from '../../persistencia/repositorio-resumos-leitura.ts';
import { ErroDominio, ErroNaoEncontrado, ErroValidacao } from '../../nucleo/erros.ts';
import { ConfiguracaoResumos, type ConfigResumo } from './configuracao.ts';
import { ClienteProvedor, dividirTexto, tokensConservadores, type UsoIA } from './provedores.ts';
import { anexarDiagnostico, lerDiagnostico, type DiagnosticoChamada } from './diagnostico.ts';
import { criarPreviaResumos, type PreviaResumos } from './previa.ts';
import { ESTILO_PADRAO, listarEstilos, obterEstilo, rotuloEstilo, CONTRATO_ESTILOS } from './estilos.ts';

const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
export const revisaoTranscricao = (t: Transcricao) => hash({ idioma: t.idioma, origem: t.origem, segmentos: t.segmentos });
interface Snapshot {
  config: ConfigResumo; video: Pick<Video, 'id' | 'titulo' | 'canalNome' | 'duracaoSegundos'>;
  transcricao: Transcricao; revisao: string; versao: string; assinatura: string; limiteChamadas: number;
  /**
   * Estilo confirmado e corpo das instruções aceitas: ficam fixos durante o
   * trabalho. `versaoId` é a versão que este trabalho vai preencher — nasce
   * no enfileiramento; `null` só em snapshot anterior à migração 7.
   */
  estilo: string; instrucoes: string; versaoId: string | null; novaVersao: boolean;
}
interface ItemEstimativa {
  videoId: string; titulo: string; elegivel: boolean; motivo: string | null; existente: boolean;
  tokensEntrada: number; tokensSaida: number; partes: number; chamadasMaximas: number; custoEstimado: number | null;
}
/**
 * Estilo aceito: identidade, revisão e instruções. No pedido manual vem do
 * catálogo; na importação vem do snapshot gravado no aceite — por isso o
 * serviço não exige que o estilo ainda exista no catálogo para cumpri-lo.
 */
export interface EstiloAceito { id: string; revisao: string; instrucoes: string | null }
/**
 * Pedido de resumo automático aceito na importação (SPEC
 * f6-estilo-padrao-e-selecao-resumos). Configuração e estilo ficam congelados
 * no escopo do trabalho pai e valem para os itens descobertos depois.
 */
export interface PedidoResumoImportacao { config: ConfigResumo; estilo: EstiloAceito }
const fonte = (s: Snapshot) => s.transcricao.segmentos.map(t => `[${(t.inicioMs / 1000).toFixed(1)}s] ${t.texto}`).join('\n');
const prompt = (s: Snapshot, texto: string) => s.instrucoes.replace(/\{(transcricao|titulo|canal|duracao)\}/g,
  (_, nome: string) => ({ transcricao: texto, titulo: s.video.titulo, canal: s.video.canalNome ?? '', duracao: String(s.video.duracaoSegundos ?? '') })[nome]!);
const limiteParte = (s: Snapshot) => s.config.contexto - s.config.maxSaida - tokensConservadores(prompt(s, '')) - 512;
const chaveResumo = (s: Snapshot) => [s.video.id, s.config.provedor, s.config.modelo, s.versao, s.revisao];

export class ServicoResumos {
  readonly configuracao: ConfiguracaoResumos;
  readonly cliente: ClienteProvedor;
  readonly #banco: Banco;
  readonly #trabalhos: RepositorioTrabalhos;
  readonly #videos: { porId(id: string): Promise<Video | null> };
  readonly #transcricoes: { porVideo(id: string): Promise<Transcricao | null> };
  readonly #ativos = new Map<string, number>();
  /** Prévia efêmera da geração (SPEC 2026-12-21, streaming visual): só memória. */
  readonly #previa: PreviaResumos;
  constructor(op: { banco: Banco; trabalhos: RepositorioTrabalhos; configuracao: ConfiguracaoResumos; cliente?: ClienteProvedor;
    videos: { porId(id: string): Promise<Video | null> }; transcricoes: { porVideo(id: string): Promise<Transcricao | null> };
    previa?: PreviaResumos }) {
    this.#banco = op.banco; this.#trabalhos = op.trabalhos; this.configuracao = op.configuracao;
    this.cliente = op.cliente ?? new ClienteProvedor();
    this.#previa = op.previa ?? criarPreviaResumos();
    this.#videos = op.videos;
    this.#transcricoes = op.transcricoes;
  }
  async #config(): Promise<ConfigResumo> {
    let c: ConfigResumo | null;
    try { c = await this.configuracao.obter(); }
    catch (erro) {
      // Arquivo salvo que a leitura atual recusa: mensagem de domínio, não de validação crua.
      throw new ErroDominio('configuracao_invalida', `A configuração de IA salva é inválida: ${erro instanceof Error ? erro.message : 'erro desconhecido'} Corrija em Configurações.`, 422);
    }
    if (!c) throw new ErroDominio('provedor_nao_configurado', 'Configure o provedor de resumos em Configurações antes de continuar.', 412);
    return c;
  }
  async testar() {
    const c = await this.#config();
    return this.cliente.testar(c, await this.configuracao.chave(c));
  }
  estilos() { return { estilos: listarEstilos(), contratoEstilos: CONTRATO_ESTILOS }; }
  #existente(s: Snapshot) {
    return this.#banco.db.prepare(`SELECT 1 FROM resumos WHERE video_id=? AND provedor=? AND modelo=? AND versao_prompt=? AND revisao_transcricao=? AND estado='pronto'`).get(...chaveResumo(s));
  }
  #snapshotDaFonte(c: ConfigResumo, video: Video, t: Transcricao, estilo: EstiloAceito) {
    const revisao = revisaoTranscricao(t);
    const metadados = { id: video.id, titulo: video.titulo, canalNome: video.canalNome, duracaoSegundos: video.duracaoSegundos };
    /*
     * Identidade de reuso. Personalizado mantém EXATAMENTE a fórmula anterior:
     * um resumo pronto feito com o mesmo comando continua sendo reutilizado
     * depois da migração. Um preset usa o prefixo `preset:` — o `versaoPrompt`
     * do Personalizado não aceita dois-pontos, então os dois nunca colidem.
     * A identidade é por vídeo, estilo e fonte: o hash das instruções entra
     * nela, então um pedido aceito com outro texto não reaproveita o resumo
     * de um texto diferente.
     *
     * "Raciocínio nos resumos" (SPEC 2026-12-21): a preferência só entra na
     * identidade quando é "desativar". Com "Padrão do provedor" a fórmula é a
     * anterior, byte a byte — os resumos já prontos continuam sendo
     * reutilizados depois da atualização — e um resumo feito sob uma
     * preferência nunca é reutilizado sob a outra.
     */
    const raciocinio = c.raciocinio === 'desativar' ? { raciocinio: 'desativar' as const } : {};
    const versao = estilo.instrucoes === null
      ? `${c.versaoPrompt}:${hash({ provedor: c.provedor, modelo: c.modelo, baseUrl: c.baseUrl, prompt: c.prompt, contexto: c.contexto, maxSaida: c.maxSaida, metadados, ...raciocinio }).slice(0, 16)}`
      : `preset:${estilo.id}:${estilo.revisao}:${hash({ instrucoes: estilo.instrucoes, provedor: c.provedor, modelo: c.modelo, baseUrl: c.baseUrl, contexto: c.contexto, maxSaida: c.maxSaida, metadados, ...raciocinio }).slice(0, 16)}`;
    const snapshot: Snapshot = { config: c, video: metadados, transcricao: t, revisao, versao,
      estilo: estilo.id, instrucoes: estilo.instrucoes ?? c.prompt, versaoId: null, novaVersao: false,
      assinatura: hash({ id: video.id, revisao, versao }), limiteChamadas: 1 };
    const partes = dividirTexto(fonte(snapshot), limiteParte(snapshot));
    snapshot.limiteChamadas = partes.length === 1 ? 1 : Math.min(100, partes.length * 2 + 4);
    return { snapshot, partes };
  }
  /**
   * `grupo` identifica o conjunto que este resumo forma com outros: `lote:<chave>`
   * para um pedido em lote e `auto:<raiz>` para os resumos automáticos de uma
   * importação. As notificações usam o grupo para dar uma única notícia pelo
   * conjunto, em vez de uma por vídeo (SPEC f7, item 3).
   */
  #enfileirar(s: Snapshot, youtubeId: string, grupo?: string): string {
    // Pedido comum equivalente reaproveita o trabalho ativo da mesma identidade.
    // "Gerar outra versão" é explícito: identidade nova, trabalho novo.
    if (!s.novaVersao) {
      const ativo = this.#banco.db.prepare("SELECT id FROM trabalhos WHERE tipo='gerar-resumo' AND estado IN ('na-fila','executando') AND json_extract(escopo,'$.assinatura')=? LIMIT 1").get(s.assinatura) as { id: string } | undefined;
      if (ativo) return ativo.id;
    }
    const id = this.#trabalhos.inserir('gerar-resumo', { videoId: s.video.id, titulo: `Resumo: ${s.video.titulo}`, assinatura: s.assinatura, estilo: s.estilo, ...(grupo ? { grupo } : {}) }, youtubeId);
    const agora = new Date().toISOString();
    s.versaoId = randomUUID();
    this.#banco.db.prepare('INSERT INTO resumos_execucoes VALUES(?,?,?,NULL,?)').run(id, s.video.id, JSON.stringify(s), agora);
    this.#banco.db.prepare(`INSERT INTO resumos_versoes
      (id,video_id,estilo,revisao_instrucoes,revisao_transcricao,provedor,modelo,texto,estado,erro,trabalho_id,criado_em,atualizado_em)
      VALUES(?,?,?,?,?,?,?,NULL,'pendente',NULL,?,?,?)`)
      .run(s.versaoId, s.video.id, s.estilo, s.versao, s.revisao, s.config.provedor, s.config.modelo, id, agora, agora);
    return id;
  }
  /**
   * Valida as opções de IA exigidas e congela o pedido no aceite da
   * importação. Estilo ausente = Personalizado (cliente antigo); ID explícito
   * inválido é recusado aqui, antes de o trabalho ser criado. Provedor sem
   * configuração ou sem chave também barra o aceite — a interface mostra o
   * motivo e deixa importar sem resumo.
   */
  async configurarAoImportar(estiloPedido?: unknown): Promise<PedidoResumoImportacao> {
    const estilo = obterEstilo(estiloPedido);
    const c = await this.#config();
    if (['openai', 'anthropic'].includes(c.provedor) && !await this.configuracao.chave(c)) {
      throw new ErroDominio('chave_ausente', 'Configure a chave do provedor ou desmarque a geração ao importar.', 412);
    }
    await this.#exigirSuporteRaciocinio(c);
    return { config: c, estilo: { id: estilo.id, revisao: estilo.revisao, instrucoes: estilo.instrucoes } };
  }
  /**
   * "Desativar raciocínio" exige contrato verificável no proxy (SPEC
   * 2026-12-21, §3.2): a verificação é leitura pura e acontece antes de criar
   * qualquer trabalho — nenhuma chamada de geração é feita para descobrir que
   * o destino não declara o contrato.
   */
  async #exigirSuporteRaciocinio(c: ConfigResumo): Promise<void> {
    if (c.raciocinio !== 'desativar') return;
    const suporte = await this.cliente.suporteRaciocinio(c, await this.configuracao.chave(c));
    if (!suporte.suportado) throw new ErroDominio('raciocinio_nao_suportado', suporte.mensagem, 409);
  }
  /**
   * Chamado dentro da transação que conclui a importação, com o que foi
   * aceito — não com a configuração atual. Trabalho persistido antes desta
   * entrega guardava a própria configuração em `resumoAutomatico`: continua
   * valendo como Personalizado.
   */
  enfileirarAoImportar(pedido: PedidoResumoImportacao | ConfigResumo, video: Video, t: Transcricao | null, grupo?: string): { trabalhoId?: string; mensagem?: string } {
    if (!t || t.estado !== 'pronta' || !t.segmentos.length) return { mensagem: 'Resumo não gerado: vídeo sem transcrição disponível.' };
    const aceito: PedidoResumoImportacao = 'config' in pedido
      ? pedido
      : { config: pedido, estilo: { id: ESTILO_PADRAO, revisao: pedido.versaoPrompt, instrucoes: null } };
    let s: Snapshot;
    try {
      s = this.#snapshotDaFonte(aceito.config, video, t, aceito.estilo).snapshot;
    } catch (e) {
      if (!(e instanceof ErroDominio)) throw e;
      return { mensagem: e.message };
    }
    if (this.#existente(s)) return { mensagem: 'O resumo desta versão já está pronto.' };
    return { trabalhoId: this.#enfileirar(s, video.youtubeId, grupo) };
  }
  async #preparar(entrada: unknown) {
    if (!entrada || typeof entrada !== 'object') throw new ErroValidacao('Informe videoIds.');
    const e = entrada as { videoIds?: unknown; estilo?: unknown; novaVersao?: unknown };
    const ids = e.videoIds;
    if (!Array.isArray(ids) || !ids.length || ids.length > 100 || ids.some(v => typeof v !== 'string' || !v || v.length > 200)) throw new ErroValidacao('Selecione de 1 a 100 vídeos válidos.');
    const estilo = obterEstilo(e.estilo);
    if (e.novaVersao !== undefined && typeof e.novaVersao !== 'boolean') throw new ErroValidacao('novaVersao deve ser verdadeiro ou falso.');
    const novaVersao = e.novaVersao === true;
    const c = await this.#config();
    const itens: ItemEstimativa[] = [], snapshots: Snapshot[] = [], identidades: unknown[] = [];
    for (const id of [...new Set(ids as string[])]) {
      const video = await this.#videos.porId(id);
      const t = await this.#transcricoes.porVideo(id);
      if (!video) throw new ErroNaoEncontrado('Um dos vídeos selecionados não existe mais. Atualize a Biblioteca.');
      const item: ItemEstimativa = { videoId: id, titulo: video.titulo, elegivel: false, motivo: null, existente: false, tokensEntrada: 0, tokensSaida: 0, partes: 0, chamadasMaximas: 0, custoEstimado: null };
      if (!t || t.estado !== 'pronta' || !t.segmentos.length) {
        item.motivo = 'Este vídeo não tem transcrição disponível.';
        identidades.push({ id, motivo: item.motivo }); itens.push(item); continue;
      }
      const revisao = revisaoTranscricao(t);
      try {
        const { snapshot: s, partes } = this.#snapshotDaFonte(c, video, t, estilo);
        s.novaVersao = novaVersao;
        // "Outra versão" nunca reutiliza: o pedido é justamente produzir uma nova.
        item.elegivel = true; item.existente = !novaVersao && Boolean(this.#existente(s)); item.partes = partes.length;
        item.chamadasMaximas = item.existente ? 0 : s.limiteChamadas * 3;
        item.tokensEntrada = item.existente ? 0 : 3 * (partes.length === 1 ? tokensConservadores(prompt(s, partes[0]!)) + 256 : c.contexto * s.limiteChamadas);
        item.tokensSaida = item.existente ? 0 : 3 * c.maxSaida * s.limiteChamadas;
        item.custoEstimado = item.existente ? 0 : c.precoEntrada === null || c.precoSaida === null ? null
          : (item.tokensEntrada * c.precoEntrada + item.tokensSaida * c.precoSaida) / 1_000_000;
        snapshots.push(s); identidades.push({ id, revisao, versao: s.versao, estilo: estilo.id, novaVersao, existente: item.existente });
      } catch (erro) {
        if (!(erro instanceof ErroDominio)) throw erro;
        item.motivo = erro.message; identidades.push({ id, revisao, estilo: estilo.id, novaVersao, erro: erro.codigo });
      }
      itens.push(item);
    }
    const totalCusto = itens.some(i => i.elegivel && i.custoEstimado === null) ? null : itens.reduce((n, i) => n + (i.custoEstimado ?? 0), 0);
    return { publica: { itens, totalCusto, moeda: 'USD', estilo: estilo.id, rotuloEstilo: estilo.rotulo,
      revisaoInstrucoes: snapshots[0]?.versao ?? null, novaVersao,
      raciocinio: c.raciocinio === 'desativar' ? 'desativar' : 'padrao',
      assinaturaEstimativa: hash({ config: c, estilo: estilo.id, novaVersao, identidades }),
      aviso: 'Estimativa conservadora por bytes UTF-8 e preços informados, incluindo até três tentativas HTTP. Não é cobrança exata. Reexecução após interrupção pode repetir chamadas ao provedor.' }, snapshots };
  }
  async estimar(entrada: unknown) { return (await this.#preparar(entrada)).publica; }

  async gerar(entrada: unknown) {
    const e = entrada as Record<string, unknown> | null;
    if (!e || e.confirmarCusto !== true || typeof e.assinaturaEstimativa !== 'string') throw new ErroValidacao('Confira e confirme a estimativa antes de gerar.');
    const chave = e.chaveRequisicao;
    if (typeof chave !== 'string' || !/^[\w-]{1,100}$/.test(chave)) throw new ErroValidacao('Informe chaveRequisicao válida (até 100 caracteres).');
    const { publica, snapshots } = await this.#preparar(entrada);
    const trabalhos: Array<{ id: string; videoId: string }> = [], reutilizados: string[] = [];
    const repetida = snapshots.length > 0 && snapshots.every(s => this.#banco.db.prepare('SELECT 1 FROM requisicoes_trabalho WHERE chave=?').get(`${chave}_${hash(s.video.id).slice(0, 16)}`));
    // Estilo, comando ou fonte que mudaram entre estimar e confirmar invalidam a estimativa.
    if (e.assinaturaEstimativa !== publica.assinaturaEstimativa && !repetida) throw new ErroDominio('estimativa_alterada', 'A configuração, o estilo ou o conteúdo mudou. Confira uma nova estimativa antes de gerar.', 409);
    if (!snapshots.length) throw new ErroValidacao('Nenhum vídeo selecionado tem transcrição que possa ser resumida.');
    const c = snapshots[0]!.config;
    const vaiChamar = !repetida && snapshots.some(s => s.novaVersao || !this.#existente(s));
    if (vaiChamar && ['openai', 'anthropic'].includes(c.provedor) && !await this.configuracao.chave(c)) throw new ErroDominio('chave_ausente', 'Configure a chave deste provedor antes de gerar.', 412);
    if (vaiChamar) await this.#exigirSuporteRaciocinio(c);
    for (const s of snapshots) {
      const chaveItem = `${chave}_${hash(s.video.id).slice(0, 16)}`;
      const jaSolicitado = this.#banco.db.prepare('SELECT 1 FROM requisicoes_trabalho WHERE chave=?').get(chaveItem);
      if (this.#existente(s) && !jaSolicitado && !s.novaVersao) { reutilizados.push(s.video.id); continue; }
      const id = this.#trabalhos.requisicao(chaveItem, 'gerar-resumo', { assinatura: s.assinatura, novaVersao: s.novaVersao }, () => {
        const video = this.#banco.db.prepare('SELECT youtube_id FROM videos WHERE id=?').get(s.video.id) as { youtube_id: string };
        return this.#enfileirar(s, video.youtube_id, `lote:${chave}`);
      });
      trabalhos.push({ id, videoId: s.video.id });
    }
    return { trabalhos, reutilizados, ignorados: publica.itens.filter(i => !i.elegivel).map(i => ({ videoId: i.videoId, motivo: i.motivo })) };
  }

  #snapshot(id: string): Snapshot {
    const linha = this.#banco.db.prepare('SELECT snapshot FROM resumos_execucoes WHERE trabalho_id=?').get(id) as { snapshot: string } | undefined;
    if (!linha) throw new ErroDominio('snapshot_ausente', 'A fonte desta geração não está mais disponível.', 409);
    const s = JSON.parse(linha.snapshot) as Snapshot;
    // Trabalho aceito antes da migração 7: sem estilo, sem versão e com o comando do Personalizado.
    return { ...s, estilo: s.estilo ?? ESTILO_PADRAO, instrucoes: s.instrucoes ?? s.config.prompt, versaoId: s.versaoId ?? null, novaVersao: s.novaVersao === true };
  }
  /**
   * Grava o resultado nas duas pontas, na mesma transação de quem chama:
   * a projeção legada `resumos` (que alimenta `tem_resumo`/`resumo_estado` e os
   * leitores antigos, sem nunca sobrescrever um pronto) e a versão. Versão
   * pronta é imutável — o banco recusa a alteração; aqui a escrita é condicionada
   * a `estado<>'pronto'` para o caso de uma execução obsoleta chegar atrasada.
   */
  #gravar(s: Snapshot, trabalhoId: string, estado: Resumo['estado'], texto: string | null, erro: string | null) {
    const agora = new Date().toISOString();
    this.#banco.db.prepare(`INSERT INTO resumos VALUES(?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(video_id,provedor,modelo,versao_prompt,revisao_transcricao)
      DO UPDATE SET texto=excluded.texto,estado=excluded.estado,erro=excluded.erro,atualizado_em=excluded.atualizado_em
      WHERE resumos.estado<>'pronto'`).run(...chaveResumo(s), texto, estado, erro, agora, agora);
    if (s.versaoId) {
      this.#banco.db.prepare(`UPDATE resumos_versoes SET texto=?,estado=?,erro=?,atualizado_em=? WHERE id=? AND estado<>'pronto'`).run(texto, estado, erro, agora, s.versaoId);
      return;
    }
    // Trabalho antigo retomado depois da migração: a versão nasce aqui, ligada ao snapshot.
    s.versaoId = randomUUID();
    this.#banco.db.prepare(`INSERT INTO resumos_versoes
      (id,video_id,estilo,revisao_instrucoes,revisao_transcricao,provedor,modelo,texto,estado,erro,trabalho_id,criado_em,atualizado_em)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(s.versaoId, s.video.id, s.estilo, s.versao, s.revisao, s.config.provedor, s.config.modelo, texto, estado, erro, trabalhoId, agora, agora);
    this.#banco.db.prepare(`UPDATE resumos_execucoes SET snapshot=json_set(snapshot,'$.versaoId',?) WHERE trabalho_id=?`).run(s.versaoId, trabalhoId);
  }
  marcarErro(r: RegistroTrabalho, erro: unknown) {
    try {
      const s = this.#snapshot(r.id);
      const mensagem = this.#trabalhos.registro(r.id).cancelamento ? 'Geração cancelada.' : erro instanceof ErroDominio ? erro.message : 'Falha interna na geração.';
      this.#gravar(s, r.id, 'erro', null, mensagem);
      // Diagnóstico técnico das chamadas que falharam (SPEC 2026-12-21, §3.4):
      // só metadados, no mesmo resultado do trabalho.
      const diagnostico = lerDiagnostico(erro);
      if (diagnostico.length) this.#banco.db.prepare('UPDATE trabalhos SET resultado=? WHERE id=?').run(JSON.stringify({ diagnostico }), r.id);
    } catch (e) { if (!(e instanceof ErroDominio && e.codigo === 'snapshot_ausente')) throw e; }
  }

  async processar(r: RegistroTrabalho, sinal: AbortSignal) {
    const s = this.#snapshot(r.id), c = s.config;
    if (!s.novaVersao && this.#existente(s)) {
      // Equivalente já pronto (corrida entre dois pedidos): conclui sem chamar o
      // provedor e sem deixar versão fantasma — só geração CONCLUÍDA é versão.
      this.#trabalhos.concluir(r, { videoId: s.video.id, reutilizado: true }, () => {
        if (s.versaoId) this.#banco.db.prepare(`DELETE FROM resumos_versoes WHERE id=? AND estado<>'pronto'`).run(s.versaoId);
      });
      return;
    }
    // A prévia acompanha o trabalho do começo ao fim e some com ele: terminar,
    // falhar ou cancelar limpa o que estava sendo mostrado.
    const previa = this.#previa;
    previa.iniciar(r.id, s.video.id);
    try {
      const grupo = `${c.provedor}:${c.baseUrl}`;
      while ((this.#ativos.get(grupo) ?? 0) >= c.concorrencia) {
        previa.etapa(r.id, 'Aguardando capacidade do provedor');
        this.#trabalhos.fase(r, 'Aguardando capacidade do provedor');
        await esperar(50, undefined, { signal: sinal });
      }
      const diagnosticos: DiagnosticoChamada[] = [];
      this.#ativos.set(grupo, (this.#ativos.get(grupo) ?? 0) + 1);
      try {
        const chave = await this.configuracao.chave(c);
        this.#trabalhos.conferirEGravar(r, () => this.#gravar(s, r.id, 'processando', null, null));
        const uso: UsoIA = { entrada: 0, saida: 0, chamadas: 0, aproximado: false };
        let chamadas = 0;
        const completar = async (texto: string, fase: string, info: { parte: number | null; total: number | null; final: boolean }) => {
          if (++chamadas > s.limiteChamadas) throw new ErroDominio('contexto_excedido', 'A redução excederia as chamadas aprovadas. Reveja contexto e limite de saída.', 422);
          this.#trabalhos.conferir(r);
          previa.chamada(r.id, { etapa: fase, ...info });
          let resultado: Awaited<ReturnType<ClienteProvedor['completar']>>;
          try {
            resultado = await this.cliente.completar(c, chave, prompt(s, texto), sinal,
              detalhe => this.#trabalhos.fase(r, `${fase} · ${detalhe}`),
              { chamada: chamadas, etapa: fase,
                aoDelta: delta => previa.delta(r.id, delta),
                aoIniciarTentativa: () => previa.reiniciar(r.id),
                aoSemFluxo: () => previa.semFluxo(r.id) });
          } catch (erro) {
            diagnosticos.push(...lerDiagnostico(erro));
            throw erro;
          }
          diagnosticos.push(resultado.diagnostico);
          uso.entrada += resultado.uso.entrada; uso.saida += resultado.uso.saida;
          uso.chamadas += resultado.uso.chamadas; uso.aproximado ||= resultado.uso.aproximado;
          // Sem `progresso` estimado: resumo não tem barra nem porcentagem
          // (SPEC 2026-12-21). O uso continua gravado na execução.
          this.#trabalhos.conferirEGravar(r, () => {
            this.#banco.db.prepare('UPDATE resumos_execucoes SET uso=? WHERE trabalho_id=?').run(JSON.stringify(uso), r.id);
          });
          return resultado.texto;
        };
        let texto = fonte(s), rodada = 0;
        const limite = limiteParte(s);
        while (tokensConservadores(texto) > limite) {
          const partes = dividirTexto(texto, limite), parciais: string[] = [];
          for (let i = 0; i < partes.length; i++) {
            parciais.push(await completar(partes[i]!, `Resumindo parte ${i + 1}/${partes.length}`, { parte: i + 1, total: partes.length, final: false }));
          }
          const reduzido = parciais.join('\n\n');
          if (tokensConservadores(reduzido) >= tokensConservadores(texto) || ++rodada > 8) throw new ErroDominio('contexto_excedido', 'As respostas parciais não reduziram o texto. Ajuste prompt, contexto e saída.', 422);
          texto = reduzido;
        }
        const final = await completar(texto, rodada ? 'Consolidando resumo' : 'Gerando resumo', { parte: null, total: null, final: true });
        this.#trabalhos.concluir(r, { videoId: s.video.id, provedor: c.provedor, modelo: c.modelo, estilo: s.estilo, versaoId: s.versaoId,
          raciocinio: c.raciocinio === 'desativar' ? 'desativar' : 'padrao', uso, diagnostico: diagnosticos }, () => this.#gravar(s, r.id, 'pronto', final, null));
      } catch (erro) {
        anexarDiagnostico(erro, diagnosticos);
        throw erro;
      } finally { this.#ativos.set(grupo, Math.max(0, (this.#ativos.get(grupo) ?? 1) - 1)); }
    } finally { previa.encerrar(r.id); }
  }

  /**
   * Versões do vídeo, mais recentes primeiro. Linhas legadas sem versão entram
   * como Personalizado com `id: null`: aparecem no histórico, mas não podem ser
   * fixadas na Biblioteca (não há identidade estável para validar o vínculo).
   */
  #versoes(videoId: string, revisaoAtual: string | null) {
    const selecionada = (this.#banco.db.prepare('SELECT versao_id FROM resumos_selecoes WHERE video_id=?').get(videoId) as { versao_id: string } | undefined)?.versao_id ?? null;
    const versoes = this.#banco.db.prepare(`SELECT id, video_id, estilo, revisao_instrucoes, revisao_transcricao, provedor, modelo,
      texto, estado, erro, trabalho_id, criado_em, atualizado_em FROM resumos_versoes WHERE video_id=?
      ORDER BY atualizado_em DESC, criado_em DESC, rowid DESC LIMIT 200`).all(videoId) as unknown as Array<Record<string, string | null>>;
    const legados = this.#banco.db.prepare(`SELECT r.video_id, r.versao_prompt, r.revisao_transcricao, r.provedor, r.modelo,
      r.texto, r.estado, r.erro, r.criado_em, r.atualizado_em FROM resumos r WHERE r.video_id=? AND ${CLAUSULA_LEGADO_SEM_VERSAO}
      ORDER BY r.atualizado_em DESC, r.criado_em DESC LIMIT 200`).all(videoId) as unknown as Array<Record<string, string | null>>;
    const item = (l: Record<string, string | null>, id: string | null, estilo: string) => ({
      id, videoId: l.video_id, estilo, rotuloEstilo: rotuloEstilo(estilo),
      revisaoInstrucoes: l.revisao_instrucoes ?? l.versao_prompt, revisaoTranscricao: l.revisao_transcricao,
      provedor: l.provedor, modelo: l.modelo, texto: l.texto, estado: l.estado, erro: l.erro,
      criadoEm: l.criado_em, atualizadoEm: l.atualizado_em, desatualizado: revisaoAtual !== l.revisao_transcricao,
      selecionada: id !== null && id === selecionada,
      // Trabalho que gerou (ou está gerando) esta versão: a interface usa o
      // id para acompanhar a prévia enquanto a versão está em andamento.
      trabalhoId: l.trabalho_id ?? null,
    });
    return [
      ...versoes.map(l => item(l, l.id ?? null, l.estilo ?? ESTILO_PADRAO)),
      ...legados.map(l => item(l, null, ESTILO_PADRAO)),
    ].sort((a, b) => (b.atualizadoEm ?? '').localeCompare(a.atualizadoEm ?? '') || (b.criadoEm ?? '').localeCompare(a.criadoEm ?? ''));
  }

  async historico(videoId: string) {
    if (!await this.#videos.porId(videoId)) throw new ErroNaoEncontrado('Vídeo não encontrado.');
    const atual = await this.#transcricoes.porVideo(videoId);
    const revisaoAtual = atual ? revisaoTranscricao(atual) : null;
    const linhas = this.#banco.db.prepare('SELECT * FROM resumos WHERE video_id=? ORDER BY atualizado_em DESC LIMIT 100').all(videoId) as unknown as Array<Record<string, string | null>>;
    const itens = linhas.map(l => ({ videoId: l.video_id, provedor: l.provedor, modelo: l.modelo, versaoPrompt: l.versao_prompt,
      revisaoTranscricao: l.revisao_transcricao, texto: l.texto, estado: l.estado, erro: l.erro,
      criadoEm: l.criado_em, atualizadoEm: l.atualizado_em, desatualizado: revisaoAtual !== l.revisao_transcricao }));
    const versoes = this.#versoes(videoId, revisaoAtual);
    const execucoes = this.#banco.db.prepare('SELECT trabalho_id,uso,criado_em FROM resumos_execucoes WHERE video_id=? ORDER BY criado_em DESC LIMIT 100').all(videoId) as unknown as Array<{ trabalho_id: string; uso: string | null; criado_em: string }>;
    return { itens, versoes, selecionada: versoes.find(v => v.selecionada)?.id ?? null,
      execucoes: execucoes.map(e => ({ trabalhoId: e.trabalho_id, uso: e.uso ? JSON.parse(e.uso) : null, criadoEm: e.criado_em })) };
  }

  /**
   * "Exibir na Biblioteca": fixa uma versão para o vídeo. O vínculo é validado
   * aqui — a versão precisa existir, ser do próprio vídeo e estar pronta.
   */
  async selecionar(videoId: string, versaoId: unknown) {
    if (!await this.#videos.porId(videoId)) throw new ErroNaoEncontrado('Vídeo não encontrado.');
    if (typeof versaoId !== 'string' || !/^[\w-]{1,80}$/.test(versaoId)) throw new ErroValidacao('Informe o identificador da versão.');
    const versao = this.#banco.db.prepare('SELECT id, video_id, estado FROM resumos_versoes WHERE id=?').get(versaoId) as { id: string; video_id: string; estado: string } | undefined;
    if (!versao) throw new ErroNaoEncontrado('Versão de resumo não encontrada.');
    if (versao.video_id !== videoId) throw new ErroValidacao('Esta versão pertence a outro vídeo.');
    if (versao.estado !== 'pronto') throw new ErroDominio('versao_nao_pronta', 'Só é possível exibir na Biblioteca uma versão pronta.', 409);
    const agora = new Date().toISOString();
    this.#banco.db.prepare(`INSERT INTO resumos_selecoes (video_id, versao_id, atualizado_em) VALUES(?,?,?)
      ON CONFLICT(video_id) DO UPDATE SET versao_id=excluded.versao_id, atualizado_em=excluded.atualizado_em`).run(videoId, versaoId, agora);
    return { videoId, versaoId, atualizadoEm: agora };
  }

  async limparSelecao(videoId: string) {
    if (!await this.#videos.porId(videoId)) throw new ErroNaoEncontrado('Vídeo não encontrado.');
    this.#banco.db.prepare('DELETE FROM resumos_selecoes WHERE video_id=?').run(videoId);
    return { videoId, versaoId: null };
  }
}
