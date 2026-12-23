import {it,expect,vi} from 'vitest';
import {conversar,ocultarNomes,type Contexto} from '../../src/lib/conversaEscala';
import {interpretar,locais,lerIntencao} from '../../src/lib/ollamaEscala';
import {padrao} from '../../src/lib/analiseEscala';
import type {Grade,Modelo} from '../../src/lib/planejamento';
const d='2026-12-22',ps=[{id:'a',nome:'Ana Silva',cargo:'Op. de Loja'},{id:'b',nome:'Bia Silva',cargo:'Op. de Caixa'}];
const m:Modelo={id:'m',nome:'Noite',hora_inicio:'15:00',hora_fim:'22:00',ativo:true,eh_folga:false,cor:'#123'};
const g:Grade=new Map();
g.set('a2026-12-25',{tipo:'trabalho',modelo:m});
g.set('b2026-12-25',{tipo:'trabalho',modelo:{...m,nome:'Manhã'}});
for(const p of ps)g.set(p.id+'2026-12-26',{tipo:'folga'});
const perguntar=(q:string,c?:Contexto)=>conversar(q,d,d,ps,g,padrao(),[],p=>p,c);
it('mantém turno e setor na continuação',()=>{
 const a=perguntar('Quem trabalha na perfumaria sexta à noite?');
 expect(a.texto).toContain('Ana');expect(a.texto).not.toContain('Bia');
 expect(perguntar('E no sábado?',a.ctx).ctx).toMatchObject({dia:'2026-12-26',turno:'noite',setor:'perfumaria'});
 expect(perguntar('E de manhã?',a.ctx).texto).toContain('Bia');
});
it('compara e resume sem alterar a grade',()=>{
 const antes=JSON.stringify([...g]);
 expect(perguntar('Compare sexta e sábado').texto).toContain('segundo dia: -2');
 expect(perguntar('Resumo da semana').texto).toContain('2 perfumistas');
 expect(perguntar('Troque Ana').texto).toContain('somente');
 expect(JSON.stringify([...g])).toBe(antes);
});
it('confere datas e nomes',()=>{
 expect(perguntar('Quem trabalha amanhã?').texto).toContain('23/12/2026');
 expect(perguntar('Quem trabalha 31/12?').texto).toContain('sete dias');
 expect(perguntar('Silva trabalha?').texto).toContain('nome completo');
 expect(ocultarNomes('Ana Silva?',ps)).toBe('pessoa pessoa?');
});
it('restringe modelos e respostas',async()=>{
 const models=[{name:'local',size:123},{name:'x-cloud',size:12},{name:'y',remote_host:'x',size:12}];
 expect(locais({models})).toEqual(['local']);
 expect(()=>lerIntencao('{"tema":"editar"}')).toThrow();
 const resposta={tema:'equipe',turno:'noite',setor:'todos'};
 const fetchMock=vi.fn().mockResolvedValueOnce({ok:true,json:async()=>({models})}).mockResolvedValueOnce({ok:true,json:async()=>({message:{content:JSON.stringify(resposta)}})});
 vi.stubGlobal('fetch',fetchMock);
 try{
 expect(await interpretar('local','Quem fecha?')).toEqual(resposta);
 expect(fetchMock.mock.calls[1][0]).toBe('http://127.0.0.1:11434/api/chat');
 expect(conversar('Quem fecha?',d,d,ps,g,padrao(),[],p=>p,undefined,resposta).texto).toContain('noite');
 }finally{vi.unstubAllGlobals()}
});
