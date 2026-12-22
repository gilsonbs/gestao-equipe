import { faixa, periodo, somar, type Pessoa, type Turno, type Registro, type Regras } from './analiseEscala';
import { corDaFuncao } from './funcoes';
import type { ModeloTurno } from './supabase';

export type Modelo = ModeloTurno;
export type Perfil = Pessoa & {limite_diario?:number; carga_horaria_semanal?:number};
export type Entrada = Turno & {publicado?:boolean};
export type Config = {preferido?:string; fixa?:number; domingos?:number};
export type Celula = {tipo:'trabalho'|'folga'|'ferias'|'ausente'|'pendente'; modelo?:Modelo; novo?:boolean};
export type Grade=Map<string,Celula>;
export const minuto=(s:string)=>Number(s.slice(0,2))*60+Number(s.slice(3,5));
export const hora=(n:number)=>String(Math.floor(n/60)%24).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
export function janela(m:Modelo){
  const a=minuto(m.hora_inicio),b=minuto(m.hora_fim);
  return {a,b:b<=a?b+1440:b};
}
export const diaSemana=(d:string)=>new Date(d+'T12:00:00').getDay();
export const doMes=(iso:string)=>periodo(iso).dias.filter(d=>d.startsWith(iso.slice(0,7)));
export const cargo=(p:Pessoa)=>corDaFuncao(p.cargo).chave;
export function montar(iso:string,turnos:Entrada[],regs:Registro[],publica=false){
  const g:Grade=new Map();
  const {de,ate}=periodo(iso);
  for(const t of turnos){
    if(publica && !t.publicado) continue;
    const m=t.modelos_turno;
    g.set(t.funcionario_id+t.data,m?.eh_folga?{tipo:'folga'}:t.status==='absent'?{tipo:'ausente'}:
      m?{tipo:'trabalho',modelo:m}:{tipo:'pendente'});
  }
  for(const r of regs){
    if(r.escala_turno_id) continue;
    for(let d=r.data_inicio<de?de:r.data_inicio;d<=ate && d<=r.data_fim;d=somar(d,1)){
      const k=r.funcionario_id+d;
      if(r.tipo==='ferias') g.set(k,{tipo:'ferias'});
      else if(r.tipo==='folga' && g.get(k)?.tipo!=='ferias') g.set(k,{tipo:'folga'});
      else if(!g.has(k)) g.set(k,{tipo:'pendente'});
    }
  }
  return g;
}
export type Pausa={inicio:number;fim:number};
export function porHora(d:string,pessoas:Pessoa[],g:Grade,pausas:Map<string,Pausa>){
  const linhas:Array<{p:Pessoa;k:string;a:number;b:number;pausa?:Pausa}>=[];
  for(const p of pessoas) for(const delta of [-1,0]){
    const k=p.id+somar(d,delta),m=g.get(k)?.modelo;
    if(!m) continue;
    const {a,b}=janela(m),offset=delta*1440;
    if(b+offset<=0) continue;
    const pausa=pausas.get(k);
    linhas.push({p,k,a:a+offset,b:b+offset,pausa:pausa && {inicio:pausa.inicio+offset,fim:pausa.fim+offset}});
  }
  const pontos=new Set(Array.from({length:25},(_,i)=>i*60));
  for(const l of linhas) for(const n of [l.a,l.b,l.pausa?.inicio,l.pausa?.fim]) if(n!=null && n>0 && n<1440) pontos.add(n);
  const tempos=[...pontos].sort((a,b)=>a-b);
  const intervalos=tempos.slice(0,-1).map((a,i)=>{
    const ativos=new Map<string,Pessoa>();
    for(const l of linhas) if(a>=l.a && a<l.b && !(l.pausa && a>=l.pausa.inicio && a<l.pausa.fim)) ativos.set(l.p.id,l.p);
    return {a,b:tempos[i+1],ativos:[...ativos.values()]};
  });
  return {linhas,intervalos};
}

