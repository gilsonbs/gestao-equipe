import {padrao,type Regras} from './analiseEscala';
import type {Config,Pausa} from './planejamento';

export const deducoes=new Map<string,number>();
export const pausas=new Map<string,Pausa>();
export const config=new Map<string,Config>();
type Grupo='metas'|'intervalos'|'gerador';
let chave='';
let disponivel=false;
const inteiro=(v:unknown,max:number,min=0):v is number=>typeof v==='number' && Number.isInteger(v) && v>=min && v<=max;
function ler(grupo:Grupo){
  const raw=localStorage.getItem(chave+grupo);
  return raw?JSON.parse(raw):null;
}
function aviso(s:string){
  const el=document.getElementById('ac-persistencia');
  if(el) el.textContent=s;
}
export function carregarPreferencias(id:string){
  const prefixo='gestao-equipe:shifthub:v1:'+id+':';
  if(chave===prefixo) return;
  chave=prefixo;
  pausas.clear();deducoes.clear();config.clear();
  const r=padrao();
  disponivel=false;
  if(!id){aviso('Sem sessão. Preferências temporárias.');return r}
  try{
    const m=ler('metas');
    if(m && inteiro(m.semana,7) && inteiro(m.domingos,5) && inteiro(m.sequencia,7,1)){
      r.semana=m.semana;r.domingos=m.domingos;r.sequencia=m.sequencia;
      for(const [k,v] of Object.entries(m.min??{})) if(inteiro(v,99)) r.min[k]=v;
      for(const [k,v] of Object.entries(m.faixa??{})) if(inteiro(v,2)) r.faixa[k]=v;
    }
    const ger=ler('gerador');
    for(const [k,v] of Object.entries(ger?.deducoes??{})) if(inteiro(v,1439)) deducoes.set(k,v);
    for(const [k,v] of Object.entries<Config>(ger?.config??{})){
      if(v && inteiro(v.fixa,6,-1) && (v.domingos===undefined||inteiro(v.domingos,5)) && typeof v.preferido==='string') config.set(k,v);
    }
    for(const [k,v] of Object.entries<Pausa>(ler('intervalos')??{})){
      if(v && inteiro(v.inicio,2880) && inteiro(v.fim,2880) && v.inicio<v.fim) pausas.set(k,v);
    }
    disponivel=true;
    aviso('Preferências por conta neste navegador. A escala real permanece intacta.');
  }catch{aviso('Falha ao ler as preferências. As mudanças serão temporárias.')}
  return r;
}
export function salvarPreferencias(grupo:Grupo,metas?:Regras){
  if(!disponivel) return;
  const valor=grupo==='metas'?metas:grupo==='intervalos'?Object.fromEntries(pausas):
    {deducoes:Object.fromEntries(deducoes),config:Object.fromEntries(config)};
  try{
    localStorage.setItem(chave+grupo,JSON.stringify(valor));
    aviso('Preferências salvas nesta conta e neste navegador. A escala real permanece intacta.');
  }catch{aviso('Não foi possível salvar neste navegador. As mudanças valem apenas nesta página.')}
}
