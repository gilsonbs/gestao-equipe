import {expect,it} from 'vitest';
import {apurar,horas,carregarModelo,modeloSemana,sugerirJanela,minutosPrevistos,resumoFerias,type Ponto} from '../../src/lib/faseDois';
import {padrao} from '../../src/lib/analiseEscala';
import type {Grade,Modelo} from '../../src/lib/planejamento';
const m:Modelo={id:'m',nome:'Manhã',hora_inicio:'07:00',hora_fim:'15:24',eh_folga:false,ativo:true,cor:'#abc'};
const ps=['a','b','c'].map(id=>({id,nome:id,cargo:'Op. de Loja'}));
const p:Ponto={tipo:'ponto',dia:'2026-12-22',entrada:'07:15',saida:'15:24',pausa:60,previsto:444,inicio:420,ajuste:0,motivo:''};
it('reutiliza por pessoa e dia da semana sem substituir registros ou prévias',()=>{
 const grade:Grade=new Map(ps.map(x=>[x.id+'2026-12-22',{tipo:'trabalho',modelo:m}]));
 const modelo=modeloSemana(['2026-12-22'],ps,grade,new Map(),[m]);
 const destino:Grade=new Map([['a2026-12-29',{tipo:'ferias'}]]);
 const antes=new Map([['b2026-12-29','t']]);
 const x=carregarModelo(['2026-12-29'],[...ps].reverse(),destino,antes,[m],modelo);
 expect(x.novos).toBe(1);expect(x.protegidos).toBe(2);expect(x.plano.get('c2026-12-29')).toBe('m');
 expect(destino.size).toBe(1);expect(antes.size).toBe(1);
});
it('recusa modelos inativos e dias indisponíveis',()=>{
 const x={pessoa:'a',dia:2,modelo:'m',cargo:'op-loja'};
 expect(carregarModelo(['2026-12-22'],ps,new Map(),new Map(),[{...m,ativo:false}],[x]).novos).toBe(0);
 expect(carregarModelo(['2026-12-22'],ps.map(q=>({...q,dias_indisponiveis:[2]})),new Map(),new Map(),[m],[x]).novos).toBe(0);
});
it('recorta férias na virada do ano e reúne dias consecutivos de conflito',()=>{
 const a={id:'a',inicio:'2026-12-28',fim:'2027-01-03'};
 const x=resumoFerias(2027,ps,[a,a,{id:'b',inicio:'2027-01-02',fim:'2027-01-10'}],padrao());
 expect(x.meses[0].get('a')).toBe(3);
 expect(x.alertas).toHaveLength(1);expect(x.alertas[0].inicio).toBe('2027-01-02');expect(x.alertas[0].fim).toBe('2027-01-03');
});
it('conta ano bissexto',()=>expect(resumoFerias(2028,ps,[{id:'a',inicio:'2028-02-01',fim:'2028-02-29'}],padrao()).meses[1].get('a')).toBe(29));
it('não desconta atraso duas vezes',()=>{
 expect(minutosPrevistos(m,60)).toBe(444);expect(apurar(p).atraso).toBe(15);expect(apurar(p).saldo).toBe(-15);
 expect(apurar({...p,ajuste:15}).saldo).toBe(0);
});
it('contabiliza jornada noturna e horas acima de 24',()=>{
 const z=apurar({...p,entrada:'22:00',saida:'06:00',inicio:1320,pausa:30,previsto:420});
 expect(z.extra).toBe(30);expect(z.trabalhado).toBe(450);expect(horas(-1560)).toBe('−26:00');
});
it('distingue ajuste avulso de dia sem trabalho',()=>{
 expect(apurar({...p,tipo:'ajuste',ajuste:-60}).saldo).toBe(-60);
 expect(apurar({...p,tipo:'sem-jornada'}).saldo).toBe(-444);
 expect(()=>apurar({...p,pausa:500})).toThrow();
});
it('sugere a primeira janela com menos conflitos mantendo a duração',()=>{
 const x=sugerirJanela({id:'a',inicio:'2027-01-01',fim:'2027-01-10'},ps,[{id:'b',inicio:'2027-01-01',fim:'2027-01-03'}],padrao());
 expect(x?.inicio).toBe('2027-01-04');expect(x?.fim).toBe('2027-01-13');
 expect(x?.deficit).toBe(0);
});