function candidato(iso:string,pessoas:Perfil[],original:Grade,modelos:Modelo[],r:Regras,config:Map<string,Config>,intervalos:Map<string,number>,variante:number){
  const g=new Map(original), dias=doMes(iso), avisos:string[]=[];
  const usados=new Set<string>();
  for(const p of pessoas) for(const x of dias){
    const m=original.get(p.id+x)?.modelo;
    if(m) usados.add(cargo(p)+':'+m.id);
  }
  const trabalho=modelos.filter(m=>m.ativo && !m.eh_folga);
  const perf=(p:Perfil)=>['op-loja','op-caixa'].includes(cargo(p));
  const folga=(p:Perfil,d:string)=>g.get(p.id+d)?.tipo==='folga';
  const contarDom=(p:Perfil)=>dias.filter(d=>diaSemana(d)===0 && folga(p,d)).length;
  const fixo=(p:Perfil,d:string)=>config.get(p.id)?.fixa===diaSemana(d);
  const livres=(d:string)=>pessoas.filter(p=>!g.has(p.id+d));
  const marcar=(p:Perfil,d:string)=>g.set(p.id+d,{tipo:'folga',novo:true});
  const semanas=periodo(iso).dias.filter(d=>!diaSemana(d));
  const sete=(s:string)=>Array.from({length:7},(_,i)=>somar(s,i));
  const qtd=(p:Perfil,s:string)=>sete(s).filter(d=>folga(p,d)).length;
  const meta=(p:Perfil)=>config.get(p.id)?.domingos??r.domingos;
  const custo=(p:Perfil,d:string)=>{
    if(!variante) return 0;
    const c=cargo(p);
    const minimo=[0,1,2].reduce((n,i)=>n+(r.min[c+i]??0),0);
    const disponiveis=pessoas.filter(q=>q.id!==p.id && cargo(q)===c &&
      (!g.has(q.id+d)||g.get(q.id+d)?.modelo)).length;
    const adjacentes=[-1,1].filter(i=>folga(p,somar(d,i))).length;
    const desempate=(Number(d.slice(8))*variante+pessoas.indexOf(p))%7;
    return Math.max(0,minimo-disponiveis)*90+adjacentes*4+desempate;
  };
  const peso=(p:Perfil,d:string)=>custo(p,d)+(diaSemana(d)===0?80:0)+pessoas.filter(q=>folga(q,d)).reduce((n,q)=>n+1+Number(cargo(q)===cargo(p))*5+Number(perf(q)&&perf(p))*40,0);
  for(const d of dias) for(const p of livres(d)) if(fixo(p,d)||p.dias_indisponiveis?.includes(diaSemana(d))) marcar(p,d);
  for(const p of pessoas){
    const domingos=dias.filter(d=>!diaSemana(d) && !g.has(p.id+d));
    while(contarDom(p)<meta(p) && domingos.length){
      domingos.sort((a,b)=>peso(p,a)-peso(p,b));
      marcar(p,domingos.shift()!);
    }
    if(contarDom(p)<meta(p)) avisos.push(p.nome+' · domingos insuficientes');
  }
  for(const s of semanas){
    const semana=sete(s);
    for(const p of pessoas){
      const vazios=semana.filter(d=>dias.includes(d)&&!g.has(p.id+d));
      while(qtd(p,s)<r.semana && vazios.length){
        vazios.sort((a,b)=>peso(p,a)-peso(p,b));
        marcar(p,vazios.shift()!);
      }
      if(qtd(p,s)<r.semana) avisos.push(p.nome+' · conferir folgas na semana de '+s);
    }
    for(const d of semana.filter(x=>dias.includes(x))){
      const contagem=(c:string,i:number)=>pessoas.filter(p=>{
        const m=g.get(p.id+d)?.modelo;
        return cargo(p)===c && m && faixa(m,r)===i;
      }).length;
      for(const p of livres(d)){
        const c=cargo(p),pref=config.get(p.id)?.preferido;
        const modelo=(dia:string)=>g.get(p.id+dia)?.modelo;
        const duracao=(m:Modelo)=>{
          const bruta=janela(m).b-janela(m).a, pausa=intervalos.get(m.id)??0;
          return pausa>0 && pausa<bruta?bruta-pausa:bruta;
        };
        const carga=semana.reduce((n,x)=>n+(modelo(x)?duracao(modelo(x)!):0),0);
        let seq=1;
        for(const sinal of [-1,1]) for(let j=1;j<=r.sequencia && modelo(somar(d,sinal*j));j++) seq++;
        const antes=modelo(somar(d,-1)),depois=modelo(somar(d,1));
        const opcoes=trabalho.filter(m=>{
          const usado=usados.has(c+':'+m.id);
          if(!usado && pref!==m.id && !/^(manhã|manha|intermediário|intermediario|tarde|noite|noturno)$/i.test(m.nome.trim())) return false;
          const {a,b}=janela(m);
          return seq<=r.sequencia && b-a<1440 && duracao(m)<=(p.limite_diario??8)*60 &&
            carga+duracao(m)<=(p.carga_horaria_semanal??44)*60 &&
            (!antes||1440+a-janela(antes).b>=660) && (!depois||1440+janela(depois).a-b>=660);
        });
        const nota=(m:Modelo)=>{
          const i=faixa(m,r),n=contagem(c,i);
          const repeticoes=dias.filter(x=>modelo(x)?.id===m.id).length;
          return (n<(r.min[c+i]??0)?100:0)+(m.id===pref?40:0)-n*3-repeticoes;
        };
        const escolhido=opcoes.sort((a,b)=>nota(b)-nota(a))[0];
        if(escolhido) g.set(p.id+d,{tipo:'trabalho',modelo:escolhido,novo:true});
        else avisos.push(p.nome+' · sem turno compatível em '+d);
      }
      if(pessoas.filter(p=>perf(p)&&folga(p,d)).length>=2) avisos.push(d+' · folgas simultâneas na perfumaria');
      for(const [k,n] of Object.entries(r.min)) if(n && contagem(k.slice(0,-1),Number(k.slice(-1)))<n)
        avisos.push(d+' · abaixo do mínimo em '+k.slice(0,-1)+' / '+['manhã','intermediário','noite'][Number(k.slice(-1))]);
    }
  }
  let semTurno=0, deficit=0, duplas=0, preferencias=0;
  for(const d of dias){
    const cobertura=new Map<string,number>();
    let descanso=0;
    for(const p of pessoas){
      const v=g.get(p.id+d);
      if(!v) semTurno++;
      if(perf(p)&&folga(p,d)) descanso++;
      if(v?.modelo){
        const k=cargo(p)+faixa(v.modelo,r);
        cobertura.set(k,(cobertura.get(k)??0)+1);
        if(v.novo && config.get(p.id)?.preferido===v.modelo.id) preferencias++;
      }
    }
    duplas+=Math.max(0,descanso-1);
    for(const [k,n] of Object.entries(r.min)) deficit+=Math.max(0,n-(cobertura.get(k)??0));
  }
  return {g,avisos,deficit,duplas,semTurno,preferencias};
}

/** Mantém como referência a primeira proposta e só aceita alternativas sem piora nos indicadores. */
export function gerar(iso:string,pessoas:Perfil[],original:Grade,modelos:Modelo[],r:Regras,config:Map<string,Config>,intervalos=new Map<string,number>()){
  const inicial=candidato(iso,pessoas,original,modelos,r,config,intervalos,0);
  let melhor=inicial,tentativas=1;
  for(let i=1;i<=6 && pessoas.length && melhor.avisos.length;i++){
    const corte=Math.floor(pessoas.length*i/7);
    const ordem=pessoas.slice(corte).concat(pessoas.slice(0,corte));
    if(i%2) ordem.reverse();
    const x=candidato(iso,ordem,original,modelos,r,config,intervalos,i);
    tentativas++;
    if(x.deficit>melhor.deficit || x.duplas>melhor.duplas || x.semTurno>melhor.semTurno ||
       x.avisos.length>melhor.avisos.length) continue;
    if(x.avisos.length<melhor.avisos.length || x.deficit<melhor.deficit || x.duplas<melhor.duplas ||
       x.semTurno<melhor.semTurno || x.preferencias>melhor.preferencias) melhor=x;
  }
  return {...melhor,tentativas,antes:inicial.avisos.length};
}
