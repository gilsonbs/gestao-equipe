import {escapeHtml as esc} from './format';
import {supabase} from './supabase';
import {cargos,type Regras} from './analiseEscala';
import {doMes,janela,minuto,type Entrada,type Grade,type Modelo,type Perfil} from './planejamento';
import {deducoes,pausas} from './preferenciasEscala';
import {apurar,horas,minutosPrevistos,modeloSemana,carregarModelo,resumoFerias,sugerirJanela,type Padrao,type Ferias,type Ponto} from './faseDois';

const prefixo=(tipo:string,uid:string)=>'gestao-equipe:shifthub:'+tipo+':'+uid+':';
const data=(s:string)=>s.split('-').reverse().join('/');
const op=(id:string,t:string)=>'<option value="'+esc(id)+'">'+esc(t)+'</option>';
const opcoes=(ps:Perfil[])=>ps.map(p=>op(p.id,p.nome+' · '+(p.cargo??'Sem função'))).join('');
const tabela=(cab:string[],linhas:string[])=>'<div class="pl-grid ac-scroll" tabindex="0"><table><thead><tr>'+cab.map(c=>'<th>'+esc(c)+'</th>').join('')+'</tr></thead><tbody>'+linhas.join('')+'</tbody></table></div>';
const pessoas=(ps:Perfil[],id:string)=>esc(ps.find(p=>p.id===id)?.nome??'Inativo');
function registros<T>(raiz:string){
  return Object.keys(localStorage).filter(k=>k.startsWith(raiz)).sort().map(k=>({k,v:JSON.parse(localStorage.getItem(k)!) as T}));
}
function gravar(k:string,v:unknown){
  try{localStorage.setItem(k,JSON.stringify(v));return true}
  catch{alert('Não foi possível salvar neste navegador. Confira o espaço disponível.');return false}
}
const rodape='<p>Dados locais desta conta. Use Sincronizar para levar as alterações a outro aparelho.</p>';

export function modelosSemana(el:HTMLElement,uid:string,ds:string[],ps:Perfil[],g:Grade,ms:Modelo[],ler:()=>Map<string,string>,usar:(m:Map<string,string>,msg:string)=>void){
  const raiz=prefixo('padroes',uid);
  type ModeloSalvo={nome:string;origem:string;itens:Padrao[]};
  el.innerHTML='<h3>Modelos de escala</h3><p>Salve a semana exibida com as alterações em prévia. Para reutilizar, navegue até a semana de destino e abra este painel. Cada turno acompanha a pessoa e o dia da semana. Férias, ausências e horários sem modelo ativo ficam de fora.</p>'+
    '<form class="ac-flex"><input aria-label="Nome do modelo" placeholder="Ex.: Semana normal" style="width:16rem" required maxlength="60"><button>Salvar como novo modelo</button></form>'+
    '<div class="ac-flex"><select aria-label="Modelos salvos"></select><button type="button">Carregar na prévia</button></div><p role="status"></p>'+rodape;
  const form=el.querySelector('form')!,sel=el.querySelector('select')!,msg=el.querySelector('p[role]')!;
  function listar(){
    const salvos=registros<ModeloSalvo>(raiz);
    sel.innerHTML=op('',salvos.length?'Escolha um modelo':'Nenhum modelo salvo')+salvos.map(({k,v})=>op(k,v.nome+' · '+data(v.origem)+' · '+v.itens.length+' células')).join('');
  }
  listar();
  form.onsubmit=e=>{
    e.preventDefault();
    const nome=form.querySelector('input')!.value.trim(),itens=modeloSemana(ds,ps,g,ler(),ms);
    if(!nome||!itens.length){msg.textContent='Informe um nome e inclua pelo menos um turno ou uma folga.';return}
    const k=raiz+crypto.randomUUID();
    if(gravar(k,{nome,origem:ds[0],itens})){listar();sel.value=k;form.reset();msg.textContent='Modelo salvo. A grade original foi preservada.'}
  };
  el.querySelector<HTMLButtonElement>('button[type=button]')!.onclick=()=>{
    const salvo=registros<ModeloSalvo>(raiz).find(x=>x.k===sel.value)?.v;
    if(!salvo){msg.textContent='Escolha um modelo.';return}
    const x=carregarModelo(ds,ps,g,ler(),ms,salvo.itens);
    const texto=x.novos+' inclusões em prévia · '+x.protegidos+' células protegidas · '+x.incompativeis+' incompatíveis. Revise antes de aplicar.';
    usar(x.plano,texto);msg.textContent=texto;
  };
}

