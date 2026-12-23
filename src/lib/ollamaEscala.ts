const endpoint='http://127.0.0.1:11434/api/';
const opcoes=['equipe','folgas','ferias','lacunas','cobertura','conflitos','almoco','qualidade','domingos','demanda','resumo','comparar','substituir','outra'];
const turnos=['todos','manha','intermediario','noite'];
const setores=['todos','perfumaria','caixa','loja','balconista','farmaceutica','gerente','entregador'];
const campo=(lista:string[])=>({type:'string',enum:lista});
const esquema={type:'object',additionalProperties:false,required:['tema','turno','setor'],properties:{tema:campo(opcoes),turno:campo(turnos),setor:campo(setores)}};
async function chamar(rota:'tags'|'chat',body?:object){
  const c=new AbortController();
  const timer=setTimeout(()=>c.abort(),body?45000:5000);
  try{
    const resp=await fetch(endpoint+rota,{method:body?'POST':'GET',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',
      ...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),signal:c.signal});
    if(!resp.ok)throw Error('Serviço indisponível');
    return await resp.json();
  }finally{clearTimeout(timer)}
}
export function locais(payload:unknown):string[]{
  const ms=(payload as {models?:unknown[]})?.models;
  if(!Array.isArray(ms))return [];
  return ms.flatMap(x=>{
    const m=x as {name?:string;remote_model?:string;remote_host?:string;size?:number};
    return m && typeof m.name==='string' && m.name.length>0 && !/cloud/i.test(m.name) && !m.remote_host && !m.remote_model && Number(m.size)>0?[m.name]:[];
  });
}
export async function modelosLocais(){return locais(await chamar('tags'))}
export function lerIntencao(s:string){
  const x=JSON.parse(s);
  if(!x||!opcoes.includes(x.tema)||!setores.includes(x.setor)||!turnos.includes(x.turno))throw Error('Resposta inválida');
  return {tema:String(x.tema),setor:String(x.setor),turno:String(x.turno)};
}
export async function interpretar(model:string,pergunta:string){
  if(!(await modelosLocais()).includes(model))throw Error('Modelo indisponível');
  const resultado=await chamar('chat',{model,stream:false,format:esquema,options:{temperature:0,num_predict:140},messages:[
    {role:'system',content:'Classifique a pergunta sobre uma escala de farmácia. Responda em JSON com tema, turno e setor. Use todos quando não especificado. Demanda inclui vendas e reforço. Cobertura indica carência de pessoal. Substituir indica quem cobre uma pessoa. Use outra se a intenção for editar, não souber ou sair do tema.'},
    {role:'user',content:pergunta}
  ]});
  return lerIntencao(resultado.message.content);
}
