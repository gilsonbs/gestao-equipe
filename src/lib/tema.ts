/**
 * Alternância de tema claro/escuro. A escolha fica salva no navegador;
 * sem escolha, segue o tema do sistema (ver o script inline do Head).
 */
type Tema = 'claro' | 'escuro';

function temaAtual(): Tema {
  return document.documentElement.dataset.tema === 'escuro' ? 'escuro' : 'claro';
}

function aplicar(tema: Tema, botao: HTMLElement | null) {
  document.documentElement.dataset.tema = tema;
  if (botao) {
    const proximo = tema === 'escuro' ? 'claro' : 'escuro';
    botao.setAttribute('aria-label', `Mudar para tema ${proximo}`);
    botao.title = `Tema ${proximo}`;
    botao.textContent = tema === 'escuro' ? '☀️' : '🌙';
  }
}

export function iniciarTema(botao: HTMLElement | null) {
  aplicar(temaAtual(), botao);
  botao?.addEventListener('click', () => {
    const novo: Tema = temaAtual() === 'escuro' ? 'claro' : 'escuro';
    try { localStorage.setItem('tema', novo); } catch { /* navegação privada */ }
    aplicar(novo, botao);
  });
  // Sem escolha salva, acompanha a troca de tema do sistema.
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => {
    let salvo: string | null = null;
    try { salvo = localStorage.getItem('tema'); } catch { /* ignora */ }
    if (!salvo) aplicar(e.matches ? 'escuro' : 'claro', botao);
  });
}
