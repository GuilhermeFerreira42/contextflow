/**
 * Prévia efêmera da geração (SPEC 2026-12-21, streaming visual).
 *
 * Só memória: o que a interface mostra enquanto o resumo é gerado. Aqui o
 * relógio é controlado (`Date` simulado) para que o limite de versões e a
 * publicação pendente sejam verificados sem esperar tempo real.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  criarPreviaResumos, CAUDA_CARACTERES, LIMITE_TEXTO_PREVIA, INTERVALO_PUBLICACAO_MS,
  type PreviaPublica, type PreviaResumos,
} from '../../src/motor/src/modulos/resumos/previa.ts';

const ID = 'trabalho-1';
const inicio = (p: PreviaResumos) => p.iniciar(ID, 'v1');

/** Lê a prévia como a rota devolve: `null` quando não existe. */
const ler = (p: PreviaResumos, desde?: number | null) => p.obter(ID, desde) as PreviaPublica | null;
const lerDe = (p: PreviaResumos, id: string) => p.obter(id) as PreviaPublica | null;

test('1. começa aguardando, sem nada para mostrar', t => {
  t.mock.timers.enable({ apis: ['Date'] });
  const p = criarPreviaResumos();
  p.iniciar(ID, 'v1');
  const v = ler(p)!;
  assert.deepEqual(Object.keys(v).sort(), ['ativa', 'etapa', 'final', 'fluxo', 'inicioEtapa', 'modo', 'parte', 'texto', 'total', 'trabalhoId', 'trecho', 'versao', 'videoId']);
  assert.equal(v.ativa, true);
  assert.equal(v.versao, 1);
  assert.equal(v.trabalhoId, ID);
  assert.equal(v.videoId, 'v1');
  assert.equal(v.etapa, 'Preparando a geração');
  assert.equal(v.modo, 'aguardando');
  assert.equal(v.parte, null);
  assert.equal(v.total, null);
  assert.equal(v.final, false);
  assert.equal(v.trecho, '');
  assert.equal(v.texto, null, 'sem chamada final, não há texto');
  assert.equal(v.fluxo, null);
});

test('2. etapa e chamada publicam na hora e limpam o que a anterior mostrou', t => {
  t.mock.timers.enable({ apis: ['Date'] });
  const p = criarPreviaResumos();
  inicio(p);
  t.mock.timers.tick(5000);
  p.etapa(ID, 'Aguardando capacidade do provedor');
  const aguardando = ler(p)!;
  assert.equal(aguardando.etapa, 'Aguardando capacidade do provedor');
  assert.equal(aguardando.modo, 'aguardando');
  assert.equal(aguardando.versao, 2, 'mudança de etapa não espera o intervalo');
  assert.equal(aguardando.inicioEtapa, 5000, 'a espera é uma etapa nova');

  t.mock.timers.tick(7000);
  p.chamada(ID, { etapa: 'Resumindo parte 1/2', parte: 1, total: 2, final: false });
  const chamada = ler(p)!;
  assert.deepEqual(
    [chamada.versao, chamada.etapa, chamada.parte, chamada.total, chamada.final, chamada.modo, chamada.fluxo, chamada.inicioEtapa],
    [3, 'Resumindo parte 1/2', 1, 2, false, 'gerando', null, 12000],
  );
});

test('3. raciocínio e texto: o raciocínio sai quando o texto começa', t => {
  t.mock.timers.enable({ apis: ['Date'] });
  const p = criarPreviaResumos();
  inicio(p);
  p.chamada(ID, { etapa: 'Gerando resumo', parte: null, total: null, final: true });
  p.delta(ID, { raciocinio: 'Penso ' });
  p.delta(ID, { raciocinio: 'primeiro.' });
  const pensando = ler(p)!;
  assert.equal(pensando.modo, 'pensando');
  assert.equal(pensando.trecho, 'Penso primeiro.');
  assert.equal(pensando.texto, '', 'raciocínio nunca vira texto');
  assert.equal(pensando.fluxo, true);

  t.mock.timers.tick(INTERVALO_PUBLICACAO_MS);
  p.delta(ID, { texto: 'Resu' });
  p.delta(ID, { raciocinio: 'isto chega tarde' });
  const escrevendo = ler(p)!;
  assert.equal(escrevendo.modo, 'escrevendo');
  assert.equal(escrevendo.trecho, 'Resu', 'a faixa passa a mostrar o texto');
  assert.equal(escrevendo.texto, 'Resu');

  t.mock.timers.tick(INTERVALO_PUBLICACAO_MS);
  p.delta(ID, { texto: 'mo final.' });
  assert.equal(ler(p)!.texto, 'Resumo final.');
});

test('4. texto só na chamada final; a faixa guarda só a cauda; há um teto', t => {
  t.mock.timers.enable({ apis: ['Date'] });
  const p = criarPreviaResumos();
  inicio(p);
  p.chamada(ID, { etapa: 'Resumindo parte 1/2', parte: 1, total: 2, final: false });
  p.delta(ID, { texto: 'a'.repeat(CAUDA_CARACTERES + 100) });
  const parte = ler(p)!;
  assert.equal(parte.texto, null, 'o resumo da parte não é o resumo final');
  assert.equal(parte.trecho.length, CAUDA_CARACTERES);
  assert.equal(parte.trecho, 'a'.repeat(CAUDA_CARACTERES));

  p.chamada(ID, { etapa: 'Consolidando resumo', parte: null, total: null, final: true });
  const consolidando = ler(p)!;
  assert.equal(consolidando.texto, '', 'a nova chamada começa do zero');
  assert.equal(consolidando.trecho, '');
  p.delta(ID, { texto: 'b'.repeat(LIMITE_TEXTO_PREVIA + 50) });
  const final = ler(p)!;
  assert.equal(final.texto?.length, LIMITE_TEXTO_PREVIA);
  assert.equal(final.trecho.length, CAUDA_CARACTERES);
});

