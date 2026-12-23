import {supabase} from './supabase';

const enc=new TextEncoder();
function b64(b:Uint8Array){let s='';for(const n of b)s+=String.fromCharCode(n);return btoa(s)}
const bytes=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function chave(senha:string,sal:string){
  const base=await crypto.subtle.importKey('raw',enc.encode(senha),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt:bytes(sal),iterations:600000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function proteger(txt:string,senha:string,id:string){
  const sal=b64(crypto.getRandomValues(new Uint8Array(16))),iv=crypto.getRandomValues(new Uint8Array(12));
  const dados=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(id)},await chave(senha,sal),enc.encode(txt));
  return {v:1,sal,iv:b64(iv),dados:b64(new Uint8Array(dados))};
}
export async function abrir(valor:Awaited<ReturnType<typeof proteger>>,senha:string,id:string){
  if(valor.v!==1)throw Error();
  const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(valor.iv),additionalData:enc.encode(id)},await chave(senha,valor.sal),bytes(valor.dados));
  return new TextDecoder().decode(raw);
}
type Dados=Record<string,string>;
export function permitido(k:string,uid:string){
  const raiz='gestao-equipe:shifthub:';
  return ['metas','gerador','intervalos'].some(g=>k===raiz+'v1:'+uid+':'+g)||
    ['lote','editor','proposta','padroes','ferias','ponto'].some(g=>k.startsWith(raiz+g+':'+uid+':'));
}
function ler(uid:string){
  const obj:Dados={};
  for(const k of Object.keys(localStorage)) if(permitido(k,uid)) obj[k]=localStorage.getItem(k)!;
  return obj;
}
function validar(valor:Dados,uid:string){
  if(!valor || typeof valor!=='object'||!Object.keys(valor).length)throw Error();
  for(const [k,v] of Object.entries(valor)){
    if(!permitido(k,uid)||typeof v!=='string'||!JSON.parse(v))throw Error();
  }
}
export function sincronizar(el:HTMLElement,uid:string){
  el.innerHTML='<h3>Sincronização por conta</h3><p>Envie uma versão neste dispositivo e abra a mesma versão no outro. Inclui metas, preferências, intervalos, rascunhos salvos, modelos, planos de férias, lançamentos de horas e backups de lotes desta conta. A grade e o histórico da loja já ficam no servidor.</p>'+
    '<p>A tabela compartilhada guarda o conteúdo criptografado. Use uma senha exclusiva de pelo menos 14 caracteres. Guarde-a para abrir a cópia em outro aparelho. Não há recuperação da senha.</p>'+
    '<form class="ac-flex"><label>Senha de sincronização <input required type="password" autocomplete="new-password" minlength="14" style="width:16rem;max-width:100%"></label><button type="submit">Enviar nova versão</button></form>'+
    '<p><select aria-label="Versões na nuvem"></select> <button type="button">Atualizar lista</button> <button type="button">Revisar e importar</button></p><p role="status"></p><details><summary>Recuperar cópia local anterior</summary><div></div></details>';
  const form=el.querySelector('form')!,senha=form.querySelector('input')!,sel=el.querySelector('select')!,msg=el.querySelector<HTMLElement>('[role=status]')!;
  const botoes=Array.from(el.querySelectorAll('button'));
  const prefixo='shifthub-v1-'+uid+'-',backup='gestao-equipe:shifthub:anterior:'+uid+':';
  const conta=async()=>{if(!uid||!el.isConnected||(await supabase.auth.getSession()).data.session?.user.id!==uid)throw Error()};
  async function executar(fn:()=>Promise<void>){
    botoes.forEach(b=>b.disabled=true);msg.textContent='Conferindo…';
    try{await conta();await fn()}catch{msg.textContent='Operação não concluída. Confira a conexão, a senha e o espaço local.'}
    finally{botoes.forEach(b=>b.disabled=false)}
  }
  async function listar(){
    const {data,error}=await supabase.from('configuracoes').select('chave,atualizado_em').like('chave',prefixo+'%').order('atualizado_em',{ascending:false}).limit(50);
    if(error)throw error;
    sel.replaceChildren(...data.map(x=>new Option(new Date(x.atualizado_em).toLocaleString('pt-BR')+' · '+x.chave.slice(-6),x.chave)));
    msg.textContent=data.length?'Versões recentes desta conta: '+data.length:'Nenhuma versão enviada ainda.';
  }
  function importar(obj:Dados){
    validar(obj,uid);
    const atual=ler(uid);
    const ks=Object.keys(obj).filter(k=>obj[k]!==atual[k] && !((k.startsWith('gestao-equipe:shifthub:lote:')||k.startsWith('gestao-equipe:shifthub:ponto:'))&&k in atual));
    const pontos=Object.keys(obj).filter(k=>k.startsWith('gestao-equipe:shifthub:ponto:') && k in atual && obj[k]!==atual[k]).length;
    if(pontos)alert(pontos+' lançamentos de horas divergem entre os dispositivos. Os registros locais serão preservados. Confira o extrato antes de compensar.');
    if(!ks.length){msg.textContent='Nenhuma outra alteração disponível para importar.';return}
    const conflitos=ks.filter(k=>k in atual).length;
    if(!confirm('Importar '+ks.length+' conjuntos locais, incluindo '+conflitos+' substituições? Uma cópia local será criada antes da importação. A escala real não será editada.')){msg.textContent='Importação cancelada.';return}
    const anteriores=Object.fromEntries(ks.map(k=>[k,atual[k]??null]));
    localStorage.setItem(backup+new Date().toISOString(),JSON.stringify(anteriores));
    try{for(const k of ks)localStorage.setItem(k,obj[k])}
    catch(e){for(const k of ks)localStorage.removeItem(k);for(const k of ks)if(k in atual)localStorage.setItem(k,atual[k]);throw e}
    location.reload();
  }
  const local=el.querySelector('details div')!;
  for(const k of Object.keys(localStorage).filter(k=>k.startsWith(backup)).sort().reverse()){
    const b=document.createElement('button');b.type='button';b.textContent='Restaurar '+new Date(k.slice(backup.length)).toLocaleString('pt-BR');
    b.onclick=()=>executar(async()=>{
      const obj=JSON.parse(localStorage.getItem(k)!) as Record<string,string|null>;
      const ks=Object.keys(obj);
      if(ks.some(x=>!permitido(x,uid)))throw Error();
      if(!confirm('Restaurar os '+ks.length+' conjuntos desta cópia local? A escala real não será editada.')){msg.textContent='Cancelado.';return}
      localStorage.setItem(backup+new Date().toISOString(),JSON.stringify(Object.fromEntries(ks.map(x=>[x,localStorage.getItem(x)]))));
      for(const x of ks)if(obj[x]!==null)localStorage.setItem(x,obj[x]!);else localStorage.removeItem(x);
      location.reload();
    });local.append(b);
  }
  if(!local.childElementCount)local.textContent='Nenhuma importação anterior.';
  form.onsubmit=e=>{e.preventDefault();void executar(async()=>{
    const obj=ler(uid);
    if(!Object.keys(obj).length){msg.textContent='Salve uma preferência ou um rascunho antes de enviar.';return}
    if(!confirm('Enviar uma nova cópia criptografada com '+Object.keys(obj).length+' conjuntos para o Supabase? As versões anteriores serão mantidas.')){msg.textContent='Envio cancelado.';return}
    const id=prefixo+crypto.randomUUID();
    const valor=await proteger(JSON.stringify(obj),senha.value,id);
    await conta();
    const {error}=await supabase.from('configuracoes').insert({chave:id,valor});
    if(error)throw error;
    senha.value='';await listar();msg.textContent='Nova versão enviada. Use a mesma senha no outro dispositivo.';
  })};
  botoes[1].onclick=()=>executar(listar);
  botoes[2].onclick=()=>{
    if(!form.reportValidity()||!sel.value)return;
    void executar(async()=>{
      const id=sel.value;
      const {data,error}=await supabase.from('configuracoes').select('valor').eq('chave',id).single();
      if(error)throw error;
      const obj=JSON.parse(await abrir(data.valor,senha.value,id));
      await conta();senha.value='';importar(obj);
    });
  };
  void executar(listar);
}
