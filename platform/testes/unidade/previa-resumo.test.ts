/**
 * Prévia ao vivo da geração de resumo na interface (SPEC 2026-12-21).
 *
 * Node puro, com um DOM mínimo: só o que `previa-resumo.js` usa. O que este
 * teste garante é o contrato da prévia na tela — o que aparece em cada etapa,
 * o que some quando a prévia acaba — e o cliente de polling (uma leitura por
 * ciclo, `semMudanca` não repete texto, `null` no fim, aba escondida não
 * consulta).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RetratoPrevia } from '../../src/interface/publico/js/previa-resumo.js';

const kebab = (chave: string) => chave.replace(/[A-Z]/g, letra => `-${letra.toLowerCase()}`);

class NodoFalso {
  tagName: string;
  className = '';
  hidden = false;
  atributos: Record<string, string> = {};
  // Como no DOM: `dataset.modo` é o atributo `data-modo` (e some junto com ele).
  readonly dataset = new Proxy({} as Record<string, string>, {
    get: (_alvo, chave: string) => this.atributos[`data-${kebab(chave)}`],
    set: (_alvo, chave: string, valor: string) => { this.atributos[`data-${kebab(chave)}`] = valor; return true; },
    has: (_alvo, chave: string) => `data-${kebab(chave)}` in this.atributos,
    deleteProperty: (_alvo, chave: string) => { delete this.atributos[`data-${kebab(chave)}`]; return true; },
  });
  filhos: NodoFalso[] = [];
  texto = '';
  escrito = 0; // quantas vezes o texto foi reescrito
  removido = false;
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  append(...nos: NodoFalso[]) { this.filhos.push(...nos); }
  setAttribute(nome: string, valor: string) { this.atributos[nome] = valor; }
  removeAttribute(nome: string) { delete this.atributos[nome]; }
  remove() { this.removido = true; }
  get textContent(): string { return this.texto + this.filhos.map(f => f.textContent).join(''); }
  set textContent(valor: string) { this.filhos = []; this.texto = valor; this.escrito++; }
  /** O próprio ou o primeiro descendente com a classe informada. */
  achar(classe: string): NodoFalso | null {
    if (this.className.split(' ').includes(classe)) return this;
    for (const filho of this.filhos) {
      const achado = filho.achar(classe);
      if (achado) return achado;
    }
    return null;
  }
}

const documentoFalso = {
  hidden: false,
  createElement: (tag: string) => new NodoFalso(tag),
};
(globalThis as Record<string, unknown>).document = documentoFalso;

const { rotuloPrevia, tempoDecorrido, criarClientePrevia, criarBlocoPrevia, criarFaixaPrevia } =
  await import('../../src/interface/publico/js/previa-resumo.js');

const dormir = (ms: number) => new Promise(ok => setTimeout(ok, ms));
const esperar = async (condicao: () => boolean, ms = 3000) => {
  const fim = Date.now() + ms;
  while (!condicao()) {
    if (Date.now() > fim) throw new Error('Condição não satisfeita no prazo.');
    await dormir(2);
  }
};

/** `api` de mentira: cada chamada devolve a próxima resposta da fila. */
function apiDeFila(respostas: (RetratoPrevia | Error)[]) {
  const caminhos: string[] = [];
  const api = async (caminho: string): Promise<RetratoPrevia> => {
    caminhos.push(caminho);
    const r = respostas.shift();
    if (r instanceof Error) throw r;
    if (r === undefined) throw new Error('api de mentira ficou sem resposta');
    return r;
  };
  return { api, caminhos };
}

const base = {
  ativa: true, versao: 1, etapa: 'Gerando resumo', parte: null, total: null,
  inicioEtapa: Date.now() - 10_000, fluxo: true,
} satisfies RetratoPrevia;

const SEM_FLUXO = 'O provedor respondeu sem fluxo; o resumo aparece quando terminar.';

/* ------------------------------------------------------------ rótulos */

