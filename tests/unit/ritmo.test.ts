import { describe, expect, it } from 'vitest';
import { acumuladoDiario, calcularRitmo } from '../../src/lib/ritmo';

describe('calcularRitmo', () => {
  it('projeta o mês atual linearmente', () => {
    const r = calcularRitmo(30_000, 10_000, 4, 2026, new Date(2026, 3, 10)); // 10/abr, 30 dias
    expect(r.diaDecorrido).toBe(10);
    expect(r.diasRestantes).toBe(20);
    expect(r.projecao).toBe(30_000);
    expect(r.necessarioPorDia).toBe(1000);
    expect(r.situacao).toBe('success');
  });

  it('mês passado usa todos os dias; mês futuro, nenhum', () => {
    expect(calcularRitmo(100, 50, 1, 2026, new Date(2026, 5, 1)).diaDecorrido).toBe(31);
    expect(calcularRitmo(100, 0, 12, 2026, new Date(2026, 5, 1)).diaDecorrido).toBe(0);
  });

  it('sinaliza abaixo do ritmo', () => {
    expect(calcularRitmo(30_000, 5_000, 4, 2026, new Date(2026, 3, 10)).situacao).toBe('danger');
  });
});

describe('acumuladoDiario', () => {
  it('acumula por data de venda', () => {
    const s = acumuladoDiario([
      { valor_total: 100, data_venda: '2026-04-01' },
      { valor_total: 50, data_venda: '2026-04-03' },
    ], 4, 2026, 3);
    expect(s).toEqual([0, 100, 100, 150]);
  });

  it('volta null quando a maior parte não tem data', () => {
    expect(acumuladoDiario([
      { valor_total: 10, data_venda: '2026-04-01' },
      { valor_total: 1000, data_venda: null },
    ], 4, 2026, 5)).toBeNull();
  });
});
