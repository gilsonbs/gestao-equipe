import {it,expect} from 'vitest';
import {agrupar,referencia,estimar,lerHoras,faltas,resolverDia,semanaDe} from '../../src/lib/faseTres';
import {responder} from '../../src/lib/assistenteEscala';
import {padrao,somar} from '../../src/lib/analiseEscala';
import type {Grade,Modelo} from '../../src/lib/planejamento';

const d='2026-12-22',ps=[{id:'a',nome:'Ana',cargo:'Op. de Loja'},{id:'b',nome:'Bia',cargo:'Op. de Caixa'}];
const m:Modelo={id:'m',nome:'Manhã',hora_inicio:'07:00',hora_fim:'15:00',ativo:true,eh_folga:false,cor:'#123'};
const g:Grade=new Map(ps.map(p=>[p.id+d,{tipo:'trabalho',modelo:m}]));
const h=Array.from({length:8},(_,i)=>({dia:somar(d,-7*(i+1)),atendimentos:100,valor:500,pessoas:5}));
it('consolida o dia sem atribuir movimento a lançamentos sem data e sinaliza quantidades incompletas',()=>{
 const v={data_venda:d,valor_total:'25.50',num_atendimentos:8};
 const t={data:d,funcionario_id:'a',status:'scheduled',modelos_turno:m};
 const x=agrupar([v,{...v,num_atendimentos:null},{...v,data_venda:null}],[t,t,{...t,funcionario_id:'b'}],[{funcionario_id:'b',data_inicio:d,data_fim:d}]);
 expect(x).toEqual([{dia:d,valor:51,atendimentos:null,pessoas:1}]);
});
it('exige histórico para o alvo e para a referência automática',()=>{
 expect(referencia(h.slice(0,6))).toBeNull();
 expect(estimar(d,h.slice(0,2),ps,g,20).alvo).toBeNull();
 expect(estimar(d,[],ps,g,20).media).toBeNull();
 expect(estimar(d,h,ps,g,null).reforco).toBeNull();
});
it('compara dias equivalentes, exclui a própria data e calcula a diferença',()=>{
 const x=estimar(d,[...h,{...h[0],dia:d,atendimentos:999},{...h[0],dia:somar(d,-1)}],ps,g,referencia(h));
 expect(x.n).toBe(8);expect(x.alvo).toBe(5);expect(x.reforco).toBe(3);
});
it('valida a simulação de picos',()=>{
 expect(lerHoras('Hora;Atendimentos\n09:00;30\n10\t42')).toEqual([[9,30],[10,42]]);
 expect(()=>lerHoras('25;1')).toThrow();expect(()=>lerHoras('9;10\n09;15')).toThrow();
});
it('simula ausências sem modificar a grade',()=>{
 const x=faltas(d,ps,g,padrao(),new Set(['a']));
 expect(x.some(v=>v.includes('Loja · Manhã'))).toBe(true);
 expect(g.size).toBe(2);
});
it('interpreta datas em português, incluindo virada de ano',()=>{
 expect(resolverDia('amanhã',d,'2026-12-31')).toBe('2027-01-01');
 expect(resolverDia('sexta à noite',d,d)).toBe('2026-12-25');
 expect(resolverDia('31/02',d,d)).toBe('');
 expect(semanaDe(d)).toHaveLength(7);
});
it('responde sobre a equipe e recusa dados fora da semana selecionada',()=>{
 const perguntar=(q:string)=>responder(q,d,d,ps,[],[],g,padrao(),new Map(),[],new Map());
 expect(perguntar('Quem trabalha pela manhã?')).toContain('Ana');
 expect(perguntar('Quem trabalha à noite?')).toContain('(0)');
 expect(perguntar('Quem trabalha em 31/12?')).toContain('Selecione a semana');
 expect(perguntar('Preciso de reforço?')).toContain('indisponível');
});
it('distingue cobertura de colega de uma troca confirmada',()=>{
 const consultar=(q:string)=>responder(q,d,d,ps,[],[],g,padrao(),new Map(),[],new Map());
 expect(consultar('Quem pode cobrir Ana?')).toContain('Abaixo do mínimo');
 expect(consultar('Ana trabalha hoje?')).not.toContain('Bia');
 expect(consultar('Monte a escala de janeiro')).toContain('Gerar rascunho');
});