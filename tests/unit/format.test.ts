import { describe, expect, it } from 'vitest';
import { brl, classePercentual, compacto, escapeHtml, lerValor, nomeResumido } from '../../src/lib/format';

describe('escapeHtml', () => {
  it('neutraliza tags e aspas', () => {
    expect(escapeHtml('<img src=x onerror="alert(1)">')).toBe('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
    expect(escapeHtml("O'Neil & Cia")).toBe('O&#39;Neil &amp; Cia');
  });
  it('trata nulos como vazio', () => {
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(0)).toBe('0');
  });
});

describe('lerValor', () => {
  it.each([
    ['1234.56', 1234.56],
    ['1234,56', 1234.56],
    ['1.234,56', 1234.56],
    ['R$ 1.234,56', 1234.56],
    ['12,5', 12.5],
    ['', null],
    ['abc', null],
  ])('%s → %s', (entrada, esperado) => {
    expect(lerValor(entrada)).toBe(esperado);
  });
});

describe('formatação', () => {
  it('brl usa padrão brasileiro', () => {
    expect(brl(1234.5).replace(/\s/g, ' ')).toBe('R$ 1.234,50');
    expect(brl(null).replace(/\s/g, ' ')).toBe('R$ 0,00');
  });
  it('compacto', () => {
    expect(compacto(950)).toBe('950');
    expect(compacto(12_400)).toBe('12k');
    expect(compacto(1_500_000)).toBe('1,5M');
  });
  it('classePercentual', () => {
    expect(classePercentual(100)).toBe('success');
    expect(classePercentual(70)).toBe('warning');
    expect(classePercentual(69)).toBe('danger');
    expect(classePercentual(null)).toBe('neutral');
  });
  it('nomeResumido', () => {
    expect(nomeResumido('Ana Maria de Souza')).toBe('Ana Souza');
    expect(nomeResumido('Bruno')).toBe('Bruno');
  });
});