test('rótulo da etapa: linguagem simples, com a parte quando existe', () => {
  assert.equal(rotuloPrevia(null), '');
  assert.equal(rotuloPrevia({ ...base, modo: 'aguardando' }), 'Na fila');
  assert.equal(rotuloPrevia({ ...base, modo: 'aguardando', etapa: 'Aguardando capacidade do provedor' }), 'Aguardando vaga no provedor');
  assert.equal(rotuloPrevia({ ...base, modo: 'pensando' }), 'Pensando…');
  assert.equal(rotuloPrevia({ ...base, modo: 'pensando', parte: 2, total: 5 }), 'Pensando… · Parte 2 de 5');
  assert.equal(rotuloPrevia({ ...base, modo: 'escrevendo', final: false }), 'Escrevendo a parte…');
  assert.equal(rotuloPrevia({ ...base, modo: 'escrevendo', final: false, parte: 2, total: 5 }), 'Escrevendo a parte… · Parte 2 de 5');
  assert.equal(rotuloPrevia({ ...base, modo: 'escrevendo', final: true }), 'Escrevendo o resumo…');
  assert.equal(rotuloPrevia({ ...base, modo: 'gerando' }), 'Gerando…');
});

test('tempo decorrido: segundos, minutos e valor inválido', () => {
  assert.equal(tempoDecorrido(0), 'há 0s');
  assert.equal(tempoDecorrido(12_900), 'há 12s');
  assert.equal(tempoDecorrido(65_000), 'há 1min 5s');
  assert.equal(tempoDecorrido(120_000), 'há 2min');
  assert.equal(tempoDecorrido(-5), 'há 0s');
  assert.equal(tempoDecorrido(Number.NaN), 'há 0s');
});

/* --------------------------------------------------------------- bloco */

test('bloco: pensando mostra etapa, tempo e faixa; raciocínio nunca vira texto de resumo', () => {
  const bloco = criarBlocoPrevia();
  const raiz = bloco.elemento as unknown as NodoFalso;
  assert.equal(raiz.hidden, true, 'começa escondido');
  bloco.atualizar({ ...base, modo: 'pensando', final: false, trecho: 'pensando no resumo…', texto: null });
  assert.equal(raiz.hidden, false);
  assert.equal(raiz.dataset.modo, 'pensando');
  assert.equal(raiz.achar('previa-resumo-etapa')?.textContent, 'Pensando…');
  assert.equal(raiz.achar('previa-resumo-tempo')?.textContent, 'há 10s');
  const faixa = raiz.achar('previa-resumo-faixa');
  assert.equal(faixa?.hidden, false);
  assert.equal(faixa?.textContent, 'pensando no resumo…');
  assert.equal(faixa?.atributos['aria-hidden'], 'true', 'a faixa é efeito visual, fora da leitura do leitor de tela');
  assert.equal(raiz.achar('previa-resumo-texto')?.hidden, true);
  bloco.destruir();
  assert.equal(raiz.removido, true);
});

test('bloco: na chamada final a faixa sai e o resumo é escrito em texto puro', () => {
  const bloco = criarBlocoPrevia();
  const raiz = bloco.elemento as unknown as NodoFalso;
  bloco.atualizar({ ...base, modo: 'escrevendo', final: true, trecho: '', texto: '## Título\n- **ponto**' });
  assert.equal(raiz.achar('previa-resumo-etapa')?.textContent, 'Escrevendo o resumo…');
  assert.equal(raiz.achar('previa-resumo-faixa')?.hidden, true, 'na chamada final a faixa sai');
  const texto = raiz.achar('previa-resumo-texto');
  assert.equal(texto?.hidden, false);
  assert.equal(texto?.textContent, '## Título\n- **ponto**', 'texto puro: o Markdown só é renderizado quando fica pronto');
  assert.equal(texto?.filhos.length, 0, 'nenhum elemento dentro, só texto');
  bloco.destruir();
});

test('bloco: resumo de parte fica só na faixa, nunca como resumo final', () => {
  const bloco = criarBlocoPrevia();
  const raiz = bloco.elemento as unknown as NodoFalso;
  bloco.atualizar({ ...base, modo: 'escrevendo', final: false, parte: 2, total: 5, trecho: 'resumo da parte…', texto: 'resumo da parte…' });
  assert.equal(raiz.achar('previa-resumo-etapa')?.textContent, 'Escrevendo a parte… · Parte 2 de 5');
  const faixa = raiz.achar('previa-resumo-faixa');
  assert.equal(faixa?.hidden, false);
  assert.equal(faixa?.textContent, 'resumo da parte…');
  assert.equal(raiz.achar('previa-resumo-texto')?.hidden, true);
  bloco.destruir();
});

