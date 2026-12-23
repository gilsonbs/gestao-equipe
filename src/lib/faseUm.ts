import {faixa,faixas,cargos,periodo,somar,type Regras} from './analiseEscala';
import {cargo,janela,hora,type Grade,type Perfil,type Pausa} from './planejamento';

export type Opcoes={inicio:number;fim:number;pico?:[number,number];max:number;separar?:boolean;duracoes:Map<string,number>};
export function almocos(d:string,ps:Perfil[],g:Grade,r:Regras,salvas:Map<string,Pausa>,o:Opcoes){
  const agenda=new Map(salvas),propostas=new Map<string,Pausa>(),avisos:string[]=[];
  const pessoas=ps.filter(p=>g.get(p.id+d)?.modelo);
  const j=(p:Perfil)=>janela(g.get(p.id+d)!.modelo!);
  const ativos=(p:Perfil,t:number)=>{
    const {a,b}=j(p),pausa=agenda.get(p.id+d);
    return a<=t && b>t && !(pausa && pausa.inicio<=t && t<pausa.fim);
  };
  // As janelas são verificadas minuto a minuto, inclusive para turnos fracionados.
  const ordem=[...pessoas].sort((p,q)=>j(p).b-j(q).b);
  for(const p of ordem){
    const k=p.id+d,m=g.get(k)!.modelo!,dur=o.duracoes.get(k)??0;
    if(agenda.has(k)||dur===0) continue;
    const {a,b}=j(p),c=cargo(p),pares=pessoas.filter(q=>cargo(q)===c);
    const min=r.min[c+faixa(m,r)]??0;
    const minimoAtivo=pares.map(q=>({ ...j(q),min:r.min[c+faixa(g.get(q.id+d)!.modelo!,r)]??0 }));
    let custo=Infinity,escolha=-1;
    for(let i=Math.ceil(Math.max(o.inicio,a+1)/5)*5;i+dur<=Math.min(o.fim,b-1);i+=5){
      if(o.pico && i<o.pico[1] && i+dur>o.pico[0]) continue;
      let livre=true,ocupacao=0;
      for(let t=i;t<i+dur;t++){
        const fora=pessoas.filter(q=>{const v=agenda.get(q.id+d);return v && v.inicio<=t && t<v.fim}).length;
        const mesmoSetor=o.separar && pares.some(q=>{
          const v=agenda.get(q.id+d);return v && v.inicio<=t && t<v.fim;
        });
        if(mesmoSetor || fora>=o.max || pares.filter(q=>q!==p && ativos(q,t)).length<minimoAtivo.reduce((n,v)=>t>=v.a&&t<v.b?Math.max(n,v.min):n,min)){livre=false;break}
        ocupacao+=fora;
      }
      const nota=ocupacao*10+Math.abs(i+dur/2-(a+b)/2);
      if(livre && nota<custo){custo=nota;escolha=i}
    }
    if(escolha<0){avisos.push(p.nome+' · sem janela compatível');continue}
    const v={inicio:escolha,fim:escolha+dur};
    agenda.set(k,v);propostas.set(k,v);
  }
  return {propostas,avisos};
}

