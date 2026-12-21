/**
 * Notificações — regras puras e gancho da transição terminal
 * (SPEC f7-selecao-resultados-notificacoes, item 3).
 *
 * Nenhum serviço, modelo ou YouTube real: o banco é em memória e os
 * trabalhos são criados direto no repositório.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ContadoresTrabalho } from '@contextflow/compartilhado';
import { Banco } from '../../src/motor/src/persistencia/banco.ts';
import { ErroDominio } from '../../src/motor/src/nucleo/erros.ts';
import { RepositorioTrabalhos } from '../../src/motor/src/persistencia/repositorio-trabalhos.ts';
import { contadoresVazios } from '../../src/motor/src/modulos/trabalhos/classificacao.ts';
import { RepositorioNotificacoes } from '../../src/motor/src/modulos/notificacoes/repositorio.ts';
import { ServicoNotificacoes } from '../../src/motor/src/modulos/notificacoes/servico.ts';
import {
  TIPOS_POR_GRUPO, eventoDoGrupo, eventoDoTrabalho, grupoDoTipo, montarNotificacaoDeGrupo, montarNotificacaoDeTrabalho, motivoDaFalha,
  type TrabalhoEncerrado,
} from '../../src/motor/src/modulos/notificacoes/regras.ts';

const contadores = (p: Partial<ContadoresTrabalho>): ContadoresTrabalho => ({ ...contadoresVazios(), ...p });
const trabalho = (p: Partial<TrabalhoEncerrado>): TrabalhoEncerrado => ({
  id: 't1', tipo: 'importar-video', estado: 'concluido', erroCodigo: null, referencia: 'Vídeo de teste', videoId: 'v1', ...p,
});

function ambiente() {
  const banco = Banco.abrir({ arquivo: ':memory:' });
  banco.migrar();
  const repo = new RepositorioTrabalhos(banco);
  const notificacoes = new RepositorioNotificacoes(banco);
  const servico = new ServicoNotificacoes(notificacoes, repo);
  repo.definirObservadorTerminal(id => servico.registrarTerminal(id));
  const criar = (tipo: 'importar-video' | 'gerar-resumo', escopo: Record<string, unknown>, youtubeId: string | null = null, paiId: string | null = null) =>
    repo.inserir(tipo, escopo, youtubeId, paiId);
  /** Pega o próximo da fila como `dono` e o devolve em execução. */
  const pegar = (dono = 'dono') => {
    repo.lease(dono);
    const r = repo.claim(dono);
    assert.ok(r, 'fila devia ter um trabalho');
    return r;
  };
  /** Com dois na fila, a ordem do claim é arbitrária: devolve cada um pelo id. */
  const pegarDois = (a: string, b: string) => {
    const primeiro = pegar(), segundo = pegar();
    return { [a]: primeiro.id === a ? primeiro : segundo, [b]: primeiro.id === b ? primeiro : segundo } as Record<string, ReturnType<typeof pegar>>;
  };
  const listar = () => notificacoes.listar({ limite: 100, cursor: null }).itens;
  return { banco, repo, notificacoes, servico, criar, pegar, pegarDois, listar };
}

/* ------------------------------------------------------------------ regras */