export async function ferias(el:HTMLElement,uid:string,d:string,ps:Perfil[],r:Regras,ano=Number(d.slice(0,4))){
  const raiz=prefixo('ferias',uid);
  const de=ano+'-01-01',ate=ano+'-12-31';
  el.innerHTML='<div class="ac-flex"><button type="button">← Ano anterior</button><strong>'+ano+'</strong><button type="button">Próximo ano →</button></div><div class="fd-ano">Consultando períodos…</div>';
  const area=el.querySelector<HTMLElement>('.fd-ano')!;
  el.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>void ferias(el,uid,d,ps,r,ano+(i?1:-1)).catch(()=>{el.textContent='Falha ao consultar as férias.'}));
  const {data:lista,error,count}=await supabase.from('folgas').select('funcionario_id,data_inicio,data_fim',{count:'exact'}).eq('tipo','ferias').lte('data_inicio',(ano+1)+'-12-31').gte('data_fim',de);
  if(!area.isConnected)return;
  if(error||!lista||lista.length!==count){area.textContent='Não foi possível carregar todos os períodos deste ano.';return}
  const oficiais:Ferias[]=lista.filter(x=>ps.some(p=>p.id===x.funcionario_id)).map(x=>({id:x.funcionario_id,inicio:x.data_inicio,fim:x.data_fim}));
  const planos=()=>registros<Ferias>(raiz).filter(x=>!x.v.local && x.v.inicio<=(ano+1)+'-12-31'&&x.v.fim>=de&&ps.some(p=>p.id===x.v.id)).map(x=>({...x.v,local:x.k}));
  area.innerHTML='<h3>Férias da equipe ativa</h3><form class="ac-flex"><select name="p" required aria-label="Colaborador">'+opcoes(ps)+'</select><label>Início <input type="date" name="a" required min="'+de+'" max="'+ate+'"></label><label>Fim <input type="date" name="b" required></label><button>Simular período</button><button value="buscar">Buscar melhor janela</button></form><p>A busca mantém a duração e procura, a partir do início escolhido até dezembro, o menor déficit de pessoal e depois menos dias de férias simultâneas na função.</p><p role="status"></p><div class="fd-previa"></div><div class="fd-meses"></div>'+rodape;
  const form=area.querySelector('form')!,msg=area.querySelector('p[role]')!,prev=area.querySelector<HTMLElement>('.fd-previa')!,meses=area.querySelector<HTMLElement>('.fd-meses')!;
  function render(extra?:Ferias){
    const periodos=[...oficiais,...planos(),...(extra?[extra]:[])].filter(v=>v.inicio<=ate).sort((a,b)=>a.inicio.localeCompare(b.inicio));
    const res=resumoFerias(ano,ps,periodos,r);
    meses.innerHTML='<p>Dias de férias por mês, incluindo os planos locais e a simulação aberta. Datas repetidas contam uma vez.</p>'+
      tabela(['Pessoa','Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez','Total'],ps.map(p=>{
        const ns=res.meses.map(m=>m.get(p.id)??0);
        return '<tr><th scope="row">'+esc(p.nome)+'</th>'+ns.map(n=>'<td class="'+(n?'ac-min':'')+'">'+(n||'—')+'</td>').join('')+'<td>'+ns.reduce((a,b)=>a+b,0)+'</td></tr>';
      }))+'<h4>Sobreposições e risco de cobertura · '+res.alertas.length+'</h4><p>Compara o quadro fora de férias com a soma dos mínimos por turno. Não desconta folgas nem ausências pontuais.</p>'+
      res.alertas.map(a=>'<p class="ac-min">'+data(a.inicio)+' a '+data(a.fim)+' · '+esc(cargos.get(a.setor)??a.setor)+' · '+a.ids.map(id=>pessoas(ps,id)).join(', ')+' · '+a.disponiveis+' fora de férias · mínimo '+a.min+'</p>').join('')+
      tabela(['Pessoa','Início','Fim','Origem'],periodos.map((x,i)=>'<tr><th>'+pessoas(ps,x.id)+'</th><td>'+data(x.inicio)+'</td><td>'+data(x.fim)+'</td><td>'+(x===extra?'Simulação':x.local?'<button data-rem="'+i+'">Retirar plano local</button>':'Cadastrado')+'</td></tr>'));
    meses.querySelectorAll<HTMLButtonElement>('[data-rem]').forEach(b=>b.onclick=()=>{
      const x=periodos[Number(b.dataset.rem)];
      if(x.local&&confirm('Retirar somente este plano local?')){if(!gravar(x.local,{...x,local:'retirado'}))return;prev.replaceChildren();msg.textContent='Plano retirado deste dispositivo.';render()}
    });
  }
  render();
  form.oninput=()=>{if(prev.childElementCount){prev.replaceChildren();render()}msg.textContent=''};
  form.onsubmit=e=>{
    e.preventDefault();
    const f=new FormData(form),x={id:String(f.get('p')),inicio:String(f.get('a')),fim:String(f.get('b'))};
    if(x.inicio>x.fim||x.fim>ano+1+'-12-31'){msg.textContent='Confira o fim do período, até dezembro do ano seguinte.';return}
    if((e.submitter as HTMLButtonElement|null)?.value==='buscar'){
      const sugestao=sugerirJanela(x,ps,[...oficiais,...planos()],r);
      if(!sugestao){msg.textContent='Nenhuma janela disponível até dezembro. Para a busca, escolha início e fim no mesmo ano.';return}
      x.inicio=sugestao.inicio;x.fim=sugestao.fim;
      (form.elements.namedItem('a') as HTMLInputElement).value=x.inicio;
      (form.elements.namedItem('b') as HTMLInputElement).value=x.fim;
    }
    if([...oficiais,...planos()].some(y=>y.id===x.id&&y.inicio<=x.fim&&y.fim>=x.inicio)){msg.textContent='Esta pessoa já tem férias nesse período.';return}
    render(x);msg.textContent='Simulação de '+data(x.inicio)+' a '+data(x.fim)+'. Os registros oficiais não serão alterados.';
    prev.innerHTML='<button>Salvar plano local</button> <button>Cancelar simulação</button>';
    prev.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{
      if(!i&&!gravar(raiz+crypto.randomUUID(),x))return;
      prev.replaceChildren();msg.textContent=i?'Simulação cancelada.':'Plano local salvo.';render();
    });
  };
}

