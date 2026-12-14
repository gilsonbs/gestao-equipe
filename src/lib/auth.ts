import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

export type Papel = 'gestor' | 'operador';

const BASE = import.meta.env.BASE_URL;

export function urlLogin(voltarPara = location.pathname + location.search) {
  return `${BASE}admin/login/?voltar=${encodeURIComponent(voltarPara)}`;
}

export async function obterSessao(): Promise<Session | null> {
  const { data } = await supabase.auth.getSession();
  return data.session;
}

let papelCache: Promise<Papel | null> | null = null;

/**
 * Papel do usuário logado (gestor/operador), ou null sem login.
 *
 * Se o banco ainda não tem a migration 015 (a função papel_atual não
 * existe), todo usuário logado é tratado como gestor — que é exatamente
 * como o sistema funcionava antes dos papéis.
 */
export function obterPapel(): Promise<Papel | null> {
  papelCache ??= (async () => {
    const sessao = await obterSessao();
    if (!sessao) return null;
    const { data, error } = await supabase.rpc('papel_atual');
    if (error) {
      const semFuncao = error.code === 'PGRST202' || /papel_atual/.test(error.message ?? '');
      return semFuncao ? 'gestor' : null;
    }
    return (data as Papel | null) ?? null;
  })();
  return papelCache;
}

/** Esconde elementos marcados com data-papel="gestor" para quem não é gestor. */
export function aplicarPapelNaTela(papel: Papel | null, raiz: ParentNode = document) {
  raiz.querySelectorAll<HTMLElement>('[data-papel="gestor"]').forEach(el => {
    el.hidden = papel !== 'gestor';
  });
  document.documentElement.dataset.papel = papel ?? 'anonimo';
}

/**
 * Avisa quando a sessão cai no meio do uso (token revogado, usuário
 * removido, muito tempo offline). Sem isto, a pessoa continua preenchendo
 * formulários e só descobre no "Salvar", com um erro genérico do banco.
 */
export function vigiarSessao(aoExpirar: () => void) {
  let avisado = false;
  const expirou = () => {
    if (avisado) return;
    avisado = true;
    aoExpirar();
  };

  supabase.auth.onAuthStateChange(evento => {
    if (evento === 'SIGNED_OUT') expirou();
  });

  const conferir = async () => {
    if (document.visibilityState !== 'visible' || avisado) return;
    const { data, error } = await supabase.auth.getUser();
    // Sem rede não dá para concluir nada; tenta de novo depois.
    if (error && error.name === 'AuthRetryableFetchError') return;
    if (error || !data.user) expirou();
  };

  document.addEventListener('visibilitychange', conferir);
  setInterval(conferir, 5 * 60 * 1000);
}