export function qualidade(iso:string,ps:Perfil[],g:Grade,r:Regras,pausas:Map<string,Pausa>){
  const inicio=periodo(iso).semana,ds=Array.from({length:7},(_,i)=>somar(inicio,i));
  const medidas=['Cobertura mínima','Folgas semanais','Descanso e sequência','Intervalos informados','Equilíbrio dos turnos'].map(nome=>({nome,total:0,ok:0,avisos:[] as string[]}));
  const avaliar=(i:number,ok:boolean,msg:string)=>{
    const m=medidas[i];m.total++;if(ok)m.ok++;else m.avisos.push(msg);
  };
  let lacunas=0,turnos=0;
  const distribuicao=new Map<string,number[]>();
  for(const d of ds){
    const cobertura=new Map<string,number>();
    for(const p of ps){
      const k=p.id+d,v=g.get(k),m=v?.modelo;
      if(!v||v.tipo==='pendente') lacunas++;
      if(!m)continue;
      turnos++;
      const f=faixa(m,r),c=cargo(p)+f;
      cobertura.set(c,(cobertura.get(c)??0)+1);
      const cont=distribuicao.get(p.id)??[0,0,0];cont[f]++;distribuicao.set(p.id,cont);
      const ontem=g.get(p.id+somar(d,-1))?.modelo,{a,b}=janela(m),pausa=pausas.get(k);
      const sequencia=Array.from({length:r.sequencia},(_,i)=>g.get(p.id+somar(d,-1-i))?.modelo).every(Boolean);
      const rotulo=p.nome+' · '+d.slice(5).split('-').reverse().join('/');
      avaliar(2,!sequencia && (!ontem||1440+a-janela(ontem).b>=660),rotulo+' · revisar sequência ou descanso de 11 h');
      if(b-a>=360) avaliar(3,!!pausa && pausa.inicio>=a && pausa.fim<=b && pausa.inicio<pausa.fim && pausa.fim-pausa.inicio<b-a,rotulo+' · conferir intervalo de '+hora(a)+' a '+hora(b));
    }
    for(const [k,n] of Object.entries(r.min)) if(n){
      const x=cobertura.get(k)??0,c=k.slice(0,-1);
      avaliar(0,x>=n,d.slice(5).split('-').reverse().join('/')+' · '+(cargos.get(c)??c)+' · '+faixas[Number(k.slice(-1))]+' · '+x+'/'+n);
    }
  }
  for(const p of ps){
    const semana=ds.map(d=>g.get(p.id+d));
    if(semana.every(v=>v?.tipo==='ferias'))continue;
    const n=semana.filter(v=>v?.tipo==='folga').length;
    if(r.semana) avaliar(1,n>=r.semana,p.nome+' · '+n+'/'+r.semana+' folgas');
    const cont=distribuicao.get(p.id);
    if(!cont)continue;
    const pares=ps.filter(q=>cargo(q)===cargo(p)&&distribuicao.has(q.id));
    if(pares.length>1) avaliar(4,cont.every((x,i)=>x<=Math.min(...pares.map(q=>distribuicao.get(q.id)![i]))+2),p.nome+' · revisar distribuição '+cont.join(' / '));
  }
  const usadas=medidas.filter(m=>m.total);
  const nota=turnos && usadas.length?Math.round(100*usadas.reduce((s,m)=>s+m.ok/m.total,0)/usadas.length):null;
  return {nota,medidas,lacunas};
}

export type Plano=Map<string,string>;
export function historico(inicio:Plano){
  const pilha=[new Map(inicio)];
  let pos=0;
  return {
    ler:()=>new Map(pilha[pos]),
    editar(m:Plano){
      if(m.size===pilha[pos].size && [...m].every(([k,v])=>pilha[pos].get(k)===v))return;
      pilha.splice(pos+1);pilha.push(new Map(m));if(pilha.length>80)pilha.shift();pos=pilha.length-1;
    },
    voltar(){if(pos)pos--},avancar(){if(pos<pilha.length-1)pos++},
    get desfazer(){return pos>0},get refazer(){return pos+1<pilha.length}
  };
}
export function preencher(base:Plano,alvos:string[][],bloco:string[][],fixas:Grade){
  const m=new Map(base);
  let bloqueadas=0;
  if(bloco.length && bloco[0].length) alvos.forEach((linha,i)=>linha.forEach((k,j)=>{
    const valor=bloco[i%bloco.length][j%bloco[0].length];
    if(!valor)return;
    if(fixas.has(k)){bloqueadas++;return}
    if(valor==='limpar')m.delete(k);else m.set(k,valor);
  }));
  return {m,bloqueadas};
}
