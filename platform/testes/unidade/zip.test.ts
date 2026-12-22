/**
 * ZIP armazenado, sem dependência (SPEC 2026-12-22).
 *
 * O teste abre o arquivo do começo ao fim com um leitor próprio, escrito
 * aqui: confere as assinaturas, o diretório central, o método armazenado, o
 * sinalizador de UTF-8, a data/hora em formato DOS e o CRC-32 de cada
 * entrada. O CRC é o que o Explorador de Arquivos do Windows confere antes de
 * abrir; o vetor "123456789" → 0xCBF43926 é o valor de referência do
 * algoritmo.
 *
 * A leitura por ferramenta independente (`python -m zipfile`, `unzip -t`) é
 * feita fora do `npm test`, porque nem toda máquina tem essas ferramentas.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { crc32, criarZip } = await import('../../src/interface/publico/js/zip.js');

const decodificador = new TextDecoder();

/** Primeiro elemento, com a checagem que `noUncheckedIndexedAccess` pede. */
function primeiro<T>(lista: T[]): T {
  const item = lista[0];
  if (item === undefined) throw new Error('lista vazia');
  return item;
}

interface EntradaLida {
  nome: string;
  flag: number;
  metodo: number;
  versaoFeita: number;
  versaoNecessaria: number;
  hora: number;
  dia: number;
  crc: number;
  tamanho: number;
  deslocamento: number;
  dados: Uint8Array;
}

/** Lê o ZIP inteiro e confere a estrutura; devolve as entradas. */
function lerZip(bytes: Uint8Array): EntradaLida[] {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fim = bytes.length - 22;
  assert.equal(dv.getUint32(fim, true), 0x06054b50, 'assinatura do fim de diretório');
  assert.equal(dv.getUint16(fim + 4, true), 0, 'um único disco');
  assert.equal(dv.getUint16(fim + 8, true), dv.getUint16(fim + 10, true), 'entradas no disco = total');
  const total = dv.getUint16(fim + 10, true);
  const tamanhoCentral = dv.getUint32(fim + 12, true);
  const inicioCentral = dv.getUint32(fim + 16, true);
  assert.equal(inicioCentral + tamanhoCentral, fim, 'o diretório central termina onde começa o fim de diretório');
  assert.equal(dv.getUint16(fim + 20, true), 0, 'sem comentário');

  const entradas: EntradaLida[] = [];
  let p = inicioCentral;
  for (let i = 0; i < total; i++) {
    assert.equal(dv.getUint32(p, true), 0x02014b50, `assinatura central da entrada ${i}`);
    const nomeLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const comentarioLen = dv.getUint16(p + 32, true);
    const deslocamento = dv.getUint32(p + 42, true);
    const nome = decodificador.decode(bytes.subarray(p + 46, p + 46 + nomeLen));

    assert.equal(dv.getUint32(deslocamento, true), 0x04034b50, `assinatura local de ${nome}`);
    const nomeLocalLen = dv.getUint16(deslocamento + 26, true);
    const extraLocalLen = dv.getUint16(deslocamento + 28, true);
    assert.equal(decodificador.decode(bytes.subarray(deslocamento + 30, deslocamento + 30 + nomeLocalLen)), nome, 'mesmo nome no cabeçalho local');
    const inicioDados = deslocamento + 30 + nomeLocalLen + extraLocalLen;
    const tamanho = dv.getUint32(p + 24, true);
    const dados = bytes.subarray(inicioDados, inicioDados + tamanho);
    const crc = dv.getUint32(p + 16, true);
    assert.equal(crc32(dados), crc, `CRC de ${nome}`);
    assert.equal(dv.getUint32(deslocamento + 14, true), crc, `CRC local de ${nome}`);
    assert.equal(dv.getUint32(deslocamento + 22, true), tamanho, `tamanho local de ${nome}`);
    assert.equal(dv.getUint32(p + 20, true), tamanho, 'armazenado: comprimido = original');

    entradas.push({
      nome,
      flag: dv.getUint16(p + 8, true),
      metodo: dv.getUint16(p + 10, true),
      versaoFeita: dv.getUint16(p + 4, true),
      versaoNecessaria: dv.getUint16(p + 6, true),
      hora: dv.getUint16(p + 12, true),
      dia: dv.getUint16(p + 14, true),
      crc,
      tamanho,
      deslocamento,
      dados,
    });
    p += 46 + nomeLen + extraLen + comentarioLen;
  }
  assert.equal(p, fim, 'o diretório central ocupa exatamente o espaço declarado');
  return entradas;
}