test('bloco: provedor sem fluxo não inventa faixa nem texto', () => {
  const bloco = criarBlocoPrevia();
  const raiz = bloco.elemento as unknown as NodoFalso;
  bloco.atualizar({ ...base, modo: 'gerando', final: true, fluxo: false, trecho: '', texto: null });
  assert.equal(raiz.achar('previa-resumo-etapa')?.textContent, 'Gerando…');
  const faixa = raiz.achar('previa-resumo-faixa');
  assert.equal(faixa?.hidden, false);
  assert.equal(faixa?.textContent, SEM_FLUXO);
  assert.equal(raiz.achar('previa-resumo-texto')?.hidden, true);
  bloco.destruir();
});

test('bloco: quando a prévia acaba, nada fica no DOM', () => {
  const bloco = criarBlocoPrevia();
  const raiz = bloco.elemento as unknown as NodoFalso;
  bloco.atualizar({ ...base, modo: 'pensando', final: false, trecho: 'RACIOCÍNIO-DO-MODELO', texto: null });
  bloco.atualizar({ ...base, modo: 'escrevendo', final: true, trecho: '', texto: 'texto em andamento' });
  bloco.atualizar(null);
  assert.equal(raiz.hidden, true);
  assert.equal(raiz.textContent, '', 'raciocínio e texto em andamento não sobram');
  assert.equal('modo' in raiz.dataset, false);
  assert.equal(raiz.achar('previa-resumo-faixa')?.hidden, true);
  assert.equal(raiz.achar('previa-resumo-texto')?.hidden, true);
  bloco.destruir();
});

test('bloco: retrato repetido não reescreve nada', () => {
  const bloco = criarBlocoPrevia();
  const raiz = bloco.elemento as unknown as NodoFalso;
  const retrato: RetratoPrevia = { ...base, modo: 'pensando', final: false, trecho: 'a', texto: null };
  bloco.atualizar(retrato);
  bloco.atualizar(retrato);
  assert.equal(raiz.achar('previa-resumo-etapa')?.escrito, 1);
  assert.equal(raiz.achar('previa-resumo-tempo')?.escrito, 1);
  assert.equal(raiz.achar('previa-resumo-faixa')?.filhos[0]?.escrito, 1);
  bloco.destruir();
});

test('faixa do cartão: trecho, sem fluxo e limpeza no fim', () => {
  const faixa = criarFaixaPrevia();
  const elemento = faixa.elemento as unknown as NodoFalso;
  assert.equal(elemento.hidden, true);
  faixa.atualizar({ ...base, modo: 'pensando', trecho: 'raciocínio…' });
  assert.equal(elemento.hidden, false);
  assert.equal(elemento.textContent, 'raciocínio…');
  assert.equal(elemento.dataset.modo, 'pensando');
  assert.equal(elemento.atributos['aria-hidden'], 'true');
  faixa.atualizar({ ...base, modo: 'gerando', fluxo: false, trecho: '' });
  assert.equal(elemento.textContent, SEM_FLUXO);
  faixa.atualizar(null);
  assert.equal(elemento.hidden, true);
  assert.equal(elemento.textContent, '');
});

/* ------------------------------------------------------------- cliente */

test('cliente: uma leitura por ciclo; semMudanca não repete; null quando a prévia acaba', async () => {
  const { api, caminhos } = apiDeFila([
    { ativa: true, versao: 1, modo: 'pensando', trecho: 'a' },
    { ativa: true, versao: 1, semMudanca: true },
    { ativa: true, versao: 2, modo: 'escrevendo', trecho: 'b' },
    { ativa: false },
  ]);
  const cliente = criarClientePrevia({ api, intervaloMs: 1 });
  const recebidos: (RetratoPrevia | null)[] = [];
  const parar = cliente.acompanhar('t-1', r => recebidos.push(r));
  await esperar(() => recebidos.length >= 3);
  await dormir(30); // ciclos seguintes não podem repetir nada
  assert.deepEqual(recebidos.map(r => r?.versao ?? null), [1, 2, null]);
  assert.deepEqual(caminhos, [
    '/api/trabalhos/t-1/previa',
    '/api/trabalhos/t-1/previa?desde=1',
    '/api/trabalhos/t-1/previa?desde=1',
    '/api/trabalhos/t-1/previa?desde=2',
  ]);
  assert.deepEqual(cliente.ids, []);
  assert.equal(cliente.obter('t-1'), null);
  parar(); // já encerrado: não faz nada
});

