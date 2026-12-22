import { corDaFuncao, normalizarCargo } from './funcoes';
import { getWeekStart, toISODate } from './shifthub';
import type { EscalaTurno, Folga, Funcionario, ModeloTurno } from './supabase';

export type Pessoa = Pick<Funcionario, 'id'|'nome'|'cargo'|'dias_indisponiveis'>;
export type Turno = Pick<EscalaTurno, 'funcionario_id'|'data'|'status'|'modelos_turno'>;
export type Registro = Pick<Folga,'funcionario_id'|'data_inicio'|'data_fim'|'tipo'|'escala_turno_id'>;
export type Regras = { min: Record<string,number>; faixa: Record<string,number>; semana:number; domingos:number; sequencia:number };
export const faixas = ['Manhã','Intermediário','Noite'];
export const cargos = new Map([['gerente','Gerente'],['farmaceutico','Farmacêutica'],['balconista','Balconista'],['op-loja','Op. de Loja'],['op-caixa','Op. de Caixa'],['entregador','Entregador']]);
export const padrao = (): Regras => ({ min:{'op-loja0':1,'op-loja2':1,'op-caixa0':1,'op-caixa2':1}, faixa:{}, semana:2, domingos:2, sequencia:6 });
const data = (iso:string) => new Date(iso+'T12:00:00');
export function somar(iso:string,n:number) {
  const d=data(iso);
  d.setDate(d.getDate()+n);
  return toISODate(d);
}
export function periodo(iso:string) {
  const mes=iso.slice(0,7);
  const d=data(iso);
  const fim=toISODate(new Date(d.getFullYear(),d.getMonth()+1,0));
  const inicio=toISODate(getWeekStart(data(mes+'-01')));
  const ultimo=somar(toISODate(getWeekStart(data(fim))),6);
  const dias:string[]=[];
  for(let dia=inicio;dia<=ultimo;dia=somar(dia,1)) dias.push(dia);
  return {mes,dias,de:somar(inicio,-7),ate:somar(ultimo,7),semana:toISODate(getWeekStart(d))};
}
const minutos=(s:string)=> Number(s.slice(0,2))*60+Number(s.slice(3,5));
function fim(m:ModeloTurno) {
  const n=minutos(m.hora_fim);
  return n+(n<=minutos(m.hora_inicio)?1440:0);
}
export function faixa(m:ModeloTurno,r:Regras) {
  const nome=normalizarCargo(m.nome);
  return r.faixa[m.id] ?? (/intermed|comercial/.test(nome)?1:/noite|noturn/.test(nome)?2:/manha/.test(nome)?0:
    minutos(m.hora_inicio)<600?0:minutos(m.hora_inicio)<840?1:2);
}

