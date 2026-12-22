/**
 * Acumulador de fluxo SSE (SPEC 2026-12-21, streaming visual).
 *
 * Funções puras: nenhum provedor, nenhuma rede. O que importa aqui é a
 * reconstituição fiel do fluxo — inclusive quando os pedaços chegam cortados
 * no meio da linha, do evento ou de um caractere.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AcumuladorFluxo, pareceFluxo, type DeltaFluxo } from '../../src/motor/src/modulos/resumos/fluxo.ts';

const evento = (json: unknown) => `data: ${JSON.stringify(json)}\n\n`;
const delta = (campos: Record<string, unknown>) => evento({ id: 'chatcmpl-lab', model: 'meu-pool', object: 'chat.completion.chunk', choices: [{ index: 0, delta: campos, finish_reason: null }] });
const fim = (finish = 'stop') => evento({ id: 'chatcmpl-lab', model: 'meu-pool', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: finish }] });
const FEITO = 'data: [DONE]\n\n';

/** Escreve o fluxo em pedaços de `n` caracteres (corte no meio da linha/evento). */
function emPedacos(fluxo: string, n: number, aoDelta?: (d: DeltaFluxo) => void) {
  const acc = new AcumuladorFluxo(aoDelta);
  for (let i = 0; i < fluxo.length; i += n) acc.escrever(fluxo.slice(i, i + n));
  return acc.fim();
}

test('1. raciocínio e texto final são acumulados separadamente, com uso e fim normal', () => {
  const recebidos: DeltaFluxo[] = [];
  const r = emPedacos(
    delta({ role: 'assistant' })
    + delta({ reasoning_content: 'Penso ' }) + delta({ reasoning_content: 'primeiro.' })
    + delta({ content: 'Resu' }) + delta({ content: 'mo final.' })
    + fim('stop')
    + evento({ id: 'chatcmpl-lab', model: 'meu-pool', choices: [], usage: { prompt_tokens: 31, completion_tokens: 7 } })
    + FEITO,
    7, d => recebidos.push(d),
  );
  assert.equal(r.raciocinio, 'Penso primeiro.');
  assert.equal(r.texto, 'Resumo final.');
  assert.equal(r.json.choices[0].message.content, 'Resumo final.');
  assert.equal(r.json.choices[0].message.reasoning_content, 'Penso primeiro.');
  assert.equal(r.json.choices[0].message.reasoning, undefined, 'o campo alternativo não é inventado');
  assert.equal(r.json.choices[0].finish_reason, 'stop');
  assert.deepEqual(r.json.usage, { prompt_tokens: 31, completion_tokens: 7 });
  assert.equal(r.json.id, 'chatcmpl-lab');
  assert.equal(r.json.model, 'meu-pool');
  assert.equal(r.eventos, 7);
  assert.equal(r.completo, true);
  assert.deepEqual(recebidos, [
    { raciocinio: 'Penso ' }, { raciocinio: 'primeiro.' }, { texto: 'Resu' }, { texto: 'mo final.' },
  ]);
});

test('2. o resultado é o mesmo para qualquer recorte do fluxo', () => {
  const fluxo = delta({ role: 'assistant', content: 'áéíóú — ção ' }) + delta({ reasoning: 'r' }) + delta({ content: 'final' }) + fim() + FEITO;
  const referencia = emPedacos(fluxo, fluxo.length);
  for (const n of [1, 2, 3, 5, 8, 13, 21, 34, 55]) {
    const r = emPedacos(fluxo, n);
    assert.equal(r.texto, referencia.texto, `recorte de ${n}`);
    assert.equal(r.raciocinio, referencia.raciocinio, `recorte de ${n}`);
    assert.equal(r.json.choices[0].finish_reason, 'stop', `recorte de ${n}`);
    assert.equal(r.eventos, referencia.eventos, `recorte de ${n}`);
  }
});

test('3. CRLF, comentários, linhas de evento e vários data: no mesmo evento', () => {
  const acc = new AcumuladorFluxo();
  // Evento com JSON partido em duas linhas `data:` e cercado de linhas que não
  // mudam o conteúdo; terminadores CRLF.
  acc.escrever(': keep-alive\r\nevent: message\r\nid: 42\r\nretry: 1000\r\n');
  acc.escrever('data: {"id":"x","choices":[{"index":0,"delta":{"content":"junção"\r\n');
  acc.escrever('data: }}]}\r\n\r\n');
  acc.escrever('data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\r\n\r\ndata: [DONE]\r\n\r\n');
  const r = acc.fim();
  assert.equal(r.texto, 'junção');
  assert.equal(r.json.choices[0].finish_reason, 'stop');
  assert.equal(r.completo, true);
});

test('4. o último evento sem linha em branco no fim ainda é processado', () => {
  const acc = new AcumuladorFluxo();
  acc.escrever(delta({ content: 'sem quebra final' }));
  acc.escrever('data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}');
  const r = acc.fim();
  assert.equal(r.texto, 'sem quebra final');
  assert.equal(r.completo, true);
});