test('5. no máximo uma versão por intervalo, e o último estado nunca se perde', t => {
  t.mock.timers.enable({ apis: ['Date'] });
  const p = criarPreviaResumos();
  inicio(p);
  p.chamada(ID, { etapa: 'Gerando resumo', parte: null, total: null, final: true });
  const antes = ler(p)!.versao;
  for (let i = 0; i < 50; i++) p.delta(ID, { texto: `${i} ` });
  assert.equal(ler(p)!.versao, antes, 'as 50 mudanças cabem em uma versão só');
  assert.equal(ler(p, antes)!.semMudanca, true, 'quem tinha a versão anterior ainda não foi avisado');
  t.mock.timers.tick(INTERVALO_PUBLICACAO_MS - 1);
  assert.equal(ler(p)!.versao, antes, 'um ms antes do intervalo, ainda não');
  t.mock.timers.tick(1);
  const depois = ler(p)!;
  assert.equal(depois.versao, antes + 1, 'no intervalo, a mudança pendente vira versão');
  assert.equal(depois.texto, Array.from({ length: 50 }, (_, i) => `${i} `).join(''));
  assert.equal(ler(p)!.versao, depois.versao, 'sem mudança nova, a versão não anda');
});

test('6. versão igual responde semMudanca, sem repetir o texto', t => {
  t.mock.timers.enable({ apis: ['Date'] });
  const p = criarPreviaResumos();
  inicio(p);
  p.chamada(ID, { etapa: 'Gerando resumo', parte: null, total: null, final: true });
  t.mock.timers.tick(INTERVALO_PUBLICACAO_MS);
  p.delta(ID, { texto: 'segredo em andamento' });
  const atual = ler(p)!;
  assert.deepEqual(p.obter(ID, atual.versao), { ativa: true, versao: atual.versao, semMudanca: true });
  assert.equal(ler(p, atual.versao - 1)!.texto, 'segredo em andamento');
  assert.equal(ler(p, 0)!.texto, 'segredo em andamento');
  assert.equal(ler(p, null)!.texto, 'segredo em andamento');
  assert.equal(ler(p)!.texto, 'segredo em andamento');
});

test('7. nova tentativa limpa o que a anterior tinha mostrado e mantém o relógio da etapa', t => {
  t.mock.timers.enable({ apis: ['Date'] });
  const p = criarPreviaResumos();
  inicio(p);
  t.mock.timers.tick(3000);
  p.chamada(ID, { etapa: 'Gerando resumo', parte: null, total: null, final: true });
  p.delta(ID, { raciocinio: 'raciocínio da primeira' });
  p.delta(ID, { texto: 'texto da primeira' });
  t.mock.timers.tick(4000);
  p.reiniciar(ID);
  const v = ler(p)!;
  assert.deepEqual(
    [v.modo, v.trecho, v.texto, v.fluxo, v.inicioEtapa, v.etapa, v.final],
    ['gerando', '', '', null, 3000, 'Gerando resumo', true],
  );
});

test('8. provedor sem fluxo: a prévia diz isso e não inventa texto', t => {
  t.mock.timers.enable({ apis: ['Date'] });
  const p = criarPreviaResumos();
  inicio(p);
  p.chamada(ID, { etapa: 'Gerando resumo', parte: null, total: null, final: true });
  const antes = ler(p)!.versao;
  p.semFluxo(ID);
  const v = ler(p)!;
  assert.equal(v.fluxo, false);
  assert.equal(v.versao, antes + 1, 'a situação muda na hora');
  assert.equal(v.trecho, '');
  assert.equal(v.texto, '');
  p.semFluxo(ID);
  assert.equal(ler(p)!.versao, antes + 1, 'repetir o mesmo aviso não cria versão');
  t.mock.timers.tick(INTERVALO_PUBLICACAO_MS);
  p.delta(ID, { texto: 'fluxo de verdade' });
  assert.equal(ler(p)!.fluxo, true);
});

test('9. encerrar remove; trabalho desconhecido não quebra nada', t => {
  t.mock.timers.enable({ apis: ['Date'] });
  const p = criarPreviaResumos();
  inicio(p);
  p.chamada(ID, { etapa: 'Gerando resumo', parte: null, total: null, final: true });
  p.delta(ID, { texto: 'texto que não pode sobrar' });
  p.encerrar(ID);
  assert.equal(p.obter(ID), null);
  assert.equal(p.obter(ID, 1), null);
  for (const acao of [
    () => p.etapa(ID, 'x'), () => p.chamada(ID, { etapa: 'x', parte: null, total: null, final: true }),
    () => p.reiniciar(ID), () => p.delta(ID, { texto: 'x' }), () => p.semFluxo(ID), () => p.encerrar(ID),
  ]) assert.doesNotThrow(acao);
  assert.equal(p.obter(ID), null);
  // Outro trabalho não vê nada do anterior.
  p.iniciar('trabalho-2', 'v2');
  assert.equal(lerDe(p, 'trabalho-2')!.texto, null);
  assert.equal(p.obter(ID), null);
});