export function banco(el:HTMLElement,uid:string,d:string,ps:Perfil[],g:Grade,ts:Entrada[]){
  const raiz=prefixo('ponto',uid),dias=doMes(d),mes=d.slice(0,7);
  type Lancamento=Ponto & {pessoa:string;quando:string};
  const turnoPorDia=new Map(ts.map(t=>[t.funcionario_id+t.data,t]));
  el.innerHTML='<h3>Banco de horas · '+mes.split('-').reverse().join('/')+'</h3><p>Controle gerencial manual. O previsto vem da escala, incluindo rascunhos. Confira a pausa antes de lançar. Dias sem ponto ficam pendentes e não geram débito. O saldo acumulado considera lançamentos até o fim do mês.</p>'+
    '<div class="fd-saldos"></div><h4>Conferir e lançar</h4><form><div class="ac-flex"><select required aria-label="Pessoa" name="p">'+opcoes(ps)+'</select><input aria-label="Dia" type="date" required min="'+dias[0]+'" max="'+dias[dias.length-1]+'" value="'+d+'" name="dia">'+
    '<select name="tipo" aria-label="Tipo"><option value="ponto">Entrada e saída</option><option value="sem-jornada">Dia sem trabalho</option><option value="ajuste">Ajuste ou compensação</option></select></div><p class="fd-previsto"></p>'+
    '<div class="ac-flex"><label>Previsto líquido (min) <input name="previsto" type="number" min="0" max="1440" required></label><label>Entrada <input type="time" name="entrada" required></label><label>Saída <input type="time" name="saida" required></label><label>Pausa real (min) <input type="number" name="pausa" min="0" max="1439" required></label>'+
    '<label>Ajuste ± min <input type="number" name="ajuste" min="-60000" max="60000" value="0" required></label><label>Motivo <input name="motivo" maxlength="100" style="width:14rem" placeholder="Ex.: compensação"></label></div>'+
    '<p>Saída anterior à entrada conta como dia seguinte. Ajuste negativo desconta do saldo. Atrasos já entram na diferença de horas. Não os desconte novamente.</p><button>Conferir lançamento</button></form><div role="status"></div><div class="fd-extrato"></div>'+rodape;
  const form=el.querySelector('form')!,out=el.querySelector<HTMLElement>('[role=status]')!;
  const campo=(k:string)=>form.elements.namedItem(k) as HTMLInputElement;
  const todos=()=>registros<Lancamento>(raiz).map(x=>x.v);
  function previsto(id:string,dia:string){
    const k=id+dia,t=turnoPorDia.get(k),m=g.get(k)?.modelo??(t?.status==='absent'&&g.get(k)?.tipo==='ausente'?t.modelos_turno:null);
    if(!m||m.eh_folga)return {n:0,inicio:null,pausa:0,texto:'Sem turno de trabalho'};
    const {a,b}=janela(m),v=pausas.get(k);
    const pausa=v&&v.inicio>=a&&v.fim<=b?v.fim-v.inicio:deducoes.get(m.id)??0;
    const desc=pausa>=0&&pausa<b-a?pausa:0;
    return {n:minutosPrevistos(m,desc),inicio:minuto(m.hora_inicio),pausa:desc,texto:m.nome+' · '+m.hora_inicio.slice(0,5)+'–'+m.hora_fim.slice(0,5)+' · pausa prevista '+desc+' min'+(t?.publicado?'':' · rascunho')};
  }
  function atualizar(){
    const lista=todos(),id=campo('p').value,dia=campo('dia').value,tipo=campo('tipo').value;
    const pr=previsto(id,dia);
    campo('previsto').disabled=tipo==='ajuste';campo('previsto').value=String(tipo==='ajuste'?0:pr.n);
    for(const k of ['entrada','saida','pausa'])campo(k).disabled=tipo!=='ponto';
    campo('entrada').value=campo('saida').value='';campo('pausa').value=String(pr.pausa);
    campo('ajuste').value='0';campo('motivo').value='';
    form.querySelector('.fd-previsto')!.textContent=pr.texto;
    const notas=lista.filter(x=>x.dia.startsWith(mes));
    el.querySelector('.fd-saldos')!.innerHTML=tabela(['Pessoa','Escala','Pendente','Prev. apurado','Real','Excedente','Débito','Atraso','Ajustes','Mês','Acumulado'],ps.map(p=>{
      const pessoa=notas.filter(x=>x.pessoa===p.id),ap=pessoa.map(apurar);
      const soma=(k:keyof ReturnType<typeof apurar>)=>ap.reduce((s,v)=>s+v[k],0);
      const acumulado=lista.filter(x=>x.pessoa===p.id&&x.dia<=dias[dias.length-1]).reduce((s,x)=>s+apurar(x).saldo,0);
      const escala=dias.map(x=>previsto(p.id,x).n);
      const pend=escala.filter((n,i)=>n>0&&!pessoa.some(x=>x.dia===dias[i]&&x.tipo!=='ajuste')).length;
      return '<tr><th scope="row">'+esc(p.nome)+'</th><td>'+horas(escala.reduce((s,v)=>s+v,0))+'</td><td>'+pend+' dias</td>'+
        [soma('previsto'),soma('trabalhado'),soma('extra'),soma('debito'),soma('atraso'),pessoa.reduce((s,x)=>s+x.ajuste,0),soma('saldo'),acumulado].map(v=>'<td>'+horas(v)+'</td>').join('')+'</tr>';
    }));
    el.querySelector('.fd-extrato')!.innerHTML='<h4>Extrato · '+pessoas(ps,id)+'</h4>'+tabela(['Dia','Entrada','Saída','Pausa','Previsto','Real','Ajuste','Saldo','Motivo'],notas.filter(x=>x.pessoa===id).sort((a,b)=>a.dia.localeCompare(b.dia)).map(x=>{
      const z=apurar(x);
      return '<tr><th>'+data(x.dia)+'</th>'+[x.entrada||'—',x.saida||'—',horas(x.pausa),horas(z.previsto),horas(z.trabalhado),horas(x.ajuste),horas(z.saldo),x.motivo].map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>';
    }));
  }
  atualizar();form.oninput=()=>out.replaceChildren();
  for(const k of ['dia','tipo','p'])campo(k).onchange=atualizar;
  form.onsubmit=e=>{
    e.preventDefault();
    const id=campo('p').value,dia=campo('dia').value,tipo=campo('tipo').value as Ponto['tipo'];
    const x:Lancamento={tipo,dia,pessoa:id,quando:new Date().toISOString(),entrada:tipo==='ponto'?campo('entrada').value:'',saida:tipo==='ponto'?campo('saida').value:'',pausa:tipo==='ponto'?Number(campo('pausa').value):0,previsto:Number(campo('previsto').value),inicio:previsto(id,dia).inicio,ajuste:Number(campo('ajuste').value),motivo:campo('motivo').value.trim()};
    if(tipo==='ajuste'&&!x.ajuste){out.textContent='Informe os minutos do ajuste.';return}
    if((tipo!=='ponto'||x.ajuste||x.previsto!==previsto(id,dia).n)&&!x.motivo){out.textContent='Informe o motivo.';return}
    const chave=raiz+id+':'+dia+':'+(tipo==='ajuste'?crypto.randomUUID():'jornada');
    const duplicado=()=>localStorage.getItem(chave)!==null;
    if(duplicado()){out.textContent='Dia já lançado. Use ajuste para corrigir a diferença sem apagar o original.';return}
    try{
      const z=apurar(x);
      out.innerHTML='<p>'+pessoas(ps,id)+' · '+data(dia)+' · previsto '+horas(z.previsto)+' · real '+horas(z.trabalhado)+' · saldo '+horas(z.saldo)+'</p><button>Confirmar lançamento local</button>';
      out.querySelector('button')!.onclick=()=>{
        if(duplicado()){out.textContent='Lançamento já registrado.';return}
        if(gravar(chave,x)){out.textContent='Lançamento salvo neste navegador.';atualizar()}
      };
    }catch(err){out.textContent=err instanceof Error?err.message:'Confira os horários.'}
  };
}