export function analisar(iso:string,pessoas:Pessoa[],turnos:Turno[],registros:Registro[],r:Regras) {
  const {mes,dias,de,ate,semana}=periodo(iso);
  const grade=new Map(turnos.map(t=>[t.funcionario_id+t.data,t]));
  const manuais=new Map<string,Set<string>>();
  for(const a of registros) {
    if(a.escala_turno_id) continue;
    for(let d=a.data_inicio<de?de:a.data_inicio;d<=a.data_fim && d<=ate;d=somar(d,1)){
      const k=a.funcionario_id+d;
      if(!manuais.has(k)) manuais.set(k,new Set());
      manuais.get(k)!.add(a.tipo);
    }
  }
  const funcoes=new Map(cargos);
  const equipe=pessoas.map(p=>{
    const c=corDaFuncao(p.cargo);
    if(!funcoes.has(c.chave)) funcoes.set(c.chave,c.rotulo);
    const agenda=new Map<string,{folga:boolean; trabalho:ModeloTurno|null; livre:boolean; definido:boolean}>();
    for(let d=de;d<=ate;d=somar(d,1)){
      const t=grade.get(p.id+d), m=t?.modelos_turno, a=manuais.get(p.id+d);
      const ferias=!!a?.has('ferias');
      const folga=!ferias && !!(m?.eh_folga || a?.has('folga'));
      const trabalho=!ferias && !folga && t?.status!=='absent' && m ? m:null;
      agenda.set(d,{folga,trabalho,livre:!a && t?.status==='scheduled' && !!m,definido:folga||ferias||!!m});
    }
    return {...p,cargoId:c.chave,perf:['op-loja','op-caixa'].includes(c.chave),agenda};
  });
  const cobertura=(dia:string,cargo:string,i:number)=>equipe.filter(p=>{
    const m=p.agenda.get(dia)?.trabalho;
    return p.cargoId===cargo && m && faixa(m,r)===i;
  }).length;
  const folgas=(d:string)=>equipe.filter(p=>p.perf && p.agenda.get(d)?.folga);
  const mensal=equipe.map(p=>{
    const local=dias.filter(d=>d.startsWith(mes));
    const descanso=local.filter(d=>p.agenda.get(d)!.folga);
    const domingos=descanso.filter(d=>data(d).getDay()===0).length;
    const semanas=dias.filter((_,i)=>i%7===0).map(inicio=>{
      const lista=dias.filter(d=>d>=inicio && d<=somar(inicio,6)).map(d=>p.agenda.get(d)!);
      return {inicio,n:lista.filter(a=>a.folga).length,parcial:lista.some(a=>!a.definido)};
    });
    let seq=0,max=0;
    const distribuicao=[0,0,0];
    for(let d=de;d<=ate;d=somar(d,1)){
      const m=p.agenda.get(d)?.trabalho;
      seq=m?seq+1:0;
      if(d.startsWith(mes) && m) distribuicao[faixa(m,r)]++;
      if(d>=local[0] && somar(d,1-seq)<=local[local.length-1]) max=Math.max(max,seq);
    }
    return {nome:p.nome,cargo:p.cargoId,n:descanso.length,domingos,semanas,max,distribuicao};
  });
  const conflitos=dias.filter(d=>d>=semana && d<=somar(semana,6) && folgas(d).length>=2).map(origem=>{
    const grupo=folgas(origem);
    const opcoes=[];
    for(const p of grupo){
      if(!p.agenda.get(origem)?.livre || p.dias_indisponiveis?.includes(data(origem).getDay())) continue;
      for(let i=0;i<7;i++){
        const destino=somar(semana,i), slot=p.agenda.get(destino), m=slot?.trabalho;
        if(!slot?.livre || !m || folgas(destino).length || origem.slice(0,7)!==destino.slice(0,7)) continue;
        const linha=mensal.find((_,idx)=>equipe[idx].id===p.id)!;
        if(data(origem).getDay()===0 && linha.domingos<=r.domingos) continue;
        const f=faixa(m,r), antes=cobertura(destino,p.cargoId,f);
        if(antes-1<(r.min[p.cargoId+f]??0)) continue;
        const vizinho=(n:number)=>somar(origem,n)===destino?null:p.agenda.get(somar(origem,n))?.trabalho;
        const prev=vizinho(-1), next=vizinho(1);
        if(prev && 1440+minutos(m.hora_inicio)-fim(prev)<660) continue;
        if(next && 1440+minutos(next.hora_inicio)-fim(m)<660) continue;
        let seq=1;
        for(const sentido of [-1,1]) for(let j=1;j<=r.sequencia && vizinho(j*sentido);j++) seq++;
        if(seq>r.sequencia) continue;
        opcoes.push({nome:p.nome,destino,turno:m.nome,funcao:funcoes.get(p.cargoId)!,antes,faixa:faixas[f],ganho:cobertura(origem,p.cargoId,f)});
      }
    }
    return {origem,nomes:grupo.map(p=>p.nome),opcoes};
  });
  return {funcoes,mensal,cobertura,conflitos};
}
