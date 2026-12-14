/**
 * Delegação de cliques para botões gerados via innerHTML.
 *
 * Em vez de `onclick="deleteFunc('id')"` + `window.deleteFunc = ...`
 * (funções globais, IDs interpolados em JavaScript inline), os botões
 * levam `data-acao="excluir" data-id="..."` e um único listener despacha.
 *
 *   registrarAcoes({ editar: el => abrir(el.dataset.id!) });
 *   `<button data-acao="editar" data-id="${h(f.id)}">`
 */
export type Acao = (el: HTMLElement, evento: Event) => unknown;

export function registrarAcoes(acoes: Record<string, Acao>, raiz: Document | HTMLElement = document) {
  raiz.addEventListener('click', evento => {
    const alvo = evento.target as Element | null;
    const el = alvo?.closest<HTMLElement>('[data-acao]');
    if (!el || (raiz instanceof HTMLElement && !raiz.contains(el))) return;
    const acao = acoes[el.dataset.acao ?? ''];
    if (!acao) return;
    evento.preventDefault();
    acao(el, evento);
  });
}

/** Lê um data-* numérico (ou null). */
export function dataNum(el: HTMLElement, chave: string): number | null {
  const v = el.dataset[chave];
  if (v === undefined || v === '' || v === 'null') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