test('regras: cada linha da tabela 3.3 dá o evento e o título correspondentes', () => {
  const casos: Array<[string, TrabalhoEncerrado, string, string]> = [
    ['vídeo concluído', trabalho({}), 'concluido', 'Importação concluída'],
    ['vídeo que já existia', trabalho({ classificacao: 'ja-existente' }), 'concluido', 'Já estava na Biblioteca'],
    ['vídeo atualizado', trabalho({ classificacao: 'atualizado' }), 'concluido', 'Importação concluída'],
    ['vídeo gravado sem legenda', trabalho({ estado: 'falhou', classificacao: 'sem-legenda', erroCodigo: 'sem_legenda' }), 'parcial', 'Vídeo importado sem legenda'],
    ['vídeo sem nada gravado', trabalho({ estado: 'falhou', videoId: null, erroCodigo: 'video_indisponivel' }), 'falhou', 'Falha na importação'],
    ['vídeo cancelado', trabalho({ estado: 'cancelado', videoId: null }), 'cancelado', 'Importação cancelada'],
    ['playlist sem ressalvas', trabalho({ tipo: 'importar-playlist', contadores: contadores({ total: 3, adicionados: 3 }) }), 'concluido', 'Playlist importada'],
    ['playlist com item sem legenda', trabalho({ tipo: 'importar-playlist', contadores: contadores({ total: 3, adicionados: 2, semLegenda: 1 }) }), 'parcial', 'Importação concluída com ressalvas'],
    ['lote com um item falho', trabalho({ tipo: 'importar-lote', estado: 'falhou', erroCodigo: 'itens_falharam', contadores: contadores({ total: 3, adicionados: 2, falhos: 1 }) }), 'parcial', 'Importação parcial'],
    ['playlist com todos os itens falhos', trabalho({ tipo: 'importar-playlist', estado: 'falhou', erroCodigo: 'itens_falharam', contadores: contadores({ total: 2, falhos: 2 }) }), 'falhou', 'Falha na importação'],
    ['playlist que falhou na descoberta', trabalho({ tipo: 'importar-playlist', estado: 'falhou', erroCodigo: 'playlist_ilegivel' }), 'falhou', 'Falha na importação'],
    ['playlist cancelada', trabalho({ tipo: 'importar-playlist', estado: 'cancelado', contadores: contadores({ total: 5, adicionados: 1, cancelados: 4 }) }), 'cancelado', 'Importação cancelada'],
    ['resumo concluído', trabalho({ tipo: 'gerar-resumo' }), 'concluido', 'Resumo concluído'],
    ['resumo que falhou', trabalho({ tipo: 'gerar-resumo', estado: 'falhou', erroCodigo: 'rate_limit' }), 'falhou', 'Falha ao gerar resumo'],
    ['resumo cancelado', trabalho({ tipo: 'gerar-resumo', estado: 'cancelado' }), 'cancelado', 'Geração cancelada'],
  ];
  for (const [nome, t, evento, titulo] of casos) {
    const n = montarNotificacaoDeTrabalho('chave', t);
    assert.equal(n.evento, evento, nome);
    assert.equal(n.titulo, titulo, nome);
    assert.equal(n.tipo, t.tipo === 'importar-playlist' ? 'playlist' : t.tipo === 'importar-lote' ? 'lote' : t.tipo === 'gerar-resumo' ? 'resumo' : 'importacao', nome);
    assert.equal(n.chave, 'chave');
  }
  assert.equal(eventoDoTrabalho(trabalho({ tipo: 'importar-lote' })), 'concluido');
});

test('regras: a descrição do playlist/lote traz os contadores (SPEC f8, fatia 3)', () => {
  const parcial = montarNotificacaoDeTrabalho('k', trabalho({
    tipo: 'importar-playlist', estado: 'falhou', erroCodigo: 'itens_falharam', referencia: 'Playlist fixture',
    contadores: contadores({ total: 10, adicionados: 6, atualizados: 1, jaExistentes: 1, semLegenda: 1, falhos: 1 }),
  }));
  assert.equal(parcial.descricao, 'A importação da playlist terminou com ressalvas: 10 vídeos — 6 adicionados, 1 já existia, 1 atualizado, 1 falhou; 1 sem legenda.');
  assert.equal(parcial.detalhe, 'Alguns itens falharam.');
  assert.equal(parcial.videoId, 'v1', 'o vídeo do trabalho é repassado; o serviço decide se há vídeo');
  const total = montarNotificacaoDeTrabalho('k', trabalho({
    tipo: 'importar-lote', estado: 'falhou', erroCodigo: 'itens_falharam',
    contadores: contadores({ total: 2, falhos: 2 }),
  }));
  assert.equal(total.descricao, 'A importação do lote não pôde ser concluída: 2 vídeos — 2 falharam.');
  const cancelada = montarNotificacaoDeTrabalho('k', trabalho({
    tipo: 'importar-playlist', estado: 'cancelado', contadores: contadores({ total: 5, adicionados: 1, cancelados: 4 }),
  }));
  assert.equal(cancelada.descricao, 'A importação da playlist foi cancelada: 1 de 5 vídeos está na Biblioteca.');
  assert.equal(cancelada.detalhe, null);
});