test('5. recusa, ferramenta e finish_reason de limite chegam à classificação', () => {
  const recusa = emPedacos(delta({ refusal: 'Não posso.' }) + fim('content_filter') + FEITO, 9);
  assert.equal(recusa.json.choices[0].message.refusal, 'Não posso.');
  assert.equal(recusa.json.choices[0].finish_reason, 'content_filter');

  const ferramenta = emPedacos(delta({ tool_calls: [{ index: 0, id: 'x', function: { name: 'buscar', arguments: '{"q":1}' } }] }) + fim('tool_calls') + FEITO, 11);
  assert.equal(ferramenta.json.choices[0].message.tool_calls.length, 1);
  assert.equal(JSON.stringify(ferramenta.json).includes('buscar'), false, 'nome e argumentos da ferramenta não são guardados');

  const limite = emPedacos(delta({ content: 'cortado' }) + fim('length') + FEITO, 6);
  assert.equal(limite.json.choices[0].finish_reason, 'length');
  assert.equal(limite.texto, 'cortado');
});

test('6. evento inválido, evento que não é objeto e fluxo vazio são resposta_invalida', () => {
  // O erro sai na leitura, assim que o evento é processado — quem lê o fluxo
  // (`lerCorpo`) está dentro do `try` e o transforma em falha da chamada.
  const invalido = new AcumuladorFluxo();
  assert.throws(() => { invalido.escrever('data: {isto não é JSON}\n\n'); invalido.fim(); },
    (e: any) => e.codigo === 'resposta_invalida' && e.statusHttp === 502);

  const naoObjeto = new AcumuladorFluxo();
  assert.throws(() => { naoObjeto.escrever('data: 42\n\n'); naoObjeto.fim(); },
    (e: any) => e.codigo === 'resposta_invalida');

  const vazio = new AcumuladorFluxo();
  vazio.escrever(': só comentário\n\n');
  const r = vazio.fim();
  assert.equal(r.eventos, 0);
  assert.equal(r.texto, '');
  assert.equal(r.completo, false);
});

test('7. erro dentro do fluxo é repassado; [DONE] encerra; sem [DONE] nem finish_reason não é completo', () => {
  const comErro = emPedacos(evento({ error: { message: 'CORPO-PRIVADO', code: 'x' } }), 5);
  assert.deepEqual(comErro.json.error, { message: 'CORPO-PRIVADO', code: 'x' });

  const depoisDoFim = new AcumuladorFluxo();
  depoisDoFim.escrever(delta({ content: 'a' }) + FEITO + delta({ content: 'b' }));
  assert.equal(depoisDoFim.fim().texto, 'a', 'o que vem depois de [DONE] é ignorado');

  assert.equal(emPedacos(delta({ content: 'a' }), 4).completo, false);
});

test('8. formato traz só nomes de chaves; nomes fora do padrão são contados', () => {
  const r = emPedacos(
    evento({ id: 'x', model: 'meu-pool', 'chave estranha': 1, choices: [{ index: 0, delta: { role: 'assistant', 'campo com espaço': 2, content: 'a' }, finish_reason: null }] })
    + evento({ choices: [{ index: 0, delta: { reasoning_content: 'r' }, finish_reason: null }], usage: { prompt_tokens: 1 } })
    + FEITO,
    12,
  );
  assert.deepEqual(r.formato.chaves, ['id', 'model', 'choices', 'usage']);
  assert.equal(r.formato.outras, 1);
  assert.deepEqual(r.formato.mensagem, ['role', 'content', 'reasoning_content']);
  assert.equal(r.formato.mensagemOutras, 1);
  assert.equal(r.formato.escolhas, 1);
  assert.equal(r.formato.modeloRespondido, 'meu-pool');
  assert.equal(r.formato.idResposta, 'x');
  assert.equal(JSON.stringify(r.formato).includes('estranha'), false);
});

test('9. raciocínio repetido nos dois campos entra uma vez só na prévia', () => {
  const recebidos: DeltaFluxo[] = [];
  emPedacos(delta({ reasoning_content: 'mesmo', reasoning: 'mesmo' }) + FEITO, 10, d => recebidos.push(d));
  assert.deepEqual(recebidos, [{ raciocinio: 'mesmo' }]);
});

test('10. pareceFluxo decide pelo começo do corpo e pelo content-type', () => {
  assert.equal(pareceFluxo('data: {"id"', null), true);
  assert.equal(pareceFluxo('event: message', null), true);
  assert.equal(pareceFluxo(': ping', null), true);
  assert.equal(pareceFluxo('{"id":"x"}', 'text/event-stream'), false, 'JSON é JSON, mesmo com content-type de fluxo');
  assert.equal(pareceFluxo('  {"id"', 'application/json'), false);
  assert.equal(pareceFluxo('[1,2]', 'application/json'), false);
  assert.equal(pareceFluxo('lixo', 'text/event-stream; charset=utf-8'), true);
  assert.equal(pareceFluxo('lixo', 'application/json'), false);
});
