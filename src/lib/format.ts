/**
 * Formatação e escape compartilhados por todas as páginas.
 *
 * Antes cada página tinha a própria cópia de escapeHtml, MESES e da
 * formatação de moeda — e algumas telas esqueciam de escapar.
 */

export const MESES = ['', 'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

export const MESES_CURTO = ['', 'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun',
  'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const ENTIDADES: Record<string, string> = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
};

/**
 * Escapa texto para uso em innerHTML e em atributos.
 * Todo dado vindo do banco (nomes, CSV importado, mensagens de erro)
 * precisa passar por aqui antes de virar HTML.
 */
export function escapeHtml(valor: unknown): string {
  if (valor === null || valor === undefined) return '';
  return String(valor).replace(/[&<>"']/g, c => ENTIDADES[c]);
}

/** Atalho curto para templates: `${h(nome)}`. */
export const h = escapeHtml;

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const BRL_INTEIRO = new Intl.NumberFormat('pt-BR', {
  style: 'currency', currency: 'BRL', maximumFractionDigits: 0,
});
const NUMERO = new Intl.NumberFormat('pt-BR');

/** R$ 1.234,56 */
export function brl(valor: number | string | null | undefined): string {
  return BRL.format(Number(valor ?? 0) || 0);
}

/** R$ 1.235 (sem centavos, para indicadores grandes) */
export function brlInteiro(valor: number | string | null | undefined): string {
  return BRL_INTEIRO.format(Number(valor ?? 0) || 0);
}

/** 1.234 */
export function numero(valor: number | string | null | undefined): string {
  return NUMERO.format(Number(valor ?? 0) || 0);
}

/** 12k, 1,5M — para eixos de gráfico. */
export function compacto(valor: number): string {
  if (Math.abs(valor) >= 1_000_000) return `${(valor / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}M`;
  if (Math.abs(valor) >= 1000) return `${Math.round(valor / 1000)}k`;
  return String(Math.round(valor));
}

/**
 * Lê um valor monetário digitado. Aceita "1234.56", "1234,56" e
 * "1.234,56" — o input type=number já entrega com ponto, mas a grade de
 * lançamento rápido e a colagem de planilhas trazem vírgula.
 */
export function lerValor(texto: string | null | undefined): number | null {
  if (texto === null || texto === undefined) return null;
  let s = String(texto).trim().replace(/[R$\s]/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Classe de cor para um percentual de meta (verde ≥100, amarelo ≥70). */
export function classePercentual(pct: number | null | undefined): 'success' | 'warning' | 'danger' | 'neutral' {
  if (pct === null || pct === undefined) return 'neutral';
  return pct >= 100 ? 'success' : pct >= 70 ? 'warning' : 'danger';
}

/** Rótulo textual que acompanha a cor, para não depender só dela (a11y). */
export function rotuloPercentual(pct: number | null | undefined): string {
  const c = classePercentual(pct);
  return c === 'success' ? 'meta batida' : c === 'warning' ? 'perto da meta' : c === 'danger' ? 'abaixo da meta' : 'sem meta';
}

/** "Ana Maria Souza" → "Ana Souza" */
export function nomeResumido(nome: string): string {
  const partes = String(nome ?? '').trim().split(/\s+/).filter(Boolean);
  if (partes.length <= 1) return partes[0] ?? '';
  return `${partes[0]} ${partes[partes.length - 1]}`;
}
