import { instalar } from './aplicarEscala';
import { escapeHtml as esc } from './format';
import { cargos, faixa, periodo, somar, type Registro, type Regras } from './analiseEscala';
import { corDaFuncao } from './funcoes';
import { supabase } from './supabase';
import { cargo, diaSemana, doMes, gerar, hora, janela, minuto, montar, porHora, type Entrada, type Grade, type Pausa, type Perfil } from './planejamento';
import { config, deducoes, pausas, salvarPreferencias } from './preferenciasEscala';
const dias=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const data=(s:string)=>s.slice(5).split('-').reverse().join('/');
const mes=(iso:string)=>iso.slice(0,7).split('-').reverse().join('/');
const titulo=(s:string)=>'<th scope="col">'+esc(s)+'</th>';
const tabela=(cab:string[],corpo:string)=>'<div class="ac-scroll pl-grid" tabindex="0"><table><thead><tr>'+cab.map(titulo).join('')+'</tr></thead><tbody>'+corpo+'</tbody></table></div>';
const opcao=(v:string,n:string,sel=false)=>'<option value="'+esc(v)+'"'+(sel?' selected':'')+'>'+esc(n)+'</option>';
function rotulo(g:Grade,k:string){
  const v=g.get(k);
  if(!v) return '—';
  const m=v.modelo;
  if(m) return m.hora_inicio.slice(0,5)+'–'+m.hora_fim.slice(0,5)+(janela(m).b>=1440?' +1':'');
  return ({folga:'Folga',ferias:'Férias',ausente:'Ausente',pendente:'Conferir',trabalho:'Turno'})[v.tipo];
}
function mensal(iso:string,ps:Perfil[],g:Grade,r:Regras){
  const ds=doMes(iso);
  return '<p>Manhã · Intermediário · Noite · Folga · Férias. Passe sobre o horário para ver o turno. +1 indica término no dia seguinte.</p>'+
    tabela(['Equipe',...ds.map(d=>dias[diaSemana(d)]+' '+d.slice(-2))],ps.map(p=>'<tr><th scope="row">'+esc(p.nome)+'</th>'+ds.map(d=>{
      const k=p.id+d,v=g.get(k),m=v?.modelo;
      const tipo=m?['manha','inter','noite'][faixa(m,r)]:v?.tipo??'vazio';
      const label=m?['M','I','N'][faixa(m,r)]+' ':'';
      return '<td class="pl-'+tipo+(d===iso?' pl-hoje':'')+'" title="'+esc(data(d)+' · '+(m?.nome??rotulo(g,k)))+'">'+(v?.novo?'✦ ':'')+label+esc(rotulo(g,k))+'</td>';
    }).join('')+'</tr>').join(''));
}
function horario(el:HTMLElement,iso:string,ps:Perfil[],g:Grade){
  const fun=new Map(cargos);
  for(const p of ps) if(!fun.has(cargo(p))) fun.set(cargo(p),corDaFuncao(p.cargo).rotulo);
  const validas=new Map([...pausas].filter(([k,v])=>{
    const m=g.get(k)?.modelo;
    return m && v.inicio>=janela(m).a && v.fim<=janela(m).b && v.fim-v.inicio<janela(m).b-janela(m).a;
  }));
  const {linhas,intervalos}=porHora(iso,ps,g,validas);
  const faltam=linhas.filter(l=>!l.pausa).length;
  el.innerHTML='<p>Previsão por horário · '+faltam+' turno(s) sem intervalo informado. O cálculo desconta apenas pausas informadas por data neste navegador. Sem registros de ponto.</p>'+
    '<details><summary>Informar almoço ou intervalo</summary><form>'+tabela(['Pessoa','Turno','Saída','Retorno'],linhas.map((l,i)=>
      '<tr><th>'+esc(l.p.nome)+'</th><td>'+data(l.k.slice(-10))+' · '+esc(rotulo(g,l.k))+'</td>'+['Saída','Retorno'].map((nome,j)=>{
        const v=validas.get(l.k);
        return '<td><input type="time" aria-label="'+esc(nome+' de '+l.p.nome)+'" name="p'+i+j+'" value="'+(v?hora(j?v.fim:v.inicio):'')+'"></td>';
      }).join('')+'</tr>').join(''))+'<p role="alert"></p><button type="submit">Salvar intervalos e recalcular</button></form></details>'+
    tabela(['Horário',...fun.values(),'Total'],intervalos.map(t=>'<tr><th>'+hora(t.a)+'–'+(t.b===1440?'24:00':hora(t.b))+'</th>'+[...fun.keys()].map(c=>{
      const lista=t.ativos.filter(p=>cargo(p)===c);
      return '<td title="'+esc(lista.map(p=>p.nome).join(', '))+'" class="'+(lista.length?'ac-ok':'')+'">'+lista.length+'</td>';
    }).join('')+'<td>'+t.ativos.length+'</td></tr>').join(''));
  const form=el.querySelector('form')!;
  form.onsubmit=ev=>{
    ev.preventDefault();
    const f=new FormData(form), updates=new Map<string,Pausa|undefined>();
    for(const [i,l] of linhas.entries()){
      const x=String(f.get('p'+i+'0')),y=String(f.get('p'+i+'1'));
      if(!x&&!y){updates.set(l.k,undefined);continue}
      const offset=l.k.endsWith(iso)?0:1440;
      const a=l.a+offset,b=l.b+offset;
      let inicio=minuto(x),fim=minuto(y);
      if(inicio<a) inicio+=1440;
      if(fim<=inicio) fim+=1440;
      if(!x||!y||inicio<a||fim>b||inicio>=fim||fim-inicio>=b-a){
        form.querySelector('p')!.textContent='Confira a saída e o retorno de '+l.p.nome+' dentro do turno.';return;
      }
      updates.set(l.k,{inicio,fim});
    }
    updates.forEach((v,k)=>v?pausas.set(k,v):pausas.delete(k));
    salvarPreferencias('intervalos');
    horario(el,iso,ps,g);
  };
}
function cartao(el:HTMLElement,iso:string,ps:Perfil[],g:Grade){
  const semana=periodo(iso).semana;
  el.innerHTML='<p>Cartão semanal individual · apenas escala publicada e folgas ou férias manuais. Confira o destinatário antes de enviar.</p><div class="ac-flex"><select aria-label="Pessoa do cartão"><option value="">Escolha uma pessoa</option>'+ps.map((p,i)=>opcao(String(i),p.nome)).join('')+'</select></div><div class="pl-cartao"></div>';
  const select=el.querySelector('select')!,box=el.querySelector<HTMLElement>('.pl-cartao')!;
  select.onchange=()=>{
    box.replaceChildren();
    if(!select.value) return;
    const p=ps[Number(select.value)];
    const canvas=document.createElement('canvas');
    canvas.width=1080;canvas.height=1350;
    const ctx=canvas.getContext('2d')!;
    const escrever=(txt:string,x:number,y:number,tam:number,cor:string,max=920)=>{
      ctx.fillStyle=cor;ctx.font='bold '+tam+'px Arial';ctx.fillText(txt,x,y,max);
    };
    ctx.fillStyle='#f0f6fa';ctx.fillRect(0,0,1080,1350);
    ctx.fillStyle='#123248';ctx.fillRect(0,0,1080,324);
    escrever('SHIFTHUB   /   ESCALA SEMANAL',64,83,32,'#75e4cd');
    escrever(p.nome,64,176,64,'#ffffff');
    escrever(data(semana)+' a '+data(somar(semana,6))+'/'+somar(semana,6).slice(0,4),64,258,40,'#cfe5f2');
    for(let i=0;i<7;i++){
      const d=somar(semana,i),k=p.id+d,y=362+i*125;
      const label=rotulo(g,k);
      ctx.fillStyle=label==='Folga'?'#d1fae5':'white';ctx.fillRect(48,y,984,107);
      escrever(dias[i]+'   '+data(d),80,y+68,40,'#335369');
      escrever(label==='—'||label==='Ausente'||label==='Conferir'?'Consultar gestão':label,494,y+68,43,'#0c655b',498);
    }
    escrever('Confirme eventuais mudanças com a gestão.',64,1300,32,'#426178');
    canvas.setAttribute('aria-label','Escala semanal de '+p.nome);
    box.append(canvas);
    const link=document.createElement('a');
    link.download='Escala-'+p.nome.replace(/[^a-z0-9]+/gi,'-')+'-'+semana+'.png';
    link.href=canvas.toDataURL();link.textContent='Baixar PNG para WhatsApp';box.append(link);
    const btn=document.createElement('button');btn.type='button';btn.textContent='Compartilhar imagem';
    canvas.toBlob(blob=>{
      if(!blob||!canvas.isConnected) return;
      const files=[new File([blob],link.download,{type:'image/png'})];
      if(!navigator.canShare?.({files})) return;
      btn.onclick=async()=>{try{await navigator.share({files})}catch{btn.textContent='Tentar compartilhar novamente'}};
      box.append(btn);
    });
  };
}
export async function planejamento(el:HTMLElement,aba:number,iso:string,ps:Perfil[],ts:Entrada[],regs:Registro[],r:Regras,uid:string){
  const g=montar(iso,ts,regs,aba===7);
  const ordem=[...cargos.keys()];
  const equipe=[...ps].sort((a,b)=>(ordem.indexOf(cargo(a))+1||99)-(ordem.indexOf(cargo(b))+1||99));
  if(aba===4) return horario(el,iso,equipe,g);
  if(aba===5){el.innerHTML=mensal(iso,equipe,g,r);return}
  if(aba===7) return cartao(el,iso,equipe,g);
  el.textContent='Carregando modelos de turno…';
  const {data:modelos,error}=await supabase.from('modelos_turno').select('*').eq('ativo',true).order('hora_inicio');
  const ms=modelos?.filter(m=>!m.eh_folga);
  if(!el.isConnected) return;
  if(error||!modelos||!ms?.length){el.textContent='Modelos de trabalho indisponíveis.';return}
  el.innerHTML='<p>Rascunho de '+mes(iso)+' · preenche somente lacunas, inclusive em datas passadas. Mantém os registros existentes. Usa as metas da análise, os limites cadastrados e as pausas abaixo. Indisponibilidades viram folgas na proposta. Ao gerar, as preferências e pausas dos modelos ficam salvas neste navegador.</p>'+
    '<form><details><summary>Intervalos por turno · minutos a descontar</summary><p>Informe somente pausas que não contam na carga. O desconto vale para a carga diária e semanal deste rascunho, inclusive turnos existentes do mesmo modelo. Não altera os horários nem a cobertura por horário. Padrão de zero minutos.</p>'+
    tabela(['Modelo','Horário','Pausa (min)'],ms.map(m=>'<tr><th>'+esc(m.nome)+'</th><td>'+esc(m.hora_inicio.slice(0,5)+'–'+m.hora_fim.slice(0,5))+'</td><td><input aria-label="Intervalo de '+esc(m.nome)+'" type="number" required min="0" max="'+(janela(m).b-janela(m).a-1)+'" name="pausa-'+esc(m.id)+'" value="'+((deducoes.get(m.id)??0)<janela(m).b-janela(m).a?deducoes.get(m.id)??0:0)+'"></td></tr>').join(''))+'</details>'+tabela(['Pessoa','Turno preferido','Folga fixa','Domingos'],equipe.map((p,i)=>{
      const c=config.get(p.id);
      return '<tr><th>'+esc(p.nome)+'</th><td><select aria-label="Turno '+esc(p.nome)+'" name="t'+i+'">'+opcao('','Automático')+ms.map(m=>opcao(m.id,m.nome+' '+m.hora_inicio.slice(0,5),c?.preferido===m.id)).join('')+'</select></td><td><select aria-label="Folga '+esc(p.nome)+'" name="f'+i+'">'+opcao('-1','Sem preferência')+dias.map((d,j)=>opcao(String(j),d,c?.fixa===j)).join('')+'</select></td><td><input type="number" required min="0" max="5" aria-label="Domingos '+esc(p.nome)+'" name="d'+i+'" value="'+(c?.domingos??r.domingos)+'"></td></tr>';
    }).join(''))+'<p><button type="submit">Gerar rascunho do mês</button> <button type="submit" value="salvar">Salvar só preferências</button></p></form><div role="status"></div>';
  const mostrarLote=instalar(el,iso,uid,equipe,ts,regs,modelos,g);
  const form=el.querySelector('form')!,out=el.querySelector<HTMLElement>('[role=status]')!;
  form.oninput=()=>out.replaceChildren();
  form.onsubmit=ev=>{
    ev.preventDefault();
    const f=new FormData(form);
    equipe.forEach((p,i)=>config.set(p.id,{preferido:String(f.get('t'+i)),fixa:Number(f.get('f'+i)),domingos:Number(f.get('d'+i))===r.domingos?undefined:Number(f.get('d'+i))}));
    for(const m of ms) deducoes.set(m.id,Number(f.get('pausa-'+m.id)));
    salvarPreferencias('gerador');
    if((ev.submitter as HTMLButtonElement|null)?.value==='salvar'){out.textContent='Preferências aplicadas à análise. Nenhum rascunho gerado.';return}
    const result=gerar(iso,equipe,g,ms,r,config,deducoes);
    const novas=[...result.g.values()].filter(c=>c.novo).length;
    out.innerHTML='<p>✦ '+novas+' sugestões · '+result.avisos.length+' avisos. Escala real intacta. '+result.tentativas+' proposta(s) avaliadas. Primeira proposta com '+result.antes+' avisos. Lacunas restantes: '+result.semTurno+'. Revise horários, semanas parciais e restrições em texto livre. A proposta é aproximada e não garante todas as metas.</p>'+
      (result.avisos.length?'<details><summary>Ver pendências</summary><ul>'+result.avisos.map(a=>'<li>'+esc(a)+'</li>').join('')+'</ul></details>':'')+mensal(iso,equipe,result.g,r);
    const salvar=document.createElement('button');
    salvar.type='button';salvar.textContent='Salvar proposta para o editor e sincronização';
    salvar.onclick=()=>{
      const chave='gestao-equipe:shifthub:proposta:'+uid+':'+iso.slice(0,7);
      try{
        if(!uid)throw Error();
        if(localStorage.getItem(chave)&&!confirm('Substituir a proposta local deste mês?'))return;
        const folga=modelos.find(m=>m.eh_folga);
        const dados=[...result.g].filter(([,v])=>v.novo).map(([k,v])=>[k,v.modelo?.id??folga?.id]).filter(x=>x[1]);
        localStorage.setItem(chave,JSON.stringify(dados));
        salvar.textContent='Proposta salva neste navegador';
      }catch{salvar.textContent='Falha ao salvar a proposta'}
    };
    out.append(salvar);
    mostrarLote(out,result.g,result.avisos.length);
    out.scrollIntoView({block:'nearest'});
  };
}
