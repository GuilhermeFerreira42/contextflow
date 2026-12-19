import { enfileirarTexto, mensagemLote } from './importar-lote.js';
import { resultadoDoItem } from './resultados-importacao.js';

/**
 * Interface de importação: formulários da tela Importações, mensagens de
 * resultado e acompanhamento do último trabalho pedido por ali.
 *
 * A interface não é dona dos dados: ela enfileira o trabalho, diz que ele
 * está na fila e, quando a fila informa a conclusão, mostra o resultado real.
 */
export function criarImportacaoUI({ api, $, acompanharPendente, carregarTrabalhos }) {
  /** Último trabalho pedido por esta tela: só ele recebe o resultado aqui. */
  let ultimoTrabalho = null;

  async function carregarDiagnostico() {
    const caixa = $('#diagnostico-ingestao');
    const texto = $('#diagnostico-texto');
    if (!caixa || !texto) return;

    try {
      const diagnostico = await api('/api/ingestao/diagnostico');
      caixa.dataset.estado = diagnostico.ytdlp.disponivel ? 'ok' : 'erro';
      texto.textContent = diagnostico.mensagem;
    } catch (erro) {
      caixa.dataset.estado = 'erro';
      texto.textContent = erro.message;
    }
  }

  async function importarVideo(evento) {
    evento.preventDefault();
    const campo = $('#url-video');
    const saida = $('#resultado-validacao');
    const botao = $('#botao-importar');
    const url = campo.value.trim();

    saida.dataset.tipo = '';
    if (!url) {
      saida.dataset.tipo = 'erro';
      saida.textContent = 'Informe uma URL do YouTube.';
      return;
    }

    botao.disabled = true;
    try {
      const trabalho = await api('/api/trabalhos', {
        method: 'POST',
        body: JSON.stringify({
          tipo: $('#tipo-importacao').value,
          escopo: { url, chaveRequisicao: crypto.randomUUID() },
        }),
      });
      acompanharTrabalho(trabalho);
      campo.value = '';
      await carregarTrabalhos();
    } catch (erro) {
      saida.dataset.tipo = 'erro';
      saida.textContent = erro.message;
    } finally {
      botao.disabled = false;
    }
  }

  async function importarLote(evento) {
    evento.preventDefault();
    const botao = evento.target.querySelector('button');
    botao.disabled = true;
    try {
      const trabalho = await enfileirarTexto(api, $('#urls-lote').value);
      acompanharTrabalho(trabalho);
      $('#urls-lote').value = '';
      await carregarTrabalhos();
    } catch (erro) {
      $('#resultado-validacao').dataset.tipo = 'erro';
      $('#resultado-validacao').textContent = erro.message;
    } finally {
      botao.disabled = false;
    }
  }

  function acompanharTrabalho(trabalho) {
    ultimoTrabalho = trabalho.id;
    acompanharPendente(trabalho.id);
    $('#resultado-validacao').dataset.tipo = 'pendente';
    $('#resultado-validacao').textContent = trabalho.lote
      ? mensagemLote(trabalho.lote)
      : 'Adicionado à fila. Você pode continuar usando a biblioteca.';
  }

  /** Um trabalho terminou: mostra o resultado se for o acompanhado por esta tela. */
  function mostrarResultadoTrabalho(trabalho) {
    if (trabalho.id !== ultimoTrabalho) return;
    const saida = $('#resultado-validacao');
    const resultado = trabalho.resultado;
    // Vídeo gravado sem legenda (ausente ou falha ao obter): o vídeo ESTÁ na
    // Biblioteca. Chamar isso de "falhou" seria mentira — é um aviso, com motivo.
    if (resultadoDoItem(trabalho)?.id === 'sem-legenda' && resultado?.video) {
      saida.dataset.tipo = 'aviso';
      saida.textContent = `${resultado.video.titulo} está na Biblioteca, sem transcrição: ${resultado.transcricao?.motivo ?? 'a legenda não pôde ser obtida.'}`;
      return;
    }
    if (trabalho.estado === 'falhou' || trabalho.estado === 'cancelado') {
      saida.dataset.tipo = 'erro';
      saida.textContent = trabalho.erro ?? 'Importação cancelada.';
      return;
    }
    if (trabalho.tipo === 'gerar-resumo') {
      saida.dataset.tipo = 'ok'; saida.textContent = 'Resumo concluído. Abra o vídeo na Biblioteca para ler.';
    } else if (resultado?.video) {
      const { video, transcricao } = resultado;
      if (transcricao.estado === 'pronta') {
        /*
         * SPEC f8, fatia 3: a classificação do motor decide o texto; quem já
         * estava na Biblioteca recebe um aviso, não um "Importado".
         */
        const efeito = resultadoDoItem(trabalho)?.id ?? resultado.efeito ?? (resultado.criado ? 'adicionado' : 'ja-existente');
        const abertura = efeito === 'adicionado' ? 'Importado'
          : efeito === 'atualizado' ? 'Já estava na Biblioteca · Atualizado' : 'Já estava na Biblioteca';
        saida.dataset.tipo = efeito === 'adicionado' ? 'ok' : 'aviso';
        saida.textContent = `${abertura} — ${video.titulo}`
          + ` · ${transcricao.quantidadeSegmentos} trechos · legenda ${transcricao.origem === 'manual' ? 'manual' : 'automática'} (${transcricao.idioma}).`;
      } else {
        saida.dataset.tipo = 'aviso';
        saida.textContent = `${video.titulo} — ${transcricao.motivo}`;
      }
    } else {
      saida.dataset.tipo = 'ok';
      saida.textContent = `Importação concluída: ${trabalho.contadores.concluidos} itens.`;
    }
  }

  function ligar() {
    $('#formulario-importacao').addEventListener('submit', importarVideo);
    $('#tipo-importacao').addEventListener('change', () => {
      $('#botao-importar').textContent = $('#tipo-importacao').value === 'importar-playlist'
        ? 'Importar playlist'
        : 'Importar vídeo';
    });
    $('#formulario-lote').addEventListener('submit', importarLote);
  }

  return { carregarDiagnostico, ligar, acompanharTrabalho, mostrarResultadoTrabalho };
}
