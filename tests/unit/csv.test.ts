import { describe, expect, it } from 'vitest';
import { detectarSeparador, dividirLinha, gerarCsv, lerProdutosCsv } from '../../src/lib/csv';

describe('leitura de CSV', () => {
  it('detecta ponto e vírgula do Excel brasileiro', () => {
    expect(detectarSeparador('nome;substancia;preco_venda')).toBe(';');
    expect(detectarSeparador('nome,substancia')).toBe(',');
  });

  it('não quebra decimal com vírgula em arquivo separado por ;', () => {
    const csv = 'nome;preco_venda;quantidade;mes;ano\nDipirona 500mg;12,50;320;4;2025';
    const { produtos, erros } = lerProdutosCsv(csv);
    expect(erros).toEqual([]);
    expect(produtos[0]).toMatchObject({ nome: 'Dipirona 500mg', preco_venda: 12.5, quantidade: 320, mes: 4, ano: 2025 });
  });

  it('respeita aspas e BOM', () => {
    const csv = '﻿nome,substancia\n"Paracetamol, 750mg","Paracetamol"';
    const { produtos } = lerProdutosCsv(csv);
    expect(produtos[0].nome).toBe('Paracetamol, 750mg');
  });

  it('aspas duplicadas viram aspas', () => {
    expect(dividirLinha('"a ""b"" c";d', ';')).toEqual(['a "b" c', 'd']);
  });

  it('exige a coluna nome e valida mês', () => {
    expect(lerProdutosCsv('produto;qtd\nx;1').erros[0]).toMatch(/nome/);
    expect(lerProdutosCsv('nome;mes\nx;13').erros[0]).toMatch(/mês inválido/);
  });
});

describe('gerarCsv', () => {
  it('gera ; com BOM, decimal com vírgula e escapa aspas', () => {
    const csv = gerarCsv([{ n: 'Ana "A"', v: 1234.5 }], [
      { titulo: 'Nome', valor: l => l.n },
      { titulo: 'Valor', valor: l => l.v },
    ]);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv.slice(1).split('\r\n')).toEqual(['Nome;Valor', '"Ana ""A""";1234,5']);
  });
});
