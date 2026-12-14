/**
 * Ranking operacional — fórmula explícita e configurável.
 *
 * Antes a pontuação era um número mágico no meio do dashboard. Agora os
 * pesos ficam na tabela `configuracoes` (o gestor ajusta em Metas) e a
 * tela mostra exatamente como cada ponto foi calculado.
 */

export type PesosRanking = {
  /** Pontos por ponto percentual de meta atingido (100% × 10 = 1000). */
  meta: number;
  /** Pontos por atendimento lançado. */
  atendimento: number;
  /** A cada quantos reais vendidos se ganha 1 ponto (0 = não conta). */
  reaisPorPonto: number;
};

/** Mesmos pesos da fórmula antiga, para o ranking não mudar do nada. */
export const PESOS_PADRAO: PesosRanking = { meta: 10, atendimento: 1.5, reaisPorPonto: 500 };

export type LinhaDesempenho = {
  funcionario_id: string;
  nome: string | null;
  cargo?: string | null;
  valor_meta: number | string | null;
  valor_realizado: number | string | null;
  percentual: number | string | null;
  num_atendimentos?: number | string | null;
  ticket_medio?: number | string | null;
};

export type ItemRanking = {
  funcionario_id: string;
  nome: string;
  cargo: string | null;
  pct: number;
  atendimentos: number;
  ticket: number;
  vendido: number;
  pontos: { meta: number; atendimento: number; venda: number; total: number };
};

export function normalizarPesos(p: Partial<PesosRanking> | null | undefined): PesosRanking {
  const n = (v: unknown, padrao: number) => {
    const x = Number(v);
    return Number.isFinite(x) && x >= 0 ? x : padrao;
  };
  return {
    meta: n(p?.meta, PESOS_PADRAO.meta),
    atendimento: n(p?.atendimento, PESOS_PADRAO.atendimento),
    reaisPorPonto: n(p?.reaisPorPonto, PESOS_PADRAO.reaisPorPonto),
  };
}

export function calcularRanking(linhas: LinhaDesempenho[], pesos: PesosRanking = PESOS_PADRAO): ItemRanking[] {
  return linhas
    .filter(d => Number(d.valor_realizado) > 0 || Number(d.valor_meta) > 0)
    .map(d => {
      const pct = Number(d.percentual ?? 0) || 0;
      const atendimentos = Number(d.num_atendimentos ?? 0) || 0;
      const vendido = Number(d.valor_realizado ?? 0) || 0;
      const pMeta = pct * pesos.meta;
      const pAtend = atendimentos * pesos.atendimento;
      const pVenda = pesos.reaisPorPonto > 0 ? vendido / pesos.reaisPorPonto : 0;
      return {
        funcionario_id: d.funcionario_id,
        nome: d.nome ?? '—',
        cargo: d.cargo ?? null,
        pct,
        atendimentos,
        ticket: Number(d.ticket_medio ?? 0) || 0,
        vendido,
        pontos: {
          meta: Math.round(pMeta),
          atendimento: Math.round(pAtend),
          venda: Math.round(pVenda),
          total: Math.round(pMeta + pAtend + pVenda),
        },
      };
    })
    .sort((a, b) => b.pontos.total - a.pontos.total || a.nome.localeCompare(b.nome, 'pt-BR'));
}

/** Texto da fórmula, exibido no próprio card. */
export function descreverFormula(p: PesosRanking): string {
  const partes = [
    p.meta > 0 ? `% da meta × ${fmt(p.meta)}` : '',
    p.atendimento > 0 ? `atendimentos × ${fmt(p.atendimento)}` : '',
    p.reaisPorPonto > 0 ? `1 ponto a cada R$ ${fmt(p.reaisPorPonto)} vendidos` : '',
  ].filter(Boolean);
  return partes.length ? partes.join(' + ') : 'nenhum critério ativo';
}

const fmt = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
