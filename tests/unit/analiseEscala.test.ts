import { expect, it } from 'vitest';
import { analisar, padrao, periodo, type Turno, type Pessoa } from '../../src/lib/analiseEscala';
const dia='2026-12-22', outro='2026-12-23';
const equipe:Pessoa[]=['Op. de Loja','Op. de Caixa','Op. de Loja'].map((cargo,i)=>({id:String(i),nome:'Pessoa '+i,cargo}));
function turno(id:number,data:string,folga=false,inicio='07:00',fim='15:00'):Turno {
  return {funcionario_id:String(id),data,status:'scheduled',modelos_turno:{
    nome:folga?'Folga':'Plantão',id:inicio,ativo:true,cor:'#000',hora_inicio:inicio,hora_fim:fim,eh_folga:folga}};
}
const base=[turno(0,dia,true),turno(1,dia,true),turno(0,outro),turno(2,outro)];
const calc=(ts:Turno[])=>analisar(dia,equipe,ts,[],padrao());
it('simula uma troca sem escrever na escala',()=>{
  const foto=JSON.stringify(base);
  const a=calc(base);
  expect(a.conflitos[0].opcoes).toHaveLength(1);
  expect(a.conflitos[0].opcoes[0].destino).toBe(outro);
  expect(a.cobertura(outro,'op-loja',0)).toBe(2);
  expect(JSON.stringify(base)).toBe(foto);
});
it('descarta falta de cobertura, indisponibilidade e curto descanso',()=>{
  expect(calc(base.slice(0,3)).conflitos[0].opcoes).toHaveLength(0);
  expect(calc([...base,turno(0,'2026-12-21',false,'15:00','23:00')]).conflitos[0].opcoes).toHaveLength(0);
  expect(analisar(dia,equipe.map(p=>({...p,dias_indisponiveis:[2]})),base,[],padrao()).conflitos[0].opcoes).toHaveLength(0);
});
it('considera a semana completa, sem trazer domingos de outro mês para o total',()=>{
  const a=calc([turno(0,'2026-11-29',true),turno(0,'2026-12-06',true)]);
  expect(a.mensal[0].domingos).toBe(1);
  expect(a.mensal[0].semanas[0].n).toBe(1);
  expect(a.mensal[0].semanas[0].parcial).toBe(true);
  expect(periodo('2027-01-01').dias[0]).toBe('2026-12-27');
});
it('não duplica folgas e não soma férias ou ausências à cobertura',()=>{
  const a=analisar(dia,equipe,[...base,{...turno(1,outro),status:'absent'}],[
    {funcionario_id:'0',data_inicio:dia,data_fim:dia,tipo:'folga'},
    {funcionario_id:'2',data_inicio:outro,data_fim:outro,tipo:'ferias'}
  ],padrao());
  expect(a.mensal[0].n).toBe(1);
  expect(a.cobertura(outro,'op-loja',0)).toBe(1);
  expect(a.cobertura(outro,'op-caixa',0)).toBe(0);
  expect(a.conflitos[0].opcoes).toHaveLength(0);
});
