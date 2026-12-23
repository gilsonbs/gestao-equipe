import {conversar,ocultarNomes,type Contexto} from './conversaEscala';
import {interpretar,modelosLocais} from './ollamaEscala';
import {supabase} from './supabase';
import {escapeHtml as esc} from './format';
import {periodo,somar,type Registro,type Regras} from './analiseEscala';
import {montar,porHora,type Perfil,type Grade,type Entrada} from './planejamento';
import {pausas,config} from './preferenciasEscala';
import {agrupar,referencia,estimar,semanaDe,dias,dataBR,dinheiro,resumoDemanda,lerHoras,faltas,type Alocacao,type Historico,type Previsao} from './faseTres';
import {responder} from './assistenteEscala';

const decimal=(v:number)=>v.toLocaleString('pt-BR',{maximumFractionDigits:1});
const tabela=(cab:string[],linhas:string[])=>'<div class="pl-grid ac-scroll" tabindex="0"><table><thead><tr>'+cab.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+linhas.join('')+'</tbody></table></div>';
const diaLocal=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date());
async function historico(de:string,ate:string){
  const blocos=Array.from({length:4},(_,i)=>somar(de,14*i));
  const [vendas,licencas,...turnos]=await Promise.all([
    supabase.from('vendas_loja').select('data_venda,valor_total,num_atendimentos',{count:'exact'}).gte('data_venda',de).lte('data_venda',ate),
    supabase.from('folgas').select('funcionario_id,data_inicio,data_fim',{count:'exact'}).in('tipo',['folga','ferias']).is('escala_turno_id',null).lte('data_inicio',ate).gte('data_fim',de),
    ...blocos.map(inicio=>supabase.from('escala_turnos').select('data,funcionario_id,status,modelos_turno(eh_folga)',{count:'exact'}).eq('publicado',true).gte('data',inicio).lte('data',somar(inicio,13)))
  ]);
  if([vendas,licencas,...turnos].some(x=>x.error||!x.data||x.count!==x.data.length))throw Error();
  return agrupar(vendas.data!,turnos.flatMap(x=>x.data!) as unknown as Alocacao[],licencas.data!);
}
function painelHoras(el:HTMLElement,d:string,ps:Perfil[],g:Grade){
  const det=document.createElement('details');
  det.innerHTML='<summary>Simular picos por hora · '+dataBR(d)+'</summary><p>Cole duas colunas, hora cheia e total de atendimentos esperados naquela hora. Exemplo: 09:00;35. Apenas totais, sem nomes. A simulação compara o volume com a menor equipe simultânea em cada hora, descontando as pausas informadas.</p>'+
    '<form><textarea aria-label="Hora e atendimentos" rows="5" placeholder="09:00;35&#10;10:00;47" required></textarea><p><label>Atendimentos por pessoa por hora <input required type="number" min="0.1" step="any"></label></p><button>Analisar horários</button></form><div role="status"></div>';
  el.append(det);
  const form=det.querySelector('form')!,out=det.querySelector<HTMLElement>('[role=status]')!;
  form.oninput=()=>out.replaceChildren();
  form.onsubmit=e=>{
    e.preventDefault();
    try{
      const linhas=lerHoras(form.querySelector('textarea')!.value),limite=Number(form.querySelector('input')!.value);
      const {intervalos}=porHora(d,ps,g,pausas),pico=Math.max(...linhas.map(x=>x[1]));
      out.innerHTML=tabela(['Hora','Atendimentos','Equipe mínima observada','Alvo','Reforço'],linhas.map(([h,n])=>{
        const atual=Math.min(...intervalos.filter(i=>i.a>=h*60&&i.a<(h+1)*60).map(i=>i.ativos.length)),alvo=Math.ceil(n/limite);
        return '<tr><th>'+h+'h'+(n===pico&&pico?' · Pico':'')+'</th><td>'+n+'</td><td>'+atual+'</td><td>'+alvo+'</td><td class="'+(alvo>atual?'ac-min':'ac-ok')+'">'+Math.max(0,alvo-atual)+'</td></tr>';
      }));
    }catch(err){out.textContent=err instanceof Error?err.message:'Confira os valores.'}
  };
}
function demanda(el:HTMLElement,d:string,ps:Perfil[],g:Grade,h:Historico[]|null,periodoBase:string){
  const auto=h?referencia(h):null;
  el.innerHTML='<h3>Demanda e equipe · semana selecionada</h3><p>'+periodoBase+' · '+(h?h.length+' dias com vendas datadas.':'Não foi possível consultar todo o histórico. A simulação por hora continua disponível.')+'</p>'+
    '<form class="ac-flex"><label>Atendimentos por pessoa por dia <input type="number" min="0.1" step="any" aria-label="Meta de atendimentos por pessoa" placeholder="Auto"></label><button>Recalcular</button><button type="reset">Usar histórico</button></form>'+
    '<div class="ft-resultado" aria-live="polite"></div><details><summary>Como interpretar os dados</summary><p>A média usa o mesmo dia da semana nas oito semanas anteriores, sem incluir o dia de hoje ou datas futuras. Vendas sem data ficam fora. Quando falta a quantidade em algum lançamento do dia, apenas o faturamento entra na média.</p>'+
    '<p>A referência automática divide os atendimentos dos dias com movimento pelo total de pessoas escaladas nesses dias, com pelo menos sete dias de vendas e escala publicada. O alvo arredonda a média de atendimentos dividida pela referência para cima. Exige três dias comparáveis com contagem completa.</p>'+
    '<p>O cálculo inclui todas as funções e não mede a produtividade individual. Duração dos turnos, feriados e sazonalidade podem mudar o resultado. O alvo é diário e não substitui os mínimos por função.</p></details>';
  const form=el.querySelector('form')!,input=form.querySelector('input')!,out=el.querySelector<HTMLElement>('.ft-resultado')!;
  function render(ref:number|null){
    if(!h)return;
    const xs=semanaDe(d).map(x=>estimar(x,h,ps,g,ref));
    const atual=xs.find(x=>x.dia===d)!;
    out.innerHTML='<p><strong>'+dataBR(d)+'</strong> · '+esc(resumoDemanda(atual))+'</p><p>'+(ref?'Referência '+(input.value?'manual':'histórica')+' de '+decimal(ref)+' atendimentos por pessoa/dia.':'Referência automática insuficiente. Informe uma meta para simular.')+'</p>'+
      tabela(['Dia','Receita média','Atend. médios','Dias com contagem','Escalados','Lacunas','Alvo','Reforço'],xs.map((x,i)=>
        '<tr><th>'+dias[i]+' '+dataBR(x.dia).slice(0,5)+'</th><td>'+(x.valor===null?'—':dinheiro(x.valor))+'</td><td>'+(x.media===null?'—':decimal(x.media))+'</td><td>'+x.n+' / '+x.amostras+'</td><td>'+x.escalados+'</td><td>'+x.lacunas+'</td><td>'+(x.alvo??'—')+'</td><td class="'+(x.reforco?'ac-min':'')+'">'+(x.reforco??'—')+'</td></tr>'))+
      '<details><summary>Conferir dias usados no cálculo</summary>'+tabela(['Data','Vendas','Atendimentos','Pessoas na escala publicada'],h.map(x=>'<tr><th>'+dataBR(x.dia)+'</th><td>'+dinheiro(x.valor)+'</td><td>'+(x.atendimentos??'—')+'</td><td>'+(x.pessoas??'—')+'</td></tr>'))+'</details>';
  }
  form.onsubmit=e=>{e.preventDefault();render(input.value?Number(input.value):auto)};
  form.onreset=()=>{input.value='';render(auto)};
  render(auto);painelHoras(el,d,ps,g);
}
function simulador(el:HTMLElement,d:string,ps:Perfil[],g:Grade,r:Regras,prev?:Previsao){
  const det=document.createElement('details');
  const equipe=ps.filter(p=>g.get(p.id+d)?.modelo);
  det.innerHTML='<summary>Simular ausências · '+dataBR(d)+'</summary><p>Selecione pessoas escaladas para ver os mínimos afetados. Nada será gravado.</p><div class="ac-flex">'+equipe.map((p,i)=>'<label><input type="checkbox" value="'+i+'" style="width:auto"> '+esc(p.nome)+' · '+esc(p.cargo??'Sem função')+'</label>').join('')+'</div><p role="status"></p>';
  el.append(det);
  const out=det.querySelector('p[role]')!;
  function calcular(){
    const excluidos=new Set(Array.from(det.querySelectorAll<HTMLInputElement>('input:checked'),x=>equipe[Number(x.value)].id));
    const deficits=faltas(d,ps,g,r,excluidos),n=equipe.length-excluidos.size;
    out.textContent=n+' em serviço. '+(deficits.length?'Abaixo do mínimo: '+deficits.join(' / '):'Mínimos configurados atendidos.')+(prev?.alvo?' Reforço estimado pelo volume diário: '+Math.max(0,prev.alvo-n)+'.':'');
  }
  det.onchange=calcular;calcular();
}
export async function faseTres(el:HTMLElement,aba:number,d:string,ps:Perfil[],ts:Entrada[],regs:Registro[],r:Regras){
  const g=montar(d,ts,regs),hoje=diaLocal(),inicio=periodo(d).semana;
  const corte=inicio<hoje?inicio:hoje,de=somar(corte,-56),ate=somar(corte,-1);
  const base='Histórico de '+dataBR(de)+' a '+dataBR(ate);
  el.textContent='Consultando oito semanas de vendas e escala…';
  const h=await historico(de,ate).catch(()=>null);
  if(!el.isConnected)return;
  if(aba===15)return demanda(el,d,ps,g,h,base);
  const prev:Previsao[]=h?semanaDe(d).map(x=>estimar(x,h,ps,g,referencia(h))):[];
  const metas=new Map(ps.map(p=>[p.id,config.get(p.id)?.domingos??r.domingos]));
  el.innerHTML='<h3>Assistente da escala</h3><p>Pergunte “Quem trabalha na sexta à noite?” e depois “E no sábado?”. Use a data selecionada ou informe um dia desta semana. Hoje e amanhã seguem o calendário de Brasília. '+base+'.</p>'+
    '<div class="ac-flex"></div><details><summary>IA local opcional</summary><p>Ao escolher um modelo, o Ollama deste computador recebe a pergunta para identificar assunto, turno e setor. O painel tenta ocultar nomes cadastrados e não envia a grade. Evite dados pessoais. O ShiftHub calcula as respostas.</p><button type="button" class="conectar">Conectar ao Ollama</button> <select disabled aria-label="Modelo local"><option value="">Sem IA</option></select><p role="status"></p></details><form class="ac-flex"><input required maxlength="180" autocomplete="off" aria-label="Pergunta sobre a escala" placeholder="Quem trabalha na sexta à noite?"><button>Consultar</button></form><div class="ft-chat" aria-live="polite"></div>';
  const form=el.querySelector('form')!,input=form.querySelector('input')!,chat=el.querySelector('.ft-chat')!;
  const conectar=el.querySelector<HTMLButtonElement>('.conectar')!,modelo=el.querySelector('select')!,status=el.querySelector('[role=status]')!;
  let contexto:Contexto|undefined,busy=false;
  conectar.onclick=async()=>{
    conectar.disabled=modelo.disabled=true;
    modelo.replaceChildren(new Option('Sem IA',''));
    status.textContent='Buscando modelos locais…';
    try{
      const nomes=await modelosLocais();
      for(const nome of nomes)modelo.add(new Option(nome,nome));
      modelo.disabled=!nomes.length;
      status.textContent=nomes.length?'Escolha um modelo para ativar a interpretação.':'Nenhum modelo local encontrado.';
    }catch{status.textContent='Ollama inacessível. Confira se está ativo e permite acesso de '+location.origin+'. As consultas sem IA continuam disponíveis.'}
    finally{conectar.disabled=false}
  };
  modelo.onchange=()=>{status.textContent=modelo.value?'Interpretação local ativa.':'Consultas sem IA.'};
  const limpar=document.createElement('button');
  limpar.type='button';limpar.textContent='Limpar conversa';
  limpar.onclick=()=>{contexto=undefined;chat.replaceChildren();input.value=''};
  form.after(limpar);
  async function consultar(q:string){
    if(busy)return;
    const item=document.createElement('article'),titulo=document.createElement('strong'),texto=document.createElement('p');
    titulo.textContent=q;texto.textContent='Interpretando…';texto.style.whiteSpace='pre-line';
    item.append(titulo,texto);chat.prepend(item);if(chat.children.length>5)chat.lastElementChild?.remove();
    busy=true;
    const controles=Array.from(el.querySelectorAll<HTMLButtonElement|HTMLSelectElement>('button:not(:disabled),select:not(:disabled)'));
    controles.forEach(b=>b.disabled=true);
    try{
      let filtro;
      if(modelo.value){
        try{filtro=await interpretar(modelo.value,ocultarNomes(q,ps));status.textContent='Pergunta interpretada com Ollama.'}
        catch{status.textContent='IA indisponível ou resposta inválida. Consulta feita sem IA.'}
      }
      const resposta=conversar(q,d,hoje,ps,g,r,prev,p=>responder(p,d,hoje,ps,ts,regs,g,r,pausas,prev,metas),contexto,filtro);
      contexto=resposta.ctx;texto.textContent=resposta.texto;
    }catch{texto.textContent='Não consegui consultar a escala. Tente novamente.'}
    finally{busy=false;controles.forEach(b=>b.disabled=false)}
  }
  for(const q of ['Resumo da semana','Compare sexta e sábado','Quem trabalha?','Quem está de folga?','Quem está de férias?','Onde falta cobertura na semana?','Quais são os conflitos?','Domingos pendentes','Qualidade da semana','Preciso de reforço?','Qual o dia de maior movimento?','Horários de almoço']){
    const btn=document.createElement('button');btn.type='button';btn.textContent=q;btn.onclick=()=>consultar(q);el.querySelector('.ac-flex')!.append(btn);
  }
  form.onsubmit=e=>{e.preventDefault();if(busy)return;if(input.value.trim())consultar(input.value.trim());input.value=''};
  simulador(el,d,ps,g,r,prev.find(x=>x.dia===d));
}
