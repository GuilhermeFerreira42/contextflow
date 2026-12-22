/**
 * ZIP armazenado (método 0), sem dependência (SPEC 2026-12-22).
 *
 * Por que próprio: o projeto roda sem rede e sem etapa de build no frontend;
 * a seleção pode ter centenas de vídeos e o arquivo é montado no navegador,
 * antes do download. O formato é pequeno e estável: cabeçalhos locais, dados
 * sem compressão, diretório central e fim de diretório.
 *
 * O que o Explorador de Arquivos do Windows exige e este módulo cumpre:
 *  - nomes em UTF-8 com o bit 11 do sinalizador ligado;
 *  - CRC-32 correto em cada entrada (o Windows recusa o arquivo quando o CRC
 *    não confere);
 *  - data/hora em formato DOS;
 *  - `version needed` 2.0 e `version made by` 2.0 (FAT/MS-DOS).
 *
 * Sem ZIP64: o teto é de 65.535 arquivos e 4 GiB por arquivo, e ultrapassar
 * qualquer um deles é erro declarado, não um arquivo truncado.
 */

/** Tabela do CRC-32 (polinômio refletido 0xEDB88320), calculada uma vez. */
const TABELA_CRC = (() => {
  const tabela = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let valor = i;
    for (let bit = 0; bit < 8; bit++) valor = valor & 1 ? 0xedb88320 ^ (valor >>> 1) : valor >>> 1;
    tabela[i] = valor >>> 0;
  }
  return tabela;
})();

/** CRC-32 de bytes ou de texto (codificado em UTF-8). */
export function crc32(dados) {
  const bytes = typeof dados === 'string' ? new TextEncoder().encode(dados) : dados;
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = TABELA_CRC[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

const MAXIMO_ARQUIVOS = 0xffff;
const MAXIMO_BYTES = 0xffffffff;
const ASSINATURA_LOCAL = 0x04034b50;
const ASSINATURA_CENTRAL = 0x02014b50;
const ASSINATURA_FIM = 0x06054b50;
const VERSAO = 20;
const FLAG_UTF8 = 0x0800;

/** Data e hora em formato DOS: ano a partir de 1980, mês 1–12, dia 1–31. */
function dataHoraDos(data) {
  const ano = Math.min(2107, Math.max(1980, data.getFullYear()));
  return {
    hora: (data.getHours() << 11) | (data.getMinutes() << 5) | (data.getSeconds() >> 1),
    dia: ((ano - 1980) << 9) | ((data.getMonth() + 1) << 5) | data.getDate(),
  };
}

/**
 * Monta o ZIP. `entradas` = `[{ nome, dados }]`, com `dados` em texto
 * (`string`, codificado em UTF-8) ou em bytes (`Uint8Array`). `data` é a
 * data/hora local gravada em todas as entradas.
 *
 * Devolve um `Uint8Array` pronto para `new Blob([bytes], …)`.
 */
export function criarZip(entradas, data = new Date()) {
  if (entradas.length > MAXIMO_ARQUIVOS) throw new Error('Limite de 65.535 arquivos por ZIP.');
  const codificador = new TextEncoder();
  const { hora, dia } = dataHoraDos(data);
  const partes = [];
  const centrais = [];
  let deslocamento = 0;

  for (const entrada of entradas) {
    const nome = codificador.encode(entrada.nome);
    const dados = typeof entrada.dados === 'string' ? codificador.encode(entrada.dados) : entrada.dados;
    if (nome.length > 0xffff) throw new Error(`Nome de arquivo longo demais: ${entrada.nome}`);
    if (dados.length > MAXIMO_BYTES) throw new Error(`Arquivo grande demais para o ZIP: ${entrada.nome}`);
    const crc = crc32(dados);

    const local = new Uint8Array(30 + nome.length);
    const vl = new DataView(local.buffer);
    vl.setUint32(0, ASSINATURA_LOCAL, true);
    vl.setUint16(4, VERSAO, true);
    vl.setUint16(6, FLAG_UTF8, true);
    vl.setUint16(8, 0, true); // armazenado
    vl.setUint16(10, hora, true);
    vl.setUint16(12, dia, true);
    vl.setUint32(14, crc, true);
    vl.setUint32(18, dados.length, true);
    vl.setUint32(22, dados.length, true);
    vl.setUint16(26, nome.length, true);
    vl.setUint16(28, 0, true);
    local.set(nome, 30);

    const central = new Uint8Array(46 + nome.length);
    const vc = new DataView(central.buffer);
    vc.setUint32(0, ASSINATURA_CENTRAL, true);
    vc.setUint16(4, VERSAO, true);
    vc.setUint16(6, VERSAO, true);
    vc.setUint16(8, FLAG_UTF8, true);
    vc.setUint16(10, 0, true);
    vc.setUint16(12, hora, true);
    vc.setUint16(14, dia, true);
    vc.setUint32(16, crc, true);
    vc.setUint32(20, dados.length, true);
    vc.setUint32(24, dados.length, true);
    vc.setUint16(28, nome.length, true);
    vc.setUint16(30, 0, true);
    vc.setUint16(32, 0, true);
    vc.setUint16(34, 0, true);
    vc.setUint16(36, 0, true);
    vc.setUint32(38, 0, true);
    vc.setUint32(42, deslocamento, true);
    central.set(nome, 46);

    partes.push(local, dados);
    centrais.push(central);
    deslocamento += local.length + dados.length;
  }

  const inicioCentral = deslocamento;
  let tamanhoCentral = 0;
  for (const central of centrais) {
    partes.push(central);
    tamanhoCentral += central.length;
  }

  const fim = new Uint8Array(22);
  const vf = new DataView(fim.buffer);
  vf.setUint32(0, ASSINATURA_FIM, true);
  vf.setUint16(4, 0, true);
  vf.setUint16(6, 0, true);
  vf.setUint16(8, entradas.length, true);
  vf.setUint16(10, entradas.length, true);
  vf.setUint32(12, tamanhoCentral, true);
  vf.setUint32(16, inicioCentral, true);
  vf.setUint16(20, 0, true);
  partes.push(fim);

  const total = inicioCentral + tamanhoCentral + fim.length;
  const saida = new Uint8Array(total);
  let posicao = 0;
  for (const parte of partes) {
    saida.set(parte, posicao);
    posicao += parte.length;
  }
  return saida;
}
