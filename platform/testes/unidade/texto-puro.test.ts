/**
 * Texto puro de Markdown sem DOM (SPEC 2026-12-22).
 *
 * O que este teste prova: `textoPuroDeMarkdown` devolve EXATAMENTE o que o
 * caminho real devolve — `textoPlano` de `copiar-texto.js`, que renderiza com
 * `markdown.js` e extrai do DOM. O DOM aqui é mínimo (só o que os dois
 * módulos usam), como no teste do renderizador; a equivalência no navegador
 * real é conferida pelo E2E.
 *
 * Sem a equivalência, a cópia e o TXT da seleção seraient diferentes do
 * "Copiar" da linha — que é o que o proprietário pediu para não acontecer.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

class TextoFalso {
  nodeType = 3;
  textContent: string;
  constructor(texto: string) { this.textContent = texto; }
}

class ElementoFalso {
  nodeType = 1;
  tagName: string;
  childNodes: (TextoFalso | ElementoFalso)[] = [];
  href = '';
  target = '';
  rel = '';
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  get children(): ElementoFalso[] {
    return this.childNodes.filter((no): no is ElementoFalso => no.nodeType === 1);
  }
  append(...nos: (TextoFalso | ElementoFalso | string)[]) {
    for (const no of nos) this.childNodes.push(typeof no === 'string' ? new TextoFalso(no) : no);
  }
  replaceChildren(...nos: (TextoFalso | ElementoFalso | string)[]) {
    this.childNodes = [];
    this.append(...nos);
  }
  get textContent(): string {
    return this.childNodes.map((no) => no.textContent).join('');
  }
  set textContent(valor: string) {
    this.childNodes = valor === '' ? [] : [new TextoFalso(valor)];
  }
}

(globalThis as Record<string, unknown>).document = {
  createElement: (tag: string) => new ElementoFalso(tag),
  createTextNode: (texto: string) => new TextoFalso(texto),
};
(globalThis as Record<string, unknown>).Node = { TEXT_NODE: 3, ELEMENT_NODE: 1 };

const { textoPlano } = await import('../../src/interface/publico/js/copiar-texto.js');
const { textoPuroDeMarkdown } = await import('../../src/interface/publico/js/texto-puro.js');

/** O caminho real (DOM) e o espelho (sem DOM) precisam concordar. */
const conferir = (markdown: string) => assert.equal(textoPuroDeMarkdown(markdown), textoPlano(markdown), `markdown: ${JSON.stringify(markdown)}`);

const RESUMO_LONGO = '## Resumo do vídeo\n\nPrimeiro parágrafo com **ênfase** e um [link](https://exemplo.test/x).\n\n'
  + '- ponto um\n- ponto dois\n- ponto três\n\n1. primeiro passo\n2. segundo passo\n\n> Uma citação.\n\n'
  + '```txt\nlinha de código 1\nlinha de código 2\n```\n\n---\n\nParágrafo final.';

const CASOS: string[] = [
  // vazios e só marcação
  '', '   ', '\n\n', '# ', '- ', '> ', '---', '***', '___',
  // títulos
  '# Um\n\n### Três\n\n###### Seis', '## Pontos principais', '### Fechado ###', '##   Espaços   ', '# a # b',
  '#', '#sem espaço', '####### sete', '## **Forte** e `código`', '## [Link](https://exemplo.test/x)',
  // parágrafos
  'Parágrafo 1\n\nParágrafo 2', 'linha um\nlinha dois\nlinha três', 'a\n\n\n\nb', '   texto com espaços   ',
  'texto\n---\ntexto2', 'texto\n***\ntexto2', 'texto\n- - -\ntexto2', 'texto\n``inline``\ntexto2',
  // listas
  '- Primeiro ponto\n- Segundo ponto', '* a\n* b', '+ a\n+ b', '1. Primeiro\n2. Segundo', '1) Primeiro\n2) Segundo',
  '3. começa no três\n4. segue', '- um\n\n- outro', '1. um\n2. dois\n\n1. outro\n2. mais',
  '- a\n1. b\n- c', '  - indentado\n    - mais', '- item com **forte** e [link](https://exemplo.test/x)',
  '- item com espaço no fim   \n- outro', '-', '- ', '-  dois espaços', '1.', '1. ',
  // citação
  '> Citação em bloco\ncontinua', '> um\n> dois', '>\n> dois', '> ', '> **forte**', '> [link](https://exemplo.test/x)',
  // regra horizontal
  '---\n\nDepois da regra', '* * *\n\ntexto', '- - -\n\ntexto', '___', '----',
  // código
  'Antes\n```js\nconst x = 1;\n```\nDepois', '~~~python\nprint(1)\n~~~', '```\n# não é título\n**não é forte**\n```',
  '```\nlinha 1\n\nlinha 3\n```', '```\n```', '```\naberto para sempre', '```txt\ncom espaços   \n   e indentação\n```',
  '```\n**forte** e [link](https://exemplo.test/x)\n```', '~~~', '``` ',
  // ênfase
  '**Forte** e *itálico* e _sublinhado_ e ~~riscado~~ e `código`', '**a** **b**', '*a* *b*', '**com espaço ** dentro**',
  'um *asterisco solto', 'um **asterisco duplo solto', 'a_b_c', 'a*b*c', '`código com **forte** dentro`',
  '~~riscado com **forte**~~', '***triplo***',
  // links
  'Veja [o guia](https://exemplo.test/guia) e [outro](https://exemplo.test/x "título").',
  '![capa](https://exemplo.test/capa.png)', '[clique](javascript:alert(1))', '[](https://exemplo.test/sem-rotulo)',
  '[a](https://exemplo.test/x) texto depois', 'texto antes [a](https://exemplo.test/x)', '[a]( /caminho )',
  '[a](mailto:alguem@exemplo.test)', '[a](https://exemplo.test/x "com aspas") e [b](https://exemplo.test/y)',
  '[**forte**](https://exemplo.test/x)', '[a](javascript:alert(1)) com **forte**', '![alt](javascript:alert(1))',
  // quebras de linha
  'a\r\nb\r\n\r\nc', 'a\rb', 'a\r\n\r\n- item\r\n- item',
  // unicode e espaços especiais
  'Ação e coração 💚', 'espaço\u00a0inquebrável', '**força** 💪 e `código`',
  // tags e tabelas: texto, como no renderizador
  '<b>negrito</b> e <script>alerta()</script>', '| a | b |\n| - | - |\n| 1 | 2 |',
  // resumo realisticamente longo
  RESUMO_LONGO,
];

