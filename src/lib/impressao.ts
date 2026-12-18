import type { EscalaTurno, Funcionario, ModeloTurno } from './supabase';
import { formatTimeShort, formatWeekRangeLabel, type WeekDayInfo } from './shifthub';
import { agruparPorFuncao, corDaFuncao, filtrarPorFuncao } from './funcoes';
import { escapeHtml as h } from './format';

export type DadosImpressao = {
  dias: WeekDayInfo[];
  funcionarios: Funcionario[];
  turnos: EscalaTurno[];
  modelos: Map<string, ModeloTurno>;
  /** Chaves de função marcadas no filtro. Vazio = todas. */
  funcoesSelecionadas: ReadonlySet<string>;
  /** Texto "Impresso em ..." já formatado (mantém esta função pura). */
  geradoEm: string;
};

function celula(t: EscalaTurno | undefined, modelos: Map<string, ModeloTurno>): string {
  if (!t) return '<td class="p-vazio">—</td>';
  const mod = t.modelos_turno ?? (t.modelo_turno_id ? modelos.get(t.modelo_turno_id) : null);
  const rascunho = t.publicado ? '' : '<div class="p-obs">rascunho</div>';
  const obs = t.observacao ? `<div class="p-obs">${h(t.observacao)}</div>` : '';
  if (t.status === 'absent') return `<td class="p-ausente"><strong>Ausente</strong>${obs}</td>`;
  if (mod?.eh_folga) return `<td class="p-folga"><strong>FOLGA</strong>${obs}${rascunho}</td>`;
  const horario = mod ? `${formatTimeShort(mod.hora_inicio)} – ${formatTimeShort(mod.hora_fim)}` : '';
  return `<td class="p-turno"><strong>${h(mod?.nome ?? 'Turno')}</strong><div>${h(horario)}</div>${obs}${rascunho}</td>`;
}

/** HTML da folha impressa da escala semanal: só o que está na matriz, sem controles. */
export function montarHtmlImpressao(d: DadosImpressao): string {
  const visiveis = filtrarPorFuncao(d.funcionarios, d.funcoesSelecionadas);
  const ordemFuncao = new Map(agruparPorFuncao(d.funcionarios).map((g, i) => [g.chave, i]));
  const pessoas = [...visiveis].sort(
    (a, b) =>
      (ordemFuncao.get(corDaFuncao(a.cargo).chave) ?? 0) - (ordemFuncao.get(corDaFuncao(b.cargo).chave) ?? 0) ||
      a.nome.localeCompare(b.nome, 'pt-BR'),
  );
  const mapa = new Map(d.turnos.map((t) => [`${t.funcionario_id}_${t.data}`, t]));

  const cabecalho = d.dias
    .map((dia) => `<th>${h(dia.dowShort)}<br><span>${String(dia.dayNum).padStart(2, '0')}/${String(dia.monthNum).padStart(2, '0')}</span></th>`)
    .join('');

  const linhas = pessoas
    .map((f) => {
      const fn = corDaFuncao(f.cargo);
      const cels = d.dias.map((dia) => celula(mapa.get(`${f.id}_${dia.iso}`), d.modelos)).join('');
      return `<tr><th scope="row" class="p-colab" style="border-left-color:${h(fn.cor)}"><strong>${h(f.nome)}</strong><div>${h(f.cargo ?? 'Sem função')}</div></th>${cels}</tr>`;
    })
    .join('');

  const grupos = agruparPorFuncao(visiveis);
  const legenda = grupos
    .map((g) => `<span><i style="background:${h(g.cor)}"></i>${h(g.rotulo)}</span>`)
    .join('');
  const filtro =
    d.funcoesSelecionadas.size === 0 ? 'Todas as funções' : `Funções: ${grupos.map((g) => g.rotulo).join(', ')}`;
  const ano = d.dias.length ? d.dias[d.dias.length - 1].yearNum : '';

  return `<section class="print-sheet">
    <header class="print-head">
      <h1>Escala semanal</h1>
      <p>${h(formatWeekRangeLabel(d.dias))} de ${ano} · ${h(filtro)}</p>
    </header>
    <table class="print-table">
      <thead><tr><th class="p-colab-head">Colaborador</th>${cabecalho}</tr></thead>
      <tbody>${linhas || `<tr><td colspan="8" class="p-vazio">Nenhum colaborador para imprimir.</td></tr>`}</tbody>
    </table>
    <footer class="print-foot">
      <div class="print-legenda">${legenda}</div>
      <div>${h(d.geradoEm)}</div>
    </footer>
  </section>`;
}
