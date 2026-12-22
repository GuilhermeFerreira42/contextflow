/**
 * Montagem do conteúdo da seleção para copiar e exportar (SPEC 2026-12-22).
 *
 * Funções puras: recebem os itens que o motor devolveu e devolvem texto,
 * nomes de arquivo e a mensagem de resultado. O que este teste fixa é o
 * contrato visível ao usuário — formato dos blocos, tempo legível, nomes
 * seguros para Windows, colisões e as frases da linha de status.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ItemConteudo, SegmentoConteudo } from '../../src/interface/publico/js/exportar-selecao.js';

const {
  LIMITE_TITULO, blocoDoItem, contarMotivos, conteudoDoItem, itensComConteudo, mensagemDeResultado,
  montarArquivos, montarTextoDeCopia, nomeDeArquivo, nomeDoZip, nomeSeguro, temConteudo, tempoLegivel,
} = await import('../../src/interface/publico/js/exportar-selecao.js');

const resumo = (id: string, titulo: string, texto: string): ItemConteudo => ({ id, titulo, motivo: null, texto });
const transcricao = (id: string, titulo: string, segmentos: SegmentoConteudo[]): ItemConteudo => ({ id, titulo, motivo: null, segmentos });
const semResumo = (id: string, titulo: string): ItemConteudo => ({ id, titulo, motivo: 'sem_resumo' });
const semTranscricao = (id: string, titulo: string): ItemConteudo => ({ id, titulo, motivo: 'sem_transcricao' });
const inexistente = (id: string): ItemConteudo => ({ id, titulo: null, motivo: 'nao_encontrado' });

const MARKDOWN = '## Pontos principais\n\n- Primeiro ponto\n- Segundo ponto\n\n1. passo um\n2. passo dois';
const SEGMENTOS: SegmentoConteudo[] = [
  { inicioMs: 0, fimMs: 2000, texto: 'Bem-vindo.' },
  { inicioMs: 754000, fimMs: 760000, texto: 'Depois de doze minutos.' },
  { inicioMs: 4355000, fimMs: 4360000, texto: 'Depois de uma hora.' },
];

/* ------------------------------------------------------------------ tempo ---- */

test('tempo legível: [mm:ss] até 59:59 e [h:mm:ss] a partir de uma hora', () => {
  assert.equal(tempoLegivel(0), '[00:00]');
  assert.equal(tempoLegivel(1234), '[00:01]', 'arredonda para baixo');
  assert.equal(tempoLegivel(754000), '[12:34]');
  assert.equal(tempoLegivel(3599999), '[59:59]');
  assert.equal(tempoLegivel(3600000), '[1:00:00]');
  assert.equal(tempoLegivel(4355000), '[1:12:35]');
  assert.equal(tempoLegivel(36000000), '[10:00:00]');
  for (const invalido of [-1, Number.NaN, Number.POSITIVE_INFINITY, undefined, null, '70000']) {
    assert.equal(tempoLegivel(invalido as unknown as number), '[00:00]', `valor ${String(invalido)}`);
  }
});

/* ----------------------------------------------------------------- blocos ---- */

test('resumo: TXT e cópia são texto puro com o título primeiro; MD mantém o Markdown com # Título', () => {
  const item = resumo('a', 'Título do vídeo', MARKDOWN);
  assert.equal(blocoDoItem(item, 'resumo', 'txt'), 'Título do vídeo\n\nPontos principais\n\n- Primeiro ponto\n- Segundo ponto\n\n1. passo um\n2. passo dois');
  assert.equal(blocoDoItem(item, 'resumo', 'md'), `# Título do vídeo\n\n${MARKDOWN}`);
  assert.equal(conteudoDoItem(item, 'resumo', 'md'), MARKDOWN);
  // CRLF do texto original não chega ao arquivo MD.
  assert.equal(conteudoDoItem(resumo('a', 'T', '## A\r\n- b\r\n'), 'resumo', 'md'), '## A\n- b');
});

