import { numerosDoLote, terminados } from './resultados-importacao.js';

/** Rótulos das fases que o motor informa em `trabalho.fase`. */
export const FASES = {
  aguardando: 'Aguardando',
  metadados: 'Buscando metadados',
  legenda: 'Buscando legenda',
  gravacao: 'Salvando',
  descobrindo: 'Lendo playlist',
  'aguardando-itens': 'Processando itens',
  finalizado: 'Finalizado',
};

/** Tempo que a faixa guarda os números finais de um lote depois de ele terminar. */
const PERMANENCIA_MS = 6000;
const LOTES = ['importar-playlist', 'importar-lote'];
const TERMINAIS = ['concluido', 'falhou', 'cancelado'];
const SITUACAO_FINAL = { concluido: 'concluído', falhou: 'falhou', cancelado: 'cancelado' };

const lotesNaFaixa = new Map(); // trabalhoId -> último retrato visto ativo
const recentes = new Map();     // trabalhoId -> { trabalho, expiraEm }
let ultimoRetrato = null;       // { $, ativos, todos } do último desenho
let timerExpiracao = null;

/**
 * A fila de trabalhos deixa de ser consultada quando nada está ativo, então o
 * ciclo que apaga os lotes terminados não volta a rodar. Um temporizador
 * próprio garante que a faixa saia depois da permanência.
 */
function agendarExpiracao() {
  if (timerExpiracao !== null) return;
  timerExpiracao = setTimeout(() => {
    timerExpiracao = null;
    if (!ultimoRetrato) return;
    const agora = Date.now();
    for (const [id, recente] of recentes) if (recente.expiraEm <= agora) recentes.delete(id);
    desenharAtividadeBiblioteca(ultimoRetrato.$, ultimoRetrato.ativos, ultimoRetrato.todos);
    if (recentes.size) agendarExpiracao();
  }, PERMANENCIA_MS + 100);
}

/**
 * Faixa de atividade na Biblioteca.
 *
 * Mostra só o que está de fato na fila ou executando. O progresso vem de
 * `contadores` (itens concluídos / total) ou de `progresso` quando o motor
 * calcula — nunca de uma animação nossa. Sem número confiável, a barra é
 * indeterminada e o texto diz "aguardando"/"processando".
 *
 * SPEC f8, fatia 1: playlist e lote mostram os números do lote ("3 de 6
 * importados, 1 já existia") e, quando o lote termina, a faixa guarda o
 * resultado final por alguns segundos — sem isso o usuário nunca veria o
 * desfecho. `todos` traz os trabalhos acompanhados, inclusive os terminais.
 */
export function desenharAtividadeBiblioteca($, ativos, todos = []) {
  const faixa = $('#atividade-biblioteca');
  if (!faixa) return;

  const agora = Date.now();
  ultimoRetrato = { $, ativos, todos };
  const idsAtivos = new Set(ativos.map((t) => t.id));
  for (const id of [...lotesNaFaixa.keys()]) {
    if (idsAtivos.has(id)) continue;
    lotesNaFaixa.delete(id);
    const final = (todos ?? []).find((t) => t.id === id);
    if (final && TERMINAIS.includes(final.estado) && Number(final.contadores?.total ?? 0) > 0) {
      recentes.set(id, { trabalho: final, expiraEm: agora + PERMANENCIA_MS });
    }
  }
  for (const trabalho of ativos) {
    if (LOTES.includes(trabalho.tipo)) lotesNaFaixa.set(trabalho.id, trabalho);
    recentes.delete(trabalho.id);
  }
  for (const [id, recente] of recentes) if (recente.expiraEm <= agora) recentes.delete(id);
  if (recentes.size) agendarExpiracao();

  const linhas = [
    ...ativos.slice(0, 3).map((trabalho) => desenharItem(trabalho, true)),
    ...[...recentes.values()].map((recente) => desenharItem(recente.trabalho, false)),
  ];
  if (!linhas.length) {
    faixa.hidden = true;
    faixa.replaceChildren();
    return;
  }
  faixa.hidden = false;
  faixa.replaceChildren();

  if (ativos.length) {
    const rotulo = document.createElement('span');
    rotulo.className = 'faixa-atividade-rotulo';
    rotulo.textContent = ativos.length === 1
      ? '1 tarefa na biblioteca'
      : `${ativos.length} tarefas na biblioteca`;
    faixa.append(rotulo);
  }

  for (const linha of linhas) faixa.append(linha);

  if (ativos.length > 3) {
    const resto = document.createElement('span');
    resto.className = 'faixa-atividade-resto';
    resto.textContent = `+${ativos.length - 3} em Importações`;
    faixa.append(resto);
  }
}

function desenharItem(trabalho, ativo) {
  const item = document.createElement('span');
  item.className = 'faixa-atividade-item';
  item.dataset.estado = trabalho.estado;

  const nome = document.createElement('span');
  nome.className = 'faixa-atividade-nome';
  nome.textContent = trabalho.titulo ?? trabalho.tipo;

  const situacao = document.createElement('span');
  situacao.className = 'faixa-atividade-situacao';
  // "Na fila" e "executando" são estados diferentes e o usuário precisa
  // saber qual é: um trabalho na fila não começou, um executando já está
  // consumindo rede.
  // Resumo: sem barra e sem porcentagem em lugar nenhum (SPEC 2026-12-21);
  // a faixa da Biblioteca só diz que há uma geração em andamento.
  const resumo = trabalho.tipo === 'gerar-resumo';
  situacao.textContent = ativo
    ? (trabalho.estado === 'na-fila'
      ? 'aguardando na fila'
      : resumo ? 'gerando resumo' : (FASES[trabalho.fase] ?? 'processando').toLowerCase())
    : (SITUACAO_FINAL[trabalho.estado] ?? 'finalizado');

  // Progresso real: `progresso` (0–1) quando existe, senão contadores de
  // itens. Sem nenhum dos dois, indeterminado. Enquanto a playlist está
  // sendo lida o total não é conhecido: itens encontrados, sem percentual.
  const c = trabalho.contadores ?? {};
  const totalItens = Number(c.total ?? 0);
  const lendo = trabalho.descoberto === false;
  const feitos = terminados(c);
  const fracao = lendo ? null
    : typeof trabalho.progresso === 'number'
      ? Math.min(1, Math.max(0, trabalho.progresso))
      : totalItens > 0 ? Math.min(1, feitos / totalItens) : null;

  if (resumo) {
    item.append(nome, situacao);
    return item;
  }

  const barra = document.createElement('span');
  barra.className = 'faixa-atividade-barra';
  barra.setAttribute('role', 'progressbar');
  barra.setAttribute('aria-label', `Progresso de ${nome.textContent}`);
  if (fracao === null) {
    barra.dataset.indeterminada = 'sim';
    barra.removeAttribute('aria-valuenow');
  } else {
    barra.setAttribute('aria-valuemin', '0');
    barra.setAttribute('aria-valuemax', '100');
    barra.setAttribute('aria-valuenow', String(Math.round(fracao * 100)));
    const preenchimento = document.createElement('span');
    preenchimento.className = 'faixa-atividade-preenchimento';
    preenchimento.style.width = `${Math.round(fracao * 100)}%`;
    barra.append(preenchimento);
  }
  situacao.textContent += lendo
    ? ` · ${totalItens} ${totalItens === 1 ? 'item encontrado' : 'itens encontrados'}`
    : totalItens > 0 ? ` · ${numerosDoLote(c)}` : '';

  item.append(nome, situacao, barra);
  return item;
}