test('regras: os contadores aparecem na ordem do pedido e só quando maiores que zero', () => {
  const semRessalva = montarNotificacaoDeTrabalho('k', trabalho({
    tipo: 'importar-playlist', contadores: contadores({ total: 4, adicionados: 2, jaExistentes: 1, atualizados: 1 }),
  }));
  assert.equal(semRessalva.evento, 'concluido');
  assert.equal(semRessalva.descricao, 'A importação da playlist terminou: 4 vídeos — 2 adicionados, 1 já existia, 1 atualizado.');
  const soExistentes = montarNotificacaoDeTrabalho('k', trabalho({
    tipo: 'importar-lote', contadores: contadores({ total: 3, jaExistentes: 3 }),
  }));
  assert.equal(soExistentes.descricao, 'A importação do lote terminou: 3 vídeos — 3 já existiam.');
  const soRessalva = montarNotificacaoDeTrabalho('k', trabalho({
    tipo: 'importar-lote', contadores: contadores({ total: 2, adicionados: 1, semLegenda: 1 }),
  }));
  assert.equal(soRessalva.evento, 'parcial');
  assert.equal(soRessalva.descricao, 'A importação do lote terminou com ressalvas: 2 vídeos — 1 adicionado; 1 sem legenda.');
  // Sem contadores (playlist que falhou na descoberta): o texto não inventa número.
  const semContadores = montarNotificacaoDeTrabalho('k', trabalho({ tipo: 'importar-playlist', estado: 'falhou', erroCodigo: 'playlist_ilegivel' }));
  assert.equal(semContadores.descricao, 'A importação da playlist não pôde ser concluída.');
});

test('regras: vídeo que já estava na Biblioteca não é anunciado como adicionado', () => {
  const jaExistente = montarNotificacaoDeTrabalho('k', trabalho({ classificacao: 'ja-existente' }));
  assert.equal(jaExistente.evento, 'concluido');
  assert.equal(jaExistente.titulo, 'Já estava na Biblioteca');
  assert.equal(jaExistente.descricao, 'O vídeo já estava na Biblioteca. Nenhum vídeo novo foi adicionado.');
  assert.equal(jaExistente.detalhe, null);
  assert.equal(jaExistente.videoId, 'v1', 'a ação "Abrir vídeo" continua: o vídeo está na Biblioteca');

  const atualizado = montarNotificacaoDeTrabalho('k', trabalho({ classificacao: 'atualizado' }));
  assert.equal(atualizado.titulo, 'Importação concluída');
  assert.equal(atualizado.descricao, 'O vídeo já estava na Biblioteca e foi atualizado.');

  const adicionado = montarNotificacaoDeTrabalho('k', trabalho({ classificacao: 'adicionado' }));
  assert.equal(adicionado.titulo, 'Importação concluída');
  assert.equal(adicionado.descricao, 'O vídeo foi importado para a Biblioteca.');

  // A classificação só muda o texto da conclusão: sem legenda e falha continuam como eram.
  const semLegenda = montarNotificacaoDeTrabalho('k', trabalho({ estado: 'falhou', classificacao: 'sem-legenda', erroCodigo: 'sem_legenda' }));
  assert.equal(semLegenda.titulo, 'Vídeo importado sem legenda');
});

test('regras: grupos das notificações — importações reúne vídeo, playlist e lote', () => {
  assert.equal(grupoDoTipo('importacao'), 'importacoes');
  assert.equal(grupoDoTipo('playlist'), 'importacoes');
  assert.equal(grupoDoTipo('lote'), 'importacoes');
  assert.equal(grupoDoTipo('resumo'), 'resumos');
  assert.deepEqual([...TIPOS_POR_GRUPO.importacoes], ['importacao', 'playlist', 'lote']);
  assert.deepEqual([...TIPOS_POR_GRUPO.resumos], ['resumo']);
});

