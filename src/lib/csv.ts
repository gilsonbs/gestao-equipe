import { lerValor } from './format';

/**
 * Detecta o separador pelo cabeçalho. O Excel em português salva CSV com
 * ";" e usa "," como decimal — dividir pelos dois ao mesmo tempo quebrava
 * "12,50" em duas colunas.
 */
export function detectarSeparador(cabecalho: string): ';' | ',' {
  const pv = (cabecalho.match(/;/g) ?? []).length;
  const vg = (cabecalho.match(/,/g) ?? []).length;
  return pv >= vg && pv > 0 ? ';' : ',';
}

/** Divide uma linha respeitando aspas ("a;b" e aspas duplicadas ""). */
export function dividirLinha(linha: string, sep: string): string[] {
  const cols: string[] = [];
  let atual = '';
  let aspas = false;
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i];
    if (c === '"') {
      if (aspas && linha[i + 1] === '"') { atual += '"'; i++; }
      else aspas = !aspas;
    } else if (c === sep && !aspas) {
      cols.push(atual.trim());
      atual = '';
    } else {
      atual += c;
    }
  }
  cols.push(atual.trim());
  return cols;
}

/** Lê um CSV com cabeçalho e devolve objetos com as chaves em minúsculas. */
export function lerCsv(texto: string): { cabecalho: string[]; linhas: Record<string, string>[] } {
  const linhas = texto.replace(/^﻿/, '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (linhas.length === 0) return { cabecalho: [], linhas: [] };
  const sep = detectarSeparador(linhas[0]);
  const cabecalho = dividirLinha(linhas[0], sep).map(c => c.toLowerCase().trim());
  const dados = linhas.slice(1).map(l => {
    const cols = dividirLinha(l, sep);
    const obj: Record<string, string> = {};
    cabecalho.forEach((c, i) => { obj[c] = cols[i] ?? ''; });
    return obj;
  });
  return { cabecalho, linhas: dados };
}

export type ProdutoCsv = {
  nome: string;
  substancia: string | null;
  categoria: string | null;
  laboratorio: string | null;
  preco_venda: number | null;
  preco_custo: number | null;
  codigo_produto: number | null;
  quantidade: number | null;
  mes: number | null;
  ano: number | null;
};

const inteiro = (v: string | undefined) => {
  const n = lerValor(v);
  return n === null ? null : Math.trunc(n);
};

/** Converte as linhas do CSV de produtos; devolve também os erros por linha. */
export function lerProdutosCsv(texto: string): { produtos: ProdutoCsv[]; erros: string[] } {
  const { cabecalho, linhas } = lerCsv(texto);
  if (linhas.length === 0) return { produtos: [], erros: ['Arquivo vazio ou sem dados.'] };
  if (!cabecalho.includes('nome')) {
    return { produtos: [], erros: ['Coluna obrigatória não encontrada: nome'] };
  }
  const erros: string[] = [];
  const produtos: ProdutoCsv[] = [];
  linhas.forEach((r, i) => {
    if (!r.nome) return;
    const mes = inteiro(r.mes);
    if (mes !== null && (mes < 1 || mes > 12)) {
      erros.push(`Linha ${i + 2}: mês inválido (${r.mes}).`);
      return;
    }
    produtos.push({
      nome: r.nome,
      substancia: r.substancia || null,
      categoria: r.categoria || null,
      laboratorio: r.laboratorio || null,
      preco_venda: lerValor(r.preco_venda),
      preco_custo: lerValor(r.preco_custo),
      codigo_produto: inteiro(r.codigo_produto),
      quantidade: inteiro(r.quantidade),
      mes,
      ano: inteiro(r.ano),
    });
  });
  return { produtos, erros };
}

/**
 * Gera CSV no formato que o Excel brasileiro abre direto: ";" como
 * separador e BOM UTF-8 para os acentos aparecerem certos.
 */
export function gerarCsv<T>(linhas: T[], colunas: { titulo: string; valor: (l: T) => unknown }[]): string {
  const celula = (v: unknown) => {
    if (v === null || v === undefined) return '';
    const s = typeof v === 'number' ? v.toLocaleString('pt-BR', { useGrouping: false, maximumFractionDigits: 2 }) : String(v);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const cab = colunas.map(c => celula(c.titulo)).join(';');
  const corpo = linhas.map(l => colunas.map(c => celula(c.valor(l))).join(';'));
  return '﻿' + [cab, ...corpo].join('\r\n');
}

/** Dispara o download de um texto como arquivo. */
export function baixarArquivo(nome: string, conteudo: string, tipo = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