test('CRC-32: vetor de referência e casos básicos', () => {
  assert.equal(crc32('123456789'), 0xcbf43926);
  assert.equal(crc32(''), 0);
  assert.equal(crc32(new Uint8Array(0)), 0);
  assert.equal(crc32('a'), 0xe8b7be43);
  assert.equal(crc32('The quick brown fox jumps over the lazy dog'), 0x414fa339);
  assert.equal(crc32('ação 💚'), crc32(new TextEncoder().encode('ação 💚')), 'texto é codificado em UTF-8');
  const todos = new Uint8Array(256);
  for (let i = 0; i < 256; i++) todos[i] = i;
  assert.equal(crc32(todos), 0x29058c73);
});

test('ZIP: estrutura, UTF-8, método armazenado, data/hora DOS e leitura de volta', () => {
  const data = new Date(2026, 11, 22, 10, 30, 15);
  const binario = new Uint8Array(256);
  for (let i = 0; i < 256; i++) binario[i] = i;
  const bytes = criarZip([
    { nome: 'Ação e coração 💚 - resumo.txt', dados: 'Ação e coração 💚\n\nResumo em texto puro.\n' },
    { nome: 'vazio - resumo.txt', dados: '' },
    { nome: 'binario - transcricao.md', dados: binario },
    { nome: 'colisão (2) - resumo.txt', dados: 'x'.repeat(70000) },
  ], data);

  const entradas = lerZip(bytes);
  assert.deepEqual(entradas.map(e => e.nome), ['Ação e coração 💚 - resumo.txt', 'vazio - resumo.txt', 'binario - transcricao.md', 'colisão (2) - resumo.txt']);
  for (const entrada of entradas) {
    assert.equal(entrada.flag, 0x0800, `${entrada.nome}: bit 11 (UTF-8)`);
    assert.equal(entrada.metodo, 0, `${entrada.nome}: armazenado`);
    assert.equal(entrada.versaoNecessaria, 20);
    assert.equal(entrada.versaoFeita, 20);
    // 22/12/2026 10:30:15 → hora DOS (10<<11 | 30<<5 | 7) e dia DOS ((2026-1980)<<9 | 12<<5 | 22).
    assert.equal(entrada.hora, (10 << 11) | (30 << 5) | (15 >> 1));
    assert.equal(entrada.dia, ((2026 - 1980) << 9) | (12 << 5) | 22);
  }
  const [comAcentos, vazio, binarioLido, grande] = entradas;
  assert.ok(comAcentos && vazio && binarioLido && grande, 'as quatro entradas foram lidas');
  assert.equal(decodificador.decode(comAcentos.dados), 'Ação e coração 💚\n\nResumo em texto puro.\n');
  assert.equal(vazio.dados.length, 0);
  assert.equal(vazio.crc, 0);
  assert.deepEqual([...binarioLido.dados], [...binario]);
  assert.equal(decodificador.decode(grande.dados), 'x'.repeat(70000));

  // Cabeçalhos locais contíguos, na ordem, e cada entrada cabe antes da seguinte.
  let esperado = 0;
  for (const entrada of entradas) {
    assert.equal(entrada.deslocamento, esperado, `deslocamento de ${entrada.nome}`);
    esperado += 30 + new TextEncoder().encode(entrada.nome).length + entrada.tamanho;
  }
  // Os bytes do nome, no arquivo, são UTF-8 de verdade.
  const nomeUtf8 = new TextEncoder().encode('Ação e coração 💚 - resumo.txt');
  assert.equal(Buffer.from(bytes).includes(Buffer.from(nomeUtf8)), true, 'os bytes do nome estão em UTF-8');
});

test('ZIP: ano fora da faixa do formato DOS é ajustado; ZIP vazio é válido', () => {
  const antigo = lerZip(criarZip([{ nome: 'a.txt', dados: 'a' }], new Date(1970, 0, 1, 0, 0, 0)));
  assert.equal(primeiro(antigo).dia, (0 << 9) | (1 << 5) | 1, '1980-01-01');
  const futuro = lerZip(criarZip([{ nome: 'a.txt', dados: 'a' }], new Date(2200, 0, 1, 0, 0, 0)));
  assert.equal(primeiro(futuro).dia, ((2107 - 1980) << 9) | (1 << 5) | 1, '2107-01-01');

  const vazio = criarZip([]);
  assert.equal(vazio.length, 22, 'só o fim de diretório');
  assert.deepEqual(lerZip(vazio), []);
});

test('ZIP: nome longo demais e mais de 65.535 arquivos são erros declarados', () => {
  assert.throws(() => criarZip([{ nome: 'n'.repeat(70000), dados: 'x' }]), /longo demais/);
  const muitos = Array.from({ length: 65536 }, () => ({ nome: 'a', dados: '' }));
  assert.throws(() => criarZip(muitos), /65\.535/);
});
