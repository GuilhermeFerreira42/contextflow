/**
 * Rotas HTTP de `/api/notificacoes` (SPEC f7-selecao-resultados-notificacoes, item 3).
 *
 * Leitura paginada (com filtro opcional por grupo: `importacoes` ou
 * `resumos`, SPEC f8, fatia 3), marcar como lida, remover uma e remover todas.
 * Nenhuma delas toca vídeos, resumos, coleções ou trabalhos.
 */
import type { Roteador } from '../../nucleo/http.ts';
import type { ServicoNotificacoes } from './servico.ts';

export function registrarRotasNotificacoes(roteador: Roteador, deps: { notificacoes: ServicoNotificacoes }): void {
  const { notificacoes } = deps;
  const idDoCaminho = (caminho: string) => caminho.split('/')[3]!;

  roteador
    .obter('/api/notificacoes', ({ requisicao }) => notificacoes.listar({
      limite: requisicao.consulta.get('limite') ?? undefined,
      cursor: requisicao.consulta.get('cursor') ?? undefined,
      grupo: requisicao.consulta.get('grupo') ?? undefined,
    }))
    .postar('/api/notificacoes/:id/ler', ({ requisicao }) => notificacoes.marcarLida(idDoCaminho(requisicao.caminho)))
    .remover('/api/notificacoes/:id', ({ requisicao }) => notificacoes.remover(idDoCaminho(requisicao.caminho)))
    .remover('/api/notificacoes', () => notificacoes.limpar());
}
