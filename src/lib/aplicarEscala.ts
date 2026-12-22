import {supabase} from './supabase';
import {escapeHtml as esc} from './format';
import {periodo,somar,type Registro} from './analiseEscala';
import type {Entrada,Grade,Modelo,Perfil} from './planejamento';
import {assinatura,intacto,lotes,preparar,type Item,type RegistroAtual} from './loteEscala';

type Backup={id:string;quando:string;itens:Item[]};
const diaBR=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date());
const dataBR=(s:string)=>s.split('-').reverse().join('/');
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const mudou='A escala ou o cadastro mudou. Recarregue a página e gere uma nova prévia.';
function conferir(b:Backup){
  if(!uuid.test(b.id)||!Array.isArray(b.itens)||!b.itens.length||b.itens.some(t=>
    ![t.id,t.funcionario_id,t.modelo_turno_id].every(v=>uuid.test(v))||!/^\d{4}-\d{2}-\d{2}$/.test(t.data)
    || !intacto(t,t))) throw Error('Backup inválido. Nenhum registro removido.');
}
async function validar(iso:string,uid:string,referencia:string){
  const {de,ate}=periodo(iso);
      const blocos:string[]=[];
      for(let d=de;d<=ate;d=somar(d,14)) blocos.push(d);
      const [p,partes,a,sessao,modelos]=await Promise.all([
        
        supabase.from('funcionarios').select('id,nome,cargo,dias_indisponiveis,limite_diario,carga_horaria_semanal',{count:'exact'}).eq('ativo',true).order('nome'),
        Promise.all(blocos.map(inicio=>supabase.from('escala_turnos').select('funcionario_id,data,status,publicado,modelos_turno(*)',{count:'exact'}).gte('data',inicio).lte('data',somar(inicio,13)<ate?somar(inicio,13):ate))),
        supabase.from('folgas').select('funcionario_id,data_inicio,data_fim,tipo,escala_turno_id',{count:'exact'}).is('escala_turno_id',null).lte('data_inicio',ate).gte('data_fim',de),
        supabase.auth.getSession(),supabase.from('modelos_turno').select('*',{count:'exact'}).eq('ativo',true)
      ]);

  if(sessao.data.session?.user.id!==uid || [p,...partes,a,modelos].some(x=>x.error||!x.data||x.count!==x.data.length))
    throw Error('Não foi possível conferir todos os registros. Recarregue a página.');
  if(assinatura(p.data!,partes.flatMap(x=>x.data!),a.data!,modelos.data!)!==referencia) throw Error(mudou);
}
async function consultar(itens:Item[]){
  const ids=itens.map(t=>t.id);
  const [ts,cal,trocas]=await Promise.all([
    supabase.from('escala_turnos').select('id,funcionario_id,data,modelo_turno_id,publicado,status,observacao,exibir_calendario').in('id',ids),
    supabase.from('folgas').select('id').in('escala_turno_id',ids).limit(1),
    supabase.from('trocas_turno').select('id').or('turno_origem_id.in.('+ids.join(',')+'),turno_alvo_id.in.('+ids.join(',')+')').limit(1)
  ]);
  if(ts.error||cal.error||trocas.error) throw Error('Não foi possível verificar os vínculos do lote.');
  if(cal.data.length||trocas.data.length) throw Error('Há registros associados ao calendário ou a trocas. Desfazer bloqueado.');
  const atuais=ts.data as RegistroAtual[];
  if(atuais.some(v=>!itens.some(t=>intacto(t,v)))) throw Error('Há registros editados ou publicados neste lote. Desfazer bloqueado.');
  return itens.filter(t=>atuais.some(v=>v.id===t.id));
}
async function retirar(itens:Item[]){
  const grupo=await consultar(itens);
  if(!grupo.length) return;
  const filtro=grupo.map(t=>'and(id.eq.'+t.id+',funcionario_id.eq.'+t.funcionario_id+',data.eq.'+t.data+',modelo_turno_id.eq.'+t.modelo_turno_id+')').join(',');
  const {data,error}=await supabase.from('escala_turnos').delete().eq('publicado',false).eq('status','scheduled')
    .is('observacao',null).is('exibir_calendario',null).or(filtro).select('id');
  if(error||data?.length!==grupo.length) throw Error('A remoção não foi concluída. Confira o lote antes de tentar novamente.');
}
async function historico(acao:string,descricao:string){
  try{
    const {error}=await supabase.from('historico_escala').insert({acao,descricao});
    if(error) alert('Operação concluída, mas houve uma falha ao gravar o histórico.');
  }catch{alert('Operação concluída sem confirmação do histórico.')}
}
let ocupado=false;
export function instalar(el:HTMLElement,iso:string,uid:string,ps:Perfil[],ts:Entrada[],regs:Registro[],ms:Modelo[],original:Grade){
  const prefixo='gestao-equipe:shifthub:lote:'+uid+':'+iso.slice(0,7)+':';
  const referencia=assinatura(ps,ts,regs,ms);
  const histor=document.createElement('div');
  const info=document.createElement('p');
  info.setAttribute('role','status');
  el.prepend(histor);
  const executar=async(botao:HTMLButtonElement,acao:()=>Promise<void>)=>{
    if(ocupado||!el.isConnected) return;
    ocupado=true;botao.disabled=true;botao.after(info);
    info.textContent='Conferindo os dados…';
    try{
      if(!uid||(await supabase.auth.getSession()).data.session?.user.id!==uid) throw Error('A sessão mudou. Recarregue a página.');
      await acao();
    }catch(e){
      info.textContent=(e instanceof Error?e.message:'Falha na operação.')+' Confira a grade e o histórico de lotes.';
      listar();
      if(!info.isConnected) el.prepend(info);
    }finally{ocupado=false;botao.disabled=false}
  };
  function listar(){
    histor.replaceChildren();
    try{
      const chaves=Object.keys(localStorage).filter(k=>k.startsWith(prefixo));
      if(!chaves.length) return;
      const painel=document.createElement('details');
      painel.innerHTML='<summary>Backups locais deste mês ('+chaves.length+')</summary><p>Desfazer remove somente as inclusões do lote que continuam intactas e sem publicação. Registros alterados ou vinculados bloqueiam a operação. Em caso de interrupção, confira a grade antes de retomar.</p>';
      histor.append(painel);
      for(const chave of chaves.sort().reverse()){
        const b:Backup=JSON.parse(localStorage.getItem(chave)!);
        conferir(b);
        const btn=document.createElement('button');
        btn.type='button';
        btn.textContent='Revisar e desfazer · '+new Date(b.quando).toLocaleString('pt-BR')+' · '+b.itens.length+' itens';
        painel.append(btn);
        btn.onclick=()=>executar(btn,async()=>{
          const ativos:Item[]=[];
          for(const parte of lotes(b.itens)) ativos.push(...await consultar(parte));
          info.textContent='';
          if(!ativos.length){
            if(confirm('Nenhum item deste lote está na grade. Remover a referência local deste backup?')){localStorage.removeItem(chave);listar()}
            return;
          }
          if(!el.isConnected||!confirm('Desfazer '+ativos.length+' inclusões não publicadas de '+dataBR(ativos[0].data)+' a '+dataBR(ativos[ativos.length-1].data)+'? Apenas os registros do lote de '+new Date(b.quando).toLocaleString('pt-BR')+' serão removidos.')) return;
          for(const parte of lotes(ativos)) await retirar(parte);
          localStorage.removeItem(chave);
          await historico('exclusao','Desfeito lote '+b.id+' · '+ativos.length+' inclusões.');
          alert('Lote desfeito.');
          document.dispatchEvent(new Event('shifthub:atualizar'));
        });
      }
    }catch{histor.textContent='Confira a disponibilidade dos backups locais neste navegador.'}
  }
  listar();
  return (out:HTMLElement,g:Grade,avisos:number)=>{
    const folgas=ms.filter(m=>m.eh_folga);
    const bloco=document.createElement('section');
    out.append(bloco);
    const render=(folga:Modelo|undefined)=>{
      const {lista,anteriores,semModelo}=preparar(iso,diaBR(),ps,original,g,folga,()=>crypto.randomUUID());
      bloco.innerHTML='<h3>Aplicar rascunho</h3><p>Somente espaços vazios de hoje em diante. '+anteriores+' sugestões passadas ignoradas. '+semModelo+' sem modelo aplicável. As inclusões ficarão na grade interna até a publicação da semana.</p>';
      if(folgas.length>1){
        const sel=document.createElement('select');
        sel.setAttribute('aria-label','Modelo de folga');
        sel.add(new Option('Escolha o modelo de folga',''));
        folgas.forEach(m=>sel.add(new Option(m.nome,m.id)));
        sel.value=folga?.id??'';
        sel.onchange=()=>render(folgas.find(m=>m.id===sel.value));
        bloco.append(sel);
      }
      if(!lista.length){bloco.insertAdjacentHTML('beforeend','<p>Nenhuma inclusão disponível para este mês.</p>');return}
      const detalhes=document.createElement('details');
      detalhes.innerHTML='<summary>Revisar '+lista.length+' inclusões</summary><p>Revise os '+avisos+' avisos da simulação. Selecionar somente parte das sugestões pode mudar a cobertura. O backup local identifica as células antes vazias e as inclusões deste lote. Use o mesmo navegador para desfazer.</p>'+
        '<label><input type="checkbox" style="width:auto"> Selecionar todas</label><div class="pl-grid ac-scroll"><table><thead><tr><th>Incluir</th><th>Data</th><th>Pessoa</th><th>De</th><th>Para</th></tr></thead><tbody>'+
        lista.map(x=>'<tr><td><input style="width:auto" type="checkbox" aria-label="'+esc(x.nome+' '+dataBR(x.item.data))+'"></td><td>'+dataBR(x.item.data)+'</td><td>'+esc(x.nome)+'</td><td>Vazio</td><td>'+esc(x.turno)+'</td></tr>').join('')+
        '</tbody></table></div><p><button type="button" disabled>Aplicar rascunho</button></p>';
      bloco.append(detalhes);
      const [todos,...checks]=Array.from(detalhes.querySelectorAll('input'));
      const btn=detalhes.querySelector('button')!;
      const selecionados=()=>lista.filter((_,i)=>checks[i].checked);
      detalhes.onchange=e=>{
        if(e.target===todos) checks.forEach(c=>c.checked=todos.checked);
        const n=selecionados().length;
        todos.indeterminate=n>0&&n<lista.length; todos.checked=n===lista.length;
        btn.disabled=!n||ocupado;btn.textContent='Aplicar rascunho · '+n+' inclusões';
      };
      btn.onclick=()=>executar(btn,async()=>{
        const escolhas=selecionados();
        const itens=escolhas.map(x=>x.item),n=escolhas.filter(x=>x.folga).length;
        if(!itens.length) return;
        const b:Backup={id:crypto.randomUUID(),quando:new Date().toISOString(),itens};
        const chave=prefixo+b.quando+':'+b.id;
        if(!confirm('Aplicar '+(itens.length-n)+' turnos e '+n+' folgas de '+dataBR(itens[0].data)+' a '+dataBR(itens[itens.length-1].data)+'? A proposta completa tem '+avisos+' avisos. Não haverá publicação.')){info.textContent='Cancelado.';return}
        await validar(iso,uid,referencia);
        if(!btn.isConnected||itens.some(t=>t.data<diaBR())||JSON.stringify( escolhas)!==JSON.stringify(selecionados())) throw Error(mudou);
        try{
          localStorage.setItem(chave,JSON.stringify(b));
          if(localStorage.getItem(chave)!==JSON.stringify(b)) throw Error();
        }catch{throw Error('Backup indisponível. A aplicação foi cancelada.')}
        const {error,data}=await supabase.from('escala_turnos').insert(itens).select('id');
        if(error||data?.length!==itens.length) throw Error('Não foi possível confirmar o lote. Backup mantido. Recarregue antes de tentar de novo.');
        await historico('alocacao','Rascunho '+b.id+' · '+itens.length+' inclusões sem publicação.');
        alert('Rascunho aplicado à grade interna. Publicação e exportação continuam separadas.');
        document.dispatchEvent(new Event('shifthub:atualizar'));
      });
    };
    render(folgas.length===1?folgas[0]:undefined);
  };
}
