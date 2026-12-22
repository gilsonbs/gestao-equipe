import {doMes,type Grade,type Perfil,type Modelo} from './planejamento';
export type Item={id:string;funcionario_id:string;data:string;modelo_turno_id:string;publicado:false;status:'scheduled';observacao:null;exibir_calendario:null};
export type Mudanca={item:Item;nome:string;turno:string;folga:boolean};
export type RegistroAtual=Omit<Item,'publicado'|'status'|'observacao'|'exibir_calendario'|'modelo_turno_id'> & {
  publicado:boolean;status:string;observacao:string|null;exibir_calendario:boolean|null;modelo_turno_id:string|null;
};
export function preparar(iso:string,hoje:string,equipe:Perfil[],original:Grade,proposta:Grade,folga:Modelo|undefined,uuid:()=>string){
  const lista:Mudanca[]=[];
  let anteriores=0,semModelo=0;
  for(const data of doMes(iso)) for(const p of equipe){
    const k=p.id+data,novo=proposta.get(k);
    if(original.has(k)||!novo?.novo) continue;
    if(data<hoje){anteriores++;continue}
    const m=novo.tipo==='folga'?folga:novo.tipo==='trabalho'?novo.modelo:undefined;
    if(!m?.ativo || m.eh_folga!==(novo.tipo==='folga')){semModelo++;continue}
    lista.push({nome:p.nome,folga:m.eh_folga,turno:m.nome+(m.eh_folga?'':' · '+m.hora_inicio.slice(0,5)+'–'+m.hora_fim.slice(0,5)),
      item:{id:uuid(),funcionario_id:p.id,data,modelo_turno_id:m.id,publicado:false,status:'scheduled',observacao:null,exibir_calendario:null}});
  }
  return {lista,anteriores,semModelo};
}
export function intacto(a:Item,b:RegistroAtual){
  return b.id===a.id && b.funcionario_id===a.funcionario_id && b.modelo_turno_id===a.modelo_turno_id &&
    b.data===a.data && !b.publicado && b.status==='scheduled' && b.observacao===null && b.exibir_calendario===null;
}
export function assinatura(...grupos:unknown[][]){
  return JSON.stringify(grupos.map(grupo=>grupo.map(x=>JSON.stringify(x)).sort()));
}
export function lotes<T>(xs:T[],n=20){
  const partes:T[][]=[];
  for(let i=0;i<xs.length;i+=n) partes.push(xs.slice(i,i+n));
  return partes;
}