test('regras: grupo de resumos — evento pela mistura e texto com contagens', () => {
  const base = { chave: 'grupo:lote:x', automatico: false, trabalhoId: 't1', videoId: null, referencia: 'Resumos de 3 vídeos', erroCodigo: null };
  assert.equal(eventoDoGrupo({ total: 3, concluidos: 3, falhos: 0, cancelados: 0 }), 'concluido');
  assert.equal(eventoDoGrupo({ total: 3, concluidos: 2, falhos: 1, cancelados: 0 }), 'parcial');
  assert.equal(eventoDoGrupo({ total: 3, concluidos: 2, falhos: 0, cancelados: 1 }), 'parcial');
  assert.equal(eventoDoGrupo({ total: 3, concluidos: 0, falhos: 3, cancelados: 0 }), 'falhou');
  assert.equal(eventoDoGrupo({ total: 3, concluidos: 0, falhos: 0, cancelados: 3 }), 'cancelado');
  assert.equal(eventoDoGrupo({ total: 3, concluidos: 0, falhos: 1, cancelados: 2 }), 'parcial');

  const ok = montarNotificacaoDeGrupo({ ...base, total: 3, concluidos: 3, falhos: 0, cancelados: 0 });
  assert.equal(ok.titulo, 'Resumos concluídos');
  assert.equal(ok.descricao, 'Os 3 resumos foram gerados.');
  const parcial = montarNotificacaoDeGrupo({ ...base, total: 3, concluidos: 2, falhos: 1, cancelados: 0, erroCodigo: 'rate_limit' });
  assert.equal(parcial.titulo, 'Resumos concluídos parcialmente');
  assert.equal(parcial.descricao, '2 resumos de 3 foram gerados; 1 falhou.');
  assert.equal(parcial.detalhe, 'O provedor limitou as solicitações.');
  const automaticos = montarNotificacaoDeGrupo({ ...base, automatico: true, total: 2, concluidos: 2, falhos: 0, cancelados: 0 });
  assert.equal(automaticos.titulo, 'Resumos automáticos concluídos');
  assert.equal(automaticos.descricao, 'Os 2 resumos automáticos foram gerados.');
  // Grupo de um lê como resumo de um vídeo.
  const um = montarNotificacaoDeGrupo({ ...base, total: 1, concluidos: 1, falhos: 0, cancelados: 0, videoId: 'v9' });
  assert.equal(um.titulo, 'Resumo concluído');
  assert.equal(um.videoId, 'v9');
});

test('regras: o motivo vem do catálogo e a identificação é limitada', () => {
  assert.equal(motivoDaFalha('video_indisponivel', 'importacao'), 'O vídeo não está disponível.');
  assert.equal(motivoDaFalha('codigo_desconhecido', 'importacao'), 'Não foi possível concluir a importação.');
  assert.equal(motivoDaFalha('codigo_desconhecido', 'resumo'), 'Não foi possível concluir a geração do resumo.');
  assert.equal(motivoDaFalha(null, 'resumo'), null);
  const longa = 'x'.repeat(500);
  const n = montarNotificacaoDeTrabalho('k', trabalho({ estado: 'falhou', erroCodigo: 'video_indisponivel', referencia: longa }));
  assert.equal(n.referencia.length, 200);
  assert.ok(n.referencia.endsWith('…'));
  assert.ok(!n.descricao.includes(longa) && !n.detalhe!.includes(longa));
});

/* ------------------------------------------------------- gancho e serviço */

test('gancho: só a transição terminal chama o observador, uma vez, na mesma transação', () => {
  const { banco, repo, criar, pegar } = ambiente();
  const chamadas: string[] = [];
  repo.definirObservadorTerminal(id => {
    chamadas.push(id);
    // O observador vê o estado final dentro da transação.
    assert.equal(repo.registro(id).estado, 'concluido');
  });
  try {
    const id = criar('importar-video', { url: 'https://youtu.be/aaaaaaaaaaa' }, 'aaaaaaaaaaa');
    repo.lease('dono');
    const r = repo.claim('dono')!;
    repo.fase(r, 'inspecionando');
    repo.fase(r, 'baixando-legenda');
    assert.deepEqual(chamadas, [], 'fase e progresso não notificam');

    repo.concluir(r, { video: { id: 'v1', titulo: 'Vídeo' }, transcricao: { estado: 'pronta' }, efeito: 'adicionado' });
    assert.deepEqual(chamadas, [id]);
    // Já terminal: concluir de novo é recusado e falhar não faz nada.
    assert.throws(() => repo.concluir(r, {}));
    repo.falhar(r, new Error('tarde demais'));
    assert.deepEqual(chamadas, [id], 'trabalho terminal não notifica de novo');
  } finally { banco.fechar(); }
});