test('transcrição: segmentos na ordem, um por linha, com o tempo; MD em negrito', () => {
  const item = transcricao('a', 'Título do vídeo', SEGMENTOS);
  assert.equal(conteudoDoItem(item, 'transcricao', 'txt'), '[00:00] Bem-vindo.\n[12:34] Depois de doze minutos.\n[1:12:35] Depois de uma hora.');
  assert.equal(conteudoDoItem(item, 'transcricao', 'md'), '**[00:00]** Bem-vindo.\n**[12:34]** Depois de doze minutos.\n**[1:12:35]** Depois de uma hora.');
  assert.equal(blocoDoItem(item, 'transcricao', 'txt'), `Título do vídeo\n\n${conteudoDoItem(item, 'transcricao', 'txt')}`);
  assert.equal(blocoDoItem(item, 'transcricao', 'md'), `# Título do vídeo\n\n${conteudoDoItem(item, 'transcricao', 'md')}`);
});

test('transcrição: quebras dentro do segmento viram espaço; segmento sem texto fica só com o tempo', () => {
  const item = transcricao('a', 'T', [{ inicioMs: 1000, texto: 'linha um\nlinha dois' }, { inicioMs: 2000, texto: '   ' }]);
  assert.equal(conteudoDoItem(item, 'transcricao', 'txt'), '[00:01] linha um linha dois\n[00:02]');
  assert.equal(conteudoDoItem(item, 'transcricao', 'md'), '**[00:01]** linha um linha dois\n**[00:02]**');
});

test('bloco: título em uma linha só; nenhum metadado além do título', () => {
  const item = resumo('a', 'Título\ncom quebra', 'Resumo.');
  assert.equal(blocoDoItem(item, 'resumo', 'txt'), 'Título com quebra\n\nResumo.');
  const bloco = blocoDoItem(transcricao('a', 'T', SEGMENTOS), 'transcricao', 'txt');
  assert.deepEqual(bloco.split('\n').filter(linha => linha.trim()), ['T', '[00:00] Bem-vindo.', '[12:34] Depois de doze minutos.', '[1:12:35] Depois de uma hora.']);
});

/* ------------------------------------------------------------------ cópia ---- */

test('cópia: blocos de quem tem conteúdo, na ordem, separados por uma linha em branco', () => {
  const itens = [
    resumo('a', 'Vídeo A', '## A\n\nTexto A.'),
    semResumo('b', 'Vídeo B'),
    resumo('c', 'Vídeo C', '## C\n\nTexto C.'),
    inexistente('d'),
    resumo('e', 'Vídeo E', 'Texto E.'),
  ];
  assert.equal(montarTextoDeCopia(itens, 'resumo'), 'Vídeo A\n\nA\n\nTexto A.\n\nVídeo C\n\nC\n\nTexto C.\n\nVídeo E\n\nTexto E.');
  assert.deepEqual(itensComConteudo(itens, 'resumo').map(item => item.id), ['a', 'c', 'e']);
  assert.equal(montarTextoDeCopia(itens, 'transcricao'), '', 'ninguém tem transcrição');
  assert.deepEqual(contarMotivos(itens), { sem_resumo: 1, sem_transcricao: 0, nao_encontrado: 1 });
  const [comResumo, semResumoNaLista] = itens;
  assert.ok(comResumo && semResumoNaLista, 'os dois primeiros itens existem');
  assert.equal(temConteudo(comResumo, 'resumo'), true);
  assert.equal(temConteudo(comResumo, 'transcricao'), false);
  assert.equal(temConteudo(semTranscricao('x', 'X'), 'transcricao'), false);
  assert.equal(temConteudo(transcricao('x', 'X', []), 'transcricao'), false, 'sem segmentos não é conteúdo');
  assert.equal(temConteudo(resumo('x', 'X', '   '), 'resumo'), false, 'texto em branco não é conteúdo');
});

/* ------------------------------------------------------------------ nomes ---- */

