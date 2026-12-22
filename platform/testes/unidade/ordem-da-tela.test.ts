/**
 * Ordem da tela para a seleção da Biblioteca (SPEC 2026-12-22-ordem-da-tela).
 *
 * Função pura: recebe os IDs selecionados na ordem de marcação e os IDs do
 * resultado atual na ordem da grade. O que este teste fixa é a regra visível
 * ao usuário — a cópia e a exportação seguem a tela; quem o filtro esconde
 * não tem posição na tela e vai para o fim, na ordem em que foi marcado.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { ordenarPelaTela } = await import('../../src/interface/publico/js/ordem-da-tela.js');

/** Resultado atual da grade, na ordem em que aparece. */
const TELA = ['v1', 'v2', 'v3', 'v4', 'v5'];

/* ------------------------------------------------------------- na tela ---- */

test('marcados na ordem inversa da tela: sai na ordem da tela', () => {
  assert.deepEqual(ordenarPelaTela(['v5', 'v4', 'v3', 'v2', 'v1'], TELA), ['v1', 'v2', 'v3', 'v4', 'v5']);
});

test('marcados de forma embaralhada: sai na ordem da tela', () => {
  assert.deepEqual(ordenarPelaTela(['v3', 'v1', 'v5', 'v2'], TELA), ['v1', 'v2', 'v3', 'v5']);
  assert.deepEqual(ordenarPelaTela(['v4', 'v1'], TELA), ['v1', 'v4'], 'dois vídeos, o da frente primeiro');
});

test('marcados na ordem da tela: nada muda', () => {
  assert.deepEqual(ordenarPelaTela(['v1', 'v3', 'v5'], TELA), ['v1', 'v3', 'v5']);
});

test('a ordem da tela é a do resultado inteiro, não a das linhas carregadas', () => {
  // A grade pode ter carregado só a primeira página; a posição vem do conjunto.
  assert.deepEqual(ordenarPelaTela(['v5', 'v2', 'v4'], ['v1', 'v2', 'v3', 'v4', 'v5']), ['v2', 'v4', 'v5']);
});

/* ------------------------------------------------------------ fora ---- */

test('fora do filtro: depois dos visíveis, na ordem em que foram marcados', () => {
  assert.deepEqual(ordenarPelaTela(['x2', 'v4', 'x1', 'v1'], TELA), ['v1', 'v4', 'x2', 'x1']);
  assert.deepEqual(ordenarPelaTela(['v3', 'x1', 'v2', 'x2'], TELA), ['v2', 'v3', 'x1', 'x2']);
});

test('todos fora do filtro: fica a ordem de marcação', () => {
  assert.deepEqual(ordenarPelaTela(['x3', 'x1', 'x2'], TELA), ['x3', 'x1', 'x2']);
  assert.deepEqual(ordenarPelaTela(['x1', 'x2'], []), ['x1', 'x2'], 'resultado vazio');
});

/* --------------------------------------------------------- extremos ---- */

test('sem seleção ou com um só: devolve o que recebeu', () => {
  assert.deepEqual(ordenarPelaTela([], TELA), []);
  assert.deepEqual(ordenarPelaTela(['v4'], TELA), ['v4']);
  assert.deepEqual(ordenarPelaTela(['x1'], TELA), ['x1'], 'um vídeo fora do filtro');
});

test('a seleção é um Set: a ordem de entrada é a de marcação', () => {
  const marcados = new Set<string>();
  for (const id of ['x2', 'v5', 'v1', 'x1']) marcados.add(id);
  assert.deepEqual(ordenarPelaTela(marcados, TELA), ['v1', 'v5', 'x2', 'x1']);
});

test('não altera as entradas e devolve uma lista nova', () => {
  const marcados = ['v3', 'v1'];
  const tela = [...TELA];
  const resultado = ordenarPelaTela(marcados, tela);
  assert.deepEqual(marcados, ['v3', 'v1']);
  assert.deepEqual(tela, TELA);
  assert.notEqual(resultado, marcados);
  assert.deepEqual(resultado, ['v1', 'v3']);
});

test('a tela muda depois de marcar: vale a tela do momento', () => {
  const marcados = ['v1', 'v2', 'v3'];
  assert.deepEqual(ordenarPelaTela(marcados, ['v3', 'v2', 'v1']), ['v3', 'v2', 'v1'], 'ordenação invertida');
  assert.deepEqual(ordenarPelaTela(marcados, ['v2']), ['v2', 'v1', 'v3'], 'filtro que só deixa um na tela');
});