test('gancho: se o observador falha, a transição terminal é desfeita por inteiro', () => {
  const { banco, repo, criar, pegar } = ambiente();
  try {
    const id = criar('importar-video', { url: 'https://youtu.be/aaaaaaaaaaa' }, 'aaaaaaaaaaa');
    const r = pegar();
    repo.definirObservadorTerminal(() => { throw new Error('falha ao notificar'); });
    assert.throws(() => repo.concluir(r, { video: { id: 'v1' } }), /falha ao notificar/);
    assert.equal(repo.registro(id).estado, 'executando', 'sem notificação, sem estado final');
    assert.equal(repo.detalhe(id).finalizadoEm, null);
  } finally { banco.fechar(); }
});

test('serviço: trabalho raiz notifica uma vez; item de playlist/lote nunca notifica', () => {
  const { banco, repo, criar, pegarDois, listar } = ambiente();
  try {
    const pai = criar('importar-video', { url: 'https://youtu.be/aaaaaaaaaaa' }, 'aaaaaaaaaaa');
    const filho = criar('importar-video', { url: 'https://youtu.be/bbbbbbbbbbb' }, 'bbbbbbbbbbb', pai);
    const { [pai]: rPai, [filho]: rFilho } = pegarDois(pai, filho);
    repo.concluir(rFilho!, { video: { id: 'v-filho', titulo: 'Item' }, transcricao: { estado: 'pronta' }, efeito: 'adicionado' });
    assert.equal(listar().length, 0, 'item não notifica');

    repo.concluir(rPai!, { video: { id: 'v-pai', titulo: 'Vídeo raiz' }, transcricao: { estado: 'pronta' }, efeito: 'adicionado' });
    const itens = listar();
    assert.equal(itens.length, 1);
    assert.equal(itens[0]!.evento, 'concluido');
    assert.equal(itens[0]!.trabalhoId, pai);
    assert.equal(itens[0]!.referencia, 'Vídeo raiz');
    assert.equal(itens[0]!.lida, false);
    assert.equal(itens[0]!.videoDisponivel, false, 'o vídeo não está na Biblioteca deste banco');
    assert.equal(itens[0]!.trabalhoDisponivel, true);
    assert.equal((itens[0] as unknown as Record<string, unknown>).chave, undefined, 'a chave interna não sai na API');
  } finally { banco.fechar(); }
});

test('serviço: vídeo gravado sem legenda é parcial e não copia a mensagem bruta', () => {
  const { banco, repo, criar, pegar, listar } = ambiente();
  try {
    criar('importar-video', { url: 'https://youtu.be/aaaaaaaaaaa' }, 'aaaaaaaaaaa');
    const r = pegar();
    repo.concluir(r, { video: { id: 'v1', titulo: 'Vídeo' }, transcricao: { estado: 'indisponivel' } }, undefined,
      { codigo: 'sem_legenda', mensagem: 'MENSAGEM-BRUTA: a legenda não existe.', status: 502 });
    const [n] = listar();
    assert.equal(n!.evento, 'parcial');
    assert.equal(n!.titulo, 'Vídeo importado sem legenda');
    assert.equal(n!.detalhe, 'Não foi possível obter a legenda.');
    assert.ok(!JSON.stringify(n).includes('MENSAGEM-BRUTA'));
  } finally { banco.fechar(); }
});

