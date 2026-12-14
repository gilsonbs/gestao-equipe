import { diasNoMes } from './dates';

export type Ritmo = {
  diasNoMes: number;
  /** Dias já transcorridos (0 em mês futuro, todos em mês passado). */
  diaDecorrido: number;
  diasRestantes: number;
  mediaDiaria: number;
  projecao: number;
  necessarioPorDia: number;
  situacao: 'success' | 'warning' | 'danger';
};

/** Projeção linear do mês a partir do realizado até hoje. */
export function calcularRitmo(meta: number, realizado: number, mes: number, ano: number, hoje = new Date()): Ritmo {
  const total = diasNoMes(mes, ano);
  const mesHoje = hoje.getMonth() + 1;
  const anoHoje = hoje.getFullYear();
  const ehAtual = mesHoje === mes && anoHoje === ano;
  const ehFuturo = ano > anoHoje || (ano === anoHoje && mes > mesHoje);

  const diaDecorrido = ehAtual ? hoje.getDate() : ehFuturo ? 0 : total;
  const diasRestantes = ehAtual ? total - hoje.getDate() : 0;
  const mediaDiaria = diaDecorrido > 0 ? realizado / diaDecorrido : 0;
  const projecao = mediaDiaria > 0 ? Math.round(mediaDiaria * total) : realizado;
  const necessarioPorDia = diasRestantes > 0 ? Math.max(meta - realizado, 0) / diasRestantes : 0;
  const situacao = projecao >= meta ? 'success' : projecao >= meta * 0.85 ? 'warning' : 'danger';

  return { diasNoMes: total, diaDecorrido, diasRestantes, mediaDiaria, projecao, necessarioPorDia, situacao };
}

export type LancamentoLoja = { valor_total: number | string; data_venda: string | null };

/**
 * Soma acumulada dia a dia a partir dos lançamentos de vendas_loja.
 *
 * Retorna null quando menos da metade do valor tem data_venda: nesse caso
 * a curva diária mentiria (o grosso cairia no "sem data") e o gráfico
 * volta para a linha reta entre o dia 1 e hoje.
 */
export function acumuladoDiario(lancamentos: LancamentoLoja[], mes: number, ano: number, ateDia: number): number[] | null {
  const total = diasNoMes(mes, ano);
  const porDia = new Array<number>(total + 1).fill(0);
  let comData = 0;
  let semData = 0;
  const prefixo = `${ano}-${String(mes).padStart(2, '0')}-`;

  for (const l of lancamentos) {
    const v = Number(l.valor_total) || 0;
    if (l.data_venda && l.data_venda.startsWith(prefixo)) {
      const dia = Number(l.data_venda.slice(8, 10));
      if (dia >= 1 && dia <= total) { porDia[dia] += v; comData += v; continue; }
    }
    semData += v;
  }
  if (comData === 0 || comData < (comData + semData) / 2) return null;

  const serie: number[] = [0];
  for (let d = 1; d <= Math.min(ateDia, total); d++) serie.push(serie[d - 1] + porDia[d]);
  // O que não tem data entra no último ponto, para o total bater com o card.
  serie[serie.length - 1] += semData;
  return serie;
}
