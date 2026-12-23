import {periodo,somar,faixa,faixas,cargos,type Regras} from './analiseEscala';
import {cargo,diaSemana,type Perfil,type Grade} from './planejamento';
import {normalizarCargo} from './funcoes';

export const dias=['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
export const dataBR=(d:string)=>d.split('-').reverse().join('/');
export const semanaDe=(d:string)=>Array.from({length:7},(_,i)=>somar(periodo(d).semana,i));
export const dinheiro=(n:number)=>n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
export type Venda={data_venda:string|null;valor_total:number|string;num_atendimentos:number|null};
export type Historico={dia:string;valor:number;atendimentos:number|null;pessoas:number|null};
export type Alocacao={data:string;funcionario_id:string;status:string;modelos_turno:{eh_folga:boolean}|null};
export type Ausencia={funcionario_id:string;data_inicio:string;data_fim:string};
export function agrupar(vendas:Venda[],turnos:Alocacao[],ausencias:Ausencia[]){
  const porDia=new Map<string,Historico>();
  for(const v of vendas){
    if(!v.data_venda || !Number.isFinite(Number(v.valor_total)))continue;
    const dia=v.data_venda;
    const h=porDia.get(dia)??{dia,valor:0,atendimentos:0,pessoas:null};
    h.valor+=Number(v.valor_total);
    h.atendimentos=h.atendimentos===null || v.num_atendimentos===null || v.num_atendimentos<0 ? null:h.atendimentos+v.num_atendimentos;
    porDia.set(dia,h);
  }
  const ativos=new Map<string,Set<string>>();
  for(const t of turnos){
    if(!porDia.has(t.data)||!t.modelos_turno||t.modelos_turno.eh_folga||t.status==='absent')continue;
    if(ausencias.some(a=>a.funcionario_id===t.funcionario_id&&a.data_inicio<=t.data&&a.data_fim>=t.data))continue;
    if(!ativos.has(t.data))ativos.set(t.data,new Set());
    ativos.get(t.data)!.add(t.funcionario_id);
  }
  for(const h of porDia.values())h.pessoas=ativos.get(h.dia)?.size??null;
  return [...porDia.values()].sort((a,b)=>a.dia.localeCompare(b.dia));
}
export function referencia(h:Historico[]){
  const pares=h.filter(v=>v.pessoas && v.atendimentos!==null && v.atendimentos>0);
  return pares.length>=7?pares.reduce((s,v)=>s+v.atendimentos!,0)/pares.reduce((s,v)=>s+v.pessoas!,0):null;
}
export function estimar(d:string,h:Historico[],ps:Perfil[],g:Grade,meta:number|null){
  const amostra=h.filter(v=>v.dia<d&&diaSemana(v.dia)===diaSemana(d));
  const completos=amostra.filter(v=>v.atendimentos!==null);
  const media=completos.length?completos.reduce((s,v)=>s+v.atendimentos!,0)/completos.length:null;
  const valor=amostra.length?amostra.reduce((s,v)=>s+v.valor,0)/amostra.length:null;
  const escalados=ps.filter(p=>g.get(p.id+d)?.modelo).length;
  const lacunas=ps.filter(p=>!g.has(p.id+d)||g.get(p.id+d)?.tipo==='pendente').length;
  const alvo=meta && meta>0 && media!==null && media>0 && completos.length>=3?Math.ceil(media/meta):null;
  return {dia:d,valor,media,amostras:amostra.length,n:completos.length,alvo,escalados,lacunas,reforco:alvo===null?null:Math.max(0,alvo-escalados)};
}
export type Previsao=ReturnType<typeof estimar>;
export function resumoDemanda(x:Previsao){
  const obs=x.lacunas?' Há '+x.lacunas+' células pendentes. Confira a grade antes de remanejar.':'';
  if(x.media===null)return 'Sem atendimentos datados para este dia da semana.'+obs;
  const base='Média de '+x.media.toFixed(1).replace('.',',')+' atendimentos em '+x.n+' dias comparáveis. '+x.escalados+' em serviço. ';
  if(x.alvo===null)return base+'Sem estimativa de reforço. Verifique a amostra e a referência.'+obs;
  return base+'Estimativa de '+x.alvo+' pessoas. '+(x.reforco?'Avalie reforço de '+x.reforco+'.':'Sem reforço adicional pelo volume diário.')+obs;
}
export function lerHoras(texto:string){
  const mapa=new Map<number,number>();
  for(const [i,l] of texto.split(/\r?\n/).entries()){
    if(!l.trim())continue;
    if(!mapa.size && /^hora(?:rio)?[;,\s]+atendimentos$/i.test(l.trim()))continue;
    const partes=l.trim().match(/^(\d{1,2})(?::00|h)?(?:\s*[;,]\s*|\s+)(\d+)$/i);
    if(!partes||Number(partes[1])>23||!Number.isSafeInteger(Number(partes[2])))throw Error('Confira a linha '+(i+1)+'. Use hora cheia e quantidade inteira.');
    const hora=Number(partes[1]);
    if(mapa.has(hora))throw Error('Hora repetida na linha '+(i+1)+'. Use um único total por hora.');
    mapa.set(hora,Number(partes[2]));
  }
  if(!mapa.size)throw Error('Cole pelo menos uma linha com hora e atendimentos.');
  return [...mapa].sort(([a],[b])=>a-b);
}
export function faltas(d:string,ps:Perfil[],g:Grade,r:Regras,excluir=new Set<string>()){
  const lista:string[]=[];
  for(const [k,min] of Object.entries(r.min)){
    if(!min)continue;
    const c=k.slice(0,-1),i=Number(k.slice(-1));
    const n=ps.filter(p=>{
      const m=g.get(p.id+d)?.modelo;
      return !excluir.has(p.id)&&cargo(p)===c&&m&&faixa(m,r)===i;
    }).length;
    if(n<min)lista.push((cargos.get(c)??c)+' · '+faixas[i]+' · '+n+'/'+min);
  }
  return lista;
}
export function resolverDia(pergunta:string,d:string,hoje:string){
  const q=normalizarCargo(pergunta);
  if(/\bamanha\b/.test(q))return somar(hoje,/depois de amanha/.test(q)?2:1);
  if(/\bhoje\b/.test(q))return hoje;
  if(/\bontem\b/.test(q))return somar(hoje,-1);
  const data=pergunta.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/);
  if(data){
    const iso=(data[3]??d.slice(0,4))+'-'+data[2].padStart(2,'0')+'-'+data[1].padStart(2,'0');
    if(!Number.isFinite(Date.parse(iso+'T12:00:00'))||somar(iso,0)!==iso)return '';
    return iso;
  }
  const i=dias.findIndex(x=>q.split(' ').includes(normalizarCargo(x)));
  return i<0?d:semanaDe(d)[i];
}
