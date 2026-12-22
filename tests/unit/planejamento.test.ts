import {it,expect} from 'vitest';
import {gerar,montar,porHora,type Modelo,type Entrada} from '../../src/lib/planejamento';
import {padrao} from '../../src/lib/analiseEscala';
const p={id:'a',nome:'A',cargo:'Op. de Loja',dias_indisponiveis:[1]};
const m:Modelo={id:'1',ativo:true,eh_folga:false,nome:'Manhã',cor:'#000000',hora_inicio:'07:00',hora_fim:'15:00'};
const d='2027-01-01';
const t:Entrada={funcionario_id:'a',data:d,modelos_turno:m,status:'scheduled',publicado:false};
it('mantém rascunhos fora do cartão',()=>{
  expect(montar(d,[t],[],true).size).toBe(0);
  expect(montar(d,[{...t,publicado:true}],[],true).size).toBe(1);
});
it('desconta o almoço apenas durante o intervalo',()=>{
  const x=porHora(d,[p],montar(d,[t],[]),new Map([['a'+d,{inicio:735,fim:815}]]));
  expect(x.intervalos.find(l=>l.a===735)?.ativos.length).toBe(0);
  expect(x.intervalos.find(l=>l.a===815)?.ativos.length).toBe(1);
  expect(x.intervalos.find(l=>l.a===900)?.ativos.length).toBe(0);
});
it('considera a madrugada na virada do ano',()=>{
  const g=montar(d,[{...t,data:'2026-12-31',modelos_turno:{...m,hora_inicio:'22:00',hora_fim:'04:00'}}],[]);
  expect(porHora(d,[p],g,new Map()).intervalos[0].ativos.length).toBe(1);
});
it('preserva registros originais, férias, folgas fixas e limites',()=>{
  const g=montar(d,[t],[{funcionario_id:'a',tipo:'ferias',data_inicio:'2027-01-05',data_fim:'2027-01-05'}]);
  const x=gerar(d,[p],g,[m],padrao(),new Map());
  expect(g.size).toBe(2);
  expect(x.g.get('a'+d)).toBe(g.get('a'+d));
  expect(x.g.get('a2027-01-04')?.tipo).toBe('folga');
  expect(x.g.get('a2027-01-05')?.tipo).toBe('ferias');
  expect([...x.g.values()].some(c=>c.novo&&c.modelo)).toBe(true);
  const y=gerar(d,[{...p,limite_diario:6}],g,[m],padrao(),new Map());
  expect([...y.g.values()].some(c=>c.novo&&c.modelo)).toBe(false);
});

it('desconta pausa explícita da carga sem alterar o horário',()=>{
  const turno={...m,hora_fim:'15:24'};
  const equipe=[{...p,limite_diario:8,carga_horaria_semanal:40}];
  const a=gerar(d,equipe,new Map(),[turno],padrao(),new Map());
  const b=gerar(d,equipe,new Map(),[turno],padrao(),new Map(),new Map([['1',30]]));
  expect([...a.g.values()].some(c=>c.modelo)).toBe(false);
  expect([...b.g.values()].find(c=>c.modelo)?.modelo?.hora_fim).toBe('15:24');
});
