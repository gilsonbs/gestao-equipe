import { describe, expect, it } from 'vitest';
import { formatarData, intervaloDoMes, isoLocal, mesAnoAtual, ultimosMeses } from '../../src/lib/dates';

describe('intervaloDoMes', () => {
  it('calcula o último dia real do mês', () => {
    expect(intervaloDoMes(4, 2025)).toEqual({ inicio: '2025-04-01', fim: '2025-04-30' });
    expect(intervaloDoMes(2, 2024)).toEqual({ inicio: '2024-02-01', fim: '2024-02-29' });
    expect(intervaloDoMes(2, 2025).fim).toBe('2025-02-28');
    expect(intervaloDoMes(12, 2026).fim).toBe('2026-12-31');
  });
});

describe('isoLocal', () => {
  it('usa a data local, não UTC (22h no Brasil ainda é hoje)', () => {
    const d = new Date(2026, 11, 14, 22, 30); // 14/12 22:30 local
    expect(isoLocal(d)).toBe('2026-12-14');
  });
});

describe('mesAnoAtual', () => {
  it('vem do relógio do navegador', () => {
    expect(mesAnoAtual(new Date(2026, 0, 3))).toEqual({ mes: 1, ano: 2026 });
  });
});

describe('ultimosMeses', () => {
  it('atravessa a virada do ano', () => {
    expect(ultimosMeses(2, 2026, 4)).toEqual([
      { mes: 11, ano: 2025 }, { mes: 12, ano: 2025 }, { mes: 1, ano: 2026 }, { mes: 2, ano: 2026 },
    ]);
  });
});

describe('formatarData', () => {
  it('formata e tolera timestamp e vazio', () => {
    expect(formatarData('2026-12-14')).toBe('14/12/2026');
    expect(formatarData('2026-12-14T10:00:00Z')).toBe('14/12/2026');
    expect(formatarData(null)).toBe('—');
  });
});
