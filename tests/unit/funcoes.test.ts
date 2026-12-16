import { describe, expect, it } from 'vitest';
import { corDaFuncao } from '../../src/lib/funcoes';

describe('corDaFuncao', () => {
  it('reconhece as funções da farmácia ignorando acento, caixa e abreviação', () => {
    expect(corDaFuncao('Gerente').chave).toBe('gerente');
    expect(corDaFuncao('FARMACÊUTICA').chave).toBe('farmaceutico');
    expect(corDaFuncao('Balconista').chave).toBe('balconista');
    expect(corDaFuncao('Op de Loja').chave).toBe('op-loja');
    expect(corDaFuncao('Operador de Loja').chave).toBe('op-loja');
    expect(corDaFuncao('Op. de Caixa').chave).toBe('op-caixa');
    expect(corDaFuncao('Operadora de Caixa').chave).toBe('op-caixa');
    expect(corDaFuncao('Caixa').chave).toBe('op-caixa');
    expect(corDaFuncao('Entregadores').chave).toBe('entregador');
  });

  it('cada função conhecida tem uma cor diferente', () => {
    const cores = ['Gerente', 'Farmacêutico', 'Balconista', 'Op de Loja', 'Op de Caixa', 'Entregador'].map((c) => corDaFuncao(c).cor);
    expect(new Set(cores).size).toBe(6);
  });

  it('nenhuma função usa verde (reservado para folga)', () => {
    for (const c of ['Gerente', 'Farmacêutico', 'Balconista', 'Op de Loja', 'Op de Caixa', 'Entregador', 'Zelador', 'Auxiliar']) {
      const hex = corDaFuncao(c).cor;
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      expect(g > r && g > b).toBe(false); // verde dominante
    }
  });

  it('cargo desconhecido recebe cor estável; vazio fica neutro', () => {
    const a = corDaFuncao('Zelador');
    const b = corDaFuncao('  zelador ');
    expect([a.chave, a.cor]).toEqual([b.chave, b.cor]);
    expect(corDaFuncao('Zelador').rotulo).toBe('Zelador');
    expect(corDaFuncao(null).chave).toBe('sem-funcao');
    expect(corDaFuncao('   ').chave).toBe('sem-funcao');
  });
});