test('cliente: quem chega depois recebe o retrato atual; parar encerra a leitura', async () => {
  const { api, caminhos } = apiDeFila([
    { ativa: true, versao: 7, modo: 'pensando', trecho: 'x' },
    { ativa: true, versao: 8, modo: 'escrevendo', trecho: 'y' },
  ]);
  const cliente = criarClientePrevia({ api, intervaloMs: 1 });
  const primeiro: (RetratoPrevia | null)[] = [];
  const segundo: (RetratoPrevia | null)[] = [];
  const pararPrimeiro = cliente.acompanhar('t-2', r => primeiro.push(r));
  await esperar(() => primeiro.length === 1);
  const pararSegundo = cliente.acompanhar('t-2', r => segundo.push(r));
  assert.deepEqual(segundo.map(r => r?.versao), [7], 'recebe o retrato atual, sem nova leitura');
  assert.deepEqual(cliente.ids, ['t-2']);
  assert.equal(cliente.obter('t-2')?.versao, 7);
  pararPrimeiro();
  await esperar(() => segundo.length === 2);
  assert.deepEqual(segundo.map(r => r?.versao), [7, 8]);
  assert.equal(primeiro.length, 1, 'quem parou não recebe mais nada');
  pararSegundo();
  const leituras = caminhos.length;
  await dormir(30);
  assert.equal(caminhos.length, leituras, 'nenhuma leitura depois de parar');
  assert.deepEqual(cliente.ids, []);
});

test('cliente: falha de leitura mantém o último retrato e tenta de novo; trabalho removido encerra', async () => {
  const { api } = apiDeFila([
    { ativa: true, versao: 1, modo: 'pensando', trecho: 'a' },
    new Error('rede caiu'),
    { ativa: true, versao: 2, modo: 'escrevendo', trecho: 'b' },
    Object.assign(new Error('não encontrado'), { codigo: 'nao_encontrado' }),
  ]);
  const cliente = criarClientePrevia({ api, intervaloMs: 1 });
  const recebidos: (RetratoPrevia | null)[] = [];
  cliente.acompanhar('t-3', r => recebidos.push(r));
  await esperar(() => recebidos.length >= 3);
  await dormir(30);
  assert.deepEqual(recebidos.map(r => r?.versao ?? null), [1, 2, null]);
});

test('cliente: aba em segundo plano não consulta; ao voltar, retoma', async () => {
  const { api, caminhos } = apiDeFila([{ ativa: true, versao: 1, modo: 'pensando', trecho: 'a' }]);
  const cliente = criarClientePrevia({ api, intervaloMs: 1 });
  const recebidos: (RetratoPrevia | null)[] = [];
  cliente.acompanhar('t-4', r => recebidos.push(r));
  documentoFalso.hidden = true;
  try {
    await dormir(30);
    assert.equal(caminhos.length, 0, 'nenhuma leitura com a aba escondida');
    assert.equal(recebidos.length, 0);
    documentoFalso.hidden = false;
    await esperar(() => recebidos.length === 1);
  } finally {
    documentoFalso.hidden = false;
    cliente.pararTodos();
  }
});

test('cliente: pararTodos encerra tudo sem avisar ninguém', async () => {
  const api = async () => ({ ativa: true, versao: 1, semMudanca: true });
  const cliente = criarClientePrevia({ api, intervaloMs: 1 });
  let chamadas = 0;
  cliente.acompanhar('a', () => { chamadas++; });
  cliente.acompanhar('b', () => { chamadas++; });
  assert.deepEqual(cliente.ids, ['a', 'b']);
  cliente.pararTodos();
  await dormir(30);
  assert.deepEqual(cliente.ids, []);
  assert.equal(chamadas, 0);
});
