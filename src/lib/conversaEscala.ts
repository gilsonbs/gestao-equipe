import {normalizarCargo} from './funcoes';
import {dataBR,dias,faltas,resolverDia,semanaDe,type Previsao} from './faseTres';
import {cargo,type Grade,type Perfil} from './planejamento';
import {faixa,type Regras} from './analiseEscala';

export type Filtro={tema:string;turno:string;setor:string};
export type Contexto=Filtro & {dia:string;pessoa:string};
const termos:Record<string,string>={equipe:'quem trabalha',folgas:'quem está de folga',ferias:'quem está de férias',lacunas:'sem escala',cobertura:'cobertura',conflitos:'conflitos',almoco:'horários de almoço',qualidade:'qualidade',domingos:'domingos pendentes',demanda:'demanda',substituir:'quem pode cobrir'};
const normal=(s:string)=>normalizarCargo(s);
const padraoDia=/\b(?:depois de amanh[ãa]|amanh[ãa]|hoje|ontem|domingo|segunda|ter[cç]a|quarta|quinta|sexta|s[áa]bado)(?:-feira)?(?![\p{L}\p{N}])|\b\d{1,2}\/\d{1,2}(?:\/\d{4})?\b/giu;
export function ocultarNomes(q:string,ps:Perfil[]){
  const nomes=new Set(ps.flatMap(p=>normal(p.nome).split(' ')).filter(x=>x.length>=2));
  return q.replace(/[\p{L}]+/gu,t=>nomes.has(normal(t))?'pessoa':t);
}
function temaLocal(q:string){
  if(/compar|versus|\bvs\b/.test(q))return 'comparar';
  if(/resumo|panorama|prioridad|diagnostico|pontos de atencao/.test(q))return 'resumo';
  if(/substitu|cobrir/.test(q))return 'substituir';
  if(/domingos|domingo pendente/.test(q))return 'domingos';
  if(/correcao|conflit|simultane|troca|corrig/.test(q))return 'conflitos';
  if(/sem escala|sem turno|lacuna/.test(q))return 'lacunas';
  if(/ferias/.test(q))return 'ferias';
  if(/folg|descansando|dia livre/.test(q))return 'folgas';
  if(/almoc|intervalo|pausa/.test(q))return 'almoco';
  if(/reforco|movimento|pico|venda|faturamento|atendimento|demanda/.test(q))return 'demanda';
  if(/qualidade|nota|pontuacao/.test(q))return 'qualidade';
  if(/deficit|desfalc|descobert|cobertura|abaixo do minimo|falta pessoal/.test(q))return 'cobertura';
  if(/trabalh|escalad|plantao|em servico|equipe|expediente|na loja/.test(q))return 'equipe';
  return '';
}
const setores:Record<string,string>={caixa:'op-caixa',loja:'op-loja',farmaceutica:'farmaceutico',gerente:'gerente',entregador:'entregador',balconista:'balconista'};
export function entender(pergunta:string,d:string,hoje:string,ps:Perfil[],anterior?:Contexto,ia?:Filtro){
  const q=normal(pergunta);
  const datas=(pergunta.match(padraoDia)??[]).map(x=>resolverDia(x,d,hoje));
  const cont=!!anterior && (/^(e |tambem |so |apenas |agora |ness|na |no |pela |de |ela\b|ele\b)/.test(q)||(!temaLocal(q)&&datas.length>0));
  const cargoLocal=/perfum/.test(q)?'perfumaria':/farmaceut/.test(q)?'farmaceutica':/balcon|balcao/.test(q)?'balconista':/entreg|motoboy/.test(q)?'entregador':/caixa/.test(q)?'caixa':/gerent/.test(q)?'gerente':/op de loja|operador\w* de loja/.test(q)?'loja':'';
  const turnoLocal=/\bmanha\b/.test(q)?'manha':/intermediari|tarde/.test(q)?'intermediario':/noite|noturn/.test(q)?'noite':'';
  const candidatos=ps.filter(p=>normal(p.nome).split(' ').some(w=>w.length>2 && q.split(' ').includes(w)));
  const exatos=candidatos.filter(p=>(' '+q+' ').includes(' '+normal(p.nome)+' '));
  const nomes=exatos.length?exatos:candidatos;
  const tema=temaLocal(q)||(cont?anterior?.tema:'')||(ia?.tema!=='outra'?ia?.tema:'')||'';
  const manter=cont && tema===anterior?.tema;
  const ctx:Contexto={tema,dia:datas[0]??(cont?anterior?.dia:d)??d,
    setor:cargoLocal||(ia?.setor!=='todos'?ia?.setor:'')||(manter?anterior?.setor:'')||'todos',
    turno:turnoLocal||(ia?.turno!=='todos'?ia?.turno:'')||(manter?anterior?.turno:'')||'todos',
    pessoa:nomes.length===1?nomes[0].id:cont&&!nomes.length&&!cargoLocal?anterior?.pessoa??'':''};
  return {ctx,datas,ambiguo:nomes.length>1};
}
export function conversar(q:string,d:string,hoje:string,ps:Perfil[],g:Grade,r:Regras,prev:Previsao[],base:(p:string)=>string,anterior?:Contexto,ia?:Filtro){
  const {ctx,datas,ambiguo}=entender(q,d,hoje,ps,anterior,ia);
  const {tema,dia,pessoa,turno,setor}=ctx,semana=semanaDe(d);
  const ok=(texto:string)=>({texto,ctx});
  const aviso=(texto:string)=>({texto,ctx:anterior});
  if(/\b(aplique|publique|exclua|remova|altere|salve|troque|edite|apagar|apague|mude)\b/.test(normal(q)))return aviso('Este assistente é somente de consulta. Nenhum dado foi alterado.');
  if(!dia||datas.includes(''))return aviso('Data inválida. Informe dia/mês/ano.');
  if([dia,...datas].some(x=>!semana.includes(x)))return aviso('Escolha a semana correspondente no topo do ShiftHub. Só consulto os sete dias carregados.');
  const servico=(x:string)=>ps.filter(p=>g.get(p.id+x)?.modelo);
  const linhas=(x:string)=>{
    const ativos=servico(x),folgas=ps.filter(p=>g.get(p.id+x)?.tipo==='folga');
    const perf=folgas.filter(p=>['op-loja','op-caixa'].includes(cargo(p))).length;
    const pend=ps.filter(p=>!g.has(p.id+x)||g.get(p.id+x)?.tipo==='pendente').length;
    const deficits=faltas(x,ps,g,r),v=prev.find(t=>t.dia===x);
    return dias[semana.indexOf(x)]+' '+dataBR(x)+' · '+ativos.length+' em serviço · '+folgas.length+' de folga'+(pend?' · '+pend+' lacunas':'')+
      (perf>=2?'\n⚠ '+perf+' perfumistas de folga':'')+(deficits.length?'\nAbaixo do mínimo: '+deficits.join(', '):'')+
      (v?.reforco?'\nReforço estimado pelo movimento: '+v.reforco:'');
  };
  if(datas.length>2)return aviso('Escolha até dois dias ou solicite o resumo semanal.');
  if(tema==='resumo')return ok('Resumo semanal · inclui rascunhos\n'+semana.map(linhas).join('\n\n'));
  if(tema==='comparar'||datas.length===2){
    const par=datas.length===1?[anterior?.dia??d,datas[0]]:datas;
    if(par.length!==2||par[0]===par[1])return aviso('Indique dois dias diferentes, como “Compare sexta e sábado”.');
    const diff=servico(par[1]).length-servico(par[0]).length;
    return ok(par.map(linhas).join('\n\n')+'\n\nDiferença de equipe no segundo dia: '+(diff>0?'+':'')+diff+'.');
  }
  if(ambiguo && ['equipe','folgas','ferias','substituir'].includes(tema))return aviso('Encontrei mais de uma pessoa. Informe o nome completo.');
  if(['equipe','folgas','ferias','lacunas'].includes(tema)){
    const tipo=tema==='equipe'?'trabalho':tema==='folgas'?'folga':tema==='ferias'?'ferias':'pendente';
    const lista=ps.filter(p=>{
      const v=g.get(p.id+dia),c=cargo(p);
      if(pessoa&&p.id!==pessoa)return false;
      if(setor==='perfumaria'?!['op-loja','op-caixa'].includes(c):setor!=='todos'&&c!==setores[setor])return false;
      if((v?.tipo??'pendente')!==tipo)return false;
      return tipo!=='trabalho'||turno==='todos'||(v?.modelo&&faixa(v.modelo,r)===['manha','intermediario','noite'].indexOf(turno));
    });
    if(pessoa&&!lista.length)return ok(base('Quem trabalha '+ps.find(p=>p.id===pessoa)?.nome+' '+dataBR(dia)));
    const rotulo=({equipe:'Em serviço',folgas:'De folga',ferias:'Férias',lacunas:'Sem definição'} as Record<string,string>)[tema];
    return ok(dataBR(dia)+' · '+rotulo+(setor!=='todos'?' · '+setor:'')+(turno!=='todos'&&tipo==='trabalho'?' · '+turno:'')+' ('+lista.length+')'+lista.map(p=>{
      const m=g.get(p.id+dia)?.modelo;
      return '\n'+p.nome+' · '+(p.cargo??'Sem função')+(m?' · '+m.hora_inicio.slice(0,5)+'–'+m.hora_fim.slice(0,5):'');
    }).join(''));
  }
  if(tema==='substituir'&&pessoa)return ok(base('Quem pode cobrir '+ps.find(p=>p.id===pessoa)?.nome+' '+dataBR(dia)));
  if(termos[tema])return ok(base(termos[tema]+' '+dataBR(dia)+(/semana|maior|pico/.test(normal(q))?' semana':'')));
  return aviso(base(q));
}
