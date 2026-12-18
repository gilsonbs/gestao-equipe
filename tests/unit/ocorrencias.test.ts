import { describe, expect, it } from 'vitest';
import {
  contarPorSituacao, filtrarOcorrencias, lerItens, montarOcorrencia,
  podeAtualizarSituacao, textoItens, tiposPermitidos, type Ocorrencia,
} from '../../src/lib/ocorrencias';

const base = { data: '2026-03-10', descricao: 'Algo aconteceu' };

describe('permissões na tela', () => {
  it('só o gestor lança orientação/advertência', () => {
    expect(tiposPermitidos(true)).toContain('orientacao');
    expect(tiposPermitidos(false)).not.toContain('orientacao');
    expect(tiposPermitidos(false)).toContain('transferencia');
  });

  it('operador muda a situação só de transferência, devolução e comunicação', () => {
    expect(podeAtualizarSituacao('transferencia', false)).toBe(true);
    expect(podeAtualizarSituacao('devolucao', false)).toBe(true);
    expect(podeAtualizarSituacao('comunicacao', false)).toBe(true);
    expect(podeAtualizarSituacao('falta', false)).toBe(false);
    expect(podeAtualizarSituacao('falta', true)).toBe(true);
  });
});

describe('lerItens', () => {
  it('aceita as formas comuns de escrever quantidade', () => {
    const { itens, erros } = lerItens('2x Dipirona 500mg\n 3 Soro \n\nÁlcool; 10\n4xGaze');
    expect(erros).toEqual([]);
    expect(itens).toEqual([
      { produto: 'Dipirona 500mg', quantidade: 2 },
      { produto: 'Soro', quantidade: 3 },
      { produto: 'Álcool', quantidade: 10 },
      { produto: 'Gaze', quantidade: 4 },
    ]);
  });

  it('aponta linhas sem quantidade ou com zero', () => {
    expect(lerItens('Dipirona\n0x Soro').erros).toEqual(['Dipirona', '0x Soro']);
  });

  it('o texto gerado é lido de volta igual', () => {
    const itens = [{ produto: 'Soro', quantidade: 3 }];
    expect(lerItens(textoItens(itens)).itens).toEqual(itens);
  });
});

describe('montarOcorrencia', () => {
  it('exige colaborador nos tipos de pessoa, mas não em problema da loja', () => {
    expect(montarOcorrencia({ ...base, tipo: 'falta' }).erro).toMatch(/colaborador/);
    expect(montarOcorrencia({ ...base, tipo: 'problema' }).erro).toBeNull();
  });

  it('indisponível nunca guarda texto (LGPD)', () => {
    const { dados } = montarOcorrencia({
      ...base, tipo: 'indisponivel', funcionario_id: 'f1', providencia: 'x', contato: 'y',
    });
    expect(dados).toMatchObject({ descricao: null, providencia: null, contato: null });
  });

  it('transferência exige origem, destino e produtos', () => {
    const form = { ...base, tipo: 'transferencia', loja_origem: 'Centro', loja_destino: 'Praia' };
    expect(montarOcorrencia({ ...form, loja_destino: '' }).erro).toMatch(/origem/);
    expect(montarOcorrencia(form).erro).toMatch(/produto/);
    expect(montarOcorrencia({ ...form, itens: 'sem número' }).erro).toMatch(/linha/);
    expect(montarOcorrencia({ ...form, itens: '2x Soro' }).dados?.itens)
      .toEqual([{ produto: 'Soro', quantidade: 2 }]);
  });

  it('nota de devolução exige nota, fornecedor e motivo; valor é opcional', () => {
    const form = { ...base, tipo: 'devolucao', documento: '123', fornecedor: 'Distribuidora' };
    expect(montarOcorrencia({ ...form, fornecedor: ' ' }).erro).toMatch(/fornecedor/);
    expect(montarOcorrencia({ ...form, descricao: '' }).erro).toMatch(/motivo/);
    expect(montarOcorrencia(form).dados?.valor).toBeNull();
    expect(montarOcorrencia({ ...form, valor: '1.234,50' }).dados?.valor).toBe(1234.5);
    expect(montarOcorrencia({ ...form, valor: 'abc' }).erro).toMatch(/Valor/);
  });

  it('comunicação exige contato e meio', () => {
    expect(montarOcorrencia({ ...base, tipo: 'comunicacao', contato: 'Ana' }).erro).toMatch(/meio/);
  });

  it('descarta campos de outro tipo', () => {
    const { dados } = montarOcorrencia({
      ...base, tipo: 'problema', fornecedor: 'X', loja_origem: 'Y', itens: '1x Z',
    });
    expect(dados).toMatchObject({ fornecedor: null, loja_origem: null, itens: [], situacao: 'aberta' });
  });

  it('limita o tamanho dos textos', () => {
    expect(montarOcorrencia({ ...base, tipo: 'outro', descricao: 'a'.repeat(501) }).erro).toMatch(/500/);
  });
});

describe('filtros', () => {
  const o = (extra: Partial<Ocorrencia>) =>
    ({ tipo: 'outro', situacao: 'aberta', data: '2026-03-10', itens: [], ...extra }) as Ocorrencia;
  const lista = [
    o({ descricao: 'Balança quebrada' }),
    o({ tipo: 'transferencia', situacao: 'feito', data: '2026-04-01', itens: [{ produto: 'Soro', quantidade: 1 }] }),
  ];

  it('filtra por tipo, situação, período e busca sem acento', () => {
    expect(filtrarOcorrencias(lista, { tipo: 'transferencia' })).toHaveLength(1);
    expect(filtrarOcorrencias(lista, { situacao: 'aberta' })).toHaveLength(1);
    expect(filtrarOcorrencias(lista, { de: '2026-03-11', ate: '2026-04-01' })).toHaveLength(1);
    expect(filtrarOcorrencias(lista, { busca: 'balanca' })).toHaveLength(1);
    expect(filtrarOcorrencias(lista, { busca: 'SORO' })).toHaveLength(1);
    expect(filtrarOcorrencias(lista, {})).toHaveLength(2);
  });

  it('conta por situação', () => {
    expect(contarPorSituacao(lista)).toEqual({ aberta: 1, andamento: 0, feito: 1, devolvida: 0 });
  });
});
