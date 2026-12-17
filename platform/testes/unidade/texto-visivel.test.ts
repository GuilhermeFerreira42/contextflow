import assert from 'node:assert/strict';
import { test } from 'node:test';
import { textoVisivel } from '../../src/motor/src/modulos/biblioteca/texto-visivel.ts';

test('textoVisivel: null e vazio continuam vazios (célula sem resumo)', () => {
  assert.equal(textoVisivel(null), null);
  assert.equal(textoVisivel(''), null);
  assert.equal(textoVisivel('   \n\n  '), null);
  assert.equal(textoVisivel('# \n- \n> '), null);
});

test('textoVisivel: tira marcadores de título, lista, citação e regra horizontal', () => {
  assert.equal(textoVisivel('## Pontos principais\n- Primeiro ponto\n- Segundo ponto'), 'Pontos principais Primeiro ponto Segundo ponto');
  assert.equal(textoVisivel('1. Primeiro\n2) Segundo\n* Terceiro\n+ Quarto'), 'Primeiro Segundo Terceiro Quarto');
  assert.equal(textoVisivel('> Citação em bloco\ncontinua'), 'Citação em bloco continua');
  assert.equal(textoVisivel('---\n\nDepois da regra'), 'Depois da regra');
  assert.equal(textoVisivel('### Fechado ###'), 'Fechado');
});

test('textoVisivel: ênfase, código inline e links viram o texto que o leitor vê', () => {
  assert.equal(textoVisivel('**Forte** e *itálico* e _sublinhado_ e ~~riscado~~ e `código`'), 'Forte e itálico e sublinhado e riscado e código');
  assert.equal(textoVisivel('Veja [o guia](https://exemplo.test/guia) e [outro](https://exemplo.test/x "título").'), 'Veja o guia e outro.');
  assert.equal(textoVisivel('![capa](https://exemplo.test/capa.png)'), 'capa');
  // URL que não presta: o trecho continua legível como texto, como no renderizador.
  assert.equal(textoVisivel('[clique](javascript:alert(1))'), '[clique](javascript:alert(1))');
  // Sem rótulo, o destino seguro é o texto do link.
  assert.equal(textoVisivel('[](https://exemplo.test/sem-rotulo)'), 'https://exemplo.test/sem-rotulo');
});

test('textoVisivel: bloco de código mantém o conteúdo e a cerca sai', () => {
  assert.equal(textoVisivel('Antes\n```js\nconst x = 1;\n```\nDepois'), 'Antes const x = 1; Depois');
  assert.equal(textoVisivel('~~~python\nprint(1)\n~~~'), 'print(1)');
});

test('textoVisivel: a ordenação segue o texto visível, não o marcador', () => {
  const textos = ['## Zebra', '- Abelha', '**Caju**', 'Abertura'];
  const visiveis = textos.map(textoVisivel);
  assert.deepEqual(visiveis, ['Zebra', 'Abelha', 'Caju', 'Abertura']);
  // Pelo texto bruto, "## Zebra" e "- Abelha" viriam antes de "Abertura".
  assert.deepEqual([...visiveis].sort((a, b) => a!.localeCompare(b!, 'pt-BR')), ['Abelha', 'Abertura', 'Caju', 'Zebra']);
});
