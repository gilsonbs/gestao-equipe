import { describe, expect, it } from 'vitest';
import { escalaPublicaParaImpressao, montarHtmlImpressao } from '../../src/lib/impressao';
import { getWeekDays } from '../../src/lib/shifthub';
import type { EscalaPublica, EscalaTurno, Funcionario, ModeloTurno } from '../../src/lib/supabase';

const segunda = new Date(2026, 11, 14); // 14/12/2026 (segunda-feira)
const dias = getWeekDays(segunda);

const manha = { id: 'm1', nome: 'Manhã', hora_inicio: '07:00', hora_fim: '15:24', cor: '#0284c7', eh_folga: false, ativo: true } as ModeloTurno;
const folga = { id: 'f1', nome: 'Folga', hora_inicio: '00:00', hora_fim: '00:00', cor: '#64748b', eh_folga: true, ativo: true } as ModeloTurno;
const modelos = new Map([[manha.id, manha], [folga.id, folga]]);

const func = (id: string, nome: string, cargo: string | null) => ({ id, nome, cargo, ativo: true }) as Funcionario;
const turno = (fid: string, iso: string, modelo: string, extra: Partial<EscalaTurno> = {}) =>
  ({ id: `${fid}${iso}`, funcionario_id: fid, data: iso, modelo_turno_id: modelo, status: 'scheduled', publicado: true, observacao: null, ...extra }) as EscalaTurno;

const base = { dias, modelos, geradoEm: 'Impresso em 18/12/2026 10:00' };

describe('montarHtmlImpressao', () => {
  const equipe = [func('1', 'Zeca', 'Gerente'), func('2', 'Ana', 'Farmacêutica'), func('3', 'Bia', 'Farmacêutico')];
  const turnos = [turno('2', dias[0].iso, 'm1'), turno('2', dias[1].iso, 'f1'), turno('3', dias[0].iso, 'm1', { publicado: false })];

  it('mostra título, semana, turnos com horário e folga em destaque', () => {
    const html = montarHtmlImpressao({ ...base, funcionarios: equipe, turnos, funcoesSelecionadas: new Set() });
    expect(html).toContain('Escala semanal');
    expect(html).toContain('14 a 20 de Dezembro de 2026');
    expect(html).toContain('Todas as funções');
    expect(html).toContain('07h – 15h24');
    expect(html).toContain('class="p-folga"');
    expect(html).toContain('rascunho');
    expect(html).toContain('Impresso em 18/12/2026 10:00');
  });

  it('agrupa por função e ordena por nome dentro dela', () => {
    const html = montarHtmlImpressao({ ...base, funcionarios: equipe, turnos, funcoesSelecionadas: new Set() });
    const pos = (n: string) => html.indexOf(`<strong>${n}</strong>`);
    expect(pos('Ana')).toBeLessThan(pos('Bia'));
    expect(pos('Bia')).toBeLessThan(pos('Zeca'));
  });

  it('respeita o filtro de função e informa no cabeçalho', () => {
    const html = montarHtmlImpressao({ ...base, funcionarios: equipe, turnos, funcoesSelecionadas: new Set(['gerente']) });
    expect(html).toContain('Funções: Gerente');
    expect(html).toContain('Zeca');
    expect(html).not.toContain('Ana');
  });

  it('escapa texto digitado pelo usuário', () => {
    const html = montarHtmlImpressao({
      ...base,
      funcionarios: [func('9', '<img src=x onerror=alert(1)>', 'Gerente')],
      turnos: [turno('9', dias[0].iso, 'm1', { observacao: '<b>x</b>' })],
      funcoesSelecionadas: new Set(),
    });
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>x</b>');
    expect(html).toContain('&lt;img');
  });

  it('sem colaboradores mostra aviso em vez de tabela vazia', () => {
    const html = montarHtmlImpressao({ ...base, funcionarios: [], turnos: [], funcoesSelecionadas: new Set() });
    expect(html).toContain('Nenhum colaborador para imprimir.');
  });
});

describe('escalaPublicaParaImpressao', () => {
  const linhas: EscalaPublica[] = [
    { data: dias[0].iso, funcionario_id: '1', nome: 'Ana', cargo: 'Farmacêutica', turno: 'Manhã', hora_inicio: '07:00', hora_fim: '15:24', cor: '#0284c7', eh_folga: false },
    { data: dias[1].iso, funcionario_id: '1', nome: 'Ana', cargo: 'Farmacêutica', turno: 'Folga', hora_inicio: '00:00', hora_fim: '00:00', cor: '#64748b', eh_folga: true },
    { data: dias[0].iso, funcionario_id: '2', nome: 'Caio', cargo: null, turno: 'Manhã', hora_inicio: '07:00', hora_fim: '15:24', cor: '#0284c7', eh_folga: false },
  ];

  it('converte a view pública e gera a mesma folha', () => {
    const conv = escalaPublicaParaImpressao(linhas);
    expect(conv.funcionarios.map((f) => f.nome)).toEqual(['Ana', 'Caio']);
    expect(conv.modelos.size).toBe(2); // Manhã (compartilhado) e Folga
    const html = montarHtmlImpressao({ ...base, ...conv, funcoesSelecionadas: new Set() });
    expect(html).toContain('07h – 15h24');
    expect(html).toContain('class="p-folga"');
    expect(html).toContain('Sem função');
  });
});
