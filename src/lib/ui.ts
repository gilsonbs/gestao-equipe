import { escapeHtml } from './format';

/**
 * Mensagem rápida no canto da tela. Substitui os alert() de erro, que
 * travam a página e somem sem deixar rastro.
 */
export function toast(mensagem: string, tipo: 'info' | 'erro' | 'sucesso' = 'info', ms = 4500) {
  let area = document.getElementById('toast-area');
  if (!area) {
    area = document.createElement('div');
    area.id = 'toast-area';
    area.className = 'toast-area';
    area.setAttribute('role', 'status');
    area.setAttribute('aria-live', 'polite');
    document.body.appendChild(area);
  }
  const el = document.createElement('div');
  el.className = `toast ${tipo}`;
  if (tipo === 'erro') el.setAttribute('role', 'alert');
  el.textContent = mensagem;
  area.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

/** Erro vindo do Supabase em texto amigável. */
export function textoErro(error: { message?: string; code?: string } | null | undefined): string {
  if (!error) return 'Erro desconhecido.';
  const msg = error.message ?? '';
  if (error.code === '42501' || /row-level security|permission denied/i.test(msg)) {
    return 'Seu usuário não tem permissão para esta ação.';
  }
  if (/failed to fetch|network/i.test(msg)) return 'Sem conexão com o servidor. Confira a internet.';
  if (error.code === '23505') return 'Já existe um registro igual a este.';
  return msg;
}

/** Bloco de erro para colocar dentro de um card (innerHTML seguro). */
export function blocoErro(prefixo: string, error: { message?: string; code?: string } | null | undefined): string {
  return `<div class="alert alert-danger" role="alert" style="margin:0">${escapeHtml(prefixo)}: ${escapeHtml(textoErro(error))}</div>`;
}
