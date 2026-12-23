import {somar,type Regras} from './analiseEscala';
import {cargo,diaSemana,janela,minuto,type Perfil,type Grade,type Modelo} from './planejamento';

export type Padrao={pessoa:string;dia:number;modelo:string;cargo:string};
export function modeloSemana(ds:string[],ps:Perfil[],grade:Grade,previa:Map<string,string>,ms:Modelo[]){
  const itens:Padrao[]=[];
  for(const p of ps) for(const d of ds){
    const k=p.id+d,c=grade.get(k);
    const id=c?.tipo==='folga'?ms.find(m=>m.eh_folga)?.id:c?.modelo?.id??(!c?previa.get(k):undefined);
    if(id && ms.some(m=>m.id===id))itens.push({pessoa:p.id,dia:diaSemana(d),modelo:id,cargo:cargo(p)});
  }
  return itens;
}
export function carregarModelo(ds:string[],ps:Perfil[],grade:Grade,previa:Map<string,string>,ms:Modelo[],itens:Padrao[]){
  const plano=new Map(previa);
  let protegidos=0,incompativeis=0;
  for(const item of itens){
    const p=ps.find(x=>x.id===item.pessoa),d=ds.find(x=>diaSemana(x)===item.dia);
    const m=ms.find(x=>x.id===item.modelo&&x.ativo);
    if(!p||!d||!m||cargo(p)!==item.cargo||(!m.eh_folga&&p.dias_indisponiveis?.includes(item.dia))){incompativeis++;continue}
    const k=p.id+d;
    if(grade.has(k)||plano.has(k)){protegidos++;continue}
    plano.set(k,m.id);
  }
  return {plano,protegidos,incompativeis,novos:plano.size-previa.size};
}
export type Ferias={id:string;inicio:string;fim:string;local?:string};
export function resumoFerias(ano:number,ps:Perfil[],periodos:Ferias[],r:Regras){
  const meses=Array.from({length:12},()=>new Map<string,number>());
  const ativos=new Map(ps.map(p=>[p.id,p]));
  const setores=new Map<string,Perfil[]>();
  for(const p of ps){
    const k=cargo(p);if(!setores.has(k))setores.set(k,[]);
    setores.get(k)!.push(p);
  }
  const alertas:{inicio:string;fim:string;ids:string[];setor:string;disponiveis:number;min:number}[]=[];
  const ultimos=new Map<string,typeof alertas[number]>();
  for(let d=ano+'-01-01';d<=ano+'-12-31';d=somar(d,1)){
    const ids=new Set(periodos.filter(x=>ativos.has(x.id)&&x.inicio<=d&&d<=x.fim).map(x=>x.id));
    const mes=meses[Number(d.slice(5,7))-1];
    for(const id of ids)mes.set(id,(mes.get(id)??0)+1);
    for(const [setor,equipe] of setores){
      const ausentes=equipe.filter(p=>ids.has(p.id)).map(p=>p.id);
      if(!ausentes.length)continue;
      const disponiveis=equipe.length-ausentes.length;
      const min=[0,1,2].reduce((s,i)=>s+(r.min[setor+i]??0),0);
      if(ausentes.length===1 && disponiveis>=Math.max(min,1))continue;
      const anterior=ultimos.get(setor);
      if(anterior && anterior.ids.join()===ausentes.join() && somar(anterior.fim,1)===d)anterior.fim=d;
      else{
        const x={inicio:d,fim:d,ids:ausentes,setor,disponiveis,min};
        alertas.push(x);ultimos.set(setor,x);
      }
    }
  }
  return {meses,alertas};
}
export type Ponto={dia:string;entrada:string;saida:string;pausa:number;previsto:number;inicio:number|null;ajuste:number;motivo:string;tipo:'ponto'|'sem-jornada'|'ajuste'};
export function minutosPrevistos(m:Modelo,pausa:number){
  const {a,b}=janela(m);
  if(pausa<0||pausa>=b-a)throw Error('Confira a pausa prevista.');
  return b-a-pausa;
}
export function apurar(p:Ponto){
  let trabalhado=0,atraso=0;
  if(!Number.isInteger(p.ajuste)||!Number.isInteger(p.previsto)||p.previsto<0||p.previsto>1440)throw Error('Confira os minutos informados.');
  if(p.tipo==='ponto'){
    const a=minuto(p.entrada),b=minuto(p.saida);
    if(!Number.isFinite(a+b)||a===b)throw Error('Preencha a entrada e a saída com horários diferentes.');
    const bruto=b-a+(b<a?1440:0);
    if(!Number.isInteger(p.pausa)||p.pausa<0||p.pausa>=bruto)throw Error('O intervalo deve ser menor que a jornada.');
    trabalhado=bruto-p.pausa;
    if(p.inicio!==null){
      const delta=a-p.inicio;
      atraso=Math.max(0,delta< -720?delta+1440:delta>720?delta-1440:delta);
    }
  }
  const previsto=p.tipo==='ajuste'?0:p.previsto;
  const diferenca=trabalhado-previsto;
  return {trabalhado,previsto,atraso,extra:Math.max(0,diferenca),debito:Math.max(0,-diferenca),saldo:diferenca+p.ajuste};
}
export function horas(n:number){
  const v=Math.abs(n);
  return (n<0?'−':'')+String(Math.floor(v/60)).padStart(2,'0')+':'+String(v%60).padStart(2,'0');
}

// Mantém a duração e compara janelas do mesmo ano, sem contar a própria pessoa duas vezes.
export function sugerirJanela(x:Ferias,ps:Perfil[],periodos:Ferias[],r:Regras){
  const p=ps.find(v=>v.id===x.id);
  if(!p||x.inicio>x.fim||x.inicio.slice(0,4)!==x.fim.slice(0,4))return;
  const c=cargo(p),equipe=ps.filter(q=>cargo(q)===c);
  const min=Math.max(1,[0,1,2].reduce((n,i)=>n+(r.min[c+i]??0),0));
  const dias:{dia:string;ocupado:boolean;deficit:number;ausentes:number}[]=[];
  for(let d=x.inicio;d<=x.inicio.slice(0,4)+'-12-31';d=somar(d,1)){
    const ids=new Set(periodos.filter(v=>v.inicio<=d&&d<=v.fim).map(v=>v.id));
    const ausentes=equipe.filter(q=>q.id!==x.id&&ids.has(q.id)).length;
    dias.push({dia:d,ocupado:ids.has(x.id),deficit:Math.max(0,min-(equipe.length-1-ausentes)),ausentes});
  }
  const tamanho=dias.findIndex(t=>t.dia===x.fim)+1;
  if(!tamanho)return;
  let melhor:{inicio:string;fim:string;deficit:number;simultaneos:number}|undefined;
  for(let i=0;i+tamanho<=dias.length;i++){
    const janela=dias.slice(i,i+tamanho);
    if(janela.some(v=>v.ocupado))continue;
    const deficit=janela.reduce((n,v)=>n+v.deficit,0),simultaneos=janela.filter(v=>v.ausentes>0).length;
    if(!melhor||deficit<melhor.deficit||(deficit===melhor.deficit&&simultaneos<melhor.simultaneos))
      melhor={inicio:janela[0].dia,fim:janela[tamanho-1].dia,deficit,simultaneos};
  }
  return melhor;
}
