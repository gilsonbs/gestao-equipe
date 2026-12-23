import {expect,it,vi} from 'vitest';
import {padrao} from '../../src/lib/analiseEscala';
import {almocos,qualidade,historico,preencher} from '../../src/lib/faseUm';
import type {Grade,Modelo} from '../../src/lib/planejamento';
import {abrir,proteger,permitido} from '../../src/lib/sincronizarEscala';
vi.mock('../../src/lib/supabase',()=>({supabase:{}}));
const d='2026-12-22';
const m:Modelo={nome:'Manhã',id:'m',eh_folga:false,ativo:true,hora_inicio:'07:00',hora_fim:'15:24',cor:'#123456'};
const ps=['a','b','c'].map(id=>({id,cargo:'Op. de Loja',nome:id}));
const g:Grade=new Map(ps.map(p=>[p.id+d,{tipo:'trabalho',modelo:m}]));
const opts={inicio:660,fim:900,max:1,duracoes:new Map(ps.map(p=>[p.id+d,60]))};
it('evita pico, mantém pausas existentes e limita simultâneas',()=>{
 const salvas=new Map([['a'+d,{inicio:660,fim:720}]]);
 const x=almocos(d,ps,g,padrao(),salvas,{...opts,pico:[720,780]});
 expect(x.propostas.size).toBe(2);
 expect(x.propostas.has('a'+d)).toBe(false);
 const [a,b]=[...x.propostas.values()];
 expect(Math.min(a.inicio,b.inicio)).toBeGreaterThanOrEqual(780);
 expect(a.fim<=b.inicio||b.fim<=a.inicio).toBe(true);
 expect(salvas.size).toBe(1);
});
it('não descobre um setor no mínimo',()=>{
 const x=almocos(d,ps.slice(0,1),g,padrao(),new Map(),opts);
 expect(x.propostas.size).toBe(0);
 expect(x.avisos.length).toBe(1);
});
it('sinaliza lacunas e evita dar nota a uma grade vazia',()=>{
 expect(qualidade(d,ps,new Map(),padrao(),new Map()).nota).toBeNull();
 const x=qualidade(d,ps,g,padrao(),new Map());
 expect(x.lacunas).toBe(18);expect(x.medidas[3].total).toBe(3);expect(x.medidas[3].ok).toBe(0);
});
it('cola blocos sem alterar a base, desfaz, refaz e invalida o futuro',()=>{
 const h=historico(new Map());
 const x=preencher(h.ler(),[['a'+d,'v'],['w','z']],[['m','n']],g);
 expect(x.bloqueadas).toBe(1);expect(x.m.get('w')).toBe('m');expect(x.m.get('z')).toBe('n');
 h.editar(x.m);h.voltar();expect(h.ler().size).toBe(0);
 h.avancar();expect(h.ler().size).toBe(3);h.voltar();h.editar(new Map([['z','m']]));expect(h.refazer).toBe(false);
 expect(g.size).toBe(3);
});
it('separa as contas e restaura a versão somente com a senha correspondente',async()=>{
 expect(permitido('gestao-equipe:shifthub:v1:a:metas','b')).toBe(false);
 expect(permitido('gestao-equipe:shifthub:editor:a:2026-12-20','a')).toBe(true);
 expect(permitido('auth-token','a')).toBe(false);
 const x=await proteger('folgas e horários','senha de teste longa','v1');
 expect(await abrir(x,'senha de teste longa','v1')).toBe('folgas e horários');
 await expect(abrir(x,'outra senha de teste','v1')).rejects.toThrow();
},15000);

it('separa pausas por função mesmo quando a loja aceita dois intervalos',()=>{
 const x=almocos(d,ps,g,padrao(),new Map(),{...opts,max:2,separar:true,fim:720});
 expect(x.propostas.size).toBe(1);
 expect(x.avisos).toHaveLength(2);
});
it('rejeita a versão com identificador de outra conta',async()=>{
 const v=await proteger('agenda','teste de isolamento','conta-a');
 await expect(abrir(v,'teste de isolamento','conta-b')).rejects.toThrow();
 expect(permitido('gestao-equipe:shifthub:lote:a:2026-12:1','b')).toBe(false);
},15000);
