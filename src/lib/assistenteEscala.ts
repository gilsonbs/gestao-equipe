import {analisar,faixa,faixas,periodo,type Registro,type Regras} from './analiseEscala';
import {cargo,type Entrada,type Grade,type Perfil,type Pausa} from './planejamento';
import {normalizarCargo} from './funcoes';
import {qualidade} from './faseUm';
import {dataBR,dinheiro,faltas,resolverDia,resumoDemanda,semanaDe,type Previsao} from './faseTres';

export function responder(pergunta:string,selecionado:string,hoje:string,ps:Perfil[],ts:Entrada[],regs:Registro[],g:Grade,r:Regras,pausas:Map<string,Pausa>,previsoes:Previsao[],domingos:Map<string,number>){
  const q=normalizarCargo(pergunta),d=resolverDia(pergunta,selecionado,hoje);
  if(!d)return 'Data inválida. Use dia/mês/ano.';
  if(!semanaDe(selecionado).includes(d))return 'Selecione a semana de '+dataBR(d)+' no topo do ShiftHub para consultar essa data.';
  const rotulo=dataBR(d)+' · ';
  const tem=(p:Perfil)=>g.get(p.id+d);
  const emServico=ps.filter(p=>tem(p)?.modelo);
  const linha=(p:Perfil)=>{
    const m=tem(p)?.modelo;
    return p.nome+' · '+(p.cargo??'Sem função')+(m?' · '+m.hora_inicio.slice(0,5)+'–'+m.hora_fim.slice(0,5):'');
  };
  const grupo=(lista:Perfil[],titulo:string)=>rotulo+titulo+' ('+lista.length+')'+(lista.length?'\n'+lista.map(linha).join('\n'):'');
  const semana=semanaDe(d);
  const analise=()=>analisar(selecionado,ps,ts,regs,r);
  const inicio=periodo(d).semana;
  const fim=semana[6];
  const intervalo=dataBR(inicio)+' a '+dataBR(fim);
  const perf=(p:Perfil)=>['op-caixa','op-loja'].includes(cargo(p));
  if(/(mont|ger|cri)\w* (a |uma )?(escala|rascunho)/.test(q))return 'Selecione uma semana do mês desejado e abra Gerar rascunho em Análise da escala. Confira os turnos e as folgas antes de gerar a proposta. Nenhuma mudança foi feita.';
  const palavras=q.split(' ');
  const citados=ps.filter(p=>normalizarCargo(p.nome).split(' ').some(n=>n.length>=3&&palavras.includes(n)));
  const exatos=citados.filter(p=>(' '+q+' ').includes(' '+normalizarCargo(p.nome)+' '));
  const nomes=exatos.length?exatos:citados;
  if(/cobrir|substituir|substitui/.test(q)){
    if(nomes.length!==1)return 'Informe o nome completo de uma pessoa da equipe e o dia para consultar a cobertura.';
    const p=nomes[0],colegas=emServico.filter(x=>x.id!==p.id&&cargo(x)===cargo(p));
    const deficit=faltas(d,ps,g,r,new Set([p.id])).filter(x=>x.startsWith(analise().funcoes.get(cargo(p))+' ·'));
    return grupo(colegas,'Colegas da mesma função escalados sem '+p.nome)+'\\n'+(deficit.length?'Abaixo do mínimo: '+deficit.join(' / '):'Sem déficit nos mínimos configurados para a função.')+' Confirme disponibilidade e horário. Não houve troca.';
  }
  if(/domingo[s]? (pendente|de folga)|domingos|precisa.*domingo/.test(q)){
    const a=analise();
    const pend=a.mensal.flatMap((p,i)=>{
      const meta=domingos.get(ps[i].id)??r.domingos;
      return p.domingos<meta?[p.nome+' · '+p.domingos+'/'+meta+' domingos de folga']:[];
    });
    return 'Mês '+selecionado.slice(0,7).split('-').reverse().join('/')+' · '+(pend.length?'Abaixo da meta registrada\n'+pend.join('\n'):'Todos atingiram a meta de domingos cadastrada.');
  }
  if(/venda|movimento|demanda|reforco|atendimento|faturamento/.test(q)){
    if(!previsoes.length)return 'Histórico de vendas indisponível. Consulte a aba Demanda e vendas.';
    if(/semana|mais|maior|pico/.test(q)){
      const xs=previsoes.filter(x=>x.media!==null&&x.n>=3).sort((a,b)=>b.media!-a.media!);
      return xs.length?intervalo+' · Maior média de atendimentos\n'+dataBR(xs[0].dia)+' · '+resumoDemanda(xs[0]):'Sem três dias comparáveis por dia da semana.';
    }
    const x=previsoes.find(v=>v.dia===d)!;
    return rotulo+resumoDemanda(x)+(x.valor===null?'':' Receita média de '+dinheiro(x.valor)+' em '+x.amostras+' dias.');
  }
  if(/qualidade|nota|pontuacao/.test(q)){
    const x=qualidade(d,ps,g,r,pausas);
    return intervalo+' · '+(x.nota===null?'Sem turnos':x.nota+'/100')+' · '+x.lacunas+' lacunas\n'+x.medidas.map(m=>m.nome+' · '+(m.total?m.ok+'/'+m.total:'sem dados')).join('\n');
  }
  if(/conflito|simultanea|troca|corrigir|correcao|cobrir.*folga/.test(q)){
    const xs=analise().conflitos;
    return intervalo+' · Folgas simultâneas na perfumaria\n'+(xs.map(x=>dataBR(x.origem)+' · '+x.nomes.join(', ')+'\n'+(x.opcoes.length?x.opcoes.map(o=>'Simular '+o.nome+' trabalhando no turno '+o.turno+' e folgando em '+dataBR(o.destino)).join('\n'):'Sem troca compatível encontrada.')).join('\n')||'Nenhum conflito nesta semana.');
  }
  if(/cobertura|descobert|abaixo do minimo|falta pessoal/.test(q)){
    const xs=(q.includes('semana')?semana:[d]).flatMap(dia=>faltas(dia,ps,g,r).map(x=>dataBR(dia)+' · '+x));
    return xs.length?'Abaixo do mínimo configurado\n'+xs.join('\n'):'Sem déficit nos mínimos configurados para '+(q.includes('semana')?intervalo:dataBR(d))+'.';
  }
  if(/almoco|intervalo/.test(q))return rotulo+'Pausas informadas\n'+(emServico.map(p=>{
    const v=pausas.get(p.id+d);
    const h=(n:number)=>String(Math.floor(n/60)%24).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
    return p.nome+' · '+(v?h(v.inicio)+'–'+h(v.fim):'sem intervalo informado');
  }).join('\n')||'Sem turnos.');
  if(nomes.length===1 && /trabalh|folg|ferias|plantao/.test(q)){
    const p=nomes[0],v=tem(p);
    return rotulo+(v?.modelo?linha(p):p.nome+' · '+(v?.tipo??'sem escala definida'));
  }
  if(/ferias/.test(q))return grupo(ps.filter(p=>tem(p)?.tipo==='ferias'),'Férias cadastradas');
  if(/sem turno|lacuna|sem escala/.test(q))return grupo(ps.filter(p=>!tem(p)||tem(p)?.tipo==='pendente'),'Sem definição');
  if(/folg/.test(q))return grupo(ps.filter(p=>tem(p)?.tipo==='folga'&&(!q.includes('perfum')||perf(p))),'De folga');
  if(/trabalh|em servico|equipe|plantao|escalad/.test(q)){
    let lista=emServico;
    if(q.includes('perfum'))lista=lista.filter(perf);
    else for(const [nome,c] of [['caixa','op-caixa'],['op de loja','op-loja'],['balconist','balconista'],['farmaceut','farmaceutico'],['entregador','entregador'],['gerent','gerente']])if(q.includes(nome)){lista=lista.filter(p=>cargo(p)===c);break}
    const turno=faixas.findIndex(t=>q.split(' ').includes(normalizarCargo(t)));
    if(turno>=0)lista=lista.filter(p=>faixa(tem(p)!.modelo!,r)===turno);
    return grupo(lista,'Em serviço');
  }

  if(nomes.length===1){
    const p=nomes[0];
    return p.nome+' · '+intervalo+'\n'+semana.map(x=>{
      const v=g.get(p.id+x),m=v?.modelo;
      return dataBR(x)+' · '+(m?m.nome+' '+m.hora_inicio.slice(0,5)+'–'+m.hora_fim.slice(0,5):v?.tipo??'sem escala');
    }).join('\n');
  }
  return 'Consigo consultar equipe, folgas, mínimos, domingos, vendas e horários por nome. Use as perguntas sugeridas ou o simulador de ausências abaixo.';
}
