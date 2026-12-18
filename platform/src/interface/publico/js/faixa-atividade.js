import { terminados } from './resultados-importacao.js';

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

/**
 * Faixa de atividade na Biblioteca.
 *
 * Mostra só o que está de fato na fila ou executando. O progresso vem de
 * `contadores` (itens concluídos / total) ou de `progresso` quando o motor
 * calcula — nunca de uma animação nossa. Sem número confiável, a barra é
 * indeterminada e o texto diz "aguardando"/"processando".
 */
export function desenharAtividadeBiblioteca($, ativos) {
  const faixa = $('#atividade-biblioteca');
  if (!faixa) return;
  if (!ativos.length) {
    faixa.hidden = true;
    faixa.replaceChildren();
    return;
  }
  faixa.hidden = false;
  faixa.replaceChildren();

  const rotulo = document.createElement('span');
  rotulo.className = 'faixa-atividade-rotulo';
  rotulo.textContent = ativos.length === 1
    ? '1 tarefa na biblioteca'
    : `${ativos.length} tarefas na biblioteca`;
  faixa.append(rotulo);

  for (const trabalho of ativos.slice(0, 3)) {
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
    situacao.textContent = trabalho.estado === 'na-fila'
      ? 'aguardando na fila'
      : (FASES[trabalho.fase] ?? 'processando').toLowerCase();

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
      : totalItens > 0 ? ` · ${feitos}/${totalItens}` : '';

    item.append(nome, situacao, barra);
    faixa.append(item);
  }

  if (ativos.length > 3) {
    const resto = document.createElement('span');
    resto.className = 'faixa-atividade-resto';
    resto.textContent = `+${ativos.length - 3} em Importações`;
    faixa.append(resto);
  }
}
