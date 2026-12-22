import {it,expect} from 'vitest';
import {intacto,preparar,assinatura,lotes} from '../../src/lib/loteEscala';
import type {Grade,Modelo,Celula} from '../../src/lib/planejamento';
const ps=[{id:'f',nome:'Teste',cargo:'Loja'}];
const m:Modelo={id:'m',nome:'Manhã',hora_inicio:'07:00',hora_fim:'15:00',ativo:true,eh_folga:false,cor:'#000'};
const descanso={...m,id:'folga',eh_folga:true};
const d='2027-01-02';
const trabalho={tipo:'trabalho' as const,novo:true,modelo:m};
const g:Grade=new Map<string,Celula>([['f2027-01-01',trabalho],['f'+d,trabalho],['f2027-01-03',{tipo:'folga',novo:true}],['f2027-01-04',trabalho],['f2027-02-01',trabalho]]);
const original:Grade=new Map([['f2027-01-04',{tipo:'ferias'}]]);
const montar=()=>preparar(d,d,ps,original,g,descanso,()=>crypto.randomUUID());
it('propõe apenas lacunas atuais e futuras no mês, sem publicar nem alterar a grade',()=>{
 const x=montar();
 expect(x.anteriores).toBe(1);
 expect(x.lista.map(v=>v.item.data)).toEqual([d,'2027-01-03']);
 expect(x.lista.map(v=>v.item.modelo_turno_id)).toEqual(['m','folga']);
 expect(x.lista.every(v=>!v.item.publicado && v.item.status==='scheduled')).toBe(true);
 expect(original.size).toBe(1);
});
it('não grava folga sem um modelo válido',()=>{
 const x=preparar(d,d,ps,original,g,undefined,()=>crypto.randomUUID());
 expect(x.semModelo).toBe(1);
 expect(x.lista).toHaveLength(1);
});
it('protege turno editado, publicado, movido ou anotado',()=>{
 const a=montar().lista[0].item;
 expect(intacto(a,a)).toBe(true);
 for(const delta of [{id:'outro'},{data:'2027-01-05'},{publicado:true},{status:'confirmed'},{modelo_turno_id:'outro'},{observacao:'editado'},{exibir_calendario:true},{funcionario_id:'outra'}]){
   expect(intacto(a,{...a,...delta})).toBe(false);
 }
});
it('detecta mudança entre prévia e confirmação, independentemente da ordem da consulta',()=>{
 expect(assinatura([1,2],[3])).toBe(assinatura([2,1],[3]));
 expect(assinatura([1,2],[3])).not.toBe(assinatura([1,2],[4]));
 expect(lotes(Array.from({length:51})).map(x=>x.length)).toEqual([20,20,11]);
});