test('nome seguro: sem caracteres proibidos, sem ponto ou espaço no fim, em uma linha', () => {
  assert.equal(nomeSeguro('Como fazer: 10 dicas?'), 'Como fazer 10 dicas');
  assert.equal(nomeSeguro('a/b\\c:d*e?f"g<h>i|j'), 'abcdefghij');
  assert.equal(nomeSeguro('Título com ponto no fim.'), 'Título com ponto no fim');
  assert.equal(nomeSeguro('Título com espaço no fim   '), 'Título com espaço no fim');
  assert.equal(nomeSeguro('Título com ponto e espaço. '), 'Título com ponto e espaço');
  assert.equal(nomeSeguro('  espaços  nas  pontas  '), 'espaços nas pontas');
  assert.equal(nomeSeguro('linha 1\nlinha 2'), 'linha 1 linha 2');
  assert.equal(nomeSeguro('com\u0007controle\u0000'), 'comcontrole');
  for (const vazio of ['', '   ', '...', '///', ':::', null, undefined]) assert.equal(nomeSeguro(vazio as string), 'video', `título ${JSON.stringify(vazio)}`);
});

test('nome seguro: limitado a 100 caracteres, sem cortar caractere e sem terminar em ponto', () => {
  const longo = 'A'.repeat(150);
  assert.equal(nomeSeguro(longo), 'A'.repeat(LIMITE_TITULO));
  assert.equal(nomeSeguro('B'.repeat(99) + '. ' + 'C'.repeat(20)), 'B'.repeat(99), 'o ponto que sobraria no corte sai');
  assert.equal(nomeSeguro('💚'.repeat(120)), '💚'.repeat(LIMITE_TITULO), 'emoji não é partido ao meio');
  assert.equal(nomeDeArquivo('Titulo do video', 'resumo', 'txt'), 'Titulo do video - resumo.txt');
  assert.equal(nomeDeArquivo('Titulo do video', 'transcricao', 'md'), 'Titulo do video - transcricao.md');
  assert.equal(nomeDeArquivo('A: B?', 'resumo', 'md'), 'A B - resumo.md');
});

test('arquivos: um por vídeo com conteúdo, na ordem; colisão recebe (2), (3)', () => {
  const itens = [
    resumo('a', 'Mesmo título', 'A'),
    semResumo('b', 'Mesmo título'),
    resumo('c', 'Mesmo título', 'C'),
    resumo('d', 'MESMO TÍTULO', 'D'),
    resumo('e', 'Outro: título', 'E'),
  ];
  const arquivos = montarArquivos(itens, 'resumo', 'txt');
  assert.deepEqual(arquivos.map(arquivo => arquivo.nome), [
    'Mesmo título - resumo.txt',
    'Mesmo título (2) - resumo.txt',
    'MESMO TÍTULO (3) - resumo.txt',
    'Outro título - resumo.txt',
  ]);
  // O nome é seguro; o conteúdo guarda o título como ele é.
  assert.deepEqual(arquivos.map(arquivo => arquivo.conteudo), ['Mesmo título\n\nA\n', 'Mesmo título\n\nC\n', 'MESMO TÍTULO\n\nD\n', 'Outro: título\n\nE\n']);
  // Um nome que já traria "(2)" não colide com o "(2)" gerado.
  const comParenteses = montarArquivos([resumo('a', 'X', '1'), resumo('b', 'X (2)', '2'), resumo('c', 'X', '3')], 'resumo', 'md');
  assert.deepEqual(comParenteses.map(arquivo => arquivo.nome), ['X - resumo.md', 'X (2) - resumo.md', 'X (3) - resumo.md']);
});

test('nome do ZIP: contextflow-resumos-AAAAMMDD-HHMM.zip, hora local', () => {
  assert.equal(nomeDoZip('resumo', new Date(2026, 11, 22, 10, 30)), 'contextflow-resumos-20261222-1030.zip');
  assert.equal(nomeDoZip('transcricao', new Date(2026, 11, 22, 10, 30)), 'contextflow-transcricoes-20261222-1030.zip');
  assert.equal(nomeDoZip('resumo', new Date(2026, 0, 5, 9, 5)), 'contextflow-resumos-20260105-0905.zip');
});