test('serviço: grupo de resumos notifica uma vez, quando o último termina; repetido depois avisa sozinho', () => {
  const { banco, repo, notificacoes, criar, pegar, pegarDois, listar } = ambiente();
  try {
    const a = criar('gerar-resumo', { videoId: 'v1', titulo: 'Resumo: A', grupo: 'lote:req1' });
    const b = criar('gerar-resumo', { videoId: 'v2', titulo: 'Resumo: B', grupo: 'lote:req1' });
    const { [a]: ra, [b]: rb } = pegarDois(a, b);
    repo.concluir(rb!, { videoId: 'v2' });
    assert.equal(listar().length, 0, 'o primeiro a terminar ainda não notifica');

    repo.falhar(ra!, new ErroDominio('rate_limit', 'O provedor limitou as solicitações.', 429));
    const itens = listar();
    assert.equal(itens.length, 1);
    const [grupo] = itens;
    assert.equal(grupo!.titulo, 'Resumos concluídos parcialmente');
    assert.equal(grupo!.descricao, '1 resumo de 2 foi gerado; 1 falhou.');
    assert.equal(grupo!.detalhe, 'O provedor limitou as solicitações.');
    assert.equal(grupo!.trabalhoId, a, 'o vínculo é o primeiro trabalho do grupo');
    assert.equal(grupo!.videoId, null, 'grupo com vários vídeos não aponta para um vídeo');

    // O usuário remove a notificação do grupo e repete o trabalho que falhou:
    // é uma nova transição terminal e avisa sozinha, sem refazer a do grupo.
    notificacoes.limpar();
    repo.repetir(a, 'repetir-a');
    const repetido = pegar();
    assert.equal(repetido.id, a);
    repo.concluir(repetido, { videoId: 'v1' });
    const depois = listar();
    assert.equal(depois.length, 1);
    assert.equal(depois[0]!.titulo, 'Resumo concluído');
    assert.equal(depois[0]!.trabalhoId, a);
    assert.equal(depois[0]!.videoId, 'v1');
  } finally { banco.fechar(); }
});

test('serviço: resumo sem grupo e resumo de grupo de um notificam como resumo de um vídeo', () => {
  const { banco, repo, criar, pegarDois, listar } = ambiente();
  try {
    const solto = criar('gerar-resumo', { videoId: 'v1', titulo: 'Resumo: A' });
    const agrupado = criar('gerar-resumo', { videoId: 'v2', titulo: 'Resumo: B', grupo: 'auto:raiz1' });
    const { [solto]: rs, [agrupado]: rg } = pegarDois(solto, agrupado);
    repo.concluir(rs!, { videoId: 'v1' });
    repo.falhar(rg!, new ErroDominio('provedor_indisponivel', 'O provedor está indisponível.', 502));
    const itens = listar();
    assert.deepEqual(itens.map(n => [n.titulo, n.evento, n.videoId, n.detalhe]).sort(), [
      ['Falha ao gerar resumo', 'falhou', 'v2', 'O provedor está indisponível.'],
      ['Resumo concluído', 'concluido', 'v1', null],
    ]);
  } finally { banco.fechar(); }
});

test('serviço: repetir um trabalho que termina de novo cria uma nova notificação', () => {
  const { banco, repo, criar, pegar, listar } = ambiente();
  try {
    const id = criar('importar-video', { url: 'https://youtu.be/aaaaaaaaaaa' }, 'aaaaaaaaaaa');
    repo.falhar(pegar(), new ErroDominio('video_indisponivel', 'Este vídeo não está disponível.', 502));
    // Só trabalho falho, cancelado ou sem legenda pode ser repetido.
    repo.repetir(id, 'repetir-1');
    const repetido = pegar();
    assert.equal(repetido.id, id);
    repo.concluir(repetido, { video: { id: 'v1', titulo: 'Vídeo' }, transcricao: { estado: 'pronta' }, efeito: 'adicionado' });
    const itens = listar();
    assert.equal(itens.length, 2);
    assert.deepEqual(itens.map(n => [n.trabalhoId, n.evento]), [[id, 'concluido'], [id, 'falhou']]);
    assert.notEqual(itens[0]!.id, itens[1]!.id);
    // A chave única do banco é a garantia contra repetição da mesma transição.
    assert.equal(notificacoesDoBanco(banco).filter(c => c.startsWith(`trabalho:${id}:`)).length, 2);
  } finally { banco.fechar(); }
});

