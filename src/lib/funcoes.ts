/**
 * Cor de cada função (cargo) no calendário. O cargo é texto livre no cadastro, então a
 * identificação ignora acentos, maiúsculas e abreviações comuns ("Op. de Caixa").
 * Verde fica livre de propósito (reservado para folga). Cargos desconhecidos recebem uma
 * cor estável derivada do nome, para sempre aparecerem com a mesma cor.
 */
export type CorFuncao = { chave: string; rotulo: string; cor: string };

const SEM_FUNCAO: CorFuncao = { chave: 'sem-funcao', rotulo: 'Sem função', cor: '#64748b' };

const CONHECIDAS: Array<CorFuncao & { casa: RegExp }> = [
  { chave: 'gerente', rotulo: 'Gerente', cor: '#7c3aed', casa: /\bgerent/ },
  { chave: 'farmaceutico', rotulo: 'Farmacêutico', cor: '#db2777', casa: /farmaceutic/ },
  { chave: 'op-caixa', rotulo: 'Operador de Caixa', cor: '#dc2626', casa: /\b(operador\w*|op)\b.*\bcaixa\b|^caixa$/ },
  { chave: 'op-loja', rotulo: 'Operador de Loja', cor: '#d97706', casa: /\b(operador\w*|op)\b.*\bloja\b/ },
  { chave: 'balconista', rotulo: 'Balconista', cor: '#2563eb', casa: /balconist|^balcao$/ },
  { chave: 'entregador', rotulo: 'Entregador', cor: '#0891b2', casa: /entregador|motoboy/ },
];

/** Cores para cargos fora da lista (sem verde). */
const EXTRAS = ['#be185d', '#4f46e5', '#b45309', '#475569', '#0369a1', '#a21caf'];

export function normalizarCargo(cargo: string): string {
  return cargo
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function hash(texto: string): number {
  let h = 0;
  for (let i = 0; i < texto.length; i++) h = (h * 31 + texto.charCodeAt(i)) >>> 0;
  return h;
}

export function corDaFuncao(cargo: string | null | undefined): CorFuncao {
  const texto = normalizarCargo(cargo ?? '');
  if (!texto) return SEM_FUNCAO;
  const achada = CONHECIDAS.find((c) => c.casa.test(texto));
  if (achada) return { chave: achada.chave, rotulo: achada.rotulo, cor: achada.cor };
  return { chave: `outro-${texto}`, rotulo: (cargo ?? '').trim(), cor: EXTRAS[hash(texto) % EXTRAS.length] };
}

export type GrupoFuncao = CorFuncao & { total: number };

/** Funções presentes na lista, com a quantidade de pessoas; "Sem função" por último. */
export function agruparPorFuncao(pessoas: ReadonlyArray<{ cargo: string | null }>): GrupoFuncao[] {
  const grupos = new Map<string, GrupoFuncao>();
  for (const p of pessoas) {
    const fn = corDaFuncao(p.cargo);
    const atual = grupos.get(fn.chave);
    if (atual) atual.total++;
    else grupos.set(fn.chave, { ...fn, total: 1 });
  }
  return [...grupos.values()].sort(
    (a, b) =>
      Number(a.chave === 'sem-funcao') - Number(b.chave === 'sem-funcao') ||
      a.rotulo.localeCompare(b.rotulo, 'pt-BR'),
  );
}

/** Filtra por função. Nenhuma função selecionada = todas. */
export function filtrarPorFuncao<T extends { cargo: string | null }>(pessoas: T[], selecionadas: ReadonlySet<string>): T[] {
  if (selecionadas.size === 0) return pessoas;
  return pessoas.filter((p) => selecionadas.has(corDaFuncao(p.cargo).chave));
}
