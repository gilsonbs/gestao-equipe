/**
 * Helpers de data. Tudo aqui usa o fuso do navegador (horário local),
 * nunca UTC: `toISOString()` devolve a data em UTC e, no Brasil, depois das
 * 21h já aponta para o dia seguinte.
 */

/**
 * Retorna o intervalo completo de um mês no formato ISO (YYYY-MM-DD).
 *
 * O último dia é calculado, e não fixado em 31: datas como 2025-04-31
 * não existem e são rejeitadas pelo Postgres no cast para `date`,
 * fazendo a query falhar silenciosamente.
 */
export function intervaloDoMes(mes: number, ano: number) {
  const ultimoDia = diasNoMes(mes, ano);
  const mm = String(mes).padStart(2, '0');
  return {
    inicio: `${ano}-${mm}-01`,
    fim: `${ano}-${mm}-${String(ultimoDia).padStart(2, '0')}`,
  };
}

export function diasNoMes(mes: number, ano: number): number {
  return new Date(ano, mes, 0).getDate();
}

/** Formata uma data ISO (YYYY-MM-DD) como DD/MM/AAAA. */
export function formatarData(iso: string | null | undefined): string {
  if (!iso) return '—';
  const [ano, mes, dia] = String(iso).slice(0, 10).split('-');
  return `${dia}/${mes}/${ano}`;
}

/** Data local como YYYY-MM-DD. */
export function isoLocal(d: Date = new Date()): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** Hoje, no fuso local, como YYYY-MM-DD. */
export function hojeISO(): string {
  return isoLocal(new Date());
}

/**
 * Mês e ano de HOJE, calculados no navegador.
 *
 * O site é estático: um `new Date()` no frontmatter do Astro roda no
 * momento do build, e a página ficaria presa ao mês do último deploy.
 */
export function mesAnoAtual(agora: Date = new Date()) {
  return { mes: agora.getMonth() + 1, ano: agora.getFullYear() };
}

/** Os últimos `n` meses terminando em (mes, ano), do mais antigo ao mais novo. */
export function ultimosMeses(mes: number, ano: number, n = 6) {
  const lista: { mes: number; ano: number }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    let m = mes - i;
    let a = ano;
    while (m <= 0) { m += 12; a--; }
    lista.push({ mes: m, ano: a });
  }
  return lista;
}

/**
 * Seleciona o mês/ano atuais nos controles de período de uma página.
 * Chamado logo no início do script, antes da primeira carga de dados.
 */
export function aplicarPeriodoAtual(selMes: HTMLSelectElement | null, inputAno: HTMLInputElement | HTMLSelectElement | null) {
  const { mes, ano } = mesAnoAtual();
  if (selMes) selMes.value = String(mes);
  if (inputAno) {
    if (inputAno instanceof HTMLSelectElement && !Array.from(inputAno.options).some(o => o.value === String(ano))) {
      inputAno.add(new Option(String(ano), String(ano)));
    }
    inputAno.value = String(ano);
  }
}