/* --------------------------------------------------------------- mensagens ---- */

test('mensagens: total, parcial com o motivo, nenhum com conteúdo', () => {
  assert.equal(mensagemDeResultado({ acao: 'copiar', tipo: 'resumo', total: 5, incluidos: 5, motivos: {} }), 'Copiados 5 vídeos.');
  assert.equal(mensagemDeResultado({ acao: 'copiar', tipo: 'resumo', total: 1, incluidos: 1, motivos: {} }), 'Copiado 1 vídeo.');
  assert.equal(mensagemDeResultado({ acao: 'copiar', tipo: 'resumo', total: 5, incluidos: 3, motivos: { sem_resumo: 2 } }), 'Copiados 3 de 5 vídeos. 2 sem resumo foram pulados.');
  assert.equal(mensagemDeResultado({ acao: 'copiar', tipo: 'transcricao', total: 5, incluidos: 1, motivos: { sem_transcricao: 4 } }), 'Copiado 1 de 5 vídeos. 4 sem transcrição foram pulados.');
  assert.equal(mensagemDeResultado({ acao: 'copiar', tipo: 'resumo', total: 2, incluidos: 1, motivos: { sem_resumo: 1 } }), 'Copiado 1 de 2 vídeos. 1 sem resumo foi pulado.');
  assert.equal(
    mensagemDeResultado({ acao: 'copiar', tipo: 'resumo', total: 5, incluidos: 2, motivos: { sem_resumo: 1, sem_transcricao: 1, nao_encontrado: 1 } }),
    'Copiados 2 de 5 vídeos. 1 sem resumo, 1 sem transcrição e 1 não encontrado foram pulados.',
  );
  assert.equal(
    mensagemDeResultado({ acao: 'exportar', tipo: 'resumo', total: 5, incluidos: 2, motivos: { sem_resumo: 2, nao_encontrado: 1 }, arquivo: 'contextflow-resumos-20261222-1030.zip' }),
    'Exportados 2 de 5 vídeos. 2 sem resumo e 1 não encontrado foram pulados. Arquivo: contextflow-resumos-20261222-1030.zip.',
  );
});

test('mensagens: nenhum com conteúdo explica e não diz que copiou nem exportou', () => {
  assert.equal(mensagemDeResultado({ acao: 'copiar', tipo: 'resumo', total: 5, incluidos: 0 }), 'Nenhum dos 5 vídeos selecionados tem resumo. Nada foi copiado.');
  assert.equal(mensagemDeResultado({ acao: 'copiar', tipo: 'resumo', total: 1, incluidos: 0 }), 'O vídeo selecionado não tem resumo. Nada foi copiado.');
  assert.equal(mensagemDeResultado({ acao: 'copiar', tipo: 'transcricao', total: 3, incluidos: 0 }), 'Nenhum dos 3 vídeos selecionados tem transcrição. Nada foi copiado.');
  assert.equal(mensagemDeResultado({ acao: 'exportar', tipo: 'resumo', total: 2, incluidos: 0 }), 'Nenhum dos 2 vídeos selecionados tem resumo. Nada foi exportado.');
  assert.equal(mensagemDeResultado({ acao: 'exportar', tipo: 'transcricao', total: 1, incluidos: 0 }), 'O vídeo selecionado não tem transcrição. Nada foi exportado.');
});

test('mensagens: exportação com arquivo', () => {
  assert.equal(mensagemDeResultado({ acao: 'exportar', tipo: 'resumo', total: 1, incluidos: 1, arquivo: 'T - resumo.txt' }), 'Exportado 1 vídeo. Arquivo: T - resumo.txt.');
  assert.equal(mensagemDeResultado({ acao: 'exportar', tipo: 'transcricao', total: 3, incluidos: 3, arquivo: 'contextflow-transcricoes-20261222-1030.zip' }), 'Exportados 3 vídeos. Arquivo: contextflow-transcricoes-20261222-1030.zip.');
});
