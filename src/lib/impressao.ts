import type { EscalaPublica, EscalaTurno, Funcionario, ModeloTurno } from './supabase';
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

/**
 * Converte as linhas da view pública da escala (publico_escala) para o formato da folha impressa.
 * Cada combinação de turno/horário vira um "modelo" próprio, já que a view não traz o id do modelo.
 */
export function escalaPublicaParaImpressao(linhas: EscalaPublica[]): Pick<DadosImpressao, 'funcionarios' | 'turnos' | 'modelos'> {
  const funcionarios = new Map<string, Funcionario>();
  const modelos = new Map<string, ModeloTurno>();
  const turnos: EscalaTurno[] = [];
  for (const l of linhas) {
    if (!funcionarios.has(l.funcionario_id)) {
      funcionarios.set(l.funcionario_id, { id: l.funcionario_id, nome: l.nome, cargo: l.cargo, ativo: true } as Funcionario);
    }
    const modeloId = `${l.turno}|${l.hora_inicio}|${l.hora_fim}|${l.eh_folga}`;
    if (!modelos.has(modeloId)) {
      modelos.set(modeloId, {
        id: modeloId,
        nome: l.turno,
        hora_inicio: l.hora_inicio,
        hora_fim: l.hora_fim,
        cor: l.cor,
        eh_folga: l.eh_folga,
        ativo: true,
      });
    }
    turnos.push({
      id: `${l.funcionario_id}_${l.data}`,
      funcionario_id: l.funcionario_id,
      modelo_turno_id: modeloId,
      data: l.data,
      observacao: null,
      status: 'scheduled',
      publicado: true,
    });
  }
  return { funcionarios: [...funcionarios.values()], turnos, modelos };
}

/** Texto "Impresso em dd/mm/aaaa às hh:mm" no horário de São Paulo. */
export function textoImpressoEm(agora: Date = new Date()): string {
  const fuso = { timeZone: 'America/Sao_Paulo' } as const;
  return `Impresso em ${agora.toLocaleDateString('pt-BR', fuso)} às ${agora.toLocaleTimeString('pt-BR', { ...fuso, hour: '2-digit', minute: '2-digit' })}`;
}

/** Coloca a folha na página, esconde o resto só na impressão e abre o diálogo de impressão. */
export function abrirImpressao(html: string): void {
  document.getElementById('print-escala')?.remove();
  const folha = document.createElement('div');
  folha.id = 'print-escala';
  folha.innerHTML = html;
  document.body.appendChild(folha);
  document.body.classList.add('imprimindo-escala');
  window.addEventListener(
    'afterprint',
    () => {
      folha.remove();
      document.body.classList.remove('imprimindo-escala');
    },
    { once: true },
  );
  window.print();
}
