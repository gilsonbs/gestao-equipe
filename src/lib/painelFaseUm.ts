import {escapeHtml as esc} from './format';
import {periodo,somar,type Regras,type Registro} from './analiseEscala';
import {montar,hora,minuto,janela,type Entrada,type Perfil,type Modelo,type Grade} from './planejamento';
import {pausas,deducoes,salvarPreferencias} from './preferenciasEscala';
import {almocos,qualidade,historico,preencher,type Plano} from './faseUm';
import {sincronizar} from './sincronizarEscala';
import {instalar} from './aplicarEscala';
import {supabase} from './supabase';
const copias=new Map<string,string[][]>();
const curto=(d:string)=>d.slice(5).split('-').reverse().join('/');
const tabela=(cab:string[],linhas:string[])=>'<div class="pl-grid ac-scroll"><table><thead><tr>'+cab.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+linhas.join('')+'</tbody></table></div>';
const avisos=(xs:string[])=>'<ul>'+xs.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>';
function nota(el:HTMLElement,d:string,ps:Perfil[],g:Grade,r:Regras){
  const q=qualidade(d,ps,g,r,pausas);
  el.innerHTML='<h3>Qualidade da semana · '+(q.nota===null?'Sem turnos':q.nota+' / 100')+'</h3>'+
    '<p>'+q.lacunas+' lacunas. '+(q.lacunas?'Resultado parcial. ':'')+'Média dos indicadores com dados, todos com o mesmo peso. Abra cada indicador para conferir as pendências.</p>'+
    q.medidas.map(m=>'<details><summary>'+esc(m.nome)+' · '+(m.total?Math.round(m.ok*100/m.total)+'% ('+m.ok+'/'+m.total+')':'Sem dados')+'</summary>'+avisos(m.avisos)+'</details>').join('')+
    '<p>Verifica mínimos por faixa, folgas de domingo a sábado, sequência e descanso entre dias, pausas cadastradas em turnos de 6 h ou mais e diferenças acima de dois turnos por faixa entre colegas da mesma função. A nota é um indicador de planejamento.</p>';
}
function almoco(el:HTMLElement,d:string,ps:Perfil[],g:Grade,r:Regras){
  const equipe=ps.filter(p=>g.get(p.id+d)?.modelo);
  if(!equipe.length){el.textContent='Não há turnos de trabalho neste dia.';return}
  el.innerHTML='<form><h3>Gerar intervalos · '+curto(d)+'</h3><p>Horários dos turnos iniciados neste dia. O gerador mantém as pausas existentes e respeita os mínimos por função da faixa de cada pessoa. Duração zero pula a pessoa.</p>'+
    '<div class="ac-flex"><label>De <input type="time" required name="a" value="11:00"></label><label>Até <input type="time" required name="b" value="17:00"></label><label>Máximo simultâneo <input type="number" min="1" max="99" name="max" required value="1"></label></div>'+
    '<p><label><input type="checkbox" name="separar" style="width:auto"> Evitar almoços simultâneos na mesma função</label></p><p>Evitar horário de pico (opcional)</p><div class="ac-flex"><label>De <input type="time" name="x"></label><label>Até <input type="time" name="y"></label></div>'+
    tabela(['Pessoa','Turno','Minutos ou pausa atual'],equipe.map((p,i)=>{
      const k=p.id+d,m=g.get(k)!.modelo!,v=pausas.get(k),{a,b}=janela(m);
      return '<tr><th>'+esc(p.nome)+'</th><td>'+hora(a)+'–'+hora(b)+'</td><td>'+(v?hora(v.inicio)+'–'+hora(v.fim):'<input aria-label="Minutos de '+esc(p.nome)+'" type="number" min="0" max="360" required name="m'+i+'" value="'+(deducoes.get(m.id)??(b-a>=360?60:0))+'">')+'</td></tr>';
    }))+'<p><button>Gerar intervalos do dia</button></p></form><div role="status"></div>';
  const form=el.querySelector('form')!,out=el.querySelector<HTMLElement>('[role=status]')!;
  form.oninput=()=>out.replaceChildren();
  form.onsubmit=e=>{
    e.preventDefault();const f=new FormData(form),n=(k:string)=>minuto(String(f.get(k)));
    if(n('a')>=n('b')||!!f.get('x')!==!!f.get('y')||(f.get('x')&&n('x')>=n('y'))){out.textContent='Confira as janelas de horário.';return}
    const {propostas,avisos:pend}=almocos(d,equipe,g,r,pausas,{inicio:n('a'),fim:n('b'),max:Number(f.get('max')),separar:f.has('separar'),pico:f.get('x')?[n('x'),n('y')]:undefined,duracoes:new Map(equipe.map((p,i)=>[p.id+d,Number(f.get('m'+i))]))});
    out.innerHTML='<strong>'+propostas.size+' novas pausas</strong>'+avisos(equipe.flatMap(p=>{const v=propostas.get(p.id+d);return v?[p.nome+' · '+hora(v.inicio)+'–'+hora(v.fim)]:[]}))+avisos(pend);
    if(!propostas.size)return;
    const btn=document.createElement('button');btn.textContent='Usar pausas na cobertura local';
    btn.onclick=()=>{
      propostas.forEach((v,k)=>{if(!pausas.has(k))pausas.set(k,v)});
      salvarPreferencias('intervalos');almoco(el,d,ps,g,r);
    };out.append(btn);
  };
}
export async function fase(el:HTMLElement,aba:number,d:string,ps:Perfil[],ts:Entrada[],regs:Registro[],r:Regras,uid:string){
  const g=montar(d,ts,regs);
  if(aba>=12&&!uid){el.textContent='Entre novamente para abrir este recurso.';return}
  if(aba===13||aba===14){
    const modulo=await import('./painelFaseDois');
    if(!el.isConnected)return;
    if(aba===13)return modulo.ferias(el,uid,d,ps,r);
    return modulo.banco(el,uid,d,ps,g,ts);
  }
  if(aba===8)return almoco(el,d,ps,g,r);
  if(aba===9)return nota(el,d,ps,g,r);
  if(aba===11)return sincronizar(el,uid);
  const {data:ms,error}=await supabase.from('modelos_turno').select('*').eq('ativo',true).order('hora_inicio');
  if(error||!ms||!uid){el.textContent='Não foi possível abrir o editor.';return}
  if(!el.isConnected)return;
  const modelos=ms as Modelo[],map=new Map(modelos.map(m=>[m.id,m]));
  const mes=d.slice(0,7),sem=periodo(d).semana,ds=Array.from({length:7},(_,i)=>somar(sem,i));
  const raiz='gestao-equipe:shifthub:',chave=raiz+'editor:'+uid+':'+sem;
  const gerado=raiz+'proposta:'+uid+':'+mes;
  const hist=historico(new Map());
  const keys=ps.map(p=>ds.map(x=>p.id+x));
  let a=[0,0],b=[0,0],copia:string[][]=copias.get(uid)??[],arrasto=false;
  el.innerHTML='<h3>Editor semanal · prévia</h3><p>Arraste ou use Shift + clique para selecionar. Copie um bloco e cole no destino ou preencha a seleção com um turno. As células cadastradas ficam protegidas. Atalhos dentro do editor: Ctrl+C, Ctrl+V, Ctrl+Z e Ctrl+Y.</p>'+
    '<div class="ac-flex"><select aria-label="Turno para preencher">'+modelos.map(m=>'<option value="'+esc(m.id)+'">'+esc(m.nome)+'</option>').join('')+'</select>'+
    ['Preencher','Copiar','Colar','Desfazer','Refazer','Limpar seleção','Salvar prévia','Abrir prévia','Trazer do gerador','Revisar inclusões'].map(n=>'<button type="button">'+n+'</button>').join('')+
    '</div><p role="status"></p><label><input type="checkbox" style="width:auto" class="fu-pintar"> Preencher ao arrastar com o mouse</label><div class="fu-grade"></div><div class="fu-revisao"></div>';
  const sel=el.querySelector('select')!,btn=Array.from(el.querySelectorAll('button'));
  const info=el.querySelector('p[role]')!,grade=el.querySelector<HTMLElement>('.fu-grade')!,out=el.querySelector<HTMLElement>('.fu-revisao')!;
  const revisar=instalar(el,d,uid,ps,ts,regs,modelos,g);
  const rect=()=>[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])];
  const bloco=()=>{const [i,j,y,x]=rect();return keys.slice(i,y+1).map(row=>row.slice(j,x+1))};
  const cel=(t:EventTarget|null)=>t instanceof Element?t.closest<HTMLElement>('[data-fu]'):null;
  const pos=(t:HTMLElement)=>t.dataset.fu!.split(',').map(Number);
  function selecionar(){
    const [i,j,y,x]=rect();
    grade.querySelectorAll<HTMLElement>('[data-fu]').forEach(c=>{
      const [l,h]=pos(c);c.setAttribute('aria-pressed',String(l>=i&&l<=y&&h>=j&&h<=x));
    });
  }
  function desenhar(msg=''){
    const m=hist.ler(),scroll=grade.firstElementChild;
    const left=scroll?.scrollLeft??0,top=scroll?.scrollTop??0;
    grade.innerHTML=tabela(['Pessoa',...ds.map(curto)],keys.map((row,i)=>'<tr><th scope="row">'+esc(ps[i].nome)+'</th>'+row.map((k,j)=>{
      const v=g.get(k),novo=map.get(m.get(k)??'');
      return '<td><button type="button" data-fu="'+i+','+j+'" title="'+esc(ps[i].nome+' · '+curto(ds[j]))+'">'+esc(v?(v.modelo?.nome??v.tipo):novo?'✦ '+novo.nome:'—')+'</button></td>';
    }).join('')+'</tr>'));
    grade.firstElementChild?.scrollTo(left,top);
    info.textContent=m.size+' alterações em prévia. '+msg;
    btn[3].disabled=!hist.desfazer;btn[4].disabled=!hist.refazer;btn[9].disabled=!m.size;
    out.replaceChildren();selecionar();
  }
  grade.onpointerdown=e=>{
    const c=cel(e.target);if(!c)return;
    b=pos(c);if(!e.shiftKey)a=b;arrasto=e.pointerType==='mouse';selecionar();
  };
  grade.onpointerover=e=>{
    const c=cel(e.target);if(!c||!arrasto||e.buttons!==1)return;b=pos(c);selecionar();
  };
  grade.onpointerup=()=>{
    if(arrasto && el.querySelector<HTMLInputElement>('.fu-pintar')?.checked)aplicar([[sel.value]]);
    arrasto=false;
  };
  grade.onclick=e=>{const c=cel(e.target);if(c && e.detail===0){b=pos(c);if(!e.shiftKey)a=b;selecionar()}};
  function aplicar(val:string[][]){
    if(!val.length||!val[0].length){info.textContent='Copie um turno primeiro.';return}
    let dest=bloco();
    if(dest.length===1&&dest[0].length===1){
      const [i,j]=rect();
      if(i+val.length>keys.length||j+val[0].length>7){info.textContent='O bloco ultrapassa a grade.';return}
      dest=keys.slice(i,i+val.length).map(row=>row.slice(j,j+val[0].length));
    }
    const x=preencher(hist.ler(),dest,val,g);
    hist.editar(x.m);desenhar(x.bloqueadas+' células protegidas ignoradas.');
  }
  btn[0].onclick=()=>aplicar([[sel.value]]);
  btn[1].onclick=()=>{
    const m=hist.ler();
    copia=bloco().map(row=>row.map(k=>{const v=g.get(k);return m.get(k)??(v?.tipo==='folga'?modelos.find(x=>x.eh_folga)?.id:v?.modelo?.id)??''}));
    copias.set(uid,copia);
    info.textContent='Bloco copiado no editor, disponível entre semanas. Vazios e ausências serão ignorados.';
  };
  btn[2].onclick=()=>aplicar(copia.map(row=>row.map(id=>map.has(id)?id:"")));
  btn[3].onclick=()=>{hist.voltar();desenhar()};
  btn[4].onclick=()=>{hist.avancar();desenhar()};
  btn[5].onclick=()=>aplicar([['limpar']]);
  btn[6].onclick=()=>{
    try{
      if(localStorage.getItem(chave)&&!confirm('Substituir a prévia local desta semana?'))return;
      localStorage.setItem(chave,JSON.stringify([...hist.ler()]));info.textContent='Prévia semanal salva neste navegador.';
    }catch{info.textContent='Sem espaço para salvar a prévia.'}
  };
  function recuperar(key:string){
    try{
      const raw=localStorage.getItem(key);if(!raw){info.textContent='Sem prévia salva para o período.';return}
      const dados:Plano=new Map(JSON.parse(raw)),m=hist.ler();
      for(const k of keys.flat()){
        const id=dados.get(k);
        if(id&&map.has(id)&&!g.has(k)&&!m.has(k))m.set(k,id);
      }
      hist.editar(m);desenhar('Importadas apenas as lacunas compatíveis desta semana.');
    }catch{info.textContent='Prévia inválida.'}
  }
  btn[7].onclick=()=>recuperar(chave);btn[8].onclick=()=>recuperar(gerado);
  btn[9].onclick=()=>{
    const plano=new Map(g);
    for(const [k,id] of hist.ler()){
      if(!k.slice(-10).startsWith(mes))continue;
      const m=map.get(id);
      if(m&&!g.has(k))plano.set(k,m.eh_folga?{tipo:'folga',novo:true}:{tipo:'trabalho',modelo:m,novo:true});
    }
    const q=qualidade(d,ps,plano,r,pausas);
    out.innerHTML='<p>Aplicação somente no mês '+esc(mes)+' e de hoje em diante. Revise a semana e as restrições individuais.</p>';
    const resumo=document.createElement('div');out.append(resumo);nota(resumo,d,ps,plano,r);
    revisar(out,plano,q.medidas.reduce((n,x)=>n+x.avisos.length,0));
  };
  el.onkeydown=e=>{
    if((e.target as Element)?.closest('.fd-modelos'))return;
    if(!(e.ctrlKey||e.metaKey)||e.altKey||e.target===sel)return;
    const i=['','c','v','z','y'].indexOf(e.key.toLowerCase());
    if(i>0){e.preventDefault();btn[i===3&&e.shiftKey?4:i].click();if(grade.contains(e.target as Node)||!document.activeElement||document.activeElement===document.body)grade.querySelector<HTMLElement>('[aria-pressed=true]')?.focus()}
  };
  desenhar();
  if(aba===12){
    const modulo=await import('./painelFaseDois');
    if(!el.isConnected)return;
    const painel=document.createElement('div');
    painel.className='fd-modelos';el.prepend(painel);
    modulo.modelosSemana(painel,uid,ds,ps,g,modelos,hist.ler,(m,msg)=>{hist.editar(m);desenhar(msg)});
  }
}
