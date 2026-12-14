import { describe, expect, it } from 'vitest';
import { calcularRanking, descreverFormula, normalizarPesos, PESOS_PADRAO } from '../../src/lib/ranking';

const linha = (id: string, pct: number | null, atend: number, vendido: number, meta = 1000) => ({
  funcionario_id: id, nome: id, valor_meta: meta, valor_realizado: vendido, percentual: pct, num_atendimentos: atend,
});

describe('calcularRanking', () => {
  it('reproduz a fórmula antiga com os pesos padrão', () => {
    const [r] = calcularRanking([linha('ana', 80, 100, 5000)]);
    // 80×10 + 100×1,5 + 5000/500 = 800 + 150 + 10
    expect(r.pontos).toEqual({ meta: 800, atendimento: 150, venda: 10, total: 960 });
  });

  it('ordena por pontos e ignora quem não tem meta nem venda', () => {
    const r = calcularRanking([linha('b', 50, 0, 0), linha('a', 100, 0, 0), linha('z', null, 0, 0, 0)]);
    expect(r.map(x => x.nome)).toEqual(['a', 'b']);
  });

  it('respeita pesos personalizados', () => {
    const [r] = calcularRanking([linha('ana', 80, 100, 5000)], { meta: 1, atendimento: 0, reaisPorPonto: 0 });
    expect(r.pontos.total).toBe(80);
  });
});

describe('pesos', () => {
  it('normaliza valores inválidos para o padrão', () => {
    expect(normalizarPesos({ meta: -1, atendimento: Number.NaN })).toEqual(PESOS_PADRAO);
  });
  it('descreve a fórmula em português', () => {
    expect(descreverFormula(PESOS_PADRAO)).toBe('% da meta × 10 + atendimentos × 1,5 + 1 ponto a cada R$ 500 vendidos');
  });
});
