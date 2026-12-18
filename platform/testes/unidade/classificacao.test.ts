/**
 * Classificação pelo resultado real de um item (`classificarTrabalho`).
 *
 * Regra única do motor: contadores, filtro por resultado e linha da interface
 * leem daqui. Estes testes fixam a regra — em especial as duas que o pedido
 * destaca: vídeo já existente nunca é falha e vídeo gravado sem legenda é
 * `sem-legenda`, exista ou não erro na legenda.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  RESULTADOS_ITEM, classificarTrabalho, contadoresVazios, contarResultados, terminados,
} from '../../src/motor/src/modulos/trabalhos/classificacao.ts';

const video = { id: 'video-1' };
const pronta = { estado: 'pronta' };
const indisponivel = { estado: 'indisponivel' };
const motivo = { estado: 'indisponivel', motivo: 'Este vídeo não tem legenda, nem manual nem automática.', erroCodigo: 'limite_youtube' };

test('estados em andamento e cancelado vêm do estado do trabalho, sem olhar o resultado', () => {
  for (const estado of ['na-fila', 'executando', 'cancelado'] as const) {
    assert.equal(classificarTrabalho({ estado }), estado);
    assert.equal(classificarTrabalho({ estado, resultado: { video, transcricao: indisponivel } }), estado);
  }
});

test('efeito da importação: adicionado, atualizado e ja-existente', () => {
  assert.equal(classificarTrabalho({ estado: 'concluido', resultado: { video, transcricao: pronta, criado: true, efeito: 'adicionado' } }), 'adicionado');
  assert.equal(classificarTrabalho({ estado: 'concluido', resultado: { video, transcricao: pronta, criado: false, efeito: 'atualizado' } }), 'atualizado');
  assert.equal(classificarTrabalho({ estado: 'concluido', resultado: { video, transcricao: pronta, criado: false, efeito: 'ja-existente' } }), 'ja-existente');
});

test('resultado antigo, sem efeito: criado decide entre adicionado e ja-existente', () => {
  assert.equal(classificarTrabalho({ estado: 'concluido', resultado: { video, transcricao: pronta, criado: true } }), 'adicionado');
  assert.equal(classificarTrabalho({ estado: 'concluido', resultado: { video, transcricao: pronta, criado: false } }), 'ja-existente');
  // Sem resultado (linha antiga): o trabalho terminou sem erro registrado.
  assert.equal(classificarTrabalho({ estado: 'concluido', resultado: null }), 'adicionado');
  assert.equal(classificarTrabalho({ estado: 'concluido' }), 'adicionado');
});

test('vídeo já existente nunca é falha', () => {
  // Reapresentação com a transcrição já pronta.
  assert.equal(classificarTrabalho({ estado: 'concluido', resultado: { video, transcricao: pronta, criado: false, efeito: 'ja-existente' } }), 'ja-existente');
  // Reapresentação de vídeo cuja legenda falhou antes: o vídeo está gravado.
  assert.equal(classificarTrabalho({ estado: 'falhou', resultado: { video, transcricao: motivo, criado: false, efeito: 'ja-existente' } }), 'sem-legenda');
});

test('vídeo gravado sem legenda é sem-legenda, com ou sem falha na legenda', () => {
  // Legenda ausente: o trabalho conclui.
  assert.equal(classificarTrabalho({ estado: 'concluido', resultado: { video, transcricao: indisponivel, criado: true, efeito: 'adicionado' } }), 'sem-legenda');
  // Falha ao obter a legenda: o trabalho falha, mas o vídeo está gravado.
  assert.equal(classificarTrabalho({ estado: 'falhou', resultado: { video, transcricao: motivo, criado: true, efeito: 'adicionado' } }), 'sem-legenda');
});

test('falha real é só quando o vídeo não foi gravado', () => {
  assert.equal(classificarTrabalho({ estado: 'falhou', resultado: null }), 'falhou');
  assert.equal(classificarTrabalho({ estado: 'falhou' }), 'falhou');
  // Resultado sem vídeo (metadados não chegaram) também é falha real.
  assert.equal(classificarTrabalho({ estado: 'falhou', resultado: { transcricao: indisponivel } }), 'falhou');
  // Vídeo gravado com transcrição pronta não é sem-legenda.
  assert.equal(classificarTrabalho({ estado: 'falhou', resultado: { video, transcricao: pronta } }), 'falhou');
});

test('contarResultados: a soma das oito categorias é o total; concluidos é a parte', () => {
  const c = contarResultados([
    { classificacao: 'na-fila', naBiblioteca: false },
    { classificacao: 'executando', naBiblioteca: false },
    { classificacao: 'adicionado', naBiblioteca: true },
    { classificacao: 'ja-existente', naBiblioteca: true },
    { classificacao: 'atualizado', naBiblioteca: true },
    { classificacao: 'sem-legenda', naBiblioteca: true },
    { classificacao: 'falhou', naBiblioteca: false },
    { classificacao: 'cancelado', naBiblioteca: false },
    // Categoria preservada pelo resultado, mas o vídeo saiu da Biblioteca.
    { classificacao: 'adicionado', naBiblioteca: false },
  ]);
  assert.deepEqual(c, {
    total: 9, naFila: 1, executando: 1, adicionados: 2, jaExistentes: 1, atualizados: 1,
    semLegenda: 1, falhos: 1, cancelados: 1, concluidos: 4,
  });
  const soma = RESULTADOS_ITEM.reduce((total, categoria) => total + ({
    'na-fila': c.naFila, executando: c.executando, adicionado: c.adicionados, 'ja-existente': c.jaExistentes,
    atualizado: c.atualizados, 'sem-legenda': c.semLegenda, falhou: c.falhos, cancelado: c.cancelados,
  } as Record<string, number>)[categoria]!, 0);
  assert.equal(soma, c.total);
  assert.equal(terminados(c), c.total - c.naFila - c.executando);
});

test('contadoresVazios: trabalho sem itens tem tudo em zero', () => {
  const c = contadoresVazios();
  assert.equal(Object.values(c).reduce((a, b) => a + b, 0), 0);
  assert.equal(terminados(c), 0);
});