test('equivalência: o texto puro sem DOM é o mesmo do caminho real, caso a caso', () => {
  for (const markdown of CASOS) conferir(markdown);
});

test('equivalência: documentos gerados (semente fixa) também coincidem', () => {
  // Gerador determinístico: qualquer mudança de regra que afete uma
  // combinação ainda não listada aparece aqui.
  let semente = 20261222;
  const sorteio = (limite: number) => {
    semente = (semente * 1103515245 + 12345) % 2147483648;
    return semente % limite;
  };
  const pedacos = [
    '# Título', '## Subtítulo ##', 'Parágrafo simples.', 'linha que continua o parágrafo',
    '- item', '* item', '+ item', '1. item', '2) item', '> citação', '> outra citação', '---', '***',
    '```js\nconst x = 1;\n```', '~~~\ntexto\n~~~', '**forte** no texto', '*itálico* no texto',
    '[link](https://exemplo.test/x)', '[link](javascript:alert(1))', '![imagem](https://exemplo.test/i.png)',
    '`código` inline', '~~riscado~~', '', '', '   ', 'texto com espaço no fim   ', '#', '- ',
  ];
  for (let documento = 0; documento < 600; documento++) {
    const linhas: string[] = [];
    const quantidade = 1 + sorteio(14);
    for (let i = 0; i < quantidade; i++) linhas.push(pedacos[sorteio(pedacos.length)] ?? '');
    conferir(linhas.join('\n'));
    conferir(linhas.join('\r\n'));
  }
});

test('formato: blocos separados por linha em branco; itens de lista um por linha', () => {
  assert.equal(textoPuroDeMarkdown('## Pontos principais\n- Primeiro\n- Segundo'), 'Pontos principais\n\n- Primeiro\n- Segundo');
  assert.equal(textoPuroDeMarkdown('Parágrafo 1\n\nParágrafo 2'), 'Parágrafo 1\n\nParágrafo 2');
  assert.equal(textoPuroDeMarkdown('a\nb'), 'a b');
  assert.equal(textoPuroDeMarkdown('1. um\n2. dois'), '1. um\n2. dois');
  assert.equal(textoPuroDeMarkdown('> Citação'), 'Citação');
  assert.equal(textoPuroDeMarkdown('**Forte** e `código`'), 'Forte e código');
  assert.equal(textoPuroDeMarkdown('Veja [o guia](https://exemplo.test/guia).'), 'Veja o guia.');
  assert.equal(textoPuroDeMarkdown(''), '');
  assert.equal(textoPuroDeMarkdown(null as unknown as string), '');
});

test('nenhum marcador de Markdown sobra no texto puro', () => {
  const texto = textoPuroDeMarkdown(RESUMO_LONGO);
  assert.ok(texto.startsWith('Resumo do vídeo\n\nPrimeiro parágrafo com ênfase e um link.'));
  assert.ok(texto.includes('\n\n- ponto um\n- ponto dois\n- ponto três\n\n1. primeiro passo\n2. segundo passo\n\n'));
  assert.ok(texto.includes('Uma citação.'));
  assert.ok(texto.includes('linha de código 1\nlinha de código 2'));
  assert.ok(texto.endsWith('Parágrafo final.'));
  assert.ok(!/[*_~]/.test(texto.replace(/linha de código[\s\S]*/, '')), 'sem ênfase fora do bloco de código');
});