test('repositório: chave repetida é recusada; paginação por cursor não repete nem perde itens', () => {
  const { banco, notificacoes } = ambiente();
  try {
    const nova = { chave: 'k1', tipo: 'importacao' as const, evento: 'concluido' as const, trabalhoId: null, videoId: null, titulo: 'T', descricao: 'D', referencia: 'R', detalhe: null };
    const id = notificacoes.inserir(nova);
    assert.ok(id);
    assert.equal(notificacoes.inserir(nova), null, 'a mesma chave não cria a segunda');
    assert.equal(notificacoes.total(), 1);
    for (let i = 0; i < 24; i++) assert.ok(notificacoes.inserir({ ...nova, chave: `k${i + 2}`, referencia: `R${i}` }));
    const p1 = notificacoes.listar({ limite: 20, cursor: null });
    assert.equal(p1.itens.length, 20);
    assert.ok(p1.proximoCursor);
    const p2 = notificacoes.listar({ limite: 20, cursor: p1.proximoCursor });
    assert.equal(p2.itens.length, 5);
    assert.equal(p2.proximoCursor, null);
    const ids = [...p1.itens, ...p2.itens].map(n => n.id);
    assert.equal(new Set(ids).size, 25);
    assert.equal(notificacoes.contarNaoLidas(), 25);
    assert.equal(notificacoes.marcarLida(id), true);
    assert.equal(notificacoes.marcarLida('inexistente'), false);
    assert.equal(notificacoes.contarNaoLidas(), 24);
    assert.equal(notificacoes.obter(id)!.lida, true);
    assert.equal(notificacoes.remover(id), true);
    assert.equal(notificacoes.remover(id), false);
    assert.equal(notificacoes.limpar(), 24);
    assert.equal(notificacoes.total(), 0);
  } finally { banco.fechar(); }
});

test('repositório: filtro por grupo e não lidas por grupo (SPEC f8, fatia 3)', () => {
  const { banco, notificacoes } = ambiente();
  try {
    const base = { evento: 'concluido' as const, trabalhoId: null, videoId: null, titulo: 'T', descricao: 'D', referencia: 'R', detalhe: null };
    const video = notificacoes.inserir({ ...base, chave: 'v', tipo: 'importacao' })!;
    const playlist = notificacoes.inserir({ ...base, chave: 'p', tipo: 'playlist' })!;
    const lote = notificacoes.inserir({ ...base, chave: 'l', tipo: 'lote' })!;
    const resumo = notificacoes.inserir({ ...base, chave: 'r', tipo: 'resumo' })!;
    const resumoLido = notificacoes.inserir({ ...base, chave: 'r2', tipo: 'resumo' })!;
    assert.equal(notificacoes.marcarLida(resumoLido), true);

    const todas = notificacoes.listar({ limite: 20, cursor: null });
    assert.deepEqual(todas.itens.map(n => n.id).sort(), [video, playlist, lote, resumo, resumoLido].sort());
    const importacoes = notificacoes.listar({ limite: 20, cursor: null, grupo: 'importacoes' });
    assert.deepEqual(importacoes.itens.map(n => n.id).sort(), [video, playlist, lote].sort());
    const resumos = notificacoes.listar({ limite: 20, cursor: null, grupo: 'resumos' });
    assert.deepEqual(resumos.itens.map(n => n.id).sort(), [resumo, resumoLido].sort());
    assert.equal(importacoes.proximoCursor, null);

    assert.equal(notificacoes.contarNaoLidas(), 4);
    assert.deepEqual(notificacoes.contarNaoLidasPorGrupo(), { importacoes: 3, resumos: 1 });

    // Paginação dentro do filtro: o cursor é o último item do grupo.
    const p1 = notificacoes.listar({ limite: 2, cursor: null, grupo: 'importacoes' });
    assert.equal(p1.itens.length, 2);
    assert.equal(p1.proximoCursor, p1.itens.at(-1)!.id);
    const p2 = notificacoes.listar({ limite: 2, cursor: p1.proximoCursor, grupo: 'importacoes' });
    assert.equal(p2.itens.length, 1);
    assert.equal(p2.proximoCursor, null);
    assert.deepEqual([...p1.itens, ...p2.itens].map(n => n.id).sort(), [video, playlist, lote].sort());

    // Ler e remover mudam a contagem do grupo.
    assert.equal(notificacoes.marcarLida(video), true);
    assert.deepEqual(notificacoes.contarNaoLidasPorGrupo(), { importacoes: 2, resumos: 1 });
    assert.equal(notificacoes.remover(resumo), true);
    assert.deepEqual(notificacoes.contarNaoLidasPorGrupo(), { importacoes: 2, resumos: 0 });
    assert.equal(notificacoes.limpar(), 4);
    assert.deepEqual(notificacoes.contarNaoLidasPorGrupo(), { importacoes: 0, resumos: 0 });
  } finally { banco.fechar(); }
});

function notificacoesDoBanco(banco: Banco): string[] {
  return (banco.db.prepare('SELECT chave FROM notificacoes').all() as unknown as { chave: string }[]).map(l => l.chave);
}
