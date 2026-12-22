import {it,expect,vi} from 'vitest';
import {padrao} from '../../src/lib/analiseEscala';
import {gerar,type Modelo} from '../../src/lib/planejamento';
import {carregarPreferencias,config,deducoes,pausas,salvarPreferencias} from '../../src/lib/preferenciasEscala';

it('restaura metas, intervalos e preferências somente para a mesma conta',()=>{
  const db=new Map<string,string>();
  vi.stubGlobal('localStorage',{setItem:(k:string,v:string)=>db.set(k,v),getItem:(k:string)=>db.get(k)});
  vi.stubGlobal('document',{getElementById:()=>null});
  try{
    carregarPreferencias('a');
    salvarPreferencias('metas',{...padrao(),domingos:1});
    pausas.set('p2027-01-01',{inicio:720,fim:780});
    config.set('p',{preferido:'m',fixa:1,domingos:3});
    deducoes.set('m',60);
    salvarPreferencias('intervalos');salvarPreferencias('gerador');
    expect(carregarPreferencias('b')?.domingos).toBe(2);
    expect(config.size+deducoes.size+pausas.size).toBe(0);
    expect(carregarPreferencias('a')?.domingos).toBe(1);
    expect(config.get('p')?.fixa).toBe(1);
    expect(deducoes.get('m')).toBe(60);
    expect(pausas.get('p2027-01-01')?.fim).toBe(780);
  } finally {vi.unstubAllGlobals()}
});
it('compara alternativas sem aumentar o total de avisos e preserva folga fixa',()=>{
  const ps=Array.from({length:6},(_,i)=>({id:String(i),nome:'P'+i,cargo:i<4?'Op. de Loja':'Op. de Caixa'}));
  const m:Modelo={id:'m',nome:'Manhã',hora_inicio:'07:00',hora_fim:'15:00',ativo:true,eh_folga:false,cor:'#000'};
  const ms=[m,{...m,id:'t',nome:'Tarde',hora_inicio:'15:00',hora_fim:'23:00'}];
  const x=gerar('2027-01-01',ps,new Map(),ms,padrao(),new Map([['0',{fixa:1}]]));
  expect(x.tentativas).toBe(7);
  expect(x.avisos.length).toBeLessThanOrEqual(x.antes);
  expect(x.g.get('02027-01-04')?.tipo).toBe('folga');
  expect(gerar('2027-01-01',ps,new Map(),ms,padrao(),new Map([['0',{fixa:1}]])).g).toEqual(x.g);
});
